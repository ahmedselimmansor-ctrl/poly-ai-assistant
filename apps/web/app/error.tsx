"use client";
import { useEffect } from "react";
import { I } from "./icons";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // eslint-disable-next-line no-console
    console.error("Route error:", error);
  }, [error]);
  const ar = typeof document !== "undefined" && document.documentElement.lang === "ar";
  const isChunk =
    /ChunkLoadError|Loading chunk|dynamically imported module/i.test(error?.message || "") ||
    (error as { name?: string })?.name === "ChunkLoadError";
  const onRetry = () => {
    if (isChunk && typeof window !== "undefined") window.location.reload();
    else reset();
  };
  return (
    <div
      role="alert"
      className="ps-err-aurora"
      style={{
        position: "relative",
        padding: 24,
        margin: 24,
        borderRadius: 14,
        border: "1px solid var(--purple-line)",
        color: "var(--ink)",
        maxWidth: 640,
        overflow: "hidden",
      }}
    >
      <span className="ps-err-star" aria-hidden="true">{I.star}</span>
      <h2 style={{ position: "relative", margin: "10px 0 0", fontSize: 18, color: "var(--purple)" }}>
        {ar ? "حدث خطأ ما" : "Something broke"}
      </h2>
      <p style={{ position: "relative", margin: "8px 0 14px", color: "var(--ink-2)", fontSize: 13 }}>
        {ar
          ? "واجهت الصفحة خطأ غير متوقع. أعد المحاولة. بياناتك آمنة."
          : "The page hit an unexpected error. Retry below. Your data is safe."}
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="ps-err-cta"
        style={{
          position: "relative",
          minHeight: 44,
          padding: "12px 18px",
          borderRadius: 8,
          border: "1px solid transparent",
          cursor: "pointer",
          font: "inherit",
          fontSize: 13,
          fontWeight: 600,
        }}
      >
        {ar ? "إعادة المحاولة" : "Retry"}
      </button>
      <style>{`
        .ps-err-aurora {
          background:
            radial-gradient(600px 300px at 20% -10%, var(--purple-soft), transparent 60%),
            var(--purple-soft);
        }
        .ps-err-star { display: inline-block; width: 32px; height: 32px; animation: ps-err-spin 3.2s linear infinite, ps-err-breathe 1.6s ease-in-out infinite; }
        .ps-err-star svg { width: 100%; height: 100%; }
        .ps-err-cta { background: var(--grad-brand); color: var(--on-accent); }
        .ps-err-cta:hover { filter: brightness(1.06); }
        @keyframes ps-err-spin { to { transform: rotate(360deg); } }
        @keyframes ps-err-breathe { 0%, 100% { filter: drop-shadow(0 0 4px var(--purple-line)); } 50% { filter: drop-shadow(0 0 10px var(--purple-line)); } }
        @media (prefers-reduced-motion: reduce) {
          .ps-err-star { animation: ps-err-breathe 1.6s ease-in-out infinite; }
        }
      `}</style>
    </div>
  );
}
