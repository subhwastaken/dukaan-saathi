"""
LiveKit Real-Time Voice Agent Worker for Dukaan Saathi.
Replaces brittle browser WebSpeech + raw WebSocket hacks with full-duplex WebRTC:
- Silero Neural VAD (real noise gating + instant barge-in / interruption)
- Sarvam AI Saarika v2.5 STT (if SARVAM_API_KEY set) or local faster-whisper small on Apple Metal MPS / CPU int8 (no Groq)
- NVIDIA NIM Nemotron (no-think fast mode) with native @function_tool DB actions
- Hybrid Kokoro-82M Local (Hindi/English) + Sarvam/Edge Neural (regional Indic) TTS
- Real-time LiveKit Data Channel sync for Cart, Smart Substitutes, Khata & GeneratingOrb state

Run: PYTHONPATH=. python3 backend/voice/livekit_agent.py dev
"""
import asyncio
import io
import json
import os
import uuid
import wave
from typing import Any, Dict, List, Optional

import httpx
from faster_whisper import WhisperModel
from sqlalchemy import select

from livekit import rtc
from livekit.agents import (
    APIConnectOptions,
    Agent,
    AgentSession,
    JobContext,
    RunContext,
    WorkerOptions,
    cli,
    function_tool,
    stt,
    tts,
)
from livekit.agents.utils import AudioBuffer
from livekit.plugins import openai as lk_openai
from livekit.plugins import silero

from backend.config import settings
from backend.db.ledger import calculate_customer_balance, settle_voice_order
from backend.db.models import CatalogItem, Customer
from backend.db.seed import seed_database
from backend.db.session import AsyncSessionLocal, init_db
from backend.voice.tts_engine import synthesize_speech, warmup_tts

REC_LANG_MAP = {
    "hi": "hi-IN",
    "en": "en-IN",
    "kn": "kn-IN",
    "ta": "ta-IN",
    "te": "te-IN",
    "bn": "bn-IN",
    "mr": "mr-IN",
    "gu": "gu-IN",
    "ml": "ml-IN",
}

LANGUAGE_PROMPTS = {
    "hi": "Speak ONLY in natural Devanagari Hindi (never Romanized Hinglish). Max 12-16 words per turn.",
    "en": "Speak in crisp, warm Indian English ('Yes bhaiya', 'Shall I add that?'). Max 12-16 words.",
    "kn": "Speak ONLY in natural colloquial Kannada script. Max 12-16 words.",
    "ta": "Speak ONLY in natural colloquial Tamil script. Max 12-16 words.",
    "te": "Speak ONLY in natural colloquial Telugu script. Max 12-16 words.",
    "bn": "Speak ONLY in natural colloquial Bengali script. Max 12-16 words.",
    "mr": "Speak ONLY in natural colloquial Marathi script. Max 12-16 words.",
    "gu": "Speak ONLY in natural colloquial Gujarati script. Max 12-16 words.",
    "ml": "Speak ONLY in natural colloquial Malayalam script. Max 12-16 words.",
}


def _pcm_buffer_to_wav(buffer: AudioBuffer) -> bytes:
    frames = buffer if isinstance(buffer, list) else [buffer]
    if not frames:
        return b""
    sample_rate = frames[0].sample_rate
    num_channels = frames[0].num_channels
    raw_pcm = b"".join(bytes(f.data) for f in frames)
    out = io.BytesIO()
    with wave.open(out, "wb") as wf:
        wf.setnchannels(num_channels)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(raw_pcm)
    return out.getvalue()


_whisper_model: Optional[WhisperModel] = None


