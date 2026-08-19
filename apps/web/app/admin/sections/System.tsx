"use client";

/**
 * Admin · System section.
 *
 * Calls admin.system() once. Read-only reference view of the platform's static
 * configuration + a quick live health check:
 *   - Health cards: DB status (ok/down), server UTC time, model + plan counts.
 *   - Totals KPIs: users / active sessions / audit events / billing plans.
 *   - Plans config table: id, name, monthly price $, monthly credits, # models.
 *   - Model registry grouped into text / image / video, rendered as chips.
 *
 * Nothing here mutates state — it's a snapshot of billing.Plans + the model
 * registry the backend reports. Layout/type/spacing follow the Aurora-Glass
 * design system (admin.css): KPI row → health band → plans table → registry.
 */

import { useCallback, useEffect, useState } from "react";
import { admin, type AdminSystemInfo } from "../../lib/api";
import { useUI } from "../../lib/ui-context";
import { KpiCard } from "../charts";
import { Icon } from "../icons";

/* ── helpers ──────────────────────────────────────────────────────────────── */

function fmtUTC(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  // Stable, locale-independent UTC stamp (avoids hydration drift).
  return d.toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC");
}

function fmtPrice(usd: number, ar: boolean): string {
  if (!usd || usd <= 0) return ar ? "مجاني" : "Free";
  return `$${usd.toLocaleString()}`;
}

/* ── icons (inline, currentColor) ────────────────────────────────────────── */

const ICONS = {
  users: "M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75",
  sessions: "M3 3h18v14H3zM8 21h8M12 17v4",
  audit: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M9 13l2 2 4-4",
  plans: "M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 22V12h6v10",
  db: "M12 2C7.6 2 4 3.3 4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5c0-1.7-3.6-3-8-3zM4 5c0 1.7 3.6 3 8 3s8-1.3 8-3M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3",
  clock: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2",
  text: "M4 7V5h16v2M9 19h6M12 5v14",
  image: "M21 15l-5-5L5 21M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 9a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z",
  video: "M23 7l-7 5 7 5zM1 5h13a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H1z",
} as const;

/* Map a plan id to its design-system pill modifier (free/go/plus/pro/max). */
function planClass(id: string): string {
  const known = new Set(["free", "go", "plus", "pro", "max"]);
  return known.has(id) ? id : "";
}

/* ── health fact tile ─────────────────────────────────────────────────────────
   A compact stat-card cell: an accent-tinted icon chip, a mono uppercase label
   (KPI-label scale) and the fact value. Used in the health band so each fact
   reads as its own breathing tile rather than a cramped <dl> row. */
function HealthFact({
  iconPath,
  accent,
  label,
  children,
}: {
  iconPath: string;
  accent: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 12, minWidth: 0 }}>
      <span
        className="admin-kpi-icon"
        style={{ color: accent, background: `color-mix(in srgb, ${accent} 14%, transparent)`, flex: "0 0 auto" }}
        aria-hidden
      >
        <Icon path={iconPath} />
      </span>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
        <span
          style={{
            fontFamily: "var(--mono)",
            fontSize: "11.5px",
            fontWeight: 600,
            letterSpacing: "0.1em",
            textTransform: "uppercase",
            color: "var(--muted)",
          }}
        >
          {label}
        </span>
        {children}
      </div>
    </div>
  );
}

/* ── model registry group ─────────────────────────────────────────────────────
   A glass card listing one modality's models as readable tinted chips. */
