"""DashScope client: embeddings and reranking.

Two models, both from Alibaba Cloud Model Studio and both configurable:
  - embeddings: tongyi-embedding-vision-flash (multimodal, text + image)
  - reranking:  qwen3-rerank

Failure policy differs between them ON PURPOSE, because the consequences differ:

  Embedding failures FAIL LOUD. A chunk written with a null embedding is
  invisible to semantic search forever, and nothing later notices. The ingest
  path must see the error and mark the document failed so it can be retried.

  Rerank failures FAIL SOFT. If the reranker is down, hybrid search has already
  produced a usable candidate ordering; degrading to that order is far better
  than returning nothing. The caller is told rerank was skipped so it can be
  surfaced rather than hidden.
"""

from __future__ import annotations

import asyncio
import logging

import httpx
from tenacity import (
    retry,
    retry_if_exception_type,
    stop_after_attempt,
    wait_exponential,
)

from ..config import get_settings

log = logging.getLogger(__name__)


class EmbeddingError(RuntimeError):
    """Raised when embeddings could not be produced. Never swallowed."""


class DashScopeClient:
    def __init__(self, client: httpx.AsyncClient | None = None) -> None:
        self._s = get_settings()
        self._client = client or httpx.AsyncClient(
            base_url=self._s.dashscope_base_url,
            timeout=httpx.Timeout(60.0, connect=10.0),
            headers={"Authorization": f"Bearer {self._s.dashscope_api_key}"},
        )

    async def aclose(self) -> None:
        await self._client.aclose()

    # ── Embeddings ──────────────────────────────────────────────────────

    async def embed(self, texts: list[str]) -> list[list[float]]:
        """Embed texts, returning one vector per input IN THE SAME ORDER.

        Order preservation is a hard contract: callers zip the result straight
        onto their chunk list. DashScope returns a `text_index` per embedding
        and does not promise ordering, so the response is explicitly sorted by
        it rather than trusted to arrive in order.
        """
        if not texts:
            return []
        if not self._s.dashscope_api_key:
            raise EmbeddingError("DASHSCOPE_API_KEY is not set")

        batches = [
            texts[i : i + self._s.embed_batch]
            for i in range(0, len(texts), self._s.embed_batch)
        ]
        sem = asyncio.Semaphore(self._s.embed_concurrency)

        async def run(batch: list[str]) -> list[list[float]]:
            async with sem:
                return await self._embed_batch(batch)

        results = await asyncio.gather(*(run(b) for b in batches))
        flat = [vec for batch in results for vec in batch]

        if len(flat) != len(texts):
            raise EmbeddingError(
                f"embedding count mismatch: got {len(flat)} for {len(texts)} inputs"
            )
        return flat

    @retry(
        stop=stop_after_attempt(3),
        wait=wait_exponential(multiplier=1, min=1, max=8),
        retry=retry_if_exception_type((httpx.TransportError, httpx.HTTPStatusError)),
        reraise=True,
    )
    async def _embed_batch(self, batch: list[str]) -> list[list[float]]:
        # The multimodal embedding endpoint takes a list of typed contents, so a
        # future image chunk is {"image": url} alongside these {"text": ...}
        # entries with no shape change. That is the whole reason for picking a
        # multimodal embedding model.
        payload = {
            "model": self._s.embed_model,
            "input": {"contents": [{"text": t} for t in batch]},
        }
        try:
            r = await self._client.post(
                "/services/embeddings/multimodal-embedding/multimodal-embedding",
                json=payload,
            )
            r.raise_for_status()
        except httpx.HTTPStatusError as e:
            # 4xx other than 429 will never succeed on retry; surface at once.
            if e.response.status_code != 429 and 400 <= e.response.status_code < 500:
                raise EmbeddingError(
                    f"embedding rejected ({e.response.status_code}): {e.response.text[:300]}"
                ) from e
            raise

        data = r.json()
        embeddings = (data.get("output") or {}).get("embeddings")
        if not isinstance(embeddings, list):
            raise EmbeddingError(f"unexpected embedding response shape: {str(data)[:300]}")

        ordered = sorted(embeddings, key=lambda e: e.get("text_index", e.get("index", 0)))
        vectors: list[list[float]] = []
        for item in ordered:
            vec = item.get("embedding")
            if not isinstance(vec, list) or not vec:
                raise EmbeddingError(f"missing embedding vector in item: {str(item)[:200]}")
            if len(vec) != self._s.embed_dims:
                # Caught here rather than at INSERT, where pgvector would raise
                # a dimension error that says nothing about which model caused it.
                raise EmbeddingError(
                    f"model {self._s.embed_model} returned {len(vec)} dims, "
                    f"but EMBED_DIMS is {self._s.embed_dims}. Fix the setting and "
                    f"run a re-embed; the column type is fixed at the configured width."
                )
            vectors.append([float(x) for x in vec])
        return vectors

    # ── Reranking ───────────────────────────────────────────────────────

    async def rerank(
        self, query: str, documents: list[str], top_n: int
    ) -> list[tuple[int, float]] | None:
        """Score documents against the query.

        Returns (original_index, relevance_score) pairs, best first, or None if
        reranking could not run. None is a signal to fall back to the incoming
        order, NOT an error: see the module docstring.
        """
        if not documents or not self._s.rerank_enabled:
            return None
        if not self._s.dashscope_api_key:
            log.warning("rerank skipped: DASHSCOPE_API_KEY is not set")
            return None

        payload = {
            "model": self._s.rerank_model,
            "input": {"query": query, "documents": documents},
            "parameters": {"top_n": min(top_n, len(documents)), "return_documents": False},
        }
        try:
            r = await self._client.post("/services/rerank/text-rerank/text-rerank", json=payload)
            r.raise_for_status()
            results = (r.json().get("output") or {}).get("results") or []
            scored = [
                (int(item["index"]), float(item["relevance_score"]))
                for item in results
                if "index" in item and "relevance_score" in item
            ]
            if not scored:
                log.warning("rerank returned no usable results; keeping search order")
                return None
            return sorted(scored, key=lambda p: p[1], reverse=True)
        except Exception as e:  # noqa: BLE001 - deliberate fail-soft
            log.warning("rerank failed, falling back to hybrid order: %s", e)
            return None


_client: DashScopeClient | None = None


def get_client() -> DashScopeClient:
    global _client
    if _client is None:
        _client = DashScopeClient()
    return _client
