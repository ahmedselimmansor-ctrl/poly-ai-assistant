"use client";

/**
 * Admin · Audit
 *
 * A paginated, filterable view over the audit_log: every privileged action
 * (user edits, plan/role changes, credit grants, payment/session mutations,
 * auth events) with actor + target email, ip, and a compact JSON details blob.
 *
 * LAYOUT: a tight filter toolbar (search + action select + a result-count
 * readout) over a single dense, readable, sticky-header table, capped by a
 * clean centered pagination control. Loading shows drop-in skeleton rows (no
 * blank flash / layout jump); the empty state is a compact centered glyph +
 * one line — never a tall void. Pagination is offset-based via the
 * admin.audit({ action, q, limit, offset }) client. Owns its own
 * loading / error / empty states; RTL-safe via logical CSS props and the
 * shared admin-* design system.
 */

import type { CSSProperties } from "react";
import { useEffect, useState } from "react";
import { admin, type AdminAuditEvent, type AdminUser } from "../../lib/api";
import { useUI } from "../../lib/ui-context";

const PAGE_SIZE = 50;

/* Inline styles for the few bits the shared admin.css doesn't cover, so this
   section stays self-contained and polished. All references go through the
   design-system tokens and conform to the established admin type + spacing
   systems (4px base; 11.5px mono uppercase labels; tabular mono ids/dates). */
const S = {
  /* Inline label + control pair in the filter toolbar. */
  fieldInline: { display: "flex", alignItems: "center", gap: 8 } as CSSProperties,
  fieldLabel: {
    fontFamily: "var(--mono)",
    fontSize: 11.5,
    fontWeight: 600,
    letterSpacing: "0.1em",
    textTransform: "uppercase",
    color: "var(--muted)",
  } as CSSProperties,
  /* Subtle leading index column — muted, mono, tabular, right-aligned. */
  idxCol: { width: 52 } as CSSProperties,
  idx: {
    fontFamily: "var(--mono)",
    fontSize: 12,
    fontWeight: 400,
    color: "var(--muted-2)",
    fontVariantNumeric: "tabular-nums",
    textAlign: "end",
  } as CSSProperties,
  /* Identity (Actor) cell — emphasized: brighter ink + medium weight, since it
     is no longer the first column the base `td:first-child` rule can't reach. */
  identity: { color: "var(--ink)", fontWeight: 500 } as CSSProperties,
} as const;

/** Curated action filter list. Empty value = all actions. */
const ACTION_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "All actions" },
  { value: "admin.user.update", label: "User · update" },
  { value: "admin.user.promote", label: "User · promote" },
  { value: "admin.user.demote", label: "User · demote" },
  { value: "admin.user.delete", label: "User · delete" },
  { value: "admin.user.credits", label: "User · credits" },
  { value: "admin.payment.update", label: "Payment · update" },
  { value: "admin.session.revoke", label: "Session · revoke" },
  { value: "auth", label: "Auth events" },
];

/** Arabic labels for the action filter, keyed by the unchanged action VALUE. */
const ACTION_LABELS_AR: Record<string, string> = {
  "": "كل الإجراءات",
  "admin.user.update": "المستخدم · تحديث",
  "admin.user.promote": "المستخدم · ترقية",
  "admin.user.demote": "المستخدم · تخفيض",
  "admin.user.delete": "المستخدم · حذف",
  "admin.user.credits": "المستخدم · الأرصدة",
  "admin.payment.update": "المدفوعات · تحديث",
  "admin.session.revoke": "الجلسات · إلغاء",
  auth: "أحداث المصادقة",
};

/**
 * Map an action string onto a readable pill tone. ACTION pills are neutral by
 * default — only destructive/mutating verbs get a semantic hue. Every returned
 * class is paired with the `.admin-pill.action` base so the (long, uppercase,
 * mono) label is always readable, never text-on-same-colour.
 *   delete / revoke → red, create / promote / grant → green, update / demote /
 *   payment → amber, everything else → neutral.
 */
function actionTone(action: string): string {
  const a = action.toLowerCase();
  if (a.includes("delete") || a.includes("revoke")) return "failed";
  if (a.includes("create") || a.includes("promote") || a.includes("credits")) return "pro";
  if (a.includes("update") || a.includes("demote") || a.includes("payment")) return "pending";
  return "";
}

/** Compact, single-line-ish JSON for the details column. */
function compactJson(value: unknown): string {
  if (value == null) return "—";
  if (typeof value === "string") return value || "—";
  try {
    const s = JSON.stringify(value);
    return s === "{}" || s === "null" ? "—" : s;
  } catch {
    return String(value);
  }
}

