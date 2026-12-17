import Link from "next/link";
import "./marketing.css";
import { MarketingNav } from "./MarketingNav";
import { ScrollReveal } from "./ScrollReveal";

// Shared chrome for the PUBLIC marketing pages (/product, /pricing, /about).
// These render chrome-free of the app sidebar (AppShell skips its shell for
// these routes) and get their own marketing nav + footer instead. Server
// component (no client JS) so the full marketed copy is in the initial HTML
// for crawlers.
export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    // Force LTR: this layout's copy is English, so it must not inherit dir="rtl"
    // from <html> when the user's saved locale is Arabic (that flipped the page
    // to RTL and broke the bidi: period at line-start, brand on the right).
    <div className="mkt" dir="ltr" lang="en">
      {/* WCAG 2.4.1 (Bypass Blocks): let keyboard/SR users jump past the nav on
          every page. Visually hidden until focused (see .mkt-skip-link). */}
      <a href="#main-content" className="mkt-skip-link">Skip to content</a>
      <MarketingNav locale="en" />
      <ScrollReveal />

      <main id="main-content" tabIndex={-1} className="mkt-main">{children}</main>

      <footer className="mkt-footer">
        <div className="mkt-footer-inner">
          <div className="mkt-foot-col mkt-foot-col--brand">
            <Link href="/" className="mkt-brand" style={{ marginBottom: 6 }}>
              <img src="/aiworkspace-icon.png" alt="" width={24} height={24} loading="lazy" decoding="async" />
              Poly AI Assistant
            </Link>
            <p style={{ color: "var(--muted)", fontSize: 14, lineHeight: 1.55, margin: 0 }}>
              An all-in-one AI assistant: build editable Presentation decks, run Deep Research that cites every claim, keep Projects grounded in your own files and memory, and save Artifacts that render live. Chat with 10 leading models on the web or in the Windows desktop app. English and Arabic, with full right-to-left support.
            </p>
          </div>
          <div className="mkt-foot-col">
            <h2>Product</h2>
            <Link href="/product">Overview</Link>
            <Link href="/models">Models</Link>
            <Link href="/pricing">Pricing</Link>
            <Link href="/use-cases">Use cases</Link>
          </div>
          <div className="mkt-foot-col">
            <h2>Features</h2>
            <Link href="/features/presentation">Presentation</Link>
            <Link href="/deep-research">Deep Research</Link>
            <Link href="/features/image">Image</Link>
          </div>
          <div className="mkt-foot-col">
            <h2>Company</h2>
            <Link href="/about">About</Link>
            <Link href="/company">Company</Link>
          </div>
          <div className="mkt-foot-col">
            <h2>Legal</h2>
            <Link href="/privacy">Privacy</Link>
            <Link href="/terms">Terms</Link>
            <Link href="/refund">Refund</Link>
          </div>
          <div className="mkt-foot-col">
            <h2>Get started</h2>
            <Link href="/download">Windows desktop app</Link>
            <Link href="/signup" className="mkt-btn mkt-btn-primary mkt-btn-sm">Start free</Link>
          </div>
          <div className="mkt-foot-col">
            <h2 lang="ar" dir="rtl">العربية</h2>
            <Link href="/ar/models" hrefLang="ar" lang="ar">النماذج</Link>
            <Link href="/ar/use-cases" hrefLang="ar" lang="ar">حالات الاستخدام</Link>
          </div>
          <div className="mkt-foot-col">
            <h2>Connect</h2>
            <div style={{ display: "flex", gap: 8 }}>
              <a
                href="https://www.linkedin.com/company/polyaiassistant"
                rel="me noopener"
                target="_blank"
                className="mkt-icon-btn"
                aria-label="Poly AI Assistant on LinkedIn"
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
                aria-label="Poly AI Assistant on X"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M18.24 2.25h3.31l-7.23 8.26 8.5 11.24h-6.66l-5.21-6.82-5.97 6.82H1.66l7.73-8.84L1.25 2.25h6.83l4.71 6.23 5.45-6.23zm-1.16 17.52h1.83L7.01 4.13H5.05l12.03 15.64z" />
                </svg>
              </a>
            </div>
          </div>
        </div>
        <div className="mkt-foot-legal">© {new Date().getFullYear()} Poly AI Assistant · polyaiassistant.com · The all-in-one AI assistant, on the web and on Windows</div>
      </footer>
    </div>
  );
}
