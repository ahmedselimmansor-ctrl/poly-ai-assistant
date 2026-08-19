import type { CSSProperties } from "react";
import { Skel } from "../../components/Skeleton";
// The route `loading.tsx` renders this before page.tsx (the other importer) has
// evaluated, so pull the stylesheet in here too or the placeholder paints
// unstyled for exactly the window it exists to cover. projects.css @imports
// features/[slug]/feature.css, which owns the .feat-chat* / .feat-subsb-row
// classes this file reuses.
import "../projects.css";

/**
 * Shared skeleton for the PER-PROJECT workspace (app/projects/[id]).
 *
 * Mirrors the real `.project-page.sp-2col` grid: the `.sp-subsb` sub-sidebar
 * (topbar → identity header → + New → workspace panels → History → account
 * foot) beside a `.sp-chat-col`.
 *
 * TWO things this has to get right that are easy to miss:
 *
 * 1. THE COLUMN WIDTH. `.project-page.sp-2col` is
 *    `grid-template-columns: var(--spsb-w, 264px) minmax(0, 1fr)` and the real
 *    page sets --spsb-w INLINE (232px expanded / 64px collapsed). Without the
 *    variable the skeleton fell back to the 264px default and the whole
 *    workspace slid 32px sideways the moment the page mounted. 232px is the
 *    expanded default; a user who has collapsed the rail still gets one step,
 *    since that preference lives in client storage a server skeleton cannot read.
 *
 * 2. WHICH CHAT STATE. ProjectChat derives `isChatting` from
 *    `messages.length > 0`, and messages are fetched after mount — so the FIRST
 *    thing that replaces this skeleton is always the empty branch
 *    (`.feat-chat[data-chat="false"]` → `.project-home`: hero tile, name,
 *    one-line explainer, then a centered composer), even when the URL carries
 *    ?c=<thread>. This used to mirror the transcript branch, which meant a wall
 *    of message bubbles collapsing into a centered hero on every project open.
 *
 * TECHNIQUE: every shimmer sits inside the REAL class it stands in for, so the
 * projects.css / feature.css breakpoints govern it — at ≤880px `.sp-subsb`
 * becomes an off-canvas drawer and the grid collapses to one column all by
 * itself, which is exactly what the real page does on a phone. Where a real
 * rule paints a `background` shorthand (.sp-subsb-back, .sp-subsb-new) it
 * outranks .skel's background-image, so those classes go on a WRAPPER whose
 * paint is zeroed and whose metrics survive; the <Skel> inside is the shimmer.
 *
 * The app shell renders NO sidebar on /projects/<id> (AppShell.showSidebar
 * excludes it — the page owns this sub-sidebar instead), so drawing the rail
 * here is correct and does not duplicate the shell's.
 *
 * No hooks → safe in the server-component route `loading.tsx`, the page's
 * Suspense fallback, AND its in-component loading branches, which share it so
 * all are identical.
 */

/** Zeroes a real control's paint while keeping its box metrics + breakpoints. */
const BARE = { padding: 0, border: 0, background: "none", boxShadow: "none" } as const;

/** One workspace panel row placeholder (Instructions / Files / Memory). */
function PanelRowSkel() {
  return (
    <div className="feat-subsb-row" style={{ pointerEvents: "none" }}>
      <Skel w={20} h={20} r={6} style={{ flex: "0 0 auto" }} />
      <Skel variant="line" w="62%" h="1.2em" style={{ flex: 1 }} />
      <Skel w={26} h={26} r={8} style={{ flex: "0 0 auto" }} />
    </div>
  );
}

/**
 * Composer bar placeholder. Mirrors the real `.composer` inside ProjectChat: a
 * multi-line input area over a toolbar row (add / model pill / mic + send).
 */
function ComposerSkel() {
  return (
    <div className="composer" style={{ pointerEvents: "none" }}>
      <Skel variant="line" w="72%" h={15} style={{ margin: "4px 2px 14px" }} />
      <div className="composer-bar" style={{ alignItems: "center" }}>
        <Skel w={30} h={30} r={9} style={{ flex: "0 0 auto" }} />
        <Skel w={104} h={30} r={999} style={{ flex: "0 0 auto" }} />
        <span className="spacer" style={{ flex: 1 }} />
        <Skel w={30} h={30} r={9} style={{ flex: "0 0 auto" }} />
        <Skel w={34} h={34} r={999} style={{ flex: "0 0 auto" }} />
      </div>
    </div>
  );
}

