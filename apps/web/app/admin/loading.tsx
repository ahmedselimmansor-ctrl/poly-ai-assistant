import AdminSkeleton from "./AdminSkeleton";

/**
 * Route-level loading UI for /admin — a SERVER component (no "use client").
 * Renders the shared admin-shell skeleton so the streaming placeholder mirrors
 * the real fixed-sidebar + topbar + KPI/chart layout instead of a centered
 * spinner. The same component backs the in-component auth gate in page.tsx, so
 * both loading states are identical.
 *
 * No <SkelScreen> wrapper: AdminSkeleton IS the real `.admin-layout` grid (which
 * is full-height, with .admin-main as the only scroller) and already carries
 * role="status" / aria-busy / the off-screen label. Nesting it inside .ps-skel's
 * padded block box would inset the fixed sidebar and break that scroller.
 * AppShell renders no sidebar on /admin, so this rail is the only one on screen.
 */
export default function Loading() {
  return <AdminSkeleton />;
}
