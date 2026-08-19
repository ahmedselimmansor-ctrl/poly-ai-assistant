import { Fragment } from "react";
import { Skel } from "../components/Skeleton";
// loading.tsx renders this before the page chunk (the other importer) has
// evaluated, so the placeholder needs the stylesheet itself or it paints
// unstyled for exactly the window it exists to cover. Webpack dedupes it.
import "./billing.css";

/**
 * Skeleton mirror of the Billing page (app/billing/page.tsx).
 *
 * The previous version described a page that no longer exists: a centered
 * column with a "usage this month" progress strip and FOUR plan cards in an
 * uncapped repeat(4) grid. Today the page is `.bil-page` — aurora, a sticky
 * back chip, a centered header (kicker + serif title + sub), exactly TWO plan
 * cards in `.bil-grid` (max-width 720px, margin-inline auto), and a trust
 * footer. Every one of those was a visible jump on arrival, and the usage strip
 * was a ghost: the credit dial was deleted from the page along with all of its
 * CSS, so the skeleton was reserving ~60px for something that never lands.
 *
 * TWO cards, not a placeholder count: the plan list is server-owned and is
 * exactly Pro + Max (backend/internal/payments/plans.go). Their checklists are
 * 3 and 5 items, and `.bil-grid` is `align-items: stretch`, so the taller (Max)
 * card sets the row height — mirroring 3/5 rather than 4/4 lands that height.
 *
 * TECHNIQUE: each shimmer sits inside the REAL class it stands in for, so
 * billing.css's breakpoints govern the placeholder (the ≤560px block drops
 * .bil-grid to one column, hides .bil-trust-dot and bumps .bil-desc/.bil-feat
 * to 13.5px; ≤880px floors .bil-back at 44px). Where a real rule paints a
 * `background` shorthand — .bil-back, .bil-btn — it outranks .skel's
 * background-image (billing.css loads after tokens.css) and would cancel the
 * shimmer, so those classes go on a WRAPPER whose paint is zeroed and whose box
 * metrics survive; the <Skel> inside supplies the shimmer.
 *
 * AppShell renders no sidebar on /billing, so nothing here draws one.
 * No hooks → safe in the server-component route `loading.tsx`.
 */

/** Zeroes a real control's paint while keeping its box metrics + breakpoints. */
const BARE = { padding: 0, border: 0, background: "none", boxShadow: "none" } as const;

export default function BillingSkeleton() {
  return (
    <div className="bil-page" role="status" aria-busy="true">
      <span className="sr-only">Loading plans…</span>

      {/* The ambient aurora is pure decoration with no layout cost, and it is
          what makes the loading frame read as *this* page rather than a blank
          one — without it the backdrop visibly lights up when content lands. */}
      <div className="bil-aurora" aria-hidden="true"><span /><span /><span /></div>

      <div className="bil-top" aria-hidden="true">
        {/* .bil-back is height:40px, floored to 44px ≤880px where it is the only
            way off this page (no sidebar, no hamburger). alignSelf:stretch lets
            the shimmer fill whichever of the two the breakpoint chose. */}
        <span className="bil-back" style={{ ...BARE, backdropFilter: "none", width: 96 }}>
          <Skel w="100%" r={12} style={{ alignSelf: "stretch" }} />
        </span>
      </div>

      <div className="bil-inner" aria-hidden="true">
        <header className="bil-head">
          {/* .bil-kicker — the class supplies the 11px tracked-caps context the
              `1.2em` line box is measured against. */}
          <span className="bil-kicker">
            <Skel variant="line" w={132} h="1.2em" />
          </span>
          {/* Real <h1 class="bil-title"> so the serif clamp(32px, 6vw, 46px)
              sets the line box; the bar inside is drawn at cap height. */}
          <h1 className="bil-title">
            <Skel w="min(320px, 72vw)" h="0.7em" r={10} style={{ display: "inline-block", verticalAlign: "middle" }} />
          </h1>
          {/* .bil-sub is a 46ch max, 14.5/1.55 paragraph — two lines in practice. */}
          <p className="bil-sub" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, width: "min(46ch, 100%)" }}>
            <Skel variant="line" w="100%" h="1.55em" />
            <Skel variant="line" w="72%" h="1.55em" />
          </p>
        </header>

        {/* The "Usage this month" dial is NOT drawn here — it was removed from
            the page (billing.css:139-144 removed its rules with it). */}

        <div className="bil-grid">
          <PlanCardSkeleton feats={3} />
          <PlanCardSkeleton feats={5} />
        </div>

        <footer className="bil-trust">
          {/* Three items separated by two dots — the dots are hidden ≤560px by
              billing.css, so the row rewraps on a phone exactly as the real one
              does. Items 1 and 2 carry a leading glyph; the third is text only. */}
          {[0, 1, 2].map((i) => (
            <Fragment key={i}>
              {i > 0 && <span className="bil-trust-dot" />}
              <span className="bil-trust-item">
                {i < 2 && <Skel variant="circle" w={15} h={15} />}
                <Skel variant="line" w={i === 2 ? 128 : 96} h="1.2em" />
              </span>
            </Fragment>
          ))}
        </footer>
      </div>
    </div>
  );
}

