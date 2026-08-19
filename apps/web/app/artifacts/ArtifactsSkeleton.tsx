import { Fragment, type CSSProperties } from "react";
import { Skel } from "../components/Skeleton";
import "./artifacts.css";

/**
 * Loading placeholder for the artifact LIBRARY (/artifacts).
 *
 * /artifacts had no `loading.tsx` of its own, so App Router handed it the root
 * app/loading.tsx — the HOME/CHAT skeleton (greeting + 132px composer + starter
 * chips). A card grid was being previewed as a chat composer, which is not a
 * "slightly off" skeleton: nothing about it survives into the real page, so the
 * whole viewport reflows the moment the library mounts.
 *
 * The fix follows this codebase's skeleton technique: build the placeholder out
 * of the REAL layout classes (`.art-page`, `.art-head`, `.art-title-row`,
 * `.art-grid`, `.art-card`, `.art-cover`, `.art-card-body`, `.art-card-title`,
 * `.art-card-meta`, `.art-badge`, `.art-card-foot`, `.art-act`) and let <Skel>
 * supply only the shimmer fill inside them. Two things fall out for free:
 *
 *   • Column count. `.art-grid` is the same element the real grid is, so it
 *     collapses through the identical breakpoints — auto-fill minmax(240px,1fr)
 *     → minmax(min(100%,200px),1fr) at ≤700px → a single column at ≤430px. A
 *     hand-rolled grid would have had to re-derive those and would drift the
 *     first time artifacts.css changed.
 *   • Touch sizing. `.art-act` grows from 32px to a 44px floor under
 *     `(max-width:768px),(pointer:coarse)`, so the card footer is the right
 *     height on a phone instead of a desktop-sized strip. Same reason the root
 *     loading.tsx reuses `.home-chip` rather than hardcoding 38px.
 *
 * The shimmer blocks sit INSIDE the real chrome (a 34px block in `.art-cover`,
 * matching `.art-cover svg`; a 15px block in each `.art-act`, matching
 * `.art-act svg`), so the card is the real card with its text greyed out rather
 * than a rectangle the same colour as one.
 *
 * Measured against the real markup at 375 / 430 / 700 / 1280 (per the handbook
 * rule that CSS is read but layout is measured): head, card and grid heights
 * agree to the subpixel at every one, so the swap to real content is a
 * repaint, not a reflow.
 *
 * No sidebar rail is drawn: /artifacts renders on AppShell's chrome'd branch,
 * where `showSidebar` is false for this path anyway and the shell already owns
 * whatever chrome exists — a skeleton that painted its own would double it.
 *
 * No hooks → safe in the server-component route `loading.tsx`. artifacts.css is
 * imported here rather than relied on from page.tsx: during a client-side
 * navigation this file can render before page.tsx's own module (and therefore
 * its CSS import) is evaluated, and an unstyled `.art-grid` is a single column
 * of full-width boxes. Same reason GallerySkeleton imports gallery.css.
 */

const srOnly: CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap",
};

/**
 * Six cards. At the 1200px page cap that is 4 + 2 — a filled first row plus the
 * start of a second, i.e. enough to reach the fold on a laptop; on a phone
 * (`.art-grid` at one column, ~318px per card) six is a couple of screens of
 * scroll rather than the ten-plus a desktop-tuned count would produce. It is
 * also the count page.tsx's own in-component loading branch renders, so the
 * route skeleton and the mounted page's skeleton agree.
 */
const CARD_COUNT = 6;