export default function ProjectSkeleton() {
  return (
    <div
      className="project-page sp-2col"
      role="status"
      aria-busy="true"
      // See note 1 in the header comment — without this the rail loads 32px wide
      // of where it lands.
      style={{ "--spsb-w": "232px" } as CSSProperties}
    >
      {/* Readable text for the status region — every shimmer is aria-hidden.
          Declared here so page.tsx's two `return <ProjectSkeleton />` branches
          are announced too, not just the route-level one. */}
      <span className="sr-only">Loading project…</span>

      {/* ── Sub-sidebar: topbar, identity, New, panels, history, account ── */}
      <aside className="sp-subsb" aria-hidden="true">
        {/* Topbar: the "← All projects" pill (a real ~40px control, not a bare
            text line) plus the 28px collapse toggle pinned to the inline-end. */}
        <div className="sp-subsb-topbar">
          <span className="sp-subsb-back" style={{ ...BARE, backdropFilter: "none", width: 132 }}>
            <Skel w="100%" h={40} r={12} />
          </span>
          {/* .sp-subsb-topbar pushes the real collapse toggle to the inline-end
              with margin-inline-start:auto; mirror that (logical, so it flips
              under RTL) rather than leaving it beside the back pill. */}
          <Skel w={28} h={28} r={8} style={{ flex: "0 0 auto", marginInlineStart: "auto" }} />
        </div>

        {/* Identity header: 36px tile + name/sub + the ⋮ overflow button. */}
        <header className="sp-subsb-head">
          <Skel w={36} h={36} r={10} style={{ flex: "0 0 auto" }} />
          <span className="sp-subsb-title" style={{ gap: 5 }}>
            <Skel variant="line" w="80%" h="1.2em" />
            <Skel variant="line" w={44} h={9} />
          </span>
          {/* .sp-menu-btn is 34×34 — omitting it left the title running to the
              rail's edge and then re-wrapping when the real button appeared. */}
          <Skel w={34} h={34} r={9} style={{ flex: "0 0 auto" }} />
        </header>

        {/* + New thread — .sp-subsb-new owns the padding and radius. */}
        <span className="sp-subsb-new" style={{ ...BARE, display: "block" }}>
          <Skel w="100%" h={34} r={10} style={{ minHeight: "inherit" }} />
        </span>

        {/* Workspace panels — Instructions / Files & folders / Memory. */}
        <div className="sp-subsb-panels">
          {Array.from({ length: 3 }).map((_, i) => (
            <PanelRowSkel key={i} />
          ))}
        </div>

        {/* History label + a few thread rows. */}
        <div className="project-threads">
          <div className="project-threads-label">
            <Skel variant="line" w={72} h="1.2em" />
          </div>
          <div className="project-threads-list">
            {Array.from({ length: 4 }).map((_, i) => (
              <div className="project-thread-row" key={i} style={{ pointerEvents: "none" }}>
                <Skel w={16} h={16} r={4} style={{ flex: "0 0 auto" }} />
                <Skel variant="line" w={i % 2 === 0 ? "78%" : "60%"} h="1.2em" style={{ flex: 1 }} />
              </div>
            ))}
          </div>
        </div>

        {/* Account chip. The main app sidebar is hidden on a project page, so the
            real rail carries <SidebarAccount> pinned to the bottom by
            `.sp-subsb .sb-foot { margin-top: auto }` — without it the rail's
            lower half was empty and then filled in. */}
        <div className="sb-foot">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Skel variant="circle" w={28} h={28} style={{ flex: "0 0 auto" }} />
            <Skel variant="line" w="64%" h="1.2em" />
          </div>
        </div>
      </aside>

      {/* ── Chat column: the project HOME (empty) state ──
          `data-chat="false"` is what ProjectChat renders first in every case
          (see note 2), so the same feature.css rules apply: the scroll box stops
          growing, the hero + composer sit as one group below the
          clamp(44px, 11vh, 132px) top pad, and the composer never docks and then
          jumps back up. */}
      <section className="sp-chat-col" aria-hidden="true">
        <div className="feat-chat" data-chat="false">
          <div className="feat-chat-scroll">
            <div className="project-home">
              <div className="feat-chat-empty">
                {/* The hero tile is .sp-tile-lg re-sized to 64px by
                    `.project-home .feat-chat-empty .sp-tile-lg`. */}
                <Skel w={64} h={64} r={18} />
                {/* Real <h2>/<p> so the 26px gradient name and the 14.5px
                    explainer set their own line boxes. */}
                <h2 style={{ margin: 0 }}>
                  <Skel w={200} h="0.72em" r={8} style={{ display: "inline-block", verticalAlign: "middle" }} />
                </h2>
                <p style={{ margin: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 6, width: "min(46ch, 100%)" }}>
                  <Skel variant="line" w="100%" h="1.5em" />
                  <Skel variant="line" w="64%" h="1.5em" />
                </p>
              </div>
              <div className="project-home-composer">
                <ComposerSkel />
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
