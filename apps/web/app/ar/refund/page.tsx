import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "سياسة الاسترداد: الفوترة والإلغاء",
  description:
    "سياسة الاسترداد في Poly AI Assistant: نافذة استرداد بحسن نية مدّتها 14 يومًا على الاشتراكات الأولى، مفوترة عبر معالج المدفوعات. كيفية طلب الاسترداد أو الإلغاء.",
  alternates: {
    canonical: "/ar/refund",
    languages: { ar: "/ar/refund", en: "/refund", "x-default": "/refund" },
  },
  openGraph: {
    title: "سياسة الاسترداد: الفوترة والإلغاء · Poly AI Assistant",
    description:
      "سياسة الاسترداد في Poly AI Assistant: نافذة استرداد بحسن نية مدّتها 14 يومًا على الاشتراكات الأولى، مفوترة عبر معالج المدفوعات. كيفية طلب الاسترداد أو الإلغاء.",
    url: "https://polyaiassistant.com/ar/refund",
    type: "website",
    locale: "ar_AR",
    alternateLocale: ["en_US"],
  },
  twitter: {
    title: "سياسة الاسترداد: الفوترة والإلغاء · Poly AI Assistant",
    description:
      "سياسة الاسترداد في Poly AI Assistant: نافذة استرداد بحسن نية مدّتها 14 يومًا على الاشتراكات الأولى، مفوترة عبر معالج المدفوعات. كيفية طلب الاسترداد أو الإلغاء.",
  },
};

const SCHEMA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "الرئيسية", item: "https://polyaiassistant.com/" },
        { "@type": "ListItem", position: 2, name: "سياسة الاسترداد", item: "https://polyaiassistant.com/ar/refund" },
      ],
    },
    {
      "@type": "WebPage",
      name: "سياسة الاسترداد",
      url: "https://polyaiassistant.com/ar/refund",
      inLanguage: "ar",
      description:
        "سياسة الاسترداد في Poly AI Assistant: نافذة استرداد بحسن نية مدّتها 14 يومًا للاشتراكات الأولى، مفوترة بالبطاقة عبر معالج المدفوعات، بالإضافة إلى ما هو غير قابل للاسترداد وكيفية الإلغاء.",
      isPartOf: { "@type": "WebSite", name: "Poly AI Assistant", url: "https://polyaiassistant.com/" },
      publisher: { "@type": "Organization", name: "Poly AI Assistant", url: "https://polyaiassistant.com/" },
      dateModified: "2026-06-01",
    },
  ],
};

