"use client";

import Link from "next/link";
import { toast } from "sonner";
import { useParams, useRouter } from "next/navigation";
import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useUI } from "../../lib/ui-context";
import { useAuth } from "../../lib/auth-context";
import { projects as projectsApi, type Project, type ProjectFile, type ProjectMemoryItem } from "../../lib/api";
import { I } from "../../icons";
import { Modal } from "../../components/Modal";
import { SidebarAccount } from "../../components/Sidebar";
import { ProjectChat, ProjectThreads } from "./ProjectChat";
import { ProjectTile } from "../ProjectTile";
import { usePrefs, prefs } from "../../lib/store";
import ProjectSkeleton from "./ProjectSkeleton";
import "../projects.css";

// Client mirrors of the backend caps (backend/internal/projects/projects.go) so the
// limits are visible/enforced before a wasteful round-trip. Keep in sync.
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024; // maxUploadBytes
// allowedUploadExts (projects.go) — kept here so the picker's accept list and the
// pre-upload validation share one source of truth.
const ALLOWED_UPLOAD_EXTS = [
  ".pdf", ".txt", ".md", ".markdown", ".csv", ".tsv", ".json", ".xml",
  ".yaml", ".yml", ".log", ".docx", ".html", ".htm", ".rtf", ".ini",
];
const UPLOAD_ACCEPT = ALLOWED_UPLOAD_EXTS.join(",");
const MAX_INSTRUCTIONS_CHARS = 8000; // truncateRunes cap on create/update
const MAX_MEMORY_CHARS = 2000;       // truncateRunes cap in AddMemory
const MAX_MEMORY_ITEMS = 200;        // 'memory full (max 200)' guard

// Per-project workspace — Perplexity Spaces / Claude project-detail layout:
//
//   ┌──────────────────────────────────────────────────────────────────┐
//   │ ← All projects 🗂  Project name + description           ⋮          │
//   ├───────────────────────────────────────────┬──────────────────────┤
//   │ ProjectChat (composer + transcript)        │  Instructions card   │
//   │                                            │  Files card          │
//   │                                            │  Memory card         │
//   └───────────────────────────────────────────┴──────────────────────┘
//
// The right rail stacks below the chat under ~1000px.
export default function ProjectPage() {
  return (
    <Suspense fallback={<ProjectSkeleton />}>
      <ProjectPageInner />
    </Suspense>
  );
}

