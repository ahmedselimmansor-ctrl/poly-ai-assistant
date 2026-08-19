import ProjectsSkeleton from "./ProjectsSkeleton";

/**
 * Route-level loading UI for /projects. Server component (no "use client") so
 * Next.js can stream it instantly while the page chunk loads.
 *
 * ProjectsSkeleton is self-contained — it IS the real `.projects-index` shell
 * and carries role="status" / aria-busy / the off-screen label — so there is no
 * <SkelScreen> wrapper here. That wrapper added a `.ps-skel` box whose
 * `padding: clamp(20px, 4vw, 40px)` stacked ON TOP of .projects-index's own
 * 32px (16px on phones) gutters, so the entire page sat 20-40px in from where
 * it lands and snapped outward on arrival — worst on a 375px phone, where it
 * ate a tenth of the usable width.
 *
 * AppShell keeps the real sidebar mounted while this renders (/projects is one
 * of its showSidebar routes), so nothing here draws a sidebar rail.
 */
export default function Loading() {
  return <ProjectsSkeleton />;
}
