"use client";

/**
 * Admin dashboard chart primitives — pure inline SVG, zero dependencies.
 *
 * Everything themes via the app's CSS custom properties (tokens.css) and is
 * width:100% responsive through a fixed viewBox. Each chart degrades to a
 * muted, softly-glowing empty state when handed an empty (or all-zero) series,
 * so sections never need to guard before rendering.
 *
 * "Instrument" aesthetic: calm, honest charts. Faint accent gradient fills,
 * crisp hairline strokes (NO glow/drop-shadow), no distorting end dots, a
 * zero-baseline honest scale, solid bars, and a tabular-sans donut center.
 * All motion is CSS-based so the global prefers-reduced-motion rule neutralises
 * it for free. Series palette is a hue-separated token ramp.
 */

import type { CSSProperties, ReactNode } from "react";

/* ── Shared palette ─────────────────────────────────────────────────────────
   Hue-separated Instrument series ramp: indigo → green → violet → amber → rose
   → blue → periwinkle → teal. No two adjacent near-hues; retints in light mode
   via the semantic tokens. */
const SERIES = [
  "var(--accent)",          // indigo
  "var(--ok-fg)",           // green
  "var(--series-violet)",   // violet (theme-aware)
  "var(--warn-fg)",         // amber
  "var(--danger-fg)",       // rose
  "var(--series-blue)",     // blue (theme-aware)
  "var(--info-fg)",         // periwinkle
  "var(--series-teal)",     // teal (theme-aware)
];

function seriesColor(i: number): string {
  return SERIES[i % SERIES.length];
}

type Point = { label: string; value: number };

/* A stable-ish id so multiple charts on a page don't share <defs> ids.
   Math.random is fine here — these only need to be unique within a render. */
