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
  // بلا لاحقة «· Poly AI Assistant» يدويًّا هنا: هذا العنوان وحده يمرّ عبر قالب
  // layout.tsx الذي يضيفها، فكان الاسم يظهر مرّتين («… · Poly AI Assistant · Poly AI Assistant»).
  // عنوانا openGraph/twitter أدناه لا يمرّان بالقالب، فلاحقتهما صحيحة.
  title: "مركز الشركة: المنتج والأسعار والسياسات",
  description:
    "مركز شركة Poly AI Assistant: روابط إلى المنتج والأسعار والنماذج وحالات الاستخدام، إضافةً إلى سياسات الخصوصية والشروط والاسترداد، مع بيانات التواصل وروابط التواصل الاجتماعي.",
  alternates: {
    canonical: "/ar/company",
    languages: { ar: "/ar/company", en: "/company", "x-default": "/company" },
  },
  openGraph: {
    title: "مركز الشركة: المنتج والأسعار والسياسات · Poly AI Assistant",
    description:
      "مركز شركة Poly AI Assistant: روابط إلى المنتج والأسعار والنماذج وحالات الاستخدام، إضافةً إلى سياسات الخصوصية والشروط والاسترداد، مع بيانات التواصل.",
    url: "https://polyaiassistant.com/ar/company",
    type: "website",
    locale: "ar_AR",
    alternateLocale: ["en_US"],
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "Poly AI Assistant" }],
  },
  twitter: {
    title: "مركز الشركة: المنتج والأسعار والسياسات · Poly AI Assistant",
    description:
      "مركز شركة Poly AI Assistant: روابط إلى المنتج والأسعار والنماذج وحالات الاستخدام، إضافةً إلى سياسات الخصوصية والشروط والاسترداد.",
  },
};

const SCHEMA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "الرئيسية", item: "https://polyaiassistant.com/" },
        { "@type": "ListItem", position: 2, name: "الشركة", item: "https://polyaiassistant.com/ar/company" },
      ],
    },
  ],
};

// البطاقات كلها روابط؛ نُلبِس <Link> صنف البطاقة ونزيل تنسيق الرابط الافتراضي.
const cardLink: React.CSSProperties = { textDecoration: "none", color: "inherit" };

