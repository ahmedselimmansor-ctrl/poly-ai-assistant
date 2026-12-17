import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { USE_CASES, getUseCase } from "../../../(marketing)/use-cases/catalog";

const SITE = "https://polyaiassistant.com";

/* DES-15 (المرآة العربية): هوية بصرية لكل شريحة، منسوخة من القالب الإنجليزي في
   (marketing)/use-cases/[slug]/page.tsx كي تقرأ الصفحات العربية بغنى الصفحات
   الإنجليزية نفسه. الرقائق معرَّبة؛ الألوان والرموز متطابقة مع النسخة الإنجليزية. */
type UseCaseGlyph = "spark" | "camera" | "cart" | "book" | "search" | "pen" | "code";
type UseCaseTheme = { accent: string; heroChipsAr: string[]; jobGlyph: UseCaseGlyph; featureGlyph: UseCaseGlyph };
const FALLBACK_THEME: UseCaseTheme = {
  accent: "var(--cyan)",
  heroChipsAr: ["Claude Opus 5", "GPT 5.6 Luna", "Qwen 3.8 Max"],
  jobGlyph: "spark",
  featureGlyph: "spark",
};
const USE_CASE_THEME: Record<string, UseCaseTheme> = {
  marketing: { accent: "var(--purple)", heroChipsAr: ["موجز حملة", "صورة بهويتك", "شرائح"], jobGlyph: "spark", featureGlyph: "camera" },
  "social-media": { accent: "var(--rose)", heroChipsAr: ["تعليق ووسوم", "مقطع عمودي", "عربي / EN"], jobGlyph: "spark", featureGlyph: "camera" },
  education: { accent: "var(--green)", heroChipsAr: ["خطة درس", "ورقة عمل", "عربي / EN"], jobGlyph: "book", featureGlyph: "book" },
  students: { accent: "var(--cyan)", heroChipsAr: ["وضع الاستشهاد", "بحث الويب", "استدلال عميق"], jobGlyph: "search", featureGlyph: "search" },
  writers: { accent: "var(--purple)", heroChipsAr: ["مسودّة", "إعادة صياغة", "بصوتك أنت"], jobGlyph: "pen", featureGlyph: "pen" },
  developers: { accent: "var(--green)", heroChipsAr: ["Claude Opus 5", "Qwen 3.7 Plus", "بحث معمّق"], jobGlyph: "code", featureGlyph: "code" },
};

function useCaseTheme(slug: string): UseCaseTheme {
  return USE_CASE_THEME[slug] ?? FALLBACK_THEME;
}

/* رمز خطّي زخرفي لبطاقتي قوائم المهام (aria-hidden في السياق).
   يرث currentColor فيمتد إليه تلوين .mkt-card-ic عبر --card-accent. */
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
  if (!u) return { title: "حالة الاستخدام غير موجودة" };
  const title = `Poly AI Assistant ${u.nameArFor}`;
  const description = `${u.taglineAr} ${u.introAr}`;
  return {
    title,
    description,
    alternates: {
      canonical: `/ar/use-cases/${u.slug}`,
      languages: { en: `/use-cases/${u.slug}`, ar: `/ar/use-cases/${u.slug}`, "x-default": `/use-cases/${u.slug}` },
    },
    openGraph: { title, description, url: `${SITE}/ar/use-cases/${u.slug}`, type: "website", locale: "ar_AR", alternateLocale: ["en_US"] },
  };
}

