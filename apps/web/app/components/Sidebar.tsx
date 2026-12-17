"use client";

import Link from "next/link";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { I, FEATURE_ICONS } from "../icons";
import { useAuth } from "../lib/auth-context";
import { useUI } from "../lib/ui-context";
import { chats as chatsApi, type Chat } from "../lib/api";
import { Modal } from "./Modal";

// warmFeatureChunk prefetches a feature studio's heavy lazy chunk (+ its CSS,
// imported at the top of each studio module) on hover/focus of its sidebar link,
// so the click navigates into an already-downloaded studio instead of stalling
// on a cold next/dynamic import after the route shell paints. It uses the SAME
// import specifiers apps/web/app/features/[slug]/page.tsx uses for next/dynamic,
// so webpack dedupes to the identical async chunk (the "../features/[slug]/…"
// cross-folder path is already proven in GalleryView.tsx's deckPdf/deckExport
// imports). Fire-and-forget: a failed prefetch is a no-op — the route's own
// dynamic() import just re-fetches on navigation. Behavior is unchanged; only
// WHEN the chunk downloads moves earlier (on intent).
function warmFeatureChunk(slug: string): void {
  switch (slug) {
    case "presentation": void import("../features/[slug]/PresentationStudio").catch(() => {}); break;
  }
}

