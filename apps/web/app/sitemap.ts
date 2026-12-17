import type { MetadataRoute } from "next";
import { MODELS } from "./(marketing)/models/catalog";
import { USE_CASES } from "./(marketing)/use-cases/catalog";

const SITE_URL = "https://polyaiassistant.com";

// Last-edit dates for the static legal pages. Hardcoded (not build time) so
// their "yearly" changeFrequency stays consistent with lastModified and we
// don't stamp every deploy onto pages that didn't change — otherwise Google
// learns to distrust the lastModified signal and de-prioritises re-crawl.
const LEGAL_LAST_MODIFIED = "2026-06-01";

// Privacy was rewritten (and /account-deletion added) for the Google Play
// submission: the policy now covers the Android app, and Play requires a public
// account-deletion URL. Those two pages get their own stamp — bumping the shared
// LEGAL_LAST_MODIFIED would have back-dated a change onto Terms and Refund,
// which did not change.
const PLAY_LAST_MODIFIED = "2026-08-05";

// Only PUBLIC, crawlable pages belong in the sitemap. The deeper app surfaces
// (/projects, /gallery, /settings, …) sit behind the login gate (middleware.ts) —
// listing them made Google fetch them, hit the 307 → /login redirect, and
// report "Page with redirect" errors. They're intentionally excluded.
//
// The browse-first feature landing pages — /features/{image,presentation} —
// ARE public (middleware FEATURE_PUBLIC serves them 200 to anon + crawlers,
// robots.ts Allows them, and layout.tsx exports metadata), so they're
// included below. The rest of /features/* stays gated and unlisted.
export default function sitemap(): MetadataRoute.Sitemap {
  // EN ↔ AR reciprocal hreflang set for a localised page. `path` is the EN
  // path (no /ar prefix); the AR variant is "/ar" + path and x-default = EN.
  const langs = (path: string) => ({
    en: `${SITE_URL}${path}`,
    ar: `${SITE_URL}/ar${path}`,
    "x-default": `${SITE_URL}${path}`,
  });
  const page = (
    path: string,
    priority: number,
    changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"],
    alternates?: MetadataRoute.Sitemap[number]["alternates"],
  ): MetadataRoute.Sitemap[number] => ({
    url: `${SITE_URL}${path}`,
    // No build-time lastModified on dynamic/marketing pages — stamping every
    // deploy onto unchanged catalog URLs teaches Google to distrust the signal.
    // Legal pages keep their fixed LEGAL_LAST_MODIFIED below.
    changeFrequency,
    priority,
    ...(alternates ? { alternates } : {}),
  });

  return [
    page("/", 1.0, "weekly"),         // home / app entry (public anon trial)
    page("/product", 0.9, "weekly", { languages: langs("/product") }),    // flagship product/marketing page (EN + AR)
    page("/ar/product", 0.9, "weekly", { languages: langs("/product") }),
    // Deep Research feature page (EN + AR). Both entries pass langs("/deep-research"),
    // so the pair points at each other and x-default resolves to the EN URL,
    // the same reciprocal shape every other localised pair here uses.
    page("/deep-research", 0.8, "weekly", { languages: langs("/deep-research") }),
    page("/ar/deep-research", 0.8, "weekly", { languages: langs("/deep-research") }),
    page("/pricing", 0.9, "weekly", { languages: langs("/pricing") }),    // plans (EN + AR)
    page("/ar/pricing", 0.9, "weekly", { languages: langs("/pricing") }),
    page("/download", 0.7, "monthly"),  // desktop-app funnel (EN-only, no /ar/download route)
    // Browse-first feature landing pages — public funnel surfaces (no AR
    // counterpart route, so no hreflang pairing).
    page("/features/image", 0.8, "weekly"),
    page("/features/presentation", 0.8, "weekly"),
    page("/models", 0.9, "weekly", { languages: langs("/models") }),     // models directory (aggregator surface)
    // One programmatic landing page per model — the long-tail SEO surface.
    ...MODELS.map((m) =>
      page(`/models/${m.slug}`, 0.7, "weekly", { languages: langs(`/models/${m.slug}`) }),
    ),
    // Arabic (RTL) variant of the models surface — the MENA long tail.
    page("/ar/models", 0.9, "weekly", { languages: langs("/models") }),
    ...MODELS.map((m) =>
      page(`/ar/models/${m.slug}`, 0.7, "weekly", { languages: langs(`/models/${m.slug}`) }),
    ),
    page("/use-cases", 0.8, "weekly", { languages: langs("/use-cases") }),  // use-case / audience landing (EN index)
    ...USE_CASES.map((u) =>
      page(`/use-cases/${u.slug}`, 0.7, "weekly", { languages: langs(`/use-cases/${u.slug}`) }),
    ),
    page("/ar/use-cases", 0.8, "weekly", { languages: langs("/use-cases") }),
    ...USE_CASES.map((u) =>
      page(`/ar/use-cases/${u.slug}`, 0.7, "weekly", { languages: langs(`/use-cases/${u.slug}`) }),
    ),
    page("/about", 0.7, "monthly", { languages: langs("/about") }),     // about (EN + AR)
    page("/ar/about", 0.7, "monthly", { languages: langs("/about") }),
    page("/company", 0.6, "monthly", { languages: langs("/company") }),   // company hub (links the marketing pages) — EN + AR
    page("/ar/company", 0.6, "monthly", { languages: langs("/company") }),
    // Legal pages: fixed historical lastModified (not build time) so the
    // "yearly" changeFrequency stays honest across deploys. EN + AR counterparts.
    { url: `${SITE_URL}/privacy`, lastModified: PLAY_LAST_MODIFIED, changeFrequency: "yearly", priority: 0.4, alternates: { languages: langs("/privacy") } },
    { url: `${SITE_URL}/ar/privacy`, lastModified: PLAY_LAST_MODIFIED, changeFrequency: "yearly", priority: 0.4, alternates: { languages: langs("/privacy") } },
    // Account deletion: the public URL Google Play requires in the store listing.
    // Higher priority than the other legal pages because it is a linked store
    // requirement, not just a footer document.
    { url: `${SITE_URL}/account-deletion`, lastModified: PLAY_LAST_MODIFIED, changeFrequency: "yearly", priority: 0.5, alternates: { languages: langs("/account-deletion") } },
    { url: `${SITE_URL}/ar/account-deletion`, lastModified: PLAY_LAST_MODIFIED, changeFrequency: "yearly", priority: 0.5, alternates: { languages: langs("/account-deletion") } },
    { url: `${SITE_URL}/terms`, lastModified: LEGAL_LAST_MODIFIED, changeFrequency: "yearly", priority: 0.4, alternates: { languages: langs("/terms") } },
    { url: `${SITE_URL}/ar/terms`, lastModified: LEGAL_LAST_MODIFIED, changeFrequency: "yearly", priority: 0.4, alternates: { languages: langs("/terms") } },
    { url: `${SITE_URL}/refund`, lastModified: LEGAL_LAST_MODIFIED, changeFrequency: "yearly", priority: 0.4, alternates: { languages: langs("/refund") } },
    { url: `${SITE_URL}/ar/refund`, lastModified: LEGAL_LAST_MODIFIED, changeFrequency: "yearly", priority: 0.4, alternates: { languages: langs("/refund") } },
  ];
}
