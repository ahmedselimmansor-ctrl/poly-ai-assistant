import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MODELS, getModel, modelsByType, planLabel, type PlanTier } from "../../../(marketing)/models/catalog";

const SITE = "https://polyaiassistant.com";

// Real monthly USD entry price per plan tier, mirroring /pricing. Tiers
// restructured from five down to three (free/pro/max, see PLAN_ORDER in
// app/lib/models.ts): "pro" is the renamed "go" tier, same $20 price.
const PLAN_PRICE: Record<PlanTier, string> = { free: "0", pro: "20", max: "167" };
// Credits included in the Free plan, kept in sync with /pricing copy.
const FREE_CREDITS = 200;

export function generateStaticParams() {
  return MODELS.map((m) => ({ slug: m.slug }));
}

// A retired slug (e.g. gemini-3-1-flash-lite) is redirected in
// next.config.mjs, NOT here. See the EN [slug]/page.tsx for why an in-page
// permanentRedirect() doesn't work for a slug outside this list.
// dynamicParams = false closes the set: any other unknown slug gets a real
// 404 instead of a 200 soft-404.
export const dynamicParams = false;

export async function generateMetadata(
  { params }: { params: Promise<{ slug: string }> },
): Promise<Metadata> {
  const { slug } = await params;
  const m = getModel(slug);
  if (!m) return { title: "النموذج غير موجود" };
  const title = `${m.name} عبر الإنترنت في Poly AI Assistant`;
  const description = `استخدم ${m.name} من ${m.maker} في Poly AI Assistant لبناء العروض التقديمية وتشغيل البحث المعمّق والعمل داخل Projects. ${m.taglineAr} ${m.plan === "free" ? "متاح مجانًا." : `متاح على خطة ${planLabel(m.plan, "ar")}.`} رصيد credits مشترك مع باقي النماذج.`;
  return {
    title,
    description,
    alternates: {
      canonical: `/ar/models/${m.slug}`,
      languages: { en: `/models/${m.slug}`, ar: `/ar/models/${m.slug}`, "x-default": `/models/${m.slug}` },
    },
    openGraph: { title, description, url: `${SITE}/ar/models/${m.slug}`, type: "article", locale: "ar_AR", alternateLocale: ["en_US"] },
  };
}

