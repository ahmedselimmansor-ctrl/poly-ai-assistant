"use client";

/**
 * Admin · Users
 * ------------------------------------------------------------------------
 * Searchable + plan-filterable + sortable rich table over /api/admin/users.
 * Row click opens a slide-in drawer backed by /api/admin/users/{id}/detail
 * with profile, usage breakdown, content counts, sessions (revoke), recent
 * payments and recent audit activity — plus the admin actions: change plan,
 * grant credits, promote/demote, revoke session, delete user.
 *
 * All controls use the shared admin-* design-system classes + chart
 * primitives. Loading / error / empty states are handled everywhere; results
 * are surfaced via sonner toasts and the table refreshes after every write.
 */

import type { CSSProperties } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  admin,
  type AdminUser,
  type AdminUserDetail,
} from "../../lib/api";
import { BarChart } from "../charts";
import { useUI } from "../../lib/ui-context";

type Me = { id: string; email: string; isAdmin: boolean } | null;

/* Plan upgrade order — mirrors billing.PlanOrder (free, go, plus, pro, max). */
const PLANS = ["free", "go", "plus", "pro", "max"] as const;
type Plan = (typeof PLANS)[number];

type SortKey = "email" | "displayName" | "plan" | "isAdmin" | "createdAt";
type SortDir = "asc" | "desc";

/* Plan pill: lower-cases the plan so it maps onto the .admin-pill.<plan>
   modifier classes; unknown plans fall back to the neutral base pill. */
function PlanPill({ plan }: { plan: string }) {
  const p = (plan || "free").toLowerCase();
  const known = (PLANS as readonly string[]).includes(p) ? p : "";
  return <span className={`admin-pill ${known}`}>{p}</span>;
}

function fmtDate(iso?: string | null): string {
  if (!iso) return "—";
  return iso.slice(0, 10);
}
function fmtDateTime(iso?: string | null): string {
  if (!iso) return "—";
  return iso.slice(0, 16).replace("T", " ");
}
function fmtMoney(minor: number, currency: string): string {
  return `${(minor / 100).toFixed(2)} ${(currency || "").toUpperCase()}`.trim();
}
// Used by the inline error cards (setErr), which are diagnostic surfaces where
// the raw text is wanted. Toasts go through failed() below instead.
function errMsg(e: unknown): string {
  if (e && typeof e === "object") {
    const o = e as { error?: unknown; message?: unknown };
    if (typeof o.error === "string" && o.error) return o.error;
    if (typeof o.message === "string" && o.message) return o.message;
  }
  return String(e);
}

// "Did that land on the row I meant?" is the question an operator has after
// every write in this drawer, and it is the one thing the toast can answer that
// the table behind it cannot. Every action here is keyed by the drawer's `id`,
// so a mis-click is invisible until something names the subject out loud.
// It also stops the browser's own "TypeError: Failed to fetch" reaching the
// operator: only `.error` is the backend talking. An exception without one is a
// transport failure, and saying so is both truer and actionable — the write may
// never have been sent at all, which is a different situation from a refusal.
function failed(e: unknown, ar: boolean): string {
  const server = (e as { error?: unknown } | null)?.error;
  if (typeof server === "string" && server) return server;
  console.error("admin/users: action failed", e);
  return ar
    ? "فشل الإجراء ولم يصل إلى الخادم. تحقق من اتصالك وأعد المحاولة."
    : "The action failed and did not reach the server. Check your connection and retry.";
}

/* Inline styles for the few bits the shared admin.css doesn't (yet) cover, so
   this section stays self-contained and polished regardless of CSS ownership.
   All colour / spacing / type references go through the design-system tokens
   and conform to the established admin type + spacing systems (4px base; KPI
   label 11.5px mono uppercase; serif stat value; 14px internal card gap). */
