import type { Metadata } from "next";
import Link from "next/link";
import { MktIcon } from "../../(marketing)/mkt-icons";

export const metadata: Metadata = {
  // العنوان وحده يمرّ عبر قالب layout.tsx («%s · Poly AI Assistant»)، فالحدّ العملي ~60
  // حرفًا. تصدّر الإمكاناتُ العنوانَ لأنها ما يميّز المنتج؛ دعم اللغتين ذُكر مرّة
  // واحدة في متن الصفحة (سؤال «هل يدعم Poly AI Assistant العربية؟») لا هنا.
  title: "منتج Poly AI Assistant: العروض والبحث المعمّق والمشاريع",
  description:
    // حدّ مقتطف نتائج البحث ~155 حرفًا، فالوصف مضبوط تحته.
    "عروض تقديمية كاملة قابلة للتحرير، وبحث معمّق بتقارير موثَّقة، وProjects مؤسَّسة على ملفاتك، وArtifacts حيّة. 10 نماذج نصّية على الويب وسطح المكتب.",
  alternates: {
    canonical: "/ar/product",
    languages: { ar: "/ar/product", en: "/product", "x-default": "/product" },
  },
  openGraph: {
    title: "منتج Poly AI Assistant: العروض والبحث المعمّق والمشاريع وArtifacts",
    description:
      "ابنِ عرضًا تقديميًّا قابلًا للتحرير، وشغّل بحثًا معمّقًا يعيد تقريرًا موثَّقًا، وأسّس كل مشروع على ملفاتك. 10 نماذج نصّية على الويب وتطبيق Windows.",
    url: "https://polyaiassistant.com/ar/product",
    type: "website",
    locale: "ar_AR",
    alternateLocale: ["en_US"],
  },
  twitter: {
    card: "summary_large_image",
    title: "منتج Poly AI Assistant: العروض والبحث المعمّق والمشاريع وArtifacts",
    description:
      "عروض قابلة للتحرير، وبحث معمّق بتقارير موثَّقة، وProjects بملفاتك وذاكرتك، وArtifacts حيّة، على رصيد credits مشترك واحد وعلى الويب وسطح المكتب.",
  },
};

