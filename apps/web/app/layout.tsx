import type { Metadata, Viewport } from "next";
import {
  Instrument_Serif,
  DM_Sans,
  Merriweather,
  JetBrains_Mono,
  IBM_Plex_Sans_Arabic,
  Amiri,
} from "next/font/google";
import "./tokens.css";
import "./dashboard.css";
import { AuthProvider } from "./lib/auth-context";
import { AppShell } from "./components/AppShell";
import { ServiceWorker } from "./components/ServiceWorker";

// ── Self-hosted fonts via next/font/google ──────────────────────────────────
// Replaces the old raw <link rel="stylesheet" href="fonts.googleapis.com/…">
// approach (two preconnects + a DNS RTT + a print-media swap hack that caused
// FOUT/CLS and forced fonts.googleapis.com / fonts.gstatic.com into the CSP).
// next/font downloads the woff2 files at BUILD time, serves them same-origin
// from /_next/static (no third-party connection, no CSP allowance), pins
// `font-display: swap`, and — via adjustFontFallback (default) — emits a
// `size-adjust`ed local fallback face so the swap from fallback→web-font does
// not shift layout (near-zero CLS). Each family exposes a CSS variable consumed
// by the existing --sans/--serif/--mono/--ar-sans/--ar-serif tokens (bridged on
// <html> below), so no downstream CSS had to change.
//
// NOTE on the body sans (Geist): Geist is NOT in next/font/google's font
// manifest for the pinned Next 14.2.35 (Vercel ships it as the separate `geist`
// npm package), so it cannot be self-hosted from here without adding a
// dependency — which is out of scope for this single-file change. Rather than
// reference an undefined `--font-geist` variable (which would invalidate the
// whole `font-family` declaration), the `--sans`/`--ar-sans` tokens below fall
// back to their existing native sans stack (ui-sans-serif / system-ui / Segoe
// UI / Roboto). FOLLOW-UP to restore the Geist face: `npm i geist`, then
// `import { GeistSans } from "geist/font/sans"` and prepend its `.variable` /
// `var(--font-geist-sans)` to the `--sans` stack.
//
// preload: none of the migrated families are preloaded on every route — they
// are the display serifs (Instrument Serif, Merriweather, Amiri), the deck sans
// (DM Sans), the code face (JetBrains Mono) and the Arabic face, each used only
// on a subset of routes. `preload: false` keeps them self-hosted and applied
// via `swap` while suppressing a render-blocking <link rel="preload"> on routes
// that never render them — i.e. it scopes their cost to the marketing /
// presentation / code / Arabic surfaces that actually use them.
const instrumentSerif = Instrument_Serif({
  subsets: ["latin"],
  weight: ["400"],
  style: ["normal", "italic"],
  display: "swap",
  variable: "--font-instrument-serif",
  preload: false,
});
const dmSans = DM_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
  variable: "--font-dm-sans",
  preload: false,
});
const merriweather = Merriweather({
  subsets: ["latin"],
  weight: ["400", "700"],
  style: ["normal", "italic"],
  display: "swap",
  variable: "--font-merriweather",
  preload: false,
});
const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
  variable: "--font-jetbrains-mono",
  preload: false,
});
const ibmPlexArabic = IBM_Plex_Sans_Arabic({
  subsets: ["arabic"],
  weight: ["300", "400", "500", "600", "700"],
  display: "swap",
  variable: "--font-ibm-plex-arabic",
  preload: false,
});
const amiri = Amiri({
  subsets: ["arabic"],
  weight: ["400", "700"],
  style: ["normal", "italic"],
  display: "swap",
  variable: "--font-amiri",
  preload: false,
});

// All seven font-variable classes, attached to <html> so the `--font-*` custom
// properties are in scope for the whole tree.
const FONT_VARIABLE_CLASS = [
  instrumentSerif.variable,
  dmSans.variable,
  merriweather.variable,
  jetbrainsMono.variable,
  ibmPlexArabic.variable,
  amiri.variable,
].join(" ");

