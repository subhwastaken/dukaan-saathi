"""
Hybrid Indic Voice Engine for Dukaan Saathi:
1. Primary (when USE_SARVAM=true and SARVAM_API_KEY set): Sarvam AI Bulbul v3 over a persistent keep-alive HTTP stream (/text-to-speech/stream, MP3 24kHz, ~285-350ms TTFA, LRU cached).
2. Local fallback for Hindi (hi) & English (en): Kokoro-82M ONNX (24kHz studio neural, OGG/Vorbis, 100% offline).
3. Zero-key neural fallback: Microsoft Edge HD Neural voices.
4. Emergency fallback: gTTS.
"""
import asyncio
import wave
from collections import OrderedDict
from io import BytesIO
from pathlib import Path
from typing import AsyncIterator, Optional, Tuple

import edge_tts
import httpx
import onnxruntime as ort
import soundfile as sf
from gtts import gTTS

from backend.config import settings

INDIC_NEURAL_VOICES = {
    "hi": "hi-IN-MadhurNeural",
    "en": "en-IN-PrabhatNeural",
    "kn": "kn-IN-GaganNeural",
    "ta": "ta-IN-ValluvarNeural",
    "te": "te-IN-MohanNeural",
    "bn": "bn-IN-BashkarNeural",
    "mr": "mr-IN-ManoharNeural",
    "gu": "gu-IN-NiranjanNeural",
    "ml": "ml-IN-MidhunNeural",
    "pa": "hi-IN-MadhurNeural",
}

SARVAM_LANG_MAP = {
    "hi": "hi-IN",
    "en": "en-IN",
    "kn": "kn-IN",
    "ta": "ta-IN",
    "te": "te-IN",
    "bn": "bn-IN",
    "mr": "mr-IN",
    "gu": "gu-IN",
    "ml": "ml-IN",
    "pa": "pa-IN",
}

_kokoro_instance = None
_kokoro_en_voice = None
_kokoro_load_failed = False
_piper_hi_voice = None
_piper_load_failed = False
_audio_cache: "OrderedDict[Tuple[str, str], Tuple[bytes, str, str]]" = OrderedDict()
_MAX_CACHE = 64
_sarvam_client: Optional[httpx.AsyncClient] = None
_sarvam_client_loop: Optional[asyncio.AbstractEventLoop] = None


def get_sarvam_client() -> httpx.AsyncClient:
    """Return a warm keep-alive AsyncClient bound to the active event loop."""
    global _sarvam_client, _sarvam_client_loop
    loop = asyncio.get_running_loop()
    if _sarvam_client is None or _sarvam_client.is_closed or _sarvam_client_loop is not loop:
        _sarvam_client = httpx.AsyncClient(
            timeout=8.0,
            limits=httpx.Limits(max_keepalive_connections=4, max_connections=8),
        )
        _sarvam_client_loop = loop
    return _sarvam_client


def _get_kokoro():
    global _kokoro_instance, _kokoro_en_voice, _kokoro_load_failed
    if _kokoro_instance is not None or _kokoro_load_failed:
        return _kokoro_instance

    model_dir = Path(settings.KOKORO_MODEL_DIR)
    model_path = model_dir / "kokoro-v1.0.onnx"
    voices_path = model_dir / "voices-v1.0.bin"
    if not model_path.exists() or not voices_path.exists():
        _kokoro_load_failed = True
        return None

    try:
        from kokoro_onnx import Kokoro
        sess_opts = ort.SessionOptions()
        sess_opts.intra_op_num_threads = 8
        sess_opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
        sess = ort.InferenceSession(
            str(model_path),
            sess_options=sess_opts,
            providers=["CPUExecutionProvider"],
        )
        _kokoro_instance = Kokoro.from_session(sess, str(voices_path))
        # Use hm_omega (Hindi Male voice) directly for authentic Indian English accent (not US/British)
        try:
            _kokoro_en_voice = _kokoro_instance.get_voice_style("hm_omega")
        except Exception:
            _kokoro_en_voice = "hm_omega"
        return _kokoro_instance
    except Exception:
        _kokoro_load_failed = True
        return None


