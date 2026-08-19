"""SQLAlchemy ORM models for the RAG service.

Ownership note: this service owns these tables outright. It does NOT read or
write the Go backend's tables (users, chats, projects, space_chunks). The Go
service passes an owner_id and a project_id as opaque strings and this service
scopes everything by them. That keeps the two schemas independently migratable,
which matters because Alembic and the Go migrator would otherwise fight over one
schema_migrations table.

Every query in retrieval/ filters by owner_id. That is the tenancy boundary and
it is enforced at the query layer, not by convention: a missing owner filter on
a vector search would silently return another user's passages, which is the
worst failure this service can have.
"""

from __future__ import annotations

import uuid
from datetime import datetime

from pgvector.sqlalchemy import Vector
from sqlalchemy import (
    CheckConstraint,
    Computed,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB, TSVECTOR, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

from .config import get_settings

DIMS = get_settings().embed_dims


class Base(DeclarativeBase):
    pass


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class Document(Base, TimestampMixin):
    """One uploaded file inside a project."""

    __tablename__ = "rag_documents"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[str] = mapped_column(String(64), nullable=False)
    project_id: Mapped[str] = mapped_column(String(64), nullable=False)

    filename: Mapped[str] = mapped_column(Text, nullable=False)
    mime: Mapped[str] = mapped_column(String(128), nullable=False, default="")
    byte_size: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # sha256 of the raw bytes. Re-uploading an identical file inside the same
    # project is a no-op rather than a second copy plus a second embedding bill.
    content_hash: Mapped[str] = mapped_column(String(64), nullable=False, default="")

    # pending -> parsing -> chunking -> embedding -> ready | failed
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="pending")
    error: Mapped[str] = mapped_column(Text, nullable=False, default="")
    page_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    chunk_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    chunks: Mapped[list["Chunk"]] = relationship(
        back_populates="document", cascade="all, delete-orphan", passive_deletes=True
    )

    __table_args__ = (
        Index("ix_rag_documents_scope", "owner_id", "project_id"),
        # One row per identical file per project, so a repeated upload updates
        # rather than duplicates. Partial: an empty hash means "not computed".
        Index(
            "uq_rag_documents_hash",
            "owner_id", "project_id", "content_hash",
            unique=True,
            postgresql_where=(func.length(content_hash) > 0),
        ),
        CheckConstraint(
            "status in ('pending','parsing','chunking','embedding','ready','failed')",
            name="ck_rag_documents_status",
        ),
    )


class Chunk(Base, TimestampMixin):
    """A retrievable passage.

    Carries BOTH signals hybrid search fuses: a dense `embedding` for semantic
    similarity and a generated `tsv` for lexical match. Keeping them on one row
    means a single scan can score both instead of joining two candidate sets.
    """

    __tablename__ = "rag_chunks"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    document_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("rag_documents.id", ondelete="CASCADE"), nullable=False
    )
    # Denormalised from the parent so every retrieval query filters on this
    # table alone. The tenancy filter must never depend on a join being present.
    owner_id: Mapped[str] = mapped_column(String(64), nullable=False)
    project_id: Mapped[str] = mapped_column(String(64), nullable=False)

    ordinal: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    # Structure-aware breadcrumb, e.g. "Introduction > Setup > Requirements".
    # Prepended to the text sent to the embedder and shown with the citation, so
    # a passage lifted out of a long document still says where it came from.
    heading: Mapped[str] = mapped_column(Text, nullable=False, default="")
    page: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    embedding: Mapped[list[float] | None] = mapped_column(Vector(DIMS), nullable=True)
    embed_model: Mapped[str] = mapped_column(String(128), nullable=False, default="")
    embed_dim: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    # Generated, not application-written, so it can never drift from `content`.
    # 'simple' rather than a language config on purpose: the corpus is mixed
    # Arabic and English, and the English stemmer mangles Arabic tokens.
    tsv: Mapped[str] = mapped_column(
        TSVECTOR,
        Computed(
            "to_tsvector('simple', coalesce(heading, '') || ' ' || content)",
            persisted=True,
        ),
        nullable=True,
    )

    meta: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

    document: Mapped["Document"] = relationship(back_populates="chunks")

    __table_args__ = (
        Index("ix_rag_chunks_scope", "owner_id", "project_id"),
        Index("ix_rag_chunks_document", "document_id"),
    )


class Memory(Base, TimestampMixin):
    """Long-term memory: durable facts distilled from conversation.

    Distinct from short-term memory, which is just the recent turn window and is
    never persisted here. A row lands in this table only when something is worth
    remembering after the conversation ends: a stated preference, a decision, a
    correction the user made.

    Embedded like a chunk so it is retrieved by the same similarity machinery,
    but kept in its own table so memory can be listed, edited and deleted by the
    user independently of their documents. A memory the user cannot see or
    delete is a liability, not a feature.
    """

    __tablename__ = "rag_memories"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[str] = mapped_column(String(64), nullable=False)
    # Nullable: a memory scoped to one project, or account-wide when NULL.
    project_id: Mapped[str | None] = mapped_column(String(64), nullable=True)

    content: Mapped[str] = mapped_column(Text, nullable=False)
    # fact | preference | decision | correction
    kind: Mapped[str] = mapped_column(String(24), nullable=False, default="fact")
    # Where it came from, so a wrong memory can be traced back and removed.
    source_ref: Mapped[str] = mapped_column(Text, nullable=False, default="")
    # Bumped when the memory is retrieved and used. Lets a future pass evict
    # memories that never get used instead of growing the table forever.
    hit_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    embedding: Mapped[list[float] | None] = mapped_column(Vector(DIMS), nullable=True)
    embed_model: Mapped[str] = mapped_column(String(128), nullable=False, default="")

    __table_args__ = (
        Index("ix_rag_memories_scope", "owner_id", "project_id"),
        CheckConstraint(
            "kind in ('fact','preference','decision','correction')",
            name="ck_rag_memories_kind",
        ),
    )


class Turn(Base):
    """Short-term memory: the rolling conversation window.

    Rows are trimmed to settings.short_term_turns per thread; this table is a
    working buffer, not an archive. The Go backend remains the system of record
    for chat transcripts.
    """

    __tablename__ = "rag_turns"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[str] = mapped_column(String(64), nullable=False)
    thread_id: Mapped[str] = mapped_column(String(64), nullable=False)
    role: Mapped[str] = mapped_column(String(16), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        Index("ix_rag_turns_thread", "owner_id", "thread_id", "created_at"),
        CheckConstraint("role in ('user','assistant','system')", name="ck_rag_turns_role"),
    )
