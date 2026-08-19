// Route-level loading skeleton for the Arabic (RTL) marketing surface
// (/ar, /ar/models, /ar/use-cases + their detail pages, and the Arabic legal
// tree). The shell is identical to the English marketing skeleton — the `.mkt-*`
// chrome and the shimmer blocks are all block-axis or logical, and tokens.css
// reverses the `.skel` sweep under `[dir="rtl"]`, so everything mirrors from the
// layout's dir="rtl" with no second implementation. Reuse the exact same
// component to keep the two in lock-step.
//
// It is a CLIENT component (the shared module is "use client" and reads
// usePathname to pick the legal / article / listing shape), and it normalises
// the leading `ar` segment so /ar/privacy resolves to the same shape as
// /privacy. The previous note here called it "Server component (no hooks)",
// which the re-exported module has not been since it became path-aware.
export { default } from "../(marketing)/loading";
