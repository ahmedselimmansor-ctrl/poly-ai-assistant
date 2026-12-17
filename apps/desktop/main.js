// Poly AI Assistant Desktop — hardened Electron shell around https://polyaiassistant.com.
//
// Design notes (see apps/desktop/README.md for the full rationale):
//   * A single persistent session ("persist:aiworkspace") so the login cookie
//     survives restarts and is shared by the main window AND any OAuth/checkout
//     child window — so the Set-Cookie always lands in the app, never the
//     system browser.
//   * The User-Agent is the default Chrome UA with the "Electron" token
//     stripped (Google blocks "disallowed_useragent" otherwise) and a
//     " AiWorkspaceDesktop/<v>" token APPENDED so the server can detect the app.
//   * Navigation is locked to our own host + the OAuth/checkout providers via
//     URL-parsed host checks (never string.startsWith). Everything else opens
//     in the user's real browser.

"use strict";

const { app, BrowserWindow, Menu, session, shell, Notification, screen, ipcMain } = require("electron");
const path = require("path");
const fs = require("fs");
const windowStateKeeper = require("electron-window-state");
const { autoUpdater } = require("electron-updater");

const APP_URL = "https://polyaiassistant.com";
const BG = "#0b0a13"; // aurora-dark base (tokens.css --bg) — kills the white first-paint flash
const BG_LIGHT = "#fbfbfe"; // tokens.css --bg (light theme)
const SYMBOL_LIGHT = "#0e0c1a"; // tokens.css --ink (light theme)
const PRELOAD = path.join(__dirname, "preload.js");
const SPLASH = path.join(__dirname, "renderer", "splash.html");
const OFFLINE = path.join(__dirname, "renderer", "offline.html");
const UPDATE_FEED = "https://polyaiassistant.com/api/desktop/latest.json";
const DEEP_LINK_SCHEME = "aiworkspace";
// Height of the custom title-bar strip. MUST stay in sync with the same value
// in preload.js (--pv-titlebar), which offsets the known full-width top bars
// and paints the draggable region under the native overlay window controls.
const TITLEBAR_H = 40;
// Failsafe: if neither did-finish-load nor a real did-fail-load fires within
// this long (e.g. the initial navigation is silently cancelled with -3, or a
// captive portal never resolves), stop waiting and show the offline screen
// instead of leaving the always-on-top splash spinning forever.
const REVEAL_TIMEOUT_MS = 15000;
// Re-check for updates periodically, not just once ~6s after launch — a
// device that's offline at boot would otherwise never learn about an update
// for the rest of the session.
const UPDATE_RECHECK_MS = 4 * 60 * 60 * 1000; // 4h
// Auto-update trust gate. Now that the electron-builder `win` config pins
// `publisherName` and declares `azureSignOptions` (Azure Trusted Signing),
// electron-builder will REFUSE to produce a packaged artifact unless it is
// signed — the signing credentials (AZURE_* env vars) must be present at build
// time or the build fails outright. That makes the "silently ship an unsigned
// .exe" failure mode impossible: any packaged build that exists is signed, so
// enabling background download/install of it is now safe. Kept guarded so that
// dev builds (app.isPackaged === false) still use notify-and-link only.
const SIGNED_BUILD = true;
const DEFAULT_W = 1280, DEFAULT_H = 832;

// Hosts allowed to render INSIDE the app window.
const INTERNAL_HOSTS = ["polyaiassistant.com"];
// OAuth / checkout providers: allowed in-app (must share our session cookie),
// but never treated as "our" content. Split into EXACT vs SUFFIX matching so we
// don't over-allow: a bare "google.com"/"github.com" with suffix matching would
// whitelist user-content hosts (sites.google.com, script.google.com,
// gist.github.com) to render in the chromeless window — a phishing aid. Google
// and GitHub auth only ever live on their exact login hosts, so match those
// exactly; checkout providers legitimately bounce through their own subdomains
// (Stripe 3-DS, Polar hosted checkout), so those match by suffix.
const AUTH_HOSTS_EXACT = ["accounts.google.com", "github.com"];
const AUTH_HOSTS_SUFFIX = ["stripe.com", "polar.sh"];

let mainWindow = null;
let splashWindow = null;
let pvSession = null;
let revealTimer = null;
let unresponsiveTimer = null;
// Whether the main page has committed real content this load (dom-ready /
// did-stop-loading fired). Gates the reveal watchdog so a slow-but-live page
// isn't replaced with the offline screen just because full onload is late.
let committed = false;
let updateNotification = null; // module-level so V8 can't GC it before the user clicks
// A second-instance / cold-start deep link that arrived before any window
// existed (a narrow but real race right after launch). Applied the moment a
// window is created.
let pendingDeepLink = null;
// The web app's currently-reported theme ("light" | "dark"), kept in sync via
// the "pv:theme" IPC channel (preload.js watches <html data-theme>). Used to
// pick titleBarOverlay colors for both the initial window and live updates,
// and to re-apply after a display-metrics change. Defaults to dark (matching
// BG) until a renderer reports in, which happens within one frame of load.
let currentTheme = "dark";
// Popups opened for OAuth/checkout (see did-create-window below). Some
// providers (Stripe 3-DS, bank/APM redirect flows) briefly navigate the popup
// itself to a third host outside AUTH_HOSTS — guardNav lets THOSE specific
// windows follow an https redirect instead of ejecting to the system browser
// mid-checkout, where the pending payment session would be stranded.
const authPopups = new WeakSet();
// The subset of authPopups that legitimately bounces to arbitrary third hosts
// (bank 3-DS pages, redirect-based APMs) — only checkout providers (Stripe,
// Polar) do this. OAuth logins (Google, GitHub) never leave their own login
// host, so they are NOT added here and therefore never receive the broad
// "any-https" navigation allowance in guardNav.
const checkoutPopups = new WeakSet();