// Bridge the self-hosted faces into the existing design-token font stacks.
// tokens.css declares these on `:root` with the family NAMES as string literals
// ("Geist", "Instrument Serif", …); next/font emits hashed family names instead,
// so we re-point each token at the corresponding `--font-*` variable. Setting
// them inline on <html> (rather than in a stylesheet) guarantees they win over
// the tokens.css `:root` / `[data-theme]` declarations — an element's inline
// custom properties outrank any selector matching that same element — and they
// inherit down to every descendant unchanged.
const FONT_TOKEN_BRIDGE: React.CSSProperties & Record<`--${string}`, string> = {
  // --sans keeps its native fallback stack (Geist unavailable here — see note
  // above); every other token is re-pointed at its self-hosted next/font face.
  ["--sans"]:
    "ui-sans-serif, system-ui, -apple-system, \"Segoe UI\", Roboto, sans-serif",
  ["--serif"]:
    "var(--font-instrument-serif), ui-serif, Georgia, serif",
  ["--mono"]:
    "var(--font-jetbrains-mono), ui-monospace, \"SF Mono\", Menlo, monospace",
  ["--ar-sans"]:
    "var(--font-ibm-plex-arabic), ui-sans-serif, system-ui, sans-serif",
  ["--ar-serif"]:
    "var(--font-amiri), var(--font-instrument-serif), ui-serif, Georgia, serif",
  // Deck/presentation display faces (presentation.css consumes these vars for
  // the Gamma-style themes) — mapped here so the migration reaches those routes
  // too without editing their stylesheets.
  ["--font-dm-sans-stack"]:
    "var(--font-dm-sans), ui-sans-serif, system-ui, sans-serif",
  ["--font-merriweather-stack"]:
    "var(--font-merriweather), Georgia, \"Times New Roman\", serif",
};

// Cap the shared-cache (CDN) lifetime of every statically-generated HTML
// document at 60s. Next's default for a static page is `s-maxage=31536000` (one
// YEAR), which the GCE Cloud CDN (BackendConfig cacheMode: USE_ORIGIN_HEADERS)
// honors verbatim — so after a frontend deploy the edge kept serving the old
// shell, referencing the PREVIOUS hashed CSS/JS chunks, until a manual cache
// invalidation. That's the "I deployed but nothing changed on the site" trap
// (e.g. the composer border fix shipped but stayed invisible for a year of edge
// cache). Setting `revalidate` turns each static route into ISR: the emitted
// header becomes `s-maxage=60, stale-while-revalidate=…`, so a new deploy
// reaches every visitor within ~60s automatically, no manual purge. The floor
// applies to the WHOLE route tree (lowest revalidate across layout + page wins),
// leaves content-hashed `/_next/static/*` assets immutable (served outside the
// render pipeline), and does NOT make genuinely-dynamic pages cacheable — those
// still emit `no-store`. Requires the Node server (`next start`, output:
// "standalone") we already run on GKE.
export const revalidate = 60;

const SITE_URL = "https://pervagans.com";
const SITE_TITLE =
  "Pervagans: Arabic & English AI Chat and Image Workspace";
const SITE_DESCRIPTION =
  "Pervagans is an all-in-one AI workspace in English and Arabic: chat with Claude, GPT & more, generate images, and build presentations. Start free.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: SITE_TITLE,
    template: "%s · Pervagans",
  },
  description: SITE_DESCRIPTION,
  keywords: [
    "Pervagans",
    "Pervagans Ai",
    "AI workspace",
    "Arabic English AI",
    "Arabic AI",
    "AI image generator",
    "image ai",
    "AI presentation maker",
    "presentation ai",
    "AI assistant",
    "AI chat",
  ],
  applicationName: "Pervagans",
  authors: [{ name: "Pervagans", url: SITE_URL }],
  creator: "Pervagans",
  publisher: "Pervagans",
  category: "technology",
  manifest: "/manifest.webmanifest",
  formatDetection: { telephone: false, address: false, email: false },
  // Point every favicon size at the brand asset shipped in /public so the
  // browser tab gets the disc mark instead of the default globe.
  icons: {
    icon: [{ url: "/pervagans-icon.png", type: "image/png", sizes: "512x512" }],
    shortcut: "/pervagans-icon.png",
  },
  // The home page is one URL that serves either language with no separate /ar
  // counterpart, so it self-canonicalizes to "/" and lists only en + x-default (an `ar`
  // alternate pointing at "/" would declare an Arabic URL that serves English
  // HTML to crawlers). Inner pages set their own canonical/hreflang per route.
  alternates: {
    canonical: "/",
    languages: {
      en: "/",
      "x-default": "/",
    },
  },
  openGraph: {
    type: "website",
    siteName: "Pervagans",
    url: SITE_URL,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    locale: "en_US",
    alternateLocale: ["ar_AR"],
    // No `images` here: Next.js auto-wires the file-based 1200x630 card from
    // app/opengraph-image.tsx. An explicit array would override it (the old
    // 512x512 square icon rendered cropped/letterboxed in social previews).
  },
  twitter: {
    card: "summary_large_image",
    site: "@Pervagans_Ai",
    creator: "@Pervagans_Ai",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    // No `images` here either: app/twitter-image.tsx (1200x630) is auto-wired
    // for the summary_large_image card. The square icon was the wrong ratio.
  },
  // Search Console / Bing ownership tokens are read from env so they are not
  // hard-coded; when unset Next.js omits the meta tag entirely.
  verification: {
    google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION,
    other: process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION
      ? { "msvalidate.01": process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION }
      : {},
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover" as const,
  // Shrink the layout viewport when the soft keyboard opens so 100dvh contracts
  // and the bottom-docked composer rides ABOVE the keyboard instead of being
  // hidden behind it (the default "resizes-visual" leaves it overlaid).
  interactiveWidget: "resizes-content",
  // The app ships a real light theme (tokens.css [data-theme="light"]), so the
  // mobile address bar and UA controls must follow the user's choice rather
  // than being forced dark: advertise both schemes and key themeColor off the
  // prefers-color-scheme media query (dark --bg vs light --bg).
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0b0a13" },
    { media: "(prefers-color-scheme: light)", color: "#fbfbfe" },
  ],
  colorScheme: "light dark" as const,
};

