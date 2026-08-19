"use client";

import { toast } from "sonner";
import { notFound, useParams, useSearchParams } from "next/navigation";
import React, { Suspense, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useUI } from "../../lib/ui-context";
import { useAuth } from "../../lib/auth-context";
import { usePrefs } from "../../lib/store";
import { features as featuresApi, type Feature, type FeatureFile } from "../../lib/api";
import { I } from "../../icons";
import { Modal } from "../../components/Modal";
import { FeatureChat } from "./FeatureChat";
import FeatureSkeleton from "./FeatureSkeleton";
import { PresentationSidebar } from "./PresentationSidebar";
import { FeatureSubSidebar } from "./FeatureSubSidebar";
import "./feature.css";
// Each of these large, mutually-exclusive studio surfaces renders for exactly
// one slug. Loading them statically pulls all their JS (and CSS — presentation
// .css ~194KB) into the single /features/[slug] route chunk for every feature
// route. next/dynamic splits each into its own on-demand chunk that loads only
// when its slug branch mounts. They are client-only components rendered inside
// conditional branches, so deferring them is behavior-preserving.
const PresentationStudio = dynamic(
  () => import("./PresentationStudio").then((m) => m.PresentationStudio),
  // `chromeless`: this fallback mounts INSIDE the already-rendered
  // `.feat-shell` (page.tsx renders the shell, then this section), so the
  // full-shell variant would draw a second sub-sidebar and topbar on top of the
  // real ones. FeatureSkeleton's own doc block claimed both dynamic() fallbacks
  // already passed this; neither did.
  { loading: () => <FeatureSkeleton slug="presentation" chromeless /> },
);
const CinemaStudio = dynamic(
  () => import("./CinemaStudio").then((m) => m.CinemaStudio),
  // Cinema renders its own full-bleed shell, so the fallback must not draw the
  // .feat-shell chrome a second time underneath it.
  { loading: () => <FeatureSkeleton slug="cinema" chromeless /> },
);
const GalleryView = dynamic(
  () => import("../../gallery/GalleryView").then((m) => m.GalleryView),
  // Same reason as the presentation fallback above — mounts inside the real
  // `.feat-shell`, so it must not redraw the shell chrome.
  { loading: () => <FeatureSkeleton slug="image" chromeless /> },
);

// Per-feature workspace page — two-column layout:
//
//   ┌─────────────────────────────┬──────────────────────────────────┐
//   │ sub-sidebar                 │ composer + transcript            │
//   │ • feature name              │ • central prompt box             │
//   │ • New chat                  │ • per-feature chat               │
//   │ • this feature's chats      │   history scoped to slug         │
//   │ • Instructions / Files /    │                                  │
//   │   Skills / Connectors cards │                                  │
//   └─────────────────────────────┴──────────────────────────────────┘
//
// The four configuration cards live inside the sub-sidebar (folded in
// from the previous right rail) so the whole feature surface — chats +
// config — sits in one rail next to the chat column.
export default function FeaturePage() {
  const { slug } = useParams<{ slug: string }>();
  return (
    <Suspense fallback={<FeatureSkeleton slug={slug} />}>
      <FeaturePageInner />
    </Suspense>
  );
}

