"use client";

/**
 * Admin → Overview section.
 *
 * Single call to admin.overview() drives the whole dashboard. Composed as a
 * tight, intentional grid (Linear/Vercel/Stripe density) rather than a stack of
 * half-empty hero charts:
 *
 *   1. KPI row — the six headline metrics.
 *   2. Primary trend — the signup AreaChart (the most meaningful daily series)
 *      paired with the plan-distribution donut, so the lead row reads balanced
 *      instead of two sparse hero charts side by side.
 *   3. Secondary — revenue BarChart + usage-by-operation donut.
 *   4. Recent activity — signups + payments lists.
 *
 * Every chart is COMPACT (the primitives cap their own height to the
 * --admin-chart-h plot band) and every empty surface degrades to a small,
 * centered note — never a tall void. Handles loading (shimmer skeletons that
 * match the real footprint so nothing jumps), error (blocked banner), and
 * empty (compact baselines / empty-states) states.
 */

import { useEffect, useState, type CSSProperties } from "react";
import {
  admin,
  type AdminOverview,
  type AdminPayment,
} from "../../lib/api";
import { AreaChart, BarChart, Donut, KpiCard } from "../charts";
import { useUI } from "../../lib/ui-context";
import { IconClock, IconCard, IconCredit, IconImage, IconRepeat, IconUsers } from "../icons";

/* ── Table-card composition ───────────────────────────────────────────────
   A recent-activity list is an .admin-card (glass shell) whose body is a flush
   table. The card normally pads 20px on all sides; here we zero its padding so
   the table rows can run edge-to-edge to the card's rounded border, then give
   the HEAD its own padding so the title/meta still breathe. The table's own
   cell padding (11px 16px) keeps row content off the card edge — so nothing is
   cramped and nothing touches the border. */
const CARD_TABLE: CSSProperties = { padding: 0 };
const CARD_TABLE_HEAD: CSSProperties = {
  padding: "16px 20px",
  marginBottom: 0,
  borderBottom: "1px solid var(--border)",
};
/* Horizontal-scroll lane so a wide table never breaks the card on narrow
   viewports (the card itself stays overflow:hidden, clipping to its radius). */
const TABLE_SCROLL: CSSProperties = { overflowX: "auto" };

/* Plan pill tone — the design system only defines classes for the canonical
   plans + admin; anything else falls back to the neutral "free" tone. */
const PLAN_PILLS = new Set(["free", "go", "plus", "pro", "max", "admin"]);
function planClass(plan: string): string {
  return PLAN_PILLS.has(plan) ? plan : "free";
}

/* Minor-units → "$1,234.50" using the report's ISO currency. Falls back to a
   plain prefix if Intl can't resolve the currency code. */
