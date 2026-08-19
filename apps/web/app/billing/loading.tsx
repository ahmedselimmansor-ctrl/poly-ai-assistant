import BillingSkeleton from "./BillingSkeleton";

/**
 * Route-level loading UI for /billing. Server component (no "use client") so
 * Next streams it immediately while the page chunk and the plans/providers
 * fetches resolve.
 *
 * BillingSkeleton is self-contained — it owns the real `.bil-page` shell plus
 * role="status" / aria-busy / the off-screen label — so there is no <SkelScreen>
 * wrapper here: .ps-skel's own padding would inset the full-bleed page and its
 * aurora, which is a shift the real page never makes.
 */
export default function Loading() {
  return <BillingSkeleton />;
}
