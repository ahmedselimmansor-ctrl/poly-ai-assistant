"use client";

import React, { Suspense, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { Toaster, toast } from "sonner";
import { UIProvider, useUI } from "../lib/ui-context";
import { CanvasProvider } from "../lib/canvas-context";
import { Sidebar } from "./Sidebar";
import { I } from "../icons";
import { ErrorBoundary } from "./ErrorBoundary";

// The canvas drawer is inert (renders null) until the user opens an artifact,
// and it statically pulls in react-markdown + remark-gfm. Defer it so that heavy
// markdown stack is loaded only when the canvas is first used instead of being
// parsed/shipped in the always-loaded shell bundle on every chrome'd route.
// ssr:false is safe — the drawer renders nothing on the server (returns null
// with no open artifact) and is purely client-interactive (iframe/window/document).
const CanvasDrawer = dynamic(() => import("./CanvasDrawer").then((m) => m.CanvasDrawer), {
  ssr: false,
});

// AppShell — single shared chrome wrapper for every "logged-in" page. Owns
// the .shell grid (sidebar | main), mounts the persistent Sidebar, and
// scopes the page content under <main className="main"> so per-page
// shells (.projects-shell, .mcps-shell, etc) scroll inside the main column
// instead of pushing the sidebar off-screen.
//
// Mounted by app/layout.tsx for every route. The auth pages (login / signup
// / password reset / email verify) render chrome-free — no sidebar, no canvas
// drawer — because the visitor hasn't authenticated yet; showing the app
// navigation there would be misleading and would leak feature names. The
// route-gate in middleware.ts guarantees only signed-in users ever reach the
// chrome'd branch.
const AUTH_ROUTE = /^\/(login|signup|forgot-password|reset-password|verify-email)(\/|$)/;
// Public, chrome-free surfaces (P4): the shared answer pages (/s/<id>) and the
// shared artifact pages (/a/<shareId>). Like auth routes they render WITHOUT
// the sidebar — the visitor may not be signed in, and showing app navigation
// would mislead + leak feature names.
//
// /a MUST be here, not just in middleware.ts's PUBLIC list. Both share pages
// author themselves as full-bleed standalone surfaces with their own header and
// footer; falling through to the chrome'd branch below would nest them inside
// main.app-main (a fixed-height flex scroller) under the global grain overlay,
// AND would mount CanvasProvider on a public page — making useCanvas().enabled
// true, which is the exact flag this codebase uses everywhere else to mean
// "trusted, signed-in app context" (see the bare-branch comment below and
// InlineArtifact's Expand gate). On the bare branch a visitor reading someone
// else's link is offered no Expand → no drawer → no Save/Share of content that
// isn't theirs.
const PUBLIC_ROUTE = /^\/(s|a)(\/|$)/;
// Public marketing pages (/product, /pricing, /about) — crawlable, content-rich
// landing surfaces that render their OWN nav + footer (see app/(marketing)/
// layout.tsx), so the app sidebar is skipped here too.
//
// This list MUST stay in step with middleware.ts's PUBLIC list. Two entries
// that were out of step:
//  • `account-deletion` was public in middleware.ts but missing here, so the EN
//    /account-deletion page (the one a Google Play reviewer has to reach with
//    no account) fell through to the chrome'd branch: its (marketing) nav +
//    footer nested inside main.app-main under the global grain overlay, with
//    CanvasProvider mounted on a public page (useCanvas().enabled true, the
//    flag this codebase uses everywhere to mean "trusted, signed-in context").
//    The app sidebar never appeared there (showSidebar is only /, /projects,
//    /settings, /customize), which is why it went unnoticed. Fixed.
//  • `deep-research` is the new Deep Research marketing page; /ar/deep-research
//    is already covered by the `ar` branch.
// Every branch keeps its `(\/|$)` tail so it matches a WHOLE path segment.
const MARKETING_ROUTE = /^\/(product|pricing|models|ar|about|account-deletion|use-cases|terms|privacy|refund|company|deep-research|download)(\/|$)/;

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <UIProvider>
      <Shell>{children}</Shell>
      <ToasterMount />
    </UIProvider>
  );
}