/**
 * A run of word-shaped bars that WRAPS like the sentence it stands in for.
 *
 * The usual "N fixed-width lines" skeleton silently encodes a viewport: the
 * library blurb is 2 lines at 1280px and 3 lines at 375px, and a hardcoded 2
 * left the phone header 21.6px short — which then shifts the entire grid the
 * instant the real copy lands. Because these bars are inline-level with real
 * spaces between them, the browser breaks them exactly where it would break
 * text of the same total width, so the block re-wraps to the right number of
 * lines at every width with no media query of our own.
 *
 * Widths are in `em`, so they track the element's font-size (13.5px for
 * `.art-sub`, 14px for `.art-card-title`) instead of pinning a pixel measure
 * that only holds at one breakpoint. Each entry is one word: roughly 0.5em per
 * character in this sans at these sizes.
 *
 * `vertical-align: baseline` + inline-block is also what gives the containing
 * block a real line box, so the element measures one true line of its own font
 * rather than whatever height we guessed for `line-height: normal`.
 *
 * RTL: inline layout follows the reading direction, so the bars re-flow for
 * free. The Arabic copy is a different length, so the line count can differ by
 * one there — the alternative (no placeholder text at all) is worse in both.
 */
function WordBars({ words, h }: { words: number[]; h: string }) {
  return (
    <>
      {words.map((w, i) => (
        <Fragment key={i}>
          {/* A real space between the bars — a JSX array inserts none, and
              without it the whole run is one unbreakable word. */}
          {i > 0 && " "}
          <Skel
            w={`${w}em`}
            h={h}
            r={5}
            style={{ display: "inline-block", verticalAlign: "baseline" }}
          />
        </Fragment>
      ))}
    </>
  );
}

/**
 * The `.art-sub` blurb ("Everything you have saved from a chat: …"), word by
 * word. 24 words ≈ 56em ≈ 760px, which wraps to 2 lines against the 62ch cap on
 * a desktop and 3 lines in a phone's 343px column — matching the real copy at
 * both.
 */
const SUB_WORDS = [5, 1.5, 2, 2.5, 2, 0.5, 2.5, 5.5, 4, 4.5, 4.5, 1.5, 2.5, 2, 1.5, 1, 2, 1.5, 1, 2.5, 1, 2, 0.5, 2.5];

/**
 * A representative card title — five words ≈ 20em ≈ 280px at 14px, i.e. the
 * length of a typical model-authored title ("Interactive revenue dashboard 2024
 * breakdown"). That width is deliberately between the two card widths that
 * matter: it wraps to 2 lines in a multi-column card (244px of content at
 * 1280px, 187px at 700px) and sits on 1 line in the single-column phone card
 * (323px at 375px). Both are the heights the real grid actually settles at —
 * grid rows stretch to their tallest card, so on desktop one 2-line title in a
 * row of four sets the row height, while a 1-column list is per-card.
 */
const TITLE_WORDS = [5.5, 3.6, 4.8, 2.6, 2.5];

/**
 * One card placeholder, structurally identical to a real `.art-card`: cover
 * glyph, title, kind badge, relative time, and the three footer controls
 * (rename, share, delete-at-the-end).
 *
 * `pointer-events:none` because `.art-card:hover` lifts the card 3px — a
 * placeholder that reacts to the cursor invites a click on nothing.
 *
 * No `data-kind`: the kind hue is genuinely unknown before the list resolves,
 * and it drives colour only (`--hue`/`--hue-soft`/`--hue-line`), never
 * geometry, so leaving the default indigo costs nothing in layout terms and
 * avoids inventing a library composition the user does not have.
 */
