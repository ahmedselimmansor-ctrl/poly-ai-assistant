import Link from "next/link";
import { MktIcon } from "../../(marketing)/mkt-icons";

// التوأم العربي لـ (marketing)/pricing/PricingPlans.tsx: شبكة الخطط الثلاث
// (Free/Pro/Max) + صفّ الثقة تحتها.
//
// خلافًا للنسخة الإنجليزية هذا المكوّن ليس "use client": النسخة الإنجليزية
// جزيرة عميل فقط لأنها تستدعي useId()، والشجرة العربية تشحن عمدًا صفرًا من
// جافاسكربت العميل (انظر التعليق في ar/layout.tsx) كي تصل النسخة العربية
// كاملة في HTML الأوّلي للزواحف. ولمّا كان في الصفحة نسخة واحدة فقط من هذه
// الشبكة، يكفي معرّف ثابت بدل معرّف مولّد.
//
// لا فوترة سنوية: Polar (internal/payments/plans.go) لا يملك إلا منتجات شهرية،
// وقد أُزيل مبدّل «شهري/سنوي» من الصفحة الإنجليزية لأنه كان يَعِد بخيار فوترة
// غير موجود على الخادم. لا تُعِده هنا.

const NOTE_ID = "ar-plan-grid-note";

type Feature = {
  text: string;
  // عنوان فاصل («كل ما في …») لا ميزة، فيُعرض دون علامة ✓. النسخة الإنجليزية
  // تستنتج ذلك من endsWith("plus:")، وهو استنتاج لا يصلح للعربية لأن الجملة
  // لا تنتهي بالكلمة نفسها، فالراية هنا صريحة.
  divider?: boolean;
};

type Plan = {
  name: string; // اسم المنتج في Polar، ويبقى لاتينيًا كما هو في الفوترة
  slug: string; // معرّف الخطة في رابط التسجيل العميق
  monthly: number; // دولار / شهر (0 = مجانًا)
  blurb: string;
  cta: string;
  anchor: string; // سطر القيمة لكل طبقة
  features: Feature[];
};

// الأسعار والأرصدة مطابقة لـ backend/internal/billing/plans.go
// (free: 0$ / 200 · pro: 20$ / 1000 · max: 167$ / 8350) وللنماذج المفتوحة في
// كل طبقة هناك. أي تعديل هنا يجب أن يتبع ذلك الملف لا العكس.
const PLANS: Plan[] = [
  {
    name: "Free",
    slug: "free",
    monthly: 0,
    blurb: "الإمكانات الأربع كلّها بلا تكلفة، ودون بطاقة ائتمان.",
    cta: "ابدأ مجانًا",
    // «نحو» بدل «≈»: الرمز الرياضي محايد الاتجاه، فيقفز إلى طرف السطر الخطأ
    // في بداية فقرة عربية ما لم يُغلَّف بـ bdi، والكلمة أصحّ عربيةً على أي حال.
    anchor: "نحو 20 ردًّا في المحادثة أو صورتان شهريًا",
    features: [
      { text: "200 رصيد كل شهر" },
      { text: "العروض التقديمية القابلة للتحرير، وتصدير PPTX وPDF وMarkdown" },
      { text: "البحث المعمّق (3 أرصدة للدور)" },
      { text: "Projects بالملفات والذاكرة، وArtifacts بسجلّ نسخ" },
      { text: "المحادثة مع Qwen 3.7 Flash بإدخال الصور، والصور بـ Nano Banana 2 Lite" },
      { text: "تطبيق سطح المكتب لـ Windows" },
    ],
  },
  {
    name: "Pro",
    slug: "pro",
    monthly: 20,
    blurb: "مساحة أوسع للعمل اليومي عبر النماذج المفتوحة.",
    cta: "احصل على Pro",
    anchor: "نحو 100 ردّ في المحادثة أو 12 صورةً شهريًا",
    features: [
      { text: "1,000 رصيد كل شهر" },
      { text: "كل ما في Free، بالإضافة إلى:", divider: true },
      { text: "Gemini Pro 3.1 وGPT 5.6 Luna وGrok 4.5" },
      { text: "Qwen 3.8 Max وQwen 3.7 Plus" },
      { text: "إدخال الصور في كل النماذج عدا Grok" },
    ],
  },
  {
    name: "Max",
    slug: "max",
    monthly: 167,
    blurb: "كل نموذج نقدّمه، وبأعلى الحدود.",
    cta: "احصل على Max",
    anchor: "نحو 835 ردًّا في المحادثة أو 100 صورة شهريًا",
    features: [
      { text: "8,350 رصيدًا كل شهر" },
      { text: "كل ما في Pro، بالإضافة إلى:", divider: true },
      { text: "Claude Opus 5 وSonnet 5" },
      { text: "GPT 5.6 Sol وTerra" },
      { text: "النماذج النصّية الـ 10 كلّها، وكل نماذج الصور" },
    ],
  },
];

export default function ArabicPricingPlans() {
  return (
    <>
      <div className="mkt-plan-grid" aria-describedby={NOTE_ID}>
        {PLANS.map((plan) => {
          const isFree = plan.monthly === 0;
          // البطاقات الثلاث متطابقة التنسيق عن قصد: الحلقة المتدرّجة والتوهّج
          // نفسه (marketing.css ‏.mkt-plan) وزرّ الدعوة المتدرّج نفسه. لا شارة
          // «الأكثر شيوعًا» ولا بطاقة مرفوعة، فهذا ما استقرّت عليه الصفحة
          // الإنجليزية بطلب صريح، والصفحة العربية تطابقها لا تفارقها.
          return (
            <div key={plan.slug} className="mkt-plan">
              {/* اسم الخطة اسم منتج لاتيني في الفوترة، فيُعزل اتجاهيًّا. */}
              <h3 className="mkt-plan-name">
                <bdi dir="ltr" lang="en">{plan.name}</bdi>
              </h3>
              <div className="mkt-price">
                <bdi dir="ltr" lang="en">${plan.monthly}</bdi>
                <small>{isFree ? " للأبد" : " / شهريًا"}</small>
              </div>
              <p className="mkt-plan-anchor">{plan.anchor}</p>
              <p className="mkt-sub" style={{ marginTop: 4 }}>
                {plan.blurb}
              </p>
              <Link
                href={isFree ? "/signup" : `/signup?plan=${plan.slug}`}
                className="mkt-btn mkt-btn-primary"
              >
                {plan.cta}
              </Link>
              <ul className="mkt-plan-features">
                {plan.features.map((f) => (
                  <li key={f.text} className={f.divider ? "mkt-plan-divider" : undefined}>
                    {f.text}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      {/* صفّ الثقة/الأمان تحت الشبكة. */}
      <div className="mkt-security-row" id={NOTE_ID}>
        <span className="mkt-security-pill">
          {MktIcon.shield}
          الدفع بالبطاقة مؤمَّن عبر <bdi dir="ltr" lang="en">Polar</bdi>
        </span>
        <span className="mkt-security-pill">
          {MktIcon.shield}
          ألغِ متى شئت، دون ارتباط
        </span>
        {/* ضمان الاسترداد يقود إلى سياسة الاسترداد العربية. */}
        <Link href="/ar/refund" className="mkt-security-pill">
          {MktIcon.shield}
          ضمان استرداد خلال 14 يومًا
        </Link>
        <span className="mkt-security-pill">
          {MktIcon.shield}
          مشاريعك وبياناتك تبقى ملكك
        </span>
      </div>
    </>
  );
}