function FeaturePageInner() {
  const { slug } = useParams<{ slug: string }>();
  const search = useSearchParams();
  const libraryView = search?.get("view") === "library";
  const { s, locale } = useUI();
  const { user, loading: authLoading } = useAuth();
  const { subSidebarCollapsed } = usePrefs();
  const meta = s.features.find((f) => f.slug === slug);

  // All useState / useEffect calls run unconditionally before any early
  // returns — bailing out before them would violate the Rules of Hooks
  // (the next render would see a different number of hooks called).
  const [feature, setFeature] = useState<Feature | null>(null);
  const [loading, setLoading] = useState(true);
  // Mobile-only drawer state for the feature sub-sidebar — distinct from the
  // desktop collapse pref. Mirrors AppShell's `mobileOpen` for the main
  // sidebar so the sub-sidebar slides over the feature content on phones.
  const [subDrawerOpen, setSubDrawerOpen] = useState(false);
  // Close the drawer when switching to a different feature.
  useEffect(() => { setSubDrawerOpen(false); }, [slug]);
  // Esc closes the sub-sidebar drawer.
  useEffect(() => {
    if (!subDrawerOpen) return;
    function onKey(e: KeyboardEvent) { if (e.key === "Escape") setSubDrawerOpen(false); }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [subDrawerOpen]);
  // Lock body scroll while the drawer is open so the feature chat behind it
  // doesn't scroll under the finger / chain through to the page body on
  // phones. Mirrors the Modal body-scroll-lock pattern (capture + restore the
  // previous overflow). The matching overscroll-behavior:contain lives on
  // .feat-subsb / .feat-subsb-backdrop in feature.css.
  useEffect(() => {
    if (!subDrawerOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [subDrawerOpen]);

  useEffect(() => {
    if (authLoading) return;
    // Anonymous visitor (no user) or no matching feature meta: there is
    // nothing to fetch, but `loading` starts true — clear it here so the
    // config rows don't stay permanently disabled for signed-out browsers.
    if (!user || !meta) { setLoading(false); return; }
    let cancelled = false;
    setLoading(true);
    featuresApi.get(meta.slug)
      .then((f) => { if (!cancelled) setFeature(f); })
      // Our own copy, not `e.error` / String(e). Both are English-only — the Go
      // backend writes its `error` strings in English and String(e) yields a raw
      // "TypeError: Failed to fetch" — so an Arabic user got an English stack
      // fragment for the one failure that leaves this page's config rows blank.
      // Guarded by `cancelled` (set by the cleanup StrictMode's second pass
      // runs), so the double-invoked effect still toasts once.
      .catch(() => {
        if (!cancelled) toast.error(locale === "ar"
          ? "تعذّر تحميل إعدادات هذه الميزة. حدّث الصفحة للمحاولة مرة أخرى."
          : "Couldn't load this feature's settings. Refresh to try again.");
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [authLoading, user, meta?.slug]);

  // Effect-based 404 (after the hook order above is stable). Putting
  // this in an effect also stops the server side from triggering
  // notFound() during static prerender — only the client navigates.
  useEffect(() => {
    if (!authLoading && !meta) notFound();
  }, [authLoading, meta]);

  if (authLoading) return <FeatureSkeleton slug={slug} />;
  if (!meta) return null;
  // Anonymous visitors get the FULL feature page (hero + composer + sidebar);
  // the sidebar's account foot is hidden and the composer gates generation to
  // sign-in. No early "sign in" teaser — the feature pages are a browse-first
  // funnel reachable from the top navbar.

  // Compact pill-style rows for the per-feature config — replaces the
  // previous full cards. Instructions is an inline pill with its own (+)
  // button that opens the editor modal; Files / Skills open dialogs that
  // list current entries with an Add action inside. Connectors panel has
  // been removed from the sub-sidebar entirely.
  // Image has NO config panels in its sub-sidebar (Instructions, Files &
  // folders and Skills are all hidden there per product direction) — just
  // the New-chat button and this feature's chat history.
  const leanPanels = meta.slug === "image";
  const panels = leanPanels ? null : (
    <>
      <InstructionsRow
        loading={loading}
        value={feature?.instructions || ""}
        onSave={async (v) => {
          const updated = await featuresApi.update(meta.slug, { instructions: v });
          setFeature(updated);
        }}
      />
      <FilesRow
        loading={loading}
        files={feature?.files || []}
        onUpload={async (fl) => {
          const upd = await featuresApi.upload(meta.slug, fl);
          setFeature(upd);
        }}
        onRemove={async (id) => {
          const upd = await featuresApi.removeFile(meta.slug, id);
          setFeature(upd);
        }}
      />
    </>
  );

  // The Presentation studio: prompt to deck, inline slide editing, present mode
  // and PDF export. It now sits next to its own section sidebar (brand · New ·
  // Your decks · account). The studio column flows + .app-main scrolls; the
  // sidebar sticks (see .feat-shell-pst in feature.css).
  // Cinema Studio renders its own complete surface (its own sidebar, its own
  // scroller), so it returns before the shared feature shell is built rather
  // than nesting inside it.
  if (meta.slug === "cinema") {
    return <CinemaStudio meta={meta} />;
  }

  if (meta.slug === "presentation") {
    return (
      <div
        className="feat-shell feat-shell-pst"
        data-color={meta.color}
        data-subsb-collapsed={subSidebarCollapsed}
        data-subsb-mobile-open={subDrawerOpen}
        style={{ "--pst-sb-w": subSidebarCollapsed ? "60px" : "248px" } as React.CSSProperties}
      >
        {/* Mobile-only toggle — opens the presentation sidebar as a full-height
            drawer (sits below the navbar; becomes the edge close when open). */}
        <button
          type="button"
          className="feat-mobile-subsb-btn"
          aria-label={meta.label}
          aria-expanded={subDrawerOpen}
          onClick={() => setSubDrawerOpen((v) => !v)}
        >
          {I.sidebar}
        </button>
        <PresentationSidebar meta={meta} onMobileClose={() => setSubDrawerOpen(false)} />
        <div className="feat-subsb-backdrop" onClick={() => setSubDrawerOpen(false)} aria-hidden="true" />
        <section className="pst-col">
          <PresentationStudio meta={meta} />
        </section>
      </div>
    );
  }

  return (
    <div
      className="feat-shell feat-shell-2col"
      data-color={meta.color}
      data-subsb-collapsed={subSidebarCollapsed}
      data-subsb-mobile-open={subDrawerOpen}
      style={{
        // Fixed sub-sidebar width (drag-resize removed): 240px, 56px collapsed.
        "--subsb-w": `${subSidebarCollapsed ? 56 : 240}px`,
      } as React.CSSProperties}
    >
      {/* Mobile-only second hamburger — opens THIS feature's sub-sidebar as a
          drawer. Renders next to the main sidebar's hamburger (owned by
          AppShell) so the two read as a pair; hidden on desktop and while the
          main sidebar drawer is open (see feature.css). */}
      <button
        type="button"
        className="feat-mobile-subsb-btn"
        aria-label={meta.label}
        aria-expanded={subDrawerOpen}
        onClick={() => setSubDrawerOpen((v) => !v)}
      >
        {I.sidebar}
      </button>

      <FeatureSubSidebar meta={meta} panels={panels} onMobileClose={() => setSubDrawerOpen(false)} />

      {/* Tap-to-close backdrop for the sub-sidebar drawer. */}
      <div
        className="feat-subsb-backdrop"
        onClick={() => setSubDrawerOpen(false)}
        aria-hidden="true"
      />

      <section className="feat-main">
        {libraryView && meta.slug === "image"
          ? <GalleryView onlyOverride="images" />
          : <FeatureChat meta={meta} feature={feature} onFeatureUpdate={setFeature} />}
      </section>
    </div>
  );
}

// ─── Instructions row ─────────────────────────────────────────────────────
// Compact pill the user can click to edit. Shape mirrors the sidebar's
// "+ New" button. A trailing (+) button opens the editor modal; clicking
// the label opens it too.
function InstructionsRow({
  loading,
  value,
  onSave,
}: {
  loading: boolean;
  value: string;
  onSave: (v: string) => Promise<void>;
}) {
  const { s } = useUI();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  useEffect(() => { setDraft(value); }, [value]);

  async function onSubmit() {
    setSaving(true);
    try { await onSave(draft); setOpen(false); }
    finally { setSaving(false); }
  }

  return (
    <>
      <div className="feat-subsb-row" data-disabled={loading}>
        <span className="feat-subsb-row-icon" aria-hidden="true">{I.instructions}</span>
        <button
          type="button"
          className="feat-subsb-row-label"
          onClick={() => { setDraft(value); setOpen(true); }}
          disabled={loading}
        >
          {s.instructions}
        </button>
        <button
          type="button"
          className="feat-subsb-row-add"
          onClick={() => { setDraft(value); setOpen(true); }}
          disabled={loading}
          aria-label={s.instructions}
          title={s.instructions}
        >
          {I.plus}
        </button>
      </div>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={s.instructions}
        width={620}
      >
        <textarea
          className="feat-instr-input feat-instr-input-modal"
          placeholder={s.instructionsDesc}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={10}
          autoFocus
        />
        <div className="feat-modal-foot">
          <button
            type="button"
            className="feat-btn-secondary"
            onClick={() => setOpen(false)}
            disabled={saving}
          >{s.cancel}</button>
          <button
            type="button"
            className="feat-btn-primary"
            onClick={onSubmit}
            disabled={saving}
          >{saving ? s.saving : s.saveInstructions}</button>
        </div>
      </Modal>
    </>
  );
}

// ─── Files row ────────────────────────────────────────────────────────────
// Single button that opens a modal listing the feature's uploaded files
// with an "Add files" action inside. Replaces the larger inline card.
function FilesRow({
  loading,
  files,
  onUpload,
  onRemove,
}: {
  loading: boolean;
  files: FeatureFile[];
  onUpload: (fl: FileList) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
}) {
  const { s } = useUI();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  async function onFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const fl = e.target.files;
    if (!fl || fl.length === 0) return;
    setBusy(true);
    try { await onUpload(fl); } finally { setBusy(false); }
    if (inputRef.current) inputRef.current.value = "";
  }

  return (
    <>
      <button
        type="button"
        className="feat-subsb-row feat-subsb-row-button"
        onClick={() => setOpen(true)}
        disabled={loading}
      >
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
        accept=".pdf,.txt,.md,.csv,.json,.docx,.html"
        onChange={onFiles}
      />
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={s.filesFolders}
        width={520}
      >
        {files.length === 0 ? (
          <div className="feat-card-empty">{s.filesFoldersDesc}</div>
        ) : (
          <ul className="feat-files feat-files-modal">
            {files.map((f) => (
              <li key={f.id} className="feat-file-row">
                <span className="feat-file-icon">{I.folder}</span>
                <span className="feat-file-name" title={f.name}>{f.name}</span>
                <span className="feat-file-size">{prettyBytes(f.size)}</span>
                <button
                  type="button"
                  className="feat-file-del"
                  onClick={() => onRemove(f.id)}
                  aria-label={s.remove}
                  title={s.remove}
                >×</button>
              </li>
            ))}
          </ul>
        )}
        <div className="feat-modal-foot">
          <button
            type="button"
            className="feat-btn-secondary"
            onClick={() => setOpen(false)}
          >{s.cancel}</button>
          <button
            type="button"
            className="feat-btn-primary"
            onClick={() => inputRef.current?.click()}
            disabled={busy}
          >{busy ? s.saving : s.addFile}</button>
        </div>
      </Modal>
    </>
  );
}


// ─── helpers ──────────────────────────────────────────────────────────────
function prettyBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

