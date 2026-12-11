import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// Routes reachable WITHOUT a session — the auth flow itself. A signed-in
// visitor who lands here is bounced into the app.
const AUTH = /^\/(login|signup|forgot-password|reset-password|verify-email)(\/|$)/;

// Fully public surfaces: shared answer snapshots (/s/<id>), shared artifacts
// (/a/<shareId> — the capability URL minted by POST /api/artifacts/{id}/share)
// and the marketing pages (/product, /pricing, /about). Open to EVERYONE — no
// redirect either way — so a logged-out visitor (and search-engine crawlers)
// reach them without an account. The home page "/" is also open (anonymous
// trial dashboard). The rest of the app stays gated.
//
// /account-deletion is public by Google Play mandate: the store listing links a
// deletion URL that a reviewer (and any user) must reach WITHOUT an account. It
// is a whole segment, so the `(\/|$)` tail still keeps the gate tight — /admin,
// /artifacts and /a-anything-else do not match (the `a` branch fails the tail
// check and the alternation falls through), verified by the regex truth table.
//
// /deep-research is the Deep Research marketing page (EN; the Arabic twin
// /ar/deep-research is already covered by the `ar` branch). Like every other
// branch it is a WHOLE segment followed by `(\/|$)`, so it opens exactly
// /deep-research and /deep-research/... and nothing else: /deep, /research and
// /deep-researchers all stay gated, verified by the regex truth table.
const PUBLIC = /^\/(s|a|product|pricing|models|ar|about|account-deletion|use-cases|terms|privacy|refund|company|deep-research|download)(\/|$)/;

// The generative feature landing pages are browse-first: a logged-out visitor
// reaches them from the top navbar and sees the full hero + composer (the
// composer itself gates generation to sign-in, and the sidebar's account menu
// stays hidden). The rest of the app (gallery, spaces, settings, …) stays
// gated.
const FEATURE_PUBLIC = /^\/features\/(image|presentation)(\/|$)/;

// Gate the whole app behind authentication. A visitor without the session
// cookie is sent to /login (carrying ?next so we can bounce them back after
// sign-in); a signed-in visitor who lands on an auth page is sent into the
// app. Cookie *presence* is the routing signal — real validation still
// happens on every backend call, and the on-401 watchdog in auth-context
// re-bounces if the cookie turns out to be stale, so an expired-but-present
// cookie just costs one extra round-trip rather than being an open door.
export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const hasSession = req.cookies.has("aiworkspace_session");

  // NOTE: an earlier `x-pathname` response header (set on every page response for
  // the root layout to read via headers()) was removed — the layout never calls
  // headers() (that would opt every route out of static generation; it sets
  // lang/dir by PATH in a pre-paint script instead), so the header was dead code
  // running on every request. Plain NextResponse.next() now.

  // The home page + fully public surfaces are open to everyone — never
  // redirected. An anonymous visitor lands on the dashboard in trial mode
  // (deepseek only, one un-saved conversation); the rest of the app stays
  // gated and the sidebar shows only "Sign in" until they authenticate.
  if (pathname === "/" || PUBLIC.test(pathname) || FEATURE_PUBLIC.test(pathname)) return NextResponse.next();

  const isAuth = AUTH.test(pathname);

  if (!hasSession && !isAuth) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    // Preserve where they were headed so login can bounce them back.
    if (pathname !== "/") url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }

  if (hasSession && isAuth) {
    const url = req.nextUrl.clone();
    url.pathname = "/";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  // Run on every page EXCEPT API routes, Next internals, the social-card
  // image routes, the crawler/PWA endpoints (sitemap, robots, manifest), and
  // anything with a file extension (static assets — all must stay public so
  // crawlers and the PWA installer can read them without a session). The
  // crawler endpoints are also covered by the dot rule today, but naming them
  // explicitly keeps them un-gated even if a future extensionless variant is
  // added.
  matcher: ["/((?!api|_next|opengraph-image|twitter-image|sitemap|robots|manifest|.*\\..*).*)"],
};
