import type { CSSProperties } from "react";
import { Skel } from "../../components/Skeleton";
import "./feature.css";

/**
 * Loading placeholder for a feature studio (app/features/[slug]/page.tsx).
 *
 * The studios render VERY different layouts, so one generic skeleton looked
 * nothing like most of them. This picks a per-modality variant by slug so the
 * placeholder mirrors the real shell (sidebar presence/width + main content
 * shape) and there's no jarring layout shift on hydration:
 *   • presentation → .feat-shell-pst (248px sidebar + .pst-page hero/composer)
 *   • image/other  → .feat-shell-2col (240px sub-sidebar + centered orb + composer)
 *
 * `feature.css` is imported here, not left to page.tsx. Every class below lives
 * in it, and page.tsx sits BELOW the Suspense boundary this component is the
 * fallback for — importing it from the fallback's own module is what guarantees
 * the shell rules are present while the fallback is the only thing on screen.
 * (GallerySkeleton does the same with gallery.css.) presentation.css is
 * deliberately NOT imported: it is ~194KB and ships in the lazily-imported
 * studio chunk (page.tsx:24), so pulling it in here would undo that split. Its
 * geometry is mirrored inline in PresentationSkel instead.
 *
 * CHROME DUPLICATION — read `chromeless` below before adding a call site.
 *
 * No hooks → safe from the server-component loading.tsx and page.tsx's
 * in-component loading branches.
 */

const srOnly: CSSProperties = {
  position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap",
};

function RailItem({ w }: { w: string }) {
  return (
    <div className="skel-row" aria-hidden="true" style={{ gap: 10, padding: "8px 4px" }}>
      <Skel w={18} h={18} r={6} />
      <Skel variant="line" w={w} />
    </div>
  );
}

/** Sub-sidebar skeleton (top Home+toggle row, New CTA, nav rows, optional history, foot). */
function SideRail({ width, navRows, history = true, className = "feat-subsb" }: { width: number; navRows: number; history?: boolean; className?: string }) {
  return (
    <aside
      className={className}
      aria-hidden="true"
      style={{
        width, flex: `0 0 ${width}px`, display: "flex", flexDirection: "column", gap: 8,
        // Fill the full column height so the account foot's margin-auto actually
        // pins it to the BOTTOM. .feat-shell-pst uses align-items:start (doesn't
        // stretch its grid children), so without this the aside is only as tall
        // as its content and the foot floats mid-sidebar.
        minHeight: "calc(100dvh - var(--nav-h, 56px))", alignSelf: "stretch",
        padding: "6px 12px 12px", borderInlineEnd: "1px solid var(--border)",
        background: "color-mix(in srgb, var(--panel-solid) 45%, transparent)", overflow: "hidden",
      }}
    >
      {/* Top bar: Home + collapse toggle. */}
      <div className="skel-row" style={{ justifyContent: "space-between", padding: "2px 0 4px" }}>
        <Skel variant="line" w={56} h={14} />
        <Skel w={22} h={22} r={6} />
      </div>
      {/* Brand row. */}
      <div className="skel-row" style={{ gap: 9, padding: "2px 0 8px" }}>
        <Skel w={30} h={30} r={9} />
        <Skel variant="line" w={110} h={15} />
      </div>
      {/* Bright New CTA. */}
      <Skel variant="btn" w="100%" h={40} r={11} />
      {/* Nav rows (Media / Library …). */}
      <div className="skel-stack" style={{ gap: 4, marginBlockStart: 4 }}>
        {Array.from({ length: navRows }).map((_, i) => <RailItem key={i} w={i === 0 ? "55%" : "70%"} />)}
      </div>
      {/* History header + rows (presentation has no history — it shows decks). */}
      {history && (
        <>
          <Skel variant="line" className="sm" w="42%" style={{ marginBlockStart: 8 }} />
          <div className="skel-stack" style={{ gap: 6 }}>
            {["86%", "64%", "78%"].map((w, i) => <RailItem key={i} w={w} />)}
          </div>
        </>
      )}
      {/* Account foot pinned to bottom. */}
      <div style={{ marginBlockStart: "auto", paddingTop: 10, borderTop: "1px solid var(--border)" }}>
        <div className="skel-row" style={{ gap: 10, padding: "8px 10px", border: "1px solid var(--border)", borderRadius: 12 }}>
          <Skel w={32} h={32} variant="circle" />
          <div className="skel-stack" style={{ gap: 6, flex: 1 }}>
            <Skel variant="line" w="70%" h={9} />
            <Skel variant="line" w="40%" h={9} />
          </div>
        </div>
      </div>
    </aside>
  );
}

