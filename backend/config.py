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

    # Database: Default to local SQLite if Neon DATABASE_URL is not set
    DATABASE_URL: str = Field(default="sqlite+aiosqlite:///dukaan.db")

    # LLM Inference: NVIDIA NIM (OpenAI compatible)
    NVIDIA_API_KEY: str = Field(default="")
    NVIDIA_BASE_URL: str = "https://integrate.api.nvidia.com/v1"
    NVIDIA_MODEL: str = "mistralai/mistral-large-4-1t-a52b"

    # Voice STT: Groq Whisper
    GROQ_API_KEY: str = Field(default="")

    # Telegram Bot
    TELEGRAM_BOT_TOKEN: str = Field(default="")
    TELEGRAM_SECRET_TOKEN: str = "dukaan_saathi_secret_webhook_token"
    VENDOR_TELEGRAM_CHAT_ID: str = Field(default="")

    # Payments: Razorpay Test Mode
    RAZORPAY_KEY_ID: str = Field(default="rzp_test_mock_id")
    RAZORPAY_KEY_SECRET: str = Field(default="rzp_test_mock_secret")
    RAZORPAY_WEBHOOK_SECRET: str = Field(default="rzp_webhook_mock_secret")

    # Sponsors
    BAND_API_KEY: str = Field(default="")
    BAND_ROOM_ID: str = "dukaan-saathi-kirana-main"
    LYZR_API_KEY: str = Field(default="")

settings = Settings()
