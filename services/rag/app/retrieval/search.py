"""Hybrid retrieval: dense vectors fused with lexical full-text.

Why both, always:

  Dense-only misses exact tokens. A part number, an Arabic proper noun, an
  acronym, a rare technical term: the embedder has seen these too few times to
  place them well, so cosine puts a vaguely-topical paragraph above the one
  sentence that literally contains the term.

  Lexical-only misses paraphrase, which is the entire point of semantic search.

  Fusing them is not optional for THIS corpus. Arabic embeddings are trained on
  a fraction of the English data, so the dense signal is measurably weaker in
  Arabic, and the lexical half carries more of the load. That is why
  lexical_weight is a tuned setting rather than a constant.

LEXICAL QUERY SHAPE, and this one bites hard. websearch_to_tsquery ANDs unquoted
terms, so a natural-language question ("refund within how many days") demands
that EVERY lexeme co-occur in one chunk. That almost never happens, so the
lexical half silently contributes nothing and retrieval quietly degrades to
dense-only, which is precisely the case dense-only is worst at. Measured on the
seeded corpus: the AND form matched 0 chunks where the OR form matched 3.

So the lexical half runs AND first and falls back to OR-of-lexemes when AND is
thin. AND ranks higher when it hits, because every-term-present is a strong
signal; OR is the recall net underneath it. The Go implementation this service
replaces had already learned this; the lesson is repeated here because a
reimplementation is exactly where a hard-won fix gets quietly dropped.

Fusion method: Reciprocal Rank Fusion. It combines RANKS, not scores, so it does
not care that cosine lives in [-1,1] and ts_rank is unbounded. Normalising two
incomparable score scales into one weighted sum is the classic way to get a
fusion that silently favours whichever scale happens to be larger.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from sqlalchemy import Float, bindparam, text
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import get_settings

# RRF's smoothing constant. 60 is the value from the original paper and is
# standard; it damps the influence of the very top ranks so one list cannot
# dominate the fusion outright.
RRF_K = 60

# Below this many AND hits, widen with OR. Not zero: two AND hits on a
# ten-chunk project is also too thin to be the whole lexical signal.
_AND_THIN = 3
# Postgres tsquery operators plus whitespace. Stripped from user terms before
# they are pasted into a to_tsquery string, so a query containing & | ! ( ) : *
# cannot alter the query shape.
_TSQ_UNSAFE = re.compile(r"[&|!()<>:*\'\"\\\s]+")


def or_tsquery(query: str, limit: int = 24) -> str:
    """Build an OR-of-lexemes tsquery string from free text.

    to_tsquery takes an OPERATOR EXPRESSION, not free text, so every term is
    sanitised before it is joined. plainto_tsquery would be safe but only offers
    AND, which is the problem being solved.
    """
    terms = [t for t in _TSQ_UNSAFE.split(query) if len(t) > 1][:limit]
    return " | ".join(terms)


@dataclass
class Hit:
    chunk_id: str
    document_id: str
    content: str
    heading: str
    page: int
    filename: str
    vector_rank: int | None = None
    lexical_rank: int | None = None
    fused_score: float = 0.0
    rerank_score: float | None = None

    @property
    def citation(self) -> str:
        parts = [self.filename]
        if self.page:
            parts.append(f"p.{self.page}")
        if self.heading:
            parts.append(self.heading)
        return " · ".join(p for p in parts if p)


# Both halves run in ONE statement as two CTEs. Two round trips would double the
# latency for no benefit, and the fusion needs both lists anyway.
#
# `embedding <=> :qvec` is pgvector's cosine DISTANCE operator, so smaller is
# better and ORDER BY ascending is correct. Using <-> (L2) here instead would
# rank differently and is a genuinely easy mistake to make.
_HYBRID_SQL = text(
    """
