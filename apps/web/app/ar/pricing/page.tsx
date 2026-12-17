import type { Metadata } from "next";
import Link from "next/link";
import { MktIcon } from "../../(marketing)/mkt-icons";
import PricingPlans from "./PricingPlans";

// واجهة Poly AI Assistant لغتان اثنتان لا غير: العربية والإنجليزية (‏Locale في
// app/i18n.ts هو "en" | "ar"). أي نصّ هنا يَعِد بأكثر من ذلك وعدٌ كاذب، وقد
// سبق أن تسلّل إلى هذه الصفحة ادّعاءٌ بعدد أكبر من اللغات، فلا تُوسِّع العدد.
export const metadata: Metadata = {
  // العنوان يمرّ عبر قالب layout.tsx الذي يضيف « · Poly AI Assistant»، فالحدّ العملي ~60
  // حرفًا. دعم اللغتين ليس ادّعاء الصفحة الأول، والإمكانات هي ما يُقارَن عليه.
  title: "الأسعار: خطط مساعد الذكاء الاصطناعي",
  description:
    "أسعار Poly AI Assistant: ابدأ مجانًا بـ 200 رصيد شهري، ثم Pro بـ 20 دولارًا أو Max بـ 167 دولارًا. رصيد credits واحد مشترك للعروض والبحث المعمّق والمشاريع والصور.",
  alternates: {
    canonical: "/ar/pricing",
    languages: { ar: "/ar/pricing", en: "/pricing", "x-default": "/pricing" },
  },
  openGraph: {
    title: "الأسعار: خطط مساعد الذكاء الاصطناعي · Poly AI Assistant",
    description:
      "أسعار بسيطة تنمو معك. العروض والبحث المعمّق وProjects وArtifacts في كل خطة. ابدأ مجانًا بـ 200 رصيد شهري، ثم Pro بـ 20 دولارًا أو Max بـ 167 دولارًا.",
    url: "https://polyaiassistant.com/ar/pricing",
    type: "website",
    locale: "ar_AR",
    alternateLocale: ["en_US"],
  },
  twitter: {
    card: "summary_large_image",
    title: "الأسعار: خطط مساعد الذكاء الاصطناعي · Poly AI Assistant",
    description:
      "أسعار بسيطة تنمو معك. ابدأ مجانًا بـ 200 رصيد شهري، ثم Pro بـ 20 دولارًا أو Max بـ 167 دولارًا.",
  },
};

