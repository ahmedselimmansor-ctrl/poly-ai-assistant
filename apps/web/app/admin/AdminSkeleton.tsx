import { Skel } from "../components/Skeleton";
import "./admin.css";

/**
 * Admin shell skeleton — the "page with its content greyed out" placeholder
 * shown while the admin route streams (route `loading.tsx`) and while `useAuth`
 * resolves (the in-component gate in `page.tsx`). Both render THIS so the two
 * loading states are pixel-identical and align with the real loaded shell.
 *
 * It reuses the real admin chrome class names from admin.css — `.admin-layout`,
 * `.admin-sidebar`, `.admin-topbar`, `.admin-kpis`, `.admin-grid-2` — and nests
 * shimmer blocks inside, so the skeleton sits exactly where real content lands:
 *   • fixed sidebar: brand lockup + Overview + SIX labelled nav groups
 *     (13 more items) + the foot link
 *   • topbar: title/subtitle block + ⌘K + Refresh + the identity chip
 *   • content: a row of 6 KPI cards, then three eyebrow'd 2-up card sections —
 *     the same shape Overview's own in-section skeleton uses, so the handoff
 *     from this shell to that one is seamless
 *
 * MOBILE — three things admin.css does at narrow widths that the markup has to
 * respect, and that a flat set of shimmer boxes got wrong:
 *   • ≤900px the sidebar becomes a fixed off-canvas drawer, so it correctly
 *     vanishes here with no extra work, and `.admin-mobile-nav-btn` (display:none
 *     on desktop) appears in the topbar — hence the placeholder for it.
 *   • ≤680px `.admin-topbar-title span { display: none }` hides the SUBTITLE.
 *     That selector matches ANY span child, so a bare <Skel> (which renders a
 *     span) used as the title vanished on phones along with it — the title is a
 *     real <h1> for that reason.
 *   • ≤680px `.admin-me span:not(.admin-me-avatar) { display: none }` keeps only
 *     the avatar. Both children used to be plain Skel spans, so the identity
 *     chip emptied out on a phone while the real one still shows its avatar; the
 *     avatar placeholder now carries `.admin-me-avatar` so it survives.
 *
 * No hooks → safe in a server-component `loading.tsx` AND a client gate.
 * RTL-safe: the layout uses admin.css logical-prop chrome; the few inline
 * styles here are symmetric (no physical left/right). The shimmer blocks are
 * `aria-hidden` (Skel handles that); the whole region is announced once via
 * `role="status" aria-busy` plus a visually-hidden "Loading admin…" label, so
 * both call sites are identical and accessible without any extra wrapper.
 */

/**
 * The real nav: Overview on its own, then six labelled groups holding 13 more
 * items (People 1 · Money 2 · Content 4 · Operations 2 · Trust & Safety 2 ·
 * Platform 2 — SECTIONS/GROUPS in page.tsx). Counted from the registry, not
 * guessed: the previous seven flat rows left the rail roughly half as tall as
 * the one that replaced it, so the whole sidebar visibly grew on load.
 */
const NAV_GROUPS = [1, 2, 4, 2, 2, 2];

/** One nav-item placeholder at the real .admin-nav-item height (34px / 44px ≤900px). */
function NavItemSkel({ i }: { i: number }) {
  return (
    <span className="admin-nav-item" style={{ gap: 11, cursor: "default", pointerEvents: "none" }}>
      <Skel w={18} h={18} r={5} />
      {/* Deterministic label widths — no randomness, so SSR and client match. */}
      <Skel w={`${58 + ((i * 13) % 34)}px`} h={11} />
    </span>
  );
}

