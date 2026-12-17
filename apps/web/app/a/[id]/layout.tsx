// Server metadata for /a/<shareId> — the PUBLIC shared-artifact page. page.tsx
// is "use client" (it fetches the artifact in the browser through the
// /api/backend proxy), so it can't export generateMetadata itself; this layout
// is the only place Next.js runs a server-side resolver on the dynamic route.
//
// Policy mirrors /s/<id>: user-generated content over an unbounded, UNGUESSABLE
// id space (the share id IS the capability), so robots noindex,follow — never
// index a share link, but do follow the outbound "Made with Poly AI Assistant" /
// sign-up links. We still self-canonicalize per id (so tracking-param variants
// collapse onto the clean /a/<id> URL) and list only en + x-default: each share
// is one URL that serves either language, with no separate /ar counterpart, so
// an `ar` alternate would declare a URL that doesn't exist. OG/Twitter cards
// (1200x630) are inherited from the root app/opengraph-image.tsx +
// app/twitter-image.tsx; only the title/description copy is overridden.
//
// The title deliberately does NOT include the artifact's own title: resolving it
// here would need a server-side fetch of the shared artifact on every crawl of a
// noindex page, and the artifact title is attacker-controlled text that would
// end up in the unfurl. The client page renders the real title in the document.
import type { Metadata } from "next";

export async function generateMetadata(
  { params }: { params: Promise<{ id: string }> },
): Promise<Metadata> {
  const { id } = await params;
  const path = `/a/${id}`;
  const title = "Shared artifact";
  const description =
    "A shared, read-only Poly AI Assistant artifact. Build your own interactive visuals, documents and code in a free AI assistant in English and Arabic.";
  return {
    title,
    description,
    alternates: {
      canonical: path,
      languages: {
        en: path,
        "x-default": path,
      },
    },
    openGraph: {
      type: "website",
      url: path,
      title,
      description,
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
    },
    // Capability URLs over an unbounded id space — keep them out of the index
    // but still follow the outbound links.
    robots: { index: false, follow: true },
  };
}

export default function PublicArtifactLayout({ children }: { children: React.ReactNode }) {
  return children;
}
