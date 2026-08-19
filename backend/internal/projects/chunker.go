// Structure-aware chunker for project uploads.
//
// chunk() in projects.go (~line 1232) is the legacy single-stage, byte-windowed
// splitter that produces flat []string chunks for FTS. This file adds a
// two-stage, structure-aware, rune-counted, multilingual chunker that the
// integration layer uses to feed both FTS and the new embedding column:
//
//	Stage 1 — segment the document into typed blocks (heading / fenced code /
//	          table / list / paragraph), tracking a heading breadcrumb. Code
//	          fences and tables are NEVER split internally.
//	Stage 2 — size-normalize oversized prose blocks into ~1400-rune windows
//	          (~350 tokens) with ~240-rune overlap (~60 tokens), preferring
//	          multilingual sentence boundaries and suppressing false splits on
//	          abbreviations, URLs and version strings like "v4.2".
//
// Self-contained: only stdlib (strings, unicode, regexp, unicode/utf8).
// Deterministic, never panics on empty / huge / binary-ish input.
package projects

import (
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

// chunkPiece is one structure-aware unit produced by chunkStructured. Named
// distinctly from the retrieval-result struct Chunk in projects.go (same package)
// to avoid a redeclaration collision.
//
//	Content    — the chunk text (trimmed, always valid UTF-8, non-empty).
//	Heading    — breadcrumb of enclosing headings, e.g. "Intro > Setup". "" if none.
//	Kind       — one of: "heading-section", "code", "table", "list", "prose".
//	TokenCount — approximate token count (runes/4), always >= 1 for non-empty Content.
type chunkPiece struct {
	Content    string
	Heading    string
	Kind       string
	TokenCount int
}

const (
	// Stage-2 sizing, counted in RUNES (not bytes), so Arabic / CJK / emoji
	// behave the same as Latin-1.
	chunkTargetRunes  = 1400 // ~350 tokens
	chunkOverlapRunes = 240  // ~60 tokens
	// A block longer than this (in runes) is eligible for stage-2 splitting.
	// Equal to the target so a block that already fits is emitted whole.
	chunkMaxRunes = chunkTargetRunes
	// Hard ceiling on a single emitted chunk's runes, used as a fallback cut
	// when no sentence/whitespace boundary exists (e.g. one giant unbroken
	// token). Generous so we rarely sever mid-"word" for real prose.
	chunkHardRunes = chunkTargetRunes + chunkTargetRunes/2 // 2100
)

// Block kinds.
const (
	kindHeading = "heading-section"
	kindCode    = "code"
	kindTable   = "table"
	kindList    = "list"
	kindProse   = "prose"
)

var (
	// ATX-style markdown heading: 1-6 leading '#'. Setext headings (==== /
	// ----) are handled inline in the segmenter.
	reATXHeading = regexp.MustCompile(`^[ \t]{0,3}(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$`)
	// Fenced code start/end: ``` or ~~~ (3+), optional info string.
	reFence = regexp.MustCompile("^[ \t]{0,3}(`{3,}|~{3,})[ \t]*([^`]*)$")
	// List item: -, *, + or "1." / "1)" ordered, with leading indent allowed.
	reListItem = regexp.MustCompile(`^[ \t]*([-*+]|[0-9]+[.)])[ \t]+\S`)
	// Table row: a line that contains a '|' and is mostly pipes/dashes/text.
	// A separator row like |---|---| confirms a GFM table.
	reTableSep = regexp.MustCompile(`^[ \t]*\|?[ \t]*:?-{2,}:?[ \t]*(\|[ \t]*:?-{2,}:?[ \t]*)+\|?[ \t]*$`)
)

// countRunes returns the number of runes in s without allocating.
func countRunes(s string) int { return utf8.RuneCountInString(s) }

// approxTokens estimates tokens as ceil(runes/4), min 1 for non-empty input.
func approxTokens(s string) int {
	r := countRunes(strings.TrimSpace(s))
	if r == 0 {
		return 0
	}
	t := r / 4
	if t < 1 {
		t = 1
	}
	return t
}

// sanitizeUTF8 coerces invalid UTF-8 to the replacement char so downstream
// to_tsvector / json.Marshal never choke. Mirrors UploadFile's guard.
func sanitizeUTF8(s string) string {
	if utf8.ValidString(s) {
		return s
	}
	return strings.ToValidUTF8(s, "�")
}

// chunkStructured turns raw extracted document text into structure-aware
// chunkPieces. Deterministic; returns nil for empty/whitespace-only input and
// never panics on huge or binary-ish input.
func chunkStructured(text string) []chunkPiece {
	text = sanitizeUTF8(text)
	// Normalize line endings so the line-oriented segmenter is platform-stable.
	text = strings.ReplaceAll(text, "\r\n", "\n")
	text = strings.ReplaceAll(text, "\r", "\n")
	if strings.TrimSpace(text) == "" {
		return nil
	}

	blocks := segmentBlocks(text)

	out := make([]chunkPiece, 0, len(blocks))
	for _, b := range blocks {
		content := strings.TrimRight(b.content, "\n")
		if strings.TrimSpace(content) == "" {
			continue
		}
		// Code and tables are emitted whole — never split internally, even if
		// they exceed the target size. (A severed code fence / table row is
		// worse than an oversized chunk.)
		if b.kind == kindCode || b.kind == kindTable {
			out = append(out, mkPiece(content, b.heading, b.kind))
			continue
		}
		if countRunes(content) <= chunkMaxRunes {
			out = append(out, mkPiece(content, b.heading, b.kind))
			continue
		}
		// Stage 2: size-normalize oversized prose/list/heading-section blocks.
		for _, part := range splitOversized(content) {
			if strings.TrimSpace(part) == "" {
				continue
			}
			out = append(out, mkPiece(part, b.heading, b.kind))
		}
	}
	return out
}

func mkPiece(content, heading, kind string) chunkPiece {
	content = sanitizeUTF8(strings.TrimSpace(content))
	return chunkPiece{
		Content:    content,
		Heading:    heading,
		Kind:       kind,
		TokenCount: approxTokens(content),
	}
}

type rawBlock struct {
	content string
	heading string
	kind    string
}

// segmentBlocks walks the text line by line, grouping consecutive lines into
// typed blocks and maintaining a heading breadcrumb. Fenced code and GFM tables
// are kept intact.
func segmentBlocks(text string) []rawBlock {
	lines := strings.Split(text, "\n")
	var blocks []rawBlock
	// breadcrumb holds (level, title) of the active heading stack.
	type hdr struct {
		level int
		title string
	}
	var stack []hdr
	breadcrumb := func() string {
		if len(stack) == 0 {
			return ""
		}
		parts := make([]string, 0, len(stack))
		for _, h := range stack {
			parts = append(parts, h.title)
		}
		return strings.Join(parts, " > ")
	}
	pushHeading := func(level int, title string) {
		for len(stack) > 0 && stack[len(stack)-1].level >= level {
			stack = stack[:len(stack)-1]
		}
		stack = append(stack, hdr{level: level, title: strings.TrimSpace(title)})
	}

	var buf []string
	var bufKind string
	flush := func() {
		if len(buf) == 0 {
			return
		}
		content := strings.Join(buf, "\n")
		if strings.TrimSpace(content) != "" {
			blocks = append(blocks, rawBlock{content: content, heading: breadcrumb(), kind: bufKind})
		}
		buf = nil
		bufKind = ""
	}

	i := 0
	for i < len(lines) {
		line := lines[i]

		// Fenced code block — consume verbatim until the matching closing fence
		// (or EOF). Never split internally.
		if m := reFence.FindStringSubmatch(line); m != nil {
			flush()
			fence := m[1][:1] // ` or ~
			fenceLen := len(m[1])
			code := []string{line}
			i++
			for i < len(lines) {
				code = append(code, lines[i])
				cm := reFence.FindStringSubmatch(lines[i])
				if cm != nil && cm[1][0] == fence[0] && len(cm[1]) >= fenceLen && strings.TrimSpace(cm[2]) == "" {
					i++
					break
				}
				i++
			}
			blocks = append(blocks, rawBlock{content: strings.Join(code, "\n"), heading: breadcrumb(), kind: kindCode})
			continue
		}

		// ATX heading.
		if m := reATXHeading.FindStringSubmatch(line); m != nil {
			flush()
			level := len(m[1])
			title := strings.TrimSpace(m[2])
			pushHeading(level, title)
			// Emit the heading itself as a (small) heading-section seed so the
			// heading text is searchable on its own and anchors its breadcrumb.
			blocks = append(blocks, rawBlock{content: line, heading: breadcrumb(), kind: kindHeading})
			i++
			continue
		}

		// Setext heading: a non-blank line followed by a line of === or ---.
		if i+1 < len(lines) && strings.TrimSpace(line) != "" && bufKind == "" && len(buf) == 0 {
			next := strings.TrimSpace(lines[i+1])
			if isSetextUnderline(next) {
				flush()
				level := 1
				if next[0] == '-' {
					level = 2
				}
				pushHeading(level, strings.TrimSpace(line))
				blocks = append(blocks, rawBlock{content: strings.TrimSpace(line), heading: breadcrumb(), kind: kindHeading})
				i += 2
				continue
			}
		}

		// GFM table: current line has a pipe and the NEXT line is a separator
		// row. Consume contiguous pipe-bearing lines as one table block.
		if strings.Contains(line, "|") && i+1 < len(lines) && reTableSep.MatchString(lines[i+1]) {
			flush()
			tbl := []string{line}
			i++
			for i < len(lines) && (strings.Contains(lines[i], "|") || reTableSep.MatchString(lines[i])) && strings.TrimSpace(lines[i]) != "" {
				tbl = append(tbl, lines[i])
				i++
			}
			blocks = append(blocks, rawBlock{content: strings.Join(tbl, "\n"), heading: breadcrumb(), kind: kindTable})
			continue
		}

		// Blank line — paragraph/block boundary.
		if strings.TrimSpace(line) == "" {
			flush()
			i++
			continue
		}

		// List item — accumulate into a list block. A run of list lines (and
		// their indented continuations) stays together.
		if reListItem.MatchString(line) {
			if bufKind != kindList {
				flush()
				bufKind = kindList
			}
			buf = append(buf, line)
			i++
			continue
		}
		// Indented continuation of a list keeps the list block going.
		if bufKind == kindList && (strings.HasPrefix(line, " ") || strings.HasPrefix(line, "\t")) {
			buf = append(buf, line)
			i++
			continue
		}

		// Plain prose line.
		if bufKind == kindList {
			// A non-indented, non-list line ends the list.
			flush()
		}
		if bufKind == "" {
			bufKind = kindProse
		}
		buf = append(buf, line)
		i++
	}
	flush()
	return blocks
}

func isSetextUnderline(s string) bool {
	if len(s) < 1 {
		return false
	}
	c := s[0]
	if c != '=' && c != '-' {
		return false
	}
	for i := 0; i < len(s); i++ {
		if s[i] != c {
			return false
		}
	}
	return true
}

// splitOversized breaks a long prose/list block into ~chunkTargetRunes windows
// with ~chunkOverlapRunes of overlap, preferring sentence boundaries. Operates
// on []rune so all counting/indexing is rune-safe (no mid-rune cuts).
func splitOversized(text string) []string {
	runes := []rune(text)
	n := len(runes)
	if n <= chunkTargetRunes {
		return []string{text}
	}

	// Precompute sentence-boundary positions (index just AFTER a terminator).
	bounds := sentenceBoundaries(runes)

	var out []string
	pos := 0
	for pos < n {
		if n-pos <= chunkTargetRunes {
			if tail := strings.TrimSpace(string(runes[pos:])); tail != "" {
				out = append(out, tail)
			}
			break
		}
		end := pos + chunkTargetRunes

		// Prefer a sentence boundary in the back portion of the window
		// [pos+target/2, end].
		split := -1
		lo := pos + chunkTargetRunes/2
		for _, b := range bounds {
			if b > end {
				break
			}
			if b > lo && b <= end {
				split = b
			}
		}
		// No sentence boundary: back up to whitespace before the hard cut.
		if split < 0 {
			split = backToWhitespace(runes, lo, end)
		}
		// Still nothing (one unbroken token): allow growth up to the hard
		// ceiling, then force a cut.
		if split < 0 {
			hardEnd := pos + chunkHardRunes
			if hardEnd > n {
				hardEnd = n
			}
			split = backToWhitespace(runes, lo, hardEnd)
			if split < 0 {
				split = end // give up gracefully; rune-safe by construction
			}
		}
		if split <= pos {
			split = end
		}

		if piece := strings.TrimSpace(string(runes[pos:split])); piece != "" {
			out = append(out, piece)
		}

		// Advance with overlap; guarantee forward progress.
		step := (split - pos) - chunkOverlapRunes
		if step <= 0 {
			step = chunkTargetRunes / 2
		}
		pos += step
		if pos < 0 {
			pos = 0
		}
	}
	return out
}

// backToWhitespace returns the index just AFTER the last whitespace rune in
// [lo, hi), or -1 if none. Used to avoid severing mid-token.
func backToWhitespace(runes []rune, lo, hi int) int {
	if lo < 0 {
		lo = 0
	}
	if hi > len(runes) {
		hi = len(runes)
	}
	for i := hi - 1; i > lo; i-- {
		if unicode.IsSpace(runes[i]) {
			return i + 1
		}
	}
	return -1
}

// sentenceTerminators are the rune terminators that may end a sentence across
// the languages we index: Latin . ! ? plus Arabic ؟ (U+061F) ، (U+060C),
// ellipsis … (U+2026), and CJK 。！？.
var sentenceTerminators = map[rune]bool{
	'.': true, '!': true, '?': true,
	'؟': true, // ؟ Arabic question mark
	'،': true, // ، Arabic comma
	'…': true, // … horizontal ellipsis
	'。': true, // 。 ideographic full stop
	'！': true, // ！ fullwidth exclamation
	'？': true, // ？ fullwidth question mark
}

// commonAbbrevs are lowercase tokens that, when ending in '.', are NOT a
// sentence boundary (suppresses false splits like "Dr." / "e.g.").
var commonAbbrevs = map[string]bool{
	"mr": true, "mrs": true, "ms": true, "dr": true, "prof": true, "sr": true, "jr": true,
	"st": true, "vs": true, "etc": true, "eg": true, "ie": true, "no": true, "fig": true,
	"al": true, "inc": true, "ltd": true, "co": true, "dept": true, "vol": true, "pp": true,
	"ed": true, "approx": true, "cf": true, "viz": true, "u": true, "s": true, "a": true,
}

// sentenceBoundaries returns rune indices (just AFTER a terminator) that are
// plausible sentence ends, suppressing false positives on abbreviations, URLs,
// and version strings like "v4.2".
func sentenceBoundaries(runes []rune) []int {
	n := len(runes)
	var out []int
	for i := 0; i < n; i++ {
		c := runes[i]
		if !sentenceTerminators[c] {
			continue
		}
		// For '.' specifically, suppress decimals/versions/abbrevs/URLs.
		if c == '.' {
			if isDotInsideToken(runes, i) {
				continue
			}
			if precededByAbbrev(runes, i) {
				continue
			}
		}
		// A real boundary is followed by EOF or whitespace (possibly after
		// trailing quotes/brackets/closing terminators).
		j := i + 1
		// Skip trailing terminators/quotes/brackets that belong to the same
		// sentence end, e.g. "?)" or "!”".
		for j < n && (sentenceTerminators[runes[j]] || isClosing(runes[j])) {
			j++
		}
		if j >= n || unicode.IsSpace(runes[j]) {
			out = append(out, j)
		}
	}
	return out
}

// isDotInsideToken reports whether the '.' at index i sits between two
// non-space, non-terminator runes (e.g. "v4.2", "3.14", "file.txt",
// "example.com") — i.e. it joins token characters and is not a sentence end.
func isDotInsideToken(runes []rune, i int) bool {
	if i <= 0 || i+1 >= len(runes) {
		return false
	}
	prev := runes[i-1]
	next := runes[i+1]
	prevTok := !unicode.IsSpace(prev) && !sentenceTerminators[prev]
	nextTok := !unicode.IsSpace(next) && !sentenceTerminators[next] && !isClosing(next)
	return prevTok && nextTok
}

// precededByAbbrev reports whether the word ending at the '.' (index i) is a
// known abbreviation (case-insensitive), e.g. "Dr." or "e.g".
func precededByAbbrev(runes []rune, i int) bool {
	start := i - 1
	for start >= 0 && isWordRune(runes[start]) {
		start--
	}
	word := strings.ToLower(string(runes[start+1 : i]))
	if word == "" {
		return false
	}
	return commonAbbrevs[word]
}

func isWordRune(r rune) bool {
	return unicode.IsLetter(r) || unicode.IsDigit(r)
}

// isClosing reports closing quotes/brackets that can trail a sentence end.
func isClosing(r rune) bool {
	switch r {
	case '"', '\'', ')', ']', '}', '”', '’', '»', '）':
		return true
	}
	return false
}
