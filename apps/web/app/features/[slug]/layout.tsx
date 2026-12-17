// Per-feature page metadata. The page.tsx is "use client" so it can't
// export generateMetadata directly — the layout is server-side and the
// only place Next.js will run our title resolver on a dynamic route.
//
// For the public slugs this layout also emits a per-slug SoftwareApplication
// JSON-LD node (invisible structured data) as a sibling of {children}. The
// visible descriptive copy + FAQ that used to render here were removed at the
// owner's request — they appeared as raw text under the live studio UI. The
// invisible schema stays (no UX impact); page SEO otherwise comes from the
// title/description/OG in generateMetadata + the root-layout entity graph.
import type { Metadata } from "next";

const SITE_URL = "https://polyaiassistant.com";

// The two slugs that are public/indexable (mirrors middleware FEATURE_PUBLIC).
// Any slug NOT in this set is gated and must be noindex.
const PUBLIC_SLUGS = ["image", "presentation"] as const;

const TITLES: Record<string, string> = {
  "image":          "AI Image Generator: Create & Edit Visuals",
  "presentation":   "AI Presentation Maker: Prompt to Slides",
};

const DESCRIPTIONS: Record<string, string> = {
  "image":        "Poly AI Assistant is an AI image generator in English and Arabic. Create, edit, inpaint and upscale on-brand visuals in one fast workspace. Try free.",
  "presentation": "Poly AI Assistant is an AI presentation maker: turn a prompt into a polished deck with auto-layout and PPTX/PDF export. English and Arabic. Start free.",
};

export async function generateMetadata(
  { params }: { params: Promise<{ slug: string }> },
): Promise<Metadata> {
  const { slug } = await params;
  const isPublic = (PUBLIC_SLUGS as readonly string[]).includes(slug);
  const label = TITLES[slug] || "Feature";

  // Any slug outside PUBLIC_SLUGS must never be indexed via the inherited home
  // canonical — emit explicit noindex and no canonical. The example this comment
  // used to name was `video`, which no longer exists: the catalog (i18n.ts) now
  // ships only image + presentation, so this branch guards a stray or typo'd
  // URL rather than a route we actually serve.
  if (!isPublic) {
    return {
      title: label,
      robots: { index: false, follow: false },
    };
  }

  const path = `/features/${slug}`;
  const description = DESCRIPTIONS[slug] ?? `Poly AI Assistant for ${label.toLowerCase()}.`;
  // OG/Twitter titles don't go through the site title template, so they
  // carry the brand suffix explicitly.
  const socialTitle = `${label} · Poly AI Assistant`;
  return {
    title: label,
    description,
    alternates: {
      canonical: path,
      // No Arabic counterpart exists for /features/*, so only self + x-default.
      languages: { en: path, "x-default": path },
    },
    openGraph: {
      title: socialTitle,
      description,
      url: `${SITE_URL}${path}`,
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      site: "@polyaiassistant",
      creator: "@polyaiassistant",
      title: socialTitle,
      description,
    },
  };
}

// Crawlable, server-rendered SEO copy for each public feature. The client
// page renders an interactive (JS-only) UI with no body text, so this is the
// only descriptive content search engines can read on these routes.
type SeoContent = {
  h1: string;
  h2: string;
  paragraphs: string[];
  faq: { q: string; a: string }[];
  applicationCategory: string;
  featureList: string[];
};