def _get_piper_hindi():
    global _piper_hi_voice, _piper_load_failed
    if _piper_hi_voice is not None or _piper_load_failed:
        return _piper_hi_voice
    model_path = Path(settings.PIPER_MODEL_DIR) / "hi_IN-rohan-medium.onnx"
    if not model_path.exists():
        _piper_load_failed = True
        return None
    try:
        from piper.voice import PiperVoice
        _piper_hi_voice = PiperVoice.load(str(model_path))
        return _piper_hi_voice
    except Exception:
        _piper_load_failed = True
        return None


def _synthesize_piper_hindi_sync(text: str) -> Optional[Tuple[bytes, str]]:
    voice = _get_piper_hindi()
    if voice is None:
        return None
    chunks = list(voice.synthesize(text))
    if not chunks:
        return None
    buf = BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(chunks[0].sample_channels)
        wf.setsampwidth(chunks[0].sample_width)
        wf.setframerate(chunks[0].sample_rate)
        for c in chunks:
            wf.writeframes(c.audio_int16_bytes)
    return buf.getvalue(), "Piper-Local-hi_IN-rohan"


def warmup_tts():
    """Pre-load local Kokoro (Indian English) & Piper (Hindi) ONNX models so turn #1 has zero load stall."""
    kokoro = _get_kokoro()
    if kokoro is not None:
        try:
            kokoro.create("Hi", voice=_kokoro_en_voice or "hm_omega", speed=1.05, lang="en-us")
        except Exception:
            pass
    piper_hi = _get_piper_hindi()
    if piper_hi is not None:
        try:
            list(piper_hi.synthesize("जी"))
        except Exception:
            pass


def _synthesize_kokoro_sync(text: str, lang: str) -> Optional[Tuple[bytes, str]]:
    kokoro = _get_kokoro()
    if kokoro is None:
        return None

    if lang == "hi":
        voice = "hm_omega"
        kokoro_lang = "hi"
    else:
        # Use Indian male voice style (hm_omega) with en-us phonemes for authentic Indian English accent
        voice = _kokoro_en_voice if _kokoro_en_voice is not None else "hm_omega"
        kokoro_lang = "en-us"

    samples, sample_rate = kokoro.create(text, voice=voice, speed=1.06, lang=kokoro_lang)
    buf = BytesIO()
    sf.write(buf, samples, sample_rate, format="OGG", subtype="VORBIS")
    return buf.getvalue(), f"Kokoro82M-Local-{kokoro_lang}"


async def stream_sarvam_tts(text: str, lang: str = "hi") -> AsyncIterator[bytes]:
    """Stream MP3 audio chunks from Sarvam Bulbul v3 over a persistent keep-alive client (~300ms TTFA)."""
    clean_text = text.strip()
    if not clean_text or not settings.USE_SARVAM:
        return
    api_key = (settings.SARVAM_API_KEY or "").strip()
    raw_code = (lang or "auto").lower().split("-")[0]
    if raw_code == "auto" or raw_code not in ("hi", "en", "kn", "ta", "te", "bn", "mr", "gu", "ml"):
        if any(0x0900 <= ord(ch) <= 0x097F for ch in clean_text):
            lang_code = "hi"
        elif any(0x0980 <= ord(ch) <= 0x09FF for ch in clean_text):
            lang_code = "bn"
        elif any(0x0C80 <= ord(ch) <= 0x0CFF for ch in clean_text):
            lang_code = "kn"
        elif any(0x0B80 <= ord(ch) <= 0x0BFF for ch in clean_text):
            lang_code = "ta"
        elif any(0x0C00 <= ord(ch) <= 0x0C7F for ch in clean_text):
            lang_code = "te"
        elif any(0x0A80 <= ord(ch) <= 0x0AFF for ch in clean_text):
            lang_code = "gu"
        elif any(0x0D00 <= ord(ch) <= 0x0D7F for ch in clean_text):
            lang_code = "ml"
        elif any("a" <= ch.lower() <= "z" for ch in clean_text):
            lang_code = "en"
        else:
            lang_code = "hi"
    else:
        lang_code = raw_code
    target_lang = SARVAM_LANG_MAP.get(lang_code)
    if not api_key or not target_lang:
        return

    cache_key = (lang_code, clean_text)
    cached = _audio_cache.get(cache_key)
    if cached and cached[1] == "audio/mpeg" and cached[0]:
        _audio_cache.move_to_end(cache_key)
        yield cached[0]
        return

    client = get_sarvam_client()
    collected: list[bytes] = []
    async with client.stream(
        "POST",
        "https://api.sarvam.ai/text-to-speech/stream",
        headers={
            "api-subscription-key": api_key,
            "Content-Type": "application/json",
        },
        json={
            "text": clean_text[:500],
            "target_language_code": target_lang,
            "speaker": "shubh",
            "model": "bulbul:v3",
            "pace": 1.05,
            "speech_sample_rate": 24000,
            "output_audio_codec": "mp3",
        },
    ) as resp:
        if resp.status_code != 200:
            return
        async for chunk in resp.aiter_bytes(2048):
            if chunk:
                collected.append(chunk)
                yield chunk

    if collected:
        _audio_cache[cache_key] = (b"".join(collected), "audio/mpeg", f"Sarvam-Bulbul-v3-{target_lang}")
        if len(_audio_cache) > _MAX_CACHE:
            _audio_cache.popitem(last=False)


