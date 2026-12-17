import type { Metadata } from "next";
import Link from "next/link";
import { MODELS, modelsByType } from "./catalog";
import { ModelsDirectory } from "./ModelsDirectory";

// DERIVED, never a literal. A hardcoded count silently goes stale the moment a
// model is retired: this said 13 while the catalog held 11, because the DeepSeek
// pair was pulled from every tier in the same change and nothing forced this
// number to follow. The Arabic twin (app/ar/models/page.tsx) already derived it,
// which is why only the English tree was wrong.
const TEXT_MODEL_COUNT = modelsByType("chat").length;

export const metadata: Metadata = {
  title: "AI Models: Claude, GPT, Gemini, Qwen & Grok",
  description:
    "10 leading AI models (Claude, GPT, Gemini, Grok and Qwen) behind Presentation, Deep Research, Projects and Artifacts. Web and Windows.",
  alternates: {
    canonical: "/models",
    languages: { en: "/models", ar: "/ar/models", "x-default": "/models" },
  },
  openGraph: {
    title: "AI Models in Poly AI Assistant: 10 text models, one subscription",
    description:
      "Claude, GPT, Gemini, Grok and Qwen for chat, behind Presentation, Deep Research, Projects and Artifacts, on one shared credit pool.",
    url: "https://polyaiassistant.com/models",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    site: "@polyaiassistant",
    creator: "@polyaiassistant",
    title: "AI Models in Poly AI Assistant: 10 text models, one subscription",
    description:
      "10 leading AI models (Claude, GPT, Gemini, Grok and Qwen) behind Presentation, Deep Research, Projects and Artifacts. Web and Windows.",
  },
};

const SCHEMA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: "https://polyaiassistant.com/" },
        { "@type": "ListItem", position: 2, name: "Models", item: "https://polyaiassistant.com/models" },
      ],
    },
    {
      "@type": "CollectionPage",
      "@id": "https://polyaiassistant.com/models#webpage",
      url: "https://polyaiassistant.com/models",
      name: "AI models available in Poly AI Assistant",
      inLanguage: "en",
      mainEntity: { "@id": "https://polyaiassistant.com/models#models" },
    },
    {
      "@type": "ItemList",
      "@id": "https://polyaiassistant.com/models#models",
      name: "AI models available in Poly AI Assistant",
      numberOfItems: MODELS.length,
      itemListOrder: "https://schema.org/ItemListOrderAscending",
      itemListElement: MODELS.map((m, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: m.name,
        item: `https://polyaiassistant.com/models/${m.slug}`,
      })),
    },
  ],
};

export default function ModelsPage() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(SCHEMA) }} />

      <section className="mkt-section mkt-hero">
        <div className="mkt-wrap mkt-center">
          <span className="mkt-eyebrow">Every top model, one place</span>
          <h1 className="mkt-h1">Every leading AI model in one workspace</h1>
          <p className="mkt-lede">
            Stop paying for and switching between separate tools. Poly AI Assistant brings {TEXT_MODEL_COUNT} leading
            text models (Claude, GPT, Gemini, Grok and Qwen) together on one shared
            credit pool, and puts them behind the four things you came for: editable Presentation
            decks, <Link href="/deep-research">Deep Research</Link> reports that cite every claim,
            Projects grounded in your own files, and Artifacts that render live. Pick the right model
            for each task, then switch freely mid-chat, in the browser or in the{" "}
            <Link href="/download">Windows desktop app</Link>.
          </p>
          <div className="mkt-cta-row">
            <Link href="/signup" className="mkt-btn mkt-btn-primary">Start free</Link>
            <Link href="/pricing" className="mkt-btn mkt-btn-ghost">See pricing</Link>
          </div>
          <p className="mkt-trust">
            {TEXT_MODEL_COUNT} text models + built-in image · One shared credit pool · Web and Windows
          </p>
        </div>
      </section>

      {/* Switch-freely feature row with a tasteful chat mockup */}
      <section className="mkt-section" style={{ paddingBlockStart: 0 }}>
        <div className="mkt-wrap">
          <div className="mkt-rows">
            <div className="mkt-row">
              <div>
                <span className="mkt-kicker">Switch freely, one credit pool</span>
                <h2 className="mkt-h2">One chat. Every model. No re-typing.</h2>
                <p className="mkt-sub">
                  Start a question on a fast model, then switch to Claude Opus 5 or GPT 5.6 Sol for the
                  hard part, without leaving the conversation. Every model draws from the same monthly
                  credit pool, and the same lineup powers Presentation, Deep Research, Projects and
                  Artifacts.
                </p>
                <ul className="mkt-list" style={{ marginBlockStart: 18 }}>
                  <li>Switch models mid-chat, keep the full thread</li>
                  <li>Web search built in, and Deep Research one toggle away</li>
                  <li>Build editable decks and keep the results as versioned Artifacts</li>
                  <li>Premium, uniform output: tables, code, RTL Arabic</li>
                  <li>The same lineup in the browser and in the Windows app</li>
                </ul>
              </div>
              <div className="mkt-row-media">
                <div className="mkt-mock" aria-hidden="true">
                  <div className="mkt-mock-bar">
                    <span className="mkt-dot" /><span className="mkt-dot" /><span className="mkt-dot" />
                  </div>
                  <div className="mkt-mock-row">
                    <span className="mkt-bubble">Summarize this contract and flag the risky clauses.</span>
                  </div>
                  <div className="mkt-mock-row">
                    <span className="mkt-bubble mkt-bubble--me">Here are the three clauses to review, with citations…</span>
                  </div>
                  {/* Sample the lineup, don't enumerate it. Naming all 11 models
                      here wrapped to 10 rows / 314px at 320px (7 rows / 218px at
                      390px) and grew the enclosing
                      .mkt-row-media to 578px / 444px: a purely decorative mockup
                      taking most of a phone screen and pushing the real
                      ModelsDirectory below the fold, where it reads as a broken
                      control surface. Five chips cover five of the six makers named
                      in the headline; the trailing count keeps the claim honest and
                      is derived, so it can't drift from TEXT_MODEL_COUNT. */}
                  <div className="mkt-chip-row" style={{ marginBlockStart: 4 }}>
                    <span className="mkt-chip mkt-chip--on">Claude Opus 5</span>
                    <span className="mkt-chip">GPT 5.6 Sol</span>
                    <span className="mkt-chip">Gemini Pro 3.1</span>
                    <span className="mkt-chip">Qwen 3.8 Max</span>
                    <span className="mkt-chip">Qwen 3.7 Plus</span>
                    <span className="mkt-chip">+{TEXT_MODEL_COUNT - 5} more</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="mkt-section" style={{ paddingBlockStart: 0 }}>
        <div className="mkt-wrap">
          <ModelsDirectory />
        </div>
      </section>

      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-cta-band">
            <h2 className="mkt-h2">One subscription instead of five</h2>
            <p className="mkt-sub" style={{ marginInline: "auto" }}>
              Presentation decks you can edit, Deep Research reports that cite every claim, Projects
              that hold your own files and memory, and Artifacts that keep every version. All in one
              place, on one shared credit pool, in the browser or on{" "}
              <Link href="/download">Windows</Link>.
            </p>
            <div className="mkt-cta-row">
              <Link href="/signup" className="mkt-btn mkt-btn-primary">Start free</Link>
              <Link href="/pricing" className="mkt-btn mkt-btn-ghost">Compare plans</Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
