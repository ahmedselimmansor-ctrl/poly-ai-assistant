import type { Metadata } from "next";
import Link from "next/link";
import { MktIcon } from "../mkt-icons";
import { MAKER_MARK } from "../maker-marks";

export const metadata: Metadata = {
  title: "Presentations, Deep Research & Projects",
  description:
    "Editable presentation decks, cited Deep Research reports, Projects grounded in your files, live Artifacts, and 13 chat models. Web and Windows. Start free.",
  alternates: {
    canonical: "/product",
    languages: { ar: "/ar/product", en: "/product", "x-default": "/product" },
  },
  openGraph: {
    title: "Presentations, Deep Research & Projects · Poly AI Assistant",
    description:
      "Editable presentation decks, cited Deep Research reports, Projects grounded in your files, live Artifacts, and 13 chat models. Web and Windows. Start free.",
    url: "https://polyaiassistant.com/product",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Presentations, Deep Research & Projects · Poly AI Assistant",
    description:
      "Editable presentation decks, cited Deep Research reports, Projects grounded in your files, live Artifacts, and 13 chat models. Web and Windows. Start free.",
  },
};

const SCHEMA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        {
          "@type": "ListItem",
          position: 1,
          name: "Home",
          item: "https://polyaiassistant.com/",
        },
        {
          "@type": "ListItem",
          position: 2,
          name: "Product",
          item: "https://polyaiassistant.com/product",
        },
      ],
    },
    {
      "@type": "FAQPage",
      mainEntity: [
        {
          "@type": "Question",
          name: "What is Poly AI Assistant?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Poly AI Assistant is an all-in-one AI assistant built around four things: Presentation, which turns a description into a complete editable deck; Deep Research, which returns a structured, inline-cited report instead of a chat reply; Projects, which ground every answer in your own files, instructions and memory; and Artifacts, model-authored pages, diagrams and documents that render live and keep a full version history. Chat with 10 leading text models and generate images alongside them, all on one shared monthly credit pool. Use it in the browser or install the Windows desktop app.",
          },
        },
        {
          "@type": "Question",
          name: "What is Presentation?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Presentation turns a description into a complete deck you can actually edit: real slides with real text, not a picture of a slide. It draws on 17 layout families and 110 themes, and exports to PPTX with native shapes and text, to PDF with a searchable text layer, and to Markdown.",
          },
        },
        {
          "@type": "Question",
          name: "What is Deep Research?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Deep Research is a toggle in the composer, next to web search, and turning it on switches web search on with it. Instead of a chat reply you get a structured report: a title, an executive summary of three to six sentences with the bottom line up front, ordered body sections and a conclusion. It runs several distinct searches across different sub-questions before it writes, compares options in Markdown tables, cites every factual claim inline with a link to the source, and says plainly where sources disagree or the evidence runs out. A Deep Research turn costs 3 credits against an ordinary chat turn's 1, and it needs an account.",
          },
        },
        {
          "@type": "Question",
          name: "What are Projects?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "A Project is a workspace with a memory. Give it custom instructions, upload the files it should work from (up to 100 MB per file and 50 files per project), and every answer in that project is grounded in them and cites them. Durable per-project memory carries the facts and preferences you have already established from one chat to the next.",
          },
        },
        {
          "@type": "Question",
          name: "What are Artifacts?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Artifacts are the deliverables a model writes for you: HTML pages, SVG graphics, documents and source code. They render live rather than sitting in a code block, each edit appends a new version to an append-only history so nothing is overwritten, and you can mint an optional public share link when you want to hand one to somebody else.",
          },
        },
        {
          "@type": "Question",
          name: "Can I use Poly AI Assistant on my desktop?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Yes. Poly AI Assistant runs in any browser and also ships as a native Windows desktop app, a one-click per-user install from the download page. The desktop app loads the live polyaiassistant.com rather than bundling a copy, so it is never behind on product changes, and it updates itself in the background. It is Windows 10 and 11 only for now.",
          },
        },
        {
          "@type": "Question",
          name: "Which AI models can I use in Poly AI Assistant?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "You can chat with 10 leading text models in one place: Claude Opus 5 and Claude Sonnet 5 from Anthropic, GPT 5.6 Sol, GPT 5.6 Terra and GPT 5.6 Luna from OpenAI, Gemini Pro 3.1 from Google, Grok 4.5 from xAI, Qwen 3.8 Max, Qwen 3.7 Plus and Qwen 3.7 Flash from Alibaba. Switch freely mid-chat so you always use the right model for the job, all from one shared credit pool.",
          },
        },
        {
          "@type": "Question",
          name: "Is Poly AI Assistant free to use?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Yes. The Free plan includes 200 monthly credits and no credit card, so you can try multi-model chat at no cost. When you need more, paid plans run from Pro at $20/month with 1,000 credits up to Max at $167/month with 8,350, with higher tiers unlocking more and stronger models like Claude Opus 5, GPT 5.6 Luna and the image generators.",
          },
        },
        {
          "@type": "Question",
          name: "Does Poly AI Assistant support Arabic?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Yes. Poly AI Assistant is Arabic-first, with a complete right-to-left (RTL) Arabic interface alongside English. You can work, chat and read in either language, making it a true AI assistant for Arabic and English speakers.",
          },
        },
        {
          "@type": "Question",
          name: "Is my data private?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Poly AI Assistant is privacy-first: your data stays yours. Files and memory live inside your own Projects, and Cite mode returns answers with numbered citations so you can verify every claim against its source.",
          },
        },
      ],
    },
  ],
};