// ── URL helpers (parse the host, never startsWith — polyaiassistant.com.evil.com) ──
function hostOf(url) {
  try {
    // Strip a trailing dot (a syntactically valid FQDN, e.g. "polyaiassistant.com.")
    // so it isn't treated as a different, unrecognized host.
    return new URL(url).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return "";
  }
}
// Exact-or-suffix match (foo.example.com matches "example.com"). For our own
// hosts and checkout providers that legitimately bounce through subdomains.
function hostMatches(url, suffixes) {
  const host = hostOf(url);
  return host !== "" && suffixes.some((s) => host === s || host.endsWith("." + s));
}
// Exact host match only — NO subdomain wildcard (keeps sites.google.com /
// gist.github.com out of the chromeless window).
function hostEquals(url, hosts) {
  const host = hostOf(url);
  return host !== "" && hosts.includes(host);
}
const isInternal = (u) => hostMatches(u, INTERNAL_HOSTS);
const isAuth = (u) => hostEquals(u, AUTH_HOSTS_EXACT) || hostMatches(u, AUTH_HOSTS_SUFFIX);
// Legal/marketing pages that must never render INSIDE the chrome-free app
// window — there's no back button or address bar to return from, so
// replacing the window's content with a legal page would strand the user.
// Always hand these off to the user's real browser instead, whether reached
// via target="_blank" (Sidebar.tsx's Help menu, the primary path) or an
// in-place navigation (defense in depth — nothing currently triggers this,
// but a same-window nav here would be an even worse trap than a popup).
const EXTERNAL_BROWSER_PATHS = /^\/(privacy|terms|refund|company)(\/|$)/;
function wantsExternalBrowser(url) {
  if (!isInternal(url)) return false;
  try { return EXTERNAL_BROWSER_PATHS.test(new URL(url).pathname); } catch { return false; }
}
function isSafeExternalScheme(u) {
  try {
    const p = new URL(u).protocol;
    // http: is included alongside https: — a handful of legitimate external
    // targets (older docs, some partner pages) are still plain HTTP, and
    // silently dropping the click (as opposed to any other scheme, which stays
    // blocked) contradicts the "everything else opens in the real browser"
    // contract this app documents everywhere else.
    return p === "https:" || p === "http:" || p === "mailto:" || p === "tel:";
  } catch {
    return false;
  }
}
function openExternal(u) {
  if (isSafeExternalScheme(u)) setImmediate(() => shell.openExternal(u).catch(() => {}));
}

// ── Deep links (aiworkspace://…) ────────────────────────────────────────────
// Registered as the default handler for the custom scheme so the OS routes
// aiworkspace:// links here. Safe to call before/after ready.
try { app.setAsDefaultProtocolClient(DEEP_LINK_SCHEME); } catch (_) {}

function extractDeepLink(argv) {
  if (!Array.isArray(argv)) return null;
  const prefix = DEEP_LINK_SCHEME + "://";
  const hit = argv.find((a) => typeof a === "string" && a.toLowerCase().startsWith(prefix));
  return hit || null;
}
// Maps aiworkspace://<rest> to the equivalent https://polyaiassistant.com/<rest> path
// so a deep link opens the matching in-app view instead of being dropped.
function deepLinkToAppURL(link) {
  try {
    const rest = link.slice((DEEP_LINK_SCHEME + "://").length);
    const target = new URL("https://polyaiassistant.com/" + rest);
    return isInternal(target.href) ? target.href : APP_URL;
  } catch {
    return APP_URL;
  }
}

// ── Shared window-chrome wiring (used by both the main window and any
// same-origin popup so they never drift out of parity with each other) ──────
function overlayForTheme(theme) {
  return theme === "light"
    ? { color: BG_LIGHT, symbolColor: SYMBOL_LIGHT, height: TITLEBAR_H }
    : { color: BG, symbolColor: "#f5f4fb", height: TITLEBAR_H };
}
// Base window backgroundColor for a theme — must match the web app's --bg so
// the very first paint (before any page CSS loads) isn't a dark flash for a
// light-theme user (or vice-versa).
function bgForTheme(theme) { return theme === "light" ? BG_LIGHT : BG; }

// ── Persisted theme ──────────────────────────────────────────────────────────
// The web app reports its theme over the "pv:theme" IPC channel, but only AFTER
// the renderer has loaded — too late to colour the first paint and the native
// titlebar overlay. Persist the last reported value and seed currentTheme from
// it at startup so a returning light-theme user gets a light first frame and
// light titlebar buttons immediately. (app.getPath requires app-ready, so this
// is only ever called from within onReady and later.)
function themeFile() { return path.join(app.getPath("userData"), "theme.json"); }
function loadSavedTheme() {
  try {
    const t = JSON.parse(fs.readFileSync(themeFile(), "utf8")).theme;
    if (t === "light" || t === "dark") return t;
  } catch (_) {}
  return "dark";
}
function saveTheme(theme) {
  try { fs.writeFileSync(themeFile(), JSON.stringify({ theme })); } catch (_) {}
}

// Force-pins the taskbar/Alt-Tab title to "Poly AI Assistant". preventDefault() alone
// is documented to block the native title update, but in practice (this
// Electron version, titleBarStyle:"hidden") the OS-level HWND title still
// ends up following the page title regardless — so explicitly re-assert it
// every time as a belt-and-braces fix. Exempts local file:// documents (the
// offline/crash screen sets its own descriptive <title>, which this would
// otherwise permanently overwrite back to "Poly AI Assistant").
function wireTitleReassert(win) {
  const wc = win.webContents;
  wc.on("page-title-updated", (e) => {
    e.preventDefault();
    if (win.isDestroyed()) return;
    if (wc.getURL().startsWith("file://")) return;
    win.setTitle("Poly AI Assistant");
  });
}

