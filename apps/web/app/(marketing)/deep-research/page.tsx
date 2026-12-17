import type { Metadata } from "next";
import type { CSSProperties } from "react";
import Link from "next/link";
import { MktIcon } from "../mkt-icons";

export const metadata: Metadata = {
  title: "Deep Research: Structured, Cited Research Reports",
  description:
    "Ask once, get a structured report: an executive summary, ordered sections, a conclusion, and every claim cited inline to its source. 3 credits a run.",
  alternates: {
    canonical: "/deep-research",
    languages: {
      ar: "/ar/deep-research",
      en: "/deep-research",
      "x-default": "/deep-research",
    },
  },
  openGraph: {
    title: "Deep Research: Structured, Cited Research Reports · Poly AI Assistant",
    description:
      "Turn one toggle on and Poly AI Assistant searches several angles, then writes a report with an executive summary, ordered sections and inline citations.",
    url: "https://polyaiassistant.com/deep-research",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Deep Research: Structured, Cited Research Reports · Poly AI Assistant",
    description:
      "Turn one toggle on and Poly AI Assistant searches several angles, then writes a report with an executive summary, ordered sections and inline citations.",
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
          name: "Deep Research",
          item: "https://polyaiassistant.com/deep-research",
        },
      ],
    },
    {
      "@type": "FAQPage",
      mainEntity: [
        {
          "@type": "Question",
          name: "What is Deep Research in Poly AI Assistant?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Deep Research is a toggle in the Poly AI Assistant composer, next to web search. With it on, a turn stops behaving like a chat reply and returns a written report instead: a title, an executive summary of 3 to 6 sentences that leads with the bottom line, body sections in a logical order, and a conclusion. Every factual claim carries an inline citation to the source it came from.",
          },
        },
        {
          "@type": "Question",
          name: "How is Deep Research different from turning on web search?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Web search grounds an ordinary chat answer in live results. Deep Research changes the shape of the work: it runs several distinct searches covering different sub-questions and viewpoints before it starts writing, synthesizes across those sources instead of summarizing one page, says where the sources disagree, and returns a structured report rather than a conversational reply. Turning Deep Research on turns web search on with it.",
          },
        },
        {
          "@type": "Question",
          name: "How much does a Deep Research run cost?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "A Deep Research turn costs 3 credits, against 1 credit for an ordinary chat turn. Credits come from the same monthly pool as everything else in Poly AI Assistant: 200 credits a month on the Free plan at $0, 1,000 on Pro at $20 a month, and 8,350 on Max at $167 a month.",
          },
        },
        {
          "@type": "Question",
          name: "Do I need an account to use Deep Research?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Yes. Deep Research is switched off for anonymous visitors, so you need to be signed in for the toggle to take effect. The Free plan is enough to try it and takes no credit card.",
          },
        },
        {
          "@type": "Question",
          name: "Does the report end with a list of sources?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "No, and that is deliberate. Citations are inline, placed immediately after the claim they support, written as a link whose visible text is the source's bare domain. You check a fact where you are reading it rather than counting footnotes at the bottom, and there is no trailing sources list to scroll to.",
          },
        },
        {
          "@type": "Question",
          name: "Which models can I run Deep Research with?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Any of the 10 text models your plan unlocks, including Claude, GPT, Gemini, Grok and Qwen. The report contract is the same whichever one answers: same structure, same inline citations, same tables where a comparison calls for them.",
          },
        },
        {
          "@type": "Question",
          name: "Can I get a Deep Research report in Arabic?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Yes. Reports come back in the language you asked in, Arabic included, with the sections named natively in Arabic and correct right-to-left layout for the whole document.",
          },
        },
        {
          "@type": "Question",
          name: "Does Deep Research work in the desktop app?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Yes. Poly AI Assistant runs in the browser and as a native Windows desktop app, and Deep Research behaves identically in both. The desktop app loads polyaiassistant.com live, so a product change reaches it without an update step.",
          },
        },
      ],
    },
  ],
};

// Per-card accent hook (.mkt-card reads --card-accent to tint its icon tile).
// Cast because CSSProperties doesn't type custom properties across React versions.
const accent = (c: string): CSSProperties => ({ ["--card-accent"]: c } as CSSProperties);

