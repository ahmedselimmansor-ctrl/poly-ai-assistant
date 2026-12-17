# Poly AI Assistant RAG service

Retrieval for the Projects feature. Replaces the Go implementation that lived in
`backend/internal/projects` and `backend/internal/llm/embeddings.go`.

FastAPI, LangGraph, SQLAlchemy 2 async, Alembic, pgvector. Embeddings and
reranking from Alibaba Cloud Model Studio.

## What it does

    parse -> chunk -> embed -> store
    query -> embed -> hybrid search -> rerank -> context + citations

Retrieval runs as a LangGraph state machine so the three independent lookups,
documents, long-term memory and the recent turn window, execute concurrently and
each records its own degradation instead of failing the whole request.

## Design decisions worth knowing before you change anything

**Hybrid retrieval is not optional.** Dense vectors miss exact tokens: a part
number, an acronym, an Arabic proper noun. Lexical search misses paraphrase. The
two are fused with Reciprocal Rank Fusion, which combines ranks rather than
scores, because cosine distance and `ts_rank_cd` live on incomparable scales and
normalising them into a weighted sum quietly favours whichever scale is larger.
`LEXICAL_WEIGHT` exists because Arabic embeddings are trained on far less data
than English ones, so the lexical half carries more of the load in Arabic.

**The lexical half matches on OR, not AND.** `websearch_to_tsquery` ANDs
unquoted terms, so a natural-language question demands every lexeme co-occur in
one chunk, which almost never happens. Measured on the seeded corpus, the AND
form matched 0 chunks where OR matched 3, meaning the lexical signal silently
contributed nothing and retrieval quietly collapsed to dense-only. Matching and
ranking both use `ts_rank_cd` over the OR form, which already scores a chunk
hitting more terms above one hitting a single common word, so recall widens
without flooding the candidate set. User terms are stripped of tsquery operators
before being pasted into `to_tsquery`, which takes an operator expression rather
than free text.

**Retrieve wide, then rerank.** Fifty candidates in, eight out. Hybrid search
answers "what is similar to this query"; the cross-encoder reranker answers "does
this passage actually answer it". Skipping rerank and taking the top eight
directly is the standard way to get plausible, topical, wrong context, which is
worse than no context because the model will use it. Passages below
`RERANK_MIN_SCORE` are dropped rather than padded in: an empty context is a
better answer than a confident irrelevant one.

**Vector search always returns something.** It returns nearest neighbours, not
relevant ones. On a project with one unrelated document, a query about anything
still returns that document. The rerank floor is what stops that from becoming
context. Do not remove it.

**HNSW, not IVFFlat.** IVFFlat must be built on data that already exists and its
recall degrades as rows are added past the size its lists were tuned for. These
tables start empty and grow continuously, which is exactly IVFFlat's bad case.
The index uses `vector_cosine_ops` to match the `<=>` operator in the queries; a
mismatch does not error, it silently stops using the index.

**Each concurrent graph node opens its own session.** An `AsyncSession` is one
connection and one transaction and is not safe for concurrent use. Sharing the
request session across the fan-out raises inside every branch, and because each
node catches its own exceptions the symptom is not an error, it is retrieval
silently returning zero results. See the SESSION RULE comment in
`app/graph/rag_graph.py`.

**Arabic text is normalised at parse time.** PDF extractors emit Arabic as
presentation forms (U+FE70..U+FEFF) rather than base letters. Left alone that
tokenises into garbage, embeds into garbage, and ruins retrieval for the corpus
this product exists to serve. `normalise_arabic` applies NFKC to fold the
presentation block back to base letters, strips harakat and tatweel, and folds
Arabic-Indic digits. It runs on every document, not just Arabic ones, because
NFKC is safe for Latin and per-document language detection fails on the mixed
files this corpus is full of.

**Tenancy is a query-layer filter, not a convention.** `owner_id` and
`project_id` are denormalised onto `rag_chunks` so no retrieval query depends on
a join being present. A missing owner filter on a vector search returns another
user's passages, which is the worst failure this service can have.

## Embedding model

`tongyi-embedding-vision-flash` is multimodal: it embeds text and images into one
shared space, so project files carrying meaningful imagery (diagrams, scanned
pages, screenshots) become searchable alongside their prose. For a purely
textual corpus a text-only model is cheaper and usually sharper. That is why the
model is an environment variable rather than a constant, and why `embed_model`
is stored per chunk: a re-embed pass can find exactly the rows written by the
previous model instead of rebuilding the whole corpus.

`EMBED_DIMS` must match the model. It is asserted against the first live
response rather than trusted, because a mismatch otherwise surfaces as a pgvector
dimension error at INSERT that says nothing about which model caused it.
Changing it needs a migration: pgvector columns are typed by width.

## Running locally

    docker run -d --name pv-pg -e POSTGRES_PASSWORD=dev \
      -e POSTGRES_DB=aiworkspace_rag -p 55432:5432 pgvector/pgvector:pg16

    python3 -m venv .venv && ./.venv/bin/python3 -m pip install -r requirements.txt
    cp .env.example .env      # then set DASHSCOPE_API_KEY
    ./.venv/bin/python3 -m alembic upgrade head
    ./.venv/bin/python3 -m uvicorn app.main:app --reload --port 8080

## API

All routes except `/health` require `Authorization: Bearer $SERVICE_TOKEN`.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | Liveness plus a real database check |
| POST | `/v1/retrieve` | Query, returns context + citations + degraded stages |
| POST | `/v1/documents` | Upload and ingest a file (multipart) |
| GET | `/v1/documents` | List a project's documents and their status |
| DELETE | `/v1/documents/{id}` | Delete a document and its chunks |
| POST | `/v1/memories` | Store a long-term memory |
| DELETE | `/v1/memories/{id}` | Delete one |
| POST | `/v1/turns` | Append a turn, trims the window |

`/v1/retrieve` returns `degraded`, a list naming any stage that ran in a
fallback mode, for example `["rerank"]` when the reranker was unreachable and
the hybrid order was kept. Surface it. A silently worse answer is a bug nobody
finds.

## Status

Verified against a real Postgres 16 with pgvector 0.8.6: migration applies, HNSW
and GIN indexes are created as intended, the `tsv` column is genuinely generated,
ingest and dedupe work, hybrid retrieval populates both rank signals, Arabic
normalisation folds presentation forms correctly, and cross-tenant retrieval
returns no other owner's rows. Over HTTP end to end: a natural-language English
question returns three cited passages, an Arabic colloquial question ("كام يوم")
retrieves the formal Arabic article that answers it, and a request under a
different owner_id returns nothing.

NOT yet verified against live DashScope: there was no API key available when
this was written, so embedding and rerank calls were exercised against a stub.
The request and response shapes follow the documented API but the first run with
a real key must confirm them, in particular that `EMBED_DIMS` matches what
`tongyi-embedding-vision-flash` actually returns.

The Go backend now calls this service. `backend/internal/projects/ragclient.go`
delegates `Service.Context` here when `RAG_SERVICE_URL` is set, with a circuit
breaker and a fallback to the old lexical path when this service is unreachable.
The fallback exists because retrieval runs before the first streamed token: a
dependency blip should cost answer quality for a minute, not make the product
look broken. Ownership is proven in Go BEFORE the call, deliberately, rather than
relying on this service's own tenancy filter for that decision.
