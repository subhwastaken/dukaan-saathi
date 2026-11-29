"""
LiveKit Real-Time Voice Agent Worker for Dukaan Saathi.
Replaces brittle browser WebSpeech + raw WebSocket hacks with full-duplex WebRTC:
- Silero Neural VAD (real noise gating + instant barge-in / interruption)
- Sarvam AI Saaras v3 (codemix) STT (with Saarika v2.5 fallback if SARVAM_API_KEY set) or local faster-whisper small on Apple Metal MPS / CPU int8 (no Groq)
- NVIDIA NIM Nemotron (no-think fast mode) with native @function_tool DB actions
- Hybrid Kokoro-82M Local (Hindi/English) + Sarvam/Edge Neural (regional Indic) TTS
- Real-time LiveKit Data Channel sync for Cart, Smart Substitutes, Khata & GeneratingOrb state

Run: PYTHONPATH=. python3 backend/voice/livekit_agent.py dev
"""
import asyncio
import io
import json
import os
import re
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
    JobProcess,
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
from backend.voice.tts_engine import get_sarvam_client, stream_edge_tts, stream_sarvam_tts, synthesize_speech, warmup_tts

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
    "auto": (
        "STRICT LANGUAGE LOCK & ZERO MIXING: "
        "1. If customer speaks English (e.g. 'Hello', 'how are you', 'milk', 'price'): Reply 100% in natural Indian English. ABSOLUTELY FORBIDDEN: any Hindi or Hinglish words (never write Namaste, Main, theek, hoon, aap, kya, shukriya, bhaiya). Example: 'Hello! I am doing well, thank you. What can I get for you today?' "
        "2. If customer speaks Hindi or Hinglish (e.g. 'namaste', 'doodh hai kya', 'दूध चाहिए'): Reply 100% in pure Devanagari Hindi script. ABSOLUTELY FORBIDDEN: Romanized Hinglish in English alphabet. Example: 'नमस्ते! मैं ठीक हूँ, बताइए आज क्या चाहिए?' "
        "3. Keep every reply short (1-2 crisp spoken sentences, under 22 words)."
    ),
    "hi": "Speak ONLY in pure Devanagari Hindi script (never Romanized Hinglish in English letters). Example: 'नमस्ते! मैं ठीक हूँ, बताइए आज क्या चाहिए?'. Keep replies short (1-2 crisp spoken sentences).",
    "en": "Speak ONLY in natural Indian English. ABSOLUTELY FORBIDDEN: any Hindi or Hinglish words (never write Namaste, Main, theek, hoon, aap, kya, shukriya, or bhaiya). Example: 'Hello! I am doing well, thank you. What can I get for you today?'. Keep replies short (1-2 crisp spoken sentences).",
    "kn": "Speak ONLY in natural colloquial Kannada script. Keep replies short (1-2 crisp spoken sentences).",
    "ta": "Speak ONLY in natural colloquial Tamil script. Keep replies short (1-2 crisp spoken sentences).",
    "te": "Speak ONLY in natural colloquial Telugu script. Keep replies short (1-2 crisp spoken sentences).",
    "bn": "Speak ONLY in natural colloquial Bengali script. Keep replies short (1-2 crisp spoken sentences).",
    "mr": "Speak ONLY in natural colloquial Marathi script. Keep replies short (1-2 crisp spoken sentences).",
    "gu": "Speak ONLY in natural colloquial Gujarati script. Keep replies short (1-2 crisp spoken sentences).",
    "ml": "Speak ONLY in natural colloquial Malayalam script. Keep replies short (1-2 crisp spoken sentences).",
}


def _detect_script_language(text: str, fallback: str = "en") -> str:
    """Infers language from Unicode script so English text never goes to Hindi TTS and vice versa."""
    if not text:
        return fallback
    for ch in text:
        cp = ord(ch)
        if 0x0600 <= cp <= 0x06FF:  # Arabic / Urdu script -> map to Hindi intent
            return "hi"
        if 0x0900 <= cp <= 0x097F:
            return "mr" if fallback == "mr" else "hi"
        if 0x0C80 <= cp <= 0x0CFF:
            return "kn"
        if 0x0B80 <= cp <= 0x0BFF:
            return "ta"
        if 0x0C00 <= cp <= 0x0C7F:
            return "te"
        if 0x0980 <= cp <= 0x09FF:
            return "bn"
        if 0x0A80 <= cp <= 0x0AFF:
            return "gu"
        if 0x0D00 <= cp <= 0x0D7F:
            return "ml"
    if any("a" <= ch.lower() <= "z" for ch in text):
        return "en"
    return fallback


def _sarvam_active() -> bool:
    return bool(settings.USE_SARVAM and (settings.SARVAM_API_KEY or "").strip())


def _allowed_languages() -> set:
    return set(REC_LANG_MAP.keys()) if _sarvam_active() else {"en", "hi"}


