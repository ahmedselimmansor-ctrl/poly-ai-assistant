"""Runtime configuration for the RAG service.

Every value is environment-driven with a working local default, so the service
starts on a laptop with only DATABASE_URL and DASHSCOPE_API_KEY set, and the
same image runs in production with nothing but env changes.

Model ids are deliberately configurable rather than hardcoded. The Go service
this replaces learned that lesson the hard way: its embedding model id lived in
a constant, so swapping it meant a rebuild and a redeploy. Here a model swap is
an env change plus a re-embed pass, and because the model id is stored per chunk
(see models.Chunk.embed_model), a re-embed can find exactly the rows written by
the old model instead of rebuilding the whole corpus.
"""

from __future__ import annotations

from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env", env_file_encoding="utf-8", extra="ignore"
    )

    # ── Database ────────────────────────────────────────────────────────
    # asyncpg driver. Alembic rewrites this to psycopg for its sync engine
    # (see migrations/env.py) so one env var drives both.
    database_url: str = Field(
        default="postgresql+asyncpg://postgres:dev@localhost:55432/aiworkspace_rag"
    )
    db_pool_size: int = 10
    db_max_overflow: int = 5
    # Statement timeout in ms, applied per connection. A runaway vector scan
    # over a large corpus should fail loudly, not hold a pool slot forever.
    db_statement_timeout_ms: int = 30_000

    # ── DashScope (Alibaba Cloud Model Studio) ──────────────────────────
    dashscope_api_key: str = Field(default="")
    # The international endpoint. Mainland accounts use dashscope.aliyuncs.com;
    # the key and the base URL must come from the SAME account or every call
    # 401s, which is a confusing failure to debug from the error alone.
    dashscope_base_url: str = Field(
        default="https://dashscope-intl.aliyuncs.com/api/v1"
    )

    # Embedding model. Owner's choice: tongyi-embedding-vision-flash, a
    # MULTIMODAL model that embeds text and images into one shared space. That
    # is the right pick if project files carry meaningful imagery (diagrams,
    # scanned pages, screenshots) that should be searchable alongside the prose.
    # For a purely textual corpus a text-only model is cheaper and usually
    # sharper, which is why this is an env var and not a constant.
    embed_model: str = Field(default="tongyi-embedding-vision-flash")
    # Vector width. MUST match the model. Changing it requires a migration
    # because pgvector columns are typed by dimension, so this is asserted
    # against the first live response rather than trusted blindly.
    embed_dims: int = Field(default=1024)
    embed_batch: int = 10
    embed_concurrency: int = 4

    # Reranker. Runs over the candidate set retrieved by hybrid search and
    # reorders by true query-document relevance rather than embedding distance.
    rerank_model: str = Field(default="qwen3-rerank")
    rerank_enabled: bool = True

    # ── Retrieval shape ─────────────────────────────────────────────────
    # Cast a wide net, then let the reranker cut it down. Retrieving only
    # top_k directly from the vector index and skipping rerank is the classic
    # way to get plausible-but-wrong context: embedding distance is a similarity
    # proxy, not a relevance judgement.
    retrieve_candidates: int = 50
    rerank_top_k: int = 8
    # Below this rerank score a passage is dropped entirely rather than padded
    # into the prompt. An empty context is a better outcome than a confidently
    # irrelevant one.
    rerank_min_score: float = 0.15
    # Weight of the lexical (full-text) signal when fusing with the vector
    # signal. Arabic retrieval leans harder on lexical than English does,
    # because the embedding models are trained on far less Arabic.
    lexical_weight: float = 0.35

    # ── Chunking ────────────────────────────────────────────────────────
    chunk_target_chars: int = 1_200
    chunk_overlap_chars: int = 150
    chunk_min_chars: int = 80

    # ── Memory ──────────────────────────────────────────────────────────
    # Short-term: how many recent turns are carried verbatim.
    short_term_turns: int = 12
    # Long-term: durable facts distilled from conversation. Retrieved by
    # embedding like any other passage, capped so memory never crowds out the
    # document context it is supposed to supplement.
    long_term_top_k: int = 5

    # ── Service ─────────────────────────────────────────────────────────
    # Shared secret checked on every request. The Go backend is the only
    # intended caller; this service is never exposed to the public internet.
    service_token: str = Field(default="")
    log_level: str = "INFO"


@lru_cache
def get_settings() -> Settings:
    return Settings()
