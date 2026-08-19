import type { CSSProperties } from "react";
import { Skel, SkelText } from "../../components/Skeleton";

/**
 * Skeleton for the public shared-answer view (`/s/<id>`).
 *
 * Mirrors the real page (`page.tsx`): a centered column capped at the same
 * `clamp(280px, calc(100vw - 40px), 760px)`, a brand/sign-up header row, then
 * ONE `.share-sheet` card holding the meta label, the serif title and the
 * answer body, and finally the footer CTA row.
 *
 * The single card matters. This used to render the title block and the answer
 * as two separate BORDERLESS blocks in the outer `gap: 24` column. The loaded
 * page puts both inside `.share-sheet` — a bordered panel with
 * `padding: clamp(22px, 4vw, 40px)` — so on arrival every line of prose jumped
 * inward by up to 40px, the card chrome appeared around it, and the column lost
 * one 24px gap. That is the exact CLS this skeleton exists to prevent.
 *
 * `.share-sheet` / `.share-aurora` are declared in page.tsx's own inline
 * `<style>` element, which does not exist in the DOM yet when the route
 * `loading.tsx` renders this standalone — so both are duplicated here as inline
 * styles rather than referenced by class. That duplication is deliberate; keep
 * the two in step.
 *
 * PUBLIC PAGE: `/s/<id>` matches AppShell's PUBLIC_ROUTE, so the real page has
 * no sidebar and no app chrome. Nothing here draws any.
 *
 * Used by both the route `loading.tsx` and the in-component loading branch in
 * `page.tsx`; that branch passes `chromeless` because the page's own wrapper +
 * header row are already on screen.
 *
 * No hooks → safe in a server-component `loading.tsx`. RTL-safe: everything is
 * block-axis or logical (`margin-inline`, `padding-inline`), so nothing sits on
 * the wrong side once the page stamps `dir="rtl"` for an Arabic answer.
 */

const COLUMN = "clamp(280px, calc(100vw - 40px), 760px)";

/** Mirrors page.tsx's `.share-sheet` rule (bordered panel around the answer). */
const SHEET: CSSProperties = {
  position: "relative",
  border: "1px solid var(--border)",
  borderRadius: 20,
  background: "var(--panel-solid)",
  padding: "clamp(22px, 4vw, 40px)",
  boxShadow: "var(--shadow-lg)",
};

const SR_ONLY: CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap",
};

/** The skeleton body (the sheet + the footer CTA row). Shared by both modes. */
function Body() {
  return (
    <>
      <div style={{ width: "100%", maxWidth: COLUMN }} aria-hidden="true">
        <div style={SHEET}>
          {/* Meta label + serif title — the real block is gap 6 with a 14px
              margin under it, INSIDE the sheet. */}
          <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 14 }}>
            <Skel variant="line" w={170} h={12} r={6} />
            {/* The real h1 is clamp(18px,5vw,36px)/1.15, so size the placeholder
                in `em` against that same clamp rather than a desktop-only px
                height that would tower over a 375px phone's 18px title. */}
            {/* Plain divs, not <h1>s: the real title is ONE heading, and the
                sizing here comes from the inline font-size the `em` heights
                resolve against — not from a class that needs an h1 to match. */}
            {["82%", "54%"].map((w) => (
              <div key={w} style={{ fontSize: "clamp(18px,5vw,36px)", lineHeight: 1.15 }}>
                <Skel variant="title" w={w} h="0.8em" r={8} />
              </div>
            ))}
          </div>

          {/* Answer body: prose + the sources grid AssistantMessage renders. */}
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            <SkelText lines={10} />
            {/* Reuse the real page's .msg-sources-grid (dashboard.css, global via
                layout.tsx) so the same @media(max-width:480px){grid-template-columns:1fr}
                at dashboard.css:2607 collapses this to 1 col on phones instead of
                an inline auto-fill that can show 2 cols. */}
            <div className="msg-sources-grid" style={{ marginTop: 4 }}>
              {[0, 1, 2, 3].map((i) => <Skel key={i} w="100%" h={64} r={12} />)}
            </div>
          </div>
        </div>
      </div>

      {/* Footer CTA row — outside the sheet, exactly as on the loaded page. */}
      <div
        style={{
          width: "100%",
          maxWidth: COLUMN,
          marginTop: 12,
          display: "flex",
          gap: "clamp(8px, 2vw, 14px)",
          alignItems: "center",
          justifyContent: "center",
          flexWrap: "wrap",
          borderTop: "1px solid var(--border)",
          paddingTop: 22,
        }}
        aria-hidden="true"
      >
        <Skel variant="btn" w={180} h={40} r={12} />
        <Skel variant="line" w={140} h={14} r={6} />
      </div>
    </>
  );
}

/**
 * @param chromeless when true, renders only the skeleton body — for use inside
 * `page.tsx`, whose own wrapper + header row are already on screen. Defaults to
 * the full-page version (own wrapper + header) for the route `loading.tsx`.
 */
export default function SharedAnswerSkeleton({ chromeless = false }: { chromeless?: boolean }) {
  if (chromeless) {
    // page.tsx already provides the outer column + header row; just the body.
    return <Body />;
  }

  return (
    <div
      role="status"
      aria-busy="true"
      style={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        // Mirrors page.tsx's wrapper padding EXACTLY, notch insets included —
        // an inline padding without the env() max() left the header and sheet
        // under the notch in landscape and then shifted them on hydration.
        paddingBlock: "clamp(24px,6vw,40px)",
        paddingInline:
          "max(clamp(12px,4vw,20px), env(safe-area-inset-left)) max(clamp(12px,4vw,20px), env(safe-area-inset-right))",
        gap: 24,
        // WOW-21 — mirror page.tsx's .share-aurora background inline (duplicated
        // rather than shared, since this also renders standalone via
        // loading.tsx, before page.tsx's own <style> tag exists in the DOM).
        background:
          "radial-gradient(1100px 520px at 50% -6%, var(--cyan-soft), transparent 60%), " +
          "radial-gradient(820px 460px at 88% 8%, var(--purple-soft), transparent 55%), " +
          "var(--bg)",
      }}
    >
      <span style={SR_ONLY}>Loading…</span>

      {/* Header row: brand link + sign-up link */}
      <div
        style={{
          width: "100%",
          maxWidth: COLUMN,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "clamp(8px, 2vw, 12px)",
        }}
        aria-hidden="true"
      >
        <Skel variant="line" w={92} h={11} r={6} />
        <Skel variant="line" w={56} h={13} r={6} />
      </div>

      <Body />
    </div>
  );
}