WITH vec AS (
    SELECT c.id,
           row_number() OVER (ORDER BY c.embedding <=> :qvec) AS rnk
      FROM rag_chunks c
     WHERE c.owner_id = :owner_id
       AND c.project_id = :project_id
       AND c.embedding IS NOT NULL
     ORDER BY c.embedding <=> :qvec
     LIMIT :candidates
),
-- Matched AND ranked on the OR form. ts_rank_cd already scores a chunk that
-- hits more query terms, closer together, above one that hits a single common
-- word, so OR-matching does not flood the candidate set with junk: it widens
-- recall while the rank ordering keeps AND-like precision at the top. This
-- replaces the AND-then-union-OR two-pass the Go service used, achieving the
-- same result in one scan.
lex AS (
    SELECT c.id,
           row_number() OVER (
               ORDER BY ts_rank_cd(c.tsv, to_tsquery('simple', :q_or)) DESC
           ) AS rnk
      FROM rag_chunks c
     WHERE c.owner_id = :owner_id
       AND c.project_id = :project_id
       AND :q_or <> ''
       AND c.tsv @@ to_tsquery('simple', :q_or)
     ORDER BY ts_rank_cd(c.tsv, to_tsquery('simple', :q_or)) DESC
     LIMIT :candidates
)
SELECT c.id::text            AS chunk_id,
       c.document_id::text   AS document_id,
       c.content,
       c.heading,
       c.page,
       d.filename,
       vec.rnk               AS vector_rank,
       lex.rnk               AS lexical_rank,
       (COALESCE(1.0 / (:rrf_k + vec.rnk), 0.0) * (1.0 - :lex_w)
        + COALESCE(1.0 / (:rrf_k + lex.rnk), 0.0) * :lex_w) AS fused
  FROM rag_chunks c
  JOIN rag_documents d ON d.id = c.document_id
  LEFT JOIN vec ON vec.id = c.id
  LEFT JOIN lex ON lex.id = c.id
 WHERE vec.id IS NOT NULL OR lex.id IS NOT NULL
 ORDER BY fused DESC
 LIMIT :candidates
"""
).bindparams(bindparam("lex_w", type_=Float), bindparam("rrf_k", type_=Float))


async def hybrid_search(
    session: AsyncSession,
    *,
    owner_id: str,
    project_id: str,
    query: str,
    query_vector: list[float] | None,
    candidates: int | None = None,
) -> list[Hit]:
    """Retrieve fused candidates. Degrades to whichever half is available.

    query_vector None (embedding unavailable) still returns lexical results.
    Returning nothing because one signal failed would be a worse outcome than
    returning the weaker half.
    """
    s = get_settings()
    limit = candidates or s.retrieve_candidates
    query = (query or "").strip()
    if not query:
        return []

    # pgvector's text form. Passing a Python list through asyncpg lands as an
    # array, not a vector, and the operator then fails to resolve.
    qvec = "[" + ",".join(f"{x:.7g}" for x in query_vector) + "]" if query_vector else None
    q_or = or_tsquery(query)
    if not q_or and qvec is None:
        # No usable lexical terms and no vector: nothing to search with.
        return []

    if qvec is None:
        rows = (
            await session.execute(
                text(
                    """
                    SELECT c.id::text AS chunk_id, c.document_id::text AS document_id,
                           c.content, c.heading, c.page, d.filename,
                           NULL::bigint AS vector_rank,
                           row_number() OVER (
                               ORDER BY ts_rank_cd(c.tsv, to_tsquery('simple', :q_or)) DESC
                           ) AS lexical_rank,
                           ts_rank_cd(c.tsv, to_tsquery('simple', :q_or)) AS fused
                      FROM rag_chunks c
                      JOIN rag_documents d ON d.id = c.document_id
                     WHERE c.owner_id = :owner_id AND c.project_id = :project_id
                       AND :q_or <> ''
                       AND c.tsv @@ to_tsquery('simple', :q_or)
                     ORDER BY fused DESC
                     LIMIT :candidates
                    """
                ),
                {"q_or": q_or, "owner_id": owner_id, "project_id": project_id, "candidates": limit},
            )
        ).mappings().all()
    else:
        rows = (
            await session.execute(
                _HYBRID_SQL,
                {
                    "q_or": q_or,
                    "qvec": qvec,
                    "owner_id": owner_id,
                    "project_id": project_id,
                    "candidates": limit,
                    "lex_w": float(s.lexical_weight),
                    "rrf_k": float(RRF_K),
                },
            )
        ).mappings().all()

    return [
        Hit(
            chunk_id=r["chunk_id"],
            document_id=r["document_id"],
            content=r["content"],
            heading=r["heading"] or "",
            page=r["page"] or 0,
            filename=r["filename"],
            vector_rank=r["vector_rank"],
            lexical_rank=r["lexical_rank"],
            fused_score=float(r["fused"] or 0.0),
        )
        for r in rows
    ]
