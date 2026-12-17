import type { Metadata } from "next";
import Link from "next/link";
import { MktIcon } from "../../(marketing)/mkt-icons";

export const metadata: Metadata = {
  // العنوان وحده يمرّ عبر قالب layout.tsx («%s · Poly AI Assistant»)، فالحدّ العملي
  // للعنوان هنا نحو 48 حرفًا كي يبقى المجموع تحت ~60 حرفًا فلا يُقتطع.
  title: "البحث المعمّق: تقرير مُوثَّق لا ردّ محادثة",
  description:
    // حدّ مقتطف نتائج البحث نحو 155 حرفًا. اسم المنتج يظهر مرّة واحدة، والبقية
    // وصف لما يخرج به البحث المعمّق فعلًا: بنية التقرير والاستشهادات والمنصّات.
    "فعّل البحث المعمّق فيجري Poly AI Assistant عدّة عمليات بحث ثم يكتب تقريرًا مهيكلًا: ملخص تنفيذي، وجداول مقارنة، واستشهادات داخل النص. على الويب وعلى Windows.",
  alternates: {
    canonical: "/ar/deep-research",
    languages: {
      ar: "/ar/deep-research",
      en: "/deep-research",
      "x-default": "/deep-research",
    },
  },
  openGraph: {
    title: "البحث المعمّق في Poly AI Assistant: تقرير بحثي مُوثَّق",
    description:
      "عدّة عمليات بحث متمايزة، ثم تقرير مهيكل بملخص تنفيذي وجداول مقارنة واستشهادات داخل النص. من صندوق المحادثة نفسه، على الويب وعلى Windows.",
    url: "https://polyaiassistant.com/ar/deep-research",
    type: "website",
    locale: "ar_AR",
    alternateLocale: ["en_US"],
  },
  twitter: {
    card: "summary_large_image",
    title: "البحث المعمّق في Poly AI Assistant: تقرير بحثي مُوثَّق",
    description:
      "زرّ واحد في صندوق المحادثة يحوّل السؤال إلى تقرير مهيكل: ملخص تنفيذي، وجداول مقارنة، واستشهادات داخل النص.",
  },
};