// Keeps preload.js's html.pv-fullscreen class in sync with the window's
// REAL fullscreen state — not just on the enter/leave transition (which
// misses: (a) the initial state on first load racing the not-yet-loaded
// document's preload listener, (b) a reload while already fullscreen, since
// navigation tears down and recreates the listening document with no memory
// of the prior state).
function wireFullscreenSync(win) {
  const wc = win.webContents;
  win.on("enter-full-screen", () => { if (!wc.isDestroyed()) wc.send("pv:fullscreen", true); });
  win.on("leave-full-screen", () => { if (!wc.isDestroyed()) wc.send("pv:fullscreen", false); });
  wc.on("did-finish-load", () => { if (!win.isDestroyed()) wc.send("pv:fullscreen", win.isFullScreen()); });
}

// did-fail-load / render-process-gone recovery, shared by every chrome-bearing
// window so a failed load or renderer crash never strands the user with a
// dead, un-recoverable surface.
function wireLoadResilience(win, onFail) {
  const wc = win.webContents;
  const fail = onFail || ((failedUrl) => loadOffline(win, failedUrl));
  wc.on("did-fail-load", (_e, code, _desc, failedUrl, isMainFrame) => {
    if (!isMainFrame || code === -3) return; // -3 = ERR_ABORTED (normal redirects)
    fail(failedUrl);
  });
  // A renderer crash (OOM on the memory-heavy Cinema/Presentation studios, a
  // GPU fault) has nothing to do with connectivity, so routing it through the
  // "You're offline" screen shows the wrong diagnosis — and since that screen
  // recovers via a network poll that succeeds while the net is up, a
  // persistently-crashing page turns into a flashing crash→offline→reload loop.
  // Reload the URL in place (as the GPU child-process-gone handler does), and
  // only fall back to the offline/crash surface after several rapid crashes to
  // break a genuine crash loop.
  const CRASH_LOOP_LIMIT = 3;
  const CRASH_LOOP_WINDOW_MS = 10_000;
  let crashCount = 0;
  let lastCrashAt = 0;
  wc.on("render-process-gone", (_e, details) => {
    console.error(`desktop: renderer gone (${details.reason})`);
    if (win.isDestroyed()) return;
    const now = Date.now();
    if (now - lastCrashAt > CRASH_LOOP_WINDOW_MS) crashCount = 0;
    lastCrashAt = now;
    crashCount += 1;
    if (crashCount >= CRASH_LOOP_LIMIT) {
      crashCount = 0;
      fail(wc.getURL());
      return;
    }
    wc.reload();
  });
}

// ── Single-instance lock ─────────────────────────────────────────────────────
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_event, commandLine) => {
    const link = extractDeepLink(commandLine);
    // Fall back to ANY live chrome window (not only the tracked mainWindow) —
    // mainWindow can be null while a same-origin secondary window is still
    // open (its own window was closed but the app hasn't quit), and a deep
    // link arriving then should still land somewhere instead of being queued
    // with no window ever consuming it.
    // Never target a live OAuth/checkout popup: excluding authPopups and
    // requiring a genuine internal (polyaiassistant.com) URL means a deep link can't
    // loadURL() over an in-flight auth/payment window. If no such window exists,
    // `win` is undefined and we fall through to the pendingDeepLink queue below
    // instead of hijacking a popup.
    const win = (mainWindow && !mainWindow.isDestroyed())
      ? mainWindow
      : BrowserWindow.getAllWindows().find(
          (w) => w !== splashWindow && !w.isDestroyed()
            && !authPopups.has(w.webContents)
            && isInternal(w.webContents.getURL()));
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
      if (link) win.loadURL(deepLinkToAppURL(link)).catch(() => {});
    } else {
      // Rare startup race: a second launch arrived before onReady() finished
      // creating the window. Queue it so it's honoured the moment the window
      // exists, instead of silently no-oping the activation/deep link.
      pendingDeepLink = link ? deepLinkToAppURL(link) : (pendingDeepLink || APP_URL);
    }
  });
  app.whenReady().then(onReady);
}

// ── Renderer → main: live theme reports (preload.js watches <html data-theme>
// via MutationObserver and sends on every change, plus once at startup) ────
ipcMain.on("pv:theme", (e, theme) => {
  if (theme !== "light" && theme !== "dark") return;
  currentTheme = theme;
  saveTheme(theme); // seed the NEXT launch's first paint + titlebar overlay
  const win = BrowserWindow.fromWebContents(e.sender);
  if (win && !win.isDestroyed()) { try { win.setTitleBarOverlay(overlayForTheme(theme)); } catch (_) {} }
});

