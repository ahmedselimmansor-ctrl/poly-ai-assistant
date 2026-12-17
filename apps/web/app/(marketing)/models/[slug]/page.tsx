import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MODELS, getModel, modelsByType, planLabel, TYPE_LABEL, type ModelType, type PlanTier } from "../catalog";

const SITE = "https://polyaiassistant.com";

// Real monthly USD entry price per plan tier, mirroring /pricing. Tiers
// restructured from five down to three (free/pro/max, see PLAN_ORDER in
// app/lib/models.ts): "pro" is the renamed "go" tier, same $20 price.
const PLAN_PRICE: Record<PlanTier, string> = { free: "0", pro: "20", max: "167" };
// Credits included in the Free plan, kept in sync with /pricing copy.
const FREE_CREDITS = 200;
// Total text models available in one place, derived from the catalog so the SEO
// copy (FAQ + "Switch across N models") can never drift out of sync with the
// actual chat lineup.
const TEXT_MODEL_COUNT = modelsByType("chat").length;

export function generateStaticParams() {
  return MODELS.map((m) => ({ slug: m.slug }));
}

// A retired slug (e.g. gemini-3-1-flash-lite) is redirected in
// next.config.mjs, NOT here: an in-page permanentRedirect() for a slug
// outside this list silently produced a 200 soft-404 instead of a real
// redirect (verified live), the same reason /spaces -> /projects also lives
// in next.config.mjs rather than in a page component. dynamicParams = false
// closes the set: any OTHER unknown slug gets a real 404 instead of that
// same soft-404 behavior.
export const dynamicParams = false;

export async function generateMetadata(
  { params }: { params: Promise<{ slug: string }> },
): Promise<Metadata> {
  const { slug } = await params;
  const m = getModel(slug);
  if (!m) return { title: "Model not found" };
  const isFirstParty = m.maker === "Poly AI Assistant";
  const title = isFirstParty
    ? `${m.name}: ${TYPE_LABEL[m.type].en}`
    : `${m.name}: ${TYPE_LABEL[m.type].en} by ${m.maker}`;
  const description = `${m.name}${isFirstParty ? "" : ` by ${m.maker}`} in Poly AI Assistant, the all-in-one AI assistant. ${m.taglineEn} ${m.plan === "free" ? "Included free." : `Available on ${planLabel(m.plan)}.`}`;
  return {
    title,
    description,
    alternates: {
      canonical: `/models/${m.slug}`,
      languages: { en: `/models/${m.slug}`, ar: `/ar/models/${m.slug}`, "x-default": `/models/${m.slug}` },
    },
    openGraph: { title, description, url: `${SITE}/models/${m.slug}`, type: "article", siteName: "Poly AI Assistant", locale: "en_US", alternateLocale: ["ar_AR"] },
    // Re-declare card + brand handles: a page-level twitter object replaces the
    // root layout's block wholesale (it is NOT deep-merged), so without these
    // every model page would lose the large-image card type and @aiworkspace
    // attribution.
    twitter: { card: "summary_large_image", site: "@polyaiassistant", creator: "@polyaiassistant", title, description },
  };
}

// A tasteful, type-specific CSS mockup that fills the .mkt-row-media panel so it
// never reads as an empty placeholder. Pure presentation, aria-hidden.
function ModelMock({ type, name, maker, highlight }: { type: ModelType; name: string; maker: string; highlight?: string }) {
  // A short, model-specific chip derived from the model's top highlight, so each
  // detail page surfaces something unique instead of the generic pair (ELT-18).
  const highlightChip = highlight?.split(" ").slice(0, 2).join(" ");
  if (type === "image") {
    return (
      <div className="mkt-mock" aria-hidden style={{ width: "100%", maxWidth: 360 }}>
        <div className="mkt-mock-bar">
          <span className="mkt-dot" /><span className="mkt-dot" /><span className="mkt-dot" />
          <span className="mkt-chip mkt-chip--on" style={{ marginInlineStart: "auto" }}>{name}</span>
        </div>
        <div className="mkt-mock-row" style={{ marginBottom: 6 }}>
          <span className="mkt-line" style={{ width: "70%" }} />
        </div>
        <div className="mkt-thumb-grid">
          <span className="mkt-thumb" /><span className="mkt-thumb" />
          <span className="mkt-thumb" /><span className="mkt-thumb" />
        </div>
      </div>
    );
  }

  // chat / text models: faux conversation + the model picker chips
  return (
    <div className="mkt-mock" aria-hidden style={{ width: "100%", maxWidth: 360 }}>
      <div className="mkt-mock-bar">
        <span className="mkt-dot" /><span className="mkt-dot" /><span className="mkt-dot" />
      </div>
      <div className="mkt-bubble mkt-bubble--me">
        <span className="mkt-line" style={{ width: "80%", background: "color-mix(in srgb, var(--on-accent) 45%, transparent)" }} />
      </div>
      <div className="mkt-bubble">
        <span className="mkt-line" style={{ width: "92%", marginBottom: 6 }} />
        <span className="mkt-line" style={{ width: "74%" }} />
      </div>
      <div className="mkt-chip-row" style={{ marginTop: 4 }}>
        <span className="mkt-chip mkt-chip--on">{name}</span>
        <span className="mkt-chip">{maker}</span>
        {highlightChip
          ? <span className="mkt-chip">{highlightChip}</span>
          : <span className="mkt-chip">Web search</span>}
        <span className="mkt-chip">Cited</span>
      </div>
    </div>
  );
}

