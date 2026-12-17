// JSX WHITESPACE. Where an inline <bdi> (used to isolate a Latin run inside
// Arabic prose) sits on its OWN source line, JSX strips the preceding text
// node's trailing newline whitespace and the two words render fused:
// "167$شهريًا", "ورصيدcredits". The trailing {" "} markers below are load-bearing
// for that reason, NOT stray formatting: removing one silently re-breaks the
// rendered Arabic, and the defect is invisible in source (it only shows in the
// built HTML). One exception is deliberate: a line ending in the prefix particle
// "بـ" must NOT get a space, because the particle attaches to the next word.
import type { Metadata } from "next";
import Link from "next/link";
import { MktIcon } from "../../(marketing)/mkt-icons";
import { USE_CASES } from "../../(marketing)/use-cases/catalog";

export const metadata: Metadata = {
  // نفس علّة ar/company: اللاحقة اليدوية كانت تتكرّر مع قالب layout.tsx،
  // فينتج «… | Poly AI Assistant · Poly AI Assistant». والعنوان كان 88 حرفًا مقابل حدّ ~60.
  title: "حالات الاستخدام: العروض والبحث المعمّق والمشاريع",
  description:
    "شاهد ما يفعله الناس بـ Poly AI Assistant: عروض تقديمية قابلة للتحرير، وتقارير بحث معمّق موثَّقة، وProjects مؤسَّسة على ملفاتك، وArtifacts حيّة، على الويب وسطح المكتب.",
  alternates: {
    canonical: "/ar/use-cases",
    languages: { en: "/use-cases", ar: "/ar/use-cases", "x-default": "/use-cases" },
  },
  openGraph: {
    title: "ماذا يمكنك أن تفعل بـ Poly AI Assistant؟ عروض وتقارير ومشاريع",
    description:
      "شاهد ما يفعله الناس بـ Poly AI Assistant: عروض تقديمية قابلة للتحرير، وتقارير بحث معمّق موثَّقة، وProjects مؤسَّسة على ملفاتك، وArtifacts تُعرض حيّة.",
    url: "https://polyaiassistant.com/ar/use-cases",
    type: "website",
    locale: "ar_AR",
    alternateLocale: ["en_US"],
  },
};

