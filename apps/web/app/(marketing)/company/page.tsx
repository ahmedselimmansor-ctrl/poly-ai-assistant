import type { Metadata } from "next";
import Link from "next/link";
import { MktIcon } from "../mkt-icons";

export const metadata: Metadata = {
  title: "Company Hub: Product, Pricing & Policies",
  description:
    "Poly AI Assistant company hub: links to product, pricing, models, use cases, plus our privacy, terms and refund policies. Contact and social links included.",
  alternates: {
    canonical: "/company",
    languages: { ar: "/ar/company", en: "/company", "x-default": "/company" },
  },
  openGraph: {
    title: "Company Hub: Product, Pricing & Policies · Poly AI Assistant",
    description:
      "Poly AI Assistant company hub: links to product, pricing, models, use cases, plus our privacy, terms and refund policies. Contact and social links included.",
    url: "https://polyaiassistant.com/company",
    type: "website",
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "Poly AI Assistant" }],
  },
  twitter: {
    title: "Company Hub: Product, Pricing & Policies · Poly AI Assistant",
    description:
      "Poly AI Assistant company hub: links to product, pricing, models, use cases, plus our privacy, terms and refund policies. Contact and social links included.",
  },
};

const SCHEMA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: "https://polyaiassistant.com/" },
        { "@type": "ListItem", position: 2, name: "Company", item: "https://polyaiassistant.com/company" },
      ],
    },
  ],
};

// Cards point at the primary marketing pages. The whole card is a link, so we
// style the <Link> with the card class and strip its default anchor styling.
const cardLink: React.CSSProperties = { textDecoration: "none", color: "inherit" };