// Sidebar — the CHAT-section sidebar (mounted by AppShell on chat-family routes).
//
// Top section: brand + collapse toggle, New chat button, primary nav
// (Projects, History, Connectors).
// Bottom: a single account chip. Clicking it opens a Claude-style popover
// floating above with Appearance / Language / Settings / Plans / Logout
// rows. Two nested sub-popovers (Appearance, Language) flyout to the side.
export function Sidebar({
  onResize,
  onMobileClose,
}: {
  onResize?: (px: number) => void;
  onMobileClose?: () => void;
} = {}) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, loading: authLoading } = useAuth();
  // Logged-out: the FULL nav is shown but every click is intercepted → /login
  // (the whole sidebar acts as a sign-in prompt). authLoading guards against
  // intercepting a signed-in user's clicks during the brief auth resolve.
  const anon = !authLoading && !user;
  // The account menu lives in the sidebar foot (SidebarAccount) and now carries
  // Appearance + Language again (the top navbar was removed). Here we need the
  // collapse toggle + strings + locale for the feature-switcher labels.
  const { collapsed, toggleCollapsed, s, locale } = useUI();
  const ar = locale === "ar";
  // Studio nav labels, hoisted so each row can reuse the SAME string for its
  // visible <span class="lbl"> AND its aria-label. In the collapsed rail
  // dashboard.css:292 sets `.lbl { display: none }`, which drops the label out
  // of the accessibility tree; with the icon span aria-hidden the row would
  // otherwise announce as a bare "link". The aria-label keeps the name alive in
  // the rail, and `title` (rail-only — see below) restores the hover tooltip.
  //
  // NOTE: the Image and Presentation rows were renamed to "… Studio" so both
  // studio rows read as one family. This IS a visible product-copy change to
  // the primary nav, not just an a11y tweak.
  const studioLabels = {
    image: ar ? "استوديو الصور" : "Image Studio",
    presentation: ar ? "استوديو العروض التقديمية" : "Presentation Studio",
    cinema: ar ? "استوديو السينما" : "Cinema Studio",
  };
  // Same treatment for the Artifacts library row below (visible label +
  // aria-label + collapsed-rail tooltip all read from one string).
  const artifactsLabel = ar ? "الأعمال" : "Artifacts";
  // Drag-to-resize: while a pointer is active on the handle we listen
  // for window-level move/up events. Width is updated through the
  // parent's onResize so it persists via the prefs store.
  //
  // Round 26: Switched from MouseEvent to PointerEvent so pen / touch
  // / stylus users on tablets can drag too. Also snapshot the document
  // dir at drag-start instead of reading it on every pointermove —
  // dir doesn't change mid-drag.
  const draggingRef = useRef(false);
  const ltrRef = useRef(true);
  useEffect(() => {
    if (!onResize) return;
    const resize = onResize;
    function onMove(e: PointerEvent) {
      if (!draggingRef.current) return;
      const x = ltrRef.current ? e.clientX : (window.innerWidth - e.clientX);
      resize(x);
    }
    function onUp() {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [onResize]);

  function startNewChat() {
    // Close the mobile drawer first — New chat navigates to the SAME pathname
    // (only the query string changes), so AppShell's close-on-pathname effect
    // never fires and the overlay would otherwise stay over the chat.
    onMobileClose?.();
    // Always navigate to / with a nonce param so the Dashboard effect
    // re-fires and clears chatId + messages, whether we were on /,
    // /?c=<id>, or another route. The nonce also prevents Next.js from
    // skipping the route change when we're already on /.
    router.push(`/?n=${Date.now()}`);
  }

  return (
    <aside className="sidebar" aria-label={s.sidebarLabel}>
      {/* Mobile drawer close handle — sits on the drawer's inner edge (CSS hides
          it on desktop). The drawer now opens full-height over the navbar, so
          its burger is covered; this is the in-drawer close affordance. */}
      <button
        type="button"
        className="sb-mobile-close"
        onClick={onMobileClose}
        aria-label={s.collapseSidebar}
        title={s.collapseSidebar}
      >
        {I.x}
      </button>
      {/* Brand icon + "Poly AI Assistant" wordmark (links home) + the collapse toggle. */}
      <div className="sb-head sb-head-railed">
        <Link href="/" className="sb-brand-link" aria-label="Poly AI Assistant">
          <img src="/aiworkspace-icon.png" alt="" aria-hidden="true" className="sb-brand-icon" />
          <span className="sb-wordmark">Poly AI Assistant</span>
        </Link>
        {/* The label has to FLIP with state — once the rail is collapsed this
            button expands, so a static "Collapse sidebar" name lies to screen
            readers. aria-expanded exposes the rail's current state. Same
            pattern as FeatureSubSidebar.tsx's collapse toggle. */}
        <button
          className="sb-collapse"
          onClick={toggleCollapsed}
          aria-label={collapsed ? s.expandSidebar : s.collapseSidebar}
          aria-expanded={!collapsed}
        >
          {I.sidebar}
        </button>
      </div>
      {/* Drag-to-resize handle pinned to the inline-end edge of the
          sidebar. Becomes invisible at mobile breakpoints (CSS hides
          it). tabIndex=0 + arrow-key handler satisfies ARIA APG
          separator pattern so keyboard users can resize too. */}
      {onResize && (
        <div
          className="sidebar-resize"
          role="separator"
          aria-orientation="vertical"
          aria-label={s.resizeSidebar}
          tabIndex={0}
          onPointerDown={(e) => {
            e.preventDefault();
            // Snapshot dir once per drag (doesn't change mid-drag) so
            // we don't re-read documentElement.getAttribute on every
            // 60-120 Hz pointermove.
            ltrRef.current = document.documentElement.getAttribute("dir") !== "rtl";
            draggingRef.current = true;
            document.body.style.cursor = "col-resize";
            document.body.style.userSelect = "none";
          }}
          onKeyDown={(e) => {
            // Arrow keys nudge the sidebar 8 px per press; Shift+arrow
            // jumps 32 px for fast adjustment. Matches the resize step
            // common in DAW-style UIs. Width derives from the current
            // sidebar offsetWidth so the keyboard interaction is
            // independent of pointer state.
            const sb = (e.currentTarget.parentElement as HTMLElement | null);
            if (!sb) return;
            const ltr = document.documentElement.getAttribute("dir") !== "rtl";
            const step = e.shiftKey ? 32 : 8;
            const sign = (e.key === (ltr ? "ArrowRight" : "ArrowLeft")) ? 1
              : (e.key === (ltr ? "ArrowLeft" : "ArrowRight")) ? -1
              : 0;
            if (sign === 0) return;
            e.preventDefault();
            const next = sb.offsetWidth + sign * step;
            onResize(next);
          }}
        />
      )}

      {/* Logged-out visitors see the FULL nav, but a click on ANYTHING here is
          intercepted in the capture phase and sent to /login — the whole
          sidebar acts as a sign-in prompt (the actual Sign in button lives in
          the foot). preventDefault stops Link navigation; stopPropagation stops
          the item's own onClick (New chat / feature toggle / history row). */}
      <div
        className="sb-body"
        onClickCapture={(e) => {
          if (!anon) return;
          e.preventDefault();
          e.stopPropagation();
          onMobileClose?.();
          router.push("/login");
        }}
      >
        <button className="sb-new" type="button" title={s.newChat} onClick={startNewChat}>
          {I.plus}
          <span className="lbl">{s.newChat}</span>
        </button>

        {/* Feature switcher — Image / Presentation (Chat is this home
            page). Replaces the removed top navbar's product tabs. */}
        <Link href="/features/image" className="sb-row" data-active={pathname?.startsWith("/features/image") ?? false} style={{ textDecoration: "none" }} title={collapsed ? studioLabels.image : undefined} aria-label={studioLabels.image}>
          <span className="sb-row-ico" aria-hidden="true">{FEATURE_ICONS.image}</span>
          <span className="lbl">{studioLabels.image}</span>
        </Link>
        <Link href="/features/presentation" className="sb-row" data-active={pathname?.startsWith("/features/presentation") ?? false} style={{ textDecoration: "none" }} title={collapsed ? studioLabels.presentation : undefined} aria-label={studioLabels.presentation} onMouseEnter={() => warmFeatureChunk("presentation")} onFocus={() => warmFeatureChunk("presentation")}>
          <span className="sb-row-ico" aria-hidden="true">{FEATURE_ICONS.presentation}</span>
          <span className="lbl">{studioLabels.presentation}</span>
        </Link>
        <Link href="/features/cinema" className="sb-row" data-active={pathname?.startsWith("/features/cinema") ?? false} style={{ textDecoration: "none" }} title={collapsed ? studioLabels.cinema : undefined} aria-label={studioLabels.cinema}>
          <span className="sb-row-ico" aria-hidden="true">{FEATURE_ICONS.cinema}</span>
          <span className="lbl">{studioLabels.cinema}</span>
        </Link>
        <div className="sb-nav-sep" aria-hidden="true" />

        <Link
          href="/projects"
          className="sb-row"
          data-active={pathname?.startsWith("/projects") ?? false}
          style={{ textDecoration: "none" }}
          title={collapsed ? s.projectsHeader : undefined}
          aria-label={s.projectsHeader}
        >
          {I.folder}
          <span className="lbl">{s.projectsHeader}</span>
          <span className="trail-chev">{I.chevR}</span>
        </Link>

        {/* Artifacts library (/artifacts) — every saved model-built deliverable
            (interactive visual, graphic, document, code file). Same row markup,
            icon convention and prefix-based active state as Projects above. The
            label is localized inline (there is no i18n key for it yet) and is
            reused as the aria-label + rail tooltip, because dashboard.css hides
            .lbl in the collapsed rail — without aria-label the row would
            announce as a bare "link" (see the studioLabels note above). */}
        <Link
          href="/artifacts"
          className="sb-row"
          data-active={pathname?.startsWith("/artifacts") ?? false}
          style={{ textDecoration: "none" }}
          title={collapsed ? artifactsLabel : undefined}
          aria-label={artifactsLabel}
        >
          {I.features}
          <span className="lbl">{artifactsLabel}</span>
          <span className="trail-chev">{I.chevR}</span>
        </Link>

        {/* The Features section + the account foot moved to the NavRail. */}

        <HistorySection label={s.recent} feature="general" onMobileClose={onMobileClose} />
      </div>

      {/* Account menu foot — only when signed in. */}
      <SidebarAccount />
    </aside>
  );
}

// ─── Sidebar account foot ─────────────────────────────────────────────────
// The account chip + popover, pinned to the bottom of ANY section sidebar
// (chat / image / presentation). Renders nothing for logged-out
// visitors — the sidebar itself stays visible, only the account menu hides.
export function SidebarAccount({ compact }: { compact?: boolean } = {}) {
  const { user, signOut } = useAuth();
  const router = useRouter();
  const { s } = useUI();
  // Logged out: the account chip is replaced by a "Sign in →" row in the foot of
  // EVERY section sidebar (home / image / presentation).
  if (!user) {
    return (
      <div className="sb-foot">
        <Link href="/login" className="sb-signin" title={s.signInCta} aria-label={s.signInCta}>
          <span className="sb-signin-ico" aria-hidden="true">{I.logout}</span>
          {!compact && <span className="sb-signin-lbl">{s.signInCta}</span>}
          {!compact && <span className="trail-chev">{I.chevR}</span>}
        </Link>
      </div>
    );
  }
  const displayName = user.displayName || user.email?.split("@")[0] || s.user;
  const initials = (user.displayName || user.email || "AR")
    .split(/\s+|@/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("") || "AR";
  return (
    <div className="sb-foot">
      <AccountChip
        compact={compact}
        displayName={displayName}
        initials={initials}
        plan={user.plan}
        email={user.email}
        isAdmin={user.isAdmin}
        s={s}
        onSignOut={async () => { await signOut(); router.replace("/login"); }}
      />
    </div>
  );
}

// ─── History section (inline, Claude-style) ───────────────────────────────
// Inline beneath the primary nav rows; each row prefixed with a chat icon
// and a 3-dot overflow menu (Rename / Delete) so the affordances match the
// feature-page sub-sidebar (see FeatureSubSidebar.tsx).
function HistorySection({ label, feature, onMobileClose }: { label: string; feature?: string; onMobileClose?: () => void }) {
  const router = useRouter();
  const { user } = useAuth();
  const { s, locale } = useUI();
  const [items, setItems] = useState<Chat[]>([]);
  const [loading, setLoading] = useState(false);
  const [menuOpenId, setMenuOpenId] = useState<string>("");
  // The per-row overflow menu (Rename / Delete) is portaled to <body> so it
  // escapes the .sb-body scroll container's overflow clip — a menu opened on the
  // last / bottom row of a long list was previously cut off instead of floating
  // above the chrome. We anchor it to the trigger button's viewport rect,
  // mirroring the AccountChip.position() pattern in this same file.
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({});
  const [mounted, setMounted] = useState(false);
  const menuBtnRef = useRef<HTMLButtonElement | null>(null);
  const [renaming, setRenaming] = useState<Chat | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [savingRename, setSavingRename] = useState(false);
  // Deletion is permanent + server-side; gate it behind a confirm Modal so a
  // stray tap in the small 3-dot menu can't destroy a conversation.
  const [confirmingDelete, setConfirmingDelete] = useState<Chat | null>(null);
  const [deleting, setDeleting] = useState(false);
  // Surface a failed server-side delete inside the confirm modal instead of
  // silently closing it — otherwise the row reappears (rollback) with no
  // explanation and the user assumes the chat was deleted.
  const [deleteError, setDeleteError] = useState(false);
  // How many history rows to render. Starts at 40 and grows in 40-row pages
  // via the "Show more" control so users with long histories can still reach
  // older conversations from the dashboard sidebar (previously hard-capped).
  const [visibleCount, setVisibleCount] = useState(40);
  // History list collapse toggle (click the "History" header). Persisted so the
  // choice survives reloads; shared key with the feature sub-sidebar's history.
  const [historyExpanded, setHistoryExpanded] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    return window.localStorage.getItem("aiworkspace:history-collapsed") !== "1";
  });
  function toggleHistory() {
    setHistoryExpanded((v) => {
      const next = !v;
      try { window.localStorage.setItem("aiworkspace:history-collapsed", next ? "0" : "1"); } catch { /* ignore */ }
      return next;
    });
  }

  // Read the current chat id from the URL search params. Using the
  // useSearchParams() hook (instead of window.location) means we also
  // pick up history.replaceState() updates — the chat-stream code stamps
  // ?c=<id> via replaceState so the URL never re-renders the route,
  // but the param hook still observes the change. Closes the bug where
  // a fresh chat created from the home composer never highlighted the
  // active row in the sidebar history list.
  const searchParams = useSearchParams();
  const activeChatId = searchParams?.get("c") || "";

  // Refetch on mount (once per user/feature) and whenever a new chat is
  // created. Skip the call entirely for anonymous users — /api/chats
  // requires auth.
  //
  // Round 28: previously this effect also depended on `pathname`, which
  // re-fired the GET /api/chats round-trip on EVERY in-app navigation even
  // though the sidebar persists across routes (rendered by AppShell) and the
  // list contents almost never differ. The list only actually changes on:
  //   • create — surfaced immediately by the "aiworkspace:chat-created" window
  //     event the streamer dispatches after stamping ?c=<id> via
  //     history.replaceState (no real navigation, so pathname wouldn't have
  //     caught it anyway);
  //   • delete / rename — already applied to `items` locally/optimistically.
  // So `pathname` only added redundant refetches with no data benefit; it's
  // dropped from the deps. The "aiworkspace:chat-created" listener below keeps
  // just-created chats appearing instantly.
  useEffect(() => {
    if (!user) { setItems([]); return; }
    let cancelled = false;
    const refetch = () => {
      setLoading(true);
      chatsApi.list(feature)
        .then((list) => {
          if (cancelled) return;
          setItems(list);
          // A wholesale refetch can drop the row whose overflow menu /
          // rename modal is open; reconcile those against the new list so
          // we don't leave a menu targeting a row that no longer exists.
          setMenuOpenId((cur) => (cur && list.some((c) => c.id === cur) ? cur : ""));
          setRenaming((cur) => (cur && list.some((c) => c.id === cur.id) ? cur : null));
        })
        .catch(() => { if (!cancelled) setItems([]); })
        .finally(() => { if (!cancelled) setLoading(false); });
    };
    refetch();
    const onChatCreated = () => refetch();
    if (typeof window !== "undefined") {
      window.addEventListener("aiworkspace:chat-created", onChatCreated);
    }
    return () => {
      cancelled = true;
      if (typeof window !== "undefined") {
        window.removeEventListener("aiworkspace:chat-created", onChatCreated);
      }
    };
  }, [user, feature]);

  // Close the overflow menu on outside click / Escape.
  useEffect(() => {
    if (!menuOpenId) return;
    function onDoc(e: MouseEvent) {
      const t = e.target as HTMLElement;
      if (!t.closest?.(".sb-history-row-menu") && !t.closest?.(".sb-history-menu-btn")) {
        setMenuOpenId("");
      }
    }
    function onKey(e: KeyboardEvent) { if (e.key === "Escape") setMenuOpenId(""); }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpenId]);

  // createPortal needs document.body, which isn't available during SSR.
  // Render-gate the portaled row menu until after first client mount.
  useEffect(() => { setMounted(true); }, []);

  // Position the portaled row menu off the trigger button's viewport rect.
  // Opens downward by default (matching the old absolute layout), flipping to
  // open upward when there isn't room below the trigger. Aligns the menu's
  // inline-end edge to the button's inline-end edge, clamped fully on-screen
  // (RTL-aware). Physical top/bottom/left/right and the logical inset resets are
  // all set explicitly so the inline style fully overrides the stylesheet's
  // `position:absolute; top:calc(100% + 4px); inset-inline-end:0`.
  function positionRowMenu(btn: HTMLElement) {
    const r = btn.getBoundingClientRect();
    const dir = document.documentElement.dir === "rtl" ? "rtl" : "ltr";
    const width = 160; // .sb-history-row-menu min-width
    const estHeight = 100; // ~2 rows; only used to decide the up/down flip
    const spaceBelow = window.innerHeight - r.bottom;
    const openUp = spaceBelow < estHeight + 8 && r.top > spaceBelow;
    const style: React.CSSProperties = {
      position: "fixed",
      zIndex: 70,
      insetInlineStart: "auto",
      insetInlineEnd: "auto",
      top: openUp ? "auto" : Math.round(r.bottom + 4),
      bottom: openUp ? Math.round(window.innerHeight - r.top + 4) : "auto",
    };
    if (dir === "rtl") {
      style.left = Math.round(Math.max(8, Math.min(r.left, window.innerWidth - width - 8)));
      style.right = "auto";
    } else {
      style.right = Math.round(Math.max(8, Math.min(window.innerWidth - r.right, window.innerWidth - width - 8)));
      style.left = "auto";
    }
    setMenuStyle(style);
  }

  // Keep the portaled (position:fixed) menu glued to its trigger while the
  // sidebar body scrolls or the window resizes — otherwise it would detach from
  // the row it belongs to.
  useEffect(() => {
    if (!menuOpenId) return;
    function reposition() {
      if (menuBtnRef.current) positionRowMenu(menuBtnRef.current);
    }
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => {
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [menuOpenId]);

  function openDelete(c: Chat) {
    setMenuOpenId("");
    setConfirmingDelete(c);
  }
  async function removeChat(id: string) {
    setMenuOpenId("");
    // Capture both the row AND its original index so a failed delete
    // can put the row back where the user dragged-or-typed it to,
    // not at the top of the list. The previous version prepended on
    // rollback, which silently re-ordered the user's chat history.
    let removed: Chat | undefined;
    let removedIdx = -1;
    setItems((cur) => {
      removedIdx = cur.findIndex((c) => c.id === id);
      removed = removedIdx >= 0 ? cur[removedIdx] : undefined;
      return cur.filter((c) => c.id !== id);
    });
    try {
      await chatsApi.remove(id);
      // The row already vanished optimistically above, so the toast is NOT
      // repeating what the user can see — it is the only signal that the delete
      // actually reached the server (until this resolves, a failure could still
      // put the row back). Deliberately no undo action: the backend soft-deletes
      // (chats.deleted_at, migration 012) but exposes no restore route
      // (chats.go Register: list/get/create/patch/delete/messages/active-leaf
      // only), so an Undo button would have nothing to call.
      toast.success(locale === "ar" ? "تم حذف المحادثة" : "Chat deleted");
      if (id === activeChatId) router.push("/");
    } catch (err) {
      if (removed) {
        const r = removed;
        const idx = removedIdx;
        setItems((cur) => {
          if (cur.some((c) => c.id === r.id)) return cur;
          const next = cur.slice();
          // clamp index in case the list shrunk further while we
          // were awaiting the failed network call.
          next.splice(Math.min(idx, next.length), 0, r);
          return next;
        });
      }
      // Re-throw so the confirm modal can keep itself open and report the
      // failure rather than closing as if the delete succeeded.
      throw err;
    }
  }
  async function confirmDelete() {
    const c = confirmingDelete;
    if (!c || deleting) return;
    setDeleting(true);
    setDeleteError(false);
    try {
      await removeChat(c.id);
      setConfirmingDelete(null);
    } catch {
      // Keep the modal open and surface an error so the user knows the
      // chat was NOT deleted and can retry.
      setDeleteError(true);
    } finally {
      setDeleting(false);
    }
  }

  function openRename(c: Chat) {
    setMenuOpenId("");
    setRenaming(c);
    setRenameDraft(c.title || "");
  }
  async function submitRename() {
    if (!renaming || savingRename) return;
    const title = renameDraft.trim();
    if (!title || title === renaming.title) { setRenaming(null); return; }
    setSavingRename(true);
    const id = renaming.id;
    try {
      const updated = await chatsApi.rename(id, title);
      setItems((cur) => cur.map((c) => (c.id === id ? { ...c, title: updated.title } : c)));
      setRenaming(null);
    } catch {
      // Leave the modal open so the user can retry — but SAY it failed. Without
      // this the modal just sat there with the typed title still in it, which is
      // indistinguishable from "my click didn't register". No success toast: the
      // modal closing and the row's title changing is the confirmation.
      toast.error(locale === "ar" ? "تعذّر تغيير اسم المحادثة. حاول مجددًا." : "Couldn't rename the chat. Please try again.");
    } finally {
      setSavingRename(false);
    }
  }

  if (!user) {
    return (
      <div className="sb-row" style={{ opacity: 0.6, cursor: "not-allowed" }}>
        {I.history}
        <span className="lbl">{label}</span>
      </div>
    );
  }

  return (
    <div className="sb-history" data-expanded={historyExpanded}>
      <button
        type="button"
        className="sb-section-label sb-sec-toggle"
        onClick={toggleHistory}
        aria-expanded={historyExpanded}
      >
        <span>{label}</span>
        <span className="sb-sec-chev" aria-hidden="true">{I.chevR}</span>
      </button>
      {!historyExpanded ? null : loading && items.length === 0 ? (
        <div className="sb-history-empty">{s.loadingChats}</div>
      ) : items.length === 0 ? (
        <div className="sb-history-empty">{s.noChatsYet}</div>
      ) : (
        <>
        <ul className="sb-history-list">
          {items.slice(0, visibleCount).map((c) => (
            <li key={c.id} className="sb-history-li">
              <button
                type="button"
                className="sb-history-item"
                data-active={c.id === activeChatId}
                onClick={() => { onMobileClose?.(); router.push(`/?c=${encodeURIComponent(c.id)}`); }}
                title={c.title || s.untitledChat}
              >
                <span className="sb-history-icon" aria-hidden="true">{I.chatBubble}</span>
                <span className="sb-history-title">{c.title || s.untitledChat}</span>
              </button>
              <button
                type="button"
                className="sb-history-menu-btn"
                aria-label={s.chatOptions}
                title={s.more}
                onClick={(e) => {
                  e.stopPropagation();
                  if (menuOpenId === c.id) {
                    setMenuOpenId("");
                  } else {
                    menuBtnRef.current = e.currentTarget;
                    positionRowMenu(e.currentTarget);
                    setMenuOpenId(c.id);
                  }
                }}
              >
                {I.dotsV}
              </button>
              {menuOpenId === c.id && mounted && createPortal(
                <div
                  className="sb-history-row-menu"
                  role="menu"
                  style={menuStyle}
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    className="sb-history-row-menu-item"
                    onClick={() => openRename(c)}
                  >
                    {I.edit}
                    <span>{s.rename}</span>
                  </button>
                  <button
                    type="button"
                    className="sb-history-row-menu-item is-danger"
                    onClick={() => openDelete(c)}
                  >
                    {I.trash}
                    <span>{s.delete}</span>
                  </button>
                </div>,
                document.body
              )}
            </li>
          ))}
        </ul>
        {items.length > visibleCount && (
          <button
            type="button"
            className="sb-history-more"
            onClick={() => setVisibleCount((n) => n + 40)}
          >
            {locale === "ar" ? "عرض المزيد" : "Show more"}
          </button>
        )}
        </>
      )}

      <Modal
        open={renaming !== null}
        onClose={() => setRenaming(null)}
        title={s.renameChat}
        width={420}
      >
        <input
          type="text"
          className="feat-modal-input"
          placeholder={s.chatTitle}
          value={renameDraft}
          onChange={(e) => setRenameDraft(e.target.value)}
          onKeyDown={(e) => {
            // Guard against IME composition: `isComposing` alone is fragile on
            // Safari/older IME stacks where the Enter committing a CJK/accent
            // candidate fires with isComposing===false but keyCode===229. Check
            // both so we don't submit a half-composed chat title.
            const ne = e.nativeEvent as unknown as { isComposing?: boolean; keyCode?: number };
            if (e.key === "Enter" && !ne.isComposing && ne.keyCode !== 229) {
              e.preventDefault();
              submitRename();
            }
          }}
          autoFocus
        />
        <div className="feat-modal-foot">
          <button
            type="button"
            className="feat-btn-secondary"
            onClick={() => setRenaming(null)}
            disabled={savingRename}
          >{s.cancel}</button>
          <button
            type="button"
            className="feat-btn-primary"
            onClick={submitRename}
            disabled={savingRename || !renameDraft.trim()}
          >{savingRename ? s.saving : s.save}</button>
        </div>
      </Modal>

      <Modal
        open={confirmingDelete !== null}
        onClose={() => { if (!deleting) { setConfirmingDelete(null); setDeleteError(false); } }}
        title={locale === "ar" ? "حذف المحادثة" : "Delete chat"}
        width={420}
      >
        <p style={{ margin: 0, color: "var(--muted)", fontSize: 14, lineHeight: 1.5 }}>
          {locale === "ar"
            ? `سيتم حذف "${confirmingDelete?.title || s.untitledChat}" نهائيًا. لا يمكن التراجع عن هذا الإجراء.`
            : `"${confirmingDelete?.title || s.untitledChat}" will be permanently deleted. This can't be undone.`}
        </p>
        {deleteError && (
          <p role="alert" style={{ margin: "12px 0 0", color: "var(--error)", fontSize: 13, lineHeight: 1.5 }}>
            {locale === "ar"
              ? "تعذّر حذف المحادثة. يرجى المحاولة مرة أخرى."
              : "Couldn't delete the chat. Please try again."}
          </p>
        )}
        <div className="feat-modal-foot">
          <button
            type="button"
            className="feat-btn-secondary"
            onClick={() => { setConfirmingDelete(null); setDeleteError(false); }}
            disabled={deleting}
          >{s.cancel}</button>
          <button
            type="button"
            className="feat-btn-primary is-danger"
            onClick={confirmDelete}
            disabled={deleting}
          >{deleting ? (locale === "ar" ? "جارٍ الحذف…" : "Deleting…") : s.delete}</button>
        </div>
      </Modal>
    </div>
  );
}

// ─── Account chip + popover ────────────────────────────────────────────────
// Click the chip → big popover floats above. A nested Help sub-popover flies
// out to the side. Outside-click closes everything. Rendered by SidebarAccount
// in each section sidebar's foot (only when signed in).
export function AccountChip(props: {
  displayName: string;
  initials: string;
  plan: string;
  email?: string;
  isAdmin?: boolean;
  s: ReturnType<typeof useUI>["s"];
  onSignOut: () => void;
  // compact → render only the avatar as the trigger; the popover menu is
  // unchanged.
  compact?: boolean;
}) {
  const { displayName, initials, plan, email, isAdmin, s, onSignOut, compact } = props;
  // The account menu carries Appearance + Language again (the top navbar that
  // briefly held them was removed). Pull the theme/locale controls from context.
  const { locale, theme, setTheme, effectiveTheme, setLocale } = useUI();
  const ar = locale === "ar";

  const [open, setOpen] = useState(false);
  const [sub, setSub] = useState<null | "help" | "appearance" | "language">(null);
  const [popStyle, setPopStyle] = useState<React.CSSProperties>({});
  const [subStyle, setSubStyle] = useState<React.CSSProperties>({});
  const [mounted, setMounted] = useState(false);
  const chipRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const subRef = useRef<HTMLDivElement>(null);
  // The top of the row that spawned the open sub-flyout, so the post-mount
  // layout effect can align the flyout to it once its real height is known.
  const subAnchorTopRef = useRef<number>(0);

  // createPortal needs document.body, which isn't available during SSR.
  // Render-gate the portal until after first client mount.
  useEffect(() => { setMounted(true); }, []);

  // True once mounted client-side inside the desktop shell (preload sets
  // window.aiworkspaceDesktop). Gated on `mounted` so this can never mismatch
  // between server and initial client render — both start `false`.
  const isDesktopApp = mounted && typeof window !== "undefined" && !!(window as unknown as { aiworkspaceDesktop?: unknown }).aiworkspaceDesktop;

  // Anchor the popover directly to the chip (not to the sidebar rect).
  // The previous version measured the sidebar and added an offset; that broke
  // when the sidebar's stacking context (backdrop-filter) confused getBCR
  // and the popover landed on the wrong side of the screen entirely.
  //
  // Both LTR and RTL: popover sits ABOVE the chip, with its near edge
  // (left in LTR, right in RTL) aligned to the chip's near edge.
  function position() {
    const el = chipRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const dir = document.documentElement.dir === "rtl" ? "rtl" : "ltr";
    const margin = 8;
    const gap = 8;
    // The menu should show ITS WHOLE self without a scrollbar whenever the
    // viewport can hold it — no arbitrary height cap. The only hard limit is
    // the viewport itself (minus small margins); a scrollbar appears solely
    // when even the full viewport can't fit the content.
    const maxHeight = window.innerHeight - margin * 2;
    // Natural, un-clamped content height. Measured off the live popover once
    // it's mounted (scrollHeight sees past its own overflow); before the first
    // mount we don't yet know it, so reserve the full height and let the
    // post-mount layout effect tighten the anchor before paint.
    const contentH = popRef.current ? popRef.current.scrollHeight : maxHeight;
    const height = Math.min(contentH, maxHeight);
    const spaceAbove = r.top - margin;
    const width = Math.min(Math.max(r.width, 260), window.innerWidth - 16);
    // Prefer opening upward from just above the chip (this chip lives in the
    // sidebar foot, so upward is the natural direction). If the menu is taller
    // than the room above the chip, slide its bottom edge down — over the chip,
    // toward the viewport bottom — only as far as needed to keep the whole menu
    // on-screen. So it covers its own trigger only when it genuinely has to,
    // and never clips a row while empty space sits below.
    let vertical: React.CSSProperties;
    if (spaceAbove >= 120) {
      const bottomAboveChip = window.innerHeight - r.top + gap;
      // Keep the top edge ≥ margin: bottom ≤ innerHeight - margin - height.
      const bottom = Math.max(margin, Math.min(bottomAboveChip, window.innerHeight - margin - height));
      vertical = { bottom };
    } else {
      // Chip sits right against the viewport top (unusual) → open downward.
      vertical = { top: Math.max(margin, r.bottom + gap) };
    }
    const base: React.CSSProperties = {
      position: "fixed",
      width,
      maxHeight,
      overflowY: "auto",
      zIndex: 70,
      ...vertical,
    };
    // Clamp the width to the viewport and pin the box fully on-screen so the
    // identity card never overflows-x on ≤320px phones or in RTL (the rail
    // chip is compact, so width is otherwise always 260).
    if (dir === "rtl") {
      setPopStyle({
        ...base,
        right: Math.max(8, Math.min(window.innerWidth - r.right, window.innerWidth - width - 8)),
      });
    } else {
      setPopStyle({
        ...base,
        left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)),
      });
    }
  }

  // A touch tap synthesizes `mouseenter` immediately before `click`. On these
  // hover-open + click-toggle rows the two fire within a single tap and cancel
  // out (open then toggle-closed), so on phones the flyout never stays and the
  // user sees nothing. Gate hover-open to real (fine) pointers; touch then
  // drives the rows through the click/toggle path alone.
  function canHover() {
    return typeof window !== "undefined" && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  }

  // Sub-popover spawns from a row inside the main popover. It floats to the
  // side AWAY from the chip (so it doesn't overlap the menu the user just
  // opened) — to the right in LTR, to the left in RTL.
  function openSub(name: "help" | "appearance" | "language" | null, e: React.MouseEvent<HTMLButtonElement>) {
    const row = e.currentTarget.getBoundingClientRect();
    const pop = popRef.current?.getBoundingClientRect();
    const dir = document.documentElement.dir === "rtl" ? "rtl" : "ltr";
    // Align the flyout's TOP with the row that opened it, so it sits right
    // beside the item — not floating far above it. The old code reserved a
    // fixed 420px of height and clamped `top` against it, which pinned the
    // (really only ~120-200px tall) flyout near the viewport top whenever the
    // hovered row sat low in a short window. Here the flyout is bounded only by
    // the viewport and the post-mount layout effect re-clamps `top` against its
    // REAL measured height; this initial value is just the row-aligned estimate.
    subAnchorTopRef.current = row.top;
    const subMaxHeight = window.innerHeight - 16;
    const top = Math.max(8, row.top);
    const vBase: React.CSSProperties = { position: "fixed", top, maxHeight: subMaxHeight, overflowY: "auto", zIndex: 71 };
    if (!pop) {
      // Should never happen — popRef is set when the main popover is mounted.
      // Fall through to using the row as the anchor.
      if (dir === "rtl") {
        setSubStyle({ ...vBase, right: Math.max(8, Math.min(window.innerWidth - 280 - 8, window.innerWidth - row.left + 8)) });
      } else {
        setSubStyle({ ...vBase, left: row.right + 8 });
      }
    } else if (dir === "rtl") {
      // Place sub-popover to the LEFT of the main popover. Same
      // viewport-relative cap as the LTR branch below — on mobile the main
      // popover nearly fills the width (pop.left is tiny), so the previous
      // uncapped "right: innerWidth - pop.left + 8" pushed the ~280px-wide
      // flyout almost entirely off the LEFT edge of the screen (reported
      // live, RTL-only — the LTR flyout was never affected because it
      // already had this exact clamp). Mirror it: never let `right` exceed
      // innerWidth - flyout width - 8, so the flyout's own left edge can't
      // cross the 8px viewport margin.
      setSubStyle({ ...vBase, right: Math.max(8, Math.min(window.innerWidth - 280 - 8, window.innerWidth - pop.left + 8)) });
    } else {
      // Place sub-popover to the RIGHT of the main popover.
      // Reserve the flyout's real min-width (.acct-sub-pop is min-width:280px,
      // inheriting .tools-pop) — clamping to only 220 let the 280px-wide
      // flyout run ~60px off the inline-end edge on 320-390px phones. Use the
      // viewport-relative cap so it always lands fully on-screen.
      setSubStyle({ ...vBase, left: Math.max(8, Math.min(window.innerWidth - 280 - 8, pop.right + 8)) });
    }
    setSub(name);
  }

  function toggle() {
    if (!open) {
      position();
      setOpen(true);
    } else {
      setOpen(false);
      setSub(null);
    }
  }

  // The first position() (from toggle, before the popover exists) can only
  // estimate the height. Once the popover is actually in the DOM, re-run it so
  // the anchor uses the REAL measured content height — pulling the menu up to
  // sit above the chip when it fits, instead of reserving the whole viewport.
  // useLayoutEffect runs before paint, so there's no visible jump; the [open]
  // dep fires it once per open (no measure→setState→measure loop).
  useLayoutEffect(() => {
    if (open) position();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Once a sub-flyout is mounted, re-clamp its top against its REAL height so it
  // stays aligned to the row that opened it, only sliding up when it would
  // otherwise run off the bottom of the viewport. Runs before paint (no jump);
  // the [sub] dep fires it once per flyout open.
  useLayoutEffect(() => {
    if (!sub) return;
    const el = subRef.current;
    if (!el) return;
    const h = el.offsetHeight;
    const top = Math.max(8, Math.min(subAnchorTopRef.current, window.innerHeight - 8 - h));
    setSubStyle((prev) => (prev.top === top ? prev : { ...prev, top }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sub]);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      const target = e.target as Node;
      if (
        !popRef.current?.contains(target) &&
        !chipRef.current?.contains(target) &&
        !document.querySelector(".acct-sub-pop")?.contains(target)
      ) {
        setOpen(false);
        setSub(null);
      }
    }
    function onResize() { position(); }
    document.addEventListener("mousedown", onDoc);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  return (
    <>
      <button
        ref={chipRef}
        className={compact ? "sb-account sb-account-compact" : "sb-account"}
        type="button"
        data-active={open}
        onClick={toggle}
        aria-haspopup="menu"
        aria-expanded={open}
        title={compact ? displayName : undefined}
        aria-label={compact ? displayName : undefined}
      >
        <span className="av">{initials}</span>
        {!compact && (
          <>
            <span className="who">
              <span className="nm">{displayName}</span>
              <span className="pl">{plan} plan</span>
            </span>
            <span className="chev">{I.chevR}</span>
          </>
        )}
      </button>

      {open && mounted && createPortal(
        <>
        <div ref={popRef} className="tools-pop account-pop" style={popStyle} role="menu">
          {/* Header row — non-interactive identity card. */}
          <div className="tool-row" style={{ pointerEvents: "none" }}>
            <span
              className="av"
              style={{
                width: 36, height: 36, borderRadius: "50%",
                background: "var(--grad-brand)",
                display: "inline-flex", alignItems: "center", justifyContent: "center",
                color: "var(--on-accent)", fontWeight: 700, fontSize: 13,
              }}
            >{initials}</span>
            <span className="col">
              <span className="ttl">{displayName}</span>
              <span className="desc">{email || `${plan} plan`}</span>
            </span>
          </div>
          <div className="popover-sep" />

          <Link href="/settings" className="tool-row" onClick={() => setOpen(false)} onMouseEnter={() => setSub(null)}>
            <span className="swatch">{I.gear}</span>
            <span className="col">
              <span className="ttl">{s.settings}</span>
              <span className="desc">{s.settingsDesc}</span>
            </span>
          </Link>
          <Link href="/billing" className="tool-row" onClick={() => setOpen(false)} onMouseEnter={() => setSub(null)}>
            <span className="swatch y">{I.bolt}</span>
            <span className="col">
              <span className="ttl">{s.plans}</span>
              <span className="desc">{s.plansDesc}</span>
            </span>
          </Link>
          {/* Get the Windows desktop app. Hidden when we're ALREADY running inside
              the desktop shell. */}
          {!isDesktopApp && (
            <Link href="/download" className="tool-row" onClick={() => setOpen(false)} onMouseEnter={() => setSub(null)}>
              <span className="swatch">{I.download}</span>
              <span className="col">
                <span className="ttl">{ar ? "تطبيق سطح المكتب" : "Desktop app"}</span>
                <span className="desc">{ar ? "نزّل تطبيق ويندوز" : "Download for Windows"}</span>
              </span>
            </Link>
          )}
          <button
            type="button"
            className="tool-row"
            data-active={sub === "appearance"}
            onClick={(e) => openSub(sub === "appearance" ? null : "appearance", e)}
            onMouseEnter={(e) => { if (canHover()) openSub("appearance", e); }}
          >
            <span className="swatch">{effectiveTheme === "light" ? I.sun : I.moon}</span>
            <span className="col">
              <span className="ttl">{ar ? "المظهر" : "Appearance"}</span>
              <span className="desc">{theme === "light" ? s.themeLight : theme === "dark" ? s.themeDark : s.themeSystem}</span>
            </span>
            <span className="trail-chev">{I.chevR}</span>
          </button>
          <button
            type="button"
            className="tool-row"
            data-active={sub === "language"}
            onClick={(e) => openSub(sub === "language" ? null : "language", e)}
            onMouseEnter={(e) => { if (canHover()) openSub("language", e); }}
          >
            <span className="swatch">{I.globe}</span>
            <span className="col">
              <span className="ttl">{s.language}</span>
              <span className="desc">{locale === "ar" ? s.langAR : s.langEN}</span>
            </span>
            <span className="trail-chev">{I.chevR}</span>
          </button>
          <button
            type="button"
            className="tool-row"
            data-active={sub === "help"}
            onClick={(e) => openSub(sub === "help" ? null : "help", e)}
            onMouseEnter={(e) => { if (canHover()) openSub("help", e); }}
          >
            <span className="swatch">{I.doc}</span>
            <span className="col">
              <span className="ttl">{locale === "ar" ? "المساعدة" : "Help"}</span>
              <span className="desc">{locale === "ar" ? "الخصوصية · الشروط · الشركة" : "Privacy · Terms · Company"}</span>
            </span>
            <span className="trail-chev">{I.chevR}</span>
          </button>
          {isAdmin && (
            <Link href="/admin" className="tool-row" onClick={() => setOpen(false)} onMouseEnter={() => setSub(null)}>
              <span className="swatch p">{I.skills}</span>
              <span className="col">
                <span className="ttl">Admin</span>
                <span className="desc">Users · payments · sessions</span>
              </span>
            </Link>
          )}

          <div className="popover-sep" />

          <button
            type="button"
            className="tool-row logout"
            onClick={async () => { setOpen(false); await onSignOut(); }}
            onMouseEnter={() => setSub(null)}
          >
            <span className="swatch p">{I.logout}</span>
            <span className="col">
              <span className="ttl">{s.logout}</span>
              <span className="desc">{s.logoutDesc}</span>
            </span>
          </button>
        </div>

        {/* Help flyout — public policy + company pages (also indexed for SEO via
            the sitemap). Picking one closes the whole account menu.
            Inside the desktop app these open in the user's real browser
            instead of navigating the chrome-free app window itself — that
            window has no back/address bar to return from, so replacing its
            content with a legal page would strand the user. main.js hands
            these same 4 paths to shell.openExternal() (both the
            target=_blank path below AND a same-window navigation attempt),
            so this target="_blank" is the primary path, not the only guard. */}
        {sub === "help" && (
          <div ref={subRef} className="tools-pop acct-sub-pop" style={subStyle} role="menu">
            {[
              { href: "/privacy", label: locale === "ar" ? "سياسة الخصوصية" : "Privacy Policy" },
              { href: "/terms", label: locale === "ar" ? "شروط الخدمة" : "Terms of Service" },
              { href: "/refund", label: locale === "ar" ? "سياسة الاسترداد" : "Refund Policy" },
              { href: "/company", label: locale === "ar" ? "الشركة" : "Company" },
            ].map((item) =>
              isDesktopApp ? (
                <a
                  key={item.href}
                  href={`https://polyaiassistant.com${item.href}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tool-row"
                  onClick={() => { setOpen(false); setSub(null); }}
                >
                  <span className="ttl">{item.label}</span>
                  <span className="trail-chev">{I.externalLink}</span>
                </a>
              ) : (
                <Link key={item.href} href={item.href} className="tool-row" onClick={() => { setOpen(false); setSub(null); }}>
                  <span className="ttl">{item.label}</span>
                  <span className="trail-chev">{I.externalLink}</span>
                </Link>
              )
            )}
          </div>
        )}

        {/* Appearance flyout — Light / Dark / System (live, no reload). */}
        {sub === "appearance" && (
          <div ref={subRef} className="tools-pop acct-sub-pop" style={subStyle} role="menu">
            <button type="button" className="tool-row" data-active={theme === "light"} onClick={() => setTheme("light")}>
              <span className="swatch">{I.sun}</span><span className="ttl">{s.themeLight}</span>
              {theme === "light" && <span className="trail-chev is-check">{I.check}</span>}
            </button>
            <button type="button" className="tool-row" data-active={theme === "dark"} onClick={() => setTheme("dark")}>
              <span className="swatch">{I.moon}</span><span className="ttl">{s.themeDark}</span>
              {theme === "dark" && <span className="trail-chev is-check">{I.check}</span>}
            </button>
            <button type="button" className="tool-row" data-active={theme === "system"} onClick={() => setTheme("system")}>
              <span className="swatch">{I.monitor}</span><span className="ttl">{s.themeSystem}</span>
              {theme === "system" && <span className="trail-chev is-check">{I.check}</span>}
            </button>
          </div>
        )}

        {/* Language flyout — EN / العربية (hard-reload so RTL/LTR re-renders). */}
        {sub === "language" && (
          <div ref={subRef} className="tools-pop acct-sub-pop" style={subStyle} role="menu">
            <button type="button" className="tool-row" data-active={locale === "en"}
              onClick={() => { setOpen(false); setSub(null); setLocale("en"); if (typeof window !== "undefined") setTimeout(() => window.location.reload(), 0); }}>
              <span className="swatch"><span className="mono-tag">EN</span></span><span className="ttl">{s.langEN}</span>
              {locale === "en" && <span className="trail-chev is-check">{I.check}</span>}
            </button>
            <button type="button" className="tool-row" data-active={locale === "ar"}
              onClick={() => { setOpen(false); setSub(null); setLocale("ar"); if (typeof window !== "undefined") setTimeout(() => window.location.reload(), 0); }}>
              <span className="swatch"><span className="mono-tag">AR</span></span><span className="ttl">{s.langAR}</span>
              {locale === "ar" && <span className="trail-chev is-check">{I.check}</span>}
            </button>
          </div>
        )}
        </>,
        document.body
      )}
    </>
  );
}
