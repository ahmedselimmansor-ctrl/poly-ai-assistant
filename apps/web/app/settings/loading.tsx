import SettingsSkeleton from "./SettingsSkeleton";

/**
 * Route-level loading state for /settings. Server component (no "use client").
 *
 * This is byte-for-byte the container page.tsx's own `if (loading)` branch
 * renders, so the route placeholder and the in-component one are the same box —
 * navigating in, then waiting on useAuth, produces one continuous skeleton
 * instead of two subtly different ones.
 *
 * NOT wrapped in <SkelScreen>: that adds .ps-skel, whose own
 * `padding: clamp(20px, 4vw, 40px)` competes with .settings-shell's
 * `padding: 32px 24px 80px` on the very same element — the placeholder's gutters
 * then depended on stylesheet order rather than on the page's own rule. The
 * accessible-status plumbing SkelScreen used to supply (role/aria-busy + the
 * off-screen label) is here and inside SettingsSkeleton instead, so both call
 * sites get it. AppShell keeps the real sidebar mounted underneath, so nothing
 * here draws a sidebar rail.
 */
export default function Loading() {
  return (
    <div className="settings-shell" role="status" aria-busy="true">
      <SettingsSkeleton />
    </div>
  );
}
