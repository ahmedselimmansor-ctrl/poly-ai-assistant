"""Initial RAG schema: documents, chunks, memories, turns.

Index choices, which are the load-bearing decisions here:

  HNSW over IVFFlat for both vector columns. IVFFlat must be built on data that
  already exists, and its recall degrades as rows are added past the point the
  lists were sized for. This table starts empty and grows continuously, which is
  exactly IVFFlat's bad case. HNSW builds incrementally and holds its recall.

  vector_cosine_ops, matching the `<=>` operator the queries use. A mismatch
  here does not error, it silently stops using the index, and the only symptom
  is that search gets slow as the table grows.

  GIN on the generated tsvector for the lexical half.

  m=16, ef_construction=64 are pgvector's defaults, kept deliberately: they are
  a sane recall/build-time balance, and tuning them without a golden set to
  measure recall against is guesswork.

Revision ID: 0001_initial
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from pgvector.sqlalchemy import Vector

from app.config import get_settings

revision = "0001_initial"
down_revision = None
branch_labels = None
depends_on = None

DIMS = get_settings().embed_dims


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS vector")

    op.create_table(
        "rag_documents",
        sa.Column("id", sa.dialects.postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("owner_id", sa.String(64), nullable=False),
        sa.Column("project_id", sa.String(64), nullable=False),
        sa.Column("filename", sa.Text, nullable=False),
        sa.Column("mime", sa.String(128), nullable=False, server_default=""),
        sa.Column("byte_size", sa.Integer, nullable=False, server_default="0"),
        sa.Column("content_hash", sa.String(64), nullable=False, server_default=""),
        sa.Column("status", sa.String(16), nullable=False, server_default="pending"),
        sa.Column("error", sa.Text, nullable=False, server_default=""),
        sa.Column("page_count", sa.Integer, nullable=False, server_default="0"),
        sa.Column("chunk_count", sa.Integer, nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint(
            "status in ('pending','parsing','chunking','embedding','ready','failed')",
            name="ck_rag_documents_status",
        ),
    )
    op.create_index("ix_rag_documents_scope", "rag_documents", ["owner_id", "project_id"])
    op.execute(
        "CREATE UNIQUE INDEX uq_rag_documents_hash ON rag_documents "
        "(owner_id, project_id, content_hash) WHERE length(content_hash) > 0"
    )

    op.create_table(
        "rag_chunks",
        sa.Column("id", sa.dialects.postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "document_id",
            sa.dialects.postgresql.UUID(as_uuid=True),
            sa.ForeignKey("rag_documents.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("owner_id", sa.String(64), nullable=False),
        sa.Column("project_id", sa.String(64), nullable=False),
        sa.Column("ordinal", sa.Integer, nullable=False, server_default="0"),
        sa.Column("content", sa.Text, nullable=False),
        sa.Column("heading", sa.Text, nullable=False, server_default=""),
        sa.Column("page", sa.Integer, nullable=False, server_default="0"),
        sa.Column("embedding", Vector(DIMS), nullable=True),
        sa.Column("embed_model", sa.String(128), nullable=False, server_default=""),
        sa.Column("embed_dim", sa.Integer, nullable=False, server_default="0"),
        sa.Column(
            "tsv",
            sa.dialects.postgresql.TSVECTOR,
            sa.Computed(
                "to_tsvector('simple', coalesce(heading, '') || ' ' || content)",
                persisted=True,
            ),
            nullable=True,
        ),
        sa.Column("meta", sa.dialects.postgresql.JSONB, nullable=False, server_default="{}"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_rag_chunks_scope", "rag_chunks", ["owner_id", "project_id"])
    op.create_index("ix_rag_chunks_document", "rag_chunks", ["document_id"])
    op.execute("CREATE INDEX ix_rag_chunks_tsv ON rag_chunks USING gin (tsv)")
    op.execute(
        "CREATE INDEX ix_rag_chunks_embedding ON rag_chunks "
        "USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64)"
    )

    op.create_table(
        "rag_memories",
        sa.Column("id", sa.dialects.postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("owner_id", sa.String(64), nullable=False),
        sa.Column("project_id", sa.String(64), nullable=True),
        sa.Column("content", sa.Text, nullable=False),
        sa.Column("kind", sa.String(24), nullable=False, server_default="fact"),
        sa.Column("source_ref", sa.Text, nullable=False, server_default=""),
        sa.Column("hit_count", sa.Integer, nullable=False, server_default="0"),
        sa.Column("embedding", Vector(DIMS), nullable=True),
        sa.Column("embed_model", sa.String(128), nullable=False, server_default=""),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint(
            "kind in ('fact','preference','decision','correction')",
            name="ck_rag_memories_kind",
        ),
    )
    op.create_index("ix_rag_memories_scope", "rag_memories", ["owner_id", "project_id"])
    op.execute(
        "CREATE INDEX ix_rag_memories_embedding ON rag_memories "
        "USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64)"
    )

    op.create_table(
        "rag_turns",
        sa.Column("id", sa.dialects.postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("owner_id", sa.String(64), nullable=False),
        sa.Column("thread_id", sa.String(64), nullable=False),
        sa.Column("role", sa.String(16), nullable=False),
        sa.Column("content", sa.Text, nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("role in ('user','assistant','system')", name="ck_rag_turns_role"),
    )
    op.create_index("ix_rag_turns_thread", "rag_turns", ["owner_id", "thread_id", "created_at"])


def downgrade() -> None:
    op.drop_table("rag_turns")
    op.drop_table("rag_memories")
    op.drop_table("rag_chunks")
    op.drop_table("rag_documents")
    # The extension is deliberately NOT dropped: another schema in the same
    # database may be using it, and dropping it would take their columns with it.
