// Minimal, safe bridge + the custom title-bar chrome.
//
// (1) Exposes ONLY a boolean marker + platform so the web app can tell it's
//     running inside the desktop shell (e.g. to hide the "Download desktop app"
//     menu item). No ipcRenderer surface is exposed to the PAGE — the
//     ipcRenderer listeners/sends below run only inside this isolated preload
//     context and are never bridged to window.
// (2) Injects the custom title-bar: main.js runs the window with
//     titleBarStyle:'hidden' + titleBarOverlay (native min/max/close painted in
//     the top-right, no caption text, no menu). Here we add the matching
//     DRAGGABLE strip and offset the small set of known full-width top bars so
//     nothing hides under the strip or the native window controls. Deliberately
//     NOT a blanket page inset — see the comment above the offset rule below.
//     Kept in the preload so the whole desktop chrome lives in apps/desktop —
//     no web-app change / redeploy.
// (3) Reports the page's resolved theme (light/dark) to main.js so the native
//     titleBarOverlay can match it.
"use strict";

const { contextBridge, ipcRenderer } = require("electron");

// MUST match TITLEBAR_H in main.js (titleBarOverlay height).
const TITLEBAR_H = 40;

try {
  contextBridge.exposeInMainWorld("aiworkspaceDesktop", {
    isDesktop: true,
    platform: process.platform,
  });
} catch (_) { /* contextBridge unavailable — non-fatal */ }