/**
 * Placeholder for the floating mobile sub-sidebar opener (.feat-mobile-subsb-btn).
 * Hidden on desktop by feature.css; at ≤880px the CSS shows it as a fixed 40x40
 * (44px touch floor) button at the top-inline-start while the real sidebar is
 * off-canvas as a drawer. Rendering it here mirrors the real page's
 * closed-drawer mobile state so the skeleton shows the same opener affordance
 * instead of a giant in-flow rail.
 */
function MobileSubsbBtn() {
  return (
    <span className="feat-mobile-subsb-btn" aria-hidden="true">
      <Skel w={20} h={20} r={5} />
    </span>
  );
}

/**
 * Centered hero (orb/mark + kicker + title) + composer pill + chips — the empty
 * state. `busy` is set when this root IS the whole skeleton (the chromeless
 * variant), so the status role rides on a real, laid-out element rather than a
 * `display: contents` wrapper browsers may drop from the accessibility tree.
 */
function CenterHero({ withChips = true, composerH = 132, busy = false }: { withChips?: boolean; composerH?: number; busy?: boolean }) {
  return (
    <div
      role={busy ? "status" : undefined}
      aria-busy={busy || undefined}
      style={{ height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-start", paddingTop: "clamp(44px, 11vh, 132px)", gap: 22 }}
    >
      {busy && <span style={srOnly}>Loading studio…</span>}
      <div style={{ width: "100%", maxWidth: 780, display: "flex", flexDirection: "column", alignItems: "center", gap: 18 }} aria-hidden="true">
        <Skel w={92} h={92} r={26} />
        <Skel variant="line" w={150} h={12} />
        <Skel variant="title" w={360} h={36} r={10} />
        <Skel w="100%" h={composerH} r={18} style={{ marginBlockStart: 6 }} />
        {withChips && (
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 10 }}>
            {[150, 130, 170, 120].map((w, i) => <Skel key={i} variant="chip" w={w} h={38} r={12} />)}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * The presentation studio's main column, mirroring `.pst-page` + `.pst-hero` +
 * `.pst-form` (PresentationStudio.tsx's `view === "home"` branch).
 *
 * The geometry is inline because presentation.css is not loaded while this is
 * on screen — it arrives with the dynamic() studio chunk this is the `loading`
 * state for. Values copied from presentation.css:9-14 (.pst-page) and 17-30
 * (.pst-hero / .pst-hero-mark): max-width 1280 (NOT 920 — the old value made
 * the composer 360px narrower than the one that replaced it on any wide
 * desktop), padding 28/28/72, flex column, gap 22.
 */
function PresentationMain({ busy = false }: { busy?: boolean }) {
  return (
    <div
      role={busy ? "status" : undefined}
      aria-busy={busy || undefined}
      style={{
        width: "100%", maxWidth: 1280, marginInline: "auto", boxSizing: "border-box",
        // Inline padding matches .pst-page's base rule; the inline value floors
        // at presentation.css's own ≤560px 14px so a 375px phone doesn't spend
        // 56px of a 375px width on gutters.
        padding: "28px clamp(14px, 3vw, 28px) 72px",
        display: "flex", flexDirection: "column", gap: 22,
      }}
    >
      {busy && <span style={srOnly}>Loading studio…</span>}
      {/* .pst-hero: 60x60 gradient mark → uppercase kicker → serif h1 → lead.
          Every block below is a <Skel>, which is aria-hidden on its own — no
          wrapper aria-hidden, so the status role above stays announceable. */}
      <div style={{ display: "flex", flexDirection: "column", gap: 6, paddingBlock: 8 }}>
        <Skel w={60} h={60} r={17} style={{ marginBlockEnd: 4 }} />
        <Skel variant="line" className="sm" w={170} />
        {/* h1 is clamp(30px, 6vw, 44px) — size the block in `em` off that same
            clamp so it tracks the real heading down to the 28px phone floor. */}
        <div style={{ fontSize: "clamp(30px, 6vw, 44px)", lineHeight: 1.1 }}>
          <Skel variant="title" w="min(520px, 82%)" h="0.8em" r={10} />
        </div>
        <Skel variant="line" w="min(620px, 94%)" h={13} />
      </div>
      {/* .pst-form: the generate composer (prompt textarea + a wrapping row of
          file / image / slide-count / language / theme controls + Generate). */}
      <Skel w="100%" h={210} r={18} />
    </div>
  );
}

function MediaSkel({ chromeless }: { chromeless: boolean }) {
  // Chromeless: the hero root carries the whole status contract itself (role +
  // aria-busy + off-screen label), adding no wrapper element to the real
  // shell's flex/grid flow.
  if (chromeless) return <CenterHero busy />;
  return (
    <div className="feat-shell feat-shell-2col" data-color="fuchsia" role="status" aria-busy="true"
      style={{ "--subsb-w": "240px" } as CSSProperties}>
      <span style={srOnly}>Loading studio…</span>
      <MobileSubsbBtn />
      <SideRail width={240} navRows={2} />
      <section className="feat-main"><CenterHero /></section>
    </div>
  );
}

function PresentationSkel({ chromeless }: { chromeless: boolean }) {
  if (chromeless) return <PresentationMain busy />;
  return (
    <div className="feat-shell feat-shell-pst" data-color="orange" role="status" aria-busy="true"
      style={{ "--pst-sb-w": "248px" } as CSSProperties}>
      <span style={srOnly}>Loading studio…</span>
      <MobileSubsbBtn />
      {/* BOTH classes: .feat-subsb for the desktop sidebar chrome and .pst-sidebar
          so the `.feat-shell-pst .pst-sidebar` rule inside feature.css's
          `@media (max-width: 880px)` block (opens at feature.css:1785) matches
          and pushes it off-canvas on mobile (full-width hero, no rail). The old
          comment here cited feature.css:1586-1626 — that range is the
          .feat-subsb-panels / .feat-subsb-row block and has nothing to do with
          the drawer. Grepped, not carried forward. */}
      <SideRail width={248} navRows={1} history={false} className="feat-subsb pst-sidebar" />
      <section className="pst-col"><PresentationMain /></section>
    </div>
  );
}

/**
 * @param slug picks the studio shape. `presentation` gets the deck-builder
 * layout; every other slug (today only `image`) gets the 2-column media studio.
 *
 * @param chromeless renders ONLY the main column — no `.feat-shell` wrapper, no
 * sub-sidebar rail, no floating mobile opener.
 *
 * Pass it from ANY call site that already sits inside the real shell.
 * page.tsx's two `dynamic(..., { loading })` fallbacks (PresentationStudio and
 * the embedded GalleryView) do exactly that: they render *inside*
 * `<section className="pst-col">` / `<section className="feat-main">`, beside a
 * real `PresentationSidebar` / `FeatureSubSidebar` that is already mounted. A
 * full-shell skeleton there nests a second `.feat-shell` grid — and therefore a
 * second 248px sidebar rail and a second fixed mobile opener — inside the
 * studio column, which is the duplicated-chrome trap app/loading.tsx documents.
 * The top-level call sites (the route loading.tsx, page.tsx's own Suspense
 * fallback and its `authLoading` return) render before any shell exists and
 * must keep the default.
 */
export default function FeatureSkeleton({ slug, chromeless = false }: { slug?: string; chromeless?: boolean } = {}) {
  if (slug === "presentation") return <PresentationSkel chromeless={chromeless} />;
  return <MediaSkel chromeless={chromeless} />;
}
