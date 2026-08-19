"use client";

import Link from "next/link";
import { useState } from "react";
import { auth } from "../../lib/api";
import { useUI } from "../../lib/ui-context";
import "../auth.css";

// Forgot-password trigger. The backend always returns 200 (success or
// not) so we never leak which emails are registered — the on-screen
// confirmation is identical regardless. The user-visible cue is "we
// sent a link IF this email is registered".
export default function ForgotPasswordPage() {
  const { locale } = useUI();
  const ar = locale === "ar";
  const dir = ar ? "rtl" : "ltr";
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await auth.forgotPassword(email);
      setSent(true);
    } catch {
      // Even network errors land on the success screen — the
      // alternative is letting an attacker probe failure modes to
      // distinguish registered vs unregistered emails. The audit log
      // captures the real failure.
      setSent(true);
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <div className="auth-shell" dir={dir}>
        <div className="auth-card">
          <h1>{ar ? "تحقّق من بريدك الإلكتروني" : "Check your email"}</h1>
          <p className="lead">
            {ar ? (
              <>
                إذا كان <strong>{email}</strong> حسابًا مسجّلًا، فقد أرسلنا إليه للتوّ
                رابطًا لإعادة تعيين كلمة المرور. الرابط صالح لمدة 60 دقيقة.
              </>
            ) : (
              <>
                If <strong>{email}</strong> is a registered account, we just sent it a
                password-reset link. The link is valid for 60 minutes.
              </>
            )}
          </p>
          <p className="auth-foot"><Link href="/login">{ar ? "العودة إلى تسجيل الدخول" : "Back to sign in"}</Link></p>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-shell" dir={dir}>
      <form className="auth-card" onSubmit={submit}>
        <h1>{ar ? "إعادة تعيين كلمة المرور" : "Reset your password"}</h1>
        <p className="lead">{ar ? "أدخل البريد الإلكتروني الذي سجّلت به وسنرسل إليك رابط إعادة التعيين." : "Enter the email you signed up with and we'll send you a reset link."}</p>
        <div className="auth-field">
          <label htmlFor="email">{ar ? "البريد الإلكتروني" : "Email"}</label>
          <input
            id="email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
          />
        </div>
        <button className="auth-btn" type="submit" disabled={busy}>
          {busy && <span className="ps-spinner" style={{ width: 16, height: 16, borderWidth: 2, marginInlineEnd: 8, verticalAlign: "middle" }} aria-hidden="true" />}
          {ar ? "إرسال رابط إعادة التعيين" : "Send reset link"}
        </button>
        <p className="auth-foot"><Link href="/login">{ar ? "العودة إلى تسجيل الدخول" : "Back to sign in"}</Link></p>
      </form>
    </div>
  );
}