export default function ArabicCompanyPage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(SCHEMA) }}
      />

      {/* البطل */}
      <section className="mkt-section mkt-hero">
        <div className="mkt-wrap">
          <span className="mkt-eyebrow">الشركة</span>
          <h1 className="mkt-h1"><bdi dir="ltr" lang="en">Poly AI Assistant</bdi>، الشركة وراء مساعدك بالذكاء الاصطناعي</h1>
          <p className="mkt-lede">
            تبني <bdi dir="ltr" lang="en">Poly AI Assistant</bdi> مساعد ذكاء اصطناعي واحد يُقدَّم كاشتراك بسيط: عروض تقديمية
            كاملة قابلة للتحرير، وبحث معمّق يعيد تقريرًا موثَّقًا بالمصادر، ومشاريع <bdi dir="ltr" lang="en">Projects</bdi> مؤسَّسة
            على ملفاتك، و<bdi dir="ltr" lang="en">Artifacts</bdi> تُعرض حيّة وتُشارَك برابط، وخلفها 10 نماذج نصّية وتوليد
            مدمج للصور على رصيد{" "}
            <bdi dir="ltr" lang="en">credits</bdi> واحد مشترك، على الويب وعلى تطبيق سطح المكتب لـ <bdi dir="ltr" lang="en">Windows</bdi>. هذه هي
            الصفحة المرجعية لكل ما هو عامّ عن الشركة.
          </p>
          <div className="mkt-cta-row">
            <Link href="/signup" className="mkt-btn mkt-btn-primary">
              ابدأ مجانًا
            </Link>
            <Link href="/ar/product" className="mkt-btn mkt-btn-ghost">
              استكشف المنتج
            </Link>
          </div>
          <p className="mkt-trust">
            على الويب وسطح المكتب · عروض وبحث معمّق ومشاريع و<bdi dir="ltr" lang="en">Artifacts</bdi> · خطة مجانية بـ 200 رصيد
            شهريًا · بدون بطاقة للبدء
          </p>
        </div>
      </section>

      {/* استكشف: روابط إلى صفحات التسويق الأساسية */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">استكشف <bdi dir="ltr" lang="en">Poly AI Assistant</bdi></span>
            <h2 className="mkt-h2">كل ما يخصّ الشركة في مكان واحد</h2>
            <p className="mkt-sub">
              ابدأ بالإمكانات الأربع والأسعار، وتعرّف على سبب بنائنا لـ <bdi dir="ltr" lang="en">Poly AI Assistant</bdi>، أو شاهد كيف يوظّفها الناس في
              عملهم كل يوم.
            </p>
          </div>

          <div className="mkt-grid mkt-grid--3" style={{ marginBlockStart: 28 }}>
            <Link href="/ar/product" className="mkt-card" style={cardLink}>
              <span className="mkt-card-ic">{MktIcon.sparkle}</span>
              <h3 className="mkt-h3">المنتج</h3>
              <p>
                العروض التقديمية والبحث المعمّق والمشاريع <bdi dir="ltr" lang="en">Projects</bdi> و<bdi dir="ltr" lang="en">Artifacts</bdi>، وخلفها 10 نماذج
                نصّيًّا وتوليد للصور: كل ما تستطيع <bdi dir="ltr" lang="en">Poly AI Assistant</bdi> فعله.
              </p>
            </Link>
            <Link href="/ar/deep-research" className="mkt-card" style={cardLink}>
              <span className="mkt-card-ic">{MktIcon.research}</span>
              <h3 className="mkt-h3">البحث المعمّق</h3>
              <p>
                كيف يتحوّل السؤال إلى تقرير مهيكل: ملخص تنفيذي، وأقسام مرتّبة، وخلاصة، ومصدر موثَّق
                بعد كل ادّعاء.
              </p>
            </Link>
            {/* لا يوجد مسار /ar/download، فالبطاقة العربية تقصد صفحة التحميل
                الإنجليزية عمدًا مع hrefLang. */}
            <Link href="/download" hrefLang="en" className="mkt-card" style={cardLink}>
              <span className="mkt-card-ic">{MktIcon.globe}</span>
              <h3 className="mkt-h3">تطبيق سطح المكتب</h3>
              <p>
                تطبيق أصلي لـ <bdi dir="ltr" lang="en">Windows</bdi> بنافذة خاصة وتحديث تلقائي، بالحساب والمحادثات نفسها
                التي على الويب.
              </p>
            </Link>
            <Link href="/ar/pricing" className="mkt-card" style={cardLink}>
              <span className="mkt-card-ic">{MktIcon.wallet}</span>
              <h3 className="mkt-h3">الأسعار</h3>
              <p>
                خطط بسيطة: مجانية بـ 200 رصيد شهريًا، ثم <bdi dir="ltr" lang="en">Pro</bdi> (<bdi dir="ltr" lang="en">20$</bdi> شهريًا) و<bdi dir="ltr" lang="en">Max</bdi> (<bdi dir="ltr" lang="en">167$</bdi>{" "}
                شهريًا). رصيد <bdi dir="ltr" lang="en">credits</bdi> واحد مشترك عبر كل ميزة.
              </p>
            </Link>
            <Link href="/ar/about" className="mkt-card" style={cardLink}>
              <span className="mkt-card-ic">{MktIcon.compass}</span>
              <h3 className="mkt-h3">من نحن</h3>
              <p>
                القصة والقناعات وراء <bdi dir="ltr" lang="en">Poly AI Assistant</bdi>، وسبب بنائنا لمساحة عمل تخرج منها بعرضٍ أو تقريرٍ
                جاهز وتضع الخصوصية أولًا، حيث يبقى سياقك وبياناتك ملكك.
              </p>
            </Link>
            <Link href="/ar/use-cases" className="mkt-card" style={cardLink}>
              <span className="mkt-card-ic">{MktIcon.target}</span>
              <h3 className="mkt-h3">حالات الاستخدام</h3>
              <p>
                كيف يستخدم الطلاب والباحثون والكُتّاب والمحلّلون والمؤسّسون والفِرق <bdi dir="ltr" lang="en">Poly AI Assistant</bdi> لبناء
                العروض وتشغيل البحث المعمّق وتأسيس مشاريعهم على ملفّاتهم.
              </p>
            </Link>
            <Link href="/ar/models" className="mkt-card" style={cardLink}>
              <span className="mkt-card-ic">{MktIcon.brain}</span>
              <h3 className="mkt-h3">النماذج</h3>
              <p>
                تصفّح 10 نماذج نصّية تدعمها <bdi dir="ltr" lang="en">Poly AI Assistant</bdi>، ومنها <bdi dir="ltr" lang="en">Claude</bdi> و<bdi dir="ltr" lang="en">GPT</bdi> و<bdi dir="ltr" lang="en">Gemini</bdi> و<bdi dir="ltr" lang="en">Qwen</bdi>{" "}
                واعثر على المناسب لكل مهمة.
              </p>
            </Link>
          </div>
        </div>
      </section>

      {/* حقائق عن الشركة: شريط سريع يميّز المركز عن صفحتَي «من نحن» و«المنتج» */}
      <section className="mkt-section mkt-section--tight">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">حقائق عن الشركة</span>
            <h2 className="mkt-h2"><bdi dir="ltr" lang="en">Poly AI Assistant</bdi> في لمحة</h2>
          </div>

          <dl className="mkt-facts company-facts" style={{ marginBlockStart: 28 }}>
            <div>
              <dt>سنة التأسيس</dt>
              <dd>2025</dd>
            </div>
            <div>
              <dt>المقرّ الرئيسي</dt>
              <dd>الإمارات العربية المتحدة</dd>
            </div>
            <div>
              <dt>المنتج</dt>
              <dd>مساعد ذكاء اصطناعي واحد، على الويب وعلى تطبيق سطح المكتب لـ Windows</dd>
            </div>
            <div>
              <dt>الدعم</dt>
              <dd>
                <bdi dir="ltr" lang="en"><a href="mailto:support@polyaiassistant.com">support@polyaiassistant.com</a></bdi>
              </dd>
            </div>
          </dl>
        </div>
      </section>

      {/* الشؤون القانونية والسياسات: صف روابط خفيف، لا بطاقات فاخرة */}
      <section className="mkt-section mkt-section--tight">
        <div className="mkt-wrap">
          <div className="mkt-center">
            <span className="mkt-kicker">الشؤون القانونية والسياسات</span>
            <h2 className="mkt-h2">التفاصيل الدقيقة، بلغة واضحة</h2>
            <p className="mkt-sub">
              تُحصَّل الخطط المدفوعة بأمان عبر <bdi dir="ltr" lang="en">Polar</bdi>، معالج المدفوعات لدينا. اختر خطتك، وأدِر رصيد{" "}
              <bdi dir="ltr" lang="en">credits</bdi> واحدًا مشتركًا، وألغِ الاشتراك في أي وقت.
            </p>
          </div>

          <div className="mkt-center" style={{ marginBlockStart: 24 }}>
            <ul className="mkt-legal-links">
              <li>
                <Link href="/ar/privacy">سياسة الخصوصية</Link>
              </li>
              <li>
                <Link href="/ar/terms">شروط الخدمة</Link>
              </li>
              <li>
                <Link href="/ar/refund">سياسة الاسترداد</Link>
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* التواصل + الدعوة الأخيرة لاتخاذ إجراء */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-cta-band">
            <span className="mkt-kicker">تواصل معنا</span>
            <h2 className="mkt-h2">لديك أسئلة عن <bdi dir="ltr" lang="en">Poly AI Assistant</bdi>؟</h2>
            <p className="mkt-sub">
              يسعدنا أن نسمع منك. تواصل مع الفريق في أي وقت عبر{" "}
              <bdi dir="ltr" lang="en"><a href="mailto:support@polyaiassistant.com">support@polyaiassistant.com</a></bdi>، أو أنشئ حسابك وابدأ
              الاستكشاف بالخطة المجانية.
            </p>
            <div className="mkt-cta-row">
              <Link href="/signup" className="mkt-btn mkt-btn-primary">
                ابدأ مجانًا
              </Link>
              <Link href="/ar/pricing" className="mkt-btn mkt-btn-ghost">
                عرض الأسعار
              </Link>
            </div>
            <p className="mkt-trust" style={{ marginBlockStart: 18 }}>
              تابع <bdi dir="ltr" lang="en">Poly AI Assistant</bdi> على{" "}
              <bdi dir="ltr" lang="en">
                <a
                  href="https://www.linkedin.com/company/polyaiassistant"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  LinkedIn
                </a>
              </bdi>{" "}
              و{" "}
              <bdi dir="ltr" lang="en">
                <a href="https://x.com/polyaiassistant" target="_blank" rel="noopener noreferrer">
                  X
                </a>
              </bdi>
            </p>
          </div>
        </div>
      </section>
    </>
  );
}
