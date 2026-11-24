"""
Hybrid Indic Voice Engine for Dukaan Saathi:
1. Hindi (hi) & English (en): Local Kokoro-82M ONNX (24kHz studio neural, stored on external drive).
2. Other Indian languages (kn, ta, te, bn, mr, gu, ml, pa):
   - Primary: Sarvam AI Bulbul v2 (when SARVAM_API_KEY is configured in .env).
   - Automatic zero-key fallback: Microsoft Edge HD Neural voices.
3. Emergency fallback: gTTS.
"""
import asyncio
import base64
from io import BytesIO
from pathlib import Path
from typing import Optional, Tuple

import edge_tts
import httpx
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
_kokoro_load_failed = False


def _get_kokoro():
    global _kokoro_instance, _kokoro_load_failed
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
        _kokoro_instance = Kokoro(str(model_path), str(voices_path))
        return _kokoro_instance
    except Exception:
        _kokoro_load_failed = True
        return None


def _synthesize_kokoro_sync(text: str, lang: str) -> Optional[Tuple[bytes, str]]:
    kokoro = _get_kokoro()
    if kokoro is None:
        return None

    if lang == "hi":
        voice = "hm_omega"
        kokoro_lang = "hi"
    else:
        # Blend 45% Indian male timbre (hm_omega) + 55% British English (bm_george) for warm Indian-English cadence
        try:
            v_hi = kokoro.get_voice_style("hm_omega")
            v_en = kokoro.get_voice_style("bm_george")
            voice = 0.45 * v_hi + 0.55 * v_en
        except Exception:
            voice = "bm_george"
        kokoro_lang = "en-gb"

    samples, sample_rate = kokoro.create(text, voice=voice, speed=1.02, lang=kokoro_lang)
    buf = BytesIO()
    sf.write(buf, samples, sample_rate, format="WAV", subtype="PCM_16")
    return buf.getvalue(), f"Kokoro82M-Local-{kokoro_lang}"


async def _synthesize_sarvam(text: str, lang: str) -> Optional[Tuple[bytes, str]]:
    api_key = (settings.SARVAM_API_KEY or "").strip()
    target_lang = SARVAM_LANG_MAP.get(lang)
    if not api_key or not target_lang:
        return None

    async with httpx.AsyncClient(timeout=8.0) as client:
        resp = await client.post(
            "https://api.sarvam.ai/text-to-speech",
            headers={
                "api-subscription-key": api_key,
                "Content-Type": "application/json",
            },
            json={
                "inputs": [text[:500]],
                "target_language_code": target_lang,
                "speaker": "abhilash",
                "model": "bulbul:v2",
                "pace": 1.05,
                "enable_preprocessing": True,
            },
        )
        if resp.status_code == 200:
            audios = resp.json().get("audios") or []
            if audios:
                return base64.b64decode(audios[0]), f"Sarvam-Bulbul-{target_lang}"
    return None


async def synthesize_speech(text: str, lang: str = "hi") -> Tuple[bytes, str, str]:
    """
    Returns (audio_bytes, media_type, engine_label).
    """
    clean_text = text.strip()
    if not clean_text:
        return b"", "audio/mpeg", "empty"

    lang_code = (lang or "hi").lower().split("-")[0]

    # 1. Local Kokoro-82M ONNX for Hindi & English (zero API cost, studio 24kHz local voice)
    if lang_code in ("hi", "en"):
        try:
            res = await asyncio.to_thread(_synthesize_kokoro_sync, clean_text, lang_code)
            if res and len(res[0]) > 0:
                return res[0], "audio/wav", res[1]
        except Exception:
            pass

    # 2. Sarvam AI Bulbul v2 for regional Indian languages (or fallback if key is set)
    try:
        sarvam_res = await _synthesize_sarvam(clean_text, lang_code)
        if sarvam_res and len(sarvam_res[0]) > 0:
            return sarvam_res[0], "audio/wav", sarvam_res[1]
    except Exception:
        pass

    # 3. Microsoft Edge HD Neural (zero-key neural fallback for Kannada, Tamil, Telugu, Bengali, Marathi, Gujarati, Malayalam)
    voice = INDIC_NEURAL_VOICES.get(lang_code, "hi-IN-MadhurNeural")
    try:
        comm = edge_tts.Communicate(clean_text, voice)
        chunks = [c["data"] async for c in comm.stream() if c["type"] == "audio"]
        audio_data = b"".join(chunks)
        if len(audio_data) > 0:
            return audio_data, "audio/mpeg", f"EdgeNeural-{voice}"
    except Exception:
        pass

    # 4. Last-resort gTTS fallback
    gtts_lang = lang_code if lang_code in ("hi", "en", "bn", "ta", "te", "mr", "gu", "ml") else "hi"
    tts = gTTS(text=clean_text, lang=gtts_lang, slow=False)
    fp = BytesIO()
    tts.write_to_fp(fp)
    return fp.getvalue(), "audio/mpeg", f"gTTS-{gtts_lang}"
