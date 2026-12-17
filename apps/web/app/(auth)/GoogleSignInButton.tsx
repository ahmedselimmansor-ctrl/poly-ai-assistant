"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { auth } from "../lib/api";
import { authErrorMessage, useAuth } from "../lib/auth-context";
import { useUI } from "../lib/ui-context";

// "Sign in with Google" — Google Identity Services (GIS), the button/ID-token
// flow, NOT the classic OAuth2 authorization-code redirect. Google's script
// renders a button that, on click, handles consent itself (popup/FedCM) and
// hands OUR page a signed ID token via a same-page JS callback — the browser
// never navigates away from /login or /signup. That token is POSTed to the
// backend as a normal same-origin fetch (see api.ts loginWithGoogle), so the
// existing SameSite=Strict session cookie needs no special handling at all;
// this is functionally identical to the password flow from the cookie's
// point of view.
//
// Renders nothing if Google sign-in isn't configured yet (no
// GOOGLE_LOGIN_CLIENT_ID on the backend) — see auth/handler.go googleConfig.

const GIS_SRC = "https://accounts.google.com/gsi/client";

// True inside the Poly AI Assistant Electron desktop shell (main.js appends a
// " AiWorkspaceDesktop/<v>" token to the UA). Electron ships NO FedCM UI, so the
// default GIS flow (which prefers FedCM) sits waiting on a chooser that never
// renders and "Continue with Google" stays blank. On desktop we therefore force
// GIS's legacy popup, which main.js explicitly whitelists (accounts.google.com)
// and backs with the persistent, cookie-sharing session partition — so the
// popup can complete OAuth and relay the ID token back to this opener. The web
// build deliberately does NOT force popup (there it regresses to a third-party-
// storage path Chrome blocks); web keeps ux_mode unset so GIS uses FedCM.
const isAiWorkspaceDesktop =
  typeof navigator !== "undefined" && /\bAiWorkspaceDesktop\//i.test(navigator.userAgent);

// Fixed sonner id for the sign-in progress toast, so the loading toast is
// REPLACED in place by its success/error outcome rather than stacking beside
// it — and so a double-fired credential callback can never queue two toasts
// for one click.
const GOOGLE_TOAST_ID = "google-signin";

// Module-level singleton so navigating between /login and /signup (which
// each mount their own instance of this component) never injects the
// script twice or double-fires its onload.
let gisLoad: Promise<void> | null = null;
function loadGis(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.google?.accounts?.id) return Promise.resolve();
  if (gisLoad) return gisLoad;
  gisLoad = new Promise((resolve, reject) => {
    // Reset the singleton on failure. Without this, one transient/blocked load
    // (flaky network, ad/privacy blocker, momentary CSP hiccup) latches gisLoad
    // as a permanently-rejected promise, so every later mount returns that same
    // rejection and the button stays blank until a full page reload. Nulling it
    // lets a later mount (navigating /login <-> /signup, or a re-render) retry.
    const fail = (err: Error) => { gisLoad = null; reject(err); };
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GIS_SRC}"]`);
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => fail(new Error("gis script failed")), { once: true });
      return;
    }
    const s = document.createElement("script");
    s.src = GIS_SRC;
    s.async = true;
    s.defer = true;
    s.onload = () => resolve();
    s.onerror = () => fail(new Error("gis script failed"));
    document.head.appendChild(s);
  });
  return gisLoad;
}

// Minimal ambient typing for the slice of the GIS API this component
// actually calls — the library ships no first-party TypeScript types and a
// full @types package isn't warranted for this small a surface.
type GoogleCredentialResponse = { credential: string };
declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (opts: {
            client_id: string;
            callback: (resp: GoogleCredentialResponse) => void;
            ux_mode?: "popup" | "redirect";
          }) => void;
          renderButton: (
            parent: HTMLElement,
            opts: {
              type?: "standard" | "icon";
              theme?: "outline" | "filled_black" | "filled_blue";
              size?: "large" | "medium" | "small";
              shape?: "rectangular" | "pill" | "circle" | "square";
              text?: "signin_with" | "signup_with" | "continue_with" | "signin";
              logo_alignment?: "left" | "center";
              width?: number;
              locale?: string;
            },
          ) => void;
        };
      };
    };
  }
}