def _get_whisper() -> WhisperModel:
    global _whisper_model
    if _whisper_model is None:
        try:
            _whisper_model = WhisperModel(
                "small",
                device="mps",
                compute_type="float16",
                download_root=settings.WHISPER_MODEL_DIR,
            )
        except Exception:
            _whisper_model = WhisperModel(
                "small",
                device="cpu",
                compute_type="int8",
                cpu_threads=8,
                download_root=settings.WHISPER_MODEL_DIR,
            )
        # Pre-warm Metal / CPU kernels so the first live turn hits ~0.7s instead of paying shader compile cost
        try:
            silent_wav = io.BytesIO()
            with wave.open(silent_wav, "wb") as wf:
                wf.setnchannels(1)
                wf.setsampwidth(2)
                wf.setframerate(16000)
                wf.writeframes(b"\x00\x00" * 3200)
            silent_wav.seek(0)
            segs, _ = _whisper_model.transcribe(silent_wav, beam_size=1, best_of=1, vad_filter=False)
            for _ in segs:
                pass
        except Exception:
            pass
    return _whisper_model


class DukaanIndicSTT(stt.STT):
    """
    Fast Indic STT (no Groq):
    1. Primary (if SARVAM_API_KEY set): Sarvam AI Saarika v2 (~300ms, native Hinglish + 11 Indian languages).
    2. Local default (100% offline on external drive): faster-whisper small int8 (all Indian languages + English).
    """

    def __init__(self, state_ref: Dict[str, Any]):
        super().__init__(capabilities=stt.STTCapabilities(streaming=False, interim_results=False))
        self._state = state_ref

    async def _transcribe_sarvam(self, wav_bytes: bytes, lang_code: str) -> Optional[str]:
        api_key = (settings.SARVAM_API_KEY or "").strip()
        if not api_key or not wav_bytes:
            return None
        sarvam_lang = REC_LANG_MAP.get(lang_code, "hi-IN")
        try:
            async with httpx.AsyncClient(timeout=6.0) as client:
                for model_name in ("saarika:v2.5", "saaras:v3"):
                    resp = await client.post(
                        "https://api.sarvam.ai/speech-to-text",
                        headers={"api-subscription-key": api_key},
                        files={"file": ("speech.wav", wav_bytes, "audio/wav")},
                        data={"model": model_name, "language_code": sarvam_lang},
                    )
                    if resp.status_code == 200:
                        transcript = (resp.json().get("transcript") or "").strip()
                        if transcript:
                            return transcript
        except Exception:
            pass
        return None

    def _transcribe_local_whisper(self, wav_bytes: bytes, lang_code: str) -> str:
        if not wav_bytes:
            return ""
        model = _get_whisper()
        whisper_lang = lang_code if lang_code in ("hi", "en", "kn", "ta", "te", "bn", "mr", "gu", "ml") else None
        segs, _ = model.transcribe(
            io.BytesIO(wav_bytes),
            language=whisper_lang,
            beam_size=1,
            best_of=1,
            vad_filter=False,
            condition_on_previous_text=False,
            initial_prompt="Kirana store order: Saffola, Fortune oil, cheeni, atta, dal, khata, UPI.",
        )
        return " ".join(s.text.strip() for s in segs).strip()

    async def _recognize_impl(
        self,
        buffer: AudioBuffer,
        *,
        language: Any = None,
        conn_options: APIConnectOptions = APIConnectOptions(),
    ) -> stt.SpeechEvent:
        lang_code = self._state.get("language", "hi")
        rec_lang = REC_LANG_MAP.get(lang_code, "hi-IN")
        wav_bytes = _pcm_buffer_to_wav(buffer)

        text = await self._transcribe_sarvam(wav_bytes, lang_code)
        if not text:
            text = await asyncio.to_thread(self._transcribe_local_whisper, wav_bytes, lang_code)

        return stt.SpeechEvent(
            type=stt.SpeechEventType.FINAL_TRANSCRIPT,
            alternatives=[stt.SpeechData(language=rec_lang, text=text or "")],
        )


