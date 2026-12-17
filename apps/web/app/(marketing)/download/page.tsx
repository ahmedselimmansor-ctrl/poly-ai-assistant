import type { Metadata } from "next";
import type { CSSProperties } from "react";
import Link from "next/link";
import { DownloadCta } from "./DownloadCta";
import {
  DESKTOP_VERSION,
  DESKTOP_SIZE_MB,
  DESKTOP_MIN_OS,
} from "../../lib/desktop";

export const metadata: Metadata = {
  title: "Download the Poly AI Assistant Desktop App for Windows",
  description:
        // ~155 هو حدّ مقتطف نتائج البحث. This description was already over budget
    // before the wording change and the swap pushed it to 187; trimmed under it.
    "Get Poly AI Assistant as a native Windows app: Presentation, Deep Research, Projects and Artifacts in their own window, always signed in. Windows 10 & 11.",
  alternates: { canonical: "/download" },
  openGraph: {
    title: "Download Poly AI Assistant for Windows",
    description:
      "The full Poly AI Assistant in a native Windows window: editable decks, cited Deep Research, Projects and Artifacts. Free download.",
    url: "https://polyaiassistant.com/download",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Download Poly AI Assistant for Windows",
    description:
      "The full Poly AI Assistant in a native Windows window. Free download for Windows 10 & 11.",
  },
};

const SCHEMA = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "Poly AI Assistant Desktop",
  operatingSystem: "Windows 10, Windows 11",
  applicationCategory: "BusinessApplication",
  softwareVersion: DESKTOP_VERSION,
  downloadUrl: "https://polyaiassistant.com/download/windows",
  url: "https://polyaiassistant.com/download",
  description:
    "Poly AI Assistant for Windows: the all-in-one AI assistant as a native desktop app, with Presentation, Deep Research, Projects, Artifacts and 10 leading text models in a dedicated window.",
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
};

// Restrained line-icon set for the feature cards (stroke, inherits currentColor
// via .mkt-card-ic). Kept inline so the page is self-contained.
const ICONS = {
  window: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M3 9h18" />
      <circle cx="6.5" cy="6.5" r=".6" fill="currentColor" />
      <circle cx="9" cy="6.5" r=".6" fill="currentColor" />
    </svg>
  ),
  key: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
      <circle cx="8" cy="15" r="4" />
      <path d="M10.8 12.2 20 3M17 6l2.5 2.5M14 9l2 2" />
    </svg>
  ),
  bell: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 9a6 6 0 0 1 12 0c0 5 2 6 2 6H4s2-1 2-6Z" />
      <path d="M9.5 20a2.5 2.5 0 0 0 5 0" />
    </svg>
  ),
};

// Per-card accent hook (.mkt-card reads --card-accent to tint its icon tile).
// Cast because CSSProperties doesn't type custom properties across React versions.
const accent = (c: string): CSSProperties => ({ ["--card-accent"]: c } as CSSProperties);

// A number badge for the install steps, matching .mkt-card-ic geometry.
function StepBadge({ n }: { n: number }) {
  return (
    <span
      className="mkt-card-ic"
      aria-hidden="true"
      style={{ fontFamily: "var(--serif)", fontSize: 22, fontWeight: 400 }}
    >
      {n}
    </span>
  );
}

