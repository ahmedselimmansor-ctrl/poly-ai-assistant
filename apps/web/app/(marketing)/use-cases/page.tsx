import type { Metadata } from "next";
import Link from "next/link";
import { MktIcon } from "../mkt-icons";
import { USE_CASES } from "./catalog";

const PATH = "/use-cases";
const URL = `https://polyaiassistant.com${PATH}`;

export const metadata: Metadata = {
  title: "AI Use Cases: Writing, Research & Media",
  description:
    "What you can do with Poly AI Assistant: editable decks, cited Deep Research reports, Projects grounded in your files, and Artifacts. Web and Windows. Start free.",
  alternates: {
    canonical: PATH,
    languages: { en: "/use-cases", ar: "/ar/use-cases", "x-default": "/use-cases" },
  },
  openGraph: {
    title: "What you can do with Poly AI Assistant: decks, research, projects & code",
    description:
      "See what people do with Poly AI Assistant: Presentation decks, Deep Research reports, Projects grounded in their own files, and Artifacts, on web and Windows.",
    url: URL,
    type: "website",
  },
};

const FAQ = [
  {
    q: "Is Poly AI Assistant good for research?",
    a: "Yes, and Deep Research is the reason. Turn it on in the composer and it runs several distinct searches covering different sub-questions before it writes anything, then returns a structured report: an executive summary with the bottom line up front, ordered sections, comparison tables where options are weighed, and a conclusion. Every factual claim carries a link to its source right where you read it, and the report says plainly where sources disagree. Pair it with a Project holding your own papers and PDFs so the report is grounded in them too.",
  },
  {
    q: "Can I turn a topic into a presentation?",
    a: "Yes. Describe the deck and Presentation builds it as real, editable slides with real text nodes, not an image of a deck. There are 17 layout families and 110 themes to draw on, you edit every slide, layout and section in place, and you export to PPTX with native shapes and text, to PDF with a searchable text layer, or to Markdown.",
  },
  {
    q: "Can Poly AI Assistant help me write code?",
    a: "Yes. Choose a strong chat model such as Claude Opus 5, GPT 5.6 Luna, or Qwen 3.7 Plus to write, refactor, debug, and explain code, and switch models mid-chat to compare answers. Keep a Project per project with custom instructions, your files, and persistent memory so the assistant stays grounded in your codebase, and keep what it builds as an Artifact with its own version history.",
  },
  {
    q: "Can I work with my own files and spreadsheets?",
    a: "Yes. Upload your files, including spreadsheets and PDFs, directly in chat and ask in plain language for summaries, comparisons, and explanations. Keep everything in a Project, up to 100 MB per file and 50 files per project, so every answer in that project is grounded in them and cites them, with durable memory carrying context into every follow-up.",
  },
  {
    q: "Do I have to work in a browser?",
    a: "No. Poly AI Assistant runs in any browser and also ships as a native Windows desktop app in its own window, installed in one click from the download page. The desktop app loads the live site rather than bundling a copy, so it is never behind on product changes.",
  },
  {
    q: "Does Poly AI Assistant work in Arabic?",
    a: "Fully. Poly AI Assistant works in English and Arabic with complete right-to-left support across the entire interface, on the web and on Windows alike. You can chat, translate, research, and create content in Arabic, generate decks in it, and switch between languages mid-conversation without losing context.",
  },
];

const SCHEMA = [
  {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: "https://polyaiassistant.com/" },
      { "@type": "ListItem", position: 2, name: "Use cases", item: URL },
    ],
  },
  {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Poly AI Assistant use cases",
    itemListElement: USE_CASES.map((u, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: u.nameEn,
      url: `https://polyaiassistant.com/use-cases/${u.slug}`,
    })),
  },
  {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQ.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  },
];

