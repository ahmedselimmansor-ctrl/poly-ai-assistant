"use client";

// User Settings page — General + Usage tabs.
// Separate from /admin which is for system-wide management; this one only
// reads/writes the signed-in user's own row. Tabs are query-string driven
// (?t=general / ?t=usage) so a deep link from the sidebar lands on the
// right pane.
import Link from "next/link";
import { toast } from "sonner";
import { useSearchParams, useRouter } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import {
  auth as authApi,
  usage as usageApi,
  type ProfilePatch,
  type UsageReport,
  type UsageSummary,
  type User,
} from "../lib/api";
import { useAuth } from "../lib/auth-context";
import { useUI } from "../lib/ui-context";
import { usePrefs } from "../lib/store";
import { findModelById } from "../lib/models";
import SettingsSkeleton from "./SettingsSkeleton";
import "./settings.css";

type Tab = "general" | "usage";

export default function SettingsPage() {
  return (
    <Suspense fallback={<div className="settings-shell"><h1>Settings</h1></div>}>
      <SettingsInner />
    </Suspense>
  );
}

function SettingsInner() {
  const { user, loading, refresh } = useAuth();
  const { s } = useUI();
  const params = useSearchParams();
  const router = useRouter();
  const tab = (params?.get("t") || "general") as Tab;

  function setTab(t: Tab) {
    const u = new URL(window.location.href);
    u.searchParams.set("t", t);
    router.replace(u.pathname + "?" + u.searchParams.toString());
  }

  if (loading) {
    return (
      <div className="settings-shell" role="status" aria-busy="true">
        <SettingsSkeleton />
      </div>
    );
  }
  if (!user) {
    return (
      <div className="settings-shell">
        <h1>{s.settingsTitle}</h1>
        <p style={{ color: "var(--muted)" }}>
          {s.settingsSignedOut} <Link href="/login" style={{ color: "var(--cyan)" }}>{s.settingsSignIn}</Link>
        </p>
      </div>
    );
  }

  return (
    <div className="settings-shell">
      <h1>{s.settingsTitle}</h1>
      <div className="settings-grid">
        <nav className="settings-nav" aria-label={s.settingsNavLabel}>
          <button data-active={tab === "general"} onClick={() => setTab("general")} type="button">{s.settingsGeneral}</button>
          <button data-active={tab === "usage"} onClick={() => setTab("usage")} type="button">{s.settingsUsage}</button>
        </nav>
        <div className="settings-pane">
          {tab === "general" && <GeneralTab user={user} refresh={refresh} />}
          {tab === "usage" && <UsageTab />}
        </div>
      </div>
    </div>
  );
}

// Turn a thrown ApiError / TypeError into something a human can act on.
//
// The Go backend writes every error body in English only, so echoing `e.error`
// verbatim hands an Arabic user an English wall. Two cases are worth naming in
// their own language because the user's next move differs:
//
//   401 — the session died under a tab that was left open. PATCH /api/auth/me
//         is in AUTH_401_EXEMPT (api.ts), so the global 401 watchdog does NOT
//         redirect here; this toast is the only thing that tells them.
//   no status at all — `call()` only omits it when the fetch itself threw, i.e.
//         the request never reached us. "Check your connection" is true then
//         and is a lie for anything else.
//
// A real server message is still preferred over a generic apology: it is more
// specific and an operator reading a screenshot can act on it.
function saveErrorMessage(e: any, ar: boolean): string {
  if (e?.status === 401) {
    return ar
      ? "انتهت جلستك. سجّل الدخول مرة أخرى ثم احفظ من جديد."
      : "Your session has expired. Sign in again, then save.";
  }
  if (typeof e?.error === "string" && e.error) return e.error;
  return ar
    ? "تعذّر حفظ التغييرات. تأكد من اتصالك بالإنترنت وحاول مرة أخرى."
    : "Couldn't save your changes. Check your connection and try again.";
}

