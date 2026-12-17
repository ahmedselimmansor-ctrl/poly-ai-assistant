import type { CSSProperties } from "react";
import { Skel } from "../../components/Skeleton";
import "../../artifacts/artifacts.css";

/**
 * Loading placeholder for the PUBLIC shared-artifact reader (/a/<shareId>).
 *
 * /a/[id] had no `loading.tsx`, so App Router walked up to app/loading.tsx and
 * showed the home/chat skeleton — a greeting, a composer box and starter chips.
 * That is the worst place in the product to get it wrong: the visitor here
 * followed a capability link, may have no account, and may never have seen the
 * chat UI at all. The first thing they saw was a chat composer that then
 * vanished. This file replaces it with the shape of the page they are actually
 * waiting for: slim top bar, centred sheet (kicker + title + body), footer.
 *
 * Chrome: none. `/a/*` matches AppShell's PUBLIC_ROUTE, so it renders on the
 * BARE branch — no sidebar, no canvas drawer, no app grain. This skeleton draws
 * none of that either, or the sidebar-duplication trap the root loading.tsx
 * documents would arrive by the back door.
 *
 * Everything structural is the real class. `.art-public` brings its own
 * `min-height:100vh` *and* `100dvh` (the second wins where supported; the pair
 * is why a short artifact does not pick up a phantom scroll under a mobile URL
 * bar) plus the aurora background and safe-area padding — so the skeleton fills
 * exactly the box the page fills, on a phone as well as a laptop, without this
 * file restating a single one of those values. The two 44px touch targets in
 * the header bar (`.art-public-mark`, `.art-public-cta`) are reused as
 * wrappers for the same reason: they set the bar's height, so bare shimmer bars
 * would have made the bar 31px short and dropped the sheet up the page the
 * moment the artifact resolved.
 *
 * Measured against the real markup at 375 and 1280 rather than read off the
 * CSS: header bar, kicker, title, sheet offset and footer all land on the same
 * pixel, so the sheet does not move when the artifact resolves.
 *
 * No `dir` is set: the real page reads the client locale to pick one, which a
 * server component cannot do. Inheriting from <html> is the correct answer, and
 * every rule this file touches is already logical (`padding-inline`,
 * `inset-inline`, `text-align:start`), so it mirrors either way.
 *
 * No hooks → safe in the server-component route `loading.tsx`. artifacts.css is
 * imported here because page.tsx (which imports it) may not have been evaluated
 * yet on a client-side navigation into this route.
 */

const srOnly: CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap",
};

export default function PublicArtifactSkeleton() {
  return (
    <div className="art-public" role="status" aria-busy="true">
      <span style={srOnly}>Loading shared artifact…</span>

      {/* Top bar: wordmark ↔ Sign up. Both wrappers are the real controls, so
          the bar keeps its 44px height and its space-between/wrap behaviour. */}
      <div className="art-public-inner art-public-bar" aria-hidden="true">
        <span className="art-public-mark">
          {/* "Poly AI Assistant" at 11px mono with .18em tracking ≈ 78px. */}
          <Skel w={78} h={11} r={6} />
        </span>
        <span className="art-public-cta">
          <Skel w={52} h={13} r={6} />
        </span>
      </div>

      <PublicArtifactSheetSkeleton />

      {/* Footer: "Made with · Poly AI Assistant". The link's own 44px min-height sets
          the row height, same trick as the header bar. */}
      <PublicArtifactFooterSkeleton />
    </div>
  );
}

// The sheet on its own, so page.tsx's OWN loading branch can render the exact
// same shape. That branch is the one users actually see: this page is a client
// component that fetches in an effect, so it never suspends and Next never
// reaches loading.tsx. Before this split the two disagreed — loading.tsx showed
// a shaped sheet and the page then showed a centred spinner, so the placeholder
// was replaced by a DIFFERENT placeholder before any content arrived.
// The page already renders `.art-public` and the top bar around this, which is
// why only the sheet is shared and not the whole page.
export function PublicArtifactSheetSkeleton() {
  return (
      <div className="art-public-inner" aria-hidden="true">
        <div className="art-public-sheet">
          <div className="art-public-head">
            {/* Kicker — "A shared Poly AI Assistant artifact". Kept inside the real
                `.art-public-kicker` with an inline-block bar so the span
                measures its own 12px line box (14px); a bare 12px block was 2px
                short and nudged the whole sheet. */}
            <span className="art-public-kicker">
              <Skel w={168} h={9} r={5} style={{ display: "inline-block", verticalAlign: "baseline" }} />
            </span>
            {/* The title is the one genuinely fluid thing on this page:
                `.art-public-title` is clamp(20px, 4.5vw, 30px). Keeping the real
                h1 (and sizing the box in em) means the placeholder shrinks with
                it on a phone instead of holding a 30px desktop line. */}
            <h1 className="art-public-title">
              {/* Inline-block on the baseline, and no height on the h1: the bar
                  is inline-level, so the h1 falls back to a normal line box and
                  measures exactly one real title line. `.art-public-title` does
                  declare line-height:1.2, but the same trick keeps this correct
                  if that ever changes — and it is what the /artifacts heading
                  needs, where the line-height is the font's `normal`. */}
              <Skel w="68%" h="0.62em" r={8} style={{ display: "inline-block", verticalAlign: "baseline" }} />
            </h1>
          </div>

          {/* The artifact body. Its real height is unknowable before the fetch —
              an html/svg share is a null-origin iframe that reports its own
              scrollHeight, a document is markdown of any length — so this is
              deliberately ONE neutral block rather than faked prose lines that
              would be wrong for three of the four kinds. Capped against the
              viewport so it never dwarfs a phone screen. */}
          <div className="art-public-body">
            <Skel w="100%" h="min(56vh, 420px)" r={12} />
          </div>
        </div>
      </div>
  );
}

function PublicArtifactFooterSkeleton() {
  return (
      <div className="art-public-inner art-public-foot" aria-hidden="true">
        <Skel variant="line" w={66} h={12} r={6} />
        <span style={{ display: "inline-flex", alignItems: "center", minHeight: 44 }}>
          <Skel variant="line" w={74} h={12} r={6} />
        </span>
      </div>
  );
}
