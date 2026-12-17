// Server metadata for /s/<id> shared-answer snapshots. page.tsx is "use client"
// (it fetches share.get(id) in the browser via the cookie-gated /api/backend
// proxy), so it can't export generateMetadata — the layout is the only place
// Next.js runs a server-side resolver on this dynamic route.
//
// Policy: these are user-generated answer snapshots over an UNBOUNDED id space,
// so we set robots noindex,follow — keep them out of the index (thin/duplicate
// UGC, crawl-budget waste) while still following the Remix/Sign-up CTAs. Even
// under noindex we self-canonicalize per id (so tracking-param variants collapse
// onto the clean /s/<id> URL) and list only en + x-default (each snapshot is one
// URL that serves either language, with no separate /ar counterpart — an `ar`
// alternate would declare an Arabic URL that doesn't exist). OG/Twitter cards (1200x630)
// are inherited from the root app/opengraph-image.tsx + app/twitter-image.tsx;
// we override only the title/description copy for the share unfurl.
import type { Metadata } from "next";

export async function generateMetadata(
  { params }: { params: Promise<{ id: string }> },
): Promise<Metadata> {
  const { id } = await params;
  const path = `/s/${id}`;
  const title = "Shared answer";
  const description =
    "A shared, read-only Poly AI Assistant answer. Remix the question in Poly AI Assistant or create a free account on an AI assistant in English and Arabic.";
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
    // UGC snapshots over an unbounded id space — keep out of the index but
    // still follow the outbound Remix / Sign-up links.
    robots: { index: false, follow: true },
  };
}

export default function SharedAnswerLayout({ children }: { children: React.ReactNode }) {
  return children;
}
