"""FastAPI application: the RAG service the Go backend calls.

This service is INTERNAL. It never faces the public internet and it does no user
authentication of its own. The Go backend authenticates the user, then passes
owner_id and project_id, and every query here is scoped by them. A shared bearer
token proves the caller is the backend and not something else on the network.

That division is deliberate: two services independently deciding who a user is
would eventually disagree, and the resulting bug leaks one user's documents to
another.
"""

from __future__ import annotations

import logging
import secrets
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from .clients.dashscope import get_client
from .config import get_settings
from .db import engine, get_session
from .graph.rag_graph import run_retrieval
from .ingest.service import delete_document, ingest
from .memory import store as memory_store
from .models import Document

logging.basicConfig(level=get_settings().log_level)
log = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    yield
    await get_client().aclose()
    await engine.dispose()


app = FastAPI(title="Poly AI Assistant RAG", version="1.0.0", lifespan=lifespan)


async def require_token(authorization: str = Header(default="")) -> None:
    """Constant-time bearer check.

    compare_digest rather than == so the comparison cannot be timed. An empty
    configured token means auth is off, which is fine for local development and
    must never be the case in production, so it is logged loudly at startup.
    """
    expected = get_settings().service_token
    if not expected:
        return
    supplied = authorization.removeprefix("Bearer ").strip()
    if not secrets.compare_digest(supplied, expected):
        raise HTTPException(status_code=401, detail="unauthorized")


# ── Schemas ─────────────────────────────────────────────────────────────

class RetrieveRequest(BaseModel):
    owner_id: str = Field(min_length=1, max_length=64)
    project_id: str = Field(min_length=1, max_length=64)
    query: str = Field(min_length=1, max_length=8_000)
    thread_id: str = Field(default="", max_length=64)


class Citation(BaseModel):
    n: int
    chunk_id: str
    document_id: str
    filename: str
    page: int
    heading: str
    score: float


class RetrieveResponse(BaseModel):
    context: str
    citations: list[Citation]
    reranked: bool
    # Which stages ran degraded, e.g. ["rerank"]. Surfaced rather than hidden so
    # a quietly worse answer is attributable instead of mysterious.
    degraded: list[str]


class IngestResponse(BaseModel):
    document_id: str
    status: str
    chunks: int
    error: str = ""


class RememberRequest(BaseModel):
    owner_id: str = Field(min_length=1, max_length=64)
    project_id: str | None = Field(default=None, max_length=64)
    content: str = Field(min_length=1, max_length=4_000)
    kind: str = Field(default="fact", pattern="^(fact|preference|decision|correction)$")
    source_ref: str = Field(default="", max_length=500)


class TurnRequest(BaseModel):
    owner_id: str = Field(min_length=1, max_length=64)
    thread_id: str = Field(min_length=1, max_length=64)
    role: str = Field(pattern="^(user|assistant|system)$")
    content: str = Field(min_length=1, max_length=32_000)


# ── Routes ──────────────────────────────────────────────────────────────

@app.get("/health")
async def health(session: AsyncSession = Depends(get_session)) -> dict:
    """Liveness plus a real dependency check.

    A health endpoint that only proves the process is up is worse than none: it
    keeps a pod in the load balancer while every request fails on the database.
    """
    s = get_settings()
    try:
        await session.execute(text("SELECT 1"))
        db_ok = True
    except Exception as e:  # noqa: BLE001
        log.error("health: database unreachable: %s", e)
        db_ok = False
    return {
        "ok": db_ok,
        "embed_model": s.embed_model,
        "embed_dims": s.embed_dims,
        "rerank_model": s.rerank_model if s.rerank_enabled else None,
        "dashscope_configured": bool(s.dashscope_api_key),
    }


@app.post("/v1/retrieve", response_model=RetrieveResponse, dependencies=[Depends(require_token)])
async def retrieve(req: RetrieveRequest) -> RetrieveResponse:
    # No request session: run_retrieval fans out concurrently and each branch
    # owns its own session (see rag_graph's SESSION RULE).
    state = await run_retrieval(
        owner_id=req.owner_id,
        project_id=req.project_id,
        query=req.query,
        thread_id=req.thread_id,
    )
    return RetrieveResponse(
        context=state.get("context", ""),
        citations=[Citation(**c) for c in state.get("citations", [])],
        reranked=bool(state.get("reranked")),
        degraded=list(state.get("degraded") or []),
    )


@app.post("/v1/documents", response_model=IngestResponse, dependencies=[Depends(require_token)])
async def upload(
    owner_id: str = Form(...),
    project_id: str = Form(...),
    file: UploadFile = File(...),
    session: AsyncSession = Depends(get_session),
) -> IngestResponse:
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="empty file")

    result = await ingest(
        session,
        owner_id=owner_id,
        project_id=project_id,
        filename=file.filename or "untitled",
        data=data,
        mime=file.content_type or "",
    )
    return IngestResponse(
        document_id=str(result.document.id),
        status=result.document.status,
        chunks=result.chunks,
        error=result.document.error,
    )


@app.get("/v1/documents", dependencies=[Depends(require_token)])
async def list_documents(
    owner_id: str, project_id: str, session: AsyncSession = Depends(get_session)
) -> list[dict]:
    rows = (
        await session.execute(
            select(Document)
            .where(Document.owner_id == owner_id, Document.project_id == project_id)
            .order_by(Document.created_at.desc())
        )
    ).scalars().all()
    return [
        {
            "id": str(d.id),
            "filename": d.filename,
            "status": d.status,
            "chunks": d.chunk_count,
            "pages": d.page_count,
            "error": d.error,
            "created_at": d.created_at.isoformat(),
        }
        for d in rows
    ]


@app.delete("/v1/documents/{document_id}", dependencies=[Depends(require_token)])
async def remove_document(
    document_id: str, owner_id: str, session: AsyncSession = Depends(get_session)
) -> dict:
    if not await delete_document(session, owner_id=owner_id, document_id=document_id):
        raise HTTPException(status_code=404, detail="not found")
    return {"deleted": True}


@app.post("/v1/memories", dependencies=[Depends(require_token)])
async def add_memory(
    req: RememberRequest, session: AsyncSession = Depends(get_session)
) -> dict:
    mem = await memory_store.remember(
        session,
        owner_id=req.owner_id,
        project_id=req.project_id,
        content=req.content,
        kind=req.kind,
        source_ref=req.source_ref,
    )
    if mem is None:
        # 503 not 500: the memory was not stored because embedding was
        # unavailable, which is a transient dependency failure, not a bad request.
        raise HTTPException(status_code=503, detail="memory not stored: embedding unavailable")
    return {"id": str(mem.id)}


@app.delete("/v1/memories/{memory_id}", dependencies=[Depends(require_token)])
async def remove_memory(
    memory_id: str, owner_id: str, session: AsyncSession = Depends(get_session)
) -> dict:
    if not await memory_store.forget(session, owner_id=owner_id, memory_id=memory_id):
        raise HTTPException(status_code=404, detail="not found")
    return {"deleted": True}


@app.post("/v1/turns", dependencies=[Depends(require_token)])
async def add_turn(req: TurnRequest, session: AsyncSession = Depends(get_session)) -> dict:
    await memory_store.append_turn(
        session,
        owner_id=req.owner_id,
        thread_id=req.thread_id,
        role=req.role,
        content=req.content,
    )
    trimmed = await memory_store.trim_thread(
        session, owner_id=req.owner_id, thread_id=req.thread_id
    )
    return {"ok": True, "trimmed": trimmed}