// مصدر واحد لنصّ الأسئلة الشائعة: يُعرض كما هو ويُغذّي FAQPage في JSON-LD،
// فلا ينحرف المرئي عن المهيكل. النصّ عربي عادي دون <bdi> لأن أسماء المنتجات
// هنا داخل جُمل، والخوارزمية الاتجاهية تتكفّل بمقاطعها اللاتينية، والعزل
// بـ <bdi> محجوز للرموز المفردة داخل خلايا التخطيط (انظر PricingPlans.tsx).
const FAQ = [
  {
    q: "هل هناك خطة مجانية؟",
    a: "نعم. خطة Free بلا تكلفة وتتضمّن 200 رصيد كل شهر دون بطاقة ائتمان. الإمكانات نفسها متاحة فيها: العروض التقديمية القابلة للتحرير، والبحث المعمّق، وProjects بالملفات والذاكرة، وArtifacts، مع المحادثة عبر Qwen 3.7 Flash وتوليد الصور بـ Nano Banana 2 Lite. ما يتغيّر بين الخطط هو حجم الرصيد والنماذج المتاحة، لا الإمكانات. هي منتج حقيقي لا تجربة محدودة بمدّة.",
  },
  {
    q: "ما هو الرصيد credit؟",
    a: "الرصيد هو الوحدة التي نقيس بها استخدام الذكاء الاصطناعي، ورصيد واحد يساوي سنتًا أمريكيًا واحدًا. الأرصدة رصيد واحد مشترك يُنفَق على المحادثة والعروض التقديمية والبحث المعمّق وتوليد الصور. دور المحادثة العادي يكلّف رصيدًا واحدًا، ودور البحث المعمّق 3 أرصدة لأنه يشغّل عدّة عمليات بحث ويكتب تقريرًا كاملًا. تتضمّن Free‏ 200 رصيد شهريًا، وPro‏ 1,000، وMax‏ 8,350.",
  },
  {
    q: "ما النماذج التي أحصل عليها في كل خطة؟",
    a: "تتضمّن Free نموذج Qwen 3.7 Flash للمحادثة وNano Banana 2 Lite للصور. وتضيف Pro النماذج التالية: Qwen 3.7 Plus وQwen 3.8 Max وGemini Pro 3.1 وGPT 5.6 Luna وGrok 4.5. وتضيف Max توليد الصور بنماذج Wan وQwen وNano Banana 2، إضافة إلى GPT Image 2 وNano Banana Pro، ونماذج المحادثة الأقوى: Claude Opus 5 وClaude Sonnet 5 وGPT 5.6 Sol وGPT 5.6 Terra. والطبقات تراكمية، فكل خطة تشمل ما دونها، ليصل المجموع في الطبقة الأعلى إلى 10 نماذج نصّية.",
  },
  {
    q: "هل تطبيق سطح المكتب مشمول في كل الخطط؟",
    a: "نعم، وتنزيله مجاني. تطبيق Poly AI Assistant لسطح المكتب متاح لـ Windows من صفحة /download بمثبِّت بنقرة واحدة، ويعمل بالحساب نفسه ورصيد credits نفسه. لا يوجد اشتراك منفصل له، ولا فرق في الإمكانات بينه وبين الويب.",
  },
  {
    q: "هل يمكنني تغيير خطّتي لاحقًا؟",
    a: "بالتأكيد. يمكنك الترقية أو التخفيض في أي وقت من إعدادات حسابك. تسري الترقية فورًا فتحصل على الأرصدة والنماذج الأعلى مباشرةً، وأي تغيير يُحتسب بالتناسب فلا تُحاسَب مرّتين.",
  },
  {
    q: "ما طرق الدفع المقبولة؟",
    a: "تُفوتر الخطط المدفوعة بالبطاقة بأمان (Visa وMastercard وAmerican Express) عبر Polar، معالج المدفوعات لدينا.",
  },
  {
    q: "هل يمكنني الإلغاء في أي وقت؟",
    a: "نعم. لا عقود ارتباط. ألغِ متى شئت وتحتفظ بالوصول المدفوع حتى نهاية دورة الفوترة الجارية، ثم يعود حسابك ببساطة إلى خطة Free. تبقى مشاريعك وملفاتك معك، وتبقى بياناتك ملكك.",
  },
];

const priceValidUntil = `${new Date().getFullYear() + 1}-12-31`;

