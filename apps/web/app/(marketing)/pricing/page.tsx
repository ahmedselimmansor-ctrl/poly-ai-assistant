import type { Metadata } from "next";
import Link from "next/link";
import { MktIcon } from "../mkt-icons";
import PricingPlans from "./PricingPlans";

export const metadata: Metadata = {
  title: "Pricing: Simple plans, one shared credit pool",
  description:
    "Poly AI Assistant pricing: start free with 200 monthly credits, then Pro $20 or Max $167. One credit pool across decks, research, chat and images.",
  // /ar/pricing now exists, so this page must name it. hreflang is only honoured
  // when it RECIPROCATES: /ar/pricing points here, so if this page did not point
  // back, Google would discard the pair and the Arabic page would be left with no
  // recognised English counterpart. (It also has to be spelled out rather than
  // inherited, because the root layout's ar:"/" map would otherwise send Arabic crawlers
  // to the homepage instead of the Arabic pricing page.)
  alternates: {
    canonical: "/pricing",
    languages: {
      en: "/pricing",
      ar: "/ar/pricing",
      "x-default": "/pricing",
    },
  },
  openGraph: {
    title: "Pricing: Simple plans, one shared credit pool · Poly AI Assistant",
    description:
      "Simple AI assistant pricing that scales with you. Start free with 200 monthly credits, then Pro ($20) or Max ($167), with more credits and stronger models at every tier.",
    url: "https://polyaiassistant.com/pricing",
    type: "website",
  },
  twitter: {
    title: "Pricing: Simple plans, one shared credit pool · Poly AI Assistant",
    description:
      "Simple AI assistant pricing that scales with you. Start free with 200 monthly credits, then Pro ($20) or Max ($167).",
  },
};

const FAQ = [
  {
    q: "Is there a free plan?",
    a: "Yes. The Free plan costs $0 and includes 200 credits every month, with no card required. You get the core Poly AI Assistant experience: chat with Qwen 3.7 Flash and image generation with Nano Banana 2 Lite, plus Projects with files and memory. It is a real product, not a time-limited trial. Use it for as long as you like and upgrade only when you need more.",
  },
  {
    q: "What is a credit?",
    a: "A credit is the unit we use to meter AI usage, where 1 credit equals one US cent. Credits are a single shared pool spent across chat, image generation and presentations, and each action draws from the same balance based on the model and how much work it does. A quick chat with a fast model costs very little, while a high-resolution image costs more. Free includes 200 credits a month, Pro 1,000 and Max 8,350.",
  },
  {
    q: "Which models do I get on each plan?",
    a: "Free includes Qwen 3.7 Flash for chat and Nano Banana 2 Lite for images. Pro adds Qwen 3.7 Plus, Qwen 3.8 Max, Gemini Pro 3.1, GPT 5.6 Luna and Grok 4.5. Max adds image generation with the Wan, Qwen and Nano Banana 2 image models, plus GPT Image 2 and Nano Banana Pro, and the flagship chat models: Claude Opus 5, Claude Sonnet 5, GPT 5.6 Sol and GPT 5.6 Terra. Tiers are cumulative, so each plan includes everything in the one below it, for 10 text models in total at the top tier.",
  },
  {
    q: "Can I change plans later?",
    a: "Absolutely. You can upgrade or downgrade at any time from your account settings. Upgrades take effect immediately so you get the higher credits and models right away, and any change is prorated so you are never double-charged.",
  },
  {
    q: "What payment methods do you accept?",
    a: "Paid plans are billed securely by card (Visa, Mastercard and American Express) through Polar, our payment processor.",
  },
  {
    q: "Can I cancel anytime?",
    a: "Yes. There are no lock-in contracts. Cancel whenever you want and you keep paid access until the end of your current billing period, after which your account simply returns to the Free plan. Your Projects and files stay with you, and your data stays yours.",
  },
];

const priceValidUntil = `${new Date().getFullYear() + 1}-12-31`;