const FAQ = [
  {
    q: "كيف أبني عرضًا تقديميًّا في Poly AI Assistant؟",
    a: "صِف الفكرة فيبني Poly AI Assistant العرض كاملًا: شرائح حقيقية بنصوص حقيقية يمكنك تحريرها في مكانها، لا صورة مسطّحة. اختر من 17 عائلة تخطيطات و110 ثيمات، ثم صدّر إلى PPTX بأشكال ونصوص أصلية، أو إلى PDF بطبقة نصّ قابلة للبحث تشمل العربية، أو إلى Markdown.",
  },
  {
    q: "هل Poly AI Assistant مناسب للبحث؟",
    a: "نعم، وهذا ما بُني له البحث المعمّق. فعّل المفتاح بجوار البحث على الويب فيشغّل عدّة عمليات بحث متمايزة قبل أن يبدأ الكتابة، ثم يعيد تقريرًا مهيكلًا: ملخص تنفيذي، وأقسام مرتّبة، وخلاصة، مع جداول مقارنة عند المقارنة ورابط مصدره بعد كل ادّعاء. أنشئ Project لموضوعك وارفع أبحاثك وملفّات PDF لتبقى الإجابات مؤسَّسة على مستنداتك أيضًا.",
  },
  {
    q: "ما فائدة Projects في عملي اليومي؟",
    a: "كل مشروع مساحة قائمة بذاتها: تعليمات مخصّصة، وملفات مرفوعة تؤسَّس عليها الإجابات بتقنية RAG فتستشهد بمستنداتك، وذاكرة دائمة تحمل السياق عبر كل محادثة، ونموذج افتراضي مثبّت. ارفع حتى 100 ميغابايت للملف الواحد و50 ملفًّا في المشروع، فلا تعيد شرح نفسك في كل مرّة.",
  },
  {
    q: "ما هي Artifacts؟",
    a: "حين يكتب النموذج صفحة HTML أو رسمًا SVG أو مستندًا أو شيفرة، تُعرض حيّة داخل المحادثة بدل أن تبقى نصًّا. احفظها فيصير لها سجلّ نسخ يُضاف إليه ولا يُمحى منه، ورابط مشاركة عامّ اختياري تسحبه متى شئت.",
  },
  {
    q: "هل يستطيع Poly AI Assistant مساعدتي في كتابة الشيفرة البرمجية؟",
    a: "نعم. اختر نموذج محادثة قويًّا مثل Claude Opus 5 أو GPT 5.6 Sol أو Qwen 3.7 Plus لكتابة الشيفرة وإعادة هيكلتها وتصحيحها وشرحها، وبدّل بين النماذج في نصّ المحادثة لمقارنة الإجابات. احتفظ بـ Project لكل مشروع بتعليمات مخصّصة وملفّاتك وذاكرة دائمة كي يبقى المساعد مؤسَّسًا على الشيفرة الخاصة بك، واحفظ ما يبنيه Artifact بسجلّ نسخ.",
  },
  {
    q: "هل يعمل Poly AI Assistant على سطح المكتب؟",
    a: "نعم. إلى جانب الويب يتوفّر تطبيق سطح مكتب أصلي لـ Windows تنزّله من صفحة /download بمثبِّت بنقرة واحدة. يفتح مساحة العمل في نافذة خاصة بلا واجهة متصفّح، ويحدّث نفسه تلقائيًّا، وحسابك ومحادثاتك هي نفسها في الحالتين.",
  },
  {
    q: "هل يعمل Poly AI Assistant بالعربية؟",
    a: "بالكامل. الواجهة والإمكانات كلّها تعمل بالعربية والإنجليزية مع دعم كامل للكتابة من اليمين إلى اليسار: تصدير PDF للعروض يحمل طبقة نصّ عربي قابلة للبحث، وتقرير البحث المعمّق بالعربية يفتح بـ«ملخص تنفيذي» وينتهي بـ«الخلاصة»، ويمكنك التبديل بين اللغتين في نصّ المحادثة دون أن تفقد السياق.",
  },
];


const SCHEMA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "BreadcrumbList",
      inLanguage: "ar",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "الرئيسية", item: "https://polyaiassistant.com/" },
        { "@type": "ListItem", position: 2, name: "حالات الاستخدام", item: "https://polyaiassistant.com/ar/use-cases" },
      ],
    },
    {
      "@type": "ItemList",
      inLanguage: "ar",
      name: "حالات استخدام Poly AI Assistant",
      itemListElement: USE_CASES.map((u, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: u.nameAr,
        url: `https://polyaiassistant.com/ar/use-cases/${u.slug}`,
      })),
    },
    {
      "@type": "FAQPage",
      inLanguage: "ar",
      mainEntity: FAQ.map((f) => ({
        "@type": "Question",
        name: f.q,
        acceptedAnswer: { "@type": "Answer", text: f.a },
      })),
    },
  ],
};

