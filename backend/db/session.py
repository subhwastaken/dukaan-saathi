"""
Async database engine and session management.
Supports Neon Serverless Postgres via asyncpg and local SQLite via aiosqlite.
"""
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
from sqlalchemy.orm import declarative_base
from backend.config import settings

db_url = settings.DATABASE_URL

# Normalize postgresql:// to postgresql+asyncpg:// if needed
if db_url.startswith("postgresql://"):
    db_url = db_url.replace("postgresql://", "postgresql+asyncpg://", 1)

# Strip channel_binding and sslmode parameters if present (asyncpg uses ssl in connect_args)
if "asyncpg" in db_url:
    import re
    db_url = re.sub(r"[?&]channel_binding=[^&]+", "", db_url)
    db_url = re.sub(r"[?&]sslmode=[^&]+", "", db_url)
    if "?" not in db_url and "&" in db_url:
        db_url = db_url.replace("&", "?", 1)

# Ensure engine arguments are handled correctly
engine_kwargs = {"echo": False, "pool_pre_ping": True}
import sys
if "asyncpg" in db_url:
    engine_kwargs["connect_args"] = {
        "statement_cache_size": 0,
        "ssl": "require"
    }
    if "pytest" in sys.modules:
        from sqlalchemy.pool import NullPool
        engine_kwargs["poolclass"] = NullPool
    else:
        engine_kwargs["pool_size"] = 10
        engine_kwargs["max_overflow"] = 20
elif "sqlite" in db_url:
    engine_kwargs["connect_args"] = {"check_same_thread": False}
    if "pytest" in sys.modules:
        from sqlalchemy.pool import NullPool
        engine_kwargs["poolclass"] = NullPool

engine = create_async_engine(db_url, **engine_kwargs)
AsyncSessionLocal = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

Base = declarative_base()

async def get_db():
    """FastAPI dependency for DB session."""
    async with AsyncSessionLocal() as session:
        try:
            yield session
        finally:
            await session.close()

async def init_db():
    """Create all tables."""
    from sqlalchemy import text
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        if "sqlite" in db_url:
            cols = (await conn.execute(text("PRAGMA table_info(orders)"))).fetchall()
            if not any(c[1] == "is_collected" for c in cols):
                await conn.execute(text("ALTER TABLE orders ADD COLUMN is_collected BOOLEAN NOT NULL DEFAULT 0"))
        else:
            await conn.execute(text("ALTER TABLE orders ADD COLUMN IF NOT EXISTS is_collected BOOLEAN NOT NULL DEFAULT FALSE"))
