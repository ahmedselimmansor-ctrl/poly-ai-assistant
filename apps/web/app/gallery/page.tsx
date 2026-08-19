import type { Metadata } from "next";
import { GalleryView } from "./GalleryView";

// Gated route: keep it out of the search index. robots.txt + the auth 307
// only prevent crawling, not indexing-by-reference, so add an explicit
// noindex here (this page.tsx is a server component, so metadata is allowed).
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

// The standalone /gallery route — a thin wrapper around the GalleryView
// component, which is also embedded as a scoped "Library" view inside the
// Image feature page (so its sidebar stays). Keeping the route's default
// export prop-less satisfies Next's PageProps type check.
export default function GalleryPage() {
  return <GalleryView />;
}
