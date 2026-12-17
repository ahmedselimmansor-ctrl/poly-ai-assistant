import type { MetadataRoute } from "next";

// Crawl policy. Public surfaces — the home page and the marketing pages
// (/product, /pricing, /about) — are crawlable; everything behind the login
// gate (the app) or that exposes user/account data is disallowed so Google
// doesn't waste crawl budget on pages that just 307 → /login. Route names match
// the real App Router segments; the (auth) group resolves at the root path.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      // The browse-first feature landing pages are public (middleware's
      // FEATURE_PUBLIC serves them 200 to anon + crawlers). Explicit Allow
      // entries win by longest-match, so the gated /features/[slug] siblings
      // stay uncrawled simply by not being linked/sitemapped.
      allow: [
        "/",
        "/features/image",
        "/features/presentation",
      ],
      disallow: [
        "/api/",
        // gated app surfaces (redirect to /login for anon — don't crawl)
        "/projects",
        "/gallery",
        "/settings",
        "/admin",
        "/billing",
        // auth flow
        "/login",
        "/signup",
        "/forgot-password",
        "/reset-password",
        "/verify-email",
        // /ar-prefixed mirrors of the gated app + auth routes
        "/ar/projects",
        "/ar/gallery",
        "/ar/settings",
        "/ar/admin",
        "/ar/billing",
        "/ar/login",
        "/ar/signup",
        "/ar/forgot-password",
        "/ar/reset-password",
        "/ar/verify-email",
      ],
    },
    sitemap: "https://polyaiassistant.com/sitemap.xml",
    host: "https://polyaiassistant.com",
  };
}