const SCHEMA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "BreadcrumbList",
      "@id": "https://polyaiassistant.com/pricing#breadcrumb",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: "https://polyaiassistant.com/" },
        { "@type": "ListItem", position: 2, name: "Pricing", item: "https://polyaiassistant.com/pricing" },
      ],
    },
    {
      // Offers-only fragment merged (via @id) into the canonical
      // SoftwareApplication node defined in the root layout, so crawlers see a
      // single consolidated product entity rather than two competing @type
      // declarations for the same @id.
      "@id": "https://polyaiassistant.com/#app",
      offers: {
        "@type": "AggregateOffer",
        lowPrice: "0",
        highPrice: "167",
        priceCurrency: "USD",
        offerCount: 3,
        offers: [
          {
            "@type": "Offer",
            name: "Free",
            price: "0",
            priceCurrency: "USD",
            priceValidUntil,
            url: "https://polyaiassistant.com/pricing",
            availability: "https://schema.org/InStock",
          },
          {
            "@type": "Offer",
            name: "Pro",
            price: "20",
            priceCurrency: "USD",
            priceValidUntil,
            url: "https://polyaiassistant.com/pricing",
            availability: "https://schema.org/InStock",
          },
          {
            "@type": "Offer",
            name: "Max",
            price: "167",
            priceCurrency: "USD",
            priceValidUntil,
            url: "https://polyaiassistant.com/pricing",
            availability: "https://schema.org/InStock",
          },
        ],
      },
    },
    {
      "@type": "FAQPage",
      "@id": "https://polyaiassistant.com/pricing#faq",
      mainEntity: FAQ.map((f) => ({
        "@type": "Question",
        name: f.q,
        acceptedAnswer: { "@type": "Answer", text: f.a },
      })),
    },
  ],
};