// Pre-paint locale + theme bootstrap. SSR can't see localStorage, so
// without this script the first paint always renders `lang="en"
// dir="ltr" data-theme="dark"` — Arabic users get a left-to-right
// flash and the dir flip on mount causes a measurable layout shift.
// Light-theme users get a dark flash on every navigation. Running
// this *before* React hydrates sets <html> to the user's choice so
// the server-rendered HTML and the client's first render agree
// (the React tree itself stays SSR-friendly because we don't read
// localStorage during render; only this inline IIFE does, before
// the React root mounts).
const PRE_PAINT_SCRIPT = `(function(){
  try {
    // Locale + theme are persisted as raw strings under their own keys by
    // ui-context.tsx (LS_LOCALE="pervagans:locale", LS_THEME="pervagans:theme").
    // The previous version read them off the "pervagans:prefs" JSON object
    // (which only holds model/mode/draft) → p.locale/p.theme were always
    // undefined, so this script silently did nothing and the RTL/theme
    // flash it exists to prevent persisted on every load.
    var locale = localStorage.getItem("pervagans:locale") || "en";
    // The /ar marketing routes are ALWAYS Arabic regardless of stored choice.
    // This gives crawlers (Googlebot renders JS) and first-time visitors the
    // correct lang=ar/dir=rtl on /ar pages WITHOUT forcing dynamic rendering.
    if (location.pathname === "/ar" || location.pathname.indexOf("/ar/") === 0) locale = "ar";
    var theme = localStorage.getItem("pervagans:theme") || "system";
    if (theme === "system") {
      theme = window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
    }
    var d = document.documentElement;
    d.lang = locale;
    d.dir = locale === "ar" ? "rtl" : "ltr";
    d.setAttribute("data-theme", theme);
  } catch (e) { /* incognito / disabled storage → defaults stand */ }
})();`;

