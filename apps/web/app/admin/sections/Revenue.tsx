"use client";

/**
 * Admin · Revenue
 * ------------------------------------------------------------------------
 * Tight, balanced revenue dashboard:
 *   KPI row → a balanced chart row (compact revenue trend + status mix,
 *   equal-height, never a lonely void) → a sortable payments table with a
 *   compact, elegant empty state.
 *
 * Charts size to the shared --admin-chart-h token (compact, content-sized) so
 * a sparse/zero series can never balloon a card into empty space. Loading uses
 * shimmer skeletons matched to the real footprint; the Refresh button shows a
 * spinning, disabled busy state. Status writes are optimistic + confirmed via
 * sonner toast. RTL-safe (logical props, locale-aware labels).
 */

import type { CSSProperties, ReactNode } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { admin, type AdminOverview, type AdminPayment } from "../../lib/api";
import { useUI } from "../../lib/ui-context";
import { AreaChart, BarChart, KpiCard } from "../charts";
import { ReceiptIcon } from "../icons";

type AdminMe = { id: string; email: string; isAdmin: boolean } | null;

const STATUSES: AdminPayment["status"][] = ["pending", "paid", "failed", "refunded"];

/* A labelled group: a mono eyebrow over its content, tied together with a tight
   12px gap so each band reads as one intentional block. The parent
   .admin-section owns the larger 24px rhythm between groups. Mirrors the
   convention used across the other admin sections (Overview, Users, …). */
const GROUP: CSSProperties = { display: "flex", flexDirection: "column", gap: 12 };
/* Reset the stock eyebrow margin — the group's gap owns the spacing now. */
const EYEBROW: CSSProperties = { marginBottom: 0 };

type SortKey = "createdAt" | "userEmail" | "provider" | "planId" | "amountMinor" | "status";
type SortDir = "asc" | "desc";

// USD-ish minor-units → "$1,234.56 USD". Falls back gracefully for non-USD.
function money(amountMinor: number, currency: string): string {
  const major = (amountMinor || 0) / 100;
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: (currency || "USD").toUpperCase(),
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(major);
  } catch {
    // Unknown/empty currency code → plain amount + raw code suffix.
    return `${major.toFixed(2)} ${currency || ""}`.trim();
  }
}

// "2026-06-22" → "Jun 22" for compact chart axis labels.
function shortDay(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
}

