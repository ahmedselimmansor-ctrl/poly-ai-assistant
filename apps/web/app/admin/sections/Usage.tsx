"use client";

/**
 * Admin · Usage
 *
 * Credit-consumption analytics over a 7 / 30 / 90-day window, laid out in
 * eyebrow-labelled bands (per the admin spacing/typography system):
 *   • KPI row — total-credits, total-ops, avg/day, avg/op
 *   • TREND — a compact credits-over-time AreaChart (zero-filled per day)
 *   • BREAKDOWN — balanced row: by-operation Donut + top-models filled BarChart
 *   • TOP USERS — a sortable table (rank + email + credits)
 *
 * Fetches its own data from admin.usage(days); owns loading / error / empty
 * states. Tasteful UX: shimmer skeletons (no blank flash / layout jump), a
 * spinning Refresh affordance, compact centered empty states, and a sortable
 * table with sticky header + aria-sort indicators. RTL-safe via logical CSS
 * props and the shared admin-* aurora-glass design system.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { admin, type AdminUsageReport, type AdminUser } from "../../lib/api";
import { useUI } from "../../lib/ui-context";
import { AreaChart, BarChart, Donut, KpiCard } from "../charts";
import { BarsIcon, PieIcon, RefreshIcon, UsersIcon } from "../icons";

const DAY_OPTIONS = [7, 30, 90] as const;
type Days = (typeof DAY_OPTIONS)[number];

/** Format an ISO date (YYYY-MM-DD) into a compact "Jun 5" axis label. */
function dayLabel(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
}

type SortKey = "rank" | "email" | "credits";
type SortDir = "asc" | "desc";