const SCHEMA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "SoftwareApplication",
      "@id": "https://polyaiassistant.com/#app",
      name: "Poly AI Assistant",
      applicationCategory: "BusinessApplication",
      // الويب ليس كامل المنتج: هناك تطبيق سطح مكتب أصلي على Windows يُنزَّل
      // من /download، فيذكر المخطَّط النظامين معًا.
      operatingSystem: "Web, Windows",
      url: "https://polyaiassistant.com/ar/product",
      inLanguage: "ar",
      description:
        "Poly AI Assistant مساعد ذكاء اصطناعي واحد: ابنِ عروضًا تقديمية كاملة قابلة للتحرير، وشغّل بحثًا معمّقًا يعيد تقريرًا مهيكلًا باستشهادات داخل النصّ، وأسّس كل مشروع في Projects على ملفاتك وذاكرتك، واحفظ Artifacts تُعرض حيّة وتُشارَك برابط. 10 نماذج نصّية و11 نموذج صور، على الويب وعلى تطبيق سطح المكتب لـ Windows.",
      featureList: [
        "عروض تقديمية كاملة قابلة للتحرير مع تصدير PPTX وPDF وMarkdown",
        "بحث معمّق يعيد تقريرًا مهيكلًا باستشهادات داخل النصّ",
        "Projects بالملفات والتعليمات المخصّصة والذاكرة الدائمة",
        "Artifacts تُعرض حيّة بسجلّ نسخ ورابط مشاركة اختياري",
        "المحادثة مع 10 نماذج نصّية و11 نموذج صور",
        "تطبيق سطح مكتب أصلي على Windows إلى جانب الويب",
      ],
    },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "الرئيسية", item: "https://polyaiassistant.com/" },
        { "@type": "ListItem", position: 2, name: "المنتج", item: "https://polyaiassistant.com/ar/product" },
      ],
    },
    {
      "@type": "FAQPage",
      inLanguage: "ar",
      mainEntity: [
        {
          "@type": "Question",
          name: "ما هو Poly AI Assistant؟",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Poly AI Assistant مساعد ذكاء اصطناعي واحد يقوم على أربع إمكانات: عروض تقديمية كاملة قابلة للتحرير، وبحث معمّق يعيد تقريرًا مهيكلًا باستشهادات داخل النصّ، وProjects تؤسّس كل مشروع على ملفاته وتعليماته وذاكرته، وArtifacts تُعرض حيّة وتُشارَك برابط. إلى جانبها تحادِث 10 نماذج نصّية وتولّد الصور. تعمل كلّها على رصيد credits شهري مشترك واحد، على الويب وعلى تطبيق سطح المكتب لـ Windows.",
          },
        },
        {
          "@type": "Question",
          name: "كيف تعمل العروض التقديمية في Poly AI Assistant؟",
          acceptedAnswer: {
            "@type": "Answer",
            text: "صِف الفكرة فتحصل على عرض كامل قابل للتحرير: شرائح حقيقية بنصوص حقيقية لا صورًا. حرّر كل شريحة وتخطيط في مكانه، واختر من 17 عائلة تخطيطات و110 ثيمات، ثم صدّر إلى PPTX بأشكال ونصوص أصلية، أو إلى PDF بطبقة نصّ قابلة للبحث تشمل العربية، أو إلى Markdown.",
          },
        },
        {
          "@type": "Question",
          name: "ما هو البحث المعمّق؟",
          acceptedAnswer: {
            "@type": "Answer",
            text: "مفتاح في صندوق الكتابة بجوار البحث على الويب، وتفعيله يُفعّل البحث على الويب تلقائيًّا. يشغّل عدّة عمليات بحث متمايزة تغطّي أسئلة فرعية ووجهات نظر مختلفة قبل أن يبدأ الكتابة، ثم يعيد تقريرًا مهيكلًا لا ردَّ محادثة: عنوان، و«ملخص تنفيذي» في 3 إلى 6 جمل، وأقسام مرتّبة منطقيًّا، و«الخلاصة». يستخدم جداول مقارنة كلّما قارن خيارات أو أدوات أو مقاييس، ويضع بعد كل ادّعاء رابطًا نصّه اسم نطاق المصدر مباشرةً بدل قائمة مصادر في الذيل. يكلّف الدور الواحد 3 أرصدة مقابل رصيد واحد لدور المحادثة العادي، ويتطلّب تسجيل الدخول.",
          },
        },
        {
          "@type": "Question",
          name: "ما هي Artifacts؟",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Artifacts مخرجات يكتبها النموذج بصيغة HTML أو SVG أو مستند أو شيفرة، وتُعرض حيّة داخل المحادثة بدل أن تبقى نصًّا. احفظ الـ Artifact فيحصل على سجلّ نسخ يُضاف إليه ولا يُمحى منه، فتعود إلى أي نسخة سابقة دون أن تفقد ما بعدها، ويمكنك منحه رابط مشاركة عامًّا اختياريًّا وسحبه متى شئت.",
          },
        },
        {
          "@type": "Question",
          name: "هل يتوفّر Poly AI Assistant كتطبيق سطح مكتب؟",
          acceptedAnswer: {
            "@type": "Answer",
            text: "نعم. يتوفّر تطبيق سطح مكتب أصلي لـ Windows يُنزَّل من صفحة /download بمثبِّت بنقرة واحدة لكل مستخدم. يفتح مساحة العمل في نافذة خاصة بلا واجهة متصفّح وبشريط عنوان خاصّ يتبع سمة الجهاز، ويحمّل polyaiassistant.com مباشرةً فيبقى محدَّثًا دائمًا دون خطوة تحديث قبل الاستخدام، ويحدّث نفسه تلقائيًّا مع دعم روابط aiworkspace://. حسابك ومحادثاتك هي نفسها في الويب وفي التطبيق.",
          },
        },
        {
          "@type": "Question",
          name: "ما هي نماذج الذكاء الاصطناعي التي يمكنني استخدامها في Poly AI Assistant؟",
          acceptedAnswer: {
            "@type": "Answer",
            text: "يمكنك محادثة 10 نماذج نصّية رائدًا في مكان واحد: Claude Opus 5 وClaude Sonnet 5 من Anthropic، وGPT 5.6 Sol وGPT 5.6 Terra وGPT 5.6 Luna من OpenAI، وGemini Pro 3.1 من Google، وGrok 4.5 من xAI، وQwen 3.7 Flash وQwen 3.7 Plus وQwen 3.8 Max من Alibaba،  بدّل بحرّية في أثناء المحادثة لتستخدم دائمًا النموذج المناسب للمهمة، وكل ذلك من رصيد credits مشترك واحد.",
          },
        },
        {
          "@type": "Question",
          name: "هل استخدام Poly AI Assistant مجاني؟",
          acceptedAnswer: {
            "@type": "Answer",
            text: "نعم. تتضمن الخطة المجانية 200 رصيد شهري وبدون بطاقة ائتمان، فتجرّب العروض والبحث المعمّق وProjects وArtifacts بلا تكلفة. وعندما تحتاج المزيد، تبدأ الخطط المدفوعة من Pro بسعر 20$ شهريًا مع 1,000 رصيد، وصولًا إلى Max بسعر 167$ شهريًا مع 8,350 رصيدًا، مع فتح الطبقات الأعلى لمزيد من النماذج الأقوى مثل Claude Opus 5 وGPT 5.6 Luna ومولّدات الصور.",
          },
        },
        {
          "@type": "Question",
          name: "ماذا يمكنني أن أنشئ إلى جانب المحادثة؟",
          acceptedAnswer: {
            "@type": "Answer",
            text: "عروضًا تقديمية كاملة قابلة للتحرير تُصدَّر إلى PPTX أو PDF أو Markdown، وتقارير بحث معمّق موثَّقة بالمصادر، وArtifacts تُعرض حيّة وتُشارَك برابط، وصورًا عبر 11 نموذج صور منها GPT Image 2 وQwen Image 2.0 Pro وWan.",
          },
        },
        {
          "@type": "Question",
          name: "ما هي المشاريع؟",
          acceptedAnswer: {
            "@type": "Answer",
            text: "المشاريع Projects مساحات عمل لكل مشروع على حدة. لكل مشروع تعليماته المخصّصة، وملفات مرفوعة تؤسَّس عليها الإجابات بتقنية RAG فتستشهد بمستنداتك، وذاكرة دائمة تحمل السياق عبر كل محادثة، ونموذج افتراضي مثبّت. ارفع حتى 100 ميغابايت للملف الواحد و50 ملفًّا في المشروع، وكل إجابة داخل المشروع مؤسَّسة عليها.",
          },
        },
        {
          "@type": "Question",
          name: "هل يدعم Poly AI Assistant اللغة العربية؟",
          acceptedAnswer: {
            "@type": "Answer",
            text: "نعم. الواجهة كلّها متاحة بالعربية والإنجليزية مع دعم كامل للكتابة من اليمين إلى اليسار، والإمكانات نفسها تعمل باللغتين: تصدير PDF للعروض يحمل طبقة نصّ عربي قابلة للبحث، وتقرير البحث المعمّق بالعربية يفتح بـ«ملخص تنفيذي» وينتهي بـ«الخلاصة».",
          },
        },
        {
          "@type": "Question",
          name: "هل بياناتي خاصة؟",
          acceptedAnswer: {
            "@type": "Answer",
            text: "يضع Poly AI Assistant الخصوصية أولًا: بياناتك تبقى ملكك. تعيش الملفات والذاكرة داخل مشاريعك Projects الخاصة، ورابط مشاركة الـ Artifact لا يوجد إلا إن أنشأته أنت وينتهي لحظة سحبك له، ويعيد البحث المعمّق مصدرًا بعد كل ادّعاء لتتحقّق منه بنفسك.",
          },
        },
      ],
    },
  ],
};