const SCHEMA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "الرئيسية", item: "https://polyaiassistant.com/" },
        { "@type": "ListItem", position: 2, name: "المنتج", item: "https://polyaiassistant.com/ar/product" },
        {
          "@type": "ListItem",
          position: 3,
          name: "البحث المعمّق",
          item: "https://polyaiassistant.com/ar/deep-research",
        },
      ],
    },
    {
      "@type": "WebPage",
      "@id": "https://polyaiassistant.com/ar/deep-research#webpage",
      url: "https://polyaiassistant.com/ar/deep-research",
      name: "البحث المعمّق في Poly AI Assistant",
      inLanguage: "ar",
      description:
        "البحث المعمّق زرّ في صندوق المحادثة يشغّل عدّة عمليات بحث متمايزة قبل الكتابة، ثم يخرج بتقرير مهيكل: عنوان، وملخص تنفيذي، وأقسام مرتّبة، وخلاصة، مع جداول مقارنة واستشهادات داخل النص.",
    },
    {
      "@type": "FAQPage",
      inLanguage: "ar",
      mainEntity: [
        {
          "@type": "Question",
          name: "ما هو البحث المعمّق في Poly AI Assistant؟",
          acceptedAnswer: {
            "@type": "Answer",
            text: "البحث المعمّق زرّ في صندوق المحادثة إلى جوار البحث على الويب. عند تشغيله يجري النموذج عدّة عمليات بحث متمايزة تغطّي أسئلة فرعية ووجهات نظر مختلفة قبل أن يبدأ الكتابة، ثم يجمع ما وجده في تقرير واحد مهيكل بدل ردّ محادثة عابر.",
          },
        },
        {
          "@type": "Question",
          name: "كيف يبدو التقرير الذي يخرج به؟",
          acceptedAnswer: {
            "@type": "Answer",
            text: "بنية ثابتة: عنوان التقرير، ثم قسم «ملخص تنفيذي» من 3 إلى 6 جُمل يضع الخلاصة أولًا، ثم متن مقسّم إلى أقسام مرتّبة منطقيًّا، ثم قسم «الخلاصة». وحين تجري مقارنة بين خيارات أو أدوات أو مزوّدين أو مؤشرات، تأتي المقارنة في جدول لا في فقرة.",
          },
        },
        {
          "@type": "Question",
          name: "كم يكلّف الدور الواحد من البحث المعمّق؟",
          acceptedAnswer: {
            "@type": "Answer",
            text: "3 نقاط من رصيد credits للدور الواحد، مقابل نقطة واحدة للمحادثة العادية. الرصيد نفسه المشترك عبر المحادثة والصور والعروض التقديمية، بلا اشتراك منفصل: الخطة المجانية 200 رصيد شهريًا، وPro بسعر 20$ شهريًا مع 1,000 رصيد، وMax بسعر 167$ شهريًا مع 8,350 رصيدًا.",
          },
        },
        {
          "@type": "Question",
          name: "هل أحتاج حسابًا لاستخدامه؟",
          acceptedAnswer: {
            "@type": "Answer",
            text: "نعم. البحث المعمّق ميزة لأصحاب الحسابات، والزائر غير المسجَّل يجده مُطفأً. إنشاء الحساب مجاني ويأتي بـ 200 رصيد شهريًا بلا بطاقة ائتمان.",
          },
        },
        {
          "@type": "Question",
          name: "كيف تُعرض المصادر؟",
          acceptedAnswer: {
            "@type": "Answer",
            text: "كل ادّعاء واقعي مُستشهَد له داخل النص مباشرةً بعده، برابط نصّه اسم النطاق المجرّد للمصدر. لا توجد قائمة «المصادر» في ذيل التقرير عن قصد، فالمصدر يقف عند الجملة التي جاء منها لا بعد صفحتين.",
          },
        },
        {
          "@type": "Question",
          name: "هل يعمل بالعربية؟",
          acceptedAnswer: {
            "@type": "Answer",
            text: "نعم، ويكتب التقرير بالعربية كاملًا بأقسام عربية الاسم: «ملخص تنفيذي» و«الخلاصة»، بتخطيط من اليمين إلى اليسار، مع إبقاء الروابط وأسماء المنتجات في صورتها الأصلية.",
          },
        },
        {
          "@type": "Question",
          name: "أين يمكنني تشغيله؟",
          acceptedAnswer: {
            "@type": "Answer",
            text: "على الويب في polyaiassistant.com، وفي تطبيق سطح المكتب لنظام Windows الذي يفتح مساحة العمل نفسها في نافذة مستقلّة ويحدّث نفسه تلقائيًّا. التنزيل من صفحة /download.",
          },
        },
      ],
    },
  ],
};