const SCHEMA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "BreadcrumbList",
      "@id": "https://polyaiassistant.com/ar/pricing#breadcrumb",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "الرئيسية", item: "https://polyaiassistant.com/" },
        { "@type": "ListItem", position: 2, name: "الأسعار", item: "https://polyaiassistant.com/ar/pricing" },
      ],
    },
    {
      // شذرة عروض فقط، تُدمج عبر @id في عقدة SoftwareApplication المعرَّفة في
      // التخطيط الجذري، فيرى الزاحف كيانًا واحدًا للمنتج لا نوعين متنازعين
      // على المعرّف نفسه. الأسعار مطابقة لـ backend/internal/billing/plans.go.
      "@id": "https://polyaiassistant.com/#app",
      offers: {
        "@type": "AggregateOffer",
        lowPrice: "0",
        highPrice: "167",
        priceCurrency: "USD",
        offerCount: 3,
        offers: [
          {
            "@type": "Offer",
            name: "Free",
            price: "0",
            priceCurrency: "USD",
            priceValidUntil,
            url: "https://polyaiassistant.com/ar/pricing",
            availability: "https://schema.org/InStock",
          },
          {
            "@type": "Offer",
            name: "Pro",
            price: "20",
            priceCurrency: "USD",
            priceValidUntil,
            url: "https://polyaiassistant.com/ar/pricing",
            availability: "https://schema.org/InStock",
          },
          {
            "@type": "Offer",
            name: "Max",
            price: "167",
            priceCurrency: "USD",
            priceValidUntil,
            url: "https://polyaiassistant.com/ar/pricing",
            availability: "https://schema.org/InStock",
          },
        ],
      },
    },
    {
      "@type": "FAQPage",
      "@id": "https://polyaiassistant.com/ar/pricing#faq",
      inLanguage: "ar",
      mainEntity: FAQ.map((f) => ({
        "@type": "Question",
        name: f.q,
        acceptedAnswer: { "@type": "Answer", text: f.a },
      })),
    },
  ],
};

