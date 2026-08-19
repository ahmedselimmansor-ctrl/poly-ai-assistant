"use client";

// Direct deck → PDF from OUTSIDE the studio (the Library's Presentations tab).
//
// downloadPdf() needs rendered slide DOM nodes (it rasterizes each via
// html-to-image). The studio has those because it keeps an off-screen
// `.pst-raster` container mounted during export; the Library does not. So we
// reproduce that container here: mount every slide through the SAME `<SlideView>`
// into a detached React root (createRoot + flushSync, like reportPdf), styled by
// the SAME presentation.css (`.pst-raster` is `position:fixed; left:-300vw;
// width:1280px` → off-screen, fixed 16:9 slides), wait for fonts + slide images
// to load, then hand the `.pst-raster-page` nodes to the existing downloadPdf().
//
// SlideView is purely props-driven (no studio context), so a detached root is
// safe. The (heavy) studio module + presentation.css load only when this file is
// dynamically imported — i.e. only when the user actually clicks "PDF".
import React from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { SlideView, sectionOrdinals } from "./PresentationStudio";
import { downloadPdf } from "./deckExport";
import type { Deck } from "../../lib/api";
import "./presentation.css";

// 1×1 transparent GIF. html-to-image only re-fetches image sources that aren't
// already `data:` URLs, so parking a broken <img> on this one makes its embed
// step skip the node entirely.
const BLANK_PX = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

export async function downloadDeckPdf(
  deck: Deck,
  opts?: { printTheme?: string; onProgress?: (done: number, total: number) => void },
): Promise<void> {
  if (typeof window === "undefined" || !deck?.slides?.length) return;
  const dir: "rtl" | "ltr" = deck.locale === "ar" ? "rtl" : "ltr";
  // A caller can force the deck to RASTERIZE under a different theme — the case
  // being `basic-light` for a dark deck, which otherwise prints as a full-bleed
  // black page (about half of the 110 themes are dark). The override has to land
  // here, on the container, because downloadPdf only ever sees already-rendered
  // DOM nodes: a print-theme flag on that side would be inert. The same theme
  // goes to downloadPdf on the deck it receives, so the base colour it paints the
  // page with matches the slides instead of framing a light raster in the dark
  // deck's base. Per-slide `cardColor` is authored content and still wins — this
  // swaps the theme, not the user's explicit per-card choices.
  const theme = opts?.printTheme || deck.theme;
  // The ghost numeral on a section divider is the Nth DIVIDER, not the Nth
  // slide. SlideView's sectionN is optional and falls back to `index + 1`, which
  // is only right for a deck whose dividers happen to be its first cards — the
  // studio's own PDF button and every other caller pass the real ordinal, so
  // leaving this path on the fallback made the SAME deck print "02" from
  // Export → PDF and "07" from the Library's Presentations tab, on the largest
  // glyph of the loudest slide type. sectionOrdinals is exported for exactly
  // this: one deck, one chapter counter, whichever button was pressed.
  const sectionNs = sectionOrdinals(deck.slides);

  // Reuse the studio's raster class so presentation.css positions it off-screen
  // and sizes the slides to the export width (1280px / 16:9).
  const host = document.createElement("div");
  host.className = "pst-raster";
  host.setAttribute("dir", dir);
  host.setAttribute("aria-hidden", "true");
  document.body.appendChild(host);

  const root = createRoot(host);
  try {
    flushSync(() => {
      root.render(
        <>
          {deck.slides.map((s, i) => (
            <div key={i} className="pst-raster-page">
              {/* animate={false}, for the same reason the studio's own raster host
                  passes it: every DeckChart entrance keyframe pins a from-state
                  (scaleY(0) bars, opacity-0 pie wedges, a polyline at full
                  stroke-dashoffset) with fill-mode `both`, and html-to-image
                  clones the scoped <style> along with the computed `animation`
                  shorthand — so the clone replays from t=0 and paints a chart
                  slide with gridlines, axes and legend but no data. The settle
                  sequence below waits on fonts and images, never on animations,
                  so it cannot cover for this. */}
              <SlideView slide={s} theme={theme} dir={dir} index={i} total={deck.slides.length} sectionN={sectionNs[i]} animate={false} />
            </div>
          ))}
        </>,
      );
    });

    // Wait for web fonts so text shapes correctly in the raster.
    if ((document as { fonts?: { ready?: Promise<unknown> } }).fonts?.ready) {
      try { await (document as unknown as { fonts: { ready: Promise<unknown> } }).fonts.ready; } catch { /* ignore */ }
    }
    // Wait for every slide image to finish loading (the rasterizer would otherwise
    // capture a blank/half-loaded image). onerror resolves too, so one dead URL
    // can't hang the export — and so does a 30s per-image cap, because a request
    // that merely STALLS (connection accepted, no answer, no reset) fires neither
    // event and used to hang downloadDeckPdf forever: spinner up, this host node
    // left in the document, no way out. The cap does not weaken the guarantee
    // above — nothing half-loaded is rasterized, because whatever has not arrived
    // by then is blanked in the next step. One picture missing beats an export
    // that never returns.
    const imgs = Array.from(host.querySelectorAll("img"));
    await Promise.all(imgs.map((img) =>
      img.complete
        ? Promise.resolve()
        : new Promise<void>((r) => {
            const t = setTimeout(r, 30000);
            const done = () => { clearTimeout(t); r(); };
            img.onload = done; img.onerror = done;
          }),
    ));
    // Then defuse everything that still isn't a usable bitmap: the ones that never
    // arrived (deleted asset, dead URL) and the ones the cap gave up on. While
    // cloning, html-to-image re-fetches every non-`data:` src and, when the fetch
    // fails, blanks the src and *rejects* — so a single dangling reference would
    // throw away an otherwise finished render. Pointing those at BLANK_PX skips
    // that path, and the slide exports with a gap where the picture was.
    // Re-query instead of reusing `imgs`: on a load error SlideView no longer just
    // hides the <img>, it drops it from its output and re-lays the card out
    // image-less, so some of the nodes waited on above are already detached and
    // patching them would not change the tree html-to-image walks.
    for (const img of Array.from(host.querySelectorAll("img"))) {
      if (!img.complete || img.naturalWidth === 0) img.src = BLANK_PX;
    }
    // Two frames so the auto-fit layout effect + ResizeObserver settle.
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

    const nodes = Array.from(host.querySelectorAll<HTMLElement>(".pst-raster-page"));
    if (nodes.length === 0) throw new Error("no slides rendered");
    // Margin and badge keep downloadPdf's own defaults (full-bleed, badge on);
    // only the print theme and the progress callback are ours to thread.
    await downloadPdf(theme === deck.theme ? deck : { ...deck, theme }, nodes, undefined, { onProgress: opts?.onProgress });
  } finally {
    try { root.unmount(); } catch { /* ignore */ }
    host.remove();
  }
}
