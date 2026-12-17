import type { Metadata } from "next";
import Link from "next/link";
import { MktIcon } from "../mkt-icons";

export const metadata: Metadata = {
  title: "About Poly AI Assistant: our mission and beliefs",
  description:
    "Why we built Poly AI Assistant: Presentation, Deep Research, Projects and Artifacts in one calm workspace, on the web and on Windows. 11 models, one pool.",
  alternates: {
    canonical: "/about",
    languages: { ar: "/ar/about", en: "/about", "x-default": "/about" },
  },
  openGraph: {
    title: "About Poly AI Assistant: our mission and beliefs · Poly AI Assistant",
    description:
      "Why we built Poly AI Assistant: Presentation, Deep Research, Projects and Artifacts in one calm workspace, on the web and on Windows. 11 models, one pool.",
    url: "https://polyaiassistant.com/about",
    type: "website",
  },
  twitter: {
    title: "About Poly AI Assistant: our mission and beliefs · Poly AI Assistant",
    description:
      "Why we built Poly AI Assistant: Presentation, Deep Research, Projects and Artifacts in one calm workspace, on the web and on Windows. 11 models, one pool.",
  },
};

const SCHEMA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: "https://polyaiassistant.com/" },
        { "@type": "ListItem", position: 2, name: "About", item: "https://polyaiassistant.com/about" },
      ],
    },
    {
      "@type": "AboutPage",
      "@id": "https://polyaiassistant.com/about#aboutpage",
      url: "https://polyaiassistant.com/about",
      name: "About Poly AI Assistant",
      description:
        "An all-in-one AI assistant built around Presentation (complete editable decks), Deep Research (structured, inline-cited reports), Projects (answers grounded in your own files and memory) and Artifacts (model-authored work that renders live and keeps its version history), with 10 leading chat models and image generation on one shared credit pool. Available in the browser and as a native Windows desktop app, in English and Arabic with full right-to-left support.",
      mainEntity: {
        "@id": "https://polyaiassistant.com/#organization",
        alternateName: ["Poly AI Assistant", "PolyAI"],
      },
    },
  ],
};

// Large, faint serif numerals give the belief cards a numbered "convictions"
// treatment. Positioned with logical inset so it mirrors correctly under RTL
// (/ar) and sits behind the icon/heading without capturing pointer events.
const belief = {
  num: {
    position: "absolute",
    top: 14,
    insetInlineEnd: 18,
    fontFamily: "var(--serif)",
    fontSize: 44,
    lineHeight: 1,
    fontWeight: 400,
    color: "var(--ink)",
    opacity: 0.07,
    pointerEvents: "none",
    userSelect: "none",
  },
} as const;

