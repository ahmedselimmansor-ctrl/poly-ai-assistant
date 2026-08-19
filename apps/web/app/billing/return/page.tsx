"use client";

import { useEffect, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";

function Inner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const checkoutId = searchParams.get("checkout_id");
  const [locale, setLocale] = useState<"en" | "ar">("en");

  useEffect(() => {
    setLocale((document.documentElement.lang as "en" | "ar") || "en");
  }, []);

  // Polar redirects here after a successful hosted checkout
  // (success_url = /billing/return?checkout_id={CHECKOUT_ID}). The actual
  // plan upgrade happens server-side from the verified `order.paid` Standard
  // Webhook — this page is just a branded confirmation, so there's nothing to
  // capture or poll here.
  return (
    <div style={{ minHeight: "100dvh", display: "flex", alignItems: "center", justifyContent: "center", padding: "24px max(24px, env(safe-area-inset-right)) calc(24px + env(safe-area-inset-bottom)) max(24px, env(safe-area-inset-left))" }}>
      <div style={{ position: "relative", maxWidth: 480, background: "var(--panel-solid)", border: "1px solid var(--border)", borderRadius: 20, padding: "clamp(16px, 6vw, 32px)", textAlign: "center", boxShadow: "var(--shadow-lg)", overflow: "hidden" }}>
        <div aria-hidden="true" style={{ position: "absolute", inset: 0, background: "radial-gradient(600px 400px at 50% 0%, color-mix(in srgb, var(--cyan) 14%, transparent), transparent 70%)", pointerEvents: "none" }} />
        {/* WOW-13 — branded checkmark medallion replaces the raw ✅ emoji (which
            renders green/blue differently per OS at the highest-emotion moment
            in the funnel). A stroked check draws on via stroke-dashoffset. */}
        <div
          style={{
            position: "relative", width: 72, height: 72, borderRadius: "50%", margin: "0 auto 16px",
            background: "var(--grad-brand)", display: "grid", placeItems: "center",
            boxShadow: "0 12px 40px color-mix(in srgb, var(--cyan) 40%, transparent)",
          }}
        >
          <svg viewBox="0 0 32 32" width="34" height="34" fill="none" aria-hidden="true">
            <path
              d="M8 17l5.5 5.5L24 10"
              stroke="var(--on-accent)"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="billing-return-check"
            />
          </svg>
        </div>
        <h1 className="billing-return-title" style={{ position: "relative", margin: 0, fontFamily: "var(--serif)", fontSize: "clamp(24px, 8vw, 36px)", color: "var(--ink)" }}>
          {locale === "ar" ? "تم استلام الدفع" : "Payment received"}
        </h1>
        <p style={{ color: "var(--muted)", marginTop: 16 }}>
          {locale === "ar"
            ? "شكرًا لك! يتم الآن تفعيل خطتك وقد يستغرق ذلك لحظة. إذا لم تتحدّث الخطة فورًا، حدّث الصفحة بعد قليل."
            : "Thank you! Your plan is being activated — this may take a moment. If it doesn't update right away, refresh shortly."}
        </p>
        {checkoutId ? (
          <p style={{ color: "var(--muted)", marginTop: 8, fontSize: 12, opacity: 0.7 }}>
            {locale === "ar" ? "مرجع الدفع: " : "Checkout reference: "}
            <code style={{ fontFamily: "var(--mono, monospace)", overflowWrap: "anywhere", wordBreak: "break-all" }}>{checkoutId}</code>
          </p>
        ) : null}
        <button
          onClick={() => router.push("/")}
          style={{ position: "relative", marginTop: 16, background: "var(--grad-brand)", color: "var(--on-accent)", border: "1px solid transparent", borderRadius: 10, padding: "12px 16px", minHeight: 44, cursor: "pointer", fontWeight: 600, boxShadow: "0 8px 22px -10px var(--cyan)" }}
        >
          {locale === "ar" ? "العودة إلى لوحة التحكم" : "Back to dashboard"}
        </button>
        <style>{`
          .billing-return-check {
            stroke-dasharray: 24;
            stroke-dashoffset: 24;
            animation: billing-return-draw .5s cubic-bezier(.22,1,.36,1) .15s forwards;
          }
          .billing-return-title { animation: billing-return-rise .5s cubic-bezier(.22,1,.36,1) both; }
          @keyframes billing-return-draw { to { stroke-dashoffset: 0; } }
          @keyframes billing-return-rise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
          @media (prefers-reduced-motion: reduce) {
            .billing-return-check { animation: none; stroke-dashoffset: 0; }
            .billing-return-title { animation: none; }
          }
        `}</style>
      </div>
    </div>
  );
}

export default function ReturnPage() {
  return (
    <Suspense fallback={<div />}>
      <Inner />
    </Suspense>
  );
}