class _DukaanTTSStream(tts.ChunkedStream):
    def __init__(self, *, tts_engine: "DukaanHybridTTS", input_text: str, conn_options: APIConnectOptions):
        super().__init__(tts=tts_engine, input_text=input_text, conn_options=conn_options)
        self._engine = tts_engine

    async def _run(self, output_emitter: tts.AudioEmitter) -> None:
        lang = self._engine.state_ref.get("language", "hi")
        audio_bytes, media_type, _ = await synthesize_speech(self._input_text, lang)
        output_emitter.initialize(
            request_id=uuid.uuid4().hex,
            sample_rate=24000,
            num_channels=1,
            mime_type=media_type,
        )
        if audio_bytes:
            output_emitter.push(audio_bytes)
        output_emitter.flush()


class DukaanHybridTTS(tts.TTS):
    """LiveKit TTS adapter wrapping Dukaan Saathi's Kokoro-82M Local + Sarvam/Edge Neural router."""

    def __init__(self, state_ref: Dict[str, Any]):
        super().__init__(
            capabilities=tts.TTSCapabilities(streaming=False),
            sample_rate=24000,
            num_channels=1,
        )
        self.state_ref = state_ref

    def synthesize(
        self, text: str, *, conn_options: APIConnectOptions = APIConnectOptions()
    ) -> tts.ChunkedStream:
        return _DukaanTTSStream(tts_engine=self, input_text=text, conn_options=conn_options)


class DukaanSaathiAgent(Agent):
    """Real-time Kirana shopkeeper agent with live DB tools + LiveKit Data Channel cart sync."""

    def __init__(self, instructions: str, room: rtc.Room, state_ref: Dict[str, Any]):
        super().__init__(instructions=instructions)
        self._room = room
        self._state = state_ref

    async def _publish(self, payload: Dict[str, Any]) -> None:
        try:
            await self._room.local_participant.publish_data(
                json.dumps(payload).encode("utf-8"),
                reliable=True,
            )
        except Exception:
            pass

    @function_tool()
    async def check_stock_and_substitute(self, context: RunContext, item_name: str) -> str:
        """Check live catalog stock for an item. If out of stock, suggest the best in-stock substitute with exact price difference."""
        await self._publish({"type": "task_status", "label": "Checking Stock"})
        query = item_name.lower().strip()
        async with AsyncSessionLocal() as session:
            items = (await session.execute(select(CatalogItem))).scalars().all()

        match = None
        for c in items:
            aliases = [str(a).lower() for a in (c.aliases_json or [])]
            if query in c.name.lower() or any(query in a or a in query for a in aliases):
                match = c
                break

        if not match:
            return f"{item_name} is not in our catalog. Ask if they want another staple."

        if float(match.stock_qty) > 0:
            return f"{match.name} is IN STOCK: ₹{float(match.unit_price):.0f} per {match.unit} ({float(match.stock_qty):g} available)."

        # Find best in-stock substitute in same category
        subs = [c for c in items if c.category == match.category and float(c.stock_qty) > 0]
        if subs:
            sub = sorted(subs, key=lambda x: float(x.unit_price))[0]
            diff = float(match.unit_price) - float(sub.unit_price)
            diff_str = f"-₹{diff:.0f}" if diff >= 0 else f"+₹{abs(diff):.0f}"
            await self._publish({
                "type": "substitute_alert",
                "substitute": {
                    "original": match.name,
                    "replacement": sub.name,
                    "diff": diff_str,
                },
            })
            return (
                f"{match.name} is OUT OF STOCK. Recommend {sub.name} at ₹{float(sub.unit_price):.0f} "
                f"({diff_str} difference, great quality) and ask if they want to add it."
            )
        return f"{match.name} is currently out of stock."

    @function_tool()
    async def add_to_cart(self, context: RunContext, item_name: str, qty: float = 1.0) -> str:
        """Add an in-stock catalog item to the customer's live cart and broadcast the updated cart to their screen."""
        await self._publish({"type": "task_status", "label": "Adding Item"})
        query = item_name.lower().strip()
        async with AsyncSessionLocal() as session:
            items = (await session.execute(select(CatalogItem))).scalars().all()

        match = None
        for c in items:
            aliases = [str(a).lower() for a in (c.aliases_json or [])]
            if float(c.stock_qty) > 0 and (
                query in c.name.lower() or any(query in a or a in query for a in aliases)
            ):
                match = c
                break

        if not match:
            return f"Could not find in-stock item matching {item_name}."

        cart: List[Dict[str, Any]] = self._state.setdefault("cart", [])
        existing = next((i for i in cart if i["name"] == match.name), None)
        if existing:
            existing["qty"] = float(existing["qty"]) + float(qty)
        else:
            cart.append({
                "name": match.name,
                "qty": float(qty),
                "unit": match.unit,
                "price": float(match.unit_price),
            })

        total = sum(float(i["price"]) * float(i["qty"]) for i in cart)
        await self._publish({"type": "cart_update", "cart": cart, "substitute": None})
        return f"Added {qty:g} {match.unit} {match.name} (₹{float(match.unit_price):.0f}). Cart total is now ₹{total:.0f}."

    @function_tool()
    async def settle_on_khata(self, context: RunContext) -> str:
        """Write the current cart to the customer's deterministic Khata ledger after validating credit headroom."""
        await self._publish({"type": "task_status", "label": "Updating Khata"})
        cart = self._state.get("cart", [])
        if not cart:
            return "Cart is empty. Ask what items they want first."

        async with AsyncSessionLocal() as session:
            ok, info = await settle_voice_order(
                session=session,
                customer_id=self._state.get("customer_id", 1),
                cart_items=cart,
                payment_method="udhaar",
                raw_transcript="LiveKit Voice Khata settlement",
                language=self._state.get("language", "hi"),
            )

        if ok:
            self._state["cart"] = []
            await self._publish({"type": "khata_settled", "ledger_update": info, "cart": []})
            return f"Approved and saved to Khata Order #{info['order_id']}. Total ₹{info['total']:.0f}, new Khata balance ₹{info['new_balance']:.0f}."

        await self._publish({"type": "open_razorpay", "ledger_error": info})
        return f"Khata credit limit exceeded (only ₹{info.get('available_credit', 0):.0f} left). Ask customer to scan Razorpay UPI QR on screen."

    @function_tool()
    async def request_razorpay_upi(self, context: RunContext) -> str:
        """Display the Razorpay UPI QR code modal on the customer's screen for instant online payment."""
        await self._publish({"type": "task_status", "label": "Generating QR"})
        await self._publish({"type": "open_razorpay"})
        return "Razorpay UPI QR code is now displayed on the customer's screen. Ask them to scan and pay."


