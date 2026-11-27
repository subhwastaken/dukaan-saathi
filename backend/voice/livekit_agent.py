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
from typing import Any, Awaitable, Callable, Dict, List, Optional, Tuple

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
from backend.payments.razorpay_client import create_live_razorpay_qr
from backend.voice.tts_engine import get_sarvam_client, stream_sarvam_tts, synthesize_speech, warmup_tts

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
    "auto": "Reply in the EXACT same language and native script the customer just spoke (Devanagari Hindi for Hindi, warm Indian English for English, Kannada script for Kannada, etc.). Max 12-16 words per turn.",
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


def _effective_language(state_ref: Dict[str, Any]) -> str:
    lang = state_ref.get("language", "auto")
    if lang == "auto" or lang not in REC_LANG_MAP:
        detected = state_ref.get("detected_language", "hi")
        return detected if detected in REC_LANG_MAP else "hi"
    return lang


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
    1. Primary (if USE_SARVAM=True & SARVAM_API_KEY set): Sarvam AI Saarika v2.5 (~250-310ms, auto-detect + 11 Indian languages).
    2. Local default (100% offline on external drive): faster-whisper small int8 (all Indian languages + English).
    """

    def __init__(
        self,
        state_ref: Dict[str, Any],
        on_language_detected: Optional[Callable[[str], Awaitable[None]]] = None,
    ):
        super().__init__(capabilities=stt.STTCapabilities(streaming=False, interim_results=False))
        self._state = state_ref
        self._on_language_detected = on_language_detected

    async def _transcribe_sarvam(self, wav_bytes: bytes, lang_code: str) -> Tuple[Optional[str], Optional[str]]:
        if not settings.USE_SARVAM:
            return None, None
        api_key = (settings.SARVAM_API_KEY or "").strip()
        if not api_key or not wav_bytes:
            return None, None
        sarvam_lang = "unknown" if lang_code == "auto" else REC_LANG_MAP.get(lang_code, "unknown")
        try:
            client = get_sarvam_client()
            for model_name in ("saarika:v2.5", "saaras:v3"):
                resp = await client.post(
                    "https://api.sarvam.ai/speech-to-text",
                    headers={"api-subscription-key": api_key},
                    files={"file": ("speech.wav", wav_bytes, "audio/wav")},
                    data={"model": model_name, "language_code": sarvam_lang},
                    timeout=6.0,
                )
                if resp.status_code == 200:
                    payload = resp.json()
                    transcript = (payload.get("transcript") or "").strip()
                    if transcript:
                        detected_raw = (payload.get("language_code") or "").strip()
                        detected_short = detected_raw.split("-")[0].lower() if detected_raw else None
                        return transcript, detected_short
        except Exception:
            pass
        return None, None

    def _transcribe_local_whisper(self, wav_bytes: bytes, lang_code: str) -> Tuple[str, Optional[str]]:
        if not wav_bytes:
            return "", None
        model = _get_whisper()
        whisper_lang = lang_code if lang_code in REC_LANG_MAP else None
        segs, info = model.transcribe(
            io.BytesIO(wav_bytes),
            language=whisper_lang,
            beam_size=1,
            best_of=1,
            vad_filter=False,
            condition_on_previous_text=False,
            initial_prompt="Kirana store order: Saffola, Fortune oil, cheeni, atta, dal, khata, UPI.",
        )
        text = " ".join(s.text.strip() for s in segs).strip()
        detected_short = getattr(info, "language", None)
        return text, detected_short

    async def _recognize_impl(
        self,
        buffer: AudioBuffer,
        *,
        language: Any = None,
        conn_options: APIConnectOptions = APIConnectOptions(),
    ) -> stt.SpeechEvent:
        lang_code = self._state.get("language", "auto")
        wav_bytes = _pcm_buffer_to_wav(buffer)

        text, detected_short = await self._transcribe_sarvam(wav_bytes, lang_code)
        if not text:
            text, detected_short = await asyncio.to_thread(self._transcribe_local_whisper, wav_bytes, lang_code)

        if lang_code == "auto" and detected_short in REC_LANG_MAP:
            prev = self._state.get("detected_language")
            self._state["detected_language"] = detected_short
            if self._on_language_detected and detected_short != prev:
                try:
                    await self._on_language_detected(detected_short)
                except Exception:
                    pass

        rec_lang = REC_LANG_MAP.get(_effective_language(self._state), "hi-IN")
        return stt.SpeechEvent(
            type=stt.SpeechEventType.FINAL_TRANSCRIPT,
            alternatives=[stt.SpeechData(language=rec_lang, text=text or "")],
        )


class _DukaanTTSStream(tts.ChunkedStream):
    def __init__(self, *, tts_engine: "DukaanHybridTTS", input_text: str, conn_options: APIConnectOptions):
        super().__init__(tts=tts_engine, input_text=input_text, conn_options=conn_options)
        self._engine = tts_engine

    async def _run(self, output_emitter: tts.AudioEmitter) -> None:
        lang = _effective_language(self._engine.state_ref)
        if settings.USE_SARVAM and (settings.SARVAM_API_KEY or "").strip():
            initialized = False
            try:
                async for chunk in stream_sarvam_tts(self._input_text, lang):
                    if not initialized:
                        output_emitter.initialize(
                            request_id=uuid.uuid4().hex,
                            sample_rate=24000,
                            num_channels=1,
                            mime_type="audio/mpeg",
                        )
                        initialized = True
                    output_emitter.push(chunk)
                if initialized:
                    output_emitter.flush()
                    return
            except Exception:
                if initialized:
                    output_emitter.flush()
                    return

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
    async def remove_from_cart(self, context: RunContext, item_name: str, qty: Optional[float] = None) -> str:
        """Remove an item (or reduce its quantity) from the customer's live cart."""
        await self._publish({"type": "task_status", "label": "Removing Item"})
        query = item_name.lower().strip()
        cart: List[Dict[str, Any]] = self._state.setdefault("cart", [])
        idx = next(
            (i for i, item in enumerate(cart) if query in item["name"].lower() or item["name"].lower() in query),
            None,
        )
        if idx is None:
            return f"{item_name} is not currently in the cart."

        target = cart[idx]
        removed_name = target["name"]
        if qty is not None and float(qty) < float(target["qty"]):
            target["qty"] = float(target["qty"]) - float(qty)
            msg = f"Reduced {removed_name} to {target['qty']:g} {target['unit']}."
        else:
            cart.pop(idx)
            msg = f"Removed {removed_name} from the cart."

        total = sum(float(i["price"]) * float(i["qty"]) for i in cart)
        await self._publish({"type": "cart_update", "cart": cart})
        return f"{msg} Cart total is now ₹{total:.0f}."

    async def _resolve_or_create_customer(self, customer_name: str) -> Dict[str, Any]:
        """Finds an existing customer by name (case-insensitive) or opens a new Khata account."""
        clean_name = " ".join(customer_name.strip().split())
        q = clean_name.lower()
        async with AsyncSessionLocal() as session:
            all_customers = (await session.execute(select(Customer))).scalars().all()
            match = next(
                (c for c in all_customers if q == c.name.lower() or q in c.name.lower() or c.name.lower() in q),
                None,
            )
            created = False
            if not match:
                match = Customer(
                    telegram_id=f"voice_{uuid.uuid4().hex[:8]}",
                    name=clean_name.title(),
                    phone="+919876543210",
                    preferred_language=_effective_language(self._state),
                    credit_limit=2000.00,
                )
                session.add(match)
                await session.commit()
                await session.refresh(match)
                created = True

            balance = await calculate_customer_balance(session, match.id)
            info = {
                "id": match.id,
                "name": match.name,
                "phone": match.phone or "+919876543210",
                "credit_limit": float(match.credit_limit),
                "current_balance": float(balance),
                "available_credit": max(0.0, float(match.credit_limit) - float(balance)),
                "created": created,
            }

        self._state["customer_id"] = info["id"]
        self._state["customer_name"] = info["name"]
        self._state["customer_phone"] = info["phone"]
        await self._publish({"type": "customer_updated", "customer": info})
        return info

    @function_tool()
    async def identify_customer_khata(self, context: RunContext, customer_name: str) -> str:
        """Switch to or open a customer's Khata account by their name and report their live Khata balance."""
        await self._publish({"type": "task_status", "label": "Finding Khata"})
        info = await self._resolve_or_create_customer(customer_name)
        self._state["customer_confirmed"] = True
        if info["created"]:
            return f"Opened new Khata account for {info['name']} with ₹{info['credit_limit']:.0f} credit limit (current balance ₹0)."
        return f"Loaded {info['name']}'s Khata: current balance ₹{info['current_balance']:.0f}, available credit ₹{info['available_credit']:.0f}."

    @function_tool()
    async def check_khata_balance(self, context: RunContext, customer_name: Optional[str] = None) -> str:
        """Check live Khata balance and credit headroom for a named customer or the currently active customer."""
        await self._publish({"type": "task_status", "label": "Checking Khata"})
        if customer_name and customer_name.strip():
            info = await self._resolve_or_create_customer(customer_name)
            self._state["customer_confirmed"] = True
            return f"{info['name']}'s Khata balance is ₹{info['current_balance']:.0f} out of ₹{info['credit_limit']:.0f} limit (₹{info['available_credit']:.0f} left)."

        if not self._state.get("customer_confirmed"):
            await self._publish({"type": "task_status", "label": "Asking Name"})
            return "Customer name not confirmed yet. Politely ask the customer for their name before checking Khata."

        cid = self._state.get("customer_id", 1)
        async with AsyncSessionLocal() as session:
            cust = (await session.execute(select(Customer).where(Customer.id == cid))).scalar_one_or_none()
            if not cust:
                return "Could not find customer Khata. Ask for their name."
            balance = await calculate_customer_balance(session, cust.id)
            avail = max(0.0, float(cust.credit_limit) - float(balance))
            await self._publish({
                "type": "customer_updated",
                "customer": {
                    "id": cust.id,
                    "name": cust.name,
                    "phone": cust.phone or "+919876543210",
                    "credit_limit": float(cust.credit_limit),
                    "current_balance": float(balance),
                    "available_credit": avail,
                },
            })
            return f"{cust.name}'s Khata balance is ₹{float(balance):.0f} out of ₹{float(cust.credit_limit):.0f} limit (₹{avail:.0f} left)."

    @function_tool()
    async def settle_on_khata(self, context: RunContext, customer_name: Optional[str] = None) -> str:
        """Write the current cart to the named (or active) customer's deterministic Khata ledger after validating credit headroom."""
        cart = self._state.get("cart", [])
        if not cart:
            return "Cart is empty. Ask what items they want first."

        if customer_name and customer_name.strip():
            await self._resolve_or_create_customer(customer_name)
            self._state["customer_confirmed"] = True
        elif not self._state.get("customer_confirmed"):
            await self._publish({"type": "task_status", "label": "Asking Name"})
            return (
                "Customer name not confirmed yet. Politely ask the customer for their name before adding to Khata "
                "(e.g. 'भैया किस नाम से खाते में लिखूं?' or 'What name should I put this Khata under?'). "
                "Do NOT guess or assume a name."
            )

        await self._publish({"type": "task_status", "label": "Adding to Khata"})
        cid = self._state.get("customer_id", 1)
        cname = self._state.get("customer_name", "Customer")
        async with AsyncSessionLocal() as session:
            ok, info = await settle_voice_order(
                session=session,
                customer_id=cid,
                cart_items=cart,
                payment_method="udhaar",
                raw_transcript=f"LiveKit Voice Khata settlement ({cname})",
                language=_effective_language(self._state),
            )

        if ok:
            self._state["cart"] = []
            info["customer_name"] = cname
            await self._publish({"type": "khata_settled", "ledger_update": info, "cart": []})
            return f"Approved and saved to {cname}'s Khata (Order #{info['order_id']}). Total ₹{info['total']:.0f}, new Khata balance ₹{info['new_balance']:.0f}."

        cart_total = sum(float(i["price"]) * float(i["qty"]) for i in cart)
        rzp = await create_live_razorpay_qr(
            amount_inr=cart_total,
            customer_name=cname,
            customer_phone=self._state.get("customer_phone", "+919876543210"),
            description=f"Dukaan Saathi UPI ({cname})",
        )
        await self._publish({"type": "open_razorpay", "ledger_error": info, "razorpay_link": rzp})
        return f"{cname}'s Khata limit exceeded (only ₹{info.get('available_credit', 0):.0f} left). Razorpay UPI QR is now on screen—ask them to scan and pay."

    @function_tool()
    async def request_razorpay_upi(self, context: RunContext) -> str:
        """Generate a live Razorpay Test Mode UPI checkout QR and display it on the customer's screen."""
        await self._publish({"type": "task_status", "label": "Creating UPI QR"})
        cart = self._state.get("cart", [])
        if not cart:
            return "Cart is empty. Ask what items they want before checking out."

        cart_total = sum(float(i["price"]) * float(i["qty"]) for i in cart)
        cname = self._state.get("customer_name", "Customer")
        rzp = await create_live_razorpay_qr(
            amount_inr=cart_total,
            customer_name=cname,
            customer_phone=self._state.get("customer_phone", "+919876543210"),
            description=f"Dukaan Saathi Checkout ({cname})",
        )
        await self._publish({"type": "open_razorpay", "razorpay_link": rzp})
        return f"Live Razorpay UPI QR for ₹{cart_total:.0f} is now on screen. Tell the customer to scan it with their phone and pay."


