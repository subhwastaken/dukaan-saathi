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

# Ensure sslmode parameter is handled correctly for asyncpg
engine_kwargs = {"echo": False}
if "sqlite" in db_url:
    engine_kwargs["connect_args"] = {"check_same_thread": False}
elif "asyncpg" in db_url:
    # Disable statement caching for PgBouncer / Neon pooled connections
    engine_kwargs["connect_args"] = {"statement_cache_size": 0}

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
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