function injectTitlebarChrome() {
  try {
    if (!document.getElementById("pv-desktop-chrome-style")) {
      const style = document.createElement("style");
      style.id = "pv-desktop-chrome-style";
      style.textContent = `
        :root { --pv-titlebar: ${TITLEBAR_H}px; }
        /* IMPORTANT: we deliberately do NOT pad/inset .shell or body as a
           whole. Every page's decorative background (.main::before's ambient
           field, .home-aurora, marketing hero gradients, …) is confined
           inside its own box (position:absolute; inset:0, clipped by an
           ancestor's overflow:hidden/auto) — pushing the WHOLE page down with
           padding leaves that background behind, exposing the flat window
           backgroundColor above it as a hard seam. Instead we leave
           backgrounds completely untouched (full-bleed from y:0, exactly as
           on the web) and only offset the known full-width bars that actually
           render content in the top-right corner where the native overlay
           controls sit. Each has its own solid/blurred background, so
           shifting just that element down creates no seam. Any NEW full-width
           top bar added to the web app must be added here too, or it will
           render under the native overlay controls.
        */
        html[data-aiworkspace-desktop] .mkt-nav,
        html[data-aiworkspace-desktop] .pst-topbar,
        html[data-aiworkspace-desktop] .lib-tabs,
        html[data-aiworkspace-desktop] .admin-topbar {
          margin-top: var(--pv-titlebar);
          top: var(--pv-titlebar);
        }
        /* .pst-actionbar-dock sticks inside .pst-canvas, a NESTED scroll
           container that never reaches the window's true top — it does not
           need (and must not get) the window-top clearance the bars above
           need; offsetting it just broke its intended flush-stick position. */

        /* RTL: the sidebar/rail column becomes the PHYSICAL-RIGHT column
           (the whole grid mirrors under dir="rtl"), which is exactly where
           the native overlay buttons paint — so the rail's own leading
           control (brand/Home link, first DOM child) lands directly under
           them. Push just that header row down; it's a static flex child,
           not sticky, so margin-top alone (no top:) is correct here. */
        html[dir="rtl"][data-aiworkspace-desktop] .sb-head-railed,
        html[dir="rtl"][data-aiworkspace-desktop] .pst-sb-top,
        html[dir="rtl"][data-aiworkspace-desktop] .feat-subsb-top,
        html[dir="rtl"][data-aiworkspace-desktop] .cin-side-top,
        html[dir="rtl"][data-aiworkspace-desktop] .com-side-top,
        html[dir="rtl"][data-aiworkspace-desktop] .admin-brand {
          margin-top: var(--pv-titlebar);
        }
        /* RTL + collapsed main sidebar: .sb-collapse becomes the ONLY child
           of its header row, centered in a 68px column that in RTL sits
           flush against the physical-right edge — entirely inside the
           native overlay button strip, with no counterbalancing control left
           clickable. Push the whole row down instead of relying on the
           general rule above (which only fires for the expanded 248px case
           where justify-content:space-between already keeps it clear). */
        html[dir="rtl"][data-aiworkspace-desktop] .shell[data-collapsed="true"] .sb-head-railed {
          padding-block-start: var(--pv-titlebar);
        }

        /* Admin User-detail drawer: position:fixed, flush to the window's
           TRUE right edge (no ancestor establishes a containing block for
           it), so its close button sits under the native overlay controls.
           It's a static flex child of the drawer, not sticky — padding-top
           on the header (not margin/transform on the drawer itself, which
           would fight its slide-in transition) is the safe fix. */
        html[data-aiworkspace-desktop] .admin-drawer-head {
          padding-top: calc(20px + var(--pv-titlebar));
        }

        /* Gallery lightbox close button — full-viewport overlay, its own
           top offset (14px) leaves most of the button under the drag strip. */
        html[data-aiworkspace-desktop] .glb-close {
          top: calc(max(14px, env(safe-area-inset-top)) + var(--pv-titlebar));
        }

        /* Marketing mobile-nav drawer — docks flush to the window's trailing
           edge; its close button sits under the drag strip at the app's own
           minWidth (940) once the nav collapses to a hamburger (<1024px). */
        html[data-aiworkspace-desktop] .mkt-drawer {
          inset-block-start: var(--pv-titlebar);
        }

        /* Presentation/Cinema Present mode already fully hides the app chrome
           via body.pst-presenting regardless of whether real OS fullscreen
           ever engages (the content Fullscreen API can silently fail with no
           trusted gesture) — don't rely on .pv-fullscreen alone, or the drag
           strip's top-40px band steals clicks from the full-height
           click-to-advance zones. */
        body.pst-presenting #pv-titlebar-drag { display: none; }

        /* The draggable strip. Transparent so the app background shows through
           completely undisturbed; the OS paints the window controls on
           top-right (titleBarOverlay). z-index:1 keeps it above static
           content (so the empty top area drags), and every genuinely
           interactive element is separately marked no-drag below so it stays
           clickable wherever it happens to overlap this strip — geometry
           (the inset-inline-start offset) and the no-drag carve-out are two
           independent, complementary defenses, not alternatives.
           inset-inline-start is offset past the sidebar column (248px — the
           app's --sidebar-w default). The sidebar ALWAYS has real controls
           right at its own top (the main app's collapse toggle, every
           feature Studio's Home+collapse row) — a drag region wins
           hit-testing over whatever it visually overlaps regardless of
           z-index, so covering that column made those buttons unclickable.
           inset-inline (not left/right) so this correctly follows the
           sidebar to the right edge in RTL/Arabic, where the whole grid
           mirrors. */
        #pv-titlebar-drag {
          position: fixed; inset-block-start: 0; inset-inline: 248px 0;
          height: var(--pv-titlebar);
          -webkit-app-region: drag; app-region: drag;
          z-index: 1; user-select: none; -webkit-user-select: none;
        }
        /* Collapsed sidebar: the rail visually shrinks to 68px, but the drag
           strip's start offset above is a compile-time constant that can't
           see that (the collapse toggles grid-template-columns directly,
           bypassing --sidebar-w) — match it via the same data-collapsed
           attribute the web app already toggles, so the boundary always
           lines up with the sidebar's actual visible edge (mirrors the
           identical fix already used for .main::before's ambient field). */
        html[data-aiworkspace-desktop] .shell[data-collapsed="true"] ~ #pv-titlebar-drag {
          inset-inline-start: 68px;
        }
        /* Pages with no sidebar at all (offline.html, the crash/recovery
           screen) shouldn't lose the left ~248px of drag area to a column
           that doesn't exist there — go full width instead. */
        html[data-aiworkspace-desktop]:not(:has(.shell)) #pv-titlebar-drag {
          inset-inline-start: 0;
        }
        /* Safety net: mark every genuinely interactive element no-drag,
           everywhere in the app, present and future — a drag region only
           ever wins hit-testing by covering an element with no explicit
           app-region of its own, so this closes the entire bug class (toast
           close buttons, modal/drawer close buttons, any future floating
           control) rather than requiring a new geometry carve-out for each
           one discovered. Cheap and side-effect-free: it only affects what
           OS-level drag-region hit-testing sees, never normal click/focus
           behavior. */
        html[data-aiworkspace-desktop] button,
        html[data-aiworkspace-desktop] a,
        html[data-aiworkspace-desktop] [role="button"],
        html[data-aiworkspace-desktop] input,
        html[data-aiworkspace-desktop] select,
        html[data-aiworkspace-desktop] textarea,
        html[data-aiworkspace-desktop] [data-sonner-toaster],
        html[data-aiworkspace-desktop] [data-close-button] {
          -webkit-app-region: no-drag;
          app-region: no-drag;
        }
        /* Native OS fullscreen: titleBarOverlay draws nothing and there's no
           window frame at all, so the offset bars above should sit flush at
           the true top again. Toggled by main.js via enter-full-screen/
           leave-full-screen (see the ipcRenderer listener below); pure-CSS
           :fullscreen can't see this because Electron's native fullscreen
           isn't the content Fullscreen API. */
        html.pv-fullscreen[data-aiworkspace-desktop] .mkt-nav,
        html.pv-fullscreen[data-aiworkspace-desktop] .pst-topbar,
        html.pv-fullscreen[data-aiworkspace-desktop] .lib-tabs,
        html.pv-fullscreen[data-aiworkspace-desktop] .admin-topbar {
          margin-top: 0;
          top: 0;
        }
        html.pv-fullscreen[dir="rtl"][data-aiworkspace-desktop] .sb-head-railed,
        html.pv-fullscreen[dir="rtl"][data-aiworkspace-desktop] .pst-sb-top,
        html.pv-fullscreen[dir="rtl"][data-aiworkspace-desktop] .feat-subsb-top,
        html.pv-fullscreen[dir="rtl"][data-aiworkspace-desktop] .cin-side-top,
        html.pv-fullscreen[dir="rtl"][data-aiworkspace-desktop] .com-side-top,
        html.pv-fullscreen[dir="rtl"][data-aiworkspace-desktop] .admin-brand {
          margin-top: 0;
        }
        html.pv-fullscreen[dir="rtl"][data-aiworkspace-desktop] .shell[data-collapsed="true"] .sb-head-railed {
          padding-block-start: 0;
        }
        html.pv-fullscreen[data-aiworkspace-desktop] .glb-close {
          top: max(14px, env(safe-area-inset-top));
        }
        html.pv-fullscreen[data-aiworkspace-desktop] .mkt-drawer {
          inset-block-start: 0;
        }
        html.pv-fullscreen #pv-titlebar-drag { display: none; }
      `;
      (document.head || document.documentElement).appendChild(style);
    }
    if (!document.getElementById("pv-titlebar-drag")) {
      const bar = document.createElement("div");
      bar.id = "pv-titlebar-drag";
      bar.setAttribute("aria-hidden", "true");
      (document.body || document.documentElement).appendChild(bar);
    }
  } catch (_) { /* DOM not ready / CSP — non-fatal, window still usable */ }
}

