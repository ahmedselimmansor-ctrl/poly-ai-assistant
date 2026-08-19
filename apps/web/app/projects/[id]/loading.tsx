import ProjectSkeleton from "./ProjectSkeleton";

/**
 * Route-level loading UI for /projects/[id]. Server component (no "use client")
 * so Next.js can stream it instantly while the page chunk loads.
 *
 * ProjectSkeleton is self-contained — it IS the real `.project-page.sp-2col`
 * grid and carries role="status" / aria-busy / the off-screen label — so there
 * is no <SkelScreen> wrapper here. That wrapper added a `.ps-skel` box whose
 * `padding: clamp(20px, 4vw, 40px)` inset the whole two-column workspace, so the
 * sub-sidebar started 20-40px off its real edge and slid outward on arrival.
 * The grid is also full-height by design (`.project-page { height: 100% }`);
 * nesting it in a padded block box breaks that.
 *
 * The app shell renders no sidebar on this route (the page owns the project
 * sub-sidebar), so the skeleton's own rail is the only one on screen.
 */
export default function Loading() {
  return <ProjectSkeleton />;
}
