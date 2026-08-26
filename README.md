# Pervagans

A bilingual **English / Arabic** AI workspace with full right-to-left support.

Ten frontier text models on one subscription, plus four things built on top of
them: editable AI **Presentations**, sandboxed live **Artifacts**, file-grounded
**Projects**, and an **Image Studio** , reachable from a Next.js web app, a
native Android client, and a Windows desktop shell, all on one account.

Arabic is treated as a first-class language throughout, not a translated menu:
RTL layout, Arabic-aware text normalisation in the retrieval pipeline, and an
Arabic-tuned lexical weight in hybrid search.

---

## Contents

- [What it does](#what-it-does)
- [System architecture](#system-architecture)
- [Request lifecycle](#request-lifecycle)
- [Retrieval pipeline](#retrieval-pipeline)
- [Database design](#database-design)
- [Repo layout](#repo-layout)
- [Local development](#local-development)
- [Tech stack](#tech-stack)

---

## What it does

| Surface | What it is |
|---|---|
| **Chat** | 10 text models across Anthropic, OpenAI, Google, Alibaba and xAI on one shared credit pool. Token streaming over SSE, separate reasoning channel, web search, deep research, and vision on 7 of the 10. |
| **Presentation** | Describe an idea, get a real **editable** deck — actual text nodes, not an image. 17 layout families, 110 themes, 6 chart types. Exports to PPTX (native OOXML shapes), PDF (rasterised slides + a searchable invisible text layer, Arabic included) and Markdown. |
| **Artifacts** | Model-authored HTML / SVG / documents / code rendered live inside a **null-origin sandboxed iframe**. Given an identity, an append-only revision history, and an optional public capability link. |
| **Projects** | Per-project files, custom instructions and durable memory. Uploads are parsed, chunked and indexed, then retrieved to ground each turn with citations. |
| **Image Studio** | 11 image models, aspect-ratio and seed control, batch generation, and a gallery. |

---

## System architecture

Three clients, one API. The Go backend is the system of record; a separate
Python service owns retrieval so the two schemas stay independently migratable.

```mermaid
flowchart TB
    subgraph clients["Clients"]
        WEB["Web · Next.js 14<br/>App Router, SSR"]
        AND["Android · Kotlin<br/>Jetpack Compose, native"]
        DESK["Desktop · Electron<br/>hardened Windows shell"]
    end

    LB["HTTP(S) Load Balancer<br/>managed TLS · CDN on the frontend"]

    subgraph cluster["Kubernetes cluster"]
        FE["Next.js pod<br/>SSR + /api/backend proxy<br/><i>CSRF trust boundary</i>"]
        BE["Go backend pod<br/>chi · pgx · no ORM"]
        RAG["RAG service pod<br/>FastAPI · LangGraph"]
    end

    subgraph data["Stateful"]
        PG[("PostgreSQL 16<br/>+ pgvector")]
        GCS[("Object storage<br/>media + installers")]
    end

    subgraph providers["Model providers"]
        P1["Anthropic"]
        P2["OpenAI"]
        P3["Google Vertex"]
        P4["Alibaba Model Studio"]
        P5["xAI"]
    end

    WEB --> LB
    AND --> LB
    DESK --> LB
    LB --> FE
    FE -->|"in-cluster HTTP"| BE
    BE -->|"embed · retrieve · memory"| RAG
    BE --> PG
    RAG --> PG
    BE --> GCS
    BE --> P1 & P2 & P3 & P4 & P5
    RAG -->|"embeddings + reranking"| P4
```

**Why the frontend proxies the API.** Clients never call the Go service
directly — it is cluster-internal. Every call goes through a Next.js route
handler that strips `authorization`, `origin`, `referer` and forwarded-IP
headers, then enforces same-origin on mutating methods. That handler *is* the
CSRF boundary; the Go backend never sees an `Origin` header and falls through to
session auth.

**Why retrieval is a separate service.** The RAG service owns its own tables and
never reads the backend's. The Go side passes `owner_id` and `project_id` as
opaque strings and the Python side scopes every query by them. Alembic and the Go
migrator would otherwise contend over one `schema_migrations` table.

---

## Request lifecycle

A single chat turn, end to end. The billing gate closes **before** the first SSE
byte, so an over-budget request gets a detectable HTTP 402 rather than a
half-open event stream.

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant N as Next.js proxy
    participant G as Go backend
    participant R as RAG service
    participant P as Postgres
    participant M as Model provider

    C->>N: POST /api/backend/api/chat/stream
    N->>N: strip headers · same-origin check
    N->>G: forward with session cookie

    G->>G: decode · sanitise · anon clamp
    G->>G: route for vision (before billing)

    par ownership and quota overlap
        G->>P: revalidate project ownership
    and
        G->>P: check + charge credits (one tx)
    end
    alt over budget or model locked
        G-->>C: 402 · no stream opened
    end

    G-->>C: SSE headers + open frame

    opt project is active
        G->>R: POST /v1/retrieve
        R->>P: hybrid search + rerank
        R-->>G: passages + citations
        G-->>C: event: citations
    end

    G->>M: streaming completion
    loop per token
        M-->>G: delta / reasoning
        G-->>C: event: delta | reasoning
    end

    G->>P: persist message + citations
    G-->>C: event: content → event: done
```

A `: ping` comment frame goes out every 15s so proxies do not idle-timeout a long
silent window, and the heartbeat goroutine is joined before the handler returns so
it can never write to a finalised response.

Refunds are gated on whether a charge actually landed: an upstream failure that
delivered **zero** visible tokens is refunded; one that delivered partial content
is not.

---

## Retrieval pipeline

Uploads become citable passages. Both retrieval signals live on one row, so a
single scan scores lexical and semantic together instead of joining two candidate
sets.

```mermaid
flowchart LR
    UP["Upload<br/>PDF · DOCX · text"] --> PARSE["Parse<br/>+ Arabic normalisation"]
    PARSE --> CHUNK["Chunk<br/>~1200 chars, 150 overlap<br/>heading breadcrumb kept"]
    CHUNK --> EMB["Embed<br/>1024-dim, batched"]
    EMB --> STORE[("rag_chunks<br/>vector + tsvector")]

    Q["Query"] --> QE["Embed query"]
    Q --> LEX["Lexical<br/>tsvector, 'simple' config"]
    QE --> DENSE["Dense<br/>cosine similarity"]
    STORE -.-> LEX
    STORE -.-> DENSE
    LEX --> FUSE["Weighted fusion<br/>lexical weight 0.35"]
    DENSE --> FUSE
    FUSE --> RERANK["Cross-encoder rerank<br/>top 8, min score 0.15"]
    RERANK --> CTX["Grounded context<br/>+ citations"]
```

Two Arabic-specific decisions are load-bearing:

- **`to_tsvector('simple')`, not `'english'`.** The corpus is mixed Arabic and
  English, and the English stemmer mangles Arabic tokens.
- **Lexical weight is tuned up, not left at a symmetric default.** Arabic
  embeddings are trained on far less data than English ones, so the lexical
  signal carries proportionally more of the load. PDF extractors also emit Arabic
  presentation forms that would otherwise tokenise into garbage, which is what the
  normalisation pass in parsing exists to fix.

The `tsv` column is **generated, not application-written**, so it can never drift
from the content it indexes.

---

## Database design

One PostgreSQL instance, two independently-migrated schemas.

### Core schema — owned by the Go backend

31 tables. `users` is the root of the ownership graph: account deletion is a
single `DELETE FROM users` and the foreign-key graph does the rest, so a table
added by a later migration cannot be silently missed.

```mermaid
erDiagram
    users ||--o{ sessions : "authenticates"
    users ||--o{ chats : owns
    users ||--o{ projects : owns
    users ||--o{ artifacts : owns
    users ||--o{ presentations : owns
    users ||--o{ media_assets : owns
    users ||--o{ usage_ledger : "meters"
    users ||--o{ payments : "billed (SET NULL)"
    users ||--o{ audit_log : "acted (SET NULL)"

    chats ||--o{ chat_messages : contains
    chats ||--o| artifacts : "originates (SET NULL)"

    projects ||--o{ project_files : holds
    projects ||--o{ project_memory : remembers
    project_files ||--o{ project_chunks : "chunked into"

    artifacts ||--o{ artifact_versions : "append-only history"

    users {
        uuid id PK
        text email UK
        text password_hash
        text plan "free|pro|max"
        bool is_admin
    }
    chats {
        uuid id PK
        uuid user_id FK
        text model
        text mode
    }
    chat_messages {
        uuid id PK
        uuid chat_id FK
        text role
        text content
        jsonb citations
    }
    projects {
        uuid id PK
        uuid user_id FK
        text name
        text instructions
    }
    project_chunks {
        uuid id PK
        uuid file_id FK
        int idx
        text content
        tsvector tsv "GENERATED"
    }
    artifacts {
        uuid id PK
        uuid user_id FK
        uuid chat_id FK "SET NULL"
        text kind "html|svg|document|code"
        int head_version
        uuid share_id UK "nullable capability"
    }
    artifact_versions {
        uuid id PK
        uuid artifact_id FK
        int version "UNIQUE per artifact"
        text code "immutable"
    }
    usage_ledger {
        uuid id PK
        uuid user_id FK
        text operation
        int credits "negative = refund"
    }
```

### Retrieval schema , owned by the RAG service

```mermaid
erDiagram
    rag_documents ||--o{ rag_chunks : "parsed into"

    rag_documents {
        uuid id PK
        string owner_id "tenancy"
        string project_id "tenancy"
        text filename
        string content_hash "dedupe, partial UK"
        string status "pending→ready|failed"
        int chunk_count
    }
    rag_chunks {
        uuid id PK
        uuid document_id FK
        string owner_id "denormalised"
        string project_id "denormalised"
        text content
        text heading "breadcrumb"
        vector embedding "1024-dim"
        tsvector tsv "GENERATED"
    }
    rag_memories {
        uuid id PK
        string owner_id
        string project_id "NULL = account-wide"
        text content
        string kind "fact|preference|decision|correction"
        vector embedding
        int hit_count
    }
    rag_turns {
        uuid id PK
        string owner_id
        string thread_id
        string role
        text content
    }
```

### Design rules the schema enforces

**Ownership is a SQL predicate, never a Go `if`.** Every authenticated statement
carries `AND user_id = $n`. A non-owner therefore gets *exactly* what a
non-existent id gets — both 404 — so the endpoint leaks no existence information
and there is no branch to forget.

**Tenancy is denormalised onto `rag_chunks` on purpose.** `owner_id` and
`project_id` are copied from the parent document so every retrieval query filters
on one table alone. A tenancy filter must never depend on a join being present:
a missing owner filter on a vector search silently returns another user's
passages, which is the worst failure this service can have.

**History is append-only where it matters.** `artifact_versions` has no
`updated_at` and no touch trigger , a version's body is immutable once written,
and "restore" *appends* the old code as a new version rather than rewinding.
`audit_log` is append-only at the database level: `UPDATE` and `DELETE` are
revoked and a trigger raises on any change except the anonymising cascade from a
user deletion.

**Version numbers are derived in SQL, never read into Go and incremented.**
A single `INSERT … SELECT COALESCE(MAX(version),0)+1 … RETURNING version` runs
under a `SELECT … FOR UPDATE` on the parent row, with a `UNIQUE (artifact_id,
version)` constraint as the backstop and a bounded retry above it.

**Credits are derived, not stored.** There is no balance column — the balance is
`SUM(credits)` over `usage_ledger` for the current calendar month. Check and
charge happen in one transaction under a per-user advisory lock, which closes the
TOCTOU race where concurrent requests all read the same pre-charge total.

**Deletion is deliberate about what survives.** Payment records and audit rows
are **anonymised, not destroyed** , the first because a Merchant-of-Record
collected real money and tax reconciliation depends on it, the second because the
table is append-only by construction.

### Migrations

The backend embeds its migrations and applies them at boot , there is no separate
migrate step or Job. Replicas serialise through a Postgres session advisory lock,
so starting several at once is safe: the loser blocks, then finds everything
applied and skips.

> **House rule:** a migration already applied in production must never have its
> executable content edited. The runner records the *filename* as done, so the
> edit silently never runs , and the file then lies about the live schema for
> everyone who reads it. Add a new numbered file instead.

---

## Repo layout

```
apps/
  web/                 Next.js 14 App Router — the canonical client
  desktop/             Electron shell (Windows), kept out of npm workspaces
backend/               Go 1.24 · chi · pgx , API, auth, chat, billing, decks
  internal/db/migrations/    embedded SQL, applied at boot
services/
  rag/                 FastAPI · LangGraph · SQLAlchemy · pgvector
pervagans-android/     Native Kotlin + Jetpack Compose
infra/
  helm/pervagans/      the chart that deploys the stack
  k8s/
```

---

## Local development

Postgres, Redis, the backend and the frontend come up together:

```bash
cp .env.example .env && docker compose up -d --build
```

Or run the halves directly:

```bash
cd backend && go run .
```

```bash
cd apps/web && npm install && npm run dev
```

```bash
cd services/rag && uv sync && uv run uvicorn app.main:app --reload
```

---

## Tech stack

| Layer | Choice |
|---|---|
| Web | Next.js 14 (App Router), React 18, TypeScript 5.6, hand-written CSS , no Tailwind, no CSS-in-JS |
| Backend | Go 1.24, `go-chi/chi`, `jackc/pgx` , no ORM, no codegen, every query hand-written SQL |
| Retrieval | Python, FastAPI, LangGraph, SQLAlchemy + Alembic, pgvector |
| Android | Kotlin, Jetpack Compose, OkHttp with SSE , native, not a WebView |
| Desktop | Electron with `contextIsolation`, sandbox, and a navigation allowlist |
| Data | PostgreSQL 16 + pgvector, object storage for media |
| Observability | Prometheus metrics, OpenTelemetry tracing (no-op unless configured) |

---

## License

Proprietary , © 2026 Pervagans AI. All rights reserved.
