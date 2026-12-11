"use client";

import Link from "next/link";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { auth } from "../../lib/api";
import { authErrorMessage, useAuth } from "../../lib/auth-context";
import { useUI } from "../../lib/ui-context";
import { readNext } from "../next-target";
import { GoogleSignInButton } from "../GoogleSignInButton";
import "../auth.css";

// Two-step login:
//   1. Submit email + password.
//   2. If the backend responds with {mfaRequired: true}, we swap the
//      password field for a code prompt and POST the same endpoint with
//      `mfaCode` populated. The backend ONLY sets the session cookie
//      when both legs pass — so a stolen password without the second
//      factor never gets a working session.
export default function LoginPage() {
  const router = useRouter();
  const { user, refresh } = useAuth();
  const { s, locale } = useUI();
  const ar = locale === "ar";
  const dir = ar ? "rtl" : "ltr";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [mfaRequired, setMfaRequired] = useState(false);
  const [busy, setBusy] = useState(false);
  // Compute ?next synchronously from window on first render (the initializer
  // runs client-side; readNext returns "/" during SSR). Doing this lazily via
  // useEffect left `next` as "/" for a tick, so the already-authenticated
  // redirect below could fire and bounce a signed-in user to "/" instead of
  // the intended ?next= target.
  const [next] = useState(readNext);
  // Already authenticated and yet on /login — happens when SameSite=Strict
  // suppressed the session cookie on a cross-site landing so middleware
  // couldn't see it, but the /me probe in auth-context can. Skip the form.
  useEffect(() => { if (user) router.replace(next); }, [user, next, router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    // Which leg we are on, captured before the await so the catch below can
    // tell "the server is asking for a code" apart from "the code was wrong".
    const onMfaStep = mfaRequired;
    setBusy(true);
    try {
      // Two-leg login: first call is password-only; backend replies
      // with mfaRequired:true (via ApiError) if a second factor is
      // needed, which the catch handler below routes to the MFA step.
      // Once mfaRequired is true, the form submits via loginWithMFA
      // (different endpoint shape) so the typed signatures match.
      if (mfaRequired) {
        await auth.loginWithMFA(email, password, mfaCode);
      } else {
        await auth.login(email, password);
      }
      await refresh();
      // No success toast on purpose. The user pressed a button labelled "Sign
      // in" and the entire surface is replaced by the signed-in app a beat
      // later — that IS the confirmation, and a toast on top of a whole-app
      // transition is the "Request succeeded" noise this codebase is trying to
      // get away from. The sign-in flow that genuinely needs one is Google
      // (see GoogleSignInButton), where consent happens in a sheet that closes
      // itself and there is no busy state at all.
      router.push(next);
    } catch (e: unknown) {
      const errObj = e as { mfaRequired?: boolean };
      // Entering the second-factor step is a STEP CHANGE, not a failure: the
      // password-only call answers 401 {mfaRequired:true} with no `error`, the
      // form swaps to the code prompt, and that swap is the feedback.
      //
      // But both MFA *rejections* carry mfaRequired:true as well — 401
      // "invalid second-factor code" and the 429 lockout (auth/handler.go:246,
      // :270). The old unconditional early-return therefore swallowed them
      // outright: setMfaRequired(true) is a no-op once we are already on the
      // code step, so a wrong code produced no toast, no inline error, and no
      // visible change whatsoever — the user retyped into a form that never
      // told them anything was wrong. Only short-circuit while ENTERING the
      // step; once on it, every failure falls through to the toast.
      if (errObj?.mfaRequired && !onMfaStep) {
        setMfaRequired(true);
        return;
      }
      toast.error(authErrorMessage(e, ar, onMfaStep ? "mfa" : "signin"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-shell" dir={dir}>
      <form className="auth-card" onSubmit={submit}>
        <div className="auth-brand"><img src="/aiworkspace-icon.png" alt="" className="auth-brand-icon" /></div>
        <h1>{s.welcomeBack}</h1>
        <p className="lead">
          {mfaRequired ? s.mfaCodePrompt : s.signInToContinue}
        </p>
        {!mfaRequired && (
          <>
            <div className="auth-field">
              <label htmlFor="email">{s.emailLabel}</label>
              <input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
            </div>
            <div className="auth-field">
              <label htmlFor="password">{s.passwordLabel}</label>
              <input id="password" type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
            </div>
          </>
        )}
        {mfaRequired && (
          <div className="auth-field">
            <label htmlFor="mfaCode">{s.authenticatorCode}</label>
            <input
              id="mfaCode"
              type="text"
              inputMode="numeric"
              required
              autoFocus
              value={mfaCode}
              onChange={(e) => setMfaCode(e.target.value)}
              placeholder={s.mfaCodePlaceholder}
              autoComplete="one-time-code"
            />
          </div>
        )}
        <button className="auth-btn" type="submit" disabled={busy}>
          {busy && <span className="ps-spinner" style={{ width: 16, height: 16, borderWidth: 2, marginInlineEnd: 8, verticalAlign: "middle" }} aria-hidden="true" />}
          {mfaRequired ? s.verifyAndSignIn : s.signInCta}
        </button>
        {/* Hidden mid-MFA — "sign in with Google" makes no sense while a
            second-factor code is pending on the password leg. */}
        {!mfaRequired && <GoogleSignInButton next={next} />}
        {!mfaRequired && (
          <p className="auth-foot" style={{ marginBottom: 6 }}>
            <Link href="/forgot-password">{s.forgotPassword}</Link>
          </p>
        )}
        <p className="auth-foot">{s.noAccountYet} <Link href="/signup">{s.createOne}</Link></p>
      </form>
    </div>
  );
}
