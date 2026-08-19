"use client";

// Deep-research / long-report → PDF export.
//
// Strategy: render the report markdown into an OFF-SCREEN, light-themed "print
// sheet", rasterize it with html-to-image, and paginate the tall image across
// A4 pages with jsPDF. Rasterizing (rather than laying out text with jsPDF's
// .text()) is deliberate:
//   • it preserves the exact markdown styling (headings, tables, lists, code), and
//   • it renders Arabic / RTL correctly — the browser does the glyph shaping +
//     bidi; jsPDF's core fonts cannot shape Arabic at all.
// jspdf + html-to-image are dynamically imported so they stay out of the main
// bundle (loaded only when the user actually clicks "Download PDF"). react +
// react-dom + react-markdown are already in the bundle (used by AssistantMessage).
import React from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { safeUrlTransform } from "./url-transform";

const SHEET_W = 794; // ~A4 width @96dpi (210mm)
const PAD = 48;      // sheet padding (px)
// Browsers cap canvas SIZE per side (~16384px) AND total AREA (iOS/Safari is the
// tightest, ~16.7M px). Keep both under safe limits so a very long report still
// exports (at slightly lower DPI) instead of silently rasterizing to a blank page.
const MAX_CANVAS_SIDE = 14000;
const MAX_CANVAS_AREA = 16_000_000;

// Light print typography, scoped to .pdf-report-sheet so it can't leak onto the
// live (dark-themed) chat. The on-screen .md-body styles are intentionally NOT
// reused — they're tuned for a dark background and would render unreadable on
// white.
const SHEET_CSS = `
.pdf-report-sheet { box-sizing: border-box; width: ${SHEET_W}px; padding: ${PAD}px;
  background: #ffffff; color: #1a1a2e; font-size: 16px; line-height: 1.75;
  font-family: system-ui, -apple-system, "Segoe UI", "Noto Sans Arabic", "Noto Sans", Tahoma, Arial, sans-serif;
  -webkit-font-smoothing: antialiased; word-wrap: break-word; }
.pdf-report-sheet > :first-child { margin-top: 0 !important; }
.pdf-report-sheet h1 { font-size: 26px; font-weight: 700; line-height: 1.25; margin: 0 0 14px; color: #0f0f23; }
.pdf-report-sheet h2 { font-size: 21px; font-weight: 700; line-height: 1.3; margin: 24px 0 10px; color: #13132b;
  border-bottom: 1px solid #e6e6ef; padding-bottom: 4px; }
.pdf-report-sheet h3 { font-size: 17px; font-weight: 700; margin: 18px 0 8px; color: #1a1a2e; }
.pdf-report-sheet h4, .pdf-report-sheet h5, .pdf-report-sheet h6 { font-size: 15px; font-weight: 700; margin: 14px 0 6px; }
.pdf-report-sheet p { margin: 0 0 12px; }
.pdf-report-sheet ul, .pdf-report-sheet ol { margin: 0 0 12px; padding-inline-start: 24px; }
.pdf-report-sheet li { margin: 4px 0; }
.pdf-report-sheet a { color: #4f46e5; text-decoration: none; word-break: break-word; }
/* Inline citations render as a compact muted host tag instead of a long blue URL. */
.pdf-report-sheet .pdf-cite { font-size: 11px; color: #555; background: #f0f0f5; border: 1px solid #e6e6ef;
  border-radius: 4px; padding: 0 5px; white-space: nowrap; vertical-align: baseline; }
.pdf-report-sheet code { font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace; font-size: 13px;
  background: #f3f3f8; padding: 1px 5px; border-radius: 5px; }
.pdf-report-sheet pre { background: #f6f6fb; border: 1px solid #e6e6ef; border-radius: 8px; padding: 12px;
  white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere; margin: 0 0 12px; }
.pdf-report-sheet pre code { background: none; padding: 0; font-size: 12.5px; }
.pdf-report-sheet blockquote { margin: 0 0 12px; padding: 4px 14px; border-inline-start: 3px solid #cfcfe6; color: #444; }
.pdf-report-sheet table { border-collapse: collapse; width: 100%; margin: 0 0 12px; font-size: 13px; table-layout: fixed; }
.pdf-report-sheet th, .pdf-report-sheet td { border: 1px solid #dcdce8; padding: 6px 9px; text-align: start; vertical-align: top;
  word-break: break-word; overflow-wrap: anywhere; }
.pdf-report-sheet th { background: #f3f3f8; font-weight: 700; }
.pdf-report-sheet hr { border: none; border-top: 1px solid #e6e6ef; margin: 18px 0; }
.pdf-report-sheet img { max-width: 100%; }
`;

