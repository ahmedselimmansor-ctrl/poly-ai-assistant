import type { Metadata } from "next";
import type { ReactElement } from "react";
import Link from "next/link";
import { MODELS, modelsByType, planLabel, type ModelEntry } from "../../(marketing)/models/catalog";
import { MktIcon } from "../../(marketing)/mkt-icons";

// المنتج الحيّ يضم النماذج النصّية الرائدة. نشتق العدد من الكتالوج نفسه
// (modelsByType('chat').length) حتى لا ينحرف العنوان عن التشكيلة الفعلية.
const TEXT_MODEL_COUNT = modelsByType("chat").length;

export const metadata: Metadata = {
  title: `نماذج الذكاء الاصطناعي: ${TEXT_MODEL_COUNT} نموذجًا نصّيًّا في مساحة واحدة`,
  description:
    `Poly AI Assistant يجمع ${TEXT_MODEL_COUNT} نموذجًا نصّيًّا رائدًا: Claude وGPT وGemini وGrok وQwen، خلف العروض التقديمية والبحث المعمّق وProjects وArtifacts، على رصيد credits مشترك.`,
  alternates: {
    canonical: "/ar/models",
    languages: { en: "/models", ar: "/ar/models", "x-default": "/models" },
  },
  openGraph: {
    title: `نماذج Poly AI Assistant: ${TEXT_MODEL_COUNT} نموذجًا نصّيًّا باشتراك واحد`,
    description:
      "Claude و GPT و Gemini و Grok و Qwen للمحادثة، وخلفها العروض التقديمية والبحث المعمّق وProjects وArtifacts، على رصيد مشترك واحد وعلى الويب وسطح المكتب.",
    url: "https://polyaiassistant.com/ar/models",
    type: "website",
    locale: "ar_AR",
    alternateLocale: ["en_US"],
  },
};

const SCHEMA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "الرئيسية", item: "https://polyaiassistant.com/" },
        { "@type": "ListItem", position: 2, name: "النماذج", item: "https://polyaiassistant.com/ar/models" },
      ],
    },
    {
      "@type": "CollectionPage",
      "@id": "https://polyaiassistant.com/ar/models#webpage",
      url: "https://polyaiassistant.com/ar/models",
      name: "نماذج الذكاء الاصطناعي المتاحة في Poly AI Assistant",
      inLanguage: "ar",
      mainEntity: { "@id": "https://polyaiassistant.com/ar/models#models" },
    },
    {
      "@type": "ItemList",
      "@id": "https://polyaiassistant.com/ar/models#models",
      name: "نماذج الذكاء الاصطناعي المتاحة في Poly AI Assistant",
      numberOfItems: MODELS.length,
      itemListOrder: "https://schema.org/ItemListOrderAscending",
      itemListElement: MODELS.map((m, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: m.name,
        item: `https://polyaiassistant.com/ar/models/${m.slug}`,
      })),
    },
  ],
};

const ICON: Record<string, ReactElement> = {
  chat: MktIcon.chat,
  image: MktIcon.image,
};

