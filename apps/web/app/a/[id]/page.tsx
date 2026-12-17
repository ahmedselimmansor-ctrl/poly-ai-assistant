"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useUI } from "../../lib/ui-context";
import { InlineArtifact } from "../../components/InlineArtifact";
import { safeUrlTransform } from "../../lib/url-transform";
import { artifacts as artifactsApi, type SharedArtifact } from "../../lib/api";
import { PublicArtifactSheetSkeleton } from "./PublicArtifactSkeleton";
import "../../artifacts/artifacts.css";

// /a/<shareId> — the PUBLIC, capability-URL view of one shared artifact.
// Sibling of /s/<id> (the shared-answer snapshot) and built the same way: a
// client component that fetches by id and renders with NO account. There is no
// useAuth() here and not one call to an authenticated endpoint — the only
// request is GET /api/artifacts/shared/<shareId>, which the backend scopes by
// share_id alone and which returns no user_id / chatId / version list.
//
// html + svg render through InlineArtifact — i.e. the SAME hardened,
// null-origin iframe the chat and the canvas use (sandbox="allow-scripts" with
// NO allow-same-origin, plus the document CSP from lib/artifact-frame). This
// page adds no renderer of its own for them.

// SharedArtifact (from lib/api) is the PUBLIC projection — id/title/kind/
// language/code/version/createdAt only. No user_id, no chatId, no version list;
// typing against it here means a server that ever over-returned still wouldn't
// leak into this page's rendering.

// Markdown ("document") + highlighted source ("code") both come from
// react-markdown; it and the highlighter are lazy so an html/svg share — the
// common case — never downloads them. ssr:false: this subtree is client-only.
const Md = dynamic(
  async () => {
    const [{ default: ReactMarkdown }, { default: remarkGfm }, { default: rehypeHighlight }] = await Promise.all([
      import("react-markdown"),
      import("remark-gfm"),
      import("rehype-highlight"),
    ]);
    function MdInner({ content }: { content: string }) {
      return (
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          // Same options AssistantMessage uses: detect unlabeled fences, and
          // never throw on a language highlight.js doesn't know.
          rehypePlugins={[[rehypeHighlight, { detect: true, ignoreMissing: true }]]}
          urlTransform={safeUrlTransform}
          components={{
            // Model-authored links render as INERT host chips, never anchors —
            // a public page must not become a way to attribute a phishing
            // destination to us. Mirrors CanvasDrawer's document view.
            a: ({ href, children }) =>
              href && /^https?:/i.test(href)
                ? <span className="art-doc-cite">{hostOf(href) || children}</span>
                : <span>{children}</span>,
            // The fenced block reuses the chat's code surface (.md-code +
            // the .md-code-wrap-scoped hljs token colours).
            pre: ({ children }) => <pre className="md-code" dir="ltr">{children}</pre>,
            table: ({ children }) => <div className="art-doc-table"><table>{children}</table></div>,
            p: ({ children }) => <p dir="auto">{children}</p>,
            li: ({ children }) => <li dir="auto">{children}</li>,
            td: ({ children }) => <td dir="auto">{children}</td>,
            th: ({ children }) => <th dir="auto">{children}</th>,
            h1: ({ children }) => <h1 dir="auto">{children}</h1>,
            h2: ({ children }) => <h2 dir="auto">{children}</h2>,
            h3: ({ children }) => <h3 dir="auto">{children}</h3>,
            h4: ({ children }) => <h4 dir="auto">{children}</h4>,
            h5: ({ children }) => <h5 dir="auto">{children}</h5>,
            h6: ({ children }) => <h6 dir="auto">{children}</h6>,
            blockquote: ({ children }) => <blockquote dir="auto">{children}</blockquote>,
          }}
        >
          {content}
        </ReactMarkdown>
      );
    }
    return MdInner;
  },
  { ssr: false },
);

function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; }
}

