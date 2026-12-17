"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

// Interactive top nav for the public marketing pages: nav links, a light/dark
// theme toggle, a language (EN/AR) switch, the Start-free CTA, and a working
// hamburger menu on mobile (the old server-rendered nav just hid its links
// below 640px with no way to reach them). Theme + locale are persisted under
// the same keys the app + pre-paint bootstrap use (aiworkspace:theme /
// aiworkspace:locale) so the choice carries into the app.

type Loc = "en" | "ar";

// Six entries, feature-first: the overview, the flagship feature page, then
// the catalog / commercial pages, then who we are. Deep Research is IN,
// Company is OUT, so the bar stays at six.
//
// Why it is a swap and not an addition. This was measured in a real viewport
// (production build, both locales), not read off the CSS.
//
// The phone is NOT the constraint. Below 1025px the whole inline row is
// already replaced by the hamburger drawer
// (`.mkt-nav-links--desktop { display: none !important }` in the
// max-width:1024px block of marketing.css) and the drawer is a vertical
// column, so at 375px the bar carries only brand + theme + language + burger
// no matter how many entries this table has. Verified at 375px in both
// locales: 0 inline links, all 6 in the drawer, drawer scrollHeight ==
// clientHeight, no horizontal page overflow.
//
// The constraint is the NARROWEST viewport that renders the inline row,
// 1025px, where the row is already near zero slack (the .mkt-nav-spacer
// collapses and the links start shrinking). From 1152px up .mkt-nav-inner is
// capped at --content-wide, so the slack stops changing. Measured at 1025px:
//
//   6 entries today                     1 line per link, spacer ~20px (fits)
//   7 entries (Company kept + this one) every EN and AR label wraps to two
//                                       lines and the bar grows 47 -> 74px
//   7 with the EN label cut to "Research"  still wrapped, so label length is
//                                       not the problem, the 7th entry is
//   this one in, Company out            1 line per link, spacer 18px EN /
//                                       11px AR (fits, no page overflow)
//
// Company was the one to drop: it is a link HUB ("Company Hub: Product,
// Pricing & Policies") whose every destination is already in this nav or the
// footer, and /company + /ar/company are still linked from the footer of every
// marketing page in both trees. About keeps the who-we-are slot.
const NAV: Record<Loc, { href: string; label: string }[]> = {
  en: [
    { href: "/product", label: "Product" },
    { href: "/deep-research", label: "Deep Research" },
    { href: "/models", label: "Models" },
    { href: "/use-cases", label: "Use cases" },
    { href: "/pricing", label: "Pricing" },
    { href: "/about", label: "About" },
  ],
  // The Arabic marketing surface mirrors the English nav one-for-one: every EN
  // entry here has an /ar RTL counterpart route (product, deep-research,
  // models, use-cases, pricing, about). Order matches the EN nav.
  // "بحث معمّق" is the term the rest of the product already uses for Deep
  // Research (app/page.tsx composer, ar/product, ar/pricing, the models
  // catalog). The bare form, not the definite "البحث المعمّق" the Arabic
  // footer uses: measured at 1025px, the definite form is 105px wide against
  // 92px for this one and those 13px are exactly what tips the AR row over
  // (every label wraps to two lines and the bar grows 40 -> 58px). The bare
  // form keeps the whole row on one line with the same height it has today.
  ar: [
    { href: "/ar/product", label: "المنتج" },
    { href: "/ar/deep-research", label: "بحث معمّق" },
    { href: "/ar/models", label: "النماذج" },
    { href: "/ar/use-cases", label: "حالات الاستخدام" },
    { href: "/ar/pricing", label: "الأسعار" },
    { href: "/ar/about", label: "من نحن" },
  ],
};

// Sign-in link (real public route /login), shown next to the Start-free CTA.
const LOGIN: Record<Loc, string> = { en: "Log in", ar: "تسجيل الدخول" };

const SunIcon = (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="4" /><path d="M12 2v2" /><path d="M12 20v2" /><path d="m4.93 4.93 1.41 1.41" /><path d="m17.66 17.66 1.41 1.41" /><path d="M2 12h2" /><path d="M20 12h2" /><path d="m6.34 17.66-1.41 1.41" /><path d="m19.07 4.93-1.41 1.41" />
  </svg>
);
const MoonIcon = (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
  </svg>
);
const MenuIcon = (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
    <path d="M3 6h18" /><path d="M3 12h18" /><path d="M3 18h18" />
  </svg>
);
const CloseIcon = (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
    <path d="M18 6 6 18" /><path d="m6 6 12 12" />
  </svg>
);