function ModelGroup({
  ar,
  title,
  iconPath,
  accent,
  models,
}: {
  ar: boolean;
  title: string;
  iconPath: string;
  accent: string;
  models: { id: string; name: string }[];
}) {
  return (
    <div className="admin-card" style={{ display: "flex", flexDirection: "column" }}>
      <div className="admin-card-head">
        <div className="admin-card-title">
          <span className="admin-kpi-icon" style={{ color: accent, background: `color-mix(in srgb, ${accent} 13%, transparent)` }} aria-hidden>
            <Icon path={iconPath} />
          </span>
          {title}
          <span className="admin-card-sub">{ar ? `${models.length} موديل` : `${models.length} model${models.length === 1 ? "" : "s"}`}</span>
        </div>
      </div>
      {models.length === 0 ? (
        <div className="admin-empty compact">
          <Icon path={iconPath} />
          <span>{ar ? "لا توجد موديلات مسجّلة" : "No models registered"}</span>
        </div>
      ) : (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignContent: "flex-start" }}>
          {models.map((m) => (
            <span
              key={m.id}
              className="admin-pill"
              title={m.id}
              style={{
                color: accent,
                background: `color-mix(in srgb, ${accent} 16%, transparent)`,
                borderColor: `color-mix(in srgb, ${accent} 38%, transparent)`,
                textTransform: "none",
                letterSpacing: "0.01em",
                fontSize: "12.5px",
              }}
            >
              {m.name || m.id}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── section ──────────────────────────────────────────────────────────────── */

export default function SystemSection({
  me,
}: {
  me: { id: string; email: string; isAdmin: boolean } | null;
}) {
  const ar = useUI().locale === "ar";
  void me;
  const [data, setData] = useState<AdminSystemInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await admin.system();
      setData(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : ar ? "تعذّر تحميل معلومات النظام" : "Failed to load system info");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) {
    return (
      <div className="admin-section">
        <div className="admin-kpis">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="admin-skel kpi" />
          ))}
        </div>
        <div className="admin-skel" style={{ height: 132, borderRadius: 16 }} />
        <div className="admin-skel" style={{ height: 240, borderRadius: 16 }} />
        <div className="admin-grid-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="admin-skel" style={{ height: 168, borderRadius: 16 }} />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="admin-section">
        <div className="admin-blocked">
          <strong>{ar ? "تعذّر تحميل معلومات النظام." : "Couldn’t load system info."}</strong> {error}
        </div>
        <div>
          <button className="admin-btn" onClick={() => void load()}>{ar ? "إعادة المحاولة" : "Retry"}</button>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { plans, models, health, totals } = data;
  const dbOk = health.db === "ok";
  const totalModels = models.text.length + models.image.length + models.video.length;

  return (
    <div className="admin-section">
      {/* KPI row — the hero. Totals at a glance. */}
      <div className="admin-kpis">
        <KpiCard label={ar ? "المستخدمون" : "Users"} value={totals.users} accent="var(--cyan)" icon={<Icon path={ICONS.users} />} />
        <KpiCard label={ar ? "الجلسات النشطة" : "Active Sessions"} value={totals.activeSessions} accent="var(--green)" icon={<Icon path={ICONS.sessions} />} />
        <KpiCard label={ar ? "أحداث التدقيق" : "Audit Events"} value={totals.auditEvents} accent="var(--purple)" icon={<Icon path={ICONS.audit} />} />
        <KpiCard label={ar ? "خطط الفوترة" : "Billing Plans"} value={plans.length} accent="#fbbf24" icon={<Icon path={ICONS.plans} />} />
      </div>

      {/* Health band — status pill in the head; facts as breathing icon tiles. */}
      <div className="admin-card">
        <div className="admin-card-head">
          <div className="admin-card-title">
            {ar ? "حالة النظام" : "System health"}
            <span className="admin-card-sub">{ar ? "لقطة حية" : "live snapshot"}</span>
          </div>
          <span className={`admin-pill ${dbOk ? "operational" : "down"}`}>{dbOk ? (ar ? "تعمل" : "Operational") : (ar ? "متدهورة" : "Degraded")}</span>
        </div>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: 18,
          }}
        >
          <HealthFact iconPath={ICONS.db} accent={dbOk ? "var(--green)" : "var(--error)"} label={ar ? "قاعدة البيانات" : "Database"}>
            <span className={`admin-pill ${dbOk ? "connected" : "down"}`}>{dbOk ? (ar ? "متصلة" : "Connected") : (ar ? "غير قابلة للوصول" : "Unreachable")}</span>
          </HealthFact>
          <HealthFact iconPath={ICONS.clock} accent="var(--cyan)" label={ar ? "وقت الخادم" : "Server time"}>
            <span className="admin-table-mono" style={{ fontSize: "13px" }}>{fmtUTC(health.nowUTC)}</span>
          </HealthFact>
          <HealthFact iconPath={ICONS.text} accent="var(--purple)" label={ar ? "الموديلات" : "Models"}>
            <span style={{ fontSize: "13.5px", lineHeight: 1.55, color: "var(--ink-2)" }}>
              <span className="admin-table-mono" style={{ fontSize: "13px", color: "var(--ink)" }}>{totalModels}</span>{" "}
              {ar ? "عبر النص / الصورة / الفيديو" : "across text / image / video"}
            </span>
          </HealthFact>
          <HealthFact iconPath={ICONS.plans} accent="#fbbf24" label={ar ? "الخطط" : "Plans"}>
            <span style={{ fontSize: "13.5px", lineHeight: 1.55, color: "var(--ink-2)" }}>
              <span className="admin-table-mono" style={{ fontSize: "13px", color: "var(--ink)" }}>{plans.length}</span>{" "}
              {ar ? (plans.length === 1 ? "فئة فوترة" : "فئة فوترة") : `billing tier${plans.length === 1 ? "" : "s"}`}
            </span>
          </HealthFact>
        </div>
      </div>

      {/* Plans configuration — refined table with an index column. */}
      <div className="admin-card">
        <div className="admin-card-head">
          <div className="admin-card-title">
            {ar ? "إعداد الخطط" : "Plans configuration"}
            <span className="admin-card-sub">{ar ? "من سجل الفوترة" : "from billing registry"}</span>
          </div>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th style={{ width: 44, textAlign: "end" }}>#</th>
                <th>{ar ? "الخطة" : "Plan"}</th>
                <th>{ar ? "الاسم" : "Name"}</th>
                <th className="num">{ar ? "السعر" : "Price"}</th>
                <th className="num">{ar ? "الأرصدة الشهرية" : "Monthly credits"}</th>
                <th className="num">{ar ? "الموديلات" : "Models"}</th>
              </tr>
            </thead>
            <tbody>
              {plans.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ padding: 0 }}>
                    <div className="admin-empty compact">
                      <Icon path={ICONS.plans} />
                      <span>{ar ? "لا توجد خطط مُعدّة" : "No plans configured"}</span>
                    </div>
                  </td>
                </tr>
              ) : (
                plans.map((p, i) => (
                  <tr key={p.id}>
                    <td data-label="#" className="num admin-table-mono">{i + 1}</td>
                    <td data-label={ar ? "الخطة" : "Plan"}>
                      <span className={`admin-pill ${planClass(p.id)}`}>{p.id}</span>
                    </td>
                    <td data-label={ar ? "الاسم" : "Name"} className="ellip" title={p.name || undefined}>{p.name || "—"}</td>
                    <td data-label={ar ? "السعر" : "Price"} className="num">{fmtPrice(p.price, ar)}</td>
                    <td data-label={ar ? "الأرصدة الشهرية" : "Monthly credits"} className="num">{p.credits.toLocaleString()}</td>
                    <td data-label={ar ? "الموديلات" : "Models"} className="num">{p.models.length}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Model registry — balanced 3-up grid of modality chip cards. */}
      <div>
        <span className="admin-eyebrow">{ar ? "سجل الموديلات" : "Model registry"}</span>
        <div className="admin-grid-3">
          <ModelGroup ar={ar} title={ar ? "نص" : "Text"} iconPath={ICONS.text} accent="var(--cyan)" models={models.text} />
          <ModelGroup ar={ar} title={ar ? "صورة" : "Image"} iconPath={ICONS.image} accent="var(--purple)" models={models.image} />
          <ModelGroup ar={ar} title={ar ? "فيديو" : "Video"} iconPath={ICONS.video} accent="#f472b6" models={models.video} />
        </div>
      </div>
    </div>
  );
}