export default function ArabicPricingPage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(SCHEMA) }}
      />

      {/* ── البطل ─────────────────────────────────────────────────────────
          لا صفّ دعوة هنا عمدًا: شبكة الخطط تحته مباشرةً هي لحظة التحويل، وزوج
          أزرار على بعد 100px منها لا يفعل سوى منافستها. مطابق للصفحة الإنجليزية. */}
      <section className="mkt-section mkt-hero">
        <div className="mkt-wrap mkt-center">
          <span className="mkt-eyebrow">الأسعار</span>
          <h1 className="mkt-h1">أسعار بسيطة تنمو معك</h1>
          <p className="mkt-lede">
            العروض التقديمية والبحث المعمّق و<bdi dir="ltr" lang="en">Projects</bdi> و<bdi dir="ltr" lang="en">Artifacts</bdi> في كل خطة، على الويب
            وعلى تطبيق سطح المكتب. ابدأ مجانًا بـ 200 رصيد شهري، ثم انتقل
            إلى <bdi dir="ltr" lang="en">Pro</bdi> أو{" "}
            <bdi dir="ltr" lang="en">Max</bdi> لمزيد من الأرصدة ونماذج أقوى. ما يتغيّر هو الرصيد
            والنماذج، لا الإمكانات. دون ارتباط، وألغِ متى شئت، وبياناتك تبقى ملكك.
          </p>
        </div>
      </section>

      {/* ── الخطط ───────────────────────────────────────────────────────── */}
      <section className="mkt-section">
        {/* حاوية أعرض لشبكة الخطط وحدها كي تتنفّس البطاقات (‏--content-wide
            الافتراضي مضبوط لأقسام النصّ). مطابق للصفحة الإنجليزية. */}
        <div className="mkt-wrap" style={{ maxWidth: 1280 }}>
          <PricingPlans />

          <p className="mkt-sub mkt-center" style={{ marginTop: 24 }}>
            الأرصدة رصيد واحد مشترك يُنفَق على المحادثة والعروض التقديمية والبحث
            المعمّق وتوليد الصور. تُفوتر الخطط المدفوعة شهريًا عبر{" "}
            <bdi dir="ltr" lang="en">Polar</bdi>، والأسعار بالدولار الأمريكي.
          </p>
        </div>
      </section>

      {/* ── الأرصدة، بالتفصيل ────────────────────────────────────────────── */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">الأرصدة، بالتفصيل</span>
            <h2 className="mkt-h2">وحدة واحدة بسيطة لكل استخدامك للذكاء الاصطناعي</h2>
            <p className="mkt-sub">
              بدل مطاردة عدّادات منفصلة للمحادثة والصور والبحث، يستخدم{" "}
              <bdi dir="ltr" lang="en">Poly AI Assistant</bdi> رصيدًا واحدًا مشتركًا، فتعرف دائمًا أين تقف.
            </p>
          </div>

          <div className="mkt-grid mkt-grid--3" style={{ marginTop: 28 }}>
            <div className="mkt-card">
              <span className="mkt-card-ic">{MktIcon.wallet}</span>
              <h3 className="mkt-h3">رصيد واحد لكل الإمكانات</h3>
              <p>
                العروض والبحث المعمّق والمحادثة والصور تسحب كلّها من رصيد الشهر
                نفسه. دور المحادثة العادي رصيد واحد، ودور البحث المعمّق 3 أرصدة.
                لا تدفع إلا مقابل العمل الذي تؤدّيه فعلًا.
              </p>
            </div>
            <div className="mkt-card">
              <span className="mkt-card-ic">{MktIcon.chart}</span>
              <h3 className="mkt-h3">قابل للتوقّع بالتصميم</h3>
              <p>
                تتضمّن <bdi dir="ltr" lang="en">Free</bdi> 200 رصيد شهريًا،
                و<bdi dir="ltr" lang="en">Pro</bdi> 1,000، و<bdi dir="ltr" lang="en">Max</bdi> 8,350.
                يتجدّد رصيدك مع كل دورة فوترة، فتخطّط لاستخدامك بثقة ولا تفاجئك فاتورة.
              </p>
            </div>
            <div className="mkt-card">
              <span className="mkt-card-ic">{MktIcon.growth}</span>
              <h3 className="mkt-h3">نماذج أكثر كلّما كبرت</h3>
              <p>
                تغطّي <bdi dir="ltr" lang="en">Free</bdi> نموذجَي Qwen 3.7 Flash
                وNano Banana 2 Lite. وتضيف <bdi dir="ltr" lang="en">Pro</bdi> نماذج
                Gemini Pro 3.1 وGPT 5.6 Luna وGrok 4.5 وQwen 3.8 Max وQwen 3.7 Plus،
                وتفتح <bdi dir="ltr" lang="en">Max</bdi> توليد الصور بنماذج Wan
                وQwen وNano Banana 2 وGPT Image 2 وNano Banana Pro، مع نماذج المحادثة
                الأقوى: Claude Opus 5 وClaude Sonnet 5 وGPT 5.6 Sol وGPT 5.6 Terra.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ── ما تشترك فيه كل الخطط ────────────────────────────────────────── */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">ما تشترك فيه كل الخطط</span>
            <h2 className="mkt-h2">كل ما يتضمّنه مساعد ذكاء اصطناعي متكامل</h2>
          </div>

          <div className="mkt-rows" style={{ marginTop: 28 }}>
            <div className="mkt-row">
              <div>
                <h3 className="mkt-h3 mkt-row-title">
                  عروض تقديمية كاملة، قابلة للتحرير
                </h3>
                <p className="mkt-sub">
                  صِف الفكرة فيخرج العرض كاملًا بشرائح حقيقية ونصوص حقيقية تحرّرها
                  في مكانها، ثم صدّره إلى الصيغة التي يطلبها فريقك.
                </p>
                <ul className="mkt-list">
                  <li>17 عائلة تخطيطات و110 ثيمات جاهزة</li>
                  <li>
                    تصدير إلى <bdi dir="ltr" lang="en">PPTX</bdi> بأشكال ونصوص أصلية، أو{" "}
                    <bdi dir="ltr" lang="en">PDF</bdi> بطبقة نصّ قابلة للبحث تشمل العربية، أو{" "}
                    <bdi dir="ltr" lang="en">Markdown</bdi>
                  </li>
                </ul>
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

            <div className="mkt-row">
              <div>
                <h3 className="mkt-h3 mkt-row-title">
                  بحث معمّق يعيد تقريرًا موثَّقًا
                </h3>
                <p className="mkt-sub">
                  مفتاح واحد بجوار البحث على الويب يشغّل عدّة عمليات بحث متمايزة، ثم
                  يكتب مستندًا مهيكلًا بدل ردّ محادثة. متاح في كل خطة، ويكلّف 3 أرصدة
                  للدور الواحد.
                </p>
                <ul className="mkt-list">
                  <li>ملخص تنفيذي أولًا، فأقسام مرتّبة، فخلاصة</li>
                  <li>جداول مقارنة، ورابط المصدر بعد كل ادّعاء مباشرةً</li>
                </ul>
                <Link href="/ar/deep-research" className="mkt-btn mkt-btn-ghost mkt-btn-sm" style={{ marginTop: 14 }}>
                  كيف يعمل البحث المعمّق
                </Link>
              </div>
              <div className="mkt-row-media">
                <div className="mkt-mock" aria-hidden="true">
                  <div className="mkt-mock-bar">
                    <span className="mkt-dot" />
                    <span className="mkt-dot" />
                    <span className="mkt-dot" />
                  </div>
                  <div className="mkt-chip-row">
                    <span className="mkt-chip mkt-chip--on">بحث معمّق</span>
                    <span className="mkt-chip mkt-chip--on">بحث الويب</span>
                  </div>
                  <div className="mkt-line mkt-line--accent" style={{ width: 120 }} />
                  <div className="mkt-line" style={{ width: 180 }} />
                  <div className="mkt-line" style={{ width: 150 }} />
                  <div className="mkt-chip-row">
                    <span className="mkt-chip">who.int</span>
                    <span className="mkt-chip">oecd.org</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="mkt-row">
              <div>
                <h3 className="mkt-h3 mkt-row-title">
                  <bdi dir="ltr" lang="en">Projects</bdi> بالملفات والذاكرة والاستشهادات
                </h3>
                <p className="mkt-sub">
                  امنح كل مشروع مساحة عمل خاصة به، فيعمل المساعد من مستنداتك بدل أن
                  يخمّن. ارفع الملفات مرّة واحدة وتبقى الإجابات مؤسَّسة عليها.
                </p>
                <ul className="mkt-list">
                  <li>تعليمات مخصّصة ونموذج افتراضي مثبّت وذاكرة دائمة لكل مشروع</li>
                  <li>
                    ملفات مؤسَّسة بـ <bdi dir="ltr" lang="en">RAG</bdi>، فتستشهد الإجابات
                    بمستنداتك بمصادر مرقّمة
                  </li>
                  <li>حتى 100 ميغابايت للملف الواحد و50 ملفًّا في المشروع</li>
                </ul>
              </div>
              <div className="mkt-row-media">
                <div className="mkt-mock" aria-hidden="true">
                  <div className="mkt-mock-bar">
                    <span className="mkt-dot" />
                    <span className="mkt-dot" />
                    <span className="mkt-dot" />
                  </div>
                  <div className="mkt-line mkt-line--accent" style={{ width: 130 }} />
                  <div className="mkt-mock-file">
                    <span className="mkt-line" style={{ width: 150 }} />
                  </div>
                  <div className="mkt-mock-file">
                    <span className="mkt-line" style={{ width: 110 }} />
                  </div>
                  <div className="mkt-mock-file">
                    <span className="mkt-line" style={{ width: 134 }} />
                  </div>
                </div>
              </div>
            </div>

            <div className="mkt-row">
              <div>
                <h3 className="mkt-h3 mkt-row-title">
                  <bdi dir="ltr" lang="en">Artifacts</bdi> والصور و10 نماذج خلف الجميع
                </h3>
                <p className="mkt-sub">
                  ما يكتبه النموذج من صفحات ورسوم ومستندات وشيفرة يُعرض حيًّا ويُحفظ
                  بسجلّ نسخ ورابط مشاركة اختياري، والصور تُولَّد في المكان نفسه. تعمل
                  كلّها على الويب وعلى تطبيق سطح المكتب لـ <bdi dir="ltr" lang="en">Windows</bdi> بالحساب نفسه.
                </p>
                <ul className="mkt-list">
                  <li style={{ overflowWrap: "anywhere" }}>
                    Qwen 3.7 Flash وGemini Pro 3.1، وOpus 5 وSonnet 5، وGPT 5.6 Sol
                    وGPT 5.6 Terra وGPT 5.6 Luna، وGrok 4.5، وQwen 3.7 Plus وQwen 3.8 Max
                  </li>
                  <li>11 نموذج صور، منها GPT Image وQwen Image وWan</li>
                  <li>
                    <Link href="/download" hrefLang="en">تطبيق سطح المكتب لـ <bdi dir="ltr" lang="en">Windows</bdi></Link> مشمول
                    في كل خطة، بلا رسوم إضافية
                  </li>
                </ul>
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
                    <span className="mkt-chip">Qwen 3.7</span>
                  </div>
                  <div className="mkt-thumb-grid">
                    <span className="mkt-thumb" />
                    <span className="mkt-thumb" />
                    <span className="mkt-thumb" />
                    <span className="mkt-thumb" />
                  </div>
                  <div className="mkt-chip-row">
                    <span className="mkt-chip mkt-chip--on">HTML</span>
                    <span className="mkt-chip">SVG</span>
                    <span className="mkt-chip">v3</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="mkt-cta-row mkt-center" style={{ marginTop: 28 }}>
            <Link href="/ar/product" className="mkt-btn mkt-btn-ghost">
              استكشف المنتج
            </Link>
            <Link href="/ar/use-cases" className="mkt-btn mkt-btn-ghost">
              اطّلع على حالات الاستخدام
            </Link>
          </div>
        </div>
      </section>

      {/* ── الأسئلة الشائعة ──────────────────────────────────────────────── */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">الأسئلة الشائعة</span>
            <h2 className="mkt-h2">أسئلة الأسعار، مُجابة</h2>
            <p className="mkt-sub">
              ما زلت تقارن؟ اعرف المزيد <Link href="/ar/about">عن Poly AI Assistant</Link> أو{" "}
              <Link href="/signup">ابدأ مجانًا</Link> مباشرةً.
            </p>
          </div>

          {/* بنية إلزامية لكل عنصر أسئلة شائعة (المبرَّرة بالتفصيل في
              ar/product/page.tsx): ‏.mkt-faq-item > summary شبكة مرنة
              و‏> div شبكة grid، فكلاهما يحوّل كل عنصر مضمّن ومقطع نصّي عارٍ إلى
              خانة/صفّ مستقلّ. القاعدة: عنصر واحد فقط داخل summary، وعنصر واحد
              فقط (‏<p>) داخل div الإجابة. و<p> يحمل margin:0 لغياب CSS reset. */}
          <div className="mkt-faq" style={{ marginTop: 24 }}>
            {FAQ.map((f) => (
              <details className="mkt-faq-item" key={f.q}>
                <summary><span>{f.q}</span></summary>
                <div>
                  <p style={{ margin: 0 }}>{f.a}</p>
                </div>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* ── الدعوة النهائية ──────────────────────────────────────────────── */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-cta-band">
            <h2 className="mkt-h2">ابدأ على Free، ولا ترقِّ إلا حين تتجاوزها</h2>
            <p className="mkt-sub">
              ابدأ بـ 200 رصيد شهري ودون بطاقة، ثم ارتقِ إلى{" "}
              <bdi dir="ltr" lang="en">Pro</bdi> أو <bdi dir="ltr" lang="en">Max</bdi> حين تحتاج
              إلى المزيد. كل خطة مدفوعة تُفوتر عبر <bdi dir="ltr" lang="en">Polar</bdi>، وتُلغى
              متى شئت، ويسندها ضمان استرداد خلال 14 يومًا.
            </p>
            <div className="mkt-cta-row">
              <Link href="/signup" className="mkt-btn mkt-btn-primary">
                ابدأ مجانًا
              </Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