function ArtifactCardSkel() {
  return (
    <div className="art-card" aria-hidden="true" style={{ pointerEvents: "none" }}>
      {/* A div, not the real <button> — there is nothing to press yet, and a
          disabled button here would be a focus stop on a placeholder. */}
      <div className="art-card-open" style={{ cursor: "default" }}>
        {/* `.art-cover` carries the 16/9 aspect-ratio that sets most of the
            card's height; the block inside is the 34px kind glyph. */}
        <span className="art-cover">
          <Skel w={34} h={34} r={9} />
        </span>

        <span className="art-card-body">
          {/* The real `.art-card-title` element, clamp and all. The clamp works
              on line boxes, and these bars are inline-level, so a title that
              runs long is capped at 2 lines here exactly as the real one is. */}
          <span className="art-card-title">
            <WordBars words={TITLE_WORDS} h="0.66em" />
          </span>

          {/* Meta row: the real pill chrome with a bar where the label goes.
              The explicit 19px is the badge's own height with no text in it —
              an 11px line box (~13px) plus its 2px×2 padding and 1px×2 border,
              border-box (dashboard.css:1). It has to be stated: `.art-badge` is
              an inline-flex box with no fixed height, so with only a 9px bar
              inside it would collapse to 15px and shorten every card by 4px.
              `.art-badge` carries no responsive rule, so the value is stable
              across viewports. */}
          <span className="art-card-meta">
            <span className="art-badge" style={{ height: 19 }}>
              <Skel w={54} h={9} r={5} />
            </span>
            <span className="art-card-time">
              <Skel variant="line" w={72} h={10} r={5} />
            </span>
          </span>
        </span>
      </div>

      {/* Footer controls. Each `.art-act` is the real control box (32px desktop,
          44px floor on coarse pointers / ≤768px) holding a 15px glyph block —
          the same size `.art-act svg` is. `.art-act-end` keeps the delete
          control pushed to the inline end, mirroring the real footer. */}
      <div className="art-card-foot">
        <span className="art-act"><Skel w={15} h={15} r={4} /></span>
        <span className="art-act"><Skel w={15} h={15} r={4} /></span>
        <span className="art-act art-act-end"><Skel w={15} h={15} r={4} /></span>
      </div>
    </div>
  );
}

/**
 * The grid on its own — the part that swaps for the loaded cards. Exported so
 * page.tsx's in-component loading branches can render the identical grid
 * instead of their current `.art-skel` boxes (whose 4/3 aspect-ratio measures
 * 205px against a real card's 282px at 1280px, so the grid still jumps once the
 * list arrives).
 */
export function ArtifactsGridSkeleton({ count = CARD_COUNT }: { count?: number } = {}) {
  return (
    <div className="art-grid" aria-hidden="true">
      {Array.from({ length: count }).map((_, i) => (
        <ArtifactCardSkel key={i} />
      ))}
    </div>
  );
}

/** Full-page library skeleton: `.art-page` shell + head + card grid. */
export default function ArtifactsSkeleton() {
  return (
    <div className="art-page" role="status" aria-busy="true">
      {/* The shimmer blocks are all aria-hidden, so this is the only thing a
          screen reader gets — without it the status region announces nothing. */}
      <span style={srOnly}>Loading artifacts…</span>

      <div className="art-head" aria-hidden="true">
        {/* `.art-title-row` aligns on the BASELINE, which a box with no text has
            to synthesize from its bottom edge — that would drop the count bar
            below the title bar. Centering is the honest equivalent here, and the
            row height is set by the h1 either way. */}
        <div className="art-title-row" style={{ alignItems: "center" }}>
          {/* The h1 is the real element, so its 34px → 27px (≤700px) size still
              drives the row. The bar inside is inline-block on the baseline and
              the h1 gets no height of its own: an inline-level child forces a
              normal line box, so the h1 measures exactly one real line of
              Instrument Serif at whatever the clamped size is. Pinning a height
              in em instead means guessing the font's `line-height:normal`
              ratio — measured, that guess ran 2.8px tall per heading. */}
          <h1>
            <Skel w={168} h="0.6em" r={10} style={{ display: "inline-block", verticalAlign: "baseline" }} />
          </h1>
          {/* The "N items" count. */}
          <Skel variant="line" w={56} h={11} r={6} />
        </div>

        {/* `.art-sub` — the real element, so its 62ch cap and 13.5px/1.6 rhythm
            wrap the placeholder exactly where the copy wraps. */}
        <p className="art-sub">
          <WordBars words={SUB_WORDS} h="0.62em" />
        </p>
      </div>

      <ArtifactsGridSkeleton />
    </div>
  );
}