export default function ArabicRefundPolicyPage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(SCHEMA) }}
      />

      {/* الواجهة */}
      <section className="mkt-section mkt-hero mkt-hero--legal">
        <div className="mkt-wrap">
          <span className="mkt-eyebrow">قانوني</span>
          <h1 className="mkt-h1">سياسة الاسترداد</h1>
          <p className="mkt-sub">آخر تحديث: <bdi dir="ltr" lang="en">يونيو 2026</bdi></p>
        </div>
      </section>

      {/* المتن القانوني */}
      <section className="mkt-section" style={{ paddingTop: 0 }}>
        <div className="mkt-wrap">
          <div className="mkt-legal-shell">
            <aside className="mkt-toc" aria-label="في هذه الصفحة">
              <details className="mkt-toc-details">
                <summary className="mkt-toc-title">في هذه الصفحة</summary>
                <nav>
                  <ol>
                    <li><a href="#overview">1. نظرة عامة</a></li>
                    <li><a href="#free-plan">2. الخطة المجانية</a></li>
                    <li><a href="#subscriptions">3. الاشتراكات والفوترة</a></li>
                    <li><a href="#refund-window">4. نافذة الاسترداد لمدّة 14 يومًا للمشتريات الأولى</a></li>
                    <li><a href="#non-refundable">5. ما هو غير قابل للاسترداد</a></li>
                    <li><a href="#how-to-request">6. كيفية طلب الاسترداد</a></li>
                    <li><a href="#cancellation">7. الإلغاء</a></li>
                    <li><a href="#chargebacks">8. المطالبات العكسية</a></li>
                    <li><a href="#contact">9. التواصل</a></li>
                  </ol>
                </nav>
              </details>
            </aside>

            <div className="mkt-doc-card mkt-legal">
            <h2 className="mkt-h2" id="overview">1. نظرة عامة</h2>
            <p>
              توضّح سياسة الاسترداد هذه كيفية عمل عمليات الاسترداد والإلغاء للاشتراكات المدفوعة
              في <bdi dir="ltr" lang="en">Poly AI Assistant</bdi> (&laquo;Poly AI Assistant&raquo;، &laquo;نحن&raquo; أو &laquo;لنا&raquo;)،
              مساحة العمل بالذكاء الاصطناعي بالعربية والإنجليزية المتاحة عبر الويب. نريدك
              أن تشعر بالثقة عند تجربة <bdi dir="ltr" lang="en">Poly AI Assistant</bdi>، لذا نبقي هذه السياسة واضحة وعادلة. وهي تشكّل
              جزءًا من{" "}
              <Link href="/ar/terms">شروط الخدمة</Link> الخاصة بنا وينبغي قراءتها معها.
            </p>
            <p>
              باختصار: الخطة المجانية لا تُحمّلك أي رسوم أبدًا، وتأتي الخطط المدفوعة مع نافذة
              استرداد بحسن نية مدّتها 14 يومًا على أول عملية شراء لاشتراكك، ويمكنك الإلغاء في أي
              وقت، وتُعالَج عمليات الاسترداد عبر معالج المدفوعات لدينا.
            </p>

            <h2 className="mkt-h2" id="free-plan">2. الخطة المجانية</h2>
            <p>
              تتضمّن خطة <bdi dir="ltr" lang="en">Poly AI Assistant</bdi> المجانية 200 وحدة رصيد شهريًا ولا تتطلّب وسيلة دفع. ولأنّ
              الخطة المجانية لا تُحمّلك أي رسوم أبدًا، فليس هناك ما يُسترَدّ. ويمكنك استخدام
              الخطة المجانية للمدّة التي تشاء، ويمكنك الترقية إلى خطة مدفوعة متى كنت مستعدًّا.
            </p>

            <h2 className="mkt-h2" id="subscriptions">3. الاشتراكات والفوترة</h2>
            <p>
              الخطط المدفوعة في <bdi dir="ltr" lang="en">Poly AI Assistant</bdi> اشتراكات متكرّرة، تُفوتَر شهريًا:
            </p>
            <ul>
              <li>
                <strong><bdi dir="ltr" lang="en">Pro</bdi></strong>: خطة مدفوعة شهرية بحصّة رصيد أكبر من الخطة المجانية.
              </li>
              <li>
                <strong><bdi dir="ltr" lang="en">Max</bdi></strong>: أعلى خطة مدفوعة، بأكبر حصّة رصيد شهرية.
              </li>
            </ul>
            <p>
              يظهر السعر الحالي وحصّة الرصيد لكل خطة على{" "}
              <Link href="/ar/pricing">صفحة الأسعار</Link> وعند إتمام الدفع. وتسحب كل خطة من رصيد
              شهري واحد مشترك، حيث تعادل وحدة الرصيد الواحدة سنتًا أمريكيًا
              واحدًا. وتُفوتَر الخطط المدفوعة بأمان بالبطاقة (<bdi dir="ltr" lang="en">Visa</bdi> و<bdi dir="ltr" lang="en">Mastercard</bdi> و<bdi dir="ltr" lang="en">American Express</bdi>) عبر <strong>معالج المدفوعات</strong> لدينا، الذي يتولّى إتمام الدفع
              والفوترة ووسائل الدفع واحتساب أي ضرائب وضريبة قيمة مضافة مطبَّقة وتحصيلها. ونعمل
              مع معالج المدفوعات لمراجعة عمليات الاسترداد المؤهَّلة وإصدارها بما يتوافق مع هذه
              السياسة. والفوترة شهرية دائمًا، ويمكنك الإلغاء في أي وقت.
            </p>

            <h2 className="mkt-h2" id="refund-window">4. نافذة الاسترداد لمدّة 14 يومًا للمشتريات الأولى</h2>
            <p>
              نقدّم <strong>نافذة استرداد مدّتها 14 يومًا</strong> على أول عملية شراء
              لاشتراكك. إذا كنت مشتركًا لأول مرّة في خطة مدفوعة ووجدت أنّ <bdi dir="ltr" lang="en">Poly AI Assistant</bdi> ليس الخيار
              المناسب لك، فتواصل معنا خلال 14 يومًا من ذلك الاستقطاع الأول وسنرتّب لك استردادًا
              كاملًا لتلك الدفعة الأولى. لا نماذج طويلة ولا إلحاح في البيع.
            </p>
            <p>
              وخارج هذه النافذة، نظلّ نسعى للإنصاف. فنحن نراجع كل طلب على أساس حسن النية،
              وسننظر في عمليات الاسترداد حيثما وُجدت مشكلة حقيقية، على سبيل المثال استقطاع
              مزدوج، أو خطأ فوترة واضح، أو مشكلة في الخدمة منعتك من استخدام ما دفعت مقابله.
              وحيثما تفرض قوانين حماية المستهلك في بلدك ذلك، قد تتمتّع أيضًا بحقوق قانونية
              إضافية لا تحدّها هذه السياسة.
            </p>

            <h2 className="mkt-h2" id="non-refundable">5. ما هو غير قابل للاسترداد</h2>
            <p>
              للحفاظ على تسعير مستدام وعادل للجميع، فإنّ ما يلي غير قابل للاسترداد بوجه عام:
            </p>
            <ul>
              <li>
                <strong>الرصيد المُستهلَك والاستخدام.</strong> الرصيد والاستخدام المُنفَقان
                فعليًا خلال فترة الفوترة (على سبيل المثال المحادثة والبحث المعمّق وتوليد الصور
                والعروض التقديمية) يعكسان تكاليف حوسبة
                فعلية وغير قابلين للاسترداد.
              </li>
              <li>
                <strong>الفترات الجزئية بعد نافذة الاسترداد.</strong> بمجرّد انقضاء نافذة الـ
                14 يومًا، لا تُسترَدّ عمومًا رسوم التجديد ولا الجزء المتبقّي غير المُستخدَم من
                فترة الفوترة الحالية. وبدلًا من ذلك، تستمرّ خطّتك في العمل حتى نهاية الفترة التي
                دفعت مقابلها بالفعل (انظر «الإلغاء» أدناه).
              </li>
              <li>
                <strong>الطلبات المتكرّرة أو المسيئة.</strong> يجوز لنا رفض عمليات الاسترداد
                التي يبدو أنها تُسيء استخدام هذه السياسة، على سبيل المثال الاشتراك المتكرّر
                واستخدام حصّة كبيرة من الرصيد ثم طلب الاسترداد.
              </li>
            </ul>

            <h2 className="mkt-h2" id="how-to-request">6. كيفية طلب الاسترداد</h2>
            <p>
              هناك طريقتان بسيطتان لطلب الاسترداد:
            </p>
            <ul>
              <li>
                <strong>راسلنا عبر البريد الإلكتروني</strong> على{" "}
                <a href="mailto:support@polyaiassistant.com"><bdi dir="ltr" lang="en">support@polyaiassistant.com</bdi></a> من العنوان
                المسجَّل في حسابك وأخبرنا باختصار بما حدث.
              </li>
              <li>
                <strong>استخدم إيصال الدفع الخاص بك.</strong> يتضمّن الإيصال المُرسَل إليك عبر
                البريد الإلكتروني بعد إتمام الدفع التفاصيل اللازمة لتحديد عملية شرائك والتواصل
                مع دعم الفوترة.
              </li>
            </ul>
            <p>
              لمساعدتنا على معالجة طلبك بسرعة، يرجى تضمين{" "}
              <strong>معرّف الطلب</strong> (الظاهر على إيصال الدفع)، والبريد الإلكتروني المسجَّل
              في حسابك، وسبب الطلب. ونهدف إلى الإقرار باستلام طلبات الاسترداد خلال بضعة أيام
              عمل. وبمجرّد الموافقة على الاسترداد، يُصدَر إلى وسيلة الدفع الأصلية؛ ويعتمد الوقت
              الذي يستغرقه ظهوره في كشف حسابك على البنك أو مزوّد البطاقة الخاص بك.
            </p>

            <h2 className="mkt-h2" id="cancellation">7. الإلغاء</h2>
            <p>
              يمكنك <strong>الإلغاء في أي وقت</strong> من إعدادات حسابك أو الفوترة. وعند
              الإلغاء:
            </p>
            <ul>
              <li>
                تظلّ ميزاتك المدفوعة ورصيدك نشطة حتى{" "}
                <strong>نهاية فترة الفوترة الحالية</strong> التي دفعت مقابلها بالفعل.
              </li>
              <li>
                <strong>لا يتجدّد اشتراكك تلقائيًا</strong> بعد الإلغاء، لذا لن يُعاد استقطاع
                أي مبلغ منك.
              </li>
              <li>
                في نهاية الفترة، ينتقل حسابك إلى الخطة المجانية؛ وتظلّ مساحاتك وملفاتك مرتبطة
                بحسابك بما يتوافق مع{" "}
                <Link href="/ar/terms">شروطنا</Link>.
              </li>
            </ul>
            <p>
              يوقف الإلغاء عمليات التجديد المستقبلية لكنه ليس في حدّ ذاته استردادًا. وإذا كنت
              ترغب أيضًا في استرداد استقطاع حديث، فاطلبه على النحو الموضّح أعلاه كي نتمكّن من
              مراجعته بموجب هذه السياسة.
            </p>

            <h2 className="mkt-h2" id="chargebacks">8. المطالبات العكسية</h2>
            <p>
              إذا كنت تعتقد أنه قد جرى استقطاع مبلغ منك عن طريق الخطأ، فيرجى التواصل معنا أولًا
              على{" "}
              <a href="mailto:support@polyaiassistant.com"><bdi dir="ltr" lang="en">support@polyaiassistant.com</bdi></a>. فبإمكاننا في
              الغالب حلّ مشكلات الفوترة بشكل أسرع وأيسر من نزاع بنكي. وقد يؤدّي تقديم مطالبة
              عكسية أو نزاع دفع لدى البنك أو مزوّد البطاقة قبل التواصل معنا إلى تعليق حسابك أثناء
              التحقيق في النزاع. ونحتفظ بالحق في الطعن في المطالبات العكسية التي تتعارض مع هذه
              السياسة أو مع{" "}
              <Link href="/ar/terms">شروط الخدمة</Link> الخاصة بنا.
            </p>

            <h2 className="mkt-h2" id="contact">9. التواصل</h2>
            <p>
              هل لديك أسئلة بشأن استقطاع أو استرداد أو إلغاء؟ يسعدنا مساعدتك. راسلنا على{" "}
              <a href="mailto:support@polyaiassistant.com"><bdi dir="ltr" lang="en">support@polyaiassistant.com</bdi></a> وضمّن معرّف
              الطلب كي نتمكّن من العثور على عملية شرائك بسرعة.
            </p>

            <p className="mkt-legal-note">
              <em>
                تُقدَّم سياسة الاسترداد هذه لأغراض إعلامية عامة وينبغي مراجعتها مع مستشار قانوني
                مؤهَّل قبل الاعتماد عليها. وحيثما تمنحك قوانين حماية المستهلك المحلية حقوقًا
                أكبر، فإنّ تلك الحقوق تنطبق.
              </em>
            </p>

            <div className="mkt-cta-row" style={{ marginTop: 32 }}>
              <Link href="/ar/pricing" className="mkt-btn mkt-btn-primary">
                عرض الأسعار
              </Link>
              <Link href="/ar/terms" className="mkt-btn mkt-btn-ghost">
                اقرأ الشروط
              </Link>
            </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
