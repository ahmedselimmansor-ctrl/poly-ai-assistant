"use client";

/**
 * Admin · EntityList — the shared, localized, deep-linkable data-table section.
 *
 * Every Phase-2 read-only surface (Media, Projects, Decks, Jobs, Agents, Shares,
 * Features, Ledger, Chats) is a thin config over this one component, so they
 * all share exactly the same behaviour and polish: a debounced search + filter
 * toolbar, an offset-paginated sticky-header table, drop-in skeleton rows, and
 * distinct error / empty states. It owns its own loading/error/empty lifecycle
 * and mirrors the established admin-* design system + Audit.tsx layout.
 *
 * DEEP-LINKING: search, filters, and page are reflected into the URL query
 * string (alongside the ?section= the shell owns) via history.replaceState, so
 * any filtered view is bookmarkable/shareable. Read once on mount (in an effect,
 * so there is no SSR/hydration mismatch), then written on every change.
 *
 * LOCALIZATION/RTL: all human-facing copy is passed in already-localized by the
 * caller; the only built-in strings (Prev/Next/Page/Loading) switch on `ar`.
 * Layout is RTL-safe through the shared admin.css logical-property classes.
 */

import type { CSSProperties, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { useUI } from "../lib/ui-context";

export type Column<T> = {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  width?: string;
  /** right-align + tabular numerals (for counts, sizes, dates) */
  num?: boolean;
  mono?: boolean;
  /** single-line ellipsis with a title tooltip */
  ellip?: boolean;
};

export type SelectFilter = {
  /** URL/query-param key, e.g. "status" */
  key: string;
  label: string;
  options: { value: string; label: string }[];
};

export type FetchParams = {
  q: string;
  filters: Record<string, string>;
  limit: number;
  offset: number;
};

export type EntityListProps<T> = {
  title: string;
  subtitle: string;
  searchPlaceholder?: string;
  emptyTitle: string;
  emptyHint: string;
  fetcher: (p: FetchParams) => Promise<T[]>;
  columns: Column<T>[];
  rowKey: (row: T) => string;
  filters?: SelectFilter[];
  searchable?: boolean;
  pageSize?: number;
};

const S = {
  fieldInline: { display: "flex", alignItems: "center", gap: 8 } as CSSProperties,
  fieldLabel: {
    fontFamily: "var(--mono)",
    fontSize: 11.5,
    fontWeight: 600,
    letterSpacing: "0.1em",
    textTransform: "uppercase",
    color: "var(--muted)",
  } as CSSProperties,
} as const;

/* ── formatting helpers (exported so sections can reuse) ──────────────────── */

/** Compact date-time. Pinned to en-US so tables keep Western tabular digits
    even in an ar-SA browser (Arabic-Indic digits break column alignment). */
export function fmtTime(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Human byte size, base-1024. */
export function fmtBytes(n: number): string {
  if (!n || n < 0) return "0 B";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`;
}

/** Grouped integer, e.g. 12,340. Pinned to en-US (Western tabular digits). */
export function fmtNum(n: number): string {
  return (n ?? 0).toLocaleString("en-US");
}

/** First 8 chars of a UUID, for compact ID columns. */
export function shortId(id: string): string {
  return id ? id.slice(0, 8) : "—";
}

function readURL(): URLSearchParams {
  if (typeof window === "undefined") return new URLSearchParams();
  return new URLSearchParams(window.location.search);
}

export default function EntityList<T>(props: EntityListProps<T>) {
  const {
    title,
    subtitle,
    searchPlaceholder,
    emptyTitle,
    emptyHint,
    fetcher,
    columns,
    rowKey,
    filters = [],
    searchable = true,
    pageSize = 50,
  } = props;

  const ar = useUI().locale === "ar";

  const [qInput, setQInput] = useState("");
  const [q, setQ] = useState("");
  const [filterState, setFilterState] = useState<Record<string, string>>({});
  const [offset, setOffset] = useState(0);

  const [rows, setRows] = useState<T[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // firstLoad gates the full skeleton so a refetch (keystroke/filter/page) keeps
  // the table mounted instead of blanking to shimmer rows and losing scroll.
  const [firstLoad, setFirstLoad] = useState(true);
  // Bumped by the error-card Retry to re-run the fetch effect.
  const [reloadKey, setReloadKey] = useState(0);
  // Skips the very first debounce run (triggered by URL hydration) so a
  // deep-linked ?offset= isn't clobbered back to page 1.
  const firstDebounce = useRef(true);

  // Hydrate state from the URL exactly once, on mount (effect → no SSR
  // mismatch). Deep links like ?section=media&q=cat&status=failed restore.
  useEffect(() => {
    const sp = readURL();
    const initQ = sp.get("q") ?? "";
    setQInput(initQ);
    setQ(initQ);
    const fs: Record<string, string> = {};
    for (const f of filters) {
      const v = sp.get(f.key);
      if (v) fs[f.key] = v;
    }
    setFilterState(fs);
    const o = parseInt(sp.get("offset") ?? "0", 10);
    setOffset(Number.isFinite(o) && o > 0 ? o : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounce the search box into `q`. Skip the first run (it fires from URL
  // hydration setting qInput) so a hydrated offset isn't reset to 0.
  useEffect(() => {
    if (firstDebounce.current) {
      firstDebounce.current = false;
      return;
    }
    const t = setTimeout(() => {
      setQ(qInput.trim());
      setOffset(0);
    }, 320);
    return () => clearTimeout(t);
  }, [qInput]);

  // Reflect filters/search/page into the URL (preserving ?section=).
  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = readURL();
    if (q) sp.set("q", q);
    else sp.delete("q");
    for (const f of filters) {
      const v = filterState[f.key];
      if (v) sp.set(f.key, v);
      else sp.delete(f.key);
    }
    if (offset > 0) sp.set("offset", String(offset));
    else sp.delete("offset");
    window.history.replaceState(null, "", `${window.location.pathname}?${sp.toString()}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, filterState, offset]);

  // Fetch on any query change (or a Retry via reloadKey).
  useEffect(() => {
    let live = true;
    setLoading(true);
    setErr(null);
    fetcher({ q: q || "", filters: filterState, limit: pageSize, offset })
      .then((r) => {
        if (!live) return;
        setRows(r);
        setLoading(false);
        setFirstLoad(false);
      })
      .catch((e: unknown) => {
        if (!live) return;
        const msg =
          (e as { error?: string })?.error ??
          (e as { message?: string })?.message ??
          String(e);
        setErr(msg);
        setLoading(false);
        setFirstLoad(false);
        // Keep any previously-loaded rows mounted under the error card rather
        // than clearing to a misleading "empty" state.
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, filterState, offset, reloadKey]);

  const page = Math.floor(offset / pageSize) + 1;
  const hasPrev = offset > 0;
  const hasNext = rows.length === pageSize;
  const activeFilters = Object.values(filterState).some(Boolean) || Boolean(q);

  function setFilter(key: string, value: string) {
    setFilterState((prev) => {
      const next = { ...prev };
      if (value) next[key] = value;
      else delete next[key];
      return next;
    });
    setOffset(0);
  }

  function clearFilters() {
    setQInput("");
    setQ("");
    setFilterState({});
    setOffset(0);
  }

  const countLabel = loading
    ? ar
      ? "جارٍ التحميل…"
      : "Loading…"
    : rows.length === 0
      ? ar
        ? "لا نتائج"
        : "No results"
      : `${offset + 1}–${offset + rows.length}`;

  return (
    <section className="admin-section">
      <div className="admin-section-head">
        <div>
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
      </div>

      {(searchable || filters.length > 0) && (
        <div className="admin-toolbar">
          {searchable && (
            <input
              className="admin-input search"
              type="search"
              placeholder={searchPlaceholder ?? (ar ? "بحث…" : "Search…")}
              value={qInput}
              onChange={(e) => setQInput(e.target.value)}
              aria-label={ar ? "بحث" : "Search"}
            />
          )}
          {filters.map((f) => (
            <label key={f.key} style={S.fieldInline}>
              <span style={S.fieldLabel}>{f.label}</span>
              <select
                className="admin-select"
                value={filterState[f.key] ?? ""}
                onChange={(e) => setFilter(f.key, e.target.value)}
                aria-label={f.label}
              >
                {f.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
          {activeFilters && (
            <button
              type="button"
              className="admin-btn ghost sm"
              onClick={clearFilters}
              disabled={loading}
            >
              {ar ? "مسح" : "Clear"}
            </button>
          )}
          <div className="admin-spacer" />
          <span className="admin-card-action mono">{countLabel}</span>
        </div>
      )}

      {err ? (
        <div className="admin-card">
          <div className="admin-empty">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
              <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M12 9v4M12 17h.01" strokeLinecap="round" />
            </svg>
            <strong>{ar ? "تعذّر التحميل" : "Failed to load"}</strong>
            <span>{err}</span>
            <button
              type="button"
              className="admin-btn ghost sm"
              style={{ marginBlockStart: 12 }}
              onClick={() => setReloadKey((k) => k + 1)}
            >
              {ar ? "إعادة المحاولة" : "Retry"}
            </button>
          </div>
        </div>
      ) : loading && firstLoad ? (
        <div className="admin-table-wrap">
          <div className="admin-skel-rows">
            {Array.from({ length: 10 }).map((_, i) => (
              <div key={i} className="admin-skel row" />
            ))}
          </div>
        </div>
      ) : rows.length === 0 ? (
        <div className="admin-card">
          <div className="admin-empty">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
              <circle cx="11" cy="11" r="7" strokeLinecap="round" strokeLinejoin="round" />
              <path d="m20 20-3.2-3.2" strokeLinecap="round" />
            </svg>
            <strong>{emptyTitle}</strong>
            <span>{activeFilters ? (ar ? "لا نتائج مطابقة للفلاتر الحالية." : "No results match the current filters.") : emptyHint}</span>
          </div>
        </div>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                {columns.map((c) => (
                  <th
                    key={c.key}
                    className={c.num ? "num" : undefined}
                    style={c.width ? { width: c.width } : undefined}
                  >
                    {c.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={rowKey(row)}>
                  {columns.map((c) => {
                    const content = c.render(row);
                    const cls = [c.mono ? "mono" : "", c.ellip ? "ellip" : "", c.num ? "num" : ""]
                      .filter(Boolean)
                      .join(" ");
                    return (
                      <td
                        key={c.key}
                        className={cls || undefined}
                        data-label={c.header}
                        title={c.ellip && typeof content === "string" ? content : undefined}
                      >
                        {content}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!err && (rows.length > 0 || hasPrev) && (
        <div className="admin-toolbar admin-pager" role="group" aria-label={ar ? "ترقيم الصفحات" : "Pagination"}>
          <div className="admin-spacer" />
          <button
            type="button"
            className="admin-btn ghost sm"
            disabled={!hasPrev || loading}
            onClick={() => setOffset((o) => Math.max(0, o - pageSize))}
          >
            {ar ? "‹ السابق" : "‹ Prev"}
          </button>
          <span className="admin-card-action mono">{ar ? `صفحة ${page}` : `Page ${page}`}</span>
          <button
            type="button"
            className="admin-btn ghost sm"
            disabled={!hasNext || loading}
            onClick={() => setOffset((o) => o + pageSize)}
          >
            {ar ? "التالي ›" : "Next ›"}
          </button>
          <div className="admin-spacer" />
        </div>
      )}
    </section>
  );
}

/* ── small shared cell renderers ──────────────────────────────────────────── */

/** A monospace status/kind pill using the shared admin-pill tones. */
export function Pill({ text, tone }: { text: string; tone?: string }) {
  return <span className={`admin-pill ${tone ?? ""}`.trim()}>{text}</span>;
}

/** Map a generic status string onto an admin-pill tone. */
export function statusTone(status: string): string {
  const s = (status || "").toLowerCase();
  if (["failed", "error", "revoked", "canceled", "cancelled", "deleted", "suspended", "expired"].some((k) => s.includes(k))) return "failed";
  if (["done", "ready", "ok", "succeeded", "success", "complete", "completed", "paid"].some((k) => s.includes(k))) return "pro";
  if (["running", "processing", "pending", "queued", "structure", "images", "saving"].some((k) => s.includes(k))) return "pending";
  return "";
}
