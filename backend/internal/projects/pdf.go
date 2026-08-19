package projects

import (
	"bytes"
	"fmt"
	"io"
	"log"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/ledongthuc/pdf"
)

// pdfStatus enumerates the distinct outcomes of a PDF text-extraction
// attempt so the caller can give the user a correct message instead of
// guessing from a bare empty string. A scanned image-only PDF, an
// encrypted PDF and a corrupt PDF all used to collapse to "".
type pdfStatus int

const (
	// pdfOK: usable text was extracted.
	pdfOK pdfStatus = iota
	// pdfEmpty: parsed fine but produced no text — almost always a
	// scanned / image-only PDF with no text layer (clinic notes, faxes,
	// photographed reports). Needs OCR, which we don't do yet.
	pdfEmpty
	// pdfEncrypted: password-protected; GetPlainText failed.
	pdfEncrypted
	// pdfMalformed: NewReader rejected the bytes (truncated/corrupt).
	pdfMalformed
	// pdfPanicked: the library panicked on a malformed PDF.
	pdfPanicked
	// pdfGibberish: text came out but failed the quality heuristic —
	// typically custom CID fonts with no ToUnicode CMap. Indexing it
	// would only pollute FTS, so we treat it as having no usable text.
	pdfGibberish
)

// pdfStatusWarning maps a status to a short, user-facing warning, or ""
// when the extraction was usable. The caller can surface this per-file
// so a "successful" upload doesn't silently store a non-searchable file.
func pdfStatusWarning(st pdfStatus) string {
	switch st {
	case pdfEmpty, pdfGibberish:
		return "No text layer could be extracted (likely a scanned image); the file was stored but won't be used for grounding."
	case pdfEncrypted:
		return "This PDF appears to be password-protected; remove the password and re-upload to make it searchable."
	case pdfMalformed, pdfPanicked:
		return "This PDF appears to be corrupt; the file was stored but no text could be extracted."
	default:
		return ""
	}
}

// extractPDFTextStatus pulls plain text out of a PDF byte stream. It
// returns the extracted text plus a pdfStatus describing the outcome so
// the caller can distinguish "we failed to parse this" from "this PDF
// genuinely has no text layer". On any non-OK status the text is "".
//
// We use ledongthuc/pdf (pure Go, no CGO). Extraction is non-exhaustive
// (it doesn't handle every PDF feature — embedded fonts, complex
// glyph maps, encrypted PDFs) but it's good enough for the common
// "uploaded a research paper / clinic note" case the chat grounding
// flow targets. Real OCR / Tika integration is a follow-up when the
// long tail starts to matter.
//
// Reading-order limitation: GetPlainText emits text in PDF
// content-stream order, not visual reading order, so multi-column
// layouts (research papers, two-column forms) can interleave columns.
// A layout-aware pass (per-page GetTextByRow sorted by column/Y/X, or an
// external pdftotext -layout / Tika) is the follow-up; see finding
// pdf/multi-column-order.
func extractPDFTextStatus(body []byte) (text string, status pdfStatus) {
	defer func() {
		// The library panics on malformed PDFs more often than it
		// returns errors. Without recover, a single bad upload crashes
		// the whole handler goroutine — which on the http.Server
		// default crashes the process.
		if r := recover(); r != nil {
			log.Printf("pdf: panic during text extraction: %v", r)
			text, status = "", pdfPanicked
		}
	}()
	r, err := pdf.NewReader(bytes.NewReader(body), int64(len(body)))
	if err != nil {
		log.Printf("pdf: malformed PDF, NewReader failed: %v", err)
		return "", pdfMalformed
	}
	var out strings.Builder
	out.Grow(len(body) / 4) // rough heuristic — PDFs are mostly metadata + glyphs
	// PlainText() flattens all pages into a single reader; some
	// versions of the library return an error here on encrypted PDFs.
	rd, err := r.GetPlainText()
	if err != nil {
		log.Printf("pdf: GetPlainText failed (likely encrypted/password-protected): %v", err)
		return "", pdfEncrypted
	}
	// Cap at 4 MiB of extracted text per upload — defends against a
	// PDF with a million pages spilling unbounded memory.
	const maxExtract = 4 << 20
	if _, err := io.Copy(&out, io.LimitReader(rd, maxExtract+1)); err != nil {
		log.Printf("pdf: read of extracted text failed: %v", err)
		return "", pdfMalformed
	}
	s := out.String()
	if len(s) > maxExtract {
		s = s[:maxExtract]
	}
	// Coerce invalid UTF-8 so the result is safe to insert into a
	// TEXT column / to_tsvector index without poisoning the call.
	if !utf8.ValidString(s) {
		s = strings.ToValidUTF8(s, "�")
	}
	// Preserve paragraph/line structure so the downstream chunk()
	// boundary logic (paragraph then sentence splitting) keeps working;
	// only intra-line whitespace runs are flattened.
	s = collapseWhitespace(s)
	if strings.TrimSpace(s) == "" {
		log.Printf("pdf: parsed OK but no text extracted (likely scanned/image-only)")
		return "", pdfEmpty
	}
	// Reject garbage from custom CID fonts with no ToUnicode CMap:
	// indexing gibberish is worse than empty because it pollutes FTS
	// while appearing "indexed".
	if !looksLikePDFText(s) {
		log.Printf("pdf: extracted text failed quality heuristic (likely custom CID fonts / no ToUnicode)")
		return "", pdfGibberish
	}
	return s, pdfOK
}

