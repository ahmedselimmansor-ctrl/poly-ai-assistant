"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { auth } from "../../lib/api";
import { authErrorMessage } from "../../lib/auth-context";
import { useUI } from "../../lib/ui-context";
import "../auth.css";

// Consumes /verify-email?uid=…&token=… — both come from the link in
// the verification email. The verification call is anonymous (the
// token IS the credential), so this page works whether the user is
// logged in or not.
export default function VerifyEmailPage() {
  return (
    <Suspense fallback={<div className="auth-shell" />}>
      <VerifyInner />
    </Suspense>
  );
}

function VerifyInner() {
  const { locale } = useUI();
  const ar = locale === "ar";
  const dir = ar ? "rtl" : "ltr";
  const params = useSearchParams();
  const uid = params?.get("uid") || "";
  const token = params?.get("token") || "";
  const [state, setState] = useState<"loading" | "ok" | "err">("loading");
  // errKind selects the localized message at RENDER time. `ar` is deliberately
  // NOT in the effect deps — verifyEmail burns a single-use token, so re-running
  // it on a locale toggle would fail the second call and show "Couldn't verify"
  // to a just-verified user. Keeping the copy at render time is what lets the
  // effect stay single-shot while a locale switch still retranslates the text.
  const [errKind, setErrKind] = useState<"missing" | "failed">("failed");
  // The failure's SHAPE (status + raw message), not a display string. The
  // previous version stored `e.error` and rendered it directly, on the stated
  // belief that it was "an already-localized error string from the backend" —
  // it is not: that endpoint returns the English "invalid or expired
  // verification token" (backend/internal/auth/reset_handler.go:142), so an
  // Arabic user reading an Arabic page got one English sentence.
  const [errRes, setErrRes] = useState<{ status?: number; error?: string } | null>(null);

  useEffect(() => {
    if (!uid || !token) {
      setState("err");
      setErrKind("missing");
      return;
    }
    auth.verifyEmail(uid, token)
      .then(() => setState("ok"))
      .catch((e) => {
        const err = e as { status?: number; error?: string } | null;
        setState("err");
        setErrKind("failed");
        setErrRes({ status: err?.status, error: err?.error });
      });
  }, [uid, token]);

  // No toast on either branch, deliberately. This page's whole body IS the
  // notification — a full-page "Email verified" / "Couldn't verify" state that
  // persists, unlike a toast, and that the user navigated here from an email
  // specifically to read. A toast on top would be the same news twice.
  const errText =
    errKind === "missing"
      ? (ar ? "رابط التحقق هذا تنقصه معلومات مطلوبة." : "This verification link is missing required parameters.")
      : authErrorMessage(errRes, ar, "verify");

  return (
    <div className="auth-shell" dir={dir}>
      <div className="auth-card">
        {state === "loading" && (
          <>
            <h1>{ar ? "جارٍ التحقق…" : "Verifying…"}</h1>
            <p className="lead">{ar ? "انتظر لحظة." : "Hold on a second."}</p>
          </>
        )}
        {state === "ok" && (
          <>
            <h1>{ar ? "تم تأكيد البريد الإلكتروني" : "Email verified"}</h1>
            <p className="lead">{ar ? "تم تأكيد عنوان بريدك الإلكتروني الآن." : "Your email address is now confirmed."}</p>
            <p className="auth-foot"><Link href="/">{ar ? "المتابعة إلى Poly AI Assistant" : "Continue to Poly AI Assistant"}</Link></p>
          </>
        )}
        {state === "err" && (
          <>
            <h1>{ar ? "تعذّر التحقق" : "Couldn't verify"}</h1>
            <p className="lead">{errText}</p>
            <p className="auth-foot">{ar ? "سجّل الدخول واطلب رابط تحقق جديدًا من الإعدادات." : "Sign in and request a new verification link from Settings."}</p>
          </>
        )}
      </div>
    </div>
  );
}