export default async function ArabicModelPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const m = getModel(slug);
  if (!m) notFound();

  const related = modelsByType(m.type).filter((x) => x.slug !== m.slug).slice(0, 3);
  const isFree = m.plan === "free";
  const typeAr = m.type === "chat" ? "نموذج نصّي" : m.type === "image" ? "نموذج صور" : "نموذج فيديو";

  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "الرئيسية", item: `${SITE}/` },
          { "@type": "ListItem", position: 2, name: "النماذج", item: `${SITE}/ar/models` },
          { "@type": "ListItem", position: 3, name: m.name, item: `${SITE}/ar/models/${m.slug}` },
        ],
      },
      {
        "@type": "SoftwareApplication",
        name: `${m.name} في Poly AI Assistant`,
        applicationCategory: "BusinessApplication",
        // ليس الويب وحده: التطبيق الأصلي على Windows يُنزَّل من /download.
        operatingSystem: "Web, Windows",
        inLanguage: "ar",
        description: `${m.taglineAr} ${m.introAr}`,
        offers: { "@type": "Offer", price: PLAN_PRICE[m.plan], priceCurrency: "USD", url: `${SITE}/pricing` },
        brand: { "@type": "Brand", name: m.maker },
      },
      {
        "@type": "FAQPage",
        inLanguage: "ar",
        mainEntity: [
          {
            "@type": "Question",
            name: `كيف أستخدم ${m.name}؟`,
            acceptedAnswer: {
              "@type": "Answer",
              text: `سجّل الدخول في Poly AI Assistant، وافتح أي محادثة أو Project أو ميزة، واختر ${m.name} من قائمة النماذج. يشغّل النموذج ما تشغّله بقية النماذج: العروض التقديمية والبحث المعمّق وProjects وArtifacts. يمكنك تبديل النماذج في أي وقت، وكلّها تسحب من رصيد الـ credits المشترك نفسه، على الويب وعلى تطبيق سطح المكتب لـ Windows.`,
            },
          },
          {
            "@type": "Question",
            name: `هل ${m.name} مجاني؟`,
            acceptedAnswer: {
              "@type": "Answer",
              text: isFree
                ? `نعم. ${m.name} ضمن خطة Poly AI Assistant المجانية بـ ${FREE_CREDITS} رصيد شهري، دون بطاقة.`
                : `${m.name} متاح على خطة ${planLabel(m.plan, "ar")} في Poly AI Assistant (بـ $${PLAN_PRICE[m.plan]}/شهريًّا). تتيح لك الخطة المجانية ($${PLAN_PRICE.free}) تجربة النماذج الأساسية أولًا، ثم الترقية عندما تحتاج إلى ${m.name}.`,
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
          <p style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: 0 }}>
            <span className="mkt-eyebrow">{typeAr}</span>
            <span className="mkt-eyebrow">{m.maker}</span>
            <span className="mkt-eyebrow" style={{ color: "var(--green)" }}>{planLabel(m.plan, "ar")}</span>
          </p>
          <h1 className="mkt-h1" style={{ maxWidth: "20ch" }}>{m.name}</h1>
          <p className="mkt-lede">{m.taglineAr}</p>
          <p className="mkt-sub" style={{ marginTop: 14 }}>{m.introAr}</p>
          <div className="mkt-cta-row">
            <Link href="/signup" className="mkt-btn mkt-btn-primary">{isFree ? "استخدمه مجانًا" : "ابدأ مجانًا"}</Link>
            <Link href="/ar/models" className="mkt-btn mkt-btn-ghost">كل النماذج</Link>
          </div>
        </div>
      </section>

      {/* Best for + highlights */}
      <section className="mkt-section" style={{ paddingTop: 0 }}>
        <div className="mkt-wrap">
          <div className="mkt-row">
            <div>
              <h2 className="mkt-h3" style={{ fontSize: 24 }}>أفضل استخدام لـ {m.name}</h2>
              <ul className="mkt-list">
                {m.bestForAr.map((b, i) => <li key={i}>{b}</li>)}
              </ul>
            </div>
            {/* لا تُعِد padding إلى هنا: النمط المضمّن يتغلّب على الورقة، فكان
                padding:28 يُبطل @media (max-width:430px){.mkt-row-media{padding:18px}}
                ويسرق 20px من عرض المحتوى على الهاتف فتتكسّر قائمة النقاط العربية.
                يبقى الباقي مضمّنًا لأنه خاصّ بهذه اللوحة ولا مقابل له في الورقة. */}
            <div className="mkt-row-media" style={{ flexDirection: "column", gap: 12, alignItems: "flex-start", minHeight: 0 }}>
              <h3 className="mkt-h3" style={{ margin: 0 }}>أبرز المميزات</h3>
              <ul className="mkt-list" style={{ margin: 0 }}>
                {m.highlightsAr.map((h, i) => <li key={i}>{h}</li>)}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* How to use */}
      <section className="mkt-section" style={{ paddingTop: 0 }}>
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-eyebrow">في Poly AI Assistant</span>
            <h2 className="mkt-h2">استخدم {m.name} دون التنقّل بين الأدوات</h2>
            <p className="mkt-sub">
              يوجد {m.name} في مساحة العمل نفسها مع باقي النماذج، ويشغّل الإمكانات نفسها: العروض
              التقديمية القابلة للتحرير، والبحث المعمّق، و<bdi>Projects</bdi>، و<bdi>Artifacts</bdi>. اختره من قائمة
              النماذج وبدّل لحظة ما يصبح نموذج آخر أنسب. كل ذلك يعمل على رصيد{" "}
              <bdi>credits</bdi> مشترك واحد، فلا شيء إضافيًّا تديره.
            </p>
          </div>
          <div className="mkt-grid mkt-grid--3" style={{ marginTop: 28 }}>
            <div className="mkt-card">
              <h3 className="mkt-h3">رصيد مشترك واحد</h3>
              <p>دون اشتراك منفصل. يسحب {m.name} من الرصيد الشهري نفسه الخاص بالمحادثة والعروض والبحث المعمّق والصور.</p>
            </div>
            <div className="mkt-card">
              <h3 className="mkt-h3">بدّل في أي وقت</h3>
              <p>قارن {m.name} مع نماذج أخرى على المهمّة نفسها واحتفظ بالنتيجة التي أعجبتك.</p>
            </div>
            <div className="mkt-card">
              <h3 className="mkt-h3">الويب وسطح المكتب</h3>
              <p>
                المنتج نفسه في المتصفّح وفي تطبيق أصلي لـ <bdi>Windows</bdi>، بالحساب والمحادثات نفسها.{" "}
                <Link href="/download" hrefLang="en" style={{ color: "var(--cyan)" }}>نزّل التطبيق</Link>.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Related */}
      {related.length > 0 && (
        <section className="mkt-section" style={{ paddingTop: 0 }}>
          <div className="mkt-wrap">
            <h2 className="mkt-h3" style={{ fontSize: 22, marginBottom: 16 }}>{typeAr === "نموذج نصّي" ? "نماذج نصوص" : typeAr === "نموذج صور" ? "نماذج صور" : "نماذج فيديو"} أخرى في Poly AI Assistant</h2>
            <div className="mkt-grid">
              {related.map((r) => (
                <Link key={r.slug} href={`/ar/models/${r.slug}`} className="mkt-card mkt-card--link" style={{ textDecoration: "none", minWidth: 0 }}>
                  <span style={{ minWidth: 0 }}>
                    <h3 className="mkt-h3">{r.name}</h3>
                    <p style={{ margin: 0 }}>{r.taglineAr}</p>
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
            <h2 className="mkt-h2">{isFree ? `ابدأ بـ ${m.name} مجانًا` : `احصل على ${m.name} في Poly AI Assistant`}</h2>
            <p className="mkt-sub" style={{ marginInline: "auto" }}>
              {isFree
                ? `${m.name} متاح مجانًا. أنشئ حسابك في ثوانٍ، دون بطاقة.`
                : `ابدأ مجانًا بالنماذج الأساسية، ثم ترقَّ إلى ${planLabel(m.plan, "ar")} للحصول على ${m.name}. مساحة عمل واحدة، ورصيد مشترك واحد.`}
            </p>
            <div className="mkt-cta-row">
              <Link href="/signup" className="mkt-btn mkt-btn-primary">ابدأ مجانًا</Link>
              <Link href="/ar/pricing" className="mkt-btn mkt-btn-ghost">عرض الأسعار</Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