export default async function ArabicUseCasePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const u = getUseCase(slug);
  if (!u) notFound();

  const related = USE_CASES.filter((x) => x.slug !== u.slug).slice(0, 3);
  // حتى أربع رقائق قدرات لموك-أب مساحة العمل، مأخوذة من مزايا هذه الحالة نفسها.
  const mockChips = u.featuresAr.slice(0, 4);
  const theme = useCaseTheme(u.slug);

  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        inLanguage: "ar",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "الرئيسية", item: `${SITE}/` },
          { "@type": "ListItem", position: 2, name: "حالات الاستخدام", item: `${SITE}/ar/use-cases` },
          { "@type": "ListItem", position: 3, name: u.nameAr, item: `${SITE}/ar/use-cases/${u.slug}` },
        ],
      },
      {
        "@type": "FAQPage",
        inLanguage: "ar",
        mainEntity: [
          {
            "@type": "Question",
            name: `كيف يساعد Poly AI Assistant ${u.nameAr}؟`,
            acceptedAnswer: {
              "@type": "Answer",
              text: `${u.introAr}`,
            },
          },
          {
            "@type": "Question",
            name: `هل يمكنني البدء مجانًا؟`,
            acceptedAnswer: {
              "@type": "Answer",
              text: `نعم. ابدأ بخطة Poly AI Assistant المجانية بـ 200 رصيد شهري، دون بطاقة، وترقَّ عندما تحتاج. العروض التقديمية والبحث المعمّق وProjects وArtifacts متاحة كلّها على رصيد credits مشترك واحد، على الويب وعلى تطبيق سطح المكتب لـ Windows.`,
            },
          },
        ],
      },
    ],
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }} />

      {/* البطل */}
      <section className="mkt-section mkt-hero">
        <div className="mkt-wrap">
          <div className="mkt-row">
            <div>
              <span className="mkt-eyebrow">حالة استخدام</span>
              <h1 className="mkt-h1" style={{ marginTop: 16 }}>Poly AI Assistant {u.nameArFor}</h1>
              <p className="mkt-lede">{u.taglineAr}</p>
              <p className="mkt-sub" style={{ marginTop: 14 }}>{u.introAr}</p>
              <div className="mkt-cta-row">
                <Link href="/signup" className="mkt-btn mkt-btn-primary">ابدأ مجانًا</Link>
                <Link href="/ar/use-cases" className="mkt-btn mkt-btn-ghost">كل حالات الاستخدام</Link>
              </div>
            </div>

            {/* موك-أب مساحة عمل: محادثة برقائق نماذج، وإجابة، ورقائق قدرات من هذه الحالة. */}
            <div className="mkt-row-media">
              <div className="mkt-mock" aria-hidden="true">
                <div className="mkt-mock-bar">
                  <span className="mkt-dot" />
                  <span className="mkt-dot" />
                  <span className="mkt-dot" />
                </div>
                <div className="mkt-chip-row">
                  {theme.heroChipsAr.map((c, i) => (
                    <span key={i} className={i === 0 ? "mkt-chip mkt-chip--on" : "mkt-chip"}>{c}</span>
                  ))}
                </div>
                <div className="mkt-mock-row">
                  <span className="mkt-bubble mkt-bubble--me">{u.jobsAr[0]}</span>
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

      {/* ما يمكنك إنجازه + مصمَّم لهذا */}
      <section className="mkt-section" style={{ paddingTop: 0 }}>
        <div className="mkt-wrap">
          <div className="mkt-grid">
            <div className="mkt-card mkt-card--feature" style={{ ["--card-accent" as string]: theme.accent }}>
              <span className="mkt-card-ic"><UseCaseIcon glyph={theme.jobGlyph} /></span>
              <span className="mkt-kicker">ما يمكنك إنجازه</span>
              <ul className="mkt-list" style={{ marginTop: 14 }}>
                {u.jobsAr.map((j, i) => <li key={i}>{j}</li>)}
              </ul>
            </div>
            <div className="mkt-card mkt-card--feature" style={{ ["--card-accent" as string]: theme.accent }}>
              <span className="mkt-card-ic"><UseCaseIcon glyph={theme.featureGlyph} /></span>
              <span className="mkt-kicker">مصمَّم لهذا</span>
              <ul className="mkt-list" style={{ marginTop: 14 }}>
                {u.featuresAr.map((f, i) => <li key={i}>{f}</li>)}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* أرقام البرهان */}
      <section className="mkt-section" style={{ paddingTop: 0 }}>
        <div className="mkt-wrap">
          <div className="mkt-stats">
            <div className="mkt-stat">
              <div className="mkt-stat-n">13</div>
              <div className="mkt-stat-l">نموذجًا نصّيًّا، بدّل بحرّية في نصّ المحادثة</div>
            </div>
            <div className="mkt-stat">
              <div className="mkt-stat-n">1</div>
              <div className="mkt-stat-l">رصيد شهري مشترك</div>
            </div>
            <div className="mkt-stat">
              <div className="mkt-stat-n">2</div>
              <div className="mkt-stat-l">منصّتان: الويب وتطبيق سطح المكتب</div>
            </div>
            <div className="mkt-stat">
              <div className="mkt-stat-n"><bdi dir="ltr">0$</bdi></div>
              <div className="mkt-stat-l">ابدأ مجانًا، دون بطاقة ائتمان</div>
            </div>
          </div>
        </div>
      </section>

      {/* في Poly AI Assistant */}
      <section className="mkt-section" style={{ paddingTop: 0 }}>
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">في Poly AI Assistant</span>
            <h2 className="mkt-h2">كل ذلك في مساحة عمل واحدة</h2>
            <p className="mkt-sub">
              دون التنقّل بين الأدوات. العروض التقديمية القابلة للتحرير، والبحث المعمّق الموثَّق
              بالمصادر، ومشاريع <bdi>Projects</bdi> المؤسَّسة على ملفّاتك، و<bdi>Artifacts</bdi> التي تُعرض حيّة، كلّها في
              مساحة العمل نفسها. بدّل بين النماذج حسب المهمة، وكل ذلك يعمل على رصيد{" "}
              <bdi>credits</bdi> مشترك واحد، فلا شيء إضافيًّا تديره.
            </p>
          </div>
          <div className="mkt-grid mkt-grid--3" style={{ marginTop: 28 }}>
            <div className="mkt-card">
              <h3 className="mkt-h3">رصيد مشترك واحد</h3>
              <p>دون اشتراك منفصل لكل أداة. المحادثة والعروض والبحث المعمّق والصور تسحب كلها من الرصيد الشهري نفسه.</p>
            </div>
            <div className="mkt-card">
              <h3 className="mkt-h3">بدّل في أي وقت</h3>
              <p>قارن أكثر من نموذج على المهمة نفسها واحتفظ بالنتيجة التي تعجبك، دون أن تغادر مساحة العمل.</p>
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

      {/* حالات ذات صلة */}
      {related.length > 0 && (
        <section className="mkt-section" style={{ paddingTop: 0 }}>
          <div className="mkt-wrap">
            <h2 className="mkt-h3" style={{ fontSize: 22, marginBottom: 16 }}>حالات استخدام أخرى في Poly AI Assistant</h2>
            <div className="mkt-grid mkt-grid--3">
              {related.map((r) => (
                <Link key={r.slug} href={`/ar/use-cases/${r.slug}`} className="mkt-card" style={{ textDecoration: "none" }}>
                  <span className="mkt-kicker">حالة استخدام</span>
                  <h3 className="mkt-h3" style={{ marginTop: 12 }}>{r.nameAr}</h3>
                  <p style={{ marginBottom: 0 }}>{r.taglineAr}</p>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* الدعوة الختامية */}
      <section className="mkt-section" style={{ paddingTop: 0 }}>
        <div className="mkt-wrap">
          <div className="mkt-cta-band">
            <h2 className="mkt-h2">جرّب Poly AI Assistant {u.nameArFor}</h2>
            <p className="mkt-sub" style={{ marginInline: "auto" }}>
              ابدأ مجانًا بالنماذج الأساسية، دون بطاقة. عروض وتقارير ومشاريع في مساحة واحدة، وعلى
              رصيد مشترك واحد، لكل عملك.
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
