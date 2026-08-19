"use client";

import { usePathname } from "next/navigation";
import { Skel, SkelText } from "../components/Skeleton";

// Route-level loading skeleton for the marketing surface (English + the /ar
// mirror, which re-exports this). These routes are server-rendered and mostly
// static so the fallback is short-lived, but it must never draw app chrome (it
// renders inside the marketing layout, which AppShell already excludes from the
// sidebar) and it must be correct under RTL.
//
// Three real page shapes, so three branches. `usePathname()` is safe in a
// loading.tsx — unlike useSearchParams() it needs no Suspense boundary of its
// own, which is just as well since a loading.tsx IS one and cannot be wrapped.
//
//   LEGAL   privacy · terms · refund · account-deletion
//           `.mkt-hero--legal` (eyebrow · h1 · "last updated") then
//           `.mkt-legal-shell` = a 220px sticky TOC rail + a `.mkt-doc-card`.
//   ARTICLE the detail pages under a listing: models/<slug>, use-cases/<slug>.
//           Hero, prose, then a related-cards grid.
//   LISTING everything else — product, pricing, models, use-cases, about,
//           company, download, and the /ar index: hero + card grid.
//
// The LEGAL set is enumerated, not inferred. The previous version tested
// `norm[0] === "legal"`, and there is no /legal route in this app (verified
// against the page.tsx tree) — so that branch was dead and all four legal pages
// fell through to the LISTING shape, replacing a left-aligned legal hero and one
// tall document card with a centred hero and six cards. That is a full-page
// reflow, on the four pages a visitor is most likely to arrive at cold.
const LEGAL = new Set(["privacy", "terms", "refund", "account-deletion"]);

const srOnly = (
  <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" }}>
    Loading…
  </span>
);

/** Eyebrow chip → big serif h1 → sub. Shared by the legal + article heroes. */
function Hero({ h1w = "min(560px, 90%)" }: { h1w?: string }) {
  return (
    <>
      <Skel variant="chip" w={110} style={{ marginBlockEnd: 14 }} />
      {/* Render the REAL h1 rather than re-declaring its type scale inline.
          This module is re-exported by app/ar/loading.tsx for the whole Arabic
          tree, and marketing.css:328-331 gives Arabic a different heading:
          clamp(42px, 7vw, 72px)/1.3 against the Latin clamp(38px, 6.4vw, 64px)/1.05.
          A hardcoded Latin clamp reserved 64 × 1.05 = 67.2px where Arabic really
          needs 72 × 1.3 = 93.6px — 26px short per heading on every Arabic legal
          and article hero. Letting the class own the scale means one
          implementation serves both directions, which is the same technique the
          artifacts, settings, billing and admin skeletons use. */}
      <h1 className="mkt-h1" style={{ margin: "0 0 10px" }}>
        <Skel
          variant="title"
          className="lg"
          w={h1w}
          h="0.72em"
          style={{ display: "inline-block", verticalAlign: "baseline" }}
        />
      </h1>
      <Skel variant="line" w={220} h={13} style={{ marginBlockEnd: 22 }} />
    </>
  );
}

