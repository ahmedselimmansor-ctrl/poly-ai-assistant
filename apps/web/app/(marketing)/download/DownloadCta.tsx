"use client";

import { useEffect, useState } from "react";

// Platform-aware download CTA. SSR renders the Windows-default copy (the app is
// Windows-only today), then the effect refines the sub-note to the visitor's OS.
// The button target never changes — there's one artifact — so no hydration risk
// on the action itself.
export function DownloadCta({ version, sizeMb }: { version: string; sizeMb: number }) {
  const [os, setOs] = useState<"win" | "mac" | "linux" | "other">("win");

  useEffect(() => {
    const ua = navigator.userAgent || "";
    if (/Windows|Win64|WOW64/i.test(ua)) setOs("win");
    else if (/Macintosh|Mac OS X/i.test(ua)) setOs("mac");
    else if (/Linux|X11/i.test(ua)) setOs("linux");
    else setOs("other");
  }, []);

  const note =
    os === "win" ? "Detected Windows · ready to install"
    : os === "mac" ? "Built for Windows · macOS is on the way"
    : os === "linux" ? "Built for Windows · Linux is on the way"
    : "Built for Windows 10 / 11 · 64-bit";

  return (
    <>
      <div className="mkt-cta-row">
        <a
          href="/download/windows"
          className="mkt-btn mkt-btn-primary"
          data-analytics="download-windows"
          style={{ display: "inline-flex", alignItems: "center", gap: 10 }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M3 5.5 10.5 4.4v7.1H3V5.5zM11.4 4.27 21 3v8.5h-9.6V4.27zM3 12.5h7.5v7.1L3 18.5v-6zM11.4 12.5H21V21l-9.6-1.27V12.5z" />
          </svg>
          Download for Windows
        </a>
        <a href="https://polyaiassistant.com" className="mkt-btn mkt-btn-ghost">
          Open in browser
        </a>
      </div>
      <p className="mkt-trust">
        {note} · v{version} · ~{sizeMb} MB · Free · no extra account
      </p>
    </>
  );
}
