import { Skel } from "../components/Skeleton";
// The route `loading.tsx` renders this BEFORE the page chunk (which owns the
// other import of this stylesheet) has evaluated, so pull it in here too —
// otherwise the placeholder paints unstyled for exactly the window it exists to
// cover. Same reason AdminSkeleton imports admin.css. Webpack dedupes it.
import "./settings.css";

/**
 * Skeleton mirror of the Settings page (app/settings/page.tsx).
 *
 * It mirrors the DEFAULT tab only. Settings has two (?t=general / ?t=usage) but
 * the query string is read after mount and `general` is the default, so General
 * is what actually replaces this. Mirroring Usage — or some average of the two —
 * would guarantee a jump for the common case.
 *
 * Shape, top to bottom, matching page.tsx element for element:
 *   h1 → .settings-grid → [ .settings-nav (2 pills) | .settings-pane ]
 *   .settings-pane = Profile section (6 rows) + Custom-instructions section
 *                    + .settings-actions — which is a SIBLING of both sections,
 *                    not a child of the first one. (It used to be drawn inside
 *                    the Profile card here, which put the Save button ~1 card
 *                    higher than where it lands.)
 *
 * THE TECHNIQUE, and why the placeholders are wrapped rather than sized:
 * every shimmer sits inside the REAL element/class it stands in for, so
 * settings.css's own breakpoints govern the placeholder — the ≤720px block
 * collapses .settings-grid to one column, turns .settings-nav into a segmented
 * row and floors the pills / fields / Save at 44px; the ≤480px block trims
 * .settings-section padding. A hardcoded pixel box would show desktop geometry
 * on a 375px phone.
 *
 * The class goes on a WRAPPER and never on the <Skel> itself: .settings-nav
 * button / .settings-row .input / .settings-save all set the `background`
 * shorthand, which outranks .skel's background-image (settings.css loads after
 * tokens.css) and would silently cancel the shimmer. The wrapper contributes the
 * box metrics; the Skel inside contributes the shimmer.
 *
 * No hooks → safe in the server-component loading.tsx AND in the page's
 * in-component `if (loading)` branch. Shared between both so they're identical.
 */

/** Zeroes a real control's paint while keeping its box metrics + breakpoints. */
const BARE = { padding: 0, border: 0, background: "none" } as const;

/**
 * One label/control row, matching .settings-row's 220px + 1fr grid (single
 * column ≤720px).
 *
 * `h="1.2em"` on the text placeholders, not the 12px .skel-line default: the
 * real label and the read-only email/plan values are one line of inherited
 * 15px body text, whose normal line box is ~1.2em. Using em means it tracks the
 * font rather than restating a pixel measurement.
 */
function SkelRow({ control }: { control: "avatar" | "field" | "value" }) {
  return (
    <div className="settings-row">
      <div className="label">
        <Skel variant="line" w="70%" h="1.2em" />
      </div>
      <div className="control">
        {control === "avatar" ? (
          // .settings-avatar is a fixed 40px circle at every breakpoint.
          <Skel variant="circle" w={40} h={40} />
        ) : control === "value" ? (
          <Skel variant="line" w={140} h="1.2em" />
        ) : (
          // .settings-row .input owns width:100%, the 420px cap and the ≤720px
          // 44px touch floor. `minHeight:"inherit"` hands that floor down to the
          // shimmer (it resolves to `auto` → 0 on desktop, so h wins there).
          <span className="input" style={{ ...BARE, display: "block" }}>
            <Skel w="100%" h={40} r={10} style={{ minHeight: "inherit" }} />
          </span>
        )}
      </div>
    </div>
  );
}

export default function SettingsSkeleton() {
  return (
    <>
      {/* Announced once for the whole placeholder. It lives HERE rather than in
          loading.tsx because page.tsx's `if (loading)` branch renders this
          component inside its own role="status" container with no text in it —
          a status region with nothing to read announces nothing. */}
      <span className="sr-only">Loading settings…</span>

      {/* The real h1 is var(--serif) at var(--text-4xl) — clamp(2.5rem, …, 3.5rem),
          i.e. 40→56px. Rendering it as a real <h1> lets .settings-shell h1 set
          that fluid size and lets the h1's own line box own the height; the
          inline-block bar inside is drawn at cap height. A .skel-title.lg (36px)
          here was ~15-30px short of the heading it replaces. */}
      <h1 aria-hidden="true">
        <Skel w={220} h="0.72em" r={10} style={{ display: "inline-block", verticalAlign: "middle" }} />
      </h1>

      <div className="settings-grid" aria-hidden="true">
        {/* Left nav column: General / Usage pills. Real <button>s because
            settings.css targets them by ELEMENT (.settings-nav button) — that is
            what supplies width:100% on desktop and flex:1 + the 44px floor in
            the ≤720px segmented row. `disabled` keeps them inert and untabbable. */}
        <nav className="settings-nav">
          {[0, 1].map((i) => (
            <button key={i} type="button" disabled style={BARE}>
              <Skel w="100%" h={40} r={10} style={{ minHeight: "inherit" }} />
            </button>
          ))}
        </nav>

        {/* Right pane: Profile card, Custom-instructions card, then the actions row. */}
        <div className="settings-pane">
          <div className="settings-section">
            {/* Real <h2> so .settings-section h2 (18/600) sets the line box. */}
            <h2>
              <Skel w="34%" h="0.72em" r={8} style={{ display: "inline-block", verticalAlign: "middle" }} />
            </h2>
            {/* Avatar, Full name, "What should we call you", What you do,
                Email, Plan — the six rows GeneralTab renders, in order. */}
            <SkelRow control="avatar" />
            <SkelRow control="field" />
            <SkelRow control="field" />
            <SkelRow control="field" />
            <SkelRow control="value" />
            <SkelRow control="value" />
          </div>

          <div className="settings-section">
            <h2>
              <Skel w="48%" h="0.72em" r={8} style={{ display: "inline-block", verticalAlign: "middle" }} />
            </h2>
            <div className="settings-row col">
              {/* .hint, then the instructions textarea — full-width in the `col`
                  variant and floored at min-height:96px by settings.css. */}
              <div className="hint">
                <Skel variant="line" w="90%" h="1.2em" />
              </div>
              <Skel w="100%" h={96} r={10} />
            </div>
          </div>

          {/* Save row — a sibling of both cards, exactly where GeneralTab puts it. */}
          <div className="settings-actions">
            <span className="settings-save" style={{ ...BARE, display: "block" }}>
              <Skel w={140} h={40} r={10} style={{ minHeight: "inherit" }} />
            </span>
          </div>
        </div>
      </div>
    </>
  );
}