// ─── General tab ────────────────────────────────────────────────────────────
function GeneralTab({ user, refresh }: { user: User; refresh: () => Promise<void> }) {
  // `locale` alongside `s` because the strings added here are written inline.
  // i18n.ts is shared and edited by other lanes, so new copy does not go in it;
  // inline ternaries are the house pattern for that (72 call sites elsewhere).
  const { s, locale } = useUI();
  const ar = locale === "ar";
  const [displayName, setDisplayName] = useState(user.displayName || "");
  const [preferredName, setPreferredName] = useState(user.preferredName || "");
  const [profession, setProfession] = useState(user.profession || "");
  const [instructions, setInstructions] = useState(user.instructions || "");
  const [saving, setSaving] = useState(false);

  // Track what's actually changed so the Save button greys out when the form
  // matches what's on the server — small UX nudge so users don't fire empty
  // PATCH requests.
  const dirty =
    displayName !== (user.displayName || "") ||
    preferredName !== (user.preferredName || "") ||
    profession !== (user.profession || "") ||
    instructions !== (user.instructions || "");

  const initials = useMemo(() => {
    const src = (preferredName || displayName || user.email || "").trim();
    const parts = src.split(/\s+/).filter(Boolean).slice(0, 2);
    return (parts.map((p) => p[0]).join("") || "?").toUpperCase();
  }, [preferredName, displayName, user.email]);

  async function onSave() {
    setSaving(true);
    try {
      const patch: ProfilePatch = {
        displayName,
        preferredName,
        profession,
        instructions,
      };
      await authApi.updateMe(patch);
      await refresh();
      // Names what changed instead of echoing the button's own label. This is
      // now the ONLY confirmation for a save: the inline "Saved ✓" chip that
      // used to sit beside the button was removed with this change, because two
      // notifications for one click is noise. The toast is the one kept — it is
      // announced by sonner's live region (the chip was inert markup a screen
      // reader never read out) and it does not vanish the instant the user
      // touches a field again.
      toast.success(ar ? "تم حفظ ملفك الشخصي" : "Profile saved");
    } catch (e: any) {
      // Was `e?.error || String(e)`, which on a dropped connection put the raw
      // "TypeError: Failed to fetch" in front of the user, in English.
      toast.error(saveErrorMessage(e, ar));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className="settings-section">
        <h2>{s.settingsProfile}</h2>
        <div className="settings-row">
          <div className="label">{s.settingsAvatar}</div>
          <div className="control">
            <span className="settings-avatar">{initials}</span>
          </div>
        </div>
        <div className="settings-row">
          <div className="label">{s.settingsFullName}</div>
          <div className="control">
            <input
              className="input"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder={s.settingsFullNamePh}
              dir="auto"
              maxLength={120}
            />
          </div>
        </div>
        <div className="settings-row">
          <div className="label">{s.settingsCallYou}</div>
          <div className="control">
            <input
              className="input"
              value={preferredName}
              onChange={(e) => setPreferredName(e.target.value)}
              placeholder={s.settingsCallYouPh}
              dir="auto"
              maxLength={80}
            />
          </div>
        </div>
        <div className="settings-row">
          <div className="label">{s.settingsWork}</div>
          <div className="control">
            <select aria-label={s.settingsWork} value={profession} onChange={(e) => setProfession(e.target.value)}>
              <option value="">{s.settingsWorkSelect}</option>
              <option value="writer">{s.settingsWorkWriter}</option>
              <option value="translator">{s.settingsWorkTranslator}</option>
              <option value="business">{s.settingsWorkBusiness}</option>
              <option value="finance">{s.settingsWorkFinance}</option>
              <option value="researcher">{s.settingsWorkResearcher}</option>
              <option value="educator">{s.settingsWorkEducator}</option>
              <option value="student">{s.settingsWorkStudent}</option>
              <option value="developer">{s.settingsWorkDeveloper}</option>
              <option value="other">{s.settingsWorkOther}</option>
            </select>
          </div>
        </div>
        <div className="settings-row">
          <div className="label">{s.settingsEmail}</div>
          <div className="control" style={{ color: "var(--muted)" }}>{user.email}</div>
        </div>
        <div className="settings-row">
          <div className="label">{s.settingsPlan}</div>
          <div className="control" style={{ color: "var(--muted)", textTransform: "capitalize" }}>
            {user.plan}{user.isAdmin && s.settingsAdminSuffix}
          </div>
        </div>
      </div>

      <div className="settings-section">
        <h2>{s.settingsInstructionsHeader}</h2>
        <div className="settings-row col">
          <div className="hint">
            {s.settingsInstructionsHint}
          </div>
          <textarea
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            placeholder={s.settingsInstructionsPh}
            dir="auto"
            maxLength={4000}
          />
        </div>
      </div>

      <div className="settings-actions">
        <button className="settings-save" onClick={onSave} disabled={saving || !dirty} type="button">
          {saving ? s.saving : s.save}
        </button>
      </div>
    </>
  );
}

// ─── Usage tab ───────────────────────────────────────────────────────────────
function UsageTab() {
  const { s, locale } = useUI();
  const ar = locale === "ar";
  const { model } = usePrefs();
  const [report, setReport] = useState<UsageReport | null>(null);
  // The CREDIT budget, straight from GET /api/usage. Both numbers are computed
  // server-side — `used` is SUM(credits) over usage_ledger for the current
  // month and `limit` is the plan's allowance — so there is no client-side
  // mirror of the plan table to drift out of date.
  //
  // This replaces a hardcoded `planLimits` map that still named the retired GO
  // and Plus tiers and scaled Pro to 3500 and Max to 5000 (really 1000 and
  // 8350). It was not a harmless fallback: it governed the bar on every render,
  // because the per-item limit it deferred to was never populated by the
  // backend and always arrived as 0.
  const [credits, setCredits] = useState<UsageSummary | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // The per-model breakdown and the credit budget come from two different
    // endpoints. The breakdown is the one this tab cannot render without; a
    // failed credit fetch just hides that one section rather than erroring the
    // whole tab.
    authApi.usage()
      .then((r) => setReport(r))
      // Reported inline in the pane (the .settings-err card below), NOT as a
      // toast — one notification per failure, and the inline card is the right
      // one here because the failure is *this pane's* content being absent, not
      // an action the user took. Same localisation reasoning as the save path:
      // the bare `String(e)` fallback used to render "TypeError: Failed to
      // fetch" into the page in English.
      .catch((e: any) =>
        setErr(
          (typeof e?.error === "string" && e.error) ||
            (ar
              ? "تعذّر تحميل بيانات الاستخدام. حدّث الصفحة وحاول مرة أخرى."
              : "Couldn't load your usage. Refresh the page and try again."),
        ),
      )
      .finally(() => setLoading(false));
    usageApi.get().then(setCredits).catch(() => {});
    // Mount-only on purpose. `ar` is read inside but is stable for the page's
    // lifetime — a locale change does a full reload (ui-context.tsx), so it can
    // never go stale here, and listing it would refetch usage for nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function labelFor(modelId: string): string {
    // Usage rows can reference any text / image / video model id, so
    // findModelById searches all three lists. Unknown id → raw id (may
    // appear briefly after a model is renamed; better than blanking).
    const m = findModelById(modelId);
    return m ? m.name : modelId;
  }

  if (loading) return <p style={{ color: "var(--muted)" }}>{s.settingsUsageLoading}</p>;
  if (err) return <div className="settings-err">{err}</div>;
  if (!report) return null;

  const creditPct =
    credits && credits.limit > 0
      ? Math.min(100, (credits.used / credits.limit) * 100)
      : 0;

  return (
    <>
      {credits && credits.limit > 0 && (
        <div className="settings-section">
          <h2>{s.settingsCreditsHeader}</h2>
          <div className="usage-card">
            {/* The backend lowercases the plan id; the Plan section below
                capitalises the same value, so match it rather than showing
                "pro" here and "Pro" three lines down. */}
            <span className="model-name" style={{ textTransform: "capitalize" }}>{credits.plan}</span>
            <span className="count">
              {credits.used.toLocaleString()}
              <span style={{ color: "var(--muted)" }}>{" / "}{credits.limit.toLocaleString()}</span>
            </span>
            <span className="bar"><span style={{ width: creditPct + "%" }} /></span>
            <span className="usage-note">
              {credits.remaining.toLocaleString()} {s.settingsCreditsRemaining}
            </span>
          </div>
        </div>
      )}

      <div className="settings-section">
        <h2>{s.settingsUsageHeader}</h2>
        <p style={{ color: "var(--muted)", margin: 0, fontSize: 13 }}>
          {s.settingsUsageIntro1}<strong style={{ color: "var(--cyan)" }}>{labelFor(model)}</strong>{s.settingsUsageIntro2}
        </p>
        {report.items.length === 0 ? (
          <div className="usage-empty">{s.settingsUsageEmpty}</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {/* A plain count, with no bar and no denominator. There is nothing
                honest to divide by: this is a number of ANSWERS, a plan
                allowance is a number of CREDITS, and one answer costs a
                different number of credits depending on the operation. The
                previous version drew this count against a credit ceiling, which
                made a Pro user's 42 replies look like 4% of "1000" — two
                different units on one bar. The real ratio is the credit bar
                above. */}
            {report.items.map((it) => (
              <div className="usage-card" key={it.model}>
                <span className="model-name">{labelFor(it.model)}</span>
                <span className="count">{Number(it.count).toLocaleString()}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="settings-section">
        <h2>{s.settingsPlanHeader}</h2>
        <p style={{ color: "var(--muted)", margin: 0, fontSize: 13 }}>
          {s.settingsPlanIntro}<strong style={{ textTransform: "capitalize", color: "var(--ink)" }}>{report.plan}</strong>{s.settingsPlanSuffix}{" "}
          <Link href="/billing" style={{ color: "var(--cyan)" }}>{s.settingsManageSub}</Link>
        </p>
      </div>
    </>
  );
}
