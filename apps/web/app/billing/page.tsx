"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { usage as usageApi, type UsageSummary } from "../lib/api";
import { PlanCardsSkeleton } from "./BillingSkeleton";
import "./billing.css";

type Plan = {
  ID: string;
  Name: string;
  DescriptionEN: string;
  DescriptionAR: string;
  // Canonical per-tier checklist copy, owned by the backend plan payload
  // (backend/internal/payments/plans.go). Sourcing it from one place keeps the
  // model-name strings identical to the marketing pricing card — previously the
  // same tier named its models three different ways and Pro even dropped the
  // headline Claude Sonnet 4.6.
  FeaturesEN: string[];
  FeaturesAR: string[];
  EGP: number;
  USD: number;
  Interval: string;
};

type Providers = { polar: boolean };

const Check = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M20 6L9 17l-5-5" />
  </svg>
);

export default function BillingPage() {
  const router = useRouter();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [providers, setProviders] = useState<Providers>({ polar: false });
  const [busy, setBusy] = useState<string | null>(null);
  const [locale, setLocale] = useState<"en" | "ar">("en");
  const [usage, setUsage] = useState<UsageSummary | null>(null);

  useEffect(() => {
    Promise.all([
      fetch("/api/backend/api/payments/plans").then((r) => r.ok ? r.json() : Promise.reject(new Error(`plans ${r.status}`))),
      fetch("/api/backend/api/payments/providers").then((r) => r.ok ? r.json() : Promise.reject(new Error(`providers ${r.status}`))),
    ])
      .then(([p, pr]) => {
        setPlans(p?.plans || []);
        setProviders(pr || { polar: false });
      })
      .catch((e) => {
        // Two bugs lived on this line. (1) `e.message` here is the string this
        // effect threw itself — "plans 500" / "providers 404" — which names our
        // endpoint and its status code to someone who came here to buy
        // something. (2) The `ar` binding below cannot be used from inside this
        // closure: `locale` is still its initial "en" on the render this effect
        // was created on, and it is *this same effect* that sets it, so an
        // Arabic user was guaranteed the English branch. Read the document's
        // lang directly instead — the <html lang> is already correct at mount.
        const rtl = document.documentElement.lang === "ar";
        console.error("billing: plans/providers load failed", e);
        toast.error(
          rtl
            ? "تعذّر تحميل الخطط. حدّث الصفحة أو حاول بعد قليل."
            : "Couldn't load the plans. Refresh the page or try again shortly.",
        );
      });
    setLocale((document.documentElement.lang as "en" | "ar") || "en");
    // Current-month usage vs the plan's credit allowance (best-effort).
    usageApi.get().then(setUsage).catch(() => {});
  }, []);

  function goBack() {
    // Prefer real back navigation; fall back to the app home for deep links.
    if (typeof window !== "undefined" && window.history.length > 1) router.back();
    else router.push("/");
  }

  async function subscribe(planID: string) {
    setBusy(planID);
    try {
      // The backend creates a Polar checkout session (server-trusted user_id +
      // plan stamped into metadata) and returns a hosted checkout URL. There is
      // no client-side SDK — we just redirect the browser to Polar's hosted
      // page, and the order.paid webhook upgrades the user once payment clears.
      const r = await fetch("/api/backend/api/payments/polar/checkout", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ plan_id: planID }),
      });
      // Defensive parse. A 502 from ingress-nginx answers with an HTML error
      // page, and `r.json()` on that throws a SyntaxError whose message
      // ("Unexpected token '<'…") went straight into the toast. The status is
      // what carries the meaning here, not the body.
      const j = await r.json().catch(() => ({} as { url?: string; error?: string }));
      if (r.status === 401) {
        throw new Error(
          ar ? "سجّل الدخول أولًا حتى تتمكن من الاشتراك." : "Sign in first to subscribe.",
        );
      }
      if (!r.ok || !j.url) {
        // Deliberately NOT `j.error`. The backend's checkout errors are English
        // operator prose ("polar not configured", "unknown plan") and none of
        // them tells a buyer anything they can act on. What they actually need
        // to know at this exact moment — the page did not navigate, so did the
        // money move? — is not in the server's message at all, so say it here.
        throw new Error(
          ar
            ? "تعذّر بدء عملية الدفع. لم يتم خصم أى مبلغ — حاول مرة أخرى."
            : "Couldn't start checkout. You have not been charged — please try again.",
        );
      }
      window.location.href = j.url;
    } catch (e: any) {
      // The raw reason still reaches the console for anyone debugging a report.
      console.error("billing: checkout failed", planID, e);
      toast.error(
        e?.message ||
          (ar
            ? "تعذّر بدء عملية الدفع. لم يتم خصم أى مبلغ — حاول مرة أخرى."
            : "Couldn't start checkout. You have not been charged — please try again."),
      );
      setBusy(null);
    }
  }

  const ar = locale === "ar";

  return (
    <div className="bil-page">
      <div className="bil-aurora" aria-hidden="true"><span /><span /><span /></div>

      <div className="bil-top">
        <button type="button" className="bil-back" onClick={goBack}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M19 12H5M12 19l-7-7 7-7" />
          </svg>
          {ar ? "رجوع" : "Back"}
        </button>
      </div>

      <div className="bil-inner">
        <header className="bil-head">
          <span className="bil-kicker">{ar ? "الخطط والفوترة" : "Plans & Billing"}</span>
          <h1 className="bil-title">{ar ? "اختر خطتك" : "Choose your plan"}</h1>
          <p className="bil-sub">
            {ar
              ? "ادفع مقابل ما تحتاجه فقط. رصيد شهري مشترك عبر كل النماذج، للنصوص والصور. يمكنك الترقية أو الإلغاء في أي وقت."
              : "Pay for exactly what you use. One monthly credit pool across every model, for text and image. Upgrade or cancel anytime."}
          </p>
        </header>

        {/* The "Usage this month" credit dial was removed from this page — it is a
            status readout, not part of choosing a plan, and it pushed the actual
            plan cards below the fold. The `usage` fetch above is still needed and
            still runs: it is what identifies the viewer's own plan so that card
            renders a "Current plan" chip instead of another Subscribe button. */}

        <div className="bil-grid">
          {/* Placeholder cards while the plans fetch is in flight. Without
              them this grid is empty and the page collapses to a header, then
              springs to full height when the cards land. */}
          {plans.length === 0 && <PlanCardsSkeleton />}
          {plans.map((p) => {
            // Current-plan awareness: the paying user's own plan (known via
            // usage.plan) gets a non-interactive "Current plan" chip instead of
            // another Subscribe button.
            //
            // There is no longer a "featured" plan. The Pro card used to carry a
            // "Recommended" ribbon, the only gradient ring/glow and the only
            // gradient CTA, which left Max looking flat and unfinished beside it.
            // Both cards now get the identical ring, glow and gradient button
            // (billing.css `.bil-card` / `.bil-btn`), so nothing ranks them.
            const isCurrent = usage ? p.Name.toLowerCase() === usage.plan.toLowerCase() : false;
            const feats = (locale === "ar" ? p.FeaturesAR : p.FeaturesEN) || [];
            return (
              <div
                key={p.ID}
                className="bil-card"
                data-current={isCurrent || undefined}
              >
                <div className="bil-card-top">
                  <h2 className="bil-plan-name">{p.Name}</h2>
                  <span className="bil-interval">{p.Interval.toUpperCase()}</span>
                </div>
                <p className="bil-desc">{ar ? p.DescriptionAR : p.DescriptionEN}</p>
                <div className="bil-price-row">
                  <span className="bil-price">${(p.USD / 100).toFixed(0)}</span>
                  <span className="bil-per">/ {p.Interval === "month" ? (ar ? "شهريًا" : "mo") : p.Interval}</span>
                </div>
                <div className="bil-rule" />
                <ul className="bil-feats">
                  {feats.map((feat, i) => (
                    <li key={i} className="bil-feat">
                      <span className="bil-check"><Check /></span>
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
                <div className="bil-cta">
                  {isCurrent ? (
                    <span className="bil-btn--current">
                      <Check />
                      {ar ? "خطتك الحالية" : "Current plan"}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="bil-btn"
                      disabled={!providers.polar || busy === p.ID}
                      onClick={() => subscribe(p.ID)}
                    >
                      {busy === p.ID ? "…" : (ar ? "اشترك الآن" : "Subscribe")}
                    </button>
                  )}
                  {!providers.polar && (
                    <p className="bil-note">{ar ? "بوابة الدفع غير مُهيأة بعد." : "Checkout not configured yet."}</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <footer className="bil-trust">
          <span className="bil-trust-item">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />
            </svg>
            {ar ? "دفع آمن" : "Secure checkout"}
          </span>
          <span className="bil-trust-dot" aria-hidden="true" />
          <span className="bil-trust-item">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M20 6L9 17l-5-5" />
            </svg>
            {ar ? "إلغاء في أي وقت" : "Cancel anytime"}
          </span>
          <span className="bil-trust-dot" aria-hidden="true" />
          <span className="bil-trust-item">
            {ar ? "الدفع عبر Polar" : "Billed securely via Polar"}
          </span>
        </footer>
      </div>
    </div>
  );
}