export default function ArabicUseCasesPage() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(SCHEMA) }} />

      {/* ── Hero ─────────────────────────────────────────────────────────── */}
      <section className="mkt-section mkt-hero">
        <div className="mkt-wrap mkt-center">
          <span className="mkt-eyebrow">حالات الاستخدام</span>
          <h1 className="mkt-h1">ماذا يمكنك أن تفعل بـ <bdi>Poly AI Assistant</bdi>؟</h1>
          <p className="mkt-lede">
            <bdi>Poly AI Assistant</bdi> مساعد ذكاء اصطناعي واحد تخرج منه بشيء يُسلَّم: عرض تقديمي كامل
            قابل للتحرير، أو تقرير بحث معمّق موثَّق بالمصادر، أو مشروع مؤسَّس على ملفاتك،
            أو <bdi>Artifact</bdi> يُعرض حيًّا وتشاركه برابط. 10 نماذج نصّية خلف كل ذلك على رصيد{" "}
            <bdi>credits</bdi> شهري مشترك، على الويب وعلى تطبيق سطح المكتب.
          </p>
          <div className="mkt-cta-row">
            <Link href="/signup" className="mkt-btn mkt-btn-primary">ابدأ مجانًا</Link>
            <Link href="/ar/product" className="mkt-btn mkt-btn-ghost">اكتشف المنتج</Link>
          </div>
          <p className="mkt-trust">
            الخطة المجانية تشمل 200 <bdi>credit</bdi> شهريًّا، دون بطاقة ائتمان.{" "}
            <Link href="/download" hrefLang="en">تطبيق سطح المكتب لـ <bdi>Windows</bdi></Link> مجاني أيضًا.
          </p>
        </div>
      </section>

      {/* ── Stats band ───────────────────────────────────────────────────── */}
      <section className="mkt-section mkt-section--tight">
        <div className="mkt-wrap">
          <div className="mkt-stats">
            {/* العدد مشتقّ من TEXT_MODELS في app/lib/models.ts (13). كانت الصفحة
                تذكر رقمين مختلفين (9 في المقدّمة و10 هنا وفي :~317 و:~402)،
                فوحّدناها كلّها على الرقم الحيّ. */}
            <div className="mkt-stat">
              <div className="mkt-stat-n">13</div>
              <div className="mkt-stat-l">نموذجًا نصّيًّا رائدًا</div>
            </div>
            <div className="mkt-stat">
              <div className="mkt-stat-n">{USE_CASES.length}</div>
              <div className="mkt-stat-l">أدلّة حالات استخدام</div>
            </div>
            <div className="mkt-stat">
              <div className="mkt-stat-n">1</div>
              <div className="mkt-stat-l">رصيد <bdi>credits</bdi> مشترك</div>
            </div>
            <div className="mkt-stat">
              <div className="mkt-stat-n">3</div>
              <div className="mkt-stat-l">صيغ تصدير للعروض: <bdi>PPTX</bdi> و<bdi>PDF</bdi> و<bdi>Markdown</bdi></div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Use-case card grid ───────────────────────────────────────────── */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <h2 className="mkt-h2">طرق عمل كاملة، لا مجرّد صندوق محادثة</h2>
            <p className="mkt-sub">
              كل حالة استخدام في الأسفل طريقة عمل كاملة تنتهي بمخرَج: شرائح، أو تقرير، أو مشروع
              مؤسَّس على ملفّاتك. اختر النموذج، وأسّسه على مستنداتك، ودع{" "}
              <bdi>Poly AI Assistant</bdi> ينجز المهمة من أوّلها إلى آخرها.
            </p>
          </div>

          <div className="mkt-grid" style={{ marginTop: 36 }}>
            <div className="mkt-card" style={{ ["--card-accent" as string]: "var(--indigo)" }}>
              <span className="mkt-card-ic">{MktIcon.slides}</span>
              <h3 className="mkt-h3">العروض التقديمية</h3>
              <p>
                صِف الفكرة فيخرج عرض كامل قابل للتحرير: شرائح حقيقية بنصوص حقيقية لا صورة مسطّحة،
                من 17 عائلة تخطيطات و110 ثيمات. حرّر كل شريحة في مكانها ثم صدّر إلى PPTX أو PDF
                أو Markdown.
              </p>
            </div>

            <div className="mkt-card" style={{ ["--card-accent" as string]: "var(--cyan)" }}>
              <span className="mkt-card-ic">{MktIcon.research}</span>
              <h3 className="mkt-h3">البحث المعمّق</h3>
              {/* الرابط شقيق للفقرة لا داخلها: .mkt-card p مقصوص بثلاثة أسطر
                  (‏-webkit-line-clamp) فأي عنصر تفاعلي داخله قد يقع خارج نافذة
                  القصّ فلا يُرى ولا يُلمس. انظر شرح بطاقة البرمجة أدناه. */}
              <p>
                سؤال واحد يتحوّل إلى تقرير مهيكل: عدّة عمليات بحث متمايزة أولًا، ثم ملخص تنفيذي،
                فأقسام مرتّبة، فخلاصة، مع جداول مقارنة ورابط المصدر بعد كل ادّعاء.
              </p>
              <Link
                href="/ar/deep-research"
                style={{
                  marginBlockStart: 8,
                  alignSelf: "flex-start",
                  color: "var(--cyan)",
                  fontSize: 14.5,
                  fontWeight: 600,
                }}
              >
                كيف يعمل البحث المعمّق
              </Link>
            </div>

            <div className="mkt-card" style={{ ["--card-accent" as string]: "var(--orange)" }}>
              <span className="mkt-card-ic">{MktIcon.projects}</span>
              <h3 className="mkt-h3">المشاريع والملفّات</h3>
              <p>
                امنح كل مشروع <bdi>Project</bdi> تعليماته وذاكرته وملفّاته. ارفع جداول البيانات وملفّات
                PDF (حتى 100 ميغابايت للملف و50 ملفًّا للمشروع) فتبقى الإجابات مؤسَّسة عليها ومستشهدة
                بمستنداتك مع كل سؤال متابعة.
              </p>
            </div>

            <div className="mkt-card" style={{ ["--card-accent" as string]: "var(--purple)" }}>
              <span className="mkt-card-ic">{MktIcon.sparkle}</span>
              <h3 className="mkt-h3"><bdi>Artifacts</bdi></h3>
              <p>
                صفحات HTML ورسوم SVG ومستندات وشيفرة يكتبها النموذج وتُعرض حيّة داخل المحادثة،
                بسجلّ نسخ يُضاف إليه ولا يُمحى منه، ورابط مشاركة عامّ اختياري تسحبه متى شئت.
              </p>
            </div>

            <div className="mkt-card" style={{ ["--card-accent" as string]: "var(--rose)" }}>
              <span className="mkt-card-ic">{MktIcon.pen}</span>
              <h3 className="mkt-h3">الكتابة والمحتوى</h3>
              <p>
                ذكاء اصطناعي للكتابة يخرج بصوتك أنت. اكتب المقالات وصفحات الهبوط ورسائل البريد
                والنصوص في المحادثة، وبدّل بين النماذج للعثور على النبرة المناسبة، واحتفظ بـ
                <bdi>Project</bdi> كي يبقى كل نصّ متّسقًا مع نبرتك.
              </p>
            </div>

            <div className="mkt-card" style={{ ["--card-accent" as string]: "var(--green)" }}>
              <span className="mkt-card-ic">{MktIcon.code}</span>
              <h3 className="mkt-h3">البرمجة والتطوير</h3>
              {/* الرابط يجلس شقيقًا للفقرة، لا داخلها: ‏.mkt-card p هو
                  -webkit-line-clamp:3 + overflow:hidden، و[dir="rtl"] .mkt-card p
                  يرفع line-height إلى 1.85، فالنصّ العربي يفيض من نافذة القصّ أسرع
                  من الإنجليزي. قياسًا عند 320px: الفقرة clientHeight 80px مقابل
                  scrollHeight 249px، وكان صندوق الرابط عند top=212.2 أي عند الحدّ
                  السفلي المرئي للفقرة بالضبط، فلا يُرى ولا يُلمس (elementFromPoint
                  في مركزه كان يُعيد DIV.mkt لا العنصر <a>). تُحرِّر marketing.css
                  القصّ عند ≤480px، لكنه يبقى ساريًا فوق ذلك حيث ما زال هذا النصّ
                  الطويل يتجاوز ثلاثة أسطر. القاعدة: لا يوضع أيّ عنصر تفاعلي داخل
                  صندوق مقصوص. */}
              <p>
                ذكاء اصطناعي للبرمجة بنماذج محادثة قويّة مثل Claude Opus 5 أو GPT 5.6 Sol أو Qwen 3.8 Max. اكتب الشيفرة وأعد هيكلتها وصحّحها في المحادثة، وبدّل النماذج في نصّ المهمّة،
                واحتفظ بـ <bdi>Project</bdi> لكل مشروع بملفّاتك وذاكرتك كي يبقى المساعد مؤسَّسًا على
                الشيفرة الخاصة بك.
              </p>
              <Link
                href="/ar/models"
                style={{
                  marginBlockStart: 8,
                  alignSelf: "flex-start",
                  color: "var(--cyan)",
                  fontSize: 14.5,
                  fontWeight: 600,
                }}
              >
                تصفّح نماذج الذكاء الاصطناعي
              </Link>
            </div>

            <div className="mkt-card" style={{ ["--card-accent" as string]: "var(--purple)" }}>
              <span className="mkt-card-ic">{MktIcon.palette}</span>
              <h3 className="mkt-h3">الصور</h3>
              <p>
                حوّل الـ <bdi>prompt</bdi> إلى صور دون أن تغادر مساحة العمل، عبر 11 نموذج صور منها
                GPT Image 2 وQwen Image 2.0 Pro وWan، ثم ضعها في شرائح عرضك مباشرةً.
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
                <span className="mkt-eyebrow">العروض التقديمية</span>
                <h2 className="mkt-h2" style={{ marginTop: 14 }}>
                  من فكرة إلى شرائح تُقدَّم فعلًا
                </h2>
                <p className="mkt-sub">
                  صِف الموضوع فيبني <bdi>Poly AI Assistant</bdi> العرض كاملًا بشرائح حقيقية ونصوص حقيقية، ثم
                  حرّر ما شئت في مكانه وصدّره إلى الصيغة التي يطلبها فريقك.
                </p>
                <ul className="mkt-list">
                  <li>17 عائلة تخطيطات و110 ثيمات جاهزة</li>
                  <li>تحرير مباشر لكل شريحة وعنوان ونقطة، لا صورة مسطّحة</li>
                  <li>تصدير <bdi>PPTX</bdi> بأشكال ونصوص أصلية</li>
                  <li>تصدير <bdi>PDF</bdi> بطبقة نصّ قابلة للبحث تشمل العربية، أو <bdi>Markdown</bdi></li>
                </ul>
              </div>
              <div className="mkt-row-media">
                {/* Mockup: a deck with export chips */}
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
                </div>
              </div>
            </div>

            <div className="mkt-row">
              <div>
                <span className="mkt-eyebrow">البحث المعمّق</span>
                <h2 className="mkt-h2" style={{ marginTop: 14 }}>
                  تقرير يمكنك الاستشهاد به
                </h2>
                <p className="mkt-sub">
                  فعّل مفتاح البحث المعمّق فيشغّل عدّة عمليات بحث متمايزة قبل أن يبدأ الكتابة، ثم يعيد
                  مستندًا لا ردَّ محادثة: ملخص تنفيذي أولًا، فأقسام مرتّبة، فخلاصة.
                </p>
                <ul className="mkt-list">
                  <li>رابط المصدر بعد كل ادّعاء مباشرةً، دون قائمة مصادر في الذيل</li>
                  <li>جداول مقارنة كلّما قارن التقرير خيارات أو أدوات أو مقاييس</li>
                  <li>يقول أين تختلف المصادر وأين الأدلّة ناقصة، بأرقام وتواريخ</li>
                  <li>3 أرصدة للدور الواحد مقابل رصيد واحد للمحادثة العادية، ويتطلّب حسابًا</li>
                </ul>
                <Link href="/ar/deep-research" className="mkt-btn mkt-btn-ghost mkt-btn-sm" style={{ marginBlockStart: 14 }}>
                  كيف يعمل البحث المعمّق
                </Link>
              </div>
              <div className="mkt-row-media">
                {/* Mockup: a structured report with inline domain citations */}
                <div className="mkt-mock" aria-hidden="true">
                  <div className="mkt-mock-bar">
                    <span className="mkt-dot" />
                    <span className="mkt-dot" />
                    <span className="mkt-dot" />
                  </div>
                  <div className="mkt-bubble mkt-bubble--me" style={{ alignSelf: "flex-end", textAlign: "start" }}>
                    ما الذي تغيّر في تقرير 2026؟
                  </div>
                  <div className="mkt-bubble" style={{ textAlign: "start" }}>
                    <div className="mkt-line mkt-line--accent" style={{ width: "48%" }} />
                    <div className="mkt-line" style={{ width: "92%", marginTop: 7 }} />
                    <div className="mkt-line" style={{ width: "85%", marginTop: 7 }} />
                    <div className="mkt-chip-row" style={{ marginTop: 10 }}>
                      <span className="mkt-chip mkt-chip--on">who.int</span>
                      <span className="mkt-chip mkt-chip--on">oecd.org</span>
                      <span className="mkt-chip mkt-chip--on">imf.org</span>
                    </div>
                  </div>
                  <div className="mkt-chip-row" style={{ marginTop: 4 }}>
                    <span className="mkt-chip mkt-chip--on">بحث معمّق</span>
                    <span className="mkt-chip mkt-chip--on">بحث الويب</span>
                    <span className="mkt-chip">ملخص تنفيذي</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="mkt-row">
              <div>
                <span className="mkt-eyebrow">المشاريع والملفّات</span>
                <h2 className="mkt-h2" style={{ marginTop: 14 }}>
                  تحدّث مع ملفّاتك
                </h2>
                <p className="mkt-sub">
                  اعمل على مستنداتك دون أن تكتب معادلة واحدة. ارفع جداول البيانات وملفّات PDF في
                  المحادثة، واطرح أسئلة بلغة عادية، واحتفظ بها في <bdi>Project</bdi> كي تبقى ملفّاته
                  المؤسَّسة بتقنية RAG وذاكرته في السياق مع كل سؤال متابعة.
                </p>
                <ul className="mkt-list">
                  <li>ارفع جداول البيانات وملفّات PDF، ثم اطلب التلخيصات والمقارنات</li>
                  <li>حتى 100 ميغابايت للملف الواحد و50 ملفًّا في المشروع</li>
                  <li><bdi>Projects</bdi> تحفظ ملفّاتك وذاكرتك فتستشهد الإجابات بمستنداتك</li>
                  <li>تعليمات مخصّصة تطابق المساعد مع أسلوب تقاريرك</li>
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
                  <div className="mkt-mock-file" style={{ textAlign: "start" }}>Q3-revenue.xlsx</div>
                  <div className="mkt-mock-file" style={{ marginTop: 6, textAlign: "start" }}>research-brief.pdf</div>
                  <div className="mkt-mini-table" style={{ marginTop: 10 }}>
                    <span>الربع</span>
                    <span>النمو</span>
                    <span>Q2</span>
                    <span>+8%</span>
                    <span>Q3</span>
                    <span>+14%</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="mkt-row">
              <div>
                <span className="mkt-eyebrow">الويب وسطح المكتب</span>
                <h2 className="mkt-h2" style={{ marginTop: 14 }}>
                  في المتصفّح، أو في نافذة خاصة
                </h2>
                <p className="mkt-sub">
                  مساحة العمل نفسها في الحالتين بالحساب والمحادثات نفسها. تطبيق سطح المكتب يحمّل{" "}
                  <bdi>polyaiassistant.com</bdi> مباشرةً، فما يصدر اليوم يصلك اليوم دون خطوة تحديث قبل الاستخدام.
                </p>
                <ul className="mkt-list">
                  <li>تطبيق أصلي لـ <bdi>Windows</bdi> بمثبِّت بنقرة واحدة</li>
                  <li>نافذة بلا واجهة متصفّح، بشريط عنوان يتبع سمة جهازك</li>
                  <li>تحديث تلقائي في الخلفية</li>
                </ul>
                <Link href="/download" hrefLang="en" className="mkt-btn mkt-btn-ghost mkt-btn-sm" style={{ marginBlockStart: 14 }}>
                  نزّل تطبيق سطح المكتب
                </Link>
              </div>
              <div className="mkt-row-media">
                {/* Mockup: the desktop window */}
                <div className="mkt-mock" aria-hidden="true">
                  <div className="mkt-mock-bar">
                    <span className="mkt-dot" />
                    <span className="mkt-dot" />
                    <span className="mkt-dot" />
                  </div>
                  <div className="mkt-bubble" style={{ textAlign: "start" }}>
                    <div className="mkt-line" style={{ width: "90%" }} />
                    <div className="mkt-line" style={{ width: "70%", marginTop: 7 }} />
                  </div>
                  <div className="mkt-chip-row" style={{ marginTop: 4 }}>
                    <span className="mkt-chip mkt-chip--on">Windows</span>
                    <span className="mkt-chip">تحديث تلقائي</span>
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
            <h2 className="mkt-h2">أسئلة شائعة</h2>
            <p className="mkt-sub">
              مزيد من التفاصيل عن الإمكانات الأربع وكيفية تعامل <bdi>Poly AI Assistant</bdi> مع عملك اليومي. اطّلع على{" "}
              <Link href="/ar/product">نظرة عامة على المنتج</Link> أو قارن{" "}
              <Link href="/ar/pricing">الخطط والأسعار</Link>.
            </p>
          </div>

          <div className="mkt-faq" style={{ marginTop: 32 }}>
            {/* ‏<p> إلزامي: ‏.mkt-faq-item > div شبكة (grid-template-rows:0fr↔1fr)،
                والمقطع النصّي العارٍ يصبح عنصر شبكة مجهولًا لا يطابقه محدِّد
                `.mkt-faq-item > div > * { min-height:0; overflow:hidden }` الذي
                تعتمد عليه حركة الفتح/الإغلاق. margin:0 لأن المشروع بلا CSS reset. */}
            {FAQ.map((f) => (
              <details className="mkt-faq-item" key={f.q}>
                <summary>{f.q}</summary>
                <div><p style={{ margin: 0 }}>{f.a}</p></div>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* ── Browse by use case ───────────────────────────────────────────── */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-eyebrow">حسب الجمهور</span>
            <h2 className="mkt-h2">تصفّح حسب حالة الاستخدام</h2>
            <p className="mkt-sub">
              اعثر على مساحة العمل المبنية لطريقة عملك. كل دليل يوضّح المهامّ التي ينجزها{" "}
              <bdi>Poly AI Assistant</bdi> لدورك والمزايا الأهمّ لك.
            </p>
          </div>

          <div className="mkt-grid mkt-grid--3" style={{ marginTop: 36 }}>
            {USE_CASES.map((u) => (
              <Link
                key={u.slug}
                href={`/ar/use-cases/${u.slug}`}
                className="mkt-card"
                style={{ textDecoration: "none" }}
              >
                <h3 className="mkt-h3">{u.nameAr}</h3>
                <p>{u.taglineAr}</p>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* ── CTA band ─────────────────────────────────────────────────────── */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-cta-band">
            <h2 className="mkt-h2">دع <bdi>Poly AI Assistant</bdi> يعمل لك منذ اليوم</h2>
            <p className="mkt-sub" style={{ marginInline: "auto" }}>
              ابدأ مجانًا بـ 200 <bdi>credit</bdi> شهريًّا: ابنِ عرضًا، وشغّل بحثًا معمّقًا، وأسّس مشروعًا
              على ملفّاتك، على رصيد <bdi>credits</bdi> واحد مشترك وعلى الويب وسطح المكتب معًا.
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