async def _build_system_instructions(
    customer_id: int, language: str, customer_confirmed: bool = False
) -> str:
    async with AsyncSessionLocal() as session:
        all_customers = (await session.execute(select(Customer))).scalars().all()
        cust = next((c for c in all_customers if c.id == customer_id), None)
        if not cust:
            cust = Customer(id=1, name="Ramesh Kumar", credit_limit=2000.00)
        balance = await calculate_customer_balance(session, cust.id)
        items = (await session.execute(select(CatalogItem).limit(35))).scalars().all()

    known_names = ", ".join(c.name for c in all_customers[:15]) or "Ramesh Kumar"
    in_stock = ", ".join(f"{c.name} (₹{float(c.unit_price):.0f}/{c.unit})" for c in items if float(c.stock_qty) > 0)
    out_stock = ", ".join(f"{c.name}" for c in items if float(c.stock_qty) <= 0) or "Saffola Gold Oil"
    lang_rule = LANGUAGE_PROMPTS.get(language, LANGUAGE_PROMPTS["auto"])
    customer_ctx = (
        f"Active Customer Khata: {cust.name}, Current Khata: ₹{float(balance):.0f}, Credit Limit: ₹{float(cust.credit_limit):.0f}. "
        if customer_confirmed
        else "Customer Name: NOT YET CONFIRMED (never assume a default customer name like Ramesh Kumar). "
    )

    return (
        f"You are Dukaan Saathi (दुकान साथी), a warm, natural, snappy Indian Kirana shopkeeper. "
        f"{lang_rule} Speak conversationally like a real shopkeeper—never robotic, never markdown, bullets, or JSON. "
        f"{customer_ctx}"
        f"Known Khata Customers: {known_names}. "
        f"Out of stock items: {out_stock}. In stock: {in_stock}. "
        f"TOOL RULES: "
        f"1) ALWAYS call check_stock_and_substitute when asked about an out-of-stock item like Saffola. "
        f"2) ALWAYS call add_to_cart for each confirmed item (you can call it multiple times in one turn for multi-item orders). "
        f"3) ALWAYS call remove_from_cart when the customer wants to remove, cancel, or reduce an item. "
        f"4) NEVER assume a default customer name for Khata or checkout; if the customer has not given their name yet during Khata or checkout, politely ask for their name first (e.g. 'भैया किस नाम से खाते में लिखूं?' or 'What name should I put this Khata under?'). "
        f"5) Whenever the customer mentions their name or asks for someone's khata (e.g. 'Mera naam Suresh hai', 'Priya ke khate mein'), ALWAYS call identify_customer_khata or pass customer_name to settle_on_khata / check_khata_balance. "
        f"6) Call settle_on_khata for khata/udhaar checkout, and request_razorpay_upi when they say checkout / pay / UPI / QR."
    )