function ProjectPageInner() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { s, locale } = useUI();
  const { user, loading: authLoading } = useAuth();
  // Collapse state shared with the feature sub-sidebar (same pref → the two
  // workspaces feel like one consistent surface).
  const { subSidebarCollapsed } = usePrefs();

  // Failure messages for the rail's save/remove actions. These exist because the
  // fallbacks used to be `s.save` / `s.remove` — i.e. the BUTTON LABELS. A failed
  // instruction save popped an error toast reading just "Save", which says
  // nothing about what went wrong (the same trap already called out for
  // s.deleteProject in deleteProject below). The backend's own error string is
  // still preferred when it sends one; these are the fallback.
  const instructionsFailedMsg = locale === "ar" ? "تعذّر حفظ التعليمات. حاول مجددًا." : "Couldn't save the instructions. Please try again.";
  const settingsFailedMsg = locale === "ar" ? "تعذّر حفظ التغييرات. حاول مجددًا." : "Couldn't save changes. Please try again.";
  const fileRemoveFailedMsg = locale === "ar" ? "تعذّر حذف الملف. حاول مجددًا." : "Couldn't delete the file. Please try again.";
  const memoryAddFailedMsg = locale === "ar" ? "تعذّر حفظ المعلومة. حاول مجددًا." : "Couldn't save the memory. Please try again.";
  const memoryRemoveFailedMsg = locale === "ar" ? "تعذّر حذف المعلومة. حاول مجددًا." : "Couldn't delete the memory. Please try again.";

  const [project, setProject] = useState<Project | null>(null);
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [memory, setMemory] = useState<ProjectMemoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  // Transient (network/5xx) load failure — render a dedicated error state with a
  // Retry affordance instead of falling through to the misleading 'noProjectsYet'.
  const [loadError, setLoadError] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  // Header overflow menu + rename dialog state.
  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  const [savingRename, setSavingRename] = useState(false);
  // Project settings dialog — edit description + icon (the columns are shown on
  // cards/hero but had no UI to set them).
  const [editingSettings, setEditingSettings] = useState(false);
  // Delete is permanent + server-side — confirm via a real Modal (was a
  // jarring native window.confirm).
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // Mobile: the sub-sidebar becomes a slide-in drawer toggled by a floating
  // button (mirrors the feature pages).
  const [subDrawerOpen, setSubDrawerOpen] = useState(false);
  useEffect(() => { setSubDrawerOpen(false); }, [id]);
  // a11y: the mobile drawer is a modal dialog — move focus in on open, restore
  // it on close, and trap Escape (the Esc handler below already closes).
  const drawerRef = useRef<HTMLElement>(null);
  const drawerOpenerRef = useRef<HTMLElement | null>(null);
  // Esc closes the drawer; Tab/Shift+Tab are trapped inside it so a keyboard /
  // screen-reader user can't escape the aria-modal dialog into the chat behind
  // the scrim (mirrors components/Modal.tsx).
  useEffect(() => {
    if (!subDrawerOpen) return;
    const FOCUSABLE = 'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])';
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") { setSubDrawerOpen(false); return; }
      if (e.key !== "Tab") return;
      const root = drawerRef.current;
      if (!root) return;
      const nodes = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE))
        .filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey && (active === first || !root.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !root.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [subDrawerOpen]);
  // Move focus into the drawer when it opens (mobile only — the drawer is
  // off-canvas on desktop) and restore it to the trigger on close.
  useEffect(() => {
    if (!subDrawerOpen) return;
    drawerOpenerRef.current = (document.activeElement as HTMLElement) ?? null;
    const el = drawerRef.current?.querySelector<HTMLElement>(
      'a, button, [tabindex]:not([tabindex="-1"])'
    );
    el?.focus();
    return () => {
      const opener = drawerOpenerRef.current;
      if (opener && typeof opener.focus === "function") opener.focus();
    };
  }, [subDrawerOpen]);
  // Lock body scroll while the drawer is open (mirrors the feature pages).
  useEffect(() => {
    if (!subDrawerOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [subDrawerOpen]);

  // Fetch the project + its files/memory. get() gates 404/403; once the project is
  // confirmed, files and memory load CONCURRENTLY (not nested) and are awaited
  // before clearing `loading` so the rail doesn't paint with empty panels for a
  // tick. A failed files/memory load toasts (distinct from a genuinely-empty
  // panel) so the user knows to retry rather than assuming their data vanished.
  useEffect(() => {
    if (authLoading) return;
    if (!user || !id) return;
    let cancelled = false;
    setLoading(true);
    setNotFound(false);
    setLoadError(false);
    // Fire all three concurrently so files/memory don't wait a full RTT for
    // get() to return. get() still gates 404/403/loadError exactly as before;
    // files/memory keep their own per-call fallback + toast on rejection.
    Promise.allSettled([projectsApi.get(id), projectsApi.memory(id), projectsApi.files(id)])
      .then(([spRes, memRes, filesRes]) => {
        if (cancelled) return;
        const projectOk = spRes.status === "fulfilled";
        if (projectOk) {
          setProject(spRes.value);
        } else {
          const e = spRes.reason as { status?: number; error?: string } | undefined;
          // Non-owner / missing → the same friendly not-found / no-access gate.
          if (e?.status === 404 || e?.status === 403) setNotFound(true);
          else { setLoadError(true); toast.error(e?.error || String(e)); }
        }
        // Only apply / toast files & memory when the project itself loaded — when
        // it didn't, the not-found / load-error gate is the single message
        // shown, exactly as before (no stray memory/files toasts).
        if (projectOk) {
          if (memRes.status === "fulfilled") {
            setMemory(memRes.value);
          } else {
            setMemory([]);
            toast.error(locale === "ar" ? "تعذّر تحميل الذاكرة." : "Couldn’t load memory.");
          }
          if (filesRes.status === "fulfilled") {
            setFiles(filesRes.value);
          } else {
            setFiles([]);
            toast.error(locale === "ar" ? "تعذّر تحميل الملفات." : "Couldn’t load files.");
          }
        }
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user, id, reloadTick]);

  // Close the header overflow menu on outside click / Escape.
  useEffect(() => {
    if (!menuOpen) return;
    function onDoc(e: MouseEvent) {
      const t = e.target as HTMLElement;
      if (!t.closest?.(".sp-menu-wrap")) setMenuOpen(false);
    }
    function onKey(e: KeyboardEvent) { if (e.key === "Escape") setMenuOpen(false); }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  // `onRefetchFail` lets the caller apply the known optimistic delta (e.g. drop
  // the just-deleted id) so a failed REFETCH degrades to the correct state
  // instead of leaving stale rows on screen. We also warn so the user knows the
  // shown list may be approximate until a manual reload.
  async function refreshFiles(onRefetchFail?: () => void) {
    try {
      const fl = await projectsApi.files(id);
      setFiles(fl);
      // Keep the header/index file count in sync after add/remove.
      setProject((sp) => (sp ? { ...sp, fileCount: fl.length } : sp));
    } catch {
      if (onRefetchFail) onRefetchFail();
      toast.error(locale === "ar" ? "تعذّر تحديث الملفات — قد تكون القائمة قديمة." : "Couldn’t refresh files — the list may be out of date.");
    }
  }

  // Re-fetch memory after every add/remove so the card reflects server truth
  // (e.g. the server-assigned id/kind/source on a freshly added item).
  const refreshMemory = useCallback(async (onRefetchFail?: () => void) => {
    try { setMemory(await projectsApi.memory(id)); }
    catch {
      if (onRefetchFail) onRefetchFail();
      toast.error(locale === "ar" ? "تعذّر تحديث الذاكرة — قد تكون القائمة قديمة." : "Couldn’t refresh memory — the list may be out of date.");
    }
  }, [id, locale]);

  // The composer's (+) → Add file uploads from inside ProjectChat; it fires
  // this event so the Files & folders panel stays in sync.
  useEffect(() => {
    const onChanged = () => { refreshFiles(); };
    window.addEventListener("aiworkspace:project-files-changed", onChanged);
    return () => window.removeEventListener("aiworkspace:project-files-changed", onChanged);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  function openRename() {
    if (!project) return;
    setMenuOpen(false);
    setRenameDraft(project.name || "");
    setRenaming(true);
  }
  async function submitRename() {
    if (!project) return;
    const name = renameDraft.trim();
    if (!name || name === project.name) { setRenaming(false); return; }
    setSavingRename(true);
    try {
      const updated = await projectsApi.update(id, { name });
      // Merge, don't replace — the update response may omit derived fields
      // (e.g. fileCount) that we already hold.
      setProject((sp) => (sp ? { ...sp, ...updated } : updated));
      toast.success(s.saved);
      setRenaming(false);
    } catch (e) {
      // Leave the dialog open so the user can retry — but SAY it failed
      // (it used to fail in complete silence).
      toast.error((e as { error?: string })?.error || (locale === "ar" ? "تعذّر تغيير الاسم، حاول مجددًا." : "Couldn't rename. Please try again."));
    } finally {
      setSavingRename(false);
    }
  }
  async function deleteProject() {
    setDeleting(true);
    try {
      await projectsApi.remove(id);
      // We navigate away, so the user never sees the card disappear from the
      // index — without this they land on /projects with no statement that the
      // delete succeeded. Fired before the push; the Toaster is mounted in
      // AppShell, above the router, so it survives the navigation.
      toast.success(locale === "ar" ? "تم حذف المشروع" : "Project deleted");
      router.push("/projects");
    } catch (e) {
      // s.deleteProject is the ACTION label, not an error — use a real message.
      toast.error((e as { error?: string })?.error || (locale === "ar" ? "تعذّر حذف المشروع، حاول مجددًا." : "Couldn't delete the project. Please try again."));
      setDeleting(false);
      setConfirmingDelete(false);
    }
  }

  if (authLoading) {
    return <ProjectSkeleton />;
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
  if (notFound) {
    return (
      <div className="sp-gate">
        <h1>{s.projectNotFound}</h1>
        <p><Link href="/projects" className="sp-back">{s.allProjects}</Link></p>
      </div>
    );
  }
  if (loading && !project) {
    return <ProjectSkeleton />;
  }
  if (loadError && !project) {
    return (
      <div className="sp-gate">
        <h1>{locale === "ar" ? "تعذّر تحميل المشروع" : "Couldn’t load this project"}</h1>
        <p>{locale === "ar" ? "حدث خطأ أثناء التحميل." : "Something went wrong while loading."}</p>
        <p>
          <button type="button" className="sp-back" onClick={() => setReloadTick((t) => t + 1)}>
            {locale === "ar" ? "إعادة المحاولة" : "Retry"}
          </button>
        </p>
      </div>
    );
  }
  if (!project) {
    return (
      <div className="sp-gate">
        <h1>{s.noProjectsYet}</h1>
        <p><Link href="/projects" className="sp-back">{s.allProjects}</Link></p>
      </div>
    );
  }

  return (
    <div
      className="project-page sp-2col"
      data-subsb-mobile-open={subDrawerOpen}
      style={{ "--spsb-w": subSidebarCollapsed ? "64px" : "232px" } as React.CSSProperties}
    >
      {/* Mobile-only second hamburger — opens THIS project's sub-sidebar as a
          drawer. Renders next to the main sidebar's hamburger (owned by
          AppShell); hidden on desktop and while the main drawer is open. */}
      <button
        type="button"
        className="sp-mobile-subsb-btn"
        aria-label={locale === "ar" ? "فتح لوحة المشروع" : "Open project panel"}
        aria-expanded={subDrawerOpen}
        onClick={() => setSubDrawerOpen((v) => !v)}
      >
        {I.sidebar}
      </button>
      {/* Per-project SUB-SIDEBAR — mirrors the feature workspace pattern:
          ← All projects → header (icon + name + ⋮ rename/delete + collapse) →
          + New → the workspace panels (Instructions / Files & folders / Memory). */}
      <aside
        ref={drawerRef}
        className="sp-subsb"
        aria-label={s.projectsHeader}
        data-collapsed={subSidebarCollapsed}
        role={subDrawerOpen ? "dialog" : undefined}
        aria-modal={subDrawerOpen ? true : undefined}
      >
        <div className="sp-subsb-topbar">
          <Link href="/projects" className="sp-subsb-back">
            <span aria-hidden="true">{locale === "ar" ? "→" : "←"}</span>
            <span>{s.allProjects}</span>
          </Link>
          {/* Sidebar collapse/expand toggle — moved up next to the back button,
              pinned to the inline-end (right) edge of the sidebar. */}
          <button
            type="button"
            className="sp-subsb-collapse"
            aria-label={locale === "ar" ? "طي/فتح الشريط الجانبي" : "Collapse/expand sidebar"}
            title={locale === "ar" ? "طي/فتح" : "Collapse/expand"}
            onClick={prefs.toggleSubSidebar}
          >
            {I.sidebar}
          </button>
          {/* Mobile-only: explicit [X] to close the open drawer. */}
          <button
            type="button"
            className="sp-subsb-mobile-close"
            aria-label={locale === "ar" ? "إغلاق" : "Close"}
            onClick={() => setSubDrawerOpen(false)}
          >
            {I.x}
          </button>
        </div>
        <header className="sp-subsb-head">
          <ProjectTile icon={project.icon} className="sp-tile-sm" />
          <div className="sp-subsb-title">
            <span className="t" title={project.description || project.name} dir="auto">{project.name}</span>
            <span className="sub">{locale === "ar" ? "مشروع" : "Project"}</span>
          </div>
          <div className="sp-menu-wrap">
            <button
              type="button"
              className="sp-menu-btn"
              aria-label={s.more}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
            >
              {I.dotsV}
            </button>
            {menuOpen && (
              <div className="sp-menu" role="menu">
                <button type="button" className="sp-menu-item" onClick={openRename}>
                  {I.edit}<span>{s.rename}</span>
                </button>
                <button type="button" className="sp-menu-item" onClick={() => { setMenuOpen(false); setEditingSettings(true); }}>
                  {I.instructions}<span>{locale === "ar" ? "تخصيص المشروع" : "Customize project"}</span>
                </button>
                <button type="button" className="sp-menu-item is-danger" onClick={() => { setMenuOpen(false); setConfirmingDelete(true); }}>
                  {I.trash}<span>{s.deleteProject}</span>
                </button>
              </div>
            )}
          </div>
        </header>

        <button
          type="button"
          className="sp-subsb-new"
          onClick={() => { setSubDrawerOpen(false); router.push(`/projects/${encodeURIComponent(id)}?n=${Date.now()}`); }}
          title={s.newChat}
        >
          {I.plus}<span>{s.newChat}</span>
        </button>

        <div className="sp-subsb-panels">
          <InstructionsCard
            value={project.instructions || ""}
            onSave={async (v) => {
              // Surface failures as a toast (and re-throw) so the card stays in
              // edit mode for a retry instead of silently swallowing the error.
              try {
                const updated = await projectsApi.update(id, { instructions: v });
                setProject((sp) => (sp ? { ...sp, ...updated } : updated));
                // Tell the open chat the system-prompt prefix changed so it
                // re-syncs the project the same way it does after file uploads —
                // otherwise it keeps grounding on the stale instructions.
                window.dispatchEvent(new CustomEvent("aiworkspace:project-corpus-changed"));
                toast.success(s.saved);
              } catch (e) {
                toast.error((e as { error?: string })?.error || instructionsFailedMsg);
                throw e;
              }
            }}
          />
          <FilesCard
            files={files}
            onUpload={async (fl) => {
              // Backend takes ONE file per call — loop, isolating per-file
              // failures so a single bad file doesn't silently drop the rest.
              let okCount = 0;
              for (const f of Array.from(fl)) {
                // Validate client-side BEFORE the round-trip so an oversized /
                // unsupported file isn't uploaded over the wire just to be 4xx'd.
                const ext = f.name.slice(f.name.lastIndexOf(".")).toLowerCase();
                if (f.size > MAX_UPLOAD_BYTES) {
                  toast.error(locale === "ar" ? `"${f.name}" أكبر من الحد (100 ميغابايت كحد أقصى).` : `${f.name} is too large (max 100 MB).`);
                  continue;
                }
                if (!f.name.includes(".") || !ALLOWED_UPLOAD_EXTS.includes(ext)) {
                  toast.error(locale === "ar" ? `"${f.name}": نوع غير مدعوم.` : `${f.name}: unsupported type.`);
                  continue;
                }
                try { await projectsApi.upload(id, f); okCount++; }
                catch (e) {
                  // Map common backend statuses to friendly localized messages.
                  const status = (e as { status?: number })?.status;
                  const msg = status === 413
                    ? (locale === "ar" ? `"${f.name}" أكبر من الحد (100 ميغابايت كحد أقصى).` : `${f.name} is too large (max 100 MB).`)
                    : status === 415
                      ? (locale === "ar" ? `"${f.name}": نوع غير مدعوم.` : `${f.name}: unsupported type.`)
                      : `${f.name}: ${(e as { error?: string })?.error || (locale === "ar" ? "فشل الرفع" : "upload failed")}`;
                  toast.error(msg);
                }
              }
              await refreshFiles();
              // Arabic counted nouns don't take one fixed form the way the old
              // `${n} ملف` assumed — that reads as broken Arabic for every count
              // above one. Dual (2), plural (3-10) and the accusative singular
              // (11+) are all different words, so branch on the count. English
              // loses the "file(s)" placeholder-speak at the same time.
              if (okCount > 0) {
                toast.success(
                  locale === "ar"
                    ? okCount === 1 ? "تمت إضافة ملف واحد"
                      : okCount === 2 ? "تمت إضافة ملفين"
                      : okCount <= 10 ? `تمت إضافة ${okCount} ملفات`
                      : `تمت إضافة ${okCount} ملفًا`
                    : okCount === 1 ? "1 file added" : `${okCount} files added`,
                );
              }
            }}
            onRemove={async (fileId) => {
              try { await projectsApi.removeFile(id, fileId); }
              catch (e) { toast.error((e as { error?: string })?.error || fileRemoveFailedMsg); return; }
              // No success toast: unlike a chat/project delete this is NOT
              // optimistic — the row only leaves the open list after the server
              // confirms, so its disappearance already IS the confirmation.
              // Apply the known delete delta locally so a failed refetch still
              // drops the row instead of leaving a now-deleted file on screen.
              await refreshFiles(() => {
                setFiles((cur) => cur.filter((f) => f.id !== fileId));
                setProject((sp) => (sp ? { ...sp, fileCount: Math.max(0, (sp.fileCount || 1) - 1) } : sp));
              });
            }}
          />
          <MemoryCard
            items={memory}
            onAdd={async (content, kind) => {
              try {
                await projectsApi.addMemory(id, content, kind);
                await refreshMemory();
              } catch (e) {
                // Surface the server's 'memory full (max 200)' guard (and any
                // other failure) instead of failing silently.
                toast.error((e as { error?: string })?.error || memoryAddFailedMsg);
                throw e;
              }
            }}
            onRemove={async (memId) => {
              try { await projectsApi.removeMemory(id, memId); }
              catch (e) { toast.error((e as { error?: string })?.error || memoryRemoveFailedMsg); return; }
              // No success toast — same reasoning as file removal above: the row
              // only leaves the list once the server has confirmed.
              // Apply the delete delta locally so a failed refetch still removes
              // the row rather than leaving a deleted item visible.
              await refreshMemory(() => setMemory((cur) => cur.filter((m) => m.id !== memId)));
            }}
          />
        </div>

        {/* This project's threads — History › lives in the sub-sidebar now
            (feature-sidebar parity). Opening a thread sets ?c= which
            ProjectChat picks up. */}
        <ProjectThreads
          projectId={id}
          onOpen={(cid) => {
            setSubDrawerOpen(false);
            router.push(`/projects/${encodeURIComponent(id)}?c=${encodeURIComponent(cid)}`);
          }}
        />

        {/* Account menu foot — the main app sidebar is hidden on a project page, so
            the project sub-sidebar carries the account chip (pinned to the bottom). */}
        <SidebarAccount compact={subSidebarCollapsed} />
      </aside>

      {/* Tap-to-close backdrop for the mobile sub-sidebar drawer. */}
      <div
        className="sp-subsb-backdrop"
        onClick={() => setSubDrawerOpen(false)}
        aria-hidden="true"
      />

      <section className="sp-chat-col">
        <ProjectChat
          project={project}
          memory={memory.map((m) => m.content)}
          // Lift model-pin changes + the on-focus corpus re-fetch into the page
          // so the rail/header don't ground on a stale project snapshot. Merge
          // (don't replace) to preserve derived fields like fileCount.
          onProjectChange={(patch) => setProject((sp) => (sp ? { ...sp, ...patch } : sp))}
        />
      </section>

      {/* Rename dialog */}
      <Modal open={renaming} onClose={() => setRenaming(false)} title={s.rename} width={420}>
        <input
          type="text"
          className="feat-modal-input"
          placeholder={s.projectNameLabel}
          value={renameDraft}
          onChange={(e) => setRenameDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submitRename(); } }}
          dir="auto"
          autoFocus
        />
        <div className="feat-modal-foot">
          <button
            type="button"
            className="feat-btn-secondary"
            onClick={() => setRenaming(false)}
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

      {/* Project settings — description + icon */}
      <SettingsModal
        open={editingSettings}
        onClose={() => setEditingSettings(false)}
        description={project.description || ""}
        icon={project.icon || ""}
        onSave={async (patch) => {
          try {
            const updated = await projectsApi.update(id, patch);
            setProject((sp) => (sp ? { ...sp, ...updated } : updated));
            toast.success(s.saved);
          } catch (e) {
            toast.error((e as { error?: string })?.error || settingsFailedMsg);
            throw e;
          }
        }}
      />

      {/* Delete confirmation */}
      <Modal
        open={confirmingDelete}
        onClose={() => { if (!deleting) setConfirmingDelete(false); }}
        title={s.deleteProject}
        width={420}
      >
        <p style={{ margin: 0, color: "var(--muted)", fontSize: 14, lineHeight: 1.5 }}>
          {locale === "ar"
            ? `سيتم حذف "${project.name}" نهائيًا بكل ملفاته وذاكرته. لا يمكن التراجع عن هذا الإجراء.`
            : `"${project.name}" will be permanently deleted along with its files and memory. This can't be undone.`}
        </p>
        <div className="feat-modal-foot">
          <button
            type="button"
            className="feat-btn-secondary"
            onClick={() => setConfirmingDelete(false)}
            disabled={deleting}
          >{s.cancel}</button>
          <button
            type="button"
            className="feat-btn-primary is-danger"
            onClick={deleteProject}
            disabled={deleting}
          >{deleting ? (locale === "ar" ? "جارٍ الحذف…" : "Deleting…") : s.deleteProject}</button>
        </div>
      </Modal>
    </div>
  );
}

// ─── Instructions row (compact, opens a modal editor — feature-sidebar style) ─
function InstructionsCard({
  value,
  onSave,
}: {
  value: string;
  onSave: (v: string) => Promise<void>;
}) {
  const { s, locale } = useUI();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  const dirty = draft !== value;

  // Track the latest persisted value as the baseline whenever the modal is
  // closed, so `dirty`/Save stay correct if `value` changes from outside (e.g.
  // an edit in another tab + refresh) and any external opener sees fresh text.
  useEffect(() => { if (!open) setDraft(value); }, [value, open]);

  async function save() {
    setSaving(true);
    // onSave re-throws on failure; keep the modal open so the user can retry.
    try { await onSave(draft); setOpen(false); }
    catch { /* error already surfaced by the parent */ }
    finally { setSaving(false); }
  }

  // Guard against silently dropping unsaved edits on Escape / backdrop / Cancel.
  function requestClose() {
    if (saving) return;
    if (dirty && !window.confirm(
      locale === "ar"
        ? "لديك تغييرات غير محفوظة. تجاهلها؟"
        : "You have unsaved changes. Discard them?"
    )) return;
    setOpen(false);
  }

  return (
    <>
      <div className="feat-subsb-row">
        <span className="feat-subsb-row-icon" aria-hidden="true">{I.instructions}</span>
        <button
          type="button"
          className="feat-subsb-row-label"
          onClick={() => { setDraft(value); setOpen(true); }}
        >{s.instructions}</button>
        {/* Presence indicator — a dot when instructions are set, so the
            configured-vs-empty state is visible without opening the modal
            (mirrors the count badges on Files/Memory). */}
        {value.trim() !== "" && (
          <span
            className="feat-subsb-row-count"
            title={value}
            aria-label={locale === "ar" ? "تم ضبط التعليمات" : "Instructions set"}
          >●</span>
        )}
        <button
          type="button"
          className="feat-subsb-row-add"
          onClick={() => { setDraft(value); setOpen(true); }}
          aria-label={s.instructions}
          title={s.instructions}
        >{I.plus}</button>
      </div>
      <Modal open={open} onClose={requestClose} title={s.instructions} width={620}>
        <textarea
          className="sp-instr-textarea"
          placeholder={s.instructionsTellHint}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={10}
          maxLength={MAX_INSTRUCTIONS_CHARS}
          dir="auto"
          autoFocus
        />
        <div className="feat-modal-foot">
          {/* Mirror the server cap client-side so the 8000-rune truncation can't
              silently drop pasted text. */}
          <span className="sp-char-count" aria-live="polite" style={{ marginInlineEnd: "auto", color: "var(--muted)", fontSize: 12 }}>
            {draft.length}/{MAX_INSTRUCTIONS_CHARS}
          </span>
          <button type="button" className="feat-btn-secondary" onClick={requestClose} disabled={saving}>{s.cancel}</button>
          <button type="button" className="feat-btn-primary" onClick={save} disabled={saving || !dirty}>{saving ? s.saving : s.save}</button>
        </div>
      </Modal>
    </>
  );
}

// ─── Files row (compact, opens a modal — feature-sidebar style) ───────────────
function FilesCard({
  files,
  onUpload,
  onRemove,
}: {
  files: ProjectFile[];
  onUpload: (fl: FileList) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
}) {
  const { s, locale } = useUI();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  // Per-row delete state (disable/spinner the button + a Modal confirm) instead
  // of a jarring native confirm + an always-clickable button.
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ProjectFile | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  async function onFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const fl = e.target.files;
    if (!fl || fl.length === 0) return;
    setBusy(true);
    try { await onUpload(fl); } finally { setBusy(false); }
    if (inputRef.current) inputRef.current.value = "";
  }

  // Reuse the same upload path for files dropped onto the dropzone.
  async function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragActive(false);
    const fl = e.dataTransfer?.files;
    if (!fl || fl.length === 0) return;
    setBusy(true);
    try { await onUpload(fl); } finally { setBusy(false); }
  }

  // Delete is permanent — it CASCADE-removes the file's indexed chunks. Confirm
  // via a Modal (matching the project-delete flow) and disable the row meanwhile.
  async function confirmDelete() {
    const f = pendingDelete;
    if (!f) return;
    setDeletingId(f.id);
    try { await onRemove(f.id); }
    finally { setDeletingId(null); setPendingDelete(null); }
  }

  return (
    <>
      <button type="button" className="feat-subsb-row feat-subsb-row-button" onClick={() => setOpen(true)}>
        <span className="feat-subsb-row-icon" aria-hidden="true">{I.folder}</span>
        <span className="feat-subsb-row-label as-text">{s.filesFolders}</span>
        {files.length > 0 && <span className="feat-subsb-row-count">{files.length}</span>}
        <span className="feat-subsb-row-chev" aria-hidden="true">{I.chevR}</span>
      </button>
      <input
        ref={inputRef}
        type="file"
        multiple
        hidden
        accept={UPLOAD_ACCEPT}
        aria-label={s.addFile}
        onChange={onFiles}
      />
      <Modal open={open} onClose={() => setOpen(false)} title={s.filesFolders} width={520}>
        {files.length === 0 ? (
          <div
            className="sp-dropzone"
            data-drag-active={dragActive || undefined}
            onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
            onDragLeave={() => setDragActive(false)}
            onDrop={onDrop}
          >{s.filesHint}</div>
        ) : (
          <ul
            className="sp-file-list"
            onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
            onDragLeave={() => setDragActive(false)}
            onDrop={onDrop}
            data-drag-active={dragActive || undefined}
          >
            {files.map((f) => {
              const notIndexed = !f.hasText || f.chunkCount === 0;
              return (
              <li key={f.id} className="sp-file-row">
                <span className="sp-file-icon" aria-hidden="true">{I.doc}</span>
                <span className="sp-file-name" title={f.name} dir="auto">{f.name}</span>
                {/* No extracted text → the file can't be retrieved into chat
                    context; warn instead of showing an identical success row. */}
                {notIndexed && (
                  <span
                    className="sp-file-warn"
                    title={locale === "ar"
                      ? "تعذّر استخراج نص — لن يُستخدم هذا الملف للإجابة على الأسئلة (قد يكون ملف PDF ممسوحًا/صورة)."
                      : "No text could be extracted — this file won’t be used to answer questions (it may be a scanned/image PDF)."}
                    style={{ color: "var(--warn, #b45309)", fontSize: 12, whiteSpace: "nowrap" }}
                  >⚠ {locale === "ar" ? "لا يمكن البحث فيه" : "Not indexed"}</span>
                )}
                <span className="sp-file-size">{prettyBytes(f.sizeBytes)}</span>
                <button
                  type="button"
                  className="sp-row-del"
                  onClick={() => setPendingDelete(f)}
                  disabled={deletingId === f.id}
                  aria-label={s.remove}
                  title={s.remove}
                >{deletingId === f.id ? "…" : "×"}</button>
              </li>
            ); })}
          </ul>
        )}
        <div className="feat-modal-foot">
          <button type="button" className="feat-btn-secondary" onClick={() => setOpen(false)}>{s.cancel}</button>
          <button type="button" className="feat-btn-primary" onClick={() => inputRef.current?.click()} disabled={busy}>{busy ? s.saving : s.addFile}</button>
        </div>
      </Modal>

      {/* File-delete confirmation — same Modal pattern as the project delete. */}
      <Modal
        open={pendingDelete !== null}
        onClose={() => { if (!deletingId) setPendingDelete(null); }}
        title={s.remove}
        width={420}
      >
        <p style={{ margin: 0, color: "var(--muted)", fontSize: 14, lineHeight: 1.5 }}>
          {locale === "ar"
            ? `حذف "${pendingDelete?.name}" نهائيًا من هذا المشروع؟ سيُزال من الفهرس أيضًا.`
            : `Permanently delete "${pendingDelete?.name}" from this project? It will also be removed from the index.`}
        </p>
        <div className="feat-modal-foot">
          <button type="button" className="feat-btn-secondary" onClick={() => setPendingDelete(null)} disabled={deletingId !== null}>{s.cancel}</button>
          <button type="button" className="feat-btn-primary is-danger" onClick={confirmDelete} disabled={deletingId !== null}>
            {deletingId !== null ? (locale === "ar" ? "جارٍ الحذف…" : "Deleting…") : s.remove}
          </button>
        </div>
      </Modal>
    </>
  );
}

// ─── Memory row (compact, opens a modal — modelled on FilesCard) ──────────────
// Facts the assistant carries into every chat in this project. Backed by the
// projects.memory / addMemory / removeMemory API (server caps at 200 items).
function MemoryCard({
  items,
  onAdd,
  onRemove,
}: {
  items: ProjectMemoryItem[];
  onAdd: (content: string, kind: string) => Promise<void>;
  onRemove: (memId: string) => Promise<void>;
}) {
  const { s, locale } = useUI();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  // Kind selector — 'fact' (default) vs 'preference' (how the assistant should
  // behave). connector_state is reserved for the connector-sync path.
  const [kind, setKind] = useState<"fact" | "preference">("fact");
  const [busy, setBusy] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<ProjectMemoryItem | null>(null);

  const full = items.length >= MAX_MEMORY_ITEMS;

  // Localise the source/kind badge — raw tokens ('fact'/'connector') were shown
  // untranslated in both locales.
  function kindLabel(m: ProjectMemoryItem): string {
    if (m.source?.startsWith("connector:")) return locale === "ar" ? "موصّل" : "Connector";
    switch (m.kind) {
      case "preference": return locale === "ar" ? "تفضيل" : "Preference";
      case "connector_state": return locale === "ar" ? "موصّل" : "Connector";
      default: return locale === "ar" ? "حقيقة" : "Fact";
    }
  }

  async function add() {
    const content = draft.trim();
    if (!content || busy || full) return;
    setBusy(true);
    // onAdd re-throws on failure (incl. the 'memory full (max 200)' guard);
    // keep the draft so the user can retry.
    try { await onAdd(content, kind); setDraft(""); }
    catch { /* error already surfaced by the parent */ }
    finally { setBusy(false); }
  }

  // Don't silently drop a typed-but-unsubmitted draft on close (mirrors
  // InstructionsCard's guard).
  function requestClose() {
    if (busy) return;
    if (draft.trim() && !window.confirm(
      locale === "ar" ? "لديك نص غير محفوظ. تجاهله؟" : "You have unsaved text. Discard it?"
    )) return;
    setDraft("");
    setOpen(false);
  }

  async function confirmDelete() {
    const m = pendingDelete;
    if (!m) return;
    try { await onRemove(m.id); }
    finally { setPendingDelete(null); }
  }

  return (
    <>
      <button type="button" className="feat-subsb-row feat-subsb-row-button" onClick={() => setOpen(true)}>
        <span className="feat-subsb-row-icon" aria-hidden="true">{I.instructions}</span>
        <span className="feat-subsb-row-label as-text">{s.memoryPanel}</span>
        {items.length > 0 && <span className="feat-subsb-row-count">{items.length}</span>}
        <span className="feat-subsb-row-chev" aria-hidden="true">{I.chevR}</span>
      </button>
      <Modal open={open} onClose={requestClose} title={s.memoryPanel} width={520}>
        <p style={{ margin: "0 0 4px", color: "var(--muted)", fontSize: 13, lineHeight: 1.5 }}>
          {s.memoryHint}
        </p>
        {/* Surface the 200-item cap so it isn't only discovered via a rejection. */}
        <p style={{ margin: "0 0 10px", color: full ? "var(--warn, #b45309)" : "var(--muted)", fontSize: 12 }}>
          {items.length} / {MAX_MEMORY_ITEMS}
          {full && (locale === "ar" ? " — الذاكرة ممتلئة" : " — memory full")}
        </p>
        {items.length > 0 && (
          <ul className="sp-file-list">
            {items.map((m) => (
              <li key={m.id} className="sp-file-row">
                <span className="sp-file-name" title={m.content} dir="auto" style={{ whiteSpace: "normal" }}>{m.content}</span>
                {((m.source && m.source !== "user") || m.kind === "preference") && (
                  <span className="sp-mem-kind" title={m.source} style={{ fontSize: 11, color: "var(--muted)", whiteSpace: "nowrap" }}>{kindLabel(m)}</span>
                )}
                <button
                  type="button"
                  className="sp-row-del"
                  onClick={() => setPendingDelete(m)}
                  aria-label={s.remove}
                  title={s.remove}
                >×</button>
              </li>
            ))}
          </ul>
        )}
        {/* Kind selector — Fact vs Preference. */}
        <div role="radiogroup" aria-label={locale === "ar" ? "النوع" : "Kind"} style={{ display: "flex", gap: 8, marginTop: 12 }}>
          {(["fact", "preference"] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => setKind(k)}
              className="feat-btn-secondary"
              style={kind === k ? { borderColor: "var(--accent, var(--ink))", fontWeight: 600 } : undefined}
            >{k === "fact" ? (locale === "ar" ? "حقيقة" : "Fact") : (locale === "ar" ? "تفضيل" : "Preference")}</button>
          ))}
        </div>
        <textarea
          className="sp-instr-textarea"
          placeholder={locale === "ar" ? "أضف معلومة يتذكّرها المساعد…" : "Add a fact the assistant should remember…"}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); add(); } }}
          rows={3}
          maxLength={MAX_MEMORY_CHARS}
          dir="auto"
          disabled={full}
          style={{ marginTop: 8 }}
        />
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 4, color: "var(--muted)", fontSize: 12 }}>
          <span>{locale === "ar" ? "⌘/Ctrl+Enter للإضافة" : "⌘/Ctrl+Enter to add"}</span>
          <span aria-live="polite">{draft.length}/{MAX_MEMORY_CHARS}</span>
        </div>
        <div className="feat-modal-foot">
          <button type="button" className="feat-btn-secondary" onClick={requestClose}>{s.cancel}</button>
          <button type="button" className="feat-btn-primary" onClick={add} disabled={busy || full || !draft.trim()} title={full ? (locale === "ar" ? "الذاكرة ممتلئة (200 كحد أقصى)" : "Memory full (max 200)") : undefined}>{busy ? s.saving : s.addMemory}</button>
        </div>
      </Modal>

      {/* Memory-delete confirmation (parity with file delete). */}
      <Modal open={pendingDelete !== null} onClose={() => setPendingDelete(null)} title={s.remove} width={400}>
        <p style={{ margin: 0, color: "var(--muted)", fontSize: 14, lineHeight: 1.5 }}>
          {locale === "ar" ? "حذف هذه المعلومة؟" : "Delete this memory?"}
        </p>
        <div className="feat-modal-foot">
          <button type="button" className="feat-btn-secondary" onClick={() => setPendingDelete(null)}>{s.cancel}</button>
          <button type="button" className="feat-btn-primary is-danger" onClick={confirmDelete}>{s.remove}</button>
        </div>
      </Modal>
    </>
  );
}

