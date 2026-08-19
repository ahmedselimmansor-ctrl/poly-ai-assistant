"use client";

import { usePathname } from "next/navigation";
import { Skel, SkelScreen } from "../components/Skeleton";
import "./auth.css";

/**
 * Route-level skeleton shared by every (auth) page — login / signup /
 * forgot-password / reset-password / verify-email. Mirrors the real auth-card
 * shell so it reads as the card greyed out, not a generic spinner. RTL-safe: it
 * reuses the page's own logical-property CSS (`.auth-shell` / `.auth-card`).
 *
 * SK-18 is FIXED, not worked around. That note claimed "field count can't be
 * made route-aware here — a route-level loading.tsx is shared by every (auth)
 * page and receives no pathname or params", and left every route drawing the
 * 3-field signup superset. That is only true of a SERVER loading.tsx: Next
 * supports a client one (see features/[slug]/loading.tsx, which reads
 * useParams), and `usePathname()` needs no Suspense boundary of its own — only
 * `useSearchParams()` does, which is why AppShell wraps Sidebar and this file
 * does not reach for the query string. So the shape is picked per route below.
 *
 * The five real cards, counted from their pages, NOT guessed:
 *   login            brand · h1 · lead · 2 fields · submit · google · 2 foot
 *   signup           brand · h1 · lead · 3 fields · submit · google · 1 foot
 *   forgot-password  h1 · lead · 1 field · submit · 1 foot          (no brand)
 *   reset-password   h1 · lead · 2 fields · submit                  (no brand)
 *   verify-email     h1 · lead · 1 foot           (no brand, no field, no submit)
 * Only login/signup render `.auth-brand` and the `<GoogleSignInButton>`
 * (divider + `.auth-google`, which auth.css floors at 44px precisely so the
 * card does not jump when the GIS iframe paints) — drawing either on the other
 * three added ~60px of phantom card that collapsed on hydration.
 */

type Shape = {
  brand: boolean;
  fields: number;
  submit: boolean;
  google: boolean;
  foot: number;
};

/**
 * Last path segment. The (auth) group is flat and has no locale prefix — the
 * Arabic tree (`app/ar`) is marketing-only and carries no login/signup — so
 * there is nothing to normalise away here.
 */
function routeOf(pathname: string): string {
  const segs = pathname.split("/").filter(Boolean);
  return segs[segs.length - 1] || "";
}

function shapeFor(route: string): Shape {
  switch (route) {
    case "signup":
      return { brand: true, fields: 3, submit: true, google: true, foot: 1 };
    case "forgot-password":
      return { brand: false, fields: 1, submit: true, google: false, foot: 1 };
    case "reset-password":
      return { brand: false, fields: 2, submit: true, google: false, foot: 0 };
    case "verify-email":
      return { brand: false, fields: 0, submit: false, google: false, foot: 1 };
    case "login":
    default:
      // login is also the safe default: an unknown (auth) route at least gets
      // the most common card rather than the tallest one.
      return { brand: true, fields: 2, submit: true, google: true, foot: 2 };
  }
}

/** Label widths cycle so three stacked fields don't read as one repeated block. */
const LABEL_W = [64, 84, 72];

export default function AuthLoading() {
  const shape = shapeFor(routeOf(usePathname() || ""));

  return (
    <SkelScreen label="Loading" className="auth-shell">
      <div className="auth-card" aria-hidden="true">
        {/* Brand mark. `.auth-brand-icon` (44x44, border-radius var(--radius))
            drives the box instead of inline numbers, so the placeholder tracks
            the real mark if that rule ever changes. */}
        {shape.brand && (
          <div className="auth-brand">
            <Skel className="auth-brand-icon" />
          </div>
        )}

        {/* Title + lead. The block sits inside a real <h1> so
            `.auth-card h1 { font-size: clamp(26px,5vw,34px); line-height:1.2 }`
            — and its ≤430px clamp(20px,…) override — size the placeholder too.
            Height in `em` + `1.2em` on the h1 reproduces the real line box, so
            the card is the same height on a 375px phone as on a desktop. */}
        <h1 style={{ display: "flex", alignItems: "center", height: "1.2em" }}>
          <Skel variant="title" w="62%" h="0.72em" r={8} />
        </h1>
        <Skel variant="line" w="80%" />

        {/* Labelled input fields (`.auth-field` supplies the 6px→8px gap). */}
        {Array.from({ length: shape.fields }).map((_, i) => (
          <div className="auth-field" key={i}>
            <Skel variant="line" w={LABEL_W[i % LABEL_W.length]} h={10} />
            <Skel variant="btn" h={48} />
          </div>
        ))}

        {/* Full-width submit button (.auth-btn: 15px block padding → ~50px). */}
        {shape.submit && <Skel variant="btn" w="100%" h={50} />}

        {/* Divider + Google button, only where the real card renders them. */}
        {shape.google && (
          <>
            <Skel variant="line" className="sm" w={28} style={{ marginInline: "auto" }} />
            <Skel variant="btn" w="100%" h={44} />
          </>
        )}

        {/* Footer link lines. */}
        {Array.from({ length: shape.foot }).map((_, i) => (
          <Skel
            key={i}
            variant="line"
            className="sm"
            w={i === 0 ? "56%" : "40%"}
            style={{ marginInline: "auto" }}
          />
        ))}
      </div>
    </SkelScreen>
  );
}
