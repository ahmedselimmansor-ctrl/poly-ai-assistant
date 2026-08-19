"use client";

/**
 * Admin · Content section.
 *
 * Calls admin.content() once. Renders a KPI count row (chats / images / videos
 * / presentations / projects / agent runs) under a group eyebrow, then a single
 * "recent content" card with a segmented tab strip switching between four
 * refined, SORTABLE tables: media, presentations, chats, projects.
 *
 * Everything conforms to the shared admin design system (admin.css) and the
 * established type / spacing / table systems: serif KPI numbers, uppercase
 * mono labels + table headers, sortable carets (.sortable + aria-sort), mono
 * tabular numbers/dates/ids, emphasized identity column, hairline rows, and a
 * seamless table-in-card surface. Long prompts / titles truncate with an
 * ellipsis + full-text title attr. RTL-safe (logical props) and responsive.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { admin, type AdminContentReport } from "../../lib/api";
import { useUI } from "../../lib/ui-context";
import { KpiCard } from "../charts";
import { Icon } from "../icons";

type Tab = "media" | "presentations" | "chats" | "projects";

const TABS: { key: Tab; label: string }[] = [
  { key: "media", label: "Media" },
  { key: "presentations", label: "Presentations" },
  { key: "chats", label: "Chats" },
  { key: "projects", label: "Projects" },
];

const TAB_LABELS_AR: Record<Tab, string> = {
  media: "الوسائط",
  presentations: "العروض",
  chats: "المحادثات",
  projects: "المشاريع",
};

type SortDir = "asc" | "desc";

/* ── helpers ──────────────────────────────────────────────────────────────── */

