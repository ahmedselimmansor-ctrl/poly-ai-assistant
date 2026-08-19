import { Skel } from "../components/Skeleton";
// The route `loading.tsx` renders this before page.tsx (the other importer of
// this stylesheet) has evaluated, so pull it in here too — otherwise the
// placeholder paints unstyled for exactly the window it exists to cover.
// projects.css @imports feature.css, so the whole surface comes with it.
import "./projects.css";

/**
 * Shared skeleton for the Projects INDEX (app/projects).
 *
 * Mirrors the real layout element for element so it reads as "the page with its
 * content greyed out": the `.projects-index` shell (which owns the 1100px cap
 * and the 32px / ≤480px 16px gutters — the skeleton must BE that element, not
 * sit inside another padded box, or the whole page is inset while it loads),
 * the header row (h1 + New project), the search field, and the responsive
 * `.sp-grid` of `.sp-card-wrap` > `.sp-card` placeholders.
 *
 * TECHNIQUE: every shimmer sits inside the REAL class it stands in for, so
 * projects.css's breakpoints govern it — .sp-grid steps 3 → 2 (≤980px) → 1
 * (≤640px) on its own, .projects-header drops 28px → 22px and .sp-new-btn gains
 * its 44px touch floor at ≤480px. Where a real rule paints a `background`
 * shorthand (.sp-new-btn) it outranks .skel's background-image — projects.css
 * loads after tokens.css — so that class goes on a WRAPPER whose paint is
 * zeroed and whose metrics survive; the <Skel> inside carries the shimmer.
 *
 * No hooks → safe in the server-component route `loading.tsx` AND in the client
 * page's loading branches, which share it so both are identical.
 */

/** Zeroes a real control's paint while keeping its box metrics + breakpoints. */
const BARE = { padding: 0, border: 0, background: "none" } as const;

/** One project-card placeholder: tile + name, 2 desc lines, footer timestamp. */
function ProjectCardSkel({ desc = true }: { desc?: boolean }) {
  return (
    // .sp-card-wrap is the grid item in the real page; .sp-card is its child and
    // relies on height:100% resolving against it, so keep the same two boxes.
    <div className="sp-card-wrap" style={{ position: "relative" }}>
      <div className="sp-card" style={{ pointerEvents: "none" }}>
        <div className="sp-card-top">
          {/* Mirrors the 44×44 ProjectTile. */}
          <Skel w={44} h={44} r={12} style={{ flex: "0 0 auto" }} />
          {/* .sp-card-name is 16/600 → a ~1.2em line box, not the 12px default. */}
          <Skel variant="line" w="58%" h="1.2em" />
        </div>
        {desc && (
          // .sp-card-desc is 13px/1.5 and clamps to 2 lines; two 1.5em bars are
          // the same block that copy occupies.
          <p className="sp-card-desc" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <Skel variant="line" w="100%" h="1.5em" />
            <Skel variant="line" w="72%" h="1.5em" />
          </p>
        )}
        {/* .sp-card-foot owns margin-top:auto + the 12px "updated …" line. */}
        <div className="sp-card-foot">
          <Skel variant="line" w={104} h="1.2em" />
        </div>
      </div>
    </div>
  );
}

/**
 * The grid of project cards — the part that swaps in while the list fetches.
 * Rendered on its own by page.tsx inside the already-announced page, so it
 * stays aria-hidden and does NOT open a second status region.
 */
export function ProjectsGridSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="sp-grid" aria-hidden="true">
      {Array.from({ length: count }).map((_, i) => (
        <ProjectCardSkel key={i} desc={i % 3 !== 1} />
      ))}
    </div>
  );
}

/**
 * Full-page Projects index skeleton: the `.projects-index` shell (header row +
 * search field) wrapping the card grid. Used by the route `loading.tsx` and by
 * the page's in-component loading branch.
 */
export default function ProjectsSkeleton() {
  return (
    <div className="projects-index" role="status" aria-busy="true">
      {/* The status region needs readable text — the shimmer blocks are all
          aria-hidden. Declared here, not in loading.tsx, so page.tsx's
          `if (authLoading)` branch (which renders this bare) gets it too. */}
      <span className="sr-only">Loading projects…</span>

      <div className="projects-top" aria-hidden="true">
        {/* Real <h1 class="projects-header"> so its 28px → 22px (≤480px) size
            sets the line box; the bar inside is drawn at cap height. */}
        <div>
          <h1 className="projects-header">
            <Skel w={180} h="0.72em" r={8} style={{ display: "inline-block", verticalAlign: "middle" }} />
          </h1>
        </div>
        {/* New project — .sp-new-btn supplies the ≤480px 44px touch floor via
            minHeight:"inherit" (it resolves to auto → 0 on desktop, so h wins). */}
        <span className="sp-new-btn" style={{ ...BARE, display: "block", width: 148, flex: "0 0 auto" }}>
          <Skel w="100%" h={38} r={10} style={{ minHeight: "inherit" }} />
        </span>
      </div>

      {/* Search field — .sp-search-wrap owns the 22px gap down to the grid. */}
      <div className="sp-search-wrap" aria-hidden="true">
        <Skel w="100%" h={44} r={12} />
      </div>

      <ProjectsGridSkeleton />
    </div>
  );
}
