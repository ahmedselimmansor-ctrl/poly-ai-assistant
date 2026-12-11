"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { I } from "./icons";

export default function NotFound() {
  // Match the pre-paint locale convention (ui-context persists the raw string
  // under "aiworkspace:locale", read in layout.tsx's PRE_PAINT_SCRIPT). Default to
  // "en" pre-mount to avoid a flash.
  const [ar, setAr] = useState(false);
  useEffect(() => {
    try {
      setAr(localStorage.getItem("aiworkspace:locale") === "ar");
    } catch {
      // localStorage unavailable — keep the "en" default.
    }
  }, []);
  const t = ar
    ? {
        code: "404",
        title: "الصفحة غير موجودة",
        body: "تعذر العثور على الصفحة التي تبحث عنها.",
        home: "العودة إلى الرئيسية",
      }
    : {
        code: "404",
        title: "Page not found",
        body: "We couldn’t find the page you were looking for.",
        home: "Back to home",
      };
  return (
    <main
      role="main"
      className="ps-404-aurora"
      style={{
        position: "relative",
        minHeight: "60vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "48px 24px",
        fontFamily: "var(--sans)",
        color: "var(--ink)",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          position: "relative",
          zIndex: 1,
          maxWidth: 420,
          width: "100%",
          textAlign: "center",
          background: "var(--panel-solid)",
          border: "1px solid var(--border)",
          borderRadius: 18,
          padding: "40px 28px",
          boxShadow: "var(--shadow-lg)",
        }}
      >
        <span className="ps-404-star" aria-hidden="true">{I.star}</span>
        <div className="ps-404-code" style={{ fontSize: "clamp(64px, 12vw, 120px)", lineHeight: 1, margin: "12px 0 4px" }}>{t.code}</div>
        <h1 style={{ fontSize: 24, margin: "0 0 10px", fontFamily: ar ? "var(--ar-serif)" : "var(--serif, var(--sans))" }}>{t.title}</h1>
        <p style={{ margin: "0 0 24px", color: "var(--muted)" }}>{t.body}</p>
        <Link
          href="/"
          className="ps-404-cta"
          style={{
            display: "inline-block",
            minHeight: 44,
            padding: "12px 18px",
            borderRadius: 12,
            textDecoration: "none",
            fontWeight: 600,
          }}
        >
          {t.home}
        </Link>
      </div>
      <style>{`
        .ps-404-aurora::before {
          content: "";
          position: absolute;
          inset: 0;
          z-index: 0;
          pointer-events: none;
          background:
            radial-gradient(700px 420px at 50% -10%, var(--cyan-soft), transparent 60%),
            radial-gradient(520px 360px at 90% 100%, var(--purple-soft), transparent 60%);
        }
        .ps-404-star { display: inline-block; width: 36px; height: 36px; animation: ps-404-spin 3.2s linear infinite, ps-404-breathe 1.6s ease-in-out infinite; }
        .ps-404-star svg { width: 100%; height: 100%; }
        .ps-404-code {
          font-family: var(--serif);
          font-weight: 400;
          color: var(--ink);
        }
        @supports ((-webkit-background-clip: text) or (background-clip: text)) {
          .ps-404-code {
            background: linear-gradient(118deg, var(--ink), var(--cyan) 60%, var(--purple));
            -webkit-background-clip: text;
            background-clip: text;
            -webkit-text-fill-color: transparent;
            color: transparent;
          }
        }
        [dir="rtl"] .ps-404-code { font-family: var(--ar-serif); }
        .ps-404-cta { background: var(--grad-brand); color: var(--on-accent); }
        .ps-404-cta:hover { filter: brightness(1.06); }
        @keyframes ps-404-spin { to { transform: rotate(360deg); } }
        @keyframes ps-404-breathe { 0%, 100% { filter: drop-shadow(0 0 4px var(--cyan-line)); } 50% { filter: drop-shadow(0 0 10px var(--cyan-line)); } }
        @media (prefers-reduced-motion: reduce) {
          .ps-404-star { animation: ps-404-breathe 1.6s ease-in-out infinite; }
        }
      `}</style>
    </main>
  );
}