const S = {
  /* Inline label + control pair inside the Actions toolbar. */
  fieldInline: { display: "flex", alignItems: "center", gap: 8 } as CSSProperties,
  fieldLabel: {
    fontFamily: "var(--mono)",
    fontSize: 11.5,
    fontWeight: 600,
    letterSpacing: "0.1em",
    textTransform: "uppercase",
    color: "var(--muted)",
  } as CSSProperties,
  /* Content-count stat grid — even, breathing cells (KPI-style: mono label →
     big serif value). 14px grid gap matches --admin-gap-kpi. */
  statGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(96px, 1fr))",
    gap: 14,
  } as CSSProperties,
  statCell: {
    display: "flex",
    flexDirection: "column",
    gap: 6,
    padding: "14px 16px",
    border: "1px solid var(--border)",
    borderRadius: 12,
    background: "var(--panel)",
  } as CSSProperties,
  statNum: {
    fontFamily: "var(--serif)",
    fontSize: 26,
    color: "var(--ink)",
    lineHeight: 1,
    letterSpacing: "-0.02em",
    fontVariantNumeric: "tabular-nums",
  } as CSSProperties,
  statCap: {
    fontFamily: "var(--mono)",
    fontSize: 11.5,
    fontWeight: 600,
    letterSpacing: "0.1em",
    textTransform: "uppercase",
    color: "var(--muted)",
  } as CSSProperties,
  /* Recent-activity feed — hairline-separated rows, comfortable rhythm. */
  activity: {
    listStyle: "none",
    margin: 0,
    padding: 0,
    display: "flex",
    flexDirection: "column",
    gap: 14,
  } as CSSProperties,
  activityRow: {
    display: "grid",
    gap: 5,
    paddingBottom: 14,
    borderBottom: "1px solid var(--border)",
  } as CSSProperties,
  activityAction: {
    fontSize: 13.5,
    lineHeight: 1.4,
    color: "var(--ink-2)",
    fontWeight: 600,
  } as CSSProperties,
  activityMeta: { fontSize: 12, color: "var(--muted)" } as CSSProperties,
  activityDetails: {
    fontSize: 12,
    lineHeight: 1.5,
    color: "var(--muted-2)",
    whiteSpace: "normal",
    overflowWrap: "anywhere",
    wordBreak: "break-word",
  } as CSSProperties,
} as const;

/* ── scoped mobile styles ──────────────────────────────────────────────────────
   Local-only polish that builds on the shared admin design system without
   touching admin.css. Mirrors the Content.tsx convention. Everything here is
   additive and gated behind a mobile breakpoint (≤560px) so the desktop layout
   and the Aurora-Glass look are untouched. Scoped to this section's own class
   hooks so it can't leak into other admin sections. RTL-safe (logical props). */
function UsersStyles() {
  return (
    <style
      // eslint-disable-next-line react/no-danger
      dangerouslySetInnerHTML={{
        __html: `
/* Mobile: stack the Users search + plan-filter toolbar so the search input is
   full-width, the filter wraps to its own line and the right-aligned count
   drops below — comfortable spacing, nothing cramped on one row. The ≤520px
   admin.css rule already column-stacks; this raises the breakpoint to 560px so
   the audited 400px device is covered and gives the count room to breathe. */
@media (max-width: 560px) {
  .users-toolbar {
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
  }
  .users-toolbar .admin-input.search,
  .users-toolbar .admin-select { width: 100%; min-width: 0; flex: 0 0 auto; min-height: 44px; }
  .users-toolbar .admin-spacer { display: none; }
  .users-toolbar .admin-card-action {
    align-self: flex-end;
    font-size: 12px;
  }
}

/* Mobile: the user-detail drawer keeps its ~480px desktop width and sits partly
   off the inline-start edge, clipping the email title + field labels. Pin it
   full-width, anchored to cover the viewport, so its content reflows inside and
   the backdrop covers nothing extra. Safe-area padding keeps content off the
   notch / rounded corners. (≤560px so the 400px device is covered.) */
@media (max-width: 560px) {
  .users-drawer {
    width: 100vw;
    max-width: none;
    inset-inline: 0;
    border-inline-start: 0;
  }
  /* Header: let the email ellipsis-truncate (never clip) inside the flex row. */
  .users-drawer .admin-drawer-head {
    padding: 16px;
    padding-inline-start: max(16px, env(safe-area-inset-left));
    padding-inline-end: max(16px, env(safe-area-inset-right));
  }
  .users-drawer .admin-drawer-head h3 {
    font-size: 17px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* Body + foot: comfortable narrow-column padding, safe-area aware. */
  .users-drawer .admin-drawer-body {
    padding: 16px;
    padding-inline-start: max(16px, env(safe-area-inset-left));
    padding-inline-end: max(16px, env(safe-area-inset-right));
    gap: 14px;
  }
  .users-drawer .admin-drawer-foot {
    padding: 14px 16px;
    padding-bottom: max(14px, env(safe-area-inset-bottom));
    padding-inline-start: max(16px, env(safe-area-inset-left));
    padding-inline-end: max(16px, env(safe-area-inset-right));
    flex-wrap: wrap;
  }
  .users-drawer .admin-drawer-foot .admin-btn {
    flex: 1 1 auto;
    min-height: 44px;
  }
  /* Actions row: plan select + grant + promote wrap onto a narrow column with
     comfortable spacing instead of overflowing on one line. */
  .users-actions {
    flex-wrap: wrap;
    gap: 10px;
  }
  .users-actions > * { flex: 1 1 auto; }
  .users-actions label { justify-content: space-between; }
  .users-actions .admin-select { flex: 1 1 auto; min-width: 0; min-height: 44px; }
  .users-actions .admin-btn { min-height: 44px; }
  /* Content-count grid: tighter min so cells don't force horizontal overflow on
     a ~370px content column; readable serif numbers stay intact. */
  .users-stat-grid {
    grid-template-columns: repeat(auto-fit, minmax(88px, 1fr));
    gap: 10px;
  }
  /* Usage bar chart fits the column width. */
  .users-drawer .admin-chart,
  .users-drawer .admin-chart svg { max-width: 100%; }
}
`,
      }}
    />
  );
}