async def _synthesize_sarvam(text: str, lang: str) -> Optional[Tuple[bytes, str]]:
    chunks = [chunk async for chunk in stream_sarvam_tts(text, lang)]
    if chunks:
        target_lang = SARVAM_LANG_MAP.get((lang or "hi").lower().split("-")[0], "hi-IN")
        return b"".join(chunks), f"Sarvam-Bulbul-v3-{target_lang}"
    return None


async def stream_edge_tts(text: str, lang: str = "hi") -> AsyncIterator[bytes]:
    """
    Streams natural Microsoft Edge HD Neural MP3 audio (zero API key, far better Hindi than Kokoro).
    """
    clean_text = (text or "").strip()
    if not clean_text:
        return
    raw_code = (lang or "auto").lower().split("-")[0]
    if raw_code == "auto" or raw_code not in ("hi", "en", "kn", "ta", "te", "bn", "mr", "gu", "ml"):
        if any(0x0900 <= ord(ch) <= 0x097F for ch in clean_text):
            lang_code = "hi"
        elif any(0x0980 <= ord(ch) <= 0x09FF for ch in clean_text):
            lang_code = "bn"
        elif any(0x0C80 <= ord(ch) <= 0x0CFF for ch in clean_text):
            lang_code = "kn"
        elif any(0x0B80 <= ord(ch) <= 0x0BFF for ch in clean_text):
            lang_code = "ta"
        elif any(0x0C00 <= ord(ch) <= 0x0C7F for ch in clean_text):
            lang_code = "te"
        elif any(0x0A80 <= ord(ch) <= 0x0AFF for ch in clean_text):
            lang_code = "gu"
        elif any(0x0D00 <= ord(ch) <= 0x0D7F for ch in clean_text):
            lang_code = "ml"
        elif any("a" <= ch.lower() <= "z" for ch in clean_text):
            lang_code = "en"
        else:
            lang_code = "hi"
    else:
        lang_code = raw_code
    voice = INDIC_NEURAL_VOICES.get(lang_code, "hi-IN-MadhurNeural")
    cache_key = (f"edge:{lang_code}", clean_text)
    cached = _audio_cache.get(cache_key)
    if cached and cached[0]:
        _audio_cache.move_to_end(cache_key)
        yield cached[0]
        return

    collected: list[bytes] = []
    comm = edge_tts.Communicate(clean_text, voice, rate="+6%")
    async for chunk in comm.stream():
        if chunk["type"] == "audio" and chunk.get("data"):
            data = chunk["data"]
            collected.append(data)
            yield data

    if collected:
        _audio_cache[cache_key] = (b"".join(collected), "audio/mpeg", f"EdgeNeural-{voice}")
        if len(_audio_cache) > _MAX_CACHE:
            _audio_cache.popitem(last=False)


