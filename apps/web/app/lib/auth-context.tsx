"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { auth, setOn401Handler, type User } from "./api";
// Static imports for the local state stores. The previous version used
// dynamic import("./store") inside signOut — that produces a separate
// code-split chunk whose URL goes stale after a deploy, so signOut
// would throw ChunkLoadError on the first post-deploy logout and the
// previous user's drafts / connectors leaked into the next session.
import { prefs, session } from "./store";

type AuthState = {
  user: User | null;
  loading: boolean;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
};

const Ctx = createContext<AuthState>({
  user: null,
  loading: true,
  refresh: async () => {},
  signOut: async () => {},
});

// AuthProvider is mounted OUTSIDE UIProvider (layout.tsx:440 — AuthProvider
// wraps AppShell, and UIProvider lives inside AppShell), so useUI() is not
// reachable from this module and neither is `s`. Read the locale from the same
// localStorage key ui-context.tsx owns (LS_LOCALE); signOut's KEEP set below
// already depends on that exact key, so this introduces no new coupling.
function isArabic(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem("aiworkspace:locale") === "ar";
  } catch {
    return false; // private-mode storage can throw on read
  }
}

// Which auth flow failed. Picks the fallback sentence in authErrorMessage —
// "wrong email or password" is right for a sign-in and actively misleading
// during a second-factor prompt, where the password already passed.
export type AuthErrorContext = "signin" | "mfa" | "signup" | "google" | "reset" | "verify";

