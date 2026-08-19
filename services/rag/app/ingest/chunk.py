"""Structure-aware chunking.

Splits parsed pages into passages that are big enough to answer a question and
small enough to be precise, while carrying a heading breadcrumb so a retrieved
passage still says where in the document it came from.

The split order is deliberate, coarsest first:
  1. Never cross a heading. A heading is the strongest structural signal a plain
     text document has, and merging across one blends two topics into a passage
     that matches both queries badly.
  2. Then paragraphs, then sentences, then a hard character cut as the last
     resort so a wall of text with no punctuation still terminates.

Overlap is applied between adjacent chunks so a fact sitting exactly on a
boundary is retrievable from either side.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from ..config import get_settings


@dataclass
class Chunk:
    content: str
    heading: str = ""
    page: int = 0
    ordinal: int = 0
    meta: dict = field(default_factory=dict)


# Markdown ATX headings, setext underlines, and the numbered headings that
# dominate reports and contracts ("3.1 Scope", "المادة 4"). Kept conservative:
# a false positive splits a paragraph in two, which costs little, while a missed
# heading merges two sections, which costs recall.
_MD_HEADING = re.compile(r"^(#{1,6})\s+(.{1,120})$")
_NUM_HEADING = re.compile(r"^((?:\d+\.){1,4}\d*)\s+(\S.{0,110})$")
_AR_HEADING = re.compile(r"^((?:المادة|الفصل|الباب|القسم|البند)\s+[٠-٩\d]+)\s*[:\-–]?\s*(.{0,110})$")
_PARA = re.compile(r"\n\s*\n")
# Sentence end for both scripts: Latin .!? and Arabic ؟ ۔ plus the Arabic comma
# is NOT a terminator, so it is deliberately absent.
_SENT = re.compile(r"(?<=[.!?؟۔])\s+")


def _heading_of(line: str) -> tuple[int, str] | None:
    """Return (level, text) if the line is a heading, else None."""
    stripped = line.strip()
    if not stripped or len(stripped) > 140:
        return None
    if m := _MD_HEADING.match(stripped):
        return len(m.group(1)), m.group(2).strip()
    if m := _NUM_HEADING.match(stripped):
        return m.group(1).count(".") + 1, f"{m.group(1)} {m.group(2)}".strip()
    if m := _AR_HEADING.match(stripped):
        return 2, f"{m.group(1)} {m.group(2)}".strip()
    return None


def _breadcrumb(stack: list[tuple[int, str]]) -> str:
    return " > ".join(text for _, text in stack)


def _split_long(text: str, target: int) -> list[str]:
    """Split text that exceeds target, sentence-first then hard-cut."""
    if len(text) <= target:
        return [text]

    out: list[str] = []
    buf = ""
    for sentence in _SENT.split(text):
        if not sentence:
            continue
        if buf and len(buf) + len(sentence) + 1 > target:
            out.append(buf.strip())
            buf = sentence
        else:
            buf = f"{buf} {sentence}".strip() if buf else sentence
    if buf.strip():
        out.append(buf.strip())

    # A single "sentence" longer than target (no punctuation at all) still has
    # to terminate, so cut it hard.
    final: list[str] = []
    for piece in out:
        while len(piece) > target:
            final.append(piece[:target])
            piece = piece[target:]
        if piece:
            final.append(piece)
    return final


def _apply_overlap(chunks: list[Chunk], overlap: int) -> list[Chunk]:
    """Prefix each chunk with the tail of the previous one, same heading only.

    Overlap across a heading boundary would reintroduce exactly the topic
    bleeding the heading split was there to prevent.
    """
    if overlap <= 0:
        return chunks
    for i in range(1, len(chunks)):
        prev, cur = chunks[i - 1], chunks[i]
        if prev.heading != cur.heading:
            continue
        tail = prev.content[-overlap:]
        # Start the overlap at a word boundary so the join does not create a
        # fragment token that matches nothing.
        if " " in tail:
            tail = tail[tail.index(" ") + 1 :]
        if tail:
            cur.content = f"{tail} {cur.content}"
    return chunks


def chunk_pages(pages: list[tuple[int, str]]) -> list[Chunk]:
    s = get_settings()
    target, overlap, minimum = (
        s.chunk_target_chars,
        s.chunk_overlap_chars,
        s.chunk_min_chars,
    )

    chunks: list[Chunk] = []
    stack: list[tuple[int, str]] = []

    for page_no, text in pages:
        # A block is the run of body text under one heading.
        block: list[str] = []

        def flush(page: int = page_no) -> None:
            body = "\n\n".join(block).strip()
            block.clear()
            if not body:
                return
            crumb = _breadcrumb(stack)
            for para_group in _pack(body, target):
                for piece in _split_long(para_group, target):
                    piece = piece.strip()
                    if piece:
                        chunks.append(Chunk(content=piece, heading=crumb, page=page))

        for line in text.split("\n"):
            head = _heading_of(line)
            if head is None:
                block.append(line)
                continue
            flush()
            level, title = head
            while stack and stack[-1][0] >= level:
                stack.pop()
            stack.append((level, title))
        flush()

    # Merge runt chunks forward. A 20-character passage is never a useful
    # retrieval result on its own, and it dilutes the index.
    merged: list[Chunk] = []
    for c in chunks:
        if (
            merged
            and len(c.content) < minimum
            and merged[-1].heading == c.heading
            and len(merged[-1].content) + len(c.content) <= target * 1.3
        ):
            merged[-1].content = f"{merged[-1].content} {c.content}".strip()
        else:
            merged.append(c)

    merged = _apply_overlap(merged, overlap)
    for i, c in enumerate(merged):
        c.ordinal = i
    return [c for c in merged if len(c.content.strip()) >= 1]


def _pack(body: str, target: int) -> list[str]:
    """Group whole paragraphs up to target so a chunk ends on a paragraph."""
    groups: list[str] = []
    buf = ""
    for para in _PARA.split(body):
        para = para.strip()
        if not para:
            continue
        if buf and len(buf) + len(para) + 2 > target:
            groups.append(buf)
            buf = para
        else:
            buf = f"{buf}\n\n{para}" if buf else para
    if buf:
        groups.append(buf)
    return groups


def embed_text(chunk: Chunk) -> str:
    """The string actually sent to the embedder.

    The heading is prepended so the vector carries the passage's context. Two
    paragraphs of near-identical boilerplate under different headings otherwise
    embed almost identically and the retriever cannot tell them apart.
    """
    return f"{chunk.heading}\n\n{chunk.content}".strip() if chunk.heading else chunk.content
