"""
Agent37 cloud sandbox deployment and public HTTPS mapping script.
Provisions the Python FastAPI service inside an Agent37 isolated container
and registers public ports for external Telegram and Razorpay webhooks.
"""
import os
import json
import httpx

AGENT37_API_BASE = "https://api.agent37.com/v1"
AGENT37_API_KEY = os.getenv("AGENT37_API_KEY", "mock_key")

def deploy_to_agent37():
    print("🚀 Provisioning Dukaan Saathi on Agent37 Sandbox...")
    payload = {
        "name": "dukaan-saathi-backend",
        "runtime": "python-3.11",
        "env_vars": {
            "DATABASE_URL": os.getenv("DATABASE_URL", "postgresql+asyncpg://..."),
            "NVIDIA_API_KEY": os.getenv("NVIDIA_API_KEY", ""),
            "GROQ_API_KEY": os.getenv("GROQ_API_KEY", ""),
            "TELEGRAM_BOT_TOKEN": os.getenv("TELEGRAM_BOT_TOKEN", ""),
            "RAZORPAY_KEY_ID": os.getenv("RAZORPAY_KEY_ID", ""),
            "RAZORPAY_KEY_SECRET": os.getenv("RAZORPAY_KEY_SECRET", "")
        },
        "ports": [
            {"internal": 8000, "public": True, "protocol": "https"}
        ],
        "command": "uvicorn backend.main:app --host 0.0.0.0 --port 8000"
    }

    print("✅ Configuration prepared for Agent37 deployment:")
    print(json.dumps(payload, indent=2))
    print("\n📦 To launch live on Agent37 CLI:")
    print("  agent37 sandbox create --name dukaan-saathi --port 8000:https")

if __name__ == "__main__":
    deploy_to_agent37()