function money(minor: number, currency: string): string {
  const amount = (minor || 0) / 100;
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: currency || "USD",
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${(currency || "USD").toUpperCase()} ${amount.toFixed(2)}`;
  }
}

/* "YYYY-MM-DD" or ISO → short, locale-stable day label for chart axes. */
function dayLabel(date: string): string {
  const d = new Date(date);
  if (isNaN(d.getTime())) return date.slice(5, 10);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/* ISO → "Jun 22, 14:05" for the recent-activity lists. */
function whenLabel(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso.slice(0, 16).replace("T", " ");
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function OverviewSection({
  me,
}: {
  me: { id: string; email: string; isAdmin: boolean } | null;
}) {
  const ar = useUI().locale === "ar";
  void me; // Overview is global; `me` is part of the shared section interface.
  const [data, setData] = useState<AdminOverview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let live = true;
    setLoading(true);
    admin
      .overview()
      .then((d) => {
        if (!live) return;
        setData(d);
        setErr(null);
      })
      .catch((e: unknown) => {
        if (!live) return;
        const msg =
          (e as { error?: string; message?: string })?.error ||
          (e as { message?: string })?.message ||
          String(e);
        setErr(msg);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, []);

  if (loading) return <OverviewSkeleton />;
  if (err) return <div className="admin-blocked">{err}</div>;
  if (!data) return <div className="admin-blocked">{ar ? "لا توجد بيانات نظرة عامة." : "No overview data."}</div>;

  const { users, revenue, sessions, plans, content, usage } = data;
  const currency = revenue.currency || "USD";

  // Active subscriptions = every user on a non-free plan.
  const activeSubs = plans
    .filter((p) => p.plan !== "free")
    .reduce((a, p) => a + p.count, 0);
  const generations = content.images + content.videos;

  // Build chart series (zero-filled by the backend, so we map 1:1). Every trend
  // is `?? []`-guarded: an older backend that omits a newer trend field (e.g.
  // sub/media/session) must NOT crash the whole admin page — the series just
  // renders empty until the backend catches up.
  const signupSeries = (data.signupTrend ?? []).map((p) => ({
    label: dayLabel(p.date),
    value: p.count,
  }));
  const revenueSeries = (data.revenueTrend ?? []).map((p) => ({
    label: dayLabel(p.date),
    value: p.amountMinor / 100,
  }));
  const usageSeries = (usage.byOperation ?? []).map((o) => ({
    label: o.operation,
    value: o.credits,
  }));
  const planSeries = (plans ?? []).map((p) => ({
    label: p.plan,
    value: p.count,
  }));

  // KPI sparklines (mini trends) from the daily series the backend sends.
  const usersSpark = (data.signupTrend ?? []).map((p) => p.count);
  const revenueSpark = (data.revenueTrend ?? []).map((p) => p.amountMinor / 100);
  const subsSpark = (data.subTrend ?? []).map((p) => p.count);
  const creditsSpark = (data.usageTrend ?? []).map((p) => p.credits);
  const mediaSpark = (data.mediaTrend ?? []).map((p) => p.count);
  const sessionsSpark = (data.sessionTrend ?? []).map((p) => p.count);
  // Period-over-period momentum: recent half vs prior half of the 30-day series.
  const seriesDelta = (nums: number[]): number => {
    if (nums.length < 4) return 0;
    const half = Math.floor(nums.length / 2);
    const prior = nums.slice(0, half).reduce((a, b) => a + b, 0);
    const recent = nums.slice(half).reduce((a, b) => a + b, 0);
    if (prior === 0) return recent > 0 ? 100 : 0;
    return Math.round(((recent - prior) / prior) * 1000) / 10;
  };

  return (
    <>
      {/* ── KPI row ─────────────────────────────────────────────────────── */}
      <div className="admin-kpis">
        <KpiCard
          label={ar ? "إجمالي المستخدمين" : "Total users"}
          value={users.total}
          icon={<IconUsers />}
          spark={usersSpark}
          delta={seriesDelta(usersSpark)}
          sub={ar ? `+${users.new30d.toLocaleString()} خلال 30 يوماً` : `+${users.new30d.toLocaleString()} in 30d`}
        />
        <KpiCard
          label={ar ? "الإيرادات المدفوعة" : "Paid revenue"}
          value={money(revenue.totalPaidMinor, currency)}
          icon={<IconCard />}
          spark={revenueSpark}
          delta={seriesDelta(revenueSpark)}
          sub={ar ? `${revenue.usersOnPaidPlans.toLocaleString()} على خطط مدفوعة` : `${revenue.usersOnPaidPlans.toLocaleString()} on paid plans`}
        />
        <KpiCard
          label={ar ? "الاشتراكات النشطة" : "Active subscriptions"}
          value={activeSubs}
          icon={<IconRepeat />}
          spark={subsSpark}
          delta={seriesDelta(subsSpark)}
          sub={ar ? `${users.total ? Math.round((activeSubs / users.total) * 100) : 0}% من المستخدمين` : `${users.total ? Math.round((activeSubs / users.total) * 100) : 0}% of users`}
        />
        <KpiCard
          label={ar ? "الأرصدة هذا الشهر" : "Credits this month"}
          value={usage.creditsThisMonth}
          icon={<IconCredit />}
          spark={creditsSpark}
          delta={seriesDelta(creditsSpark)}
          sub={ar ? "عبر جميع العمليات" : "across all operations"}
        />
        <KpiCard
          label={ar ? "التوليدات" : "Generations"}
          value={generations}
          icon={<IconImage />}
          spark={mediaSpark}
          delta={seriesDelta(mediaSpark)}
          sub={ar ? `${content.images.toLocaleString()} صورة · ${content.videos.toLocaleString()} فيديو` : `${content.images.toLocaleString()} img · ${content.videos.toLocaleString()} vid`}
        />
        <KpiCard
          label={ar ? "الجلسات النشطة" : "Active sessions"}
          value={sessions.active}
          icon={<IconClock />}
          spark={sessionsSpark}
          delta={seriesDelta(sessionsSpark)}
          sub={ar ? `${users.admins.toLocaleString()} مشرف` : `${users.admins.toLocaleString()} admins`}
        />
      </div>

      {/* ── Trends ──────────────────────────────────────────────────────────
          The two meaningful daily series (signups + revenue) side by side.
          Each chart caps its own height to the compact --admin-chart-h band, so
          the cards fit their content with no void above. The .admin-eyebrow
          kicker owns its 12px gap to the grid (per the spacing system). */}
      <section>
        <div className="admin-eyebrow">{ar ? "الاتجاهات" : "Trends"}</div>
        <div className="admin-grid-2">
          <div className="admin-chart-card">
            <div className="admin-card-head">
              <div className="admin-card-title">
                {ar ? "التسجيلات" : "Signups"}
                <span className="admin-card-sub">{ar ? "آخر 30 يوماً" : "last 30 days"}</span>
              </div>
              <span className="admin-card-action">
                {ar
                  ? `${users.newToday.toLocaleString()} اليوم · ${users.new7d.toLocaleString()} هذا الأسبوع`
                  : `${users.newToday.toLocaleString()} today · ${users.new7d.toLocaleString()} this week`}
              </span>
            </div>
            <AreaChart data={signupSeries} accent="var(--cyan)" />
          </div>

          <div className="admin-chart-card">
            <div className="admin-card-head">
              <div className="admin-card-title">
                {ar ? "الإيرادات" : "Revenue"}
                <span className="admin-card-sub">{ar ? "آخر 30 يوماً" : "last 30 days"}</span>
              </div>
              <span className="admin-card-action">
                {ar
                  ? `${revenue.paidCount.toLocaleString()} مدفوع · ${revenue.pendingCount.toLocaleString()} معلّق`
                  : `${revenue.paidCount.toLocaleString()} paid · ${revenue.pendingCount.toLocaleString()} pending`}
              </span>
            </div>
            <BarChart data={revenueSeries} accent="var(--green)" />
          </div>
        </div>
      </section>

      {/* ── Distribution ────────────────────────────────────────────────────
          Two balanced donuts: where users sit by plan, and where the month's
          credits go by operation. Legends carry the per-slice values, so the
          row reads as a tidy breakdown rather than two sparse rings. */}
      <section>
        <div className="admin-eyebrow">{ar ? "التفصيل" : "Distribution"}</div>
        <div className="admin-grid-2">
          <div className="admin-chart-card">
            <div className="admin-card-head">
              <div className="admin-card-title">
                {ar ? "توزيع الخطط" : "Plan distribution"}
                <span className="admin-card-sub">{ar ? "كل المستخدمين" : "all users"}</span>
              </div>
              <span className="admin-card-action">{ar ? `${activeSubs.toLocaleString()} مدفوع` : `${activeSubs.toLocaleString()} paid`}</span>
            </div>
            <Donut data={planSeries} centerLabel={ar ? "المستخدمون" : "users"} />
          </div>

          <div className="admin-chart-card">
            <div className="admin-card-head">
              <div className="admin-card-title">
                {ar ? "الاستخدام حسب العملية" : "Usage by operation"}
                <span className="admin-card-sub">{ar ? "هذا الشهر" : "this month"}</span>
              </div>
              <span className="admin-card-action">
                {ar ? `${usage.creditsThisMonth.toLocaleString()} رصيد` : `${usage.creditsThisMonth.toLocaleString()} credits`}
              </span>
            </div>
            <Donut
              data={usageSeries}
              centerLabel={ar ? "الأرصدة" : "credits"}
              centerValue={usage.creditsThisMonth.toLocaleString()}
            />
          </div>
        </div>
      </section>

      {/* ── Recent activity ─────────────────────────────────────────────── */}
      <section>
        <div className="admin-eyebrow">{ar ? "النشاط الأخير" : "Recent activity"}</div>
        <div className="admin-grid-2">
          <RecentSignups rows={data.recentSignups} />
          <RecentPayments rows={data.recentPayments} currency={currency} />
        </div>
      </section>
    </>
  );
}

/* ── Recent signups list ───────────────────────────────────────────────── */
function RecentSignups({
  rows,
}: {
  rows: AdminOverview["recentSignups"];
}) {
  const ar = useUI().locale === "ar";
  return (
    <div className="admin-card" style={CARD_TABLE}>
      <div className="admin-card-head" style={CARD_TABLE_HEAD}>
        <div className="admin-card-title">{ar ? "أحدث التسجيلات" : "Recent signups"}</div>
        <span className="admin-card-action">{ar ? `أحدث ${rows.length}` : `newest ${rows.length}`}</span>
      </div>
      {rows.length === 0 ? (
        <div className="admin-empty compact">
          <strong>{ar ? "لا توجد تسجيلات بعد" : "No signups yet"}</strong>
          {ar ? "ستظهر الحسابات الجديدة هنا." : "New accounts appear here."}
        </div>
      ) : (
        <div style={TABLE_SCROLL}>
          <table className="admin-table">
            <thead>
              <tr>
                <th>{ar ? "البريد" : "Email"}</th>
                <th>{ar ? "الخطة" : "Plan"}</th>
                <th className="num">{ar ? "انضمّ في" : "Joined"}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.id}>
                  <td className="ellip" data-label={ar ? "البريد" : "Email"} title={u.email}>{u.email}</td>
                  <td data-label={ar ? "الخطة" : "Plan"}>
                    <span className={`admin-pill ${planClass(u.plan)}`}>{u.plan}</span>
                  </td>
                  <td className="num" data-label={ar ? "انضمّ في" : "Joined"}>{whenLabel(u.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ── Recent payments list ──────────────────────────────────────────────── */
function RecentPayments({
  rows,
  currency,
}: {
  rows: AdminOverview["recentPayments"];
  currency: string;
}) {
  const ar = useUI().locale === "ar";
  return (
    <div className="admin-card" style={CARD_TABLE}>
      <div className="admin-card-head" style={CARD_TABLE_HEAD}>
        <div className="admin-card-title">{ar ? "أحدث المدفوعات" : "Recent payments"}</div>
        <span className="admin-card-action">{ar ? `أحدث ${rows.length}` : `newest ${rows.length}`}</span>
      </div>
      {rows.length === 0 ? (
        <div className="admin-empty compact">
          <strong>{ar ? "لا توجد مدفوعات بعد" : "No payments yet"}</strong>
          {ar ? "ستظهر المعاملات هنا بمجرد ورودها." : "Transactions appear here once they come in."}
        </div>
      ) : (
        <div style={TABLE_SCROLL}>
          <table className="admin-table">
            <thead>
              <tr>
                <th>{ar ? "المستخدم" : "User"}</th>
                <th>{ar ? "الخطة" : "Plan"}</th>
                <th className="num">{ar ? "المبلغ" : "Amount"}</th>
                <th>{ar ? "الحالة" : "Status"}</th>
                <th className="num">{ar ? "الوقت" : "When"}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td className="ellip" data-label={ar ? "المستخدم" : "User"} title={p.userEmail || undefined}>
                    {p.userEmail || <span className="mono">—</span>}
                  </td>
                  <td data-label={ar ? "الخطة" : "Plan"}>{p.planId || <span className="mono">—</span>}</td>
                  <td className="num" data-label={ar ? "المبلغ" : "Amount"}>
                    {money(p.amountMinor, p.currency || currency)}
                  </td>
                  <td data-label={ar ? "الحالة" : "Status"}>
                    <span className={`admin-pill ${statusClass(p.status)}`}>{p.status}</span>
                  </td>
                  <td className="num" data-label={ar ? "الوقت" : "When"}>{whenLabel(p.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const PAYMENT_PILLS = new Set<AdminPayment["status"]>([
  "paid",
  "pending",
  "failed",
  "refunded",
]);
function statusClass(status: AdminPayment["status"]): string {
  return PAYMENT_PILLS.has(status) ? status : "pending";
}

/* ── Loading skeleton ────────────────────────────────────────────────────
   Mirrors the real layout 1:1 (KPI row → Trends 2-up → Distribution 2-up →
   Recent activity 2-up) using the same eyebrows, gaps and card footprints, so
   the shimmer placeholders swap to content without any jump. */
function OverviewSkeleton() {
  const ar = useUI().locale === "ar";
  return (
    <>
      <div className="admin-kpis">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="admin-skel kpi" />
        ))}
      </div>
      <section>
        <div className="admin-eyebrow">{ar ? "الاتجاهات" : "Trends"}</div>
        <div className="admin-grid-2">
          <div className="admin-skel card" />
          <div className="admin-skel card" />
        </div>
      </section>
      <section>
        <div className="admin-eyebrow">{ar ? "التفصيل" : "Distribution"}</div>
        <div className="admin-grid-2">
          <div className="admin-skel card" />
          <div className="admin-skel card" />
        </div>
      </section>
      <section>
        <div className="admin-eyebrow">{ar ? "النشاط الأخير" : "Recent activity"}</div>
        <div className="admin-grid-2">
          <div className="admin-skel card" />
          <div className="admin-skel card" />
        </div>
      </section>
    </>
  );
}