// ─── Project settings (description + icon) ──────────────────────────────────────
// The description column shows on cards/hero and the icon on the tile, but
// there was no UI to set either — this dialog (opened from the ⋮ menu) does.
const ICON_CHOICES = ["📁", "📚", "💼", "🧪", "⚖️", "🩺", "💡", "🚀", "📊", "🗂️", "✍️", "🎓"];
function SettingsModal({
  open,
  onClose,
  description,
  icon,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  description: string;
  icon: string;
  onSave: (patch: { description?: string; icon?: string }) => Promise<void>;
}) {
  const { s, locale } = useUI();
  const [descDraft, setDescDraft] = useState(description);
  const [iconDraft, setIconDraft] = useState(icon || "📁");
  const [saving, setSaving] = useState(false);
  const radioRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // Re-seed drafts from props each time the dialog opens.
  useEffect(() => {
    if (open) { setDescDraft(description); setIconDraft(icon || "📁"); }
  }, [open, description, icon]);

  const dirty = descDraft.trim() !== description || (iconDraft.trim() || "📁") !== (icon || "📁");

  // Guard accidental discard on Escape / backdrop click (parity with
  // InstructionsCard / the longer-form description edit).
  function requestClose() {
    if (saving) return;
    if (dirty && !window.confirm(
      locale === "ar" ? "لديك تغييرات غير محفوظة. تجاهلها؟" : "You have unsaved changes. Discard them?"
    )) return;
    onClose();
  }

  async function save() {
    setSaving(true);
    try {
      // Only send icon when it actually changed — otherwise a description-only
      // edit would clobber an intentionally-unset icon ('') to '📁'.
      const patch: { description?: string; icon?: string } = { description: descDraft.trim() };
      if (iconDraft && iconDraft !== (icon || "📁")) patch.icon = iconDraft;
      await onSave(patch);
      onClose();
    } catch { /* error already surfaced by the parent */ }
    finally { setSaving(false); }
  }

  // ARIA radiogroup keyboard contract: arrow keys move selection + focus, one
  // tab stop (roving tabindex). Mirrors the model-picker pattern in ProjectChat.
  function onRadioKey(e: React.KeyboardEvent, idx: number) {
    let next = idx;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (idx + 1) % ICON_CHOICES.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = (idx - 1 + ICON_CHOICES.length) % ICON_CHOICES.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = ICON_CHOICES.length - 1;
    else return;
    e.preventDefault();
    setIconDraft(ICON_CHOICES[next]);
    radioRefs.current[next]?.focus();
  }

  // The checked radio is the single tab stop; if none matches (custom icon),
  // fall back to the first so the group is still reachable.
  const checkedIdx = Math.max(0, ICON_CHOICES.indexOf(iconDraft));

  return (
    <Modal open={open} onClose={requestClose} title={locale === "ar" ? "تخصيص المشروع" : "Customize project"} width={460}>
      <label className="sp-field-label" style={{ display: "block", marginBottom: 6 }}>
        {locale === "ar" ? "الأيقونة" : "Icon"}
      </label>
      <div role="radiogroup" aria-label={locale === "ar" ? "الأيقونة" : "Icon"} style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 16 }}>
        {ICON_CHOICES.map((em, i) => {
          const checked = em === iconDraft;
          return (
          <button
            key={em}
            ref={(el) => { radioRefs.current[i] = el; }}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={em}
            tabIndex={i === checkedIdx ? 0 : -1}
            onClick={() => setIconDraft(em)}
            onKeyDown={(e) => onRadioKey(e, i)}
            style={{
              width: 44, height: 44, fontSize: 20, lineHeight: 1, cursor: "pointer",
              borderRadius: 10,
              // Filled tint + thicker ring on selection so it doesn't rely on a
              // single thin outline (low-vision friendliness).
              background: checked ? "var(--cyan-soft)" : "var(--bg-2)",
              border: `2px solid ${checked ? "var(--accent, var(--ink))" : "var(--border)"}`,
              outline: checked ? "2px solid var(--accent, var(--ink))" : "none",
              outlineOffset: 1,
              display: "inline-flex", alignItems: "center", justifyContent: "center",
            }}
          >{em}</button>
        ); })}
      </div>
      <label className="sp-field-label" htmlFor="sp-desc" style={{ display: "block", marginBottom: 6 }}>
        {locale === "ar" ? "الوصف" : "Description"}
      </label>
      <textarea
        id="sp-desc"
        className="sp-instr-textarea"
        placeholder={locale === "ar" ? "وصف مختصر لهذا المشروع…" : "A short description for this project…"}
        value={descDraft}
        onChange={(e) => setDescDraft(e.target.value)}
        rows={3}
        dir="auto"
        autoFocus
      />
      <div className="feat-modal-foot">
        <button type="button" className="feat-btn-secondary" onClick={requestClose} disabled={saving}>{s.cancel}</button>
        <button type="button" className="feat-btn-primary" onClick={save} disabled={saving}>{saving ? s.saving : s.save}</button>
      </div>
    </Modal>
  );
}


// ─── helpers ──────────────────────────────────────────────────────────────
function prettyBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
