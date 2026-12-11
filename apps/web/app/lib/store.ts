"use client";

// Lightweight client-side stores backed by useSyncExternalStore.
//
// We deliberately don't reach for zustand / redux / jotai — the surface area
// is small and adding a runtime dep means another `npm install` layer in the
// frontend image. The pattern below is what zustand does internally: a
// module-level value + a Set of subscribers + a snapshot getter.
//
// Two stores live here:
//
//   usePrefs    — persisted to localStorage. Survives reload. Holds picks
//                 the user expects to keep across sessions (model, mode,
//                 sidebar collapsed).
//   useSession  — in-memory only. Survives intra-app navigation (/, /mcps,
//                 /spaces, …) so a draft message or a chosen connector chip
//                 doesn't get wiped when you tab away and back. Lost on a
//                 hard reload, which is the desired behaviour for a chat
//                 composer where reloading should give you a clean slate.
//
// Why not Context: Context re-renders every consumer on any change. A
// composer that updates draftText on every keystroke would force the
// entire sidebar tree to re-render. useSyncExternalStore + selector-style
// getters keeps each subscriber pinned to the slice it actually reads.

import { useSyncExternalStore } from "react";

// ─── usePrefs ────────────────────────────────────────────────────────────────
// Persisted user preferences. Reads localStorage once on first access.

export type Prefs = {
  model: string;
  mode: string;
  sidebarCollapsed: boolean;
  // Feature-page left rail (per-feature sub-sidebar) collapse + resize state.
  // Mirrors the main sidebar surface so users can shrink either independently
  // — handy on mid-size monitors where the 3-column feat-shell-3col is tight.
  subSidebarCollapsed: boolean;
  sidebarWidth: number;     // px; clamped 200..360 by setters
  subSidebarWidth: number;  // px; clamped 200..340 by setters
  // Right rail (Instructions / Files / Skills / Connectors panel on each
  // feature page). Same collapse+width pattern.
  railCollapsed: boolean;
  railWidth: number;        // px; clamped 260..480 by setters
};

const PREFS_DEFAULT: Prefs = {
  // Must be a CURRENTLY-SELECTABLE id. This was "opus-4.8" long after that model
  // was retired, so every user with no saved prefs booted pointed at a model that
  // is absent from TEXT_MODELS and from every PLAN_MODELS tier — unselectable and
  // ungrantable, resolvable only as a display name via findModelById's back-compat
  // path. qwen-3.7-flash is the free/anonymous default (it matches ANON_MODEL and
  // the backend's own hardcoded fallback), so it is the only safe default here.
  model: "qwen-3.7-flash",
  mode: "bedside",
  sidebarCollapsed: false,
  subSidebarCollapsed: false,
  sidebarWidth: 280,
  subSidebarWidth: 240,
  railCollapsed: false,
  railWidth: 340,
};

// Width bounds shared by the resize handles + the setters. Kept here so a
// future refactor that moves the drag logic can't drift.
const SIDEBAR_MIN = 200, SIDEBAR_MAX = 360;
const SUBSIDEBAR_MIN = 200, SUBSIDEBAR_MAX = 340;
const RAIL_MIN = 260, RAIL_MAX = 480;
function clampN(v: number, lo: number, hi: number) { return Math.max(lo, Math.min(hi, v)); }

const PREFS_KEY = "aiworkspace:prefs";