export default function AboutPage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(SCHEMA) }}
      />

      {/* Hero */}
      <section className="mkt-section mkt-hero">
        <div className="mkt-wrap">
          <span className="mkt-eyebrow">About Poly AI Assistant</span>
          <h1 className="mkt-h1">An AI assistant built for finished work</h1>
          <p className="mkt-lede">
            Poly AI Assistant is an all-in-one AI assistant: Presentation for decks you
            can actually edit, Deep Research for reports that cite every claim,
            Projects that ground answers in your own files and memory, and
            Artifacts that render live and keep their history. Our mission is
            simple: give everyone one calm place to do their best work with the
            leading AI models, in the browser or in the Windows app. One account,
            one shared pool of credits, privacy-first, and your data stays yours.
          </p>
          <div className="mkt-cta-row">
            <Link href="/signup" className="mkt-btn mkt-btn-primary">
              Start free
            </Link>
            <Link href="/product" className="mkt-btn mkt-btn-ghost">
              See the product
            </Link>
          </div>
          <p className="mkt-trust">
            On the web and on Windows · Cited answers · Free plan with 200 monthly credits
          </p>
        </div>
      </section>

      {/* What we believe */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">What we believe</span>
            <h2 className="mkt-h2">Six convictions that shape Poly AI Assistant</h2>
            <p className="mkt-sub">
              We did not set out to build another chatbox. We set out to build the workspace we
              wished existed, one that takes language, context, breadth and trust seriously.
            </p>
          </div>

          {/* `mkt-beliefs` is load-bearing, not decorative: marketing.css clamps
              every .mkt-card p to 3 lines for an aligned silhouette, and this
              grid's long-form conviction copy needs the .mkt-beliefs exemption
              to escape it. The class was missing, so the exemption
              (`.mkt-beliefs .mkt-card p`) matched nothing and ~70% of each
              paragraph was clipped (measured at 320px: 67px visible of 225px).
              marketing.css also releases the clamp outright at ≤480px, but this
              class is what keeps the copy whole from 481px up through desktop,
              where the 3-column row is exactly where the clamp bites. Keep the
              children plain .mkt-card divs so the selector still reaches them. */}
          <div className="mkt-grid mkt-grid--3 mkt-beliefs" style={{ marginTop: 28 }}>
            <div className="mkt-card">
              <span aria-hidden="true" style={belief.num}>01</span>
              <span className="mkt-card-ic">{MktIcon.layers}</span>
              <h3 className="mkt-h3">One model isn&rsquo;t enough</h3>
              <p>
                No single model is best at everything. Poly AI Assistant brings 10 leading text models
                together, including Claude Opus 5 and Sonnet 5, GPT 5.6 Sol, GPT 5.6 Terra and
                GPT 5.6 Luna, Gemini Pro 3.1, Grok 4.5, Qwen 3.8 Max and Qwen 3.7 Plus,
                so you can switch freely mid-chat and pick the right one for each task, all on one
                shared credit pool.
              </p>
            </div>
            <div className="mkt-card">
              <span aria-hidden="true" style={belief.num}>02</span>
              <span className="mkt-card-ic">{MktIcon.projects}</span>
              <h3 className="mkt-h3">Context is everything</h3>
              <p>
                Great answers come from understanding your situation. A Project gives each piece of
                work its own custom instructions, uploaded files (100 MB each, 50 per project) and
                durable memory, so answers are grounded in and cite your own documents instead of
                making you re-explain yourself.
              </p>
            </div>
            <div className="mkt-card">
              <span aria-hidden="true" style={belief.num}>03</span>
              <span className="mkt-card-ic">{MktIcon.media}</span>
              <h3 className="mkt-h3">A chat should end in something finished</h3>
              <p>
                Real work is more than a reply you copy out by hand. Presentation returns a complete
                editable deck and exports it to PPTX, PDF or Markdown. Deep Research returns a
                structured, inline-cited report. Artifacts keep what the model built, rendered live
                and versioned. Image generation sits alongside them, all in one place.
              </p>
            </div>
            <div className="mkt-card">
              <span aria-hidden="true" style={belief.num}>04</span>
              <span className="mkt-card-ic">{MktIcon.globe}</span>
              <h3 className="mkt-h3">English and Arabic from day one</h3>
              <p>
                Arabic was never an afterthought. Poly AI Assistant is genuinely at home in English and Arabic,
                with full right-to-left layout, and that holds in the browser and in the Windows app
                alike. Decks, reports and exports come out correct in both directions.
              </p>
            </div>
            <div className="mkt-card">
              <span aria-hidden="true" style={belief.num}>05</span>
              <span className="mkt-card-ic">{MktIcon.shield}</span>
              <h3 className="mkt-h3">Privacy-first</h3>
              <p>
                Trust is the product. Deep Research puts a link to the source right after each
                factual claim, so you can check the work rather than take it on faith, and your
                Projects, files and memory stay with you. Your data stays yours.
              </p>
            </div>
            <div className="mkt-card">
              <span aria-hidden="true" style={belief.num}>06</span>
              <span className="mkt-card-ic">{MktIcon.compass}</span>
              <h3 className="mkt-h3">Calm by design</h3>
              <p>
                Power should not mean clutter. Premium, uniform structured output, one shared pool of
                credits, and one interface that looks the same in the browser and on the desktop keep
                the experience simple, so the tool gets out of your way and the work gets done.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Mission / story with feature mockup */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">Our mission</span>
            <h2 className="mkt-h2">One calm workspace for the best AI</h2>
          </div>

          <div className="mkt-rows" style={{ marginTop: 28 }}>
            <div className="mkt-row">
              <div className="mkt-row-text">
                <p className="mkt-sub" style={{ margin: "0 0 16px" }}>
                  The last few years gave us extraordinary AI models, and a tangle of disconnected
                  tabs to use them in. One window for chat, another for images, a third for research,
                  and yet another for the deck or the document you are actually trying to finish. The
                  models kept getting better and the handoffs between them kept getting worse. We
                  thought it should be simpler than that.
                </p>
                <p className="mkt-sub" style={{ margin: "0 0 16px" }}>
                  So we built Poly AI Assistant: a single, calm workspace where the work finishes. Describe a
                  deck and Presentation writes it as real, editable slides. Ask a hard question and
                  Deep Research answers with a structured report that cites its sources inline. Put
                  your files in a Project and every answer is grounded in them. Whatever the model
                  builds is kept as an Artifact, rendered live and versioned. Thirteen models sit
                  behind all of it, in the browser or in the Windows desktop app.
                </p>
                <p className="mkt-sub" style={{ margin: 0 }}>
                  We are building Poly AI Assistant for students and researchers, writers and translators,
                  analysts, founders and finance teams. It is for anyone who wants the leading models
                  without the chaos, and who expects their assistant to respect both their language
                  and their privacy. It is still early, and we ship constantly. The principles,
                  though, will not change: the best models, your context, your projects, and your
                  data staying yours.
                </p>
              </div>

              {/* Projects mockup: a Project card with RAG-grounded file rows */}
              <div className="mkt-row-media" aria-hidden="true">
                <div className="mkt-mock">
                  <div className="mkt-mock-bar">
                    <span className="mkt-dot" />
                    <span className="mkt-dot" />
                    <span className="mkt-dot" />
                  </div>
                  <div className="mkt-chip-row">
                    <span className="mkt-chip mkt-chip--on">Q3 Research</span>
                    <span className="mkt-chip">Claude Opus 5</span>
                  </div>
                  <div className="mkt-mock-file">market-report-2026.pdf</div>
                  <div className="mkt-mock-file">interview-notes.docx</div>
                  <div className="mkt-mock-file">pricing-model.xlsx</div>
                  <div className="mkt-bubble mkt-bubble--me">
                    Summarise the pricing model and cite the source.
                  </div>
                  <div className="mkt-bubble">
                    <span className="mkt-line" style={{ width: "92%" }} />
                    <span className="mkt-line" style={{ width: "78%" }} />
                    <span className="mkt-line mkt-line--accent" style={{ width: "44%" }} />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="mkt-cta-row mkt-center" style={{ marginTop: 28 }}>
            <Link href="/deep-research" className="mkt-btn mkt-btn-ghost">
              How Deep Research works
            </Link>
            <Link href="/use-cases" className="mkt-btn mkt-btn-ghost">
              See use cases
            </Link>
            <Link href="/pricing" className="mkt-btn mkt-btn-ghost">
              View pricing
            </Link>
          </div>
        </div>
      </section>

      {/* Pull-quote: a full-width serif statement to break the run of
          centered sections and give the manifesto a human, editorial beat. */}
      <section className="mkt-section mkt-section--tight">
        <div className="mkt-wrap">
          <figure style={{ margin: 0 }}>
            <blockquote
              style={{
                margin: 0,
                fontFamily: "var(--serif)",
                fontSize: "clamp(24px, 4vw, 40px)",
                lineHeight: 1.25,
                letterSpacing: "-0.01em",
                fontWeight: 400,
                color: "var(--ink)",
                borderInlineStart: "3px solid var(--cyan)",
                paddingInlineStart: "clamp(20px, 4vw, 40px)",
                maxWidth: "24ch",
              }}
            >
              &ldquo;We didn&rsquo;t want another chatbox. We wanted one calm place where your
              language, your context and your privacy are never an afterthought.&rdquo;
            </blockquote>
            <figcaption
              style={{
                marginTop: 16,
                paddingInlineStart: "clamp(23px, 4vw, 43px)",
                fontFamily: "var(--sans)",
                fontSize: 14,
                fontWeight: 600,
                color: "var(--muted)",
              }}
            >
              Ahmed Ramadan, Founder &amp; CEO
            </figcaption>
          </figure>
        </div>
      </section>

      {/* At-a-glance stats */}
      <section className="mkt-section mkt-section--tight">
        <div className="mkt-wrap">
          <div className="mkt-center" style={{ marginBottom: 8 }}>
            <span className="mkt-kicker">At a glance</span>
          </div>
          <div className="mkt-stats">
            {/* Derived from TEXT_MODELS in app/lib/models.ts (13). Kept in step
                with this page's body copy and with /ar/about, which is its
                hreflang alternate (the two used to state different figures). */}
            <div className="mkt-stat">
              <div className="mkt-stat-n">13</div>
              <div className="mkt-stat-l">leading text models</div>
            </div>
            <div className="mkt-stat">
              <div className="mkt-stat-n">1</div>
              <div className="mkt-stat-l">shared credit pool</div>
            </div>
            <div className="mkt-stat">
              <div className="mkt-stat-n">200</div>
              <div className="mkt-stat-l">free monthly credits</div>
            </div>
            <div className="mkt-stat">
              <div className="mkt-stat-n">2</div>
              <div className="mkt-stat-l">ways to run it: web &amp; Windows</div>
            </div>
          </div>
        </div>
      </section>

      {/* Founder */}
      <section className="mkt-section mkt-section--tight">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">Founder</span>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/founder-ahmed.jpg"
              alt="Ahmed Ramadan, Founder &amp; CEO of Poly AI Assistant"
              width={132}
              height={132}
              loading="lazy"
              style={{ width: 132, height: 132, borderRadius: "999px", objectFit: "cover", display: "block", margin: "10px auto 6px", border: "3px solid var(--cyan)", boxShadow: "var(--shadow)" }}
            />
            <h2 className="mkt-h2">Ahmed Ramadan, Founder &amp; CEO</h2>
            <p className="mkt-sub">
              Poly AI Assistant was founded by Ahmed Ramadan, who set out to build one
              calm AI-powered workspace where the work finishes: the deck, the report,
              the grounded answer and the artifact, all in one place.
            </p>
            <div className="mkt-cta-row mkt-center" style={{ marginTop: 16 }}>
              <a
                href="https://x.com/polyaiassistant"
                target="_blank"
                rel="me noopener"
                className="mkt-btn mkt-btn-ghost"
              >
                Ahmed Ramadan on X
              </a>
              <a
                href="https://www.linkedin.com/in/ahmed-ramadan"
                target="_blank"
                rel="me noopener"
                className="mkt-btn mkt-btn-ghost"
              >
                Ahmed Ramadan on LinkedIn
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-cta-band">
            <span className="mkt-eyebrow">Get started</span>
            <h2 className="mkt-h2">Bring your context and your work</h2>
            <p className="mkt-sub">
              You have read what we believe. Now put those convictions to work: editable
              Presentation decks, cited Deep Research reports, Projects that hold your files and
              memory, and Artifacts that keep every version. The Free plan starts you on Qwen 3.7
              Flash with 200 monthly credits, no card to begin, in the browser or on{" "}
              <Link href="/download">Windows</Link>.
            </p>
            <div className="mkt-cta-row">
              <Link href="/signup" className="mkt-btn mkt-btn-primary">
                Start free
              </Link>
              <Link href="/product" className="mkt-btn mkt-btn-ghost">
                See the product
              </Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
