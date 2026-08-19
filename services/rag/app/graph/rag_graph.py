"""The retrieval pipeline, as a LangGraph state machine.

    embed_query
        |
    (fan out, concurrently)
    retrieve_documents      recall_memory      load_recent_turns
        |                        |                    |
        +----------+-------------+--------------------+
                   |
                rerank
                   |
              assemble_context

Why a graph rather than a straight function:

  The three retrieval steps are genuinely independent and each is a network or
  database round trip. Expressed as a graph, LangGraph runs them concurrently,
  so the stage costs max(t) instead of sum(t).

  Every node is individually inspectable. When retrieval returns something odd,
  the state after each node says exactly which step produced it, instead of
  leaving a 200-line function to be read top to bottom.

  Degradation is explicit. Each node records its own failure into state and
  returns; the graph continues. A dead reranker or an embedding timeout costs
  quality, not the whole request, and `degraded` tells the caller which.

SESSION RULE, learned the hard way: each concurrent node opens its OWN session.
An AsyncSession is one connection and one transaction and is NOT safe for
concurrent use; sharing the request session across the fan-out raises
"this session is provisioning a new connection" inside every branch. Because
each node catches its own exceptions, that failure did not surface as an error.
It surfaced as retrieval silently returning zero results with degraded=
["document_retrieval"], which is the kind of bug that survives a demo and dies
in production. These three reads are independent and read-only, so a session per
node is both correct and free.
"""

from __future__ import annotations

import logging
from typing import Annotated, Any, TypedDict

from langgraph.graph import END, START, StateGraph
from ..clients.dashscope import EmbeddingError, get_client
from ..config import get_settings
from ..db import SessionLocal
from ..memory import store as memory_store
from ..retrieval.rerank import rerank_hits
from ..retrieval.search import Hit, hybrid_search

log = logging.getLogger(__name__)


def _merge(a: list, b: list) -> list:
    """Reducer for keys written by concurrent branches.

    Without a reducer LangGraph raises on two nodes writing the same key in one
    superstep. The parallel nodes here write DIFFERENT keys, but `degraded` is
    appended to by all of them, so it needs one.
    """
    return (a or []) + (b or [])


class RAGState(TypedDict, total=False):
    # Inputs
    query: str
    owner_id: str
    project_id: str
    thread_id: str

    # Intermediates
    query_vector: list[float] | None
    hits: list[Hit]
    shortlist: list[Hit]
    memories: list[Any]
    turns: list[Any]

    # Outputs
    context: str
    citations: list[dict]
    reranked: bool
    degraded: Annotated[list[str], _merge]


async def embed_query(state: RAGState) -> dict:
    """Embed the query. Failure is survivable: search falls back to lexical."""
    try:
        vectors = await get_client().embed([state["query"]])
        return {"query_vector": vectors[0]}
    except EmbeddingError as e:
        log.warning("query embedding failed, falling back to lexical only: %s", e)
        return {"query_vector": None, "degraded": ["query_embedding"]}


async def retrieve_documents(state: RAGState) -> dict:
    try:
        async with SessionLocal() as session:
            hits = await hybrid_search(
                session,
                owner_id=state["owner_id"],
                project_id=state["project_id"],
                query=state["query"],
                query_vector=state.get("query_vector"),
            )
        return {"hits": hits}
    except Exception as e:  # noqa: BLE001
        log.exception("document retrieval failed: %s", e)
        return {"hits": [], "degraded": ["document_retrieval"]}


async def recall_memory(state: RAGState) -> dict:
    try:
        async with SessionLocal() as session:
            memories = await memory_store.recall(
                session,
                owner_id=state["owner_id"],
                project_id=state.get("project_id"),
                query_vector=state.get("query_vector"),
            )
            # recall() bumps hit_count, so this session has a write to commit.
            await session.commit()
        return {"memories": memories}
    except Exception as e:  # noqa: BLE001
        log.exception("memory recall failed: %s", e)
        return {"memories": [], "degraded": ["memory_recall"]}