// Localized copy for a failed auth call.
//
// WHY this exists: the auth pages used to render
// `err.error || err.message || "Sign-in failed"` straight into a toast, which
// is wrong three separate ways.
//
//  1. It is English-only. Every 4xx sentence the Go backend emits is written
//     in English (backend/internal/auth/auth.go:66-71) and there is no
//     translation layer on either side, so an Arabic user got an English
//     toast — or, when the server sent no message at all, the hardcoded
//     English fallback.
//  2. Preferring the server's sentence loses nothing here. `statusFor`
//     (auth/handler.go:490-512) deliberately collapses the one genuinely
//     specific signup error — ErrAlreadyExists, "email already registered" —
//     into the generic "invalid signup request" so the endpoint can't be used
//     to enumerate accounts, and `writeErr` (:525-531) rewrites every 5xx to
//     "internal error" before it leaves the process. The informative message
//     the raw string appears to carry is never actually sent.
//  3. `err.error` is not even guaranteed to be a sentence. api.ts:124-131
//     falls back to the raw response body, then `res.statusText`, then
//     `HTTP <code>` when the JSON has no `error` field, and api.ts:144 throws
//     the literal token "non_json_response" for a non-JSON 2xx — so an ingress
//     HTML error page could be pasted into the toast verbatim.
//
// So: key off the HTTP status, which is stable and never localized, and write
// the copy here. The single case where the server does know something we
// cannot restate — the password-strength rule, which names "mix letters with a
// number/symbol" and so says more than the input's minLength can — is matched
// and translated rather than generalised away.
//
// TRADE-OFF, accepted deliberately: if the backend ever starts returning a
// specific, user-actionable 4xx sentence, this drops it for the generic
// localized line until a case is added below. That is the correct default for
// THIS backend, where no such sentence exists today and the alternative
// guarantees English for an Arabic reader on every single failure path.
export function authErrorMessage(e: unknown, ar: boolean, ctx: AuthErrorContext): string {
  const err = e as { status?: number; error?: string } | null | undefined;
  const status = typeof err?.status === "number" ? err.status : 0;
  const raw = typeof err?.error === "string" ? err.error : "";

  // The one server message worth keeping, restated in the user's language.
  // Matched on a stable prefix; if the backend rewords it, this falls through
  // to the generic line below rather than leaking the new English string.
  if (/password must be/i.test(raw)) {
    return ar
      ? "يجب أن تتكون كلمة المرور من 12 إلى 72 حرفًا، وأن تجمع بين حروف ورقم أو رمز."
      : "Password must be 12–72 characters and mix letters with a number or symbol.";
  }
  // No status at all means the fetch never completed — offline, DNS, or a
  // blocked request. api.ts only attaches `status` once a response exists, so
  // this used to surface the browser's own English "Failed to fetch".
  if (!status) {
    return ar
      ? "تعذّر الوصول إلى الخادم. تحقّق من اتصالك بالإنترنت ثم حاول مرة أخرى."
      : "Couldn't reach the server. Check your connection and try again.";
  }
  if (status === 429) {
    return ctx === "mfa"
      ? (ar
          ? "أدخلت رموزًا خاطئة عدة مرات. انتظر قليلًا ثم حاول مرة أخرى."
          : "Too many incorrect codes. Wait a moment, then try again.")
      : (ar
          ? "حاولت عدة مرات متتالية. انتظر قليلًا ثم حاول مرة أخرى."
          : "Too many attempts. Wait a moment, then try again.");
  }
  if (status >= 500) {
    return ar
      ? "حدث خلل لدينا ولم تكتمل العملية. حاول مرة أخرى بعد قليل."
      : "Something went wrong on our side. Try again shortly.";
  }
  switch (ctx) {
    case "mfa":
      // The password already passed on the first leg, so this is only ever
      // about the code itself.
      return ar
        ? "رمز التحقق غير صحيح. راجع الرمز في تطبيق المصادقة وحاول مرة أخرى."
        : "That code isn't right. Check your authenticator app and try again.";
    case "signup":
      // Covers ErrAlreadyExists (already generalised server-side),
      // ErrInvalidEmail and any other 4xx. Deliberately does NOT say whether
      // the email is taken — matching the backend's anti-enumeration posture.
      return ar
        ? "تعذّر إنشاء الحساب. راجع البريد الإلكتروني وكلمة المرور ثم حاول مرة أخرى."
        : "Couldn't create the account. Check the email and password, then try again.";
    case "google":
      return ar
        ? "لم يكتمل تسجيل الدخول عبر Google. حاول مرة أخرى أو استخدم البريد وكلمة المرور."
        : "Google sign-in didn't go through. Try again, or use email and password.";
    case "reset":
      // Backend sends "invalid or expired reset token" (reset_handler.go:104)
      // — English, and it cannot distinguish invalid from expired anyway.
      return ar
        ? "تعذّرت إعادة التعيين. ربما انتهت صلاحية الرابط — اطلب رابطًا جديدًا."
        : "Reset failed. The link may have expired — request a new one.";
    case "verify":
      // Backend sends "invalid or expired verification token"
      // (reset_handler.go:142), likewise English-only.
      return ar
        ? "تعذّر التحقق. ربما انتهت صلاحية الرابط أو سبق استخدامه."
        : "Verification failed. The link may have expired, or already been used.";
    default:
      // ErrInvalidCreds is the only 401 the password leg can produce.
      return ar
        ? "البريد الإلكتروني أو كلمة المرور غير صحيحة."
        : "Email or password is incorrect.";
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();
  // In-flight refresh singleton — two concurrent refresh() calls (e.g.
  // tab focus + storage event firing simultaneously) used to both hit
  // /auth/me and could race so the second setUser stomped the first.
  // Dedupe via a Promise ref so concurrent callers await the same
  // network response.
  const refreshInFlight = useRef<Promise<void> | null>(null);
  // Mirror of `user` for the on401 watchdog: only force-redirect to /login when
  // a REAL session expires (we HAD a user, then a call 401'd) — never for an
  // anonymous visitor on the now-public home, whose auth-gated fetches
  // (spaces/connectors) 401 by design.
  const userRef = useRef<User | null>(null);
  useEffect(() => { userRef.current = user; }, [user]);

  const refresh = useCallback(async () => {
    if (refreshInFlight.current) return refreshInFlight.current;
    const p = (async () => {
      try {
        const r = await auth.me();
        setUser(r.user);
      } catch {
        setUser(null);
      } finally {
        setLoading(false);
      }
    })();
    refreshInFlight.current = p;
    try {
      await p;
    } finally {
      refreshInFlight.current = null;
    }
  }, []);

  const signOut = useCallback(async () => {
    // Server-side first: clear the session row + cookie so a stolen token
    // is invalidated. If the call fails, we still wipe local state below
    // so the next signed-in user doesn't inherit the previous user's
    // drafts / preferences / active connectors.
    let serverOk = true;
    // Set user=null BEFORE the network call so the UI flips immediately;
    // any component watching `user` won't see a race where they read the
    // previous user between logout()'s resolve and our setUser(null).
    setUser(null);
    try { await auth.logout(); } catch { serverOk = false; }
    if (typeof window !== "undefined") {
      try {
        // Wipe app-namespaced keys but leave generic browser data alone.
        // EXCEPT device-level display prefs (locale + theme): these are not
        // user-private data, and wiping them resets an Arabic/RTL user back
        // to English/LTR on logout — a jarring regression. Keep them so the
        // login screen the user lands on stays in their chosen language/dir.
        // Keys mirror ui-context.tsx (LS_LOCALE / LS_THEME).
        const KEEP = new Set(["aiworkspace:locale", "aiworkspace:theme"]);
        for (let i = localStorage.length - 1; i >= 0; i--) {
          const k = localStorage.key(i);
          if (k && k.startsWith("aiworkspace:") && !KEEP.has(k)) {
            localStorage.removeItem(k);
          }
        }
        sessionStorage.clear();
      } catch { /* private-mode storage quotas */ }
      // Wipe the in-memory module-level singletons too — localStorage
      // alone leaves the prev user's draft, active connectors, sidebar
      // widths in memory, and they'd leak to user B on next signin.
      // prefs / session are statically imported above so we can't
      // ChunkLoadError-out of the cleanup.
      try {
        prefs.reset();
        session.resetForNewChat();
        session.clearDraft();
      } catch { /* tolerated */ }
      // Cross-tab logout signal. The aiworkspace: removals above DO fire
      // storage events in other tabs, but the only existing storage
      // listener (store.ts) filters on PREFS_KEY, so other tabs keep the
      // previous user signed in until their next gated 401. Write a
      // distinct sentinel LAST (after the aiworkspace: wipe loop) so the
      // AuthProvider storage listener below can clear the user everywhere.
      try {
        localStorage.setItem("aiworkspace:logout", String(Date.now()));
      } catch { /* private-mode storage quotas */ }
    }
    // Signing out is the one action where the user may be handing the device
    // to someone else, so it has to SAY something — landing on /login is not a
    // confirmation, because an expired session lands you there too.
    //
    // This used to `throw` instead, on the stated assumption that "the calling
    // button renders an error toast". No caller ever did: the only two are
    // Sidebar.tsx:307 and :1093, both bare `await signOut()` with no catch. So
    // the throw did two bad things and no good one — it became an unhandled
    // rejection, and because it fired BEFORE `router.replace("/login")` in the
    // caller, a failed logout also skipped the redirect and stranded the user
    // on the current page with the UI already flipped to signed-out. Notify
    // here, where the outcome is actually known, and always return normally so
    // the caller's redirect runs.
    const ar = isArabic();
    if (!serverOk) {
      // Still an error, not softened into a success: local state is wiped but
      // the session row may well be alive on the server. Held longer than the
      // default because the whole point of this case is a user who is about to
      // walk away from a shared machine.
      toast.error(
        ar
          ? "تم تسجيل الخروج من هذا الجهاز، لكن الخادم لم يؤكّد إنهاء الجلسة. إن كان الجهاز مشتركًا، سجّل الدخول ثم اخرج مرة أخرى للتأكد."
          : "Signed out on this device, but the server didn't confirm the session ended. On a shared device, sign in and sign out again to be sure.",
        { duration: 10000 },
      );
      return;
    }
    toast.success(
      ar ? "تم تسجيل خروجك وإنهاء الجلسة." : "Signed out. Your session has ended.",
    );
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  // Wire the global 401 watchdog so an expired session cookie clears
  // the in-memory user the moment any backend call returns 401. Without
  // this, the sidebar account chip stays "signed in" while every chat
  // /file load 401s silently. Excluded paths (/api/auth/*) are filtered
  // inside setOn401Handler's call site in api.ts.
  useEffect(() => {
    setOn401Handler(() => {
      // Only a session that WAS authenticated and just 401'd is a real expiry.
      // An anonymous visitor (never had a user) hitting a gated endpoint must
      // NOT be force-routed off the public home.
      const hadUser = userRef.current !== null;
      setUser(null);
      if (!hadUser) return;
      // A mid-session 401 means the cookie expired/was revoked. Clearing
      // the user (above) flips the sidebar chip, but the page kept
      // silently 401ing because nothing navigated. Bounce to /login —
      // guarded so we never loop on the auth pages themselves. We do NOT
      // add a blanket "redirect when user===null" route guard: the
      // dashboard is intentionally usable signed-out, and on401 only
      // fires for real authenticated-call 401s (the /api/auth/* probe
      // paths are excluded at the api.ts call site), so anonymous
      // visitors are never force-routed here.
      if (typeof window !== "undefined") {
        const p = window.location.pathname;
        const onAuthPage = /^\/(login|signup|forgot-password|reset-password|verify-email)/.test(p);
        if (!onAuthPage) {
          // Say WHY. Being yanked out of a half-written prompt onto a login
          // form is the most confusing way a session can end — it looks
          // identical to being signed out, to a crash, and to a misclick, and
          // the login page has nothing on it that explains the difference.
          //
          // Fixed id, not a plain toast: a page mid-load can have several
          // authenticated fetches in flight, they 401 together, and on401 runs
          // once per failed call — an unkeyed toast would stack one per
          // request. sonner replaces by id, so N simultaneous 401s collapse
          // into the single notification this is.
          //
          // Deferred by one macrotask, and that ordering is the whole point.
          // api.ts invokes this handler and THEN throws, so the calling action's
          // own catch — "Couldn't delete chat", "Couldn't save" — runs after us.
          // Firing synchronously here would put the session notice up first and
          // let the per-action error land on top of it, telling the user two
          // different things about one event, the second of which is a red
          // herring: the delete did not fail on its merits, the session ended.
          // By deferring, the caller has already toasted, toast.dismiss()
          // clears it, and the session notice is the last thing standing.
          // Re-entrant by design: N simultaneous 401s each schedule this, the
          // extra dismisses are no-ops and the keyed id makes the re-show
          // idempotent.
          setTimeout(() => {
            toast.dismiss();
            toast.error(
              isArabic()
                ? "انتهت صلاحية جلستك. سجّل الدخول مرة أخرى للمتابعة."
                : "Your session expired. Sign in again to pick up where you left off.",
              { id: "session-expired" },
            );
          }, 0);
          // Preserve where they were so login bounces them back, mirroring
          // the middleware gate's ?next behaviour.
          const here = p + window.location.search;
          const q = p !== "/" ? `?next=${encodeURIComponent(here)}` : "";
          router.replace(`/login${q}`);
        }
      }
    });
    return () => setOn401Handler(null);
  }, [router]);

  // Cross-tab sign-out: when signOut() in another tab writes the
  // aiworkspace:logout sentinel, clear this tab's user immediately instead
  // of waiting for the next gated 401 / 5-min refresh. Without this the
  // other tab's account chip + gated UI keep rendering as authenticated.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onStorage = (e: StorageEvent) => {
      if (e.key !== "aiworkspace:logout") return;
      setUser(null);
      userRef.current = null;
      const p = window.location.pathname;
      const onAuthPage = /^\/(login|signup|forgot-password|reset-password|verify-email)/.test(p);
      if (!onAuthPage) {
        const here = p + window.location.search;
        const q = p !== "/" ? `?next=${encodeURIComponent(here)}` : "";
        router.replace(`/login${q}`);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [router]);

  // Periodic re-check so a session that expires on the server side
  // (e.g. operator revoked the session row from /admin) drops the
  // signed-in state on the next interval even if no other API call
  // fires. 5 min is a reasonable middle between "fast feedback" and
  // "extra /me load per tab".
  useEffect(() => {
    const t = setInterval(() => {
      // Skip when the tab is hidden — saves a /me round-trip every
      // 5 min for backgrounded tabs. The visibilitychange listener
      // below catches the focus-back case so we don't drift further
      // than necessary.
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        refresh();
      }
    }, 5 * 60 * 1000);
    const onFocus = () => { if (document.visibilityState === "visible") refresh(); };
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onFocus);
    return () => {
      clearInterval(t);
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onFocus);
    };
  }, [refresh]);

  return <Ctx.Provider value={{ user, loading, refresh, signOut }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