// ── External-link / navigation policy (registered for EVERY webContents) ─────
app.on("web-contents-created", (_e, contents) => {
  const guardNav = (event, url) => {
    if (wantsExternalBrowser(url)) { event.preventDefault(); openExternal(url); return; }
    if (isInternal(url) || isAuth(url)) return; // stays in-app
    // A CHECKOUT popup's OWN top frame briefly bouncing to a third https host
    // (bank 3-D Secure page, a redirect-based payment method) is expected
    // mid-flow — ejecting it to the system browser would strand the pending
    // payment session. Narrowed to checkoutPopups only: OAuth login popups
    // (Google/GitHub) never leave their own host, so they don't get this broad
    // any-https allowance. The main window is likewise unaffected.
    if (checkoutPopups.has(contents) && isSafeExternalScheme(url) && new URL(url).protocol === "https:") return;
    event.preventDefault();
    openExternal(url); // e.g. docs, socials, mailto — open in the real browser
  };
  contents.on("will-navigate", guardNav);
  contents.on("will-redirect", guardNav); // redirects bypass will-navigate

  // Tag/wire popups the moment Electron actually creates them (did-create-window
  // fires with the real child webContents; setWindowOpenHandler only returns
  // constructor options, not the instance).
  contents.on("did-create-window", (win, details) => {
    if (!win || !win.webContents) return;
    if (isAuth(details.url)) {
      authPopups.add(win.webContents);
      // Only checkout providers (Stripe/Polar, matched by suffix) legitimately
      // bounce the popup to arbitrary third hosts (bank 3-DS/APM). Tag those so
      // guardNav's broad any-https allowance is scoped to them alone.
      if (hostMatches(details.url, AUTH_HOSTS_SUFFIX)) checkoutPopups.add(win.webContents);
      const pwc = win.webContents;
      // This popup is chromeless and shares our session, so its title is the
      // ONLY origin signal the user gets. Pin it to the real host on every
      // navigation and refuse to let the (attacker-controllable) page title
      // overwrite that label — otherwise a hostile page could paint a
      // trustworthy caption over an untrusted origin.
      pwc.on("did-navigate", (_e, url) => {
        if (win.isDestroyed()) return;
        const host = hostOf(url);
        win.setTitle(host ? `Poly AI Assistant — ${host}` : "Poly AI Assistant");
      });
      pwc.on("page-title-updated", (e) => e.preventDefault());
      // The broad "any-https" allowance in guardNav exists only for the
      // provider's mid-flow bounce through a third host (3-DS, APM redirect).
      // The popup STARTS on an auth/checkout host, so we must NOT revoke on that
      // initial commit — doing so would eject the popup to the system browser
      // the instant Stripe top-frame-redirects to a bank 3-DS host mid-payment.
      // Only once the popup has ACTUALLY left to a third host (the 3-DS/APM
      // bounce) and then bounced BACK to an internal/auth host is the mid-flow
      // grant genuinely spent and safe to revoke.
      let hasLeftAuth = false;
      pwc.on("did-navigate", (_e, url) => {
        if (win.isDestroyed()) return;
        if (!isInternal(url) && !isAuth(url)) { hasLeftAuth = true; return; }
        if (hasLeftAuth) { authPopups.delete(pwc); checkoutPopups.delete(pwc); }
      });
      // Auth/checkout popup: don't redirect it into the main polyaiassistant.com
      // app mid-flow (that would strand/confuse an in-progress OAuth or
      // 3-DS redirect in a tiny 520x700 window with no titlebar chrome) —
      // just close it and let the user retry the action from the main window.
      wireLoadResilience(win, () => { if (!win.isDestroyed()) win.close(); });
    } else if (isInternal(details.url)) {
      // A second, full same-origin Poly AI Assistant window — give it the exact same
      // chrome behavior as the main window: title pin, fullscreen sync, and
      // an offline-screen fallback instead of a dead/blank window on a
      // failed load or renderer crash.
      win.setTitle("Poly AI Assistant");
      wireTitleReassert(win);
      wireFullscreenSync(win);
      wireLoadResilience(win);
      // No splash gate for a popup — reveal as soon as content is ready
      // instead of Electron's default show:true (which would otherwise
      // paint backgroundColor for a beat before the page's own CSS loads).
      win.webContents.once("did-finish-load", () => { if (!win.isDestroyed()) win.show(); });
      const failsafe = setTimeout(() => { if (!win.isDestroyed() && !win.isVisible()) win.show(); }, REVEAL_TIMEOUT_MS);
      win.once("closed", () => clearTimeout(failsafe));
    }
  });

  contents.setWindowOpenHandler(({ url }) => {
    if (wantsExternalBrowser(url)) { openExternal(url); return { action: "deny" }; }
    if (isInternal(url)) {
      // Our own target=_blank / window.open — open a real second Poly AI Assistant
      // window with the same chrome-free titlebar and a sane default size.
      // minWidth/minHeight matches the main window (940x640) so this window
      // can never cross the web app's own ~880-920px mobile/off-canvas
      // breakpoints — a width the main window never reaches, but this one
      // could if given a smaller floor — which would otherwise put mobile
      // drawer-style controls at x-positions the drag strip's sidebar-width
      // assumption doesn't protect.
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          width: 1180, height: 800, minWidth: 940, minHeight: 640,
          show: false, backgroundColor: bgForTheme(currentTheme), title: "Poly AI Assistant", titleBarStyle: "hidden",
          titleBarOverlay: overlayForTheme(currentTheme),
          webPreferences: {
            preload: PRELOAD, session: pvSession, contextIsolation: true, sandbox: true, nodeIntegration: false,
            backgroundThrottling: false,
          },
        },
      };
    }
    if (isAuth(url)) {
      // OAuth / checkout popup — MUST share our session so the cookie lands
      // here. Explicitly clears `preload` (Electron's guest-window creation
      // merges unset webPreferences keys from the OPENER by default, so
      // omitting this key would still hand the popup our contextBridge
      // surface + title-bar injection on a third-party origin).
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          width: 520, height: 700, backgroundColor: bgForTheme(currentTheme), autoHideMenuBar: true,
          webPreferences: { preload: undefined, session: pvSession, contextIsolation: true, sandbox: true, nodeIntegration: false },
        },
      };
    }
    openExternal(url);
    return { action: "deny" };
  });

  // Defense in depth: never let a <webview> attach.
  contents.on("will-attach-webview", (event) => event.preventDefault());

  // The application menu is removed (clean, chrome-free window), which also
  // drops the menu's keyboard ACCELERATORS. Re-bind the essential ones here so
  // reload / DevTools / zoom / fullscreen / close / About still work.
  // (Clipboard + edit shortcuts — Ctrl+C/V/X/A/Z — are handled natively by
  // Chromium in editable content without a menu, so they are intentionally
  // NOT duplicated here.)
  contents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    const ctrl = input.control || input.meta;
    const key = (input.key || "").toLowerCase();
    const done = () => event.preventDefault();
    if (!ctrl && key === "f5") { contents.reload(); return done(); }
    if (ctrl && !input.shift && key === "r") { contents.reload(); return done(); }
    if (ctrl && input.shift && key === "r") { contents.reloadIgnoringCache(); return done(); }
    if ((ctrl && input.shift && key === "i") || key === "f12") {
      // DevTools only in a dev build — a packaged build must not expose a
      // console over the authenticated polyaiassistant.com session.
      if (!app.isPackaged) {
        // The splash window has no useful content to inspect and no titlebar
        // chrome to speak of — skip it so F12 there doesn't dock DevTools onto
        // a fixed 440x300, non-resizable, always-on-top window.
        const win = BrowserWindow.fromWebContents(contents);
        if (win && win === splashWindow) return done();
        // Dock bottom, not the default right: right-docked DevTools' own
        // toolbar controls land in the exact top-right rectangle titleBarOverlay
        // reserves for the native min/max/close buttons, which always paint on
        // top of and obscure them.
        if (contents.isDevToolsOpened()) contents.closeDevTools();
        else contents.openDevTools({ mode: "bottom" });
        return done();
      }
    }
    if (!ctrl && key === "f11") {
      const win = BrowserWindow.fromWebContents(contents);
      if (win) win.setFullScreen(!win.isFullScreen());
      return done();
    }
    // Native OS fullscreen (distinct from the content Fullscreen API, which
    // Chromium already handles Escape for) has no visible chrome to click
    // back from with titleBarStyle:"hidden" — give keyboard-only users the
    // standard escape route. (Windows' own Alt+Space "Restore" does not
    // actually exit this state — verified live — so this is the only path.)
    if (!ctrl && key === "escape") {
      const win = BrowserWindow.fromWebContents(contents);
      if (win && win.isFullScreen()) { win.setFullScreen(false); return done(); }
    }
    if (ctrl && (key === "=" || key === "+")) { contents.setZoomLevel(contents.getZoomLevel() + 0.5); return done(); }
    if (ctrl && key === "-") { contents.setZoomLevel(contents.getZoomLevel() - 0.5); return done(); }
    if (ctrl && key === "0") { contents.setZoomLevel(0); return done(); }
    if (ctrl && key === "w") {
      const win = BrowserWindow.fromWebContents(contents);
      // Ctrl+W must NOT close the primary window: it's effectively the whole app
      // (closing it quits on Windows) and tearing it down would abandon in-flight
      // composer/chat SSE streams and dictation. Only close secondary/popup
      // windows (a second Poly AI Assistant window, an OAuth/checkout popup).
      if (win && win !== mainWindow) win.close();
      return done();
    }
    // No native "About" menu entry once the app menu is removed — keep it
    // reachable via a shortcut instead of orphaning app.setAboutPanelOptions.
    if (ctrl && input.shift && key === "a") { app.showAboutPanel(); return done(); }
  });
});

