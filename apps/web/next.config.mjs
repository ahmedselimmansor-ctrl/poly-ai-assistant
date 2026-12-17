/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  output: "standalone",
  poweredByHeader: false,
  compress: true,
  // Never emit client source maps in prod: pinned explicitly so a future
  // default flip can't silently ship multi-MB .map files alongside the chat/
  // studio bundles. (Default is already false; this just locks it in.)
  productionBrowserSourceMaps: false,
  // Strip debug console.* from the production client bundle to shave bytes and
  // main-thread cost during streaming chat logging. error/warn are retained so
  // genuine diagnostics still surface — runtime behavior is otherwise unchanged.
  compiler: {
    removeConsole: { exclude: ["error", "warn"] },
  },
  // next/image is never used today (all rendering is raw <img>), but this block
  // is the config hook that lets the optimizer negotiate AVIF/WebP and cache
  // optimized variants for a year for any same-origin static image migrated to
  // next/image later. It does not alter the current raw-<img> markup.
  images: {
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 31536000,
  },
  // Lock in the no-trailing-slash convention used by sitemap.ts and every
  // canonical/hreflang URL, so /path and /path/ never index as duplicates.
  trailingSlash: false,
  experimental: {
    typedRoutes: false,
    // Barrel-optimize the heaviest broadly-imported client deps so only used
    // exports are bundled. rehype-highlight transitively pulls lowlight +
    // highlight.js grammars (it's lazily imported in AssistantMessage, so this
    // tree-shakes that deferred chunk); sonner is imported across the app.
    // mermaid is lazy-imported only when a settled answer contains a
    // ```mermaid fence (see loadMermaid in AssistantMessage) — this keeps its
    // barrel tree-shaken the same way rehype-highlight's is.
    optimizePackageImports: ["react-markdown", "remark-gfm", "rehype-highlight", "sonner", "mermaid"],
  },
  // jsPDF's prebuilt ESM bundle statically references its optional render
  // backends (html2canvas / canvg / dompurify), which are only reached via
  // jsPDF.html(). Our PDF exports (lib/reportPdf.tsx, features/deckExport.ts)
  // rasterize with html-to-image and drive jsPDF programmatically, so those
  // two backends are never executed — stub them to empty modules so the
  // production build doesn't fail resolving deps we deliberately don't ship.
  // dompurify is DIFFERENT: it's now a real first-party dependency (used to
  // sanitize the mermaid-rendered SVG before innerHTML — see MermaidBlock in
  // AssistantMessage), so it must resolve to the actual package, not `false`
  // — aliasing it away here would silently turn that sanitize call into a
  // no-op-on-undefined AND break jsPDF's own optional `.html()` backend
  // resolution (previously masked because it also went to `false`).
  webpack: (config) => {
    config.resolve.alias = {
      ...config.resolve.alias,
      html2canvas: false,
      canvg: false,
    };
    return config;
  },
  // Backend proxy is implemented as an App Router route at
  // app/api/backend/[...path]/route.ts so process.env.BACKEND_URL is read
  // per-request (rewrites here would be baked at build time and miss the
  // Kubernetes-injected env).
  //
  // The old combined "Image & Video" feature was first split into separate
  // /image and /video features, and video generation was then removed from the
  // product outright — so /features/video is gone too and /features/image is
  // the only surviving destination. Permanently retire the old combined URL so
  // it no longer serves a (now generic) page and old bookmarks/links land on
  // the Image page. This is a static rule (no env), so baking it at build time
  // is correct.
  async redirects() {
    return [
      // Force the apex host: robots.host, metadataBase, and sitemap SITE_URL all
      // declare https://polyaiassistant.com, so 308-redirect www -> apex to consolidate
      // duplicate-host indexing (self-canonical tags are a hint, not a directive).
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.polyaiassistant.com" }],
        destination: "https://polyaiassistant.com/:path*",
        permanent: true,
      },
      { source: "/features/image-video", destination: "/features/image", permanent: true },
      // The /try zero-login trial page was retired — the home page "/" is itself
      // the anonymous trial surface now. 308-redirect old bookmarks / indexed
      // links to "/" so they don't 404 and the link equity consolidates.
      { source: "/try", destination: "/", permanent: true },
      // Spaces was renamed to Projects (same feature, same data — see migration
      // 057). 308-redirect old bookmarked/shared /spaces links (including the
      // /ar mirror path defensively disallowed in robots.ts) so they land on
      // the real page instead of 404ing.
      { source: "/spaces", destination: "/projects", permanent: true },
      { source: "/spaces/:id", destination: "/projects/:id", permanent: true },
      { source: "/ar/spaces", destination: "/ar/projects", permanent: true },
      { source: "/ar/spaces/:id", destination: "/ar/projects/:id", permanent: true },
      // Gemini Flash Lite 3.1 was retired as the Free/anon default text model
      // in favor of Qwen 3.7 Flash (see RETIRED_TEXT_MODELS in app/lib/models.ts).
      // This MUST be a next.config.mjs rule, not an in-page permanentRedirect():
      // verified live that calling permanentRedirect() from within
      // models/[slug]/page.tsx for a slug outside generateStaticParams's list
      // silently fails to produce a redirect (falls through to a 200 soft-404
      // instead, for both the build-time SSG path and the on-demand fallback
      // path) — the same failure mode /spaces -> /projects above already
      // routes around by living here instead of in the page component.
      { source: "/models/gemini-3-1-flash-lite", destination: "/models/qwen-3-7-flash", permanent: true },
      { source: "/ar/models/gemini-3-1-flash-lite", destination: "/ar/models/qwen-3-7-flash", permanent: true },
      // Tier restructure (five plans down to three: free/pro/max) also retired
      // three model catalog entries outright, each replaced by a newer sibling
      // (see RETIRED_TEXT_MODELS in app/lib/models.ts + the removed catalog.ts
      // entries). Same next.config.mjs-not-in-page rule as gemini-3-1-flash-lite
      // above.
      { source: "/models/qwen-3-7-max", destination: "/models/qwen-3-8-max", permanent: true },
      { source: "/ar/models/qwen-3-7-max", destination: "/ar/models/qwen-3-8-max", permanent: true },
      { source: "/models/gpt-5-5", destination: "/models/gpt-5-6-luna", permanent: true },
      { source: "/ar/models/gpt-5-5", destination: "/ar/models/gpt-5-6-luna", permanent: true },
      // opus-4.8 has no direct 1:1 replacement page — redirect to Opus 5, the
      // closest live Anthropic flagship.
      { source: "/models/claude-opus-4-8", destination: "/models/claude-opus-5", permanent: true },
      { source: "/ar/models/claude-opus-4-8", destination: "/ar/models/claude-opus-5", permanent: true },
      // Wan 2.2 Image and Wan 2.5 Image were retired outright (no direct
      // successor) — redirect to Wan 2.7 Image Pro, the newest surviving
      // model in the same Wan image family.
      { source: "/models/wan2-2-image-plus", destination: "/models/wan2-7-image-pro", permanent: true },
      { source: "/ar/models/wan2-2-image-plus", destination: "/ar/models/wan2-7-image-pro", permanent: true },
      { source: "/models/wan2-5-image", destination: "/models/wan2-7-image-pro", permanent: true },
      { source: "/ar/models/wan2-5-image", destination: "/ar/models/wan2-7-image-pro", permanent: true },
      // Both DeepSeek text models retired from every tier, with NO successor —
      // the family is gone rather than replaced, so unlike the model-for-model
      // redirects above these point at the /models directory instead of naming
      // a stand-in that would misrepresent what the visitor gets. Each needs its
      // /ar twin; forgetting it leaves a live 404 on the Arabic tree.
      { source: "/models/deepseek-v4-pro", destination: "/models", permanent: true },
      { source: "/ar/models/deepseek-v4-pro", destination: "/ar/models", permanent: true },
      { source: "/models/deepseek-v4-flash-0731", destination: "/models", permanent: true },
      { source: "/ar/models/deepseek-v4-flash-0731", destination: "/ar/models", permanent: true },
      // GLM 5.2 retired from every tier, no successor (same shape as the two
      // DeepSeek rules above), so this points at the directory rather than
      // naming a stand-in.
      { source: "/models/glm-5-2", destination: "/models", permanent: true },
      { source: "/ar/models/glm-5-2", destination: "/ar/models", permanent: true },
      // The whole /effects marketing catalog (listing + every per-effect detail
      // page) was removed outright. Wildcard-redirect the entire subtree
      // instead of enumerating every retired slug individually — there is no
      // per-effect successor page, just the still-live Image Studio feature
      // itself. No /ar/features/image route exists, so the AR subtree lands on
      // the Arabic home instead.
      { source: "/effects", destination: "/features/image", permanent: true },
      { source: "/effects/:slug*", destination: "/features/image", permanent: true },
      { source: "/ar/effects", destination: "/ar", permanent: true },
      { source: "/ar/effects/:slug*", destination: "/ar", permanent: true },
    ];
  },
  async headers() {
    // 'unsafe-eval' was previously dev-only (Next's HMR/React Refresh
    // runtime compiles modules via eval(), which production builds never
    // do) — it's unconditional now because Google Identity Services also
    // needs it in production; see the script-src comment below.
    // Baseline CSP: scripts/styles same-origin (Next.js needs
    // 'unsafe-inline' on styles for the styled-jsx + dynamic theming
    // we use; on scripts it's required for the inline app-router
    // bootstrap until we wire up nonces). img/font-src allowlist is
    // wide for two reasons:
    //   - connector iconUrls come from arbitrary third-party domains
    //     (provider favicons). Locking img-src down would blank every
    //     connector card.
    //   - data: covers SVG inlines + the brand mark.
    // connect-src is 'self' PLUS accounts.google.com — "Sign in with
    // Google" loads Google Identity Services' own script (script-src),
    // which renders the button inside an iframe (frame-src) and makes its
    // own XHR calls back to Google as part of the consent flow
    // (connect-src). This is the ONLY third-party script origin allowlisted
    // here; every other backend call still routes through our same-origin
    // /api/backend/* proxy. The Polar payment flow uses a full-page
    // redirect to its hosted checkout (checkout.polar.sh), not an embedded
    // script or iframe, so no payment-provider origin needs to be here.
    //
    // 'unsafe-eval' is now unconditional (was dev-only, for Next's HMR
    // runtime): Google Identity Services' own credential-relay page
    // (accounts.google.com/gsi/transform, loaded in a hidden iframe under
    // OUR script-src) calls eval() internally as part of handing the signed
    // ID token back to this page — confirmed via a live CSP violation in
    // DevTools ("script-src ... because 'unsafe-eval' is not an allowed
    // source of script: https://accounts.google.com"), which left the
    // Google sign-in popup stuck on a permanently blank page. We already
    // extend script-execution trust to accounts.google.com via script-src;
    // this is a bounded widening of that same trust, not a blanket app-wide
    // relaxation for our own first-party code.
    //
    // style-src additionally allows fonts.googleapis.com (the brand serif/
    // Arabic webfont <link> in the root layout) and accounts.google.com
    // (the same GIS relay page's own stylesheet) — both were being silently
    // dropped before, the fonts falling back to a generic system font on
    // every page. font-src allows fonts.gstatic.com, where the *.woff2
    // files those Google Fonts stylesheets reference actually live.
    const csp = [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://accounts.google.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data: https://fonts.gstatic.com",
      "connect-src 'self' https://accounts.google.com",
      "frame-src 'self' https://accounts.google.com",
      "frame-ancestors 'self'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
      // Any http:// subresource that slips in (a pasted image URL, a third-party
      // connector favicon on http) is auto-upgraded to https before the request
      // — zero breakage, closes a passive mixed-content downgrade vector.
      "upgrade-insecure-requests",
    ].join("; ");
    // Report-Only companion: a STRICTER target policy that drops script
    // 'unsafe-inline' (the biggest remaining XSS relaxation). It ENFORCES nothing
    // and breaks nothing — it only surfaces would-be violations in DevTools so
    // the path to a nonce-based script-src can be measured before enforcing.
    // 'unsafe-eval' stays even in the target: Google Identity Services requires
    // it (see the note above), and a full nonce rollout would additionally force
    // every page out of static generation (the root layout would have to call
    // headers() per request), so it is deliberately observed here, not enforced.
    const cspReportOnly = [
      "default-src 'self'",
      "script-src 'self' 'unsafe-eval' https://accounts.google.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data: https://fonts.gstatic.com",
      "connect-src 'self' https://accounts.google.com",
      "frame-src 'self' https://accounts.google.com",
      "frame-ancestors 'self'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
      "upgrade-insecure-requests",
    ].join("; ");
    const security = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "SAMEORIGIN" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(self), clipboard-write=(self), interest-cohort=()" },
      // same-origin-allow-popups (NOT same-origin): "Sign in with Google" falls
      // back to an accounts.google.com popup on any non-FedCM browser (Safari,
      // Firefox, in-app webviews, FedCM-disabled Chrome). A bare same-origin COOP
      // severs window.opener, so that popup can never relay the signed-in
      // credential back and hangs blank — the click silently does nothing. The
      // -allow-popups variant keeps this page isolated from other origins while
      // preserving the opener relationship GIS needs. (Google's own guidance.)
      { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
      // Cross-Origin-Resource-Policy: cross-origin pages can't fetch our
      // resources unless they explicitly opt in via CORS. Same-site still
      // blocks unrelated third parties from including our pages as
      // <script> / <img> / <link>.
      { key: "Cross-Origin-Resource-Policy", value: "same-site" },
      { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
      { key: "Content-Security-Policy", value: csp },
      { key: "Content-Security-Policy-Report-Only", value: cspReportOnly },
    ];
    return [
      { source: "/:path*", headers: security },
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        source: "/manifest.webmanifest",
        headers: [
          { key: "Cache-Control", value: "public, max-age=3600" },
          { key: "Content-Type", value: "application/manifest+json" },
        ],
      },
      {
        source: "/_next/static/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      {
        // The brand mark is a stable (non-hashed) public asset precached by the
        // service worker and referenced as the PWA/notification icon. Give it a
        // long cache so repeat visits don't revalidate the 137 KB file. NOT
        // marked immutable because the filename is not content-hashed.
        source: "/aiworkspace-icon.png",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
      },
    ];
  },
};
export default nextConfig;