async def load_recent_turns(state: RAGState) -> dict:
    thread_id = state.get("thread_id")
    if not thread_id:
        return {"turns": []}
    try:
        async with SessionLocal() as session:
            turns = await memory_store.recent_turns(
                session, owner_id=state["owner_id"], thread_id=thread_id
            )
        return {"turns": turns}
    except Exception as e:  # noqa: BLE001
        log.exception("short-term memory load failed: %s", e)
        return {"turns": [], "degraded": ["short_term_memory"]}


async def rerank_node(state: RAGState) -> dict:
    hits = state.get("hits") or []
    if not hits:
        return {"shortlist": [], "reranked": False}
    shortlist, reranked = await rerank_hits(state["query"], hits)
    return {
        "shortlist": shortlist,
        "reranked": reranked,
        "degraded": [] if reranked else ["rerank"],
    }


async def assemble_context(state: RAGState) -> dict:
    """Build the final context block and the citation list.

    Passages are numbered and each carries its source inline, so the answering
    model can cite [1] and the frontend can resolve that to a real file, page
    and section. A context block without per-passage attribution makes a cited
    answer impossible to verify, which defeats the point.
    """
    shortlist: list[Hit] = state.get("shortlist") or []
    memories = state.get("memories") or []

    blocks: list[str] = []

    if memories:
        remembered = "\n".join(f"- {m.content}" for m in memories)
        blocks.append(f"What you remember about this user:\n{remembered}")

    citations: list[dict] = []
    if shortlist:
        passages = []
        for i, hit in enumerate(shortlist, start=1):
            passages.append(f"[{i}] ({hit.citation})\n{hit.content}")
            citations.append(
                {
                    "n": i,
                    "chunk_id": hit.chunk_id,
                    "document_id": hit.document_id,
                    "filename": hit.filename,
                    "page": hit.page,
                    "heading": hit.heading,
                    "score": hit.rerank_score if hit.rerank_score is not None else hit.fused_score,
                }
            )
        blocks.append(
            "Excerpts from this project's files. Cite the bracketed number when "
            "you use one:\n\n" + "\n\n".join(passages)
        )

    return {"context": "\n\n---\n\n".join(blocks), "citations": citations}


def build_graph():
    g = StateGraph(RAGState)

    g.add_node("embed_query", embed_query)
    g.add_node("retrieve_documents", retrieve_documents)
    g.add_node("recall_memory", recall_memory)
    g.add_node("load_recent_turns", load_recent_turns)
    g.add_node("rerank", rerank_node)
    g.add_node("assemble_context", assemble_context)

    g.add_edge(START, "embed_query")

    # Fan out. All three need query_vector (or tolerate its absence), and none
    # depends on another, so they run in one concurrent superstep.
    g.add_edge("embed_query", "retrieve_documents")
    g.add_edge("embed_query", "recall_memory")
    g.add_edge("embed_query", "load_recent_turns")

    # Only document retrieval feeds rerank. The other two branches join at
    # assemble_context, which LangGraph waits for automatically.
    g.add_edge("retrieve_documents", "rerank")
    g.add_edge("rerank", "assemble_context")
    g.add_edge("recall_memory", "assemble_context")
    g.add_edge("load_recent_turns", "assemble_context")

    g.add_edge("assemble_context", END)
    return g.compile()


_graph = None


def get_graph():
    global _graph
    if _graph is None:
        _graph = build_graph()
    return _graph


async def run_retrieval(
    *,
    owner_id: str,
    project_id: str,
    query: str,
    thread_id: str = "",
) -> RAGState:
    result = await get_graph().ainvoke(
        {
            "query": query,
            "owner_id": owner_id,
            "project_id": project_id,
            "thread_id": thread_id,
            "degraded": [],
        }
    )
    return result  # type: ignore[return-value]
