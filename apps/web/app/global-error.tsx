"use client";

import { I } from "./icons";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  let locale = "en";
  try {
    if (typeof localStorage !== "undefined") locale = localStorage.getItem("aiworkspace:locale") || "en";
  } catch {
    // localStorage may be unavailable (private mode / SSR) — fall back to "en".
  }
  void error;
  const ar = locale === "ar";
  return (
    <html lang={locale} dir={ar ? "rtl" : "ltr"}>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
      </head>
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "var(--bg, #0b0a13)",
          color: "var(--ink, #fff)",
          fontFamily: "var(--sans, system-ui, sans-serif)",
        }}
      >
        <div role="alert" style={{ padding: 24, maxWidth: 480, textAlign: "center" }}>
          <span aria-hidden="true" style={{ display: "inline-block", width: 32, height: 32, marginBottom: 8 }}>{I.star}</span>
          <h2 style={{ fontSize: 20, margin: "0 0 8px" }}>Poly AI Assistant</h2>
          <p style={{ fontSize: 14, opacity: 0.8, margin: "0 0 16px" }}>
            {ar
              ? "حدث خطأ غير متوقع. حاول إعادة تحميل الصفحة."
              : "An unexpected error occurred. Try reloading the page."}
          </p>
          <button
            type="button"
            onClick={() => {
              if (typeof window !== "undefined") window.location.reload();
              else reset();
            }}
            style={{
              minHeight: 44,
              padding: "12px 18px",
              borderRadius: 8,
              border: "1px solid var(--purple-line, #6d5efc)",
              background: "transparent",
              color: "var(--ink, #fff)",
              cursor: "pointer",
              fontSize: 14,
            }}
          >
            {ar ? "إعادة تحميل" : "Reload"}
          </button>
        </div>
      </body>
    </html>
  );
}