// looksLikePDFText is a cheap quality heuristic: over a sampled prefix, the
// ratio of "usable" runes (letters — Latin or any other script such as
// Arabic — plus digits and common whitespace/punctuation) to total runes
// must clear a threshold, and replacement chars must be rare. PDFs with
// custom/identity CID encodings and no ToUnicode CMap extract as control
// codes and stray symbols, which fail this.
func looksLikePDFText(s string) bool {
	const sampleBytes = 4096
	if len(s) > sampleBytes {
		s = s[:sampleBytes]
	}
	var total, usable, replacement int
	for _, r := range s {
		total++
		switch {
		case r == '�':
			replacement++
		case unicode.IsLetter(r), unicode.IsDigit(r), unicode.IsSpace(r):
			usable++
		case r == '.' || r == ',' || r == ';' || r == ':' ||
			r == '!' || r == '?' || r == '-' || r == '(' || r == ')':
			usable++
		}
	}
	if total == 0 {
		return false
	}
	if float64(replacement)/float64(total) > 0.10 {
		return false
	}
	return float64(usable)/float64(total) >= 0.60
}

// collapseWhitespace flattens runs of intra-line whitespace (spaces,
// tabs) to a single space while preserving newlines so the downstream
// chunk() paragraph/sentence boundary logic stays functional for PDFs.
// Runs of 3+ newlines collapse to a paragraph break ("\n\n"); a single
// newline between lines is kept. This still kills the "one token per
// line" FTS bloat the original comment worried about, because lines are
// joined by single newlines rather than left as a long tail of rows.
func collapseWhitespace(s string) string {
	var b strings.Builder
	b.Grow(len(s))
	// spaceRun: a pending intra-line space to emit before the next rune.
	// newlineRun: consecutive newlines seen since the last rune.
	spaceRun := false
	newlineRun := 0
	wroteNonSpace := false
	for _, r := range s {
		switch r {
		case '\n', '\r':
			newlineRun++
			spaceRun = false
			continue
		case ' ', '\t', '\v', '\f':
			if newlineRun == 0 {
				spaceRun = true
			}
			continue
		}
		// Flush any pending newline/space separators before the rune.
		if wroteNonSpace {
			if newlineRun >= 2 {
				b.WriteString("\n\n")
			} else if newlineRun == 1 {
				b.WriteByte('\n')
			} else if spaceRun {
				b.WriteByte(' ')
			}
		}
		newlineRun = 0
		spaceRun = false
		b.WriteRune(r)
		wroteNonSpace = true
	}
	return b.String()
}

// isPDFHeader detects a PDF by its 4-byte magic ("%PDF") so an
// octet-stream mis-labelling doesn't bypass the dedicated extractor.
func isPDFHeader(b []byte) bool {
	return len(b) >= 4 && b[0] == '%' && b[1] == 'P' && b[2] == 'D' && b[3] == 'F'
}

// Sanity check at compile time that fmt is used elsewhere; keeps the
// import group readable even if PlainText error formatting moves.
var _ = fmt.Sprintf