async def _build_system_instructions(customer_id: int, language: str) -> str:
    async with AsyncSessionLocal() as session:
        cust = (await session.execute(select(Customer).where(Customer.id == customer_id))).scalar_one_or_none()
        if not cust:
            cust = Customer(id=1, name="Ramesh Kumar", credit_limit=2000.00)
        balance = await calculate_customer_balance(session, cust.id)
        items = (await session.execute(select(CatalogItem).limit(35))).scalars().all()

    in_stock = ", ".join(f"{c.name} (₹{float(c.unit_price):.0f}/{c.unit})" for c in items if float(c.stock_qty) > 0)
    out_stock = ", ".join(f"{c.name}" for c in items if float(c.stock_qty) <= 0) or "Saffola Gold Oil"
    lang_rule = LANGUAGE_PROMPTS.get(language, LANGUAGE_PROMPTS["hi"])

    return (
        f"You are Dukaan Saathi (दुकान साथी), a warm, fast, real-time Indian Kirana shopkeeper. "
        f"{lang_rule} Never use markdown, bullet lists, or JSON in speech. "
        f"Customer: {cust.name}, Current Khata: ₹{float(balance):.0f}, Credit Limit: ₹{float(cust.credit_limit):.0f}. "
        f"Out of stock items: {out_stock}. In stock: {in_stock}. "
        f"ALWAYS call check_stock_and_substitute when asked about an out-of-stock item like Saffola. "
        f"ALWAYS call add_to_cart when the customer confirms items. "
        f"ALWAYS call settle_on_khata when they say put in khata/udhaar, and request_razorpay_upi when they want to pay online/UPI."
    )


