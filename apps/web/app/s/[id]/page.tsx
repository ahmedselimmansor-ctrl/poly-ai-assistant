"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useUI } from "../../lib/ui-context";
import { AssistantMessage, type Citation } from "../../components/AssistantMessage";
import { share as shareApi } from "../../lib/api";
import SharedAnswerSkeleton from "./SharedAnswerSkeleton";

// /s/<id> — a public, read-only snapshot of one answer (P4 viral loop). Opens
// with NO account; "Remix in Poly AI Assistant" bounces the visitor into the home
// trial dashboard ("/"), and a CTA invites sign-up. Renders chrome-free
// (AppShell PUBLIC_ROUTE).
export default function SharedAnswerPage() {
  const { id } = useParams<{ id: string }>();
  const { locale } = useUI();
  const ar = locale === "ar";
  const [data, setData] = useState<{ title: string; content: string; citations?: Citation[] } | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setNotFound(false);
    setLoadError(false);
    shareApi.get(id)
      .then((d) => { if (!cancelled) setData({ title: d.title, content: d.content, citations: d.citations as Citation[] | undefined }); })
      .catch((e) => {
        if (cancelled) return;
        // Only a genuine 404/410 means the shared link is gone forever; any
        // other failure (network blip, 5xx, proxy 502/504, timeout) is
        // transient and offers a Retry rather than a permanent dead-end.
        const st = (e as { status?: number })?.status;
        if (st === 404 || st === 410) setNotFound(true);
        else setLoadError(true);
      });
    return () => { cancelled = true; };
  }, [id, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  const remixHref = "/";

  // WOW-21 — full re-skin of the #1 viral surface: aurora backdrop + masked
  // grid, a framed answer sheet (top-hairline gradient border), a gradient
  // CTA, and a gradient-clip wordmark (WOW-8c). All tokens re-theme for free.
  return (
    <div dir={ar ? "rtl" : "ltr"} className="share-aurora" style={{ position: "relative", display: "flex", flexDirection: "column", alignItems: "center", paddingBlock: "clamp(24px,6vw,40px)", paddingInline: "max(clamp(12px,4vw,20px), env(safe-area-inset-left)) max(clamp(12px,4vw,20px), env(safe-area-inset-right))", gap: 24 }}>
      <div className="share-rise" style={{ position: "relative", zIndex: 1, width: "100%", maxWidth: "clamp(280px, calc(100vw - 40px), 760px)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "clamp(8px, 2vw, 12px)" }}>
        <Link href="/" className="share-wordmark" style={{ fontFamily: "var(--mono)", fontSize: 11, letterSpacing: ".18em", textTransform: "uppercase", textDecoration: "none" }}>Poly AI Assistant</Link>
        <Link href="/signup" className="share-link" style={{ fontSize: 13, color: "var(--ink-2)", textDecoration: "none" }}>{ar ? "إنشاء حساب" : "Sign up"}</Link>
      </div>

      {notFound ? (
        <div style={{ position: "relative", zIndex: 1, width: "100%", maxWidth: "clamp(280px, calc(100vw - 40px), 760px)", textAlign: "center", color: "var(--ink-2)", marginTop: 40 }}>
          <h1 style={{ fontFamily: "var(--serif)", fontSize: "clamp(20px, 6vw, 28px)", color: "var(--ink)" }}>{ar ? "الصفحة غير موجودة" : "Not found"}</h1>
          <p>{ar ? "هذا الرابط منتهي أو غير صحيح." : "This shared link is invalid or expired."}</p>
          <Link href="/" style={{ color: "var(--cyan)" }}>{ar ? "جرّب Poly AI Assistant" : "Try Poly AI Assistant"}</Link>
        </div>
      ) : loadError ? (
        <div style={{ position: "relative", zIndex: 1, width: "100%", maxWidth: "clamp(280px, calc(100vw - 40px), 760px)", textAlign: "center", color: "var(--ink-2)", marginTop: 40 }}>
          <h1 style={{ fontFamily: "var(--serif)", fontSize: "clamp(20px, 6vw, 28px)", color: "var(--ink)" }}>{ar ? "تعذّر التحميل" : "Couldn't load"}</h1>
          <p>{ar ? "حدث خطأ مؤقت. حاول مرة أخرى." : "Something went wrong. Please try again."}</p>
          <button type="button" onClick={retry} className="share-cta" style={{ marginTop: 8, padding: "clamp(8px, 2vw, 10px) clamp(14px, 3vw, 22px)", fontSize: 14, fontWeight: 600, borderRadius: 12, border: "1px solid transparent", cursor: "pointer" }}>
            {ar ? "إعادة المحاولة" : "Retry"}
          </button>
        </div>
      ) : !data ? (
        <div role="status" aria-busy="true" style={{ position: "relative", zIndex: 1, width: "100%", display: "contents" }}>
          <SharedAnswerSkeleton chromeless />
        </div>
      ) : (
        <>
          <div className="share-rise" style={{ position: "relative", zIndex: 1, width: "100%", maxWidth: "clamp(280px, calc(100vw - 40px), 760px)", animationDelay: "80ms" }}>
            <div className="share-sheet">
              <div style={{ display: "flex", flexDirection: "column", gap: 6, textAlign: ar ? "right" : "left", marginBottom: data.title ? 14 : 0 }}>
                <span style={{ fontSize: 12, color: "var(--muted-2)" }}>{ar ? "إجابة مُشاركة من Poly AI Assistant" : "A shared Poly AI Assistant answer"}</span>
                {data.title && (
                  <h1 dir="auto" style={{ fontFamily: "var(--serif)", fontSize: "clamp(18px,5vw,36px)", lineHeight: 1.15, letterSpacing: "-0.02em", margin: 0, color: "var(--ink)", overflowWrap: "anywhere", wordBreak: "break-word" }}>{data.title}</h1>
                )}
              </div>
              <AssistantMessage content={data.content} citations={data.citations} />
            </div>
          </div>

          <div className="share-rise" style={{ position: "relative", zIndex: 1, width: "100%", maxWidth: "clamp(280px, calc(100vw - 40px), 760px)", marginTop: 12, display: "flex", gap: "clamp(8px, 2vw, 14px)", alignItems: "center", justifyContent: "center", flexWrap: "wrap", borderTop: "1px solid var(--border)", paddingTop: 22, animationDelay: "160ms" }}>
            <Link href={remixHref} className="share-cta" style={{ padding: "clamp(8px, 2vw, 10px) clamp(14px, 3vw, 22px)", fontSize: 14, fontWeight: 600, borderRadius: 12, border: "1px solid transparent", textDecoration: "none" }}>
              {ar ? "↻ جرّبها في Poly AI Assistant" : "↻ Remix in Poly AI Assistant"}
            </Link>
            <Link href="/signup" className="share-link" style={{ fontSize: 14, color: "var(--cyan)", textDecoration: "none" }}>
              {ar ? "أنشئ حساب مجاني" : "Create a free account"}
            </Link>
          </div>
        </>
      )}
      <style>{`
        .share-aurora {
          /* Moved off the inline style so both units can be declared (a React
             style object can't hold a duplicate key). 100vh alone is the LARGE
             viewport, so while the mobile URL bar is showing this page is taller
             than the visible area and a short shared answer picked up a phantom
             scroll/bounce. Same vh-then-dvh fallback as .auth-shell. */
          min-height: 100vh;
          min-height: 100dvh;
          background:
            radial-gradient(1100px 520px at 50% -6%, var(--cyan-soft), transparent 60%),
            radial-gradient(820px 460px at 88% 8%, var(--purple-soft), transparent 55%),
            var(--bg);
        }
        .share-aurora::before {
          content: "";
          position: absolute;
          inset: 0;
          z-index: 0;
          pointer-events: none;
          background-image:
            linear-gradient(var(--grid-line) 1px, transparent 1px),
            linear-gradient(90deg, var(--grid-line) 1px, transparent 1px);
          background-size: 56px 56px;
          -webkit-mask-image: radial-gradient(100% 100% at 50% 0%, #000 25%, transparent 90%);
          mask-image: radial-gradient(100% 100% at 50% 0%, #000 25%, transparent 90%);
        }
        .share-sheet {
          position: relative;
          border: 1px solid var(--border);
          border-radius: 20px;
          background: var(--panel-solid);
          padding: clamp(22px, 4vw, 40px);
          box-shadow: var(--shadow-lg);
        }
        .share-sheet::before {
          content: "";
          position: absolute;
          inset-block-start: 0;
          inset-inline: 20px;
          height: 1px;
          background: linear-gradient(90deg, transparent, var(--cyan-line) 30%, var(--purple-line) 70%, transparent);
        }
        .share-cta {
          background: var(--grad-brand);
          color: var(--on-accent);
          box-shadow: 0 6px 20px color-mix(in srgb, var(--purple) 30%, transparent);
          transition: transform .12s var(--ease-out, ease), filter .15s ease;
        }
        .share-cta:hover { transform: translateY(-1px); filter: brightness(1.06); }
        .share-wordmark {
          color: var(--cyan);
          background: linear-gradient(118deg, var(--cyan), var(--purple));
        }
        @supports ((-webkit-background-clip: text) or (background-clip: text)) {
          .share-wordmark {
            -webkit-background-clip: text;
            background-clip: text;
            -webkit-text-fill-color: transparent;
            color: transparent;
          }
          [dir="rtl"] .share-wordmark { background: linear-gradient(242deg, var(--cyan), var(--purple)); -webkit-background-clip: text; background-clip: text; }
        }
        .share-rise { animation: share-rise-kf .5s var(--ease-out, ease) both; }
        @keyframes share-rise-kf { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
        @media (prefers-reduced-motion: reduce) {
          .share-rise { animation: none; }
        }
        @media (max-width: 640px) {
          .share-wordmark {
            display: inline-flex;
            align-items: center;
            min-height: 44px;
          }
          .share-link {
            display: inline-flex;
            align-items: center;
            min-height: 44px;
            padding-inline: 4px;
          }
          .share-cta {
            min-height: 44px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
          }
        }
      `}</style>
    </div>
  );
}
