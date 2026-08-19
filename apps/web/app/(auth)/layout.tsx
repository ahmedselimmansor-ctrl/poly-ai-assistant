import type { Metadata } from "next";

// (auth) route group — bypass the AppShell so login / signup render
// chrome-free (no sidebar, full-width). Re-mounts AuthProvider implicitly
// via the parent root layout.

// Auth pages (login / signup / forgot-password) are gated flows that must
// never rank. The pages are Client Components and cannot export metadata,
// so noindex is applied here at the route-group layout level.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <div className="auth-wrapper">{children}</div>;
}