// Validate each field after parse so a corrupt or tampered localStorage
// entry can't push `sidebarWidth: "oops"` into clamp() math. Anything
// that fails its type guard falls back to the default for that key only,
// not a wholesale reset of the user's saved prefs.
function readPrefs(): Prefs {
  if (typeof window === "undefined") return PREFS_DEFAULT;
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return PREFS_DEFAULT;
    const parsed = JSON.parse(raw) as Partial<Prefs>;
    const out: Prefs = { ...PREFS_DEFAULT };
    if (typeof parsed.model === "string") out.model = parsed.model;
    if (typeof parsed.mode === "string") out.mode = parsed.mode;
    if (typeof parsed.sidebarCollapsed === "boolean") out.sidebarCollapsed = parsed.sidebarCollapsed;
    if (typeof parsed.subSidebarCollapsed === "boolean") out.subSidebarCollapsed = parsed.subSidebarCollapsed;
    if (typeof parsed.railCollapsed === "boolean") out.railCollapsed = parsed.railCollapsed;
    if (typeof parsed.sidebarWidth === "number" && Number.isFinite(parsed.sidebarWidth)) {
      out.sidebarWidth = clampN(parsed.sidebarWidth, SIDEBAR_MIN, SIDEBAR_MAX);
    }
    if (typeof parsed.subSidebarWidth === "number" && Number.isFinite(parsed.subSidebarWidth)) {
      out.subSidebarWidth = clampN(parsed.subSidebarWidth, SUBSIDEBAR_MIN, SUBSIDEBAR_MAX);
    }
    if (typeof parsed.railWidth === "number" && Number.isFinite(parsed.railWidth)) {
      out.railWidth = clampN(parsed.railWidth, RAIL_MIN, RAIL_MAX);
    }
    return out;
  } catch {
    return PREFS_DEFAULT;
  }
}

function createPrefsStore() {
  // Hydrate eagerly on the client so the very first `get()` returns the
  // saved state. NOTE: this does NOT make the client and server snapshots
  // agree — getServerSnapshot() still returns PREFS_DEFAULT, so a user with
  // non-default saved prefs gets a one-frame divergence (the SSR/hydration
  // pass paints defaults, then re-renders to the saved value). What eager
  // hydration buys us is suppressing the React hydration *error* (and the
  // extra forced double-render of lazy-hydration), NOT eliminating that
  // visible flash. Consumers that must avoid the flash (e.g. sidebar width)
  // should set the value before first paint via a blocking inline script /
  // CSS var, or gate on a mounted flag — see AppShell / ui-context.
  let state: Prefs = (typeof window !== "undefined") ? readPrefs() : PREFS_DEFAULT;
  const listeners = new Set<() => void>();

  // Multi-tab sync: when another tab writes our key, re-read and notify.
  // Without this, tab A's `prefs.set()` is invisible to tab B until
  // reload, and tab B's next `prefs.set()` clobbers A's value because
  // it writes its stale in-memory snapshot. Wraps in `typeof window`
  // guard so SSR doesn't crash on `addEventListener`.
  if (typeof window !== "undefined") {
    window.addEventListener("storage", (e) => {
      if (e.key !== PREFS_KEY) return;
      state = readPrefs();
      listeners.forEach((l) => l());
    });
  }

  function get(): Prefs {
    return state;
  }

  function set(patch: Partial<Prefs>) {
    state = { ...state, ...patch };
    if (typeof window !== "undefined") {
      try { window.localStorage.setItem(PREFS_KEY, JSON.stringify(state)); } catch {}
    }
    listeners.forEach((l) => l());
  }

  // Reset to defaults — used by signOut so a logged-out user doesn't
  // inherit the previous user's draft text / connector picks / sidebar
  // sizes on the same tab.
  //
  // We WRITE PREFS_DEFAULT via setItem rather than removeItem so the
  // cross-tab contract is explicit: the storage listener (above) re-reads
  // on any change to PREFS_KEY and cannot distinguish a 'removed' key from a
  // 'written' one — either way it lands on PREFS_DEFAULT via readPrefs().
  // Writing the defaults makes both this tab and other tabs converge on the
  // exact same parsed state (no missing-key edge case) and keeps the stored
  // value present so a subsequent set() merges into a known baseline. Today
  // the sole caller is sign-out (where reverting other tabs to defaults is
  // intended); any future non-logout caller would still revert other tabs,
  // so route logout-specific broadcasts through a dedicated key if that's
  // ever undesirable.
  function reset() {
    state = { ...PREFS_DEFAULT };
    if (typeof window !== "undefined") {
      try { window.localStorage.setItem(PREFS_KEY, JSON.stringify(state)); } catch {}
    }
    listeners.forEach((l) => l());
  }

  function subscribe(l: () => void) {
    listeners.add(l);
    return () => { listeners.delete(l); };
  }

  // Server snapshot: SSR can't read localStorage so it always returns
  // defaults. This is used for the SSR HTML *and* the initial client
  // hydration pass, after which useSyncExternalStore re-renders with
  // get() (the eagerly-hydrated, possibly-non-default state). That
  // divergence is intentional and tolerated silently by React — but it
  // is the source of the first-paint flash for non-default prefs.
  function getServerSnapshot(): Prefs { return PREFS_DEFAULT; }

  return { get, set, reset, subscribe, getServerSnapshot };
}

