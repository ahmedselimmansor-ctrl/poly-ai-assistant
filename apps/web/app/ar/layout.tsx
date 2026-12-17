import Link from "next/link";
import "../(marketing)/marketing.css";
import { MarketingNav } from "../(marketing)/MarketingNav";
import { ScrollReveal } from "../(marketing)/ScrollReveal";

// Arabic (RTL) chrome for the public Arabic marketing surface (/ar/models …).
// Lives OUTSIDE the (marketing) route group so it does not inherit the English
// LTR marketing layout: it provides its own dir="rtl", Arabic nav + footer.
// Server component (no client JS) so the full Arabic copy ships in the initial
// HTML for crawlers. AppShell skips the app sidebar for /ar (MARKETING_ROUTE).
export default function ArabicMarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mkt" dir="rtl" lang="ar">
      <a href="#main-content" className="mkt-skip-link">تخطَّ إلى المحتوى</a>
      <MarketingNav locale="ar" />
      <ScrollReveal />

      <main className="mkt-main" id="main-content" tabIndex={-1}>{children}</main>

      <footer className="mkt-footer" aria-label="تذييل">
        <div className="mkt-footer-inner">
          {/* الصنف mkt-foot-col--brand بدل maxWidth مضمّن: قاعدة ≤480px
              (.mkt-foot-col{max-width:100%}) تتغلّب على الصنف بترتيب المصدر، وهو ما
              لا يسمح به نمط مضمّن. مع النمط المضمّن كان عمود العلامة يبقى 300px عند
              375-430px بينما تبلغ الأعمدة الشقيقة 324-379px، فيظهر النصّ العربي
              أضيق وأطول ومهترئ الحافة. يطابق (marketing)/layout.tsx. */}
          <div className="mkt-foot-col mkt-foot-col--brand">
            <Link href="/ar/models" className="mkt-brand" style={{ marginBottom: 6 }}>
              <img src="/aiworkspace-icon.png" alt="" width={24} height={24} loading="lazy" decoding="async" />
              Poly AI Assistant
            </Link>
            <p style={{ color: "var(--muted)", fontSize: 14, lineHeight: 1.7, margin: 0 }}>
              مساعد ذكاء اصطناعي واحد: عروض تقديمية كاملة قابلة للتحرير، وبحث معمّق يعيد تقريرًا مهيكلًا باستشهادات داخل النصّ، ومشاريع <bdi dir="ltr" lang="en">Projects</bdi> مؤسَّسة على ملفاتك وتعليماتك وذاكرتك، و<bdi dir="ltr" lang="en">Artifacts</bdi> تُعرض حيّة وتُشارَك برابط. حادِث 10 نماذج نصّية وولّد الصور، على الويب وعلى تطبيق سطح المكتب لـ <bdi dir="ltr" lang="en">Windows</bdi>.
            </p>
          </div>
          <div className="mkt-foot-col">
            <h2>المنتج</h2>
            <Link href="/ar/product">نظرة عامة</Link>
            <Link href="/ar/models">النماذج</Link>
            <Link href="/ar/use-cases">حالات الاستخدام</Link>
            {/* صارت الأسعار صفحة عربية قائمة بذاتها (‏ar/pricing)، فلم يعد هذا
                الرابط يخرج إلى الإنجليزية، ومن ثمّ سقط hrefLang="en" عنه. */}
            <Link href="/ar/pricing">الأسعار</Link>
          </div>
          <div className="mkt-foot-col">
            <h2>الإمكانات</h2>
            <Link href="/features/presentation" hrefLang="en" lang="en">العروض التقديمية</Link>
            <Link href="/ar/deep-research">البحث المعمّق</Link>
            <Link href="/features/image" hrefLang="en" lang="en">الصور</Link>
            {/* لا يوجد مسار /ar/download، فيقصد الرابط العربي صفحة التحميل
                الإنجليزية عمدًا (المثبِّت نفسه لا لغة له). */}
            <Link href="/download" hrefLang="en">تطبيق سطح المكتب</Link>
          </div>
          <div className="mkt-foot-col">
            <h2>الشركة</h2>
            <Link href="/ar/about">من نحن</Link>
            <Link href="/ar/company">الشركة</Link>
          </div>
          <div className="mkt-foot-col">
            <h2>قانوني</h2>
            <Link href="/ar/privacy">الخصوصية</Link>
            <Link href="/ar/terms">الشروط</Link>
            <Link href="/ar/refund">سياسة الاسترداد</Link>
          </div>
          <div className="mkt-foot-col">
            <h2>ابدأ الآن</h2>
            <Link href="/signup" className="mkt-btn mkt-btn-primary mkt-btn-sm">ابدأ مجانًا</Link>
            <Link href="/models" hrefLang="en" lang="en" aria-label="Switch to English">English</Link>
          </div>
          <div className="mkt-foot-col">
            <h2>تواصل</h2>
            <div style={{ display: "flex", gap: 8 }}>
              <a
                href="https://www.linkedin.com/company/polyaiassistant"
                rel="me noopener"
                target="_blank"
                className="mkt-icon-btn"
                aria-label="Poly AI Assistant على لينكدإن"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.42v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.07 2.07 0 1 1 0-4.14 2.07 2.07 0 0 1 0 4.14zM7.12 20.45H3.55V9h3.57v11.45zM22.22 0H1.77C.8 0 0 .78 0 1.75v20.5C0 23.22.8 24 1.77 24h20.45c.98 0 1.78-.78 1.78-1.75V1.75C24 .78 23.2 0 22.22 0z" />
                </svg>
              </a>
              <a
                href="https://x.com/polyaiassistant"
                rel="me noopener"
                target="_blank"
                className="mkt-icon-btn"
                aria-label="Poly AI Assistant على منصة X"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M18.24 2.25h3.31l-7.23 8.26 8.5 11.24h-6.66l-5.21-6.82-5.97 6.82H1.66l7.73-8.84L1.25 2.25h6.83l4.71 6.23 5.45-6.23zm-1.16 17.52h1.83L7.01 4.13H5.05l12.03 15.64z" />
                </svg>
              </a>
            </div>
          </div>
        </div>
        <div className="mkt-foot-legal">© {2026} Poly AI Assistant · <a href="https://polyaiassistant.com" hrefLang="en"><bdi lang="en" dir="ltr">polyaiassistant.com</bdi></a> · مساعد ذكاء اصطناعي واحد، على الويب وسطح المكتب</div>
      </footer>
    </div>
  );
}