// Decorative emoji / pictographs / enclosed digits / arrows / dingbats. The
// report should already be emoji-free (the backend prompt forbids them), but the
// PDF path strips any stray ones defensively so the export is always clean —
// applied ONLY to the PDF copy, never to the on-screen message.
const EMOJI_RE = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{20D0}-\u{20FF}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}\u{2300}-\u{23FF}\u{1F1E6}-\u{1F1FF}]/gu;

// bare host (no www.) from a URL — used to render an inline citation as a tidy
// host tag in the PDF instead of a long blue URL.
function domainOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; }
}

// First markdown heading (or first line) → a friendly file name.
function deriveTitle(md: string): string {
  const h = /^\s{0,3}#{1,6}\s+(.+?)\s*$/m.exec(md);
  const raw = h ? h[1] : (md.split("\n").map((l) => l.trim()).find(Boolean) || "");
  return raw.replace(/[*_`#>[\]]/g, "").trim();
}
function safeName(t: string): string {
  const base = (t || "report")
    .replace(EMOJI_RE, "")
    .replace(/[\\/:*?"<>|\n\r\t]+/g, " ")
    .replace(/^[\s\-–—:|.]+/, "")
    .replace(/\s+/g, " ")
    .slice(0, 80)
    .trim();
  return base || "report";
}

// Render `markdown` to a multi-page A4 PDF and trigger a download. `title`
// overrides the derived file name when provided. Resolves once the download has
// been initiated; throws on a hard failure (caller can toast).
export async function downloadReportPdf(markdown: string, title?: string): Promise<void> {
  if (typeof window === "undefined" || !markdown.trim()) return;

  const host = document.createElement("div");
  // Fully off-screen (not opacity:0 — that could let an ancestor-opacity edge
  // case bleed into the raster). The sheet itself is what gets rasterized.
  host.style.cssText = "position:fixed;left:-100000px;top:0;z-index:-1;pointer-events:none;";
  const style = document.createElement("style");
  style.textContent = SHEET_CSS;
  host.appendChild(style);
  document.body.appendChild(host);

  const mount = document.createElement("div");
  host.appendChild(mount);
  const root = createRoot(mount);

  // Strip any stray emoji from the PDF copy (the report should already be clean).
  const clean = markdown.replace(EMOJI_RE, "");

  try {
    // flushSync forces a synchronous commit so the DOM exists before we rasterize.
    flushSync(() => {
      root.render(
        <div className="pdf-report-sheet" dir="auto">
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            urlTransform={safeUrlTransform}
            components={{
              // Inline citations (the report writes "([host](url))") → a compact
              // muted host tag, not a long blue URL. A non-web link renders plain.
              a: ({ href, children }) =>
                href && /^https?:/i.test(href)
                  ? <span className="pdf-cite">{domainOf(href) || children}</span>
                  : <span>{children}</span>,
              // Per-block dir="auto" so a mixed Arabic+latin block self-orients
              // instead of inheriting the sheet's direction.
              p: ({ children }) => <p dir="auto">{children}</p>,
              li: ({ children }) => <li dir="auto">{children}</li>,
              td: ({ children }) => <td dir="auto">{children}</td>,
              th: ({ children }) => <th dir="auto">{children}</th>,
              h1: ({ children }) => <h1 dir="auto">{children}</h1>,
              h2: ({ children }) => <h2 dir="auto">{children}</h2>,
              h3: ({ children }) => <h3 dir="auto">{children}</h3>,
              h4: ({ children }) => <h4 dir="auto">{children}</h4>,
              h5: ({ children }) => <h5 dir="auto">{children}</h5>,
              h6: ({ children }) => <h6 dir="auto">{children}</h6>,
              blockquote: ({ children }) => <blockquote dir="auto">{children}</blockquote>,
            }}
          >
            {clean}
          </ReactMarkdown>
        </div>,
      );
    });

    const sheet = mount.firstElementChild as HTMLElement;
    if (!sheet) throw new Error("render failed");

    // Wait for web fonts + one paint so measurements + rasterization are stable.
    if ((document as { fonts?: { ready?: Promise<unknown> } }).fonts?.ready) {
      try { await (document as unknown as { fonts: { ready: Promise<unknown> } }).fonts.ready; } catch { /* ignore */ }
    }
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

    // ── Step A: measure each top-level block's vertical extent (CSS px, relative
    // to the sheet) so pages break in the GAPS between blocks and never slice
    // through a line. getBoundingClientRect (not offsetTop) is robust to
    // positioned children and shares the coordinate space we convert to raster px.
    const sheetRect = sheet.getBoundingClientRect();
    const sheetTop = sheetRect.top;
    const sheetCssH = sheetRect.height || sheet.scrollHeight || 1;
    type Block = { top: number; bottom: number };
    const blocks: Block[] = [];
    for (const el of Array.from(sheet.children) as HTMLElement[]) {
      if (el.tagName === "STYLE" || el.tagName === "SCRIPT") continue;
      const r = el.getBoundingClientRect();
      if (r.height <= 0) continue;
      // Fold half the margin-bottom into the gap so a break sits just below the
      // block (mid-margin), not flush against the next block.
      const mb = parseFloat(getComputedStyle(el).marginBottom) || 0;
      blocks.push({ top: r.top - sheetTop, bottom: r.bottom - sheetTop + mb * 0.5 });
    }
    const haveBlocks = blocks.length > 0;

    const h = sheetCssH;
    // Largest DPI (1.5–3×) under BOTH the per-side and total-area canvas limits —
    // crisper text than the old 2× cap; the dual caps still prevent a blank export
    // on the longest reports (they just bind less often).
    const rSide = MAX_CANVAS_SIDE / Math.max(SHEET_W, h);
    const rArea = Math.sqrt(MAX_CANVAS_AREA / (SHEET_W * h));
    // Cap at 3× for crisp text; the per-side + total-area caps win for very long
    // reports (the low 0.5 floor must never override them, or Safari blanks the
    // raster). Normal/medium reports still get the full 3×.
    const pixelRatio = Math.max(0.5, Math.min(3, rSide, rArea));

    const { toPng } = await import("html-to-image");
    const png = await toPng(sheet, { pixelRatio, backgroundColor: "#ffffff", cacheBust: true });

    const { jsPDF } = await import("jspdf");
    const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();

    const img = new Image();
    img.src = png;
    await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error("image decode failed")); });

    // ── Step B: actual raster px per CSS px (≈ pixelRatio, but measured so any
    // rounding inside html-to-image is absorbed).
    const pxScale = img.naturalHeight / sheetCssH;

    // Page geometry: comfortable margins + a reserved footer strip, like a report.
    const M = 14;        // mm page margin
    const FOOT = 10;     // mm reserved at the bottom for the page number
    const contentW = pageW - 2 * M;
    const contentH = pageH - 2 * M - FOOT;
    const natW = img.naturalWidth;
    const natH = img.naturalHeight;
    const pxPerMm = natW / contentW;                   // raster px per output mm
    const pageSlicePx = Math.max(1, Math.floor(contentH * pxPerMm)); // max raster px / page

    // ── Step C: per-page cut ranges [startY, endY) in raster px. Greedily pack
    // WHOLE blocks onto each page; break in the gap before the first block that
    // would overflow. A block taller than a full page is the ONLY thing ever
    // sliced internally (rare). No measurable blocks → old fixed-slice fallback.
    const cuts: Array<[number, number]> = [];
    if (haveBlocks) {
      const rb = blocks
        .map((b) => ({ top: b.top * pxScale, bottom: b.bottom * pxScale }))
        .sort((a, b) => a.top - b.top);
      let y = 0;
      let i = 0;
      while (i < rb.length) {
        const pageEnd = y + pageSlicePx;
        let lastFit = -1;
        for (let j = i; j < rb.length && rb[j].bottom <= pageEnd; j++) lastFit = j;
        if (lastFit >= i) {
          const next = rb[lastFit + 1];
          const breakY = next ? Math.min(next.top, pageEnd) : Math.min(rb[lastFit].bottom, natH);
          cuts.push([y, Math.max(breakY, y + 1)]);
          y = breakY;
          i = lastFit + 1;
        } else {
          // Block i is taller than a whole page — slice just this block.
          const tall = rb[i];
          let segTop = Math.max(y, tall.top);
          while (segTop < tall.bottom - 0.5) {
            const segEnd = Math.min(segTop + pageSlicePx, tall.bottom);
            cuts.push([segTop, segEnd]);
            segTop = segEnd;
          }
          y = tall.bottom;
          i += 1;
        }
      }
      if (cuts.length === 0) cuts.push([0, natH]);
    } else {
      for (let sy = 0; sy < natH; sy += pageSlicePx) cuts.push([sy, Math.min(sy + pageSlicePx, natH)]);
    }

    const totalPages = cuts.length;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    for (let p = 0; p < totalPages; p++) {
      const [sy, ey] = cuts[p];
      const sh = Math.max(1, Math.round(ey - sy));
      canvas.width = natW;
      canvas.height = sh;
      if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, natW, sh);
        ctx.drawImage(img, 0, Math.round(sy), natW, sh, 0, 0, natW, sh);
      }
      if (p > 0) pdf.addPage();
      pdf.addImage(canvas.toDataURL("image/png"), "PNG", M, M, contentW, sh / pxPerMm, undefined, "SLOW");
      // Footer page number — ASCII digits only (no Arabic shaping needed).
      pdf.setFontSize(8);
      pdf.setTextColor(150);
      pdf.text(`${p + 1} / ${totalPages}`, pageW / 2, pageH - 6, { align: "center" });
    }
    pdf.save(`${safeName(title || deriveTitle(markdown))}.pdf`);
  } finally {
    try { root.unmount(); } catch { /* ignore */ }
    host.remove();
  }
}
