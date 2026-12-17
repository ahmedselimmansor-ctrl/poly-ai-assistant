# Poly AI Assistant Desktop (Windows)

A thin, hardened [Electron](https://www.electronjs.org/) shell around
**https://polyaiassistant.com**. It is *not* a fork of the web app — it loads the live
site, so every product change ships to desktop the moment it deploys. This
package only owns the native window, session, and OS integration.

Kept **out of the npm workspaces** (root `package.json`) on purpose: Electron and
electron-builder must never leak into the Next.js frontend's dependency tree or
Cloud Build. It has its own `node_modules` and `package-lock.json`.

## Develop

```bash
cd apps/desktop
npm install
npm start          # launches the app against https://polyaiassistant.com
```

## Build the installer

```bash
npm run dist       # → dist/Poly-AI-Assistant-Setup-<version>.exe  (NSIS, x64)
npm run dist:dir   # unpacked build (no installer) for quick inspection
```

The `.exe` is uploaded to a **private** GCS bucket (`aiworkspace-desktop` — the
org enforces Domain Restricted Sharing, so a public bucket isn't possible) and
streamed to visitors by the backend (`backend/internal/desktop/desktop.go`,
keyless Workload-Identity ADC, same pattern as generated media) behind the
brand-domain redirect `https://polyaiassistant.com/download/windows` →
`/api/backend/api/desktop/windows`. `apps/web/app/lib/desktop.ts` is the
source of truth for the advertised version, download URL, and update feed.

## Design notes

- **One persistent session** (`persist:aiworkspace`) shared by the main window and
  any OAuth/checkout child window, so the login cookie survives restarts and
  `Set-Cookie` always lands in the app — never the system browser. Auth/checkout
  popups explicitly clear `preload` (Electron inherits it from the opener
  otherwise) so the bridge never runs on a third-party origin.
- **User-Agent**: default Chrome UA with the `Electron` token stripped (Google
  blocks `disallowed_useragent` otherwise) and ` AiWorkspaceDesktop/<v>` appended
  so the server can detect the app.
- **Navigation is locked** to our host + the OAuth/checkout providers via
  URL-parsed host checks (never `startsWith`, exact match for Google/GitHub,
  suffix match only for checkout providers). Everything else opens in the
  user's real browser. An OAuth/checkout popup is allowed to follow an
  in-flow https redirect to a third host (bank 3-D Secure, redirect-based
  payment methods) so the pending session isn't stranded in the system browser.
- **Chrome-free window**: no native title-bar caption text, no File/Edit/View
  menu — `titleBarStyle: "hidden"` + `titleBarOverlay` for native min/max/close,
  with a matching draggable strip injected by the preload. There is
  deliberately **no blanket content inset** — a page-wide `padding-top` was
  tried and reverted, because several pages' ambient/decorative backgrounds
  (`.main::before`, `.home-aurora`, marketing hero gradients) are
  `position:absolute;inset:0` and don't extend into padding, so a blanket
  inset exposed the flat window `backgroundColor` as a seam. Instead the
  preload selectively offsets the small set of known full-width top bars
  (`.mkt-nav`, `.pst-topbar`, `.lib-tabs`, `.admin-topbar`, plus RTL-only
  offsets for every sidebar/rail header) via `margin-top`/`top: var(--pv-titlebar)`;
  any new full-width top bar added to the web app must be added to that
  selector list in preload.js or it will render under the native overlay
  controls. As a safety net for anything NOT in that list, every interactive
  element (`button`, `a`, `[role="button"]`, form controls, the toast
  container) is separately marked `-webkit-app-region: no-drag`, so it stays
  clickable even where it overlaps the draggable strip. In native OS
  fullscreen the offset bars reset to `margin-top:0`/`top:0` and the
  draggable strip is hidden, since the overlay controls and window frame no
  longer exist; Present mode (Presentation/Cinema Studio) also hides the
  strip via `body.pst-presenting`, independent of whether real OS fullscreen
  actually engaged (the content Fullscreen API can silently fail with no
  trusted gesture). The draggable strip itself starts **after the sidebar
  column** (`inset-inline-start: 248px`, matching dashboard.css's
  `--sidebar-w` default — not read from that variable, a second hardcoded
  literal kept in sync by convention) so the sidebar's own top controls
  (`.sb-collapse`, `.feat-subsb-top`, `.cin-side-home`, `.com-side-home`) stay
  clickable; it narrows to 68px when the sidebar is collapsed
  (`.shell[data-collapsed="true"]`) and goes full-width on pages with no
  sidebar at all (offline.html). Menu accelerators (reload, DevTools, zoom,
  fullscreen, Escape-from-fullscreen, close, About) are re-bound via
  `before-input-event` since removing the menu also removes its shortcuts;
  DevTools opens bottom-docked (not the default right) so its own controls
  never land under the native overlay buttons.
- **Window title**: the taskbar/Alt-Tab label is force-pinned to "Poly AI Assistant" —
  `page-title-updated` calls both `e.preventDefault()` and
  `win.setTitle("Poly AI Assistant")`, because `preventDefault()` alone was verified
  insufficient (the OS-level title still tracked the page's long `<title>`).
  Exempted for local `file://` documents (the offline/crash screen keeps its
  own descriptive title).
- **Theme-aware native chrome**: the preload watches `<html data-theme>`
  (reflecting the web app's light/dark/system Appearance setting) via a
  `MutationObserver` and reports it to main.js over a one-way `pv:theme`
  channel, which calls `win.setTitleBarOverlay(...)` with matching colors —
  so the native min/max/close buttons never end up a dark box stranded on a
  light-themed page, or vice versa.
- **Hardened `webPreferences`**: `contextIsolation`, `sandbox`,
  `nodeIntegration: false`, no `webview`. The preload exposes only a boolean
  marker (`window.aiworkspaceDesktop`) to the page — no Node or IPC surface is
  bridged to web content (the `ipcRenderer` listeners/sends live only in the
  isolated preload context).
- **Same-origin popups** (target=`_blank`/`window.open` to a polyaiassistant.com
  URL) get the exact same chrome as the main window — title pin, theme sync,
  fullscreen sync, and offline-screen recovery on a failed load or renderer
  crash — via shared `wireTitleReassert`/`wireFullscreenSync`/
  `wireLoadResilience` helpers in main.js, so the two paths can't silently
  drift out of parity again. Its `minWidth`/`minHeight` matches the main
  window (940×640) specifically so it can never cross the web app's own
  ~880–920px mobile/off-canvas breakpoints, which the drag strip's
  sidebar-width assumption isn't validated against.
- **Deep links**: registered as the `aiworkspace://` protocol handler. A link is
  mapped to the equivalent `https://polyaiassistant.com/<path>` and opened in the
  main window, on cold start (`process.argv`) and warm start
  (`second-instance` commandLine) alike.
- **Reliability**: a reveal watchdog closes the splash and shows the offline
  screen if the initial load never commits; `render-process-gone` /
  `unresponsive` / `child-process-gone` all have explicit recovery paths
  instead of leaving a dead or frozen window.
- **Auto-update**: packaged builds use **electron-updater** against the
  electron-builder `generic` feed (`publish` config → `https://polyaiassistant.com/
  download/latest.yml`). ~6s after launch, and every 4h, it checks for a newer
  release, downloads the installer in the background, and installs it on the
  next quit — with a click-to-restart-now notification when the download
  finishes. If electron-updater can't run (dev build, feed not yet hosted,
  unsigned package, offline) it degrades to a **legacy fallback**: a native
  notification that just links to the manual download page (`/api/desktop/
  latest.json`). See **Releasing & signing** below for what makes the
  background auto-update fully live.

## Assets

- `build/icon.ico` — multi-size Windows icon (16/32/48/64/128/256), generated
  from `apps/web/public/aiworkspace-icon.png`.
- `renderer/splash.html` — frameless launch splash (shown until the site
  loads); copy in English or Arabic (RTL) based on the OS locale.
- `renderer/offline.html` — shown if the site can't be reached; auto-retries
  on the `online` event AND polls polyaiassistant.com directly (covers
  connected-but-no-internet networks); copy in English or Arabic (RTL);
  returns to the page the user actually had open, not always the bare root.

## Versioning

`appId` is `com.aiworkspace.desktop` and is **immutable** across releases (Windows
uses it for install identity).

The release version has **three** sources of truth that must move together —
a partial bump causes either an infinite update-nag loop or a silently missed
update:

1. `version` in `apps/desktop/package.json` (what `app.getVersion()` reports).
2. `DESKTOP_VERSION` in `apps/web/app/lib/desktop.ts` (what `/api/desktop/latest.json` advertises).
3. The installer object name in `backend/internal/desktop/desktop.go`
   (`defaultObject` / `DESKTOP_WINDOWS_OBJECT`) and the actual uploaded object
   in the `aiworkspace-desktop` GCS bucket.

## Releasing & signing

Runtime: **Electron is tracked on a currently-supported major** (bumped 33 → 43)
so the bundled Chromium keeps getting security patches — Electron only backports
fixes to the latest three majors. Re-test the nav / permission / `titleBarOverlay`
paths after each major bump.

**Code signing (required for trust + secure auto-update).** electron-builder
signs automatically when signing credentials are present in the build
environment — no code change needed, just supply ONE of:

- **Authenticode cert**: set `CSC_LINK` (path to, or base64 of, the `.pfx`) and
  `CSC_KEY_PASSWORD` before `npm run dist`. Unsigned builds trigger SmartScreen
  "unknown publisher" and cannot be verified by the updater.
- **Azure Trusted Signing**: add an `win.azureSignOptions` block and the
  `AZURE_*` env vars (cloud HSM, no local `.pfx`).

Until a cert is configured the installer is UNSIGNED — the app still runs, but
users see a SmartScreen warning and background auto-update cannot verify the
downloaded package's publisher.

**Publishing the auto-update feed.** `npm run dist` (electron-builder) emits, in
`dist/`: `Poly-AI-Assistant-Setup-<version>.exe`, its `.blockmap`, and `latest.yml`.
For background auto-update to work, upload **all three** to the `publish` URL
`https://polyaiassistant.com/download/` (kept in sync with the GCS object in the
Versioning section). electron-updater fetches `latest.yml` there, compares
versions, and pulls the `.exe` via the `.blockmap` (delta download). Miss any
of the three and the app silently falls back to the notify-and-link path.