export default function ArabicDeepResearchPage() {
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
            <span className="mkt-eyebrow">البحث المعمّق · داخل مساحة العمل</span>
            <h1 className="mkt-h1">تقرير بحثي مُحكم، من صندوق المحادثة نفسه</h1>
            <p className="mkt-lede">
              شغّل البحث المعمّق، فيجري <bdi dir="ltr" lang="en">Poly AI Assistant</bdi> عدّة عمليات بحث
              متمايزة تغطّي أسئلة فرعية ووجهات نظر مختلفة قبل أن يكتب حرفًا واحدًا،
              ثم يجمعها في تقرير مهيكل: عنوان، و«ملخص تنفيذي» يضع الخلاصة أولًا،
              وأقسام مرتّبة، و«الخلاصة».
            </p>
            <div className="mkt-cta-row">
              <Link href="/signup" className="mkt-btn mkt-btn-primary">
                ابدأ بحثًا معمّقًا
              </Link>
              <Link href="/ar/product" className="mkt-btn mkt-btn-ghost">
                نظرة عامة على المنتج
              </Link>
            </div>
            <p className="mkt-trust">
              زرّ واحد بجوار البحث على الويب · 3 نقاط من الرصيد للدور الواحد ·
              على الويب وفي تطبيق <bdi dir="ltr" lang="en">Windows</bdi>
            </p>
          </div>

          {/* البرهان في البطل: موك-أب للتقرير نفسه، لا لصندوق المحادثة، لأن
              المخرَج هو الادّعاء الأساسي للصفحة. */}
          <div className="mkt-hero-visual">
            <div className="mkt-frame">
              <div className="mkt-mock" aria-hidden="true">
                <div className="mkt-mock-bar">
                  <span className="mkt-dot" />
                  <span className="mkt-dot" />
                  <span className="mkt-dot" />
                </div>
                <div className="mkt-chip-row">
                  <span className="mkt-chip mkt-chip--on">بحث معمّق</span>
                  <span className="mkt-chip">بحث على الويب</span>
                </div>
                <div className="mkt-mock-row" style={{ justifyContent: "space-between" }}>
                  <strong style={{ fontSize: 14 }}>سوق تخزين الطاقة في الخليج</strong>
                </div>
                <div className="mkt-bubble">
                  <span className="mkt-line" style={{ width: "42%" }} />
                  <span className="mkt-line" style={{ width: "92%" }} />
                  <span className="mkt-line" style={{ width: "76%" }} />
                  <span className="mkt-line mkt-line--accent" style={{ width: "34%" }} />
                </div>
                <div className="mkt-mini-table" style={{ marginTop: 10 }}>
                  <span>المزوّد</span>
                  <span>الكلفة لكل كيلوواط/ساعة</span>
                  <span>المزوّد أ</span>
                  <span>132$</span>
                  <span>المزوّد ب</span>
                  <span>149$</span>
                </div>
              </div>
            </div>
          </div>

          {/* أقراص تلخّص عقد المخرَج، قرب الادّعاء مباشرةً. */}
          <div className="mkt-security-row" data-reveal>
            <span className="mkt-security-pill">ملخص تنفيذي أولًا</span>
            <span className="mkt-security-pill">جداول مقارنة</span>
            <span className="mkt-security-pill">استشهاد بعد كل ادّعاء</span>
            <span className="mkt-security-pill">بلا قائمة مصادر في الذيل</span>
          </div>
        </div>
      </section>

      {/* ── شريط الإحصاءات ───────────────────────────────────────────── */}
      <section className="mkt-section mkt-section--tight">
        <div className="mkt-wrap">
          <div className="mkt-stats" data-reveal>
            <div className="mkt-stat">
              <div className="mkt-stat-n">3</div>
              <div className="mkt-stat-l">نقاط رصيد للدور الواحد</div>
            </div>
            <div className="mkt-stat">
              <div className="mkt-stat-n">4</div>
              <div className="mkt-stat-l">أقسام ثابتة في كل تقرير</div>
            </div>
            <div className="mkt-stat">
              <div className="mkt-stat-n">13</div>
              <div className="mkt-stat-l">نموذجًا نصّيًّا تختار بينها</div>
            </div>
            <div className="mkt-stat">
              <div className="mkt-stat-n">0</div>
              <div className="mkt-stat-l">قوائم مصادر في الذيل</div>
            </div>
          </div>
        </div>
      </section>

      {/* ── ماذا يفعل ────────────────────────────────────────────────── */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">ما الذي يتغيّر حين تشغّله</span>
            <h2 className="mkt-h2">من إجابة سريعة إلى مستند يمكن الاعتماد عليه</h2>
            <p className="mkt-sub">
              المحادثة العادية تجيبك. البحث المعمّق يبحث أولًا، ثم يقارن المصادر
              بعضها ببعض، ثم يسلّمك وثيقة مكتوبة لتُقرأ وتُشارك.
            </p>
          </div>

          <div className="mkt-grid" style={{ marginTop: 36 }}>
            <div className="mkt-card">
              <span className="mkt-card-ic">{MktIcon.research}</span>
              <h3 className="mkt-h3">بحث قبل الكتابة</h3>
              <p>
                عدّة عمليات بحث متمايزة تغطّي أسئلة فرعية ووجهات نظر وتواريخ مختلفة،
                لا استعلامًا واحدًا. تشغيل البحث المعمّق يشغّل البحث على الويب تلقائيًّا.
              </p>
            </div>
            <div className="mkt-card">
              <span className="mkt-card-ic">{MktIcon.doc}</span>
              <h3 className="mkt-h3">بنية تقرير، لا فقاعة ردّ</h3>
              <p>
                عنوان، ثم «ملخص تنفيذي» من 3 إلى 6 جُمل يضع الخلاصة أولًا، ثم متن
                بأقسام مرتّبة منطقيًّا، ثم «الخلاصة». بلا مقدّمات ولا خواتيم مجاملة.
              </p>
            </div>
            <div className="mkt-card">
              <span className="mkt-card-ic">{MktIcon.table}</span>
              <h3 className="mkt-h3">جداول للمقارنات</h3>
              <p>
                كلّما قارن التقرير خيارات أو أدوات أو مزوّدين أو مؤشرات، جاءت
                المقارنة في جدول <bdi dir="ltr" lang="en">Markdown</bdi> تقرأه بنظرة واحدة بدل فقرة تسردها سردًا.
              </p>
            </div>
            <div className="mkt-card">
              <span className="mkt-card-ic">{MktIcon.quote}</span>
              <h3 className="mkt-h3">استشهاد بعد كل ادّعاء</h3>
              <p>
                كل معلومة واقعية يتبعها رابط نصّه اسم النطاق المجرّد للمصدر، في
                موضعه من الجملة. لا قائمة مصادر في الذيل، فالمصدر عند الادّعاء لا بعده بصفحات.
              </p>
            </div>
            <div className="mkt-card">
              <span className="mkt-card-ic">{MktIcon.compass}</span>
              <h3 className="mkt-h3">مخطّط واحد عند اللزوم</h3>
              <p>
                على النماذج التي تدعمه، يجوز للتقرير أن يضمّ مخطّط <bdi dir="ltr" lang="en">Mermaid</bdi> واحدًا
                حين تكون العملية أوضح رسمًا منها كلامًا. وتحذير واحد على الأكثر، لخطر حقيقي.
              </p>
            </div>
            <div className="mkt-card">
              <span className="mkt-card-ic">{MktIcon.globe}</span>
              <h3 className="mkt-h3">تقرير عربيّ المبنى</h3>
              <p>
                يُكتب التقرير بالعربية كاملًا بأقسام عربية الاسم، «ملخص تنفيذي»
                و«الخلاصة»، بتخطيط من اليمين إلى اليسار، مع إبقاء الروابط وأسماء
                المنتجات في صورتها الأصلية.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ── تعمّق ────────────────────────────────────────────────────── */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">كيف يعمل</span>
            <h2 className="mkt-h2">زرّ واحد، ثم مستند مكتمل</h2>
            <p className="mkt-sub">
              لا مساحة منفصلة ولا اشتراك إضافي. البحث المعمّق يعيش في صندوق
              المحادثة نفسه الذي تعمل فيه كل يوم.
            </p>
          </div>

          <div className="mkt-rows" style={{ marginTop: 44 }}>
            {/* التشغيل والتكلفة */}
            <div className="mkt-row">
              <div>
                <h3 className="mkt-h3" style={{ fontSize: "clamp(20px, 4.5vw, 26px)" }}>
                  شغّله من حيث تكتب سؤالك
                </h3>
                <p className="mkt-sub" style={{ marginTop: 12 }}>
                  البحث المعمّق زرّ إلى جوار البحث على الويب. اكتب سؤالك كما تكتبه
                  عادةً، وشغّله، فيتكفّل النموذج بالباقي: يبحث، ويقارن، ويكتب.
                </p>
                <ul className="mkt-list">
                  <li>تشغيله يستلزم البحث على الويب فيُفعَّل معه تلقائيًّا</li>
                  <li>3 نقاط من رصيد <bdi dir="ltr" lang="en">credits</bdi> للدور الواحد، مقابل نقطة واحدة للمحادثة العادية</li>
                  <li>يحتاج حسابًا، والزائر غير المسجَّل يجده مُطفأً</li>
                  <li>يعمل مع 10 نماذج نصّية، فاختر العقل المناسب لموضوعك</li>
                </ul>
                <div className="mkt-cta-row">
                  <Link href="/signup" className="mkt-btn mkt-btn-primary mkt-btn-sm">
                    أنشئ حسابًا مجانيًّا
                  </Link>
                  <Link href="/ar/pricing" className="mkt-btn mkt-btn-ghost mkt-btn-sm">
                    عرض الأسعار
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
                  <div className="mkt-bubble mkt-bubble--me">
                    قارن بين مزوّدي تخزين الطاقة في الخليج بأرقام 2026.
                  </div>
                  <div className="mkt-chip-row">
                    <span className="mkt-chip mkt-chip--on">بحث معمّق</span>
                    <span className="mkt-chip mkt-chip--on">بحث على الويب</span>
                    <span className="mkt-chip">Opus 5</span>
                  </div>
                  <div className="mkt-bubble">
                    <span className="mkt-line" style={{ width: "88%" }} />
                    <span className="mkt-line" style={{ width: "70%" }} />
                    <span className="mkt-line mkt-line--accent" style={{ width: "40%" }} />
                  </div>
                </div>
              </div>
            </div>

            {/* بنية التقرير */}
            <div className="mkt-row">
              <div>
                <h3 className="mkt-h3" style={{ fontSize: "clamp(20px, 4.5vw, 26px)" }}>
                  بنية ثابتة تعرفها قبل أن تقرأ
                </h3>
                <p className="mkt-sub" style={{ marginTop: 12 }}>
                  كل تقرير يفتح بالخلاصة لا بالتمهيد، فتعرف الجواب من الأسطر الأولى
                  ثم تنزل إلى التفصيل إن أردت.
                </p>
                <ul className="mkt-list">
                  <li>عنوان التقرير في سطر واحد</li>
                  <li>«ملخص تنفيذي» من 3 إلى 6 جُمل، الجواب النهائي أولًا</li>
                  <li>متن بأقسام مرتّبة منطقيًّا، بعناوين قصيرة واصفة</li>
                  <li>«الخلاصة» في آخر التقرير</li>
                  <li>وثيقة تُقرأ، فلا لوحات تفاعلية ولا مبدّلات أوضاع</li>
                </ul>
              </div>
              <div className="mkt-row-media">
                <div className="mkt-mock" aria-hidden="true">
                  <div className="mkt-mock-file">عنوان التقرير</div>
                  <div className="mkt-mock-file" style={{ marginTop: 6 }}>ملخص تنفيذي</div>
                  <div className="mkt-mock-file" style={{ marginTop: 6 }}>السوق اليوم</div>
                  <div className="mkt-mock-file" style={{ marginTop: 6 }}>مقارنة المزوّدين</div>
                  <div className="mkt-mock-file" style={{ marginTop: 6 }}>الخلاصة</div>
                </div>
              </div>
            </div>

            {/* المصادر */}
            <div className="mkt-row">
              <div>
                <h3 className="mkt-h3" style={{ fontSize: "clamp(20px, 4.5vw, 26px)" }}>
                  كل رقم يقول من أين جاء
                </h3>
                <p className="mkt-sub" style={{ marginTop: 12 }}>
                  التقرير يجمع بين المصادر بدل تلخيصها واحدًا بعد واحد، ويقول صراحةً
                  أين تختلف، ويذكر الأرقام والتواريخ، ويعترف بما لم تُغطّه الأدلة.
                </p>
                <ul className="mkt-list">
                  <li>رابط بعد كل ادّعاء واقعي، نصّه اسم النطاق المجرّد</li>
                  <li>مصدر لكل واقعة، والمصادر المتعدّدة تتجاور عند الجملة نفسها</li>
                  <li>الصفحة المحدّدة التي جاءت منها المعلومة، لا رابط عام للموقع</li>
                  <li>بلا أرقام بين قوسين معقوفين وبلا قائمة «المصادر» في الذيل</li>
                </ul>
              </div>
              <div className="mkt-row-media">
                <div className="mkt-mock" aria-hidden="true">
                  <div className="mkt-bubble">
                    <span className="mkt-line" style={{ width: "94%" }} />
                    <span className="mkt-line" style={{ width: "62%" }} />
                  </div>
                  <div className="mkt-chip-row">
                    <span className="mkt-chip mkt-chip--on">reuters.com</span>
                    <span className="mkt-chip mkt-chip--on">irena.org</span>
                  </div>
                  <div className="mkt-bubble">
                    <span className="mkt-line" style={{ width: "80%" }} />
                    <span className="mkt-line mkt-line--accent" style={{ width: "46%" }} />
                  </div>
                  <div className="mkt-chip-row">
                    <span className="mkt-chip mkt-chip--on">bloomberg.com</span>
                  </div>
                </div>
              </div>
            </div>

            {/* أين يعمل + بقية الإمكانات */}
            <div className="mkt-row">
              <div>
                <h3 className="mkt-h3" style={{ fontSize: "clamp(20px, 4.5vw, 26px)" }}>
                  على الويب، وفي نافذة سطح المكتب
                </h3>
                <p className="mkt-sub" style={{ marginTop: 12 }}>
                  افتح <bdi dir="ltr" lang="en">polyaiassistant.com</bdi> في المتصفّح، أو ثبّت تطبيق سطح المكتب
                  لنظام <bdi dir="ltr" lang="en">Windows</bdi> فتحصل على مساحة العمل نفسها في نافذة مستقلّة
                  بلا شريط متصفّح، ويحدّث نفسه تلقائيًّا.
                </p>
                <ul className="mkt-list">
                  <li>تطبيق <bdi dir="ltr" lang="en">Windows</bdi> بمثبِّت بنقرة واحدة، ونافذة تتبع سمة نظامك</li>
                  <li>يبقى محدَّثًا دائمًا، فلا خطوة تحديث قبل الاستخدام</li>
                  <li>التقرير نفسه والحساب نفسه ورصيد <bdi dir="ltr" lang="en">credits</bdi> نفسه في الاثنين</li>
                  <li>
                    استكمل عملك في <bdi dir="ltr" lang="en">Projects</bdi> و<bdi dir="ltr" lang="en">Artifacts</bdi> والعروض التقديمية
                    من المساحة نفسها
                  </li>
                </ul>
                <div className="mkt-cta-row">
                  <Link
                    href="/download"
                    hrefLang="en"
                    lang="en"
                    className="mkt-btn mkt-btn-primary mkt-btn-sm"
                  >
                    نزّل تطبيق Windows
                  </Link>
                  <Link href="/ar/use-cases" className="mkt-btn mkt-btn-ghost mkt-btn-sm">
                    عرض حالات الاستخدام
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
                    <span className="mkt-chip mkt-chip--on">Windows</span>
                    <span className="mkt-chip">الويب</span>
                  </div>
                  <div className="mkt-bubble">
                    <span className="mkt-line" style={{ width: "86%" }} />
                    <span className="mkt-line" style={{ width: "68%" }} />
                    <span className="mkt-line mkt-line--accent" style={{ width: "36%" }} />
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
              الأساسيات حول التشغيل والتكلفة وبنية التقرير والمصادر. قارن الخطط في{" "}
              <Link href="/ar/pricing" style={{ color: "var(--cyan)" }}>
                صفحة الأسعار
              </Link>
              .
            </p>
          </div>

          {/* بنية إلزامية لكل عنصر أسئلة شائعة، وليست تفضيلًا تنسيقيًّا:
              ‏.mkt-faq-item > summary هو display:flex، و‏.mkt-faq-item > div هو
              display:grid بصفوف 0fr↔1fr. الشبكة/المرونة تحوّل كل عنصر مضمّن
              (‏<bdi> مثلًا) وكل مقطع نصّي عارٍ إلى عنصر مستقلّ، فيتفتّت السؤال
              والإجابة إلى صفوف متباعدة وتتعطّل حركة الفتح/الإغلاق لأن الصفّ
              المتحرّك هو الأول فقط. القاعدة: عنصر واحد داخل summary (‏<span>)،
              وعنصر واحد داخل div الإجابة (‏<p>)، بهامش صفر لأن المشروع بلا
              CSS reset فهامش UA الافتراضي كان سيفتح فجوة داخل اللوحة. */}
          <div className="mkt-faq" style={{ marginTop: 32 }}>
            <details className="mkt-faq-item">
              <summary><span>ما هو البحث المعمّق في <bdi dir="ltr" lang="en">Poly AI Assistant</bdi>؟</span></summary>
              <div>
                <p style={{ margin: 0 }}>
                  زرّ في صندوق المحادثة إلى جوار البحث على الويب. عند تشغيله يجري
                  النموذج عدّة عمليات بحث متمايزة تغطّي أسئلة فرعية ووجهات نظر
                  مختلفة قبل أن يبدأ الكتابة، ثم يجمع ما وجده في تقرير واحد مهيكل
                  بدل ردّ محادثة عابر.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary><span>كيف يبدو التقرير الذي يخرج به؟</span></summary>
              <div>
                <p style={{ margin: 0 }}>
                  بنية ثابتة: عنوان التقرير، ثم قسم «ملخص تنفيذي» من 3 إلى 6 جُمل
                  يضع الخلاصة أولًا، ثم متن مقسّم إلى أقسام مرتّبة منطقيًّا، ثم قسم
                  «الخلاصة». وحين تجري مقارنة بين خيارات أو أدوات أو مزوّدين أو
                  مؤشرات، تأتي المقارنة في جدول <bdi dir="ltr" lang="en">Markdown</bdi> لا في فقرة.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary><span>كم يكلّف الدور الواحد من البحث المعمّق؟</span></summary>
              <div>
                <p style={{ margin: 0 }}>
                  3 نقاط من رصيد <bdi dir="ltr" lang="en">credits</bdi> للدور الواحد، مقابل نقطة واحدة
                  للمحادثة العادية، من الرصيد المشترك نفسه الذي تستخدمه المحادثة
                  والصور والعروض التقديمية. الخطة المجانية 200 رصيد شهريًا،
                  و<bdi dir="ltr" lang="en">Pro</bdi> بسعر <bdi dir="ltr" lang="en">20$</bdi> شهريًا مع 1,000 رصيد،
                  و<bdi dir="ltr" lang="en">Max</bdi> بسعر <bdi dir="ltr" lang="en">167$</bdi> شهريًا مع 8,350 رصيدًا.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary><span>هل أحتاج حسابًا لاستخدامه؟</span></summary>
              <div>
                <p style={{ margin: 0 }}>
                  نعم. البحث المعمّق ميزة لأصحاب الحسابات، والزائر غير المسجَّل
                  يجده مُطفأً. إنشاء الحساب مجاني ويأتي بـ 200 رصيد شهريًا بلا
                  بطاقة ائتمان.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary><span>كيف تُعرض المصادر؟</span></summary>
              <div>
                <p style={{ margin: 0 }}>
                  كل ادّعاء واقعي مُستشهَد له داخل النص مباشرةً بعده، برابط نصّه
                  اسم النطاق المجرّد للمصدر. لا توجد قائمة «المصادر» في ذيل التقرير
                  عن قصد، فالمصدر يقف عند الجملة التي جاء منها لا بعد صفحتين.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary><span>هل يعمل بالعربية؟</span></summary>
              <div>
                <p style={{ margin: 0 }}>
                  نعم، ويكتب التقرير بالعربية كاملًا بأقسام عربية الاسم: «ملخص
                  تنفيذي» و«الخلاصة»، بتخطيط من اليمين إلى اليسار، مع إبقاء الروابط
                  وأسماء المنتجات في صورتها الأصلية.
                </p>
              </div>
            </details>
            <details className="mkt-faq-item">
              <summary><span>أين يمكنني تشغيله؟</span></summary>
              <div>
                <p style={{ margin: 0 }}>
                  على الويب في <bdi dir="ltr" lang="en">polyaiassistant.com</bdi>، وفي تطبيق سطح المكتب
                  لنظام <bdi dir="ltr" lang="en">Windows</bdi> الذي يفتح مساحة العمل نفسها في نافذة
                  مستقلّة ويحدّث نفسه تلقائيًّا. التنزيل من{" "}
                  <Link href="/download" hrefLang="en" lang="en" style={{ color: "var(--cyan)" }}>
                    صفحة التنزيل
                  </Link>
                  .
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
            <h2 className="mkt-h2">اطرح سؤالًا صعبًا، واستلم تقريرًا</h2>
            <p className="mkt-sub" style={{ marginInline: "auto" }}>
              ابدأ مجانًا بـ 200 رصيد شهريًا، وشغّل البحث المعمّق على الويب أو في
              تطبيق <bdi dir="ltr" lang="en">Windows</bdi>.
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