async def synthesize_speech(text: str, lang: str = "hi") -> Tuple[bytes, str, str]:
    """
    Returns (audio_bytes, media_type, engine_label). Uses LRU cache for instant repeat replies.
    """
    clean_text = text.strip()
    if not clean_text:
        return b"", "audio/mpeg", "empty"

    raw_code = (lang or "auto").lower().split("-")[0]
    if raw_code == "auto" or raw_code not in ("hi", "en", "kn", "ta", "te", "bn", "mr", "gu", "ml"):
        if any(0x0900 <= ord(ch) <= 0x097F for ch in clean_text):
            lang_code = "hi"
        elif any(0x0980 <= ord(ch) <= 0x09FF for ch in clean_text):
            lang_code = "bn"
        elif any(0x0C80 <= ord(ch) <= 0x0CFF for ch in clean_text):
            lang_code = "kn"
        elif any(0x0B80 <= ord(ch) <= 0x0BFF for ch in clean_text):
            lang_code = "ta"
        elif any(0x0C00 <= ord(ch) <= 0x0C7F for ch in clean_text):
            lang_code = "te"
        elif any(0x0A80 <= ord(ch) <= 0x0AFF for ch in clean_text):
            lang_code = "gu"
        elif any(0x0D00 <= ord(ch) <= 0x0D7F for ch in clean_text):
            lang_code = "ml"
        elif any("a" <= ch.lower() <= "z" for ch in clean_text):
            lang_code = "en"
        else:
            lang_code = "hi"
    else:
        lang_code = raw_code
    cache_key = (lang_code, clean_text)
    if cache_key in _audio_cache:
        _audio_cache.move_to_end(cache_key)
        return _audio_cache[cache_key]

    result: Optional[Tuple[bytes, str, str]] = None

    # 1. Sarvam AI Bulbul v3 (only when USE_SARVAM=true and SARVAM_API_KEY is set)
    if settings.USE_SARVAM and (settings.SARVAM_API_KEY or "").strip():
        try:
            sarvam_res = await _synthesize_sarvam(clean_text, lang_code)
            if sarvam_res and len(sarvam_res[0]) > 0:
                result = (sarvam_res[0], "audio/mpeg", sarvam_res[1])
        except Exception:
            pass

    # 2. Local Piper ONNX for Hindi (60MB, ~110ms, 100% offline Indian male voice — replaces Kokoro Hindi & Edge)
    if result is None and lang_code == "hi":
        try:
            res = await asyncio.to_thread(_synthesize_piper_hindi_sync, clean_text)
            if res and len(res[0]) > 0:
                result = (res[0], "audio/wav", res[1])
        except Exception:
            pass

    # 3. Local Kokoro-82M ONNX for English (100% offline, OGG/Vorbis)
    if result is None and lang_code == "en":
        try:
            res = await asyncio.to_thread(_synthesize_kokoro_sync, clean_text, lang_code)
            if res and len(res[0]) > 0:
                result = (res[0], "audio/ogg", res[1])
        except Exception:
            pass

    # 4. Microsoft Edge HD Neural (regional Indic fallback only when USE_SARVAM=false)
    if result is None:
        voice = INDIC_NEURAL_VOICES.get(lang_code, "hi-IN-MadhurNeural")
        try:
            chunks = [c async for c in stream_edge_tts(clean_text, lang_code)]
            audio_data = b"".join(chunks)
            if len(audio_data) > 0:
                result = (audio_data, "audio/mpeg", f"EdgeNeural-{voice}")
        except Exception:
            pass

    # 4. Last-resort gTTS fallback
    if result is None:
        gtts_lang = lang_code if lang_code in ("hi", "en", "bn", "ta", "te", "mr", "gu", "ml") else "hi"
        tts = gTTS(text=clean_text, lang=gtts_lang, slow=False)
        fp = BytesIO()
        tts.write_to_fp(fp)
        result = (fp.getvalue(), "audio/mpeg", f"gTTS-{gtts_lang}")

    _audio_cache[cache_key] = result
    if len(_audio_cache) > _MAX_CACHE:
        _audio_cache.popitem(last=False)
    return result