export function MarketingNav({ locale }: { locale: Loc }) {
  const pathname = usePathname() || "/";
  const links = NAV[locale];
  const home = locale === "ar" ? "/ar/models" : "/";
  const startFree = locale === "ar" ? "ابدأ مجانًا" : "Start free";
  const login = LOGIN[locale];

  const [open, setOpen] = useState(false);
  // `closing` keeps the drawer portal mounted while its out-animation plays; the
  // portal unmounts on whichever comes first, the drawer's onAnimationEnd or the
  // fallback timer armed in requestClose(), so the exit is graceful rather than a
  // hard unmount but can never get stuck half-closed.
  const [closing, setClosing] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  // Initialise from the theme the pre-paint bootstrap already stamped on <html>
  // so the toggle's first client render matches the actual theme (no icon/label
  // flash for light-mode visitors). Falls back to "dark" during SSR.
  const [theme, setTheme] = useState<"dark" | "light">(() =>
    typeof document !== "undefined" && document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark",
  );
  const burgerRef = useRef<HTMLButtonElement>(null);
  const drawerCloseRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  // Pending "tear the drawer down" timer (see requestClose). A ref, not state, so
  // the re-entrancy guard is synchronous (a double-tap on the X can't schedule two
  // teardowns) and so the long-lived Escape handler below can never read a stale
  // `closing` from the render it was created in.
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setMounted(true);
    // Drop a pending teardown if the nav unmounts mid-close.
    return () => { if (closeTimerRef.current !== null) clearTimeout(closeTimerRef.current); };
  }, []);

  // Toggle data-scrolled on the header once the page has moved past ~8px so the
  // CSS can lift the nav (stronger background/border/shadow) off the hero.
  // passive listener + rAF-free simple threshold keeps this cheap on scroll.
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Re-sync once after mount in case the bootstrap resolved the theme after the
  // lazy initializer ran (e.g. system-preference read); keeps state authoritative.
  useEffect(() => {
    setTheme(document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark");
  }, []);

  // Close the mobile menu on route change. Skip the exit animation here — the
  // page content is already swapping, so play it out instantly.
  useEffect(() => {
    // Drop any pending teardown too: the drawer is going away right now, so a
    // late callback could only close a drawer the user has since re-opened.
    if (closeTimerRef.current !== null) { clearTimeout(closeTimerRef.current); closeTimerRef.current = null; }
    setOpen(false);
    setClosing(false);
  }, [pathname]);

  // Begin a graceful close: flip `closing` so the drawer swaps onto its own
  // mkt-drawer-out keyframes (marketing.css), then tear the portal down on
  // whichever arrives first — the drawer's animationend or this timer.
  // The timer is load-bearing, not belt-and-braces: the close path used to set
  // `animation-direction: reverse` inline on the SAME, already-finished
  // mkt-drawer-in animation. Changing anything but animation-name does not
  // restart a finished fill-mode:none animation, so no second animationend ever
  // arrived and finishClose() — which only ran from onAnimationEnd — never fired:
  // every menu on every ≤1024px viewport was impossible to close and left the
  // page scroll-locked. Two independent teardown paths now guarantee it.
  function requestClose() {
    if (closeTimerRef.current !== null) return; // already closing (e.g. X double-tap)
    setClosing(true);
    closeTimerRef.current = window.setTimeout(finishClose, 200); // == the .2s mkt-drawer-out
  }
  // Actually unmount the portal. Deliberately reads no state — only the stable
  // setters and the timer ref — so it is safe to call from a stale closure, from
  // animationend, from the timer, or twice.
  function finishClose() {
    if (closeTimerRef.current !== null) { clearTimeout(closeTimerRef.current); closeTimerRef.current = null; }
    setOpen(false);
    setClosing(false);
  }

  // Lock body scroll + close on Escape while the drawer is open. Move focus
  // into the dialog on open and restore it to the burger on close so the
  // role="dialog" focus contract holds (focus doesn't stay behind the backdrop).
  useEffect(() => {
    if (!open) return;
    // Lock the SCROLLING ELEMENT, not body. Two earlier approaches both failed:
    //  • `body { overflow: hidden }` is not a lock here at all — dashboard.css
    //    pins `html, body { height: 100% }`, so hiding body's overflow turns body
    //    into a viewport-tall scroll box: measured, scrollHeight collapsed
    //    3927→760 and the offset was clamped to 0, so opening the menu below the
    //    fold teleported the page to the top.
    //  • `body { position: fixed; top: -y }` did hold the offset, but taking body
    //    out of flow kills `.mkt-nav`'s `position: sticky` (marketing.css) — the
    //    header vanished for the whole time the drawer was open, and it needed a
    //    scroll restore on close that also fought Next's own route-change scroll.
    // html is the scroller (it carries height:100%), and its scrollTop survives
    // `overflow: hidden`, so this needs no offset pinning and no restore — which
    // also means nothing here can drag a freshly-navigated route back up.
    const rootStyle = document.documentElement.style;
    const prevRootOverflow = rootStyle.overflow;
    rootStyle.overflow = "hidden";
    drawerCloseRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { requestClose(); return; }
      // Focus trap: keep Tab / Shift+Tab cycling inside the dialog so keyboard
      // users can't walk into the page content hidden behind the backdrop
      // (satisfies the role="dialog" aria-modal focus contract, WCAG 2.4.3).
      if (e.key !== "Tab") return;
      const root = drawerRef.current;
      if (!root) return;
      const focusable = Array.from(
        root.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey) {
        if (active === first || !root.contains(active)) { e.preventDefault(); last.focus(); }
      } else if (active === last || !root.contains(active)) {
        e.preventDefault(); first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      rootStyle.overflow = prevRootOverflow;
      window.removeEventListener("keydown", onKey);
      // preventScroll: this cleanup also runs on route change (the pathname effect
      // clears `open`), where letting focus() scroll the burger into view would
      // yank the freshly-navigated page away from its own scroll position.
      burgerRef.current?.focus({ preventScroll: true });
    };
  }, [open]);

  function toggleTheme() {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    try { localStorage.setItem("aiworkspace:theme", next); } catch { /* storage off */ }
  }

  // Switch language: go to the other language's equivalent page (the pages that
  // exist in both), else the other language's entry, and remember the choice.
  const other: Loc = locale === "ar" ? "en" : "ar";
  // Resolve the language switch target. `isAlt` marks whether the target is a
  // TRUE same-page translation (the sections that exist in both languages);
  // when false we're falling back to /ar/models with no real counterpart, so
  // the caller must omit hrefLang to keep the advertised alternate honest.
  function langTarget(): { href: string; isAlt: boolean } {
    // Map EN<->AR for the sections that exist in both, preserving the detail
    // slug so the switch links the true hreflang counterpart that
    // alternates.languages advertises (/models/claude-opus-5 <->
    // /ar/models/claude-opus-5) rather than dumping the user on the section
    // index.
    const prefix = locale === "en" ? "/ar" : "";
    // Every one of these sections exists in both languages, so each is a true
    // hreflang counterpart. Pricing joined the list once /ar/pricing shipped:
    // it used to be special-cased to return /pricing for BOTH locales, since
    // that single route was the only one there was — left as it was, the toggle
    // on an Arabic page would have kept the reader on the English pricing page.
    // The catalog sections (use-cases/models) preserve their detail slug; the
    // flat pages (product/pricing/about/company/deep-research) have no
    // sub-routes, so the slug capture is simply unused for them.
    // deep-research is listed BEFORE the shorter segments so the longest
    // literal wins the scan; both /deep-research and /ar/deep-research exist,
    // so it is a true hreflang counterpart and keeps isAlt: true.
    for (const seg of ["deep-research", "use-cases", "models", "product", "pricing", "about", "company"]) {
      const m = pathname.match(new RegExp(`(?:^|/)${seg}(?:/([^/?#]+))?`));
      if (m) return { href: m[1] ? `${prefix}/${seg}/${m[1]}` : `${prefix}/${seg}`, isAlt: true };
    }
    return { href: `${prefix}/models`, isAlt: false };
  }
  const lang = langTarget();
  function rememberLang() {
    try { localStorage.setItem("aiworkspace:locale", other); } catch { /* storage off */ }
  }
  const langLabel = other === "ar" ? "العربية" : "English";
  const themeLabel = theme === "light" ? (locale === "ar" ? "الوضع الداكن" : "Dark mode") : (locale === "ar" ? "الوضع الفاتح" : "Light mode");
  // Stable accessible name that describes the control's PURPOSE, so it doesn't
  // contradict aria-pressed (which carries on/off state). `themeLabel` — the
  // destination action — stays as the visual tooltip only.
  const themeControlLabel = locale === "ar" ? "المظهر" : "Theme";

  return (
    <header className="mkt-nav" data-scrolled={scrolled ? "" : undefined}>
      <nav className="mkt-nav-inner" aria-label={locale === "ar" ? "رئيسي" : "Primary"}>
        <Link href={home} className="mkt-brand">
          {/* No inline SVG brand mark exists in app/icons.tsx (its `discLogo`
              is itself this same raster asset), so keep the PNG but serve it via
              next/image: the optimizer emits a ~1-2KB avif/webp at this size
              instead of the raw 1024x1024 ~134KB source. `priority` because the
              mark is above the fold and an LCP candidate. */}
          <Image src="/aiworkspace-icon.png" alt="" width={26} height={26} priority style={{ width: 26, height: 26, flexShrink: 0 }} />
          Poly AI Assistant
        </Link>

        <div className="mkt-nav-links mkt-nav-links--desktop">
          {links.map((l) => (
            <Link key={l.href} href={l.href} aria-current={pathname === l.href || pathname.startsWith(l.href + "/") ? "page" : undefined}>{l.label}</Link>
          ))}
        </div>

        <span className="mkt-nav-spacer" />

        <div className="mkt-nav-cta">
          <button type="button" className="mkt-icon-btn" onClick={toggleTheme} aria-label={themeControlLabel} title={themeLabel} aria-pressed={theme === "light"}>
            {theme === "light" ? MoonIcon : SunIcon}
          </button>
          {/* Real anchor (not a JS-only button): full navigation re-applies the
              pre-paint <html lang/dir> bootstrap, and the href makes the EN<->AR
              counterpart crawlable in the raw HTML, independent of client JS. */}
          <a href={lang.href} className="mkt-lang-btn" onClick={rememberLang} aria-label={langLabel} title={langLabel} hrefLang={lang.isAlt ? other : undefined}>
            {langLabel}
          </a>
          {/* 'Log in' is demoted to a plain text link (no bordered .mkt-lang-btn
              chrome) so 'Start free' reads as the single primary CTA. */}
          <Link href="/login" className="mkt-nav-login mkt-nav-links--desktop">{login}</Link>
          <Link href="/signup" className="mkt-btn mkt-btn-primary mkt-btn-sm mkt-nav-links--desktop">{startFree}</Link>
          <button
            ref={burgerRef}
            type="button"
            className="mkt-icon-btn mkt-nav-burger"
            aria-label={locale === "ar" ? (open ? "إغلاق القائمة" : "فتح القائمة") : (open ? "Close menu" : "Open menu")}
            // aria-expanded tracks `open` alone, so it stays true until the dialog
            // is actually gone; it used to be `open && !closing`, which announced
            // "collapsed" the instant a close was requested — while the drawer was
            // still on screen.
            aria-expanded={open}
            aria-controls="mkt-mobile-drawer"
            onClick={() => (open ? requestClose() : setOpen(true))}
          >
            {open ? CloseIcon : MenuIcon}
          </button>
        </div>
      </nav>

      {mounted && open && createPortal(
        <>
          {/* `data-closing` swaps both layers onto their own out-keyframes
              (mkt-fade-out / mkt-drawer-out in marketing.css). A DIFFERENT
              animation-name is what makes the exit actually run: the previous
              approach reversed the finished entrance animation inline, which never
              restarts it — no animationend came back and the drawer could not be
              closed at all (see requestClose). The 200ms timer there is the second,
              event-independent teardown path. */}
          <div
            className="mkt-drawer-backdrop"
            data-closing={closing ? "" : undefined}
            onClick={requestClose}
            aria-hidden="true"
          />
          <aside
            ref={drawerRef}
            id="mkt-mobile-drawer"
            className="mkt-drawer"
            data-closing={closing ? "" : undefined}
            // Only the drawer's OWN out-animation ends the close (animationend
            // bubbles, so a future animated child must not tear the portal down).
            onAnimationEnd={(e) => { if (closing && e.target === e.currentTarget) finishClose(); }}
            dir={locale === "ar" ? "rtl" : "ltr"}
            role="dialog"
            aria-modal="true"
            aria-label={locale === "ar" ? "القائمة" : "Menu"}
          >
            <div className="mkt-drawer-head">
              <Link href={home} className="mkt-brand" onClick={requestClose}>
                <Image src="/aiworkspace-icon.png" alt="" width={24} height={24} style={{ width: 24, height: 24, flexShrink: 0 }} />
                Poly AI Assistant
              </Link>
              <button ref={drawerCloseRef} type="button" className="mkt-icon-btn" onClick={requestClose} aria-label={locale === "ar" ? "إغلاق" : "Close"}>
                {CloseIcon}
              </button>
            </div>
            <nav className="mkt-drawer-links" aria-label={locale === "ar" ? "روابط" : "Links"}>
              {links.map((l) => (
                <Link key={l.href} href={l.href} className="mkt-drawer-link" aria-current={pathname === l.href || pathname.startsWith(l.href + "/") ? "page" : undefined} onClick={requestClose}>{l.label}</Link>
              ))}
            </nav>
            <div className="mkt-drawer-foot">
              <button type="button" className="mkt-drawer-link mkt-drawer-theme" onClick={toggleTheme} aria-pressed={theme === "light"}>
                <span>{theme === "light" ? MoonIcon : SunIcon}</span>
                {themeLabel}
              </button>
              <Link href="/login" className="mkt-drawer-link" onClick={requestClose}>{login}</Link>
              <Link href="/signup" className="mkt-btn mkt-btn-primary" onClick={requestClose}>{startFree}</Link>
            </div>
          </aside>
        </>,
        document.body,
      )}
    </header>
  );
}
