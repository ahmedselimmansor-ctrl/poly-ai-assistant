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

export const metadata: Metadata = {
  title: "عن Poly AI Assistant: لماذا بنينا مساحة العمل هذه",
  description:
    "قصة Poly AI Assistant والقناعات وراءه: عروض تقديمية قابلة للتحرير، وبحث معمّق موثَّق بالمصادر، وProjects مؤسَّسة على ملفاتك، وArtifacts حيّة، على الويب وسطح المكتب.",
  alternates: {
    canonical: "/ar/about",
    languages: { ar: "/ar/about", en: "/about", "x-default": "/about" },
  },
  openGraph: {
    title: "عن Poly AI Assistant: لماذا بنينا مساحة العمل هذه · Poly AI Assistant",
    description:
      "قصة Poly AI Assistant والقناعات وراءه: عروض تقديمية قابلة للتحرير، وبحث معمّق موثَّق بالمصادر، وProjects مؤسَّسة على ملفاتك، وArtifacts حيّة، على الويب وسطح المكتب.",
    url: "https://polyaiassistant.com/ar/about",
    type: "website",
    locale: "ar_AR",
    alternateLocale: ["en_US"],
  },
  twitter: {
    title: "عن Poly AI Assistant: لماذا بنينا مساحة العمل هذه · Poly AI Assistant",
    description:
      "قصة Poly AI Assistant والقناعات وراءه: عروض تقديمية قابلة للتحرير، وبحث معمّق موثَّق بالمصادر، وProjects مؤسَّسة على ملفاتك، وArtifacts حيّة، على الويب وسطح المكتب.",
  },
};

const SCHEMA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "الرئيسية", item: "https://polyaiassistant.com/" },
        { "@type": "ListItem", position: 2, name: "عن Poly AI Assistant", item: "https://polyaiassistant.com/ar/about" },
      ],
    },
    {
      "@type": "AboutPage",
      "@id": "https://polyaiassistant.com/ar/about#aboutpage",
      url: "https://polyaiassistant.com/ar/about",
      name: "عن Poly AI Assistant",
      inLanguage: "ar",
      description:
        "مساعد ذكاء اصطناعي واحد على الويب وعلى تطبيق سطح المكتب لـ Windows: عروض تقديمية كاملة قابلة للتحرير، وبحث معمّق يعيد تقريرًا موثَّقًا بالمصادر، وProjects بملفّاتك وذاكرتك، وArtifacts تُعرض حيّة، خلفها 10 نماذج نصّية على رصيد مشترك.",
      mainEntity: {
        "@id": "https://polyaiassistant.com/#organization",
        alternateName: ["Poly AI Assistant", "PolyAI"],
      },
    },
  ],
};

// أرقام Serif كبيرة وباهتة تمنح بطاقات القناعات طابعًا مرقّمًا. يُوضَع الرقم
// باستخدام inset منطقي كي ينعكس بشكل صحيح في وضع RTL (/ar) ويجلس خلف الأيقونة
// والعنوان دون التقاط أحداث المؤشّر.
const belief = {
  num: {
    position: "absolute",
    top: 14,
    insetInlineEnd: 18,
    fontFamily: "var(--ar-serif, Georgia, 'Times New Roman', serif)",
    fontSize: 44,
    lineHeight: 1,
    fontWeight: 700,
    color: "var(--ink)",
    opacity: 0.07,
    pointerEvents: "none",
    userSelect: "none",
  },
} as const;

