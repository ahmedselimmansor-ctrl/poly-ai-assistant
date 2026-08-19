"use client";

import Link from "next/link";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useUI } from "../lib/ui-context";
import { useAuth } from "../lib/auth-context";
import { projects as projectsApi, type Project } from "../lib/api";
import { I } from "../icons";
import { CreateProjectModal } from "./CreateProjectModal";
import { ProjectTile } from "./ProjectTile";
import { Modal } from "../components/Modal";
import { relativeTime } from "./relative-time";
import ProjectsSkeleton, { ProjectsGridSkeleton } from "./ProjectsSkeleton";
import "./projects.css";

// Fold a string for forgiving, language-agnostic search. Lowercases (no-op for
// Arabic), strips Arabic tashkeel (U+064B–U+0652) and tatweel, and unifies the
// alef/hamza variants (U+0622/0623/0625 → U+0627) so an Arabic user matches
// regardless of diacritics or alef form. NFKD also folds compatibility forms.
function normalizeSearch(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[ً-ْـ]/g, "")
    .replace(/[آأإ]/g, "ا")
    .trim()
    .toLowerCase();
}

// Projects INDEX — the "Projects" screen (Claude Projects / Perplexity Spaces).
// A header (title + New project), a client-side search filter, and a responsive
// grid of project cards. Empty + auth-gated states mirror the rest of the app.
export default function ProjectsIndexPage() {
  const router = useRouter();
  const { s, locale } = useUI();
  const { user, loading: authLoading } = useAuth();

  const [items, setItems] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [menuOpenId, setMenuOpenId] = useState("");
  const [renaming, setRenaming] = useState<Project | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [savingRename, setSavingRename] = useState(false);
  // Tracks in-flight optimistic delete/rename. A focus refetch that started
  // before — or that overlaps — any mutation carries a stale server snapshot
  // that would resurrect deleted cards / revert renames, so it must be dropped.
  const mutationSeq = useRef(0);
  const pendingMutations = useRef(0);
  // Per-card kebab trigger elements, so closing the menu (Escape / outside
  // click) can return focus to the button that opened it.
  const menuTriggerRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  // Generic, coherent failure messages. The backend error (when present) is
  // preferred; these are the fallback so a failed action never surfaces a bare
  // button label ("Save"/"Delete project") as if it were an error message.
  const loadFailedMsg = locale === "ar" ? "تعذّر تحميل المشاريع." : "Couldn't load projects.";
  const saveFailedMsg = locale === "ar" ? "تعذّر حفظ التغييرات." : "Couldn't save changes.";
  const deleteFailedMsg = locale === "ar" ? "تعذّر حذف المشروع." : "Couldn't delete the project.";

  // Bumped to force a re-run of the mount load effect (Retry button).
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (authLoading) return;
    if (!user) { setItems([]); setLoading(false); return; }
    let cancelled = false;
    setLoading(true);
    setLoadError(false);
    projectsApi.list()
      .then((list) => { if (!cancelled) { setItems(list); setLoadError(false); } })
      // Distinguish a failed load from a genuinely empty account: keep any
      // existing items and surface an error+retry block instead of silently
      // showing the "No projects yet" empty state.
      .catch(() => { if (!cancelled) { setLoadError(true); toast.error(loadFailedMsg); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user, reloadKey]);

  // Refetch when the tab regains focus so a project deleted elsewhere (another
  // tab, or this project's own detail page) doesn't linger as a stale "ghost"
  // card that 404s on click. Silent — no full-screen spinner toggle.
  useEffect(() => {
    if (!user) return;
    function onFocus() {
      // Snapshot the mutation sequence at request time. Discard the response if
      // a mutation is in-flight, or if any optimistic delete/rename committed
      // while the list call was outstanding — otherwise its stale snapshot
      // clobbers the local optimistic state (resurrecting deleted cards).
      const seqAtStart = mutationSeq.current;
      projectsApi.list()
        .then((list) => {
          if (pendingMutations.current > 0 || mutationSeq.current !== seqAtStart) return;
          setItems(list);
        })
        .catch(() => { /* keep current list */ });
    }
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [user]);

  const filtered = useMemo(() => {
    const q = normalizeSearch(query);
    if (!q) return items;
    return items.filter(
      (sp) =>
        normalizeSearch(sp.name).includes(q) ||
        normalizeSearch(sp.description || "").includes(q),
    );
  }, [items, query]);

  async function handleCreate(name: string, icon: string, description: string) {
    const created = await projectsApi.create({ name, icon, description });
    // Insert optimistically so the card is already present when the user
    // navigates back to this index (otherwise it only surfaces after a focus
    // refetch). A later list() reconciles; the dedupe guards a double entry.
    // Guard with pendingMutations (like remove/rename) so an overlapping focus
    // refetch that started earlier can't clobber the just-created card before
    // navigation completes.
    mutationSeq.current += 1;
    pendingMutations.current += 1;
    setItems((cur) => (cur.some((sp) => sp.id === created.id) ? cur : [created, ...cur]));
    mutationSeq.current += 1;
    pendingMutations.current -= 1;
    router.push(`/projects/${encodeURIComponent(created.id)}`);
  }

  // Close the open card menu on outside click / Escape.
  useEffect(() => {
    if (!menuOpenId) return;
    function onDoc(e: MouseEvent) {
      const t = e.target as HTMLElement;
      if (!t.closest?.(".sp-card-menu") && !t.closest?.(".sp-card-menu-btn")) setMenuOpenId("");
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        const trigger = menuTriggerRefs.current[menuOpenId];
        setMenuOpenId("");
        trigger?.focus();
      }
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpenId]);

  async function removeProject(id: string) {
    setMenuOpenId("");
    if (typeof window !== "undefined" && !window.confirm(s.deleteProjectConfirm)) return;
    // Capture the removed row + its index so a failed delete re-inserts only
    // that row at its original position (not a stale whole-list snapshot that
    // would clobber any concurrent rename/delete).
    let removed: Project | undefined;
    let at = -1;
    mutationSeq.current += 1;
    pendingMutations.current += 1;
    setItems((cur) => {
      at = cur.findIndex((sp) => sp.id === id);
      removed = at >= 0 ? cur[at] : undefined;
      return cur.filter((sp) => sp.id !== id);
    });
    try {
      await projectsApi.remove(id);
      // The card was removed optimistically before the request resolved, so its
      // absence alone doesn't tell the user the project is really gone — this
      // does. Deleting a project cascades its files and memory server-side and
      // there is no restore endpoint, so no undo is offered.
      toast.success(locale === "ar" ? "تم حذف المشروع" : "Project deleted");
    }
    catch (e) {
      toast.error((e as { error?: string })?.error || deleteFailedMsg);
      if (removed) {
        const r = removed, idx = at;
        setItems((cur) => {
          if (cur.some((sp) => sp.id === r.id)) return cur;
          const n = cur.slice();
          n.splice(Math.min(idx, n.length), 0, r);
          return n;
        });
      }
    } finally {
      pendingMutations.current -= 1;
      mutationSeq.current += 1;
    }
  }
  function openRename(sp: Project) { setMenuOpenId(""); setRenaming(sp); setRenameDraft(sp.name); }
  async function submitRename() {
    if (!renaming) return;
    const name = renameDraft.trim();
    if (!name || name === renaming.name) { setRenaming(null); return; }
    setSavingRename(true);
    const id = renaming.id;
    mutationSeq.current += 1;
    pendingMutations.current += 1;
    try {
      const updated = await projectsApi.update(id, { name });
      // The rename bumps updated_at server-side, and the backend List is
      // ORDER BY updated_at DESC. Patch the row and re-sort by updatedAt desc so
      // the optimistic order matches what a reload would show (the renamed card
      // moves to the front) instead of staying stale in place.
      setItems((cur) =>
        cur
          .map((sp) => (sp.id === id ? { ...sp, ...updated } : sp))
          .slice()
          .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0)),
      );
      setRenaming(null);
      toast.success(s.saved);
    } catch (e) { toast.error((e as { error?: string })?.error || saveFailedMsg); }
    finally {
      pendingMutations.current -= 1;
      mutationSeq.current += 1;
      setSavingRename(false);
    }
  }

  if (authLoading) {
    return <ProjectsSkeleton />;
  }
  if (!user) {
    return (
      <div className="sp-gate">
        <h1>{s.projectsHeader}</h1>
        <p>
          {locale === "ar"
            ? "سجّل الدخول لاستخدام المشاريع وإدارة تعليماتها وملفاتها."
            : "Sign in to use projects and customise their instructions and files."}
        </p>
      </div>
    );
  }

  return (
    <div className="projects-index">
      <div className="projects-top">
        <div>
          <h1 className="projects-header">{s.projectsHeader}</h1>
        </div>
        <button type="button" className="sp-new-btn" onClick={() => setCreating(true)}>
          {I.plus}
          <span>{s.newProject}</span>
        </button>
      </div>

      <div className="sp-search-wrap">
        <span className="sp-search-ico" aria-hidden="true">{I.search}</span>
        <input
          type="search"
          className="sp-search"
          placeholder={s.searchProjects}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label={s.searchProjects}
        />
      </div>

      {loading ? (
        <ProjectsGridSkeleton />
      ) : loadError && items.length === 0 ? (
        // A failed load is NOT the same as an empty account — show an error
        // with a Retry affordance instead of the "No projects yet" empty state so
        // the user doesn't assume their projects were lost (and create a dupe).
        <div className="sp-empty">
          <span className="sp-empty-emoji" aria-hidden="true">{I.projects}</span>
          <span className="sp-empty-title">{loadFailedMsg}</span>
          <button type="button" className="sp-new-btn" onClick={() => setReloadKey((k) => k + 1)}>
            <span>{s.retry}</span>
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="sp-empty">
          <span className="sp-empty-emoji" aria-hidden="true">{I.projects}</span>
          <span className="sp-empty-title">{s.noProjectsYet}</span>
          <p className="sp-card-desc" dir="auto" style={{ maxWidth: 420, textAlign: "center" }}>
            {locale === "ar"
              ? "المشروع يجمع تعليماتك وملفاتك في مكان واحد، فيتذكّرها المساعد في كل محادثة — مثلاً مشروع لبحثك أو لعميل معيّن."
              : "A project bundles your instructions and files in one place so the assistant remembers them across every chat — e.g. a project for your research or a specific client."}
          </p>
          <button type="button" className="sp-new-btn" onClick={() => setCreating(true)}>
            {I.plus}
            <span>{s.newProject}</span>
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="sp-empty">
          <span className="sp-empty-emoji" aria-hidden="true">{I.search}</span>
          <span className="sp-empty-title">{s.noProjectsMatch}</span>
          <button type="button" className="sp-new-btn" onClick={() => setQuery("")}>{s.clearSearch}</button>
        </div>
      ) : (
        <div className="sp-grid">
          {filtered.map((sp) => {
            const menuOpen = menuOpenId === sp.id;
            return (
              // Wrapper makes the card link and the kebab menu SIBLINGS — an
              // interactive <button>/role="menu" nested inside an <a> is invalid
              // HTML and isn't keyboard-operable. The wrapper is the positioned
              // ancestor the absolutely-positioned menu/button anchor to, and it
              // owns hover/focus reveal of the kebab (the button is no longer a
              // descendant of .sp-card, so .sp-card:hover can't reveal it).
              <div
                key={sp.id}
                className="sp-card-wrap"
                style={{ position: "relative" }}
              >
                <Link
                  href={`/projects/${encodeURIComponent(sp.id)}`}
                  className="sp-card"
                >
                  <div className="sp-card-top">
                    <ProjectTile icon={sp.icon} />
                    <span className="sp-card-name" title={sp.name} dir="auto">{sp.name}</span>
                  </div>
                  {sp.description ? <p className="sp-card-desc">{sp.description}</p> : null}
                  <div className="sp-card-foot">
                    {/* Intl.RelativeTimeFormat('ar') already returns a full,
                        self-contained phrase ("قبل ٣ أيام" = "3 days ago"), so
                        prefixing the label would double-mark the time. English
                        reads naturally because the label is a verb. */}
                    {locale === "ar"
                      ? relativeTime(sp.updatedAt, locale)
                      : `${s.updatedAgo} ${relativeTime(sp.updatedAt, locale)}`}
                  </div>
                </Link>
                <button
                  type="button"
                  className="sp-card-menu-btn"
                  data-open={menuOpen}
                  aria-label={s.more}
                  title={s.more}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  ref={(el) => { menuTriggerRefs.current[sp.id] = el; }}
                  onClick={() => setMenuOpenId((cur) => (cur === sp.id ? "" : sp.id))}
                >
                  {I.dotsV}
                </button>
                {menuOpen && (
                  <div
                    className="sp-card-menu"
                    role="menu"
                    onKeyDown={(e) => {
                      // Escape closes and returns focus to the trigger so the
                      // menu is fully keyboard-operable.
                      if (e.key === "Escape") {
                        e.stopPropagation();
                        setMenuOpenId("");
                        menuTriggerRefs.current[sp.id]?.focus();
                        return;
                      }
                      // ArrowUp/Down + Home/End roving focus between menuitems,
                      // as expected for role="menu" per WAI-ARIA.
                      if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
                        e.preventDefault();
                        const menu = e.currentTarget;
                        const itemEls = Array.from(
                          menu.querySelectorAll<HTMLElement>('[role="menuitem"]'),
                        );
                        if (itemEls.length === 0) return;
                        const idx = itemEls.indexOf(document.activeElement as HTMLElement);
                        let next = idx;
                        if (e.key === "Home") next = 0;
                        else if (e.key === "End") next = itemEls.length - 1;
                        else if (e.key === "ArrowDown") next = idx < 0 ? 0 : (idx + 1) % itemEls.length;
                        else next = idx <= 0 ? itemEls.length - 1 : idx - 1;
                        itemEls[next]?.focus();
                      }
                    }}
                  >
                    <button type="button" role="menuitem" className="sp-card-menu-item" onClick={() => openRename(sp)} autoFocus>
                      {I.edit}<span>{s.rename}</span>
                    </button>
                    <button type="button" role="menuitem" className="sp-card-menu-item is-danger" onClick={() => removeProject(sp.id)}>
                      {I.trash}<span>{s.delete}</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <CreateProjectModal
        open={creating}
        onClose={() => setCreating(false)}
        onCreate={handleCreate}
      />

      <Modal open={renaming !== null} onClose={() => setRenaming(null)} title={s.rename}>
        <input
          type="text"
          className="feat-modal-input"
          placeholder={s.projectNameLabel}
          value={renameDraft}
          onChange={(e) => setRenameDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submitRename(); } }}
          maxLength={200}
          dir="auto"
          autoFocus
        />
        <div className="feat-modal-foot">
          <button type="button" className="feat-btn-secondary" onClick={() => setRenaming(null)} disabled={savingRename}>{s.cancel}</button>
          <button type="button" className="feat-btn-primary" onClick={submitRename} disabled={savingRename || !renameDraft.trim()}>{savingRename ? s.saving : s.save}</button>
        </div>
      </Modal>
    </div>
  );
}