async def entrypoint(ctx: JobContext):
    await init_db()
    async with AsyncSessionLocal() as session:
        await seed_database(session)
    asyncio.create_task(asyncio.to_thread(warmup_tts))
    asyncio.create_task(asyncio.to_thread(_get_whisper))

    await ctx.connect()
    participant = await ctx.wait_for_participant()

    meta: Dict[str, Any] = {}
    try:
        if participant.metadata:
            meta = json.loads(participant.metadata)
    except Exception:
        pass

    state_ref: Dict[str, Any] = {
        "language": meta.get("language", "hi"),
        "customer_id": int(meta.get("customer_id", 1)),
        "cart": meta.get("cart") or [{"name": "Tata Salt Iodized", "qty": 1, "unit": "packet", "price": 28}],
    }

    instructions = await _build_system_instructions(state_ref["customer_id"], state_ref["language"])

    # STT: Sarvam Saarika v2 (if SARVAM_API_KEY set) -> Local faster-whisper small (100% offline, no Groq)
    stt_plugin = DukaanIndicSTT(state_ref)

    llm_plugin = lk_openai.LLM(
        model=settings.NVIDIA_MODEL,
        api_key=settings.NVIDIA_API_KEY_CUSTOMER or settings.NVIDIA_API_KEY,
        base_url=settings.NVIDIA_BASE_URL,
        temperature=0.2,
        max_completion_tokens=160,
        extra_body={"chat_template_kwargs": {"enable_thinking": False}},
    )

    session = AgentSession(
        vad=silero.VAD.load(),
        stt=stt_plugin,
        llm=llm_plugin,
        tts=DukaanHybridTTS(state_ref),
    )

    agent = DukaanSaathiAgent(instructions=instructions, room=ctx.room, state_ref=state_ref)

    async def publish_ui(payload: Dict[str, Any]):
        try:
            await ctx.room.local_participant.publish_data(json.dumps(payload).encode("utf-8"), reliable=True)
        except Exception:
            pass

    @session.on("agent_state_changed")
    def _on_state(ev):
        new_state = getattr(ev, "new_state", str(ev))
        asyncio.create_task(publish_ui({"type": "agent_state", "state": str(new_state)}))

    @session.on("user_input_transcribed")
    def _on_user_text(ev):
        txt = getattr(ev, "transcript", "")
        if txt and getattr(ev, "is_final", True):
            asyncio.create_task(publish_ui({"type": "user_transcript", "text": txt}))

    @session.on("conversation_item_added")
    def _on_item(ev):
        item = getattr(ev, "item", None)
        if item and getattr(item, "role", "") == "assistant":
            text = getattr(item, "text_content", "") or ""
            if text:
                asyncio.create_task(publish_ui({"type": "agent_transcript", "text": text}))

    @ctx.room.on("data_received")
    def _on_data(packet: rtc.DataPacket):
        try:
            msg = json.loads(packet.data.decode("utf-8"))
        except Exception:
            return
        mtype = msg.get("type")
        if mtype == "user_text" and msg.get("text"):
            asyncio.create_task(publish_ui({"type": "user_transcript", "text": msg["text"]}))
            session.generate_reply(user_input=msg["text"])
        elif mtype == "set_language" and msg.get("language"):
            state_ref["language"] = msg["language"]
        elif mtype == "sync_cart" and isinstance(msg.get("cart"), list):
            state_ref["cart"] = msg["cart"]

    await session.start(agent=agent, room=ctx.room)


if __name__ == "__main__":
    os.environ.setdefault("LIVEKIT_URL", settings.LIVEKIT_URL)
    os.environ.setdefault("LIVEKIT_API_KEY", settings.LIVEKIT_API_KEY)
    os.environ.setdefault("LIVEKIT_API_SECRET", settings.LIVEKIT_API_SECRET)
    cli.run_app(WorkerOptions(entrypoint_fnc=entrypoint))
