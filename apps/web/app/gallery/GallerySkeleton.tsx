import type { CSSProperties } from "react";
import "../dashboard.css";
import "./gallery.css";

/**
 * Loading placeholder for the Library (/gallery). Mirrors the real page shell:
 * the header (title + total chip + search/sort/select toolbar), the sticky tab
 * row, then whatever body shape the active tab renders.
 *
 * Reuses the live wrapper class names (`.lib-page`, `.lib-head`,
 * `.lib-title-row`, `.lib-search`, `.lib-tabs`, `.lib-grid`, `.lib-deck-grid`,
 * `.lib-audio-list`) and the page's own `.lib-skel` shimmer tile so the skeleton
 * aligns pixel-for-pixel with the loaded page. `.lib-page` is the outer element
 * (not the global `.ps-skel`) so its max-width / centering / padding apply
 * exactly as on the real page; `role="status"` + `aria-busy` and a
 * visually-hidden label carry the accessibility contract. `/gallery` is a
 * `data-no-sidebar` route in AppShell, so there is no rail to duplicate and
 * this draws none.
 *
 * UNIFORM TILES ARE CORRECT HERE. Nothing in this grid is masonry: every tile
 * is a `.lib-frame`, which is `aspect-ratio: 1/1` (16/9 on the videos tab) with
 * `object-fit: cover` on the media inside (gallery.css). A mixed-ratio skeleton
 * would be the thing that reflows, not the fix for it.
 *
 * No hooks → safe to render from the server-component `loading.tsx`. Extracted
 * so the in-component `authLoading` branch in page.tsx renders the identical
 * skeleton.
 */

/** The tabs whose BODY shape differs. Mirrors LibTab in GalleryView.tsx. */
export type SkelTab = "files" | "images" | "videos" | "presentations" | "audio";

const TILE_COUNT = 12;
const DECK_COUNT = 6;
const AUDIO_COUNT = 5;

const srOnly: CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap",
};

/** Body for one tab, matching what GalleryView renders in its own `loading` branch. */
function Body({ tab }: { tab: SkelTab }) {
  // Decks are their own grid at 4/3 (.lib-deck-skel), NOT the square media grid.
  if (tab === "presentations") {
    return (
      <div className="lib-deck-grid">
        {Array.from({ length: DECK_COUNT }).map((_, i) => (
          <span key={i} className="lib-skel lib-deck-skel" aria-hidden="true" />
        ))}
      </div>
    );
  }
  // Audio is a vertical list of fixed-height rows, not tiles.
  if (tab === "audio") {
    return (
      <div className="lib-audio-list">
        {Array.from({ length: AUDIO_COUNT }).map((_, i) => (
          <span key={i} className="lib-skel" style={{ aspectRatio: "auto", height: 86 }} aria-hidden="true" />
        ))}
      </div>
    );
  }
  // Files has no grid at all — it is always the empty-state block. Drawing 12
  // tiles for it meant a full-height grid collapsing to a 380px column.
  if (tab === "files") {
    return (
      <div className="lib-empty" aria-hidden="true">
        <span className="lib-skel" style={{ width: 88, height: 88, aspectRatio: "auto", borderRadius: 24 }} />
        <span className="lib-skel" style={{ width: 200, height: 20, aspectRatio: "auto", borderRadius: 8 }} />
        <span className="lib-skel" style={{ width: "100%", height: 34, aspectRatio: "auto", borderRadius: 8 }} />
        <span className="lib-skel" style={{ width: 150, height: 38, aspectRatio: "auto", borderRadius: 10 }} />
      </div>
    );
  }
  // images / videos: the square media grid. `data-wide` is the SAME switch the
  // real tile uses (gallery.css `.lib-skel[data-wide]` → 16/9), so the videos
  // tab does not start as squares and then snap to widescreen.
  return (
    <div className="lib-grid">
      {Array.from({ length: TILE_COUNT }).map((_, i) => (
        <span key={i} className="lib-skel" data-wide={tab === "videos" || undefined} aria-hidden="true" />
      ))}
    </div>
  );
}

export default function GallerySkeleton({
  hideTabs = false,
  tab = "images",
}: { hideTabs?: boolean; tab?: SkelTab } = {}) {
  return (
    <div className="lib-page" role="status" aria-busy="true">
      <span style={srOnly}>Loading library…</span>

      {/* Header: title row + toolbar (search / sort / select) */}
      <div className="lib-head">
        <div className="lib-title-row">
          {/* A real <h1> so `.lib-title-row h1 { font-size: 34px }` — and its
              ≤560px 28px override — size the placeholder. The block is 0.78em
              tall inside a 1.2em line box, so it shrinks with the heading on a
              phone instead of holding a hardcoded desktop 34px. */}
          <h1 style={{ display: "flex", alignItems: "center", height: "1.2em" }} aria-hidden="true">
            <span className="lib-skel" style={{ width: 220, height: "0.78em", aspectRatio: "auto", borderRadius: 10 }} />
          </h1>
          <span className="lib-skel" style={{ width: 64, height: 14, aspectRatio: "auto", borderRadius: 7 }} aria-hidden="true" />
        </div>
        <div className="lib-toolbar">
          {/* `.lib-search` carries flex:1 / min-width:200px / max-width:380px in
              gallery.css — let the class own those instead of repeating them
              inline, so the field cannot drift from the real one. */}
          <span className="lib-search lib-skel" style={{ height: 38, aspectRatio: "auto", borderRadius: 10 }} aria-hidden="true" />
          <span className="lib-skel" style={{ width: 132, height: 38, aspectRatio: "auto", borderRadius: 10 }} aria-hidden="true" />
          <span className="lib-skel" style={{ width: 84, height: 38, aspectRatio: "auto", borderRadius: 10 }} aria-hidden="true" />
        </div>
      </div>

      {/* Tab row: four pills, one per entry in GalleryView's TABS (Files /
          Images / Videos / Presentations). Hidden in feature-scoped ?only mode,
          where the real page renders no tab bar at all. */}
      {!hideTabs && (
        <div className="lib-tabs" aria-hidden="true">
          {[120, 110, 118, 168].map((w, i) => (
            <span key={i} className="lib-skel" style={{ width: w, height: 36, aspectRatio: "auto", borderRadius: 999, flex: "0 0 auto" }} />
          ))}
        </div>
      )}

      <Body tab={tab} />
    </div>
  );
}
