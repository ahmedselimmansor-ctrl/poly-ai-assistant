"""Short-term and long-term memory.

They are different mechanisms for different jobs and are deliberately not one
abstraction:

  SHORT TERM is the recent turn window. Recency-ordered, verbatim, capped, and
  thrown away. It answers "what were we just talking about". No embedding is
  involved because the ordering that matters is time, not similarity.

  LONG TERM is a small set of durable facts that survive the conversation.
  Embedded and retrieved by similarity, because what matters is "is this
  relevant to what the user is asking NOW", which has nothing to do with when it
  was learned.

The failure mode this design avoids: stuffing the whole history into the prompt
and calling it memory. That grows unboundedly, costs more every turn, and buries
the one relevant fact under two hundred irrelevant ones.
"""

from __future__ import annotations

import logging

from sqlalchemy import delete, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from ..clients.dashscope import EmbeddingError, get_client
from ..config import get_settings
from ..models import Memory, Turn

log = logging.getLogger(__name__)


# ── Short term ──────────────────────────────────────────────────────────

async def append_turn(
    session: AsyncSession, *, owner_id: str, thread_id: str, role: str, content: str
) -> None:
    session.add(Turn(owner_id=owner_id, thread_id=thread_id, role=role, content=content))
    await session.flush()


async def recent_turns(
    session: AsyncSession, *, owner_id: str, thread_id: str, limit: int | None = None
) -> list[Turn]:
    n = limit or get_settings().short_term_turns
    rows = (
        await session.execute(
            select(Turn)
            .where(Turn.owner_id == owner_id, Turn.thread_id == thread_id)
            .order_by(Turn.created_at.desc())
            .limit(n)
        )
    ).scalars().all()
    # Query newest-first so LIMIT keeps the RECENT ones, then flip to
    # chronological because that is the order a model must read them in.
    return list(reversed(rows))


async def trim_thread(session: AsyncSession, *, owner_id: str, thread_id: str) -> int:
    """Drop turns beyond the window. Returns the number deleted."""
    n = get_settings().short_term_turns
    keep = (
        select(Turn.id)
        .where(Turn.owner_id == owner_id, Turn.thread_id == thread_id)
        .order_by(Turn.created_at.desc())
        .limit(n)
        .scalar_subquery()
    )
    result = await session.execute(
        delete(Turn).where(
            Turn.owner_id == owner_id,
            Turn.thread_id == thread_id,
            Turn.id.not_in(keep),
        )
    )
    return result.rowcount or 0


# ── Long term ───────────────────────────────────────────────────────────

async def remember(
    session: AsyncSession,
    *,
    owner_id: str,
    project_id: str | None,
    content: str,
    kind: str = "fact",
    source_ref: str = "",
) -> Memory | None:
    """Store a durable fact, embedding it so it can be retrieved by similarity.

    Returns None if the memory was not stored. A memory that cannot be embedded
    is deliberately NOT written: an un-embedded row is invisible to retrieval
    forever, so it would be a silent no-op that looks like success.
    """
    content = (content or "").strip()
    if not content:
        return None

    s = get_settings()
    try:
        vectors = await get_client().embed([content])
    except EmbeddingError as e:
        log.error("memory not stored, embedding failed: %s", e)
        return None

    mem = Memory(
        owner_id=owner_id,
        project_id=project_id,
        content=content,
        kind=kind,
        source_ref=source_ref,
        embedding=vectors[0],
        embed_model=s.embed_model,
    )
    session.add(mem)
    await session.flush()
    return mem


async def recall(
    session: AsyncSession,
    *,
    owner_id: str,
    project_id: str | None,
    query_vector: list[float] | None,
    limit: int | None = None,
) -> list[Memory]:
    """Retrieve memories similar to the current query.

    Project-scoped memories AND account-wide ones (project_id IS NULL) are both
    eligible: a preference like "always answer in Arabic" is not tied to one
    project, and scoping it away would make the feature feel broken.
    """
    if query_vector is None:
        return []
    s = get_settings()
    n = limit or s.long_term_top_k
    qvec = "[" + ",".join(f"{x:.7g}" for x in query_vector) + "]"

    rows = (
        await session.execute(
            text(
                """
                SELECT id::text, content, kind, source_ref
                  FROM rag_memories
                 WHERE owner_id = :owner_id
                   AND (project_id = :project_id OR project_id IS NULL)
                   AND embedding IS NOT NULL
                 ORDER BY embedding <=> :qvec
                 LIMIT :n
                """
            ),
            {"owner_id": owner_id, "project_id": project_id, "qvec": qvec, "n": n},
        )
    ).mappings().all()

    ids = [r["id"] for r in rows]
    if ids:
        # Usage counter, so a later pass can evict memories that are stored but
        # never actually used rather than letting the table grow forever.
        await session.execute(
            update(Memory).where(Memory.id.in_(ids)).values(hit_count=Memory.hit_count + 1)
        )

    return [
        Memory(id=r["id"], content=r["content"], kind=r["kind"], source_ref=r["source_ref"])
        for r in rows
    ]


async def forget(session: AsyncSession, *, owner_id: str, memory_id: str) -> bool:
    """Delete one memory. Owner-scoped so an id alone cannot reach another user."""
    result = await session.execute(
        delete(Memory).where(Memory.owner_id == owner_id, Memory.id == memory_id)
    )
    return (result.rowcount or 0) > 0