export default function UsersSection({ me }: { me: Me }) {
  const ar = useUI().locale === "ar";
  const [q, setQ] = useState("");
  const [planFilter, setPlanFilter] = useState<"" | Plan>("");
  const [rows, setRows] = useState<AdminUser[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>("createdAt");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [openId, setOpenId] = useState<string | null>(null);

  // Generation counter so a slow earlier response can't overwrite a faster
  // later one (debounced search races).
  const gen = useRef(0);

  const refresh = useCallback(async () => {
    const mine = ++gen.current;
    try {
      const r = await admin.users(q, 200, 0);
      if (mine !== gen.current) return; // a newer request superseded this one
      setRows(r.users);
      setErr(null);
    } catch (e) {
      if (mine !== gen.current) return;
      setErr(errMsg(e));
      setRows([]);
    }
  }, [q]);

  // 250ms debounce on the search query (matches the rest of the admin UI).
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      if (live) refresh();
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [refresh]);

  function toggleSort(k: SortKey) {
    if (k === sortKey) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(k);
      setSortDir(k === "createdAt" ? "desc" : "asc");
    }
  }

  const view = useMemo(() => {
    const base = (rows ?? []).filter((u) =>
      planFilter ? (u.plan || "free").toLowerCase() === planFilter : true,
    );
    const dir = sortDir === "asc" ? 1 : -1;
    const sorted = [...base].sort((a, b) => {
      let av: string | number;
      let bv: string | number;
      switch (sortKey) {
        case "isAdmin":
          av = a.isAdmin ? 1 : 0;
          bv = b.isAdmin ? 1 : 0;
          break;
        case "plan":
          av = PLANS.indexOf((a.plan || "free").toLowerCase() as Plan);
          bv = PLANS.indexOf((b.plan || "free").toLowerCase() as Plan);
          break;
        case "displayName":
          av = (a.displayName || "").toLowerCase();
          bv = (b.displayName || "").toLowerCase();
          break;
        case "email":
          av = (a.email || "").toLowerCase();
          bv = (b.email || "").toLowerCase();
          break;
        case "createdAt":
        default:
          av = a.createdAt || "";
          bv = b.createdAt || "";
          break;
      }
      if (av < bv) return -1 * dir;
      if (av > bv) return 1 * dir;
      return 0;
    });
    return sorted;
  }, [rows, planFilter, sortKey, sortDir]);

  const loading = rows === null;
  const total = rows?.length ?? 0;

  // Sortable header cell: pointer affordance + the active-sort caret/aria-sort
  // that admin.css `.sortable` rules style (RTL-safe). Keyboard-operable.
  const th = (k: SortKey, label: string, align?: "end") => (
    <th
      className={`sortable${align === "end" ? " num" : ""}`}
      aria-sort={sortKey === k ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
      onClick={() => toggleSort(k)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          toggleSort(k);
        }
      }}
      tabIndex={0}
      role="button"
    >
      {label}
    </th>
  );

  return (
    <div className="admin-section">
      <UsersStyles />
      <div className="admin-section-head">
        <div>
          <h2>{ar ? "المستخدمون" : "Users"}</h2>
          <p>
            {ar
              ? "ابحث عن أي حساب وافحصه وأدره — انقر أي صف لعرض التفاصيل."
              : "Search, inspect and manage every account — click any row for details."}
          </p>
        </div>
      </div>

      <div className="admin-toolbar users-toolbar">
        <input
          className="admin-input search"
          type="search"
          placeholder={ar ? "ابحث بالبريد الإلكتروني أو الاسم…" : "Search by email or name…"}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label={ar ? "بحث عن المستخدمين" : "Search users"}
        />
        <select
          className="admin-select"
          value={planFilter}
          onChange={(e) => setPlanFilter(e.target.value as "" | Plan)}
          aria-label={ar ? "تصفية حسب الخطة" : "Filter by plan"}
        >
          <option value="">{ar ? "كل الخطط" : "All plans"}</option>
          {PLANS.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <div className="admin-spacer" />
        <span className="admin-card-action">
          {loading
            ? ar
              ? "جارٍ التحميل…"
              : "Loading…"
            : ar
              ? `${view.length} من ${total} معروض`
              : `${view.length} of ${total} shown`}
        </span>
      </div>

      {err && <div className="admin-blocked">{err}</div>}

      {loading ? (
        <div className="admin-table-wrap">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="admin-skel row" />
          ))}
        </div>
      ) : view.length === 0 ? (
        <div className="admin-card">
          <div className="admin-empty">
            <strong>{ar ? "لا يوجد مستخدمون" : "No users found"}</strong>
            <span>
              {q || planFilter
                ? ar
                  ? "جرّب بحثًا مختلفًا أو غيّر عامل تصفية الخطة."
                  : "Try a different search or plan filter."
                : ar
                  ? "لا توجد حسابات بعد."
                  : "There are no accounts yet."}
            </span>
          </div>
        </div>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table admin-table-clickable">
            <thead>
              <tr>
                {th("email", ar ? "البريد الإلكتروني" : "Email")}
                {th("displayName", ar ? "الاسم" : "Name")}
                {th("plan", ar ? "الخطة" : "Plan")}
                {th("isAdmin", ar ? "مسؤول" : "Admin")}
                {th("createdAt", ar ? "تاريخ الإنشاء" : "Created", "end")}
              </tr>
            </thead>
            <tbody>
              {view.map((u) => (
                <tr
                  key={u.id}
                  onClick={() => setOpenId(u.id)}
                  tabIndex={0}
                  role="button"
                  aria-label={ar ? `فتح تفاصيل ${u.email}` : `Open ${u.email}`}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setOpenId(u.id);
                    }
                  }}
                >
                  <td data-label="Email">
                    {u.email}
                    {me?.id === u.id && (
                      <span className="admin-pill admin" style={{ marginInlineStart: 8 }}>
                        {ar ? "أنت" : "you"}
                      </span>
                    )}
                  </td>
                  <td data-label="Name">
                    {u.displayName || <span className="admin-table-mono">—</span>}
                  </td>
                  <td data-label="Plan">
                    <PlanPill plan={u.plan} />
                  </td>
                  <td data-label="Admin">
                    {u.isAdmin ? (
                      <span className="admin-pill admin">{ar ? "مسؤول" : "admin"}</span>
                    ) : (
                      <span className="admin-table-mono">—</span>
                    )}
                  </td>
                  <td className="admin-table-mono num" data-label="Created">
                    {fmtDate(u.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {openId && (
        <UserDrawer
          id={openId}
          me={me}
          onClose={() => setOpenId(null)}
          onChanged={refresh}
        />
      )}
    </div>
  );
}

/* ── Drawer ───────────────────────────────────────────────────────────────── */

function UserDrawer({
  id,
  me,
  onClose,
  onChanged,
}: {
  id: string;
  me: Me;
  onClose: () => void;
  onChanged: () => void | Promise<void>;
}) {
  const [detail, setDetail] = useState<AdminUserDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Drives the slide-out transition: flip to true, let the CSS reverse play,
  // then actually unmount via onTransitionEnd (with a timeout fallback so a
  // missed/suppressed transitionend — e.g. reduced motion — still closes).
  const [closing, setClosing] = useState(false);
  const panelRef = useRef<HTMLElement | null>(null);
  // Fallback timer id for the close transition; stored so it can be cleared if
  // the drawer unmounts (or transitionend fires) before it elapses — otherwise
  // onClose would fire on an unmounted component, or fire twice.
  const closeTimer = useRef<number | null>(null);
  const ar = useUI().locale === "ar";

  const isSelf = me?.id === id;

  // Begin a graceful close: play the reverse transition, then unmount.
  const requestClose = useCallback(() => {
    setClosing((c) => {
      if (c) return c; // already closing
      // fallback if transitionend never fires
      closeTimer.current = window.setTimeout(onClose, 320);
      return true;
    });
  }, [onClose]);

  // Clear the fallback close timer on unmount so onClose can't fire after the
  // drawer is gone (e.g. parent removal / route change within the 320ms window).
  useEffect(() => {
    return () => {
      if (closeTimer.current !== null) {
        window.clearTimeout(closeTimer.current);
        closeTimer.current = null;
      }
    };
  }, []);

  const load = useCallback(async () => {
    setErr(null);
    try {
      const d = await admin.userDetail(id);
      setDetail(d);
    } catch (e) {
      setErr(errMsg(e));
    }
  }, [id]);

  useEffect(() => {
    setDetail(null);
    load();
  }, [load]);

  // Close on Escape.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") requestClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [requestClose]);

  // Lock body scroll while the drawer is mounted; move focus into the panel so
  // keyboard users land inside the dialog (and Escape works immediately).
  useEffect(() => {
    document.body.classList.add("admin-scroll-lock");
    panelRef.current?.focus();
    return () => document.body.classList.remove("admin-scroll-lock");
  }, []);

  // After any mutation: refresh the drawer's own detail AND the parent table.
  const afterWrite = useCallback(async () => {
    await Promise.all([load(), onChanged()]);
  }, [load, onChanged]);

  // The email of the account this drawer is acting on. Every success message
  // below carries it: plan change, credit grant, revoke and unsuspend have no
  // confirm dialog at all, so the toast is the FIRST and only place the subject
  // is ever named back to the operator.
  const subject = detail?.user.email || "";

  async function changePlan(plan: string) {
    if (!detail || plan === detail.user.plan) return;
    const from = detail.user.plan;
    setBusy(true);
    try {
      await admin.updateUser(id, { plan });
      // Names both ends of the move, not just the destination: "Plan set to
      // max" looks identical whether the operator upgraded the right person or
      // wiped out someone's paid tier from the wrong drawer.
      toast.success(
        ar
          ? `${subject}: تم تغيير الخطة من ${from} إلى ${plan}`
          : `${subject}: plan changed from ${from} to ${plan}`,
      );
      await afterWrite();
    } catch (e) {
      toast.error(failed(e, ar));
    } finally {
      setBusy(false);
    }
  }

  async function grantCredits() {
    const raw = window.prompt(
      ar
        ? "كم عدد نقاط الرصيد التي تريد منحها؟ (استخدم رقمًا سالبًا للخصم)"
        : "Grant how many credits? (use a negative number to deduct)",
    );
    if (raw === null) return;
    const credits = Number(raw.trim());
    if (!Number.isFinite(credits) || credits === 0) {
      toast.error(ar ? "أدخل رقمًا غير صفري لعدد النقاط." : "Enter a non-zero number of credits.");
      return;
    }
    const note = window.prompt(ar ? "ملاحظة اختيارية (سجل التدقيق):" : "Optional note (audit log):") || undefined;
    setBusy(true);
    try {
      await admin.grantCredits(id, Math.round(credits), note);
      toast.success(
        ar
          ? `${credits > 0 ? "تم منح" : "تم خصم"} ${Math.abs(Math.round(credits))} من نقاط الرصيد لحساب ${subject}`
          : `${credits > 0 ? "Granted" : "Deducted"} ${Math.abs(Math.round(credits))} credits — ${subject}`,
      );
      await afterWrite();
    } catch (e) {
      toast.error(failed(e, ar));
    } finally {
      setBusy(false);
    }
  }

  async function toggleAdmin() {
    if (!detail) return;
    const promote = !detail.user.isAdmin;
    const confirmMsg = ar
      ? promote
        ? `ترقية ${detail.user.email} إلى مسؤول بصلاحيات كاملة؟`
        : `تخفيض ${detail.user.email} إلى مستخدم عادي؟`
      : promote
        ? `Promote ${detail.user.email} to admin with full privileges?`
        : `Demote ${detail.user.email} to a regular user?`;
    if (!window.confirm(confirmMsg)) return;
    setBusy(true);
    try {
      if (promote) await admin.promoteUser(id);
      else await admin.demoteUser(id);
      toast.success(
        ar
          ? promote
            ? `تمت ترقية ${subject} إلى مسؤول`
            : `تم تخفيض ${subject} إلى مستخدم عادي`
          : promote
            ? `${subject} is now an admin`
            : `${subject} is now a regular user`,
      );
      await afterWrite();
    } catch (e) {
      toast.error(failed(e, ar));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(sessionId: string) {
    setBusy(true);
    try {
      await admin.revokeSession(sessionId);
      // No confirm dialog guards this one and the session rows all look alike,
      // so the toast is where "…on whose account?" gets answered.
      toast.success(
        ar ? `تم إلغاء جلسة من جلسات ${subject}` : `Signed out one session for ${subject}`,
      );
      await afterWrite();
    } catch (e) {
      toast.error(failed(e, ar));
    } finally {
      setBusy(false);
    }
  }

  async function deleteUser() {
    if (!detail) return;
    const confirmMsg = ar
      ? `حذف ${detail.user.email}؟ هذا الإجراء نهائي.`
      : `Delete ${detail.user.email}? This is permanent.`;
    if (!window.confirm(confirmMsg)) return;
    setBusy(true);
    try {
      await admin.deleteUser(id);
      // The drawer unmounts on the next line, so this toast becomes the only
      // remaining trace of what just happened — it has to name the account.
      // Held longer than the default because there is no undo to offer here and
      // never will be: the delete cascades the user's rows away and nothing can
      // put them back. Reading the wrong email is the operator's one chance to
      // discover the mistake while it is still fresh enough to explain.
      toast.success(
        ar ? `تم حذف حساب ${subject} نهائيًا` : `Permanently deleted ${subject}`,
        { duration: 10000 },
      );
      requestClose();
      await onChanged();
    } catch (e) {
      toast.error(failed(e, ar));
      setBusy(false);
    }
  }

  // Reversible ban. Suspend logs the user out and blocks new sign-ins until
  // lifted; it deletes NO data (distinct from Delete). Confirm before acting.
  async function suspend() {
    if (!detail) return;
    const msg = ar
      ? `تعليق ${detail.user.email}؟ هيتسجّل خروجه فوراً ويتمنع من الدخول لحد ما تلغى التعليق. مفيش أى بيانات هتتحذف.`
      : `Suspend ${detail.user.email}? They'll be logged out and blocked from signing in until you lift it. No data is deleted.`;
    if (!window.confirm(msg)) return;
    setBusy(true);
    try {
      await admin.suspendUser(id);
      // Suspend is the only destructive action in this drawer that is genuinely
      // reversible — unsuspend restores the account untouched, it deletes no
      // data — so the toast offers the reversal rather than merely announcing
      // itself. Delete deliberately gets no such affordance: offering "Undo" on
      // something that cannot be undone is worse than offering nothing.
      //
      // The drawer stays mounted through a suspend (only delete closes it), so
      // the handler is still live when the operator reaches for Undo.
      toast.success(ar ? `تم تعليق ${subject}` : `${subject} suspended`, {
        action: {
          label: ar ? "تراجع" : "Undo",
          onClick: () => { void unsuspend(); },
        },
      });
      await afterWrite();
    } catch (e) {
      toast.error(failed(e, ar));
    } finally {
      setBusy(false);
    }
  }

  async function unsuspend() {
    if (!detail) return;
    setBusy(true);
    try {
      await admin.unsuspendUser(id);
      toast.success(ar ? `تم رفع التعليق عن ${subject}` : `Suspension lifted for ${subject}`);
      await afterWrite();
    } catch (e) {
      toast.error(failed(e, ar));
    } finally {
      setBusy(false);
    }
  }

  const headerEmail = detail?.user.email ?? (ar ? "مستخدم" : "User");

  const state = closing ? "closing" : undefined;

  return (
    <>
      <div
        className="admin-drawer-backdrop"
        data-state={state}
        onClick={requestClose}
      />
      <aside
        ref={panelRef}
        className="admin-drawer users-drawer"
        data-state={state}
        role="dialog"
        aria-modal="true"
        aria-label={ar ? `تفاصيل المستخدم: ${headerEmail}` : `User detail: ${headerEmail}`}
        tabIndex={-1}
        // The panel itself owns the slide transition; unmount once it finishes
        // playing the closing (translate) transition so close stays smooth.
        onTransitionEnd={(e) => {
          if (closing && e.target === e.currentTarget && e.propertyName === "transform") {
            if (closeTimer.current !== null) {
              window.clearTimeout(closeTimer.current);
              closeTimer.current = null;
            }
            onClose();
          }
        }}
      >
        <div className="admin-drawer-head">
          <div style={{ minWidth: 0 }}>
            <h3 className="ellip" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
              {headerEmail}
            </h3>
            {detail && (
              <div className="sub">
                <PlanPill plan={detail.user.plan} />
                {detail.user.isAdmin && (
                  <span className="admin-pill admin" style={{ marginInlineStart: 6 }}>
                    {ar ? "مسؤول" : "admin"}
                  </span>
                )}
                {isSelf && (
                  <span className="admin-pill admin" style={{ marginInlineStart: 6 }}>
                    {ar ? "أنت" : "you"}
                  </span>
                )}
                {detail.user.suspended && (
                  <span className="admin-pill failed" style={{ marginInlineStart: 6 }}>
                    {ar ? "معلّق" : "suspended"}
                  </span>
                )}
              </div>
            )}
          </div>
          <button className="admin-drawer-close" onClick={requestClose} aria-label={ar ? "إغلاق" : "Close"}>
            ✕
          </button>
        </div>

        <div className="admin-drawer-body">
          {err ? (
            <div className="admin-blocked">{err}</div>
          ) : !detail ? (
            <DrawerSkeleton />
          ) : (
            <DrawerContent
              detail={detail}
              busy={busy}
              isSelf={isSelf}
              onChangePlan={changePlan}
              onGrant={grantCredits}
              onToggleAdmin={toggleAdmin}
              onRevoke={revoke}
            />
          )}
        </div>

        <div className="admin-drawer-foot">
          {detail && !isSelf &&
            (detail.user.suspended ? (
              <button className="admin-btn" disabled={busy} onClick={unsuspend}>
                {ar ? "رفع التعليق" : "Unsuspend"}
              </button>
            ) : (
              <button className="admin-btn" disabled={busy} onClick={suspend}>
                {ar ? "تعليق" : "Suspend"}
              </button>
            ))}
          {detail && !isSelf && (
            <button className="admin-btn danger" disabled={busy} onClick={deleteUser}>
              {ar ? "حذف المستخدم" : "Delete user"}
            </button>
          )}
          <button className="admin-btn" onClick={requestClose}>
            {ar ? "إغلاق" : "Close"}
          </button>
        </div>
      </aside>
    </>
  );
}

function DrawerContent({
  detail,
  busy,
  isSelf,
  onChangePlan,
  onGrant,
  onToggleAdmin,
  onRevoke,
}: {
  detail: AdminUserDetail;
  busy: boolean;
  isSelf: boolean;
  onChangePlan: (plan: string) => void;
  onGrant: () => void;
  onToggleAdmin: () => void;
  onRevoke: (sessionId: string) => void;
}) {
  const ar = useUI().locale === "ar";
  const { user, usage, content, sessions, payments, recentActivity } = detail;

  const opBars = usage.byOperation
    .slice()
    .sort((a, b) => b.credits - a.credits)
    .slice(0, 8)
    .map((o) => ({ label: o.operation, value: o.credits }));

  const contentEntries: { label: string; value: number }[] = [
    { label: ar ? "المحادثات" : "Chats", value: content.chats },
    { label: ar ? "الصور" : "Images", value: content.images },
    { label: ar ? "الفيديوهات" : "Videos", value: content.videos },
    { label: ar ? "العروض التقديمية" : "Decks", value: content.presentations },
    { label: ar ? "المشاريع" : "Projects", value: content.projects },
    { label: ar ? "تشغيلات الوكيل" : "Agent runs", value: content.agentRuns },
  ];

  return (
    <>
      {/* Actions */}
      <div className="admin-card">
        <div className="admin-card-head">
          <span className="admin-card-title">{ar ? "إجراءات" : "Actions"}</span>
        </div>
        <div className="admin-toolbar users-actions">
          <label style={S.fieldInline}>
            <span style={S.fieldLabel}>{ar ? "الخطة" : "Plan"}</span>
            <select
              className="admin-select"
              value={user.plan}
              disabled={busy}
              onChange={(e) => onChangePlan(e.target.value)}
              aria-label={ar ? "تغيير الخطة" : "Change plan"}
            >
              {PLANS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
          <button className="admin-btn" disabled={busy} onClick={onGrant}>
            {ar ? "منح رصيد" : "Grant credits"}
          </button>
          <button
            className="admin-btn"
            disabled={busy || isSelf}
            onClick={onToggleAdmin}
            title={isSelf ? (ar ? "لا يمكنك تغيير صلاحيتك الإدارية الخاصة" : "You can't change your own admin status") : undefined}
          >
            {user.isAdmin ? (ar ? "تخفيض" : "Demote") : (ar ? "ترقية" : "Promote")}
          </button>
        </div>
      </div>

      {/* Profile */}
      <div className="admin-card">
        <div className="admin-card-head">
          <span className="admin-card-title">{ar ? "الملف الشخصي" : "Profile"}</span>
        </div>
        <dl className="admin-dl">
          <dt>{ar ? "الاسم" : "Name"}</dt>
          <dd>{user.displayName || "—"}</dd>
          <dt>{ar ? "الخطة" : "Plan"}</dt>
          <dd>
            <PlanPill plan={user.plan} />
          </dd>
          <dt>{ar ? "البريد الإلكتروني" : "Email"}</dt>
          <dd>
            <span className={`admin-pill ${user.emailVerified ? "ok" : "pending"}`}>
              {ar ? (user.emailVerified ? "موثّق" : "غير موثّق") : (user.emailVerified ? "verified" : "unverified")}
            </span>
          </dd>
          <dt>{ar ? "المصادقة الثنائية" : "MFA"}</dt>
          <dd>
            <span className={`admin-pill ${user.mfaEnabled ? "ok" : "refunded"}`}>
              {ar ? (user.mfaEnabled ? "مفعّلة" : "معطّلة") : (user.mfaEnabled ? "enabled" : "off")}
            </span>
          </dd>
          <dt>{ar ? "تاريخ الإنشاء" : "Created"}</dt>
          <dd>{fmtDate(user.createdAt)}</dd>
          <dt>{ar ? "آخر نشاط" : "Last active"}</dt>
          <dd>{fmtDateTime(user.lastActiveAt)}</dd>
          <dt>{ar ? "المعرّف" : "ID"}</dt>
          <dd className="admin-table-mono">{user.id}</dd>
        </dl>
      </div>

      {/* Usage */}
      <div className="admin-card">
        <div className="admin-card-head">
          <span className="admin-card-title">
            {ar ? "الاستخدام" : "Usage"}
            <span className="admin-card-sub">
              {ar
                ? `${usage.creditsThisMonth.toLocaleString()} هذا الشهر · ${usage.total.toLocaleString()} إجمالاً`
                : `${usage.creditsThisMonth.toLocaleString()} this month · ${usage.total.toLocaleString()} total`}
            </span>
          </span>
        </div>
        {opBars.length ? (
          <BarChart data={opBars} horizontal height={Math.max(76, opBars.length * 38 + 12)} accent="var(--purple)" />
        ) : (
          <div className="admin-empty compact">
            <span>{ar ? "لا يوجد استخدام مسجَّل." : "No usage recorded."}</span>
          </div>
        )}
      </div>

      {/* Content counts */}
      <div className="admin-card">
        <div className="admin-card-head">
          <span className="admin-card-title">{ar ? "المحتوى" : "Content"}</span>
        </div>
        <div style={S.statGrid}>
          {contentEntries.map((c) => (
            <div key={c.label} style={S.statCell}>
              <span style={S.statNum}>{c.value.toLocaleString()}</span>
              <span style={S.statCap}>{c.label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Sessions */}
      <div className="admin-card">
        <div className="admin-card-head">
          <span className="admin-card-title">
            {ar ? "الجلسات النشطة" : "Active sessions"}
            <span className="admin-card-sub">{sessions.length}</span>
          </span>
        </div>
        {sessions.length ? (
          <div className="admin-table-wrap" style={{ border: 0 }}>
            <table className="admin-table">
              <thead>
                <tr>
                  <th>{ar ? "الـ IP" : "IP"}</th>
                  <th>{ar ? "الوكيل" : "Agent"}</th>
                  <th>{ar ? "تنتهي في" : "Expires"}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td className="admin-table-mono" data-label="IP">
                      {s.ip || "—"}
                    </td>
                    <td data-label="Agent">
                      <span className="ellip" title={s.userAgent}>
                        {s.userAgent || "—"}
                      </span>
                    </td>
                    <td className="admin-table-mono" data-label="Expires">
                      {fmtDate(s.expiresAt)}
                    </td>
                    <td data-label="">
                      <button
                        className="admin-btn danger sm"
                        disabled={busy}
                        onClick={() => onRevoke(s.id)}
                      >
                        {ar ? "إلغاء" : "Revoke"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="admin-empty compact">
            <span>{ar ? "لا توجد جلسات نشطة." : "No active sessions."}</span>
          </div>
        )}
      </div>

      {/* Payments */}
      <div className="admin-card">
        <div className="admin-card-head">
          <span className="admin-card-title">
            {ar ? "المدفوعات الأخيرة" : "Recent payments"}
            <span className="admin-card-sub">{payments.length}</span>
          </span>
        </div>
        {payments.length ? (
          <div className="admin-table-wrap" style={{ border: 0 }}>
            <table className="admin-table">
              <thead>
                <tr>
                  <th>{ar ? "التاريخ" : "When"}</th>
                  <th>{ar ? "الخطة" : "Plan"}</th>
                  <th className="num">{ar ? "المبلغ" : "Amount"}</th>
                  <th>{ar ? "الحالة" : "Status"}</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td className="admin-table-mono" data-label="When">
                      {fmtDate(p.createdAt)}
                    </td>
                    <td data-label="Plan">{p.planId || "—"}</td>
                    <td className="admin-table-mono num" data-label="Amount">
                      {fmtMoney(p.amountMinor, p.currency)}
                    </td>
                    <td data-label="Status">
                      <span className={`admin-pill ${p.status}`}>{p.status}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="admin-empty compact">
            <span>{ar ? "لا توجد مدفوعات." : "No payments."}</span>
          </div>
        )}
      </div>

      {/* Recent activity (audit) */}
      <div className="admin-card">
        <div className="admin-card-head">
          <span className="admin-card-title">
            {ar ? "النشاط الأخير" : "Recent activity"}
            <span className="admin-card-sub">{recentActivity.length}</span>
          </span>
        </div>
        {recentActivity.length ? (
          <ul style={S.activity}>
            {recentActivity.map((a, i) => (
              <li
                key={i}
                style={{
                  ...S.activityRow,
                  ...(i === recentActivity.length - 1 ? { borderBottom: 0, paddingBottom: 0 } : null),
                }}
              >
                <span style={S.activityAction}>{a.action}</span>
                <span style={S.activityMeta} className="admin-table-mono">
                  {fmtDateTime(a.createdAt)}
                  {a.ip ? ` · ${a.ip}` : ""}
                </span>
                {a.details != null && (
                  <span style={S.activityDetails} className="admin-table-mono">
                    {typeof a.details === "string" ? a.details : JSON.stringify(a.details)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <div className="admin-empty compact">
            <span>{ar ? "لا يوجد نشاط حديث." : "No recent activity."}</span>
          </div>
        )}
      </div>
    </>
  );
}

function DrawerSkeleton() {
  return (
    <>
      <div className="admin-skel card" style={{ height: 120 }} />
      <div className="admin-skel card" style={{ height: 200 }} />
      <div className="admin-skel card" style={{ height: 160 }} />
    </>
  );
}