export default function RevenueSection({ me }: { me: AdminMe }) {
  const { locale } = useUI();
  const ar = locale === "ar";

  // ── overview (KPIs + revenue trend) ──
  const [ov, setOv] = useState<AdminOverview | null>(null);
  const [ovErr, setOvErr] = useState<string | null>(null);
  const [ovLoading, setOvLoading] = useState(true);

  const loadOverview = useCallback(async () => {
    setOvLoading(true);
    try {
      const data = await admin.overview();
      setOv(data);
      setOvErr(null);
    } catch (e: any) {
      setOvErr(e?.error || e?.message || String(e));
    } finally {
      setOvLoading(false);
    }
  }, []);

  // ── payments table ──
  const [status, setStatus] = useState("");
  const [rows, setRows] = useState<AdminPayment[]>([]);
  const [payErr, setPayErr] = useState<string | null>(null);
  const [payLoading, setPayLoading] = useState(true);
  const [sortKey, setSortKey] = useState<SortKey>("createdAt");
  const [sortDir, setSortDir] = useState<SortDir>("desc");

  const loadPayments = useCallback(async () => {
    setPayLoading(true);
    try {
      const r = await admin.payments(status);
      setRows(r.payments);
      setPayErr(null);
    } catch (e: any) {
      setPayErr(e?.error || e?.message || String(e));
    } finally {
      setPayLoading(false);
    }
  }, [status]);

  useEffect(() => { loadOverview(); }, [loadOverview]);
  useEffect(() => { loadPayments(); }, [loadPayments]);

  function toggleSort(k: SortKey) {
    if (k === sortKey) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(k);
      // Newest-first / largest-first defaults read better for time + money.
      setSortDir(k === "createdAt" || k === "amountMinor" ? "desc" : "asc");
    }
  }

  const sortedRows = useMemo(() => {
    const dir = sortDir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => {
      let av: string | number;
      let bv: string | number;
      switch (sortKey) {
        case "amountMinor":
          av = a.amountMinor || 0;
          bv = b.amountMinor || 0;
          break;
        case "userEmail":
          av = (a.userEmail || "").toLowerCase();
          bv = (b.userEmail || "").toLowerCase();
          break;
        case "provider":
          av = (a.provider || "").toLowerCase();
          bv = (b.provider || "").toLowerCase();
          break;
        case "planId":
          av = (a.planId || "").toLowerCase();
          bv = (b.planId || "").toLowerCase();
          break;
        case "status":
          av = a.status || "";
          bv = b.status || "";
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
  }, [rows, sortKey, sortDir]);

  async function updateStatus(id: string, s: AdminPayment["status"]) {
    const prev = rows;
    const target = prev.find((p) => p.id === id);
    // Money/billing-sensitive mutation: confirm before applying so a stray
    // keypress or scroll on the focused <select> can't silently flip a real
    // payment record (esp. irreversible ->refunded / ->paid transitions).
    if (target && target.status !== s) {
      const who = target.userEmail || "—";
      const amt = money(target.amountMinor, target.currency);
      const msg = ar
        ? `تأكيد تغيير حالة دفعة ${who} (${amt}) من "${target.status}" إلى "${s}"؟`
        : `Change payment status for ${who} (${amt}) from "${target.status}" to "${s}"?`;
      if (!window.confirm(msg)) return;
    }
    // Optimistic local update so the pill flips immediately; re-sync on failure.
    setRows((cur) => cur.map((p) => (p.id === id ? { ...p, status: s } : p)));
    try {
      // updatePayment routes through handle(), which throws a typed ApiError on
      // any non-2xx response — no manual error-envelope check needed.
      await admin.updatePayment(id, s);
      // Refresh overview totals (paid/pending counts + revenue trend) since a
      // status flip changes the revenue rollups.
      loadOverview();
      // Name the payment, not just the fact that something moved. The row's
      // pill has already flipped optimistically, so "Payment status updated"
      // told the operator nothing the table had not already shown — and on a
      // long page the flipped row may be nowhere near the toast. Whose payment
      // and how much is the part only this message can carry, and this is a
      // money record: ->refunded and ->paid are the transitions you cannot
      // quietly walk back.
      toast.success(
        target
          ? ar
            ? `دفعة ${target.userEmail || "—"} (${money(target.amountMinor, target.currency)}): الحالة الآن "${s}"`
            : `${target.userEmail || "—"} · ${money(target.amountMinor, target.currency)} → "${s}"`
          : ar
            ? `تم ضبط حالة الدفعة على "${s}"`
            : `Payment status set to "${s}"`,
      );
    } catch (e: any) {
      setRows(prev);
      toast.error(
        e?.error ||
          e?.message ||
          (ar ? "تعذّر تحديث الدفعة" : "Failed to update payment"),
      );
    }
  }

  const rev = ov?.revenue;
  const trend = (ov?.revenueTrend ?? []).map((p) => ({ label: shortDay(p.date), value: p.amountMinor / 100 }));
  const currency = rev?.currency || "USD";
  const trendTotalMinor = (ov?.revenueTrend ?? []).reduce((a, p) => a + (p.amountMinor || 0), 0);

  // Header sort props: pointer affordance + the active-sort caret/aria-sort the
  // admin.css `.sortable` rules style. Numeric column right-aligns its label.
  const th = (k: SortKey, label: string, align?: "end") => (
    <th
      className="sortable"
      aria-sort={sortKey === k ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
      onClick={() => toggleSort(k)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleSort(k); }
      }}
      tabIndex={0}
      role="button"
      style={align === "end" ? { textAlign: "end" } : undefined}
    >
      {label}
    </th>
  );

  return (
    <section className="admin-section">
      <RevenueStyles />
      {/* ── KPIs ── */}
      {ovErr ? (
        <div className="admin-blocked">{ovErr}</div>
      ) : ovLoading && !ov ? (
        <div className="admin-kpis">
          {Array.from({ length: 5 }).map((_, i) => <div key={i} className="admin-skel kpi" />)}
        </div>
      ) : rev ? (
        <div className="admin-kpis">
          <KpiCard
            label={ar ? "إجمالي المدفوع" : "Total paid"}
            value={money(rev.totalPaidMinor, currency)}
            sub={`${rev.paidCount.toLocaleString()} ${ar ? "دفعة" : "payments"}`}
            accent="var(--green)"
          />
          <KpiCard
            label={ar ? "على خطط مدفوعة" : "On paid plans"}
            value={rev.usersOnPaidPlans}
            sub={ar ? "مستخدم مشترك" : "paying users"}
            accent="var(--cyan)"
          />
          <KpiCard
            label={ar ? "قيد الانتظار" : "Pending"}
            value={rev.pendingCount}
            sub={ar ? "بانتظار التسوية" : "awaiting settlement"}
            accent="var(--yellow)"
          />
          <KpiCard
            label={ar ? "فاشلة" : "Failed"}
            value={rev.failedCount}
            sub={ar ? "تحتاج مراجعة" : "need review"}
            accent="var(--error)"
          />
          <KpiCard
            label={ar ? "مُسترَدّة" : "Refunded"}
            value={rev.refundedCount}
            sub={ar ? "مبالغ مُعادة" : "amounts returned"}
            accent="var(--purple)"
          />
        </div>
      ) : null}

      {/* ── Balanced chart row: revenue trend + status mix, equal-height ──
          A labelled group (eyebrow → grid). Two compact charts share the row so
          neither reads as a lonely void. */}
      {!ovErr && (
        <section style={GROUP}>
          <div className="admin-card-eyebrow" style={EYEBROW}>{ar ? "الاتجاهات" : "Trends"}</div>
          <div className="admin-grid-2">
            <div className="admin-chart-card">
              <div className="admin-card-head">
                <div className="admin-card-title">
                  {ar ? "الإيرادات" : "Revenue"}
                  <span className="admin-card-sub">{ar ? "آخر 30 يومًا" : "last 30 days"}</span>
                </div>
                {!ovLoading && (
                  <span className="admin-card-action">{money(trendTotalMinor, currency)}</span>
                )}
              </div>
              {ovLoading && !ov ? (
                <div className="admin-skel chart" />
              ) : (
                <AreaChart data={trend} accent="var(--green)" />
              )}
            </div>

            <div className="admin-chart-card">
              <div className="admin-card-head">
                <div className="admin-card-title">
                  {ar ? "المدفوعات حسب الحالة" : "Payments by status"}
                  <span className="admin-card-sub">{ar ? "كل الأوقات" : "all time"}</span>
                </div>
                {!ovLoading && rev && (
                  <span className="admin-card-action">
                    {(rev.paidCount + rev.pendingCount + rev.failedCount + rev.refundedCount).toLocaleString()} {ar ? "إجمالي" : "total"}
                  </span>
                )}
              </div>
              {ovLoading && !ov ? (
                <div className="admin-skel chart" />
              ) : rev ? (
                <BarChart
                  data={[
                    { label: ar ? "مدفوع" : "paid", value: rev.paidCount },
                    { label: ar ? "انتظار" : "pending", value: rev.pendingCount },
                    { label: ar ? "فاشل" : "failed", value: rev.failedCount },
                    { label: ar ? "مُسترد" : "refunded", value: rev.refundedCount },
                  ]}
                  accent="var(--cyan)"
                  horizontal
                />
              ) : null}
            </div>
          </div>
        </section>
      )}

      {/* ── payments table ── */}
      <section style={GROUP}>
        <div className="admin-card-eyebrow" style={EYEBROW}>{ar ? "المدفوعات" : "Payments"}</div>
        <div className="admin-toolbar">
          <select
            className="admin-select"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            aria-label={ar ? "تصفية حسب الحالة" : "Filter by status"}
          >
            <option value="">{ar ? "كل الحالات" : "All statuses"}</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <span className="admin-spacer" />
          <span className="admin-card-action">
            {rows.length.toLocaleString()} {ar ? "دفعة" : rows.length === 1 ? "payment" : "payments"}
          </span>
        </div>

        {payErr ? (
          <div className="admin-blocked">{payErr}</div>
        ) : payLoading && rows.length === 0 ? (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><PaymentsHead ar={ar} th={th} /></thead>
              <tbody>
                {Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i}><td colSpan={7}><div className="admin-skel line" style={{ height: 18 }} /></td></tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : rows.length === 0 ? (
          <div className="admin-card">
            <div className="admin-empty compact">
              <ReceiptIcon />
              <strong>{ar ? "لا توجد مدفوعات" : "No payments"}</strong>
              <span>
                {status
                  ? (ar ? `لا توجد مدفوعات بحالة "${status}".` : `No payments with status "${status}".`)
                  : (ar ? "لم تُسجَّل أي مدفوعات بعد." : "No payments have been recorded yet.")}
              </span>
            </div>
          </div>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><PaymentsHead ar={ar} th={th} /></thead>
              <tbody>
                {sortedRows.map((p) => (
                  <tr key={p.id}>
                    <td className="mono" data-label={ar ? "التاريخ" : "When"}>
                      {p.createdAt?.slice(0, 16).replace("T", " ") || "—"}
                    </td>
                    <td data-label={ar ? "المستخدم" : "User"}>
                      <span className="ellip" title={p.userEmail}>{p.userEmail || <span className="mono">—</span>}</span>
                    </td>
                    <td data-label={ar ? "المزوّد" : "Provider"}>{p.provider || <span className="mono">—</span>}</td>
                    <td data-label={ar ? "الخطة" : "Plan"}>
                      {p.planId ? <span className={`admin-pill ${p.planId}`}>{p.planId}</span> : <span className="mono">—</span>}
                    </td>
                    <td className="num" data-label={ar ? "المبلغ" : "Amount"}>{money(p.amountMinor, p.currency)}</td>
                    <td data-label={ar ? "الحالة" : "Status"}>
                      <div className="revenue-status-cell" style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                        <select
                          className="admin-select revenue-status-select"
                          value={p.status}
                          onChange={(e) => updateStatus(p.id, e.target.value as AdminPayment["status"])}
                          aria-label={ar ? "تغيير الحالة" : "Change status"}
                        >
                          {STATUSES.map((s) => (
                            <option key={s} value={s}>{s}</option>
                          ))}
                        </select>
                        <span className={`admin-pill ${p.status} revenue-status-pill`}>{p.status}</span>
                      </div>
                    </td>
                    <td className="mono" data-label={ar ? "المعرّف الخارجي" : "External ID"}>
                      <span className="ellip" title={p.externalId}>{p.externalId || "—"}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* me is part of the section contract; surfaced subtly for audit context. */}
      {me?.email && (
        <p className="admin-card-action" style={{ textAlign: "end" }}>
          {ar ? "تُعرض كـ" : "Viewing as"} {me.email}
        </p>
      )}
    </section>
  );
}

/* ── scoped mobile styles ──────────────────────────────────────────────────────
   Local-only polish that builds on the shared admin design system without
   touching admin.css. Mirrors the Users.tsx convention. Additive and gated
   behind a ≤560px breakpoint so the desktop layout is untouched. Scoped to this
   section's own class hooks so it can't leak into other admin sections. */
function RevenueStyles() {
  return (
    <style
      // eslint-disable-next-line react/no-danger
      dangerouslySetInnerHTML={{
        __html: `
/* Mobile: the stacked Status cell crowds the redundant editable select next to a
   read-only pill on narrow rows. Give the select the full row width with a 44px
   touch target and hide the duplicate pill — the select already shows the value. */
@media (max-width: 560px) {
  .revenue-status-cell {
    display: flex;
    width: 100%;
  }
  .revenue-status-select {
    width: 100%;
    min-width: 0;
    min-height: 44px;
  }
  .revenue-status-pill { display: none; }
}
`,
      }}
    />
  );
}

function PaymentsHead({
  ar,
  th,
}: {
  ar: boolean;
  th: (k: SortKey, label: string, align?: "end") => ReactNode;
}) {
  return (
    <tr>
      {th("createdAt", ar ? "التاريخ" : "When")}
      {th("userEmail", ar ? "المستخدم" : "User")}
      {th("provider", ar ? "المزوّد" : "Provider")}
      {th("planId", ar ? "الخطة" : "Plan")}
      {th("amountMinor", ar ? "المبلغ" : "Amount", "end")}
      {th("status", ar ? "الحالة" : "Status")}
      <th>{ar ? "المعرّف الخارجي" : "External ID"}</th>
    </tr>
  );
}