export default function DownloadPage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(SCHEMA) }}
      />

      {/* ── Hero ──────────────────────────────────────────────────────── */}
      <section className="mkt-section mkt-hero">
        <div className="mkt-wrap mkt-center" data-reveal>
          <div className="mkt-hero-text">
            <span className="mkt-eyebrow">Desktop app · Windows</span>
            <h1 className="mkt-h1">Poly AI Assistant, in a window of its own</h1>
            <p className="mkt-lede">
              The whole workspace as a native Windows app: editable Presentation
              decks, <Link href="/deep-research">Deep Research</Link> reports that
              cite every claim, Projects grounded in your own files, and Artifacts
              that render live, with 13 chat models and image generation behind
              them. One click from your taskbar, signed in for good, with none of
              the browser in the way. Prefer a tab? The web app at polyaiassistant.com
              has all of it too.
            </p>
            <DownloadCta version={DESKTOP_VERSION} sizeMb={DESKTOP_SIZE_MB} />

            <div className="mkt-security-row" data-reveal>
              <span className="mkt-security-pill">{DESKTOP_MIN_OS}</span>
              <span className="mkt-security-pill">Stays signed in</span>
              <span className="mkt-security-pill">Updates itself</span>
              <span className="mkt-security-pill">Same account as the web</span>
            </div>
          </div>

          {/* Hero visual: a stylized app window so the page shows what you get:
              a real desktop frame, not a browser tab. Theme-aware via tokens. */}
          <div className="mkt-hero-visual" data-reveal>
            <div
              className="mkt-frame"
              style={{ padding: 0, overflow: "hidden", borderRadius: 16 }}
            >
              <div aria-hidden="true" style={{ background: "var(--panel-solid)" }}>
                {/* Title bar */}
                <div
                  style={{
                    display: "flex", alignItems: "center", gap: 8,
                    padding: "10px 14px", borderBottom: "1px solid var(--border)",
                  }}
                >
                  {/* Intentional macOS traffic-light window-control colors (not tokens). */}
                  <span style={{ display: "inline-flex", gap: 6 }}>
                    <span style={{ width: 10, height: 10, borderRadius: "50%", background: "#ff5f57" }} />
                    <span style={{ width: 10, height: 10, borderRadius: "50%", background: "#febc2e" }} />
                    <span style={{ width: 10, height: 10, borderRadius: "50%", background: "#28c840" }} />
                  </span>
                  <span
                    style={{
                      marginInlineStart: 8, fontSize: 12.5, fontWeight: 600,
                      color: "var(--muted)", letterSpacing: ".01em",
                    }}
                  >
                    Poly AI Assistant
                  </span>
                  <span style={{ marginInlineStart: "auto", display: "inline-flex", gap: 14, color: "var(--muted)" }}>
                    <span style={{ width: 12, height: 1.5, background: "currentColor", display: "inline-block" }} />
                    <span style={{ width: 11, height: 11, border: "1.5px solid currentColor", borderRadius: 2, display: "inline-block" }} />
                    <span style={{ position: "relative", width: 12, height: 12, display: "inline-block" }}>
                      <span style={{ position: "absolute", inset: 0, transform: "rotate(45deg)", width: 12, height: 1.5, top: 5, background: "currentColor" }} />
                      <span style={{ position: "absolute", inset: 0, transform: "rotate(-45deg)", width: 12, height: 1.5, top: 5, background: "currentColor" }} />
                    </span>
                  </span>
                </div>
                {/* Body: faux sidebar + chat */}
                <div style={{ display: "flex", minHeight: 232 }}>
                  <div
                    style={{
                      width: 116, borderInlineEnd: "1px solid var(--border)",
                      padding: 12, display: "flex", flexDirection: "column", gap: 9,
                    }}
                  >
                    <span style={{ height: 26, borderRadius: 8, background: "linear-gradient(120deg, color-mix(in srgb, var(--cyan) 30%, transparent), color-mix(in srgb, var(--purple) 30%, transparent))" }} />
                    {[62, 80, 54, 72, 46].map((w, i) => (
                      <span key={i} style={{ height: 9, width: `${w}%`, borderRadius: 5, background: "var(--border-strong)" }} />
                    ))}
                  </div>
                  <div style={{ flex: 1, padding: 14, display: "flex", flexDirection: "column", gap: 12 }}>
                    <div style={{ alignSelf: "flex-end", maxWidth: "70%", padding: "9px 12px", borderRadius: 12, background: "var(--cyan)", color: "var(--on-accent)", fontSize: 12, fontWeight: 600 }}>
                      Draft a launch plan, in Arabic and English.
                    </div>
                    <div style={{ display: "flex", gap: 6 }}>
                      <span style={{ fontSize: 10.5, fontWeight: 700, padding: "3px 8px", borderRadius: 999, border: "1px solid var(--border-strong)", color: "var(--muted)" }}>Opus 5</span>
                    </div>
                    <div style={{ maxWidth: "88%", display: "flex", flexDirection: "column", gap: 7 }}>
                      {[92, 78, 64].map((w, i) => (
                        <span key={i} style={{ height: 8, width: `${w}%`, borderRadius: 5, background: "var(--border-strong)" }} />
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Why the desktop app ───────────────────────────────────────── */}
      <section className="mkt-section">
        <div className="mkt-wrap">
          <div className="mkt-center" data-reveal style={{ marginBottom: 8 }}>
            <span className="mkt-kicker">Why install it</span>
            <h2 className="mkt-h2">A calmer home for your work</h2>
            <p className="mkt-lede" style={{ marginInline: "auto" }}>
              Everything on polyaiassistant.com, wrapped in a focused native shell. The
              app loads the live site rather than bundling a copy, so it is never
              a version behind on the product.
            </p>
          </div>
          <div className="mkt-grid mkt-grid--3" data-reveal style={{ marginTop: 28 }}>
            <div className="mkt-card mkt-card--feature" style={accent("var(--cyan)")}>
              <span className="mkt-card-ic">{ICONS.window}</span>
              <h3>Its own window</h3>
              <p>
                No tabs, no address bar, no accidental close. Poly AI Assistant lives on
                your taskbar and remembers where you left the window.
              </p>
            </div>
            <div className="mkt-card mkt-card--feature" style={accent("var(--purple)")}>
              <span className="mkt-card-ic">{ICONS.key}</span>
              <h3>Signed in for good</h3>
              <p>
                A private, persistent session keeps you logged in across
                restarts, including Google sign-in and checkout, handled inside
                the app.
              </p>
            </div>
            <div className="mkt-card mkt-card--feature" style={accent("var(--yellow)")}>
              <span className="mkt-card-ic">{ICONS.bell}</span>
              <h3>Always current</h3>
              <p>
                Desktop notifications, a real Start-menu shortcut, and an app that
                checks for its own updates and installs them when you quit.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ── Install in three steps ────────────────────────────────────── */}
      <section className="mkt-section mkt-section--tight">
        <div className="mkt-wrap">
          <div className="mkt-center" data-reveal style={{ marginBottom: 8 }}>
            <span className="mkt-kicker">Setup</span>
            <h2 className="mkt-h2">Installed in under a minute</h2>
          </div>
          <div className="mkt-grid mkt-grid--3" data-reveal style={{ marginTop: 28 }}>
            <div className="mkt-card mkt-card--feature">
              <StepBadge n={1} />
              <h3>Download</h3>
              <p>Grab the installer: one <code>.exe</code>, about {DESKTOP_SIZE_MB} MB, for 64-bit Windows 10 or 11.</p>
            </div>
            <div className="mkt-card mkt-card--feature">
              <StepBadge n={2} />
              <h3>Run it</h3>
              <p>
                Open the file and Poly AI Assistant installs itself in a few seconds.
                If Windows SmartScreen appears, choose <em>More info → Run anyway</em>.
              </p>
            </div>
            <div className="mkt-card mkt-card--feature">
              <StepBadge n={3} />
              <h3>Sign in once</h3>
              <p>Launch from the desktop or Start menu, sign in with your usual account, and you’re set.</p>
            </div>
          </div>
          <p className="mkt-trust" style={{ marginTop: 20, textAlign: "center" }}>
            This early build isn’t code-signed yet, so Windows may show a
            one-time SmartScreen prompt, which is expected. Windows 10 and 11 are
            the only desktop builds today. Prefer the browser? The web app has
            every feature at <a href="https://polyaiassistant.com">polyaiassistant.com</a>.
          </p>
        </div>
      </section>

      {/* ── Final CTA ─────────────────────────────────────────────────── */}
      <section className="mkt-section mkt-section--tight">
        <div className="mkt-wrap mkt-center" data-reveal>
          <h2 className="mkt-h2">Bring your workspace to the desktop</h2>
          <p className="mkt-lede" style={{ marginInline: "auto" }}>
            Free, and the same account you already use.
          </p>
          <DownloadCta version={DESKTOP_VERSION} sizeMb={DESKTOP_SIZE_MB} />
          <p className="mkt-trust">
            New to Poly AI Assistant? <Link href="/product">See what’s inside</Link> ·{" "}
            <Link href="/pricing">Pricing</Link>
          </p>
        </div>
      </section>
    </>
  );
}
