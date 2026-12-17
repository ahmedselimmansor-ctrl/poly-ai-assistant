import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { USE_CASES, getUseCase } from "../catalog";

const SITE = "https://polyaiassistant.com";

/* DES-15: per-vertical identity so the templated use-case pages don't all look
   the same. Each slug gets an accent hue, a distinct hero chip row that reflects
   what THAT audience reaches for, and a glyph for the checklist card anchors.
   Unknown slugs fall back to the brand-cyan chat-model row. */
type UseCaseGlyph = "spark" | "camera" | "cart" | "book" | "search" | "pen" | "code";
type UseCaseTheme = { accent: string; heroChips: string[]; jobGlyph: UseCaseGlyph; featureGlyph: UseCaseGlyph };
const FALLBACK_THEME: UseCaseTheme = {
  accent: "var(--cyan)",
  heroChips: ["Claude Opus 5", "GPT 5.6 Luna", "Qwen 3.8 Max"],
  jobGlyph: "spark",
  featureGlyph: "spark",
};
const USE_CASE_THEME: Record<string, UseCaseTheme> = {
  marketing: { accent: "var(--purple)", heroChips: ["Campaign brief", "On-brand image", "Slides"], jobGlyph: "spark", featureGlyph: "camera" },
  "social-media": { accent: "var(--rose)", heroChips: ["Caption + hashtags", "Vertical image", "EN / AR"], jobGlyph: "spark", featureGlyph: "camera" },
  education: { accent: "var(--green)", heroChips: ["Lesson plan", "Worksheet", "EN / AR"], jobGlyph: "book", featureGlyph: "book" },
  students: { accent: "var(--cyan)", heroChips: ["Cite mode", "Web search", "Deep reasoning"], jobGlyph: "search", featureGlyph: "search" },
  writers: { accent: "var(--purple)", heroChips: ["Draft", "Rewrite", "Your voice"], jobGlyph: "pen", featureGlyph: "pen" },
  developers: { accent: "var(--green)", heroChips: ["Claude Opus 5", "Qwen 3.7 Plus", "Deep research"], jobGlyph: "code", featureGlyph: "code" },
};

function useCaseTheme(slug: string): UseCaseTheme {
  return USE_CASE_THEME[slug] ?? FALLBACK_THEME;
}

/* Decorative line glyph for the checklist card anchors (aria-hidden in context).
   Inherits currentColor so the .mkt-card-ic accent tint carries through. */
