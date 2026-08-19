"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

// WOW-13 — mirror return/page.tsx's locale detection so an RTL abandoner
// (checkout cancelled mid-flow) stays in their own language instead of
// falling back to hardcoded English at the one moment they're already
// leaving with friction.
export default function CancelPage() {
  const [locale, setLocale] = useState<"en" | "ar">("en");
  useEffect(() => {
    setLocale((document.documentElement.lang as "en" | "ar") || "en");
  }, []);
  const ar = locale === "ar";
  return (
    <div dir={ar ? "rtl" : "ltr"} style={{ minHeight: "100dvh", display: "flex", alignItems: "center", justifyContent: "center", padding: "24px max(24px, env(safe-area-inset-right)) calc(24px + env(safe-area-inset-bottom)) max(24px, env(safe-area-inset-left))" }}>
      <div style={{ maxWidth: 480, background: "var(--panel-solid)", border: "1px solid var(--border)", borderRadius: 20, padding: "clamp(16px, 6vw, 32px)", textAlign: "center", boxShadow: "var(--shadow-lg)" }}>
        <div
          style={{
            width: 72, height: 72, borderRadius: "50%", margin: "0 auto 16px",
            background: "var(--surface-2)", border: "1px solid var(--border-strong)",
            display: "grid", placeItems: "center", color: "var(--muted)",
          }}
          aria-hidden="true"
        >
          <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </div>
        <h1 style={{ margin: 0, fontFamily: ar ? "var(--ar-serif)" : "var(--serif)", fontSize: "clamp(24px, 8vw, 36px)", color: "var(--ink)" }}>
          {ar ? "تم إلغاء الدفع" : "Payment cancelled"}
        </h1>
        <p style={{ color: "var(--muted)", marginTop: 16 }}>
          {ar ? "لم يتم خصم أي مبلغ. يمكنك المحاولة مرة أخرى من صفحة الفوترة." : "No charge was made. You can try again from the billing page."}
        </p>
        <Link href="/billing" style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", minHeight: 44, marginTop: 16, background: "var(--grad-brand)", color: "var(--on-accent)", border: "1px solid transparent", borderRadius: 10, padding: "12px 16px", fontWeight: 600, boxShadow: "0 8px 22px -10px var(--cyan)" }}>
          {ar ? "العودة إلى الخطط" : "Back to plans"}
        </Link>
      </div>
    </div>
  );
}
