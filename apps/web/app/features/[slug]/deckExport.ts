"use client";

// Deck export: real downloadable files built client-side from the SAME deck
// JSON the editor renders.
//  - PPTX via pptxgenjs: true text boxes (editable in PowerPoint/Keynote),
//    AI images embedded, presenter notes included, theme colors applied.
//  - PDF via html-to-image + jsPDF: each live slide node is rasterized to JPEG
//    at 2x (1.5x past ~25 slides, where the buffered bitmaps are the memory
//    ceiling) so the PDF matches the on-screen design pixel-for-pixel (Arabic
//    shaping included, since the browser does the drawing).
// Both libraries load lazily (dynamic import) so the studio bundle stays lean.

import type { Deck } from "../../lib/api";
// Two measures this file used to keep private copies of, both exported by their
// owners for exactly this: one definition, or screen and export drift apart on
// the same deck and nobody finds out until a client opens the .pptx.
// Not a load-order cycle: PresentationStudio reaches this module only through
// `await import("./deckExport")` inside its click handlers, so it is fully
// evaluated before anything here runs, and the Library reaches it studio-first.
// It IS a bundle edge — the Library's PPTX button now pulls the studio chunk the
// way its PDF button already does through deckPdf.tsx. Paid knowingly: a second
// literal of a derived measure is the failure this round exists to close.
import { SPLIT_TEXT_CHARS } from "./PresentationStudio";
import { isNumericCell } from "./DeckTable";

// Flat per-theme colors for PPTX (hex, no #). Mirrors presentation.css.
const THEME_PPTX: Record<string, { base: string; ink: string; muted: string; accent: string }> = {
  // Light editorial themes (default = commons).
  // presentation.css is the source of truth for every row here. commons/ivory/
  // sand/wine had drifted from their .dk-slide[data-theme] blocks (commons on
  // all four channels), so the export of the DEFAULT theme was a slightly
  // different deck from the one on screen. Re-read from the stylesheet.
  commons:  { base: "FCFCFB", ink: "16181D", muted: "61656D", accent: "1A7F4B" },
  gamma:    { base: "FFFFFF", ink: "221A17", muted: "6B615C", accent: "E0512F" },
  sage:     { base: "EEF3EB", ink: "1C2620", muted: "5B685F", accent: "2F7D5A" },
  ledger:   { base: "F5F1E8", ink: "21262D", muted: "62655F", accent: "33597F" },
  noir:     { base: "0C0C0E", ink: "F4F4F5", muted: "9A9AA1", accent: "FAFAFA" },
  aurora:   { base: "171127", ink: "F2EEFE", muted: "B3A9D6", accent: "A78BFA" },
  ivory:    { base: "FAF7F1", ink: "211D16", muted: "6F685C", accent: "B3793A" },
  midnight: { base: "081527", ink: "E9F1FF", muted: "93A8C8", accent: "4FA3FF" },
  sand:     { base: "F3E8D5", ink: "2D2418", muted: "6F6049", accent: "C2410C" },
  forest:   { base: "0E1D15", ink: "EAF6EE", muted: "9DBFA9", accent: "4ADE80" },
  mono:     { base: "101013", ink: "F5F5F5", muted: "9C9CA3", accent: "FAFAFA" },
  // editorial (warm cream paper, maroon accent) + slate (deep navy, serif) are
  // live picker themes that were missing here, so decks using them exported with
  // aurora's dark-purple palette. Values mirror presentation.css.
  editorial:{ base: "FFFDF8", ink: "211C17", muted: "6A6258", accent: "9A3B32" },
  slate:    { base: "0D1B2A", ink: "EEF4FB", muted: "9FB3C8", accent: "5FA8E0" },
  pearl: { base: "FDFDFC", ink: "1D1C22", muted: "6A6770", accent: "9B8BA6" },
  vortex: { base: "0B0F1A", ink: "EAEEFB", muted: "9AA6CB", accent: "6D8BFF" },
  clementa: { base: "FFFDFA", ink: "2A1C10", muted: "6F6056", accent: "F07A1E" },
  stratos: { base: "10171F", ink: "E9F1F7", muted: "9BB0C0", accent: "7FB3D5" },
  nova: { base: "140D10", ink: "FBEEF0", muted: "C89FAA", accent: "FF5B8A" },
  twilight: { base: "171327", ink: "ECE8FA", muted: "A99FC9", accent: "9A7BF0" },
  "coral-glow": { base: "FFFCFB", ink: "2A1815", muted: "6F5D58", accent: "FF6B5E" },
  mercury: { base: "FBFBFC", ink: "1A1D22", muted: "646A73", accent: "5B7184" },
  ashrose: { base: "FDFBFB", ink: "221B1C", muted: "6C6062", accent: "B07882" },
  spectrum: { base: "0F1016", ink: "EEF0F6", muted: "A3A8BD", accent: "3FD6C9" },
  chisel: { base: "FBFAF8", ink: "1F1C17", muted: "6A655C", accent: "8A7355" },
  stardust: { base: "0D0F1C", ink: "EEF0FB", muted: "A7ACCB", accent: "C9B6FF" },
  seafoam: { base: "FBFDFC", ink: "16201C", muted: "5E6C66", accent: "36B58A" },
  nebulae: { base: "140E1D", ink: "F3ECF8", muted: "B8A3C6", accent: "D36BD8" },
  creme: { base: "FFFDF8", ink: "231E14", muted: "6E6553", accent: "C79A4E" },
  lux: { base: "0E0D0A", ink: "F6F2E8", muted: "B3A98F", accent: "E8C878" },
  consultant: { base: "FDFDFD", ink: "1A2230", muted: "5D6675", accent: "2F5FA0" },
  marine: { base: "08203A", ink: "E7F1FB", muted: "92AECB", accent: "3AA0D8" },
  elysia: { base: "FFFDFB", ink: "2A1F26", muted: "6F6168", accent: "D96A8E" },
  prism: { base: "FDFCFF", ink: "201C2B", muted: "645E72", accent: "7C4DFF" },
  lunaria: { base: "15161F", ink: "EEF0FB", muted: "A7AAC4", accent: "BCC4F0" },
  "night-sky": { base: "0A0E23", ink: "E9ECFB", muted: "9AA3CB", accent: "5B6FE0" },
  "bonan-hale": { base: "FFFDF6", ink: "2B2414", muted: "6F6650", accent: "E0982F" },
  "gamma-dark": { base: "1A1310", ink: "F8EDE7", muted: "C2A99D", accent: "F0653F" },
  dialogue: { base: "FCFDFD", ink: "16211F", muted: "5A6764", accent: "13917E" },
  founder: { base: "101216", ink: "F1F3F6", muted: "9AA1AB", accent: "C8A24A" },
  lavender: { base: "FEFCFF", ink: "262030", muted: "675F73", accent: "9B6DD6" },
  indigo: { base: "161A3A", ink: "EAECFB", muted: "A3A9D4", accent: "6C7CF0" },
  howlite: { base: "FCFCFD", ink: "22262D", muted: "646B76", accent: "5B7186" },
  onyx: { base: "0B0B0D", ink: "F2F2F4", muted: "93939C", accent: "8D93A8" },
  atmosphere: { base: "0C1A24", ink: "E9F4FA", muted: "97B5C6", accent: "56C4D8" },
  blueberry: { base: "14182E", ink: "EBECF8", muted: "A0A6C8", accent: "7B86E8" },
  kraft: { base: "F7F0E4", ink: "2C2113", muted: "6F6450", accent: "B07A3C" },
  mystique: { base: "1A1430", ink: "EFEAFB", muted: "B0A3CF", accent: "A98BFF" },
  petrol: { base: "0A2226", ink: "E6F5F4", muted: "92B8B9", accent: "23B6BF" },
  blues: { base: "0C1633", ink: "E9EEFC", muted: "9FB0D8", accent: "4F7FFF" },
  peach: { base: "FFF6F0", ink: "3A201A", muted: "8A675B", accent: "FF8A4C" },
  incandescent: { base: "1A0F06", ink: "FDEEDE", muted: "C8A487", accent: "FF9B21" },
  oatmeal: { base: "F6F1E7", ink: "2B2619", muted: "6E6655", accent: "A98B5D" },
  sanguine: { base: "240A0A", ink: "FBE9E7", muted: "C79A96", accent: "E23B3B" },
  verdigris: { base: "EEF7F3", ink: "13302A", muted: "577A72", accent: "2FA890" },
  ash: { base: "F2F3F4", ink: "22262A", muted: "646B71", accent: "6D7A86" },
  coal: { base: "0B0D10", ink: "EEF0F3", muted: "9AA0A8", accent: "8D99A6" },
  flamingo: { base: "FFF4F6", ink: "3D1922", muted: "90606B", accent: "FF5D8A" },
  canaveral: { base: "0A1828", ink: "EAF2FB", muted: "9BB2C8", accent: "FF6A3D" },
  oasis: { base: "F0F8F0", ink: "163021", muted: "587A64", accent: "37B06A" },
  fluo: { base: "0C0F0A", ink: "F1F8E9", muted: "AEBDA0", accent: "C4FF00" },
  finesse: { base: "15131A", ink: "F4F0F7", muted: "AAA2B6", accent: "C9A86A" },
  electric: { base: "0A0E1A", ink: "EEF1FB", muted: "9AA3C4", accent: "5B6CFF" },
  zephyr: { base: "FCFDFE", ink: "19222A", muted: "5E6B75", accent: "3AA6B0" },
  "chimney-smoke": { base: "1A1B1D", ink: "ECEEF0", muted: "A3A7AC", accent: "8D97A3" },
  "chimney-dust": { base: "FBFAF9", ink: "23211F", muted: "6C6862", accent: "9A8F80" },
  icebreaker: { base: "FBFDFE", ink: "162430", muted: "566976", accent: "2B8FC4" },
  "blue-steel": { base: "11161C", ink: "E9EEF3", muted: "9AAAB9", accent: "6F93B8" },
  daydream: { base: "FEFCFE", ink: "241B2C", muted: "6B6175", accent: "A06AD4" },
  orbit: { base: "0B0D14", ink: "EBEEF6", muted: "969DB4", accent: "7C5CFF" },
  dune: { base: "FDFBF6", ink: "2A2318", muted: "6F6552", accent: "C79A4B" },
  mocha: { base: "1C1410", ink: "F1E9E2", muted: "B6A394", accent: "B07D54" },
  serene: { base: "FAFDFC", ink: "16271F", muted: "566B62", accent: "3FA782" },
  cornflower: { base: "FCFDFF", ink: "1A2030", muted: "5D6679", accent: "5878D8" },
  vanilla: { base: "FFFDF7", ink: "262011", muted: "6E6650", accent: "D6A93A" },
  alien: { base: "0A140D", ink: "E8F6EA", muted: "9BC4A4", accent: "7CFF4D" },
  breeze: { base: "FBFDFE", ink: "15252A", muted: "566A6E", accent: "34B1B0" },
  "velvet-tides": { base: "0F1322", ink: "ECEDF8", muted: "9AA0BD", accent: "8E6FE0" },
  tranquil: { base: "FBFDFD", ink: "15201F", muted: "5E6F6F", accent: "2F9B9B" },
  borealis: { base: "08131F", ink: "E9F7F1", muted: "93B8B6", accent: "3CE8B0" },
  terracotta: { base: "FFFAF6", ink: "2A1810", muted: "7A6155", accent: "C45A34" },
  "bubble-gum": { base: "FFFAFC", ink: "2A1320", muted: "7D5A6C", accent: "FF4FA0" },
  snowball: { base: "FCFDFE", ink: "1A1F26", muted: "5F6B78", accent: "5B8BBF" },
  pistachio: { base: "FCFDF8", ink: "1D2413", muted: "5F6A4E", accent: "86B94A" },
  piano: { base: "0A0A0B", ink: "F5F5F6", muted: "97979E", accent: "E8E8EA" },
  atacama: { base: "FFFBF4", ink: "2D1D0F", muted: "7C6750", accent: "CF8A32" },
  wireframe: { base: "F7F8F9", ink: "1C1F24", muted: "6A7079", accent: "4A5568" },
  aurum: { base: "16130B", ink: "F8F1DF", muted: "BCAE8E", accent: "E8B54A" },
  "bee-happy": { base: "FFFDF3", ink: "241C08", muted: "766B46", accent: "F5B820" },
  chocolate: { base: "1A0F0A", ink: "F4E7DC", muted: "BB9A85", accent: "C4854F" },
  cigar: { base: "1C130C", ink: "F1E6D6", muted: "B6A187", accent: "A9763A" },
  cornfield: { base: "FFFDF2", ink: "27240F", muted: "736E4A", accent: "CBA829" },
  daktilo: { base: "F6F4EE", ink: "211F19", muted: "6C6757", accent: "6B5D44" },
  dawn: { base: "FFFBF9", ink: "2A1A1D", muted: "7C6266", accent: "EC6F7E" },
  editoria: { base: "FDFCFA", ink: "1B1916", muted: "6A655C", accent: "9A3324" },
  flax: { base: "FFFDF6", ink: "2A2417", muted: "6F6750", accent: "C8A035" },
  gleam: { base: "FFFFFF", ink: "181C22", muted: "5F6670", accent: "2F9BD6" },
  "gold-leaf": { base: "1A1606", ink: "F8F1DD", muted: "C3B283", accent: "D4AF37" },
  iris: { base: "161029", ink: "EFEAFB", muted: "B1A4D6", accent: "8B6CF0" },
  keepsake: { base: "FFFAFB", ink: "26191C", muted: "6E5E62", accent: "B1576B" },
  leimoon: { base: "11160A", ink: "F1F7DF", muted: "B4C490", accent: "C4E538" },
  linen: { base: "FDFBF6", ink: "26211A", muted: "6C6457", accent: "A98B63" },
  malibu: { base: "FBFDFF", ink: "102028", muted: "54707C", accent: "00A3C4" },
  "moss-and-mist": { base: "F8FAF6", ink: "1C241B", muted: "5F6C5B", accent: "6F8F55" },
  "plant-shop": { base: "0F1A12", ink: "E9F5EC", muted: "9CBFA6", accent: "3FBF7F" },
  rush: { base: "150B0A", ink: "FCEAE8", muted: "D2A39E", accent: "F5402C" },
  shadow: { base: "0D0E10", ink: "EEF0F3", muted: "9298A1", accent: "8A94A3" },
  sprout: { base: "F9FCF5", ink: "1D2614", muted: "5E6C4D", accent: "7FBF3F" },
  // #a01f48 is wine's --dk-strong (and its glow tint); --dk-accent is #d6486f.
  wine: { base: "1A0A10", ink: "F7E6EC", muted: "C79AA9", accent: "D6486F" },
  "basic-light": { base: "FFFFFF", ink: "16181D", muted: "646973", accent: "2563EB" },
  "basic-dark": { base: "0E0E10", ink: "F4F4F5", muted: "9A9AA1", accent: "E4E4E7" },
};