// Project-wide toast host (sonner). Mounted once inside the providers so it
// follows the app's theme + reading direction; every notification across the
// app routes through `toast.*` (see lib/toast.ts).
// WOW-25 — richColors dropped: sonner's built-in palette fought the app's own
// glass+gradient skin (see [data-sonner-toast] in dashboard.css), which now
// supplies the brand-consistent per-type treatment instead.
function ToasterMount() {
  const { effectiveTheme, locale } = useUI();
  return (
    <Toaster
      position="top-center"
      closeButton
      dir={locale === "ar" ? "rtl" : "ltr"}
      theme={effectiveTheme === "dark" ? "dark" : "light"}
      // Clear the notch/status bar on mobile: add the top safe-area inset to
      // sonner's default top offset so top-center toasts aren't hidden behind
      // the notch. mobileOffset applies at sonner's mobile breakpoint.
      mobileOffset={{ top: "calc(env(safe-area-inset-top) + 16px)" }}
      toastOptions={{ style: { fontFamily: "var(--sans)" } }}
    />
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "";
  if (AUTH_ROUTE.test(pathname) || PUBLIC_ROUTE.test(pathname) || MARKETING_ROUTE.test(pathname)) {
    // Bare: auth pages center their card; /s renders its own
    // full-bleed layout; marketing pages render their own nav + footer. No
    // app sidebar/canvas chrome on any of them. CanvasProvider is mounted ONLY
    // in the chrome'd branch below (next to the drawer it controls), so on these
    // routes useCanvas() returns the no-op {enabled:false} — components that
    // open the canvas (the report Document card, "Open in Canvas") correctly
    // fall back to their inline rendering instead of opening a drawer that was
    // never mounted here.
    return <ErrorBoundary resetKey={pathname}>{children}</ErrorBoundary>;
  }
  return (
    <CanvasProvider>
      <Frame>{children}</Frame>
      <CanvasDrawer />
    </CanvasProvider>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  const { collapsed, locale, s } = useUI();
  // Surface connection loss/restore globally — without this, sends and
  // generations just fail with generic errors while the user has no idea
  // their network dropped.
  useEffect(() => {
    const off = () => toast.error(locale === "ar" ? "انقطع الاتصال بالإنترنت" : "You're offline. Check your connection");
    const on = () => toast.success(locale === "ar" ? "عاد الاتصال بالإنترنت" : "Back online");
    window.addEventListener("offline", off);
    window.addEventListener("online", on);
    return () => { window.removeEventListener("offline", off); window.removeEventListener("online", on); };
  }, [locale]);
  // Mobile drawer state — distinct from desktop "collapsed". On a phone the
  // sidebar is off-canvas by default and the hamburger toggles a slide-in
  // overlay; the desktop collapsed toggle stays the 280px↔68px width swap.
  const [mobileOpen, setMobileOpen] = useState(false);
  // Pass pathname as the boundary reset key so a successful navigation
  // away from a crashed route clears the fallback automatically.
  const pathname = usePathname() || "";
  // Close the mobile drawer whenever the route changes, otherwise tapping a
  // sidebar link leaves the overlay sitting on top of the new page.
  useEffect(() => { setMobileOpen(false); }, [pathname]);
  // The chat sidebar shows only on the chat-family routes. Image /
  // Presentation render their OWN section sidebar inside the main column
  // (see features/[slug]/page.tsx), so the chat sidebar is suppressed there.
  // A specific project (/projects/<id>) likewise renders its own project
  // sub-sidebar, so the main chat sidebar is suppressed — only the /projects
  // LIST keeps it.
  const showSidebar =
    pathname === "/" ||
    pathname === "/projects" ||
    pathname === "/settings" ||
    pathname.startsWith("/customize");
  // Esc closes the mobile drawer.
  useEffect(() => {
    if (!mobileOpen) return;
    function onKey(e: KeyboardEvent) { if (e.key === "Escape") setMobileOpen(false); }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [mobileOpen]);
  // Lock body scroll while the mobile drawer is open so the page behind the
  // overlay doesn't scroll under the finger (mirrors CanvasDrawer/FeatureChat).
  // Restored on close/unmount.
  useEffect(() => {
    if (!mobileOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [mobileOpen]);

  return (
    // The top navbar was removed — all navigation now lives in the sidebar.
    // The shell is a single body row: the (optional) sidebar + the main column.
    // Sidebar width is FIXED (no drag-resize) — .shell-body's grid falls back to
    // the var(--sidebar-w, 288px) default in dashboard.css.
    <div
      className="shell"
      data-collapsed={collapsed}
      data-mobile-open={mobileOpen}
      data-no-sidebar={!showSidebar}
    >
      {/* Mobile-only floating toggle that opens the sidebar drawer (replaces the
          old top-navbar hamburger). Only on routes that actually have a sidebar;
          hidden on desktop + while the drawer is open (see dashboard.css). */}
      {showSidebar && (
        <button
          type="button"
          className="app-mobile-nav-btn"
          aria-label={s.toggleNavigation}
          aria-expanded={mobileOpen}
          onClick={() => setMobileOpen((v) => !v)}
        >
          {I.sidebar}
        </button>
      )}
      <div className="shell-body">
        {/* Sidebar calls useSearchParams() (to read ?c=<chat> and keep the
            active-chat highlight in sync). Next 14 requires any
            useSearchParams() consumer to sit inside a <Suspense> boundary or
            the whole route bails out of static prerender — and because
            AppShell is mounted by the ROOT layout it wraps every page, so an
            unwrapped Sidebar fails `next build` for all routes at once.
            The fallback renders the empty sidebar column (the grid already
            reserves --sidebar-w) so there's no layout shift. */}
        {showSidebar && (
          <Suspense fallback={<aside className="sidebar" aria-hidden="true" />}>
            {/* No onResize → the drag handle inside Sidebar doesn't render (fixed width). */}
            <Sidebar onMobileClose={() => setMobileOpen(false)} />
          </Suspense>
        )}
        {/* Backdrop tappable area to close the mobile drawer. */}
        {showSidebar && (
          <div
            className="mobile-nav-backdrop"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
        )}
        <main className="main app-main">
          {/* WOW-5 — keyed by pathname so every route arrival replays the
              route-enter rise/fade instead of the previous tree just silently
              being replaced with zero motion. */}
          <div key={pathname} className="route-enter">
            <ErrorBoundary resetKey={pathname}>{children}</ErrorBoundary>
          </div>
        </main>
      </div>
      {/* WOW-4 — one app-global grain layer so every chrome'd surface gets the
          same subtle texture. */}
      <div className="app-grain" aria-hidden="true" />
    </div>
  );
}