const SEO_CONTENT: Record<string, SeoContent> = {
  image: {
    h1: "AI Image Generator",
    h2: "Create, edit and upscale on-brand visuals with Poly AI Assistant",
    paragraphs: [
      "Poly AI Assistant is an AI image generator built for teams that work in both English and Arabic. Describe what you need in plain language and turn text into images in seconds, then refine the result with editing, inpainting, outpainting, background removal and high-resolution upscaling — all inside one fast, browser-based workspace. There is nothing to install and it is free to try.",
      "Beyond one-off generations, Poly AI Assistant helps you stay on brand. Lock a visual style, reuse reference images, generate consistent variations for campaigns and export clean, ready-to-use assets for social, web and print. Whether you are a marketer producing ad creative, a designer exploring concepts or a founder building a brand from scratch, the AI image generator keeps your colors, look and tone consistent across every visual you make. الإنشاء والتحرير باللغتين العربية والإنجليزية في مساحة عمل واحدة.",
    ],
    faq: [
      { q: "Is the Poly AI Assistant image generator free to try?", a: "Yes. You can create and edit images for free to see how Poly AI Assistant fits your workflow before upgrading." },
      { q: "Can I edit or inpaint existing images?", a: "Yes. You can upload an image and use inpainting, outpainting, background removal and upscaling to refine it without starting over." },
      { q: "Does it work in Arabic and English?", a: "Yes. Poly AI Assistant supports both languages end to end, so you can prompt and work in English and Arabic in the same workspace, with full right-to-left layout." },
      { q: "Can I keep my visuals on-brand?", a: "Yes. You can lock a style and reuse references so generated images stay consistent with your brand colors and look." },
    ],
    applicationCategory: "DesignApplication",
    featureList: [
      "Text-to-image generation",
      "Image editing and inpainting",
      "Outpainting and background removal",
      "High-resolution upscaling",
      "On-brand style and variations",
      "Prompting in English and Arabic",
    ],
  },
  presentation: {
    h1: "AI Presentation Maker",
    h2: "Turn a prompt into a polished, on-brand deck with Poly AI Assistant",
    paragraphs: [
      "Poly AI Assistant is an AI presentation maker that turns a single prompt into a complete, polished deck. Describe your topic and audience, and Poly AI Assistant drafts the structure, writes the slide copy and applies auto-layout so every slide looks designed rather than thrown together. You can edit any slide, restyle the whole deck and export to PPTX or PDF — all in one workspace that works in English and Arabic, free to try.",
      "Instead of starting from a blank slide, you start from a smart first draft and spend your time refining the story. Poly AI Assistant keeps your typography, colors and spacing consistent so the deck stays on brand from title to closing slide, and the workspace lets you build presentations in English or Arabic — with full right-to-left layout — without switching tools. It is built for founders pitching investors, teams reporting results and anyone who needs a clean deck fast. إنشاء عروض تقديمية احترافية من فكرة واحدة.",
    ],
    faq: [
      { q: "Is the Poly AI Assistant presentation maker free to try?", a: "Yes. You can generate and edit a deck for free before deciding to upgrade." },
      { q: "Can I export to PowerPoint and PDF?", a: "Yes. Finished decks export to PPTX and PDF so you can present or share them anywhere." },
      { q: "Does it support Arabic and English?", a: "Yes. The workspace works in both languages, so you can build presentations in English and Arabic, with full right-to-left layout." },
      { q: "Will the slides stay on-brand?", a: "Yes. Auto-layout keeps typography, colors and spacing consistent across every slide in the deck." },
    ],
    applicationCategory: "BusinessApplication",
    featureList: [
      "Prompt-to-deck generation",
      "Automatic slide layout",
      "On-brand styling and themes",
      "PPTX and PDF export",
      "Per-slide editing",
      "English and Arabic workspace with full RTL",
    ],
  },
};

function FeatureSeoSection({ slug }: { slug: string }) {
  const content = SEO_CONTENT[slug];
  if (!content) return null;

  const path = `/features/${slug}`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    "@id": `${SITE_URL}${path}#app`,
    name: `Poly AI Assistant ${content.h1}`,
    url: `${SITE_URL}${path}`,
    description: DESCRIPTIONS[slug],
    applicationCategory: content.applicationCategory,
    operatingSystem: "Web",
    isPartOf: { "@id": `${SITE_URL}/#app` },
    publisher: { "@id": `${SITE_URL}/#organization` },
    featureList: content.featureList,
  };

  // Crawlable, server-rendered SEO copy PLUS the invisible SoftwareApplication
  // node. The client page renders a JS-only studio UI with no body text, so
  // this section is the only descriptive content search engines can read on
  // these routes. The prose is a real <section> in the initial HTML (visually
  // out of the way, not display:none) so it ships to crawlers.
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <section
        aria-label={content.h1}
        style={{
          position: "absolute",
          width: 1,
          height: 1,
          padding: 0,
          margin: -1,
          overflow: "hidden",
          clip: "rect(0 0 0 0)",
          whiteSpace: "nowrap",
          border: 0,
        }}
      >
        <h1>{content.h1}</h1>
        <h2>{content.h2}</h2>
        {content.paragraphs.map((p, i) => (
          <p key={i}>{p}</p>
        ))}
        <details>
          <summary>About this tool</summary>
          <dl>
            {content.faq.map((item, i) => (
              <div key={i}>
                <dt>{item.q}</dt>
                <dd>{item.a}</dd>
              </div>
            ))}
          </dl>
        </details>
      </section>
    </>
  );
}

export default async function FeatureLayout(
  { children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const isPublic = (PUBLIC_SLUGS as readonly string[]).includes(slug);
  return (
    <>
      {children}
      {isPublic ? <FeatureSeoSection slug={slug} /> : null}
    </>
  );
}
