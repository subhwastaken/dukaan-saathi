"""
Application configuration using Pydantic Settings.
Reads environment variables or falls back to sensible development defaults.
"""
import os
from pydantic_settings import BaseSettings, SettingsConfigDict
from pydantic import Field

class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    # App
    APP_NAME: str = "Dukaan Saathi"
    ENV: str = "development"
    DEBUG: bool = True
    BACKEND_HOST: str = "0.0.0.0"
    BACKEND_PORT: int = 8000
    BACKEND_PUBLIC_URL: str = "http://localhost:8000"

    # Security & CORS
    CORS_ORIGINS: str = Field(default="http://localhost:3000,http://127.0.0.1:3000")
    MERCHANT_API_KEY: str = Field(default="")

    # Database: Default to local SQLite if Neon DATABASE_URL is not set
    DATABASE_URL: str = Field(default="sqlite+aiosqlite:///dukaan.db")

    # LLM Inference: Dual NVIDIA NIM (OpenAI compatible — loaded strictly from .env)
    NVIDIA_API_KEY: str = Field(default="")
    NVIDIA_API_KEY_CUSTOMER: str = Field(default="")
    NVIDIA_API_KEY_MERCHANT: str = Field(default="")
    NVIDIA_BASE_URL: str = "https://integrate.api.nvidia.com/v1"
    NVIDIA_MODEL: str = "nvidia/nemotron-3.5-super-vl-120b-a12b"

    # Voice STT & TTS: Local Faster-Whisper + Local Kokoro-82M + Sarvam AI (Saarika STT & Bulbul TTS)
    USE_SARVAM: bool = Field(default=True)
    SARVAM_API_KEY: str = Field(default="")
    KOKORO_MODEL_DIR: str = Field(default="models/kokoro")
    PIPER_MODEL_DIR: str = Field(default="models/piper")
    WHISPER_MODEL_DIR: str = Field(default="models/whisper")
    GROQ_API_KEY: str = Field(default="")

    # LiveKit Real-Time Voice Pipeline (defaults match `livekit-server --dev`; override in .env for LiveKit Cloud)
    LIVEKIT_URL: str = Field(default="ws://localhost:7880")
    LIVEKIT_API_KEY: str = Field(default="devkey")
    LIVEKIT_API_SECRET: str = Field(default="secret")

    # Telegram Bot
    TELEGRAM_BOT_TOKEN: str = Field(default="")
    TELEGRAM_SECRET_TOKEN: str = "dukaan_saathi_secret_webhook_token"
    VENDOR_TELEGRAM_CHAT_ID: str = Field(default="")

    # Payments: Razorpay Test Mode
    RAZORPAY_KEY_ID: str = Field(default="rzp_test_mock_id")
    RAZORPAY_KEY_SECRET: str = Field(default="rzp_test_mock_secret")
    RAZORPAY_WEBHOOK_SECRET: str = Field(default="rzp_webhook_mock_secret")

    # Sponsors: Live BAND (app.band.ai) + Lyzr AI
    BAND_API_KEY: str = Field(default="")
    BAND_ROOM_ID: str = "dukaan-saathi-kirana-main"
    BAND_CHAT_ID: str = Field(default="")
    BAND_OWNER_ID: str = Field(default="")
    BAND_OWNER_HANDLE: str = Field(default="")
    BAND_VOICE_AGENT_ID: str = Field(default="")
    BAND_VOICE_AGENT_HANDLE: str = Field(default="")
    BAND_VOICE_AGENT_KEY: str = Field(default="")
    BAND_MERCHANT_AGENT_ID: str = Field(default="")
    BAND_MERCHANT_AGENT_HANDLE: str = Field(default="")
    BAND_MERCHANT_AGENT_KEY: str = Field(default="")
    LYZR_API_BASE: str = Field(default="https://agent-prod.studio.lyzr.ai")
    LYZR_API_KEY: str = Field(default="")
    LYZR_AGENT_ID: str = Field(default="")
    LYZR_USER_ID: str = Field(default="subharupn@gmail.com")

settings = Settings()
