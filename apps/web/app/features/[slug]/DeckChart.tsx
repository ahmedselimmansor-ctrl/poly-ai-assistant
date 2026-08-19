"use client";

import React, { useLayoutEffect, useRef, useState } from "react";
import type { DeckDataPoint } from "../../lib/api";

// DeckChart renders a deck chart slide as pure inline SVG (zero dependencies),
// so it scales with the slide's container-query sizing AND rasterizes cleanly
// into the PDF export (html-to-image). Colors come from the theme's CSS vars
// (--dk-accent / --dk-line / --dk-muted / --dk-ink / --dk-base) already in
// scope on the .dk-slide. The cartesian charts (bar/column/line/area) use a
// uniform-scale SVG (preserveAspectRatio meet) so axis text, gridlines and
// value labels stay crisp and undistorted — the Gamma look.

const VB = 100; // pie/donut square viewBox

// WOW-22c — pre-mount / no-JS fallback ONLY: cycles the theme's already-
// defined --dk-cat-1..8 OKLCH categorical ramp (presentation.css ~1579-1603)
// instead of a monochrome accent→ink fade, so even the first paint (before
// useLayoutEffect resolves computed styles below) reads as distinct hues.
// EIGHT slots, not five: the sanitizer caps a chart at 8 points
// (decks.go ~1247) and the CSS now declares cat-6/7/8, so the modulo no longer
// wraps in practice — at five it repainted slots 6/7/8 as exact copies of
// cat-1/2/3, i.e. two identical marks in one legend.
function palette(n: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < n; i++) out.push(`var(--dk-cat-${(i % 8) + 1})`);
  return out;
}
// Concrete-RGB palette (used once the theme colors are resolved from computed
// styles). The PDF raster (html-to-image) can't resolve var()/color-mix() inside
// SVG fills — they fall back to black — so for export fidelity the bars/text use
// real rgb() values, computed here by mixing the accent toward the base in JS.
// Parses the two shapes a color reaches us in: a hex literal (the hard-coded
// fallbacks below) and an rgb()/rgba() string (what resolveColor() hands back
// once the browser has computed a theme token). Anything else — an unresolved
// oklch()/color-mix() token — returns null, which is the signal every caller
// uses to drop to a raster-safe path.
function toRgb(col: string): [number, number, number] | null {
  const s = (col || "").trim();
  const fn = s.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
  if (fn) return [Math.round(+fn[1]), Math.round(+fn[2]), Math.round(+fn[3])];
  const m = s.replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(m)) return [parseInt(m[0] + m[0], 16), parseInt(m[1] + m[1], 16), parseInt(m[2] + m[2], 16)];
  if (/^[0-9a-f]{6}$/i.test(m)) return [parseInt(m.slice(0, 2), 16), parseInt(m.slice(2, 4), 16), parseInt(m.slice(4, 6), 16)];
  return null;
}
function mixRgb(a: [number, number, number], b: [number, number, number], t: number): string {
  const r = Math.round(a[0] * t + b[0] * (1 - t)), g = Math.round(a[1] * t + b[1] * (1 - t)), bl = Math.round(a[2] * t + b[2] * (1 - t));
  return `rgb(${r}, ${g}, ${bl})`;
}
function paletteFrom(n: number, accent: string, ink: string): string[] {
  const a = toRgb(accent), b = toRgb(ink);
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    // Accent fraction, stepping toward INK (mirrors palette()). SPREAD across the
    // series, not a fixed 0.12 step: the fixed step hit the 0.42 floor at i=4, so
    // every point from the 5th on painted one identical colour — and the
    // sanitizer allows 8, so half an 8-point chart came out the same shade.
    const t = n > 1 ? 0.90 - (0.48 * i) / (n - 1) : 0.90;
    out.push(a && b ? mixRgb(a, b, t) : (accent || "#a78bfa"));
  }
  return out;
}

// Axis top/bottom. The ladder is deliberately FINE (1/1.5/2/2.5/3/4/5/6/8/10
// rather than the classic 1/2/5/10) so the tallest datum lands high in the plot:
// on the coarse ladder niceMax(21) → 50 drew the tallest bar at 42% of the plot
// height, which reads as "nothing happened". Fine steps keep it at ~80–95%.
function niceMax(v: number): number {
  if (v <= 0) return 1;
  const mag = Math.pow(10, Math.floor(Math.log10(v)));
  const f = v / mag;
  const nf = f <= 1 ? 1 : f <= 1.5 ? 1.5 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 3 ? 3 : f <= 4 ? 4 : f <= 5 ? 5 : f <= 6 ? 6 : f <= 8 ? 8 : 10;
  return nf * mag;
}

// Gap BETWEEN gridlines, on the classic 1/2/2.5/5/10 ladder. Ticks are then
// anchored at zero (below) rather than spread evenly across the span, which is
// what guarantees the zero rule is one of the drawn lines on mixed-sign charts.
// Rounds DOWN onto the ladder so the span always carries AT LEAST GRID_LINES
// intervals. Rounding up combined the coarse step ladder with the zero anchor to
// lose the density the fine niceMax ladder exists to protect: on [100, 60, -5],
// span 105 → niceStep(26.25) → 50 → ticks {0, 50, 100}, i.e. three reference
// lines for a whole P&L. Down-rounding gives 25 → {0, 25, 50, 75, 100}. The fine
// niceMax ladder bounds the other end — the worst top/GRID_LINES lands one rung
// low, so this never emits more than ~6 intervals.
function niceStep(v: number): number {
  if (!(v > 0)) return 1;
  const mag = Math.pow(10, Math.floor(Math.log10(v)));
  const f = v / mag;
  const nf = f >= 5 ? 5 : f >= 2.5 ? 2.5 : f >= 2 ? 2 : 1;
  return nf * mag;
}