// PLAIN-text reduction, kept for the handful of export targets that cannot
// carry formatted runs (table cells, chart category labels, the label tag, alt
// text): unwrap colour/highlight markers, turn [text](url) into text, and strip
// code/bold/strike/underline/italic. Prose fields do NOT come through here any
// more — they go through inlineRuns() below, which keeps that formatting as
// REAL PowerPoint runs. (The PDF export rasterizes the live DOM, so it keeps
// real bold for free.)
function stripMarkers(v?: string): string {
  let out = v || "", g = 0;
  while (g++ < 16) {
    const b = out;
    out = out
      .replace(/\[\[2:#[0-9a-fA-F]{3,8}:#[0-9a-fA-F]{3,8}\|([^[\]]*)\]\]/g, "$1")
      .replace(/\[\[[ch]:#[0-9a-fA-F]{3,8}\|([^[\]]*)\]\]/g, "$1");
    if (out === b) break;
  }
  return out
    .replace(/\[([^\]]*)\]\(([^)\s]+)\)/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1");
}
// ── Inline markers → real PowerPoint runs ────────────────────────────────────
// The deck model stores inline formatting as markers (**bold**, *italic*,
// __underline__, ~~strike~~, `code`, [text](url), plus our colour/highlight
// [[c:#hex|..]] / [[h:#hex|..]] / [[2:#fg:#bg|..]]). The model is INSTRUCTED to
// bold the single most striking figure on every card, so flattening the whole
// deck to plain text threw that emphasis — and every link URL — away in the one
// artefact the customer forwards. pptxgenjs takes an array of { text, options }
// runs, so we parse the markers into runs and let PowerPoint keep the formatting
// natively (still fully editable).
//
// TWO pptxgenjs behaviours shape this (both verified against pptxgen.cjs.js
// 3.12.0 by unzipping real output, not by reading the docs):
//   - paragraph props are re-emitted from EVERY run, so all runs of one
//     paragraph must repeat the same paragraph-level options (bullet, rtlMode,
//     colour) or PowerPoint gets conflicting <a:pPr> inside a single <a:p>;
//   - a run array is ONE paragraph unless runs carry `breakLine` — WITHOUT it a
//     whole bullet list collapses into one run-on line. (This is why pushPara
//     exists; the previous plain-string call sites never hit the bug because a
//     string is a single paragraph by construction.)
type Run = { text: string; options: Record<string, unknown> };
// Alternatives are ordered longest-marker-first so ** wins over * and [[2: over
// [[c:. Inner text is re-walked, so **bold [[c:#f00|red]]** nests correctly.
const MARKER =
  /\[\[2:#([0-9a-fA-F]{3,8}):#([0-9a-fA-F]{3,8})\|([^[\]]*)\]\]|\[\[([ch]):#([0-9a-fA-F]{3,8})\|([^[\]]*)\]\]|\[([^\]]*)\]\(([^)\s]+)\)|`([^`]*)`|\*\*([^*]+)\*\*|~~([^~]+)~~|__([^_]+)__|\*([^*]+)\*/;
// pptxgenjs wants a bare 6-digit hex; the model may write #abc or #aabbccdd.
const hex6 = (h: string) => toHex(...rgb(h));
// The renderer's link allowlist, character for character (safeHref,
// PresentationStudio.tsx:394). The PPTX writer used to hand `m[8]` straight to
// pptxgenjs, which turns it into a real slide relationship (Target=…,
// pptxgen.cjs.js:2786) plus <a:hlinkClick> (:5402) — so a marker the editor
// shows as INERT TEXT shipped as a live link in the file: `[Book a demo]
// (/pricing)` resolved against wherever the recipient saved the .pptx, and a
// `javascript:` or `ms-msdt:` scheme reached PowerPoint's protocol handler.
// These fields are model-authored, so the URL is untrusted input. The PDF path
// in this same file has always validated (linkUrl below); the PPTX path was the
// odd one out, and one deck exported two files that disagreed about which
// strings were links.
const LINK_SCHEME_OK = /^(https?:\/\/|mailto:)/i;
const safeLinkUrl = (u: string): boolean => LINK_SCHEME_OK.test(u) && !/["'<>`]/.test(u);
function inlineRuns(v: string, para: Record<string, unknown>): Run[] {
  const out: Run[] = [];
  const walk = (src: string, style: Record<string, unknown>) => {
    let s = src;
    while (s) {
      const m = MARKER.exec(s);
      if (!m) { out.push({ text: s, options: { ...para, ...style } }); return; }
      if (m.index > 0) out.push({ text: s.slice(0, m.index), options: { ...para, ...style } });
      if (m[3] !== undefined) walk(m[3], { ...style, color: hex6(m[1]), highlight: hex6(m[2]) });
      else if (m[6] !== undefined) walk(m[6], { ...style, ...(m[4] === "c" ? { color: hex6(m[5]) } : { highlight: hex6(m[5]) }) });
      // A URL the allowlist refuses does not become plain LINK TEXT — the whole
      // raw marker survives, because that is exactly what renderInlineHTML does
      // with it (`safeHref(u) ? stash(<a>…) : m`, PresentationStudio.tsx:605).
      // Dropping the brackets here would still be a different document from the
      // one the editor showed.
      else if (m[7] !== undefined) {
        if (safeLinkUrl(m[8])) walk(m[7], { ...style, hyperlink: { url: m[8] } });
        else out.push({ text: m[0], options: { ...para, ...style } });
      }
      else if (m[9] !== undefined) walk(m[9], { ...style, fontFace: "Consolas" });
      else if (m[10] !== undefined) walk(m[10], { ...style, bold: true });
      else if (m[11] !== undefined) walk(m[11], { ...style, strike: "sngStrike" });
      else if (m[12] !== undefined) walk(m[12], { ...style, underline: { style: "sng" } });
      else if (m[13] !== undefined) walk(m[13], { ...style, italic: true });
      s = s.slice(m.index + m[0].length);
    }
  };
  walk(v, {});
  return out.filter((r) => r.text.length > 0);
}
// Append ONE paragraph of runs to a multi-paragraph text box. `para` carries the
// paragraph-level options every run has to repeat; the LAST run gets breakLine
// so the next paragraph opens a new <a:p>.
function pushPara(out: Run[], v: string | undefined, para: Record<string, unknown>): void {
  const rs = inlineRuns(v || "", para);
  if (!rs.length) return;
  rs[rs.length - 1].options.breakLine = true;
  out.push(...rs);
}

// 12192000 EMU is OOXML's own 16:9 slide width. 13.333 is three decimals of a
// repeating fraction, so the emitted <p:sldSz cx> came out 12191695 — 305 EMU
// short of true 16:9 (ratio 1.77773 against 1.77778). Nothing renders visibly
// differently, but PowerPoint's Slide Size dialog reports the deck as a CUSTOM
// size instead of "Widescreen", in a file the customer opens and inspects. A
// literal cannot hit the value exactly; a computed constant can.
const W = 12192000 / 914400; // inches, 16:9 (13.3333…)
const H = 7.5;

// ── One conversion behind every point size in this file ──────────────────────
// The slide IS the size container on screen, so 100cqw = 13.333in: 1cqw =
// 0.1333in = 9.6pt. Every size below is therefore the presentation.css
// coefficient for the SAME element, converted — not a hand-picked number. It
// used to be hand-picked, and consistently at about HALF the studio's scale
// (cover 44pt where the CSS asks for 8cqw = 76pt), which is most of why the
// .pptx read like a default template next to the deck it was exported from.
// Sizes reach the slide through fitFs, which only ever walks them DOWN, so a
// long string still fits its box. pt() itself lives inside downloadPptx because
// it also carries the deck's --dk-fs-scale (1 for Latin, 1.09 for Arabic).
const CQW_PT = 9.6;
// ── One safe margin behind every x in this file ──────────────────────────────
// presentation.css:1499 declares ONE horizontal safe margin, --dk-pad-x: 7cqw.
// The export derived every font size from CQW_PT but hand-typed every inset, and
// they had drifted to eight different values (0.7 / 0.8 / 0.85 / 0.9 / 0.95 /
// 1.2 / 1.4 / 1.7): the cover's accent RULE sat 0.05in to the right of the
// headline it underlines, and the left edge moved 0.1in between slide 1 and
// slide 2 where the screen never moves at all.
// A SHAPE is drawn at its literal x. A TEXT box is not: OOXML gives it a default
// 0.1in left inset, so its box has to start that much EARLIER for its glyphs to
// land on the same edge as a shape drawn at PAD_X. That is the whole reason
// there are two constants here and not one.
// 1cqw in inches. pt() converts cqw for TYPE; this converts it for GEOMETRY
// (rule widths, safe margins, image boxes) — which must NOT pick up the Arabic
// --dk-fs-scale that pt() carries.
const CQW_IN = W / 100;                                // 0.13333in
const PAD_X = Math.round(7 * CQW_IN * 1000) / 1000;    // 0.933in — --dk-pad-x
const TXT_INS = 0.1;                                   // OOXML default lIns/rIns
const TEXT_X = Math.round((PAD_X - TXT_INS) * 1000) / 1000;  // 0.833in
const TEXT_W = Math.round((W - 2 * TEXT_X) * 1000) / 1000;   // 11.667in
// The rest of the spacing scale the card grids are built from, same conversion:
// --dk-gutter is THE one inter-column trough every grid spends once, --dk-sp-2 is
// the row rhythm, --dk-r-3 the card radius and 0.14cqw the hairline every card
// border and image outline draws (presentation.css:1502, :1494, :1659).
const GUTTER = Math.round(3.4 * CQW_IN * 1000) / 1000;   // 0.453in
const SP_2 = Math.round(2.6 * CQW_IN * 1000) / 1000;     // 0.347in
// The two rungs below --dk-sp-2 (presentation.css:1585). A .dk-icon spends both
// as its own internal grid gaps — column-gap --dk-sp between the chip and the
// title, row-gap --dk-sp-0 between the title and the body (:3524) — and the
// closing send-off list spends --dk-sp as its item pitch (:2509). All three were
// hand-typed here as 1.3cqw / 0.6cqw, which are two of the seven off-scale
// literals that CSS comment records deleting.
const SP = Math.round(1.6 * CQW_IN * 1000) / 1000;       // 0.213in — --dk-sp
const SP_0 = Math.round(0.8 * CQW_IN * 1000) / 1000;     // 0.107in — --dk-sp-0
const R_2 = Math.round(1.8 * CQW_IN * 1000) / 1000;      // 0.24in  — --dk-r-2
const R_3 = Math.round(2.2 * CQW_IN * 1000) / 1000;      // 0.293in
// The VERTICAL safe margin (presentation.css:1590). It is .dk-fit's own block
// padding, so it is the air between the content block and the frame edge that
// every justify-content anchor distributes around — see the contentAlign block
// in downloadPptx, which is the only thing that spends it.
const PAD_Y = Math.round(4.5 * CQW_IN * 1000) / 1000;    // 0.6in — --dk-pad-y
const HAIRLINE = Math.round(0.14 * CQW_IN * 72 * 10) / 10; // 1.3pt — pptx line widths are POINTS
// ── Nested size containers ───────────────────────────────────────────────────
// .dk-cols > div and .dk-imgfocus-text carry container-type: inline-size, so the
// --dk-fs-* coefficients they re-declare (4.6cqw body, 5.8/5.9cqw sub, 7cqw h)
// resolve against the COLUMN and not the slide. pt() only understands SLIDE cqw,
// so a nested coefficient has to be multiplied by its column's share of the stage
// first. The stylesheet measures both shares itself and says in the same breath
// that the re-scale is DELIBERATELY short of the slide's own body size
// (presentation.css:2709-2719, :3925-3926) — so the export cannot assume "~50% of
// the slide, therefore 2.3cqw" and land on the studio. It lands 21% over.
//   .dk-cols cell = the 825.6px track less its 32.64px half-gutter = 41.3%
//   .dk-imgfocus  = 86cqw content, one 3.4cqw gap, tracks 1fr / 1.05fr
//   .dk-card      = 86cqw content, one 3.4cqw gap, tracks 1.42fr / 1fr
const COL_SHARE = 0.413;
const IMGF_TEXT_CQW = Math.round((86 - 3.4) / 2.05 * 100) / 100;        // 40.29cqw
const IMGF_IMG_CQW = Math.round((86 - 3.4) * 1.05 / 2.05 * 100) / 100;  // 42.31cqw
// .dk-card-text is the THIRD nested size container (presentation.css:2104-2109,
// :2174-2181), and the one the stylesheet warns about by name: "58% is the
// column's share of the GRID, not of the SLIDE, and the re-scale was derived
// from the wrong one … the column is 930.65px at a 1920 stage = 48.5%". The
// export made exactly that mistake — the callout composite's heading called
// itself "6cqw of a ~58% column" and spent 3.4cqw of slide where the column
// only produces 2.91.
const CARD_TEXT_CQW = Math.round((86 - 3.4) * 1.42 / 2.42 * 100) / 100; // 48.47cqw
const CARD_IMG_CQW = Math.round((86 - 3.4) / 2.42 * 100) / 100;         // 34.13cqw
// The per-line character budget for a list rendered inside .dk-card-text is
// SPLIT_TEXT_CHARS, imported at the top of this file rather than copied: it is
// the same measure listProps spends as `SPLIT_TEXT_CHARS / cols` on every
// split-image card, and a second literal drifts silently the first time the
// derivation behind it is re-run. It was module-private when this branch was
// written and is exported now, so the copy that stood here is gone.

async function fetchDataURL(url: string, signal?: AbortSignal): Promise<string | null> {
  try {
    const r = await fetch(url, { credentials: "include", signal });
    if (!r.ok) return null;
    const blob = await r.blob();
    return await new Promise((res) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result));
      fr.onerror = () => res(null);
      fr.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

// A fetched slide image plus its INTRINSIC pixel size. The size is not cosmetic:
// pptxgenjs derives the cover crop from the ratio of the declared w/h against
// the sizing box, so it needs the SOURCE aspect, not the box aspect.
type ImgAsset = { data: string; w: number; h: number };
function measureImage(data: string): Promise<{ w: number; h: number }> {
  return new Promise((res) => {
    const im = new Image();
    im.onload = () => res({ w: im.naturalWidth || 0, h: im.naturalHeight || 0 });
    im.onerror = () => res({ w: 0, h: 0 });
    im.src = data;
  });
}
// Characters the built-in fonts can actually carry: Latin-1 plus WinAnsi's 27
// extras. Anything outside it (Arabic, CJK, Greek, Cyrillic) cannot round-trip
// through a standard font — see the gate in downloadPdf's text layer for the
// measurement. Kept module-level so the per-line test compiles the regex once.
// Arabic (incl. supplement/extended-A) and the presentation-form blocks a stray
// paste can carry. A line matching this gets the embedded face below instead of
// being dropped.
const ARABIC_RANGE = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;

// The invisible layer's Arabic face. NEVER DRAWN — renderingMode is 3 — so it is
// chosen for coverage and licence, not design: it exists only to give jsPDF a
// /ToUnicode CMap and widths so Arabic EXTRACTS as the letters the author typed.
// Fetched from /public on demand rather than bundled, so a deck with no Arabic
// never pays the 172KB, and cached for the life of the tab.
let arFontPromise: Promise<string | null> | null = null;
function loadArabicFont(): Promise<string | null> {
  if (!arFontPromise) {
    arFontPromise = fetch("/fonts/NotoNaskhArabic-Regular.ttf")
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((buf) => {
        let bin = "";
        const b = new Uint8Array(buf);
        // String.fromCharCode(...b) blows the argument limit on a 172KB buffer.
        for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
        return btoa(bin);
      })
      // A missing or blocked font must not fail the export: the layer simply
      // skips the lines it cannot encode, which is the behaviour before this.
      .catch(() => null);
  }
  return arFontPromise;
}

const WINANSI_SAFE = /^[\x20-\xFF\u20AC\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u0160\u2039\u0152\u017D\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u02DC\u2122\u0161\u203A\u0153\u017E\u0178\s]*$/;

// addImage options that COVER the box — crop to fill, centred — mirroring the
// on-screen `object-fit: cover` on .dk-bg / .dk-card-img / .dk-imgfocus-img.
// These call sites used to pass `rounding: true` believing it was a corner
// radius. It is not: pptxgenjs emits `prstGeom prst="ellipse"` for it, so every
// side image shipped to the customer as a stretched OVAL. The rounded frame the
// CSS actually draws (border-radius + a --dk-border outline) is emitted as a
// separate roundRect outline at each call site.
// The declared w/h carry the source aspect (scaled to cover, so the fallback
// when a size can't be measured is still sane) and `sizing` carries the box.
function coverImg(a: ImgAsset, x: number, y: number, w: number, h: number, altText: string) {
  const k = a.w > 0 && a.h > 0 ? Math.max(w / a.w, h / a.h) : 0;
  return {
    data: a.data, x, y,
    w: k ? a.w * k : w, h: k ? a.h * k : h,
    sizing: { type: "cover" as const, w, h },
    altText,
  };
}

function safeName(s: string): string {
  return (s || "presentation").replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 80) || "presentation";
}

// mixHex blends two bare-hex colors (no #): pct% of `a` over `b`. Used to spread
// pie/doughnut slice colors across the theme accent like the on-screen SVG.
function mixHex(a: string, b: string, pct: number): string {
  const pa = a.replace("#", ""), pb = b.replace("#", "");
  const f = Math.max(0, Math.min(100, pct)) / 100;
  const ch = (h: string, i: number) => parseInt(h.slice(i * 2, i * 2 + 2) || "00", 16);
  const out = [0, 1, 2].map((i) => Math.round(ch(pa, i) * f + ch(pb, i) * (1 - f)));
  return out.map((v) => v.toString(16).padStart(2, "0")).join("");
}

// ── Derived design tokens (mirror the presentation.css --dk-* contract) ──────
// The CSS contract derives a family of tokens from the 4 base colors via
// color-mix(); we recreate the SAME recipes here so every one of the 107 themes
// (and any slide.cardColor override) gets correct accent-as-text, surface and
// border colors in the export WITHOUT hand-maintaining a parallel table. Keeping
// this token-level means a theme palette change propagates to PPTX for free.
type Pal = {
  base: string; ink: string; muted: string; accent: string;
  // accent-ink: mix(accent 55%, ink) — the readable accent-as-TEXT floor so
  // bright light-theme accents clear ~4.5:1 (presentation.css --dk-accent-ink).
  accentInk: string;
  // ink-2: mix(ink 62%, base) — the recipe for small muted text (cite/attr) that
  // must NOT stack opacity on muted (would drop below 4.5:1).
  ink2: string;
  // surface / surface-2 / border for real card hierarchy (ink 6% / 10% / 12%).
  // Flattened over base since PPTX shapes don't support translucent ink mixes
  // cleanly across all backgrounds.
  surface: string; surface2: string; border: string;
  // accent-2: a harmonious secondary — the CSS is oklch(from accent l c h+150)
  // and so is this, exactly (no sRGB stand-in).
  accent2: string;
};
function rgb(h: string): [number, number, number] {
  const n = h.replace("#", "");
  const s = n.length === 3 ? n.split("").map((c) => c + c).join("") : n.slice(0, 6);
  return [parseInt(s.slice(0, 2), 16) || 0, parseInt(s.slice(2, 4), 16) || 0, parseInt(s.slice(4, 6), 16) || 0];
}
function toHex(r: number, g: number, b: number): string {
  return [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
}
// ── OKLCH: the space presentation.css actually authors the ramp in ───────────
// --dk-accent-2 and --dk-cat-1..5 are `oklch(from var(--dk-accent) …)` (see
// presentation.css :1549 and :1579-1583). This file used to rotate hue in HSL
// instead. HSL is NOT the same space — it holds S/L, neither of which is
// perceptual — so where the CSS moves lightness by a deliberate ±0.09/±0.16, the
// HSL rotation let it drift up to ~20 OKLab-L points off, and the bar that
// landed near-black read as deliberately emphasised. Round-tripping through
// OKLab lands the exported fills on the SAME colours DeckChart resolves out of
// the stylesheet at runtime.
const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
// A negative linear channel means the OKLCH triple is outside sRGB; clip it to 0
// (Math.pow of a negative is NaN, which would emit a literal "NaN" as a hex
// pair). The CSS pins chroma at ≤0.19 for the same reason, so in practice the
// ramp stays in gamut and the clip never fires.
const gam = (c: number) => {
  const v = Math.max(0, c);
  return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
};
function toOklch(hex: string): { l: number; c: number; h: number } {
  const [r, g, b] = rgb(hex).map((v) => lin(v / 255));
  const l_ = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m_ = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s_ = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_;
  const A = 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_;
  const B = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_;
  const hh = (Math.atan2(B, A) * 180) / Math.PI;
  return { l: L, c: Math.hypot(A, B), h: hh < 0 ? hh + 360 : hh };
}
function fromOklch(l: number, c: number, h: number): string {
  const rad = (h * Math.PI) / 180, A = c * Math.cos(rad), B = c * Math.sin(rad);
  const l_ = Math.pow(l + 0.3963377774 * A + 0.2158037573 * B, 3);
  const m_ = Math.pow(l - 0.1055613458 * A - 0.0638541728 * B, 3);
  const s_ = Math.pow(l - 0.0894841775 * A - 1.2914855480 * B, 3);
  return toHex(
    gam(4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_) * 255,
    gam(-1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_) * 255,
    gam(-0.0041960863 * l_ - 0.7034186147 * m_ + 1.7076147010 * s_) * 255,
  );
}
const clampN = (lo: number, v: number, hi: number) => Math.max(lo, Math.min(hi, v));
// Expand a 4-color theme entry into the full derived token set.
function derivePal(t: { base: string; ink: string; muted: string; accent: string }): Pal {
  const a = toOklch(t.accent);
  return {
    ...t,
    accentInk: mixHex(t.accent, t.ink, 55),                 // --dk-accent-ink
    ink2: mixHex(t.ink, t.base, 62),                        // --dk-ink-2 (cite/attr)
    surface: mixHex(t.ink, t.base, 6),                      // --dk-surface
    surface2: mixHex(t.ink, t.base, 10),                    // --dk-surface-2
    border: mixHex(t.ink, t.base, 12),                      // --dk-border
    accent2: fromOklch(a.l, a.c, (a.h + 150) % 360),        // --dk-accent-2
  };
}
// The categorical ramp is EIGHT FIXED steps in the CSS (--dk-cat-1..8) that
// DeckChart cycles with (i % 8) + 1 — not a hue sweep stretched across n series,
// which is what this used to be: 8 series spread 0→150° in 21° steps, so the
// exported chart and the on-screen one agreed only at i=0. Same recipe as
// presentation.css:1579-1583 and :1601-1603 — cat-1 IS the raw accent, then alternating
// lightness steps held inside 0.40–0.86 with chroma pinned into 0.09–0.19 so no
// step goes muddy on a dark theme or fluorescent on a light one.
//   The offsets apply to a RE-CENTRED lightness — clamp(0.56, l, 0.70) — never
// to the raw accent l, and clamping only the RESULT (which is all this did) is
// exactly the collapse the CSS re-centring exists to prevent. Measured across
// the 96 entries of THEME_PPTX: 43 exported a ramp the stylesheet no longer
// draws, and 20 of those piled two or more steps onto a band edge — noir and
// mono (accent l 0.985) put cat-2/3/4 all on 0.86 at one chroma with 38° of hue
// between them, i.e. three near-identical bars in one exported chart. Re-centring
// first bounds base±0.16 inside [0.40, 0.86] by construction; the outer clamp
// stays as a guard, and a mid-lightness accent passes through unchanged so the
// 53 themes that already agreed do not move.
//   Steps 6-8 are NOT the arithmetic continuation of the ±0.09/±0.16 alternation.
// Re-centring bounds the base to [0.56, 0.70], so ±0.16 is already the largest
// offset that stays inside [0.40, 0.86]; ±0.22 would pin cat-6 on 0.86 and cat-7
// on 0.40 for every accent. The room left is BETWEEN the existing rungs, so the
// CSS interleaves at ±0.125 / +0.045 and lets hue carry the separation (38° per
// step, 264° total, still 96° clear of cat-1). Copied, not re-derived.
//   The wrap is `% 8` because the sanitizer caps a chart at 8 points and
// DeckChart resolves all eight slots. It must track DeckChart's modulo exactly:
// wrapping at 5 here while the studio wraps at 8 paints series 6-8 as cat-1/2/3
// in the PPTX and cat-6/7/8 on screen — the same slot disagreeing across the two
// renderers, which is the whole reason this table is duplicated rather than
// stretched.
const CAT_STEPS: Array<[number, number]> = [
  [0, 0], [38, 0.09], [76, -0.09], [113, 0.16], [150, -0.16],
  [188, 0.125], [226, -0.125], [264, 0.045],
];
function catRamp(pal: Pal, n: number): string[] {
  const a = toOklch(pal.accent);
  const lBase = clampN(0.56, a.l, 0.70);
  return Array.from({ length: n }, (_, i) => {
    const [dh, dl] = CAT_STEPS[i % CAT_STEPS.length];
    return dh === 0
      ? pal.accent.replace("#", "")
      : fromOklch(clampN(0.40, lBase + dl, 0.86), clampN(0.09, a.c, 0.19), (a.h + dh) % 360);
  });
}

// ── The donut's centre total, formatted the way DeckChart formats it ─────────
// fmtNum / banded / trim / commonUnit are private to DeckChart.tsx (:103-130), so
// they are mirrored here term for term rather than imported, the same way this
// file mirrors the cat ramp and the density model. Keep them in lockstep: the
// figure printed in the hole and the figure printed on screen are one number.
function chartTrim(v: number): string {
  if (!isFinite(v) || v === 0) return "0";
  const d = Math.min(4, Math.max(0, 2 - Math.floor(Math.log10(Math.abs(v)))));
  return v.toFixed(d).replace(/\.(\d*?)0+$/, (_m, keep: string) => (keep ? "." + keep : ""));
}
function chartBanded(v: number, unit: number, suffix: string, next: string): string {
  const s = chartTrim(v / unit);
  return Math.abs(Number(s)) >= 1000 ? chartTrim(v / (unit * 1000)) + next : s + suffix;
}
function chartFmtNum(v: number): string {
  const a = Math.abs(v);
  if (a >= 1e9) return chartTrim(v / 1e9) + "B";
  if (a >= 1e6) return chartBanded(v, 1e6, "M", "B");
  if (a >= 1e3) return chartBanded(v, 1e3, "k", "M");
  return chartTrim(v);
}
function chartCommonUnit(pts: Array<{ unit?: string }>): string {
  const u = (pts[0]?.unit || "").trim();
  return u && pts.every((p) => (p.unit || "").trim() === u) ? u : "";
}

// ── Bar-stat fill fraction (export mirror of statPct, PresentationStudio.tsx:2110) ─
// Mirrored term for term rather than imported, same as the functions above.
// Normalise the NUMERAL SYSTEM before matching: `\d`/plain "%" only recognise
// Latin figures, and the product ships Arabic, where the same stat is written
// ٤٥٪ — Arabic-Indic digits U+0660-0669, the Arabic percent U+066A, decimal
// separator U+066B, thousands separator U+066C. Unnormalised, every Arabic bar
// stat read as not-a-percentage and drew the stylesheet's constant 68% fill.
// The match is then anchored to the percent SIGN, not the first number in the
// string: "$1.2M (+18%)" contains a %, and an unanchored parse took 1.2 — the
// bar drew at 1.2% under a figure reading 18%, worse than the constant it
// replaced. Both digit/sign orders are written in practice, so try
// digits-then-sign first and sign-then-digits second.
function statPct(value: string): number | null {
  const s = stripMarkers(value || "").trim()
    .replace(/[٠-٩]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0x0660 + 0x30))
    .replace(/٪/g, "%")
    .replace(/٫/g, ".")
    .replace(/[,٬]/g, "");
  if (!s.includes("%")) return null;
  const m = s.match(/(\d+(?:\.\d+)?)\s*%/) || s.match(/%\s*(\d+(?:\.\d+)?)/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
}

// Mirrors of PresentationStudio.tsx:2026/:2033 — the deck's Arabic --dk-fs-scale
// and the per-em advance ratio of the Arabic face. Named rather than inlined
// because listScale below needs both, and their PRODUCT is what makes the
// explicit-`chars` regime move the budget the other way.
const RTL_FS_SCALE = 1.09;
const RTL_ADVANCE_RATIO = 0.84;
// ── Per-list adaptive font size (export mirror of the on-screen --dk-fs) ──────
// The on-screen redesign sizes every list with ONE shared size computed from the
// DATA (item count + longest item length), never per-item, with a MEDIUM floor.
// We recompute the SAME pure function here so PPTX point sizes track the editor
// instead of diverging. base = the medium body point size; floor = 0.82×base.
// base is pt(2.3) — --dk-fs-body — wherever the list sits DIRECTLY on the slide,
// which is most call sites. The old per-site bases (12/13/15/16) re-applied a
// reduction the CSS had already undone, which is why every exported list sat well
// under the studio's size. But a list inside a nested size container is NOT
// pt(2.3): .dk-cols > div and .dk-imgfocus-text re-declare the body token against
// their OWN width, and the stylesheet says in its own comment that the re-scale
// deliberately does not reach the slide's 44.16px (presentation.css:2709-2719,
// :3925-3926 — "the coefficients are deliberately NOT raised here"). So those two
// call sites pass the coefficient RESOLVED against the slide — 4.6cqw of a 41.3%
// column is 1.9cqw of slide, not 2.3 — and the ~50% share this comment used to
// assume was 21% of size, in the direction the export could least afford.
//   - the longest item drives a min(1, charBudget/len) factor (long text → smaller)
//   - itemCount applies a gentle step (more items → slightly smaller)
// This is listDensity (PresentationStudio.tsx:2047-2083) term for term, because
// the comment demanding lockstep was the only thing keeping them together and
// they had drifted: a private k=34 against the studio's 46/cols, count steps of
// 0.9/0.95 against 0.92/0.96, and no RTL divisor at all. A 5-bullet card at 40
// chars rendered 21.2pt-equivalent on screen and exported at 18.1pt. The floor is
// applied ONCE at the end (the studio's shape) — flooring the length term first
// and the product again is a different function that happens to agree at the cap.
// `chars` REPLACES the 46/cols budget rather than scaling it, exactly as
// DensityOpts.chars does: a two-col column measures 42 characters per line, and
// that is a per-line budget, not a column count.
// Measured on the STRIPPED string — fields reach the exporter with their markers
// intact, and `**42%**` must not count as six characters of line length.
// listScale is the shared FACTOR — the studio's `fs` — because the stylesheet
// reads it twice: once as a size and once as a density bucket (see listGapIn).
function listScale(texts: Array<string | undefined>, cols = 1, opts: { rtl?: boolean; chars?: number } = {}): number {
  const lens = texts.map((t) => stripMarkers(t).trim().length);
  const longestLen = lens.length ? Math.max(...lens) : 0;
  // The RTL correction has two regimes and its SIGN flips between them, mirroring
  // listDensity (PresentationStudio.tsx:2085-2111) exactly. What decides the regime
  // is whether the container's WIDTH moves with the font:
  //   • the full-width single column — no explicit `chars` AND one track. The
  //     binding cap is a `ch` measure that scales with the font, so Arabic's 1.09x
  //     bump costs characters. Divide by RTL_FS_SCALE.
  //   • everything else — an explicit `chars` (.dk-card-text, a col1/col2 half) OR
  //     cols > 1, which is the same fraction-of-the-card statement written as a
  //     divisor. There `100%` binds and the box does NOT move with the font; Arabic
  //     glyphs are narrower per em, which outruns the bump, so the budget goes UP
  //     by 1/(0.84 × 1.09) ≈ 1.09.
  // Dividing in both regimes was the ONE place this function stopped mirroring
  // listDensity: an Arabic split-image card priced at 34/1.09 = 31.2 against the
  // studio's 34/0.9156 = 37.1, a 1.19x gap that pinned the export at the 0.82
  // floor where the screen sat at 0.93 — and flipped listGapIn's bucket with it.
  const measure = opts.chars ?? 46 / Math.max(1, cols);
  const fullWidth = opts.chars == null && cols <= 1;
  const charBudget = !opts.rtl ? measure
    : fullWidth ? measure / RTL_FS_SCALE
      : measure / (RTL_ADVANCE_RATIO * RTL_FS_SCALE);
  const byLen = longestLen > 0 ? Math.min(1, charBudget / longestLen) : 1;
  const byCount = texts.length >= 6 ? 0.92 : texts.length >= 4 ? 0.96 : 1;
  return Math.max(0.82, Math.min(1, byLen * byCount));
}
function listFontSize(base: number, texts: Array<string | undefined>, cols = 1, opts: { rtl?: boolean; chars?: number } = {}): number {
  return Math.round(base * listScale(texts, cols, opts) * 10) / 10;
}
// ── The list GAP is not one number either ────────────────────────────────────
// Every paragraph-spaced box in this file spent a flat slide-level --dk-sp-2,
// and the stylesheet contradicts that twice over.
//  (a) The gap is DENSITY-dependent: presentation.css:2641-2642 gives a compact
//      list --dk-sp and a roomy one --dk-sp-3, and the bucket comes out of
//      listDensity (PresentationStudio.tsx:1990-1991) — the same pure function
//      listScale above already mirrors term for term, so the bucket is free
//      here. A 6-bullet card is compact on screen (0.213in) and was exporting at
//      0.347in, 63% looser, which then drove fitFs to shrink type that did not
//      need shrinking.
//  (b) Inside a nested size container the whole ramp is RE-DECLARED against the
//      column (:2295 for .dk-card-text, :2827 for a .dk-cols cell), for the
//      reason those comments give — leaving it alone "scaled the rhythm to 0.41x
//      while the type went to 2x". This file already multiplies every nested
//      TYPE coefficient by its container's share and never did it for space.
// So: pick the rung from the bucket, read it off the ramp the CONTAINER
// declares, and resolve it against the slide with that container's share.
const RAMP_SLIDE: [number, number, number] = [1.6, 2.6, 4];         // :1585
const RAMP_CARD_TEXT: [number, number, number] = [2.78, 4.52, 6.96]; // :2295
const RAMP_COL: [number, number, number] = [3.2, 5.2, 8];            // :2827
function listGapIn(
  texts: Array<string | undefined>,
  ramp: [number, number, number],
  cqwShare: number,
  cols = 1,
  opts: { rtl?: boolean; chars?: number } = {},
): number {
  const f = listScale(texts, cols, opts);
  const step = f >= 0.97 && texts.length <= 4 ? ramp[2] : f <= 0.86 || texts.length >= 6 ? ramp[0] : ramp[1];
  return Math.round(step * (cqwShare / 100) * CQW_IN * 1000) / 1000;
}
// The string a list item contributes to the size model: the item's BODY alone.
// This used to return the LONGER of title/body, on the claim that the studio did
// the same. It does not, and never did — all five densityProps/listProps item
// call sites (numbered, timeline, icons, boxes, steps) pass
// `listProps((slide.items || []).map((it) => it.body), …)`; grep that expression
// in PresentationStudio.tsx rather than trusting a line number, which drifted
// twice in one review round. The note above listDensity there spells out why: the
// multiplier is consumed by .dk-item-b / .dk-tl-b / .dk-icon-b / .dk-box-b /
// .dk-step-b and nothing else, the title roles spend a bare --dk-fs-sub, and the
// 46/cols budget is calibrated for the body token. Measuring a different string
// than the screen put the export a whole density bucket tighter on the two-column
// families, where charBudget is 23 and a normal card title already exceeds it: a
// 27-character title over a short body pinned the export to the 0.82 floor
// against the screen's 0.96, 15% small, and dropped listGapIn onto the compact
// rung while the screen stayed on medium. listScale exists to be listDensity term
// for term; feeding it a different input is the one way to break that which no
// amount of matching arithmetic can repair.
function itemText(it: { title?: string; body?: string }): string {
  return it.body || "";
}
// ── Shrink-to-fit that actually fits ─────────────────────────────────────────
// `fit: "shrink"` is NOT the backstop this file long assumed: pptxgenjs emits a
// bare <a:normAutofit/> with no fontScale, PowerPoint only computes a scale the
// next time the box is edited, and Keynote/LibreOffice ignore it outright. So
// whatever size we emit has to fit on its own. fitBox walks the requested size
// DOWN — never up, so any deck that fits today is untouched — until the
// estimated wrapped height clears the box. The estimate assumes a 0.5em average
// glyph advance (about right for Calibri/Georgia sentence case) and OOXML's
// default 0.1in side / 0.05in top-bottom insets. `fit: "shrink"` stays on the
// call sites as a free extra safety net for the editors that do honour it.
//
// `pitch` is the REAL line pitch in ems, not the lineSpacingMultiple. Those are
// not the same number and treating them as one is what put text off the slide:
// pptxgenjs emits lineSpacingMultiple as <a:spcPct> (pptxgen.cjs.js:5827) and
// OOXML percentage line spacing scales the FONT's own single-line height — 1.22em
// for Calibri, 1.14 Georgia, 1.15 Arial (hhea ascent+descent+lineGap / upm) —
// not the em. So a box emitting 1.4 actually leads at 1.708em and this loop was
// short by 22% on every wrapped paragraph: ~0.9in of overflow on a maxed card,
// a fifth of it off the bottom edge. Callers now pass the CSS line-height they
// mean and convert it for PowerPoint with lsm() (see downloadPptx).
// `indent` is the bullet's marL: a bulleted paragraph gets 0.375in less measure
// than the box it sits in (DEF_BULLET_MARGIN, pptxgen.cjs.js:95).
function fitBox(size: number, boxW: number, boxH: number, texts: Array<string | undefined>, pitch: number, indent = 0): number {
  const w = Math.max(0.3, boxW - 2 * TXT_INS - indent), h = Math.max(0.2, boxH - 0.1);
  const lens = texts.map((t) => stripMarkers(t).length);
  for (let fs = size; fs > 7; fs -= 0.5) {
    const perLine = Math.max(6, Math.floor((w * 72) / (fs * 0.5)));
    const rows = lens.reduce((n, len) => n + Math.max(1, Math.ceil(len / perLine)), 0);
    if ((rows * fs * pitch) / 72 <= h) return Math.round(fs * 10) / 10;
  }
  return 7;
}

// A slide may override its background with slide.cardColor. cardPal turns that
// custom colour into a flat PPTX palette mirroring the on-screen cardStyle():
// luminance decides light-on-dark vs dark-on-light ink, muted is a blend of ink
// over the card. Accent is inherited from the theme — cardStyle leaves the
// accent untouched on screen, so brand colour stays consistent in the export.
function cardPal(hex: string, accent: string): Pal {
  const h = hex.replace("#", "");
  const n = (h.length === 3 ? h.split("").map((c) => c + c).join("") : h.slice(0, 6)).toUpperCase();
  const r = parseInt(n.slice(0, 2), 16) || 0, g = parseInt(n.slice(2, 4), 16) || 0, b = parseInt(n.slice(4, 6), 16) || 0;
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const ink = lum < 0.5 ? "F5F5F7" : "1A1A1F";
  return derivePal({ base: n, ink, muted: mixHex(ink, n, 66), accent });
}

// Layouts that actually PAINT an image on screen (PresentationStudio.tsx:56,
// IMAGE_LAYOUTS). Mirrored rather than imported for the same reason as the cat
// ramp and the density model above. The studio's save path used to strip
// image/imagePrompt/alt from a card the moment it left one of these layouts;
// now that it doesn't, a stored deck can legitimately carry `image` on a
// boxes/cycle/table/... card (restyle-in-session, or an older deck edited
// against a newer schema). Every image-drawing branch below is already keyed
// off a SPECIFIC s.layout that is a member of this set, except the catch-all
// (bullets / closing / cycle / any future layout), which used to draw a side
// image for whatever reached it — gated here so a non-image layout carrying
// stale image data exports the same text-only card the studio renders.
const IMAGE_LAYOUTS = new Set<string>(["title", "section", "quote", "bullets", "closing", "callout", "numbered", "timeline", "icons", "image-focus"]);

// Resolves to the number of slide images that could NOT be embedded (0 on a
// clean run), so the caller can warn instead of reporting an unconditional
// success over a file whose pictures are missing.
export async function downloadPptx(deck: Deck, opts?: { badge?: boolean }): Promise<number> {
  // A subtle "Made with Poly AI Assistant" footer on every slide is the product's viral
  // loop carrier (Gamma's "Made with Gamma" pattern). On by default; a caller can
  // pass { badge: false } once paid-plan gating exists.
  const badge = opts?.badge !== false;
  const PptxGenJS = (await import("pptxgenjs")).default;
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: "WIDE", width: W, height: H });
  pptx.layout = "WIDE";
  // Stripped: a deck title carries the same inline markers as any other field,
  // and `Q4 **Board** Review` in the window title reads as a bug.
  pptx.title = stripMarkers(deck.title);
  // Document properties: without them the file is anonymous in every DMS and in
  // PowerPoint's own File > Info pane.
  pptx.subject = stripMarkers(deck.title);
  pptx.author = "Poly AI Assistant";
  pptx.company = "Poly AI Assistant";

  // Fall back to commons (the default LIGHT theme), never aurora — an unknown
  // theme should degrade to a sane light deck, not a dark-purple one.
  const theme = derivePal(THEME_PPTX[deck.theme] || THEME_PPTX.commons);
  // Every slide paints its own background, so the deck LOOKED right — but with no
  // master defined, pptxgenjs ships its stock one and slideLayout1.xml resolves to
  // <a:schemeClr val="bg1"/> → lt1 → #FFFFFF. Ctrl+M, Home > New Slide, Reuse
  // Slides and paste-from-another-deck all take the LAYOUT's colour, so the first
  // edit most people make to a generated deck drops a pure-white slide into a deck
  // whose base is #0B0F1A/#171127/#08203A — the largest luminance step there is.
  // Background only: placeholders and a clrScheme rewrite are a separate change.
  const masterName = `PVG-${deck.theme || "commons"}`;
  pptx.defineSlideMaster({ title: masterName, background: { color: theme.base } });
  const rtl = deck.locale === "ar";
  // Presentation-level RTL flag (presentation.xml). Per-paragraph rtl still has
  // to be stamped on every run — see rt()/para() below.
  pptx.rtlMode = rtl;
  const alignStart: "left" | "right" = rtl ? "right" : "left";
  const xStart = (inset: number, width: number) => (rtl ? W - inset - width : inset);
  // editorial/slate are serif themes — export them with a faithful PowerPoint
  // serif (Georgia) instead of Calibri so they keep their identity; RTL keeps
  // Arial (PowerPoint has no bundled Arabic serif).
  const serifTheme = deck.theme === "editorial" || deck.theme === "slate";
  const fontFace = rtl ? "Arial" : serifTheme ? "Georgia" : "Calibri";
  // Language tag for the file. There is NO presentation-level property for this
  // in pptxgenjs — it emits the value into <a:rPr lang=".."> per RUN (pptxgen.
  // cjs.js:5912, which also stamps altLang), so `lang` rides exactly the two
  // places rtlMode does: baseText for the plain-string call sites and the rt/para
  // bag for the run arrays. Without it PowerPoint spell-checks an Arabic deck
  // against English and every screen reader announces it in English.
  const lang = rtl ? "ar-SA" : "en-US";
  // presentation.css:1746 gives an Arabic deck --dk-fs-scale: 1.09 — IBM Plex
  // Sans Arabic's loop and tooth heights sit below the Latin x-height, so the
  // studio sizes it up 9% to land optically level with its Latin sibling. The
  // export carried the ramp but not this factor, so every Arabic deck exported
  // ~9% small against its own layout. It rides pt(), which is the single place
  // every size in this file comes from.
  const fsScale = rtl ? 1.09 : 1;
  const pt = (cqw: number) => Math.round(cqw * CQW_PT * fsScale * 10) / 10;
  // The face's own single-line height (hhea ascent+descent+lineGap / upm). This
  // is the unit OOXML percentage line spacing multiplies — see fitBox.
  const lineH = fontFace === "Georgia" ? 1.14 : fontFace === "Arial" ? 1.15 : 1.22;
  // CSS line-height (ems) → the lineSpacingMultiple PowerPoint needs to render
  // it. Emitting the CSS number raw is what made every exported list lead ~15%
  // looser than the studio (1.4 emitted = 1.708em rendered).
  const lsm = (cssLh: number) => Math.round((cssLh / lineH) * 100) / 100;
  // --dk-lh-body: 1.5, and 1.7 on an Arabic deck (presentation.css:1562, :1743).
  const lhBody = rtl ? 1.7 : 1.5;
  // --dk-lh-snug (.dk-h) and --dk-lh-tight (.dk-title), with the Arabic block's
  // own values (presentation.css:1653, :1835, :2398). Not one heading in this
  // file carried a lineSpacingMultiple, so PowerPoint led every one of them at
  // the FACE's single-line height instead — 1.15 for Arial, i.e. a WRAPPED
  // Arabic heading printed 26% tighter than the screen, on the script the
  // stylesheet raised --dk-lh-snug to 1.45 for. (In LTR the same boxes were 2.5%
  // tight at .dk-h and 11% LOOSE at .dk-title, against Calibri's 1.22.) These
  // have to reach fitFs as the PITCH as well, or the fitter budgets a leading
  // the box does not render and the type overruns the row below it.
  const lhSnug = rtl ? 1.45 : 1.25;
  const lhTitle = rtl ? 1.28 : 1.1;
  // fitBox with the deck's default pitch filled in: a box that emits no
  // lineSpacingMultiple leads at exactly one font line height.
  const fitFs = (size: number, boxW: number, boxH: number, texts: Array<string | undefined>, pitch = lineH, indent = 0) =>
    fitBox(size, boxW, boxH, texts, pitch, indent);
  // A bulleted paragraph's marL (pptxgen.cjs.js:95 DEF_BULLET_MARGIN = 27pt).
  const BULLET_MARL = 27 / 72;

  // Slides are used RAW: inline markers are parsed into runs at each text call
  // site (rt/para) instead of being flattened away up front.
  const slides = deck.slides;
  // Runs for a single-paragraph text box. rtlMode (and lang) have to sit on the
  // RUN: pptxgenjs writes <a:pPr>/<a:rPr> from the run's own options and never
  // merges the master's onto the members of a run array (cleanOpts defaults only
  // `color` that way), so a master-level rtlMode never reaches an array and
  // every Arabic list shipped with LTR bullets/indents.
  const rt = (v?: string, extra: Record<string, unknown> = {}) => inlineRuns(v || "", { rtlMode: rtl, lang, ...extra }) as never;
  // Same, for one paragraph of a multi-paragraph box.
  const para = (out: Run[], v?: string, p: Record<string, unknown> = {}) => pushPara(out, v, { rtlMode: rtl, lang, ...p });
  // The slide-wide content heading (.dk-h, 4.2cqw). Nine layouts draw one, and
  // all nine carried a hand-typed 28pt — ~70% of the studio's size and the main
  // reason the two-col header/body hierarchy exported at 1.07:1 against the
  // screen's 1.94:1. One helper so they cannot drift apart again. `h` is the
  // real gap down to the first content row, not a decorative box height, so a
  // long heading steps DOWN through fitFs instead of overrunning that row.
  const headFs = (t: string | undefined, w: number, h: number) => fitFs(pt(4.2), w, h, [t], lhSnug);
  // Every .dk-h box repeats these two, so they are spelled once: the heading's
  // own leading, as PowerPoint needs it.
  const headLsm = { lineSpacingMultiple: lsm(lhSnug) } as const;
  // ── One card, ONE hierarchy ─────────────────────────────────────────────────
  // A card title and its body are a PAIR on the 2.9/2.3 ramp — 1.26:1 — and
  // fitting each box independently does not know that: on a 6-cell grid the
  // title kept a whole line's worth of box while the wrapping body paid for the
  // shortfall alone, exporting 15.3pt over 7.6pt. That 2:1 splay is the same
  // failure the web renderer refuses by scaling a card as a UNIT
  // (PresentationStudio.tsx:1731-1738, FIT_FLOOR). So: fit the body against the
  // share it will actually get, cap the title to the ramp's own ratio above it,
  // then hand the height the title no longer needs BACK to the body. Returns
  // [titleFs, titleBoxH, bodyFs]; both sizes still only ever walk DOWN.
  const cardPair = (w: number, avail: number, gap: number, title?: string, body?: string, bodySeed = pt(2.3)): [number, number, number] => {
    const b0 = fitFs(bodySeed, w, avail * 0.55, [body], lhBody);
    const tFs = Math.min(fitFs(pt(2.9), w, avail * 0.45, [title], 1.25), Math.round(b0 * (2.9 / 2.3) * 10) / 10);
    const tH = Math.min(avail * 0.45, tFs * 1.25 / 72 + 0.1);
    return [tFs, tH, fitFs(bodySeed, w, avail - tH - gap, [body], lhBody)];
  };

  // Pre-fetch all slide images once (same-origin, cookie-authed) and measure
  // each one — the cover crop needs the source aspect (see coverImg).
  // Deduped by URL (a deck that reuses one picture on five slides fetched it
  // five times) and run SIX at a time: the old strictly sequential loop made
  // export wall-time scale linearly with image count, and a single hung request
  // had no ceiling at all. 15s per image is generous for a same-origin asset and
  // still bounded, so one dead URL costs 15s instead of the whole export.
  const imgs = new Map<string, ImgAsset>();
  // Only fetch images a layout will actually draw: a card can now legitimately
  // carry `image` on a non-image layout (see IMAGE_LAYOUTS above), and that
  // picture is never embedded, so fetching and base64-inflating it here would
  // be pure waste on the same restyled deck this file's other gate protects.
  const urls = Array.from(new Set(slides.filter((s) => IMAGE_LAYOUTS.has(s.layout)).map((s) => s.image).filter(Boolean) as string[]));
  // Images that could not be FETCHED, i.e. slides that will export as text-only.
  // Returned so the caller can say so; a silently text-only slide reads as data
  // loss to whoever opens the file. A measure of 0x0 is NOT counted — coverImg
  // falls back to the box aspect and still embeds those bytes.
  let imgFailures = 0;
  let nextUrl = 0;
  await Promise.all(Array.from({ length: Math.min(6, urls.length) }, async () => {
    while (nextUrl < urls.length) {
      const u = urls[nextUrl++];
      const d = await fetchDataURL(u, AbortSignal.timeout(15000));
      if (!d) { imgFailures++; continue; }
      imgs.set(u, { data: d, ...(await measureImage(d)) });
    }
  }));

  // The Nth DIVIDER, not the Nth slide. The renderer stopped printing the slide
  // index in the section ghost numeral — PresentationStudio.tsx:2616 reads
  // sectionOrdinals() (:2058-2061), a running count of `layout === "section"` —
  // because the numeral and the "CHAPTER 02" chip 1.5in from it are two
  // statements of the same fact and they contradicted each other on every deck
  // with more than one divider. This file kept the pre-fix expression, so the
  // .pptx and the editor disagreed about the loudest slide type in the deck.
  // Carried here rather than imported because sectionOrdinals is private to the
  // renderer; it reads `layout` only, exactly as that function does.
  let sectionN = 0;
  for (let i = 0; i < slides.length; i++) {
    const s = slides[i];
    if (s.layout === "section") sectionN++;
    // Per-slide palette: a custom card background (slide.cardColor) overrides the
    // theme for THIS slide only, flipping ink/muted for contrast like the editor.
    const cc = (s.cardColor || "").trim();
    const th = /^#?(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(cc) ? cardPal(cc, theme.accent) : theme;
    const baseText = { fontFace, rtlMode: rtl, lang, color: th.ink } as const;
    const slReal = pptx.addSlide({ masterName });
    slReal.background = { color: th.base };
    // ── slide.contentAlign, the one CSS positioning rule the export never read ─
    // It is a live three-button control (written PresentationStudio.tsx:5797,
    // emitted as data-align at :3069) honoured at presentation.css:1942-1944 at a
    // deliberately raised (0,3,0) specificity so it beats every layout default —
    // and `contentAlign` appeared nowhere in this file, so a user moved the
    // composition on screen, exported, and got a byte-identical slide. A named
    // control that silently does nothing in the deliverable is worse than no
    // control.
    // It is ONE offset over the whole branch rather than eighteen edits: `sl`
    // buffers what the branch draws, the flush below measures the block it
    // actually produced and slides it to the anchor the user picked. Everything
    // outside the branch — the full-bleed hero and its scrim, the corner kicker,
    // the page number and the badge — is emitted through the same buffer but
    // sits outside the marked range, so none of it moves; those are frame
    // chrome, not the composition.
    const draws: Array<{ o: Record<string, unknown> | null; run: () => void }> = [];
    const sl = {
      addText: (t: unknown, o: Record<string, unknown>) => { draws.push({ o, run: () => slReal.addText(t as never, o as never) }); },
      addShape: (t: unknown, o: Record<string, unknown>) => { draws.push({ o, run: () => slReal.addShape(t as never, o as never) }); },
      addImage: (o: Record<string, unknown>) => { draws.push({ o, run: () => slReal.addImage(o as never) }); },
      addChart: (t: unknown, d: unknown, o: Record<string, unknown>) => { draws.push({ o, run: () => slReal.addChart(t as never, d as never, o as never) }); },
      // addTable takes no `h` — its height is whatever the rows come out at — so
      // it records as UNMEASURABLE and a table slide keeps today's geometry
      // rather than being shifted by a block extent that is a guess.
      addTable: (r: unknown, o: Record<string, unknown>) => { draws.push({ o: null, run: () => slReal.addTable(r as never, o as never) }); },
      addNotes: (t: string) => { draws.push({ o: null, run: () => slReal.addNotes(t) }); },
    };
    const img = s.image ? imgs.get(s.image) : undefined;
    const hero = !!img && (s.layout === "title" || s.layout === "section" || s.layout === "quote");
    // Alt text for PowerPoint's Accessibility Checker (every image tripped it).
    // Prefer s.alt — the model writes it in the DECK's language specifically to
    // describe the picture. Fall back to the slide's title, never to the image
    // PROMPT: a prompt describes what we asked the generator for, in English,
    // not what the reader needs to know.
    const alt = stripMarkers(s.alt) || stripMarkers(s.title) || stripMarkers(s.label) || `Slide ${i + 1}`;
    // The rounded frame the CSS draws on every image card (border-radius +
    // --dk-border outline). Drawn as an outline OVER the placed image, because
    // pptxgenjs cannot mask an image to a rounded rect.
    const frame = (x: number, y: number, w: number, h: number) =>
      sl.addShape("roundRect", { x, y, w, h, fill: { type: "none" }, line: { color: th.border, width: 0.75 }, rectRadius: 0.12 } as never);

    if (hero && img) {
      sl.addImage(coverImg(img, 0, 0, W, H, alt) as never);
      // Readability scrim over the photo.
      sl.addShape("rect", { x: 0, y: 0, w: W, h: H, fill: { color: "000000", transparency: 45 } });
    }

    const heroInk = hero ? "FFFFFF" : th.ink;
    const heroMuted = hero ? "E6E6E6" : th.muted;
    // --dk-on-accent (presentation.css:1648-1649): an oklch lightness clamped by
    // `0.545 - l + c * 0.23`, i.e. white ink on a dark accent and black on a light
    // one. th.accentInk is the wrong token for a glyph sitting ON the accent — it
    // is the readable accent-as-TEXT floor, for glyphs BESIDE it. Hoisted to slide
    // scope because the label chip below needs the same decision the boxes branch
    // was making privately.
    const onAccent = (() => { const a = toOklch(th.accent); return 0.545 - a.l + a.c * 0.23 > 0 ? "FFFFFF" : "000000"; })();
    // ── .dk-h::after — the content-heading keyline ────────────────────────────
    // presentation.css:2524-2530 draws a 7cqw × 0.4cqw accent bar under EVERY
    // content heading, excluded on title/section/closing and any hero photo by its
    // own :not() chain. Nothing in this file emitted a shape of those dimensions,
    // so ~70 of the 84 shipped slides lost the deck's most repeated brand mark —
    // the one rule that separates heading from body.
    // It is placed in the gap the export leaves between the heading BOX and the
    // first content row, not under the heading's last baseline: a PPTX text box
    // anchors its text CENTRED (pptxgen.cjs.js:2643), so the baseline moves with
    // the title's line count while the box does not. Where a layout leaves no gap
    // (the stat grid's cards start ABOVE their own title box) the keyline is
    // skipped rather than drawn over the content — the clamp decides, so no branch
    // needs a special case.
    // `cw` is the container the 7cqw resolves against: the slide for a full-width
    // heading, the card/column measure for the three nested size containers.
    const KEY_H = Math.round(0.4 * CQW_IN * 1000) / 1000;
    const keyline = (boxX: number, boxW: number, boxBottom: number, contentTop: number, cw = 100) => {
      const kw = Math.round(7 * (cw / 100) * CQW_IN * 1000) / 1000;
      const y = Math.min(boxBottom + 0.02, contentTop - KEY_H - 0.02);
      if (y + KEY_H > contentTop || y < boxBottom - 0.05) return;
      // A SHAPE, so it sits at the GLYPH edge (box + lIns) like every other rule
      // in this file, and is mirrored by hand — PPTX coordinates never auto-mirror.
      sl.addShape("roundRect", { x: rtl ? boxX + boxW - TXT_INS - kw : boxX + TXT_INS, y, w: kw, h: KEY_H, rectRadius: KEY_H / 2, fill: { color: th.accent } } as never);
    };

    // Kicker / label tag above the title (mirrors the on-screen dk-label). Shown
    // wherever SlideView shows it: showLabel is `L !== "title" && L !== "quote"
    // && L !== "closing"` (PresentationStudio.tsx:1993), so SECTION paints the
    // pill too — and the generator prompt hands section a label field and tells
    // the model to fill it. Excluding it here dropped the accent tag that names
    // the chapter from every divider in the downloaded file.
    // image-focus is excluded because its label is not a top-corner kicker at
    // all: it sits INSIDE the vertically-centred text column (SlideView renders
    // {labelChip} within .dk-imgfocus-text), so that branch places its own.
    if (s.label && !["title", "quote", "closing", "image-focus"].includes(s.layout || "")) {
      // .dk-label is caption-role type (--dk-fs-caption, 1.65cqw) — the eyebrow of
      // the same ramp as everything below, not a private 11pt. The 0.3in box is
      // unchanged: a 15.8pt line is 0.26in, so it still clears the title.
      // It is also a CHIP, not bare text (presentation.css:2034-2068): an accent
      // fill carrying --dk-on-accent ink. Exported as text alone it inverted the
      // figure/ground — light accent glyphs on the deck's own dark base — and lost
      // the pill outright, on the FIRST element of 60+ slides across the corpus.
      // A hero photo keeps the pill too (:2087 only adds a shadow over the image).
      // Solid accent stands in for the CSS's 135° gradient; a DrawingML fill
      // carries one colour, and an approximated chip beats an absent one.
      const lblTxt = stripMarkers(s.label).toUpperCase();
      const lblFs = pt(1.65);
      // The pill's own inline padding is 2cqw a side, and margin-inline-start
      // cancels the leading one so the TEXT lands on the safe margin and only the
      // fill hangs inboard — which is why the shape starts 2cqw BEFORE PAD_X while
      // the text box below is unmoved. Advance is fitBox's 0.5em average nudged to
      // 0.64 for uppercase plus the 0.05em tracking the CSS sets — biased WIDE on
      // purpose, since a pill that runs slightly past its last letter reads as a
      // chip and one that stops short of it reads as a clipping bug. Capped at the
      // content measure so a pathological label cannot run off the slide.
      const lblAdv = Math.round((lblTxt.length * lblFs * 0.64 / 72) * 1000) / 1000;
      const lblW = Math.min(TEXT_W, Math.round((lblAdv + 4 * CQW_IN) * 1000) / 1000);
      const lblH = Math.round((lblFs * 1.25 / 72 + 2 * 0.85 * CQW_IN) * 1000) / 1000;
      const lblX = rtl ? W - (PAD_X - 2 * CQW_IN) - lblW : PAD_X - 2 * CQW_IN;
      // The text box is 0.3in tall and centre-anchored, so the pill is centred on
      // the same 0.37in line rather than on its own box top.
      sl.addShape("roundRect", { x: lblX, y: 0.37 - lblH / 2, w: lblW, h: lblH, rectRadius: lblH / 2, fill: { color: th.accent } } as never);
      sl.addText(lblTxt, { ...baseText, color: onAccent, x: xStart(TEXT_X, 6), y: 0.22, w: 6, h: 0.3, fontSize: lblFs, bold: true, align: alignStart });
    }

    // Everything from here to `contentEnd` is the slide's own composition — the
    // block contentAlign moves.
    const contentStart = draws.length;

    if (s.layout === "title") {
      // Cover type: --dk-fs-display (8cqw) over --dk-fs-sub (2.9cqw), the CSS's
      // own 2.76:1 cover ratio. 44/18 gave 2.44:1 at half the absolute size.
      //
      // COMPOSITION: the cover is bottom-anchored on screen (justify-content:
      // flex-end + .dk-fit padding-bottom: 9cqw), so the stack ENDS 1.2in above
      // the frame bottom — the rule's bottom edge lands at 6.30in. The export
      // used to run title 2.3→4.0, subtitle 4.1, rule 5.45: a mid-slide,
      // top-weighted block roughly 0.8in high of where the user approved it.
      // The subtitle and the rule are placed by their CENTRES, because a PPTX
      // text box anchors its text vertically centred by default (pptxgen.cjs.js
      // :2643) — the numbers below put those centres on the screen's own:
      //   rule bottom  = H - 9cqw            = 6.30in (rule is 0.6cqw = 0.08 tall)
      //   subtitle     = rule - --dk-sp-2    (2.6cqw = 0.347in) above that
      // The TITLE cannot be centred the same way, because it is the one box here
      // whose line count varies. A fixed 2.0in box holds one 76.8pt display line
      // (1.30in) and not two (2.60in), so fitFs stepped a ~40-character cover
      // down to ~56pt against the CSS's 76.8 — while 1.5in of empty slide sat
      // above it. On screen the cover stack is bottom-anchored (justify-content:
      // flex-end + .dk-fit padding-bottom: 9cqw) and grows UPWARD, so the box
      // runs from the slide's own top block padding (9cqw, the same token the
      // bottom spends) down to the unchanged 5.0in bottom edge, and valign:
      // "bottom" is what holds that edge for one line, two or three. Only then
      // does fitFs step in, and it still only ever walks DOWN.
      const coverTop = Math.round(9 * CQW_IN * 1000) / 1000;   // 1.2in — --dk-fit block padding
      const coverH = Math.round((5.0 - coverTop) * 1000) / 1000;
      // .dk-title leads at --dk-lh-tight, not at Calibri's own 1.22 — an unstated
      // lineSpacingMultiple was 11% LOOSE on a wrapped LTR cover and 10% tight on
      // an Arabic one, which raises it to 1.28 (presentation.css:2398).
      sl.addText(rt(s.title), { ...baseText, color: heroInk, x: xStart(TEXT_X, TEXT_W), y: coverTop, w: TEXT_W, h: coverH, fontSize: fitFs(pt(8), TEXT_W, coverH, [s.title], lhTitle), lineSpacingMultiple: lsm(lhTitle), bold: true, align: alignStart, valign: "bottom" } as never);
      // .dk-slide[data-layout="title"] .dk-subtitle is capped at 56ch, which
      // resolves under the generic min(82%, 58ch) → 82% of the 86cqw content
      // measure = 9.4in of glyphs.
      // The cover subtitle was the one --dk-fs-sub box in the file with no
      // lineSpacingMultiple, so PowerPoint led it at the FACE's own single-line
      // height (1.22em Calibri = 33.9pt) against the screen's --dk-fs-sub ×
      // --dk-lh-body = 41.8pt: a two-line cover subtitle printed 0.11in tighter
      // than the slide it was exported from, on the most-viewed slide in the deck.
      // lhBody has to reach fitFs too, or the fitter budgets the wrong pitch and
      // the box overflows the very leading it just asked for.
      if (s.subtitle) sl.addText(rt(s.subtitle), { ...baseText, color: heroMuted, x: xStart(TEXT_X, 9.6), y: 5.05, w: 9.6, h: 1.05, fontSize: fitFs(pt(2.9), 9.6, 1.05, [s.subtitle], lhBody), lineSpacingMultiple: lsm(lhBody), align: alignStart } as never);
      // The cover rule is 12cqw × 0.6cqw (presentation.css:2354, :2290) — it was
      // 1.2 × 0.09, a quarter short — and it is a SHAPE, so it sits at PAD_X to
      // line up with the glyph edge of the title box above it (which starts at
      // PAD_X - lIns). It used to hang 0.05in the wrong side of the headline.
      sl.addShape("rect", { x: xStart(PAD_X, 12 * CQW_IN), y: H - 9 * CQW_IN - 0.6 * CQW_IN, w: 12 * CQW_IN, h: 0.6 * CQW_IN, fill: { color: th.accent } });
    } else if (s.layout === "section") {
      // Section is bottom-anchored too (justify-content: flex-end + .dk-fit
      // padding-bottom: --dk-sp-4 = 6.4cqw = 0.853in), so its stack ends 0.85in
      // above the frame bottom. The export ran 1.1 → 5.55 on a 7.5in slide: a
      // TOP-anchored composition, the opposite of the screen's, on the layout
      // whose whole value is its composition.
      // The ghost numeral is .dk-section-n: 15cqw (= 144pt), not the 80 that was
      // the last hand-picked size left in the file — 0.556× the studio, which
      // dropped it from 2.34× the title to 1.30× and made the divider read as an
      // ordinary title slide with a stray number. Its line-height is 0.84, well
      // under the font's own 1.22, so it needs an explicit lineSpacing (in
      // points) or PowerPoint leads it 45% looser than the screen and the figure
      // collides with the title. Treatment mirrors the CSS's stroked figure
      // (-webkit-text-stroke: .3cqw accent@50%): an outline plus a very faint
      // fill — faint rather than none so the numeral can never vanish outright
      // in a renderer that drops <a:ln> on a run.
      sl.addText(String(sectionN).padStart(2, "0"), { ...baseText, color: th.accent, transparency: 88, outline: { color: mixHex(th.accent, th.base, 50), size: pt(0.3) }, x: xStart(TEXT_X, 3), y: 2.32, w: 3, h: 1.8, fontSize: pt(15), lineSpacing: Math.round(pt(15) * 0.84), bold: true, align: alignStart });
      // Section divider type: the CSS gives this title its own 6.4cqw (below the
      // cover's 8cqw, above a content heading's 4.2cqw). Same .dk-title leading
      // as the cover.
      const secFs = fitFs(pt(6.4), TEXT_W, 1.3, [s.title], lhTitle);
      sl.addText(rt(s.title), { ...baseText, color: heroInk, x: xStart(TEXT_X, TEXT_W), y: 4.22, w: TEXT_W, h: 1.3, fontSize: secFs, lineSpacingMultiple: lsm(lhTitle), bold: true, align: alignStart });
      // ── The rule that TERMINATES the title ───────────────────────────────────
      // presentation.css:2479 gives the section title `padding-bottom:
      // var(--dk-sp-2); border-bottom: 0.11cqw solid color-mix(ink 30%,
      // transparent)`, and the rhythm note at :2455-2462 says what dropping it
      // costs: without the rule the divider is three evenly spaced objects, which
      // "read as a LIST, not as a chapter opener". Its weight was re-tuned in that
      // same commit specifically so it "survives the 1280px PDF raster", so it is
      // not decoration this export may round away.
      // Placed off the GLYPH bottom, not the box edge: a PPTX text box anchors its
      // text centred (pptxgen.cjs.js:2643), so the box bottom moves with nothing
      // while the baseline moves with the line count — the same measurement the
      // keyline helper refuses to guess at, done here because this branch already
      // knows the size and the string.
      const secPerLine = Math.max(6, Math.floor(((TEXT_W - 2 * TXT_INS) * 72) / (secFs * 0.5)));
      const secRows = Math.max(1, Math.ceil(stripMarkers(s.title).length / secPerLine));
      const secTextH = Math.min(1.3, (secRows * secFs * lhTitle) / 72);
      const SEC_RULE_H = Math.round(0.11 * CQW_IN * 1000) / 1000;
      const secRuleY = Math.min(4.22 + (1.3 + secTextH) / 2 + SP_2, 5.91 - SEC_RULE_H - 0.02);
      if (s.title) sl.addShape("rect", {
        x: xStart(PAD_X, W - 2 * PAD_X), y: secRuleY, w: W - 2 * PAD_X, h: SEC_RULE_H,
        // ink at 30% — flattened over the base like every other mixed token here,
        // except over a hero photo, where there is no base to flatten against and
        // the alpha has to stay real.
        fill: hero ? { color: heroInk, transparency: 70 } : { color: mixHex(th.ink, th.base, 30) },
      });
      // The section subtitle was the last --dk-fs-sub box in the file with no
      // lineSpacingMultiple — the identical defect the cover subtitle's own
      // comment one branch above describes and fixes.
      if (s.subtitle) sl.addText(rt(s.subtitle), { ...baseText, color: heroMuted, x: xStart(TEXT_X, 9.6), y: 5.91, w: 9.6, h: 0.9, fontSize: fitFs(pt(2.9), 9.6, 0.9, [s.subtitle], lhBody), lineSpacingMultiple: lsm(lhBody), align: alignStart });
    } else if (s.layout === "quote") {
      // .dk-quote is 4.6cqw and .dk-attr is plain body copy (--dk-fs-body) — the
      // attribution supports the quote at exactly half its size, 2:1.
      // The screen LEFT-HANGS this stack (no text-align on .dk-quote, so start)
      // and gives the attribution --dk-sp-3 (4cqw = 0.533in) of air. The export
      // centred both and pinned the attribution to a fixed y, so a short quote
      // and its attribution divorced by well over an inch. Anchor the quote box
      // to its BOTTOM and the attribution to its TOP and the gap holds at ~0.55in
      // whatever the quote's length. .dk-quote is capped at 24ch (min(92%, 38ch)
      // on an Arabic deck): at 4.6cqw that is ~8.6in of glyphs, not the full
      // measure, and the cap is what gives a pull quote its shape.
      const qw = rtl ? TEXT_W : 8.8;
      // The quotation is emitted VERBATIM. It used to be wrapped in typographic
      // “ ” that the renderer never draws — PresentationStudio.tsx:2659 renders a
      // bare <Editable className="dk-quote"> — so the export was adding
      // characters the author never typed, doubling them up whenever the model
      // had already written its own. That injection was standing in for the two
      // marks this branch declined to draw; both are drawn below instead.
      // Leading is --dk-lh-snug, and 1.6 on an Arabic deck (presentation.css:2897
      // — Plex Arabic's diacritic stacks at display size). The private 1.38 was
      // 10% loose in LTR and 14% tight in RTL, and the stylesheet's own comment
      // at :2881-2888 records deleting it as "the one role that invented a fourth
      // value" on a three-step leading ramp.
      const qLh = rtl ? 1.6 : 1.25;
      const qFs = fitFs(pt(4.6), qw, 2.6, [s.quote], qLh);
      // Guarded now that the box no longer carries punctuation of its own: with
      // the injected “ ” gone an empty quote is an empty run array, and an empty
      // box is not a thing to ship.
      if (s.quote) sl.addText(rt(s.quote), { ...baseText, color: heroInk, x: xStart(TEXT_X, qw), y: 2.0, w: qw, h: 2.6, fontSize: qFs, lineSpacingMultiple: lsm(qLh), bold: true, align: alignStart, valign: "bottom" } as never);
      // ── The two marks the screen draws above the quotation ───────────────────
      // .dk-quote-mark (presentation.css:3035) is an 11cqw “ at 16% accent on a
      // 0.5 line-height, with a -1.5cqw bottom margin; .dk-quote
      // ::before (:2896) is the minor accent rule — 7cqw × 0.4cqw, the same glyph
      // as .dk-h::after — with 2.4cqw of air under it. Both were missing, which is
      // the same class of loss the keyline helper was written to end.
      // The quote box is BOTTOM-anchored, so the stack above it hangs off the
      // quotation's measured glyph top rather than off the box edge.
      const qPerLine = Math.max(6, Math.floor(((qw - 2 * TXT_INS) * 72) / (qFs * 0.5)));
      const qRows = Math.max(1, Math.ceil(stripMarkers(s.quote).length / qPerLine));
      const qTextTop = 4.6 - Math.min(2.6, (qRows * qFs * qLh) / 72);
      const qRuleH = Math.round(0.4 * CQW_IN * 1000) / 1000;
      const qRuleW = Math.round(7 * CQW_IN * 1000) / 1000;
      const qRuleY = qTextTop - 2.4 * CQW_IN - qRuleH;
      const qMarkH = Math.round(11 * 0.5 * CQW_IN * 1000) / 1000;   // 11cqw at line-height 0.5
      if (s.quote) {
        sl.addShape("roundRect", { x: rtl ? W - PAD_X - qRuleW : PAD_X, y: qRuleY, w: qRuleW, h: qRuleH, rectRadius: qRuleH / 2, fill: { color: th.accent } } as never);
        // The -1.5cqw margin pulls the rule UP into the mark's box, so the mark's
        // own bottom sits that far below the rule's top.
        // No fontFace override. This used to pin Georgia — the exact face the
        // stylesheet was moved OFF, and it says why directly above the rule
        // (presentation.css:3030-3034): Georgia is an OS face, on the largest
        // glyph in the layout, and .dk-quote-mark now pins `var(--dk-display,
        // var(--sans)))`. Inheriting baseText.fontFace puts the mark in the
        // deck's OWN family — which is the serifTheme decision this file already
        // makes at :811 — instead of a system serif nothing else on the slide is
        // set in. And the GLYPH follows the script: the renderer picks the
        // CLOSING curly quote for RTL (PresentationStudio.tsx:2836) so the mark
        // still opens the reading direction it sits in, and presentation.css:4249
        // does the same for the boxes variant's ::before. This was the third site
        // that needs the flip and the only one without it — a 105.6pt U+201C
        // correctly placed on the right edge of an Arabic slide, shaped to open a
        // left-to-right line.
        sl.addText(rtl ? "”" : "“", { ...baseText, color: th.accent, transparency: 84, x: xStart(TEXT_X, qw), y: qRuleY + 1.5 * CQW_IN - qMarkH, w: qw, h: qMarkH, fontSize: pt(11), lineSpacingMultiple: lsm(1), align: alignStart, valign: "middle" } as never);
      }
      if (s.attribution) sl.addText(rt(s.attribution), { ...baseText, color: heroMuted, x: xStart(TEXT_X, qw), y: 5.08, w: qw, h: 0.6, fontSize: fitFs(pt(2.3), qw, 0.6, [s.attribution]), align: alignStart, valign: "top" } as never);
    } else if (s.layout === "stat") {
      if (s.title) sl.addText(rt(s.title), { ...baseText, x: xStart(TEXT_X, TEXT_W), y: 0.7, w: TEXT_W, h: 1.3, fontSize: headFs(s.title, TEXT_W, 1.3), ...headLsm, bold: true, align: alignStart });
      const stats = (s.stats || []).slice(0, 4);
      const n = Math.max(1, stats.length);
      // Track count mirrors .dk-stats[data-n]: 1 / 2 / 3 across, and n=4 is a
      // 2×2 BLOCK, not four across (presentation.css:2933-2935 — "Cap visible columns
      // at 3: n4 becomes a 2×2 block so circle rings have room"). The export laid
      // all four in one row, which is a different composition from the one the
      // user picked and previewed.
      const sCols = n === 4 ? 2 : n;
      const sRows = Math.ceil(n / sCols);
      // Spend the deck's ONE inter-column trough here like every other grid in
      // this file does. It used to divide the content measure evenly and leave the
      // cards' own 0.15in inset as the only gap, so four metric cards sat 0.151in
      // apart against the --dk-gutter (0.453in) the screen puts between them — a
      // 68% collapse on the deck's data slide, with the constant already declared
      // one screen away and unused. colW is now the CARD's own width, so the card
      // is drawn at x and only its CONTENT keeps the 0.15in inset (tx below).
      const colW = (W - 2 * PAD_X - (sCols - 1) * GUTTER) / sCols;
      const rowTop = 2.05, rowH = Math.min(3.15, (H - rowTop - 0.75) / sRows);
      // The card's own top edge is 0.15in ABOVE rowTop, i.e. above this layout's
      // title box, so the keyline's clamp skips a carded stat grid and draws only
      // on the variants that opt the card out.
      if (s.title) keyline(xStart(TEXT_X, TEXT_W), TEXT_W, 2.0, s.variant ? rowTop + 0.05 : rowTop - 0.15);
      // ── Number variants (presentation.css:2963-3122) ─────────────────────────
      // slide.variant was read for ONE thing here — opting the card chrome out —
      // so all seven Numbers treatments exported as the same bare figure/label
      // pair: picking "Circle stats" or "Star ratings" changed the slide on
      // screen and changed nothing at all in the file the customer opens. Each
      // one is plain addShape/addText geometry, so the export stays natively
      // editable; none of this is flattened to a picture.
      // circle-mid is the single treatment with no OOXML expression: its ring is
      // 1.6cqw on the block edges against 0.8cqw on the inline ones, and a
      // DrawingML ellipse carries ONE line weight. It draws its siblings' even
      // 0.8cqw ring rather than a wrong-shaped approximation of the variance.
      const sv = s.variant || "";
      const circleV = sv.startsWith("circle");
      const starV = sv === "star", barV = sv === "bar";
      const dotV = sv === "dot-grid" || sv === "dot-line";
      // The ring diameter and the figure inside it are BUDGETED to the column
      // count so a 3-up row (and circle-ext's 0.7cqw outer ring) stays inside its
      // own cell: min(22cqw, 90%) at n1/n2, min(18cqw, 88%) at n3, min(17cqw,
      // 86%) at n4, with the value at 5.5 / 4.6 / 4.4cqw to match. The third term
      // is the export's own: the CSS ring is budgeted against a cell whose height
      // the grid gives it, and here the row is a fixed 2.35-3.15in — so a 22cqw
      // ring at n=1 would leave 0.2in for the label under it. 0.95in is the
      // label's floor (one 22pt line plus the pair's gap).
      const ringD = circleV
        ? Math.min((n === 3 ? 18 : n >= 4 ? 17 : 22) * CQW_IN, (colW - 0.3) * (n === 3 ? 0.88 : n >= 4 ? 0.86 : 0.90), rowH - 0.95)
        : 0;
      // .dk-stat-deco is bottom-anchored (margin-block-start: auto) precisely so
      // a row of decorations lands on ONE line whatever the labels above them do.
      const decoH = (barV ? 1.2 : sv === "dot-grid" ? 4 : 2.4) * CQW_IN;
      const decoBand = barV || dotV ? decoH + 0.6 * CQW_IN : 0;
      // star's row sits at order 0 — ABOVE the figure — and buys the step down
      // the value takes at n1/n2 (12cqw / 8cqw against the ramp's 17 / 10).
      const starH = starV ? Math.round(3.4 * 1.25 * CQW_IN * 1000) / 1000 : 0;
      stats.forEach((st, ci) => {
        const col = ci % sCols, row = Math.floor(ci / sCols);
        // Columns read from the VISUAL RIGHT on an Arabic deck, as the on-screen
        // grid does under dir=rtl. PPTX coordinates are absolute/left-origin with
        // no auto-mirror, so mirror the column index by hand — the same shape the
        // icons grid already uses. Now that the trough is a real --dk-gutter the
        // column is symmetric in both directions, so the old +0.3 RTL nudge (which
        // existed only to move the improvised 0.15in trough to the trailing side)
        // is gone with it.
        const x = rtl ? W - PAD_X - colW - col * (colW + GUTTER) : PAD_X + col * (colW + GUTTER);
        const y = rowTop + row * rowH;
        // .dk-stat is a real metric CARD — --dk-surface fill, --dk-border
        // hairline and a 0.4cqw ACCENT keyline along its top edge — and the
        // export drew none of it, so a stat slide arrived as bare text pairs on a
        // flat background. The number VARIANTS opt out of the card on screen
        // (`.dk-stats[data-variant] .dk-stat { padding:0; border:0; background:
        // none }`) because they carry their own decoration, so honour that too.
        if (!s.variant) {
          sl.addShape("roundRect", { x, y: y - 0.15, w: colW, h: rowH - 0.35, fill: { color: th.surface }, line: { color: th.border, width: 0.75 }, rectRadius: 0.16 } as never);
          sl.addShape("rect", { x, y: y - 0.15, w: colW, h: 0.4 * CQW_IN, fill: { color: th.accent } });
        }
        // The stat VALUE carries markers too — it used to be the one field that
        // reached the .pptx unstripped, printing a literal `**42%**` at 54pt.
        // The figure is the loudest type in the deck and the export was pricing
        // it like body copy: .dk-stat-v is 17cqw at n=1, 10cqw at n=2 and 7.5cqw
        // from n=3/n=4 (both 2-up or 3-up blocks), against a flat 54/40 here.
        // A figure is one nowrap line on screen at line-height 1, so it gets an
        // explicit lineSpacingMultiple — without one PowerPoint leads it at the
        // font's 1.22 and fitFs has to shrink a figure that would have fitted.
        // star trades figure size for the rating row above it (12cqw at n=1,
        // 8cqw at n=2; n3/n4 inherit the ramp's 7.5 untouched).
        const statFs = starV ? pt(n === 1 ? 12 : n === 2 ? 8 : 7.5) : pt(n === 1 ? 17 : n === 2 ? 10 : 7.5);
        // The card's own inner padding: x is the CARD edge, tx the content edge.
        const cw = colW - 0.3, tx = x + 0.15;
        // `.dk-stats[data-variant^="circle"] .dk-stat` centres its whole column.
        const alignStat: "left" | "right" | "center" = circleV ? "center" : alignStart;
        // U+FE0E after each star forces TEXT presentation, exactly as the CSS
        // content string does — unqualified, Windows and Android resolve the
        // glyph through a COLOUR emoji font that ignores the accent colour.
        if (starV) sl.addText("★︎★︎★︎★︎☆︎", { ...baseText, color: th.accent, x: tx, y: y + 0.05, w: cw, h: starH, fontSize: pt(3.4), charSpacing: Math.round(0.4 * CQW_PT * 10) / 10, align: alignStat, valign: "middle" } as never);
        const vy = y + 0.05 + starH;
        const vH = circleV ? ringD : Math.min(statFs * 1.15 / 72, Math.max(0.3, rowH - 1.05 - starH - decoBand));
        const lH = Math.max(0.25, rowH - 0.6 - starH - vH - decoBand);
        if (circleV) {
          // The value sits INSIDE an accent ring, 1cqw of padding a side.
          const rx = tx + (cw - ringD) / 2;
          // circle-ext's `box-shadow: 0 0 0 0.7cqw` is a solid band immediately
          // OUTSIDE the border box, so the extra ellipse is one band-width larger
          // and carries that band as its own stroke.
          if (sv === "circle-ext") sl.addShape("ellipse", { x: rx - 0.35 * CQW_IN, y: vy - 0.35 * CQW_IN, w: ringD + 0.7 * CQW_IN, h: ringD + 0.7 * CQW_IN, fill: { type: "none" }, line: { color: mixHex(th.accent, th.base, 30), width: Math.round(0.7 * CQW_IN * 72 * 10) / 10 } } as never);
          sl.addShape("ellipse", { x: rx, y: vy, w: ringD, h: ringD, fill: { type: "none" }, line: { color: th.accent, width: Math.round(0.8 * CQW_IN * 72 * 10) / 10 } } as never);
          sl.addText(rt(st.value), { ...baseText, color: th.accent, x: rx + 1 * CQW_IN, y: vy, w: ringD - 2 * CQW_IN, h: ringD, fontSize: fitFs(pt(n === 3 ? 4.6 : n >= 4 ? 4.4 : 5.5), ringD - 2 * CQW_IN, ringD, [st.value], 1.05), lineSpacingMultiple: lsm(1.05), bold: true, align: "center", valign: "middle" } as never);
        } else {
          sl.addText(rt(st.value), { ...baseText, color: th.accent, x: tx, y: vy, w: cw, h: vH, fontSize: fitFs(statFs, cw, vH, [st.value], 1.0), lineSpacingMultiple: lsm(1), bold: true, align: alignStat } as never);
        }
        // .dk-stat-l is --dk-ink-2, not --dk-muted: the label sits on the card's
        // own surface and must clear 4.5:1 there.
        sl.addText(rt(st.label), { ...baseText, color: th.ink2, x: tx, y: vy + vH, w: cw, h: lH, fontSize: fitFs(pt(2.3), cw, lH, [st.label], 1.25), lineSpacingMultiple: lsm(1.25), align: alignStat } as never);
        if (barV || dotV) {
          // Both decorations hang off the FOOT of the row (the auto margin), on
          // the cell's reading edge — mirrored by hand, as everything else here.
          const dw = barV ? cw * 0.78 : 14 * CQW_IN;
          const dx = rtl ? tx + cw - dw : tx;
          const dy = y + rowH - 0.6 - decoH;
          if (barV) {
            // Fill LENGTH is the figure, mirroring .dk-stats[data-variant="bar"]
            // .dk-stat-deco::after { width: calc(var(--pct, 68) * 1%) }. Same rule
            // as the screen: only a value that reads as a real percentage in 0-100
            // drives it; anything else keeps the 0.68 constant. Parsed here rather
            // than threaded through, because the exporter only receives the slide —
            // via statPct above, so an Arabic stat and a "value (+N%)" aside parse
            // the same way the on-screen bar does.
            const statP = statPct(st.value || "");
            const barFrac = statP !== null ? statP / 100 : 0.68;
            sl.addShape("roundRect", { x: dx, y: dy, w: dw, h: decoH, fill: { color: mixHex(th.accent, th.base, 22) }, rectRadius: 1 * CQW_IN } as never);
            sl.addShape("roundRect", { x: rtl ? dx + dw - dw * barFrac : dx, y: dy, w: dw * barFrac, h: decoH, fill: { color: th.accent }, rectRadius: 1 * CQW_IN } as never);
          } else {
            // radial-gradient(currentColor 28%, transparent 32%) on a 2.4cqw tile
            // is a 1.344cqw dot per tile; the band is 14cqw wide, so 5 fit across.
            // dot-grid's 4cqw height paints a second (part-)row, dot-line's 2.4cqw
            // exactly one — which is the only thing separating the two variants.
            const tile = 2.4 * CQW_IN, dotD = Math.round(1.344 * CQW_IN * 1000) / 1000;
            const dRows = sv === "dot-grid" ? 2 : 1;
            for (let dr = 0; dr < dRows; dr++) for (let dc = 0; dc < 5; dc++) {
              sl.addShape("ellipse", { x: dx + dc * tile + (tile - dotD) / 2, y: dy + dr * tile + (tile - dotD) / 2, w: dotD, h: dotD, fill: { color: th.accent } } as never);
            }
          }
        }
      });
    } else if (s.layout === "callout") {
      if (img) {
        // Side-split composite card (matches the on-screen dk-card / dk-card-img):
        // a rounded image fills one column, the callout box the other. Image side
        // follows slide.imageSide (default right), like the studio's `side`.
        // Rebalanced to the deck-wide 1.42/1 split (text dominant ~58%) with a
        // 16:9 LANDSCAPE image instead of the old near-portrait 5.4×5.6 block.
        // 16:9 — NOT 3:2 — because .dk-card-img declares aspect-ratio: 16 / 9 to
        // match the 1280x720 the generator returns. A 3:2 box here made every
        // exported picture 18.5% taller than the slide and cover-cropped a
        // DIFFERENT region of the same photo.
        const cIw = 4.8, cIh = cIw * 9 / 16, cIy = (H - cIh) / 2;
        const imgRight = s.imageSide !== "left";
        // PAD_X, not a literal 0.7: this was the only element on the slide that
        // did not sit on the margin every other block respects, stepping 0.233in
        // outside it directly under its own heading.
        const cIx = imgRight ? W - cIw - PAD_X : PAD_X;
        const colX = imgRight ? 0.8 : cIw + 1.5;
        const colW = W - cIw - 2.3;
        sl.addImage(coverImg(img, cIx, cIy, cIw, cIh, alt) as never);
        frame(cIx, cIy, cIw, cIh);
        // A heading INSIDE the card column is the one .dk-h the CSS re-declares:
        // 6cqw OF THAT COLUMN. The "~58%" this used to resolve it against is the
        // column's share of the GRID, not of the slide — the exact substitution
        // presentation.css:2174-2181 calls out by name ("the grid itself is only
        // 86cqw … so the column is 930.65px at a 1920 stage = 48.5%"), so the
        // heading exported 17% over the studio's. CARD_TEXT_CQW is that measure.
        if (s.title) sl.addText(rt(s.title), { ...baseText, x: colX, y: 0.8, w: colW, h: 1.0, fontSize: fitFs(pt(6 * CARD_TEXT_CQW / 100), colW, 1.0, [s.title], lhSnug), ...headLsm, bold: true, align: alignStart });
        // The keyline resolves against the CARD's own measure, like the heading.
        if (s.title) keyline(colX, colW, 1.8, 2.2, CARD_TEXT_CQW);
        // Accent-FILLED box → raw accent fill stays; only the emoji glyph, which is
        // accent-as-TEXT, switches to the accent-ink floor for contrast.
        // Same chrome as the no-image arm below, because `.dk-card-text
        // .dk-callout` (presentation.css:3632) overrides only flex-direction,
        // align, justify, gap and padding — the fill, the zeroed border, the
        // accent keyline and the asymmetric radii all carry into the composite.
        // This arm was still on the pre-fix numbers its own twin corrected
        // twenty lines down: accent-14% instead of 12%, a 1pt accent outline the
        // stylesheet explicitly zeroes, no keyline at all, and a uniform 1.5cqw
        // radius. Putting an image on a callout slide changed the card's
        // identity — it lost the accent edge that IS the callout.
        // Both resolve against the COLUMN, not the slide: `.dk-callout` sits
        // inside .dk-card-text (container-type: inline-size, presentation.css
        // :2333-2338), so its 2cqw radius and 0.6cqw accent keyline are 0.97cqw
        // and 0.29cqw OF THE SLIDE. Left bare they exported at 2.06x — a 0.080in
        // keyline against the screen's 0.039in — while the padding, gap and chip
        // on the next lines all took the CARD_TEXT_CQW conversion. Two constants
        // that missed the same correction.
        const cCoR = 2 * CARD_TEXT_CQW / 100 * CQW_IN, cKey = Math.round(0.6 * CARD_TEXT_CQW / 100 * CQW_IN * 1000) / 1000;
        sl.addShape("roundRect", { x: colX, y: 2.2, w: colW, h: 3.3, fill: { color: th.accent, transparency: 88 }, rectRadius: cCoR } as never);
        // roundRect carries ONE radius, so the rounded inline-END corners are
        // drawn on all four and the keyline squares off the leading edge again —
        // the same construction the no-image arm uses.
        sl.addShape("rect", { x: rtl ? colX + colW - cKey : colX, y: 2.2, w: cKey, h: 3.3, fill: { color: th.accent } });
        // .dk-callout-emoji is a CHIP on the card's inline-START edge, not a
        // centred glyph: the no-image branch below already draws it and this one
        // shipped a bare 44pt emoji in a full-width centred box, putting the glyph
        // 2.87in (207pt) from where the screen renders it.
        // The glyph is 5.5cqw OF THE COLUMN inside this composite, not the base
        // rule's slide-level 9cqw: presentation.css:3466 overrides it inside
        // .dk-card-text, which is the size container this very file measures as
        // CARD_TEXT_CQW (48.47%). Keeping the 9 and clamping the result at an
        // arbitrary 1.2in — which is exactly what the constant's own note at
        // :282-289 warns about — shipped a 1.2in tile carrying a 66pt emoji where
        // the slide draws a 0.54in tile with a 26pt one: 2.24× the width, 5× the
        // area, under a heading the line above resolves correctly. The chip's own
        // 1.4cqw padding and 1.4cqw radius resolve against the same column.
        const cGlyph = 5.5 * CARD_TEXT_CQW / 100;
        const cPad = 1.4 * CARD_TEXT_CQW / 100;
        const cChip = Math.round((cGlyph + 2 * cPad) * CQW_IN * 1000) / 1000;
        // The card's own box model, all three values resolved against the column
        // like everything else on this card: `flex-direction: column;
        // justify-content: flex-start; gap: 1.6cqw; padding: 3.6cqw 4cqw`
        // (presentation.css:3632). The chip and the body are a STACK 0.103in
        // apart, not two boxes at hand-typed y values 0.664in apart with the body
        // then re-centred in a 1.5in box — which put its text at y 4.45 where the
        // screen puts it at 3.07, an inch and a half down a 3.3in card.
        const cCoPadX = Math.round(4 * CARD_TEXT_CQW / 100 * CQW_IN * 1000) / 1000;
        const cCoPadY = Math.round(3.6 * CARD_TEXT_CQW / 100 * CQW_IN * 1000) / 1000;
        const cCoGap = Math.round(1.6 * CARD_TEXT_CQW / 100 * CQW_IN * 1000) / 1000;
        const cChipX = rtl ? colX + colW - cCoPadX - cChip : colX + cCoPadX;
        const cChipY = 2.2 + cCoPadY;
        sl.addShape("roundRect", { x: cChipX, y: cChipY, w: cChip, h: cChip, fill: { color: mixHex(th.accent, th.base, 14) }, rectRadius: cPad * CQW_IN } as never);
        sl.addText(s.emoji || "💡", { ...baseText, color: th.accentInk, x: cChipX, y: cChipY, w: cChip, h: cChip, fontSize: pt(cGlyph), align: "center", valign: "middle" } as never);
        // Body: the column's own --dk-fs-body (4cqw of 48.47cqw), leading 1.5 —
        // 1.7 on an Arabic deck — and TOP-anchored, because the card is
        // justify-content: flex-start. It carried the slide's 2.3cqw, a 1.25
        // pitch that is neither the CSS value nor an emitted one, and no
        // lineSpacingMultiple at all, so PowerPoint led it at the face's single
        // line height (1.22em Calibri, ~1.15em Arial) — 19% tighter than the
        // screen in English and ~28% in Arabic, on the one arm of this branch
        // whose twin at :1461 already passes lsm(lhBody).
        // The chip is a SHAPE and the body a TEXT box, so the box has to start
        // one OOXML lIns earlier for their edges to line up — the same pair of
        // origins every other card in this file keeps straight.
        const cCoBx = colX + cCoPadX - TXT_INS, cCoBw = colW - 2 * cCoPadX + 2 * TXT_INS;
        const cCoBy = cChipY + cChip + cCoGap;
        const cCoBh = 2.2 + 3.3 - cCoPadY - cCoBy;
        sl.addText(rt(s.body), { ...baseText, x: cCoBx, y: cCoBy, w: cCoBw, h: cCoBh, fontSize: fitFs(pt(4 * CARD_TEXT_CQW / 100), cCoBw, cCoBh, [s.body], lhBody), fit: "shrink", bold: true, align: alignStart, valign: "top", lineSpacingMultiple: lsm(lhBody) } as never);
      } else {
        if (s.title) sl.addText(rt(s.title), { ...baseText, x: xStart(TEXT_X, TEXT_W), y: 0.7, w: TEXT_W, h: 1.3, fontSize: headFs(s.title, TEXT_W, 1.3), ...headLsm, bold: true, align: alignStart });
        // 1.2 / 1.7 / W-5.0 were the last hand-typed x values in the file, and
        // .dk-callout does declare every one of them (presentation.css:3266):
        // the card sits on the SAFE MARGIN like every other block, its fill is
        // accent 12% (not the 14% transparency 86 encodes), its border is 0
        // except for a 0.6cqw keyline on the INLINE-START, its padding is
        // --dk-sp-4 inline / --dk-sp-3 block and its gap is --dk-sp-3.
        // The keyline is also why this had to be mirrored: on an Arabic deck the
        // whole row flips, and it did not — the emoji stayed on the visual left
        // while the right-aligned body ran out of a box that ended 5in short of
        // the card's own right edge.
        const coX = PAD_X, coW = W - 2 * PAD_X, coY = 2.4, coH = 3.0;
        if (s.title) keyline(xStart(TEXT_X, TEXT_W), TEXT_W, 2.0, coY);
        const coPadX = 6.4 * CQW_IN, coPadY = 4 * CQW_IN, coGap = 4 * CQW_IN;
        // roundRect carries ONE radius, so the rounded inline-END corners are
        // drawn on all four and the keyline squares off the leading edge again.
        sl.addShape("roundRect", { x: coX, y: coY, w: coW, h: coH, fill: { color: th.accent, transparency: 88 }, rectRadius: 2 * CQW_IN } as never);
        sl.addShape("rect", { x: rtl ? coX + coW - 0.6 * CQW_IN : coX, y: coY, w: 0.6 * CQW_IN, h: coH, fill: { color: th.accent } });
        // .dk-callout-emoji is a CHIP — a 9cqw glyph inside 1.4cqw of padding on
        // an accent-14% rounded square — and only the bare glyph was exported.
        // align-items: center puts it on the card's own centre line.
        const chip = Math.round((9 + 2 * 1.4) * CQW_IN * 1000) / 1000;
        const chipX = rtl ? coX + coW - coPadX - chip : coX + coPadX;
        const chipY = coY + (coH - chip) / 2;
        sl.addShape("roundRect", { x: chipX, y: chipY, w: chip, h: chip, fill: { color: mixHex(th.accent, th.base, 14) }, rectRadius: 1.4 * CQW_IN } as never);
        // Emoji is accent-as-TEXT → accent-ink floor; the chip fill is the tint.
        sl.addText(s.emoji || "💡", { ...baseText, color: th.accentInk, x: chipX, y: chipY, w: chip, h: chip, fontSize: pt(9), align: "center", valign: "middle" } as never);
        // .dk-callout-body is --dk-fs-body at line-height 1.5 (1.7 on an Arabic
        // deck — lhBody), weight 600, capped at 88% of its share. RTL lifts that
        // cap to 100% (presentation.css:3297), because 88% plus the emoji column
        // forces Arabic slivers.
        const coBw = Math.round((coW - 2 * coPadX - chip - coGap) * (rtl ? 1 : 0.88) * 1000) / 1000;
        const coBx = rtl ? chipX - coGap - coBw : chipX + chip + coGap;
        const coBh = coH - 2 * coPadY;
        sl.addText(rt(s.body), { ...baseText, x: coBx, y: coY + coPadY, w: coBw, h: coBh, fontSize: fitFs(pt(2.3), coBw, coBh, [s.body], lhBody), fit: "shrink", bold: true, align: alignStart, valign: "middle", lineSpacingMultiple: lsm(lhBody) } as never);
      }
    } else if (s.layout === "numbered") {
      // numbered is in SPLIT_IMAGE_LAYOUTS (PresentationStudio.tsx:61), so a
      // picture on a numbered slide renders as a .dk-card composite on screen —
      // and this branch never read `img`, so the illustration the user placed,
      // approved and paid for was missing OUTRIGHT from the file the customer is
      // forwarded. imgFailures never reported it because the fetch succeeded.
      // Same composite the bullets branch below builds; the image column is
      // VISUAL (.dk-card is forced direction: ltr), not locale-mirrored.
      const nImg = !!img;
      const nImgRight = s.imageSide !== "left";
      const nIw = 4.6, nIh = nIw * 9 / 16;   // .dk-card-img is 16/9 — the contract
      // The text column, box coordinates (glyph edge + the OOXML lIns).
      const nTx = nImg ? (nImgRight ? TEXT_X : nIw + 1.3) : xStart(TEXT_X, TEXT_W);
      const nTw = nImg ? 6.6 : TEXT_W;
      if (s.title) sl.addText(rt(s.title), { ...baseText, x: nTx, y: 0.6, w: nTw, h: 1.15, fontSize: headFs(s.title, nTw, 1.15), ...headLsm, bold: true, align: alignStart });
      if (s.title) keyline(nTx, nTw, 1.75, 1.85, nImg ? CARD_TEXT_CQW : 100);
      // Six, not four: the on-screen .dk-items renders EVERY item (its data-n
      // caps at 6 for density only), so slicing at 4 silently dropped items 5-6
      // from the file the customer forwards.
      const items = (s.items || []).slice(0, 6);
      // The 2-up grid and the picture cannot both have the row: with an image the
      // items keep ONE narrowed column beside it, exactly as .dk-card-text does.
      // This gate ships WITH the image restore — restoring the picture alone would
      // drop item 2 into the rectangle the photo now occupies.
      const two = !nImg && items.length > 2;
      const rowN = two ? Math.ceil(items.length / 2) : items.length;
      // Row pitch: the old fixed 2.5in only ever fits two rows, so a third row
      // would have started at y=6.85 on a 7.5in slide. Tighten the pitch (and
      // the body box with it) once a third row exists; 1-4 items are unchanged.
      const rowStep = Math.min(two ? 2.5 : 1.55, (H - 1.85 - 0.6) / Math.max(1, rowN));
      const bodyH = Math.min(1.4, rowStep - 0.6);
      // One shared MEDIUM body size across all numbered items (data-driven),
      // then shrunk to whatever actually fits the row (see fitFs).
      // Priced off `two` — the track count this branch just laid the items out
      // with — not off a second, disagreeing count. It used to say `items.length
      // >= 3 ? 2 : 1`, so an image-bearing card drew ONE column nine lines above
      // and priced TWO here: charBudget 23 against a column that really holds 34.
      // And the base is the card column's own --dk-fs-body (4cqw of 48.47cqw =
      // 1.939cqw of slide, presentation.css:2339), not the slide's 2.3, and the
      // budget is the column's SPLIT_TEXT_CHARS — the same pair the icons branch
      // below and the studio's own listProps spend on a split card.
      const numFs = listFontSize(pt(nImg ? 4 * CARD_TEXT_CQW / 100 : 2.3), items.map(itemText), two ? 2 : 1, { rtl, ...(nImg ? { chars: SPLIT_TEXT_CHARS } : {}) });
      items.forEach((it, ci) => {
        const col = two ? ci % 2 : 0;
        const row = two ? Math.floor(ci / 2) : ci;
        const cw = nImg ? nTw : two ? 5.7 : 11.5;
        // Mirror BOTH levels on an Arabic deck (no auto-mirror in PPTX coords):
        // item 1 takes the visual-right column, and inside each row the number
        // dot leads on the right with its text to the left of it. Without this
        // the numbers marched left-to-right through right-to-left prose. Inside a
        // card the COLUMN's side is visual, so only the in-row mirror applies.
        const lx = 0.9 + col * 6.0;
        const x = nImg ? nTx : rtl ? W - lx - cw : lx;
        const dotX = rtl ? x + cw - 0.7 : x;
        const txX = rtl ? x : x + 0.95;
        const y = 1.85 + row * rowStep;
        // The number dot is a DISC on screen. pptxgenjs emits a text box as
        // <a:prstGeom prst="rect"/>, so `fill` on an addText shipped a hard-edged
        // teal SQUARE where the deck draws a circle — the loudest "this was not
        // made in PowerPoint" tell in the file, on one of the most-used layouts.
        // An accent-FILLED element → raw accent fill is correct; the numeral on
        // top rides --dk-on-accent, and its own box carries no fill.
        sl.addShape("ellipse", { x: dotX, y, w: 0.7, h: 0.7, fill: { color: th.accent } } as never);
        sl.addText(String(ci + 1), { ...baseText, color: onAccent, x: dotX, y, w: 0.7, h: 0.7, fontSize: 18, bold: true, align: "center", valign: "middle" } as never);
        // .dk-item-t is --dk-fs-sub (2.9cqw). At the old flat 16pt the item TITLE
        // came out smaller than its own body once the body was rebased to the
        // real --dk-fs-body, i.e. the card hierarchy inverted.
        sl.addText(rt(it.title), { ...baseText, color: th.ink, x: txX, y, w: cw - 1.0, h: 0.6, fontSize: fitFs(pt(2.9), cw - 1.0, 0.6, [it.title], 1.15), bold: true, align: alignStart });
        if (it.body) sl.addText(rt(it.body), { ...baseText, color: th.muted, x: txX, y: y + 0.55, w: cw - 1.0, h: bodyH, fontSize: fitFs(numFs, cw - 1.0, bodyH, [it.body], lhBody), fit: "shrink", align: alignStart, lineSpacingMultiple: lsm(lhBody) } as never);
      });
      if (nImg && img) {
        const nIx = nImgRight ? W - nIw - PAD_X : PAD_X;
        sl.addImage(coverImg(img, nIx, (H - nIh) / 2, nIw, nIh, alt) as never);
        frame(nIx, (H - nIh) / 2, nIw, nIh);
      }
    } else if (s.layout === "chart") {
      if (s.title) sl.addText(rt(s.title), { ...baseText, x: xStart(TEXT_X, TEXT_W), y: 0.55, w: TEXT_W, h: 1.05, fontSize: headFs(s.title, TEXT_W, 1.05), ...headLsm, bold: true, align: alignStart });
      if (s.title) keyline(xStart(TEXT_X, TEXT_W), TEXT_W, 1.6, 1.7);
      const dp = (s.chartData || []).filter((d) => typeof d.value === "number" && isFinite(d.value as number));
      // Match the on-screen renderer (DeckChart returns null only for <1 point):
      // a single finite datapoint renders in the studio and lists in Markdown, so
      // export it to PPTX too — pptxgenjs handles a single-category bar/line/pie.
      if (dp.length >= 1) {
        // Axis categories are the one text target with no run support at all, so
        // they stay PLAIN — unstripped they printed the raw `**` markers.
        const labels = dp.map((d) => stripMarkers(d.label));
        // Only a series-wide unit is expressible in a PPTX number format.
        const dpUnit = (() => {
          const u = (dp[0]?.unit || "").trim();
          return u && dp.every((d) => (d.unit || "").trim() === u) ? u.replace(/"/g, "") : "";
        })();
        const values = dp.map((d) => d.value as number);
        const ct = s.chartType === "line" ? "line" : s.chartType === "area" ? "area" : s.chartType === "pie" ? "pie" : s.chartType === "donut" ? "doughnut" : "bar";
        // Per-slice color spread for pie/doughnut so each category gets its own
        // shade (matches the on-screen SVG); bar/line stay accent+muted.
        const sliced = ct === "pie" || ct === "doughnut";
        // Spread per-category colors for pie/doughnut AND vertical bars so each
        // bar matches its on-screen shade (bars were a flat single accent).
        const spread = sliced || ct === "bar";
        // Categorical fills cycle the accent→accent-2 ramp (CSS --dk-cat-1..5)
        // so each bar/slice gets a distinct HUE instead of a single-hue opacity
        // ramp that muddies together. A single datapoint stays full accent.
        const chartColors = spread
          ? catRamp(th, values.length)
          : [th.accent.replace("#", ""), th.muted.replace("#", "")];
        // pptxgenjs native chart → fully editable in PowerPoint. Pie/doughnut
        // are magnitude-only on-screen (a negative datum contributes its
        // absolute share — see DeckChart pieVals), so feed PowerPoint the same
        // absolute magnitudes; otherwise a signed slice yields a broken/zero
        // wedge and a wrong total. Cartesian (bar/line/area) keep negatives.
        const chartVals = sliced ? values.map((v) => Math.abs(v)) : values;
        // ── The value axis states the unit, and the export dropped it ────────
        // DeckChart labels every gridline with `fmtVal(gv, commonUnit(pts))`
        // (DeckChart.tsx:687) — k/M/B-compacted and unit-suffixed — and reserves
        // the axis gutter from the width of those very strings (:568). With no
        // valAxisLabelFormatCode pptxgenjs writes formatCode="General"
        // (pptxgen.cjs.js:4632), so the exported axis read 0 / 500000 / 1000000
        // where the studio reads 0 / 500k$ / 1M$: the scale stops saying what it
        // measures — and the generator prompt deliberately moved the unit OFF the
        // category label onto the datapoint, so the axis is the only place left
        // that can say it — while the seven-digit ticks overrun the gutter the
        // studio sized for four characters.
        // ONE code has to cover the whole axis, and fmtNum bands each tick
        // independently, so the band is taken from the largest tick the screen
        // will draw: DeckChart's own `top`/`bot` = ±niceMax(peak) (:535-536),
        // mirrored here the same way barGapWidthPct below mirrors :682. Every
        // SMALLER tick is then expressed in that one band, so the SUFFIXES on the
        // sub-band labels differ from the screen's — a 1e6 chart reads
        // 0 / 250k / 500k / 750k / 1M on screen and 0 / 0.25M / 0.5M / 0.75M / 1M
        // in the export — but every label still states its gridline's true
        // magnitude, which is strictly better than every label losing its unit.
        // Pie/doughnut have no value axis, so they get nothing.
        const valAxisFmt = (() => {
          if (sliced) return undefined;
          const niceMax = (v: number): number => {
            if (v <= 0) return 1;
            const mag = Math.pow(10, Math.floor(Math.log10(v)));
            const f = v / mag;
            return (f <= 1 ? 1 : f <= 1.5 ? 1.5 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 3 ? 3 : f <= 4 ? 4 : f <= 5 ? 5 : f <= 6 ? 6 : f <= 8 ? 8 : 10) * mag;
          };
          const maxV = Math.max(...values), minV = Math.min(...values);
          const top = maxV > 0 ? niceMax(maxV) : (minV < 0 ? 0 : 1);
          const bot = minV < 0 ? -niceMax(-minV) : 0;
          const peak = Math.max(Math.abs(top), Math.abs(bot));
          // Each trailing comma in an OOXML code divides the displayed number by
          // 1000, which is exactly fmtNum's k/M/B ladder.
          const [commas, sfx, div] = peak >= 1e9 ? [",,,", "B", 1e9] as const
            : peak >= 1e6 ? [",,", "M", 1e6] as const
            : peak >= 1e3 ? [",", "k", 1e3] as const
            : ["", "", 1] as const;
          // Decimals come from the TICK STEP, not from a fixed `.#`. Banding off
          // the peak pushes every sub-band tick below 1, and one decimal then
          // MISSTATES them: DeckChart's niceStep lands on 2.5×10^n whenever
          // span/GRID_LINES does (:551-554), which is common because niceMax
          // lands on 1×10^n and 1.5×10^n — so a chart peaking at 1e6 has a
          // 250 000 gridline, and `#,##0.#,,` printed it "0.3M" (Excel rounds
          // 0.25 away from zero), an axis label 20% wrong about its own line.
          // Mirror niceStep and widen the code until the STEP is representable:
          // every tick is an integer multiple of the step, so the whole axis is
          // then exact. Trailing zeros still strip, matching trim().
          const niceStep = (v: number): number => {
            if (!(v > 0)) return 1;
            const mag = Math.pow(10, Math.floor(Math.log10(v)));
            const f = v / mag;
            return (f >= 5 ? 5 : f >= 2.5 ? 2.5 : f >= 2 ? 2 : 1) * mag;
          };
          const q = niceStep(((top - bot) || 1) / 4) / div;
          let dps = 0;
          while (dps < 3 && Math.abs(q * Math.pow(10, dps) - Math.round(q * Math.pow(10, dps))) > 1e-9) dps++;
          const lit = sfx + dpUnit;   // dpUnit already has its quotes stripped
          return `#,##0${dps ? "." + "#".repeat(dps) : ""}${commas}${lit ? `"${lit}"` : ""}`;
        })();
        sl.addChart(ct as never, [{ name: stripMarkers(s.title) || "Data", labels, values: chartVals }], {
          // The plot sits on the same safe margin every other block does.
          x: PAD_X, y: 1.7, w: W - 2 * PAD_X, h: 5.2,
          chartColors,
          // An AREA series is a 15% wash on screen (DeckChart.tsx:730,
          // `fill={accent} opacity="0.15"`) under a 0.35u accent line, and the
          // export shipped it 100% opaque: pptxgen.cjs.js:3959-3963 only emits
          // <a:alpha> when this option is present. A saturated accent slab paints
          // over the dashed gridlines the four options below just themed, and on
          // noir/mono/piano/basic-dark — where accent and ink are both near-white
          // — swallows the `dataLabelColor: th.ink` value labels the slide exists
          // to state, with no imgFailures entry to say so. Area only: bar/line/pie
          // are opaque on screen too.
          // The boundary stroke has to be asked for SEPARATELY, and this is the
          // half that was missing: pptxgen.cjs.js:3753 gates the series <a:ln> on
          // LINE/RADAR only, so AREA falls through to the `else if
          // (opts.dataBorder)` arm at :3762 and the alpha alone shipped a 15% wash
          // with NO edge — the trend line, which is the whole reason an area chart
          // is read, vanished with the slab it was hiding behind. On screen the
          // wash sits under a full-opacity 0.35u accent polyline (DeckChart.tsx
          // :737-740). 0.35 viewBox units is 0.35 × 86cqw / 100 = 0.301cqw of
          // slide — the plot box below is W - 2*PAD_X, i.e. 86cqw — so 2.9pt.
          ...(ct === "area" ? { chartColorsOpacity: 15, dataBorder: { pt: Math.round(0.35 * 0.86 * CQW_IN * 72 * 10) / 10, color: th.accent.replace("#", "") } } : {}),
          // Pin vertical columns explicitly so a future pptxgenjs default change
          // can't flip exported bars to horizontal (on-screen DeckChart renders
          // "bar" and "column" identically as vertical bars).
          barDir: ct === "bar" ? "col" : undefined,
          // The legend takes the READING-TRAILING side, as it does on screen:
          // .dk-chart is a flex row (presentation.css:3977) inside a wrapper
          // carrying dir={dir} (DeckChart.tsx:458) with the SVG first and
          // .dk-chart-legend second, so under direction:rtl the disc holds the
          // right edge and the legend the left. Pinning "r" mirrored the whole
          // slide on the one layout where the legend's reading order against the
          // arcs IS the information design — the same class of decision, and the
          // same one-token fix, as catAxisOrientation eight lines below.
          showLegend: sliced, legendPos: rtl ? "l" : "r",
          // Carry the same numbers the on-screen SVG draws: % on pie/doughnut
          // (matches the legend), raw values on bar/line/area.
          showValue: !sliced, showPercent: sliced, showTitle: false,
          // The unit lives on the datapoint, not in the label — the generator
          // prompt moved it there so "Revenue" stops reading "Revenue ($M)".
          // PowerPoint has no per-point suffix, but a number format code is the
          // NATIVE way to say it and survives as an editable chart property, so
          // apply it when the whole series agrees on one unit. A mixed series
          // gets no suffix rather than the first point's stamped on all of them.
          //   With NO format code, pptxgen.cjs.js:1948 falls back to '#,##0' —
          // integers — so PowerPoint printed 4.9 as "5" on a financials slide
          // whose own headline said 4.9, and lost the k/M compaction everywhere
          // else. Every sample deck has an empty unit, so that fallback won every
          // time. 'General' is the "print the number as it is" code. Pie/doughnut
          // are the one exception: :1946 gives THEM '0%' when showPercent is set,
          // which is the on-screen behaviour, so they keep their own default.
          //   `sliced` is tested FIRST, and that ordering is the whole point. The
          // ternary used to lead with dpUnit, so the exception arm was unreachable
          // for any pie whose datapoints shared a unit — and OOXML stores the
          // percentage a label shows as a FRACTION, with the '0%' code doing the
          // ×100. Passing `General"$M"` instead made a slice reading 38% in the
          // studio legend print "0.38$M" in PowerPoint: wrong by two orders of
          // magnitude, in a shape that looks like real data rather than a
          // rendering fault. A series unit has no business rewriting a percentage.
          ...(sliced ? {} : dpUnit ? { dataLabelFormatCode: `General"${dpUnit}"` } : { dataLabelFormatCode: "General" }),
          // The category axis is the one RTL surface in this exporter that was
          // never hand-mirrored: DeckChart draws categories right-to-left on an
          // Arabic deck (DeckChart.tsx:579 mirrors every x), while the file shipped
          // <c:orientation val="minMax"/> — an Arabic reader opened the deck and
          // read the growth timeline backwards. pptxgenjs emits this straight into
          // c:orientation (pptxgen.cjs.js:4493); the VALUE axis side is deliberately
          // left alone here.
          catAxisOrientation: rtl ? "maxMin" : "minMax",
          // Chart CHROME, themed the same way the text already was. pptxgenjs
          // defaults gridlines to DEF_CHART_GRIDLINE '888888' solid (:99, consumed
          // at :4855) and both axis lines to shown (:1891-1892), against a slide
          // background that is explicitly th.base. The screen draws DASHED
          // gridlines from --dk-muted at 45% over the base, no value-axis line at
          // all, and a zero rule from --dk-ink at 34% — recipes taken from
          // DeckChart.tsx's own stroke/strokeOpacity pair rather than substituted
          // with a neighbouring token, since --dk-border lands ~2.5x too dark.
          valGridLine: { color: mixHex(th.muted, th.base, 45), style: "dash", size: 1 },
          valAxisLineShow: false,
          ...(valAxisFmt ? { valAxisLabelFormatCode: valAxisFmt } : {}),
          catAxisLineShow: true, catAxisLineColor: mixHex(th.ink, th.base, 34),
          // A bar is 66% of its category slot on screen — but only until the CAP
          // binds. The real line is DeckChart.tsx:682, `bw = Math.min(22, (plotW
          // / pts.length) * 0.66)`, and the 22-unit ceiling was raised from 14
          // deliberately ("at 14 a two-bar chart was two narrow columns marooned
          // either side of a gap wider than both"). It binds whenever plotW / n >
          // 33.3, i.e. at n=1 and n=2 for every gutter DeckChart's own clamp can
          // produce — so the flat 52 derived from a formula the source no longer
          // has, and a single-bar before/after chart exported 2.8x the width the
          // studio draws. Compute the gap from the same expression: 323 at n=1,
          // 111 at n=2, and exactly 52 from n=3 up, where the cap stops binding
          // and the two renderers agreed all along. plotW is 93 viewBox units at
          // the 0-100 axis (DeckChart.tsx:557-559 clamps `gut` into 6..20).
          barGapWidthPct: (() => {
            const plotW = 93, bw = Math.min(22, (plotW / values.length) * 0.66);
            return clampN(0, Math.round(((plotW / values.length) - bw) / bw * 100), 500);
          })(),
          catAxisLabelColor: th.muted.replace("#", ""), valAxisLabelColor: th.muted.replace("#", ""),
          // The axis labels were themed and the DATA labels and legend were not:
          // pptxgenjs defaults both to DEF_FONT_COLOR = '000000' (pptxgen.cjs.js
          // :3777, :3891, :4181, :4312), and this slide's background is explicitly
          // th.base — near-black on more than half the 107 themes. The value above
          // every bar and the whole pie legend were invisible in exactly the
          // export that is supposed to be the client-deliverable artefact.
          // ink, not muted: a data label IS the datum, not a supporting caption.
          dataLabelColor: th.ink.replace("#", ""), legendColor: th.ink.replace("#", ""),
          // And the sizes were DEF_FONT_SIZE = 12 for the same reason — the one
          // family of type in the deck that never joined the ramp. Chart labels
          // are caption-role (--dk-fs-caption, 1.65cqw); the legend carries the
          // category names, so it sits a step up at body.
          dataLabelFontSize: pt(1.65), catAxisLabelFontSize: pt(1.65), valAxisLabelFontSize: pt(1.65),
          legendFontSize: pt(2.3), legendFontFace: fontFace,
          // 64, not 50. DeckChart draws `r = 44` with `inner = 28` (:423-424), a
          // hole ratio of 63.6% — so at 50 the exported band was 50% of the radius
          // against the screen's 36.4% and the elegant ring came out fat.
          holeSize: ct === "doughnut" ? 64 : undefined,
        } as never);
        // ── The number in the hole ─────────────────────────────────────────────
        // DeckChart prints the grand total there (:477-488) at 3.4x the value
        // size in --dk-ink: it is the figure the slide was built to state, it is
        // content rather than decoration, and it is NOT recoverable from the
        // exported data labels, which carry per-slice percentages. pptxgenjs has
        // no centre-label option, so it is an explicit text box over the plot —
        // still native, still editable.
        // PowerPoint's own default layout hands a pie with a side legend roughly
        // 78% of the chart width and centres the disc in it. That is an estimate,
        // and it is allowed to be one: the disc is bounded by the 5.2in plot
        // HEIGHT, so at holeSize 64 the hole is ~3in across and a placement a
        // fraction of an inch out still lands the figure well inside it.
        if (ct === "doughnut") {
          const totTxt = chartFmtNum(chartVals.reduce((a, b) => a + b, 0)) + chartCommonUnit(dp);
          const areaW = W - 2 * PAD_X, plotW = areaW * 0.78;
          const totCx = rtl ? PAD_X + areaW - plotW / 2 : PAD_X + plotW / 2;
          const totW = 3.0, totH = 0.9;
          // direction: ltr, as DeckChart pins on every numeric <text> — a total is
          // a bidi-neutral figure and must not reorder on an Arabic deck.
          sl.addText(totTxt, { ...baseText, color: th.ink, rtlMode: false, lang: "en-US", x: totCx - totW / 2, y: 1.7 + 5.2 / 2 - totH / 2, w: totW, h: totH, fontSize: fitFs(pt(1.65 * 3.4), totW, totH, [totTxt], 1), lineSpacingMultiple: lsm(1), bold: true, align: "center", valign: "middle" } as never);
        }
      }
    } else if (s.layout === "image-focus") {
      // 16:9 LANDSCAPE box, matching .dk-imgfocus-img's declared aspect-ratio,
      // which is 16 / 9 to match the 1280x720 the generator returns (zero crop).
      // This line and the ratio next to it must move together: a previous edit
      // recomputed the WIDTH against the new grid and left the height at 2/3,
      // which is how the export came to disagree with the screen by 18.5%.
      // The WIDTH is the grid track, not a round number: .dk-imgfocus is 1fr /
      // 1.05fr over the 86cqw content measure with one 3.4cqw gap, so the picture
      // is 42.31cqw = 5.641in and its right edge is the safe margin. 6.3in was
      // 47.25% of the slide against the screen's 42.3% — the exported photo came
      // out 12% larger and 0.43in further left than the slide it was exported from.
      const iw = Math.round(IMGF_IMG_CQW * CQW_IN * 1000) / 1000; const ih = iw * 9 / 16;
      // image-focus has NO imageSide control on screen: .dk-imgfocus keys off
      // grid order + dir only, and the image always lands on the VISUAL RIGHT for
      // both LTR (cols 0.9fr 1.1fr, image in 2nd track) and RTL (cols 1.1fr 0.9fr
      // with .dk-imgfocus-text { order: 2 }, so the image sits in the 1st track,
      // which is the right edge under RTL). PPTX coords are absolute/left-origin
      // (no RTL auto-mirror — see the two-col branch's manual visualLeft), so the
      // image must stay on the right unconditionally.
      const imgRight = true;
      const ix = imgRight ? W - iw - PAD_X : PAD_X;
      // The text column is the OTHER track (40.29cqw of glyphs), so its box is
      // that plus the two OOXML insets, anchored on the safe margin.
      const ifTw = Math.round((IMGF_TEXT_CQW * CQW_IN + 2 * TXT_INS) * 1000) / 1000;
      const tx = imgRight ? TEXT_X : W - TEXT_X - ifTw;
      if (img) { sl.addImage(coverImg(img, ix, (H - ih) / 2, iw, ih, alt) as never); frame(ix, (H - ih) / 2, iw, ih); }
      else sl.addShape("roundRect", { x: ix, y: (H - ih) / 2, w: iw, h: ih, fill: { color: th.accent, transparency: 84 }, rectRadius: 0.15 } as never);
      // image-focus is excluded from the shared top-corner label block because its
      // label is part of the vertically-centred text column — but the branch never
      // actually drew one, so the chip was dropped outright rather than moved. It
      // leads the stack here, at the caption role every other .dk-label spends.
      if (s.label) sl.addText(stripMarkers(s.label).toUpperCase(), { ...baseText, color: th.accentInk, x: tx, y: 1.95, w: ifTw, h: 0.3, fontSize: pt(1.65), bold: true, align: alignStart });
      // .dk-imgfocus-text is a size container, so its 7cqw heading and 5.9cqw
      // subtitle are 7cqw/5.9cqw OF THE COLUMN. Against the slide that is 2.82cqw
      // and 2.38cqw — the "~49% column ≈ 3.4cqw" this used to claim is a share the
      // stylesheet's own measurement (40.29cqw) does not support, and it exported
      // the heading 21% over the studio's.
      sl.addText(rt(s.title), { ...baseText, x: tx, y: 2.4, w: ifTw, h: 1.6, fontSize: fitFs(pt(7 * IMGF_TEXT_CQW / 100), ifTw, 1.6, [s.title], lhSnug), ...headLsm, bold: true, align: alignStart });
      // NO keyline here, though .dk-imgfocus-text's .dk-h draws one on screen: the
      // keyline anchors to the heading BOX (see the helper), and this is the one
      // heading box far taller than its own text — 1.6in holding a ~28pt column
      // heading — so it would land ~0.58in below the glyphs and 0.08in above the
      // subtitle, reading as the subtitle's rule rather than the heading's. It
      // needs a real glyph-bottom measurement, not a box edge.
      // .dk-subtitle is --dk-lh-body (presentation.css:2398) — 1.5, and 1.7 on an
      // Arabic deck — and `.dk-imgfocus-text .dk-subtitle` overrides only
      // max-width, so that leading reaches here intact. This box emitted no
      // lineSpacingMultiple, so PowerPoint led it at the FACE's own single-line
      // height (1.22em Calibri, 1.15em Arial): 19% tighter than the screen in
      // English, ~28% in Arabic, in a box the branch deliberately sized at 1.4in
      // for wrapping. The comments at :1053-1059 and :1113-1115 each claimed to
      // have fixed "the one/the last --dk-fs-sub box in the file" without one;
      // this was the third, and the one whose box is tallest relative to its
      // type. The FITTER gets the same number: it was budgeting a 1.2 pitch that
      // is neither the CSS value nor the emitted one, so the shrink decision was
      // being made against a third leading.
      if (s.subtitle) sl.addText(rt(s.subtitle), { ...baseText, color: th.muted, x: tx, y: 4.1, w: ifTw, h: 1.4, fontSize: fitFs(pt(5.9 * IMGF_TEXT_CQW / 100), ifTw, 1.4, [s.subtitle], lhBody), align: alignStart, lineSpacingMultiple: lsm(lhBody) } as never);
    } else if (s.layout === "two-col") {
      sl.addText(rt(s.title), { ...baseText, x: xStart(TEXT_X, TEXT_W), y: 0.55, w: TEXT_W, h: 1.05, fontSize: headFs(s.title, TEXT_W, 1.05), ...headLsm, bold: true, align: alignStart });
      keyline(xStart(TEXT_X, TEXT_W), TEXT_W, 1.6, 1.7);
      // The tracks are the CSS's, not two round numbers: 1fr 1fr over the content
      // measure with ONE --dk-gutter (3.4cqw) of trough, which is the same 41.3%
      // cell COL_SHARE the type above is derived from. 0.8/7.0 × 5.5 left the two
      // columns 0.03in inside the safe margin and the trough 0.05in wide of it.
      const colGlyphW = Math.round((TEXT_W - 2 * TXT_INS - 3.4 * CQW_IN) / 2 * 1000) / 1000;
      const colBoxW = Math.round((colGlyphW + 2 * TXT_INS) * 1000) / 1000;
      const cols: Array<["col1Title", "col1"] | ["col2Title", "col2"]> = [["col1Title", "col1"], ["col2Title", "col2"]];
      // ── .dk-cols::after — the centre divider ─────────────────────────────────
      // presentation.css:2843-2846 runs a full-height hairline down the trough
      // (`inset-block: 0; inset-inline-start: calc(50% - 0.09cqw); width:
      // 0.18cqw; background: var(--dk-line-2)`). Without it a comparison slide is
      // two unrelated lists floating side by side — the comparison reads as an
      // accident of spacing rather than as a comparison. --dk-line-2 is ink 16%
      // (:1701), flattened over the base like every other mixed token here.
      // 50% of .dk-cols is the middle of the content measure, which is the middle
      // of the slide; the extent is the columns' own band.
      const colTop = 1.7, colBot = 2.4 + 4.4;
      sl.addShape("rect", { x: W / 2 - 0.09 * CQW_IN, y: colTop, w: 0.18 * CQW_IN, h: colBot - colTop, fill: { color: mixHex(th.ink, th.base, 16) } });
      cols.forEach(([tKey, lKey], ci) => {
        const visualLeft = rtl ? ci === 1 : ci === 0;
        const x = visualLeft ? TEXT_X : Math.round((TEXT_X + colGlyphW + 3.4 * CQW_IN) * 1000) / 1000;
        // Column title is accent-as-TEXT → accent-ink floor for contrast.
        // .dk-col-t is no longer a private 5.2cqw literal: it spends --dk-fs-sub,
        // which inside a .dk-cols cell is 5.8cqw OF THE CELL. Resolved against the
        // slide that is 5.8 × 0.413 = 2.4cqw, not the 2.6 the "~50% column" note
        // assumed — the header exported 8% loud over its own body.
        const colTFs = fitFs(pt(5.8 * COL_SHARE), colBoxW, 0.6, [s[tKey] as string], lhSnug);
        sl.addText(rt(s[tKey] as string), { ...baseText, color: th.accentInk, x, y: 1.7, w: colBoxW, h: 0.6, fontSize: colTFs, lineSpacingMultiple: lsm(lhSnug), bold: true, align: alignStart });
        // ── .dk-col-t::after — the accent tab under each column header ──────────
        // presentation.css:2854, `width: 5cqw; height: 0.4cqw; border-radius:
        // 1cqw; margin-top: 1cqw` in --dk-accent, the same minor-rule glyph as
        // .dk-h::after and .dk-quote::before. All three cqw resolve against the
        // CELL (`.dk-cols > div` is a size container), so 5cqw is 2.07cqw of
        // slide. Suppressed on an empty header exactly as :2862 does — the CSS
        // comment records that two orphan dashes with nothing above them read as
        // rendering artefacts.
        // Placed off the header's measured glyph bottom for the reason the
        // section rule is: a PPTX text box centres its text in the box.
        if (stripMarkers(s[tKey] as string).trim()) {
          const tabW = Math.round(5 * COL_SHARE * CQW_IN * 1000) / 1000;
          const tabH = Math.round(0.4 * COL_SHARE * CQW_IN * 1000) / 1000;
          const tabY = Math.min(1.7 + (0.6 + colTFs * lhSnug / 72) / 2 + 1 * COL_SHARE * CQW_IN, 2.4 - tabH - 0.02);
          sl.addShape("roundRect", { x: rtl ? x + colBoxW - TXT_INS - tabW : x + TXT_INS, y: tabY, w: tabW, h: tabH, rectRadius: tabH / 2, fill: { color: th.accent } } as never);
        }
        const colItems = ((s[lKey] as string[] | undefined) || []);
        const items: Run[] = [];
        // Every list on screen is a flex column with `gap: var(--dk-sp-2)`
        // (presentation.css:2538) and the export emitted no paragraph spacing at
        // all, so an exported bullet pitch measured ~36% tighter than the deck the
        // user approved. OOXML says it with spcBef, in POINTS (pptxgen.cjs.js:5834)
        // — on every paragraph AFTER the first, since a leading spcBef would push
        // the whole block down instead of spacing it.
        // The gap is the DENSITY bucket's rung of the ramp a .dk-cols cell
        // declares for itself (see listGapIn), not the slide's flat --dk-sp-2:
        // 5.2cqw of a 41.3% cell is 0.286in, against the 0.347in this spent — 21%
        // loose, in the same box whose TYPE the branch resolves correctly two
        // lines below.
        const colGap = listGapIn(colItems, RAMP_COL, COL_SHARE * 100, 1, { rtl, chars: 42 });
        for (const b of colItems) para(items, b, { bullet: { code: "2022" }, color: th.ink, ...(items.length ? { paraSpaceBefore: colGap * 72 } : {}) });
        // Per-list MEDIUM size from the data, then shrunk to the column box,
        // mirroring the on-screen --dk-fs so the two columns share one size.
        // 4.6cqw of a 41.3% cell = 1.9cqw of slide (18.2pt), against the 2.3cqw
        // (22.1pt) this used to spend: the exported column body was 21% larger
        // than the screen's, and then fitFs collapsed the dense cards to ~9pt to
        // pay for it. cols stays 1 — the list IS one column; what differs is the
        // 42-character per-line budget, which is what densityProps says too.
        const colFs = listFontSize(pt(4.6 * COL_SHARE), colItems, 1, { rtl, chars: 42 });
        // The gaps are real height, so the fitter has to be told about them or the
        // list overflows the box by exactly what the spacing just added.
        const colGaps = Math.max(0, colItems.length - 1) * colGap;
        if (items.length) sl.addText(items as never, { ...baseText, x, y: 2.4, w: colBoxW, h: 4.4, fontSize: fitFs(colFs, colBoxW, 4.4 - colGaps, colItems, lhBody, BULLET_MARL), fit: "shrink", align: alignStart, lineSpacingMultiple: lsm(lhBody) } as never);
      });
    } else if (s.layout === "timeline") {
      // timeline is in SPLIT_IMAGE_LAYOUTS (PresentationStudio.tsx:61) too, and
      // this branch dropped the picture the same way numbered did. Same composite;
      // the image column is VISUAL (.dk-card is forced direction: ltr).
      const tlImg = !!img;
      const tlImgRight = s.imageSide !== "left";
      const tlIw = 4.6, tlIh = tlIw * 9 / 16;   // .dk-card-img is 16/9
      // The whole milestone stack — rail, dots and copy — lives inside the text
      // column, so express that column ONCE and derive the rail from it. Without a
      // picture this resolves to exactly the safe margins it used to hard-code.
      const tlTx0 = tlImg ? (tlImgRight ? TEXT_X : tlIw + 1.3) : TEXT_X;
      const tlTw0 = tlImg ? 6.6 : TEXT_W;
      const tlColL = tlTx0 + TXT_INS, tlColR = tlTx0 + tlTw0 - TXT_INS;
      if (s.title) sl.addText(rt(s.title), { ...baseText, x: tlTx0, y: 0.6, w: tlTw0, h: 1.3, fontSize: headFs(s.title, tlTw0, 1.3), ...headLsm, bold: true, align: alignStart });
      if (s.title) keyline(tlTx0, tlTw0, 1.9, 2.0, tlImg ? CARD_TEXT_CQW : 100);
      const items = (s.items || []).slice(0, 6);
      const n = Math.max(1, items.length);
      const top = 2.0; const span = H - top - 0.7;
      const rowH = span / n;
      // ── The Sequence family is SIX compositions, not one ─────────────────────
      // This branch drew the base timeline unconditionally — a rail plus n solid
      // accent discs — for every tile in Smart layouts > Sequence, which is the
      // same defect the stat branch's comment at :1192-1198 describes ending
      // ("picking a variant changed the slide on screen and changed nothing at
      // all in the file"), except worse: here the export ADDS marks the screen
      // deliberately removes. presentation.css:4056-4082 kills `::before` — the
      // rail — for minimal, minimal-icons, arrows and pills; shrinks the dot to
      // 1.6cqw with no halo for minimal; replaces it with the item's own emoji
      // for minimal-icons; with a ↓ chevron (hidden on the last item, since n
      // items make n-1 transitions) for arrows; and deletes it outright for
      // pills, where the item TITLE becomes an accent-15% pill instead.
      // `slanted` is the one tile this cannot reproduce: its only difference is a
      // ±10deg skewX on the title, and OOXML text has rotation but no shear, so
      // it exports as the base composition it otherwise is. Recorded rather than
      // silently mapped, because the next reader will look for it.
      const tlVar = s.variant || "";
      const tlPills = tlVar === "pills";
      const tlGlyph = tlVar === "minimal-icons" ? "icons" : tlVar === "arrows" ? "arrows" : "";
      const tlRail = !tlPills && !tlGlyph && tlVar !== "minimal";
      // Marker geometry in cqw of the CONTAINER the list is laid out in, measured
      // from the copy column's reading edge, exactly as the flex row lays it out:
      // the marker's own extent (margin-inline-start + width — box-shadow does not
      // participate in layout), then one --dk-sp-2 item gap, then the copy.
      //   base: 0.8cqw halo indent + a 3.4cqw disc → the centre sits at 2.5cqw,
      // which is what `.dk-timeline::before`'s `calc(2.5cqw - 0.15cqw)` follows.
      // The centre is therefore margin + width/2, NOT extent/2: only the base
      // disc carries a margin, and every variant that clears the halo resets it
      // to 0 (presentation.css:4269 minimal, :4272 minimal-icons, :4276 arrows).
      // Halving the extent put the base marker at 4.2/2 = 2.1cqw — 0.4cqw (3.8pt)
      // inside the line every heading and keyline aligns to, and, now that the
      // halo is actually drawn, with the ring's outer edge hanging 0.4cqw OUTSIDE
      // the safe margin: the exact raggedness the indent exists to prevent
      // (presentation.css:3762-3769). The rail inherits the same offset, since
      // railX is derived from this.
      const tlMarkW = tlPills ? 0 : tlVar === "minimal" ? 1.6 : tlGlyph === "icons" ? 4 : tlGlyph === "arrows" ? 1.8 : 4.2;
      const tlMarkML = tlPills || tlGlyph || tlVar === "minimal" ? 0 : 0.8;   // halo indent, cqw
      const tlDotC = tlMarkML + (tlMarkW - tlMarkML) / 2;       // dot/glyph centre, cqw
      // The item gap is --dk-sp-2, a TOKEN, and .dk-card-text re-declares the whole
      // spacing ramp against the column (4.52cqw, presentation.css:2442) instead of
      // inheriting the slide's 2.6cqw — so it is read off the container's ramp and
      // comes out at 2.19cqw of slide, not the 1.26 a linear tlCq would give. The
      // marker dimensions above are bare literals in the .dk-tl-* rules, so those
      // DO scale linearly; a token does not.
      const tlGap = tlImg ? RAMP_CARD_TEXT[1] : RAMP_SLIDE[1];
      const tlTextIn = tlMarkW ? tlMarkW + tlGap : 0;           // copy glyph edge, container cqw
      // …and every cqw above is a cqw of that CONTAINER, which on a split-image
      // slide is .dk-card-text (container-type: inline-size, presentation.css
      // :2333-2338) — the same correction the keyline on this branch already
      // takes. Resolved against the slide, the disc, its halo and the marker→copy
      // gap all exported at 100/48.47 = 2.06x the size the screen gives them, on
      // the family that alternates with bullets cards down a deck.
      const tlCq = tlImg ? CARD_TEXT_CQW / 100 : 1;
      const dot = Math.round((tlVar === "minimal" ? 1.6 : 3.4) * tlCq * CQW_IN * 1000) / 1000;
      // Marker top offset: 0.3cqw on the base disc (centre 2cqw down the row),
      // re-derived per variant by the stylesheet — 1.1cqw for the halved minimal
      // dot, 0 for the emoji, 0.4cqw for the chevron.
      const dotTop = (tlVar === "minimal" ? 1.1 : tlGlyph === "icons" ? 0 : tlGlyph === "arrows" ? 0.4 : 0.3) * tlCq * CQW_IN;
      const dotMid = 2 * tlCq * CQW_IN;
      const railX = rtl ? tlColR - tlDotC * tlCq * CQW_IN : tlColL + tlDotC * tlCq * CQW_IN;
      // .dk-timeline::before is inset 2cqw from BOTH ends of the list, which is
      // exactly the first and last dot centres. It is NOT accent: the stylesheet
      // fills it from --dk-line-soft (ink 12%, presentation.css:1729) faded to
      // 55% at the foot, and the export painted it 45%-opaque BRAND ACCENT — an
      // orange bar on `gamma`, a chartreuse one on `fluo`, running the height of
      // every timeline slide and out-shouting the milestones it exists to
      // connect. th.border is the same ink-12% recipe already flattened for the
      // joined-boxes frame; the gradient's fade has no shape equivalent, so the
      // token's own colour is what carries.
      if (tlRail) sl.addShape("rect", { x: railX - 0.02, y: top + dotMid, w: 0.04, h: Math.max(0.04, span - 2 * dotMid), fill: { color: th.border } });
      // One shared MEDIUM body size across all timeline rows (data-driven).
      const tlFs = listFontSize(pt(2.3), items.map(itemText), 1, { rtl });
      // .dk-tl-t is --dk-fs-sub at --dk-lh-snug plus its 0.5cqw margin and the box
      // insets — 0.65in at full size, not the 0.45 the title box claimed while the
      // body started at 0.42 and printed the two on top of each other by 0.03in.
      // Capped at half the row so a 6-milestone deck shrinks BOTH lines together
      // (the screen's uniform autoFit) instead of holding a 27.8pt title over a
      // body squeezed onto the 7pt floor.
      const tlTh = Math.min(Math.round((2.9 * 1.25 * CQW_PT / 72 + 0.5 * CQW_IN + 0.1) * 1000) / 1000, rowH * 0.5);
      // The copy column, expressed as the GLYPH edge and then converted back into
      // a box edge through the OOXML inset — the marker offsets above are shape
      // coordinates and the copy is a text box, so the two are not the same
      // origin and mixing them is what let the 0.8cqw dot error hide.
      const tlCopyG = rtl ? tlColR - tlTextIn * tlCq * CQW_IN : tlColL + tlTextIn * tlCq * CQW_IN;
      const tx = rtl ? tlTx0 : tlCopyG - TXT_INS;
      const tw = rtl ? tlCopyG + TXT_INS - tlTx0 : tlTx0 + tlTw0 - tx;
      items.forEach((it, ci) => {
        const y = top + ci * rowH;
        if (tlGlyph) {
          // The marker is a GLYPH, not a disc: the item's own emoji for
          // minimal-icons (PresentationStudio.tsx renders `it.emoji || "•"`), a
          // ↓ for arrows — suppressed on the last milestone, because the arrow
          // marks a transition and the final one pointed at nothing.
          // BOTH glyph variants are --dk-accent-ink: presentation.css:3918 pins
          // the minimal-icons dot to it "matching the arrows variant", because
          // stripping the disc's accent fill sets the glyph straight onto the
          // paper. th.ink was visible only on the "•" the renderer substitutes
          // for a missing emoji — emoji carry their own colour — which is
          // precisely the case where the mark has to read as accent.
          const gFs = tlGlyph === "icons" ? pt(3.4) : pt(3);
          const gTxt = tlGlyph === "icons" ? (it.emoji || "•") : (ci === items.length - 1 ? "" : "↓");
          const gW = tlMarkW * tlCq * CQW_IN;
          if (gTxt) sl.addText(gTxt, { ...baseText, color: th.accentInk, x: railX - gW / 2 - TXT_INS, y: y + dotTop, w: gW + 2 * TXT_INS, h: (gFs * 1.2) / 72, fontSize: gFs, bold: tlGlyph === "arrows", align: "center", valign: "middle" } as never);
        } else if (!tlPills) {
          // The halo is a 0.8cqw ring of accent-22% around the disc
          // (presentation.css:3597) and was drawn nowhere — the mark the layout
          // reserves its whole indent for. Painted first so the disc sits on it.
          if (tlVar !== "minimal") {
            const halo = dot + 2 * 0.8 * tlCq * CQW_IN;
            sl.addShape("ellipse", { x: railX - halo / 2, y: y + dotTop + dot / 2 - halo / 2, w: halo, h: halo, fill: { color: th.accent, transparency: 78 } } as never);
          }
          // The marker dot is a non-text accent fill → raw accent.
          sl.addShape("ellipse", { x: railX - dot / 2, y: y + dotTop, w: dot, h: dot, fill: { color: th.accent } } as never);
        }
        const tFs = fitFs(pt(2.9), tw, tlTh, [it.title], 1.25);
        if (tlPills && stripMarkers(it.title).trim()) {
          // `pills` turns the TITLE into an inline-block accent-15% capsule
          // (0.6cqw / 1.8cqw padding, border-radius 99px). inline-block means it
          // hugs its text, so the capsule is measured off the same 0.5em average
          // advance fitBox budgets with, and clamped to the column so a long
          // milestone name cannot run a pill off the slide.
          const pillH = Math.round(((tFs * 1.25) / 72 + 2 * 0.6 * CQW_IN) * 1000) / 1000;
          const pillW = Math.min(tw, (stripMarkers(it.title).trim().length * tFs * 0.5) / 72 + 2 * 1.8 * CQW_IN);
          sl.addShape("roundRect", { x: rtl ? tx + tw - pillW : tx, y: y + (tlTh - pillH) / 2, w: pillW, h: pillH, rectRadius: pillH / 2, fill: { color: mixHex(th.accent, th.base, 15) } } as never);
        }
        // Item title is accent-as-TEXT → accent-ink floor for contrast. Under
        // `pills` it keeps that colour and gains the capsule's inline padding.
        const pillPad = tlPills ? Math.max(0, 1.8 * CQW_IN - TXT_INS) : 0;
        sl.addText(rt(it.title), { ...baseText, color: th.accentInk, x: rtl ? tx : tx + pillPad, y, w: tw - pillPad, h: tlTh, fontSize: tFs, bold: true, align: alignStart });
        if (it.body) sl.addText(rt(it.body), { ...baseText, color: th.ink2, x: tx, y: y + tlTh, w: tw, h: rowH - tlTh, fontSize: fitFs(tlFs, tw, rowH - tlTh, [it.body], lhBody), fit: "shrink", align: alignStart, lineSpacingMultiple: lsm(lhBody) } as never);
      });
      if (tlImg && img) {
        const tlIx = tlImgRight ? W - tlIw - PAD_X : PAD_X;
        sl.addImage(coverImg(img, tlIx, (H - tlIh) / 2, tlIw, tlIh, alt) as never);
        frame(tlIx, (H - tlIh) / 2, tlIw, tlIh);
      }
    } else if (s.layout === "icons") {
      // icons is in SPLIT_IMAGE_LAYOUTS (PresentationStudio.tsx:51), so a picture
      // on an icons slide renders as a .dk-card composite on screen — and the
      // export dropped it OUTRIGHT: `hero` covers only title/section/quote and
      // this branch had no image path at all, so the illustration the user placed
      // was missing from the one artefact the customer is forwarded. The
      // composite mirrors the callout branch's: image column on the visual side
      // slide.imageSide names (.dk-card is forced direction: ltr, so the side is
      // VISUAL, not locale), text column opposite.
      const icSide = !!img;
      const icImgRight = s.imageSide !== "left";
      const icIw = Math.round(CARD_IMG_CQW * CQW_IN * 1000) / 1000;
      const icIh = icIw * 9 / 16;   // .dk-card-img is 16/9 — the image contract
      // The text column is the other track, plus the two OOXML insets.
      const icTw = Math.round((CARD_TEXT_CQW * CQW_IN + 2 * TXT_INS) * 1000) / 1000;
      const icTx = icSide ? (icImgRight ? TEXT_X : W - TEXT_X - icTw) : xStart(TEXT_X, TEXT_W);
      const icTw2 = icSide ? icTw : TEXT_W;
      // Inside the card the heading is .dk-card-text .dk-h — 6cqw OF THE COLUMN,
      // i.e. 2.91cqw of slide — not the slide's own 4.2cqw .dk-h.
      if (s.title) sl.addText(rt(s.title), { ...baseText, x: icTx, y: 0.6, w: icTw2, h: 1.2, fontSize: icSide ? fitFs(pt(6 * CARD_TEXT_CQW / 100), icTw2, 1.2, [s.title], lhSnug) : headFs(s.title, icTw2, 1.2), ...headLsm, bold: true, align: alignStart });
      if (s.title) keyline(icTx, icTw2, 1.8, 1.9, icSide ? CARD_TEXT_CQW : 100);
      const items = (s.items || []).slice(0, 6);
      // "All multi-card icon grids are 2-across" (presentation.css:3402-3406 —
      // n=3/4/5/6 all repeat(2, 1fr)); only n=1 is a single track. The export ran
      // THREE across at n=3/5/6, so a 6-cell grid the user arranged and previewed
      // as 2×3 arrived as 3×2: a different composition, not a different size.
      // Inside an image card the grid collapses to ONE track so the narrower
      // column never splits into "vertical word-strips". That override is
      // `.dk-card-text .dk-icons[data-n]` (presentation.css:2393) — a BARE
      // attribute selector, so it catches every n including 2. This branch was
      // mirroring the enumeration that rule replaced (n=3..6, leaving n=2 on the
      // base repeat(2, 1fr)), which is the one case the stylesheet's own comment
      // calls out as the worst version of the bug it prevents: a 2-cell icons
      // card with a picture exported 2-across against a screen drawing one track.
      const cols = icSide ? 1 : (items.length <= 1 ? 1 : 2);
      const rows = Math.ceil(items.length / cols) || 1;
      const gy = 1.9; const gw = icTw2 - 2 * TXT_INS; const gh = H - gy - 0.7;
      // The grid's leading GLYPH edge — the safe margin on a full-width slide,
      // the text column's own edge inside a card.
      const gx = icTx + TXT_INS;
      // The grid's own gaps: --dk-sp-2 down the block axis, --dk-gutter across.
      const cellW = (gw - (cols - 1) * GUTTER) / cols;
      // One shared MEDIUM body size for all icon cells (data-driven). Icon bodies
      // are short by design, so this mostly holds them at the medium anchor.
      // Priced off `cols` — the track count the grid above is actually built from
      // — not a second count: it said `items.length >= 2 ? 2 : 1`, so a card-side
      // grid drew one column and priced two. Inside .dk-card-text the base is the
      // column's own --dk-fs-body (4cqw of 48.47cqw) and the budget is the
      // column's SPLIT_TEXT_CHARS, same as the studio's listProps.
      const icFs = listFontSize(pt(icSide ? 4 * CARD_TEXT_CQW / 100 : 2.3), items.map(itemText), cols, { rtl, ...(icSide ? { chars: SPLIT_TEXT_CHARS / cols } : {}) });
      const pcX = 2 * CQW_IN, pcY = 1.7 * CQW_IN;
      // ── The cell is sized by its CONTENT, not by the frame ───────────────────
      // .dk-icons is a plain auto-row grid (presentation.css:3490) inside .dk-fit,
      // which is "a non-growing column flex ITEM whose automatic minimum size is
      // its content height" (:1881-1887) and which .dk-slide then centres (:1556).
      // Dividing the whole band by the row count instead stretched a 2-item grid
      // into two 4.9in slabs holding ~1.2in of content over 3.7in of tinted
      // emptiness — and it knocked the chip's own `inH * 0.42` cap out of play, so
      // the card's internal proportions moved with the invented height too.
      // The natural height is the chip row plus the wrapped body at the size the
      // cells are actually set at; `Math.min` means this can only ever SHRINK a
      // cell, so a dense 6-cell grid that already fills the band is untouched and
      // nothing can start overflowing.
      const icChipCss = 4.4 * CQW_IN;
      const icBodyLines = items.reduce((m, it) => {
        if (!it.body) return m;
        const perLine = Math.max(6, Math.floor(((cellW - 2 * pcX - icChipCss - SP) * 72) / (icFs * 0.5)));
        return Math.max(m, Math.ceil(stripMarkers(it.body).length / perLine));
      }, 0);
      const icNatH = 2 * pcY + icChipCss + (icBodyLines ? SP_0 + (icBodyLines * icFs * lhBody) / 72 : 0);
      const cellH = Math.min((gh - (rows - 1) * SP_2) / rows, icNatH);
      // …and the grid it produces is centred in the band, which is what the flex
      // column does on screen.
      const gyTop = gy + Math.max(0, (gh - (rows * cellH + (rows - 1) * SP_2)) / 2);
      // .dk-icon is a real feature CARD (--dk-surface, --dk-border hairline,
      // --dk-r-3) whose glyph sits in grid column 1 BESIDE the title, inside a
      // 4.4cqw accent chip — the export drew none of it and stacked a bare 34pt
      // emoji above the title instead. 34pt was also 22% over the CSS's own
      // 2.9cqw and 2.8× the title it dwarfed. The chip is capped at 42% of the
      // card's inner height so a 3-row grid spends its height on words, not chrome.
      items.forEach((it, ci) => {
        const col = ci % cols; const row = Math.floor(ci / cols);
        // presentation.css:3504-3505 widens the ORPHAN to the full row at n=3 and
        // n=5 (`.dk-icons[data-n="3"] .dk-icon:last-child { grid-column: 1 / -1 }`),
        // and its comment measures what that removes: at n=3 — the card the studio
        // inserts by default (PresentationStudio.tsx:5331 seeds ⚡/🔒/🎯) — the last
        // cell "sat alone in the left column with a 792.96 x 365px void beside it
        // … reading as a broken layout rather than a designed asymmetry". The
        // export already mirrors the COLUMN COUNT from the same CSS block and
        // stopped one rule short of this one.
        const wide = cols === 2 && ci === items.length - 1 && (items.length === 3 || items.length === 5);
        const cw = wide ? gw : cellW;
        const cx = wide ? gx : rtl ? gx + gw - (col + 1) * cellW - col * GUTTER : gx + col * (cellW + GUTTER);
        const cy = gyTop + row * (cellH + SP_2);
        sl.addShape("roundRect", { x: cx, y: cy, w: cw, h: cellH, fill: { color: th.surface }, line: { color: th.border, width: HAIRLINE }, rectRadius: R_3 } as never);
        const inX = cx + pcX, inW = cw - 2 * pcX, inH = cellH - 2 * pcY;
        const chip = Math.min(icChipCss, inH * 0.42);
        const chipX = rtl ? inX + inW - chip : inX;
        sl.addShape("roundRect", { x: chipX, y: cy + pcY, w: chip, h: chip, fill: { color: mixHex(th.accent, th.base, 16) }, line: { color: mixHex(th.accent, th.base, 26), width: HAIRLINE }, rectRadius: 1.2 * CQW_IN } as never);
        sl.addText(it.emoji || "✨", { ...baseText, color: th.accentInk, x: chipX, y: cy + pcY, w: chip, h: chip, fontSize: pt(2.9 * chip / icChipCss), align: "center", valign: "middle" } as never);
        // The card's ONE text edge. .dk-icon is a two-track grid: the chip is
        // column 1 / row 1, the title column 2 / row 1 and the body column 2 /
        // row 2 (presentation.css:3541-3543). The body used to span `1 / -1` there
        // too, and the note at :3533-3540 records why it was moved — it "gave
        // every card two left edges 109.44px apart … that reads as broken
        // alignment, not as a designed offset — the chip is a hanging marker and a
        // card gets ONE text edge". This branch was still drawing the pre-fix
        // geometry, twelve competing alignments on a 6-cell grid.
        // The gaps are the grid's own declared ones (:3524): column-gap --dk-sp
        // between chip and title, row-gap --dk-sp-0 between title and body. 1.3cqw
        // and 0.6cqw are named in that same comment as two of the off-scale
        // literals it deleted.
        const tX = rtl ? inX : inX + chip + SP, tW = inW - chip - SP;
        // The title's box is the chip row (grid row 1), but its SIZE is still the
        // card pair's — the body below is what has to give, and it cannot give
        // alone. cardPair returns the ramp-consistent pair; only bodyFs is taken
        // here because the title's height is the chip's, not its own.
        const [icTFs, , icBFs] = cardPair(tW, inH, SP_0, it.title, it.body, icFs);
        sl.addText(rt(it.title), { ...baseText, color: th.ink, x: tX, y: cy + pcY, w: tW, h: chip, fontSize: Math.min(icTFs, fitFs(pt(2.9), tW, chip, [it.title], 1.25)), bold: true, align: alignStart, valign: "middle" } as never);
        const bY = cy + pcY + chip + SP_0, bH = inH - chip - SP_0;
        if (it.body) sl.addText(rt(it.body), { ...baseText, color: th.ink2, x: tX, y: bY, w: tW, h: bH, fontSize: Math.min(icBFs, fitFs(icFs, tW, bH, [it.body], lhBody)), fit: "shrink", align: alignStart, lineSpacingMultiple: lsm(lhBody) } as never);
      });
      if (icSide && img) {
        const icIx = icImgRight ? W - icIw - PAD_X : PAD_X;
        sl.addImage(coverImg(img, icIx, (H - icIh) / 2, icIw, icIh, alt) as never);
        frame(icIx, (H - icIh) / 2, icIw, icIh);
      }
    } else if (s.layout === "table" && s.table) {
      if (s.title) sl.addText(rt(s.title), { ...baseText, x: xStart(TEXT_X, TEXT_W), y: 0.6, w: TEXT_W, h: 1.05, fontSize: headFs(s.title, TEXT_W, 1.05), ...headLsm, bold: true, align: alignStart });
      if (s.title) keyline(xStart(TEXT_X, TEXT_W), TEXT_W, 1.65, 1.7);
      const thd = Array.isArray(s.table.header) ? s.table.header : [];
      const trows = (Array.isArray(s.table.rows) ? s.table.rows : []).filter((r) => Array.isArray(r)) as string[][];
      const ncols = Math.max(thd.length, ...trows.map((r) => r.length), 1);
      // Editorial table, mirroring .dk-table: horizontal hairlines ONLY (no
      // ledger grid), a TRANSPARENT header carrying --dk-ink-2 text at 0.86em
      // over a heavier rule, uppercase for LTR only. The export used to invert
      // all of that into a boxed grid with a solid-accent header bar — which
      // also failed contrast on light-accent themes, since the header text was
      // th.base on raw accent.
      // Cells cannot carry formatted runs, so their text stays PLAIN.
      // Per-column numeric majority vote, mirroring DeckTable's own (it sets
      // data-num, and the CSS right-aligns those columns): a figure column that
      // reads left-aligned is the one thing a consultant's table must not do.
      // Column 0 is never numeric — it is the row-label anchor (data-rowlabel),
      // which also renders semibold on screen. The predicate is DeckTable's own
      // isNumericCell, imported: it was private when this branch was written and
      // the copy that stood here had to be kept in lockstep by hand. One
      // definition, or screen and export disagree about which column is a figure
      // column on the same deck.
      const numericCol = Array.from({ length: ncols }, (_, c) => {
        if (c === 0) return false;
        let total = 0, num = 0;
        for (const r of trows) {
          const cell = stripMarkers(r[c] || "").trim();
          if (!cell) continue;
          total++;
          if (isNumericCell(cell)) num++;
        }
        return total > 0 && num / total > 0.5;
      });
      const alignEnd: "left" | "right" = rtl ? "left" : "right";
      // Cell text is BODY copy on screen (.dk-table is --dk-fs-body = 2.3cqw)
      // with the header at its 0.86em, NOT the 13/11 this used to pin — the
      // table exported at roughly half the size of the bullets beside it.
      // pptxgenjs has no autofit for tables, so walk that size DOWN (never up)
      // until the estimated wrapped rows clear the space under the title;
      // otherwise a 12-row table simply runs off the bottom of the slide.
      const tAvail = H - 1.7 - 0.6, tblW = W - 2 * PAD_X;
      const allRows = [...(thd.length ? [thd] : []), ...trows];
      // Column widths follow the CONTENT rather than an equal split. An equal
      // split hands "Feature" the same 2.9in as "$0", so the label column wraps to
      // two lines while the figure columns float in whitespace — and the numeric
      // right-alignment below only reads once the numeric columns are the narrow
      // ones. Weight by each column's longest cell, with column 0 (the row-label
      // anchor, already special-cased above for bold and for never being numeric)
      // at 1.6×, then clamp every share into 0.6–2.2× of the equal split so one
      // long cell cannot starve the rest of the table.
      const colWs = (() => {
        const raw = Array.from({ length: ncols }, (_, c) =>
          Math.max(3, allRows.reduce((m, r) => Math.max(m, stripMarkers(r[c] || "").length), 0)) * (c === 0 ? 1.6 : 1));
        const even = 1 / ncols, sum = raw.reduce((a, b) => a + b, 0) || 1;
        const share = raw.map((v) => clampN(0.6 * even, v / sum, 2.2 * even));
        const norm = share.reduce((a, b) => a + b, 0);
        return share.map((v) => Math.round((v / norm) * tblW * 1000) / 1000);
      })();
      // ── The table's own leading, density and cell padding ────────────────────
      // .dk-table re-declares --dk-lh-body at 1.35 (presentation.css:2121) and the
      // very next line raises it to 1.45 for an Arabic deck (:2122). This was the
      // only leading in the file with no RTL twin — lhBody, lhSnug and lhTitle all
      // have one — so every Arabic row was measured 7.4% short, which settled tFs
      // one step too large AND fed the truncation guard below a `used` that let it
      // keep rows that do not fit: the last row and the "+N more rows" line landed
      // over the page counter at y 7.0-7.3.
      const tLh = rtl ? 1.45 : 1.35;
      // The table was put on the SHARED density model on purpose — densityProps
      // (PresentationStudio.tsx:3036) over every cell at 46/ncols characters per
      // column — and this branch was the one consumer that never read it, so a
      // 4-column grid of long cells rendered at the 0.82 floor on screen and
      // exported ~11% larger from a private fitter. listScale is that model term
      // for term; the fitter below still walks the result DOWN, it just no longer
      // starts from a size the screen never uses.
      // Flattened the way tableTexts does it (PresentationStudio.tsx:2883) —
      // the ROWS AS THEY ARE, not padded out to ncols. Padding a ragged table with
      // empty strings adds cells the screen never counts, and texts.length is what
      // byCount and the `>= 6` compact threshold both read: on a small ragged
      // table that is a different bucket than the screen's.
      const tblCells = allRows.flatMap((r) => r.map((c) => c || ""));
      // The density BUCKET, same expression listDensity uses, because it is what
      // .dk-table-wrap[data-density="compact"] switches the cell padding on
      // (presentation.css:2152-2153).
      const tScale = listScale(tblCells, ncols, { rtl });
      const tCompact = tScale <= 0.86 || tblCells.length >= 6;
      // `padding: 0.5em 0.62em`, 0.34em/0.5em when compact — em of the CELL, so
      // it tracks tFs. pptxgenjs was left on DEF_CELL_MARGIN_IN (0.05/0.1),
      // roughly a third of what the stylesheet pays, so the editorial table that
      // breathes on screen arrived as a tight ledger. Values below 1 are read as
      // inches (pptxgen.cjs.js:5330).
      const tPadY = (fs: number) => Math.round((tCompact ? 0.34 : 0.5) * fs / 72 * 1000) / 1000;
      const tPadX = (fs: number) => Math.round((tCompact ? 0.5 : 0.62) * fs / 72 * 1000) / 1000;
      // A row is as tall as its tallest cell, so measure every column against its
      // OWN width — the flat (W-1.6)/ncols this used to assume is no longer the
      // geometry the table is drawn at.
      const rowHeight = (r: string[], fs: number) => {
        const lines = Math.max(1, ...colWs.map((cw, c) => {
          const perLine = Math.max(6, Math.floor(((cw - 2 * tPadX(fs)) * 72) / (fs * 0.5)));
          return Math.ceil(stripMarkers(r[c] || "").length / perLine);
        }));
        return (lines * fs * tLh) / 72 + 2 * tPadY(fs);
      };
      const tFs = (() => {
        for (let fs = listFontSize(pt(2.3), tblCells, ncols, { rtl }); fs > 9; fs -= 1) {
          if (allRows.reduce((acc, r) => acc + rowHeight(r, fs), 0) <= tAvail) return Math.round(fs * 10) / 10;
        }
        return 9;
      })();
      // The header row and the "+N more rows" continuation line are both 0.86em of
      // the body — a token, not a literal, on screen (presentation.css:2158-2160).
      // Named once because three places have to agree on it: the header cells, the
      // continuation cell, and the height reserved for that cell below.
      const thFs = Math.round(tFs * 0.86 * 10) / 10;
      // pptxgenjs has no table-level RTL — nothing in pptxgen.cjs.js emits the
      // OOXML tblPr rtl attribute — but the on-screen .dk-table-wrap carries
      // dir=rtl, so the browser puts column 0 (the row-label anchor) on the RIGHT
      // and the export put it on the left. Emit the columns in VISUAL order and
      // keep every per-column decision (row-label bold, numeric alignment) keyed
      // on the LOGICAL index, so only the order moves.
      const mkRow = (cells: string[], head: boolean, ri: number) =>
        Array.from({ length: ncols }, (_, vc) => {
          const c = rtl ? ncols - 1 - vc : vc;
          const t = stripMarkers(cells[c] || "");
          const cFs = head ? thFs : tFs;
          // The cell padding is `em of the CELL`, so a header set at 0.86em pays
          // 0.86 of the body's inset. The table-level `margin` below propagates to
          // every cell that does not state its own (pptxgen.cjs.js:5305), so one
          // value computed at tFs gave the header 1/0.86 = 1.16x the padding the
          // screen gives it. Each cell states its own, at its own size.
          // The stylesheet's one exception: a NUMERIC header's physical right
          // padding is `calc(0.62em / 0.86 - 0.07em)` (presentation.css:2200-2201),
          // i.e. deliberately re-expanded to the BODY's inset so the figures below
          // line up under the same edge, less the header's own tracking — which
          // this file already emits as charSpacing 0.8. RTL zeroes that track
          // (:2202) and the padding stays physically right in both scripts.
          const padR = head && numericCol[c]
            ? Math.round((tPadX(tFs) - (rtl ? 0 : 0.07) * cFs / 72) * 1000) / 1000
            : tPadX(cFs);
          return {
            text: head && !rtl ? t.toUpperCase() : t,
            options: {
              color: head ? th.ink2 : th.ink, bold: head || c === 0,
              align: numericCol[c] ? alignEnd : alignStart,
              fontSize: cFs, charSpacing: head ? 0.8 : 0,
              margin: [tPadY(cFs), padR, tPadY(cFs), tPadX(cFs)],
              // Without this PowerPoint leads a cell at the FACE's own single-line
              // height (1.22em Calibri) against the 1.35 — 1.45 on an Arabic deck
              // — .dk-table declares, so a wrapped cell printed tighter than the
              // screen on top of the smaller margins the table option now fixes.
              lineSpacingMultiple: lsm(tLh),
              valign: "middle", fontFace, rtlMode: rtl, lang,
              // Zebra on every second body row (.dk-table tbody tr:nth-child(even)
              // is ink 4.5% over the base) — the quiet banding that lets the eye
              // track a wide row without a ledger grid.
              ...(!head && ri % 2 === 1 ? { fill: { color: mixHex(th.ink, th.base, 4.5) } } : {}),
              // [top, right, bottom, left] — only the block-end edge draws.
              border: [{ type: "none" }, { type: "none" }, { type: "solid", color: head ? th.muted : th.border, pt: head ? 1 : 0.5 }, { type: "none" }],
            },
          };
        });
      const trData: unknown[] = [];
      if (thd.length) trData.push(mkRow(thd, true, -1));
      trows.forEach((r, ri) => trData.push(mkRow(r, false, ri)));
      // When the fitter bottoms out at 9pt the rows do not stop existing: addTable
      // takes no `h` and no autoPage, so pptxgenjs lays the overflow out BELOW the
      // slide, where PowerPoint's edit view shows it off-canvas and Slide Show and
      // print drop it with no trace. Cut at the last row that fits and SAY SO — a
      // table that admits it was truncated is honest; eleven inches of geometry
      // hanging off the bottom edge is the on-screen clip mailed to the client.
      // Nothing here touches the deck: this bounds the .pptx only, and the full
      // table is still in the deck, the Markdown export and the PDF.
      // The continuation row is real height too, and it was appended OUTSIDE this
      // loop with no accounting — so a table truncated exactly at the budget
      // overflowed by one row (~0.3-0.5in), which is precisely the off-canvas
      // failure the note above exists to prevent. Reserve it up front: it is a
      // single short line, so one row at the header's own size is its ceiling —
      // its PADDING included, which is em of that same 0.86 size and not of the
      // body's. Reserving tPadY(tFs) made the toll 16% heavier than the row it
      // pays for; harmless in direction, but it is not the height of the thing.
      const contH = (thFs * tLh) / 72 + 2 * tPadY(thFs);
      let used = 0, keep = allRows.length;
      for (let k = 0; k < allRows.length; k++) {
        used += rowHeight(allRows[k], tFs);
        // The reserve only applies while a continuation row is still possible —
        // i.e. while rows remain after this one. The last row pays no toll.
        const budget = k < allRows.length - 1 ? tAvail - contH : tAvail;
        if (used > budget) { keep = Math.max(thd.length ? 2 : 1, k); break; }
      }
      if (keep < allRows.length) {
        trData.length = keep;
        trData.push([{
          text: `+${allRows.length - keep} more rows`,
          options: { colspan: ncols, color: th.ink2, italic: true, fontSize: thFs, align: alignStart, valign: "middle", fontFace, rtlMode: rtl, lang, lineSpacingMultiple: lsm(tLh), margin: [tPadY(thFs), tPadX(thFs), tPadY(thFs), tPadX(thFs)] },
        }]);
      }
      // colW is in VISUAL order, like mkRow's cells — every per-column DECISION
      // stays keyed on the logical index, only the order moves.
      // `margin` is [top, right, bottom, left] and propagates to every cell that
      // does not set its own (pptxgen.cjs.js:5305). Every cell above now DOES set
      // its own — at its own font size, which is what `em of the cell` means — so
      // this is the body-sized default they all override; it is kept as the
      // fallback for any cell a future edit adds without one.
      if (trData.length) sl.addTable(trData as never, { x: PAD_X, y: 1.7, w: tblW, colW: rtl ? [...colWs].reverse() : colWs, color: th.ink, fontFace, rtlMode: rtl, lang, margin: [tPadY(tFs), tPadX(tFs), tPadY(tFs), tPadX(tFs)], border: [{ type: "none" }, { type: "none" }, { type: "solid", color: th.border, pt: 0.5 }, { type: "none" }] } as never);
    } else if (s.layout === "boxes") {
      // boxes is the largest card family in the product and it had NO branch: all
      // 14 variants fell into the catch-all and exported as one bulleted list —
      // in the same file where the structurally IDENTICAL icons grid exports as a
      // card grid, so the gap was visible side by side on two slides of one deck.
      // The grid is .dk-boxes (presentation.css:3545-3548, :3644-3647): one track at n=1, two
      // at every other n, and `alternating` collapses to one track and zig-zags
      // its cells by ±14cqw. Eleven of the 14 variants reduce to FOUR shape
      // recipes — accent tint, --dk-surface, a leading accent rule, a top accent
      // rule — and an unrecognised variant takes the accent tint, which is the
      // family's own `solid` seed. The other three (top-circle, quote, bubble)
      // carry a MARK the recipes cannot express and are handled by name below.
      // Everything is addShape + addText, so it stays fully editable in
      // PowerPoint; nothing here is flattened to a picture.
      if (s.title) sl.addText(rt(s.title), { ...baseText, x: xStart(TEXT_X, TEXT_W), y: 0.6, w: TEXT_W, h: 1.15, fontSize: headFs(s.title, TEXT_W, 1.15), ...headLsm, bold: true, align: alignStart });
      if (s.title) keyline(xStart(TEXT_X, TEXT_W), TEXT_W, 1.75, 1.9);
      const items = (s.items || []).slice(0, 6);
      const v = s.variant || "solid";
      const zig = v === "alternating";
      const bare = v === "side-line-text" || v === "top-line";
      const surf = v === "outline" || v === "joined" || v === "joined-icons";
      // top-circle and the two quote variants are the three the four shape
      // recipes could not carry. top-circle's glyph is not a bare emoji but an
      // 8cqw ACCENT DISC in --dk-on-accent under a 0.8cqw halo, and the whole
      // card is centred (presentation.css:3607-3612). quote/bubble are the
      // "quotes" family rendered through boxes (:3857-3874): their own 10% tint,
      // a display-face pull-quote mark, a speech tail on bubble — and, crucially, an
      // INVERTED pair (see below).
      const disc = v === "top-circle";
      const quoteV = v === "quote" || v === "bubble";
      // joined / joined-icons were filed with `outline` under the surface recipe
      // and drawn as detached rounded cards with a 0.45in trough between them —
      // i.e. as `outline`, so two of the fourteen advertised variants became
      // indistinguishable from a third in the file. They are not a surface, they
      // are a STRUCTURE the four recipes cannot express (presentation.css:3777):
      // `gap: 0`, ONE outer 0.12cqw --dk-line-soft frame at --dk-r-2 over the
      // whole grid, --dk-surface behind it, and square-cornered cells divided by
      // hairline SEAMS on the leading edge of every cell that needs one
      // (:3789-3792, nth-child(2n) vertical, nth-child(n+3) horizontal).
      const joined = v === "joined" || v === "joined-icons";
      // Each variant's own color-mix percentage, read off its rule.
      const tint = v === "leaf" ? 11 : disc ? 9 : (v === "side-line" || zig || quoteV) ? 10 : 14;
      const showGlyph = ["solid-icons", "joined-icons", "top-circle"].includes(v);
      // (--dk-on-accent is `onAccent`, hoisted to slide scope — the label chip
      // needs the same decision this branch used to make privately.)
      const bxCols = zig || items.length <= 1 ? 1 : 2;
      const bxRows = Math.ceil(Math.max(1, items.length) / bxCols);
      // `alternating` sets its own 2cqw; joined sets gap: 0 on both axes.
      const bxGap = joined ? 0 : zig ? 2 * CQW_IN : SP_2;
      const bxTrough = joined ? 0 : GUTTER;
      const gy = 1.9, gw = TEXT_W - 2 * TXT_INS, gh = H - gy - 0.7;
      const cellW = (gw - (bxCols - 1) * bxTrough) / bxCols;
      const bxFs = listFontSize(pt(2.3), items.map(itemText), zig ? 1 : (items.length >= 2 ? 2 : 1), { rtl });
      const padX = 2.6 * CQW_IN, padY = 2.2 * CQW_IN;
      // The per-variant insets, hoisted: they are a function of the VARIANT only,
      // and the natural-height model below has to see them.
      const padS = bare ? (v === "side-line-text" ? padX : 0) : padX;
      const padE = bare ? 0 : padX;
      // top-circle's padding-top is --dk-sp-2 + the halo's own 0.8cqw bleed;
      // quote's is a flat 5cqw, clearing its pull mark.
      const bxTop = v === "labeled" ? 4 * CQW_IN : v === "top-line" ? 2 * CQW_IN : bare ? 0.3 * CQW_IN : disc ? 3.4 * CQW_IN : v === "quote" ? 5 * CQW_IN : padY;
      const bxBot = bare ? 0.3 * CQW_IN : padY;
      // quote/bubble put --dk-sp-0 plus the title's own 1cqw between the pair.
      const bxPairGap = quoteV ? 1.8 * CQW_IN : 0.8 * CQW_IN;
      // ── Content height, not frame height ─────────────────────────────────────
      // Same defect and same reasoning as the icons grid above: .dk-boxes is a
      // content-height grid inside a non-growing .dk-fit that .dk-slide centres,
      // so dividing the band by the row count exported a 2-box card as two
      // half-slide slabs. Measure what a cell actually holds — glyph block, title,
      // pair gap, wrapped body, insets — and take the SMALLER of that and the
      // band's share, so a full grid keeps exactly today's geometry.
      const bxNatW = (zig ? cellW - 14 * CQW_IN : cellW) - padS - padE;
      const bxLines = (t: string | undefined, fs: number) => {
        if (!t) return 0;
        const perLine = Math.max(6, Math.floor(((bxNatW - 2 * TXT_INS) * 72) / (fs * 0.5)));
        return Math.max(1, Math.ceil(stripMarkers(t).length / perLine));
      };
      const bxGlyphNat = showGlyph ? (disc ? 8 * CQW_IN + 2.4 * CQW_IN : 5 * CQW_IN + 1.6 * CQW_IN) : 0;
      const bxTitleFs = quoteV ? pt(2.3) : pt(2.9);
      const bxAvailH = (gh - (bxRows - 1) * bxGap) / bxRows;
      const bxNatH = items.reduce((m, it) => Math.max(m,
        bxTop + bxGlyphNat
        + (bxLines(it.title, bxTitleFs) * bxTitleFs * 1.25) / 72 + 0.1
        + bxPairGap
        + (bxLines(it.body, bxFs) * bxFs * lhBody) / 72
        + bxBot), 0);
      const cellH = items.length ? Math.min(bxAvailH, bxNatH) : bxAvailH;
      const gyTop = gy + Math.max(0, (gh - (bxRows * cellH + (bxRows - 1) * bxGap)) / 2);
      // The joined family's outer frame, drawn ONCE under the whole grid.
      // --dk-line-soft is ink 12% (presentation.css:1704) — the same recipe as
      // th.border, so the token is reused rather than re-derived.
      const SEAM = Math.round(0.12 * CQW_IN * 1000) / 1000;
      if (joined) sl.addShape("roundRect", {
        x: PAD_X, y: gyTop, w: gw, h: bxRows * cellH,
        fill: { color: th.surface }, line: { color: th.border, width: Math.round(SEAM * 72 * 10) / 10 }, rectRadius: R_2,
      } as never);
      items.forEach((it, ci) => {
        const col = ci % bxCols, row = Math.floor(ci / bxCols);
        // presentation.css:3646-3647 widens the orphan to the full row at n=3 and
        // n=5, and the comment above it says why it had to: "n=3 is the product
        // default (\"Key pillars\"), so the first boxes card a user ever inserts was
        // a 2x2 grid with a hole in it". The export already mirrors the COLUMN
        // COUNT from the same block (bxCols) and stopped one rule short, leaving a
        // half-width card with 5.6in of blank paper beside it.
        const wide = !zig && bxCols === 2 && ci === items.length - 1 && (items.length === 3 || items.length === 5);
        const w = zig ? cellW - 14 * CQW_IN : wide ? gw : cellW;
        // One expression for both scripts: `lead` is the offset from the READING
        // edge, mirrored by hand because PPTX coordinates never auto-mirror.
        const lead = zig ? (ci % 2 === 1 ? 14 * CQW_IN : 0) : col * (cellW + bxTrough);
        const cx = rtl ? W - PAD_X - w - lead : PAD_X + lead;
        const cy = gyTop + row * (cellH + bxGap);
        // joined draws no per-cell card at all — the panel above is the card, and
        // the cells are divided by seams on the LEADING edge of the cell that
        // needs one, exactly as the CSS does it (column 2 is :nth-child(2n), rows
        // 2+ are :nth-child(n+3)); "border radius: 0" on the cell is why there is
        // no roundRect here to square off.
        if (joined) {
          if (ci % 2 === 1) sl.addShape("rect", { x: rtl ? cx + w - SEAM : cx, y: cy, w: SEAM, h: cellH, fill: { color: th.border } });
          if (ci >= 2) sl.addShape("rect", { x: cx, y: cy, w, h: SEAM, fill: { color: th.border } });
        }
        if (!bare && !joined) sl.addShape("roundRect", {
          x: cx, y: cy, w, h: cellH,
          fill: { color: surf ? th.surface : mixHex(th.accent, th.base, tint) },
          line: { color: surf ? th.border : mixHex(th.accent, th.base, v === "leaf" ? 24 : 22), width: HAIRLINE },
          rectRadius: v === "leaf" ? 4.5 * CQW_IN : R_3,
        } as never);
        // The two rule variants: a 0.6/0.5cqw accent edge instead of a fill.
        if (v === "side-line" || v === "side-line-text") {
          const bw = (v === "side-line" ? 0.6 : 0.5) * CQW_IN;
          sl.addShape("rect", { x: rtl ? cx + w - bw : cx, y: cy, w: bw, h: cellH, fill: { color: th.accent } });
        }
        if (v === "top-line") sl.addShape("rect", { x: cx, y: cy, w, h: 0.5 * CQW_IN, fill: { color: th.accent } });
        // `labeled`'s ::before tab, on the card's own text edge (2.6cqw in).
        // top: 2.1cqw, not 1.4 — presentation.css:3642 moved it down a
        // ramp step so the pill groups with the title it labels instead of with
        // the card border, and this was the last copy of the old number.
        if (v === "labeled") sl.addShape("rect", { x: rtl ? cx + w - padX - 6 * CQW_IN : cx + padX, y: cy + 2.1 * CQW_IN, w: 6 * CQW_IN, h: 0.8 * CQW_IN, fill: { color: th.accent } });
        // `bubble`'s ::after tail — a 3cqw × 1.5cqw wedge hanging off the block
        // end, 3.5cqw in from the card's reading edge, in the card's own tint.
        if (v === "bubble") sl.addShape("triangle", { x: rtl ? cx + w - 3.5 * CQW_IN - 3 * CQW_IN : cx + 3.5 * CQW_IN, y: cy + cellH, w: 3 * CQW_IN, h: 1.5 * CQW_IN, fill: { color: mixHex(th.accent, th.base, 10) }, rotate: 180 } as never);
        // `quote`'s ::before pull mark: 8cqw, accent at 50% opacity, 0.4cqw down
        // and 2.4cqw in from the card's reading edge. It is what the variant's
        // extra 5cqw of padding-top exists to clear.
        // Face and glyph, for the same two reasons as the quote layout's own mark
        // at :1210: presentation.css:4243 pins this ::before to
        // `var(--dk-display, var(--sans))` — NOT Georgia, which is an OS face —
        // so it inherits the deck's family here, and :4249 flips `content` to
        // \201D under RTL so the mark opens the direction it sits in.
        if (v === "quote") sl.addText(rtl ? "”" : "“", { ...baseText, color: th.accent, transparency: 50, x: rtl ? cx + w - 2.4 * CQW_IN - 5 * CQW_IN : cx + 2.4 * CQW_IN, y: cy + 0.4 * CQW_IN, w: 5 * CQW_IN, h: 8 * CQW_IN, fontSize: pt(8), lineSpacingMultiple: lsm(1), align: alignStart, valign: "top" } as never);
        const inX = rtl ? cx + padE : cx + padS, inW = w - padS - padE;
        const inY = cy + bxTop;
        const inH = cellH - bxTop - bxBot;
        // .dk-box-e is display:none on 11 of the 14 variants; only these three
        // paint a glyph, at 5cqw, and only they get one in the file. top-circle
        // is the exception twice over: its glyph is 4cqw inside an 8cqw accent
        // DISC (with a 0.8cqw accent-16% halo), and the card centres everything.
        const alignBox: "left" | "right" | "center" = disc ? "center" : alignStart;
        const glyphH = showGlyph ? (disc ? Math.min(8 * CQW_IN, inH * 0.34) : Math.min(5 * CQW_IN, inH * 0.3)) : 0;
        if (disc) {
          const dX = inX + (inW - glyphH) / 2, halo = 0.8 * CQW_IN;
          sl.addShape("ellipse", { x: dX - halo / 2, y: inY - halo / 2, w: glyphH + halo, h: glyphH + halo, fill: { type: "none" }, line: { color: mixHex(th.accent, th.base, 16), width: Math.round(halo * 72 * 10) / 10 } } as never);
          sl.addShape("ellipse", { x: dX, y: inY, w: glyphH, h: glyphH, fill: { color: th.accent } } as never);
          sl.addText(it.emoji || "✨", { ...baseText, color: onAccent, x: dX, y: inY, w: glyphH, h: glyphH, fontSize: pt(4 * glyphH / (8 * CQW_IN)), align: "center", valign: "middle" } as never);
        } else if (showGlyph) {
          sl.addText(it.emoji || "✨", { ...baseText, color: th.accentInk, x: inX, y: inY, w: inW, h: glyphH, fontSize: pt(5 * glyphH / (5 * CQW_IN)), align: alignStart, valign: "middle" } as never);
        }
        // top-circle's gap is --dk-sp + the same 0.8cqw halo bleed.
        const tY = inY + (showGlyph ? glyphH + (disc ? 2.4 : 1.6) * CQW_IN : 0);
        const avail = inH - (tY - inY);
        if (quoteV) {
          // quote/bubble INVERT the pair: .dk-box-b is order 1 (the quotation —
          // --dk-ink, weight 600, line-height 1.45) and .dk-box-t is order 2
          // (the attribution — --dk-accent-ink, a 1cqw margin above it). Both
          // sit at --dk-fs-body, so the ramp's 2.9/2.3 title-over-body hierarchy
          // does NOT apply here and cardPair is the wrong tool: the export was
          // printing the attribution first, in the wrong colour, a ramp step
          // louder than the quotation it credits.
          const qGap = bxPairGap;   // .dk-box-c's --dk-sp-0 + the title's 1cqw
          const qTh = Math.min(avail * 0.32, pt(2.3) * 1.25 / 72 + 0.1);
          const qBh = Math.max(0.3, avail - qTh - qGap);
          if (it.body) sl.addText(rt(it.body), { ...baseText, color: th.ink, x: inX, y: tY, w: inW, h: qBh, fontSize: fitFs(bxFs, inW, qBh, [it.body], 1.45), fit: "shrink", bold: true, align: alignStart, lineSpacingMultiple: lsm(1.45) } as never);
          sl.addText(rt(it.title), { ...baseText, color: th.accentInk, x: inX, y: tY + qBh + qGap, w: inW, h: qTh, fontSize: fitFs(pt(2.3), inW, qTh, [it.title], 1.25), bold: true, align: alignStart } as never);
        } else {
          const [tFs, tH, bFs] = cardPair(inW, avail, bxPairGap, it.title, it.body, bxFs);
          sl.addText(rt(it.title), { ...baseText, color: th.ink, x: inX, y: tY, w: inW, h: tH, fontSize: tFs, bold: true, align: alignBox });
          const bY = tY + tH + bxPairGap, bH = avail - tH - bxPairGap;
          if (it.body) sl.addText(rt(it.body), { ...baseText, color: th.ink2, x: inX, y: bY, w: inW, h: bH, fontSize: bFs, fit: "shrink", align: alignBox, lineSpacingMultiple: lsm(lhBody) } as never);
        }
      });
    } else if (s.layout === "steps") {
      // steps is a first-class picker layout (PresentationStudio.tsx:695) with
      // six named variants, and it had NO branch: all six fell into the catch-all
      // and exported as a flat bulleted list — the same state the boxes preamble
      // above describes ending for another family, in the same file where the
      // structurally IDENTICAL numbered layout exports as real cards.
      // .dk-steps is a flex COLUMN of rows (presentation.css:3849-3851): a 6cqw
      // accent disc carrying a 3cqw/800 numeral under a 0.4cqw halo — the SAME
      // object as .dk-item-n, per that rule's own comment — then the title/body
      // pair. Four of the six variants are that row at a different width or
      // offset, and the taper is a function of the item COUNT rather than the DOM
      // index (:3888-3896, which is why --dk-tap is `span / (n - 1)`); the other
      // two restyle the row itself. Everything is addShape + addText, so a steps
      // card stays fully editable in PowerPoint.
      if (s.title) sl.addText(rt(s.title), { ...baseText, x: xStart(TEXT_X, TEXT_W), y: 0.6, w: TEXT_W, h: 1.15, fontSize: headFs(s.title, TEXT_W, 1.15), ...headLsm, bold: true, align: alignStart });
      if (s.title) keyline(xStart(TEXT_X, TEXT_W), TEXT_W, 1.75, 1.9);
      const items = (s.items || []).slice(0, 6);
      const n = Math.max(1, items.length);
      const sv = s.variant || "steps";
      // pyramid/funnel are the shaped pair: centred pills, no badge, ink body,
      // and a 0.3cqw internal gap the CSS keeps off the ramp on purpose
      // (:3946-3949 — --dk-sp-0 "would nearly treble it" on the variant with the
      // least height to spare).
      const taper = sv === "pyramid" || sv === "funnel";
      const boxed = sv === "box-steps" || taper;
      const arrows = sv === "arrow-steps";
      const stGap = taper ? SP : SP_2;
      const gy = 1.9, gx = TEXT_X + TXT_INS, gw = TEXT_W - 2 * TXT_INS, gh = H - gy - 0.7;
      const stFs = listFontSize(pt(2.3), items.map(itemText), 1, { rtl });
      const badge = taper ? 0 : 6 * CQW_IN;
      const padIn = boxed ? (taper ? SP_2 : 2.6 * CQW_IN) : 0;
      const padBl = boxed ? (taper ? SP : 2.2 * CQW_IN) : 0;
      const pairGap = taper ? 0.3 * CQW_IN : SP_0;
      // Row height from CONTENT, capped at the band's share and centred in it —
      // .dk-steps is a content-height column inside the same non-growing .dk-fit
      // the icons and boxes grids sit in, so it must not be stretched to the frame
      // either.
      // Measured against the NARROWEST row the variant produces (the pyramid's
      // apex, the funnel's tail, the staircase's last tread), because the rows
      // share one height and the tightest one is what has to fit in it.
      const stMinW = sv === "pyramid" ? gw * 0.42 : sv === "funnel" ? gw * 0.36 : sv === "staircase" ? gw - 40 * CQW_IN : gw;
      const stTw = Math.max(0.5, stMinW - 2 * padIn - (taper ? 0 : badge + SP_2));
      const stLines = (t: string | undefined, fs: number) => {
        if (!t) return 0;
        const perLine = Math.max(6, Math.floor(((stTw - 2 * TXT_INS) * 72) / (fs * 0.5)));
        return Math.max(1, Math.ceil(stripMarkers(t).length / perLine));
      };
      const stNat = items.reduce((m, it) => Math.max(m,
        2 * padBl
        + (stLines(it.title, pt(2.9)) * pt(2.9) * lhSnug) / 72 + 0.1
        + pairGap
        + (stLines(it.body, stFs) * stFs * lhBody) / 72), badge + 2 * padBl);
      const rowH = Math.min((gh - (n - 1) * stGap) / n, stNat);
      const stTop = gy + Math.max(0, (gh - (n * rowH + (n - 1) * stGap)) / 2);
      items.forEach((it, ci) => {
        const cy = stTop + ci * (rowH + stGap);
        // Apex 42% → base 100% for pyramid, 100% → 36% for funnel, and a
        // staircase that spends its full 40cqw of tap whatever n is.
        const step = n <= 1 ? 0 : ci / (n - 1);
        const rw = sv === "pyramid" ? gw * (42 + step * 58) / 100
          : sv === "funnel" ? gw * (100 - step * 64) / 100
          : sv === "staircase" ? gw - step * 40 * CQW_IN
          : gw;
        // The staircase indents from the READING edge (margin-inline-start), so
        // under RTL the row's left edge is pinned and its right edge walks in.
        const rx = taper ? gx + (gw - rw) / 2 : rtl ? gx : gx + (gw - rw);
        if (sv === "box-steps") sl.addShape("roundRect", { x: rx, y: cy, w: rw, h: rowH, fill: { color: mixHex(th.accent, th.base, 10) }, rectRadius: R_3 } as never);
        if (taper) sl.addShape("roundRect", { x: rx, y: cy, w: rw, h: rowH, fill: { color: mixHex(th.accent, th.base, 16) }, rectRadius: R_2 } as never);
        const bX = rtl ? rx + rw - padIn - badge : rx + padIn;
        // .dk-step is align-items: flex-start; box-steps alone centres its row.
        const bY = sv === "box-steps" ? cy + (rowH - badge) / 2 : cy + padBl;
        if (!taper) {
          // arrow-steps squares the badge off to a 1cqw radius (:3929); every
          // other variant keeps the disc. steps-icons swaps the accent fill for a
          // 14% tint and the numeral for the item's own emoji in ink (:3943 and
          // PresentationStudio.tsx:2884), which is the only thing that variant is.
          const iconV = sv === "steps-icons";
          const shape = arrows ? "roundRect" : "ellipse";
          const halo = 0.4 * CQW_IN;
          sl.addShape(shape, { x: bX - halo / 2, y: bY - halo / 2, w: badge + halo, h: badge + halo, fill: { type: "none" }, line: { color: mixHex(th.accent, th.base, 18), width: Math.round(halo * 72 * 10) / 10 }, ...(arrows ? { rectRadius: 1 * CQW_IN } : {}) } as never);
          sl.addShape(shape, { x: bX, y: bY, w: badge, h: badge, fill: { color: iconV ? mixHex(th.accent, th.base, 14) : th.accent }, ...(arrows ? { rectRadius: 1 * CQW_IN } : {}) } as never);
          sl.addText(iconV && it.emoji ? it.emoji : String(ci + 1), { ...baseText, color: iconV ? th.ink : onAccent, x: bX, y: bY, w: badge, h: badge, fontSize: pt(3), bold: true, align: "center", valign: "middle" } as never);
          // The ::after chevron, absolutely positioned INTO the row gap and
          // centred on the badge's own centre line (:3930-3941). n rows produce
          // n-1 transitions, so the last one draws none.
          if (arrows && ci < items.length - 1) {
            sl.addText("↓", { ...baseText, color: th.accentInk, x: bX + badge / 2 - 1.5 * CQW_IN, y: cy + rowH, w: 3 * CQW_IN, h: stGap, fontSize: pt(3), lineSpacingMultiple: lsm(1), bold: true, align: "center", valign: "middle" } as never);
          }
        }
        const tX = taper ? rx + padIn : rtl ? rx + padIn : rx + padIn + badge + SP_2;
        const tW = rw - 2 * padIn - (taper ? 0 : badge + SP_2);
        const alignStep: "left" | "right" | "center" = taper ? "center" : alignStart;
        const availS = rowH - 2 * padBl;
        const [stTFs, stTh, stBFs] = cardPair(tW, availS, pairGap, it.title, it.body, stFs);
        sl.addText(rt(it.title), { ...baseText, color: th.ink, x: tX, y: cy + padBl, w: tW, h: stTh, fontSize: stTFs, lineSpacingMultiple: lsm(lhSnug), bold: true, align: alignStep } as never);
        // .dk-step-b is --dk-ink-2, except on the two shaped variants, which raise
        // it to full ink because the pill's own tint is already carrying the step.
        if (it.body) sl.addText(rt(it.body), { ...baseText, color: taper ? th.ink : th.ink2, x: tX, y: cy + padBl + stTh + pairGap, w: tW, h: Math.max(0.2, availS - stTh - pairGap), fontSize: stBFs, fit: "shrink", align: alignStep, lineSpacingMultiple: lsm(lhBody) } as never);
      });
    } else {
      // bullets / items / closing — also the CATCH-ALL for any layout
      // (cycle / future ones): render whatever content the slide
      // actually carries (body, bullets, items) so nothing is silently dropped.
      // Every OTHER branch above is reached only when s.layout is the specific
      // image layout it draws for; this one is reached for layouts that are
      // NOT image layouts too (cycle, any future addition), so it needs its
      // own IMAGE_LAYOUTS check — without it a cycle card that still carries
      // stale image data (see IMAGE_LAYOUTS above) exported a side picture the
      // studio never paints for that layout.
      const side = !!img && !hero && IMAGE_LAYOUTS.has(s.layout);
      // Rebalanced image-split: text gets the DOMINANT column (~1.42fr : 1fr,
      // text ~58%) and the side image is a calmer 3/2 LANDSCAPE crop instead of a
      // tall portrait — mirrors the .dk-card grid + .dk-card-img redesign.
      const sImgIw = 4.6;        // 3/2 landscape width on the image column
      const textW = side ? 6.6 : TEXT_W;
      // Image side is VISUAL (matches the on-screen .dk-card, which is forced LTR
      // and keyed off slide.imageSide) — NOT locale. Default right; text opposite.
      const sImgRight = s.imageSide !== "left";
      const sTextX = !side ? xStart(TEXT_X, textW) : (sImgRight ? TEXT_X : sImgIw + 1.3);
      // Closing is not a bullets card: .dk-slide[data-layout="closing"] .dk-h is
      // 4.8cqw, a full ramp step above the 4.2cqw every other content heading
      // spends, and it carries a send-off rule the cover's identical .dk-rule
      // already gets. Exported at headFs with no bar, the deck ended on a slide
      // indistinguishable from the bullets card before it.
      const closing = s.layout === "closing";
      // closing's heading declares its own 1.12 leading (presentation.css:2542),
      // a step tighter than --dk-lh-snug because it is set a ramp step larger.
      const hLh = closing ? 1.12 : lhSnug;
      const hFs = closing ? fitFs(pt(4.8), textW, 1.15, [s.title], hLh) : headFs(s.title, textW, 1.15);
      sl.addText(rt(s.title), { ...baseText, x: sTextX, y: 0.6, w: textW, h: 1.15, fontSize: hFs, lineSpacingMultiple: lsm(hLh), bold: true, align: alignStart });
      // The ::after send-off bar: 12cqw × 0.6cqw, sitting in the gap between the
      // heading box and the content block. A SHAPE, so it is placed at the glyph
      // edge (box + lIns) rather than the box edge, and mirrored by hand on an
      // Arabic deck — PPTX coordinates have no auto-mirror.
      const barW = 12 * CQW_IN;
      if (closing) sl.addShape("rect", { x: rtl ? sTextX + textW - TXT_INS - barW : sTextX + TXT_INS, y: 1.78, w: barW, h: 0.6 * CQW_IN, fill: { color: th.accent } });
      // The .dk-h keyline is excluded on closing by the CSS's own :not() chain —
      // closing already carries the send-off bar above, and two rules under one
      // heading is the doubling presentation.css:2524 removed by hand.
      if (!closing) keyline(sTextX, textW, 1.75, 1.85, side ? CARD_TEXT_CQW : 100);
      const lines: Run[] = [];
      // The PARAGRAPH texts behind `lines` — one entry per paragraph, so the
      // size math still counts paragraphs (a bold marker splits a paragraph into
      // several runs, which must not read as several lines).
      const paras: string[] = [];
      // Every list on screen is a flex column with a gap, and this box emitted no
      // paragraph spacing at all — an exported bullet pitch measured ~36% tighter
      // than the deck the user approved. OOXML says it with spcBef, in POINTS
      // (pptxgen.cjs.js:5834), on every paragraph AFTER the first: a leading
      // spcBef would push the whole block down rather than space it. `gaps` is how
      // many were actually spent, because that height has to come out of the
      // fitter's budget below.
      // The gap itself is NOT a flat --dk-sp-2. It is the density bucket's rung of
      // the ramp this list's own container declares (see listGapIn), which needs
      // the block's texts — so they are computed here rather than after the loop
      // that spends them. Inside a split-image card the list sits in
      // .dk-card-text, which re-declares the whole ramp against the column.
      // closing overrides both: `.dk-slide[data-layout="closing"] .dk-bullets`
      // pins the gap at --dk-sp (presentation.css:2509) at a specificity no
      // density bucket reaches.
      const bodyTexts = [
        ...(s.body ? [s.body] : []),
        ...(s.bullets || []),
        ...(s.items || []).map(itemText),   // ONE entry per item, as densityProps counts them
      ];
      // ── The Bullets family is five lists, not one ────────────────────────────
      // .dk-bullets carries data-variant on the bullets card
      // (PresentationStudio.tsx:2599) and presentation.css:3925-3956 gives each
      // picker tile a different list — a smaller type on a pinned rhythm, a →
      // marker, a rounded square, a bigger disc, or a numbered process diagram.
      // The export read s.variant here for ONE thing (cycle's emoji, below) and
      // shipped all five as the same 0x2022 disc.
      // NOT on `closing`: it stamps the same attribute, but every closing rule
      // out-specifies the variant block — its `li` font-size is (0,3,1) against
      // small's (0,2,1), its gap (0,3,0) against (0,2,0), and its accent-dash
      // ::before (0,3,2) against (0,2,1) — so a closing card is the base list in
      // both renderers and must stay that way here.
      const bVar = s.layout === "bullets" && !closing ? (s.variant || "") : "";
      // `small` and `process` pin their own rhythm at a specificity no density
      // bucket reaches (--dk-sp and a flat 2.2cqw), which is why the stylesheet
      // declares the bucket rules BEFORE the variant block. Pinned is not
      // slide-level, though: on a split-image card the list is inside
      // .dk-card-text, which re-declares the ramp against the column (--dk-sp
      // becomes 2.78cqw of it) and shrinks the bare 2.2cqw literal with it. Read
      // off the slide, an image-bearing `small` card exported 1.19x and a
      // `process` one 2.06x too loose — the same conversion the listGapIn arm
      // below and caFs further down both already take. Closing pins --dk-sp the
      // same way and is in IMAGE_LAYOUTS, so it takes the same rung.
      const bRamp = side ? RAMP_CARD_TEXT : RAMP_SLIDE;
      const bShare = side ? CARD_TEXT_CQW : 100;
      // The bucket has to be measured against the same per-line budget the
      // screen's density is: caFs spends SPLIT_TEXT_CHARS on a split card, so the
      // gap must too, or the export picks its rung off a different curve than the
      // size sitting on it.
      const bDens = { rtl, ...(side ? { chars: SPLIT_TEXT_CHARS } : {}) };
      const caGap = closing || bVar === "small" ? Math.round(bRamp[0] * (bShare / 100) * CQW_IN * 1000) / 1000
        : bVar === "process" ? Math.round(2.2 * (bShare / 100) * CQW_IN * 1000) / 1000
        : listGapIn(bodyTexts, bRamp, bShare, 1, bDens);
      let gaps = 0;
      const line = (v: string | undefined, o: Record<string, unknown>) => {
        if (!v) return;
        // An item's BODY is the same card as the title above it, not the next row
        // of the list, so it opts out by passing its own paraSpaceBefore.
        const spaced = lines.length > 0 && o.paraSpaceBefore === undefined;
        if (spaced) gaps++;
        para(lines, v, spaced ? { ...o, paraSpaceBefore: caGap * 72 } : o);
        paras.push(v);
      };
      // Lead/intro paragraph: only the layouts that render it on screen carry it
      // into the .pptx — bullets shows it as dk-lead; cycle shows it only in the
      // "hub" variant (the centre label). boxes/steps/closing/non-hub-cycle hide
      // subtitle on screen (and are seeded with a placeholder "Core idea"), so
      // emitting it there would inject phantom text.
      // It is its OWN box, not the first run of the shared one: .dk-lead is
      // --dk-fs-lead (3.0cqw) at --dk-lh-body with no font-style (presentation.css
      // :2094), and as a run it inherited the block's single caFs — a ramp step
      // DOWN from the body it introduces, collapsing the 1.30:1 lead/bullets
      // hierarchy to 1.00:1 — while carrying a synthetic italic the stylesheet
      // never asks for, which on an Arabic deck is a fake slant applied to naskh.
      const lead = s.subtitle && (s.layout === "bullets" || (s.layout === "cycle" && s.variant === "hub")) ? s.subtitle : "";
      let leadH = 0;
      if (lead) {
        const leadFs = fitFs(pt(3.0), textW, 1.9, [lead], lhBody);
        const perLine = Math.max(6, Math.floor(((textW - 2 * TXT_INS) * 72) / (leadFs * 0.5)));
        const rows = Math.max(1, Math.ceil(stripMarkers(lead).length / perLine));
        // Capped at 40% of the content band: the lead introduces the list, it does
        // not replace it, and an over-long subtitle must not starve the bullets
        // under it (the screen caps it too — max-width: min(94%, 62ch)).
        leadH = Math.min(1.9, (6.85 - 1.85) * 0.4, (rows * leadFs * lhBody) / 72 + 0.1);
        sl.addText(rt(lead), { ...baseText, color: th.muted, x: sTextX, y: closing ? 2.0 : 1.85, w: textW, h: leadH, fontSize: leadFs, align: alignStart, lineSpacingMultiple: lsm(lhBody) } as never);
      }
      line(s.body, { color: th.ink });
      // The closing send-off restyles the marker on this layout alone: an accent
      // DASH, not a disc (presentation.css:2537-2539 — a 2.4cqw x 0.34cqw accent
      // bar), and the stylesheet's own note at :2514-2520 says the tonal step down
      // "is carried by weight (500) and by the dash marker, not by ink". The SHAPE
      // is the half of that a bullet glyph can carry, so it carries it — an en
      // dash, which is what the CSS draws. The accent COLOUR cannot come along:
      // pptxgenjs emits no <a:buClr>, so every bullet glyph in this file inherits
      // its paragraph's ink (the base .dk-bullets marker at :2710 is an accent
      // disc with an accent halo and has the same limit). Drawing the dashes as
      // real accent shapes would need per-paragraph baselines out of a
      // centre-anchored box, i.e. a guess, and a mis-registered mark reads worse
      // than a correctly placed one in the wrong colour.
      // Variant markers, same limit and same reasoning as the closing dash above:
      // the SHAPE is the half a bullet glyph can carry, so it carries it.
      //   arrow      → U+2192, mirrored to U+2190 under RTL exactly as
      //                presentation.css:3937 mirrors `content`.
      //   solid-box  → U+25AA, the nearest glyph to a 0.46em rounded square.
      //   process    → a real <a:buAutoNum>, which is what OOXML has for a
      //                numbered list and what PowerPoint round-trips. The CSS
      //                draws a bare numeral inside a 4cqw accent disc; the disc
      //                cannot come along for the reason the accent dash cannot,
      //                and pptxgenjs's writer reads `bullet.style` for the
      //                autonum scheme while its own types expose `numberType`,
      //                so the marker is OOXML's default arabicPeriod ("1.").
      //                A numbered list that numbers beats a diagram exported as
      //                undifferentiated prose.
      //   large      → not expressible: pptxgenjs hard-codes <a:buSzPct
      //                val="100000"/> (pptxgen.cjs.js:5860), so a 0.62em marker
      //                and the base 0.5em one are the same glyph at the same
      //                relative size. Left on the base disc knowingly.
      const bulletCode = closing ? "2013"
        : bVar === "arrow" ? (rtl ? "2190" : "2192")
        : bVar === "solid-box" ? "25AA"
        : "2022";
      const bulletOpt = bVar === "process" ? { type: "number" } : { code: bulletCode };
      for (const b of s.bullets || []) line(b, { bullet: bulletOpt, color: th.ink });
      // The per-item glyph is HIDDEN on screen for most of the families that land
      // here: cycle paints one on every variant EXCEPT the two that number the
      // nodes instead (PresentationStudio.tsx:2371). Since both the seed items and
      // the `+` button always attach an emoji, exporting it unconditionally put
      // 🚀🎯💡 on plain corporate decks that never showed a glyph — decoration the
      // slide did not have, which is the WYSIWYG break users forgive least.
      // (steps has its own branch now and never reaches here, so its
      // steps-icons arm is gone with it.)
      const emojiVariant = s.layout === "cycle" ? !["cycle", "ring"].includes(s.variant || "") : false;
      for (const it of s.items || []) {
        const itTitle = (emojiVariant && it.emoji ? it.emoji + "  " : "") + (it.title || "");
        line(itTitle, { bullet: { code: "2022" }, color: th.ink, bold: true });
        // No fontSize here: this is the ONE body line in the file that still
        // pinned a hand-typed 13pt, so a boxes/steps/cycle item body printed at
        // 13 beside the bullets above it at the shared caFs (~22pt) — the card's
        // own supporting copy read as a footnote. Dropping it lets the paragraph
        // inherit the box size like every other line in this block.
        // The INDENT is not indentLevel. pptxgenjs does emit `lvl="1"`, but three
        // branches later it stamps `indent="0" marL="0"` on any paragraph with no
        // bullet (pptxgen.cjs.js:5882-5884, "FIX: ISSUE#589"), and an explicit
        // marL overrides the list style lvl2pPr would have supplied — so the
        // child landed flush left, 0.375in to the LEFT of its own parent's text,
        // at the same x as the parent's bullet glyph. The hierarchy read
        // backwards. A zero-width bullet char takes the bulleted branch instead,
        // which emits the same marL=27pt the parent has, so the child's text edge
        // lands exactly under the parent's with no glyph drawn.
        line(it.body, { color: th.muted, bullet: { characterCode: "200B" }, paraSpaceBefore: 0 });
      }
      // One shared MEDIUM size for the whole content block, computed from the
      // longest line so a long bullet/body wraps gracefully instead of any single
      // line going microscopic, then shrunk to the real box height by fitFs.
      // The lead is NO LONGER in this measure: it is its own box at its own size
      // above, so counting it here would size the bullets off a line that is not
      // in their block. (bodyTexts is built above the paragraph loop, because the
      // gap between those paragraphs comes off the same measure.)
      // `small` is a real 0.86 step on the body token
      // (presentation.css:3926), not a marker change: emitting the base size
      // here shipped 16% more type into the same box, which then drove fitFs to
      // claw it back by a per-slide amount, so the two renderers disagreed about
      // size AND rhythm on the same card.
      // Both split-image corrections, which this box was the last one missing.
      // Inside .dk-card-text the body token is re-declared at 4cqw of a 48.47cqw
      // column = 1.939cqw of slide (presentation.css:2339), and the per-line
      // budget is SPLIT_TEXT_CHARS, not the full-width 46 — the exact pair the
      // gap on the line above already spends through RAMP_CARD_TEXT, and the
      // exact pair the heading on the same card spends at :1365. Passing the
      // slide's 2.3 with a 46-character budget was +18.6% on the base and up to
      // +17.6% on the density factor, ~1.39x compounded, which fitFs then clawed
      // back by a different amount per slide — so an image-bearing bullets deck
      // had no consistent body size at all, and its heading:body ratio came out
      // 1.264:1 against the screen's 1.765:1.
      const caFs = Math.round(listFontSize(pt(side ? 4 * CARD_TEXT_CQW / 100 : 2.3), bodyTexts, 1, bDens) * (bVar === "small" ? 0.86 : 1) * 10) / 10;
      // The lead takes its height off the top of the block and spends --dk-sp-2
      // (its own margin-bottom) between itself and the first bullet.
      const contentY = (closing ? 2.0 : 1.85) + (leadH ? leadH + SP_2 : 0);
      const contentH = 6.85 - contentY;
      // The paragraph gaps are real height, so the fitter has to be told about
      // them or the list overflows the box by exactly what the spacing just added.
      if (lines.length) sl.addText(lines as never, { ...baseText, x: sTextX, y: contentY, w: textW, h: contentH, fontSize: fitFs(caFs, textW, contentH - gaps * caGap, paras, lhBody, BULLET_MARL), fit: "shrink", align: alignStart, lineSpacingMultiple: lsm(lhBody) } as never);
      if (side && img) {
        // 16:9 landscape, matching .dk-card-img's declared aspect-ratio (which
        // matches the generator's 1280x720). Height-matched toward the text
        // column, vs the old tall 5.5in portrait that left floating dead space.
        // PAD_X, not a literal 0.7: the picture was the only element on the slide
        // that did not sit on the margin every other block respects.
        const iw = sImgIw; const ih = iw * 9 / 16;
        const ix = sImgRight ? W - iw - PAD_X : PAD_X;
        sl.addImage(coverImg(img, ix, (H - ih) / 2, iw, ih, alt) as never);
        frame(ix, (H - ih) / 2, iw, ih);
      }
    }

    // ── Apply contentAlign to the block the branch just drew ─────────────────
    // Layout DEFAULTS, read off the stylesheet: .dk-slide centres by default
    // (presentation.css:1556); title/section anchor to the block end (:2372,
    // :2447) and closing to the block start (:2488). A slide that has not chosen
    // an alignment — or that chose its own layout's default — is offset by
    // exactly 0, so every deck that exports correctly today is untouched. Only
    // the DELTA between two anchors is applied, never an absolute target: the
    // per-branch y values are hand-tuned against the screen and must not be
    // re-derived from a measured block.
    // The free space is the frame less the block less the two --dk-pad-y edges,
    // which is precisely what justify-content distributes on .dk-slide.
    const alignDefault: "top" | "center" | "bottom" =
      s.layout === "title" || s.layout === "section" ? "bottom" : s.layout === "closing" ? "top" : "center";
    const wantAlign = s.contentAlign || alignDefault;
    if (wantAlign !== alignDefault) {
      let blockTop = Infinity, blockBot = -Infinity, measurable = true;
      for (let k = contentStart; k < draws.length; k++) {
        const o = draws[k].o;
        const oy = o && typeof o.y === "number" ? o.y : NaN;
        const oh = o && typeof o.h === "number" ? o.h : NaN;
        if (!isFinite(oy) || !isFinite(oh)) { measurable = false; break; }
        if (oy < blockTop) blockTop = oy;
        if (oy + oh > blockBot) blockBot = oy + oh;
      }
      const free = H - (blockBot - blockTop) - 2 * PAD_Y;
      if (measurable && blockBot > blockTop && free > 0) {
        const at = (a: string) => (a === "top" ? 0 : a === "center" ? free / 2 : free);
        // Clamped to the frame: a shift is a composition choice, never a reason
        // to push a box off the slide.
        const dy = Math.max(-blockTop, Math.min(H - blockBot, at(wantAlign) - at(alignDefault)));
        if (Math.abs(dy) > 0.005) {
          for (let k = contentStart; k < draws.length; k++) {
            const o = draws[k].o as { y: number };
            o.y += dy;
          }
        }
      }
    }

    if (i > 0) {
      // "12 / 24" is a bidi-neutral counter, not Arabic prose: under rtlMode the
      // two numbers swap and the presenter reads "24 / 12" mid-talk. Force LTR
      // exactly as the brand badge does below.
      // .dk-pagenum is --dk-fs-caption (1.65cqw) in --dk-ink-2, not a private
      // 10pt — the last footer that had not been put on the one ramp, and the
      // only one with a real on-screen counterpart to mirror. 15.8pt is a 0.22in
      // line inside the 0.3in box, and ~0.77in wide at "12 / 24" inside 1.1in.
      // ink-2 IS the CSS recipe (ink 62% over base); a hero slide keeps the pale
      // heroMuted, since ink-2 would vanish into the photo scrim.
      // valign: both footer elements are 0.3in boxes at the same y, and a PPTX
      // text box anchors CENTRED by default (pptxgen.cjs.js:2643) — so a 15.8pt
      // counter and a 9pt badge centred in identical boxes sit on two different
      // baselines, ~2.4pt apart, on every slide in the deck. Anchoring both to the
      // box BOTTOM puts them on one shared line instead.
      // It does NOT mirror on an Arabic deck. .dk-pagenum sets `inset-inline-end:
      // var(--dk-pad-x)` and `direction: ltr` in the SAME rule (presentation.css
      // :2834, :2853), and an inset-inline-* resolves against the element's own
      // direction — so the on-screen foot stays physically RIGHT in both scripts.
      // The export mirrored it to x 0.40in on 20 of 21 slides of an Arabic deck:
      // an 11.3in displacement on a 13.33in slide, in the file the customer
      // forwards. `lang` is en-US for the same reason rtlMode is false — "12 / 21"
      // is Latin by construction and was shipping tagged ar-SA.
      // x is the mirror of TEXT_X, not a hand-typed 1.5in. `.dk-pagenum` pins
      // `inset-inline-end: var(--dk-pad-x)` (presentation.css:3118), so the
      // counter's glyph edge is the same 12.400in every title, keyline and card
      // is aligned to. `W - 1.5` put the box's right edge at 12.933 and, with
      // OOXML's 0.1in rIns, the glyph at 12.833 — 0.433in outside the column, 46%
      // of the whole safe margin, on every slide of the deck. This is the last
      // survivor of the eight hand-typed insets the PAD_X preamble above records
      // deleting, and the one footer element with a real on-screen counterpart to
      // mirror. The block axis is left as it is: at 0.05in it is inside the noise,
      // and both footer marks share this y so that they share one baseline.
      sl.addText(`${i + 1} / ${deck.slides.length}`, { ...baseText, color: hero ? heroMuted : th.ink2, rtlMode: false, lang: "en-US", x: W - TEXT_X - 1.1, y: H - 0.5, w: 1.1, h: 0.3, fontSize: pt(1.65), align: "right", valign: "bottom" } as never);
    }
    // "Made with Poly AI Assistant" — the opposite corner from the page number, which now
    // holds the physical RIGHT in both scripts, so this holds the physical LEFT in
    // both and the two marks stop stacking in one corner with the other bare.
    // Latin brand text, so rtlMode is forced off and the run is tagged en-US even
    // on Arabic decks — otherwise a screen reader announces it in Arabic and
    // PowerPoint proofs it against an Arabic dictionary.
    // Deliberately NOT converted to pt(): unlike .dk-pagenum this badge has no
    // on-screen element to mirror, and it is watermark chrome that must stay
    // quieter than the deck's own smallest type, not join its ramp.
    if (badge) {
      sl.addText("Made with Poly AI Assistant", { ...baseText, color: heroMuted, rtlMode: false, lang: "en-US", x: 0.4, y: H - 0.5, w: 2.3, h: 0.3, fontSize: 9, align: "left", valign: "bottom" } as never);
    }
    // Presenter notes are a plain-text surface in OOXML (addNotes takes no run
    // array), so the markers have to come OFF — a presenter mid-talk was reading
    // `**42%**` off the notes pane.
    if (s.notes) sl.addNotes(stripMarkers(s.notes));
    // Buffered call order IS z-order, so the replay is a straight walk.
    for (const d of draws) d.run();
  }

  await pptx.writeFile({ fileName: `${safeName(deck.title)}.pptx` });
  return imgFailures;
}

// ── Invisible text layer (PDF only) ─────────────────────────────────────────
// Until this existed, every page of every PDF this module produced was a single
// DCTDecode JPEG plus ONE text operator — the badge. A 21-page deck shipped 21
// text-showing operators and all 21 of them were "Made with Poly AI Assistant": nothing
// in the deck was selectable, searchable or copyable, and the PPTX was the only
// export a reader could quote from. This draws the deck's own words back over
// the raster in PDF text rendering mode 3 (invisible) — which is exactly what a
// scanner's OCR layer is. Mode 3 paints no fill and no stroke, so the page looks
// identical to the byte, and Ctrl-F, copy/paste and text extraction start
// working.
//
// WHAT IT IS NOT, so it does not get reported as more than it is: this is not a
// vector export. Every page is still a JPEG at 192/144 DPI, the file does not
// shrink, print quality is unchanged, and there is still no /StructTreeRoot —
// jsPDF 2.5.2 has no tagged-PDF API at all, so real accessibility STRUCTURE is a
// separate project, not a flag away. A screen reader gets correctly-ordered
// text here, not a heading tree.
//
// TWO SCRIPTS, TWO FACES, AND NOTHING ELSE. jsPDF's built-in fonts are
// WinAnsiEncoded, and it emits a /ToUnicode CMap — the thing that makes text
// EXTRACTABLE rather than merely drawable — only on the embedded-TTF path. So
// Latin rides the built-ins and Arabic rides the one embedded TTF this repo
// ships (public/fonts/NotoNaskhArabic-Regular.ttf, SIL OFL), loaded on demand
// by loadArabicFont and registered per document. The face is NEVER DRAWN — mode
// 3 — so it is chosen for coverage and licence, not to match the deck's IBM Plex
// Sans Arabic; it exists to supply the CMap.
//
// Their coverage is nearly disjoint — the shipped naskh carries 15 of the 95
// printable ASCII codepoints (space ! , . 0-9 :) and NO letter — so a visual
// line is cut into script runs before it is emitted, and each run is placed at
// its own measured x. That is what keeps the Latin brand name inside an Arabic
// headline. A run in a script NEITHER face covers — CJK, an emoji-only line —
// is still dropped: identical pixels, no mojibake, and the reader gets nothing
// rather than garbage.
//
// WHY LINE BOXES AND NOT ELEMENTS. An element rect is a PARAGRAPH rect; a
// wrapped heading is three visual lines inside one of them. One Tj per element
// would put every line of a paragraph on the first line's baseline, so selection
// would sit over the wrong rows and `pdftotext -layout` would collapse the
// deck's structure. Range rects per character give the real line boxes,
// including whatever `text-wrap: balance` and `hyphens` decided.
//
// IT ADDS NOTHING TO THE --dk-fit LOOP, which is the invariant this could most
// easily have broken. No DOM write, no ResizeObserver, no new measurement of the
// deck's layout: it reads rects the browser has already computed, ONCE per page,
// on a layout that is settled (fonts ready + images decoded + two rAFs, which
// both callers do before calling downloadPdf) and about to be thrown away.
//
// COST, AND WHY IT IS CHEAP — this one is conditional, so read it before
// editing: one getBoundingClientRect per CHARACTER, ~1200 on a dense bullets
// card, against a 300-800ms raster for the same page. It is single-digit
// milliseconds ONLY because nothing writes to the DOM between the reads. Put a
// single style write inside this walk and it becomes 1200 forced reflows a page.
const PX_MM = 25.4 / 96;   // exact, not a calibration: a CSS px IS 1/96in.
// Codepoints ABOVE U+00FF that jsPDF's core fonts still round-trip — it maps
// this block to WinAnsi itself on the way out (dist/jspdf.es.js:24078-24079).
// The `/^[\x20-\xFF]*$/` test this file uses elsewhere (placeholder title,
// outline titles) is stricter than the library actually is, and deck copy is
// made of precisely these characters — curly quotes, en/em dashes, ellipses,
// bullets, the euro sign — including the ones downloadPdf's own quote branch
// writes. Dropping a line over a typographic apostrophe would gut the layer.
const WINANSI_EXTRA = new Set([
  0x0192, 0x02c6, 0x02dc, 0x0152, 0x0153, 0x0160, 0x0161, 0x0178, 0x017d, 0x017e,
  0x2013, 0x2014, 0x2018, 0x2019, 0x201a, 0x201c, 0x201d, 0x201e, 0x2020, 0x2021,
  0x2022, 0x2026, 0x2030, 0x2039, 0x203a, 0x20ac, 0x2122,
]);
function winAnsiSafe(s: string): boolean {
  // for..of iterates CODE POINTS, so an emoji fails this as one character rather
  // than slipping through as two lone surrogates that encode to garbage.
  for (const ch of s) {
    const cp = ch.codePointAt(0) as number;
    if (!((cp >= 0x20 && cp <= 0xff) || WINANSI_EXTRA.has(cp))) return false;
  }
  return true;
}
// Codepoints OUTSIDE its own script that the embedded naskh actually carries,
// read straight out of NotoNaskhArabic-Regular.ttf's cmap (format 4, 1122
// codepoints total): space, `!`, `,`, `.`, the ten digits, `:`, plus NBSP and
// the two guillemets. That is 15 of the 95 printable ASCII codepoints and not
// one letter — no A-Z, no a-z, and none of the WinAnsi extras above, so no
// en/em dash, no curly quote, no ellipsis, no bullet.
//
// It is therefore the exact set that may sit INSIDE an Arabic run without
// becoming a .notdef; every other shared character has to cut the run and ride
// helvetica instead. Re-derive this from the file if the face is ever swapped —
// it is a property of THAT font, not of Arabic.
const AR_FACE_SHARED = new Set([
  0x20, 0x21, 0x2c, 0x2e, 0x3a, 0xa0, 0xab, 0xbb,
  0x30, 0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39,
]);
// Script class of one character, for cutting a visual line into runs. NEUTRAL is
// "either face renders it and either face extracts it", so it never STARTS a
// run — it joins the one in progress, which keeps "MediMind 2.0" and "منصة، ٢"
// each in one piece. Control characters (tab, newline) are neutral because the
// collapse below turns them into a space.
const SC_NEUTRAL = 0, SC_ARABIC = 1, SC_LATIN = 2;
function scriptClass(ch: string): number {
  if (ARABIC_RANGE.test(ch)) return SC_ARABIC;
  const cp = ch.codePointAt(0) as number;
  if (cp < 0x20 || AR_FACE_SHARED.has(cp)) return SC_NEUTRAL;
  return SC_LATIN;
}
// An <a href> the link annotation pass can actually write. Resolved through the
// URL parser rather than taken raw, for two reasons: a relative href has to
// arrive absolute (a PDF has no base URL), and jsPDF writes the URI string
// through pdfEscape with NO UTF-16 re-encoding (dist/jspdf.es.js:10564), so a
// non-ASCII URL would land in the annotation as mojibake. URL serialisation
// punycodes the host and percent-encodes the rest, which is ASCII in every case
// that matters; anything still not ASCII after that is refused rather than
// written wrong. Schemes are the renderer's own set (safeHref,
// PresentationStudio.tsx:379) — `javascript:` and friends must never reach a
// file the customer forwards.
function linkUrl(raw: string): string | null {
  try {
    const u = new URL(raw, document.baseURI);
    if (u.protocol !== "https:" && u.protocol !== "http:" && u.protocol !== "mailto:") return null;
    return /^[\x21-\x7E]+$/.test(u.href) ? u.href : null;
  } catch { return null; }
}
// A line of running text, in px relative to the page node's top-left, already
// post-transform (see fitScale). `fs` is the RENDERED size, `base` the alphabetic
// baseline — not the top of the box. One TextLine is one Tj, and a mixed-script
// visual line is several of them — see flush().
type TextLine = { text: string; x: number; base: number; w: number; fs: number; bold: boolean };
// A hyperlink hit area in the same px space, but a BOX: `y` is the TOP of the
// line, not its baseline, because that is what /Rect is built from.
type LinkRect = { x: number; y: number; w: number; h: number; url: string };
type PageText = { wPx: number; hPx: number; lines: TextLine[]; links: LinkRect[] };
// Font ascent, from an off-DOM canvas keyed on the computed `font` shorthand
// (which includes the size, so the cached value is absolute px). This is a
// FONT-METRIC lookup, not a DOM measurement: the canvas is never inserted, never
// laid out, and cannot perturb the deck. Range rects for text are the inline box
// — font ascent+descent — not the line box, so the baseline is rect.top + ascent
// and NOT rect.bottom or the middle. 0.8em is the classic fallback for engines
// without fontBoundingBoxAscent.
const ASCENT = new Map<string, number>();
let metricCtx: CanvasRenderingContext2D | null | undefined;
function ascentPx(font: string, fsPx: number): number {
  const hit = ASCENT.get(font);
  if (hit !== undefined) return hit;
  let a = fsPx * 0.8;
  try {
    if (metricCtx === undefined) metricCtx = document.createElement("canvas").getContext("2d");
    if (metricCtx) {
      metricCtx.font = font;
      const m = metricCtx.measureText("Hxg");
      if (m.fontBoundingBoxAscent > 0) a = m.fontBoundingBoxAscent;
    }
  } catch { /* no canvas or no metrics — keep 0.8em */ }
  ASCENT.set(font, a);
  return a;
}
// Accumulated transform scale from `page` down to `el`.
//
// This is the one place the "rects are already post-transform" shortcut is NOT
// enough. Rect POSITIONS are post-transform, but getComputedStyle's font-size is
// not: it reports the pre-transform value. This deck has TWO nested
// transform:scale() fitters — .dk-fit's stage-2 backstop (PresentationStudio
// writes it inline when the type-ramp stage could not absorb the overflow) and
// the per-.dk-h shrink-to-one-line pass — so on a fitted card the computed
// font-size can be 35% larger than what is on screen. Left uncorrected, the
// invisible glyphs are drawn oversized AND the baseline lands a fraction of a
// line too low, because ascent scales with the glyphs. The width still comes out
// right (Tz stretches to the measured box either way), so the symptom would be a
// selection rectangle that is fat and offset, on exactly the dense cards.
// Reading the matrices is exact and costs one getComputedStyle per ancestor,
// memoised per page.
// The intersected content box of every CLIPPING ancestor between `el` and the
// page, in viewport px — Infinity-bounded when there is none.
//
// `onPage` clipped a run against the PAGE rect alone, and the note on it states
// the invariant it exists for: "invisible-but-findable text that no reader can
// see is the one failure mode worse than no layer at all. Drop, never clamp."
// The deck reaches that failure by a second route the guard did not cover. Two
// constructs clip text INSIDE the page — `.dk-bullets[data-overflow="2"] li >
// span` and `.dk-cycle-hub-t`, both `-webkit-line-clamp: 3; overflow: hidden`
// (presentation.css:2681-2683, :3286-3289, the latter with an explicit note that
// "the thumbnail, present mode and both exports keep the clamp"). Clipping does
// not change LAYOUT, so the clamped-away 4th and 5th lines still return real,
// non-zero Range rects, positioned a line or two below the visible box and well
// inside the page — so they passed, and a 200-character bullet shipped a PDF
// whose page showed one sentence and whose text layer carried another.
// The BORDER box is used rather than the content box: it errs toward keeping
// text, which is the safe direction for a guard whose failure mode in the other
// direction is dropping a line the reader can see. Memoised exactly like
// fitScale, so this is one getComputedStyle + one rect per ancestor per page.
type ClipBox = { l: number; t: number; r: number; b: number };
const NO_CLIP: ClipBox = { l: -Infinity, t: -Infinity, r: Infinity, b: Infinity };
function clipBox(el: Element, page: Element, cache: Map<Element, ClipBox>): ClipBox {
  const hit = cache.get(el);
  if (hit !== undefined) return hit;
  const parent = el.parentElement;
  const up = el === page || !parent ? NO_CLIP : clipBox(parent, page, cache);
  let out = up;
  const cs = getComputedStyle(el);
  if (el !== page && (cs.overflowX !== "visible" || cs.overflowY !== "visible")) {
    const r = el.getBoundingClientRect();
    out = { l: Math.max(up.l, r.left), t: Math.max(up.t, r.top), r: Math.min(up.r, r.right), b: Math.min(up.b, r.bottom) };
  }
  cache.set(el, out);
  return out;
}
function fitScale(el: Element, page: Element, cache: Map<Element, number>): number {
  const hit = cache.get(el);
  if (hit !== undefined) return hit;
  const parent = el.parentElement;
  let s = el === page || !parent ? 1 : fitScale(parent, page, cache);
  const t = getComputedStyle(el).transform;
  if (t && t !== "none") {
    // matrix(a,b,c,d,e,f) / matrix3d(a,...): `a` is the horizontal scale. The
    // fitters only ever emit a uniform scale, so one component is the whole story.
    const m = /^matrix(?:3d)?\(\s*([-\d.eE+]+)/.exec(t);
    const a = m ? parseFloat(m[1]) : NaN;
    if (isFinite(a) && a > 0) s *= a;
  }
  cache.set(el, s);
  return s;
}
// Walk one rendered page and return its running text as placed line boxes, plus
// the hit area of every <a href> that text sits inside. Never writes, never
// throws for the caller (downloadPdf wraps it): a page with no extractable text
// simply gets no layer.
function pageTextLines(page: HTMLElement): PageText {
  const pr = page.getBoundingClientRect();
  const lines: TextLine[] = [];
  const links: LinkRect[] = [];
  const scales = new Map<Element, number>();
  const clips = new Map<Element, ClipBox>();
  const range = document.createRange();
  const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const node = n as Text;
    const data = node.data;
    const el = node.parentElement;
    if (!data || !el) continue;
    // aria-hidden is the renderer's own declaration that a mark is decorative,
    // and it is exactly right here: it drops .dk-section-n (the big ghost
    // numeral) and .dk-quote-mark (the oversized opening quote). Neither is
    // content — and because the numeral is excluded by the renderer's markup, the
    // slide-index → section-ordinal change cannot reach this layer at all.
    //
    // BOUNDED AT `page`, and that bound is the difference between this feature
    // working and this feature being inert. BOTH raster hosts are themselves
    // aria-hidden, and correctly so — an off-screen duplicate of the whole deck
    // must not be announced a second time: deckPdf.tsx builds its detached
    // container with setAttribute("aria-hidden", "true") and the studio portals
    // <div className="pst-raster" … aria-hidden="true">. `closest` walks to the
    // document root, so it matched that HOST for every text node of every page,
    // and this loop skipped the entire deck — the layer emitted nothing at all,
    // in BOTH scripts, on both export paths. Walk to `page` and stop: everything
    // above it is export scaffolding, not authored content, and every decorative
    // mark the check is actually for (.dk-section-n, .dk-quote-mark, .dk-pagenum,
    // .dk-item-n, the emoji chips) sits below it and is still dropped.
    let deco = false;
    for (let a: Element | null = el; a && a !== page; a = a.parentElement) {
      if (a.getAttribute("aria-hidden") === "true") { deco = true; break; }
    }
    if (deco) continue;
    const cs = getComputedStyle(el);
    // display:none and visibility:hidden are belt to the rects' braces (an
    // undisplayed node has no rects at all). `opacity: 0` is NOT — such a node
    // lays out normally and would otherwise contribute text that is findable and
    // selectable while nothing on the page shows it. Scope, stated so it is not
    // mistaken for more: this tests the element's OWN opacity, because opacity
    // does not inherit into computed style; a text node under an opacity:0
    // ANCESTOR would still slip through. There is no such construct in the deck
    // renderer today — every `opacity: 0` rule in presentation.css is .pst-*
    // studio chrome, which the raster host does not mount.
    if (cs.visibility === "hidden" || cs.display === "none" || cs.opacity === "0") continue;
    const fsPx = parseFloat(cs.fontSize);
    if (!(fsPx > 0)) continue;
    const sc = fitScale(el, page, scales);
    // The visible window for THIS element: the page, narrowed by every clipping
    // ancestor between it and the page (see clipBox).
    const cb = clipBox(el, page, clips);
    const vl = Math.max(pr.left, cb.l), vt = Math.max(pr.top, cb.t);
    const vr = Math.min(pr.right, cb.r), vb = Math.min(pr.bottom, cb.b);
    // Threshold 600, not 700: the ramp is --dk-fw-h: 600 and --dk-fw-eyebrow: 650
    // against --dk-fw-body: 430/500 (presentation.css:1559-1560, :1745), so 700
    // would file every content heading as regular. jsPDF's core families have
    // exactly one bold, so this is a binary decision however it is drawn.
    const bold = (parseInt(cs.fontWeight, 10) || (/bold/i.test(cs.fontWeight) ? 700 : 400)) >= 600;
    const asc = ascentPx(cs.font || `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`, fsPx) * sc;
    // The link this text sits inside, if any. Resolved per TEXT NODE, not per
    // line, because that is where the ancestor chain is: an <a> that wraps onto
    // two lines yields two hit areas, which is what a wrapped link needs. An <a>
    // with no text in it (an icon-only link) has no text node and so gets no
    // annotation — the walk cannot see what it never visits.
    //
    // Bounded by page.contains for the same reason the aria-hidden walk above is:
    // `closest` does not stop at the page node, and a match on export scaffolding
    // would put a link on every slide. Nothing above .pst-raster is an anchor
    // today; the guard is one call and closes the class rather than the instance.
    // A bare href="" is skipped — the DOM resolves it to the studio's own URL,
    // which is not a link the author wrote.
    const anchor = el.closest("a[href]") as HTMLAnchorElement | null;
    const url = anchor && page.contains(anchor) && anchor.getAttribute("href") ? linkUrl(anchor.href) : null;
    // Per-character rects, grouped into visual lines by their top edge. The
    // rects are RETAINED rather than only unioned into one box, because flush()
    // has to cut a mixed-script line at its script boundaries and place each
    // piece at its OWN measured x, and these positions are the only place that
    // can come from. They are rects the walk ALREADY takes — retaining them adds
    // no getBoundingClientRect call, so the bounded --dk-fit measurement loop is
    // untouched. `s0` is where the run started in `data`, and a >1px jump in
    // `top` is the browser telling us it wrapped.
    let s0 = 0, top = 0;
    const ri: number[] = [];    // index in `data` of each retained character
    const rc: DOMRect[] = [];   // and that character's rect
    const flush = (end: number) => {
      if (!rc.length) return;
      const idx = ri.splice(0), rects = rc.splice(0);
      // Clip against the visible window — the page, narrowed by every clipping
      // ancestor (vl/vt/vr/vb above; see clipBox for the -webkit-line-clamp case
      // this closes). These rects are NOT clipped by anything the browser does,
      // so a card fitted to the floor genuinely renders text off the page — and
      // invisible-but-findable text that no reader can see is the one failure
      // mode worse than no layer at all. Drop, never clamp: clamping
      // would drag that text back onto the page and make it findable. A link hit
      // area takes the same test for the mirror-image reason — a clamped /Rect is
      // a clickable strip at the page edge with nothing under it.
      const onPage = (l: number, t: number, r: number, b: number) =>
        Math.min(r, vr) - Math.max(l, vl) >= 0.6 * (r - l) - 0.01 &&
        Math.min(b, vb) - Math.max(t, vt) >= 0.6 * (b - t) - 0.01;
      // Whole-line union first: a hyperlink's hit area is the LINE the reader
      // aims at, not one script run of it.
      if (url) {
        let ul = rects[0].left, ut = rects[0].top, ur = rects[0].right, ub = rects[0].bottom;
        for (const c of rects) { if (c.left < ul) ul = c.left; if (c.top < ut) ut = c.top; if (c.right > ur) ur = c.right; if (c.bottom > ub) ub = c.bottom; }
        if (onPage(ul, ut, ur, ub)) links.push({ x: ul - pr.left, y: ut - pr.top, w: ur - ul, h: ub - ut, url });
      }
      // SCRIPT RUNS. The emitter can reach exactly two faces and their coverage
      // is nearly disjoint (see AR_FACE_SHARED), so a line routed WHOLE to one of
      // them on the strength of a single Arabic character loses every Latin word
      // in it: "منصة MediMind للتشخيص" would extract without "MediMind", and
      // Arabic decks in this product carry English product names as a matter of
      // course. Cut the line instead. `cut[j]` is where run j starts in `idx`,
      // `cls[j]` is its script, and neutrals never open a run — they join the one
      // in progress. A line that is all one script produces exactly one run and
      // therefore exactly the line this collector emitted before, which is what
      // keeps every Latin deck byte-identical.
      const cut = [0], cls: number[] = [];
      let cur = SC_NEUTRAL;
      for (let k = 0; k < idx.length; k++) {
        const c = scriptClass(data.charAt(idx[k]));
        if (c === SC_NEUTRAL) continue;
        if (cur === SC_NEUTRAL) cur = c;
        else if (c !== cur) { cut.push(k); cls.push(cur); cur = c; }
      }
      // An all-neutral line — digits only, a lone separator — files as Latin,
      // which is exactly what it has always done.
      cls.push(cur === SC_NEUTRAL ? SC_LATIN : cur);
      for (let j = 0; j < cut.length; j++) {
        // Run j covers `data` from its first non-neutral character (the line's
        // own s0 for the first run) up to where the NEXT run opens, so the runs
        // PARTITION [s0, end): re-joining them reproduces the line verbatim,
        // trailing neutrals and all, and no character is emitted twice.
        const k0 = cut[j], k1 = j + 1 < cut.length ? cut[j + 1] : idx.length;
        const a = j === 0 ? s0 : idx[k0], z = j + 1 < cut.length ? idx[cut[j + 1]] : end;
        let l = rects[k0].left, t = rects[k0].top, r = rects[k0].right, b = rects[k0].bottom;
        for (let k = k0 + 1; k < k1; k++) {
          const c = rects[k];
          if (c.left < l) l = c.left; if (c.top < t) t = c.top;
          if (c.right > r) r = c.right; if (c.bottom > b) b = c.bottom;
        }
        // Substring from the text node's OWN data, never from rendered content: a
        // soft break inside a hyphenated word paints a hyphen that is not in the
        // string, and copying it back out would be wrong. Whitespace collapses to
        // single spaces because that is what the line actually renders — including
        // an NBSP, which is a space to every reader who pastes it.
        let text = data.slice(a, z).replace(/\s+/g, " ");
        if (!text) continue;
        // text-transform is the ONE rendered-vs-source difference worth honouring,
        // and it is honoured as a string operation on the node's own data, so the
        // soft-hyphen guarantee above still holds. The eyebrow label and the table
        // head both render uppercase (presentation.css:1960, :2042); a reader who
        // selects "OPPORTUNITY" off the page and pastes "Opportunity" has found a
        // bug, and deckToMarkdown — the acceptance oracle — uppercases labels too.
        // Only the two total, per-character transforms: `capitalize` is per-WORD
        // and would be wrong on a slice that starts mid-word.
        if (cs.textTransform === "uppercase") text = text.toUpperCase();
        else if (cs.textTransform === "lowercase") text = text.toLowerCase();
        // Whitespace-only runs are KEPT when they have real width: `<b>a</b> <i>b</i>`
        // puts the separator in its own text node, and dropping it is how a text
        // layer starts pasting "ab". A zero-width one is a collapsed break — junk.
        if (!/\S/.test(text) && r - l < 0.5) continue;
        // COLLECTOR GATE. Arabic is ADMITTED here and routed to the embedded face
        // by the emitter's `isAr ? !arFont : ...`, which stays the one and only
        // place that decision is made — re-testing arFont here would be precisely
        // the second source of truth this layer exists to avoid, and the reason
        // the gate said `!winAnsiSafe(text)` while the emitter below already had
        // a working Arabic branch is that the two were written a commit apart.
        // Anything neither face covers — CJK, an emoji-only run — is still
        // dropped: bytes no CMap can decode give the reader mojibake, which is
        // strictly worse than giving them nothing.
        if (!(ARABIC_RANGE.test(text) || winAnsiSafe(text))) continue;
        if (!onPage(l, t, r, b)) continue;
        lines.push({ text, x: l - pr.left, base: t - pr.top + asc, w: r - l, fs: fsPx * sc, bold });
      }
    };
    for (let i = 0; i < data.length; i++) {
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const c = range.getBoundingClientRect();
      if (!c.width && !c.height) continue;   // collapsed whitespace, or an undisplayed subtree
      if (rc.length && Math.abs(c.top - top) > 1) { flush(i); s0 = i; }
      if (!rc.length) top = c.top;
      ri.push(i); rc.push(c);
    }
    flush(data.length);
  }
  range.detach();
  return { wPx: pr.width, hPx: pr.height, lines, links };
}

// `margin` is FULL-BLEED by default. It used to be 8mm, described here as "a
// clean white border / framed look" — but the mat is painted by the PDF page,
// which is white, so roughly half of the 110 themes (every dark one) shipped
// their slides inside a 19.5:1 white frame. On a projector that frame is the
// brightest thing in the room. A caller can still ask for the framed look by
// passing a margin; either way the page underneath is now painted in the deck's
// own base colour rather than paper white.
export async function downloadPdf(
  deck: Deck,
  slideNodes: HTMLElement[],
  margin = 0,
  opts?: { badge?: boolean; onProgress?: (done: number, total: number) => void; signal?: AbortSignal },
): Promise<void> {
  const badge = opts?.badge !== false;
  const [{ toJpeg }, { jsPDF }] = await Promise.all([import("html-to-image"), import("jspdf")]);
  // 16:9 PowerPoint page in mm. 190.5 is exactly 540pt, but 338.7 is 960.0945pt —
  // so every content stream placed its raster with a `960.0944881889765 0 0 540`
  // matrix, a 1.777778 image drawn into a 1.777953 box. Sub-pixel, so nothing
  // looked distorted, but the PDF page and the PPTX page of the SAME deck were
  // different sizes, which surfaces the moment a page is trimmed to spec or a
  // downstream tool asserts 13.333 x 7.5in. Derive it and the MediaBox reports as
  // a clean 960 x 540.
  const W = 25.4 * 960 / 72, H = 190.5;
  // BYPASS processArabic FOR THIS DOCUMENT.
  //
  // jsPDF registers processArabic as a global "preProcessText" subscriber
  // (jspdf.es.js:11138). It rewrites a logical Arabic string into PRESENTATION
  // FORMS (U+FE70..FEFF) and reverses it — correct if you are DRAWING glyphs
  // with a font that cannot shape, and exactly wrong for us, because the layer
  // below is INVISIBLE and its only job is to be extracted. Measured: with the
  // handler live, "قصص غيّرت وجه العالم" comes back out of pdftotext as
  // U+FED7 U+FEBC U+FEBA…, so a reader searching for the word they typed finds
  // nothing. With it bypassed: U+0642 U+0635 U+0635 — the actual letters.
  //
  // The events array is copied into the instance's PubSub at CONSTRUCTION
  // (jspdf.es.js:6508-6527) and never re-read, so removing the entry for the
  // duration of the `new jsPDF()` call scopes the change to this document. The
  // array is restored immediately and synchronously — no await in between — so
  // no other document can observe the gap.
  const savedEvents = jsPDF.API.events.slice();
  let pdf: InstanceType<typeof jsPDF>;
  try {
    jsPDF.API.events.length = 0;
    for (const e of savedEvents) if (e[0] !== "preProcessText") jsPDF.API.events.push(e);
    pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: [W, H] });
  } finally {
    jsPDF.API.events.length = 0;
    for (const e of savedEvents) jsPDF.API.events.push(e);
  }
  // Register the Arabic face up front if this deck needs it, so the per-line
  // loop can just switch fonts. Awaited ONCE for the whole document.
  let arFont: string | null = null;
  if (deck.slides.some((sl) => ARABIC_RANGE.test(JSON.stringify(sl)))) {
    const b64 = await loadArabicFont();
    if (b64) {
      pdf.addFileToVFS("AiWorkspaceAr.ttf", b64);
      pdf.addFont("AiWorkspaceAr.ttf", "AiWorkspaceAr", "normal");
      arFont = "AiWorkspaceAr";
    }
  }
  // Document properties + language: without them the file is anonymous to every
  // document-management system, and assistive tech has no language to announce.
  // (The page IMAGE is still a raster; the words on top of it are real text as of
  // the invisible layer below — searchable and copyable, but not tagged and not
  // vector. See the text-layer contract note above for exactly what that buys.)
  pdf.setProperties({ title: stripMarkers(deck.title), subject: stripMarkers(deck.title), author: "Poly AI Assistant", creator: "Poly AI Assistant" });
  pdf.setLanguage(deck.locale === "ar" ? "ar" : "en");
  const base = "#" + (THEME_PPTX[deck.theme] || THEME_PPTX.commons).base;
  const m = Math.max(0, margin);
  const scale = Math.min((W - 2 * m) / W, (H - 2 * m) / H);
  const w = W * scale, h = H * scale;
  const x = (W - w) / 2, y = (H - h) / 2;
  // EVERY visible text() below goes through this. Two pieces of jsPDF state leak
  // out of the invisible text layer, and both would surface as painted pixels —
  // the one thing that feature must never touch:
  //  - Tz (horizontalScale). jsPDF writes it inside BT (dist/jspdf.es.js
  //    :4471-4474, :4776-4784) and keeps NO reset tracking for it, unlike Tr,
  //    which it self-heals with a `0 Tr` on the next text() (:4535-4541). Tz is
  //    graphics state and survives ET, so ONE stretched invisible line would
  //    silently stretch the next string drawn on the same page — and since the
  //    badge is on every page of every deck, that regression would have been 100%
  //    of pages and would have read as a font bug, not a state bug.
  //  - the font. The layer sets helvetica bold per line; the badge relied on the
  //    document default and would have started rendering bold.
  // Both leaks are per-PAGE (a new page starts a fresh content stream, hence a
  // fresh graphics state) and the layer is drawn LAST on each page anyway, so
  // this is belt and braces rather than the only thing holding it up. Keep it
  // that way: it costs nothing and it makes the ordering non-load-bearing.
  const drawText = (str: string, tx: number, ty: number, o?: { align?: "center" }) => {
    pdf.setFont("helvetica", "normal");
    pdf.text(str, tx, ty, { ...o, horizontalScale: 1 });
  };
  // html-to-image snapshots COMPUTED styles: a deck captured mid-webfont-swap
  // bakes the fallback face into every page, and an image that has not decoded
  // rasterizes as a blank box. Wait for both here rather than trusting the
  // caller's fixed timeout, which is a guess that gets worse as decks grow.
  try { await document.fonts?.ready; } catch { /* no font API — proceed */ }
  await Promise.all(slideNodes.flatMap((n) =>
    Array.from(n.querySelectorAll("img")).map((im) => (typeof im.decode === "function" ? im.decode().catch(() => undefined) : Promise.resolve()))));
  // .pst-raster-page is 1280px wide (presentation.css:4850), so 2x is exactly
  // 2560px across 13.333in = 192.0 PPI and 1.5x is 144.0 — not the 209.6/157 this
  // comment used to claim, which was 9.2% high and put 1.5x above the 150 PPI
  // office-print floor it was invoking as justification.
  // Slide COUNT was also the wrong axis: peak canvas memory is one 1280x720
  // backing store at a time, released between pages, and that does not grow with
  // the deck. What grows is the base64 jsPDF accumulates, so gate on THAT. A
  // 32-slide text deck now stays at 192 PPI — it is the artefact most likely to be
  // printed and forwarded — while a photo-heavy deck still gets its guard.
  const RASTER_BUDGET = 24 * 1024 * 1024;
  let rasterBytes = 0;
  let pixelRatio = 2;
  for (let i = 0; i < slideNodes.length; i++) {
    // A 40-slide export is tens of seconds of work; the caller's cancel button
    // needs a checkpoint it can actually reach. AbortError is the web-standard
    // rejection for this, so the caller can tell "user cancelled" from "broke".
    if (opts?.signal?.aborted) throw new DOMException("Export cancelled", "AbortError");
    // JPEG, not PNG: jsPDF passes DCTDecode data straight through, where a PNG
    // is inflated, split and re-deflated per page (~15MB of work per slide) for
    // a file 4x larger. `backgroundColor` fills what would otherwise be
    // transparent — JPEG has no alpha and would render it black.
    // cacheBust appended a query string to every AI image URL, which re-fetched
    // the whole deck's images on every export; the raster container has already
    // loaded them.
    // onImageErrorHandler is NOT cosmetic: without it html-to-image wires the
    // cloned <img>'s onerror straight to the promise's reject (embed-images.js
    // :35), and resourceToDataURL swallows any fetch failure into '' first
    // (dataurl.js:64) — so ONE CORS-blocked or 403 image rejects the whole
    // rasterize and, before the try/catch below, discarded every page already
    // rendered. Swallowing it here draws that slide with the image missing,
    // which is the outcome the user can actually act on.
    //
    // Text layer FIRST, raster second. toJpeg is an await, and an await is a
    // window in which the layout can move under us — a resize, a late font swap
    // re-running the fit pass. Measuring first is what guarantees the line boxes
    // describe the same layout the JPEG then freezes; it is a pure read, so it
    // cannot change what that JPEG contains. A failure here must not cost the
    // page: an empty layer is a perfectly good page.
    let layer: PageText | null = null;
    try { layer = pageTextLines(slideNodes[i]); } catch { layer = null; }
    let jpg: string | null = null;
    try {
      jpg = await toJpeg(slideNodes[i], { pixelRatio, cacheBust: false, quality: 0.92, backgroundColor: base, onImageErrorHandler: () => {} });
    } catch { /* fall through to the placeholder page below */ }
    // Spend the budget as it is actually spent, and only step the NEXT page down.
    if (jpg) rasterBytes += jpg.length;
    if (rasterBytes > RASTER_BUDGET) pixelRatio = 1.5;
    if (i > 0) pdf.addPage([W, H], "landscape");
    // Paint the page in the deck's base colour first, so any mat (and the seam
    // at the edge of the raster) reads as part of the deck, not as paper.
    pdf.setFillColor(base);
    pdf.rect(0, 0, W, H, "F");
    // Belt and braces behind onImageErrorHandler: toJpeg can still fail on a
    // tainted canvas, an OOM on a very large slide, or a font-embed error, and
    // one such slide must not cost the user the other 39. Keep the page (so the
    // page count and every cross-reference still line up) and say which slide it
    // was. jsPDF's core fonts are WinAnsi-encoded, so the title is only printed
    // when it is representable — an Arabic title would come out as mojibake and
    // a slide number is more useful than that.
    if (jpg) pdf.addImage(jpg, "JPEG", x, y, w, h);
    else {
      const t = stripMarkers(deck.slides[i]?.title);
      pdf.setFontSize(12);
      pdf.setTextColor(150, 150, 150);
      drawText(`Slide ${i + 1} could not be rendered`, W / 2, H / 2 - 4, { align: "center" });
      if (t && /^[\x20-\xFF]*$/.test(t)) drawText(t.slice(0, 90), W / 2, H / 2 + 4, { align: "center" });
    }
    // Latin brand badge in the bottom LEFT corner of every page (jsPDF's built-in
    // font can't shape Arabic, so the badge stays Latin even on Arabic decks). It
    // does NOT mirror: the page counter it is supposed to sit opposite holds the
    // physical right edge in both scripts (see .dk-pagenum in downloadPptx), so
    // mirroring this landed the two marks 4.8mm apart in one corner with the
    // opposite corner bare on every page of an Arabic deck.
    // Colour and size come from the theme instead of a hardcoded grey: #969696 at
    // 7pt measured 2.65:1 against Build Like a Legend's own pixels — under the 3:1
    // WCAG AA-large floor, and functionally invisible on the light half of the
    // catalogue. The PPTX badge already spends the theme's muted at 9pt, and the
    // two exports of one deck should not disagree about the only mark they share.
    // Colour and size only — no backing plate; this stays quiet chrome.
    if (badge) {
      pdf.setFontSize(9);
      pdf.setTextColor("#" + (THEME_PPTX[deck.theme] || THEME_PPTX.commons).muted);
      drawText("Made with Poly AI Assistant", x + 3, y + h - 3);
    }
    // ── The invisible text layer, LAST on the page and after every visible mark.
    // kx/ky are the ratio between the drawn image box and the page node's own
    // size in mm, so both are exactly 1 at the default full-bleed margin and
    // shrink together with a framed export. They are kept separate because
    // addImage stretches the two axes independently: they agree today (the raster
    // page is locked to 16:9 by .pst-raster-page .dk-slide) and this costs
    // nothing on the day that stops being true.
    if (layer && layer.wPx > 0 && layer.hPx > 0) {
      const kx = w / (layer.wPx * PX_MM), ky = h / (layer.hPx * PX_MM);
      for (const L of layer.lines) {
        // THE ENCODING GATE, and the single place the face is chosen.
        //
        // Arabic rides the embedded naskh, in LOGICAL order, with jsPDF's global
        // processArabic subscriber bypassed for this document (see the
        // construction above for how and why). Everything else rides the
        // built-in WinAnsi faces. A run that is NEITHER — CJK, an emoji-only
        // run — is skipped, and that is deliberate rather than unfinished: the
        // built-in fonts carry WinAnsiEncoding with no /ToUnicode CMap, so
        // whatever bytes such a string encoded to could never be mapped back.
        // Emitting them is WORSE than emitting nothing — search still finds
        // nothing, copy/paste and every screen reader now return garbage, and
        // the file claims to have text when it does not.
        //
        // The Latin set is Latin-1 plus the 27 WinAnsi extras — curly quotes,
        // the dashes, the ellipsis, the bullet — because those appear constantly
        // in English prose and dropping their runs would silently gut the layer
        // on the very decks it already works for.
        //
        // The collector admits both scripts and cuts mixed lines into runs, so
        // this test sees a run that is one script or the other; it stays the ONLY
        // arFont check in the module, which is why the collector does not repeat
        // it. If the font fetch failed, `arFont` is null and Arabic runs drop
        // here — the honest pre-5379efb behaviour, and only for that deck.
        const isAr = ARABIC_RANGE.test(L.text);
        if (isAr ? !arFont : !WINANSI_SAFE.test(L.text)) continue;
        if (isAr) pdf.setFont(arFont as string, "normal");
        else pdf.setFont("helvetica", L.bold ? "bold" : "normal");
        // px → pt is exactly 0.75 (96dpi CSS px vs 72dpi point); jsPDF font sizes
        // are always points, whatever the document unit.
        pdf.setFontSize(L.fs * 0.75 * kx);
        // ONE Tj per SCRIPT RUN, never per word, and the string stays in LOGICAL
        // order with the BidiEngine untouched. Every extractor — pdftotext,
        // pdf.js, the OS ones — concatenates the bytes in content-stream order
        // and applies no bidi of its own, so what is stored is what lands on the
        // clipboard: visual order would paste back reversed. The runs arrive from
        // the collector in logical order too, so a cut line still reads as the
        // author wrote it.
        //
        // The run, not the word, is the unit because per-WORD placement in an RTL
        // line would need the shaping/bidi engine this layer deliberately does not
        // use: each run is placed as a whole and Tz stretches it to the width the
        // DOM measured for exactly those characters. That is why the widths here
        // are measured, not accumulated — and why cutting a line costs no
        // accuracy: each piece carries its own measurement.
        const nat = pdf.getTextWidth(L.text);   // doc units (mm), at the active size
        const hs = nat > 0 ? Math.min(5, Math.max(0.2, (L.w * PX_MM * kx) / nat)) : 1;
        pdf.text(L.text, x + L.x * PX_MM * kx, y + L.base * PX_MM * ky, { renderingMode: "invisible", horizontalScale: hs, baseline: "alphabetic" });
      }
      // ── Link annotations. /Annots was absent from all 84 pages of the four
      // real exports: a "book a demo" CTA is a live button in the PPTX (which
      // emits native OOXML hyperlinks, see the hyperlink option in downloadPptx)
      // and dead ink in the PDF, on the artefact that actually gets forwarded.
      //
      // The rects come out of the SAME DOM walk as the text above, in the same
      // px→mm space (kx/ky, PX_MM), so this adds no second derivation of layout
      // and takes no new measurement. jsPDF writes /Border [0 0 0], so nothing is
      // painted: this is a hit area over the raster, not a visible box, and the
      // page is byte-identical below the annotation.
      //
      // Inside the per-page loop because link() attaches to the CURRENT page
      // (it pushes onto getCurrentPageInfo().pageContext.annotations,
      // dist/jspdf.es.js:10647); a second pass after the loop would put every
      // link on the last page.
      for (const K of layer.links) {
        pdf.link(x + K.x * PX_MM * kx, y + K.y * PX_MM * ky, K.w * PX_MM * kx, K.h * PX_MM * ky, { url: K.url });
      }
    }
    // Export of a 30-slide deck is 10-30s of blocked main thread; the caller
    // needs this to show progress rather than a spinner that reads as a hang.
    opts?.onProgress?.(i + 1, slideNodes.length);
  }
  // Bookmarks. None of the shipped PDFs carry an /Outlines tree, so a 32-page
  // deck opens with an empty sidebar in Acrobat and Preview and every reviewer
  // scrolls — while the structure to build it is right here and being discarded.
  // pdf.outline.add renders through a postPutResources hook in the pinned jsPDF
  // (dist/jspdf.node.js:17211), so nothing new is needed.
  // NO representability guard on the title. It used to carry the same
  // `/^[\x20-\xFF]*$/` test as the placeholder page, on the belief that
  // outline.makeString writes a literal string with no encoding conversion — and
  // that test throws away exactly the characters deck copy is made of, so
  // "What's next — 2026" fell back to "Slide 4" and the feature degraded to a
  // numbered sidebar no more useful than the page count.
  // The belief is wrong for THIS path: makeString is `"(" + pdfEscape(val) + ")"`
  // (dist/jspdf.es.js:16053) and pdfEscape runs to8bitStream first (:3461), which
  // re-encodes any string containing a codepoint above U+00FF to UCS-2 BE with a
  // leading BOM (:3439-3457) — the PDF spec's own representation for a Unicode
  // text string. So curly quotes, dashes, ellipses and Arabic titles all land in
  // the sidebar correctly and the guard was the only thing stopping them. The
  // placeholder page keeps its guard: that one is DRAWN, with a WinAnsi core
  // font, which is a different constraint.
  // After the loop, because the renderer resolves each entry against a real page.
  for (let i = 0; i < slideNodes.length; i++) {
    const t = stripMarkers(deck.slides[i]?.title).trim();
    pdf.outline.add(null, t ? t.slice(0, 90) : `Slide ${i + 1}`, { pageNumber: i + 1 });
  }
  pdf.save(`${safeName(deck.title)}.pdf`);
}

// ── Markdown export ───────────────────────────────────────────────────────
// Deck → .md. Keeps standard markdown markers (**bold** *italic* `code`
// [text](url)) but strips our colour/highlight markers ([[c|h|2:#hex|text]])
// down to their text so the file is clean markdown.
function mdClean(s: string | undefined): string {
  let out = s || "", guard = 0;
  while (guard++ < 16) {
    const before = out;
    out = out
      .replace(/\[\[2:#[0-9a-fA-F]{3,8}:#[0-9a-fA-F]{3,8}\|([^\[\]]*)\]\]/g, "$1")
      .replace(/\[\[[ch]:#[0-9a-fA-F]{3,8}\|([^\[\]]*)\]\]/g, "$1");
    if (out === before) break;
  }
  return out.trim();
}
export function deckToMarkdown(deck: Deck): string {
  const L: string[] = [`# ${mdClean(deck.title) || "Untitled"}`, ""];
  for (const s of deck.slides) {
    // Both of these are LAYOUT-GATED on screen, and this was writing them for
    // every card — the same two gates downloadPptx already applies (label at
    // :985, subtitle through `lead`), whose comment names the hazard: the layout
    // picker's Cycle seed writes `subtitle: "Core idea"` into a card that renders
    // no subtitle at all, so any deck holding a Cycle card exported a stray
    // `_Core idea_` that appears on no slide, in no PDF and in no .pptx. Same for
    // any boxes/steps/closing/numbered/timeline/icons card whose subtitle field
    // was filled before a restyle. An export that adds sentences the author never
    // saw is worse than one that omits a field.
    // showLabel: PresentationStudio.tsx:2730 — the label chip is suppressed on
    // title/quote/closing.
    // subtitle: rendered on exactly five layouts — title (:2773), section (:2790),
    // bullets as .dk-lead (:2796), cycle's `hub` variant (:3182) and image-focus
    // (:3218).
    const mdLabel = s.layout !== "title" && s.layout !== "quote" && s.layout !== "closing";
    const mdSub = s.layout === "title" || s.layout === "section" || s.layout === "bullets"
      || s.layout === "image-focus" || (s.layout === "cycle" && s.variant === "hub");
    if (s.label && mdLabel) L.push(`**${mdClean(s.label).toUpperCase()}**`, "");
    if (s.title) L.push(`## ${mdClean(s.title)}`, "");
    if (s.subtitle && mdSub) L.push(`_${mdClean(s.subtitle)}_`, "");
    if (s.body) L.push(mdClean(s.body), "");
    for (const b of s.bullets || []) L.push(`- ${mdClean(b)}`);
    if (s.bullets?.length) L.push("");
    if (s.col1Title) L.push(`### ${mdClean(s.col1Title)}`, "");
    for (const b of s.col1 || []) L.push(`- ${mdClean(b)}`);
    if (s.col1?.length) L.push("");
    if (s.col2Title) L.push(`### ${mdClean(s.col2Title)}`, "");
    for (const b of s.col2 || []) L.push(`- ${mdClean(b)}`);
    if (s.col2?.length) L.push("");
    if (s.quote) L.push(`> ${mdClean(s.quote)}`, ...(s.attribution ? [`>`, `> — ${mdClean(s.attribution)}`] : []), "");
    for (const st of s.stats || []) L.push(`- **${mdClean(st.value)}** — ${mdClean(st.label)}`);
    if (s.stats?.length) L.push("");
    for (const it of s.items || []) L.push(`- **${mdClean(it.title)}**${it.body ? ` — ${mdClean(it.body)}` : ""}`);
    if (s.items?.length) L.push("");
    // Only finite datapoints — the chart SVG and the PPTX export both drop
    // undefined/NaN values, so Markdown must too (was emitting "Label: ").
    const mdPts = (s.chartData || []).filter((d) => typeof d.value === "number" && isFinite(d.value as number));
    for (const dp of mdPts) L.push(`- ${mdClean(dp.label)}: ${dp.value}${(dp.unit || "").trim()}`);
    if (mdPts.length) L.push("");
    if (s.table && ((s.table.rows && s.table.rows.length) || (s.table.header && s.table.header.length))) {
      const cols = Math.max(s.table.header?.length || 0, ...(s.table.rows || []).map((r) => r.length), 1);
      const cell = (v?: string) => mdClean(v).replace(/\|/g, "\\|").replace(/\n/g, " ");
      const pad = (row: string[] | undefined) => Array.from({ length: cols }, (_, i) => cell(row?.[i]));
      L.push("| " + pad(s.table.header).join(" | ") + " |");
      L.push("| " + Array.from({ length: cols }, () => "---").join(" | ") + " |");
      for (const r of s.table.rows || []) L.push("| " + pad(r).join(" | ") + " |");
      L.push("");
    }
    if (s.notes) L.push(`> _Notes:_ ${mdClean(s.notes)}`, "");
    L.push("---", "");
  }
  return L.join("\n").replace(/\n{3,}/g, "\n\n");
}
export function downloadMarkdown(deck: Deck): void {
  const blob = new Blob([deckToMarkdown(deck)], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `${safeName(deck.title)}.md`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}
