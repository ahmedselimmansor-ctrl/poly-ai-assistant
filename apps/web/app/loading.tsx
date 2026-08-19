import { Skel } from "./components/Skeleton";

/**
 * Home / dashboard route skeleton (server component — NO "use client").
 *
 * Renders ONLY the centered main empty-state. The Suspense fallback already sits
 * inside AppShell (app/layout.tsx), whose real sidebar stays mounted while the
 * page loads — re-drawing a sidebar rail here produced a duplicated / mismatched
 * sidebar. Mirror just the greeting (icon + wordmark + tagline), the large
 * rounded composer box, and the row of starter chips, positioned like the real
 * `.stage` empty state (a bit below center).
 */
export default function HomeLoading() {
  return (
    <main
      role="status"
      aria-busy="true"
      style={{
        height: "100%",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "flex-start",
        padding: "clamp(110px, 25vh, 300px) 24px 24px",
        gap: 28,
        overflow: "hidden",
      }}
    >
      {/* Off-screen status for assistive tech (the Skel blocks are aria-hidden). */}
      <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" }}>
        Loading…
      </span>

      <div
        style={{ width: "100%", maxWidth: 760, display: "flex", flexDirection: "column", alignItems: "center", gap: 28 }}
        aria-hidden="true"
      >
        {/* Greeting: brand icon + wordmark, then a tagline line (matches .greet). */}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
          {/* Reuse .greet so the same @media(max-width:430px) rule that shrinks
              the real icon (dashboard.css:2631 → 36px) and font (2601/2632)
              applies here too — no inline w/h so the class wins on phones. */}
          <div className="greet" style={{ alignItems: "center" }}>
            {/* .brand-greet-icon drives the box: 56px → 40px(≤480) → 36px(≤430). */}
            <Skel className="brand-greet-icon" r={14} />
            {/* Title height tracks the .greet font scale via em (~1em tall),
                so it shrinks with the clamp()ed font on phones. */}
            <Skel variant="title" w={200} h="0.9em" r={10} />
          </div>
        </div>

        {/* Big composer box (.composer: full width, radius 18px). */}
        <Skel w="100%" h={132} r={18} />

        {/* Starter chips row (.home-chips → .home-chip × 4). */}
        {/* Reuse .home-chips/.home-chip so the real chip's mobile touch sizing
            (min-height:44px — dashboard.css:639/3412) governs these too. No
            inline height, so the .home-chip min-height wins on phones. */}
        <div className="home-chips" style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 10 }}>
          {[120, 140, 116, 110].map((w, i) => (
            <Skel key={i} variant="chip" className="home-chip" w={w} h={38} r={12} />
          ))}
        </div>
      </div>
    </main>
  );
}