// Compact axis/value number: 1500 → "1.5k", 2_300_000 → "2.3M".
// The band comes off the RAW magnitude, but trim() then rounds to ~3 significant
// figures and can carry the mantissa THROUGH that band: 999_600 is below 1e6, so
// it banded as "k" and printed "1000k" — a compaction that failed to compact, in
// the largest number on the slide (the donut hole is a SUM, so it lands within a
// rounding step of a round million whenever the slices nearly make one). Band
// first, then promote if the rounded mantissa reached 1000. "B" has no next rung
// and keeps the raw band: a trillion is outside this vocabulary either way.
function fmtNum(v: number): string {
  const a = Math.abs(v);
  if (a >= 1e9) return trim(v / 1e9) + "B";
  if (a >= 1e6) return banded(v, 1e6, "M", "B");
  if (a >= 1e3) return banded(v, 1e3, "k", "M");
  return trim(v);
}
function banded(v: number, unit: number, suffix: string, next: string): string {
  const s = trim(v / unit);
  return Math.abs(Number(s)) >= 1000 ? trim(v / (unit * 1000)) + next : s + suffix;
}
// fmtVal is fmtNum plus the point's own unit symbol. The generator prompt now
// tells the model to keep the unit OUT of the label ("Revenue", unit "$M") and
// put it here instead, so if nothing appends it the chart silently loses the
// units it used to print inside the label — the value reads "42" with no
// statement of what 42 measures. No space before the suffix: these are symbols
// ("%", "$M", "ms"), not words, and the values are already tabular-nums.
function fmtVal(v: number, unit?: string): string {
  return unit ? fmtNum(v) + unit : fmtNum(v);
}
// commonUnit returns the unit shared by EVERY point, else "". Axis gridlines
// label the scale, not a point, so they may only carry a unit when the whole
// series agrees on one — a mixed series would otherwise stamp the first point's
// symbol onto every other point's magnitude.
function commonUnit(pts: { unit?: string }[]): string {
  const u = pts[0]?.unit || "";
  return u && pts.every((p) => (p.unit || "") === u) ? u : "";
}
// Magnitude-aware: a fixed 1-decimal round silently destroyed small numbers —
// Math.round(0.045 * 10) / 10 === 0, so a chart of [0.02, 0.03, 0.04] drew the
// right bars under three labels reading "0". Keep ~3 significant figures by
// scaling the decimals to the magnitude (0-4), then strip trailing zeros so the
// common cases still print as "1.5k" / "12.3" and not "1.50k" / "12.300".
function trim(v: number): string {
  if (!isFinite(v) || v === 0) return "0";
  const d = Math.min(4, Math.max(0, 2 - Math.floor(Math.log10(Math.abs(v)))));
  return v.toFixed(d).replace(/\.(\d*?)0+$/, (_m, keep: string) => (keep ? "." + keep : ""));
}
// Slices by CODE POINT: String.slice() cuts UTF-16 units, so a label truncated
// mid-surrogate (emoji, CJK ext, a math-italic glyph) ended in a lone half that
// paints as U+FFFD (the replacement box) right before the ellipsis.
function clampLabel(s: string, n: number): string {
  const cp = [...s];
  return cp.length > n ? cp.slice(0, n - 1).join("") + "…" : s;
}
// First-strong bidi direction of a USER-authored string. Every numeric <text>
// below pins direction:ltr, but a category label is the one string in the chart
// that may legitimately be Arabic, so it gets the direction its own first strong
// character implies rather than the deck's: under the inherited rtl a mixed
// label like "Q1 2024" bidi-reorders to "2024 Q1" (the space between an L run
// and an EN run resolves to the RTL paragraph level and swaps them).
const RTL_STRONG = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const STRONG = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]|[A-Za-z\u00C0-\u02FF\u0370-\u058F\u0900-\u1FFF]/;
function dirOf(s: string): "rtl" | "ltr" {
  const m = s.match(STRONG);
  return m && RTL_STRONG.test(m[0]) ? "rtl" : "ltr";
}

export type DeckChartType = "bar" | "column" | "line" | "area" | "pie" | "donut";