export default function AdminSkeleton() {
  return (
    <div className="admin-layout" role="status" aria-busy="true">
      <span className="sr-only">Loading admin…</span>

      <aside className="admin-sidebar" aria-hidden="true">
        <div className="admin-brand">
          {/* .admin-brand-mark is 32×32 at every breakpoint. */}
          <Skel w={32} h={32} r={11} />
          <span className="admin-brand-text" style={{ gap: 2, display: "flex", flexDirection: "column" }}>
            <Skel w={72} h={15} />
            <Skel w={44} h={11} />
          </span>
        </div>

        <nav className="admin-nav">
          {/* Overview sits above the groups (group ""). */}
          <NavItemSkel i={0} />
          {NAV_GROUPS.map((count, g) => (
            <div className="admin-nav-group" key={g}>
              <div className="admin-nav-group-label">
                <Skel w={`${54 + ((g * 17) % 40)}px`} h="1.2em" />
              </div>
              {Array.from({ length: count }).map((_, i) => (
                <NavItemSkel key={i} i={g * 3 + i + 1} />
              ))}
            </div>
          ))}
        </nav>

        <div className="admin-nav-foot">
          <Skel w={96} h={12} />
        </div>
      </aside>

      <main className="admin-main">
        <header className="admin-topbar">
          {/* Hidden on desktop by admin.css, shown ≤900px — same as the real
              hamburger, so the topbar row reflows identically on a phone. */}
          <span className="admin-mobile-nav-btn" aria-hidden="true">
            <Skel w={20} h={20} />
          </span>
          <div className="admin-topbar-title">
            {/* Real <h1>: `.admin-topbar-title h1` is 22px (20px ≤900px) and its
                own line box sizes the block. The inline `display` on the bar is
                load-bearing twice over — it makes the bar sit ON that line box,
                and it outranks the ≤680px `.admin-topbar-title span {display:none}`
                rule, which is a DESCENDANT selector and would otherwise blank the
                page title on a phone (it is meant to drop the subtitle only). */}
            <h1>
              <Skel w={168} h="0.72em" r={8} style={{ display: "inline-block", verticalAlign: "middle" }} />
            </h1>
            {/* Subtitle — a span on purpose: it SHOULD disappear ≤680px. */}
            <span>
              <Skel w={240} h={12} />
            </span>
          </div>

          <div className="admin-topbar-actions">
            {/* ⌘K trigger, then Refresh: TWO controls, not one — omitting ⌘K left
                the actions cluster narrower than the row it becomes. Both are
                built out of the real .admin-btn box so admin.css does the
                narrow-viewport work: ≤900px floors them at 40px, and ≤560px
                collapses BOTH to icon-only (it hides .admin-cmdk-hint and
                visually-hides the Refresh label). A fixed-width shimmer stayed
                full width there and squeezed the page title to ~33px on a
                375px phone, which the real topbar never does.
                The icon slots are <i>, not <span>: the ≤560px rule targets
                `.admin-btn > span` and would sweep a Skel (which renders a span)
                up with the label, leaving an empty button. */}
            <span className="admin-btn ghost sm admin-cmdk-btn" aria-hidden="true">
              <i style={{ display: "inline-flex", flex: "0 0 auto" }}><Skel w={15} h={15} r={4} /></i>
              <span className="admin-cmdk-hint"><Skel w={22} h={11} /></span>
            </span>
            <span className="admin-btn" aria-hidden="true">
              <i style={{ display: "inline-flex", flex: "0 0 auto" }}><Skel w={15} h={15} r={4} /></i>
              <span><Skel w={54} h={11} /></span>
            </span>
            <span className="admin-me" aria-hidden="true" style={{ pointerEvents: "none" }}>
              {/* .admin-me-avatar (26px) on a WRAPPER, not on the Skel: the
                  class is load-bearing (≤680px admin.css hides every OTHER span
                  in this chip) but it paints a gradient `background` that would
                  outrank .skel's shimmer gradient. Zero the paint, keep the box. */}
              <span className="admin-me-avatar" style={{ background: "none" }} aria-hidden="true">
                <Skel variant="circle" w="100%" h="100%" />
              </span>
              <Skel w={132} h={11} />
            </span>
          </div>
        </header>

        <div className="admin-content">
          {/* KPI row — 6 stat-card placeholders in the real .admin-kpis grid
              (3-up desktop, 2-up ≤1000px, 1-up ≤520px, all from admin.css). */}
          <div className="admin-kpis">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="admin-kpi" style={{ gap: 14 }}>
                <div className="admin-kpi-head">
                  <Skel w={84} h={11} />
                  <Skel w={28} h={28} r={9} />
                </div>
                <Skel w="58%" h={30} r={8} />
                <div className="admin-kpi-foot">
                  <Skel w={52} h={18} r={999} />
                  <Skel w={72} h={11} />
                </div>
              </div>
            ))}
          </div>

          {/* Trends / Distribution / Recent activity — three eyebrow'd sections,
              each a 2-up grid, matching Overview's real layout AND the in-section
              skeleton it hands over to. <section> like the real one, so
              .admin-content's flex gap spaces them the same way. */}
          {[88, 110, 96].map((ew, s) => (
            <section key={s}>
              {/* The real .admin-eyebrow owns the 12px gap down to its grid
                  (--admin-eyebrow-gap); reusing the class keeps that in one
                  place instead of restating the number as a margin here. */}
              <div className="admin-eyebrow">
                <Skel w={ew} h="1.2em" />
              </div>
              <div className="admin-grid-2">
                {Array.from({ length: 2 }).map((_, i) => (
                  <div key={i} className="admin-chart-card">
                    <div className="admin-card-head">
                      <div className="admin-card-title" style={{ gap: 9 }}>
                        <Skel w={132} h={14} />
                        <Skel w={72} h={11} />
                      </div>
                      <Skel w={56} h={11} />
                    </div>
                    {/* --admin-chart-h is the shared compact plot height, so
                        the block is exactly the chart/table that lands here. */}
                    <Skel w="100%" h="var(--admin-chart-h)" r={12} />
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </main>
    </div>
  );
}
