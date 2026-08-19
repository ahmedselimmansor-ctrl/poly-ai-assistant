import type { CSSProperties, ReactNode } from "react";

/**
 * Shimmer-skeleton primitives — the project-wide replacement for the plain
 * "Loading…" spinner. These render plain markup with no hooks, so they are safe
 * inside server-component `loading.tsx` route files AND client components.
 *
 * The shimmer + tint live in tokens.css (.skel and friends); these components
 * just compose the primitives into page-shaped placeholders.
 */

/**
 * Shape variants, all defined in tokens.css as `.skel-<variant>`.
 *
 * `card` is currently unused by any page skeleton (they build card shells out
 * of <SkelCard> or a real class instead) but is kept: the variant union is part
 * of the published API and skeletons are being composed against it right now.
 * Deleting it would be a breaking change for a dead-code win.
 */
type SkelVariant = "line" | "title" | "circle" | "chip" | "btn" | "card";

/**
 * The off-screen status text used by <SkelScreen>. `clip` is the legacy recipe
 * and `clip-path` the modern one — both are kept because dropping either
 * revives a different old bug (engines that ignore the deprecated `clip`, and
 * engines that mis-handle `clip-path` on a 1px box). Deliberately NOT
 * `display: none` / `visibility: hidden`: either would remove the text from the
 * accessibility tree, which is the one thing this span exists to be in.
 */
const srOnly: CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  margin: -1,
  padding: 0,
  border: 0,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  clipPath: "inset(50%)",
  whiteSpace: "nowrap",
};

/** A single shimmer block. Size via w/h (number → px, or any CSS length). */
export function Skel({
  w,
  h,
  r,
  variant,
  className,
  style,
}: {
  w?: number | string;
  h?: number | string;
  r?: number | string;
  variant?: SkelVariant;
  className?: string;
  style?: CSSProperties;
}) {
  const cls = ["skel", variant && `skel-${variant}`, className].filter(Boolean).join(" ");
  return (
    <span
      className={cls}
      aria-hidden="true"
      style={{ width: w, height: h, borderRadius: r, ...style }}
    />
  );
}

/** A paragraph of shimmer text lines with naturally varied widths. */
export function SkelText({
  lines = 3,
  className,
  style,
}: {
  lines?: number;
  className?: string;
  style?: CSSProperties;
}) {
  const widths = ["100%", "94%", "97%", "86%", "72%", "90%", "80%"];
  return (
    <span className={["skel-stack", className].filter(Boolean).join(" ")} aria-hidden="true" style={style}>
      {Array.from({ length: lines }).map((_, i) => (
        <Skel key={i} variant="line" w={widths[i % widths.length]} />
      ))}
    </span>
  );
}

/**
 * A glass card placeholder: optional title line + N body lines. The shell's
 * look lives in `.skel-card-shell` (tokens.css) rather than inline here so it
 * reads the radius token and can shed padding on a phone; `style` still
 * overrides it, inline beating the class as before.
 */
export function SkelCard({
  lines = 3,
  withTitle = true,
  className,
  style,
}: {
  lines?: number;
  withTitle?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <div
      className={["skel-card-shell", className].filter(Boolean).join(" ")}
      aria-hidden="true"
      style={style}
    >
      {withTitle && <Skel variant="title" w="42%" />}
      <SkelText lines={lines} />
    </div>
  );
}

/**
 * Full-screen accessible loading region. Renders the supplied skeleton content
 * and an off-screen status message for screen readers. Use as the body of a
 * route `loading.tsx` or an in-component loading branch.
 */
export function SkelScreen({
  children,
  label = "Loading",
  className,
}: {
  children: ReactNode;
  label?: string;
  className?: string;
}) {
  return (
    <div className={["ps-skel", className].filter(Boolean).join(" ")} role="status" aria-busy="true">
      <span style={srOnly}>{label}…</span>
      {children}
    </div>
  );
}