function DeckChartImpl({ type, data, dir, theme, animate = true }: {
  type: DeckChartType;
  data: DeckDataPoint[];
  dir: "rtl" | "ltr";
  theme?: string;
  // The keyframes below all PIN a from-state (`both`/`forwards`: scaleY(0),
  // opacity 0, stroke-dashoffset 300), so anything that rasterizes a chart on
  // its FIRST frame — the PDF export, a thumbnail — captures a blank or
  // half-drawn chart instead of the data. Surfaces that snapshot rather than
  // watch pass animate={false} and get the finished frame on the first paint.
  // Default true: the live canvas is the common case and keeps its entrance.
  animate?: boolean;
}) {
  // Resolve the theme's CSS-var colors to concrete rgb/hex from the mounted
  // element (inherits --dk-* from the .dk-slide[data-theme] ancestor). The SVG
  // then fills with REAL colors so the PDF raster doesn't render black bars.
  // Re-resolves on theme change. Falls back to the CSS vars before mount.
  const rootRef = useRef<HTMLDivElement>(null);
  const [c, setC] = useState<{ accent: string; base: string; muted: string; ink: string; line: string; cat: string[] } | null>(null);
  // Chart text sizes, in viewBox USER UNITS, derived from the deck's type ramp
  // (measured in the layout effect below). null until measured — the fsCap/fsVal
  // fallbacks further down are the sizes this chart carried before the ramp
  // reached it, so the pre-mount frame is unchanged.
  const [fsu, setFsu] = useState<{ cap: number; body: number } | null>(null);
  // SVG url(#id) references resolve DOCUMENT-wide, and the studio has every
  // slide in the DOM at once — so per-instance ids, or slide 7's bars would
  // paint with slide 2's gradients (and its theme's shadow color). The colons
  // useId() emits are legal in an id but awkward in url()/selectors; strip them.
  const uid = React.useId().replace(/[^a-zA-Z0-9_-]/g, "");
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const s = getComputedStyle(el);
    // Custom properties compute as TOKENS, not colors: --dk-cat-2 comes back as
    // the literal "oklch(from #e0512f l c calc(h + 38))" and --dk-muted as a
    // color-mix(). Handing those to an SVG fill is exactly the failure the rgb()
    // path above exists to prevent — they rasterize black in the PDF export and
    // render black on any engine without relative-color support. So every token
    // goes through a hidden probe span to be resolved by the browser itself.
    // A sentinel catches tokens the engine REJECTS (assigning an invalid color
    // leaves the previous one in place) — we return the raw token then, and the
    // callers fall back to a palette they can compute themselves.
    const SENTINEL = "rgb(1, 2, 3)";
    const probe = document.createElement("span");
    // Out of flow, unpainted, zero-size — but LAID OUT. display:none would do for
    // the color reads (computed style resolves without a box) but not for the
    // font-size measurement at the end of this effect, which measures a real box.
    // Absolute positioning also keeps it from becoming a flex item of .dk-chart.
    probe.style.cssText = "position:absolute;visibility:hidden;pointer-events:none;display:block;height:0";
    el.appendChild(probe);
    // …but the probe alone is NOT enough, and assuming it was is why the WOW-22c
    // ramp never actually reached the screen. getComputedStyle only serializes
    // to rgb() for LEGACY colors; measured in Chrome, --dk-cat-2 resolves to
    // "oklch(0.6237 0.1848 72.58)" and --dk-muted to "color(srgb 0.915 0.607
    // 0.537)". Both are real, paintable colors — but neither parses in toRgb(),
    // so catOk below went false on every theme and the chart always fell back to
    // the monochrome accent→ink fade, with footOf() having no numbers to mix.
    // Second stage: paint the resolved color into a 1×1 canvas and read the
    // pixel back. The engine does its own conversion to sRGB, so we get exactly
    // the bytes it would have painted — concrete for the PDF raster and
    // parseable by mixRgb(). Same invalid-token sentinel idiom (an unparseable
    // value leaves the previous fillStyle in place). Anything translucent is
    // returned untouched: --dk-muted is rgba(…, 0.86) on hero-image slides and
    // --dk-line is rgba() in every theme, and flattening their alpha here would
    // silently darken gridlines and axis text.
    const cv = document.createElement("canvas");
    cv.width = cv.height = 1;
    const cx2 = cv.getContext("2d", { willReadFrequently: true });
    const toSrgb = (col: string): string => {
      if (!cx2) return col;
      try {
        cx2.clearRect(0, 0, 1, 1);
        cx2.fillStyle = "#010203"; // sentinel: survives an unparseable assignment
        cx2.fillStyle = col;
        cx2.fillRect(0, 0, 1, 1);
        const d = cx2.getImageData(0, 0, 1, 1).data;
        if (d[3] !== 255 || (d[0] === 1 && d[1] === 2 && d[2] === 3)) return col;
        return `rgb(${d[0]}, ${d[1]}, ${d[2]})`;
      } catch {
        return col; // tainted/blocked canvas — keep the paintable string
      }
    };
    const resolve = (tok: string): string => {
      if (!tok) return tok;
      probe.style.color = SENTINEL;
      probe.style.color = tok;
      const got = getComputedStyle(probe).color;
      const out = !got || got.replace(/\s+/g, "") === SENTINEL.replace(/\s+/g, "") ? tok : got;
      // Already an rgb()/rgba()/hex we can do arithmetic on? Leave it exactly as
      // the engine gave it (this is the only path that preserves alpha).
      return toRgb(out) ? out : toSrgb(out);
    };
    const g = (n: string, f: string) => resolve(s.getPropertyValue(n).trim() || f);
    // WOW-22c — resolve the theme's --dk-cat-1..8 OKLCH categorical ramp
    // (declared once on .dk-slide, presentation.css ~1579-1603) instead of
    // building our own accent→ink monochrome fade, so multi-series charts
    // cycle 8 genuinely distinct hues rather than opacity steps. EIGHT because
    // the sanitizer caps a chart at 8 points (decks.go ~1247): at five, cols
    // below wrapped and slots 6/7/8 repainted cat-1/2/3 exactly.
    // Stops at the first slot the stylesheet does not DECLARE rather than
    // padding it with --dk-accent: cat-1 IS the accent, so a theme carrying
    // only the legacy 1..5 would paint three duplicate slots — strictly worse
    // than wrapping the five it does have, which is what a short array gives
    // us for free. No tokens at all leaves the ramp empty, catOk goes false
    // below, and the chart drops to the computable accent→ink fade.
    const cat: string[] = [];
    for (let n = 1; n <= 8; n++) {
      const tok = s.getPropertyValue(`--dk-cat-${n}`).trim();
      if (!tok) break;
      cat.push(resolve(tok));
    }
    setC({ accent: g("--dk-accent", "#a78bfa"), base: g("--dk-base", "#0b1020"), muted: g("--dk-muted", "#9aa3b2"), ink: g("--dk-ink", "#f5f5f7"), line: g("--dk-line", "#2a3147"), cat });
    // Chart labels were the last text in the renderer sized outside the type
    // ramp, so they alone ignored --dk-fs-scale (the per-script optical bump),
    // --dk-fit and the MOB-3 px floors. They cannot simply BE the token: a
    // font-size inside a viewBox is measured in USER UNITS, so
    // `font-size: var(--dk-fs-caption)` renders at (svgWidth/100)× its intent —
    // measured in Chrome, the old MOB-30 `font-size:3.2cqw` rule on a 400px
    // container painted 57px-tall labels, not the ~12px it was written for.
    // So resolve each token as a LENGTH on the probe and divide by the svg's own
    // width: one user unit is svgWidth/100 px, hence units = tokenPx * 100 / svgW.
    // Both sides are read with getBoundingClientRect under the same ancestors, so
    // SlideView's auto-fit transform:scale() cancels out of the ratio and never
    // has to be known here.
    const measure = () => {
      const svg = el.querySelector("svg");
      const sw = svg ? svg.getBoundingClientRect().width : 0;
      // No width: not laid out yet, or a rail thumb whose content-visibility:auto
      // has skipped it. Keep the last good ratio rather than divide by ~0.
      if (!(sw > 8)) return;
      const u = (tok: string) => {
        probe.style.width = tok;
        return (probe.getBoundingClientRect().width * 100) / sw;
      };
      const cap = u("var(--dk-fs-caption)"), body = u("var(--dk-fs-body)");
      probe.style.width = "";
      if (!(cap > 0.2 && body > 0.2)) return;
      setFsu((p) => (p && Math.abs(p.cap - cap) < 0.02 && Math.abs(p.body - body) < 0.02 ? p : { cap, body }));
    };
    measure();
    // The ratio is width-INVARIANT while the cqw arm of the token is the one that
    // wins — both sides scale with the container — so this only has to re-run when
    // a px floor starts binding or a stage re-declares the ramp (present mode,
    // phone stage). Both change the chart's own box, which is what we observe.
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => { ro.disconnect(); probe.remove(); };
  }, [theme]);
  const accent = c?.accent ?? "var(--dk-accent)";
  const base = c?.base ?? "var(--dk-base)";
  const muted = c?.muted ?? "var(--dk-muted)";
  const ink = c?.ink ?? "var(--dk-ink)";
  const line = c?.line ?? "var(--dk-line)";
  // Darkened foot of a bar's gradient — the bar's OWN color eased 74% toward the
  // base, so bars keep their dimension now that each one carries its category's
  // hue. Concrete rgb() once the theme colors resolve so the PDF raster — which
  // can't resolve color-mix() in SVG — stays faithful; color-mix() is the
  // pre-mount fallback.
  const baseRgb = c ? toRgb(c.base) : null;
  const footOf = (col: string): string => {
    const a = toRgb(col);
    return a && baseRgb ? mixRgb(a, baseRgb, 0.74) : `color-mix(in srgb, ${col} 74%, ${base})`;
  };
  // Flood colour for the pie's drop-shadow. --dk-ink is the PAPER'S OPPOSITE, so
  // on dark themes it resolves near-white (#f5f5f5 on mono over a #101013 base)
  // and the "soft shadow" painted as a white bloom around the disc — a render
  // artefact next to the crisp base-coloured slice strokes. A shadow is dark on
  // both polarities, so take whichever of ink/base is darker; pre-mount neither
  // is an rgb() we can measure, and ink (the light-theme answer) is the fallback.
  const lumOf = (col: string): number | null => {
    const v = toRgb(col);
    return v ? 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2] : null;
  };
  const shadowCol = (() => {
    const li = lumOf(ink), lb = lumOf(base);
    return li !== null && lb !== null && lb < li ? base : ink;
  })();
  // Text sizes in viewBox units: category + value-axis labels are a CAPTION role,
  // the numbers on the marks are a BODY role. The fallbacks are the sizes used
  // before the ramp reached the chart, so an unmeasurable chart looks exactly as
  // it did rather than collapsing to nothing.
  const fsCap = fsu?.cap ?? 2.2;
  const fsVal = fsu?.body ?? 2.6;
  // Vertical geometry of the CARTESIAN box, declared here rather than with the
  // rest of the plot bounds because the empty state below has to draw into the
  // same box: it used to declare a flat viewBox height of 60 against a real
  // chart's ~55.2, so deleting the last row made the slide grow instead of
  // shrink. catBaseline's `negBand` reserves the strip the NEGATIVE value labels
  // hang into — they sit fsVal*1.3 below their bar, and the deepest bar lands ON
  // the axis floor whenever minV is on the niceMax ladder, which put that
  // baseline 0.34 units from the category row and printed "-20" through "Q2".
  const plotT = 5, plotB = 50; // cats below the plot
  const catBaseline = (negBand: number) => plotB + 1.9 + fsCap + negBand;
  const boxH = (negBand: number) => Math.round((catBaseline(negBand) + fsCap * 0.32 + 0.4) * 10) / 10;
  // Animation is opted out per CLASS, not with `animation:none`: .dk-line-draw
  // sets stroke-dashoffset:300 as a static declaration OUTSIDE its keyframes, so
  // only dropping the class clears the from-state a capture would otherwise bake in.
  const acls = (cls: string) => (animate ? cls : undefined);
  const adelay = (d: string): React.CSSProperties | undefined => (animate ? { animationDelay: d } : undefined);
  const pts = (data || []).filter((d) => typeof d.value === "number" && isFinite(d.value as number));
  // Designed empty state (was: return null → a blank gap on the slide). A dashed
  // rounded frame + centered "No data" in the muted tone reads as intentional.
  if (pts.length < 1) {
    return (
      <div ref={rootRef} className="dk-chart dk-chart-cartesian" dir={dir}>
        <svg className="dk-chart-svg" viewBox={`0 0 100 ${boxH(0)}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label="No data">
          <rect x="2" y="2" width="96" height={boxH(0) - 4} rx="3" fill="none" stroke={line} strokeOpacity="0.5" strokeWidth="0.4" strokeDasharray="2 1.6" />
          {/* Sized off the ramp like every other string in the chart — the literal
              4 was the last text in here still ignoring --dk-fs-scale and the
              phone floors. 1.5× body is the same relation the literal had to the
              pre-ramp fsVal. */}
          <text x="50" y={boxH(0) / 2} textAnchor="middle" dominantBaseline="middle" fontSize={fsVal * 1.5} fill={muted} fontWeight="600">No data</text>
        </svg>
      </div>
    );
  }
  const vals = pts.map((d) => d.value as number);
  // WOW-22c — once mounted, cycle the theme's resolved --dk-cat-1..8 ramp
  // (real hues, not an accent→ink fade) for categorical series; paletteFrom
  // stays as the pre-mount/PDF-raster-safe fallback (its rgb() output is
  // required there — inline SVG fills can't resolve var()/color-mix()) for
  // the brief pre-useLayoutEffect frame when `c` is still null.
  // catOk is the real gate: the ramp is only usable if every slot came back as a
  // concrete color. On an engine without relative-color support the oklch(from…)
  // tokens survive resolution unchanged and would paint black, so the whole
  // chart drops to the computable accent→ink fade rather than half a ramp.
  const catOk = !!c && c.cat.length > 0 && c.cat.every((v) => !!toRgb(v));
  // The modulo is NOT dead now that the ramp runs to 8 and the sanitizer caps a
  // chart at 8 points: the resolver stops at the first undeclared slot, so a
  // stylesheet carrying only the legacy 1..5 hands us five and this wraps them.
  const cols = c && catOk
    ? Array.from({ length: pts.length }, (_, i) => c.cat[i % c.cat.length])
    : c ? paletteFrom(pts.length, c.accent, c.ink) : palette(pts.length);
  // Accessible summary of the data so the chart isn't invisible to screen
  // readers (it was role=img + aria-hidden, which hid it and its data entirely).
  const ariaLabel = pts.map((d) => `${d.label || ""}: ${d.value}`).join(", ") || "chart";

  if (type === "pie" || type === "donut") {
    // pie/donut are magnitude-only; a negative datum contributes its absolute share.
    const pieVals = vals.map((v) => Math.abs(v));
    const total = pieVals.reduce((a, b) => a + b, 0) || 1;
    // Largest-remainder (Hamilton) rounding so the legend's displayed integer
    // percentages always sum to exactly 100 (no 99%/101% drift from rounding
    // each slice in isolation). Arc geometry above uses raw fractions, untouched.
    // An ALL-ZERO series is the one case that must not be forced to 100: the
    // `|| 1` guard on total makes every raw share 0, leaving 100 points of
    // remainder to hand out, so a chart of genuine zeros drew no arcs at all
    // under a legend reading "1%" on every row. This is newly reachable — value
    // carries no omitempty server-side now, so an all-zero series arrives as
    // data instead of being erased into the "No data" state. Nothing to
    // apportion when there is no total; every row is honestly 0%.
    const pcts = (() => {
      const raw = pieVals.map((v) => (v / total) * 100);
      const floors = raw.map((p) => Math.floor(p));
      let rem = pieVals.some((v) => v > 0) ? 100 - floors.reduce((a, b) => a + b, 0) : 0;
      const order = raw
        .map((p, i) => ({ i, frac: p - Math.floor(p) }))
        .sort((a, b) => b.frac - a.frac);
      const out = floors.slice();
      for (let k = 0; k < order.length && rem > 0; k++, rem--) out[order[k].i]++;
      return out;
    })();
    // Centred in its own viewBox. cx=34 left 36 units of the square dead on the
    // right, which the flex gap to the legend then added to — the pie read as
    // shoved into a corner. Nothing else is drawn inside this viewBox.
    // r=44, not 30: at r=30 the disc used 4.8% of the chart region's ink and sat
    // in a ring of dead margin 161px wide on every side — a pie that fills its
    // box reads as the subject of the slide, a 60%-scale one as an afterthought.
    // 6 units of clearance is left for the feDropShadow below (dy 0.6 plus ~3
    // units of blur), whose own filter region is -20%/140% of the disc's bbox.
    // `inner` holds the 0.633 hole ratio the donut was drawn at.
    const cx = 50, cy = 50, r = 44;
    const inner = type === "donut" ? 28 : 0;
    const grandTotal = pieVals.reduce((a, b) => a + b, 0);
    let a0 = -Math.PI / 2;
    const arcs = pts.map((_d, i) => {
      const frac = pieVals[i] / total;
      const a1 = a0 + frac * Math.PI * 2;
      const large = frac > 0.5 ? 1 : 0;
      const x0 = cx + r * Math.cos(a0), y0 = cy + r * Math.sin(a0);
      const x1 = cx + r * Math.cos(a1), y1 = cy + r * Math.sin(a1);
      let path: string;
      // A single 100% slice has frac===1 → a1 === a0 (mod 2π), so start===end and
      // an SVG arc with identical endpoints is degenerate (draws nothing). Render
      // a full slice as TWO semicircle arcs so the circle is non-degenerate.
      const full = frac >= 0.999999;
      if (inner > 0) {
        const ix0 = cx + inner * Math.cos(a1), iy0 = cy + inner * Math.sin(a1);
        const ix1 = cx + inner * Math.cos(a0), iy1 = cy + inner * Math.sin(a0);
        if (full) {
          const mx = cx + r * Math.cos(a0 + Math.PI), my = cy + r * Math.sin(a0 + Math.PI);
          const imx = cx + inner * Math.cos(a0 + Math.PI), imy = cy + inner * Math.sin(a0 + Math.PI);
          path = `M${x0} ${y0} A${r} ${r} 0 1 1 ${mx} ${my} A${r} ${r} 0 1 1 ${x1} ${y1} L${ix0} ${iy0} A${inner} ${inner} 0 1 0 ${imx} ${imy} A${inner} ${inner} 0 1 0 ${ix1} ${iy1} Z`;
        } else {
          path = `M${x0} ${y0} A${r} ${r} 0 ${large} 1 ${x1} ${y1} L${ix0} ${iy0} A${inner} ${inner} 0 ${large} 0 ${ix1} ${iy1} Z`;
        }
      } else if (full) {
        const mx = cx + r * Math.cos(a0 + Math.PI), my = cy + r * Math.sin(a0 + Math.PI);
        path = `M${x0} ${y0} A${r} ${r} 0 1 1 ${mx} ${my} A${r} ${r} 0 1 1 ${x1} ${y1} Z`;
      } else {
        path = `M${cx} ${cy} L${x0} ${y0} A${r} ${r} 0 ${large} 1 ${x1} ${y1} Z`;
      }
      a0 = a1;
      return <path key={i} d={path} fill={cols[i]} stroke={base} strokeWidth="0.5" />;
    });
    return (
      <div ref={rootRef} className="dk-chart" dir={dir}>
        <svg className="dk-chart-svg" viewBox={`0 0 ${VB} ${VB}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={ariaLabel}>
          <defs>
            {/* Soft drop-shadow lifts the pie/donut off the slide (Gamma look). */}
            <filter id={`${uid}-pieShadow`} x="-20%" y="-20%" width="140%" height="140%">
              <feDropShadow dx="0" dy="0.6" stdDeviation="1.1" floodColor={shadowCol} floodOpacity="0.18" />
            </filter>
            {/* MOB-54: on narrow phone slides stack the chart above its legend.
                The companion `max-height:none` reset is gone with the rule it
                undid — presentation.css no longer sets any max-height on
                .dk-chart-legend, so it was shipping a no-op declaration once per
                chart instance. */}
            <style>{`
              @container (max-width: 420px){
                .dk-chart:not(.dk-chart-cartesian){flex-direction:column;align-items:stretch}
              }
            `}</style>
          </defs>
          <g filter={`url(#${uid}-pieShadow)`} className={acls("dk-pie-grow")}>{arcs}</g>
          {type === "donut" && (() => {
            const tot = fmtVal(grandTotal, commonUnit(pts));
            // 3.4× body, not a literal 9: that literal was this ratio frozen at
            // the pre-ramp fsVal 2.6, so the deck's headline number was the last
            // string in the chart ignoring --dk-fs-scale and the MOB-30 floors.
            // Then shrink to the HOLE: an 8-char total (a 4-char sum with a
            // 4-char unit) measured wider than the hole and printed straight
            // across the coloured ring. 0.6em is the tabular-figure advance; 0.9
            // keeps a margin of hole either side.
            const fs = Math.min(fsVal * 3.4, (inner * 2 * 0.9) / Math.max(1, tot.length * 0.6));
            return <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central" fontSize={fs} fontWeight="800" fill={ink} letterSpacing="-0.3" style={{ direction: "ltr" }}>{tot}</text>;
          })()}
        </svg>
        <ul className="dk-chart-legend">
          {pts.map((d, i) => (
            <li key={i}>
              {/* Swatch sized in em, not cqw, so it tracks whatever font-size the
                  legend row ends up with (--dk-fs-body) instead of silently
                  becoming an oversized block next to it. 0.78em, not 1.2em: a key
                  should match the CAP-HEIGHT of the label it keys (~0.72em for
                  this face). At 1.2em it stood 21px taller than the caps beside
                  it on a 1920 stage and read as a colour block, not a key. The
                  radius keeps the same 0.28 corner ratio it had at 1.2em. */}
              <span className="dk-chart-sw" style={{ background: cols[i], width: "0.78em", height: "0.78em", borderRadius: "0.22em" }} />
              <span className="dk-chart-lbl">{d.label || ""}</span>
              {/* Color the value per-slice so it ties back to its arc (CSS forced
                  accent on every value, disconnecting it from the slice color). */}
              <span className="dk-chart-val" style={{ color: cols[i] }}>{pcts[i]}%</span>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  // ── Cartesian: bar / column / line / area ──────────────────────────────────
  // Uniform-scale viewBox so text + lines never distort.
  const isLine = type === "line" || type === "area";
  // Scale spans the real data range with a zero baseline, so negative values
  // (losses/deltas) plot below zero instead of being clamped to nothing.
  const minV = Math.min(...vals, 0);
  const maxV = Math.max(...vals);
  // For all-negative data, drop the top to 0 so the plot uses the full negative
  // range instead of reserving its upper half for a phantom positive axis. Keep
  // the legacy top=1 fallback when every datum is zero (reachable via "Add row",
  // and now also via a legitimate 0 from the API) so the axis doesn't collapse
  // to a stack of "0" ticks.
  const top = maxV > 0 ? niceMax(maxV) : (minV < 0 ? 0 : 1);
  const bot = minV < 0 ? -niceMax(-minV) : 0;
  const span = (top - bot) || 1;
  // RTL decks read right-to-left: mirror the category axis so the first category
  // sits on the right and the value axis moves to the RIGHT margin. dir={dir} on
  // the wrapper does NOT affect SVG coordinates, so we mirror x() + swap the
  // axis-label margin explicitly (kept inside the 0–100 viewBox in both dirs).
  // It DOES affect text though: `direction: rtl` inherits into the <svg>, where
  // text-anchor start/end are direction-relative and a leading minus gets
  // bidi-reordered to the wrong side ("-5" → "5-"). Every numeric <text> below
  // therefore pins direction:ltr and anchors physically.
  const rtl = dir === "rtl";
  // ONE tick set drives both the gridlines and the axis numbers, so every drawn
  // line is labelled and every label has a line (they used to be two different
  // sets: 3 labels against 5 lines). Ticks are ANCHORED AT ZERO rather than
  // spread evenly over the span — with top=100/bot=-5 the even spread was
  // [-5, 21.25, 47.5, 73.75, 100], i.e. an orphaned "0" label and no baseline to
  // read a mixed-sign chart against. Multiples of a nice step always include 0.
  // Computed BEFORE the plot box because the axis gutter is measured from the
  // widest label in this set.
  const GRID_LINES = 4; // target intervals across the value span
  const tickStep = niceStep(span / GRID_LINES);
  const gridVals: number[] = [];
  for (let k = Math.ceil(bot / tickStep - 1e-9); k <= Math.floor(top / tickStep + 1e-9); k++) gridVals.push(k * tickStep);
  // Value-axis gutter, measured rather than assumed. The flat 11 units was 181px
  // on a 1920 stage: on the common {0,25,50,75,100} axis ~120px of that was dead
  // space taken off the plot, while a 9-character label ("-2.5k$M") came within
  // 9px of running out the other side — and .dk-chart svg is overflow:visible, so
  // it would have spilled onto the slide's padding rather than clipping. 0.6em is
  // the tabular-figure advance of this face; 1.5 is the same clearance the labels
  // are drawn with below. Floored at 6 so a one-digit axis still has a margin,
  // capped at 20 so a pathological unit can never eat a fifth of the plot.
  const axisChars = gridVals.reduce((m, g) => Math.max(m, fmtVal(g, commonUnit(pts)).length), 0);
  const gut = Math.min(20, Math.max(6, axisChars * fsCap * 0.6 + 1.5));
  const plotL = rtl ? 1 : gut, plotR = rtl ? 100 - gut : 99;
  const plotW = plotR - plotL, plotH = plotB - plotT;
  // Everything below plotB is ONE line of category labels (plus, on a chart that
  // plots below zero, the band the negative value labels hang into), so the box
  // needs their baseline plus a descender — the rest of the old flat 60 was dead
  // space the slide's layout still had to reserve, and it now shrinks with the
  // caption token instead of being fixed. (Cutting all 10 units, to ~46, would
  // mean shortening the PLOT: that is a fifth of every bar's height, which is not
  // dead space, so the reclaim stops at the label row.)
  const negBand = bot < 0 ? fsVal * 1.3 : 0;
  const catY = catBaseline(negBand); // baseline of the category row
  const W = 100, H = boxH(negBand);
  // bar/column use a BAND scale (each bar needs a slot to sit in); line/area use
  // a point scale that reaches the plot edges — on the band scale a 4-point line
  // covered only the middle 75% of the plot with dead margins either side. The
  // small inset keeps the first/last value label off the axis gutter.
  const lineInset = isLine && pts.length > 1 ? Math.min(4, plotW * 0.06) : 0;
  const x = (i: number) => {
    const xx = isLine && pts.length > 1
      ? plotL + lineInset + ((plotW - 2 * lineInset) * i) / (pts.length - 1)
      : plotL + (plotW * (i + 0.5)) / pts.length;
    return rtl ? plotL + plotR - xx : xx;
  };
  const y = (v: number) => plotT + plotH * ((top - v) / span);
  const yZero = y(0);
  // Truncate each category label to its bar slot so adjacent labels never collide
  // (e.g. 5 long "Linux Top500 (2…" labels). Average advance is ~0.68em for this
  // face — the old constant was 1.5 units/char, which is that ratio frozen at the
  // hard-coded font-size 2.2; it now tracks the caption token instead.
  const catMax = Math.max(4, Math.floor((plotW / pts.length) / (fsCap * 0.68)));
  // …and the same test for the VALUE labels, which were the only text in the
  // chart never checked against the room they have. At the sanitizer's 8-point
  // cap the slot is plotW/8 = ~181px on a 1920 stage, while "1.23M" plus a
  // 3-character unit runs ~212px at the body token — every adjacent pair
  // overlapped by 30px, and on the phone stage (caption and body both on their
  // 16px floors) it was unconditional. When they cannot all fit, drop every
  // other one: think-cell thins its labels rather than smearing them, and the
  // marks still carry the shape. 0.6em is the tabular-figure advance.
  // The parity is anchored on the LAST index, not on 0: at the 8-point cap
  // `i % 2 === 0` would have dropped the final datum, which on a line chart is
  // the one number the slide exists to state ("where we ended up"). Anchoring on
  // pts.length-1 keeps it — and keeps index 0 too whenever the count is odd —
  // for the same cost, while still never leaving two neighbours both labelled.
  const valChars = pts.reduce((m, p, i) => Math.max(m, fmtVal(vals[i], p.unit).length), 0);
  const valFits = valChars * fsVal * 0.6 <= plotW / pts.length;
  const showVal = (i: number) => valFits || i % 2 === (pts.length - 1) % 2;

  return (
    <div ref={rootRef} className="dk-chart dk-chart-cartesian" dir={dir}>
      <svg className="dk-chart-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={ariaLabel}>
        <defs>
          {/* One vertical gradient PER BAR: the bar's own categorical color at the
              top easing to a subtle darken (~74% color / 26% base) at the foot —
              keeps the dimension, but now the MARK carries the encoding. A single
              shared accent gradient meant the bars said nothing and the numerals
              above them carried the color, which reads as status; it also
              disagreed with the PPTX export, which already spreads the same ramp
              across bars (deckExport catRamp). */}
          {!isLine && pts.map((_d, i) => (
            <linearGradient key={`bg${i}`} id={`${uid}-bar${i}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={cols[i]} />
              <stop offset="100%" stopColor={footOf(cols[i])} />
            </linearGradient>
          ))}
          {/* Scoped keyframes: bars grow from the baseline, line draws in. Disabled
              under prefers-reduced-motion. transform-box keeps scaleY local. */}
          <style>{`
            .dk-bar-grow{transform-box:fill-box;transform-origin:50% 100%;animation:dkGrowDown .52s cubic-bezier(.2,.7,.3,1) both}
            .dk-bar-grow.dk-neg{transform-origin:50% 0%}
            .dk-pie-grow{transform-box:fill-box;transform-origin:center;animation:dkPop .5s cubic-bezier(.2,.7,.3,1) both}
            .dk-line-draw{stroke-dasharray:300;stroke-dashoffset:300;animation:dkDraw .6s ease-out forwards}
            .dk-fade{animation:dkFade .5s ease-out both}
            @keyframes dkGrowDown{from{transform:scaleY(0)}to{transform:scaleY(1)}}
            @keyframes dkPop{from{transform:scale(.85);opacity:0}to{transform:scale(1);opacity:1}}
            @keyframes dkDraw{to{stroke-dashoffset:0}}
            @keyframes dkFade{from{opacity:0}to{opacity:1}}
            @media (prefers-reduced-motion: reduce){
              .dk-bar-grow,.dk-pie-grow,.dk-line-draw,.dk-fade{animation:none}
              .dk-line-draw{stroke-dashoffset:0}
            }
            /* MOB-30's floor used to live here as a .dk-chart-cartesian text rule
               setting font-size:3.2cqw. A font-size inside this viewBox is in USER
               units, so that was 3.2cqw ×(svgWidth/100): measured on a 400px
               container it painted 57px-tall labels, not the ~12px intended, and
               being CSS it also beat the fontSize attributes below. The floor it
               wanted now arrives through the ramp — fsCap/fsVal resolve
               --dk-fs-caption/--dk-fs-body, whose --dk-fs-min-* floors are already
               16px on the phone stage — so the rule is gone rather than fixed. */
          `}</style>
        </defs>
        {/* faint reference gridlines BEHIND the bars (dashed); the zero rule is
            always one of them (ticks are anchored at 0) and is emphasized.
            Stroked from --dk-muted, NOT --dk-line: every theme defines --dk-line
            as rgba() at 0.1–0.35 alpha, so the old 0.11 stroke-opacity multiplied
            out to an effective 0.01–0.04 — a ~1.02:1 contrast ratio, i.e. no
            gridlines at all. --dk-muted is opaque, so the opacity here is the
            real one. The dash is a HAIRLINE pattern (0.5/0.7 ≈ 8/12px on a 1920
            stage): at 1.4/1.2 it drew a 23px dash against a 20px gap on a 1.7px
            line — a dotted ruler the eye tracks along instead of reading
            through. The extra 0.02 of stroke keeps the shorter dashes present. */}
        {gridVals.map((gv, i) => {
          const gy = y(gv);
          const isZero = Math.abs(gv) < 1e-9;
          return (
            <line key={`rg${i}`} x1={plotL} y1={gy} x2={plotR} y2={gy}
              stroke={isZero ? ink : muted}
              strokeOpacity={isZero ? 0.34 : 0.45}
              strokeWidth={isZero ? "0.26" : "0.12"}
              strokeDasharray={isZero ? undefined : "0.5 0.7"} />
          );
        })}
        {/* value-axis tick numbers (lighter, tabular) — same set as the lines
            above, so every line is labelled. direction:ltr pins the anchor to a
            physical edge and keeps "-5" from bidi-reordering to "5-" on RTL
            decks; under the inherited rtl, "start" was resolving to the text's
            RIGHT edge and pushing the numbers back into the plot while the
            11-unit gutter reserved for them sat empty. */}
        {gridVals.map((gv, i) => (
          <text key={`gt${i}`} x={rtl ? plotR + 1.5 : plotL - 1.5} y={y(gv)} textAnchor={rtl ? "start" : "end"} dominantBaseline="middle" fontSize={fsCap} fill={muted} style={{ fontVariantNumeric: "tabular-nums", direction: "ltr" }}>{fmtVal(gv, commonUnit(pts))}</text>
        ))}
        {!isLine && pts.map((_d, i) => {
          // Wider bars + a higher per-bar cap so 3–4-bar charts aren't slivers.
          // The cap is 22 viewBox units, not 14: at 14 a two-bar chart was two
          // narrow columns marooned either side of a gap wider than both.
          const bw = Math.min(22, (plotW / pts.length) * 0.66);
          const bx = x(i) - bw / 2;
          const yv = y(vals[i]);
          const ry = Math.min(yv, yZero), rh = Math.abs(yv - yZero);
          const neg = vals[i] < 0;
          // Value sits cleanly ABOVE the bar (or below, for negatives) — no halo.
          // The gaps are a fraction of the value type (they were 1.6/3.4, i.e.
          // exactly these fractions of the old hard-coded 2.6) so they hold when
          // the body token moves the numbers.
          const lblY = vals[i] >= 0 ? yv - fsVal * 0.62 : yv + fsVal * 1.3;
          // Only when a label would crowd a very tall bar do we add a faint stroke
          // so it stays legible against the bar fill.
          const crowded = vals[i] >= 0 && (yv - plotT) < fsVal * 1.23;
          const delay = `${i * 0.045}s`;
          return (
            <g key={`b${i}`}>
              <rect className={acls(`dk-bar-grow${neg ? " dk-neg" : ""}`)} style={adelay(delay)}
                x={bx} y={ry} width={bw} height={Math.max(0.2, rh)} rx="1.2" fill={`url(#${uid}-bar${i})`} />
              {/* Value label back to a uniform ink fill. It used to be tinted
                  with cols[i] to tie the number to its series — but now the BAR
                  carries that hue, and a coloured numeral reads as a status
                  signal (red = bad) to an executive audience. Gated on showVal:
                  the label is dropped, not smeared, when the slot is too narrow
                  for the widest numeral in the series. */}
              {showVal(i) && (
                <text className={acls("dk-fade")} style={{ ...adelay(delay), fontVariantNumeric: "tabular-nums", direction: "ltr" }}
                  x={x(i)} y={lblY} textAnchor="middle" fontSize={fsVal} fontWeight="800" fill={ink}
                  {...(crowded ? { paintOrder: "stroke", stroke: base, strokeWidth: "0.3", strokeLinejoin: "round" } : {})}>{fmtVal(vals[i], pts[i]?.unit)}</text>
              )}
            </g>
          );
        })}
        {isLine && (
          <>
            {type === "area" && (
              <polygon
                points={`${x(0)},${yZero} ${pts.map((_d, i) => `${x(i)},${y(vals[i])}`).join(" ")} ${x(pts.length - 1)},${yZero}`}
                fill={accent} opacity="0.15"
              />
            )}
            {/* 0.35, not 0.8: this viewBox is 100 units across a full-bleed slide,
                so 0.8 rendered as a ~10px rope. */}
            <polyline className={acls("dk-line-draw")}
              points={pts.map((_d, i) => `${x(i)},${y(vals[i])}`).join(" ")}
              fill="none" stroke={accent} strokeWidth="0.35" strokeLinejoin="round" strokeLinecap="round"
            />
            {/* r=0.62, not 0.9, and knocked out of the polyline with a base-
                coloured ring: at r=0.9 the marker was 1.8u against a 0.35u
                stroke — a 5.1:1 marker-to-stroke ratio, so the line read as
                beads on a string and the TREND, which is the whole point of a
                line chart, came second to the points. 0.62 puts it at 3.5:1,
                inside the 2.5–3:1 band think-cell and Gamma sit in once their
                ring is counted, with the ring giving each dot a clean edge
                where the line passes under it. */}
            {pts.map((_d, i) => <circle key={`d${i}`} className={acls("dk-fade")} style={adelay(`${0.3 + i * 0.04}s`)} cx={x(i)} cy={y(vals[i])} r="0.62" fill={accent} stroke={base} strokeWidth="0.22" />)}
            {pts.map((_d, i) => showVal(i) && (
              <text key={`v${i}`} className={acls("dk-fade")} style={{ ...adelay(`${0.3 + i * 0.04}s`), fontVariantNumeric: "tabular-nums", direction: "ltr" }}
                x={x(i)} y={y(vals[i]) - fsVal * 0.62} textAnchor="middle" fontSize={fsVal} fontWeight="800" fill={ink}>{fmtVal(vals[i], pts[i]?.unit)}</text>
            ))}
          </>
        )}
        {/* category (x-axis) labels — the one string in the chart that may
            legitimately be Arabic, so it takes the direction its OWN first
            strong character implies (dirOf) rather than inheriting the deck's.
            Without the pin, an Arabic deck rendered the Latin-plus-number
            labels business decks are full of — "Q1 2024", "H1 2025" — as
            "2024 Q1": under the rtl paragraph level the space between the L run
            and the EN run resolves RTL and swaps them. textAnchor stays
            "middle", which is direction-neutral, so nothing else moves. */}
        {pts.map((d, i) => {
          const lbl = clampLabel(d.label || "", catMax);
          return (
            <text key={`c${i}`} x={x(i)} y={catY} textAnchor="middle" fontSize={fsCap} fill={muted} style={{ direction: dirOf(lbl) }}>{lbl}</text>
          );
        })}
      </svg>
    </div>
  );
}

// Memoized so the chart's SVG geometry isn't recomputed on unrelated parent
// re-renders; props (type/data/dir) are stable in the read-only paths.
export const DeckChart = React.memo(DeckChartImpl);
