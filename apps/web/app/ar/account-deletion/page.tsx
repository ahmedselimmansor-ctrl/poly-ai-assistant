// JSX WHITESPACE. Where an inline <bdi> (used to isolate a Latin run inside
// Arabic prose) sits on its OWN source line, JSX strips the preceding text
// node's trailing newline whitespace and the two words render fused —
// "167$شهريًا", "ورصيدcredits". The trailing {" "} markers below are load-bearing
// for that reason, NOT stray formatting: removing one silently re-breaks the
// rendered Arabic, and the defect is invisible in source (it only shows in the
// built HTML).
//
// Arabic twin of (marketing)/account-deletion/page.tsx — the publicly reachable
// account-deletion URL Google Play requires. Both must stay in sync: they are
// hreflang counterparts, and a reviewer may open either one signed-out.
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "حذف حسابك وبياناتك",
  description:
    "كيفية حذف حسابك على Poly AI Assistant وبياناتك: ما الذي يُتلفه الحذف، وأنه لا يمكن التراجع عنه، وكيف تطلبه من التطبيق أو بدونه، وما الذي نحتفظ به لأسباب قانونية ومحاسبية.",
  alternates: {
    canonical: "/ar/account-deletion",
    languages: { ar: "/ar/account-deletion", en: "/account-deletion", "x-default": "/account-deletion" },
  },
  openGraph: {
    title: "حذف حسابك وبياناتك · Poly AI Assistant",
    description:
      "كيفية حذف حسابك على Poly AI Assistant وبياناتك: ما الذي يُتلفه الحذف، وأنه لا يمكن التراجع عنه، وكيف تطلبه من التطبيق أو بدونه، وما الذي نحتفظ به لأسباب قانونية ومحاسبية.",
    url: "https://polyaiassistant.com/ar/account-deletion",
    type: "website",
    locale: "ar_AR",
    alternateLocale: ["en_US"],
  },
  twitter: {
    title: "حذف حسابك وبياناتك · Poly AI Assistant",
    description:
      "كيفية حذف حسابك على Poly AI Assistant وبياناتك: ما الذي يُتلفه الحذف، وأنه لا يمكن التراجع عنه، وكيف تطلبه من التطبيق أو بدونه، وما الذي نحتفظ به لأسباب قانونية ومحاسبية.",
  },
};

const SCHEMA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "الرئيسية", item: "https://polyaiassistant.com/" },
        { "@type": "ListItem", position: 2, name: "حذف الحساب", item: "https://polyaiassistant.com/ar/account-deletion" },
      ],
    },
    {
      "@type": "WebPage",
      name: "حذف الحساب",
      url: "https://polyaiassistant.com/ar/account-deletion",
      inLanguage: "ar",
      description:
        "كيفية حذف حسابك على Poly AI Assistant (الويب وتطبيق أندرويد com.aiworkspace.app)، وما الذي يُحذف، وما الذي يُحتفظ به لأسباب قانونية ومحاسبية.",
      isPartOf: { "@type": "WebSite", name: "Poly AI Assistant", url: "https://polyaiassistant.com/" },
      publisher: { "@type": "Organization", name: "Poly AI Assistant", url: "https://polyaiassistant.com/" },
      dateModified: "2026-08-05",
    },
  ],
};