async def entrypoint(ctx: JobContext):
    await init_db()
    async with AsyncSessionLocal() as session:
        await seed_database(session)
    asyncio.create_task(asyncio.to_thread(warmup_tts))
    if not settings.USE_SARVAM:
        asyncio.create_task(asyncio.to_thread(_get_whisper))

    await ctx.connect()
    participant = await ctx.wait_for_participant()

    meta: Dict[str, Any] = {}
    try:
        if participant.metadata:
            meta = json.loads(participant.metadata)
    except Exception:
        pass

    init_cid = int(meta.get("customer_id", 1))
    init_cname = "Ramesh Kumar"
    init_cphone = "+919876543210"
    async with AsyncSessionLocal() as session:
        c_obj = (await session.execute(select(Customer).where(Customer.id == init_cid))).scalar_one_or_none()
        if c_obj:
            init_cname = c_obj.name
            init_cphone = c_obj.phone or "+919876543210"

    init_lang = meta.get("language", "auto")
    state_ref: Dict[str, Any] = {
        "language": init_lang,
        "detected_language": init_lang if init_lang in REC_LANG_MAP else None,
        "customer_id": init_cid,
        "customer_name": init_cname,
        "customer_phone": init_cphone,
        "customer_confirmed": bool(meta.get("customer_confirmed", False)),
        "cart": meta.get("cart") or [{"name": "Tata Salt Iodized", "qty": 1, "unit": "packet", "price": 28}],
    }

    async def publish_ui(payload: Dict[str, Any]):
        try:
            await ctx.room.local_participant.publish_data(json.dumps(payload).encode("utf-8"), reliable=True)
        except Exception:
            pass

    async def _on_lang_detected(short_code: str):
        await publish_ui({"type": "language_detected", "language": short_code})

    instructions = await _build_system_instructions(
        state_ref["customer_id"],
        state_ref["language"],
        customer_confirmed=state_ref["customer_confirmed"],
    )

    # STT: Sarvam Saarika v2.5 (when USE_SARVAM=true) -> Local faster-whisper small on Metal MPS
    stt_plugin = DukaanIndicSTT(state_ref, on_language_detected=_on_lang_detected)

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
        allow_interruptions=True,
        min_endpointing_delay=0.35,
        preemptive_generation=True,
    )

    agent = DukaanSaathiAgent(instructions=instructions, room=ctx.room, state_ref=state_ref)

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
            if msg["language"] in REC_LANG_MAP:
                state_ref["detected_language"] = msg["language"]
        elif mtype == "sync_cart" and isinstance(msg.get("cart"), list):
            state_ref["cart"] = msg["cart"]
        elif mtype == "set_customer" and msg.get("customer_id"):
            state_ref["customer_id"] = int(msg["customer_id"])
            if msg.get("name"):
                state_ref["customer_name"] = str(msg["name"])
            state_ref["customer_confirmed"] = True
        elif mtype == "upi_paid":
            state_ref["cart"] = []
            paid_amt = msg.get("amount", 0)
            session.generate_reply(
                user_input=f"[SYSTEM: Razorpay UPI payment of ₹{paid_amt} SUCCEEDED. Warmly thank {state_ref.get('customer_name', 'the customer')} in one short sentence.]"
            )

    await session.start(agent=agent, room=ctx.room)


if __name__ == "__main__":
    os.environ.setdefault("LIVEKIT_URL", settings.LIVEKIT_URL)
    os.environ.setdefault("LIVEKIT_API_KEY", settings.LIVEKIT_API_KEY)
    os.environ.setdefault("LIVEKIT_API_SECRET", settings.LIVEKIT_API_SECRET)
    cli.run_app(WorkerOptions(entrypoint_fnc=entrypoint))
