"""Document parsing: bytes in, page-tagged text out.

Every parser returns the same shape, a list of (page_number, text), so the
chunker never branches on file type. Page numbers are 1-based and 0 means "the
format has no pages" (plain text, markdown), which the citation layer renders as
no page reference rather than "page 0".

Arabic note: PDF text extraction commonly yields Arabic in VISUAL order with
presentation forms (the shaped glyphs U+FE70..U+FEFF) rather than logical order
with base letters. Left alone, that text tokenises into garbage, embeds into
garbage, and silently ruins retrieval for exactly the corpus this product exists
to serve. normalise_arabic below undoes it.
"""

from __future__ import annotations

import io
import logging
import re
import unicodedata

log = logging.getLogger(__name__)

Page = tuple[int, str]


class ParseError(RuntimeError):
    pass


# Arabic diacritics (harakat) plus the tatweel elongation character. Both are
# invisible to meaning and wreck exact matching, so they are stripped before
# indexing. Removing them is standard practice for Arabic IR.
_HARAKAT = re.compile(r"[ؐ-ًؚ-ٰٟۖ-ۭـ]")
_WS = re.compile(r"[ \t ]+")
_BLANKS = re.compile(r"\n{3,}")


def normalise_arabic(text: str) -> str:
    """Fold Arabic presentation forms back to base letters and drop diacritics.

    NFKC does the heavy lifting: it maps the U+FE70..U+FEFF presentation block
    (isolated/initial/medial/final glyph variants that PDF extractors emit) back
    to the base letters, and decomposes lam-alef ligatures into their two
    letters. Then the diacritics come off.

    This is applied to EVERY document, not just Arabic ones. NFKC is safe for
    Latin text, and detecting "is this Arabic" per document would fail on the
    mixed Arabic/English files this corpus is full of.
    """
    if not text:
        return ""
    text = unicodedata.normalize("NFKC", text)
    text = _HARAKAT.sub("", text)
    # Arabic-Indic digits to Western, so a number is one token everywhere.
    text = text.translate(str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789"))
    return text


def clean(text: str) -> str:
    text = normalise_arabic(text)
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = _WS.sub(" ", text)
    text = _BLANKS.sub("\n\n", text)
    return text.strip()


def parse_pdf(data: bytes) -> list[Page]:
    from pypdf import PdfReader

    try:
        reader = PdfReader(io.BytesIO(data))
    except Exception as e:  # noqa: BLE001
        raise ParseError(f"could not open PDF: {e}") from e

    if reader.is_encrypted:
        # An empty-password decrypt covers the common "protected but not really"
        # case; a real password is a genuine failure the user must be told about.
        try:
            if reader.decrypt("") == 0:
                raise ParseError("PDF is password protected")
        except ParseError:
            raise
        except Exception as e:  # noqa: BLE001
            raise ParseError(f"PDF is encrypted and could not be opened: {e}") from e

    pages: list[Page] = []
    for i, page in enumerate(reader.pages, start=1):
        try:
            raw = page.extract_text() or ""
        except Exception as e:  # noqa: BLE001
            # One unreadable page must not lose the other 200.
            log.warning("page %d extraction failed: %s", i, e)
            raw = ""
        cleaned = clean(raw)
        if cleaned:
            pages.append((i, cleaned))

    if not pages:
        raise ParseError(
            "no extractable text. The PDF is most likely a scan, which needs OCR."
        )
    return pages


def parse_text(data: bytes) -> list[Page]:
    for encoding in ("utf-8", "utf-8-sig", "cp1256", "latin-1"):
        try:
            text = data.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    else:
        raise ParseError("could not decode file as text in any supported encoding")

    cleaned = clean(text)
    if not cleaned:
        raise ParseError("file contains no text")
    return [(0, cleaned)]


_TEXT_MIMES = {
    "text/plain", "text/markdown", "text/csv", "text/html",
    "application/json", "application/xml", "text/xml",
}


def parse(data: bytes, filename: str, mime: str = "") -> list[Page]:
    name = filename.lower()
    if mime == "application/pdf" or name.endswith(".pdf"):
        return parse_pdf(data)
    if mime in _TEXT_MIMES or name.endswith(
        (".txt", ".md", ".markdown", ".csv", ".json", ".xml", ".html", ".rst", ".log")
    ):
        return parse_text(data)
    # Unknown type: try text rather than refuse. A refusal on a file that was
    # perfectly readable is the more annoying failure.
    log.info("unknown type for %s (mime=%r), attempting text parse", filename, mime)
    return parse_text(data)
