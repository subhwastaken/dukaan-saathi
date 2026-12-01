"""
Main FastAPI application for Dukaan Saathi.
Includes CORS, lifespan database initialization & seed, and all sub-routers.
"""
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from backend.config import settings
from backend.db.session import init_db, AsyncSessionLocal
from backend.db.seed import seed_database
from backend.api.routes_orders import router as orders_router
from backend.api.routes_customers import router as customers_router
from backend.api.routes_catalog import router as catalog_router
from backend.api.routes_events import router as events_router
from backend.api.routes_webhooks import router as webhooks_router
from backend.api.routes_conversational import router as conversational_router

@asynccontextmanager
async def lifespan(app: FastAPI):
    import asyncio
    # Startup: initialize database and seed catalog
    await init_db()
    async with AsyncSessionLocal() as session:
        await seed_database(session)

    # Launch live Telegram Bot polling + monthly auto-reminder scheduler
    polling_task = None
    reminder_task = None
    if settings.TELEGRAM_BOT_TOKEN:
        from backend.integrations.telegram_bot import run_telegram_polling
        from backend.api.routes_customers import run_monthly_reminder_scheduler
        polling_task = asyncio.create_task(run_telegram_polling())
        reminder_task = asyncio.create_task(run_monthly_reminder_scheduler())

    yield
    # Shutdown
    if polling_task:
        polling_task.cancel()
    if reminder_task:
        reminder_task.cancel()

app = FastAPI(
    title=settings.APP_NAME,
    description="Autonomous Voice Ordering & Udhaar Assistant for Indian Kirana Stores",
    version="1.0.0",
    lifespan=lifespan
)

# Enable strict CORS from config (no wildcard + credentials in production)
_cors_origins = [o.strip() for o in settings.CORS_ORIGINS.split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins or ["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount API routers
app.include_router(orders_router)
app.include_router(customers_router)
app.include_router(catalog_router)
app.include_router(events_router)
app.include_router(webhooks_router)
app.include_router(conversational_router)

@app.get("/health")
async def health_check():
    """Health check endpoint displaying system status and sponsor capabilities."""
    return {
        "status": "ok",
        "app": settings.APP_NAME,
        "database": "Neon Postgres / SQLite",
        "sponsors": {
            "BAND": "Multi-agent negotiation bus active",
            "Lyzr": "Merchant Co-pilot guardrails active",
            "Finch": "indic-kirana-matcher & udhaar-risk-calculator active",
            "Agent37": "Cloud sandbox container ready",
            "AdaL": "2-minute demo workflow ready"
        },
        "payments": "Razorpay Test Mode"
    }

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("backend.main:app", host="0.0.0.0", port=8000, reload=True)