// A number badge for the report-structure steps, matching .mkt-card-ic geometry.
function StepBadge({ n }: { n: number }) {
  return (
    <span
      className="mkt-card-ic"
      aria-hidden="true"
      style={{ fontFamily: "var(--serif)", fontSize: 22, fontWeight: 400 }}
    >
      {n}
    </span>
  );
}

export default function DeepResearchPage() {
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
            <span className="mkt-eyebrow">Deep Research · one toggle in the composer</span>
            <h1 className="mkt-h1">Ask a hard question, get a research report</h1>
            <p className="mkt-lede">
              Deep Research sits next to web search in the Poly AI Assistant composer.
              Switch it on and the turn stops behaving like a chat reply: it runs
              several searches across different angles, reads across them, and
              writes a structured report with an executive summary, ordered
              sections and a conclusion. Every factual claim carries a link to
              the source it came from.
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
              3 credits a run · Signed-in feature · Free plan includes 200
              monthly credits
            </p>
          </div>

          {/* Hero visual: the shape of the output, not a chat bubble. A title,
              a named executive summary, body prose carrying bare-domain
              citation chips, a comparison table, and a conclusion. */}
          <div className="mkt-hero-visual" data-reveal>
            <div className="mkt-frame">
              <div className="mkt-mock" aria-hidden="true">
                <div className="mkt-mock-bar">
                  <span className="mkt-dot" />
                  <span className="mkt-dot" />
                  <span className="mkt-dot" />
                </div>
                <div className="mkt-mock-row" style={{ gap: 6 }}>
                  <span className="mkt-chip mkt-chip--on">Deep Research</span>
                  <span className="mkt-chip">Web search on</span>
                  <span className="mkt-chip">3 credits</span>
                </div>
                <div className="mkt-mock-row">
                  <strong style={{ fontSize: 14 }}>
                    Battery storage economics, 2026
                  </strong>
                </div>
                <div className="mkt-mock-row">
                  <span className="mkt-chip">Executive summary</span>
                </div>
                <div className="mkt-mock-stack">
                  <span className="mkt-line" style={{ width: "94%" }} />
                  <span className="mkt-line" style={{ width: "88%" }} />
                  <span className="mkt-line mkt-line--accent" style={{ width: "46%" }} />
                </div>
                <div className="mkt-mock-row" style={{ gap: 6 }}>
                  <span className="mkt-chip">iea.org</span>
                  <span className="mkt-chip">reuters.com</span>
                  <span className="mkt-chip">bnef.com</span>
                </div>
                <div className="mkt-mini-table">
                  <span>Option</span>
                  <span>Cost / kWh</span>
                  <span>Lithium iron</span>
                  <span>Lower</span>
                  <span>Flow</span>
                  <span>Higher</span>
                </div>
                <div className="mkt-mock-row">
                  <span className="mkt-chip">Conclusion</span>
                </div>
              </div>
            </div>
          </div>

          <div className="mkt-security-row" data-reveal>
            <span className="mkt-security-pill">Inline citations</span>
            <span className="mkt-security-pill">Several searches per run</span>
            <span className="mkt-security-pill">Comparison tables</span>
            <span className="mkt-security-pill">Disagreements called out</span>
          </div>
        </div>
      </section>

      {/* ── Numbers band ──────────────────────────────────────────────── */}
      <section className="mkt-section mkt-section--tight">
        <div className="mkt-wrap">
          <div className="mkt-stats" data-reveal>
            <div className="mkt-stat">
              <div className="mkt-stat-n">3</div>
              <div className="mkt-stat-l">credits per Deep Research turn</div>
            </div>
            <div className="mkt-stat">
              <div className="mkt-stat-n">1</div>
              <div className="mkt-stat-l">credit for an ordinary chat turn</div>
            </div>
            <div className="mkt-stat">
              <div className="mkt-stat-n">4</div>
              <div className="mkt-stat-l">parts every report follows</div>
            </div>
            <div className="mkt-stat">
              <div className="mkt-stat-n">0</div>
              <div className="mkt-stat-l">trailing source lists to scroll to</div>
            </div>
          </div>
        </div>
      </section>

      {/* ── What comes back ───────────────────────────────────────────── */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">The output</span>
            <h2 className="mkt-h2">A report with a shape you can rely on</h2>
            <p className="mkt-sub">
              A chatbot answer is whatever length the conversation drifted
              toward. A Deep Research report follows the same four parts every
              time, so you can skim it, hand it to someone else, or paste it
              into a document without reformatting it first.
            </p>
          </div>

          <div className="mkt-grid mkt-grid--3" data-reveal style={{ marginTop: 36 }}>
            <div className="mkt-card mkt-card--feature" style={accent("var(--cyan)")}>
              <StepBadge n={1} />
              <h3 className="mkt-h3">A title</h3>
              <p>
                The report opens on its own heading. No preamble, no restating
                of your question, no description of what the model is about to
                do.
              </p>
            </div>
            <div className="mkt-card mkt-card--feature" style={accent("var(--purple)")}>
              <StepBadge n={2} />
              <h3 className="mkt-h3">An executive summary</h3>
              <p>
                Three to six sentences with the bottom line up front, so the
                answer is readable before you decide whether to read the rest.
              </p>
            </div>
            <div className="mkt-card mkt-card--feature" style={accent("var(--green)")}>
              <StepBadge n={3} />
              <h3 className="mkt-h3">Ordered body sections</h3>
              <p>
                Short, descriptive headings in a logical order, with a Markdown
                comparison table wherever options, tools, vendors or metrics are
                being weighed against each other.
              </p>
            </div>
            <div className="mkt-card mkt-card--feature" style={accent("var(--orange)")}>
              <StepBadge n={4} />
              <h3 className="mkt-h3">A conclusion</h3>
              <p>
                A closing section that lands the argument, rather than a sign-off
                or a promise to help further.
              </p>
            </div>
            <div className="mkt-card mkt-card--feature" style={accent("var(--rose)")}>
              <span className="mkt-card-ic">{MktIcon.quote}</span>
              <h3 className="mkt-h3">One callout, at most</h3>
              <p>
                A single highlighted callout is allowed, and only for a genuine
                risk or caveat you should not miss. Nothing is highlighted for
                decoration.
              </p>
            </div>
            <div className="mkt-card mkt-card--feature" style={accent("var(--yellow)")}>
              <span className="mkt-card-ic">{MktIcon.chart}</span>
              <h3 className="mkt-h3">A diagram when it earns its place</h3>
              <p>
                On models that support it, the report may include one Mermaid
                diagram where a process or a relationship is genuinely clearer
                as a picture than as prose.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ── How it differs from asking a chatbot ──────────────────────── */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">How it works</span>
            <h2 className="mkt-h2">Research behaviour, not a longer answer</h2>
            <p className="mkt-sub">
              The difference is in what happens before the first word is
              written, and in what the finished document is willing to admit.
            </p>
          </div>

          <div className="mkt-rows" style={{ marginTop: 44 }}>
            {/* Several searches first */}
            <div className="mkt-row">
              <div>
                <h3 className="mkt-h3 mkt-row-title">
                  It searches several angles before it writes
                </h3>
                <p className="mkt-sub" style={{ marginTop: 12 }}>
                  A quick answer summarises the first page it finds. Deep
                  Research runs several distinct searches covering different
                  sub-questions, different viewpoints and recent dates, then
                  synthesizes across everything it gathered instead of
                  paraphrasing sources one at a time.
                </p>
                <ul className="mkt-list">
                  <li>Several distinct searches per run, not one lookup</li>
                  <li>Different sub-questions and opposing viewpoints covered</li>
                  <li>Concrete numbers, dates and prices wherever they exist</li>
                  <li>Synthesis across sources, not a chain of summaries</li>
                </ul>
                <div className="mkt-cta-row">
                  <Link href="/signup" className="mkt-btn mkt-btn-primary mkt-btn-sm">
                    Run your first report
                  </Link>
                </div>
              </div>
              <div className="mkt-row-media">
                <div className="mkt-mock" aria-hidden="true">
                  <div className="mkt-bubble mkt-bubble--me">
                    Is grid-scale storage cheaper than gas peakers now?
                  </div>
                  <div className="mkt-chip-row">
                    <span className="mkt-chip mkt-chip--on">storage cost 2026</span>
                    <span className="mkt-chip">peaker economics</span>
                  </div>
                  <div className="mkt-chip-row">
                    <span className="mkt-chip">capacity market rules</span>
                    <span className="mkt-chip">critics</span>
                  </div>
                  <div className="mkt-mock-stack">
                    <span className="mkt-line" style={{ width: "90%" }} />
                    <span className="mkt-line" style={{ width: "76%" }} />
                    <span className="mkt-line mkt-line--accent" style={{ width: "42%" }} />
                  </div>
                </div>
              </div>
            </div>

            {/* Inline citations */}
            <div className="mkt-row">
              <div>
                <h3 className="mkt-h3 mkt-row-title">
                  Every claim carries its source, right there
                </h3>
                <p className="mkt-sub" style={{ marginTop: 12 }}>
                  Each factual claim is followed by a link whose visible text is
                  the source's bare domain, so you can see who said it without
                  clicking anything. When several sources back one fact, their
                  links sit side by side.
                </p>
                <ul className="mkt-list">
                  <li>Citations sit immediately after the claim they support</li>
                  <li>Link text is the source domain, so provenance is readable</li>
                  <li>Each citation points at the specific page, not a homepage</li>
                  <li>No trailing sources list, because nothing was deferred to it</li>
                </ul>
              </div>
              <div className="mkt-row-media">
                <div className="mkt-mock" aria-hidden="true">
                  <div className="mkt-mock-stack">
                    <span className="mkt-line" style={{ width: "96%" }} />
                    <span className="mkt-line" style={{ width: "62%" }} />
                  </div>
                  <div className="mkt-mock-row" style={{ gap: 6 }}>
                    <span className="mkt-chip mkt-chip--on">iea.org</span>
                    <span className="mkt-chip mkt-chip--on">reuters.com</span>
                  </div>
                  <div className="mkt-mock-stack">
                    <span className="mkt-line" style={{ width: "88%" }} />
                    <span className="mkt-line" style={{ width: "54%" }} />
                  </div>
                  <div className="mkt-mock-row" style={{ gap: 6 }}>
                    <span className="mkt-chip mkt-chip--on">nature.com</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Honest about the evidence */}
            <div className="mkt-row">
              <div>
                <h3 className="mkt-h3 mkt-row-title">
                  It says where the sources disagree
                </h3>
                <p className="mkt-sub" style={{ marginTop: 12 }}>
                  Real evidence rarely lines up. The report compares and
                  contrasts the sources it found, names the ones that conflict,
                  and states plainly where the evidence is thin instead of
                  smoothing the gap into a confident sentence.
                </p>
                <ul className="mkt-list">
                  <li>Conflicting sources are set against each other, with numbers</li>
                  <li>Uncertainty is stated rather than hedged into vagueness</li>
                  <li>Gaps in the evidence are named as gaps</li>
                  <li>No filler, no boilerplate caveats, no restating the question</li>
                </ul>
              </div>
              <div className="mkt-row-media">
                <div className="mkt-mock" aria-hidden="true">
                  <div className="mkt-mini-table">
                    <span>Source</span>
                    <span>Estimate</span>
                    <span>Agency</span>
                    <span>Lower</span>
                    <span>Industry</span>
                    <span>Higher</span>
                  </div>
                  <div className="mkt-mock-stack">
                    <span className="mkt-line" style={{ width: "92%" }} />
                    <span className="mkt-line mkt-line--accent" style={{ width: "58%" }} />
                  </div>
                </div>
              </div>
            </div>

            {/* A document to read */}
            <div className="mkt-row">
              <div>
                <h3 className="mkt-h3 mkt-row-title">
                  A document to read, in the browser or on your desktop
                </h3>
                <p className="mkt-sub" style={{ marginTop: 12 }}>
                  Deep Research never returns an interactive panel or a
                  mode-switching widget. It returns headings, prose, tables and
                  links, so the report reads the same in a browser tab and in
                  the native Windows app, and copies cleanly into wherever your
                  work actually lives.
                </p>
                <ul className="mkt-list">
                  <li>Markdown headings, tables, links and at most one callout</li>
                  <li>Identical in the browser and in the Windows desktop app</li>
                  <li>Save it as an Artifact to keep a versioned copy</li>
                  <li>Keep it inside a Project so later questions build on it</li>
                </ul>
                <div className="mkt-cta-row">
                  <Link href="/download" className="mkt-btn mkt-btn-ghost mkt-btn-sm">
                    Get the Windows app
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
                  <div className="mkt-mock-file">market-report.md</div>
                  <div className="mkt-mock-stack">
                    <span className="mkt-line" style={{ width: "94%" }} />
                    <span className="mkt-line" style={{ width: "86%" }} />
                    <span className="mkt-line" style={{ width: "70%" }} />
                  </div>
                  <div className="mkt-chip-row">
                    <span className="mkt-chip mkt-chip--on">Web</span>
                    <span className="mkt-chip">Windows app</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Cost and access, stated plainly ───────────────────────────── */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">What it costs</span>
            <h2 className="mkt-h2">Priced higher, and worth knowing up front</h2>
            <p className="mkt-sub">
              A Deep Research run does several searches and writes a long
              document, so it is not billed like a one-line reply. Here is the
              whole story before you turn it on.
            </p>
          </div>

          <div className="mkt-grid mkt-grid--3" data-reveal style={{ marginTop: 36 }}>
            <div className="mkt-card mkt-card--feature" style={accent("var(--cyan)")}>
              <span className="mkt-card-ic">{MktIcon.wallet}</span>
              <h3 className="mkt-h3">3 credits, against 1</h3>
              <p>
                Each Deep Research turn draws 3 credits from your monthly pool.
                An ordinary chat turn draws 1, and so does a chat turn with plain
                web search on.
              </p>
            </div>
            <div className="mkt-card mkt-card--feature" style={accent("var(--purple)")}>
              <span className="mkt-card-ic">{MktIcon.shield}</span>
              <h3 className="mkt-h3">Signed in only</h3>
              <p>
                Deep Research is off for anonymous visitors. Creating a free
                account takes no card, and the Free plan comes with 200 credits
                a month to try it with.
              </p>
            </div>
            <div className="mkt-card mkt-card--feature" style={accent("var(--green)")}>
              <span className="mkt-card-ic">{MktIcon.research}</span>
              <h3 className="mkt-h3">Web search comes with it</h3>
              <p>
                Switching Deep Research on switches web search on too. You do
                not need to set both, and the report is grounded in live results
                either way.
              </p>
            </div>
          </div>

          <p className="mkt-trust" style={{ textAlign: "center" }}>
            Credits are shared across everything you make: chat, research,
            images, decks. Free is $0 for 200 credits a month, Pro is $20 for
            1,000 and Max is $167 for 8,350. Compare them on the{" "}
            <Link href="/pricing">pricing page</Link>.
          </p>
        </div>
      </section>

      {/* ── The rest of the workspace ─────────────────────────────────── */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">In the same workspace</span>
            <h2 className="mkt-h2">Research is one of four things you can make</h2>
            <p className="mkt-sub">
              Deep Research shares an account, a credit pool and a set of models
              with the rest of Poly AI Assistant, so a report can turn into a deck, or
              become the grounding for a Project, without leaving the tab.
            </p>
          </div>

          <div className="mkt-grid" data-reveal style={{ marginTop: 36 }}>
            <div className="mkt-card" style={accent("var(--green)")}>
              <span className="mkt-card-ic">{MktIcon.slides}</span>
              <h3 className="mkt-h3">Presentation</h3>
              <p>
                Describe an idea and get a complete editable deck, real slides
                with real text rather than a picture of a slide. 17 layout
                families, 110 themes, and exports to PPTX, PDF and Markdown.
              </p>
            </div>
            <div className="mkt-card" style={accent("var(--cyan)")}>
              <span className="mkt-card-ic">{MktIcon.research}</span>
              <h3 className="mkt-h3">Deep Research</h3>
              <p>
                The structured, inline-cited report this page is about. One
                toggle in the composer, 3 credits a run, available on every text
                model your plan unlocks.
              </p>
            </div>
            <div className="mkt-card" style={accent("var(--purple)")}>
              <span className="mkt-card-ic">{MktIcon.projects}</span>
              <h3 className="mkt-h3">Projects</h3>
              <p>
                Per-project files, custom instructions and durable memory. Upload
                your documents and every answer in that project is grounded in
                them, up to 100 MB per file and 50 files per project.
              </p>
            </div>
            <div className="mkt-card" style={accent("var(--rose)")}>
              <span className="mkt-card-ic">{MktIcon.layers}</span>
              <h3 className="mkt-h3">Artifacts</h3>
              <p>
                HTML, SVG, documents and code the model writes for you, rendered
                live and saved with an append-only version history plus an
                optional public share link.
              </p>
            </div>
          </div>

          <p className="mkt-trust" style={{ textAlign: "center" }}>
            All four run in the browser and in the native Windows desktop app,
            which loads polyaiassistant.com live so it is current the moment the
            product changes. Reports come back in the language you asked in,
            Arabic included, with the summary and conclusion named natively
            (<bdi lang="ar" dir="rtl">ملخص تنفيذي</bdi> and{" "}
            <bdi lang="ar" dir="rtl">الخلاصة</bdi>) and the whole document laid
            out right to left.
          </p>
        </div>
      </section>

      {/* ── FAQ ───────────────────────────────────────────────────────── */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">FAQ</span>
            <h2 className="mkt-h2">Questions, answered</h2>
            <p className="mkt-sub">
              What Deep Research does, what it costs, and what it will not
              pretend to know.
            </p>
          </div>

          {/* Each answer div gets exactly ONE element child, the <p>. The
              container is display:grid with grid-template-rows:0fr, so a bare
              text run or a second child becomes its own anonymous grid item in
              a new implicit row, and only the first row animates open. See the
              matching note on /product. margin:0 is explicit because the
              project ships no CSS reset. */}
          <div className="mkt-faq" style={{ marginTop: 32 }}>
            <details className="mkt-faq-item">
              <summary>What is Deep Research in Poly AI Assistant?</summary>
              <div>
                <p style={{ margin: 0 }}>
                  Deep Research is a toggle in the Poly AI Assistant composer, next to
                  web search. With it on, a turn stops behaving like a chat
                  reply and returns a written report instead: a title, an
                  executive summary of 3 to 6 sentences that leads with the
                  bottom line, body sections in a logical order, and a
                  conclusion. Every factual claim carries an inline citation to
                  the source it came from.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary>How is it different from turning on web search?</summary>
              <div>
                <p style={{ margin: 0 }}>
                  Web search grounds an ordinary chat answer in live results.
                  Deep Research changes the shape of the work: it runs several
                  distinct searches covering different sub-questions and
                  viewpoints before it starts writing, synthesizes across those
                  sources instead of summarizing one page, says where the
                  sources disagree, and returns a structured report rather than
                  a conversational reply. Turning Deep Research on turns web
                  search on with it.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary>How much does a Deep Research run cost?</summary>
              <div>
                <p style={{ margin: 0 }}>
                  A Deep Research turn costs 3 credits, against 1 credit for an
                  ordinary chat turn. Credits come from the same monthly pool as
                  everything else in Poly AI Assistant: 200 credits a month on the Free
                  plan at $0, 1,000 on Pro at $20 a month, and 8,350 on Max at
                  $167 a month.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary>Do I need an account?</summary>
              <div>
                <p style={{ margin: 0 }}>
                  Yes. Deep Research is switched off for anonymous visitors, so
                  you need to be signed in for the toggle to take effect. The
                  Free plan is enough to try it and takes no credit card.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary>Does the report end with a list of sources?</summary>
              <div>
                <p style={{ margin: 0 }}>
                  No, and that is deliberate. Citations are inline, placed
                  immediately after the claim they support, written as a link
                  whose visible text is the source&rsquo;s bare domain. You check
                  a fact where you are reading it rather than counting footnotes
                  at the bottom, and there is no trailing sources list to scroll
                  to.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary>Which models can I run it with?</summary>
              <div>
                <p style={{ margin: 0 }}>
                  Any of the 10 text models your plan unlocks, including Claude,
                  GPT, Gemini, Grok and Qwen. The report contract
                  is the same whichever one answers: same structure, same inline
                  citations, same tables where a comparison calls for them.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary>Can I get a report in Arabic?</summary>
              <div>
                <p style={{ margin: 0 }}>
                  Yes. Reports come back in the language you asked in, Arabic
                  included, with the sections named natively in Arabic and
                  correct right-to-left layout for the whole document.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary>Does it work in the desktop app?</summary>
              <div>
                <p style={{ margin: 0 }}>
                  Yes. Poly AI Assistant runs in the browser and as a native Windows
                  desktop app, and Deep Research behaves identically in both.
                  The desktop app loads polyaiassistant.com live, so a product change
                  reaches it without an update step.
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
            <h2 className="mkt-h2">Bring it your hardest question</h2>
            <p className="mkt-sub" style={{ marginInline: "auto" }}>
              One toggle, several searches, and a report that shows its sources
              in the sentence rather than in a footer. Try it on the Free plan,
              on the web or in the Windows app.
            </p>
            <div className="mkt-cta-row">
              <Link href="/signup" className="mkt-btn mkt-btn-primary">
                Start free
              </Link>
              <Link href="/product" className="mkt-btn mkt-btn-ghost">
                See the whole workspace
              </Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