/** Format an ISO timestamp into a compact, locale-aware date-time string. */
function fmtTime(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/* ── scoped mobile styles ─────────────────────────────────────────────────────
   Phone-tier polish layered on top of the shared admin design system without
   touching admin.css. Scoped to this section's own classes so the desktop
   layout + Aurora-Glass surfaces stay exactly as-is. RTL-safe (logical props
   only); all rules are additive and gated behind a max-width media query. */
function AuditStyles() {
  return (
    <style
      // eslint-disable-next-line react/no-danger
      dangerouslySetInnerHTML={{
        __html: `
@media (max-width: 560px) {
  /* Filter toolbar: let it wrap rather than hard-stack. The search input takes
     the full first row; the Action field + Clear share the next row and wrap as
     needed; the result-count readout drops below on its own line. Comfortable
     spacing + safe-area padding so nothing touches the screen edge. */
  .admin-toolbar.audit-toolbar,
  .admin-toolbar.audit-pager {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    padding-inline: max(0px, env(safe-area-inset-left)) max(0px, env(safe-area-inset-right));
  }
  .audit-toolbar .admin-input.search {
    flex: 1 1 100%;
    min-width: 0;
    width: 100%;
    min-height: 44px;
  }
  .audit-toolbar label { flex: 1 1 auto; min-width: 0; }
  .audit-toolbar .admin-select { flex: 1 1 auto; min-width: 0; min-height: 44px; }
  .audit-toolbar .admin-btn { min-height: 44px; }
  /* Result-count readout: full-width line below the controls, leading-aligned. */
  .audit-toolbar .admin-spacer { display: none; }
  .audit-toolbar > .admin-card-action {
    flex: 1 1 100%;
    width: 100%;
    text-align: start;
  }

  /* Pagination: keep Prev / Page / Next on one comfortable row, centered, with
     ≥44px tap targets and the count readout in the middle. */
  .audit-pager { justify-content: center; }
  .audit-pager .admin-spacer { display: none; }
  .audit-pager .admin-btn { flex: 1 1 0; min-height: 44px; }
  .audit-pager > .admin-card-action {
    flex: 0 0 auto;
    text-align: center;
    min-width: 72px;
  }

  /* Stacked-card rows: the details JSON is mono and can be long — let it wrap
     and break anywhere instead of forcing a horizontal overflow, and align it
     to the leading edge so it reads as a block under its label. Bump per-row
     touch comfort. */
  .admin-section .admin-table td[data-label="Details"] {
    flex-wrap: wrap;
    align-items: flex-start;
  }
  .admin-section .admin-table td[data-label="Details"] > * {
    flex: 1 1 100%;
    text-align: start;
    overflow-wrap: anywhere;
    word-break: break-word;
    white-space: normal;
  }
  .admin-section .admin-table tbody tr { padding-block: 6px; }
}

/* SK-4: at the same ≤520px breakpoint where real table rows collapse into tall
   bordered stacked mini-cards, the loading skeleton must echo that shape — a
   flat 40px row bar would cause a big height jump when content swaps in. Each
   placeholder becomes a bordered, rounded ~200px card matching the collapsed
   7-line row card. */
@media (max-width: 520px) {
  .audit-skel-rows {
    gap: 10px;
    background: transparent;
  }
  .audit-skel-rows .admin-skel.row {
    height: 200px;
    border-radius: 14px;
    border: 1px solid var(--border);
  }
}
`,
      }}
    />
  );
}

export default function AuditSection({ me }: { me: AdminUser | null }) {
  const ar = useUI().locale === "ar";
  void me; // section receives `me` by convention; not needed for this view

  const [action, setAction] = useState("");
  const [qInput, setQInput] = useState("");
  const [q, setQ] = useState("");
  const [offset, setOffset] = useState(0);

  const [events, setEvents] = useState<AdminAuditEvent[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Debounce the search box into `q` (which is what actually triggers a fetch).
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(qInput.trim());
      setOffset(0);
    }, 350);
    return () => clearTimeout(t);
  }, [qInput]);

  // Reset to the first page whenever the action filter changes.
  useEffect(() => {
    setOffset(0);
  }, [action]);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setErr(null);
    admin
      .audit({ action: action || undefined, q: q || undefined, limit: PAGE_SIZE, offset })
      .then((r) => {
        if (!live) return;
        setEvents(r.events);
        setLoading(false);
      })
      .catch((e: unknown) => {
        if (!live) return;
        const msg =
          (e as { error?: string })?.error ??
          (e as { message?: string })?.message ??
          String(e);
        setErr(msg);
        setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [action, q, offset]);

  const page = Math.floor(offset / PAGE_SIZE) + 1;
  const hasPrev = offset > 0;
  const hasNext = events.length === PAGE_SIZE; // a full page implies there may be more
  const filtered = Boolean(action || q);

  function clearFilters() {
    setQInput("");
    setQ("");
    setAction("");
    setOffset(0);
  }

  // Result-count readout for the toolbar's inline-end. Falls back to a stable
  // label while loading so the toolbar never flickers width. Shows the absolute
  // row range so the readout reads as a slice of a larger ledger, not a count.
  const countLabel = loading
    ? ar
      ? "جارٍ التحميل…"
      : "Loading…"
    : events.length === 0
      ? ar
        ? "لا نتائج"
        : "No results"
      : `${offset + 1}–${offset + events.length}`;

  return (
    <section className="admin-section">
      <AuditStyles />
      <div className="admin-section-head">
        <div>
          <h2>{ar ? "سجل التدقيق" : "Audit log"}</h2>
          <p>{ar ? "كل إجراء مميز، الأحدث أولاً." : "Every privileged action, newest first."}</p>
        </div>
      </div>

      <div className="admin-toolbar audit-toolbar">
        <input
          className="admin-input search"
          type="search"
          placeholder={ar ? "ابحث بالفاعل أو بريد الهدف…" : "Search by actor or target email…"}
          value={qInput}
          onChange={(e) => setQInput(e.target.value)}
          aria-label={ar ? "بحث في أحداث سجل التدقيق" : "Search audit events"}
        />
        <label style={S.fieldInline}>
          <span style={S.fieldLabel}>{ar ? "الإجراء" : "Action"}</span>
          <select
            className="admin-select"
            value={action}
            onChange={(e) => setAction(e.target.value)}
            aria-label={ar ? "تصفية حسب الإجراء" : "Filter by action"}
          >
            {ACTION_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {ar ? ACTION_LABELS_AR[o.value] : o.label}
              </option>
            ))}
          </select>
        </label>
        {filtered && (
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

      {err && <div className="admin-blocked">{err}</div>}

      {loading ? (
        <div className="admin-table-wrap">
          <div className="admin-skel-rows audit-skel-rows">
            {Array.from({ length: 10 }).map((_, i) => (
              <div key={i} className="admin-skel row" />
            ))}
          </div>
        </div>
      ) : events.length === 0 ? (
        <div className="admin-card">
          <div className="admin-empty">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
              <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" strokeLinecap="round" strokeLinejoin="round" />
              <rect x="9" y="3" width="6" height="4" rx="1" strokeLinejoin="round" />
              <path d="M9 12h6M9 16h4" strokeLinecap="round" />
            </svg>
            <strong>{ar ? "لا توجد أحداث تدقيق" : "No audit events"}</strong>
            <span>
              {filtered
                ? ar
                  ? "لا توجد أحداث تطابق عوامل التصفية الحالية."
                  : "No events match the current filters."
                : ar
                  ? "لم يتم تسجيل أي إجراءات مميزة بعد."
                  : "No privileged actions have been recorded yet."}
            </span>
          </div>
        </div>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th style={S.idxCol} className="num">#</th>
                <th>{ar ? "الفاعل" : "Actor"}</th>
                <th style={{ width: "176px" }}>{ar ? "الإجراء" : "Action"}</th>
                <th>{ar ? "الهدف" : "Target"}</th>
                <th style={{ width: "130px" }}>{ar ? "الـ IP" : "IP"}</th>
                <th>{ar ? "التفاصيل" : "Details"}</th>
                <th className="num" style={{ width: "176px" }}>{ar ? "الوقت" : "Time"}</th>
              </tr>
            </thead>
            <tbody>
              {events.map((ev, i) => (
                <tr key={ev.id}>
                  <td style={S.idx} data-label="#">{offset + i + 1}</td>
                  <td className="ellip" style={S.identity} data-label="Actor" title={ev.actorEmail || ev.actorId || "system"}>
                    {ev.actorEmail || <span className="mono">{ev.actorId || "system"}</span>}
                  </td>
                  <td data-label="Action">
                    <span className={`admin-pill action ${actionTone(ev.action)}`.trim()} title={ev.action}>
                      {ev.action}
                    </span>
                  </td>
                  <td className="ellip" data-label="Target" title={ev.targetEmail || ev.targetId || ""}>
                    {ev.targetEmail || <span className="mono">{ev.targetId || "—"}</span>}
                  </td>
                  <td className="mono" data-label="IP">{ev.ip || "—"}</td>
                  <td className="mono ellip" data-label="Details" title={compactJson(ev.details)}>
                    {compactJson(ev.details)}
                  </td>
                  <td className="num" data-label="Time">{fmtTime(ev.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!err && (events.length > 0 || hasPrev) && (
        <div className="admin-toolbar audit-pager" role="group" aria-label={ar ? "ترقيم الصفحات" : "Pagination"}>
          <div className="admin-spacer" />
          <button
            type="button"
            className="admin-btn ghost sm"
            disabled={!hasPrev || loading}
            onClick={() => setOffset((o) => Math.max(0, o - PAGE_SIZE))}
          >
            {ar ? "‹ السابق" : "‹ Prev"}
          </button>
          <span className="admin-card-action mono">{ar ? `صفحة ${page}` : `Page ${page}`}</span>
          <button
            type="button"
            className="admin-btn ghost sm"
            disabled={!hasNext || loading}
            onClick={() => setOffset((o) => o + PAGE_SIZE)}
          >
            {ar ? "التالي ›" : "Next ›"}
          </button>
          <div className="admin-spacer" />
        </div>
      )}
    </section>
  );
}
