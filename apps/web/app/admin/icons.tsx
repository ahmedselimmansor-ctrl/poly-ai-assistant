/**
 * Shared admin icon set.
 *
 * Single source of truth for every inline SVG icon component used across the
 * admin dashboard (page.tsx nav/shell chrome + the section files). Previously
 * these were defined locally — and in a few cases duplicated with drift —
 * in page.tsx, sections/Overview.tsx, sections/Usage.tsx, sections/Revenue.tsx,
 * sections/System.tsx and sections/Content.tsx. Consolidated here so there is
 * exactly one definition (and one `svgProps` helper) per glyph.
 *
 * Where the same icon concept existed with drifted markup in two files
 * (Users, Card, Refresh), page.tsx's version — the design-system source — was
 * kept as canonical; see the admin.icons.tsx refactor notes for the list of
 * sections whose rendered glyph therefore changed slightly.
 */

/* ── Shared svg attribute helper (18px stroke set, currentColor) ──────────── */
export function svgProps(size = 18) {
  return {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.7,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
}

/* ── Nav / shell icon family (canonical — from page.tsx) ───────────────────── */

export function IconGrid() {
  return (
    <svg {...svgProps()}>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </svg>
  );
}

export function IconUsers() {
  return (
    <svg {...svgProps()}>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3.5 20a5.5 5.5 0 0 1 11 0" />
      <path d="M16 5.2a3.2 3.2 0 0 1 0 5.9" />
      <path d="M17.5 14.4A5.5 5.5 0 0 1 20.5 20" />
    </svg>
  );
}

export function IconCard() {
  return (
    <svg {...svgProps()}>
      <rect x="2.5" y="5" width="19" height="14" rx="2.5" />
      <path d="M2.5 9.5h19" />
      <path d="M6 14.5h4" />
    </svg>
  );
}

export function IconActivity() {
  return (
    <svg {...svgProps()}>
      <path d="M3 12h4l2.5-7 5 14 2.5-7H21" />
    </svg>
  );
}

export function IconShield() {
  return (
    <svg {...svgProps()}>
      <path d="M12 3 5 6v5c0 4.4 3 8 7 10 4-2 7-5.6 7-10V6l-7-3Z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

export function IconServer() {
  return (
    <svg {...svgProps()}>
      <rect x="3" y="4" width="18" height="7" rx="2" />
      <rect x="3" y="13" width="18" height="7" rx="2" />
      <path d="M7 7.5h.01M7 16.5h.01" />
    </svg>
  );
}

export function IconBolt() {
  return (
    <svg {...svgProps(17)}>
      <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconRefresh() {
  return (
    <svg {...svgProps(16)}>
      <path d="M21 12a9 9 0 1 1-2.64-6.36" />
      <path d="M21 4v5h-5" />
    </svg>
  );
}

export function IconMenu() {
  return (
    <svg {...svgProps(20)}>
      <path d="M3 6h18M3 12h18M3 18h18" />
    </svg>
  );
}

export function IconClose() {
  return (
    <svg {...svgProps(18)}>
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

export function IconBook() {
  return (
    <svg {...svgProps()}>
      <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5Z" />
      <path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20" />
    </svg>
  );
}

export function IconImage() {
  return (
    <svg {...svgProps()}>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <circle cx="8.5" cy="9.5" r="1.6" />
      <path d="m4 17 4.5-4.5a2 2 0 0 1 2.8 0L17 18" />
    </svg>
  );
}

export function IconDatabase() {
  return (
    <svg {...svgProps()}>
      <ellipse cx="12" cy="5.5" rx="7" ry="2.6" />
      <path d="M5 5.5v13c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6v-13" />
      <path d="M5 12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6" />
    </svg>
  );
}

export function IconPresentation() {
  return (
    <svg {...svgProps()}>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M12 16v4M8 21l4-2 4 2" />
    </svg>
  );
}

export function IconMessage() {
  return (
    <svg {...svgProps()}>
      <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v9A1.5 1.5 0 0 1 18.5 16H9l-5 4Z" />
    </svg>
  );
}

export function IconClock() {
  return (
    <svg {...svgProps()}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </svg>
  );
}

export function IconLink() {
  return (
    <svg {...svgProps()}>
      <path d="M9.5 14.5 14.5 9.5" />
      <path d="M8 12 6 14a3.5 3.5 0 0 0 5 5l2-2" />
      <path d="M16 12l2-2a3.5 3.5 0 0 0-5-5l-2 2" />
    </svg>
  );
}

export function IconFlag() {
  return (
    <svg {...svgProps()}>
      <path d="M5 21V4" />
      <path d="M5 4.5h11l-1.6 3.5L16 11.5H5" />
    </svg>
  );
}

export function IconSearch() {
  return (
    <svg {...svgProps(16)}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.2-3.2" />
    </svg>
  );
}

/* ── Overview-only KPI icons (sections/Overview.tsx) ────────────────────────
 * IconUsers / IconCard / IconImage / IconClock are shared with the nav family
 * above (Overview imports those directly); IconRepeat and IconCredit have no
 * nav-family equivalent. */

export function IconRepeat() {
  return (
    <svg {...svgProps()}>
      <path d="M17 2.5 20.5 6 17 9.5" />
      <path d="M3.5 11V9a3 3 0 0 1 3-3h14" />
      <path d="M7 21.5 3.5 18 7 14.5" />
      <path d="M20.5 13v2a3 3 0 0 1-3 3h-14" />
    </svg>
  );
}

export function IconCredit() {
  return (
    <svg {...svgProps()}>
      <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5Z" />
      <path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20" />
    </svg>
  );
}

/* ── Usage-only icons (sections/Usage.tsx) ──────────────────────────────────
 * PieIcon / BarsIcon / UsersIcon are distinct glyphs with no equivalent
 * elsewhere. RefreshIcon aliases the canonical IconRefresh: Usage.tsx's local
 * RefreshIcon had drifted from page.tsx's (different arrow path, 15px/stroke-
 * width 2 vs 16px/1.7) — unified onto the canonical glyph per the refactor's
 * "page.tsx wins" rule. */

export function PieIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M21 15.5A9 9 0 1 1 8.5 3" />
      <path d="M21 11.5A9 9 0 0 0 12.5 3V11.5H21Z" />
    </svg>
  );
}

export function BarsIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M3 20h18" />
      <path d="M6 20V10M11 20V5M16 20v-7M21 20v-4" />
    </svg>
  );
}

export function UsersIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  );
}

export const RefreshIcon = IconRefresh;

/* ── Revenue-only icon (sections/Revenue.tsx) ───────────────────────────── */

export function ReceiptIcon() {
  return (
    <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z" />
      <path d="M8 8h8M8 12h8M8 16h5" />
    </svg>
  );
}

/* ── Generic path-based icon (sections/System.tsx + sections/Content.tsx) ──
 * Both files rendered a byte-identical `Icon({ path })` wrapper around their
 * own local ICONS path-string maps. The maps themselves stay local to each
 * file (they're plain data, not components, and only partially overlap) —
 * only the shared renderer moves here. */
export function Icon({ path }: { path: string }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={path} />
    </svg>
  );
}