export default function ProductPage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(SCHEMA) }}
      />

      {/* ── Hero ──────────────────────────────────────────────────────── */}
      <section className="mkt-section mkt-hero">
        <div className="mkt-wrap mkt-center" data-reveal>
          <div className="mkt-hero-text">
            <span className="mkt-eyebrow">Presentation · Deep Research · Projects · Artifacts</span>
            <h1 className="mkt-h1">One AI assistant for every workflow</h1>
            <p className="mkt-lede">
              Describe an idea and get an editable deck. Ask a hard question and
              get a cited research report. Drop your files into a Project and
              every answer is grounded in them. Keep what the model builds as a
              live Artifact. Thirteen leading text models sit behind all of it,
              on the web and in the Windows desktop app, on one shared credit
              pool.
            </p>
            <div className="mkt-cta-row">
              <Link href="/signup" className="mkt-btn mkt-btn-primary">
                Start free
              </Link>
              <Link href="/pricing" className="mkt-btn mkt-btn-ghost">
                See pricing
              </Link>
            </div>
            <p className="mkt-trust">
              Free plan with 200 monthly credits · No credit card to start ·{" "}
              <Link href="/download">Web and Windows desktop</Link>
            </p>
          </div>

          {/* DES-8 / ELT-17: hero PROOF, a live model-switch. One prompt,
              answered side by side by two different model chips, closing on a
              cited [1][2] footer. Deliberately distinct from the first
              feature-row mock below so the hero reads as unique. */}
          <div className="mkt-hero-visual">
            <div className="mkt-frame">
              <div className="mkt-mock" aria-hidden="true">
                <div className="mkt-mock-bar">
                  <span className="mkt-dot" />
                  <span className="mkt-dot" />
                  <span className="mkt-dot" />
                </div>
                <div className="mkt-bubble mkt-bubble--me">
                  Summarize this report and cite the source.
                </div>
                <div className="mkt-mock-row">
                  <span className="mkt-chip mkt-chip--on">Opus 5</span>
                </div>
                <div className="mkt-bubble">
                  <span className="mkt-line" style={{ width: "92%" }} />
                  <span className="mkt-line" style={{ width: "70%" }} />
                </div>
                <div className="mkt-mock-row">
                  <span className="mkt-chip mkt-chip--on">GPT 5.6 Luna</span>
                </div>
                <div className="mkt-bubble">
                  <span className="mkt-line" style={{ width: "84%" }} />
                  <span className="mkt-line mkt-line--accent" style={{ width: "48%" }} />
                </div>
                <div className="mkt-mock-row" style={{ gap: 6 }}>
                  <span className="mkt-chip">[1]</span>
                  <span className="mkt-chip">[2]</span>
                  <span className="mkt-chip">Cited</span>
                </div>
              </div>
            </div>
          </div>

          {/* DES-9: external-metric trust band + official model brand marks. */}
          <div className="mkt-logo-wall" data-reveal>
            <span className="mkt-logo-wall-metric">10 leading models, one workspace</span>
            <span className="mkt-logo-mark">{MAKER_MARK.Anthropic} Claude</span>
            <span className="mkt-logo-mark">{MAKER_MARK.OpenAI} GPT</span>
            <span className="mkt-logo-mark">{MAKER_MARK.Google} Gemini</span>
            <span className="mkt-logo-mark">{MAKER_MARK.xAI} Grok</span>
            <span className="mkt-logo-mark">{MAKER_MARK.Alibaba} Qwen</span>
          </div>

          {/* DES-9: privacy / trust pills near the privacy-first claim. */}
          <div className="mkt-security-row" data-reveal>
            <span className="mkt-security-pill">Encrypted</span>
            <span className="mkt-security-pill">Not used to train models</span>
            <span className="mkt-security-pill">Delete anytime</span>
            <span className="mkt-security-pill">Every claim cited inline</span>
            <Link href="/refund" className="mkt-security-pill">
              14-day refund guarantee
            </Link>
          </div>
        </div>
      </section>

      {/* ── See it in action: real product screenshots (light + dark) ──── */}
      <section className="mkt-section mkt-section--tight">
        <div className="mkt-wrap">
          <div className="mkt-center" style={{ marginBottom: 20 }}>
            <span className="mkt-kicker">See it in action</span>
            <h2 className="mkt-h2">One calm workspace, light or dark</h2>
            <p className="mkt-sub">The same home in the browser and in the Windows app: pick your model, ask anything, and create.</p>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 20, alignItems: "start" }} data-reveal>
            {[
              { src: "/aiworkspace-home-light.PNG", label: "Light", alt: "Poly AI Assistant home in light theme, showing the model picker and composer" },
              { src: "/aiworkspace-home-dark.PNG", label: "Dark", alt: "Poly AI Assistant home in dark theme, showing the model picker and composer" },
            ].map((s) => (
              <figure key={s.label} style={{ margin: 0 }}>
                <div style={{ borderRadius: 16, overflow: "hidden", border: "1px solid var(--border-strong)", boxShadow: "var(--shadow)", background: "var(--panel-solid)" }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={s.src} alt={s.alt} width={1280} height={720} loading="lazy" style={{ display: "block", width: "100%", height: "auto" }} />
                </div>
                <figcaption style={{ textAlign: "center", marginTop: 8, fontSize: 13, color: "var(--muted)", fontWeight: 600 }}>{s.label}</figcaption>
              </figure>
            ))}
          </div>
        </div>
      </section>

      {/* ── Stats band ────────────────────────────────────────────────── */}
      <section className="mkt-section mkt-section--tight">
        <div className="mkt-wrap">
          <div className="mkt-stats" data-reveal>
            <div className="mkt-stat">
              <div className="mkt-stat-n">13</div>
              <div className="mkt-stat-l">leading text models</div>
            </div>
            <div className="mkt-stat">
              <div className="mkt-stat-n">110</div>
              <div className="mkt-stat-l">presentation themes</div>
            </div>
            <div className="mkt-stat">
              <div className="mkt-stat-n">1</div>
              <div className="mkt-stat-l">shared credit pool</div>
            </div>
            <div className="mkt-stat">
              <div className="mkt-stat-n">2</div>
              <div className="mkt-stat-l">ways to run it (web · Windows)</div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Capabilities grid ─────────────────────────────────────────── */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">The four that matter</span>
            <h2 className="mkt-h2">Presentation, Deep Research, Projects, Artifacts</h2>
            <p className="mkt-sub">
              These are the reasons to pick Poly AI Assistant. Each one finishes a job
              that usually needs its own tool, and they all share one
              subscription and one credit pool.
            </p>
          </div>

          <div className="mkt-grid" style={{ marginTop: 36 }}>
            <div className="mkt-card" style={{ ["--card-accent" as string]: "var(--green)" }}>
              <span className="mkt-card-ic">{MktIcon.slides}</span>
              <h3 className="mkt-h3">Presentation</h3>
              <p>
                Describe an idea, get a complete editable deck: real slides,
                real text. 17 layouts, 110 themes, exports to PPTX, PDF or
                Markdown.
              </p>
            </div>
            <div className="mkt-card" style={{ ["--card-accent" as string]: "var(--cyan)" }}>
              <span className="mkt-card-ic">{MktIcon.research}</span>
              <h3 className="mkt-h3">Deep Research</h3>
              <p>
                One toggle turns a question into a structured report: summary,
                ordered sections, comparison tables, and a source link after
                every claim.
              </p>
              <Link
                href="/deep-research"
                style={{
                  marginBlockStart: 8,
                  alignSelf: "flex-start",
                  color: "var(--cyan)",
                  fontSize: 14.5,
                  fontWeight: 600,
                }}
              >
                How Deep Research works
              </Link>
            </div>
            <div className="mkt-card" style={{ ["--card-accent" as string]: "var(--purple)" }}>
              <span className="mkt-card-ic">{MktIcon.projects}</span>
              <h3 className="mkt-h3">Projects</h3>
              <p>
                Per-project files, custom instructions and durable memory.
                Upload once and every answer is grounded in your documents.
              </p>
            </div>
            <div className="mkt-card" style={{ ["--card-accent" as string]: "var(--orange)" }}>
              <span className="mkt-card-ic">{MktIcon.layers}</span>
              <h3 className="mkt-h3">Artifacts</h3>
              <p>
                Pages, diagrams, documents and code, rendered live, with
                append-only version history and an optional share link.
              </p>
            </div>
            <div className="mkt-card" style={{ ["--card-accent" as string]: "var(--indigo)" }}>
              <span className="mkt-card-ic">{MktIcon.chat}</span>
              <h3 className="mkt-h3">Chat with 11 models</h3>
              <p>
                Talk to Claude Opus 5, Claude Sonnet 5, GPT 5.6 Sol, GPT 5.6
                Terra, GPT 5.6 Luna, Gemini Pro 3.1, Grok and Qwen, with web search and cited
                answers. Switch models freely mid-chat.
              </p>
            </div>
            <div className="mkt-card" style={{ ["--card-accent" as string]: "var(--rose)" }}>
              <span className="mkt-card-ic">{MktIcon.media}</span>
              <h3 className="mkt-h3">Image generation</h3>
              <p>
                Turn a prompt into an image with GPT Image 2, Qwen Image 2.0 Pro
                or Wan 2.7 Image Pro.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ── Feature deep-dives ────────────────────────────────────────── */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">How it works</span>
            <h2 className="mkt-h2">Built to do real work, end to end</h2>
            <p className="mkt-sub">
              Each capability builds on the last: a Project holds the context, a
              Deep Research report gathers the evidence, a deck presents it, and
              an Artifact keeps whatever the model built.
            </p>
          </div>

          <div className="mkt-rows" style={{ marginTop: 44 }}>
            {/* Presentation */}
            <div className="mkt-row">
              <div>
                <h3 className="mkt-h3 mkt-row-title">
                  Presentation: describe it, then edit every slide
                </h3>
                <p className="mkt-sub" style={{ marginTop: 12 }}>
                  Say what the deck is about and get one back complete. Not an
                  image of a deck: real slides with real text nodes, so every
                  title, bullet and chart is yours to change in place.
                </p>
                <ul className="mkt-list">
                  <li>17 layout families and 110 themes to build from</li>
                  <li>Edit any slide, layout or section inline, then present it</li>
                  <li>Export to PPTX as native shapes and text, not pictures</li>
                  <li>Export to PDF with a searchable text layer, or to Markdown</li>
                </ul>
                <div className="mkt-cta-row">
                  <Link href="/signup" className="mkt-btn mkt-btn-primary mkt-btn-sm">
                    Build a deck
                  </Link>
                  <Link href="/features/presentation" className="mkt-btn mkt-btn-ghost mkt-btn-sm">
                    See Presentation
                  </Link>
                </div>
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
                  <div className="mkt-chip-row">
                    <span className="mkt-chip mkt-chip--on">PPTX</span>
                    <span className="mkt-chip">PDF</span>
                    <span className="mkt-chip">Markdown</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Deep Research */}
            <div className="mkt-row">
              <div>
                <h3 className="mkt-h3 mkt-row-title">
                  Deep Research: a report, not a chat reply
                </h3>
                <p className="mkt-sub" style={{ marginTop: 12 }}>
                  Flip one toggle in the composer, next to web search, and the
                  answer comes back as a document. Several distinct searches run
                  first, covering different sub-questions and viewpoints, then
                  the findings are synthesised into something you can hand to
                  someone else.
                </p>
                <ul className="mkt-list">
                  <li>Executive summary first, then ordered sections and a conclusion</li>
                  <li>Markdown comparison tables whenever options or vendors are weighed</li>
                  <li>Every factual claim carries a link to its source, right where you read it</li>
                  <li>Concrete numbers and dates, and an honest note where sources disagree</li>
                  <li>3 credits a turn against an ordinary turn&rsquo;s 1, and it needs an account</li>
                </ul>
                <div className="mkt-cta-row">
                  <Link href="/signup" className="mkt-btn mkt-btn-primary mkt-btn-sm">
                    Run a report
                  </Link>
                  <Link href="/deep-research" className="mkt-btn mkt-btn-ghost mkt-btn-sm">
                    How it works
                  </Link>
                </div>
              </div>
              <div className="mkt-row-media">
                <div className="mkt-mock" aria-hidden="true">
                  <div className="mkt-chip-row">
                    <span className="mkt-chip mkt-chip--on">Deep Research</span>
                    <span className="mkt-chip mkt-chip--on">Web search</span>
                  </div>
                  <div className="mkt-bubble">
                    <span className="mkt-line mkt-line--accent" style={{ width: "58%" }} />
                    <span className="mkt-line" style={{ width: "94%" }} />
                    <span className="mkt-line" style={{ width: "86%" }} />
                  </div>
                  <div className="mkt-mini-table">
                    <span>Option</span>
                    <span>Cost</span>
                    <span>A</span>
                    <span>$20</span>
                    <span>B</span>
                    <span>$167</span>
                  </div>
                  <div className="mkt-chip-row" style={{ gap: 6 }}>
                    <span className="mkt-chip">reuters.com</span>
                    <span className="mkt-chip">oecd.org</span>
                    <span className="mkt-chip">imf.org</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Multi-model chat */}
            <div className="mkt-row">
              <div>
                <h3 className="mkt-h3 mkt-row-title">
                  Chat with 11 models, one shared credit pool
                </h3>
                <p className="mkt-sub" style={{ marginTop: 12 }}>
                  Stop juggling subscriptions and browser tabs. Poly AI Assistant puts 13
                  leading text models behind one chat box, so you can choose the
                  best brain for each task and switch freely without losing
                  context.
                </p>
                <ul className="mkt-list">
                  <li>
                    Claude Opus 5, Claude Sonnet 5, GPT 5.6 Sol, GPT 5.6
                    Terra, GPT 5.6 Luna, Gemini Pro 3.1, Grok 4.5, Qwen 3.8
                    Max and Qwen 3.7 Plus
                  </li>
                  <li>Web search built in, and Deep Research one toggle away</li>
                  <li>Cited answers with numbered, verifiable citations</li>
                  <li>Premium, uniform structured output, with tables and code</li>
                  <li>The same 11 models in the browser and in the Windows app</li>
                </ul>
                <div className="mkt-cta-row">
                  <Link href="/signup" className="mkt-btn mkt-btn-primary mkt-btn-sm">
                    Try multi-model chat
                  </Link>
                  <Link href="/use-cases" className="mkt-btn mkt-btn-ghost mkt-btn-sm">
                    See use cases
                  </Link>
                </div>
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
                    <span className="mkt-chip">Qwen 3.8 Max</span>
                  </div>
                  <div className="mkt-bubble mkt-bubble--me">
                    Summarize this report and cite the source.
                  </div>
                  <div className="mkt-bubble">
                    <span className="mkt-line" style={{ width: "90%" }} />
                    <span className="mkt-line" style={{ width: "78%" }} />
                    <span className="mkt-line mkt-line--accent" style={{ width: "44%" }} />
                  </div>
                </div>
              </div>
            </div>

            {/* Projects */}
            <div className="mkt-row">
              <div>
                <h3 className="mkt-h3 mkt-row-title">
                  Projects that keep the AI in context
                </h3>
                <p className="mkt-sub" style={{ marginTop: 12 }}>
                  A Project is a workspace with a memory. Add your files and
                  every answer in that project is grounded in them and cites
                  them, so you stop re-explaining yourself.
                </p>
                <ul className="mkt-list">
                  <li>Custom instructions per Project so replies match your workflow</li>
                  <li>Uploaded files ground every answer, up to 100 MB per file and 50 files per project</li>
                  <li>Durable memory carries facts and preferences across every chat</li>
                  <li>Pin a default model for each Project</li>
                </ul>
                <div className="mkt-cta-row">
                  <Link href="/signup" className="mkt-btn mkt-btn-primary mkt-btn-sm">
                    Create a Project
                  </Link>
                </div>
              </div>
              <div className="mkt-row-media">
                <div className="mkt-mock" aria-hidden="true">
                  <div className="mkt-mock-row" style={{ justifyContent: "space-between" }}>
                    <strong style={{ fontSize: 14 }}>Q3 Launch Project</strong>
                    <span className="mkt-chip mkt-chip--on">Opus 5</span>
                  </div>
                  <div className="mkt-mock-file">brand-guidelines.pdf</div>
                  <div className="mkt-mock-file">market-research.docx</div>
                  <div className="mkt-mock-file">pricing-model.xlsx</div>
                  <div className="mkt-bubble">
                    <span className="mkt-line" style={{ width: "84%" }} />
                    <span className="mkt-line mkt-line--accent" style={{ width: "38%" }} />
                  </div>
                </div>
              </div>
            </div>

            {/* Artifacts */}
            <div className="mkt-row">
              <div>
                <h3 className="mkt-h3 mkt-row-title">
                  Artifacts you can keep, revise and share
                </h3>
                <p className="mkt-sub" style={{ marginTop: 12 }}>
                  When a model writes a page, a diagram, a document or a piece
                  of code, it does not stay stuck in a code block. It renders
                  live, it gets an identity, and it keeps its whole history.
                </p>
                <ul className="mkt-list">
                  <li>HTML, SVG, documents and code, all rendered where you read them</li>
                  <li>Ask for a change and the revision is appended, never overwritten</li>
                  <li>Every earlier version stays reachable, and restoring one adds a version too</li>
                  <li>Mint an optional public share link, and revoke it whenever you like</li>
                </ul>
                <div className="mkt-cta-row">
                  <Link href="/signup" className="mkt-btn mkt-btn-primary mkt-btn-sm">
                    Make an Artifact
                  </Link>
                  <Link href="/about" className="mkt-btn mkt-btn-ghost mkt-btn-sm">
                    Why Poly AI Assistant
                  </Link>
                </div>
              </div>
              <div className="mkt-row-media">
                <div className="mkt-mock" aria-hidden="true">
                  <div className="mkt-mock-bar">
                    <span className="mkt-dot" />
                    <span className="mkt-dot" />
                    <span className="mkt-dot" />
                  </div>
                  <div className="mkt-bubble">
                    <span className="mkt-line" style={{ width: "88%" }} />
                    <span className="mkt-line" style={{ width: "72%" }} />
                    <span className="mkt-line mkt-line--accent" style={{ width: "40%" }} />
                  </div>
                  <div className="mkt-chip-row">
                    <span className="mkt-chip">v1</span>
                    <span className="mkt-chip">v2</span>
                    <span className="mkt-chip mkt-chip--on">v3</span>
                    <span className="mkt-chip">Share link</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Image */}
            <div className="mkt-row">
              <div>
                <h3 className="mkt-h3 mkt-row-title">
                  Create images
                </h3>
                <p className="mkt-sub" style={{ marginTop: 12 }}>
                  Go beyond text. Turn a prompt into an image, in the same
                  workspace.
                </p>
                <ul className="mkt-list">
                  <li>Image generation with GPT Image 2, Qwen Image 2.0 Pro and Wan 2.7 Image Pro</li>
                </ul>
                <div className="mkt-cta-row">
                  <Link href="/signup" className="mkt-btn mkt-btn-primary mkt-btn-sm">
                    Start creating
                  </Link>
                </div>
              </div>
              <div className="mkt-row-media">
                <div className="mkt-mock" aria-hidden="true">
                  <div className="mkt-thumb-grid">
                    <span className="mkt-thumb" />
                    <span className="mkt-thumb" />
                    <span className="mkt-thumb" />
                    <span className="mkt-thumb" />
                  </div>
                  <div className="mkt-chip-row">
                    <span className="mkt-chip mkt-chip--on">Image</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── FAQ ───────────────────────────────────────────────────────── */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">FAQ</span>
            <h2 className="mkt-h2">Questions, answered</h2>
            <p className="mkt-sub">
              The essentials on the four features, the models, where it runs,
              pricing and privacy. See full plans on the{" "}
              <Link href="/pricing">pricing page</Link>
              .
            </p>
          </div>

          {/* Required structure, not a formatting preference: `.mkt-faq-item > div`
              is display:grid + grid-template-rows:0fr, so it BLOCKIFIES every
              inline child and wraps each bare text run in its own anonymous grid
              item, auto-placing them into separate implicit rows. The answer
              below with a <Link> shredded into three stacked full-width blocks
              ("… Compare plans on the" / "pricing page" / "."), and the open/close
              height animation only ever animates the FIRST row.
              Rule: each answer div gets exactly ONE element child (the <p>),
              which is what `.mkt-faq-item > div > * { min-height:0; overflow:hidden }`
              already assumes; a bare text run is an anonymous box that selector
              can never reach. Do NOT put a <Link>, <bdi> or a second text run
              directly in the div. margin:0 is explicit because the project ships
              no CSS reset, so the UA's default 1em <p> margin would open a gap
              inside the answer panel. */}
          <div className="mkt-faq" style={{ marginTop: 32 }}>
            <details className="mkt-faq-item">
              <summary>What is Poly AI Assistant?</summary>
              <div>
                <p style={{ margin: 0 }}>
                  Poly AI Assistant is an all-in-one AI assistant built around four
                  things: Presentation, which turns a description into a
                  complete editable deck; Deep Research, which returns a
                  structured, inline-cited report instead of a chat reply;
                  Projects, which ground every answer in your own files,
                  instructions and memory; and Artifacts, model-authored pages,
                  diagrams and documents that render live and keep a full
                  version history. Chat with 10 leading text models and generate
                  images alongside them, all on one shared monthly credit pool.
                  Use it in the browser or install the Windows desktop app.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary>What is Presentation?</summary>
              <div>
                <p style={{ margin: 0 }}>
                  Presentation turns a description into a complete deck you can
                  actually edit: real slides with real text, not a picture of a
                  slide. It draws on 17 layout families and 110 themes, and
                  exports to PPTX with native shapes and text, to PDF with a
                  searchable text layer, and to Markdown.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary>What is Deep Research?</summary>
              <div>
                <p style={{ margin: 0 }}>
                  Deep Research is a toggle in the composer, next to web search,
                  and turning it on switches web search on with it. Instead of a
                  chat reply you get a structured report: a title, an executive
                  summary of three to six sentences with the bottom line up
                  front, ordered body sections and a conclusion. It runs several
                  distinct searches across different sub-questions before it
                  writes, compares options in Markdown tables, cites every
                  factual claim inline with a link to the source, and says
                  plainly where sources disagree or the evidence runs out. A
                  Deep Research turn costs 3 credits against an ordinary chat
                  turn&rsquo;s 1, and it needs an account. Read the full{" "}
                  <Link href="/deep-research">Deep Research page</Link>.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary>What are Projects?</summary>
              <div>
                <p style={{ margin: 0 }}>
                  A Project is a workspace with a memory. Give it custom
                  instructions, upload the files it should work from (up to
                  100 MB per file and 50 files per project), and every answer in
                  that project is grounded in them and cites them. Durable
                  per-project memory carries the facts and preferences you have
                  already established from one chat to the next.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary>What are Artifacts?</summary>
              <div>
                <p style={{ margin: 0 }}>
                  Artifacts are the deliverables a model writes for you: HTML
                  pages, SVG graphics, documents and source code. They render
                  live rather than sitting in a code block, each edit appends a
                  new version to an append-only history so nothing is
                  overwritten, and you can mint an optional public share link
                  when you want to hand one to somebody else.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary>Can I use Poly AI Assistant on my desktop?</summary>
              <div>
                <p style={{ margin: 0 }}>
                  Yes. Poly AI Assistant runs in any browser and also ships as a native
                  Windows desktop app, a one-click per-user install from the{" "}
                  <Link href="/download">download page</Link>. The desktop app
                  loads the live polyaiassistant.com rather than bundling a copy, so it
                  is never behind on product changes, and it updates itself in
                  the background. It is Windows 10 and 11 only for now.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary>Which AI models can I use in Poly AI Assistant?</summary>
              <div>
                <p style={{ margin: 0 }}>
                  You can chat with 10 leading text models in one place: Claude
                  Opus 5 and Claude Sonnet 5 from Anthropic, GPT 5.6 Sol, GPT
                  5.6 Terra and GPT 5.6 Luna from OpenAI, Gemini Pro 3.1 from
                  Google, Grok 4.5 from xAI, Qwen 3.8 Max, Qwen 3.7 Plus and
                  Qwen 3.7 Flash from Alibaba. Switch freely mid-chat so you
                  always use the right model for the job, all from one shared
                  credit pool.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary>Is Poly AI Assistant free to use?</summary>
              <div>
                <p style={{ margin: 0 }}>
                  Yes. The Free plan includes 200 monthly credits and no credit
                  card, so you can try multi-model chat at no cost. When you need
                  more, paid plans run from Pro at $20/month with 1,000 credits
                  up to Max at $167/month with 8,350, with higher tiers
                  unlocking more and stronger models like Claude Opus 5, GPT
                  5.6 Luna and the image
                  generators. Compare plans on
                  the <Link href="/pricing">pricing page</Link>.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary>Does Poly AI Assistant support Arabic?</summary>
              <div>
                <p style={{ margin: 0 }}>
                  Yes. Poly AI Assistant is Arabic-first, with a complete right-to-left (RTL)
                  Arabic interface alongside English. You can work, chat and read in
                  either language, making it a true AI assistant for Arabic and
                  English speakers.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary>Is my data private?</summary>
              <div>
                <p style={{ margin: 0 }}>
                  Poly AI Assistant is privacy-first: your data stays yours. Files and
                  memory live inside your own Projects, and Cite mode returns answers
                  with numbered citations so you can verify every claim against its
                  source.
                </p>
              </div>
            </details>
          </div>
        </div>
      </section>

      {/* ── Final CTA band ────────────────────────────────────────────── */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-cta-band">
            <span className="mkt-eyebrow">Start free · 200 credits · No card</span>
            <h2 className="mkt-h2">Decks, research reports, Projects and Artifacts, in one place</h2>
            <p className="mkt-sub" style={{ marginInline: "auto" }}>
              Replace a stack of AI subscriptions with one workspace. Editable
              Presentation decks, Deep Research reports that cite every claim,
              Projects grounded in your own files, and Artifacts that render
              live, with 13 chat models and image generation on a single shared
              credit pool. Use it in the browser or install the{" "}
              <Link href="/download">Windows app</Link>, and keep the 14-day
              refund guarantee.
            </p>
            <div className="mkt-cta-row">
              <Link href="/signup" className="mkt-btn mkt-btn-primary">
                Start free
              </Link>
              <Link href="/pricing" className="mkt-btn mkt-btn-ghost">
                Compare plans
              </Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
