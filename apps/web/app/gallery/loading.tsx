import GallerySkeleton from "./GallerySkeleton";

// Instant Suspense fallback shown the moment a user navigates to /gallery,
// before the page's media + auth resolve. A layout-mirroring skeleton (header +
// toolbar + tab row + the active tab's body) reads as the Library greyed out,
// not a generic spinner. Shares GallerySkeleton with the in-component
// auth-loading branch in page.tsx so the two are identical.
// Server component — no "use client".
//
// It renders the DEFAULT (images) shape on purpose. GalleryView seeds `tab` to
// "images" and only adopts `?tab=` / `?only=` in a mount effect, so images is
// what a cold load paints first either way. Reading the query here would mean
// useSearchParams() in a file that IS a Suspense fallback and therefore cannot
// be wrapped in a boundary of its own (see the note in AppShell.tsx:186) — the
// tab-accurate shape belongs in page.tsx's own loading branch, which already
// holds the state. `hideTabs` / `tab` exist on the skeleton for that caller.
export default function Loading() {
  return <GallerySkeleton />;
}