app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });

// GPU-process crash blacks out EVERY window, not just the one that happened
// to trigger the event — reload every live chrome window once the GPU
// process has respawned, not only mainWindow.
app.on("child-process-gone", (_e, details) => {
  console.error(`desktop: child process gone (${details.type}): ${details.reason}`);
  if (details.type !== "GPU") return;
  for (const win of BrowserWindow.getAllWindows()) {
    if (win !== splashWindow && !win.isDestroyed()) win.webContents.reload();
  }
});

// ── Startup ──────────────────────────────────────────────────────────────────
function onReady() {
  app.setAppUserModelId("com.aiworkspace.desktop"); // native Windows toast identity

  // Seed the theme from the last session BEFORE any window is created, so the
  // first paint (backgroundColor) and the native titlebar overlay match the
  // user's saved light/dark choice instead of always flashing dark.
  currentTheme = loadSavedTheme();

  pvSession = session.fromPartition("persist:aiworkspace");
  // The interface is English and Arabic only — scope the built-in spellchecker
  // to those two languages explicitly rather than leaving it to fall back to
  // the system locale list (which could silently trigger dictionary downloads
  // for languages the app never surfaces).
  try { pvSession.setSpellCheckerLanguages(["en-US", "ar"]); } catch (_) {}

  // Clean the UA: keep a real Chrome string (drop the Electron token so Google
  // OAuth works), append our own detectable token.
  const base = app.userAgentFallback
    .replace(/\sElectron\/[^\s]+/i, "")
    .replace(/\sPoly AI Assistant\/[^\s]+/i, "")
    .replace(/\saiworkspace-desktop\/[^\s]+/i, "");
  app.userAgentFallback = `${base} AiWorkspaceDesktop/${app.getVersion()}`;

  // Default-deny permissions; allow only a small set, only for our origin.
  // "fullscreen" gates the Fullscreen API (Presentation/Cinema Studio's
  // present mode) — without it those features silently fail to go fullscreen.
  // "media" gates microphone capture for the composer's voice-dictation
  // button (Web Speech API — see apps/web/app/lib/useDictation.ts); the app
  // has no camera feature, but Electron's permission model doesn't split
  // audio/video capture, so "media" covers both. "clipboard-read" is NOT
  // included: every paste flow in the app (composer/space/deck paste) uses
  // the native DOM `paste` event (clipboardData), which needs no permission
  // grant — only `navigator.clipboard.read()` would, and nothing calls it.
  const ALLOWED_PERMS = new Set(["notifications", "clipboard-sanitized-write", "media", "fullscreen"]);
  const permAllowed = (perm, url) => ALLOWED_PERMS.has(perm) && isInternal(url || "");
  pvSession.setPermissionRequestHandler((wc, permission, callback, details) => {
    callback(permAllowed(permission, (details && details.requestingUrl) || (wc && wc.getURL()) || ""));
  });
  pvSession.setPermissionCheckHandler((wc, permission, requestingOrigin, details) => {
    return permAllowed(permission, requestingOrigin || (details && details.requestingUrl) || (wc && wc.getURL()) || "");
  });

  // Baseline CSP floor for our OWN documents. The web app is expected to ship
  // its own Content-Security-Policy; this only adds a conservative anti-
  // clickjacking floor (frame-ancestors 'self') when a polyaiassistant.com response
  // ships NONE, so a shell load can never be framed by a hostile embedder.
  // Deliberately narrow: it never overrides an existing CSP (the app's own
  // policy always wins) and never touches third-party auth/checkout responses,
  // so it can't break Stripe/Polar/Google flows or the app's own scripts.
  pvSession.webRequest.onHeadersReceived((details, callback) => {
    const headers = details.responseHeaders || {};
    const hasCSP = Object.keys(headers).some((k) => k.toLowerCase() === "content-security-policy");
    if (!hasCSP && isInternal(details.url)) {
      headers["Content-Security-Policy"] = ["frame-ancestors 'self'"];
    }
    callback({ responseHeaders: headers });
  });

  app.setAboutPanelOptions({
    applicationName: "Poly AI Assistant",
    applicationVersion: app.getVersion(),
    version: app.getVersion(),
    copyright: "© 2026 Poly AI Assistant",
    website: APP_URL,
  });

  // No application menu — the window is chrome-free (no title-bar text, no
  // File/Edit/View bar). Essential accelerators are re-bound in
  // web-contents-created via before-input-event.
  Menu.setApplicationMenu(null);

  // Re-apply the native overlay for the window's current monitor after a
  // display scale-factor change — Electron does not do this automatically
  // for titleBarOverlay windows on Windows, which can otherwise leave the
  // overlay geometry stale relative to the new DPI.
  screen.on("display-metrics-changed", (_e, display, changedMetrics) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (!changedMetrics.includes("scaleFactor")) return;
    try {
      const onThisDisplay = screen.getDisplayMatching(mainWindow.getBounds()).id === display.id;
      if (onThisDisplay) mainWindow.setTitleBarOverlay(overlayForTheme(currentTheme));
    } catch (_) {}
  });

  // Read window state ONCE so the splash can be centered on the SAME display
  // the restored main window will appear on, instead of always the primary
  // display (createSplash below). electron-window-state silently drops
  // isMaximized when the saved position no longer fits any connected
  // display (a monitor was unplugged/reconfigured) — read the raw file
  // first so that preference can be restored even after such a reset.
  const stateFile = path.join(app.getPath("userData"), "window-state.json");
  let savedMaximized = false;
  try { savedMaximized = !!JSON.parse(fs.readFileSync(stateFile, "utf8")).isMaximized; } catch (_) {}
  const state = windowStateKeeper({ defaultWidth: DEFAULT_W, defaultHeight: DEFAULT_H });
  const coldLink = extractDeepLink(process.argv);
  const initialURL = coldLink ? deepLinkToAppURL(coldLink) : (pendingDeepLink || APP_URL);
  pendingDeepLink = null;

  createSplash(state);
  createMainWindow(state, initialURL, savedMaximized);
  setTimeout(setupAutoUpdater, 6000);

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length !== 0) return;
    // Honour the saved maximized preference on re-activation too, not only the
    // cold start — reading the raw state file the same way onReady does.
    let reMaximized = false;
    try { reMaximized = !!JSON.parse(fs.readFileSync(stateFile, "utf8")).isMaximized; } catch (_) {}
    createMainWindow(windowStateKeeper({ defaultWidth: DEFAULT_W, defaultHeight: DEFAULT_H }), APP_URL, reMaximized);
  });
}

