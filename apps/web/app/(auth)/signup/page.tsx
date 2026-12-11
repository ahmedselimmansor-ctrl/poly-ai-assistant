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

// Paid plan slugs advertised by the pricing cards (matches PricingPlans.tsx +
// backend/internal/billing/plans.go). "free" is excluded: its CTA links to a
// bare /signup and there is nothing to check out. "go"/"plus" retired when
// the tier collapse renamed Go to Pro and folded Plus into Max.
const PAID_PLANS = new Set(["pro", "max"]);

// ELT-10 follow-through: the pricing CTAs deep-link /signup?plan=<slug>,
// so honour that intent instead of dropping the new account on the homepage.
// An explicit ?next= (already sanitised by readNext) still wins to preserve the
// existing redirect behaviour; only when there is no next do we route a valid
// plan deep-link to the billing page for that plan. The returned path is
// same-site and built from a whitelist, so it's safe for router.push/replace.
function signupTarget(): string {
  const explicit = readNext();
  if (explicit !== "/") return explicit;
  if (typeof window === "undefined") return "/";
  const params = new URLSearchParams(window.location.search);
  const plan = params.get("plan");
  if (!plan || !PAID_PLANS.has(plan)) return "/";
  return `/billing?plan=${plan}`;
}

export default function SignupPage() {
  const router = useRouter();
  const { user, refresh } = useAuth();
  const { s, locale } = useUI();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState(false);
  const ar = locale === "ar";
  const dir = ar ? "rtl" : "ltr";
  // Compute the post-signup target synchronously on first render (client-side).
  // A lazy useEffect left `next` as "/" for a tick, so the already-signed-in
  // redirect below could bounce the user to "/" before ?next=/plan resolved.
  const [next] = useState(signupTarget);
  // Already signed in (cross-site Strict-cookie landing) → skip the form.
  useEffect(() => { if (user) router.replace(next); }, [user, next, router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await auth.signup(email, password, displayName);
      await refresh();
      // No success toast, for the same reason as /login: the account is
      // created, the session cookie is set, and the app (or /billing?plan=…)
      // replaces the form immediately.
      //
      // The one thing worth saying here — "we emailed you a verification
      // link" — is deliberately NOT said. The backend fires that email
      // best-effort on a detached goroutine and skips it entirely when no
      // sender is wired (auth/handler.go:152-169); the response body carries
      // no indication either way, so a toast asserting it would be a guess.
      // Unverified-email state is durable and actionable anyway, which makes
      // it banner work rather than a 4-second toast — see crossLaneNeeds.
      router.push(next);
    } catch (e: unknown) {
      toast.error(authErrorMessage(e, ar, "signup"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-shell" dir={dir}>
      <form className="auth-card" onSubmit={submit}>
        <div className="auth-brand"><img src="/aiworkspace-icon.png" alt="" className="auth-brand-icon" /></div>
        <h1>{s.createAccount}</h1>
        <p className="lead">{s.signUpToContinue}</p>
        <div className="auth-field">
          <label htmlFor="name">{locale === "ar" ? "الاسم المعروض (اختياري)" : "Display name (optional)"}</label>
          <input id="name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} autoComplete="name" />
        </div>
        <div className="auth-field">
          <label htmlFor="email">{s.emailLabel}</label>
          <input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        </div>
        <div className="auth-field">
          <label htmlFor="password">{s.passwordLabel}</label>
          <input id="password" type="password" required minLength={12} maxLength={72} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        </div>
        <button className="auth-btn" type="submit" disabled={busy}>
          {busy && <span className="ps-spinner" style={{ width: 16, height: 16, borderWidth: 2, marginInlineEnd: 8, verticalAlign: "middle" }} aria-hidden="true" />}
          {s.createAccount}
        </button>
        <GoogleSignInButton next={next} />
        <p className="auth-foot">{s.alreadyHaveAccount} <Link href="/login">{s.signInLink}</Link></p>
      </form>
    </div>
  );
}