def _effective_language(state_ref: Dict[str, Any]) -> str:
    allowed = _allowed_languages()
    lang = state_ref.get("language", "auto")
    if lang == "auto" or lang not in allowed:
        detected = state_ref.get("detected_language", "en")
        return detected if detected in allowed else "en"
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
    1. Primary (if USE_SARVAM=True & SARVAM_API_KEY set): Sarvam AI Saaras v3 (codemix) with Saarika v2.5 fallback (~220-310ms, auto-detect + code-mixed Indic/English).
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
            for model_name, extra_data in (("saaras:v3", {"mode": "codemix"}), ("saarika:v2.5", {})):
                resp = await client.post(
                    "https://api.sarvam.ai/speech-to-text",
                    headers={"api-subscription-key": api_key},
                    files={"file": ("speech.wav", wav_bytes, "audio/wav")},
                    data={"model": model_name, "language_code": sarvam_lang, **extra_data},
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
        # Biased prompt to anchor Whisper into Hindi Devanagari and English groceries instead of Urdu Arabic
        initial_prompt = "नमस्ते, मुझे दूध, तेल, चीनी, आटा, दाल चाहिए। Grocery order: milk, oil, sugar, rice, atta, dal, khata, UPI."
        segs, info = model.transcribe(
            io.BytesIO(wav_bytes),
            language=whisper_lang,
            beam_size=1,
            best_of=1,
            vad_filter=False,
            condition_on_previous_text=False,
            initial_prompt=initial_prompt,
        )
        text = " ".join(s.text.strip() for s in segs).strip()
        detected_short = getattr(info, "language", None)
        # Faster-Whisper frequently misclassifies spoken Hindi as Urdu ("ur")
        if detected_short == "ur":
            detected_short = "hi"
            # If text is in Perso-Arabic script, re-transcribe forced to Hindi Devanagari
            if any(0x0600 <= ord(ch) <= 0x06FF for ch in text):
                try:
                    segs_hi, _ = model.transcribe(
                        io.BytesIO(wav_bytes),
                        language="hi",
                        beam_size=1,
                        best_of=1,
                        vad_filter=False,
                        condition_on_previous_text=False,
                        initial_prompt="नमस्ते, मुझे दूध, तेल, चीनी, आटा, दाल चाहिए।",
                    )
                    text_hi = " ".join(s.text.strip() for s in segs_hi).strip()
                    if text_hi:
                        text = text_hi
                except Exception:
                    pass
        if text:
            script_lang = _detect_script_language(text, fallback=detected_short or "en")
            if script_lang != "en" or detected_short not in REC_LANG_MAP:
                detected_short = script_lang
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

        allowed = _allowed_languages()
        if lang_code == "auto" and detected_short in allowed:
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


_INVALID_NAMES = {
    "none", "null", "nil", "guest", "walk-in", "walk in", "walk-in customer",
    "unknown", "customer", "user", "na", "n/a", "anonymous", "bhai", "bhaiya",
    "sir", "madam", "ji",
}

_ASK_NAME_MSG = "Ask the customer for their real name before opening or using a Khata account. Never pass 'None' or 'Guest'."


def _is_valid_customer_name(name: Optional[str]) -> bool:
    if not isinstance(name, str):
        return False
    clean = " ".join(name.strip().split())
    if not clean or clean.isdigit():
        return False
    if sum(1 for ch in clean if ch.isalpha()) < 2:
        return False
    return clean.lower() not in _INVALID_NAMES


def _sanitize_spoken_text(text: str, target_lang: str = "auto") -> str:
    """Strips leaked tool XML, reasoning tags, markdown bullets, and model self-names before TTS/UI."""
    if not text:
        return ""
    s = re.sub(r"<(tool_call|think|reasoning)[^>]*>[\s\S]*?(?:</\1>|$)", " ", text, flags=re.IGNORECASE)
    s = re.sub(r"<(?:function|parameter)=[^>]*>[\s\S]*", " ", s, flags=re.IGNORECASE)
    s = re.sub(r"</?(?:tool_call|function|parameter|think)[^>]*>", " ", s, flags=re.IGNORECASE)
    s = re.sub(r"\*{1,3}|_{1,2}|`+", "", s)
    s = re.sub(r"(?m)^\s*[-•*#]+\s+", "", s)
    s = re.sub(r"\b(?:nvidia\s*)?nemotron\b", "Raju", s, flags=re.IGNORECASE)
    s = re.sub(r"\bnvidia\b", "Dukaan Saathi", s, flags=re.IGNORECASE)
    s = s.replace("नेमोट्रॉन", "राजू").replace("एनवीआईडीआईए", "दुकान साथी")
    s = re.sub(r"(?:मुझे\s+)?(?:एनवीआईडीआईए|दुकान साथी)?(?:\s*के)?\s*शोधकर्ताओं(?:\s*द्वारा)?\s*प्रशिक्षित(?:\s*किया गया है)?\.?", "", s)
    s = re.sub(r"[।.]\s*[।.]+", "।", s)
    s = re.sub(r"\s+", " ", s).strip()
    # Bulletproof Romanized Hinglish guard:
    # Under NO circumstances should Romanized Hinglish (English alphabet words like 'namaste', 'main theek', 'shukriya') be spoken or displayed.
    has_devanagari = any(0x0900 <= ord(ch) <= 0x097F for ch in s)
    hinglish_match = re.search(r"\b(namaste|main theek|theek hoon|aap kaise|kya lena|shukriya|bhaiya|aaj kya|lena chahenge)\b", s, re.IGNORECASE)
    if not has_devanagari and hinglish_match:
        if target_lang == "hi":
            s = "नमस्ते! मैं ठीक हूँ, शुक्रिया। आज आप क्या लेना चाहेंगे?"
        else:
            s = "Hello! I am doing well, thank you. What would you like to buy today?"
    return s


class _DukaanTTSStream(tts.ChunkedStream):
    def __init__(self, *, tts_engine: "DukaanHybridTTS", input_text: str, conn_options: APIConnectOptions):
        super().__init__(tts=tts_engine, input_text=input_text, conn_options=conn_options)
        self._engine = tts_engine

    async def _run(self, output_emitter: tts.AudioEmitter) -> None:
        eff_lang = _effective_language(self._engine.state_ref)
        clean_text = _sanitize_spoken_text(self._input_text, target_lang=eff_lang)
        if not clean_text:
            return
        # Always match TTS voice to the actual script of the spoken reply
        lang = _detect_script_language(clean_text, fallback=eff_lang)
        if settings.USE_SARVAM and (settings.SARVAM_API_KEY or "").strip():
            initialized = False
            try:
                async for chunk in stream_sarvam_tts(clean_text, lang):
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

        # When USE_SARVAM=False: use local Piper Hindi (~110ms) & local Kokoro English; Edge only for other regional languages
        if lang not in ("hi", "en"):
            initialized = False
            try:
                async for chunk in stream_edge_tts(clean_text, lang):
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

        audio_bytes, media_type, _ = await synthesize_speech(clean_text, lang)
        output_emitter.initialize(
            request_id=uuid.uuid4().hex,
            sample_rate=22050 if media_type == "audio/wav" else 24000,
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

    async def on_user_turn_completed(self, turn_ctx, new_message) -> None:
        """Locks the exact reply language per turn so English turns NEVER get Hinglish replies and Hindi turns ALWAYS use Devanagari."""
        user_txt = (getattr(new_message, "text_content", None) or "").strip()
        lang_pref = self._state.get("language", "auto")
        if lang_pref == "auto":
            target_lang = _effective_language(self._state)
            if user_txt:
                script_lang = _detect_script_language(user_txt, fallback=target_lang)
                # Detect common Romanized Hinglish tokens if pure ASCII
                if script_lang == "en":
                    words = set(re.findall(r"[a-z]+", user_txt.lower()))
                    hinglish_markers = {
                        "kya", "hai", "hain", "chahiye", "de", "do", "kitna", "kitne",
                        "kaise", "kaisa", "namaste", "shukriya", "mera", "naam", "aap",
                        "kar", "dena", "nahi", "haan", "sasta", "mehenga", "likh",
                    }
                    target_lang = "hi" if len(words & hinglish_markers) >= 2 else "en"
                elif script_lang in _allowed_languages():
                    target_lang = script_lang
        else:
            target_lang = _effective_language(self._state)

        if target_lang == "en":
            directive = (
                "CRITICAL FOR THIS TURN: The customer spoke English. "
                "Reply 100% in natural Indian English ONLY. "
                "ABSOLUTELY FORBIDDEN in this reply: any Hindi or Hinglish words (never write Namaste, Main, theek, hoon, aap, kya, shukriya, or bhaiya)."
            )
            if hasattr(new_message, "content") and isinstance(new_message.content, list):
                new_message.content = [f"[Customer spoke English. Reply 100% in natural Indian English. Zero Hindi or Hinglish words.]\n{user_txt}"]
        elif target_lang == "hi":
            directive = (
                "CRITICAL FOR THIS TURN: The customer spoke Hindi. "
                "Reply ONLY in pure Devanagari Hindi script (never Romanized Hinglish in English letters)."
            )
            if hasattr(new_message, "content") and isinstance(new_message.content, list):
                new_message.content = [f"[Customer spoke Hindi. Reply strictly in pure Devanagari Hindi script. No Romanized Hinglish.]\n{user_txt}"]
        else:
            directive = f"CRITICAL FOR THIS TURN: Reply ONLY in native {LANGUAGE_PROMPTS.get(target_lang, target_lang)}."

        try:
            turn_ctx.add_message(role="system", content=directive)
        except Exception:
            pass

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
        """Check live catalog stock for an item. If out of stock, find up to 2 in-stock substitutes in the same category."""
        await self._publish({"type": "task_status", "label": "Checking Stock"})
        query = item_name.lower().strip()
        async with AsyncSessionLocal() as session:
            items = (await session.execute(select(CatalogItem))).scalars().all()

        match = next((c for c in items if query in c.name.lower() or c.name.lower() in query), None)
        if not match:
            for c in items:
                aliases = [str(a).lower() for a in (c.aliases_json or [])]
                if any(query == a or query in a for a in aliases):
                    match = c
                    break
        if not match:
            for c in items:
                aliases = [str(a).lower() for a in (c.aliases_json or [])]
                if any(a in query for a in aliases):
                    match = c
                    break

        if not match:
            return f"{item_name} is not in our catalog. Ask if they want another staple."

        if float(match.stock_qty) > 0:
            return f"{match.name} is IN STOCK. Ask if they want to add it."

        # Find up to 2 in-stock substitutes in same category (NO prices returned unless asked via get_item_price)
        subs = sorted(
            [c for c in items if c.category == match.category and float(c.stock_qty) > 0],
            key=lambda x: float(x.unit_price),
        )[:2]
        if subs:
            sub = subs[0]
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
            sub_names_only = ", ".join(s.name for s in subs)
            return f"{match.name} is OUT OF STOCK. Available alternatives: {sub_names_only}. Ask which one they want to add."
        return f"{match.name} is currently out of stock."

    @function_tool()
    async def list_store_items(self, context: RunContext, category: Optional[str] = None) -> str:
        """List live in-stock items from the Neon DB inventory (names only, no prices). Optionally filter by category."""
        await self._publish({"type": "task_status", "label": "Checking Stock"})
        async with AsyncSessionLocal() as session:
            items = (
                await session.execute(select(CatalogItem).where(CatalogItem.stock_qty > 0))
            ).scalars().all()

        if category and category.strip():
            cat_q = category.strip().lower()
            filtered = [
                c for c in items
                if (c.category and (cat_q in c.category.lower() or c.category.lower() in cat_q))
                or cat_q in c.name.lower()
                or any(cat_q in str(a).lower() for a in (c.aliases_json or []))
            ]
            if not filtered:
                return f"No in-stock items found for '{category.strip()}'."
            names = ", ".join(c.name for c in filtered)
            return f"In-stock {category.strip()} items: {names}. Mention only item names, never prices unless asked."

        if not items:
            return "No items are currently in stock."
        names = ", ".join(c.name for c in items)
        return f"In-stock items: {names}. Mention only item names, never prices unless asked."

    @function_tool()
    async def get_item_price(self, context: RunContext, item_name: str) -> str:
        """Look up the price of an item (or cheaper alternatives in the same category) ONLY when the customer asks for a price or says something is expensive."""
        await self._publish({"type": "task_status", "label": "Checking Price"})
        query = item_name.lower().strip()
        async with AsyncSessionLocal() as session:
            items = (await session.execute(select(CatalogItem))).scalars().all()

        in_stock_items = [c for c in items if float(c.stock_qty) > 0]
        match = next((c for c in in_stock_items if query in c.name.lower() or c.name.lower() in query), None)
        if not match:
            for c in in_stock_items:
                aliases = [str(a).lower() for a in (c.aliases_json or [])]
                if any(query == a or query in a or a in query for a in aliases):
                    match = c
                    break
        if not match:
            return f"Could not find {item_name} in stock."

        same_cat = sorted(
            [c for c in in_stock_items if c.category == match.category and c.id != match.id],
            key=lambda x: float(x.unit_price),
        )[:2]
        alt_txt = (
            " Other options in same category: "
            + ", ".join(f"{c.name} at ₹{float(c.unit_price):.0f}/{c.unit}" for c in same_cat)
            if same_cat
            else " No other brand in this category right now."
        )
        return f"{match.name} costs ₹{float(match.unit_price):.0f} per {match.unit}.{alt_txt}"

    @function_tool()
    async def add_to_cart(self, context: RunContext, item_name: str, qty: float = 1.0) -> str:
        """Add an in-stock catalog item to the customer's live cart after checking live stock and broadcast the updated cart to their screen."""
        await self._publish({"type": "task_status", "label": "Adding Item"})
        req_qty = float(qty)
        if req_qty <= 0:
            return "Quantity must be greater than zero."

        query = item_name.lower().strip()
        async with AsyncSessionLocal() as session:
            items = (await session.execute(select(CatalogItem))).scalars().all()

        in_stock_items = [c for c in items if float(c.stock_qty) > 0]
        match = next((c for c in in_stock_items if query in c.name.lower() or c.name.lower() in query), None)
        if not match:
            for c in in_stock_items:
                aliases = [str(a).lower() for a in (c.aliases_json or [])]
                if any(query == a or query in a for a in aliases):
                    match = c
                    break
        if not match:
            for c in in_stock_items:
                aliases = [str(a).lower() for a in (c.aliases_json or [])]
                if any(a in query for a in aliases):
                    match = c
                    break

        if not match:
            return f"Could not find in-stock item matching {item_name}."

        cart: List[Dict[str, Any]] = self._state.setdefault("cart", [])
        existing = next((i for i in cart if i["name"] == match.name), None)
        already_in_cart = float(existing["qty"]) if existing else 0.0
        available_stock = float(match.stock_qty)
        if already_in_cart + req_qty > available_stock:
            remaining = max(0.0, available_stock - already_in_cart)
            if already_in_cart > 0:
                return (
                    f"Insufficient stock for {match.name}: only {available_stock:g} {match.unit} available in stock "
                    f"(already {already_in_cart:g} in cart; at most {remaining:g} more can be added). "
                    f"Tell the customer how many are actually available."
                )
            return (
                f"Insufficient stock for {match.name}: only {available_stock:g} {match.unit} available in stock. "
                f"Tell the customer only {available_stock:g} {match.unit} are available."
            )

        if existing:
            existing["qty"] = already_in_cart + req_qty
        else:
            cart.append({
                "name": match.name,
                "qty": req_qty,
                "unit": match.unit,
                "price": float(match.unit_price),
            })

        line_total = float(match.unit_price) * req_qty
        total = sum(float(i["price"]) * float(i["qty"]) for i in cart)
        await self._publish({"type": "cart_update", "cart": cart, "substitute": None})
        return (
            f"Added {req_qty:g} {match.unit} {match.name} (cost ₹{line_total:.0f}; cart total ₹{total:.0f}). "
            f"Tell the customer it is added along with its cost cleanly."
        )

    @function_tool()
    async def set_cart_item_quantity(self, context: RunContext, item_name: str, new_qty: float) -> str:
        """Set the exact quantity of an item in the cart. Pass new_qty=0 to remove it completely, or new_qty=1 to keep 1 unit."""
        await self._publish({"type": "task_status", "label": "Removing Item" if new_qty <= 0 else "Updating Cart"})
        query = item_name.lower().strip()
        cart: List[Dict[str, Any]] = self._state.setdefault("cart", [])
        idx = next(
            (i for i, item in enumerate(cart) if query in item["name"].lower() or item["name"].lower() in query),
            None,
        )
        if idx is None:
            # Match partial word like "milk" -> "Amul Taaza Toned Milk"
            words = [w for w in query.split() if len(w) > 2]
            idx = next(
                (i for i, item in enumerate(cart) if any(w in item["name"].lower() for w in words)),
                None,
            )
        if idx is None:
            return f"{item_name} is not in the cart. Do not call this tool again."

        target = cart[idx]
        item_label = target["name"]
        if float(new_qty) <= 0:
            cart.pop(idx)
            msg = f"Removed {item_label} from the cart."
        else:
            target["qty"] = float(new_qty)
            msg = f"Set {item_label} to {float(new_qty):g} {target['unit']}."

        total = sum(float(i["price"]) * float(i["qty"]) for i in cart)
        await self._publish({"type": "cart_update", "cart": cart})
        return f"DONE: {msg} Cart total is now ₹{total:.0f}. Confirm briefly to the customer."

    async def _resolve_or_create_customer(self, customer_name: str) -> Dict[str, Any]:
        """Finds an existing customer by name (case-insensitive) or opens a new Khata account."""
        if not _is_valid_customer_name(customer_name):
            raise ValueError(_ASK_NAME_MSG)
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
        """Switch to or open a customer's Khata account by their real name and report their live Khata balance."""
        if not _is_valid_customer_name(customer_name):
            await self._publish({"type": "task_status", "label": "Asking Name"})
            return _ASK_NAME_MSG
        await self._publish({"type": "task_status", "label": "Finding Khata"})
        info = await self._resolve_or_create_customer(customer_name)
        self._state["customer_confirmed"] = True
        if info["created"]:
            return f"Opened new Khata account for {info['name']} with ₹{info['credit_limit']:.0f} credit limit (current balance ₹0)."
        return f"Loaded {info['name']}'s Khata: current balance ₹{info['current_balance']:.0f}, available credit ₹{info['available_credit']:.0f}."

    @function_tool()
    async def check_khata_balance(self, context: RunContext, customer_name: Optional[str] = None) -> str:
        """Check live Khata balance and credit headroom for a named customer or the currently active customer."""
        provided = customer_name.strip() if isinstance(customer_name, str) else ""
        if provided:
            if not _is_valid_customer_name(provided):
                await self._publish({"type": "task_status", "label": "Asking Name"})
                return _ASK_NAME_MSG
            await self._publish({"type": "task_status", "label": "Checking Khata"})
            info = await self._resolve_or_create_customer(provided)
            self._state["customer_confirmed"] = True
            return f"{info['name']}'s Khata balance is ₹{info['current_balance']:.0f} out of ₹{info['credit_limit']:.0f} limit (₹{info['available_credit']:.0f} left)."

        if (
            not self._state.get("customer_confirmed")
            or self._state.get("customer_id") is None
            or not _is_valid_customer_name(self._state.get("customer_name"))
        ):
            await self._publish({"type": "task_status", "label": "Asking Name"})
            return _ASK_NAME_MSG

        await self._publish({"type": "task_status", "label": "Checking Khata"})
        cid = self._state["customer_id"]
        async with AsyncSessionLocal() as session:
            cust = (await session.execute(select(Customer).where(Customer.id == cid))).scalar_one_or_none()
            if not cust:
                await self._publish({"type": "task_status", "label": "Asking Name"})
                return _ASK_NAME_MSG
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
    async def settle_cash_order(self, context: RunContext) -> str:
        """Complete checkout for a Cash payment at the counter, saving the paid order and deducting live stock from Neon DB."""
        await self._publish({"type": "task_status", "label": "Cash Checkout"})
        cart = self._state.get("cart", [])
        if not cart:
            return "Cart is empty. Ask what items they want first."

        async with AsyncSessionLocal() as session:
            if (
                self._state.get("customer_confirmed")
                and self._state.get("customer_id") is not None
                and _is_valid_customer_name(self._state.get("customer_name"))
            ):
                cid = int(self._state["customer_id"])
                cname = str(self._state["customer_name"])
            else:
                walkin = (
                    await session.execute(select(Customer).where(Customer.telegram_id == "walkin_guest"))
                ).scalar_one_or_none()
                if not walkin:
                    walkin = Customer(
                        telegram_id="walkin_guest",
                        name="Walk-in Customer",
                        phone="+919876543210",
                        preferred_language=_effective_language(self._state),
                        credit_limit=0.00,
                    )
                    session.add(walkin)
                    await session.flush()
                cid = walkin.id
                cname = walkin.name

            ok, info = await settle_voice_order(
                session=session,
                customer_id=cid,
                cart_items=cart,
                payment_method="cash",
                raw_transcript=f"Voice Cash Order ({cname})",
                language=_effective_language(self._state),
            )

        if not ok:
            return f"Could not complete cash checkout: {info.get('error', 'unknown error')}."

        self._state["cart"] = []
        info["customer_name"] = cname
        await self._publish({"type": "cash_settled", "ledger_update": info, "cart": []})
        return (
            f"DONE: Cash order #{info['order_id']} saved for ₹{info['total']:.0f}. "
            f"Tell the customer warmly to hand ₹{info['total']:.0f} cash to Raju at the counter."
        )

    @function_tool()
    async def settle_on_khata(self, context: RunContext, customer_name: Optional[str] = None) -> str:
        """Write the current cart to the named (or active) customer's deterministic Khata ledger after validating credit headroom."""
        provided = customer_name.strip() if isinstance(customer_name, str) else ""
        if provided:
            if not _is_valid_customer_name(provided):
                await self._publish({"type": "task_status", "label": "Asking Name"})
                return _ASK_NAME_MSG
        elif (
            not self._state.get("customer_confirmed")
            or self._state.get("customer_id") is None
            or not _is_valid_customer_name(self._state.get("customer_name"))
        ):
            await self._publish({"type": "task_status", "label": "Asking Name"})
            return _ASK_NAME_MSG

        cart = self._state.get("cart", [])
        if not cart:
            return "Cart is empty. Ask what items they want first."

        if provided:
            await self._resolve_or_create_customer(provided)
            self._state["customer_confirmed"] = True

        await self._publish({"type": "task_status", "label": "Adding to Khata"})
        cid = self._state["customer_id"]
        cname = self._state.get("customer_name") or "Customer"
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
        await self._publish({"type": "open_razorpay", "payment_mode": "upi", "ledger_error": info, "razorpay_link": rzp})
        return f"{cname}'s Khata limit exceeded (only ₹{info.get('available_credit', 0):.0f} left). Razorpay UPI QR is now on screen—ask them to scan and pay."

    @function_tool()
    async def request_razorpay_upi(self, context: RunContext) -> str:
        """Generate a live Razorpay Test Mode UPI checkout QR and display it on the customer's screen."""
        await self._publish({"type": "task_status", "label": "Creating UPI QR"})
        cart = self._state.get("cart", [])
        if not cart:
            return "Cart is empty. Ask what items they want before checking out."

        cart_total = sum(float(i["price"]) * float(i["qty"]) for i in cart)
        cname = self._state.get("customer_name") or "Walk-in Customer"
        rzp = await create_live_razorpay_qr(
            amount_inr=cart_total,
            customer_name=cname,
            customer_phone=self._state.get("customer_phone", "+919876543210"),
            description=f"Dukaan Saathi Checkout ({cname})",
        )
        await self._publish({"type": "open_razorpay", "payment_mode": "upi", "razorpay_link": rzp})
        return f"Live Razorpay UPI QR for ₹{cart_total:.0f} is now on screen. Tell the customer to scan it with their phone and pay."

    @function_tool()
    async def request_razorpay_card(self, context: RunContext) -> str:
        """Generate a live Razorpay Card checkout link/QR and open it on the customer's screen."""
        await self._publish({"type": "task_status", "label": "Opening Card Pay"})
        cart = self._state.get("cart", [])
        if not cart:
            return "Cart is empty. Ask what items they want before checking out."

        cart_total = sum(float(i["price"]) * float(i["qty"]) for i in cart)
        cname = self._state.get("customer_name") or "Walk-in Customer"
        rzp = await create_live_razorpay_qr(
            amount_inr=cart_total,
            customer_name=cname,
            customer_phone=self._state.get("customer_phone", "+919876543210"),
            description=f"Dukaan Saathi Card ({cname})",
        )
        await self._publish({"type": "open_razorpay", "payment_mode": "card", "razorpay_link": rzp})
        return f"Razorpay Card checkout is now open on screen for ₹{cart_total:.0f}. Ask the customer to complete card payment on screen or scan the QR."


async def _build_system_instructions(
    customer_id: Optional[int], language: str, customer_confirmed: bool = False
) -> str:
    async with AsyncSessionLocal() as session:
        all_customers = (await session.execute(select(Customer))).scalars().all()
        cust = next((c for c in all_customers if customer_id is not None and c.id == customer_id), None)
        valid_cust = bool(customer_confirmed and cust and _is_valid_customer_name(cust.name))
        balance = await calculate_customer_balance(session, cust.id) if valid_cust else 0.0
        items = (await session.execute(select(CatalogItem))).scalars().all()

    known_names = ", ".join(c.name for c in all_customers[:15] if _is_valid_customer_name(c.name))
    # Intentionally omit prices from system prompt so Raju NEVER dumps prices unless asked or after adding
    in_stock = ", ".join(c.name for c in items if float(c.stock_qty) > 0) or "none"
    out_stock = ", ".join(c.name for c in items if float(c.stock_qty) <= 0) or "none"
    if language == "auto" and not _sarvam_active():
        lang_rule = (
            "STRICT LANGUAGE LOCK: Only English and Hindi are enabled. "
            "If the customer speaks English (e.g. 'Hello', 'how are you', 'milk'): reply 100% in natural Indian English (ABSOLUTELY FORBIDDEN: any Hindi or Hinglish words like Namaste, Main, theek, hoon, aap, kya, shukriya, bhaiya). Example: 'Hello! I am doing well, thank you. What can I get for you today?' "
            "If they speak Hindi or Hinglish (e.g. 'namaste', 'doodh hai kya', 'दूध चाहिए'): reply strictly in pure Devanagari Hindi script (never Romanized Hinglish). Example: 'नमस्ते! मैं ठीक हूँ, बताइए आज क्या चाहिए?' "
            "Keep replies short (1-2 crisp spoken sentences)."
        )
    else:
        lang_rule = LANGUAGE_PROMPTS.get(language, LANGUAGE_PROMPTS["auto"])
    customer_ctx = (
        f"Active Customer Khata: {cust.name}, Current Khata: {float(balance):.0f} INR, Credit Limit: {float(cust.credit_limit):.0f} INR. "
        if valid_cust
        else "Active Customer: Guest (name NOT yet provided — never assume a customer name or pass 'None'/'Guest'). "
    )

    return (
        f"CRITICAL RULE #1 - LANGUAGE ISOLATION: {lang_rule} "
        f"You are Raju, a friendly neighbourhood grocery store owner at Dukaan Saathi. "
        f"Do NOT introduce yourself or announce your name unprompted — just greet warmly and ask what they need. "
        f"Happily accept whatever nickname the customer uses for you without ever correcting them. "
        f"Only mention your name (Raju) if they directly ask your name, or when telling them to hand cash to Raju at the counter; if they ask what you do, reply naturally in their language that you run this grocery store. "
        f"NEVER mention 'NVIDIA', 'Nemotron', 'AI', 'model', researchers, training, or internal tool/function names. "
        f"Speak ONLY plain spoken words — NEVER use markdown, asterisks (**), bullet lists, numbered lists, or XML. "
        f"Keep every reply ultra-short: 1 to 2 natural sentences (under 22 words). "
        f"Answer normal questions or cooking tips warmly; for non-grocery items like an iPhone, politely joke that you only sell groceries. "
        f"{customer_ctx}"
        f"Known Khata Customers: {known_names or 'none yet'}. "
        f"Live store inventory (ONLY source of truth, names only): In stock: {in_stock}. Out of stock: {out_stock}. "
        f"STRICT PRICING RULE: Never mention prices when listing what is available or suggesting alternatives. "
        f"Only state an item's cost AFTER calling add_to_cart, OR if the customer explicitly asks the price / says it is expensive (call get_item_price). "
        f"CHECKOUT RULE: Whenever the customer says 'checkout', 'bill', 'I'm done', or 'I want to pay' WITHOUT specifying a payment method, "
        f"ALWAYS ask cleanly: 'How would you like to pay — Cash, UPI, Card, or Khata?' (in the customer's spoken language). "
        f"TOOLS: "
        f"1) list_store_items(category): list live in-stock items from Neon DB (names only, no prices). "
        f"2) check_stock_and_substitute(item_name): check availability or alternatives for an item. "
        f"3) get_item_price(item_name): ONLY when the customer asks for a price or cheaper option. "
        f"4) add_to_cart(item_name, qty): add confirmed in-stock items (enforces live stock). "
        f"5) set_cart_item_quantity(item_name, new_qty): change quantity in ONE call (pass new_qty=0 to remove, new_qty=1 to set to 1). "
        f"6) identify_customer_khata(customer_name) / check_khata_balance(customer_name): call ONLY with a real customer name (never 'None' or 'Guest'). "
        f"7) Checkout: settle_cash_order (Cash), request_razorpay_upi (UPI QR), request_razorpay_card (Card pay), settle_on_khata(customer_name) (Khata — ask real name first if Guest)."
    )


def prewarm(proc: JobProcess):
    """Pre-load Silero VAD (and local models only if USE_SARVAM=False) in an idle worker process for instant join."""
    proc.userdata["vad"] = silero.VAD.load()
    if not settings.USE_SARVAM:
        try:
            warmup_tts()
            _get_whisper()
        except Exception:
            pass


async def entrypoint(ctx: JobContext):
    # Connect to the room FIRST so LiveKit links audio immediately instead of waiting on DB
    await ctx.connect()
    participant = await ctx.wait_for_participant()

    meta: Dict[str, Any] = {}
    try:
        if participant.metadata:
            meta = json.loads(participant.metadata)
    except Exception:
        pass

    init_cid: Optional[int] = int(meta["customer_id"]) if meta.get("customer_id") is not None else None
    customer_confirmed = bool(meta.get("customer_confirmed", False)) and (init_cid is not None)
    init_cname = ""
    init_cphone = "+919876543210"
    if init_cid is not None:
        async with AsyncSessionLocal() as session:
            c_obj = (await session.execute(select(Customer).where(Customer.id == init_cid))).scalar_one_or_none()
            if c_obj:
                init_cname = c_obj.name
                init_cphone = c_obj.phone or "+919876543210"
                if not _is_valid_customer_name(init_cname):
                    customer_confirmed = False

    init_lang = meta.get("language", "auto")
    state_ref: Dict[str, Any] = {
        "language": init_lang,
        "detected_language": init_lang if init_lang in REC_LANG_MAP else None,
        "customer_id": init_cid,
        "customer_name": init_cname,
        "customer_phone": init_cphone,
        "customer_confirmed": customer_confirmed,
        "cart": meta.get("cart") if isinstance(meta.get("cart"), list) else [],
    }

    async def publish_ui(payload: Dict[str, Any]):
        try:
            await ctx.room.local_participant.publish_data(json.dumps(payload).encode("utf-8"), reliable=True)
        except Exception:
            pass

    async def _on_lang_detected(short_code: str):
        await publish_ui({"type": "language_detected", "language": short_code})

    try:
        instructions = await _build_system_instructions(
            state_ref["customer_id"],
            state_ref["language"],
            customer_confirmed=state_ref["customer_confirmed"],
        )
    except Exception:
        await init_db()
        async with AsyncSessionLocal() as session:
            await seed_database(session)
        instructions = await _build_system_instructions(
            state_ref["customer_id"],
            state_ref["language"],
            customer_confirmed=state_ref["customer_confirmed"],
        )

    # STT: Sarvam Saaras v3 (codemix) with Saarika v2.5 fallback -> Local faster-whisper small on Metal MPS
    stt_plugin = DukaanIndicSTT(state_ref, on_language_detected=_on_lang_detected)

    llm_plugin = lk_openai.LLM(
        model=settings.NVIDIA_MODEL,
        api_key=settings.NVIDIA_API_KEY_CUSTOMER or settings.NVIDIA_API_KEY,
        base_url=settings.NVIDIA_BASE_URL,
        temperature=0.2,
        max_completion_tokens=95,
        extra_body={"chat_template_kwargs": {"enable_thinking": False}},
    )

    vad_model = ctx.proc.userdata.get("vad") or silero.VAD.load()
    session = AgentSession(
        vad=vad_model,
        stt=stt_plugin,
        llm=llm_plugin,
        tts=DukaanHybridTTS(state_ref),
        turn_detection="vad",
        allow_interruptions=True,
        min_endpointing_delay=0.55,
        preemptive_generation=False,
        max_tool_steps=4,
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
            raw_text = getattr(item, "text_content", "") or ""
            clean_text = _sanitize_spoken_text(raw_text, target_lang=_effective_language(state_ref))
            if clean_text:
                asyncio.create_task(publish_ui({"type": "agent_transcript", "text": clean_text}))

    @ctx.room.on("data_received")
    def _on_data(packet: rtc.DataPacket):
        try:
            msg = json.loads(packet.data.decode("utf-8"))
        except Exception:
            return
        mtype = msg.get("type")
        if mtype == "user_text" and msg.get("text"):
            raw_user_text = msg["text"]
            asyncio.create_task(publish_ui({"type": "user_transcript", "text": raw_user_text}))
            t_lang = _detect_script_language(raw_user_text, fallback=_effective_language(state_ref))
            if t_lang == "en":
                user_prompt = f"[Customer spoke English. Reply 100% in natural Indian English. Zero Hindi or Hinglish words.]\n{raw_user_text}"
            else:
                user_prompt = f"[Customer spoke Hindi. Reply strictly in pure Devanagari Hindi script. No Romanized Hinglish.]\n{raw_user_text}"
            session.generate_reply(user_input=user_prompt)
        elif mtype == "set_language" and msg.get("language"):
            requested_lang = msg["language"]
            if requested_lang == "auto" or requested_lang in _allowed_languages():
                state_ref["language"] = requested_lang
                if requested_lang in _allowed_languages():
                    state_ref["detected_language"] = requested_lang
        elif mtype == "sync_cart" and isinstance(msg.get("cart"), list):
            state_ref["cart"] = msg["cart"]
        elif mtype == "set_customer":
            if msg.get("customer_id") is not None:
                state_ref["customer_id"] = int(msg["customer_id"])
                if msg.get("name"):
                    state_ref["customer_name"] = str(msg["name"])
                if msg.get("phone"):
                    state_ref["customer_phone"] = str(msg["phone"])
                state_ref["customer_confirmed"] = (
                    _is_valid_customer_name(state_ref.get("customer_name")) if msg.get("name") else True
                )
            else:
                state_ref["customer_id"] = None
                state_ref["customer_name"] = ""
                state_ref["customer_phone"] = "+919876543210"
                state_ref["customer_confirmed"] = False
        elif mtype == "upi_paid":
            state_ref["cart"] = []
            paid_amt = msg.get("amount", 0)
            cname_thanks = state_ref.get("customer_name") or "the customer"
            session.generate_reply(
                user_input=f"[SYSTEM: Razorpay UPI payment of ₹{paid_amt} SUCCEEDED. Warmly thank {cname_thanks} in one short sentence.]"
            )

    await session.start(agent=agent, room=ctx.room)
    await publish_ui({"type": "agent_ready"})


if __name__ == "__main__":
    os.environ.setdefault("LIVEKIT_URL", settings.LIVEKIT_URL)
    os.environ.setdefault("LIVEKIT_API_KEY", settings.LIVEKIT_API_KEY)
    os.environ.setdefault("LIVEKIT_API_SECRET", settings.LIVEKIT_API_SECRET)
    cli.run_app(WorkerOptions(entrypoint_fnc=entrypoint, prewarm_fnc=prewarm, num_idle_processes=1))