export default function ArabicAboutPage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(SCHEMA) }}
      />

      {/* البطل */}
      <section className="mkt-section mkt-hero">
        <div className="mkt-wrap">
          <span className="mkt-eyebrow">عن Poly AI Assistant</span>
          <h1 className="mkt-h1">مساعد ذكاء اصطناعي للعمل الحقيقي، لا للمحادثة وحدها</h1>
          <p className="mkt-lede">
            بنينا <bdi dir="ltr" lang="en">Poly AI Assistant</bdi> حول أربع إمكانات تُخرج عملًا يُسلَّم: عروض تقديمية كاملة
            قابلة للتحرير، وبحث معمّق يعيد تقريرًا يستشهد بمصدره بعد كل ادّعاء،
            و<bdi dir="ltr" lang="en">Projects</bdi> تؤسّس كل مشروع على ملفّاته وذاكرته، و<bdi dir="ltr" lang="en">Artifacts</bdi> تُعرض حيّة وتُشارَك
            برابط. حساب واحد، ورصيد{" "}
            <bdi dir="ltr" lang="en">credits</bdi> مشترك واحد، على الويب وعلى تطبيق سطح المكتب، وبياناتك تبقى ملكك.
          </p>
          <div className="mkt-cta-row">
            <Link href="/signup" className="mkt-btn mkt-btn-primary">
              ابدأ مجانًا
            </Link>
            <Link href="/ar/product" className="mkt-btn mkt-btn-ghost">
              اطّلع على المنتج
            </Link>
          </div>
          <p className="mkt-trust">
            على الويب و<Link href="/download" hrefLang="en">تطبيق سطح المكتب لـ <bdi dir="ltr" lang="en">Windows</bdi></Link> · تقارير مرفقة بمصادر · خطة مجانية بـ 200 <bdi dir="ltr" lang="en">credit</bdi> شهريًا
          </p>
        </div>
      </section>

      {/* بمَ نؤمن */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">بمَ نؤمن</span>
            <h2 className="mkt-h2">ست قناعات تُشكّل Poly AI Assistant</h2>
            <p className="mkt-sub">
              لم نشرع في بناء صندوق محادثة آخر. شرعنا في بناء مساحة العمل التي تمنّينا وجودها، مساحة
              تُخرج عرضًا وتقريرًا ومشروعًا مكتملًا، وتأخذ السياق والدليل والثقة على محمل الجدّ.
            </p>
          </div>

          {/* الصنف `mkt-beliefs` وظيفي وليس تجميليًّا: يقصّ marketing.css كل
              .mkt-card p إلى ثلاثة أسطر، ونصّ القناعات المطوّل هنا يحتاج استثناء
              .mkt-beliefs للخروج من هذا القصّ. كان الصنف ناقصًا فلم يطابق الاستثناء
              شيئًا، واختفى الجزء الأكبر من كل فقرة، والوضع أسوأ في RTL لأن
              [dir="rtl"] .mkt-card p يرفع line-height إلى 1.85 (قياسًا عند 320px:
              80px ظاهرة من 509px، أي 3 أسطر من 19، فتغيب قائمة النماذج ودعاوى
              RTL/الخصوصية بالكامل). يحرّر marketing.css القصّ أيضًا عند ≤480px، لكن
              هذا الصنف هو ما يُبقي النصّ كاملًا من 481px وحتى سطح المكتب حيث يعمل
              القصّ فعليًّا على صفّ الثلاثة أعمدة. أبقِ الأبناء عناصر .mkt-card عادية
              كي يصلها محدِّد `.mkt-beliefs .mkt-card p`. */}
          <div className="mkt-grid mkt-grid--3 mkt-beliefs" style={{ marginBlockStart: 28 }}>
            <div className="mkt-card">
              <span aria-hidden="true" style={belief.num}>01</span>
              <span className="mkt-card-ic">{MktIcon.layers}</span>
              <h3 className="mkt-h3">نموذج واحد لا يكفي</h3>
              <p>
                لا يوجد نموذج واحد هو الأفضل في كل شيء. يجمع <bdi dir="ltr" lang="en">Poly AI Assistant</bdi> 10 نماذج نصّية رائدًا، منها{" "}
                <bdi dir="ltr" lang="en">Claude Opus 5</bdi> و<bdi dir="ltr" lang="en">Claude Sonnet 5</bdi>، و<bdi dir="ltr" lang="en">GPT 5.6 Sol</bdi> و<bdi dir="ltr" lang="en">GPT 5.6 Terra</bdi> و<bdi dir="ltr" lang="en">GPT 5.6 Luna</bdi>، و<bdi dir="ltr" lang="en">Gemini Pro 3.1</bdi>، و<bdi dir="ltr" lang="en">Grok 4.5</bdi>، و<bdi dir="ltr" lang="en">Qwen 3.8 Max</bdi>، و<bdi dir="ltr" lang="en">Qwen 3.7 Plus</bdi>،
                لتنتقل بحرّية في نصّ المحادثة وتختار النموذج المناسب لكل مهمة، والكل على رصيد <bdi dir="ltr" lang="en">credits</bdi>{" "}
                مشترك واحد.
              </p>
            </div>
            <div className="mkt-card">
              <span aria-hidden="true" style={belief.num}>02</span>
              <span className="mkt-card-ic">{MktIcon.projects}</span>
              <h3 className="mkt-h3">السياق هو كل شيء</h3>
              <p>
                الإجابات الرائعة تنبع من فهم موقفك. تمنح المساحات كل مشروع تعليماته المخصّصة وملفّاته
                المرفوعة وذاكرته الدائمة، فتأتي الإجابات مؤسَّسة على مستنداتك وتستشهد بها بدلًا من أن
                تُضطرّ إلى إعادة شرح نفسك مرارًا.
              </p>
            </div>
            <div className="mkt-card">
              <span aria-hidden="true" style={belief.num}>03</span>
              <span className="mkt-card-ic">{MktIcon.media}</span>
              <h3 className="mkt-h3">المخرَج هو المقياس</h3>
              <p>
                العمل الحقيقي أكثر من مجرّد محادثة. عرض تقديمي كامل تحرّره شريحةً شريحة وتصدّره
                إلى <bdi dir="ltr" lang="en">PPTX</bdi> أو <bdi dir="ltr" lang="en">PDF</bdi> أو <bdi dir="ltr" lang="en">Markdown</bdi>، و<bdi dir="ltr" lang="en">Artifacts</bdi> تُعرض حيّة بسجلّ نسخ ورابط
                مشاركة، وصور تولّدها في مكانها. كلّها في المكان نفسه، فتتوقّف عن التنقّل بين أدوات مبعثرة.
              </p>
            </div>
            <div className="mkt-card">
              <span aria-hidden="true" style={belief.num}>04</span>
              <span className="mkt-card-ic">{MktIcon.research}</span>
              <h3 className="mkt-h3">الجواب يجب أن يكون قابلًا للتحقّق</h3>
              <p>
                لهذا لا يعيد البحث المعمّق ردَّ محادثة، بل تقريرًا مهيكلًا: ملخص تنفيذي أولًا، ثم أقسام
                مرتّبة، ثم خلاصة، مع جداول مقارنة عند المقارنة ومصدر موثَّق بعد كل ادّعاء. يقول أين
                تختلف المصادر وأين الأدلّة ناقصة بدل أن يملأ الفراغ بالثقة.
              </p>
            </div>
            <div className="mkt-card">
              <span aria-hidden="true" style={belief.num}>05</span>
              <span className="mkt-card-ic">{MktIcon.shield}</span>
              <h3 className="mkt-h3">الخصوصية أولًا</h3>
              <p>
                الثقة هي المنتج. يعيد البحث على الويب والبحث المعمّق إجابات مرفقة باستشهادات مرقّمة كي
                تتحقّق من كل ادّعاء، وتبقى مساحاتك وملفّاتك وذاكرتك معك. بياناتك تبقى ملكك.
              </p>
            </div>
            <div className="mkt-card">
              <span aria-hidden="true" style={belief.num}>06</span>
              <span className="mkt-card-ic">{MktIcon.compass}</span>
              <h3 className="mkt-h3">الهدوء بالتصميم، أينما عملت</h3>
              <p>
                القوّة لا ينبغي أن تعني الفوضى. مخرجات فاخرة ومنظّمة وموحّدة، ورصيد <bdi dir="ltr" lang="en">credits</bdi> مشترك واحد،
                وواجهة واحدة في المتصفّح وفي تطبيق سطح المكتب لـ <bdi dir="ltr" lang="en">Windows</bdi> بالحساب نفسه، فتنزوي
                الأداة عن طريقك ويُنجَز العمل.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* المهمّة / القصّة مع موك-أب الميزة */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">مهمّتنا</span>
            <h2 className="mkt-h2">مساحة عمل هادئة واحدة لأفضل ذكاء اصطناعي</h2>
          </div>

          <div className="mkt-rows" style={{ marginBlockStart: 28 }}>
            <div className="mkt-row">
              <div className="mkt-row-text">
                <p className="mkt-sub" style={{ margin: "0 0 16px" }}>
                  منحتنا السنوات القليلة الماضية نماذج ذكاء اصطناعي استثنائية، ومعها شبكة متشابكة من
                  التبويبات المنفصلة لاستخدامها. نافذة للمحادثة، وأخرى لبناء الشرائح، وثالثة للبحث،
                  ورابعة للمستند الذي تحاول بالفعل إنهاءه. وفي آخر المطاف تنسخ النتيجة يدويًّا من نافذة
                  إلى أخرى وتعيد تنسيقها. رأينا أن الأمر ينبغي أن يكون أبسط من ذلك: أن يخرج العرض
                  والتقرير والمشروع من المكان الذي فكّرت فيه.
                </p>
                <p className="mkt-sub" style={{ margin: "0 0 16px" }}>
                  لذا بنينا <bdi dir="ltr" lang="en">Poly AI Assistant</bdi>: مساحة عمل واحدة هادئة، على الويب وعلى تطبيق سطح المكتب
                  لـ <bdi dir="ltr" lang="en">Windows</bdi>. صِف فكرة فيخرج عرض تقديمي كامل تحرّره وتصدّره، واسأل سؤالًا صعبًا
                  فيعود بتقرير موثَّق لا بتخمين، وامنح كل مشروع مساحته الخاصة بالملفّات والذاكرة فتستشهد
                  الإجابات بمستنداتك، واحفظ ما يبنيه النموذج <bdi dir="ltr" lang="en">Artifact</bdi> يُعرض حيًّا وتشاركه برابط.
                  وكل ذلك يعمل بالعربية كما يعمل بالإنجليزية، بدعم كامل للكتابة من اليمين إلى اليسار.
                </p>
                <p className="mkt-sub" style={{ margin: 0 }}>
                  نبني <bdi dir="ltr" lang="en">Poly AI Assistant</bdi> للطلّاب والباحثين، والكتّاب والمترجمين، والمحلّلين، والمؤسّسين وفرق
                  التمويل. إنها لكل من يريد النماذج الرائدة دون الفوضى، ويريد أن يخرج من الجلسة بشيء
                  يُسلَّم. ما زلنا في البدايات، ونطلق تحديثات باستمرار. أما المبادئ فلن تتغيّر: مخرَج
                  حقيقي، وسياقك، ودليل تحت كل ادّعاء، وبياناتك تبقى ملكك.
                </p>
              </div>

              {/* موك-أب المساحات: بطاقة مساحة مع صفوف ملفّات مؤسَّسة على الاسترجاع */}
              <div className="mkt-row-media" aria-hidden="true">
                <div className="mkt-mock">
                  <div className="mkt-mock-bar">
                    <span className="mkt-dot" />
                    <span className="mkt-dot" />
                    <span className="mkt-dot" />
                  </div>
                  <div className="mkt-chip-row">
                    <span className="mkt-chip mkt-chip--on">بحث الربع الثالث</span>
                    <span className="mkt-chip">Claude Opus 5</span>
                  </div>
                  <div className="mkt-mock-file">market-report-2026.pdf</div>
                  <div className="mkt-mock-file">interview-notes.docx</div>
                  <div className="mkt-mock-file">pricing-model.xlsx</div>
                  <div className="mkt-bubble mkt-bubble--me">
                    لخّص نموذج التسعير واستشهد بالمصدر.
                  </div>
                  <div className="mkt-bubble">
                    <span className="mkt-line" style={{ width: "92%" }} />
                    <span className="mkt-line" style={{ width: "78%" }} />
                    <span className="mkt-line mkt-line--accent" style={{ width: "44%" }} />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="mkt-cta-row mkt-center" style={{ marginBlockStart: 28 }}>
            <Link href="/ar/use-cases" className="mkt-btn mkt-btn-ghost">
              اطّلع على حالات الاستخدام
            </Link>
            <Link href="/ar/pricing" className="mkt-btn mkt-btn-ghost">
              عرض الأسعار
            </Link>
          </div>
        </div>
      </section>

      {/* اقتباس بارز: عبارة Serif بعرض كامل تكسر تتابع الأقسام الموسّطة وتمنح
          البيان لمسة إنسانية وتحريرية. */}
      <section className="mkt-section mkt-section--tight">
        <div className="mkt-wrap">
          <figure style={{ margin: 0 }}>
            <blockquote
              style={{
                margin: 0,
                fontFamily: "var(--ar-serif, Georgia, 'Times New Roman', serif)",
                fontSize: "clamp(24px, 4vw, 40px)",
                lineHeight: 1.35,
                letterSpacing: "-0.01em",
                fontWeight: 500,
                color: "var(--ink)",
                borderInlineStart: "3px solid var(--cyan)",
                paddingInlineStart: "clamp(20px, 4vw, 40px)",
                maxWidth: "28ch",
              }}
            >
              «لم نُرِد صندوق محادثة آخر. أردنا مكانًا واحدًا هادئًا تخرج منه بعرضٍ أو تقريرٍ جاهز،
              لا بنصٍّ تعيد تجميعه في مكان آخر.»
            </blockquote>
            <figcaption
              style={{
                marginBlockStart: 16,
                paddingInlineStart: "clamp(23px, 4vw, 43px)",
                fontFamily: "var(--sans)",
                fontSize: 14,
                fontWeight: 600,
                color: "var(--muted)",
              }}
            >
              أحمد رمضان، المؤسّس والرئيس التنفيذي
            </figcaption>
          </figure>
        </div>
      </section>

      {/* لمحة سريعة */}
      <section className="mkt-section mkt-section--tight">
        <div className="mkt-wrap">
          <div className="mkt-center" style={{ marginBlockEnd: 8 }}>
            <span className="mkt-kicker">لمحة سريعة</span>
          </div>
          <div className="mkt-stats">
            {/* أرقام غربية في كل الشريط: الأشقاء (1 / 200 / 2) غربية، وعلى الهاتف
                يصبح الشريط عمودًا واحدًا فتجلس الأرقام فوق بعضها مباشرة، فرقم
                شرقي (٩) هنا كان يخلط نظامَي ترقيم في مكوّن واحد ويكسر
                tabular-nums في .mkt-stat-n. العدد مشتقّ من TEXT_MODELS في
                app/lib/models.ts (13)، ويطابق نصّ الصفحة نفسها أعلاه، و«2»
                هما منصّتا التشغيل: الويب وتطبيق سطح المكتب لـ Windows. */}
            <div className="mkt-stat">
              <div className="mkt-stat-n">13</div>
              <div className="mkt-stat-l">نموذجًا نصّيًّا رائدًا</div>
            </div>
            <div className="mkt-stat">
              <div className="mkt-stat-n">1</div>
              <div className="mkt-stat-l">رصيد <bdi dir="ltr" lang="en">credits</bdi> مشترك</div>
            </div>
            <div className="mkt-stat">
              <div className="mkt-stat-n">200</div>
              <div className="mkt-stat-l"><bdi dir="ltr" lang="en">credit</bdi> مجانية شهريًا</div>
            </div>
            <div className="mkt-stat">
              <div className="mkt-stat-n">2</div>
              <div className="mkt-stat-l">منصّتان: الويب وسطح المكتب</div>
            </div>
          </div>
        </div>
      </section>

      {/* المؤسّس */}
      <section className="mkt-section mkt-section--tight">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">المؤسّس</span>
            <h2 className="mkt-h2">أحمد رمضان، المؤسّس والرئيس التنفيذي</h2>
            <p className="mkt-sub">
              أسّس <bdi dir="ltr" lang="en">Poly AI Assistant</bdi> أحمد رمضان، الذي انطلق لبناء مساعد ذكاء
              اصطناعي واحد هادئ، تخرج منه بعرضٍ أو تقريرٍ أو مشروعٍ مكتمل بدل أن
              تخرج بنصٍّ تعيد تجميعه في مكان آخر.
            </p>
            <div className="mkt-cta-row mkt-center" style={{ marginBlockStart: 16 }}>
              <a
                href="https://x.com/polyaiassistant"
                target="_blank"
                rel="me noopener"
                className="mkt-btn mkt-btn-ghost"
              >
                أحمد رمضان على <bdi dir="ltr" lang="en">X</bdi>
              </a>
              <a
                href="https://www.linkedin.com/in/ahmed-ramadan"
                target="_blank"
                rel="me noopener"
                className="mkt-btn mkt-btn-ghost"
              >
                أحمد رمضان على <bdi dir="ltr" lang="en">LinkedIn</bdi>
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* الدعوة النهائية للعمل */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-cta-band">
            <span className="mkt-kicker">ابدأ الآن</span>
            <h2 className="mkt-h2">تعال لتؤدّي عملًا حقيقيًا مع أفضل ذكاء اصطناعي</h2>
            <p className="mkt-sub">
              أنشئ حسابك في ثوانٍ وابنِ عرضك الأول أو شغّل بحثك المعمّق الأول اليوم، على الويب أو على
              تطبيق سطح المكتب. تشمل الخطة المجانية 200 <bdi dir="ltr" lang="en">credit</bdi> شهريًا ودون بطاقة ائتمان للبدء.
            </p>
            <div className="mkt-cta-row">
              <Link href="/signup" className="mkt-btn mkt-btn-primary">
                ابدأ مجانًا
              </Link>
              <Link href="/ar/product" className="mkt-btn mkt-btn-ghost">
                اطّلع على المنتج
              </Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