function createSplash(state) {
  // Center on the display the restored window will actually appear on (if
  // known) rather than always the primary display — on a multi-monitor setup
  // where the app lives on a secondary display, the old default popped the
  // splash on the primary screen and then the main window elsewhere.
  const hasKnownPos = typeof state.x === "number" && typeof state.y === "number";
  let width = 440, height = 300;
  let x, y, useCenterFlag = true;
  if (hasKnownPos) {
    const work = screen.getDisplayNearestPoint({ x: state.x, y: state.y }).workArea;
    // Clamp to the destination display too — mirrors createMainWindow's own
    // size clamp, so a splash sized for a normal monitor doesn't overflow a
    // small/high-DPI-scaled secondary display.
    width = Math.min(width, work.width);
    height = Math.min(height, work.height);
    x = Math.round(work.x + (work.width - width) / 2);
    y = Math.round(work.y + (work.height - height) / 2);
    useCenterFlag = false;
  }
  splashWindow = new BrowserWindow({
    width, height, x, y, frame: false, resizable: false, movable: false,
    center: useCenterFlag, show: true, backgroundColor: bgForTheme(currentTheme), alwaysOnTop: true, skipTaskbar: true,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  splashWindow.loadFile(SPLASH).catch(() => {});
}

function createMainWindow(state, initialURL, savedMaximized) {
  if (!state) state = windowStateKeeper({ defaultWidth: DEFAULT_W, defaultHeight: DEFAULT_H });
  // Clamp the restored/default size to the target display's work area — a
  // size saved on a larger monitor (or the 1280×832 default on a small
  // laptop panel) would otherwise create a window bigger than the screen.
  // minWidth/minHeight are derived from the SAME work area so the floor can
  // never conflict with the ceiling on a small/scaled display (Electron
  // enforces minWidth/minHeight as a hard floor that would otherwise silently
  // defeat the size clamp above it).
  const anchor = (typeof state.x === "number" && typeof state.y === "number")
    ? { x: state.x, y: state.y }
    : screen.getPrimaryDisplay().bounds;
  const work = screen.getDisplayNearestPoint(anchor).workArea;
  const minW = Math.min(940, work.width);
  const minH = Math.min(640, work.height);
  const width = Math.min(Math.max(state.width, minW), work.width);
  const height = Math.min(Math.max(state.height, minH), work.height);
  // Clamp a known saved position fully inside the destination display's
  // actual work area (not just its size) — otherwise a window restored onto
  // a display with a non-bottom-docked or differently-sized taskbar than the
  // one it was saved on can render partly off the visible area.
  let x = state.x, y = state.y;
  if (typeof x === "number" && typeof y === "number") {
    x = Math.min(Math.max(x, work.x), work.x + work.width - width);
    y = Math.min(Math.max(y, work.y), work.y + work.height - height);
  }

  mainWindow = new BrowserWindow({
    x, y, width, height,
    minWidth: minW, minHeight: minH, show: false, backgroundColor: bgForTheme(currentTheme), title: "Poly AI Assistant",
    icon: app.isPackaged ? undefined : path.join(__dirname, "build", "icon.ico"),
    // Chrome-free window: hide the native title bar (no "Poly AI Assistant: Arabic &
    // English AI…" caption text) while KEEPING the resizable frame + OS
    // snapping. On Windows titleBarOverlay draws the min/max/close buttons
    // back as a themed overlay in the top-right corner; the preload injects a
    // matching draggable strip and offsets the known full-width top bars so
    // nothing hides under it (TITLEBAR_H).
    titleBarStyle: "hidden",
    titleBarOverlay: overlayForTheme(currentTheme),
    webPreferences: {
      preload: PRELOAD, session: pvSession,
      contextIsolation: true, sandbox: true, nodeIntegration: false,
      nodeIntegrationInWorker: false, nodeIntegrationInSubFrames: false,
      webviewTag: false, webSecurity: true, spellcheck: true,
      // The composer/chat can hold open SSE streams and dictation timers;
      // don't let Chromium throttle them just because the window lost focus.
      backgroundThrottling: false,
    },
  });
  state.manage(mainWindow);
  // electron-window-state drops isMaximized when it has to reset the saved
  // position/size (e.g. the last-used monitor was disconnected) — reapply
  // the preference explicitly since state.manage() alone won't in that case.
  if (savedMaximized && !state.isMaximized) mainWindow.maximize();

  const wc = mainWindow.webContents;
  // Keep the taskbar / Alt-Tab label a stable "Poly AI Assistant" instead of letting
  // the page's long <title> drive it.
  wireTitleReassert(mainWindow);
  wireFullscreenSync(mainWindow);
  wireLoadResilience(mainWindow, (failedUrl) => { loadOffline(mainWindow, failedUrl); revealMain(); });

  committed = false;
  // Reveal as soon as the first paint / DOM is ready, not only on full onload —
  // waiting for did-finish-load can leave the always-on-top splash spinning over
  // an already-usable page and flash a false "offline" if the watchdog fires
  // first. ready-to-show and dom-ready both fire well before all subresources.
  mainWindow.once("ready-to-show", revealMain);
  wc.once("dom-ready", revealMain);
  // Track real content commit so the reveal watchdog below never replaces a
  // still-loading-but-live page with the offline screen.
  wc.on("dom-ready", () => { committed = true; });
  wc.on("did-stop-loading", () => { committed = true; });
  wc.on("did-finish-load", revealMain);
  mainWindow.on("unresponsive", () => {
    if (unresponsiveTimer) return;
    // Give it a grace period to recover on its own (a long synchronous task)
    // before forcing a reload — Electron's own "unresponsive" already implies
    // a multi-second stall, so this is a last-resort recovery, not a hair
    // trigger.
    unresponsiveTimer = setTimeout(() => {
      unresponsiveTimer = null;
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.reload();
    }, 10000);
  });
  mainWindow.on("responsive", () => {
    if (unresponsiveTimer) { clearTimeout(unresponsiveTimer); unresponsiveTimer = null; }
  });
  mainWindow.on("closed", () => {
    // Tear down anything that could outlive the window and keep the app alive:
    // the reveal watchdog, the unresponsive-reload timer, and a splash that
    // never got closed (mainWindow destroyed before revealMain ran).
    if (revealTimer) { clearTimeout(revealTimer); revealTimer = null; }
    if (unresponsiveTimer) { clearTimeout(unresponsiveTimer); unresponsiveTimer = null; }
    if (splashWindow && !splashWindow.isDestroyed()) splashWindow.close();
    splashWindow = null;
    mainWindow = null;
  });

  mainWindow.loadURL(initialURL || APP_URL);

  // Failsafe: if the page never commits (silently-aborted initial redirect,
  // stalled captive-portal negotiation, etc.), did-finish-load/did-fail-load
  // may never fire in a way that reveals the window. Stop waiting after
  // REVEAL_TIMEOUT_MS and show the offline screen instead of leaving the
  // always-on-top splash spinning forever. Gated on splashWindow still being
  // open (not mainWindow.isVisible()) — a second app launch's second-instance
  // handler can force-show a still-loading mainWindow, which would otherwise
  // make this watchdog think reveal already happened and skip the fallback.
  clearTimeout(revealTimer);
  revealTimer = setTimeout(() => {
    // Splash-INDEPENDENT: an activate-recreated window has no splash, so a load
    // stall must still reveal it (or swap in the offline screen) rather than
    // leaving an invisible, un-focusable window running with no way back. A
    // normal reveal calls revealMain(), which CLEARS this timer, so reaching
    // here means reveal never happened — regardless of whether a splash exists
    // or a second-instance force-show made the window visible. revealMain() is
    // idempotent (no-op if already shown).
    if (!mainWindow || mainWindow.isDestroyed()) return;
    // Only swap in the offline screen if nothing ever committed. If the page
    // did commit but simply hasn't finished all subresources, just reveal it
    // instead of aborting a working load and flashing a false offline state.
    if (!committed) loadOffline(mainWindow, initialURL);
    revealMain();
  }, REVEAL_TIMEOUT_MS);
}

// Loads the offline screen with the URL the user was actually trying to
// reach (so "Try again" returns there instead of always the bare root).
function loadOffline(win, failedUrl) {
  if (!win || win.isDestroyed()) return;
  win.loadFile(OFFLINE, { query: { url: failedUrl || APP_URL } }).catch(() => {});
}

function revealMain() {
  // Close the splash FIRST, unconditionally — otherwise a mainWindow destroyed
  // before reveal leaves the always-on-top, skipTaskbar splash alive, which
  // keeps the app running with no visible window and no way to quit.
  if (splashWindow && !splashWindow.isDestroyed()) { splashWindow.close(); splashWindow = null; }
  if (revealTimer) { clearTimeout(revealTimer); revealTimer = null; }
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (!mainWindow.isVisible()) mainWindow.show();
}

// ── Auto-update (electron-updater over the electron-builder `generic` feed) ────
// In a PACKAGED build electron-updater reads app-update.yml (generated from the
// `publish` config in package.json) and polls https://polyaiassistant.com/download/
// latest.yml. It downloads a newer installer in the background and installs it
// on the next quit; the user is also offered an immediate restart via a click
// notification. It becomes fully live once the release artifacts (latest.yml +
// the signed Setup .exe) are hosted at that URL — see README "Releasing".
// On ANY failure (dev build with no app-update.yml, feed not yet hosted,
// unsigned package, offline) it degrades to the legacy notify-and-link check
// below, so the update path never blocks or crashes the app.
let autoUpdaterWired = false;
let autoUpdaterErrorNotified = false; // fire the notify fallback at most once per session
let legacyRecheckInstalled = false;
// Install the periodic legacy re-check exactly once. Without this, the
// notify-and-link path (used by unsigned builds AND as the electron-updater
// error fallback) polls a single time ~6s after launch and never again — so a
// device offline at boot would never learn about an update for the whole
// session. The signed branch already has its own interval; this covers the
// legacy path symmetrically.
function installLegacyRecheck() {
  if (legacyRecheckInstalled) return;
  legacyRecheckInstalled = true;
  setInterval(() => { legacyUpdateNotify(); }, UPDATE_RECHECK_MS);
}
function setupAutoUpdater() {
  if (!app.isPackaged) { legacyUpdateNotify(); return; } // dev: no app-update.yml exists
  // UNSIGNED build (or feed not yet hosted): never auto-download/auto-install an
  // unverified artifact and never poll the (absent) electron-updater feed. Use
  // the notify-and-link path, which only nudges the user to the manual download
  // page, but keep re-checking on the same interval as the signed branch.
  if (!SIGNED_BUILD) { installLegacyRecheck(); legacyUpdateNotify(); return; }
  try {
    if (!autoUpdaterWired) {
      autoUpdaterWired = true;
      autoUpdater.autoDownload = true;
      autoUpdater.autoInstallOnAppQuit = true;
      autoUpdater.on("update-downloaded", (info) => {
        if (!Notification.isSupported()) return;
        const v = info && info.version ? ` ${info.version}` : "";
        updateNotification = new Notification({
          title: "Update ready",
          body: `Poly AI Assistant${v} downloaded — click to restart and install.`,
        });
        updateNotification.on("click", () => { try { autoUpdater.quitAndInstall(); } catch { /* noop */ } });
        updateNotification.show();
      });
      // A broken/missing feed must still surface an update path instead of being
      // swallowed — fall back to the notify-and-link check once per session.
      autoUpdater.on("error", () => {
        // Once electron-updater errors (missing/broken feed), fall back to the
        // notify-and-link path AND start its periodic re-check, so a transient
        // feed outage doesn't leave the session polling exactly once.
        installLegacyRecheck();
        if (autoUpdaterErrorNotified) return;
        autoUpdaterErrorNotified = true;
        legacyUpdateNotify();
      });
      setInterval(() => { autoUpdater.checkForUpdates().catch(() => {}); }, UPDATE_RECHECK_MS);
    }
    autoUpdater.checkForUpdates().catch(() => {});
  } catch { /* electron-updater unavailable — degrade silently */ }
}

// ── Legacy fallback update check (notify + link to the download page) ──────────
// Used for dev builds and whenever electron-updater can't run (feed/signing not
// yet in place). Polls a tiny JSON feed and only nudges the user to the manual
// download page — it never downloads or installs anything itself.
function isNewer(a, b) {
  const pa = String(a).split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) { const x = pa[i] || 0, y = pb[i] || 0; if (x > y) return true; if (x < y) return false; }
  return false;
}
async function legacyUpdateNotify() {
  try {
    const res = await fetch(UPDATE_FEED, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!res.ok) return;
    const data = await res.json();
    if (data && data.version && isNewer(data.version, app.getVersion()) && Notification.isSupported()) {
      updateNotification = new Notification({
        title: "Update available",
        body: (data.notes && String(data.notes).trim()) ||
          `Poly AI Assistant ${data.version} is ready — click to download the latest version.`,
      });
      updateNotification.on("click", () => openExternal("https://polyaiassistant.com/download/windows"));
      updateNotification.show();
    }
  } catch { /* offline / feed missing / timed out — never block startup */ }
}
