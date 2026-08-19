"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

// DES-5 — reduced-motion-gated scroll reveal for the marketing pages.
//
// On mount we tag the standard marketing building blocks with [data-reveal]
// and toggle [data-in-view] once each element enters the viewport. The CSS
// (marketing.css) owns the actual transition — this component only manages the
// attributes, so it stays purely presentational and adds no visible chrome.
//
// Mounted once in (marketing)/layout.tsx so every marketing page is covered
// automatically, with no per-page wiring. Renders nothing.
export function ScrollReveal() {
  // The (marketing) layout persists across client-side navigation between
  // marketing pages — only the page content swaps, the layout (and this
  // component) does not remount. An effect with no dependency only ever ran
  // once, against whichever page happened to be mounted first; every
  // subsequent client-side Link navigation swapped in a fresh page whose
  // [data-reveal] elements were never observed, so they sat at opacity:0
  // forever (the "hero is blank until I hard-reload" bug). Re-running on
  // pathname change re-tags + re-observes the newly-mounted page's elements.
  const pathname = usePathname();

  useEffect(() => {
    const SELECTOR =
      ".mkt-card, .mkt-row, .mkt-stat, .mkt-section > .mkt-section-head, .mkt-hero, .mkt-cta-band, .mkt-faq-item";

    // Observe BOTH the standard building blocks (SELECTOR) AND any element a
    // page hand-tagged with [data-reveal] in its own markup (e.g. the product
    // hero's inner .mkt-wrap, .mkt-logo-wall, .mkt-security-row). Without the
    // second clause those author-placed reveals were never observed, so the CSS
    // left them at opacity:0 forever — the hero rendered as a blank gap.
    // Only tag elements that haven't already been revealed (idempotent across
    // client navigations, and avoids clobbering anything pre-revealed).
    const els = Array.from(
      document.querySelectorAll<HTMLElement>(`${SELECTOR}, [data-reveal]`),
    ).filter((el) => !el.hasAttribute("data-in-view"));

    if (els.length === 0) return;

    const prefersReduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // Respect the global reduced-motion neutralizer: mark everything visible
    // immediately, no observer, no animation.
    if (prefersReduced) {
      for (const el of els) {
        el.setAttribute("data-reveal", "");
        el.setAttribute("data-in-view", "");
      }
      return;
    }

    // If IntersectionObserver is unavailable, reveal everything up front so
    // content is never left hidden.
    if (typeof IntersectionObserver === "undefined") {
      for (const el of els) {
        el.setAttribute("data-reveal", "");
        el.setAttribute("data-in-view", "");
      }
      return;
    }

    const observer = new IntersectionObserver(
      (entries, obs) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.setAttribute("data-in-view", "");
            obs.unobserve(entry.target); // reveal once
          }
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );

    for (const el of els) {
      el.setAttribute("data-reveal", "");
      observer.observe(el);
    }

    return () => observer.disconnect();
  }, [pathname]);

  return null;
}