function Group({ type }: { type: "chat" | "image" }) {
  const list = modelsByType(type);
  if (list.length === 0) return null;
  return (
    <div style={{ marginBlockStart: 44 }}>
      <h2 className="mkt-h3" style={{ fontSize: 22, marginBlockEnd: 16 }}>
        {type === "chat" ? "نماذج النصوص" : "نماذج الصور"}
      </h2>
      <div className="mkt-grid">
        {list.map((m: ModelEntry) => (
          <Link key={m.slug} href={`/ar/models/${m.slug}`} className="mkt-card" style={{ textDecoration: "none" }}>
            <span className="mkt-card-ic">{ICON[m.type]}</span>
            <h3 className="mkt-h3" style={{ overflowWrap: "anywhere" }}>{m.name}</h3>
            <p style={{ marginBlockEnd: 8, overflowWrap: "anywhere" }}>{m.taglineAr}</p>
            <span style={{ marginBlockStart: "auto", display: "flex", gap: "clamp(4px, 1.5vw, 8px)", alignItems: "center", flexWrap: "wrap", minWidth: 0, maxWidth: "100%" }}>
              <span className="mkt-eyebrow" style={{ padding: "3px 9px", fontSize: 11 }}>{m.maker}</span>
              <span className="mkt-eyebrow" style={{ padding: "3px 9px", fontSize: 11, color: "var(--green)", borderColor: "var(--green-line, var(--border))", background: "transparent" }}>{planLabel(m.plan, "ar")}</span>
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}

export default function ArabicModelsPage() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(SCHEMA) }} />

      <section className="mkt-section mkt-hero">
        <div className="mkt-wrap mkt-center">
          <span className="mkt-eyebrow">كل أفضل النماذج في مكان واحد</span>
          <h1 className="mkt-h1">كل نموذج ذكاء اصطناعي رائد في مساحة عمل واحدة</h1>
          <p className="mkt-lede">
            توقّف عن الدفع والتنقّل بين أدوات منفصلة. يجمع <bdi>Poly AI Assistant</bdi> {TEXT_MODEL_COUNT} نموذجًا
            نصّيًّا رائدًا: Claude وGPT وGemini وGrok وQwen، ويشغّل بها العروض التقديمية
            والبحث المعمّق و<bdi>Projects</bdi> و<bdi>Artifacts</bdi> على رصيد <bdi>credits</bdi> مشترك واحد. اختر النموذج
            المناسب لكل مهمّة، وبدّل بحرّية في نصّ المحادثة.
          </p>
          <div className="mkt-cta-row">
            <Link href="/signup" className="mkt-btn mkt-btn-primary">ابدأ مجانًا</Link>
            <Link href="/ar/pricing" className="mkt-btn mkt-btn-ghost">عرض الأسعار</Link>
          </div>
          <p className="mkt-trust">
            {TEXT_MODEL_COUNT} نموذجًا نصّيًّا + 11 نموذج صور · رصيد <bdi>credits</bdi> مشترك · على الويب و<Link href="/download" hrefLang="en">سطح المكتب</Link>
          </p>
        </div>
      </section>

      {/* صف ميزة «بدّل بحرّية» مع موك-أب محادثة أنيق */}
      <section className="mkt-section" style={{ paddingBlockStart: 0 }}>
        <div className="mkt-wrap">
          <div className="mkt-rows">
            <div className="mkt-row">
              <div>
                <span className="mkt-eyebrow">بدّل بحرّية، رصيد واحد</span>
                <h2 className="mkt-h2">محادثة واحدة. كل النماذج. دون إعادة كتابة.</h2>
                <p className="mkt-sub">
                  ابدأ سؤالك على نموذج سريع، ثم بدّل إلى Claude Opus 5 أو GPT 5.6 Sol للجزء الصعب،
                  دون أن تغادر المحادثة. تسحب كل النماذج من رصيد الـ <bdi>credits</bdi> الشهري المشترك
                  نفسه، وتشغّل الإمكانات نفسها: العروض والبحث المعمّق و<bdi>Projects</bdi> و<bdi>Artifacts</bdi>.
                </p>
                <ul className="mkt-list" style={{ marginBlockStart: 18 }}>
                  <li>بدّل النماذج في نصّ المحادثة واحتفظ بكامل الخيط</li>
                  <li>
                    بحث على الويب، و
                    <Link href="/ar/deep-research" style={{ color: "var(--cyan)" }}>بحث معمّق</Link>{" "}
                    يعيد تقريرًا مهيكلًا برابط المصدر بعد كل ادّعاء
                  </li>
                  <li>مخرجات فاخرة متّسقة: جداول وشيفرة وشرائح قابلة للتحرير</li>
                </ul>
              </div>
              <div className="mkt-row-media">
                <div className="mkt-mock" aria-hidden="true">
                  <div className="mkt-mock-bar">
                    <span className="mkt-dot" /><span className="mkt-dot" /><span className="mkt-dot" />
                  </div>
                  <div className="mkt-mock-row">
                    <span className="mkt-bubble">لخّص هذا العقد وحدّد البنود الخطيرة.</span>
                  </div>
                  <div className="mkt-mock-row">
                    <span className="mkt-bubble mkt-bubble--me">هذه أهمّ ثلاثة بنود عليك مراجعتها، مع المصادر…</span>
                  </div>
                  <div className="mkt-chip-row" style={{ marginBlockStart: 4 }}>
                    <span className="mkt-chip mkt-chip--on">Claude Opus 5</span>
                    <span className="mkt-chip">GPT 5.6 Luna</span>
                    <span className="mkt-chip">Qwen 3.8 Max</span>
                    <span className="mkt-chip">Qwen 3.7 Plus</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="mkt-section" style={{ paddingBlockStart: 0 }}>
        <div className="mkt-wrap">
          <Group type="chat" />
          <Group type="image" />
        </div>
      </section>

      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-cta-band">
            <h2 className="mkt-h2">اشتراك واحد بدل خمسة</h2>
            <p className="mkt-sub" style={{ marginInline: "auto" }}>
              عروض تقديمية قابلة للتحرير، وبحث معمّق موثَّق بالمصادر، و{" "}
              <bdi>Projects</bdi> بملفّاتك وذاكرتك ونموذج مثبّت، و<bdi>Artifacts</bdi> تُعرض حيّة. كل ذلك في
              مكان واحد، على الويب وسطح المكتب، وعلى رصيد مشترك.
            </p>
            <div className="mkt-cta-row">
              <Link href="/signup" className="mkt-btn mkt-btn-primary">ابدأ مجانًا</Link>
              <Link href="/ar/pricing" className="mkt-btn mkt-btn-ghost">قارن الخطط</Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