function UseCaseIcon({ glyph }: { glyph: UseCaseGlyph }) {
  const c = { width: 22, height: 22, fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  switch (glyph) {
    case "spark":
      return <svg viewBox="0 0 24 24" {...c}><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18" /><circle cx="12" cy="12" r="2.5" /></svg>;
    case "camera":
      return <svg viewBox="0 0 24 24" {...c}><path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" /><circle cx="12" cy="13" r="3.5" /></svg>;
    case "cart":
      return <svg viewBox="0 0 24 24" {...c}><path d="M3 4h2l2.2 11.5a1 1 0 0 0 1 .8h8.6a1 1 0 0 0 1-.78L20 8H6" /><circle cx="9" cy="20" r="1.3" /><circle cx="17" cy="20" r="1.3" /></svg>;
    case "book":
      return <svg viewBox="0 0 24 24" {...c}><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5V5.5Z" /><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20" /></svg>;
    case "search":
      return <svg viewBox="0 0 24 24" {...c}><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4-4" /></svg>;
    case "pen":
      return <svg viewBox="0 0 24 24" {...c}><path d="M4 20h4L19 9a2 2 0 0 0-3-3L5 17v3Z" /><path d="m14 7 3 3" /></svg>;
    case "code":
      return <svg viewBox="0 0 24 24" {...c}><path d="m8 8-4 4 4 4M16 8l4 4-4 4M13 6l-2 12" /></svg>;
  }
}

export const dynamicParams = false;

export function generateStaticParams() {
  return USE_CASES.map((u) => ({ slug: u.slug }));
}

export async function generateMetadata(
  { params }: { params: Promise<{ slug: string }> },
): Promise<Metadata> {
  const { slug } = await params;
  const u = getUseCase(slug);
  if (!u) return { title: "Use case not found" };
  // Bare page name; root template appends "· Poly AI Assistant".
  const title = `AI for ${u.nameEn}`;
  // Short, SERP-safe description (<=160 chars). introEn is a full paragraph
  // used for on-page body copy, so derive a concise meta description here.
  const description = `${u.taglineEn} AI for ${u.nameEn.toLowerCase()} in one workspace: editable decks, cited Deep Research, Projects and Artifacts.`.slice(0, 158);
  return {
    title,
    description,
    alternates: {
      canonical: `/use-cases/${u.slug}`,
      languages: {
        en: `/use-cases/${u.slug}`,
        ar: `/ar/use-cases/${u.slug}`,
        "x-default": `/use-cases/${u.slug}`,
      },
    },
    openGraph: { title, description, url: `${SITE}/use-cases/${u.slug}`, type: "website" },
    twitter: { title, description },
  };
}

export default async function UseCasePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const u = getUseCase(slug);
  if (!u) notFound();

  const related = USE_CASES.filter((x) => x.slug !== u.slug).slice(0, 3);
  // Up to four capability pills for the faux-workspace mockup, drawn from this
  // use case's own feature list so the panel stays specific to the page.
  const mockChips = u.featuresEn.slice(0, 4);
  // DES-15: per-vertical accent + hero chip row so pages read distinctly.
  const theme = useCaseTheme(u.slug);

  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: `${SITE}/` },
          { "@type": "ListItem", position: 2, name: "Use cases", item: `${SITE}/use-cases` },
          { "@type": "ListItem", position: 3, name: u.nameEn, item: `${SITE}/use-cases/${u.slug}` },
        ],
      },
      {
        "@type": "FAQPage",
        mainEntity: [
          {
            "@type": "Question",
            name: `Can Poly AI Assistant help with ${u.nameEn}?`,
            acceptedAnswer: {
              "@type": "Answer",
              text: `Yes. ${u.introEn} Presentation, Deep Research, Projects and Artifacts all run in one workspace on a single shared credit pool, in the browser or in the Windows desktop app.`,
            },
          },
          {
            "@type": "Question",
            name: "Which AI models can I use?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "Chat across 10 leading text models: Qwen 3.7 Flash, Gemini Pro 3.1, Opus 5 and Sonnet 5, Grok 4.5, GPT 5.6 Sol, GPT 5.6 Terra and GPT 5.6 Luna, Qwen 3.7 Plus and Qwen 3.8 Max. You also get image generation and presentations, all from one shared monthly credit pool.",
            },
          },
          {
            "@type": "Question",
            name: "Does it work in Arabic and English?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "Yes. Poly AI Assistant works in both English and Arabic, with full right-to-left support, so you can read, write and switch languages without leaving the workspace.",
            },
          },
        ],
      },
    ],
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }} />

      {/* Hero */}
      <section className="mkt-section mkt-hero">
        <div className="mkt-wrap">
          <div className="mkt-row">
            <div>
              <span className="mkt-eyebrow">Use case</span>
              <h1 className="mkt-h1" style={{ marginTop: 16 }}>AI for {u.nameEn}</h1>
              <p className="mkt-lede">{u.taglineEn}</p>
              <p className="mkt-sub" style={{ marginTop: 14 }}>{u.introEn}</p>
              <div className="mkt-cta-row">
                <Link href="/signup" className="mkt-btn mkt-btn-primary">Start free</Link>
                <Link href="/use-cases" className="mkt-btn mkt-btn-ghost">All use cases</Link>
              </div>
            </div>

            {/* Faux-workspace mockup: chat with model chips, a cited answer, a
                draft line and capability pills drawn from this use case. */}
            <div className="mkt-row-media">
              <div className="mkt-mock" aria-hidden="true">
                <div className="mkt-mock-bar">
                  <span className="mkt-dot" />
                  <span className="mkt-dot" />
                  <span className="mkt-dot" />
                </div>
                <div className="mkt-chip-row">
                  {theme.heroChips.map((c, i) => (
                    <span key={i} className={i === 0 ? "mkt-chip mkt-chip--on" : "mkt-chip"}>{c}</span>
                  ))}
                </div>
                <div className="mkt-mock-row">
                  <span className="mkt-bubble mkt-bubble--me">{u.jobsEn[0]}</span>
                </div>
                <div className="mkt-mock-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 7 }}>
                  <span className="mkt-bubble" style={{ maxWidth: "100%" }}>
                    <span className="mkt-line" style={{ width: "92%", display: "block" }} />
                    <span className="mkt-line" style={{ width: "76%", display: "block", marginTop: 7 }} />
                    <span className="mkt-line mkt-line--accent" style={{ width: "44%", display: "block", marginTop: 7 }} />
                  </span>
                </div>
                <div className="mkt-chip-row" style={{ marginTop: 2 }}>
                  {mockChips.map((c, i) => (
                    <span key={i} className="mkt-chip">{c}</span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* What you can do + Built for this */}
      <section className="mkt-section" style={{ paddingTop: 0 }}>
        <div className="mkt-wrap">
          <div className="mkt-grid">
            <div className="mkt-card mkt-card--feature" style={{ ["--card-accent" as string]: theme.accent }}>
              <span className="mkt-card-ic"><UseCaseIcon glyph={theme.jobGlyph} /></span>
              <span className="mkt-kicker">What you can do</span>
              <ul className="mkt-list" style={{ marginTop: 14 }}>
                {u.jobsEn.map((j, i) => <li key={i}>{j}</li>)}
              </ul>
            </div>
            <div className="mkt-card mkt-card--feature" style={{ ["--card-accent" as string]: theme.accent }}>
              <span className="mkt-card-ic"><UseCaseIcon glyph={theme.featureGlyph} /></span>
              <span className="mkt-kicker">Built for this</span>
              <ul className="mkt-list" style={{ marginTop: 14 }}>
                {u.featuresEn.map((f, i) => <li key={i}>{f}</li>)}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Proof stats */}
      <section className="mkt-section" style={{ paddingTop: 0 }}>
        <div className="mkt-wrap">
          <div className="mkt-stats">
            <div className="mkt-stat">
              <div className="mkt-stat-n">13</div>
              <div className="mkt-stat-l">Text models, switch freely mid-chat</div>
            </div>
            <div className="mkt-stat">
              <div className="mkt-stat-n">1</div>
              <div className="mkt-stat-l">Shared monthly credit pool</div>
            </div>
            <div className="mkt-stat">
              <div className="mkt-stat-n">EN / AR</div>
              <div className="mkt-stat-l">English and Arabic, full right-to-left</div>
            </div>
            <div className="mkt-stat">
              <div className="mkt-stat-n">2</div>
              <div className="mkt-stat-l">Ways to run it: web and Windows</div>
            </div>
          </div>
        </div>
      </section>

      {/* How it works in Poly AI Assistant */}
      <section className="mkt-section" style={{ paddingTop: 0 }}>
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">In Poly AI Assistant</span>
            <h2 className="mkt-h2">Built for {u.nameEn.toLowerCase()}, in one workspace</h2>
            <p className="mkt-sub">
              Presentation, Deep Research, Projects and Artifacts sit side by side. Pick the model
              that fits the task, run it in the browser or in the{" "}
              <Link href="/download">Windows desktop app</Link>, and let it all draw on one shared
              credit pool with nothing extra to manage.
            </p>
          </div>
          <div className="mkt-grid mkt-grid--3" style={{ marginTop: 32 }}>
            <div className="mkt-card">
              <h3 className="mkt-h3">Presentation</h3>
              <p>Describe an idea and get a complete editable deck back: real slides with real text, from 17 layout families and 110 themes, exported to PPTX, PDF or Markdown.</p>
            </div>
            {/* The link is a SIBLING of the paragraph, never inside it: .mkt-card p
                is -webkit-line-clamp:3 + overflow:hidden above 480px, so an anchor
                inside this copy would sit outside the clipped box, invisible and
                untappable. */}
            <div className="mkt-card">
              <h3 className="mkt-h3">Deep Research</h3>
              <p>One composer toggle returns a structured report instead of a reply: executive summary, ordered sections, comparison tables, and a source link after every claim.</p>
              <Link
                href="/deep-research"
                style={{ marginBlockStart: 8, alignSelf: "flex-start", color: "var(--cyan)", fontSize: 14.5, fontWeight: 600 }}
              >
                How Deep Research works
              </Link>
            </div>
            <div className="mkt-card">
              <h3 className="mkt-h3">Projects</h3>
              <p>Give each project its own instructions, uploaded files and durable memory. Answers stay grounded in your documents and cite them, so {u.nameEn.toLowerCase()} stay on track.</p>
            </div>
            <div className="mkt-card">
              <h3 className="mkt-h3">Artifacts</h3>
              <p>Pages, diagrams, documents and code the model writes render live, keep an append-only version history, and take an optional public share link.</p>
            </div>
          </div>
        </div>
      </section>

      {/* Related */}
      {related.length > 0 && (
        <section className="mkt-section" style={{ paddingTop: 0 }}>
          <div className="mkt-wrap">
            <h2 className="mkt-h3" style={{ fontSize: 22, marginBottom: 18 }}>More use cases in Poly AI Assistant</h2>
            <div className="mkt-grid mkt-grid--3">
              {related.map((r) => (
                <Link key={r.slug} href={`/use-cases/${r.slug}`} className="mkt-card" style={{ textDecoration: "none" }}>
                  <span className="mkt-kicker">Use case</span>
                  <h3 className="mkt-h3" style={{ marginTop: 12 }}>{r.nameEn}</h3>
                  <p style={{ marginBottom: 0 }}>{r.taglineEn}</p>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* CTA */}
      <section className="mkt-section" style={{ paddingTop: 0 }}>
        <div className="mkt-wrap">
          <div className="mkt-cta-band">
            <h2 className="mkt-h2">Start with Poly AI Assistant free</h2>
            <p className="mkt-sub" style={{ marginInline: "auto" }}>
              Create your account in seconds, no credit card required. One workspace, one shared
              credit pool, in the browser or in the Windows desktop app.
            </p>
            <div className="mkt-cta-row">
              <Link href="/signup" className="mkt-btn mkt-btn-primary">Start free</Link>
              <Link href="/pricing" className="mkt-btn mkt-btn-ghost">See pricing</Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