// schema.org structured data (Organization + WebSite + SoftwareApplication).
// Rendered server-side from the root layout so crawlers see it in the initial
// HTML — this is what powers rich results (logo, app card, price) in Google.
const JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": "https://pervagans.com/#organization",
      name: "Pervagans",
      // alternateName ties legitimate brand casings AND common misspellings to
      // the Pervagans entity so a mistyped brand query still resolves here. This
      // is the canonical schema.org field for it — no high-authority domain owns
      // strings like "pervgan"/"prvgnas", so this is genuinely winnable.
      alternateName: [
        "Pervagans Ai",
        "Pervagans AI",
        "PervagansAi",
        "pervgan",
        "prvgnas",
        "pervagns",
        "pravgns",
        "pervgn",
        "pirvagns",
        "pirvagans",
      ],
      url: "https://pervagans.com",
      logo: {
        "@type": "ImageObject",
        url: "https://pervagans.com/pervagans-icon.png",
        width: 512,
        height: 512,
      },
      description:
        "Pervagans is an AI workspace in English and Arabic, with full right-to-left support: chat with leading models like Claude and GPT, generate images, build presentations, run deep research, and organize work in Projects with your own files and memory.",
      brand: { "@type": "Brand", name: "Pervagans" },
      founder: { "@id": "https://pervagans.com/#founder" },
      sameAs: [
        "https://www.linkedin.com/company/pervagans-ai",
        "https://x.com/Pervagans_Ai",
      ],
      contactPoint: {
        "@type": "ContactPoint",
        contactType: "customer support",
        email: "support@pervagans.com",
        availableLanguage: ["en", "ar"],
      },
    },
    {
      "@type": "Person",
      "@id": "https://pervagans.com/#founder",
      name: "Ahmed Ramadan",
      jobTitle: "Founder & CEO",
      worksFor: { "@id": "https://pervagans.com/#organization" },
      url: "https://pervagans.com/about",
      sameAs: [
        "https://x.com/CEO_PervagansAi",
        "https://www.linkedin.com/in/ahmed-ramadan-founder-ceo-pervagans-ai",
      ],
    },
    {
      "@type": "WebSite",
      "@id": "https://pervagans.com/#website",
      name: "Pervagans",
      alternateName: ["Pervagans Ai", "Pervagans AI"],
      url: "https://pervagans.com",
      description:
        "Pervagans is an English and Arabic AI workspace for chat, AI image generation, and presentations.",
      inLanguage: ["en", "ar"],
      about: { "@id": "https://pervagans.com/#organization" },
      publisher: { "@id": "https://pervagans.com/#organization" },
    },
    {
      "@type": "SoftwareApplication",
      "@id": "https://pervagans.com/#app",
      name: "Pervagans",
      alternateName: ["Pervagans Ai", "Pervagans AI"],
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      url: "https://pervagans.com",
      description:
        "An all-in-one AI workspace on the web in English and Arabic, with full right-to-left support: chat with leading models like Claude and GPT, generate images, build editable presentations, run deep research with cited sources, and organize work in Projects grounded on your files and memory.",
      inLanguage: ["en", "ar"],
      brand: { "@type": "Brand", name: "Pervagans" },
      // Mirrors backend/internal/billing/plans.go exactly — Google renders these
      // as a price rich-result, so a stale figure is a wrong price shown in SERP.
      // Plans are free $0 / pro $20 / max $167, monthly only (no annual billing),
      // hence 3 offers with a $167 ceiling. The previous 0–100 over 5 offers
      // described a tier table that no longer exists.
      offers: {
        "@type": "AggregateOffer",
        lowPrice: "0",
        highPrice: "167",
        priceCurrency: "USD",
        offerCount: 3,
        url: "https://pervagans.com/pricing",
        description: "Free plan available; paid plans for higher usage.",
      },
      featureList: [
        "Chat with leading AI models (Claude, GPT, Qwen, GLM, DeepSeek)",
        "AI image generation",
        "AI presentation builder with PPTX and PDF export",
        "Projects grounded on your files and memory (RAG)",
        "Web search and deep research with cited sources",
        "English and Arabic with full RTL support",
      ],
      publisher: { "@id": "https://pervagans.com/#organization" },
    },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  // <html> ships a STATIC lang=en/dir=ltr so the whole marketing tree stays
  // statically generated (calling headers() here would opt EVERY route out of
  // static generation and mis-stamp lang=en onto SSG /ar pages). The pre-paint
  // script below sets lang=ar/dir=rtl for /ar/* by PATH — before first paint —
  // so JS-rendering crawlers (Googlebot) and users both get correct Arabic
  // attributes; hreflang alternates + Arabic body copy cover the rest.
  // suppressHydrationWarning: the pre-paint script mutates lang/dir/data-theme
  // before hydration, which is expected.
  return (
    <html
      lang="en"
      dir="ltr"
      data-theme="dark"
      className={FONT_VARIABLE_CLASS}
      style={FONT_TOKEN_BRIDGE}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: PRE_PAINT_SCRIPT }} />
        {/* Warm DNS for the citation-favicon origin (www.google.com is used by
            AssistantMessage source icons). dns-prefetch rather than preconnect
            so pages without citations don't open an unused connection.
            Fonts are now self-hosted via next/font/google (see the module-level
            imports), so the fonts.googleapis.com / fonts.gstatic.com preconnects
            and the print-media stylesheet swap that used to live here are gone —
            no third-party font origin, no CSP allowance, no FOUT/CLS. */}
        <link rel="dns-prefetch" href="https://www.google.com" />
      </head>
      <body>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }}
        />
        <AuthProvider>
          <AppShell>{children}</AppShell>
        </AuthProvider>
        <ServiceWorker />
      </body>
    </html>
  );
}