export default function CompanyPage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(SCHEMA) }}
      />

      {/* Hero */}
      <section className="mkt-section mkt-hero">
        <div className="mkt-wrap">
          <span className="mkt-eyebrow">Company</span>
          <h1 className="mkt-h1">Poly AI Assistant, the company behind your AI assistant</h1>
          <p className="mkt-lede">
            Poly AI Assistant builds an all-in-one AI assistant around four things: Presentation for
            complete editable decks, Deep Research for structured reports that cite every claim,
            Projects that ground answers in your own files and memory, and Artifacts that render
            live and keep their version history. Thirteen leading text models and image generation
            sit behind them on one shared credit pool, in the browser and in a native Windows
            desktop app, in English and Arabic with full right-to-left support. This is the hub for
            everything public about the company.
          </p>
          <div className="mkt-cta-row">
            <Link href="/signup" className="mkt-btn mkt-btn-primary">
              Start free
            </Link>
            <Link href="/product" className="mkt-btn mkt-btn-ghost">
              Explore the product
            </Link>
          </div>
          <p className="mkt-trust">
            On the web and on Windows · Free plan with 200 monthly credits · No card to begin
          </p>
        </div>
      </section>

      {/* Explore: links to the main marketing pages */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">Explore Poly AI Assistant</span>
            <h2 className="mkt-h2">Everything about the company, in one place</h2>
            <p className="mkt-sub">
              Start with the product and pricing, learn why we built Poly AI Assistant, or see how people put
              it to work every day.
            </p>
          </div>

          <div className="mkt-grid mkt-grid--3" style={{ marginTop: 28 }}>
            <Link href="/product" className="mkt-card" style={cardLink}>
              <span className="mkt-card-ic">{MktIcon.sparkle}</span>
              <h3 className="mkt-h3">Product</h3>
              <p>
                Presentation, Deep Research, Projects and Artifacts, plus 10 chat models and image
                generation. Everything Poly AI Assistant can do.
              </p>
            </Link>
            <Link href="/deep-research" className="mkt-card" style={cardLink}>
              <span className="mkt-card-ic">{MktIcon.research}</span>
              <h3 className="mkt-h3">Deep Research</h3>
              <p>
                One toggle turns a question into a structured report with a source link after every
                factual claim, not a chat reply.
              </p>
            </Link>
            <Link href="/pricing" className="mkt-card" style={cardLink}>
              <span className="mkt-card-ic">{MktIcon.wallet}</span>
              <h3 className="mkt-h3">Pricing</h3>
              <p>
                Simple plans: Free with 200 monthly credits, then Pro ($20/mo) and Max
                ($167/mo). One shared pool of credits across every feature.
              </p>
            </Link>
            <Link href="/about" className="mkt-card" style={cardLink}>
              <span className="mkt-card-ic">{MktIcon.compass}</span>
              <h3 className="mkt-h3">About</h3>
              <p>
                The story and convictions behind Poly AI Assistant, and why we built a privacy-first
                workspace where the deck, the report and the grounded answer all finish in one
                place, and your data stays yours.
              </p>
            </Link>
            <Link href="/use-cases" className="mkt-card" style={cardLink}>
              <span className="mkt-card-ic">{MktIcon.target}</span>
              <h3 className="mkt-h3">Use cases</h3>
              <p>
                How students, researchers, writers, analysts, founders and teams use Poly AI Assistant to
                research, write, build and ship.
              </p>
            </Link>
            <Link href="/models" className="mkt-card" style={cardLink}>
              <span className="mkt-card-ic">{MktIcon.brain}</span>
              <h3 className="mkt-h3">Models</h3>
              <p>
                Browse all 10 text models Poly AI Assistant supports, including Claude, GPT, Gemini, Qwen and Grok
               , and find the right one for each task.
              </p>
            </Link>
          </div>
        </div>
      </section>

      {/* Company facts: a quick strip that differentiates the hub from About/product */}
      <section className="mkt-section mkt-section--tight">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">Company facts</span>
            <h2 className="mkt-h2">Poly AI Assistant at a glance</h2>
          </div>

          <dl className="mkt-facts company-facts" style={{ marginTop: 28 }}>
            <div>
              <dt>Founded</dt>
              <dd>2025</dd>
            </div>
            <div>
              <dt>Headquarters</dt>
              <dd>United Arab Emirates</dd>
            </div>
            <div>
              <dt>Product</dt>
              <dd>All-in-one AI assistant: Presentation, Deep Research, Projects, Artifacts</dd>
            </div>
            <div>
              <dt>Where it runs</dt>
              <dd>
                Any browser, plus a native <Link href="/download">Windows desktop app</Link>
              </dd>
            </div>
            <div>
              <dt>Support</dt>
              <dd>
                <a href="mailto:support@polyaiassistant.com">support@polyaiassistant.com</a>
              </dd>
            </div>
          </dl>
        </div>
      </section>

      {/* Legal & policies: light links row, not premium cards */}
      <section className="mkt-section mkt-section--tight">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">Legal &amp; policies</span>
            <h2 className="mkt-h2">The fine print, in plain language</h2>
            <p className="mkt-sub">
              Paid plans are billed securely through Polar, our payment processor. Choose your plan,
              manage one shared credit pool, and cancel anytime.
            </p>
          </div>

          <div className="mkt-center" style={{ marginTop: 24 }}>
            <ul className="mkt-legal-links">
              <li>
                <Link href="/privacy">Privacy Policy</Link>
              </li>
              <li>
                <Link href="/terms">Terms of Service</Link>
              </li>
              <li>
                <Link href="/refund">Refund Policy</Link>
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* Contact + final CTA */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-cta-band">
            <span className="mkt-eyebrow">Get in touch</span>
            <h2 className="mkt-h2">Questions about the company?</h2>
            <p className="mkt-sub">
              Whether you want a partnership, press or product detail, we&rsquo;d love to hear from
              you. Reach the team any time at{" "}
              <a href="mailto:support@polyaiassistant.com">support@polyaiassistant.com</a>, or create your
              account and explore the workspace yourself on the Free plan.
            </p>
            <div className="mkt-cta-row">
              <Link href="/signup" className="mkt-btn mkt-btn-primary">
                Start free
              </Link>
              <Link href="/pricing" className="mkt-btn mkt-btn-ghost">
                View pricing
              </Link>
            </div>
            <p className="mkt-trust" style={{ marginTop: 18 }}>
              Follow Poly AI Assistant on{" "}
              <a
                href="https://www.linkedin.com/company/polyaiassistant"
                target="_blank"
                rel="noopener noreferrer"
              >
                LinkedIn
              </a>{" "}
              and{" "}
              <a href="https://x.com/polyaiassistant" target="_blank" rel="noopener noreferrer">
                X
              </a>
            </p>
          </div>
        </div>
      </section>
    </>
  );
}