function fmtDate(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function fmtBytes(n: number): string {
  if (!n || n <= 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${units[i]}`;
}

function truncate(s: string, max = 80): string {
  if (!s) return "";
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function mediaKindClass(kind: string): string {
  // image -> cyan-ish, video -> purple-ish via plan pill colours.
  return kind === "video" ? "plus" : "go";
}

function mediaStatusClass(status: string): string {
  const s = (status || "").toLowerCase();
  if (s === "ready") return "ready";
  if (s === "done" || s === "completed" || s === "succeeded") return "ok";
  if (s === "pending" || s === "processing" || s === "queued" || s === "running") return "pending";
  if (s === "failed" || s === "error") return "failed";
  return "refunded";
}

/* Generic, stable comparator: strings compare case-insensitively, numbers
   numerically, everything coerced so a missing field sorts predictably. */
function compare(a: unknown, b: unknown): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  const as = String(a ?? "").toLowerCase();
  const bs = String(b ?? "").toLowerCase();
  if (as < bs) return -1;
  if (as > bs) return 1;
  return 0;
}

/* Sort a copy of `rows` by a key-extractor, defaulting to descending date so
   the freshest content leads — the same convention as the other admin tables. */
function sortRows<T>(rows: T[], get: (r: T) => unknown, dir: SortDir): T[] {
  const mul = dir === "asc" ? 1 : -1;
  return [...rows].sort((x, y) => mul * compare(get(x), get(y)));
}

/* ── icons (inline, currentColor) ────────────────────────────────────────── */

const ICONS = {
  chats: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",
  images: "M21 15l-5-5L5 21M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 9a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z",
  videos: "M23 7l-7 5 7 5zM1 5h13a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H1z",
  presentations: "M2 3h20M4 3v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V3M12 16v5M8 21h8",
  projects: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  agentRuns: "M12 2v4M12 18v4M5 5l2 2M17 17l2 2M2 12h4M18 12h4M5 19l2-2M17 7l2-2M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8z",
} as const;

/* ── scoped styles ────────────────────────────────────────────────────────────
   Local-only polish that builds on the shared admin design system without
   touching admin.css: a compact segmented tab strip with count badges, a
   "seamless" table-wrap modifier (so the recent-content table reads as one with
   its host card instead of a nested card-in-card), and a tab-switch fade. All
   motion is gated behind prefers-reduced-motion. RTL-safe (logical props). */
function ContentStyles() {
  return (
    <style
      // eslint-disable-next-line react/no-danger
      dangerouslySetInnerHTML={{
        __html: `
.content-tabs {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 4px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: color-mix(in srgb, var(--surface-2) 60%, transparent);
  /* --edge-hi is the app's actual "lit glass" hairline top highlight
     (tokens.css:118, light-theme override at :228). */
  box-shadow: var(--edge-hi);
}
.content-tab {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 6px 12px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--muted);
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: background .16s var(--ease), color .16s var(--ease), box-shadow .16s var(--ease);
}
.content-tab:hover { color: var(--ink-2); background: color-mix(in srgb, var(--ink) 5%, transparent); }
.content-tab:focus-visible { outline: 2px solid var(--cyan); outline-offset: 1px; }
.content-tab[data-active="true"] {
  color: var(--cyan);
  background: color-mix(in srgb, var(--cyan) 14%, transparent);
  box-shadow:
    inset 0 0 0 1px color-mix(in srgb, var(--cyan) 30%, transparent),
    0 1px 8px -3px color-mix(in srgb, var(--cyan) 60%, transparent);
}
.content-tab-count {
  font-family: var(--mono);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  padding: 1px 7px;
  border-radius: 999px;
  color: var(--ink-2);
  background: color-mix(in srgb, var(--ink) 8%, transparent);
}
.content-tab[data-active="true"] .content-tab-count {
  color: var(--cyan);
  background: color-mix(in srgb, var(--cyan) 18%, transparent);
}
/* Seamless table inside a host card: drop the wrap's own frame so it reads as a
   single surface, and let the rounded card clip the sticky header + last row. */
.admin-table-wrap.seamless {
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
  margin-inline: calc(-1 * var(--admin-pad-card)) calc(-1 * var(--admin-pad-card));
  margin-bottom: -22px;
  width: calc(100% + 2 * var(--admin-pad-card));
}
.admin-table-wrap.seamless .admin-table th:first-child,
.admin-table-wrap.seamless .admin-table td:first-child { padding-inline-start: var(--admin-pad-card); }
.admin-table-wrap.seamless .admin-table th:last-child,
.admin-table-wrap.seamless .admin-table td:last-child { padding-inline-end: var(--admin-pad-card); }
.content-pane { animation: admin-section-in .26s var(--ease) both; }
@media (max-width: 520px) {
  .admin-table-wrap.seamless { margin-inline: 0; margin-bottom: 0; width: 100%; }
}
/* Mobile: the segmented tab strip overflows (~419px) past a 400px viewport.
   Turn its container into a smooth, momentum horizontal scroller with a hidden
   scrollbar and scroll-snap, keep tabs from shrinking, and give every tab a
   ≥44px tap target. Active-tab-into-view is handled in JS. RTL-safe. */
@media (max-width: 640px) {
  .content-tabs {
    display: flex;
    flex-wrap: nowrap;
    max-width: 100%;
    overflow-x: auto;
    overflow-y: hidden;
    -webkit-overflow-scrolling: touch;
    scroll-snap-type: x proximity;
    scrollbar-width: none;
    -ms-overflow-style: none;
    overscroll-behavior-x: contain;
  }
  .content-tabs::-webkit-scrollbar { width: 0; height: 0; display: none; }
  .content-tab {
    flex: 0 0 auto;
    scroll-snap-align: start;
    min-height: 44px;
    padding-block: 9px;
    font-size: 13px;
  }
  .content-tab-count { font-size: 12px; }
}
@media (prefers-reduced-motion: reduce) {
  .content-tab { transition: none; }
  .content-pane { animation: none; }
}
`,
      }}
    />
  );
}

/* ── sortable header cell ──────────────────────────────────────────────────────
   Mirrors the Users table affordance: a keyboard-operable button-role <th> that
   carries .sortable + aria-sort so admin.css paints the clickable caret and
   tints the active column. `align="end"` adds .num for right-aligned number
   columns. */
function SortTh({
  label,
  sortKey,
  active,
  dir,
  onSort,
  align,
}: {
  label: string;
  sortKey: string;
  active: boolean;
  dir: SortDir;
  onSort: (k: string) => void;
  align?: "end";
}) {
  return (
    <th
      className={`sortable${align === "end" ? " num" : ""}`}
      aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : "none"}
      onClick={() => onSort(sortKey)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSort(sortKey);
        }
      }}
      tabIndex={0}
      role="button"
    >
      {label}
    </th>
  );
}

/* Per-tab sort state hook: tracks the active key + direction, toggling
   direction on re-click and resetting to a sensible default (desc for dates,
   asc otherwise) when switching keys. */
function useSort(initialKey: string, initialDir: SortDir = "desc") {
  const [key, setKey] = useState(initialKey);
  const [dir, setDir] = useState<SortDir>(initialDir);
  const onSort = useCallback(
    (k: string) => {
      setKey((prev) => {
        if (prev === k) {
          setDir((d) => (d === "asc" ? "desc" : "asc"));
          return prev;
        }
        setDir(k === "createdAt" ? "desc" : "asc");
        return k;
      });
    },
    [],
  );
  return { key, dir, onSort };
}

/* ── empty-state baseline ─────────────────────────────────────────────────── */

function EmptyRows({ cols, label }: { cols: number; label: string }) {
  return (
    <tr>
      <td colSpan={cols} style={{ padding: 0 }}>
        <div className="admin-empty">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
            <path d="M3 7v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V7M3 7l2-3h14l2 3M3 7h18M9 11h6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span>{label}</span>
        </div>
      </td>
    </tr>
  );
}

/* ── tables per tab ───────────────────────────────────────────────────────── */

function MediaTable({ rows }: { rows: AdminContentReport["recent"]["media"] }) {
  const ar = useUI().locale === "ar";
  const { key, dir, onSort } = useSort("createdAt");
  const sorted = useMemo(() => {
    const get = (m: AdminContentReport["recent"]["media"][number]) => {
      switch (key) {
        case "kind": return m.kind;
        case "model": return m.model;
        case "prompt": return m.prompt;
        case "status": return m.status;
        case "sizeBytes": return m.sizeBytes;
        case "userEmail": return m.userEmail;
        default: return m.createdAt;
      }
    };
    return sortRows(rows, get, dir);
  }, [rows, key, dir]);

  return (
    <div className="admin-table-wrap seamless">
      <table className="admin-table">
        <thead>
          <tr>
            <SortTh label={ar ? "النوع" : "Kind"} sortKey="kind" active={key === "kind"} dir={dir} onSort={onSort} />
            <SortTh label={ar ? "الموديل" : "Model"} sortKey="model" active={key === "model"} dir={dir} onSort={onSort} />
            <SortTh label={ar ? "الأمر" : "Prompt"} sortKey="prompt" active={key === "prompt"} dir={dir} onSort={onSort} />
            <SortTh label={ar ? "الحالة" : "Status"} sortKey="status" active={key === "status"} dir={dir} onSort={onSort} />
            <SortTh label={ar ? "الحجم" : "Size"} sortKey="sizeBytes" active={key === "sizeBytes"} dir={dir} onSort={onSort} align="end" />
            <SortTh label={ar ? "المستخدم" : "User"} sortKey="userEmail" active={key === "userEmail"} dir={dir} onSort={onSort} />
            <SortTh label={ar ? "التاريخ" : "Date"} sortKey="createdAt" active={key === "createdAt"} dir={dir} onSort={onSort} align="end" />
          </tr>
        </thead>
        <tbody>
          {sorted.length === 0 ? (
            <EmptyRows cols={7} label={ar ? "لا توجد وسائط مُنشأة بعد" : "No media generated yet"} />
          ) : (
            sorted.map((m) => (
              <tr key={m.id}>
                <td data-label="Kind">
                  <span className={`admin-pill ${mediaKindClass(m.kind)}`}>{m.kind || "—"}</span>
                </td>
                <td data-label="Model" className="mono">{m.model || "—"}</td>
                <td data-label="Prompt">
                  <span className="ellip" title={m.prompt}>{truncate(m.prompt) || "—"}</span>
                </td>
                <td data-label="Status">
                  <span className={`admin-pill ${mediaStatusClass(m.status)}`}>{m.status || "—"}</span>
                </td>
                <td data-label="Size" className="num">{fmtBytes(m.sizeBytes)}</td>
                <td data-label="User" className="ellip" title={m.userEmail}>{m.userEmail || "—"}</td>
                <td data-label="Date" className="num">{fmtDate(m.createdAt)}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

function PresentationsTable({ rows }: { rows: AdminContentReport["recent"]["presentations"] }) {
  const ar = useUI().locale === "ar";
  const { key, dir, onSort } = useSort("createdAt");
  const sorted = useMemo(() => {
    const get = (p: AdminContentReport["recent"]["presentations"][number]) => {
      switch (key) {
        case "title": return p.title;
        case "theme": return p.theme;
        case "slides": return p.slides;
        case "locale": return p.locale;
        case "userEmail": return p.userEmail;
        default: return p.createdAt;
      }
    };
    return sortRows(rows, get, dir);
  }, [rows, key, dir]);

  return (
    <div className="admin-table-wrap seamless">
      <table className="admin-table">
        <thead>
          <tr>
            <SortTh label={ar ? "العنوان" : "Title"} sortKey="title" active={key === "title"} dir={dir} onSort={onSort} />
            <SortTh label={ar ? "السمة" : "Theme"} sortKey="theme" active={key === "theme"} dir={dir} onSort={onSort} />
            <SortTh label={ar ? "الشرائح" : "Slides"} sortKey="slides" active={key === "slides"} dir={dir} onSort={onSort} align="end" />
            <SortTh label={ar ? "اللغة" : "Locale"} sortKey="locale" active={key === "locale"} dir={dir} onSort={onSort} />
            <SortTh label={ar ? "المستخدم" : "User"} sortKey="userEmail" active={key === "userEmail"} dir={dir} onSort={onSort} />
            <SortTh label={ar ? "التاريخ" : "Date"} sortKey="createdAt" active={key === "createdAt"} dir={dir} onSort={onSort} align="end" />
          </tr>
        </thead>
        <tbody>
          {sorted.length === 0 ? (
            <EmptyRows cols={6} label={ar ? "لا توجد عروض بعد" : "No presentations yet"} />
          ) : (
            sorted.map((p) => (
              <tr key={p.id}>
                <td data-label="Title">
                  <span className="ellip" title={p.title}>{truncate(p.title, 60) || (ar ? "بدون عنوان" : "Untitled")}</span>
                </td>
                <td data-label="Theme" className="mono">{p.theme || "—"}</td>
                <td data-label="Slides" className="num">{p.slides ?? 0}</td>
                <td data-label="Locale" className="mono">{p.locale || "—"}</td>
                <td data-label="User" className="ellip" title={p.userEmail}>{p.userEmail || "—"}</td>
                <td data-label="Date" className="num">{fmtDate(p.createdAt)}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

function ChatsTable({ rows }: { rows: AdminContentReport["recent"]["chats"] }) {
  const ar = useUI().locale === "ar";
  const { key, dir, onSort } = useSort("createdAt");
  const sorted = useMemo(() => {
    const get = (c: AdminContentReport["recent"]["chats"][number]) => {
      switch (key) {
        case "title": return c.title;
        case "model": return c.model;
        case "userEmail": return c.userEmail;
        default: return c.createdAt;
      }
    };
    return sortRows(rows, get, dir);
  }, [rows, key, dir]);

  return (
    <div className="admin-table-wrap seamless">
      <table className="admin-table">
        <thead>
          <tr>
            <SortTh label={ar ? "العنوان" : "Title"} sortKey="title" active={key === "title"} dir={dir} onSort={onSort} />
            <SortTh label={ar ? "الموديل" : "Model"} sortKey="model" active={key === "model"} dir={dir} onSort={onSort} />
            <SortTh label={ar ? "المستخدم" : "User"} sortKey="userEmail" active={key === "userEmail"} dir={dir} onSort={onSort} />
            <SortTh label={ar ? "التاريخ" : "Date"} sortKey="createdAt" active={key === "createdAt"} dir={dir} onSort={onSort} align="end" />
          </tr>
        </thead>
        <tbody>
          {sorted.length === 0 ? (
            <EmptyRows cols={4} label={ar ? "لا توجد محادثات بعد" : "No chats yet"} />
          ) : (
            sorted.map((c) => (
              <tr key={c.id}>
                <td data-label="Title">
                  <span className="ellip" title={c.title}>{truncate(c.title, 70) || (ar ? "بدون عنوان" : "Untitled")}</span>
                </td>
                <td data-label="Model" className="mono">{c.model || "—"}</td>
                <td data-label="User" className="ellip" title={c.userEmail}>{c.userEmail || "—"}</td>
                <td data-label="Date" className="num">{fmtDate(c.createdAt)}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

function ProjectsTable({ rows }: { rows: AdminContentReport["recent"]["projects"] }) {
  const ar = useUI().locale === "ar";
  const { key, dir, onSort } = useSort("createdAt");
  const sorted = useMemo(() => {
    const get = (s: AdminContentReport["recent"]["projects"][number]) => {
      switch (key) {
        case "name": return s.name;
        case "userEmail": return s.userEmail;
        default: return s.createdAt;
      }
    };
    return sortRows(rows, get, dir);
  }, [rows, key, dir]);

  return (
    <div className="admin-table-wrap seamless">
      <table className="admin-table">
        <thead>
          <tr>
            <SortTh label={ar ? "الاسم" : "Name"} sortKey="name" active={key === "name"} dir={dir} onSort={onSort} />
            <SortTh label={ar ? "المستخدم" : "User"} sortKey="userEmail" active={key === "userEmail"} dir={dir} onSort={onSort} />
            <SortTh label={ar ? "التاريخ" : "Date"} sortKey="createdAt" active={key === "createdAt"} dir={dir} onSort={onSort} align="end" />
          </tr>
        </thead>
        <tbody>
          {sorted.length === 0 ? (
            <EmptyRows cols={3} label={ar ? "لا توجد مشاريع بعد" : "No projects yet"} />
          ) : (
            sorted.map((s) => (
              <tr key={s.id}>
                <td data-label="Name">
                  <span className="ellip" title={s.name}>{truncate(s.name, 70) || (ar ? "بدون عنوان" : "Untitled")}</span>
                </td>
                <td data-label="User" className="ellip" title={s.userEmail}>{s.userEmail || "—"}</td>
                <td data-label="Date" className="num">{fmtDate(s.createdAt)}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

/* ── loading skeleton ─────────────────────────────────────────────────────────
   Mirrors the real layout (group eyebrow + KPI count row + a single recent-
   content card whose body is a stack of shimmer rows) so the swap to live data
   never flashes blank or jumps the page height. */
function ContentSkeleton() {
  const ar = useUI().locale === "ar";
  return (
    <div className="admin-section">
      <div>
        <div className="admin-eyebrow">{ar ? "المكتبة" : "Library"}</div>
        <div className="admin-kpis">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="admin-skel kpi" />
          ))}
        </div>
      </div>
      <div className="admin-card">
        <div className="admin-card-head">
          <div style={{ flex: "1 1 auto", minWidth: 0 }}>
            <div className="admin-skel line" style={{ width: 150, height: 14 }} />
          </div>
          <div className="admin-skel line" style={{ width: 220, height: 30, margin: 0, borderRadius: 10 }} />
        </div>
        <div className="admin-skel-rows">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="admin-skel row" />
          ))}
        </div>
      </div>
    </div>
  );
}

/* ── section ──────────────────────────────────────────────────────────────── */

export default function ContentSection({
  me,
}: {
  me: { id: string; email: string; isAdmin: boolean } | null;
}) {
  const ar = useUI().locale === "ar";
  void me;
  const [data, setData] = useState<AdminContentReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("media");
  const tabsRef = useRef<HTMLDivElement | null>(null);
  const activeTabRef = useRef<HTMLButtonElement | null>(null);

  // On mobile the tab strip scrolls horizontally; keep the active tab visible
  // when it changes (and on mount) so later tabs (Projects) stay reachable.
  useEffect(() => {
    const strip = tabsRef.current;
    const btn = activeTabRef.current;
    if (!strip || !btn) return;
    if (strip.scrollWidth <= strip.clientWidth) return;
    const stripBox = strip.getBoundingClientRect();
    const btnBox = btn.getBoundingClientRect();
    const delta = btnBox.left - stripBox.left - (stripBox.width - btnBox.width) / 2;
    strip.scrollBy({ left: delta, behavior: "smooth" });
  }, [tab, data]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await admin.content();
      setData(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : ar ? "تعذّر تحميل المحتوى" : "Failed to load content");
    } finally {
      setLoading(false);
    }
  }, [ar]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) {
    return <ContentSkeleton />;
  }

  if (error) {
    return (
      <div className="admin-section">
        <div className="admin-blocked">
          <strong>{ar ? "تعذّر تحميل المحتوى." : "Couldn’t load content."}</strong> {error}
        </div>
        <div>
          <button className="admin-btn" onClick={() => void load()}>{ar ? "إعادة المحاولة" : "Retry"}</button>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { counts, recent } = data;
  const tabCount: Record<Tab, number> = {
    media: recent.media.length,
    presentations: recent.presentations.length,
    chats: recent.chats.length,
    projects: recent.projects.length,
  };

  return (
    <div className="admin-section">
      <ContentStyles />

      {/* KPI count band under a readable group eyebrow */}
      <div>
        <div className="admin-eyebrow">{ar ? "المكتبة" : "Library"}</div>
        <div className="admin-kpis">
          <KpiCard label={ar ? "المحادثات" : "Chats"} value={counts.chats} accent="var(--cyan)" icon={<Icon path={ICONS.chats} />} />
          <KpiCard label={ar ? "الصور" : "Images"} value={counts.images} accent="var(--purple)" icon={<Icon path={ICONS.images} />} />
          <KpiCard label={ar ? "الفيديوهات" : "Videos"} value={counts.videos} accent="#f472b6" icon={<Icon path={ICONS.videos} />} />
          <KpiCard label={ar ? "العروض" : "Presentations"} value={counts.presentations} accent="var(--green)" icon={<Icon path={ICONS.presentations} />} />
          <KpiCard label={ar ? "المشاريع" : "Projects"} value={counts.projects} accent="#fbbf24" icon={<Icon path={ICONS.projects} />} />
          <KpiCard label={ar ? "عمليات الوكلاء" : "Agent Runs"} value={counts.agentRuns} accent="#60a5fa" icon={<Icon path={ICONS.agentRuns} />} />
        </div>
      </div>

      {/* Recent activity under its own eyebrow */}
      <div>
        <div className="admin-eyebrow">{ar ? "النشاط الأخير" : "Recent activity"}</div>
        <div className="admin-card">
          <div className="admin-card-head" style={{ flexWrap: "wrap", rowGap: 12 }}>
            <div className="admin-card-title">
              {ar ? "المحتوى الأخير" : "Recent content"}
              <span className="admin-card-sub">{ar ? "أحدث النشاط عبر المنصة" : "latest activity across the platform"}</span>
            </div>
            <div ref={tabsRef} className="content-tabs" role="tablist" aria-label={ar ? "نوع المحتوى الأخير" : "Recent content type"}>
              {TABS.map((t) => (
                <button
                  key={t.key}
                  ref={tab === t.key ? activeTabRef : undefined}
                  role="tab"
                  type="button"
                  aria-selected={tab === t.key}
                  className="content-tab"
                  data-active={tab === t.key}
                  onClick={() => setTab(t.key)}
                >
                  <span>{ar ? TAB_LABELS_AR[t.key] : t.label}</span>
                  <span className="content-tab-count">{tabCount[t.key]}</span>
                </button>
              ))}
            </div>
          </div>

          {/* keyed so switching tabs replays the subtle section fade-in */}
          <div key={tab} className="content-pane">
            {tab === "media" && <MediaTable rows={recent.media} />}
            {tab === "presentations" && <PresentationsTable rows={recent.presentations} />}
            {tab === "chats" && <ChatsTable rows={recent.chats} />}
            {tab === "projects" && <ProjectsTable rows={recent.projects} />}
          </div>
        </div>
      </div>
    </div>
  );
}