export function GoogleSignInButton({ next }: { next: string }) {
  const router = useRouter();
  const { refresh } = useAuth();
  const { locale } = useUI();
  const containerRef = useRef<HTMLDivElement | null>(null);
  // null = still checking whether the feature is configured; "" = checked,
  // not configured (render nothing); non-empty = the Web Client ID.
  const [clientId, setClientId] = useState<string | null>(null);
  // The GIS script failed to load/render (blocked, offline, or a transient
  // error). Surfaces a visible fallback instead of a silent empty gap, so a
  // broken Google button never looks like a dead 44px hole with no explanation.
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    auth.googleConfig()
      .then((cfg) => { if (!cancelled) setClientId(cfg.clientId || ""); })
      .catch(() => { if (!cancelled) setClientId(""); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!clientId || !containerRef.current) return;
    let cancelled = false;
    let observer: ResizeObserver | null = null;
    let debounce: ReturnType<typeof setTimeout> | null = null;
    setLoadError(false); // clear a prior failure so a re-render/retry can recover
    loadGis()
      .then(() => {
        if (cancelled || !window.google?.accounts?.id || !containerRef.current) return;
        const container = containerRef.current;
        const gid = window.google.accounts.id;
        gid.initialize({
          client_id: clientId,
          // On the WEB: no ux_mode override — forcing "popup" made the button
          // skip Chrome's native FedCM chooser and fall back to the legacy
          // accounts.google.com popup, which depends on third-party storage
          // Chrome now blocks by default (the popup opened but sat blank,
          // unable to relay the result back to the opener). Leaving ux_mode
          // unset lets GIS pick FedCM wherever it's supported.
          // On DESKTOP (Electron): there is no FedCM, so the unset default
          // hangs blank — force the legacy popup, which DOES work here because
          // main.js whitelists accounts.google.com and shares the persistent
          // session partition (no third-party-storage block). See isAiWorkspaceDesktop.
          ...(isAiWorkspaceDesktop ? { ux_mode: "popup" as const } : {}),
          // This is the one sign-in path that genuinely needs to announce
          // itself. The password form at least disables its button and spins
          // while it waits; here the user clicks a button Google painted into
          // an iframe, consents in a FedCM sheet (or a popup) that then closes
          // ITSELF, and lands back on an unchanged /login with no busy state
          // of any kind while two awaits run. A closing sheet is a
          // disappearance, not a confirmation — success and failure looked
          // identical, and a rejected credential produced a page that simply
          // sat there. So: claim the dead window with a loading toast, then
          // resolve it in place to the actual outcome.
          callback: async (resp) => {
            const ar = locale === "ar";
            toast.loading(ar ? "جارٍ تسجيل دخولك…" : "Signing you in…", { id: GOOGLE_TOAST_ID });
            try {
              await auth.loginWithGoogle(resp.credential);
              await refresh();
              // Confirms what the closing sheet could not: that OUR server
              // accepted the credential, not merely that Google issued one.
              toast.success(ar ? "تم تسجيل دخولك." : "You're signed in.", { id: GOOGLE_TOAST_ID });
              router.push(next);
            } catch (e: unknown) {
              toast.error(authErrorMessage(e, ar, "google"), { id: GOOGLE_TOAST_ID });
            }
          },
        });
        // Google renders a FIXED-pixel-width button. On mobile the auth card is
        // a fluid width:100% shell (auth.css @media max-width:430px), so its
        // content width changes on orientation change — a button painted at the
        // wider landscape width would overflow/clip the narrower portrait card.
        // Repaint it whenever the container's measured width actually changes so
        // it always fits. (On desktop/tablet the card is capped at max-width:420px
        // and its width doesn't change, so this observer stays dormant there.)
        let lastWidth = 0;
        const paint = () => {
          const width = Math.round(container.getBoundingClientRect().width) || 320;
          lastWidth = width;
          container.innerHTML = ""; // drop the prior iframe before repainting
          gid.renderButton(container, {
            type: "standard",
            theme: "outline",
            size: "large",
            shape: "rectangular",
            text: "continue_with",
            logo_alignment: "center",
            width: Math.min(width, 400),
            locale: locale === "ar" ? "ar" : "en",
          });
        };
        paint();
        if (typeof ResizeObserver !== "undefined") {
          observer = new ResizeObserver(() => {
            if (cancelled) return;
            const nextWidth = Math.round(container.getBoundingClientRect().width) || 320;
            if (nextWidth === lastWidth) return; // no real change (also skips the initial fire)
            if (debounce) clearTimeout(debounce);
            debounce = setTimeout(() => { if (!cancelled) paint(); }, 150);
          });
          observer.observe(container);
        }
      })
      .catch((e) => {
        // Don't swallow silently: log (console.error survives the prod
        // console-strip) and surface a fallback so the user isn't staring at a
        // dead gap wondering why "Continue with Google" never appeared.
        //
        // Reported INLINE (the loadError paragraph below), not as a toast, and
        // deliberately only one of the two. This fires on mount rather than in
        // response to a click, it needs to persist while the user reads it and
        // retypes their password, and it has to sit exactly where the missing
        // button is to make sense — all three are things a toast is bad at.
        console.error("Google sign-in unavailable:", e);
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
      if (debounce) clearTimeout(debounce);
      if (observer) observer.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId, locale]);

  if (clientId === null || clientId === "") return null;

  return (
    <>
      <div className="auth-divider">{locale === "ar" ? "أو" : "or"}</div>
      <div className="auth-google" ref={containerRef} />
      {loadError && (
        <p style={{ fontSize: 13, opacity: 0.7, textAlign: "center", marginTop: 8 }}>
          {locale === "ar"
            ? "تعذّر تحميل تسجيل الدخول عبر Google — استخدم البريد وكلمة المرور بالأعلى."
            : "Google sign-in couldn't load — use email & password above."}
        </p>
      )}
    </>
  );
}