export default function MarketingLoading() {
  const pathname = usePathname() || "";
  const segs = pathname.split("/").filter(Boolean);
  // Normalise the /ar prefix so the segment count (and the LEGAL lookup) mean
  // the same thing on both trees.
  const norm = segs[0] === "ar" ? segs.slice(1) : segs;
  const head = norm[0] || "";

  if (LEGAL.has(head)) {
    return (
      <div role="status" aria-busy="true">
        {srOnly}
        <section className="mkt-section mkt-hero mkt-hero--legal">
          <div className="mkt-wrap">
            <Hero h1w="min(420px, 80%)" />
          </div>
        </section>
        <section className="mkt-section" style={{ paddingTop: 0 }}>
          <div className="mkt-wrap">
            {/* .mkt-legal-shell is `grid-template-columns: 220px 1fr` and
                collapses to 1fr at ≤900px, where the TOC becomes a disclosure
                card — reuse the real classes so both states come for free, and
                so the rail lands on the correct side under dir="rtl". */}
            <div className="mkt-legal-shell">
              <aside className="mkt-toc" aria-hidden="true">
                <div className="skel-stack" style={{ gap: 6, width: "100%" }}>
                  {["78%", "92%", "64%", "86%", "70%", "88%"].map((w, i) => (
                    <Skel key={i} variant="line" w={w} h={14} />
                  ))}
                </div>
              </aside>
              <div className="mkt-doc-card" aria-hidden="true">
                <div className="skel-stack" style={{ gap: 22 }}>
                  {[0, 1, 2].map((i) => (
                    <div className="skel-stack" key={i} style={{ gap: 10 }}>
                      <Skel variant="title" w="46%" h={22} />
                      <SkelText lines={6} />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    );
  }

  // A DETAIL page is any second segment under a listing index; /pricing has no
  // detail pages so it never qualifies.
  const isArticle = norm.length >= 2 && head !== "pricing";

  if (isArticle) {
    return (
      <div role="status" aria-busy="true">
        {srOnly}
        <section className="mkt-section mkt-hero">
          {/* Full .mkt-wrap width (max-width: var(--content-wide)), matching the
              real models/<slug> + use-cases/<slug> heroes. The old 820px cap
              here was narrower than every page it stood in for. */}
          <div className="mkt-wrap">
            <Hero />
          </div>
        </section>
        <section className="mkt-section" style={{ paddingTop: 0 }}>
          <div className="mkt-wrap">
            <SkelText lines={10} />
            {/* Related — 3 cards */}
            <div className="skel-stack" style={{ gap: 12, marginBlockStart: 28 }}>
              <Skel variant="line" w={160} h={14} />
              <div className="mkt-grid mkt-grid--3">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="mkt-card" aria-hidden="true" style={{ minHeight: 150, gap: 10 }}>
                    <Skel w={40} h={40} r={10} style={{ marginBlockEnd: 8 }} />
                    <Skel variant="title" w="60%" h={18} />
                    <Skel variant="line" w="100%" />
                    <Skel variant="line" w="80%" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      </div>
    );
  }

  // Listing: hero + responsive card grid.
  return (
    <div role="status" aria-busy="true">
      {srOnly}
      <section className="mkt-section mkt-hero">
        <div className="mkt-wrap mkt-center">
          <div className="skel-stack" style={{ alignItems: "center", gap: 18 }}>
            <Skel variant="chip" w={150} />
            <div className="skel-stack" style={{ alignItems: "center", gap: 12, width: "100%" }}>
              <Skel variant="title" className="lg" w="min(620px, 90%)" h={46} />
              <Skel variant="title" className="lg" w="min(440px, 70%)" h={46} />
            </div>
            <div className="skel-stack" style={{ alignItems: "center", gap: 10, width: "100%", maxWidth: 600, marginBlockStart: 4 }}>
              <Skel variant="line" className="lg" w="92%" />
              <Skel variant="line" className="lg" w="78%" />
            </div>
            <div className="skel-row" style={{ justifyContent: "center", marginBlockStart: 16, flexWrap: "wrap" }}>
              <Skel variant="btn" w={140} />
              <Skel variant="btn" w={140} />
            </div>
            <Skel variant="line" className="sm" w={260} style={{ marginBlockStart: 10 }} />
          </div>
        </div>
      </section>

      <section className="mkt-section" style={{ paddingTop: 0 }}>
        <div className="mkt-wrap">
          <Skel variant="title" w={200} style={{ marginBlockEnd: 16 }} />
          <div className="mkt-grid">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="mkt-card" aria-hidden="true" style={{ minHeight: 184, gap: 10 }}>
                <Skel w={44} h={44} r={11} style={{ marginBlockEnd: 10 }} />
                <Skel variant="title" w="62%" h={20} />
                <Skel variant="line" w="100%" />
                <Skel variant="line" w="84%" />
                <Skel variant="chip" w={90} style={{ marginBlockStart: "auto" }} />
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