const prefsStore = createPrefsStore();

export function usePrefs(): Prefs {
  return useSyncExternalStore(prefsStore.subscribe, prefsStore.get, prefsStore.getServerSnapshot);
}

export const prefs = {
  setModel: (m: string) => prefsStore.set({ model: m }),
  setMode: (m: string) => prefsStore.set({ mode: m }),
  setSidebarCollapsed: (v: boolean) => prefsStore.set({ sidebarCollapsed: v }),
  toggleSidebar: () => prefsStore.set({ sidebarCollapsed: !prefsStore.get().sidebarCollapsed }),
  setSubSidebarCollapsed: (v: boolean) => prefsStore.set({ subSidebarCollapsed: v }),
  toggleSubSidebar: () => prefsStore.set({ subSidebarCollapsed: !prefsStore.get().subSidebarCollapsed }),
  setSidebarWidth: (v: number) => prefsStore.set({ sidebarWidth: clampN(v, SIDEBAR_MIN, SIDEBAR_MAX) }),
  setSubSidebarWidth: (v: number) => prefsStore.set({ subSidebarWidth: clampN(v, SUBSIDEBAR_MIN, SUBSIDEBAR_MAX) }),
  setRailCollapsed: (v: boolean) => prefsStore.set({ railCollapsed: v }),
  toggleRail: () => prefsStore.set({ railCollapsed: !prefsStore.get().railCollapsed }),
  setRailWidth: (v: number) => prefsStore.set({ railWidth: clampN(v, RAIL_MIN, RAIL_MAX) }),
  reset: () => prefsStore.reset(),
};

export const PREFS_BOUNDS = {
  sidebar:    { min: SIDEBAR_MIN,    max: SIDEBAR_MAX },
  subSidebar: { min: SUBSIDEBAR_MIN, max: SUBSIDEBAR_MAX },
  rail:       { min: RAIL_MIN,       max: RAIL_MAX },
};

// ─── useSession ──────────────────────────────────────────────────────────────
// In-memory session state. Survives page navigation, lost on reload.

export type Session = {
  draftText: string;
  activeSpaceId: string;
};

const SESSION_DEFAULT: Session = {
  draftText: "",
  activeSpaceId: "",
};

function createSessionStore() {
  let state: Session = SESSION_DEFAULT;
  const listeners = new Set<() => void>();

  function get(): Session { return state; }

  function set(patch: Partial<Session>) {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  }

  function subscribe(l: () => void) {
    listeners.add(l);
    return () => { listeners.delete(l); };
  }

  function getServerSnapshot(): Session { return SESSION_DEFAULT; }

  return { get, set, subscribe, getServerSnapshot };
}

const sessionStore = createSessionStore();

export function useSession(): Session {
  return useSyncExternalStore(sessionStore.subscribe, sessionStore.get, sessionStore.getServerSnapshot);
}

export const session = {
  // Live read of the current draft. Use this (NOT a captured `value` closure)
  // in async error-recovery paths: send() clears the store draft before the
  // network call resolves, so a stale closure read would mis-decide whether to
  // restore the typed text. `getDraft().trim()` always reflects the latest
  // store state. (The `session` export has no generic `get`, so consumers
  // must go through this helper rather than `session.get?.().draftText`.)
  getDraft: () => sessionStore.get().draftText,
  setDraftText: (v: string) => sessionStore.set({ draftText: v }),
  setActiveSpaceId: (id: string) => sessionStore.set({ activeSpaceId: id }),
  // Helpers used when starting/loading a chat — space is per-conversation,
  // draft is per-tab so we keep that and only reset the conversation-scoped bits.
  resetForNewChat: () => sessionStore.set({
    activeSpaceId: "",
  }),
  // Full clear — used by "New" button after a send.
  clearDraft: () => sessionStore.set({ draftText: "" }),
};
