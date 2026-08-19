package projects

import (
	"archive/zip"
	"bytes"
	"io"
	"regexp"
	"strings"
)

// extractDOCXText pulls plain text out of a .docx (OOXML zip). Pure stdlib:
// unzip word/document.xml (plus headers/footers/notes), drop field-instruction
// and tracked-deletion runs, turn paragraph/table/cell ends into newlines and
// tabs, strip every other tag, unescape the five XML entities. Returns "" on
// any structural failure (same contract as extractPDFText).
func extractDOCXText(body []byte) string {
	zr, err := zip.NewReader(bytes.NewReader(body), int64(len(body)))
	if err != nil {
		return ""
	}
	// Pull document.xml first (primary body order), then any
	// headers/footers/foot+endnotes so their substantive text is indexed too.
	var primary string
	var extra []string
	const maxExtraParts = 64
	extraBytes := 0
	for _, f := range zr.File {
		n := f.Name
		isPrimary := n == "word/document.xml"
		isExtra := strings.HasPrefix(n, "word/header") && strings.HasSuffix(n, ".xml") ||
			strings.HasPrefix(n, "word/footer") && strings.HasSuffix(n, ".xml") ||
			n == "word/footnotes.xml" || n == "word/endnotes.xml"
		if !isPrimary && !isExtra {
			continue
		}
		// Aggregate guard for extra parts only: anything beyond docxMaxTextChars
		// is discarded by the final clamp, and the primary body must never be
		// skipped, so cap extras by count and running bytes but always read
		// document.xml. Defends against a zip/decompression bomb declaring many
		// header/footer parts.
		if !isPrimary && (len(extra) >= maxExtraParts || extraBytes >= docxMaxTextChars) {
			continue
		}
		rc, oerr := f.Open()
		if oerr != nil {
			continue
		}
		raw, _ := io.ReadAll(io.LimitReader(rc, docxReadLimit))
		rc.Close()
		txt := docxXMLToText(raw)
		if txt == "" {
			continue
		}
		if isPrimary {
			primary = txt
		} else {
			extra = append(extra, txt)
			extraBytes += len(txt)
		}
	}
	parts := make([]string, 0, 1+len(extra))
	if primary != "" {
		parts = append(parts, primary)
	}
	parts = append(parts, extra...)
	if len(parts) == 0 {
		return ""
	}
	s := strings.Join(parts, "\n")
	// Final character cap, consistent with the plain-text path in extractText
	// (the DOCX branch returns directly and isn't capped downstream).
	if len(s) > docxMaxTextChars {
		s = s[:docxMaxTextChars]
	}
	return s
}

// docxXMLToText converts one OOXML part (document/header/footer/notes) to plain
// text: sanitize truncation, drop non-visible runs (field codes, tracked
// deletions), map structural boundaries to whitespace, strip remaining tags,
// unescape entities and collapse blank-line runs.
func docxXMLToText(raw []byte) string {
	if len(raw) == 0 {
		return ""
	}
	s := string(raw)
	// If the read hit the decompressed-size limit the XML may be cut
	// mid-element; trim back to the last '>' so no half-open tag swallows a
	// trailing run of text when the generic tag strip runs.
	if len(raw) == docxReadLimit {
		if i := strings.LastIndexByte(s, '>'); i >= 0 {
			s = s[:i+1]
		}
	}
	// Drop field-instruction and tracked-deletion text so HYPERLINK/PAGE/TOC
	// field codes and deleted (tracked-changes) text aren't indexed.
	s = docxInstrRe.ReplaceAllString(s, "")
	s = docxDelTextRe.ReplaceAllString(s, "")
	// Structure → whitespace before stripping tags. Cell/row ends keep table
	// content from concatenating; tabs/breaks (with or without attributes,
	// self-closing or paired) preserve column and line separation.
	s = strings.ReplaceAll(s, "</w:p>", "\n")
	s = strings.ReplaceAll(s, "</w:tc>", "\t")
	s = strings.ReplaceAll(s, "</w:tr>", "\n")
	s = docxTabRe.ReplaceAllString(s, "\t")
	s = docxBreakRe.ReplaceAllString(s, "\n")
	s = docxTagRe.ReplaceAllString(s, "")
	r := strings.NewReplacer("&amp;", "&", "&lt;", "<", "&gt;", ">", "&quot;", `"`, "&apos;", "'")
	s = r.Replace(s)
	// Collapse blank-line runs left by structural-only paragraphs.
	s = blankRunRe.ReplaceAllString(s, "\n\n")
	return strings.TrimSpace(s)
}

const (
	// docxReadLimit caps decompressed bytes read per OOXML part, guarding
	// against zip-bomb inflation of a small upload.
	docxReadLimit = 8 << 20
	// docxMaxTextChars bounds the returned text, matching the plain-text cap
	// in extractText.
	docxMaxTextChars = 1_000_000
)

var (
	docxTagRe     = regexp.MustCompile(`<[^>]+>`)
	blankRunRe    = regexp.MustCompile(`\n{3,}`)
	docxTabRe     = regexp.MustCompile(`<w:tab( [^>]*)?/>|<w:tab( [^>]*)?>.*?</w:tab>`)
	docxBreakRe   = regexp.MustCompile(`<w:br( [^>]*)?/>|<w:br( [^>]*)?>.*?</w:br>`)
	docxInstrRe   = regexp.MustCompile(`(?s)<w:instrText[^>]*>.*?</w:instrText>`)
	docxDelTextRe = regexp.MustCompile(`(?s)<w:delText[^>]*>.*?</w:delText>`)
)

// isDOCX detects a Word .docx by MIME substring or the .docx filename suffix.
// (It does not inspect body; the OOXML zip magic / word/document.xml probe is
// not performed here — extractDOCXText returns "" if the zip lacks that entry.)
func isDOCX(mime, name string, body []byte) bool {
	if strings.Contains(mime, "officedocument.wordprocessingml") || strings.HasSuffix(strings.ToLower(name), ".docx") {
		return true
	}
	return false
}