export default async function ModelPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const m = getModel(slug);
  if (!m) notFound();

  const related = modelsByType(m.type).filter((x) => x.slug !== m.slug).slice(0, 3);
  const isFree = m.plan === "free";

  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: `${SITE}/` },
          { "@type": "ListItem", position: 2, name: "Models", item: `${SITE}/models` },
          { "@type": "ListItem", position: 3, name: m.name, item: `${SITE}/models/${m.slug}` },
        ],
      },
      {
        "@type": "SoftwareApplication",
        "@id": `${SITE}/models/${m.slug}#software`,
        url: `${SITE}/models/${m.slug}`,
        name: `${m.name} in Poly AI Assistant`,
        applicationCategory: "BusinessApplication",
        operatingSystem: "Web, Windows",
        inLanguage: "en",
        description: `${m.taglineEn} ${m.introEn}`,
        featureList: m.highlightsEn,
        offers: {
          "@type": "Offer",
          price: PLAN_PRICE[m.plan],
          priceCurrency: "USD",
          url: `${SITE}/pricing`,
        },
        brand: { "@type": "Brand", name: m.maker },
      },
      {
        "@type": "FAQPage",
        inLanguage: "en",
        mainEntity: [
          {
            "@type": "Question",
            name: `How do I use ${m.name}?`,
            acceptedAnswer: {
              "@type": "Answer",
              text: m.type === "chat"
                ? `Sign in to Poly AI Assistant, open a chat or Project, and select ${m.name} from the model picker. You can switch freely between ${TEXT_MODEL_COUNT} text models mid-chat, and they all draw from the same shared credit pool.`
                : `Sign in to Poly AI Assistant, open the ${TYPE_LABEL[m.type].en.toLowerCase()} feature, and describe what you want. ${m.name} generates it in your workspace and saves to your Gallery, all from the same shared credit pool.`,
            },
          },
          {
            "@type": "Question",
            name: `Is ${m.name} free?`,
            acceptedAnswer: {
              "@type": "Answer",
              text: isFree
                ? `Yes. ${m.name} is included in the Poly AI Assistant Free plan with ${FREE_CREDITS} monthly credits, no credit card required.`
                : `${m.name} is available on the Poly AI Assistant ${planLabel(m.plan)} plan ($${PLAN_PRICE[m.plan]}/mo). Start free with ${FREE_CREDITS} monthly credits on the core models, then upgrade when you need ${m.name}.`,
            },
          },
        ],
      },
    ],
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }} />

      {/* Hero: model identity + the live mockup, side by side. */}
      <section className="mkt-section mkt-hero">
        <div className="mkt-wrap">
          <nav aria-label="Breadcrumb" className="mkt-sub" style={{ marginBottom: 12 }}>
            <Link href="/">Home</Link>
            {" / "}
            <Link href="/models">Models</Link>
            {" / "}
            <span aria-current="page">{m.name}</span>
          </nav>
          <div className="mkt-row">
            <div>
              <p style={{ display: "flex", gap: "clamp(4px, 2vw, 8px)", flexWrap: "wrap", margin: 0 }}>
                <span className="mkt-eyebrow">{TYPE_LABEL[m.type].en}</span>
                <span className="mkt-eyebrow">{m.maker}</span>
                <span className="mkt-eyebrow" style={{ color: "var(--green)" }}>{planLabel(m.plan)}</span>
              </p>
              <h1 className="mkt-h1" style={{ maxWidth: "20ch" }}>{m.name}</h1>
              <p className="mkt-lede">{m.taglineEn}</p>
              {/* Capability pills, mirrored from the in-app model picker
                  (catalog pills ← app/lib/models.ts). */}
              {m.pills.en.length > 0 && (
                <p style={{ display: "flex", gap: "clamp(4px, 2vw, 8px)", flexWrap: "wrap", margin: "0 0 4px" }}>
                  {m.pills.en.map((pill) => (
                    <span key={pill} className="mkt-chip mkt-chip--on">{pill}</span>
                  ))}
                </p>
              )}
              {/* Spec strip: plan · type · maker · cost, the at-a-glance facts. */}
              <dl className="mkt-spec-strip">
                <div><dt>Plan</dt><dd>{planLabel(m.plan)}</dd></div>
                <div><dt>Type</dt><dd>{TYPE_LABEL[m.type].en}</dd></div>
                <div><dt>Maker</dt><dd>{m.maker}</dd></div>
                <div><dt>Cost</dt><dd>{isFree ? "Free" : `From $${PLAN_PRICE[m.plan]}/mo`}</dd></div>
              </dl>
              <div className="mkt-cta-row">
                <Link href="/signup" className="mkt-btn mkt-btn-primary">{isFree ? "Use it free" : "Start free"}</Link>
                <Link href="/models" className="mkt-btn mkt-btn-ghost">All models</Link>
              </div>
            </div>
            <div className="mkt-row-media">
              <ModelMock type={m.type} name={m.name} maker={m.maker} highlight={m.highlightsEn[0]} />
            </div>
          </div>
        </div>
      </section>

      {/* Best for */}
      <section className="mkt-section" style={{ paddingTop: 0 }}>
        <div className="mkt-wrap">
          <span className="mkt-kicker">Best for</span>
          <h2 className="mkt-h3" style={{ fontSize: 24, marginTop: 12 }}>What {m.name} is best for</h2>
          <p className="mkt-sub" style={{ marginTop: 14 }}>{m.introEn}</p>
          <ul className="mkt-list">
            {m.bestForEn.map((b, i) => <li key={i}>{b}</li>)}
          </ul>
        </div>
      </section>

      {/* Highlights */}
      <section className="mkt-section" style={{ paddingTop: 0 }}>
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">Highlights</span>
            <h2 className="mkt-h2">Why people pick {m.name}</h2>
          </div>
          <div className="mkt-grid mkt-grid--3" style={{ marginTop: 28 }}>
            {m.highlightsEn.map((h, i) => (
              <div className="mkt-card" key={i}>
                <p style={{ margin: 0 }}>{h}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How to use in Poly AI Assistant */}
      <section className="mkt-section" style={{ paddingTop: 0 }}>
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">In Poly AI Assistant</span>
            <h2 className="mkt-h2">Use {m.name} without juggling tools</h2>
            <p className="mkt-sub">
              {m.name} lives in the same workspace as Presentation, Deep Research, Projects and
              Artifacts. Pick it from the model picker in any chat, Project or feature, and switch the
              moment another model fits better. Everything runs on one shared credit pool, in the
              browser or in the <Link href="/download">Windows desktop app</Link>, so there is nothing
              extra to manage.
            </p>
          </div>
          <div className="mkt-grid mkt-grid--3" style={{ marginTop: 28 }}>
            <div className="mkt-card">
              <h3 className="mkt-h3">One shared credit pool</h3>
              <p>No separate subscription. {m.name} draws from the same monthly credits as chat, images, presentations and the studios.</p>
            </div>
            <div className="mkt-card">
              <h3 className="mkt-h3">{m.type === "chat" ? `Switch across ${TEXT_MODEL_COUNT} models` : "Switch any time"}</h3>
              <p>
                {m.type === "chat"
                  ? `Compare ${m.name} against the other text models on the same task (mid-chat, with web search, deep research and cited answers) and keep the result you like best.`
                  : `Compare ${m.name} against other models on the same task and keep the result you like best.`}
              </p>
            </div>
            <div className="mkt-card">
              <h3 className="mkt-h3">Grounded in your Projects</h3>
              <p>Use {m.name} inside a Project with its own custom instructions, uploaded files and persistent memory, so answers cite your own documents.</p>
            </div>
            {/* The link is a SIBLING of the paragraph, never inside it: .mkt-card p
                is -webkit-line-clamp:3 + overflow:hidden above 480px, so an anchor
                inside this copy would land outside the clipped box and be both
                invisible and untappable. */}
            <div className="mkt-card">
              <h3 className="mkt-h3">Finish the work, not just the chat</h3>
              <p>Turn the thread into an editable deck, a cited research report, or an Artifact that renders live and keeps every version.</p>
              <Link
                href="/deep-research"
                style={{ marginBlockStart: 8, alignSelf: "flex-start", color: "var(--cyan)", fontSize: 14.5, fontWeight: 600 }}
              >
                How Deep Research works
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Related models */}
      {related.length > 0 && (
        <section className="mkt-section" style={{ paddingTop: 0 }}>
          <div className="mkt-wrap">
            <h2 className="mkt-h3" style={{ fontSize: 22, marginBottom: 16 }}>Other {TYPE_LABEL[m.type].en.toLowerCase()}s in Poly AI Assistant</h2>
            <div className="mkt-grid">
              {related.map((r) => (
                <Link key={r.slug} href={`/models/${r.slug}`} className="mkt-card mkt-card--link" style={{ textDecoration: "none", minWidth: 0 }}>
                  <span style={{ minWidth: 0 }}>
                    <h3 className="mkt-h3">{r.name}</h3>
                    <p style={{ margin: 0 }}>{r.taglineEn}</p>
                    <span className="mkt-eyebrow" style={{ marginTop: 8, padding: "3px 9px", fontSize: 11 }}>{r.maker}</span>
                  </span>
                  <svg className="mkt-card-arrow" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M5 12h14" />
                    <path d="m12 5 7 7-7 7" />
                  </svg>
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
            <h2 className="mkt-h2">{isFree ? `Start with ${m.name} free` : `Get ${m.name} in Poly AI Assistant`}</h2>
            <p className="mkt-sub" style={{ marginInline: "auto" }}>
              {isFree
                ? `${m.name} is included free. Create your account in seconds, no credit card required.`
                : `Start free with the core models, then upgrade to ${planLabel(m.plan)} for ${m.name}. One workspace, one shared credit pool.`}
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
