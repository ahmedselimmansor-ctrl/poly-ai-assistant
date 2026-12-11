"""Async engine and session management.

One engine per process, created at import and disposed on shutdown. The session
factory yields a session per request via FastAPI's dependency system, so a
request either commits its whole unit of work or rolls all of it back.
"""

from __future__ import annotations

from collections.abc import AsyncIterator

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from .config import get_settings

_settings = get_settings()

engine = create_async_engine(
    _settings.database_url,
    pool_size=_settings.db_pool_size,
    max_overflow=_settings.db_max_overflow,
    pool_pre_ping=True,
    # A pooled connection that outlived a database failover is worse than no
    # connection: it fails on first use with a confusing error. Recycle well
    # inside any sane server-side idle timeout.
    pool_recycle=1_800,
    connect_args={
        "server_settings": {
            "statement_timeout": str(_settings.db_statement_timeout_ms),
            "application_name": "aiworkspace-rag",
        }
    },
)

SessionLocal = async_sessionmaker(
    engine,
    class_=AsyncSession,
    expire_on_commit=False,  # results stay usable after commit
    autoflush=False,
)


async def get_session() -> AsyncIterator[AsyncSession]:
    """FastAPI dependency. Commits on success, rolls back on any exception."""
    async with SessionLocal() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
