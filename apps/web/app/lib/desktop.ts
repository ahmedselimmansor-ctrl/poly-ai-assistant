// Single source of truth for the Poly AI Assistant desktop (Windows) release.
//
// The installer is NOT publicly hosted on GCS — the org enforces Domain
// Restricted Sharing, so `allUsers` is forbidden and a public bucket is
// impossible. Instead the backend streams it from a private bucket, and the
// public download is a clean brand URL that redirects to that stream:
//
//   /download            → the landing page (this version + size)
//   /download/windows    → 302 to DESKTOP_STREAM_PATH (the backend stream)
//   /api/desktop/latest.json → the in-app update-check feed (main.js polls it)
//
// A new release bumps THREE places together (a partial bump causes either an
// infinite update-nag loop or a silently missed update):
//   1. DESKTOP_VERSION here.
//   2. "version" in apps/desktop/package.json (what app.getVersion() reports
//      inside the Electron app — compared against DESKTOP_VERSION below).
//   3. The uploaded object name in the aiworkspace-desktop GCS bucket, matching
//      defaultObject/DESKTOP_WINDOWS_OBJECT in backend/internal/desktop/desktop.go.
export const DESKTOP_VERSION = "1.0.0";

// Where /download/windows redirects to: the backend's public streaming route,
// reached same-origin through the /api/backend proxy. Env-overridable for
// staging; the prod default is inline so a plain build resolves.
export const DESKTOP_STREAM_PATH =
  process.env.DESKTOP_STREAM_PATH || "/api/backend/api/desktop/windows";

// Where /download/latest.yml redirects to: the backend's public feed route,
// reached same-origin through the /api/backend proxy. electron-updater's
// generic provider (publish url https://polyaiassistant.com/download/) fetches
// <base>/latest.yml on every update check; that path 302s here.
export const DESKTOP_FEED_PATH =
  process.env.DESKTOP_FEED_PATH || "/api/backend/api/desktop/latest.yml";

// The canonical public download entry point (what we advertise + put in the
// update feed and structured data). /download/windows 302s to the stream.
export const DESKTOP_DOWNLOAD_URL = "https://polyaiassistant.com/download/windows";

// Approx installer size, MB — shown on the download page.
export const DESKTOP_SIZE_MB = 78;

export const DESKTOP_MIN_OS = "Windows 10 / 11 · 64-bit";

export const DESKTOP_NOTES =
  "First release of the Poly AI Assistant desktop app for Windows — your full workspace in a native window, with a persistent sign-in.";