export default function UsageSection({ me }: { me: AdminUser | null }) {
  const ar = useUI().locale === "ar";
  void me; // section receives `me` by convention; not needed for this view
  const [days, setDays] = useState<Days>(30);
  const [report, setReport] = useState<AdminUsageReport | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // Track whether a fetch is a user-triggered refresh (vs first/window load) so
  // the Refresh button can show its spinning busy state.
  const [refreshing, setRefreshing] = useState(false);
  // Whether the NEXT settled fetch owes the user a toast, held in a ref rather
  // than read off `refreshing` state. Two reasons, both real:
  //   - the ref is consumed (set back to false) at the moment it fires, so the
  //     effect body cannot announce the same click twice — which is exactly
  //     what StrictMode's double-invoke, or a `days` change landing while a
  //     refresh is still in flight, would otherwise produce;
  //   - it is set inside the click handler, so the notification is owned by the
  //     user's action rather than by a re-runnable effect.
  const announceRefresh = useRef(false);
  const [nonce, setNonce] = useState(0);

  // Top-users sort state — defaults to the most meaningful order (credits desc).
  const [sortKey, setSortKey] = useState<SortKey>("credits");
  const [sortDir, setSortDir] = useState<SortDir>("desc");

  useEffect(() => {
    let live = true;
    setLoading(true);
    setErr(null);
    admin
      .usage(days)
      .then((r) => {
        if (!live) return;
        setReport(r);
        // Earns its place: a refresh that returns identical numbers changes
        // nothing on screen, so without this the operator cannot tell a
        // successful re-read from a button that did nothing.
        if (announceRefresh.current) {
          announceRefresh.current = false;
          toast.success(ar ? "تم تحديث الاستخدام" : "Usage refreshed");
        }
      })
      .catch((e: unknown) => {
        if (!live) return;
        // `.error` is the backend's own message (ApiError). Anything that gets
        // here WITHOUT one is a transport failure, whose `.message` is the
        // browser's "Failed to fetch" — untranslated, and it reads like the
        // server refused us when in truth the request never left. Log the raw
        // object and show a sentence instead.
        const server = (e as { error?: unknown })?.error;
        if (typeof server !== "string" || !server) console.error("admin/usage: load failed", e);
        const msg = typeof server === "string" && server
          ? server
          : ar
            ? "تعذّر تحميل بيانات الاستخدام. تحقق من اتصالك وأعد المحاولة."
            : "Couldn't load usage. Check your connection and retry.";
        setErr(msg);
        // Only when the user asked: on a passive load the error card below is
        // already on screen and a toast on top of it is the same news twice.
        if (announceRefresh.current) {
          announceRefresh.current = false;
          toast.error(msg);
        }
      })
      .finally(() => {
        if (!live) return;
        setLoading(false);
        setRefreshing(false);
      });
    return () => { live = false; };
    // `nonce` re-runs the effect for an explicit refresh; `refreshing` is read
    // inside but intentionally not a trigger (it would double-fire).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days, nonce]);

  function refresh() {
    if (loading) return;
    // Armed here, in the click handler, and disarmed by whichever settled fetch
    // consumes it — so exactly one notification per press, no matter how many
    // times the effect below re-runs.
    announceRefresh.current = true;
    setRefreshing(true);
    setNonce((n) => n + 1);
  }

  function toggleSort(k: SortKey) {
    if (k === sortKey) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(k);
      // Sensible default direction per column: text ascending, numbers descending.
      setSortDir(k === "email" ? "asc" : "desc");
    }
  }

  const trendData = (report?.trend ?? []).map((p) => ({ label: dayLabel(p.date), value: p.credits }));
  const opData = (report?.byOperation ?? [])
    .filter((o) => o.operation && o.operation !== "—" && o.credits > 0)
    .map((o) => ({ label: o.operation, value: o.credits }));
  const modelData = (report?.byModel ?? [])
    .filter((m) => m.model && m.model.trim() !== "" && m.model !== "—" && m.credits > 0)
    .slice(0, 12)
    .map((m) => ({ label: m.model, value: m.credits }));

  // Sorted view of the top-users table (rank tracks the canonical credits-desc
  // order so the "#" column stays meaningful even when re-sorted by email).
  const baseUsers = useMemo(
    () => [...(report?.topUsers ?? [])].sort((a, b) => b.credits - a.credits),
    [report],
  );
  const rankOf = useMemo(() => {
    const m = new Map<string, number>();
    baseUsers.forEach((u, i) => m.set(u.userId, i + 1));
    return m;
  }, [baseUsers]);
  const sortedUsers = useMemo(() => {
    const dir = sortDir === "asc" ? 1 : -1;
    const arr = [...baseUsers];
    arr.sort((a, b) => {
      let av: string | number;
      let bv: string | number;
      switch (sortKey) {
        case "email":
          av = (a.email || "").toLowerCase();
          bv = (b.email || "").toLowerCase();
          break;
        case "rank":
          av = rankOf.get(a.userId) ?? 0;
          bv = rankOf.get(b.userId) ?? 0;
          break;
        case "credits":
        default:
          av = a.credits;
          bv = b.credits;
          break;
      }
      if (av < bv) return -1 * dir;
      if (av > bv) return 1 * dir;
      return 0;
    });
    return arr;
  }, [baseUsers, sortKey, sortDir, rankOf]);

  // aria-sort value for the active column (drives the CSS caret indicator).
  const ariaSort = (k: SortKey): "ascending" | "descending" | "none" =>
    sortKey === k ? (sortDir === "asc" ? "ascending" : "descending") : "none";

  return (
    <section className="admin-section">
      <div className="admin-section-head">
        <div>
          <h2>{ar ? "الاستخدام" : "Usage"}</h2>
          <p>{ar ? `استهلاك الأرصدة خلال آخر ${days} يوم.` : `Credit consumption across the last ${days} days.`}</p>
        </div>
        <div className="admin-toolbar" role="group" aria-label={ar ? "أدوات الاستخدام" : "Usage controls"}>
          <div className="admin-toolbar" role="group" aria-label={ar ? "النافذة الزمنية" : "Time window"}>
            {DAY_OPTIONS.map((d) => (
              <button
                key={d}
                type="button"
                className={`admin-btn sm ${d === days ? "primary" : "ghost"}`}
                aria-pressed={d === days}
                disabled={loading}
                onClick={() => setDays(d)}
              >
                {d}d
              </button>
            ))}
          </div>
          <button
            type="button"
            className="admin-btn sm"
            data-busy={refreshing}
            disabled={loading}
            onClick={refresh}
          >
            <RefreshIcon />
            {ar ? "تحديث" : "Refresh"}
          </button>
        </div>
      </div>

      {err ? (
        <div className="admin-blocked">{err}</div>
      ) : loading && !report ? (
        <UsageSkeleton />
      ) : report ? (
        <>
          {/* KPIs */}
          <div className="admin-kpis">
            <KpiCard
              label={ar ? "إجمالي الأرصدة" : "Total credits"}
              value={report.totalCredits}
              sub={ar ? `خلال ${days} يوم` : `over ${days} days`}
              accent="var(--cyan)"
            />
            <KpiCard
              label={ar ? "إجمالي العمليات" : "Total operations"}
              value={report.totalOps}
              sub={ar ? `خلال ${days} يوم` : `over ${days} days`}
              accent="var(--purple)"
            />
            <KpiCard
              label={ar ? "متوسط الأرصدة / يوم" : "Avg credits / day"}
              value={Math.round(report.totalCredits / Math.max(days, 1)).toLocaleString()}
              sub={ar ? "المتوسط ضمن النافذة" : "windowed mean"}
              accent="var(--green)"
            />
            <KpiCard
              label={ar ? "متوسط الأرصدة / عملية" : "Avg credits / op"}
              value={report.totalOps ? (report.totalCredits / report.totalOps).toFixed(1) : "0"}
              sub={ar ? "التكلفة لكل عملية" : "cost per operation"}
              accent="#fbbf24"
            />
          </div>

          {/* ── Trend ────────────────────────────────────────────────────────
              The primary visual: a compact credits-over-time area chart that
              fills its card (capped to --admin-chart-h, never a void). The
              .admin-eyebrow kicker owns its 12px gap to the card. */}
          <section>
            <div className="admin-eyebrow">{ar ? "الاتجاه" : "Trend"}</div>
            <div className="admin-chart-card">
              <div className="admin-card-head">
                <div className="admin-card-title">
                  {ar ? "الأرصدة عبر الزمن" : "Credits over time"}
                  <span className="admin-card-sub">{ar ? "يومي، معبّأ بالأصفار" : "daily, zero-filled"}</span>
                </div>
                <span className="admin-card-action">{days}d</span>
              </div>
              <AreaChart data={trendData} accent="var(--cyan)" />
            </div>
          </section>

          {/* ── Breakdown ─────────────────────────────────────────────────────
              A balanced, equal-height row: where credits go by operation (donut
              + legend) beside the top models (proper filled gradient bars). */}
          <section>
            <div className="admin-eyebrow">{ar ? "التفصيل" : "Breakdown"}</div>
            <div className="admin-grid-2">
              <div className="admin-chart-card">
                <div className="admin-card-head">
                  <div className="admin-card-title">
                    {ar ? "الأرصدة حسب العملية" : "Credits by operation"}
                    <span className="admin-card-sub">{ar ? `${opData.length} نوع` : `${opData.length} type${opData.length === 1 ? "" : "s"}`}</span>
                  </div>
                </div>
                {opData.length ? (
                  <Donut data={opData} size={156} centerLabel={ar ? "رصيد" : "credits"} />
                ) : (
                  <div className="admin-empty compact">
                    <PieIcon />
                    <strong>{ar ? "لا توجد عمليات" : "No operations"}</strong>
                    <span>{ar ? "لم تُستهلك أرصدة في هذه النافذة." : "No credits consumed in this window."}</span>
                  </div>
                )}
              </div>

              <div className="admin-chart-card">
                <div className="admin-card-head">
                  <div className="admin-card-title">
                    {ar ? "أكثر الموديلات استهلاكاً للأرصدة" : "Top models by credits"}
                    <span className="admin-card-sub">{ar ? `أعلى ${modelData.length}` : `top ${modelData.length}`}</span>
                  </div>
                </div>
                {modelData.length ? (
                  // Match HBars' own geometry (rowH 34 + padY 6 top/bottom) so the
                  // SVG renders 1:1 with no vertical squash, capped to stay compact.
                  <BarChart data={modelData} accent="var(--purple)" horizontal height={Math.min(modelData.length * 34 + 12, 240)} />
                ) : (
                  <div className="admin-empty compact">
                    <BarsIcon />
                    <strong>{ar ? "لا توجد موديلات" : "No models"}</strong>
                    <span>{ar ? "لم يُسجَّل أي استخدام للموديلات في هذه النافذة." : "No model usage recorded in this window."}</span>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* ── Top users ─────────────────────────────────────────────────────
              A sortable table: rank (canonical credits-desc) + identity + credits.
              Wrapped in a card so the head reads as part of the band; the inner
              table-wrap border/radius are zeroed since the card already frames it. */}
          <section>
            <div className="admin-eyebrow">{ar ? "أكثر المستخدمين استهلاكاً" : "Top users"}</div>
            <div className="admin-card">
              <div className="admin-card-head">
                <div className="admin-card-title">
                  {ar ? "أكثر المستخدمين استهلاكاً" : "Top users by usage"}
                  <span className="admin-card-sub">{ar ? `أعلى ${sortedUsers.length}` : `top ${sortedUsers.length}`}</span>
                </div>
                <span className="admin-card-action">{ar ? "الأرصدة ضمن النافذة" : "credits in window"}</span>
              </div>
              {sortedUsers.length ? (
                <div className="admin-table-wrap" style={{ border: 0, borderRadius: 0 }}>
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th
                          className="sortable num"
                          style={{ width: "64px" }}
                          aria-sort={ariaSort("rank")}
                          tabIndex={0}
                          role="button"
                          onClick={() => toggleSort("rank")}
                          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleSort("rank"); } }}
                        >
                          #
                        </th>
                        <th
                          className="sortable"
                          aria-sort={ariaSort("email")}
                          tabIndex={0}
                          role="button"
                          onClick={() => toggleSort("email")}
                          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleSort("email"); } }}
                        >
                          {ar ? "المستخدم" : "User"}
                        </th>
                        <th
                          className="sortable num"
                          aria-sort={ariaSort("credits")}
                          tabIndex={0}
                          role="button"
                          onClick={() => toggleSort("credits")}
                          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleSort("credits"); } }}
                        >
                          {ar ? "الأرصدة" : "Credits"}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortedUsers.map((u) => (
                        <tr key={u.userId}>
                          <td className="num mono" data-label="#">{rankOf.get(u.userId)}</td>
                          <td className="ellip" data-label={ar ? "المستخدم" : "User"} title={u.email || undefined}>
                            {u.email || <span className="mono">—</span>}
                          </td>
                          <td className="num" data-label={ar ? "الأرصدة" : "Credits"}>{u.credits.toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="admin-empty">
                  <UsersIcon />
                  <strong>{ar ? "لا يوجد استخدام بعد" : "No usage yet"}</strong>
                  <span>{ar ? "لم يستهلك أي مستخدم أرصدة في النافذة المحددة." : "No users consumed credits in the selected window."}</span>
                </div>
              )}
            </div>
          </section>
        </>
      ) : null}
    </section>
  );
}

/** Shimmer placeholder shown on first load (and window switches with no prior
 *  data) — mirrors the real layout so content swaps in without a jump. */
function UsageSkeleton() {
  return (
    <>
      <div className="admin-kpis">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="admin-skel kpi" />
        ))}
      </div>
      <div className="admin-skel card" />
      <div className="admin-grid-2">
        <div className="admin-skel card" />
        <div className="admin-skel card" />
      </div>
      <div className="admin-card">
        <div className="admin-card-head">
          <div className="admin-skel line" style={{ width: 180, height: 16 }} />
        </div>
        <div className="admin-skel-rows">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="admin-skel row" />
          ))}
        </div>
      </div>
    </>
  );
}
