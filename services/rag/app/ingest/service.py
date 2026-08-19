"""Ingest orchestration: bytes to retrievable chunks.

    parse -> chunk -> embed -> persist

Transaction shape matters here. The document row is committed EARLY, in
`pending`, before the expensive work starts, so a crash mid-ingest leaves a
visible failed document the user can retry rather than a silent nothing. The
chunks then land in one transaction at the end: a half-embedded document whose
first 40 chunks are searchable and whose last 60 are invisible is the worst
possible state, because retrieval looks like it works and quietly misses things.
"""

from __future__ import annotations

import hashlib
import logging

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..clients.dashscope import EmbeddingError, get_client
from ..config import get_settings
from ..models import Chunk, Document
from .chunk import chunk_pages, embed_text
from .parse import ParseError, parse

log = logging.getLogger(__name__)


class IngestResult:
    def __init__(self, document: Document, created: bool, chunks: int) -> None:
        self.document = document
        self.created = created
        self.chunks = chunks


async def ingest(
    session: AsyncSession,
    *,
    owner_id: str,
    project_id: str,
    filename: str,
    data: bytes,
    mime: str = "",
) -> IngestResult:
    s = get_settings()
    content_hash = hashlib.sha256(data).hexdigest()

    # Identical file already in this project: return it rather than paying to
    # embed the same bytes twice. Re-uploading the same PDF is common.
    existing = (
        await session.execute(
            select(Document).where(
                Document.owner_id == owner_id,
                Document.project_id == project_id,
                Document.content_hash == content_hash,
                Document.status == "ready",
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        log.info("ingest skipped, identical file already indexed: %s", filename)
        return IngestResult(existing, created=False, chunks=existing.chunk_count)

    doc = Document(
        owner_id=owner_id,
        project_id=project_id,
        filename=filename,
        mime=mime,
        byte_size=len(data),
        content_hash=content_hash,
        status="parsing",
    )
    session.add(doc)
    await session.flush()

    try:
        pages = parse(data, filename, mime)
        doc.page_count = max((p for p, _ in pages), default=0)

        doc.status = "chunking"
        await session.flush()
        chunks = chunk_pages(pages)
        if not chunks:
            raise ParseError("document produced no chunks")

        doc.status = "embedding"
        await session.flush()

        # Embedding is the only step that can fail slowly and expensively, so it
        # happens once, in bulk, before anything is written.
        vectors = await get_client().embed([embed_text(c) for c in chunks])

        # Replace rather than append, so a re-ingest of a changed file cannot
        # leave the previous version's chunks alongside the new ones.
        await session.execute(delete(Chunk).where(Chunk.document_id == doc.id))

        session.add_all(
            [
                Chunk(
                    document_id=doc.id,
                    owner_id=owner_id,
                    project_id=project_id,
                    ordinal=c.ordinal,
                    content=c.content,
                    heading=c.heading,
                    page=c.page,
                    embedding=vec,
                    embed_model=s.embed_model,
                    embed_dim=len(vec),
                    meta=c.meta,
                )
                for c, vec in zip(chunks, vectors, strict=True)
            ]
        )
        doc.chunk_count = len(chunks)
        doc.status = "ready"
        doc.error = ""
        await session.flush()
        return IngestResult(doc, created=True, chunks=len(chunks))

    except (ParseError, EmbeddingError) as e:
        # A known, explainable failure. Record the reason ON the document so the
        # user sees "this PDF is a scan and needs OCR" instead of a generic error.
        doc.status = "failed"
        doc.error = str(e)[:1000]
        await session.flush()
        log.warning("ingest failed for %s: %s", filename, e)
        return IngestResult(doc, created=True, chunks=0)
    except Exception as e:  # noqa: BLE001
        doc.status = "failed"
        doc.error = f"unexpected error: {type(e).__name__}"
        await session.flush()
        log.exception("unexpected ingest failure for %s", filename)
        return IngestResult(doc, created=True, chunks=0)


async def delete_document(session: AsyncSession, *, owner_id: str, document_id: str) -> bool:
    """Delete a document and, by FK cascade, its chunks. Owner-scoped."""
    result = await session.execute(
        delete(Document).where(Document.owner_id == owner_id, Document.id == document_id)
    )
    return (result.rowcount or 0) > 0
