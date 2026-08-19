"""Reranking: turn a candidate list into a relevance-ordered shortlist.

Hybrid search answers "which passages are similar to this query". A cross-encoder
reranker answers the different and more useful question "does this passage
actually ANSWER this query", because it reads the query and the passage together
instead of comparing two independently-computed vectors.

That is why the pipeline retrieves ~50 and keeps ~8. Retrieving 8 directly and
skipping this step is the standard way to end up with plausible, topical, wrong
context, which is worse than no context because the model will use it.
"""

from __future__ import annotations

import logging

from ..clients.dashscope import get_client
from ..config import get_settings
from .search import Hit

log = logging.getLogger(__name__)


async def rerank_hits(query: str, hits: list[Hit]) -> tuple[list[Hit], bool]:
    """Return (shortlist, reranked).

    `reranked` is False when the reranker was unavailable and the hybrid order
    was kept. The caller surfaces that rather than hiding it, because retrieval
    quality is quietly lower in that state and a silent degradation is a bug
    nobody ever finds.
    """
    s = get_settings()
    if not hits:
        return [], False

    # The heading is included in the reranked text for the same reason it is
    # included in the embedded text: without it, near-identical boilerplate
    # under different sections is indistinguishable.
    docs = [f"{h.heading}\n{h.content}".strip() if h.heading else h.content for h in hits]

    scored = await get_client().rerank(query, docs, top_n=s.rerank_top_k)
    if scored is None:
        return hits[: s.rerank_top_k], False

    out: list[Hit] = []
    for idx, score in scored:
        if idx < 0 or idx >= len(hits):
            log.warning("reranker returned out-of-range index %d for %d docs", idx, len(hits))
            continue
        if score < s.rerank_min_score:
            # Everything below is worse still, since scored is sorted desc.
            break
        hit = hits[idx]
        hit.rerank_score = score
        out.append(hit)

    # Every candidate scoring below the floor is a real and meaningful answer:
    # the project genuinely contains nothing relevant. Returning the top few
    # anyway would manufacture context out of noise.
    return out[: s.rerank_top_k], True
