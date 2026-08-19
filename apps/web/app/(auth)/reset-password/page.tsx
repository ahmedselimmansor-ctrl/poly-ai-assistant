"use client";

import Link from "next/link";
import { toast } from "sonner";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { auth } from "../../lib/api";
import { authErrorMessage } from "../../lib/auth-context";
import { useUI } from "../../lib/ui-context";
import "../auth.css";

// Minimum password length enforced by the backend (matches signup and
// backend/internal/auth validation). Reset previously used 8, which
// contradicted the real policy — a reset that passes here would be rejected
// server-side, so keep this in lockstep with signup.
const PASSWORD_MIN_LENGTH = 12;

// Consumes a reset link: /reset-password?email=…&token=… — both
// parameters arrive from the email we minted in SendPasswordResetEmail.
// On success every existing session for that user is invalidated by
// the backend (CompletePasswordReset), so the user lands on /login and
// must re-authenticate.
export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<div className="auth-shell" />}>
      <ResetInner />
    </Suspense>
  );
}

function ResetInner() {
  const router = useRouter();
  const params = useSearchParams();
  const { locale } = useUI();
  const ar = locale === "ar";
  const dir = ar ? "rtl" : "ltr";
  const email = params?.get("email") || "";
  const token = params?.get("token") || "";

  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pw !== pw2) { toast.error(ar ? "كلمتا المرور غير متطابقتين." : "Passwords don't match."); return; }
    if (pw.length < PASSWORD_MIN_LENGTH) { toast.error(ar ? "يجب أن تتكون كلمة المرور من 12 حرفًا على الأقل." : "Password must be at least 12 characters."); return; }
    setBusy(true);
    try {
      await auth.resetPassword(email, token, pw);
      // This success toast has to survive the navigation on the next line, and
      // it does: sonner's <Toaster> is mounted in AppShell, which layout.tsx
      // wraps around every route (layout.tsx:441), so a client-side push does
      // not unmount it. The toast is also the ONLY confirmation the user gets
      // — /login renders nothing for the ?reset=ok it is handed (see concerns)
      // — and it is load-bearing here because the backend invalidates every
      // session on reset, so "now sign in again" is not obvious from a bare
      // login form.
      toast.success(ar ? "تم تحديث كلمة المرور. يرجى تسجيل الدخول." : "Password updated. Please sign in.");
      router.push("/login?reset=ok");
    } catch (e: unknown) {
      // Was `e?.error || <localized>`, which preferred the backend's
      // English-only "invalid or expired reset token" and so showed English to
      // an Arabic user on the most common failure. authErrorMessage still
      // surfaces the password-strength rule (the reset endpoint can return
      // ErrWeakPassword, reset_handler.go:98) and separates a network/5xx
      // failure from a genuinely dead link.
      toast.error(authErrorMessage(e, ar, "reset"));
    } finally {
      setBusy(false);
    }
  }

  if (!email || !token) {
    return (
      <div className="auth-shell" dir={dir}>
        <div className="auth-card">
          <h1>{ar ? "رابط غير صالح" : "Bad link"}</h1>
          <p className="lead">{ar ? "ينقص هذا الرابط المعاملات المطلوبة. اطلب رابطًا جديدًا من صفحة تسجيل الدخول." : "This reset link is missing required parameters. Request a new one from the sign-in page."}</p>
          <p className="auth-foot"><Link href="/forgot-password">{ar ? "طلب رابط جديد" : "Request a new link"}</Link></p>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-shell" dir={dir}>
      <form className="auth-card" onSubmit={submit}>
        <h1>{ar ? "اختر كلمة مرور جديدة" : "Choose a new password"}</h1>
        <p className="lead">{ar ? <>إعادة التعيين لحساب <strong>{email}</strong>.</> : <>Resetting for <strong>{email}</strong>.</>}</p>
        <div className="auth-field">
          <label htmlFor="pw">{ar ? "كلمة المرور الجديدة" : "New password"}</label>
          <input id="pw" type="password" required minLength={PASSWORD_MIN_LENGTH} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" />
        </div>
        <div className="auth-field">
          <label htmlFor="pw2">{ar ? "تأكيد كلمة المرور الجديدة" : "Confirm new password"}</label>
          <input id="pw2" type="password" required minLength={PASSWORD_MIN_LENGTH} value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" />
        </div>
        <button className="auth-btn" type="submit" disabled={busy}>
          {busy && <span className="ps-spinner" style={{ width: 16, height: 16, borderWidth: 2, marginInlineEnd: 8, verticalAlign: "middle" }} aria-hidden="true" />}
          {ar ? "تعيين كلمة المرور الجديدة" : "Set new password"}
        </button>
      </form>
    </div>
  );
}