function uid(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

function formatNum(n: number): string {
  if (!isFinite(n)) return "0";
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1)}M`;
  if (abs >= 1_000) return `${(n / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
  return `${Math.round(n)}`;
}

/* ── Motion keyframes ────────────────────────────────────────────────────────
   These drive the line draw-in, the donut sweep and the end-dot pulse. They
   live in a CSS <style> (not SVG SMIL) so the global `prefers-reduced-motion`
   rule in tokens.css neutralises them for free — no per-component media query
   needed. Rendering the same <style> from multiple charts is harmless: the
   rules are identical and the browser de-dupes their effect, so we avoid any
   fragile render-time "mount once" flag (which breaks under Strict Mode). */
function ChartStyles() {
  return (
    <style
      // eslint-disable-next-line react/no-danger
      dangerouslySetInnerHTML={{
        __html: `
@keyframes admChartDraw { from { stroke-dashoffset: var(--adm-len, 1200); } to { stroke-dashoffset: 0; } }
@keyframes admChartFade { from { opacity: 0; } to { opacity: 1; } }
@keyframes admChartRise { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }
@keyframes admDotPulse { 0%, 100% { opacity: .14; transform: scale(1); } 50% { opacity: .34; transform: scale(1.18); } }
@keyframes admDonutSweep { from { stroke-dashoffset: var(--adm-circ, 503); } to { stroke-dashoffset: var(--adm-off, 0); } }
.adm-line { stroke-dasharray: var(--adm-len, 1200); animation: admChartDraw 1s cubic-bezier(.4,0,.2,1) both; }
.adm-area { animation: admChartFade .9s ease both; }
.adm-dot-halo { transform-box: fill-box; transform-origin: center; animation: admDotPulse 3.2s ease-in-out infinite; }
.adm-dot { animation: admChartFade .6s ease .5s both; }
.adm-bar { transform-box: fill-box; transform-origin: bottom; animation: admChartRise .55s cubic-bezier(.4,0,.2,1) both; }
.adm-hbar { animation: admChartFade .5s ease both; }
.adm-seg { stroke-dasharray: var(--adm-dash); animation: admDonutSweep .9s cubic-bezier(.4,0,.2,1) both; }
.adm-center { animation: admChartFade .7s ease .35s both; }
`,
      }}
    />
  );
}

/* ── KpiCard ─────────────────────────────────────────────────────────────────
   Big-number card with optional sub line and a +/-% delta pill. `accent`
   tints the leading accent bar / icon slot. */
export function KpiCard({
  label,
  value,
  sub,
  delta,
  deltaGood = true,
  accent = "var(--accent)",
  icon,
  spark,
}: {
  label: string;
  value: string | number;
  sub?: string;
  delta?: number;
  deltaGood?: boolean;
  accent?: string;
  icon?: ReactNode;
  spark?: number[];
}) {
  const hasDelta = typeof delta === "number" && isFinite(delta);
  const up = (delta ?? 0) >= 0;
  // "good" = green. A positive delta is good unless deltaGood is flipped.
  const good = up === deltaGood;
  const hasSpark = Array.isArray(spark) && spark.some((n) => n > 0);
  return (
    <div className="admin-card admin-kpi" style={{ "--kpi-accent": accent } as CSSProperties}>
      <div className="admin-kpi-row">
        <span className="admin-kpi-label">{label}</span>
        {icon && <span className="admin-kpi-icon" aria-hidden>{icon}</span>}
      </div>
      <div className="admin-kpi-value">{typeof value === "number" ? value.toLocaleString() : value}</div>
      <div className="admin-kpi-foot">
        {hasDelta && (
          <span className={`admin-badge-delta ${good ? "up" : "down"}`} title={`${up ? "+" : ""}${delta}% vs last month`}>
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              {up ? <path d="M6 15l6-6 6 6" /> : <path d="M6 9l6 6 6-6" />}
            </svg>
            {Math.abs(delta as number)}%
          </span>
        )}
        {sub && <span className="admin-kpi-sub">{sub}</span>}
        {hasSpark && (
          <span className="admin-kpi-spark" aria-hidden style={{ marginInlineStart: "auto", width: 72, flex: "0 0 auto" }}>
            <Sparkline data={spark as number[]} accent={accent} height={28} />
          </span>
        )}
      </div>
    </div>
  );
}

/* ── Empty state ─────────────────────────────────────────────────────────────
   Compact, centered empty rendering for the SVG charts. Rather than a tall
   void scaled to the requested chart height, this is a small, self-contained
   pill: a softly-glowing accent dot above one refined caption line. It never
   grows into a big box — the height is capped so a sparse/empty series reads as
   a tidy "no data" note, not a broken card. An optional one-line message lets
   callers be specific without resizing the block. */
function EmptyBaseline({ message = "No data yet" }: { message?: string }) {
  return (
    <div
      className="admin-chart-empty"
      style={{
        position: "relative",
        // Fill the chart plot band so an empty card matches a populated sibling
        // in a 2-up row instead of collapsing to a short, uneven card.
        minHeight: "var(--admin-chart-h, 156px)",
        width: "100%",
        flex: "1 1 auto",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        padding: "14px 16px",
        overflow: "hidden",
        boxSizing: "border-box",
        borderRadius: "var(--r-lg, 12px)",
        background: "var(--surface-2)",
        border: "1px solid var(--border)",
      }}
    >
      <span
        aria-hidden
        style={{
          width: 8,
          height: 8,
          borderRadius: "50%",
          background: "var(--muted)",
        }}
      />
      <span
        style={{
          fontFamily: "var(--mono)",
          fontSize: 11.5,
          letterSpacing: "0.13em",
          textTransform: "uppercase",
          color: "var(--muted)",
          textAlign: "center",
        }}
      >
        {message}
      </span>
    </div>
  );
}

function isEmpty(data: Point[]): boolean {
  return !data.length || data.every((d) => !d?.value);
}

/* Drop rows that should never reach a chart: blank/placeholder labels (e.g. a
   stray "—" ledger entry) and non-positive values. Keeps a phantom/negative
   row from ever rendering. */
function cleanRows(data: Point[]): Point[] {
  return data.filter((d) => {
    const label = (d.label ?? "").trim();
    if (!label || label === "—" || label === "-") return false;
    return isFinite(d.value) && d.value > 0;
  });
}

/* ── AreaChart ───────────────────────────────────────────────────────────────
   Smooth (Catmull-Rom → bezier) line over a rich accent gradient that fades to
   transparent, a crisp glowing stroke (feDropShadow), a faint baseline floor,
   and a glowing end dot. Used for trends.

   COMPACT by design: renders ~150px tall and CAPS the requested height so a
   sparse/mostly-zero series can never produce a tall empty box. The series is
   scaled so its peak reaches a healthy share of the band (and a tiny minimum
   amplitude is enforced) — a few small values fill the chart instead of
   collapsing into a flat line pinned to the floor. */
export function AreaChart({
  data,
  height = 150,
  accent = "var(--accent)",
}: {
  data: Point[];
  height?: number;
  accent?: string;
}) {
  if (isEmpty(data)) return <EmptyBaseline />;

  // Never render a giant box: keep area charts compact regardless of the prop.
  const h = Math.max(120, Math.min(height, 170));

  const W = 600;
  const H = 200;
  const padX = 4;
  const padTop = 18;
  const padBottom = 14;
  const innerW = W - padX * 2;
  const innerH = H - padTop - padBottom;
  const baseY = padTop + innerH;
  const n = data.length;

  // Honest scale: plot from a zero baseline to a peak with a little top
  // headroom. No minimum-amplitude fudge — a small value reads as small.
  // Coerce value to 0 (a zero-day arrives as `undefined` because the backend
  // tags trend fields omitempty — that used to poison Math.max with NaN and
  // blank the whole chart).
  const peak = Math.max(...data.map((d) => d.value || 0), 0);
  const max = Math.max(peak, 1) / 0.92;

  const pts = data.map((d, i) => {
    const x = padX + (n === 1 ? innerW / 2 : (i / (n - 1)) * innerW);
    const v = d.value || 0;
    const frac = v > 0 ? v / max : 0;
    const y = baseY - frac * innerH;
    return [x, y] as const;
  });

  const line = smoothPath(pts);
  const last = pts[pts.length - 1];
  const first = pts[0];
  const area = `${line} L ${last[0].toFixed(1)} ${baseY} L ${first[0].toFixed(1)} ${baseY} Z`;

  // Three faint horizontal gridlines (25/50/75%) so a sparse, mostly-zero
  // series still reads as a chart with depth instead of a flat empty box.
  const gridYs = [0.25, 0.5, 0.75].map((f) => padTop + innerH * f);

  // Thinned x-axis date labels from the caller-supplied point labels — rendered
  // as an undistorted HTML row below the (full-bleed, stretched) SVG. Pick ~5
  // evenly-spaced points including the last.
  const labelCount = Math.min(5, n);
  const xLabels: string[] = [];
  if (n > 1) {
    for (let k = 0; k < labelCount; k++) {
      const i = Math.round((k / (labelCount - 1)) * (n - 1));
      xLabels.push(data[i]?.label ?? "");
    }
  }

  const gid = uid("area");
  return (
    <div style={{ width: "100%" }}>
      <ChartStyles />
      <svg
        className="admin-chart"
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        height={h}
        preserveAspectRatio="none"
        role="img"
        aria-label="Area chart"
        style={{ display: "block", overflow: "visible" }}
      >
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={accent} stopOpacity="0.20" />
            <stop offset="60%" stopColor={accent} stopOpacity="0.06" />
            <stop offset="100%" stopColor={accent} stopOpacity="0" />
          </linearGradient>
        </defs>
        {/* faint gridlines */}
        {gridYs.map((gy, i) => (
          <line
            key={i}
            x1={padX}
            y1={gy}
            x2={W - padX}
            y2={gy}
            stroke="var(--border)"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {/* baseline */}
        <line x1={padX} y1={baseY} x2={W - padX} y2={baseY} stroke="var(--border-strong)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        <path className="adm-area" d={area} fill={`url(#${gid})`} />
        {/* crisp hairline stroke — no glow, no distorting end dot */}
        <path
          className="adm-line"
          d={line}
          fill="none"
          stroke={accent}
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          style={{ "--adm-len": 1600 } as CSSProperties}
        />
        {/* Invisible per-point hover targets → native "date: value" tooltip. */}
        {pts.map((p, i) => (
          <circle key={i} cx={p[0]} cy={p[1]} r="9" fill="transparent">
            <title>{`${data[i].label}: ${formatNum(data[i].value || 0)}`}</title>
          </circle>
        ))}
      </svg>
      {xLabels.length > 1 && (
        <div
          aria-hidden
          style={{
            display: "flex",
            justifyContent: "space-between",
            marginTop: 6,
            padding: "0 2px",
            fontFamily: "var(--mono)",
            fontSize: 10.5,
            color: "var(--muted)",
          }}
        >
          {xLabels.map((lb, k) => (
            <span key={k}>{lb}</span>
          ))}
        </div>
      )}
    </div>
  );
}

/* Catmull-Rom spline → cubic bezier path string. Falls back to a straight
   line for 1–2 points. */
function smoothPath(pts: ReadonlyArray<readonly [number, number]>): string {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  let d = `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}

/* ── BarChart ────────────────────────────────────────────────────────────────
   Vertical (default) or horizontal bars with gradient-filled rounded shapes, a
   soft accent glow, value labels, and thinned x labels so they never collide. */
export function BarChart({
  data,
  height = 200,
  accent = "var(--accent)",
  horizontal = false,
}: {
  data: Point[];
  height?: number;
  accent?: string;
  horizontal?: boolean;
}) {
  const rows = cleanRows(data);
  if (!rows.length) return <EmptyBaseline />;
  return horizontal
    ? <HBars data={rows} height={height} accent={accent} />
    : <VBars data={rows} height={height} accent={accent} />;
}

function VBars({ data, height, accent }: { data: Point[]; height: number; accent: string }) {
  // Rendered as real-pixel HTML (not a scaled SVG viewBox) so the value/axis
  // labels stay CRISP at every width. The SVG variant lived in a 600-unit
  // viewBox that scales to ~320px on a stacked phone card (~0.53×), rendering
  // its 11.5-unit text at ~6px — illegible. HTML keeps text at true pixels on
  // mobile, tablet and desktop alike. Bars remain gradient capsules with a
  // rounded top; x labels sit in a flex row that shares the bars' column grid so
  // they line up under their bar. RTL-safe: flex row + logical/symmetric props
  // only, so bars and labels mirror together.
  const max = Math.max(...data.map((d) => d.value || 0), 1);
  const n = data.length;
  // Show ~8 x labels max, evenly thinned, so they never collide.
  const labelStep = Math.max(1, Math.ceil(n / 8));
  // Show the value above the bar only when bars are sparse enough not to crowd.
  const showVals = n <= 10;
  // Vertical budget (px): reserve a row for the thinned x labels, plus headroom
  // for a value label above the tallest bar so a 100%-height bar never clips it.
  const xLabelH = 24;
  const plotH = Math.max(height - xLabelH, 48);
  const valueH = showVals ? 16 : 0;
  const barMax = Math.max(plotH - valueH, 8);

  return (
    <div style={{ width: "100%" }}>
      <ChartStyles />
      <div
        role="img"
        aria-label="Bar chart"
        style={{
          display: "flex",
          alignItems: "stretch",
          gap: 4,
          height: plotH,
          borderBottom: "1px solid var(--border-strong)",
        }}
      >
        {data.map((d, i) => {
          const v = d.value || 0;
          const barPx = v > 0 ? Math.max((v / max) * barMax, 4) : 0;
          return (
            <div
              key={i}
              title={`${d.label}: ${d.value.toLocaleString()}`}
              style={{
                flex: "1 1 0",
                minWidth: 0,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "flex-end",
              }}
            >
              {showVals && (
                <span
                  style={{
                    fontFamily: "var(--mono)",
                    fontSize: 11,
                    fontWeight: 600,
                    lineHeight: 1,
                    marginBottom: 4,
                    color: "var(--ink)",
                    fontVariantNumeric: "tabular-nums",
                    whiteSpace: "nowrap",
                  }}
                >
                  {formatNum(d.value)}
                </span>
              )}
              <span
                className="adm-bar"
                style={{
                  width: "100%",
                  maxWidth: 46,
                  height: barPx,
                  borderRadius: "6px 6px 0 0",
                  background: `linear-gradient(to bottom, ${accent}, color-mix(in srgb, ${accent} 85%, transparent))`,
                  animationDelay: `${i * 40}ms`,
                }}
              />
            </div>
          );
        })}
      </div>
      <div style={{ display: "flex", gap: 4, marginTop: 6 }}>
        {data.map((d, i) => (
          <span
            key={i}
            aria-hidden
            style={{
              flex: "1 1 0",
              minWidth: 0,
              textAlign: "center",
              // Let a shown label overflow into its (empty, thinned-out)
              // neighbours instead of clipping — mirrors the old centered SVG
              // text without ever shrinking below a legible size.
              whiteSpace: "nowrap",
              fontFamily: "var(--mono)",
              fontSize: 10.5,
              color: "var(--muted)",
            }}
          >
            {i % labelStep === 0 ? d.label : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

function HBars({ data, accent }: { data: Point[]; height: number; accent: string }) {
  // Rendered as HTML (not scaled SVG) so the model labels stay CRISP and fully
  // readable at a real, fixed pixel size (an SVG viewBox scaled the text down to
  // ~9px). Long names truncate with an ellipsis — full text on hover via title.
  // Bars are gradient-filled capsules sized to the max value, with a min nub so
  // a near-zero value still reads as a bar. RTL-safe (logical props).
  const max = Math.max(...data.map((d) => d.value), 1);
  return (
    <div role="img" aria-label="Horizontal bar chart" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {data.map((d, i) => {
        const pct = (d.value / max) * 100;
        return (
          <div
            key={i}
            title={`${d.label}: ${d.value.toLocaleString()}`}
            style={{ display: "grid", gridTemplateColumns: "minmax(116px, 44%) 1fr auto", alignItems: "center", gap: 12 }}
          >
            <span style={{ fontSize: 13, color: "var(--ink-2)", fontWeight: 500, textAlign: "end", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {d.label}
            </span>
            <span style={{ position: "relative", height: 10, borderRadius: 999, background: "color-mix(in srgb, var(--ink) 6%, transparent)", overflow: "hidden" }}>
              <span
                style={{
                  position: "absolute",
                  insetBlock: 0,
                  insetInlineStart: 0,
                  width: `max(${pct}%, 9px)`,
                  borderRadius: 999,
                  background: accent,
                }}
              />
            </span>
            <span style={{ fontFamily: "var(--mono)", fontSize: 12.5, fontWeight: 600, color: "var(--ink)", fontVariantNumeric: "tabular-nums", textAlign: "end", minWidth: 42 }}>
              {d.value.toLocaleString()}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/* ── Donut ───────────────────────────────────────────────────────────────────
   Ring chart with smooth gapped segments, a subtle inner-shadow ring, a soft
   accent glow, an animated sweep, and a bold serif center value + refined
   uppercase label. Series colors auto-assign from the palette when omitted. */
export function Donut({
  data,
  size = 168,
  centerLabel,
  centerValue,
  emptyMessage,
}: {
  data: { label: string; value: number; color?: string }[];
  size?: number;
  centerLabel?: string;
  centerValue?: string | number;
  emptyMessage?: string;
}) {
  const total = data.reduce((a, d) => a + (d.value || 0), 0);
  // No data → a clean empty note, not a dashed ghost ring with a lone "—".
  if (total === 0) return <EmptyBaseline message={emptyMessage ?? "No data yet"} />;
  const colored = data.map((d, i) => ({ ...d, color: d.color ?? seriesColor(i) }));

  const R = 80;
  const stroke = 20;
  const r = R - stroke / 2;
  const C = 2 * Math.PI * r;
  const cx = 100;
  const cy = 100;

  const positives = colored.filter((d) => d.value > 0);
  // A tiny visual gap between adjacent slices reads as premium — skip it when
  // there's only one slice so a full ring doesn't get a stray notch.
  const sliceGap = positives.length > 1 ? 1.5 : 0;
  let offset = 0;
  const segs = total
    ? positives.map((d) => {
        const frac = d.value / total;
        const len = Math.max(frac * C - sliceGap, 0.5);
        const seg = { ...d, dash: len, gap: C - len, off: offset, frac };
        offset += frac * C;
        return seg;
      })
    : [];

  const auto = centerValue ?? (total ? total.toLocaleString() : "0");

  return (
    <div
      className="admin-donut"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 20,
        flexWrap: "wrap",
      }}
    >
      <ChartStyles />
      <svg
        viewBox="0 0 200 200"
        width={size}
        height={size}
        role="img"
        aria-label="Donut chart"
        style={{ flex: "0 0 auto" }}
      >
        {/* track */}
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="var(--surface-2)" strokeWidth={stroke} />
        {total === 0 && (
          <circle cx={cx} cy={cy} r={r} fill="none" stroke="var(--border-strong)" strokeWidth={stroke} strokeDasharray="3 5" opacity={0.5} />
        )}
        {segs.map((s, i) => (
          <circle
            key={i}
            className="adm-seg"
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke={s.color}
            strokeWidth={stroke}
            strokeDasharray={`${s.dash} ${s.gap}`}
            strokeDashoffset={-s.off}
            strokeLinecap="butt"
            transform={`rotate(-90 ${cx} ${cy})`}
            style={
              {
                "--adm-dash": `${s.dash} ${s.gap}`,
                "--adm-circ": C,
                "--adm-off": -s.off,
                animationDelay: `${i * 90}ms`,
              } as CSSProperties
            }
          >
            <title>{`${s.label}: ${s.value.toLocaleString()} (${Math.round(s.frac * 100)}%)`}</title>
          </circle>
        ))}
        {/* center value — sans, tabular, high contrast */}
        <text
          className="adm-center"
          x={cx}
          y={total ? cy - 8 : cy}
          textAnchor="middle"
          dominantBaseline="central"
          fill="var(--ink)"
          fontFamily="var(--sans)"
          fontSize={30}
          fontWeight={600}
          letterSpacing="-0.02em"
          style={{ fontVariantNumeric: "tabular-nums" }}
        >
          {total ? auto : "—"}
        </text>
        {centerLabel && total > 0 && (
          <text
            className="adm-center"
            x={cx}
            y={cy + 20}
            textAnchor="middle"
            dominantBaseline="central"
            fill="var(--muted)"
            fontFamily="var(--mono)"
            fontSize={11.5}
            letterSpacing="0.14em"
            style={{ textTransform: "uppercase" }}
          >
            {centerLabel}
          </text>
        )}
      </svg>
      <ChartLegend
        data={colored.map((d) => ({ label: d.label, value: d.value, color: d.color }))}
      />
    </div>
  );
}

/* ── ChartLegend ─────────────────────────────────────────────────────────────
   A readable legend: each row is a colored dot (matching its slice/series),
   the label, and the value as three separate, legible pieces. Self-styled so
   it never depends on external CSS being present. */
export function ChartLegend({
  data,
}: {
  data: { label: string; value: string | number; color: string }[];
}) {
  return (
    <ul
      style={{
        listStyle: "none",
        margin: 0,
        padding: 0,
        display: "flex",
        flexDirection: "column",
        gap: 10,
        minWidth: 0,
        flex: "1 1 140px",
      }}
    >
      {data.map((d, i) => (
        <li
          key={i}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            fontSize: 12.5,
            lineHeight: 1.3,
            minWidth: 0,
          }}
        >
          <span
            aria-hidden
            style={{
              flex: "0 0 auto",
              width: 8,
              height: 8,
              borderRadius: 3,
              background: d.color,
            }}
          />
          <span
            style={{
              flex: "1 1 auto",
              minWidth: 0,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              color: "var(--ink-2)",
            }}
            title={d.label}
          >
            {d.label}
          </span>
          <span
            style={{
              flex: "0 0 auto",
              fontFamily: "var(--mono)",
              fontVariantNumeric: "tabular-nums",
              fontWeight: 600,
              color: "var(--ink)",
            }}
          >
            {typeof d.value === "number" ? d.value.toLocaleString() : d.value}
          </span>
        </li>
      ))}
    </ul>
  );
}

/* ── Sparkline ───────────────────────────────────────────────────────────────
   Tiny inline trend line for KPI cards. */
export function Sparkline({
  data,
  accent = "var(--accent)",
  height = 34,
}: {
  data: Point[] | number[];
  accent?: string;
  height?: number;
}) {
  const series: Point[] = Array.isArray(data)
    ? (data as (Point | number | null | undefined)[]).map((d, i) =>
        typeof d === "number"
          ? { label: String(i), value: d }
          : // A null/undefined hole (e.g. an omit-empty zero-day count that
            // deserialized to `undefined`) must never pass through as an
            // undefined Point — it would crash isEmpty()/max()/min() downstream.
            d && typeof d === "object"
            ? d
            : { label: String(i), value: 0 },
      )
    : [];
  if (isEmpty(series)) {
    return (
      <svg viewBox="0 0 100 30" width="100%" height={height} preserveAspectRatio="none" aria-hidden>
        <line x1="0" y1="15" x2="100" y2="15" stroke="var(--border-strong)" strokeWidth="1" strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />
      </svg>
    );
  }
  const W = 100;
  const H = 30;
  const pad = 2;
  const max = Math.max(...series.map((d) => d.value), 1);
  const min = Math.min(...series.map((d) => d.value), 0);
  const range = max - min || 1;
  const n = series.length;
  const pts = series.map((d, i) => {
    const x = pad + (n === 1 ? (W - pad * 2) / 2 : (i / (n - 1)) * (W - pad * 2));
    const y = pad + (H - pad * 2) - ((d.value - min) / range) * (H - pad * 2);
    return [x, y] as const;
  });
  const gid = uid("spark");
  const line = smoothPath(pts);
  const last = pts[pts.length - 1];
  const area = `${line} L ${last[0].toFixed(1)} ${H} L ${pts[0][0].toFixed(1)} ${H} Z`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={height} preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={accent} stopOpacity="0.3" />
          <stop offset="100%" stopColor={accent} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gid})`} />
      <path d={line} fill="none" stroke={accent} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <circle cx={last[0]} cy={last[1]} r="1.8" fill={accent} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export { formatNum };