export default function PricingPage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(SCHEMA) }}
      />

      {/* Hero. No CTA row here: the plan grid directly below IS the hero's
          conversion moment, so a "Start free" pair 100px above the plan-card
          CTAs would only compete with it. */}
      <section className="mkt-section mkt-hero">
        <div className="mkt-wrap mkt-center">
          <span className="mkt-eyebrow">Pricing</span>
          <h1 className="mkt-h1">Simple pricing that scales with you</h1>
          <p className="mkt-lede">
            One workspace for Presentation, Deep Research, Projects and Artifacts, in the browser and
            in the Windows desktop app. Start free with 200 monthly credits, then move up to Pro or
            Max for more credits and stronger models. No lock-in, cancel anytime, and your data stays
            yours.
          </p>
        </div>
      </section>

      {/* Plans */}
      <section className="mkt-section">
        {/* Wider container just for the plan grid so each card has more room
            to breathe (the default --content-wide is tuned for prose sections). */}
        <div className="mkt-wrap" style={{ maxWidth: 1280 }}>
          {/* DES-13: unified 3-tier grid (Free merged in as the first card) and
              under-grid trust row are rendered by the PricingPlans client
              island so this page can stay a server component that exports
              metadata + JSON-LD. */}
          <PricingPlans />

          <p className="mkt-sub mkt-center" style={{ marginTop: 24 }}>
            Credits are a single shared pool spent across chat, image generation
            and presentations. Paid plans are billed monthly through Polar.
            Prices shown in USD.
          </p>
        </div>
      </section>

      {/* What's included / credit explainer */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">Credits, explained</span>
            <h2 className="mkt-h2">One simple unit for all your AI usage</h2>
            <p className="mkt-sub">
              Instead of juggling separate meters for chat, images and research, Poly AI Assistant uses a
              single shared pool of credits, so you always know where you stand.
            </p>
          </div>

          <div className="mkt-grid mkt-grid--3" style={{ marginTop: 28 }}>
            <div className="mkt-card">
              <span className="mkt-card-ic">{MktIcon.wallet}</span>
              <h3 className="mkt-h3">One pool, every feature</h3>
              <p>
                Chat, generated images and AI presentations all draw from the same
                monthly credit balance. A quick chat with a fast model costs very little; a
                high-resolution image costs more. You only spend on the work you actually do.
              </p>
            </div>
            <div className="mkt-card">
              <span className="mkt-card-ic">{MktIcon.chart}</span>
              <h3 className="mkt-h3">Predictable by design</h3>
              <p>
                Free includes 200 credits a month, Pro 1,000 and Max 8,350.
                Your balance refreshes each billing cycle, so you can plan your usage with
                confidence and never get a surprise bill.
              </p>
            </div>
            <div className="mkt-card">
              <span className="mkt-card-ic">{MktIcon.growth}</span>
              <h3 className="mkt-h3">More models as you grow</h3>
              <p>
                Free covers Qwen 3.7 Flash and Nano Banana 2 Lite. Pro adds Gemini Pro 3.1,
                GPT 5.6 Luna, Grok 4.5, Qwen 3.8 Max and Qwen 3.7 Plus, and Max unlocks image
                generation with the Wan, Qwen and Nano Banana 2 image models, GPT Image 2 and
                Nano Banana Pro, plus the flagship chat models: Claude Opus 5, Claude Sonnet 5,
                GPT 5.6 Sol and GPT 5.6 Terra.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* What you get deep-dive */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">What every plan shares</span>
            <h2 className="mkt-h2">Everything a complete AI assistant includes</h2>
            <p className="mkt-sub">
              Presentation, <Link href="/deep-research">Deep Research</Link>, Projects and Artifacts
              are in every plan, in the browser and in the{" "}
              <Link href="/download">Windows desktop app</Link>. Plans differ in credits and in which
              models you can reach.
            </p>
          </div>

          <div className="mkt-rows" style={{ marginTop: 28 }}>
            <div className="mkt-row">
              <div>
                <h3 className="mkt-h3 mkt-row-title">Chat with 11 models, and Deep Research when it counts</h3>
                <p className="mkt-sub">
                  Talk to 10 leading text models in one place and switch freely mid-chat. When a
                  question deserves more than a reply, one composer toggle returns a structured
                  research report instead, with a link to the source after every factual claim.
                </p>
                <ul className="mkt-list">
                  <li style={{ overflowWrap: "anywhere" }}>
                    Qwen 3.7 Flash &amp; Gemini Pro 3.1, Opus 5 &amp; Sonnet 5, GPT
                    5.6 Sol, GPT 5.6 Terra &amp; GPT 5.6 Luna, Grok 4.5, Qwen 3.7 Plus &amp; Qwen 3.8 Max
                  </li>
                  <li>Web search built in, and Deep Research one toggle away at 3 credits a turn against an ordinary turn&rsquo;s 1</li>
                  <li>Projects add custom instructions, RAG-grounded files and persistent memory</li>
                  <li>The same workspace in the browser and in the Windows desktop app</li>
                  <li>English and Arabic with full right-to-left support</li>
                </ul>
              </div>
              <div className="mkt-row-media">
                <div className="mkt-mock" aria-hidden="true">
                  <div className="mkt-mock-bar">
                    <span className="mkt-dot" />
                    <span className="mkt-dot" />
                    <span className="mkt-dot" />
                  </div>
                  <div className="mkt-chip-row">
                    <span className="mkt-chip mkt-chip--on">Opus 5</span>
                    <span className="mkt-chip">GPT 5.6 Luna</span>
                    <span className="mkt-chip">Qwen 3.7</span>
                  </div>
                  <div className="mkt-mock-row" style={{ justifyContent: "flex-start" }}>
                    <span className="mkt-bubble">
                      <span className="mkt-line" style={{ width: 120 }} />
                      <span className="mkt-line" style={{ width: 90 }} />
                    </span>
                  </div>
                  <div className="mkt-mock-row" style={{ justifyContent: "flex-end" }}>
                    <span className="mkt-bubble mkt-bubble--me">
                      <span className="mkt-line" style={{ width: 140 }} />
                      <span className="mkt-line" style={{ width: 70 }} />
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="mkt-row">
              <div>
                <h3 className="mkt-h3 mkt-row-title">Projects with files, memory and citations</h3>
                <p className="mkt-sub">
                  Give a project its own workspace, so the assistant works from your documents
                  instead of guessing. Upload files once and answers stay grounded in them.
                </p>
                <ul className="mkt-list">
                  <li>Custom instructions, a pinned default model and persistent memory per Project</li>
                  <li>RAG-grounded files, so answers cite your own documents with numbered sources</li>
                </ul>
              </div>
              <div className="mkt-row-media">
                <div className="mkt-mock" aria-hidden="true">
                  <div className="mkt-mock-bar">
                    <span className="mkt-dot" />
                    <span className="mkt-dot" />
                    <span className="mkt-dot" />
                  </div>
                  <div className="mkt-line mkt-line--accent" style={{ width: 130 }} />
                  <div className="mkt-mock-file">
                    <span className="mkt-line" style={{ width: 150 }} />
                  </div>
                  <div className="mkt-mock-file">
                    <span className="mkt-line" style={{ width: 110 }} />
                  </div>
                  <div className="mkt-mock-file">
                    <span className="mkt-line" style={{ width: 134 }} />
                  </div>
                </div>
              </div>
            </div>

            <div className="mkt-row">
              <div>
                <h3 className="mkt-h3 mkt-row-title">Presentation decks, Artifacts and images</h3>
                <p className="mkt-sub">
                  Describe a deck and get real, editable slides back. Keep whatever else the model
                  builds as an Artifact. Generate visuals alongside both, from the same workspace and
                  the same credit pool.
                </p>
                <ul className="mkt-list">
                  <li>Presentation decks with 17 layout families and 110 themes, exported to PPTX, PDF or Markdown</li>
                  <li>Artifacts that render live, with append-only version history and an optional share link</li>
                  <li>Image generation with GPT Image, Qwen Image and Wan</li>
                </ul>
              </div>
              <div className="mkt-row-media">
                <div className="mkt-mock" aria-hidden="true">
                  <div className="mkt-mock-bar">
                    <span className="mkt-dot" />
                    <span className="mkt-dot" />
                    <span className="mkt-dot" />
                  </div>
                  <div className="mkt-thumb-grid">
                    <span className="mkt-thumb" />
                    <span className="mkt-thumb" />
                    <span className="mkt-thumb" />
                    <span className="mkt-thumb" />
                    <span className="mkt-thumb" />
                    <span className="mkt-thumb" />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="mkt-cta-row mkt-center" style={{ marginTop: 28 }}>
            <Link href="/product" className="mkt-btn mkt-btn-ghost">
              Explore the product
            </Link>
            <Link href="/use-cases" className="mkt-btn mkt-btn-ghost">
              See use cases
            </Link>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">FAQ</span>
            <h2 className="mkt-h2">Pricing questions, answered</h2>
            <p className="mkt-sub">
              Still deciding? Learn more <Link href="/about">about Poly AI Assistant</Link> or just{" "}
              <Link href="/">start free</Link>.
            </p>
          </div>

          <div className="mkt-faq" style={{ marginTop: 24 }}>
            {FAQ.map((f) => (
              <details className="mkt-faq-item" key={f.q}>
                <summary>{f.q}</summary>
                <div>{f.a}</div>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-cta-band">
            <h2 className="mkt-h2">Start on Free, upgrade only when you outgrow it</h2>
            <p className="mkt-sub">
              Begin with 200 monthly credits and no card, then step up to Pro or Max
              whenever you need more. Every paid plan is billed through Polar, cancels anytime and
              is backed by a 14-day refund guarantee.
            </p>
            <div className="mkt-cta-row">
              <Link href="/signup" className="mkt-btn mkt-btn-primary">
                Start free
              </Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
