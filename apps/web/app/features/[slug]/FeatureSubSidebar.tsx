"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { I, FEATURE_ICONS } from "../../icons";
import { useUI } from "../../lib/ui-context";
import { useAuth } from "../../lib/auth-context";
import { Modal } from "../../components/Modal";
import { SidebarAccount } from "../../components/Sidebar";
import { chats as chatsApi, type Chat } from "../../lib/api";
import type { FeatureMeta } from "../../i18n";
import { usePrefs, prefs } from "../../lib/store";

// FeatureSubSidebar — left column of the feature page, designed to read
// as "glued" to the main app sidebar. Shows the feature's name, a New
// chat button for that feature, and a chats-for-this-feature history
// list. Per-feature chats are filtered via ?feature=<slug>, which the
// general History row (?feature=general) excludes.
export function FeatureSubSidebar({ meta, panels, onMobileClose }: { meta: FeatureMeta; panels?: React.ReactNode; onMobileClose?: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { user } = useAuth();
  const { s, locale } = useUI();
  const activeChatId = params?.get("c") || "";
  const onLibrary = params?.get("view") === "library";
  // Sub-sidebar collapse + width come from the global prefs store so a
  // reload restores them, and so the parent .feat-shell-3col can read the
  // width via a CSS var (see page.tsx).
  const { subSidebarCollapsed } = usePrefs();

  const [items, setItems] = useState<Chat[]>([]);
  const [loading, setLoading] = useState(false);
  const [menuOpenId, setMenuOpenId] = useState<string>("");
  const [renaming, setRenaming] = useState<Chat | null>(null);
  // Deletion is permanent + server-side — gate it behind a confirm Modal
  // (mirrors the main Sidebar's flow) so a mis-click can't destroy a thread.
  const [confirmingDelete, setConfirmingDelete] = useState<Chat | null>(null);
  const [deleting, setDeleting] = useState(false);
  // Same failure surface as the main Sidebar's history list: a failed delete
  // reports INSIDE the confirm modal (which stays open) rather than as a toast,
  // so the one action never produces two messages. Previously this modal closed
  // on failure exactly as it does on success and the row silently reappeared.
  const [deleteError, setDeleteError] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  const [savingRename, setSavingRename] = useState(false);
  // History collapse toggle (click the "History" header) — same localStorage
  // key as the main sidebar so the two stay in sync.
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
  // Drag-to-resize on the inline-end edge. Mirrors the main sidebar's
  // pattern in components/Sidebar.tsx.
  // (Drag-to-resize removed — the sub-sidebar width is fixed; see page.tsx
  // --subsb-w. The collapse toggle is unaffected.)

  useEffect(() => {
    if (!user) { setItems([]); return; }
    let cancelled = false;
    setLoading(true);
    chatsApi.list(meta.slug)
      .then((list) => { if (!cancelled) setItems(list); })
      .catch(() => { if (!cancelled) setItems([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [user, pathname, params, meta.slug]);

  // Click-outside / Escape closes the overflow menu.
  useEffect(() => {
    if (!menuOpenId) return;
    function onDoc(e: MouseEvent) {
      const t = e.target as HTMLElement;
      if (!t.closest?.(".feat-subsb-row-menu") && !t.closest?.(".feat-subsb-item-menu-btn")) {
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

  function startNewChat() {
    onMobileClose?.();
    router.push(`/features/${encodeURIComponent(meta.slug)}?n=${Date.now()}`);
  }

  // Deleting a chat here must feel EXACTLY like deleting one from the main
  // Sidebar's history list — same optimistic removal, same rollback, same
  // success toast, same in-modal failure message. A user should not be able to
  // tell which sidebar they used from the feedback they got.
  async function removeChat(id: string) {
    setMenuOpenId("");
    // Capture the original index alongside the row: the old rollback prepended
    // ([r, ...cur]), which silently re-ordered the user's history on a failed
    // delete. Restore it where it actually was (matches Sidebar.removeChat).
    let removed: Chat | undefined;
    let removedIdx = -1;
    setItems((cur) => {
      removedIdx = cur.findIndex((c) => c.id === id);
      removed = removedIdx >= 0 ? cur[removedIdx] : undefined;
      return cur.filter((c) => c.id !== id);
    });
    try {
      await chatsApi.remove(id);
      // Confirms the delete reached the server — the row itself vanished
      // optimistically, before the request resolved. No undo: the backend has no
      // restore route (see the note in Sidebar.removeChat).
      toast.success(locale === "ar" ? "تم حذف المحادثة" : "Chat deleted");
      if (id === activeChatId) router.push(`/features/${encodeURIComponent(meta.slug)}`);
    } catch (err) {
      if (removed) {
        const r = removed;
        const idx = removedIdx;
        setItems((cur) => {
          if (cur.some((c) => c.id === r.id)) return cur;
          const next = cur.slice();
          // Clamp in case the list shrank further while the failed call was
          // in flight.
          next.splice(Math.min(idx, next.length), 0, r);
          return next;
        });
      }
      // Re-throw so the confirm modal can stay open and report the failure
      // instead of closing as if the chat were gone.
      throw err;
    }
  }

  function openRename(chat: Chat) {
    setMenuOpenId("");
    setRenaming(chat);
    setRenameDraft(chat.title || "");
  }

  async function submitRename() {
    if (!renaming) return;
    const title = renameDraft.trim();
    if (!title || title === renaming.title) { setRenaming(null); return; }
    setSavingRename(true);
    const id = renaming.id;
    try {
      const updated = await chatsApi.rename(id, title);
      setItems((cur) => cur.map((c) => (c.id === id ? { ...c, title: updated.title } : c)));
      setRenaming(null);
    } catch {
      // Leave the modal open so the user can retry — and say why, matching the
      // main Sidebar. A silently-stuck modal reads as an unregistered click.
      toast.error(locale === "ar" ? "تعذّر تغيير اسم المحادثة. حاول مجددًا." : "Couldn't rename the chat. Please try again.");
    } finally {
      setSavingRename(false);
    }
  }

  return (
    <aside
      className="feat-subsb"
      aria-label={meta.label}
      data-color={meta.color}
      data-collapsed={subSidebarCollapsed}
    >
      {/* Mobile drawer close (X) — pinned to the drawer's inner edge (CSS hides
          it on desktop); matches the home sidebar's close handle. */}
      <button type="button" className="feat-subsb-close" onClick={onMobileClose}
        aria-label={locale === "ar" ? "إغلاق" : "Close"} title={locale === "ar" ? "إغلاق" : "Close"}>
        {I.x}
      </button>
      {/* Back to the home (Chat) page — the top navbar was removed, so each
          feature sidebar carries its own way home. */}
      {/* Top bar: Home on the leading edge + the collapse toggle pinned to the
          trailing edge of the sidebar. */}
      <div className="feat-subsb-top">
        <Link href="/" className="feat-subsb-back" onClick={onMobileClose} title={locale === "ar" ? "الرئيسية" : "Home"} aria-label={locale === "ar" ? "الرئيسية" : "Home"}>
          {locale === "ar" ? I.arrowR : I.arrowL}
          <span className="feat-subsb-back-lbl">{locale === "ar" ? "الرئيسية" : "Home"}</span>
        </Link>
        <button
          type="button"
          className="feat-subsb-collapse"
          onClick={prefs.toggleSubSidebar}
          aria-label={subSidebarCollapsed ? s.expandSidebar : s.collapseSidebar}
          title={subSidebarCollapsed ? s.expandSidebar : s.collapseSidebar}
        >
          {I.sidebar}
        </button>
      </div>
      <header className="feat-subsb-head">
        <span className="feat-subsb-emoji feat-subsb-brand" aria-hidden="true">
          <img src="/aiworkspace-icon.png" alt="" className="sb-brand-icon" />
        </span>
        <div className="feat-subsb-title">
          <span className="t">{meta.label}</span>
        </div>
      </header>

      <button className="feat-subsb-new" type="button" onClick={startNewChat} title={s.new}>
        {I.plus}
        <span className="feat-subsb-new-lbl">{s.new}</span>
      </button>

      {/* Library — the durable gallery, scoped to the image feature's own
          generated images. The only generative feature with a media library
          worth surfacing here (video generation was removed). */}
      {meta.slug === "image" && (
        <Link
          className="feat-subsb-new feat-subsb-library"
          href={`/features/${meta.slug}?view=library`}
          data-active={onLibrary || undefined}
          onClick={onMobileClose}
          title={s.galleryTitle}
        >
          {FEATURE_ICONS.image}
          <span className="feat-subsb-new-lbl">{s.galleryTitle}</span>
        </Link>
      )}

      {/* Feature-config panels (Instructions / Files / Skills) sit right
          beneath the New-chat button so configuration affordances are
          above the per-feature chat history — the panels are the
          "what" of this feature; the history is the past usage. */}
      {/* Always render the panels wrapper when panels exist; visibility is
          controlled by CSS. Desktop collapsed rail hides it
          (.feat-subsb[data-collapsed="true"] .feat-subsb-panels { display:none }),
          while the mobile drawer override re-shows it — that override was a
          no-op while this node was conditionally removed on collapse. */}
      {panels && (
        <div className="feat-subsb-panels">{panels}</div>
      )}

      <button
        type="button"
        className="feat-subsb-section-label sb-sec-toggle"
        onClick={toggleHistory}
        aria-expanded={historyExpanded}
      >
        <span>{s.recent}</span>
        <span className="sb-sec-chev" aria-hidden="true">{I.chevR}</span>
      </button>
      {!historyExpanded ? null : !user ? (
        <div className="feat-subsb-empty">{s.signInToKeepHistory}</div>
      ) : loading && items.length === 0 ? (
        <div className="feat-subsb-empty">{s.loadingChats}</div>
      ) : items.length === 0 ? (
        <div className="feat-subsb-empty">{s.noChatsYet}</div>
      ) : (
        <ul className="feat-subsb-list">
          {items.slice(0, 50).map((c) => (
            <li key={c.id} className="feat-subsb-li">
              <button
                type="button"
                className="feat-subsb-item"
                data-active={c.id === activeChatId}
                onClick={() => { onMobileClose?.(); router.push(`/features/${encodeURIComponent(meta.slug)}?c=${encodeURIComponent(c.id)}`); }}
                title={c.title || s.untitledChat}
              >
                <span className="feat-subsb-item-icon" aria-hidden="true">{I.chatBubble}</span>
                <span className="feat-subsb-item-title">{c.title || s.untitledChat}</span>
              </button>
              <button
                type="button"
                className="feat-subsb-item-menu-btn"
                aria-label={s.chatOptions}
                title={s.more}
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuOpenId((cur) => (cur === c.id ? "" : c.id));
                }}
              >
                {I.dotsV}
              </button>
              {menuOpenId === c.id && (
                <div
                  className="feat-subsb-row-menu"
                  role="menu"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    className="feat-subsb-row-menu-item"
                    onClick={() => openRename(c)}
                  >
                    {I.edit}
                    <span>{s.rename}</span>
                  </button>
                  <button
                    type="button"
                    className="feat-subsb-row-menu-item is-danger"
                    onClick={() => { setMenuOpenId(""); setConfirmingDelete(c); }}
                  >
                    {I.trash}
                    <span>{s.delete}</span>
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {/* Account menu foot — only when signed in (compact when collapsed). */}
      <SidebarAccount compact={subSidebarCollapsed} />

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
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submitRename(); } }}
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
            onClick={async () => {
              const c = confirmingDelete;
              if (!c || deleting) return;
              setDeleting(true);
              setDeleteError(false);
              try {
                await removeChat(c.id);
                setConfirmingDelete(null);
              } catch {
                // Keep the modal open and say the chat was NOT deleted, so the
                // rolled-back row isn't just an unexplained reappearance.
                setDeleteError(true);
              } finally {
                setDeleting(false);
              }
            }}
            disabled={deleting}
          >{deleting ? (locale === "ar" ? "جارٍ الحذف…" : "Deleting…") : s.delete}</button>
        </div>
      </Modal>
    </aside>
  );
}