export default function ArabicProductPage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(SCHEMA) }}
      />

      {/* ── البطل ─────────────────────────────────────────────────────── */}
      <section className="mkt-section mkt-hero">
        <div className="mkt-wrap mkt-center" data-reveal>
          <div className="mkt-hero-text">
            <span className="mkt-eyebrow">العروض · البحث المعمّق · المشاريع · <bdi dir="ltr" lang="en">Artifacts</bdi></span>
            <h1 className="mkt-h1">عروض وتقارير ومشاريع، لا صندوق محادثة فقط</h1>
            <p className="mkt-lede">
              في <bdi dir="ltr" lang="en">Poly AI Assistant</bdi> تصف الفكرة فتخرج بعرض تقديمي كامل قابل للتحرير،
              وتشغّل بحثًا معمّقًا يعيد تقريرًا مهيكلًا يستشهد بمصدره بعد كل ادّعاء،
              وتؤسّس كل مشروع في <bdi dir="ltr" lang="en">Projects</bdi> على ملفاتك وذاكرتك، وتحفظ <bdi dir="ltr" lang="en">Artifacts</bdi> تُعرض
              حيّة وتُشارَك برابط. 10 نماذج نصّية خلف كل ذلك، على رصيد <bdi dir="ltr" lang="en">credits</bdi> مشترك
              واحد، على الويب وعلى تطبيق سطح المكتب لـ <bdi dir="ltr" lang="en">Windows</bdi>.
            </p>
            <div className="mkt-cta-row">
              <Link href="/signup" className="mkt-btn mkt-btn-primary">
                ابدأ مجانًا
              </Link>
              <Link href="/ar/pricing" className="mkt-btn mkt-btn-ghost">
                عرض الأسعار
              </Link>
            </div>
            <p className="mkt-trust">
              خطة مجانية بـ 200 رصيد شهري · بدون بطاقة ائتمان للبدء · على الويب
              وعلى <Link href="/download" hrefLang="en">تطبيق سطح المكتب لـ <bdi dir="ltr" lang="en">Windows</bdi></Link>
            </p>
          </div>

          {/* البرهان في البطل: موك-أب المنتج/المحادثة مؤطَّرًا بوصفه العنصر البصري. */}
          <div className="mkt-hero-visual">
            <div className="mkt-frame">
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
                  لخّص هذا التقرير واستشهد بالمصدر.
                </div>
                <div className="mkt-bubble">
                  <span className="mkt-line" style={{ width: "90%" }} />
                  <span className="mkt-line" style={{ width: "78%" }} />
                  <span className="mkt-line mkt-line--accent" style={{ width: "44%" }} />
                </div>
              </div>
            </div>
          </div>

          {/* شريط الثقة بمقياس خارجي + علامات النماذج. */}
          <div className="mkt-logo-wall" data-reveal>
            <span className="mkt-logo-wall-metric">10 نماذج رائدًا، مساحة عمل واحدة</span>
            <span className="mkt-logo-mark">Claude</span>
            <span className="mkt-logo-mark">GPT</span>
            <span className="mkt-logo-mark">Gemini</span>
            <span className="mkt-logo-mark">Qwen</span>
          </div>

          {/* أقراص الخصوصية / الثقة قرب ادّعاء «الخصوصية أولًا». */}
          <div className="mkt-security-row" data-reveal>
            <span className="mkt-security-pill">مشفّر</span>
            <span className="mkt-security-pill">لا يُستخدم لتدريب النماذج</span>
            <span className="mkt-security-pill">احذف في أي وقت</span>
            <span className="mkt-security-pill">الويب وسطح المكتب</span>
          </div>
        </div>
      </section>

      {/* ── شريط الإحصاءات ───────────────────────────────────────────── */}
      <section className="mkt-section mkt-section--tight">
        <div className="mkt-wrap">
          <div className="mkt-stats" data-reveal>
            {/* الأعداد مشتقّة من الشيفرة لا من الذاكرة: 4 إمكانات رئيسية، و110
                ثيمات عروض (allowedThemes في decks.go)، و10 نماذج نصّية
                (TEXT_MODELS في app/lib/models.ts)، ومنصّتان (ويب + Windows). */}
            <div className="mkt-stat">
              <div className="mkt-stat-n">4</div>
              <div className="mkt-stat-l">إمكانات تميّزنا (عروض · بحث معمّق · مشاريع · <bdi dir="ltr" lang="en">Artifacts</bdi>)</div>
            </div>
            <div className="mkt-stat">
              <div className="mkt-stat-n">110</div>
              <div className="mkt-stat-l">ثيمات جاهزة للعروض التقديمية</div>
            </div>
            <div className="mkt-stat">
              <div className="mkt-stat-n">13</div>
              <div className="mkt-stat-l">نموذجًا نصّيًّا رائدًا</div>
            </div>
            <div className="mkt-stat">
              <div className="mkt-stat-n">2</div>
              <div className="mkt-stat-l">منصّتان: الويب وسطح المكتب</div>
            </div>
          </div>
        </div>
      </section>

      {/* ── شبكة الإمكانات ───────────────────────────────────────────── */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">أربع إمكانات تصنع الفرق</span>
            <h2 className="mkt-h2">مساعد ذكاء اصطناعي متكامل، لا مجرّد روبوت محادثة</h2>
            <p className="mkt-sub">
              العروض التقديمية والبحث المعمّق والمشاريع و<bdi dir="ltr" lang="en">Artifacts</bdi> هي ما يميّز{" "}
              <bdi dir="ltr" lang="en">Poly AI Assistant</bdi>. تعمل كلّها في المكان نفسه، على رصيد <bdi dir="ltr" lang="en">credits</bdi> واحد
              مشترك، وعلى الويب وسطح المكتب معًا.
            </p>
          </div>

          <div className="mkt-grid" style={{ marginTop: 36 }}>
            <div className="mkt-card">
              <span className="mkt-card-ic">{MktIcon.slides}</span>
              <h3 className="mkt-h3">العروض التقديمية</h3>
              <p>
                صِف الفكرة فتحصل على عرض كامل قابل للتحرير: شرائح حقيقية بنصوص
                حقيقية لا صورًا. 17 عائلة تخطيطات و110 ثيمات، وتصدير إلى <bdi dir="ltr" lang="en">PPTX</bdi> و<bdi dir="ltr" lang="en">PDF</bdi> و<bdi dir="ltr" lang="en">Markdown</bdi>.
              </p>
            </div>
            <div className="mkt-card">
              <span className="mkt-card-ic">{MktIcon.research}</span>
              <h3 className="mkt-h3">البحث المعمّق</h3>
              <p>
                مفتاح واحد في صندوق الكتابة يحوّل السؤال إلى تقرير مهيكل: ملخص
                تنفيذي، وأقسام مرتّبة، وخلاصة، ومصدر موثَّق بعد كل ادّعاء.{" "}
                <Link href="/ar/deep-research" style={{ color: "var(--cyan)" }}>
                  كيف يعمل البحث المعمّق
                </Link>
                .
              </p>
            </div>
            <div className="mkt-card">
              <span className="mkt-card-ic">{MktIcon.projects}</span>
              <h3 className="mkt-h3">المشاريع <bdi dir="ltr" lang="en">Projects</bdi></h3>
              <p>
                امنح كل مشروع مساحة عمل خاصة به بتعليمات مخصّصة وذاكرة دائمة.
                ارفع ملفاتك مرّة واحدة (حتى 100 ميغابايت للملف و50 ملفًّا للمشروع)
                فتبقى كل إجابة داخله مؤسَّسة عليها.
              </p>
            </div>
            <div className="mkt-card">
              <span className="mkt-card-ic">{MktIcon.sparkle}</span>
              <h3 className="mkt-h3"><bdi dir="ltr" lang="en">Artifacts</bdi></h3>
              <p>
                صفحات <bdi dir="ltr" lang="en">HTML</bdi> ورسوم <bdi dir="ltr" lang="en">SVG</bdi> ومستندات وشيفرة يكتبها النموذج وتُعرض حيّة
                داخل المحادثة، بسجلّ نسخ يُضاف إليه ولا يُمحى منه، ورابط مشاركة عامّ
                اختياري.
              </p>
            </div>
            <div className="mkt-card">
              <span className="mkt-card-ic">{MktIcon.chat}</span>
              <h3 className="mkt-h3">10 نماذج خلف كل ذلك</h3>
              <p>
                <bdi dir="ltr" lang="en">Claude Opus 5</bdi> و<bdi dir="ltr" lang="en">GPT 5.6 Luna</bdi> و<bdi dir="ltr" lang="en">Gemini Pro 3.1</bdi> و<bdi dir="ltr" lang="en">Grok 4.5</bdi> و<bdi dir="ltr" lang="en">Qwen</bdi>،
                مع بحث على الويب و11 نموذج صور. بدّل بينها بحرّية في أثناء المحادثة.
              </p>
            </div>
            <div className="mkt-card">
              <span className="mkt-card-ic">{MktIcon.globe}</span>
              <h3 className="mkt-h3">الويب وسطح المكتب</h3>
              <p>
                المنتج نفسه في المتصفّح وفي تطبيق أصلي لـ <bdi dir="ltr" lang="en">Windows</bdi>: نافذة خاصة بلا
                واجهة متصفّح، تتبع سمة جهازك وتحدّث نفسها تلقائيًّا.{" "}
                <Link href="/download" hrefLang="en" style={{ color: "var(--cyan)" }}>
                  نزّل التطبيق
                </Link>
                .
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ── تعمّق في الميزات ─────────────────────────────────────────── */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">كيف يعمل</span>
            <h2 className="mkt-h2">مبنيّ لإنجاز عمل حقيقي، من البداية إلى النهاية</h2>
            <p className="mkt-sub">
              ابدأ بالمخرَج الذي تريده: عرضًا تقديميًّا، أو تقرير بحث معمّق، أو
              مشروعًا مؤسَّسًا على ملفاتك، أو <bdi dir="ltr" lang="en">Artifact</bdi> يُعرض حيًّا. النماذج الثلاثة
              عشر أداة تحت ذلك، لا الغاية منه.
            </p>
          </div>

          <div className="mkt-rows" style={{ marginTop: 44 }}>
            {/* العروض التقديمية */}
            <div className="mkt-row">
              <div>
                <h3 className="mkt-h3" style={{ fontSize: "clamp(20px, 4.5vw, 26px)" }}>
                  عرض تقديمي كامل، قابل للتحرير حرفًا حرفًا
                </h3>
                <p className="mkt-sub" style={{ marginTop: 12 }}>
                  صِف الفكرة فيبني <bdi dir="ltr" lang="en">Poly AI Assistant</bdi> العرض كاملًا: شرائح حقيقية بنصوص
                  حقيقية وعناصر يمكنك تحريكها وتحريرها، لا صورة مسطّحة تعيد رسمها
                  في مكان آخر.
                </p>
                <ul className="mkt-list">
                  <li>17 عائلة تخطيطات و110 ثيمات جاهزة</li>
                  <li>حرّر كل شريحة وعنوان ونقطة في مكانها</li>
                  <li>تصدير إلى <bdi dir="ltr" lang="en">PPTX</bdi> بأشكال ونصوص أصلية لا صور</li>
                  <li>تصدير إلى <bdi dir="ltr" lang="en">PDF</bdi> بطبقة نصّ قابلة للبحث تشمل العربية، أو إلى <bdi dir="ltr" lang="en">Markdown</bdi></li>
                </ul>
                <div className="mkt-cta-row">
                  <Link href="/signup" className="mkt-btn mkt-btn-primary mkt-btn-sm">
                    ابنِ عرضًا
                  </Link>
                  <Link href="/features/presentation" hrefLang="en" className="mkt-btn mkt-btn-ghost mkt-btn-sm">
                    افتح استوديو العروض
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

            {/* البحث المعمّق */}
            <div className="mkt-row">
              <div>
                <h3 className="mkt-h3" style={{ fontSize: "clamp(20px, 4.5vw, 26px)" }}>
                  بحث معمّق يعيد تقريرًا، لا ردَّ محادثة
                </h3>
                <p className="mkt-sub" style={{ marginTop: 12 }}>
                  فعّل مفتاح البحث المعمّق بجوار البحث على الويب، فيشغّل عدّة عمليات
                  بحث متمايزة تغطّي أسئلة فرعية ووجهات نظر مختلفة، ثم يجمعها في
                  مستند تقرؤه: ملخص تنفيذي أولًا، ثم الأقسام، ثم الخلاصة.
                </p>
                <ul className="mkt-list">
                  <li>«ملخص تنفيذي» في 3 إلى 6 جمل يضع الزبدة أولًا، ثم أقسام مرتّبة، ثم «الخلاصة»</li>
                  <li>جداول مقارنة كلّما قارن التقرير خيارات أو أدوات أو مقاييس</li>
                  <li>بعد كل ادّعاء رابط نصّه اسم نطاق المصدر، دون قائمة مصادر في الذيل</li>
                  <li>يقول أين تختلف المصادر وأين الأدلّة ناقصة، بأرقام وتواريخ</li>
                  <li>3 أرصدة للدور الواحد مقابل رصيد واحد للمحادثة العادية، ويتطلّب تسجيل الدخول</li>
                </ul>
                <div className="mkt-cta-row">
                  <Link href="/ar/deep-research" className="mkt-btn mkt-btn-primary mkt-btn-sm">
                    كيف يعمل البحث المعمّق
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
                    <span className="mkt-chip mkt-chip--on">بحث معمّق</span>
                    <span className="mkt-chip mkt-chip--on">بحث الويب</span>
                  </div>
                  <div className="mkt-bubble">
                    <span className="mkt-line mkt-line--accent" style={{ width: "52%" }} />
                    <span className="mkt-line" style={{ width: "94%" }} />
                    <span className="mkt-line" style={{ width: "86%" }} />
                  </div>
                  <div className="mkt-mini-table">
                    <span>الخيار</span>
                    <span>الكلفة</span>
                    <span>أ</span>
                    <span>20$</span>
                    <span>ب</span>
                    <span>167$</span>
                  </div>
                  <div className="mkt-chip-row">
                    <span className="mkt-chip">example.com</span>
                    <span className="mkt-chip">who.int</span>
                    <span className="mkt-chip">oecd.org</span>
                  </div>
                </div>
              </div>
            </div>

            {/* المشاريع Projects */}
            <div className="mkt-row">
              <div>
                <h3 className="mkt-h3" style={{ fontSize: "clamp(20px, 4.5vw, 26px)" }}>
                  المشاريع <bdi dir="ltr" lang="en">Projects</bdi> تُبقي الذكاء الاصطناعي في السياق
                </h3>
                <p className="mkt-sub" style={{ marginTop: 12 }}>
                  نظّم عملك في مشاريع <bdi dir="ltr" lang="en">Projects</bdi>، وهي مساحات مشاريع تتذكّر. أضِف ملفاتك
                  فيؤسّس المشروع إجاباته على مستنداتك مع استشهادات، فتطابق كل
                  إجابة طريقة عملك.
                </p>
                <ul className="mkt-list">
                  <li>تعليمات مخصّصة لكل مشروع كي تطابق الإجابات سير عملك</li>
                  <li>الملفات المرفوعة مؤسَّسة على <bdi dir="ltr" lang="en">RAG</bdi>، فتستشهد الإجابات بمستنداتك</li>
                  <li>حتى 100 ميغابايت للملف الواحد و50 ملفًّا في المشروع</li>
                  <li>ذاكرة دائمة تحمل السياق عبر كل محادثة، ونموذج افتراضي مثبّت</li>
                </ul>
                <div className="mkt-cta-row">
                  <Link href="/signup" className="mkt-btn mkt-btn-primary mkt-btn-sm">
                    أنشئ مشروعًا
                  </Link>
                </div>
              </div>
              <div className="mkt-row-media">
                <div className="mkt-mock" aria-hidden="true">
                  <div className="mkt-mock-row" style={{ justifyContent: "space-between" }}>
                    <strong style={{ fontSize: 14 }}>مشروع إطلاق الربع الثالث</strong>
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
                <h3 className="mkt-h3" style={{ fontSize: "clamp(20px, 4.5vw, 26px)" }}>
                  <bdi dir="ltr" lang="en">Artifacts</bdi> تُعرض حيّة، وتُحفظ بسجلّ نسخ
                </h3>
                <p className="mkt-sub" style={{ marginTop: 12 }}>
                  حين يكتب النموذج صفحة أو رسمًا أو مستندًا أو شيفرة، لا يبقى ذلك
                  نصًّا في المحادثة: يُعرض حيًّا أمامك. احفظه فيصير له اسم وتاريخ
                  ورابط.
                </p>
                <ul className="mkt-list">
                  <li><bdi dir="ltr" lang="en">HTML</bdi> و<bdi dir="ltr" lang="en">SVG</bdi> ومستندات وشيفرة، كلّها تُعرض داخل المحادثة</li>
                  <li>سجلّ نسخ يُضاف إليه ولا يُمحى منه، فالعودة إلى نسخة قديمة لا تفقدك الأحدث</li>
                  <li>رابط مشاركة عامّ اختياري، وسحبه يُبطل كل نسخة من الرابط فورًا</li>
                </ul>
                <div className="mkt-cta-row">
                  <Link href="/signup" className="mkt-btn mkt-btn-primary mkt-btn-sm">
                    جرّب <bdi dir="ltr" lang="en">Artifacts</bdi>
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
                    <span className="mkt-line" style={{ width: "62%" }} />
                    <span className="mkt-line mkt-line--accent" style={{ width: "40%" }} />
                  </div>
                  <div className="mkt-chip-row">
                    <span className="mkt-chip mkt-chip--on">HTML</span>
                    <span className="mkt-chip">SVG</span>
                    <span className="mkt-chip">v3</span>
                    <span className="mkt-chip">رابط مشاركة</span>
                  </div>
                </div>
              </div>
            </div>

            {/* المحادثة متعددة النماذج */}
            <div className="mkt-row">
              <div>
                <h3 className="mkt-h3" style={{ fontSize: "clamp(20px, 4.5vw, 26px)" }}>
                  10 نماذج نصّية، على رصيد <bdi dir="ltr" lang="en">credits</bdi> مشترك واحد
                </h3>
                <p className="mkt-sub" style={{ marginTop: 12 }}>
                  توقّف عن التنقّل بين الاشتراكات وعلامات تبويب المتصفح.
                  يضع <bdi dir="ltr" lang="en">Poly AI Assistant</bdi> 10 نماذج نصّية رائدًا خلف كل إمكانية، فتختار
                  أفضل عقل لكل مهمة وتبدّل بحرّية دون فقدان السياق.
                </p>
                <ul className="mkt-list">
                  <li>
                    <bdi dir="ltr" lang="en">Claude Opus 5</bdi> و<bdi dir="ltr" lang="en">Claude Sonnet 5</bdi> و<bdi dir="ltr" lang="en">GPT 5.6 Sol</bdi> و<bdi dir="ltr" lang="en">GPT 5.6 Terra</bdi> و<bdi dir="ltr" lang="en">GPT 5.6 Luna</bdi> و<bdi dir="ltr" lang="en">Gemini
                    Pro 3.1</bdi> و<bdi dir="ltr" lang="en">Grok 4.5</bdi> و<bdi dir="ltr" lang="en">Qwen 3.7 Flash</bdi> و<bdi dir="ltr" lang="en">Qwen 3.7 Plus</bdi> و<bdi dir="ltr" lang="en">Qwen 3.8 Max</bdi> و<bdi dir="ltr" lang="en">Qwen 3.7 Plus</bdi>
                  </li>
                  <li>بحث على الويب مدمج في المحادثة، والبحث المعمّق على بعد مفتاح واحد</li>
                  <li>إجابات مرفقة باستشهادات قابلة للتحقّق</li>
                  <li>مخرجات مهيكلة فاخرة ومتّسقة، جداول وكود</li>
                </ul>
                <div className="mkt-cta-row">
                  <Link href="/signup" className="mkt-btn mkt-btn-primary mkt-btn-sm">
                    جرّب المحادثة متعددة النماذج
                  </Link>
                  <Link href="/ar/models" className="mkt-btn mkt-btn-ghost mkt-btn-sm">
                    تصفّح النماذج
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
                    لخّص هذا التقرير واستشهد بالمصدر.
                  </div>
                  <div className="mkt-bubble">
                    <span className="mkt-line" style={{ width: "90%" }} />
                    <span className="mkt-line" style={{ width: "78%" }} />
                    <span className="mkt-line mkt-line--accent" style={{ width: "44%" }} />
                  </div>
                </div>
              </div>
            </div>

            {/* الصور */}
            <div className="mkt-row">
              <div>
                <h3 className="mkt-h3" style={{ fontSize: "clamp(20px, 4.5vw, 26px)" }}>
                  أنشئ الصور
                </h3>
                <p className="mkt-sub" style={{ marginTop: 12 }}>
                  تجاوَز النصوص. حوّل الأمر إلى صورة عبر 11 نموذج صور، كل ذلك في
                  المساحة نفسها.
                </p>
                <ul className="mkt-list">
                  <li>توليد الصور عبر <bdi dir="ltr" lang="en">GPT Image 2</bdi> و<bdi dir="ltr" lang="en">Qwen Image 2.0 Pro</bdi> و<bdi dir="ltr" lang="en">Wan</bdi></li>
                </ul>
                <div className="mkt-cta-row">
                  <Link href="/signup" className="mkt-btn mkt-btn-primary mkt-btn-sm">
                    ابدأ الإنشاء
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
                    <span className="mkt-chip mkt-chip--on">صورة</span>
                  </div>
                </div>
              </div>
            </div>

            {/* الويب وسطح المكتب */}
            <div className="mkt-row">
              <div>
                <h3 className="mkt-h3" style={{ fontSize: "clamp(20px, 4.5vw, 26px)" }}>
                  في المتصفّح، وفي نافذة خاصة على <bdi dir="ltr" lang="en">Windows</bdi>
                </h3>
                <p className="mkt-sub" style={{ marginTop: 12 }}>
                  مساحة العمل نفسها في الحالتين، بالحساب نفسه والمحادثات نفسها.
                  تطبيق سطح المكتب يحمّل <bdi dir="ltr" lang="en">polyaiassistant.com</bdi> مباشرةً، فما يصدر اليوم يصلك
                  اليوم دون انتظار تحديث.
                </p>
                <ul className="mkt-list">
                  <li>تطبيق أصلي لـ <bdi dir="ltr" lang="en">Windows</bdi> بمثبِّت بنقرة واحدة</li>
                  <li>نافذة بلا واجهة متصفّح، بشريط عنوان خاصّ يتبع سمة جهازك</li>
                  <li>تحديث تلقائي في الخلفية، ونسخة واحدة تعمل مهما فتحت الروابط</li>
                </ul>
                <div className="mkt-cta-row">
                  <Link href="/download" hrefLang="en" className="mkt-btn mkt-btn-primary mkt-btn-sm">
                    نزّل تطبيق سطح المكتب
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
                    <span className="mkt-line" style={{ width: "92%" }} />
                    <span className="mkt-line" style={{ width: "74%" }} />
                  </div>
                  <div className="mkt-chip-row">
                    <span className="mkt-chip mkt-chip--on">Windows</span>
                    <span className="mkt-chip">تحديث تلقائي</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── الأسئلة الشائعة ───────────────────────────────────────────── */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">الأسئلة الشائعة</span>
            <h2 className="mkt-h2">أسئلة، مُجابة</h2>
            <p className="mkt-sub">
              الأساسيات حول الإمكانات الأربع والنماذج والأسعار وتطبيق سطح
              المكتب. اطّلع على الخطط الكاملة في{" "}
              <Link href="/ar/pricing" style={{ color: "var(--cyan)" }}>
                صفحة الأسعار
              </Link>
              .
            </p>
          </div>

          {/* بنية إلزامية لكل عنصر أسئلة شائعة، وليست تفضيلًا تنسيقيًّا:
              • ‏.mkt-faq-item > summary هو display:flex + justify-content:space-between،
                و‏.mkt-faq-item > div هو display:grid + grid-template-rows:0fr.
              • الشبكة/المرونة تُحوِّل كل عنصر مضمّن (‏<bdi> مثلًا) إلى عنصر مستقلّ،
                وتلفّ كل مقطع نصّي عارٍ في عنصر مجهول، ثم توزّعها على صفوف/خانات
                منفصلة. كل إجابة عربية هنا تحتوي عدّة <bdi> بين مقاطع نصّية، فكان
                السؤال يُقرأ ثلاث قطع متباعدة («ما هو» يمينًا، ‏Poly AI Assistant وسطًا،
                «؟» يسارًا)، وكانت الإجابة تتفتّت إلى ستّة صفوف بعرض كامل
                (grid-template-rows مقيسة: 27.75px 55.5px 27.75px … بارتفاع 212px)،
                كما تعطّلت حركة الفتح/الإغلاق لأن الصفّ المتحرّك (0fr/1fr) هو الأول فقط.
              • القاعدة: أعطِ summary عنصرًا واحدًا فقط (‏<span>) إلى جانب زرّ «+»
                الذي هو ::after، وأعطِ div الإجابة عنصرًا واحدًا فقط (‏<p>). وهو ما
                تفترضه marketing.css أصلًا في `.mkt-faq-item > div > *`.
              • ‏<p> يحمل margin:0 لأن المشروع لا يستخدم CSS reset، فهامش UA
                الافتراضي (1em) كان سيفتح فجوة داخل لوحة الإجابة. */}
          <div className="mkt-faq" style={{ marginTop: 32 }}>
            <details className="mkt-faq-item">
              <summary><span>ما هو <bdi dir="ltr" lang="en">Poly AI Assistant</bdi>؟</span></summary>
              <div>
                <p style={{ margin: 0 }}>
                  <bdi dir="ltr" lang="en">Poly AI Assistant</bdi> مساعد ذكاء اصطناعي واحد يقوم على أربع
                  إمكانات: عروض تقديمية كاملة قابلة للتحرير، وبحث معمّق يعيد تقريرًا
                  مهيكلًا باستشهادات داخل النصّ، و<bdi dir="ltr" lang="en">Projects</bdi> تؤسّس كل مشروع على ملفاته
                  وتعليماته وذاكرته، و<bdi dir="ltr" lang="en">Artifacts</bdi> تُعرض حيّة وتُشارَك برابط. إلى جانبها
                  تحادِث 10 نماذج نصّية وتولّد الصور. تعمل كلّها على رصيد <bdi dir="ltr" lang="en">credits</bdi> شهري
                  مشترك واحد، على الويب وعلى تطبيق سطح المكتب لـ <bdi dir="ltr" lang="en">Windows</bdi>.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary><span>كيف تعمل العروض التقديمية في <bdi dir="ltr" lang="en">Poly AI Assistant</bdi>؟</span></summary>
              <div>
                <p style={{ margin: 0 }}>
                  صِف الفكرة فتحصل على عرض كامل قابل للتحرير: شرائح حقيقية بنصوص
                  حقيقية لا صورًا. حرّر كل شريحة وتخطيط في مكانه، واختر من 17 عائلة
                  تخطيطات و110 ثيمات، ثم صدّر إلى <bdi dir="ltr" lang="en">PPTX</bdi> بأشكال ونصوص أصلية، أو
                  إلى <bdi dir="ltr" lang="en">PDF</bdi> بطبقة نصّ قابلة للبحث تشمل العربية، أو إلى <bdi dir="ltr" lang="en">Markdown</bdi>.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary><span>ما هو البحث المعمّق؟</span></summary>
              <div>
                <p style={{ margin: 0 }}>
                  مفتاح في صندوق الكتابة بجوار البحث على الويب، وتفعيله يُفعّل البحث
                  على الويب تلقائيًّا. يشغّل عدّة عمليات بحث متمايزة تغطّي أسئلة فرعية
                  ووجهات نظر مختلفة قبل أن يبدأ الكتابة، ثم يعيد تقريرًا مهيكلًا لا
                  ردَّ محادثة: عنوان، و«ملخص تنفيذي» في 3 إلى 6 جمل، وأقسام مرتّبة
                  منطقيًّا، و«الخلاصة». يستخدم جداول مقارنة كلّما قارن خيارات أو أدوات
                  أو مقاييس، ويضع بعد كل ادّعاء رابطًا نصّه اسم نطاق المصدر مباشرةً بدل
                  قائمة مصادر في الذيل. يكلّف الدور الواحد 3 أرصدة مقابل رصيد واحد لدور
                  المحادثة العادي، ويتطلّب تسجيل الدخول. التفاصيل في{" "}
                  <Link href="/ar/deep-research" style={{ color: "var(--cyan)" }}>صفحة البحث المعمّق</Link>.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary><span>ما هي <bdi dir="ltr" lang="en">Artifacts</bdi>؟</span></summary>
              <div>
                <p style={{ margin: 0 }}>
                  <bdi dir="ltr" lang="en">Artifacts</bdi> مخرجات يكتبها النموذج بصيغة <bdi dir="ltr" lang="en">HTML</bdi> أو <bdi dir="ltr" lang="en">SVG</bdi> أو مستند أو
                  شيفرة، وتُعرض حيّة داخل المحادثة بدل أن تبقى نصًّا. احفظ الـ <bdi dir="ltr" lang="en">Artifact</bdi> فيحصل
                  على سجلّ نسخ يُضاف إليه ولا يُمحى منه، فتعود إلى أي نسخة سابقة دون أن
                  تفقد ما بعدها، ويمكنك منحه رابط مشاركة عامًّا اختياريًّا وسحبه متى شئت.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary><span>هل يتوفّر <bdi dir="ltr" lang="en">Poly AI Assistant</bdi> كتطبيق سطح مكتب؟</span></summary>
              <div>
                <p style={{ margin: 0 }}>
                  نعم. يتوفّر تطبيق سطح مكتب أصلي لـ <bdi dir="ltr" lang="en">Windows</bdi> تنزّله من{" "}
                  <Link href="/download" hrefLang="en" style={{ color: "var(--cyan)" }}>صفحة التحميل</Link>{" "}
                  بمثبِّت بنقرة واحدة لكل مستخدم. يفتح مساحة العمل في نافذة خاصة بلا
                  واجهة متصفّح وبشريط عنوان يتبع سمة جهازك، ويحمّل <bdi dir="ltr" lang="en">polyaiassistant.com</bdi> مباشرةً
                  فيبقى محدَّثًا دائمًا دون خطوة تحديث قبل الاستخدام، ويحدّث نفسه
                  تلقائيًّا. حسابك ومحادثاتك هي نفسها في الويب وفي التطبيق.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary><span>ما هي نماذج الذكاء الاصطناعي التي يمكنني استخدامها في <bdi dir="ltr" lang="en">Poly AI Assistant</bdi>؟</span></summary>
              <div>
                <p style={{ margin: 0 }}>
                  يمكنك محادثة 10 نماذج نصّية رائدًا في مكان واحد: <bdi dir="ltr" lang="en">Claude Opus 5</bdi> و<bdi dir="ltr" lang="en">Claude Sonnet 5</bdi> من <bdi dir="ltr" lang="en">Anthropic</bdi>،
                  و<bdi dir="ltr" lang="en">GPT 5.6 Sol</bdi> و<bdi dir="ltr" lang="en">GPT 5.6 Terra</bdi> و<bdi dir="ltr" lang="en">GPT 5.6 Luna</bdi> من <bdi dir="ltr" lang="en">OpenAI</bdi>،
                  و<bdi dir="ltr" lang="en">Gemini Pro 3.1</bdi> من <bdi dir="ltr" lang="en">Google</bdi>، و<bdi dir="ltr" lang="en">Grok 4.5</bdi> من <bdi dir="ltr" lang="en">xAI</bdi>،
                  و<bdi dir="ltr" lang="en">Qwen 3.7 Flash</bdi> و<bdi dir="ltr" lang="en">Qwen 3.7 Plus</bdi> و<bdi dir="ltr" lang="en">Qwen 3.8 Max</bdi> من <bdi dir="ltr" lang="en">Alibaba</bdi>،
                   بدّل بحرّية في أثناء
                  المحادثة لتستخدم دائمًا النموذج المناسب للمهمة، وكل ذلك من
                  رصيد <bdi dir="ltr" lang="en">credits</bdi> مشترك واحد.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary><span>هل استخدام <bdi dir="ltr" lang="en">Poly AI Assistant</bdi> مجاني؟</span></summary>
              <div>
                <p style={{ margin: 0 }}>
                  نعم. تتضمن الخطة المجانية 200 رصيد شهري وبدون بطاقة ائتمان، فتجرّب
                  العروض والبحث المعمّق و<bdi dir="ltr" lang="en">Projects</bdi> و<bdi dir="ltr" lang="en">Artifacts</bdi> بلا تكلفة. وعندما تحتاج
                  المزيد، تبدأ الخطط المدفوعة من <bdi dir="ltr" lang="en">Pro</bdi> بسعر <bdi dir="ltr" lang="en">20$</bdi> شهريًا مع 1,000 رصيد، وصولًا
                  إلى <bdi dir="ltr" lang="en">Max</bdi> بسعر <bdi dir="ltr" lang="en">167$</bdi> شهريًا مع 8,350 رصيدًا، مع فتح الطبقات
                  الأعلى لمزيد من النماذج الأقوى مثل <bdi dir="ltr" lang="en">Claude Opus 5</bdi> و<bdi dir="ltr" lang="en">GPT 5.6 Luna</bdi> ومولّدات الصور.
                  قارن الخطط في{" "}
                  <Link href="/ar/pricing" style={{ color: "var(--cyan)" }}>صفحة الأسعار</Link>.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary><span>ماذا يمكنني أن أنشئ إلى جانب المحادثة؟</span></summary>
              <div>
                <p style={{ margin: 0 }}>
                  عروضًا تقديمية كاملة قابلة للتحرير تُصدَّر إلى <bdi dir="ltr" lang="en">PPTX</bdi> أو <bdi dir="ltr" lang="en">PDF</bdi> أو <bdi dir="ltr" lang="en">Markdown</bdi>،
                  وتقارير بحث معمّق موثَّقة بالمصادر، و<bdi dir="ltr" lang="en">Artifacts</bdi> تُعرض حيّة وتُشارَك برابط،
                  وصورًا عبر 11 نموذج صور منها <bdi dir="ltr" lang="en">GPT Image 2</bdi> و<bdi dir="ltr" lang="en">Qwen Image 2.0 Pro</bdi> و<bdi dir="ltr" lang="en">Wan</bdi>.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary><span>ما هي <bdi dir="ltr" lang="en">Projects</bdi>؟</span></summary>
              <div>
                <p style={{ margin: 0 }}>
                  <bdi dir="ltr" lang="en">Projects</bdi> مساحات عمل لكل مشروع على حدة. لكل مشروع تعليماته
                  المخصّصة، وملفات مرفوعة تؤسَّس عليها الإجابات بتقنية <bdi dir="ltr" lang="en">RAG</bdi> فتستشهد
                  بمستنداتك، وذاكرة دائمة تحمل السياق عبر كل محادثة، ونموذج افتراضي
                  مثبّت. ارفع حتى 100 ميغابايت للملف الواحد و50 ملفًّا في المشروع،
                  وكل إجابة داخل المشروع مؤسَّسة عليها.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary><span>هل يدعم <bdi dir="ltr" lang="en">Poly AI Assistant</bdi> اللغة العربية؟</span></summary>
              <div>
                <p style={{ margin: 0 }}>
                  نعم. الواجهة كلّها متاحة بالعربية والإنجليزية مع دعم كامل للكتابة
                  من اليمين إلى اليسار، والإمكانات نفسها تعمل باللغتين: تصدير <bdi dir="ltr" lang="en">PDF</bdi> للعروض
                  يحمل طبقة نصّ عربي قابلة للبحث، وتقرير البحث المعمّق بالعربية يفتح
                  بـ«ملخص تنفيذي» وينتهي بـ«الخلاصة».
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary><span>هل بياناتي خاصة؟</span></summary>
              <div>
                <p style={{ margin: 0 }}>
                  يضع <bdi dir="ltr" lang="en">Poly AI Assistant</bdi> الخصوصية أولًا: بياناتك تبقى ملكك. تعيش الملفات
                  والذاكرة داخل مشاريعك <bdi dir="ltr" lang="en">Projects</bdi> الخاصة، ورابط مشاركة الـ <bdi dir="ltr" lang="en">Artifact</bdi> لا
                  يوجد إلا إن أنشأته أنت وينتهي لحظة سحبك له، ويعيد البحث المعمّق
                  مصدرًا بعد كل ادّعاء لتتحقّق منه بنفسك.
                </p>
              </div>
            </details>
          </div>
        </div>
      </section>

      {/* ── شريط الدعوة النهائي ───────────────────────────────────────── */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-cta-band">
            <h2 className="mkt-h2">ابدأ البناء بمساعد ذكاء اصطناعي واحد</h2>
            <p className="mkt-sub" style={{ marginInline: "auto" }}>
              ابنِ عرضك الأول، وشغّل بحثًا معمّقًا، وأسّس مشروعًا على ملفاتك،
              مجانًا للبدء، على الويب أو على تطبيق سطح المكتب.
            </p>
            <div className="mkt-cta-row">
              <Link href="/signup" className="mkt-btn mkt-btn-primary">
                ابدأ مجانًا
              </Link>
              <Link href="/ar/pricing" className="mkt-btn mkt-btn-ghost">
                قارن الخطط
              </Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