export default function ArabicAccountDeletionPage() {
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
          <h1 className="mkt-h1">حذف حسابك وبياناتك</h1>
          <p className="mkt-sub">آخر تحديث: <bdi dir="ltr" lang="en">أغسطس 2026</bdi></p>
        </div>
      </section>

      {/* المتن */}
      <section className="mkt-section" style={{ paddingTop: 0 }}>
        <div className="mkt-wrap">
          <div className="mkt-legal-shell">
            <aside className="mkt-toc" aria-label="في هذه الصفحة">
              <details className="mkt-toc-details">
                <summary className="mkt-toc-title">في هذه الصفحة</summary>
                <nav>
                  <ol>
                    <li><a href="#summary">الخلاصة</a></li>
                    <li><a href="#what-gets-deleted">ما الذي يُتلفه الحذف</a></li>
                    <li><a href="#irreversible">الحذف لا رجعة فيه</a></li>
                    <li><a href="#how-to-request">كيف تطلب الحذف</a></li>
                    <li><a href="#shared-links">الروابط التي جعلتها عامة</a></li>
                    <li><a href="#what-we-keep">ما الذي نحتفظ به ولأي مدّة</a></li>
                    <li><a href="#device-data">البيانات على جهاز أندرويد لديك</a></li>
                    <li><a href="#contact-us">تواصل معنا</a></li>
                  </ol>
                </nav>
              </details>
            </aside>

            <div className="mkt-doc-card mkt-legal">
            <h2 className="mkt-h2" id="summary">الخلاصة</h2>
            <p>
              توضّح هذه الصفحة كيفية حذف حسابك على <bdi dir="ltr" lang="en">Poly AI Assistant</bdi> والبيانات المرتبطة به. وهي
              تنطبق على الموقع{" "}
              <Link href="/"><bdi dir="ltr" lang="en">polyaiassistant.com</bdi></Link> وعلى تطبيق أندرويد
              (الحزمة <bdi dir="ltr" lang="en">com.aiworkspace.app</bdi>). وكلاهما يستخدم الحساب نفسه، لذا فإنّ حذف
              الحساب يحذفه في كلّ مكان.
            </p>
            <div className="mkt-legal-callout">
              <p>
                لحذف حسابك، أرسل بريدًا إلكترونيًا إلى{" "}
                <a href="mailto:support@polyaiassistant.com?subject=Delete%20my%20account"><bdi dir="ltr" lang="en">support@polyaiassistant.com</bdi></a>{" "}
                من العنوان الذي سجّلت به، وبموضوع{" "}
                <strong>&laquo;<bdi dir="ltr" lang="en">Delete my account</bdi>&raquo;</strong>. لست بحاجة إلى التطبيق،
                ولا إلى تسجيل الدخول، لإرسال هذا الطلب.
              </p>
            </div>

            <h2 className="mkt-h2" id="what-gets-deleted">ما الذي يُتلفه الحذف</h2>
            <p>عند حذفنا لحسابك، تُحذف معه العناصر التالية من أنظمتنا:</p>
            <ul>
              <li>
                <strong>حسابك.</strong> ملفك الشخصي وعنوان بريدك الإلكتروني وبيانات المصادقة
                وخطّتك ورصيدك المتبقّي وأي جلسات نشطة على جميع الأجهزة.
              </li>
              <li>
                <strong>محادثاتك.</strong> كل محادثة ورسالة، بما في ذلك الملفات والصور المرفوعة
                والأوامر واستجابات النماذج ومصادرها.
              </li>
              <li>
                <strong>مشاريعك.</strong> كل مشروع <bdi dir="ltr" lang="en">Project</bdi> مع تعليماته المخصّصة وملفات
                المعرفة المرفوعة والذاكرة الدائمة وإعدادات النموذج الافتراضي.
              </li>
              <li>
                <strong>صورك المولَّدة.</strong> كل ما في معرض الوسائط لديك، بما في ذلك ملفات
                الصور نفسها، لا سجلّات قاعدة البيانات التي تشير إليها فحسب.
              </li>
              <li>
                <strong>عروضك التقديمية.</strong> كل عرض مولَّد وشرائحه والمهامّ التي أنتجته.
              </li>
              <li>
                <strong>وكل ما يرتبط بالحساب.</strong> المخرجات المحفوظة والتفضيلات والموصّلات
                وسجلّ استهلاك رصيدك.
              </li>
            </ul>

            <h2 className="mkt-h2" id="irreversible">الحذف لا رجعة فيه</h2>
            <p>
              <strong>حذف الحساب نهائي ولا يمكن التراجع عنه.</strong> لا يمكننا استعادة حساب
              محذوف، ولا استرجاع المحادثات أو المشاريع أو الصور أو العروض التقديمية المحذوفة، ولا
              نقلها إلى حساب جديد. وإنشاء حساب جديد لاحقًا بالبريد الإلكتروني نفسه يمنحك حسابًا
              فارغًا، لا حسابك القديم. فإذا أردت الاحتفاظ بأي شيء، فصدّره أو نزّله قبل إرسال
              الطلب.
            </p>
            <p>
              وحذف حسابك لا يُلغي بحدّ ذاته اشتراكًا يتولّى فوترته معالج المدفوعات لدينا. ألغِ
              اشتراكك أوّلًا (انظر <Link href="/ar/refund">سياسة الاسترداد</Link>) حتى لا
              تُفوتر عن مدّة لا يمكنك استخدامها.
            </p>

            <h2 className="mkt-h2" id="how-to-request">كيف تطلب الحذف</h2>
            {/* كانت هذه الصفحة تقول إنه لا يوجد زرّ حذف داخل التطبيق وإن البريد هو
                الآلية كاملةً، ولم يعد ذلك صحيحًا: تطبيق أندرويد يوفّر
                «الإعدادات ← حذف الحساب» (ui/settings/SettingsScreen.kt) عبر
                DELETE /api/auth/account. والطريقان موثَّقان معًا لأن Google Play
                تشترط أن تعمل صفحة الويب لمن أزال التطبيق أو لم يثبّته أصلًا.
                أبقِ هذا متطابقًا مع النسخة الإنجليزية. */}
            <p>
              <strong>من داخل التطبيق.</strong> افتح <strong>الإعدادات</strong> ثم اختر{" "}
              <strong>حذف الحساب</strong>. سيُطلب منك التأكيد، ثم ينفَّذ الحذف فورًا. وإن
              كان لديك اشتراك مدفوع فسيطلب منك التطبيق إلغاءه أوّلًا، حتى لا تُفوتر عن
              مدّة بعد اختفاء الحساب.
            </p>
            <p>
              <strong>من دون التطبيق.</strong> أرسل بريدًا إلكترونيًا إلى{" "}
              <a href="mailto:support@polyaiassistant.com?subject=Delete%20my%20account"><bdi dir="ltr" lang="en">support@polyaiassistant.com</bdi></a>{" "}
              من عنوان البريد المسجَّل على الحساب، تطلب فيه حذفه. ويعمل هذا الطريق من أي متصفّح
              أو تطبيق بريد؛ فلست بحاجة إلى تثبيت التطبيق، ولا إلى تسجيل الدخول. ويرجى تضمين:
            </p>
            <ul>
              <li>عنوان البريد الإلكتروني للحساب المراد حذفه؛</li>
              <li>تصريحًا واضحًا بأنك تريد حذف الحساب وبياناته؛ و</li>
              <li>ما إذا كنت تريد أيضًا إزالة أي روابط مشاركة عامة أنشأتها (انظر أدناه).</li>
            </ul>
            <p>
              وقد نحتاج إلى التحقّق من أنك تملك الحساب قبل التنفيذ؛ فطلب حذف لا نستطيع نسبته
              إلى صاحب الحساب هو وسيلة للاعتداء على حساب شخص آخر، ونفضّل طرح سؤال إضافي على حذف
              البيانات الخطأ. وسنردّ ضمن المُدد التي يفرضها القانون المعمول به، وبعد التحقّق من
              الطلب نحذف البيانات على النحو الموضّح في{" "}
              <Link href="/ar/privacy">سياسة الخصوصية</Link>.
            </p>

            <h2 className="mkt-h2" id="shared-links">الروابط التي جعلتها عامة</h2>
            <p>
              إذا استخدمت ميزة المشاركة لنشر إجابة على رابط{" "}
              <bdi dir="ltr" lang="en">polyaiassistant.com/s/…</bdi> فإنّ تلك النسخة تُخزَّن بمعزل عن حسابك كي يظلّ
              الرابط يعمل لمن أرسلته إليهم. وهي <strong>لا</strong> تُزال تلقائيًا عند حذف
              حسابك؛ إذ تُقطع صلتها بك، لكن الصفحة تبقى منشورة. اذكر ذلك في طلب الحذف وسنحذف تلك
              النسخ أيضًا.
            </p>

            <h2 className="mkt-h2" id="what-we-keep">ما الذي نحتفظ به ولأي مدّة</h2>
            <p>
              لا نحتفظ إلّا بما يُطلَب منّا أو يُسمَح لنا قانونًا بالاحتفاظ به. وعمليًا يعني ذلك
              سجلّات الفوترة والضرائب لعمليات الشراء التي أجريتها بالفعل؛ فمعالج المدفوعات لدينا
              هو التاجر المُسجَّل وعليه الاحتفاظ بسجلّات المعاملات لأغراض محاسبية وضريبية ومكافحة
              الاحتيال، ونحتفظ نحن بالمعلومات المحدودة المتعلّقة بالفوترة التي تلقّيناها منه (مثل
              الخطّة وحالة المعاملة والبلد المستخدَم لأغراض ضريبية) مفصولةً عن حسابك المحذوف.
            </p>
            <p>
              وكما تنصّ <Link href="/ar/privacy">سياسة الخصوصية</Link>، عند إغلاقك للحساب نحذف
              البيانات الشخصية المرتبطة به أو نجعلها مجهولة الهوية خلال مدّة معقولة، ما لم يكن
              يُطلَب منّا أو يُسمَح لنا قانونًا بالاحتفاظ بها، وتُمحى النسخ الاحتياطية وفق جدول
              دوري؛ لذا قد تبقى نسخة في نسخة احتياطية مشفَّرة مدّةً قصيرة بعد اختفاء بياناتك
              الحيّة. ولم نحدّد مدّة احتفاظ رقمية واحدة لهذه السجلّات، لأنّ مُدد الاحتفاظ
              المحاسبية والضريبية المعمول بها تختلف بحسب الولاية القضائية؛ فإذا احتجت المدّة
              الدقيقة التي تنطبق عليك، اسألنا وسنخبرك بها.
            </p>

            <h2 className="mkt-h2" id="device-data">البيانات على جهاز أندرويد لديك</h2>
            <p>
              يخزّن تطبيق أندرويد شيئين على جهازك: ملفّ تعريف ارتباط الجلسة الخاص بك (مشفَّرًا
              بمفتاح محفوظ في <bdi dir="ltr" lang="en">Android Keystore</bdi>) وتفضيلات التطبيق (المظهر واللغة). ويؤدّي
              تسجيل الخروج إلى مسح الجلسة المخزَّنة فورًا، كما تؤدّي إزالة التطبيق إلى إزالة
              الاثنين معًا؛ فالتطبيق مستبعَد من النسخ الاحتياطي في أندرويد، ولا يُنسَخ منه شيء
              خارج الجهاز ليُستعاد لاحقًا. غير أنّ إزالة التطبيق <strong>لا</strong> تحذف حسابك
              ولا البيانات المحفوظة لدينا على خوادمنا؛ استخدم طريق الطلب أعلاه لذلك.
            </p>
            <p>
              أمّا الصور التي حفظتها من التطبيق في معرض جهازك (ضمن{" "}
              <bdi dir="ltr" lang="en">Pictures/Poly AI Assistant</bdi>) فهي ملفاتك على جهازك أنت. وتبقى هناك بعد الحذف،
              ولا يمكن إزالتها إلّا بواسطتك.
            </p>

            <h2 className="mkt-h2" id="contact-us">تواصل معنا</h2>
            <p>
              للأسئلة حول الحذف، أو حول ما نحتفظ به، أو حول ممارسة أي حقّ آخر من حقوق الخصوصية
              (الوصول والتصحيح وقابلية النقل)، تواصل معنا على{" "}
              <a href="mailto:support@polyaiassistant.com"><bdi dir="ltr" lang="en">support@polyaiassistant.com</bdi></a>. وحقوقك
              وكيفية تعاملنا مع بياناتك موضّحة بالكامل في{" "}
              <Link href="/ar/privacy">سياسة الخصوصية</Link>.
            </p>

            <p className="mkt-legal-note">
              <em>
                تصف هذه الصفحة إجراء حذف الحساب لدينا لأغراض إعلامية ولا تشكّل استشارة قانونية.
                وينبغي قراءتها مع سياسة الخصوصية وشروط الخدمة.
              </em>
            </p>

            <div className="mkt-cta-row" style={{ marginTop: 32 }}>
              <Link href="/ar/privacy" className="mkt-btn mkt-btn-primary">
                سياسة الخصوصية
              </Link>
              <Link href="/ar/terms" className="mkt-btn mkt-btn-ghost">
                شروط الخدمة
              </Link>
            </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