// Wrap a source file in a fence long enough to survive backticks inside it.
function fence(code: string, language: string): string {
  let longest = 0;
  for (const run of code.match(/`+/g) || []) longest = Math.max(longest, run.length);
  const ticks = "`".repeat(Math.max(3, longest + 1));
  return `${ticks}${(language || "").replace(/[^\w+#.-]/g, "")}\n${code}\n${ticks}`;
}

export default function PublicArtifactPage() {
  const { id } = useParams<{ id: string }>();
  const { locale } = useUI();
  const ar = locale === "ar";

  const [data, setData] = useState<SharedArtifact | null>(null);
  const [gone, setGone] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setGone(false);
    setLoadError(false);
    // The ONLY request this page makes. artifacts.shared() hits the public
    // GET /api/artifacts/shared/<shareId>, which the backend scopes by share_id
    // alone — no session is read, and a logged-out visitor gets the identical
    // response. Nothing else here touches an authenticated endpoint.
    artifactsApi.shared(id)
      .then((d) => { if (!cancelled) setData(d); })
      .catch((e) => {
        if (cancelled) return;
        // 403/404/410 = revoked, never shared, or a bad id → a permanent, clean
        // dead end. Anything else (5xx, proxy 502/504, timeout, offline) is
        // transient and gets a Retry instead of a false "link is gone".
        const st = (e as { status?: number })?.status;
        if (st === 404 || st === 410 || st === 403) setGone(true);
        else setLoadError(true);
      });
    return () => { cancelled = true; };
  }, [id, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  const fenced = useMemo(
    () => (data && data.kind === "code" ? fence(data.code, data.language) : ""),
    [data],
  );

  const title = data?.title || (ar ? "بدون عنوان" : "Untitled");

  return (
    <div className="art-public" dir={ar ? "rtl" : "ltr"}>
      <div className="art-public-inner art-public-bar">
        <Link href="/" className="art-public-mark">Poly AI Assistant</Link>
        <Link href="/signup" className="art-public-cta">{ar ? "إنشاء حساب" : "Sign up"}</Link>
      </div>

      {gone ? (
        <div className="art-public-inner">
          <div className="art-public-state">
            <h1>{ar ? "لم يعد هذا الرابط متاحًا" : "This link is no longer available"}</h1>
            <p>
              {ar
                ? "ربما أوقف صاحب العمل المشاركة، أو أن الرابط غير صحيح."
                : "The owner may have stopped sharing it, or the link is incorrect."}
            </p>
            <Link href="/" className="art-empty-cta">{ar ? "جرّب Poly AI Assistant" : "Try Poly AI Assistant"}</Link>
          </div>
        </div>
      ) : loadError ? (
        <div className="art-public-inner">
          <div className="art-public-state">
            <h1>{ar ? "تعذّر التحميل" : "Couldn't load this"}</h1>
            <p>{ar ? "حدث خطأ مؤقت. حاول مرة أخرى." : "Something went wrong. Please try again."}</p>
            <button type="button" className="art-empty-cta" onClick={retry}>
              {ar ? "إعادة المحاولة" : "Retry"}
            </button>
          </div>
        </div>
      ) : !data ? (
        // The shaped sheet, not a centred spinner. loading.tsx never renders
        // for this route — the page is a client component that fetches in an
        // effect, so it does not suspend — which meant the shaped skeleton was
        // shown for an instant during navigation and then REPLACED by a spinner
        // of a completely different shape. Sharing the sheet keeps one
        // placeholder from first paint to content, and it is the same geometry
        // the loaded page uses, so nothing jumps when the artifact lands.
        <div role="status" aria-busy="true">
          <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" }}>
            {ar ? "جارٍ التحميل…" : "Loading…"}
          </span>
          <PublicArtifactSheetSkeleton />
        </div>
      ) : (
        <>
          <div className="art-public-inner">
            <div className="art-public-sheet">
              <div className="art-public-head">
                <span className="art-public-kicker">{ar ? "عمل مُشارَك من Poly AI Assistant" : "A shared Poly AI Assistant artifact"}</span>
                <h1 className="art-public-title" dir="auto">{title}</h1>
              </div>
              <div className="art-public-body">
                {data.kind === "html" || data.kind === "svg" ? (
                  // REUSED renderer: sandbox="allow-scripts", null origin, no
                  // allow-same-origin, document CSP from lib/artifact-frame.
                  <InlineArtifact code={data.code} kind={data.kind} title={data.title} locale={locale} />
                ) : data.kind === "document" ? (
                  <div className="art-doc" dir="auto"><Md content={data.code} /></div>
                ) : (
                  <div className="md-body art-code-host">
                    <figure className="md-code-wrap">
                      {data.language ? (
                        <figcaption className="md-code-head" dir="ltr">
                          <span className="md-code-lang">{data.language}</span>
                        </figcaption>
                      ) : null}
                      <Md content={fenced} />
                    </figure>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="art-public-inner art-public-foot">
            <span>{ar ? "صُنع باستخدام" : "Made with"}</span>
            <Link href="/">Poly AI Assistant</Link>
          </div>
        </>
      )}
    </div>
  );
}