/**
 * One `.bil-card` placeholder. Mirrors the real card's parts in order: name +
 * interval, description, price row, rule, feature checklist, CTA. The card's
 * own gradient ring / glow / padding come from .bil-card, so it is the same box
 * as the one that replaces it at every breakpoint.
 */
// The two cards on their own, for page.tsx's OWN empty-grid state — which is
// the loading state users actually get. loading.tsx is never reached here: the
// page is a client component that fetches plans in an effect, so it does not
// suspend, and until the fetch lands `plans` is [] and `.bil-grid` renders
// nothing at all. Measured, that empty grid ran 71.6% short of the loaded page
// at 375px and 54.6% short at 1280px — the single worst mismatch in the app.
// Two cards because there are exactly two purchasable plans (pro, max); Free
// is not sold here. See billing/plans.go.
export function PlanCardsSkeleton() {
  return (
    <>
      <PlanCardSkeleton feats={3} />
      <PlanCardSkeleton feats={5} />
    </>
  );
}

function PlanCardSkeleton({ feats }: { feats: number }) {
  // Deterministic, varied checklist widths — no randomness, so server and
  // client markup match.
  const widths = ["82%", "94%", "72%", "88%", "66%"];
  return (
    <div className="bil-card">
      <div className="bil-card-top">
        {/* .bil-plan-name is clamp(17px, 2.4vw, 20px)/700; .bil-interval is a
            10px mono caps label. */}
        <h2 className="bil-plan-name">
          <Skel w={74} h="0.72em" r={6} style={{ display: "inline-block", verticalAlign: "middle" }} />
        </h2>
        <span className="bil-interval">
          <Skel variant="line" w={38} h="1.2em" />
        </span>
      </div>

      {/* .bil-desc carries min-height:2.9em, so the block never collapses below
          two lines whichever plan's copy lands here. */}
      <p className="bil-desc" style={{ display: "flex", flexDirection: "column", gap: 5 }}>
        <Skel variant="line" w="100%" h="1.5em" />
        <Skel variant="line" w="78%" h="1.5em" />
      </p>

      <div className="bil-price-row">
        {/* .bil-price is the 40px serif figure; .bil-per the "/ mo" suffix. */}
        <Skel w={76} h={40} r={10} />
        <Skel variant="line" w={34} h="1.2em" />
      </div>

      <div className="bil-rule" />

      <ul className="bil-feats">
        {Array.from({ length: feats }).map((_, i) => (
          <li className="bil-feat" key={i}>
            {/* .bil-check is the 18px tinted tick disc. */}
            <Skel variant="circle" w={18} h={18} style={{ marginTop: 1 }} />
            <Skel variant="line" w={widths[i % widths.length]} h="1.45em" />
          </li>
        ))}
      </ul>

      <div className="bil-cta">
        {/* .bil-btn is min-height:46px; minHeight:"inherit" hands that to the
            shimmer (it resolves to auto → 0 if the rule ever changes shape). */}
        <span className="bil-btn" style={{ ...BARE, display: "block" }}>
          <Skel w="100%" h={46} r={12} style={{ minHeight: "inherit" }} />
        </span>
      </div>
    </div>
  );
}