export default function UseCasesPage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(SCHEMA) }}
      />

      {/* Page-local: the 9-card "Browse by use case" grid tiles a clean 3×3 on
          wide screens instead of a ragged 4+4+1 orphan. Below 1024px it keeps
          the shared .mkt-grid--3 auto-fit reflow, so tablet/mobile are unchanged. */}
      <style>{`
        @media (min-width: 1024px) {
          .mkt-usecase-grid { grid-template-columns: repeat(3, 1fr); }
        }
      `}</style>

      {/* ── Hero ─────────────────────────────────────────────────────────── */}
      <section className="mkt-section mkt-hero">
        <div className="mkt-wrap mkt-center">
          <span className="mkt-eyebrow">Use cases</span>
          <h1 className="mkt-h1">What can you do with Poly AI Assistant?</h1>
          <p className="mkt-lede">
            One workspace for the work you already do. Turn a topic into an
            editable deck with Presentation, a hard question into a cited report
            with Deep Research, a folder of documents into a Project that
            grounds every answer, and whatever the model builds into an Artifact
            you can revise and share. Thirteen leading text models sit behind all
            of it, on one shared monthly credit pool.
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
            Free plan includes 200 monthly credits, no credit card required.
          </p>
        </div>
      </section>

      {/* ── Stats band ───────────────────────────────────────────────────── */}
      <section className="mkt-section mkt-section--tight">
        <div className="mkt-wrap">
          <div className="mkt-stats">
            <div className="mkt-stat">
              <div className="mkt-stat-n">13</div>
              <div className="mkt-stat-l">leading text models</div>
            </div>
            <div className="mkt-stat">
              <div className="mkt-stat-n">{USE_CASES.length}</div>
              <div className="mkt-stat-l">use-case guides</div>
            </div>
            <div className="mkt-stat">
              <div className="mkt-stat-n">1</div>
              <div className="mkt-stat-l">shared credit pool</div>
            </div>
            <div className="mkt-stat">
              <div className="mkt-stat-n">2</div>
              <div className="mkt-stat-l">ways to run it: web &amp; Windows</div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Use-case card grid ───────────────────────────────────────────── */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <h2 className="mkt-h2">Real workflows, start to finish</h2>
            <p className="mkt-sub">
              Each use case below is a complete way of working. Pick a model, ground it in your
              files, and Poly AI Assistant handles the task end to end.
            </p>
          </div>

          <div className="mkt-grid" style={{ marginTop: 36 }}>
            <div className="mkt-card" style={{ ["--card-accent" as string]: "var(--green)" }}>
              <span className="mkt-card-ic">{MktIcon.slides}</span>
              <h3 className="mkt-h3">Presentations</h3>
              <p>
                Describe the deck and get one back complete: real, editable slides, 17 layout
                families, 110 themes, exported to PPTX, PDF or Markdown.
              </p>
            </div>

            <div className="mkt-card" style={{ ["--card-accent" as string]: "var(--cyan)" }}>
              <span className="mkt-card-ic">{MktIcon.research}</span>
              <h3 className="mkt-h3">Deep Research</h3>
              <p>
                One toggle returns a structured report instead of a reply: summary, sections,
                comparison tables, and a source link after every claim.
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
                Per-project files, custom instructions and durable memory, so every answer in that
                project is grounded in your own documents and cites them.
              </p>
            </div>

            <div className="mkt-card" style={{ ["--card-accent" as string]: "var(--orange)" }}>
              <span className="mkt-card-ic">{MktIcon.layers}</span>
              <h3 className="mkt-h3">Artifacts</h3>
              <p>
                Pages, diagrams, documents and code the model writes, rendered live, versioned
                append-only, and shareable by link when you want.
              </p>
            </div>

            <div className="mkt-card" style={{ ["--card-accent" as string]: "var(--rose)" }}>
              <span className="mkt-card-ic">{MktIcon.pen}</span>
              <h3 className="mkt-h3">Writing &amp; content</h3>
              <p>
                AI for writing that actually sounds like you. Draft articles, landing pages,
                emails, and scripts in chat, switch between models to find the right voice, and
                keep a Project so every piece stays on tone.
              </p>
            </div>

            <div className="mkt-card" style={{ ["--card-accent" as string]: "var(--indigo)" }}>
              <span className="mkt-card-ic">{MktIcon.code}</span>
              <h3 className="mkt-h3">Coding &amp; development</h3>
              {/* The link is a SIBLING of the paragraph, never inside it: .mkt-card p
                  is -webkit-line-clamp:3 + overflow:hidden, so an anchor buried in
                  this much copy lands outside the clipped box and is both invisible
                  and untappable (elementFromPoint at its centre returned DIV.mkt, not
                  the <a>). marketing.css releases the clamp at ≤480px but it still
                  applies above that, where this copy is well over three lines. Rule:
                  never put an interactive element inside a clamped box. Mirrors the
                  same fix on ar/use-cases. */}
              <p>
                AI for coding with strong chat models like Claude Opus 5, GPT 5.6 Sol, or Qwen 3.8 Max. Write, refactor, and debug in chat, switch models mid-task, and keep a
                Project per project with your files and memory so the assistant stays grounded in
                your codebase.
              </p>
              <Link
                href="/models"
                style={{
                  marginBlockStart: 8,
                  alignSelf: "flex-start",
                  color: "var(--cyan)",
                  fontSize: 14.5,
                  fontWeight: 600,
                }}
              >
                Browse the AI models
              </Link>
            </div>

            <div className="mkt-card" style={{ ["--card-accent" as string]: "var(--yellow)" }}>
              <span className="mkt-card-ic">{MktIcon.palette}</span>
              <h3 className="mkt-h3">Image generation</h3>
              <p>
                Turn a prompt into visuals with ready-made effects and presets, in every aspect
                ratio, saved to your gallery and reusable from there.
              </p>
            </div>

          </div>
        </div>
      </section>

      {/* ── Deep-dive rows ───────────────────────────────────────────────── */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-rows">
            <div className="mkt-row">
              <div>
                <span className="mkt-kicker">Deep Research</span>
                <h2 className="mkt-h2" style={{ marginTop: 14 }}>
                  A report you can hand to someone else
                </h2>
                <p className="mkt-sub">
                  Flip one toggle in the composer, next to web search, and the answer comes back as a
                  document rather than a chat reply: an executive summary with the bottom line up
                  front, ordered sections, comparison tables where options are weighed, and a
                  conclusion. Read how it works on the{" "}
                  <Link href="/deep-research">Deep Research page</Link>.
                </p>
                <ul className="mkt-list">
                  <li>Several distinct searches run first, covering different sub-questions and viewpoints</li>
                  <li>Every factual claim carries a link to its source, right where you read it</li>
                  <li>Concrete numbers and dates, and an honest note where sources disagree</li>
                  <li>Upload your own PDFs and keep them grounded in a Project alongside it</li>
                  <li>3 credits a turn against an ordinary turn&rsquo;s 1, and it needs an account</li>
                </ul>
              </div>
              <div className="mkt-row-media">
                {/* Mockup: a cited answer with sources */}
                <div className="mkt-mock" aria-hidden="true">
                  <div className="mkt-mock-bar">
                    <span className="mkt-dot" />
                    <span className="mkt-dot" />
                    <span className="mkt-dot" />
                  </div>
                  <div className="mkt-bubble mkt-bubble--me" style={{ alignSelf: "flex-end" }}>
                    What changed in the 2026 report?
                  </div>
                  <div className="mkt-bubble">
                    <div className="mkt-line" style={{ width: "92%" }} />
                    <div className="mkt-line" style={{ width: "78%", marginTop: 7 }} />
                    <div className="mkt-line" style={{ width: "85%", marginTop: 7 }} />
                    <div className="mkt-chip-row" style={{ marginTop: 10 }}>
                      <span className="mkt-chip mkt-chip--on">reuters.com</span>
                      <span className="mkt-chip mkt-chip--on">oecd.org</span>
                      <span className="mkt-chip mkt-chip--on">imf.org</span>
                    </div>
                  </div>
                  <div className="mkt-chip-row" style={{ marginTop: 4 }}>
                    <span className="mkt-chip mkt-chip--on">Deep Research</span>
                    <span className="mkt-chip mkt-chip--on">Web search</span>
                    <span className="mkt-chip">Executive summary</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="mkt-row">
              <div>
                <span className="mkt-kicker">Presentation &amp; Artifacts</span>
                <h2 className="mkt-h2" style={{ marginTop: 14 }}>
                  Work that finishes, not just answers
                </h2>
                <p className="mkt-sub">
                  Describe a deck and Presentation returns real, editable slides with real text, not
                  a picture of a deck. Whatever else the model builds is kept as an Artifact that
                  renders live and keeps every version, so a good session leaves you with something
                  to send.
                </p>
                <ul className="mkt-list">
                  <li>17 layout families and 110 themes, edited in place then presented</li>
                  <li>Export to PPTX as native shapes and text, to PDF with a searchable text layer, or to Markdown</li>
                  <li>Artifacts render live, append every revision, and take an optional share link</li>
                  <li>The same workspace in the browser and in the Windows desktop app</li>
                </ul>
              </div>
              <div className="mkt-row-media">
                {/* Mockup: a deck being built, then exported */}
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
                  <div className="mkt-chip-row" style={{ marginTop: 4 }}>
                    <span className="mkt-chip mkt-chip--on">PPTX</span>
                    <span className="mkt-chip">PDF</span>
                    <span className="mkt-chip">Markdown</span>
                  </div>
                  <div className="mkt-chip-row" style={{ marginTop: 4 }}>
                    <span className="mkt-chip">v1</span>
                    <span className="mkt-chip">v2</span>
                    <span className="mkt-chip mkt-chip--on">v3</span>
                    <span className="mkt-chip">Share link</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="mkt-row">
              <div>
                <span className="mkt-kicker">Files</span>
                <h2 className="mkt-h2" style={{ marginTop: 14 }}>
                  Talk to your files
                </h2>
                <p className="mkt-sub">
                  Work with your own documents without writing a formula. Upload spreadsheets and
                  PDFs in chat, ask plain-language questions, and keep them in a Project so its
                  RAG-grounded files and memory stay in context for every follow-up.
                </p>
                <ul className="mkt-list">
                  <li>Upload spreadsheets and PDFs, then ask for summaries and comparisons</li>
                  <li>Projects hold your files and memory so answers cite your documents</li>
                  <li>Custom instructions match the assistant to your reporting style</li>
                  <li>Pick the right model per task across 10 leading text models</li>
                </ul>
              </div>
              <div className="mkt-row-media">
                {/* Mockup: a Project with file rows + a structured answer */}
                <div className="mkt-mock" aria-hidden="true">
                  <div className="mkt-mock-bar">
                    <span className="mkt-dot" />
                    <span className="mkt-dot" />
                    <span className="mkt-dot" />
                  </div>
                  <div className="mkt-mock-file">Q3-revenue.xlsx</div>
                  <div className="mkt-mock-file" style={{ marginTop: 6 }}>research-brief.pdf</div>
                  <div className="mkt-mini-table" style={{ marginTop: 10 }}>
                    <span>Quarter</span>
                    <span>Growth</span>
                    <span>Q2</span>
                    <span>+8%</span>
                    <span>Q3</span>
                    <span>+14%</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── FAQ ──────────────────────────────────────────────────────────── */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <h2 className="mkt-h2">Frequently asked questions</h2>
            <p className="mkt-sub">
              More about how Poly AI Assistant handles your day-to-day work. See the{" "}
              <Link href="/product">product overview</Link> or compare{" "}
              <Link href="/pricing">plans and pricing</Link>.
            </p>
          </div>

          <div className="mkt-faq" style={{ marginTop: 32 }}>
            {FAQ.map((f) => (
              <details className="mkt-faq-item" key={f.q}>
                <summary>{f.q}</summary>
                <div>{f.a}</div>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* ── Browse by use case ───────────────────────────────────────────── */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">By audience</span>
            <h2 className="mkt-h2">Browse by use case</h2>
            <p className="mkt-sub">
              Find the workspace built for how you work. Each guide shows the jobs Poly AI Assistant
              handles for your role and the features that matter most.
            </p>
          </div>

          <div className="mkt-grid mkt-grid--3 mkt-usecase-grid" style={{ marginTop: 36 }}>
            {USE_CASES.map((u) => (
              <Link
                key={u.slug}
                href={`/use-cases/${u.slug}`}
                className="mkt-card"
                style={{ textDecoration: "none" }}
              >
                <h3 className="mkt-h3">{u.nameEn}</h3>
                <p>{u.taglineEn}</p>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* ── CTA band ─────────────────────────────────────────────────────── */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-cta-band">
            <h2 className="mkt-h2">Put Poly AI Assistant to work today</h2>
            <p className="mkt-sub" style={{ marginInline: "auto" }}>
              Start free with 200 monthly credits, and bring editable decks, cited Deep Research,
              your own files and every Artifact you keep into one workspace, on a single shared
              credit pool, in the browser or on <Link href="/download">Windows</Link>.
            </p>
            <div className="mkt-cta-row">
              <Link href="/signup" className="mkt-btn mkt-btn-primary">
                Start free
              </Link>
              <Link href="/pricing" className="mkt-btn mkt-btn-ghost">
                See pricing
              </Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
