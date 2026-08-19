import React from "react";

// Professional project tile: an indigo→violet gradient tile with a crisp
// stroke folder glyph (matches the feature-icon language). A user-chosen
// emoji (anything other than the legacy 📁 default) still renders, sitting
// on the same premium tile so every project card looks consistent.
// Sizes via modifier class: sp-tile-sm (36) / default (44) / sp-tile-lg (48).
// Pass `label` when the tile is the primary/only visual identifier (chat hero,
// mobile sub-sidebar button) so screen readers get the project name; omit it on
// list cards where adjacent text already carries the label.
//
// WOW-19 — per-tile hue: pass `id` (the project's stable id) and the tile picks
// one of 6 hues (tokens.css --sp-h-0..5) via a simple char-code hash, so every
// project reads as its own self-labeled shelf instead of one flavourless violet
// grid. Omitting `id` keeps the tile on the default indigo look (projects.css's
// .sp-tile base rule), so existing call sites that can't pass an id yet don't
// regress.
export function ProjectTile({ icon, className, label, id }: { icon?: string; className?: string; label?: string; id?: string }) {
  // Clamp to a single user-perceived character: an attacker-controllable icon
  // field could carry multiple codepoints / arbitrary text and spill the box.
  const glyph = Array.from((icon || "").trim())[0] ?? "";
  // Only render as an emoji when the first grapheme is actually pictographic;
  // stray/legacy non-emoji values fall back to the crisp folder SVG.
  const showEmoji = glyph !== "" && glyph !== "📁" && /\p{Extended_Pictographic}/u.test(glyph);
  const a11y = label ? { role: "img" as const, "aria-label": label } : { "aria-hidden": true as const };
  const hueStyle = id
    ? (() => {
        const h = [...id].reduce((a, c) => a + c.charCodeAt(0), 0) % 6;
        return { "--tile-h": `var(--sp-h-${h})`, "--tile-h-soft": `var(--sp-h-${h}-soft)`, "--tile-h-line": `var(--sp-h-${h}-line)` } as React.CSSProperties;
      })()
    : undefined;
  return (
    <span className={`sp-tile${className ? ` ${className}` : ""}`} style={hueStyle} {...a11y}>
      {showEmoji ? glyph : (
        <svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 7a2 2 0 0 1 2-2h4.2a2 2 0 0 1 1.4.6L12 7h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
          <path d="M3 10h18" />
        </svg>
      )}
    </span>
  );
}