// Reports the page's resolved theme so main.js can match the native
// titleBarOverlay colors to it. ui-context.tsx reflects the resolved theme
// onto <html data-theme> on every change; watch that instead of trying to
// duplicate its light/dark/system resolution logic here.
let themeObserver = null;
function reportTheme() {
  try {
    const t = document.documentElement.getAttribute("data-theme");
    if (t === "light" || t === "dark") ipcRenderer.send("pv:theme", t);
  } catch (_) {}
}
function watchTheme() {
  if (themeObserver || !document.documentElement) return;
  reportTheme();
  try {
    themeObserver = new MutationObserver(reportTheme);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  } catch (_) {}
}

// Run as early as the document allows — an immediate attempt (covers a
// same-webContents navigation where documentElement already exists by the
// time this script runs), then readystatechange (fires as soon as the parser
// has built the DOM tree, well before DOMContentLoaded/first meaningful
// paint), then DOMContentLoaded as a final safety net. Both functions are
// idempotent (injectTitlebarChrome checks getElementById; watchTheme guards
// on themeObserver), so calling them multiple times is harmless.
function tryInit() {
  if (!document.documentElement) return;
  try { document.documentElement.setAttribute("data-aiworkspace-desktop", "1"); } catch (_) {}
  injectTitlebarChrome();
  watchTheme();
}
tryInit();
document.addEventListener("readystatechange", tryInit);
window.addEventListener("DOMContentLoaded", tryInit);

// Toggle the fullscreen class as soon as main.js reports the transition
// (rather than waiting for DOMContentLoaded — fullscreen can be entered any
// time, not just at load; main.js also resends the current state on every
// did-finish-load, so a reload-while-fullscreen or a state restored from a
// previous session both resync correctly once this listener is live).
try {
  ipcRenderer.on("pv:fullscreen", (_event, isFull) => {
    try { document.documentElement.classList.toggle("pv-fullscreen", !!isFull); } catch (_) {}
  });
} catch (_) { /* ipcRenderer unavailable — non-fatal */ }
