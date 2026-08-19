"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { I } from "../icons";
import { useUI } from "../lib/ui-context";
import { useAuth } from "../lib/auth-context";
import { useCanvas } from "../lib/canvas-context";
import { artifacts as artifactsApi, type ApiArtifact } from "../lib/api";
import { relativeTime } from "../projects/relative-time";
import { Modal } from "../components/Modal";
import { ArtifactsGridSkeleton } from "./ArtifactsSkeleton";
import "./artifacts.css";

// /artifacts — the signed-in user's artifact LIBRARY: every self-contained
// deliverable the model produced (interactive html, svg, markdown document,
// source file), with rename / share / delete and one-click reopen.
//
// Opening a card hands the artifact to the EXISTING Canvas drawer
// (lib/canvas-context → components/CanvasDrawer), which already owns the
// hardened sandbox, the code view and the document view — this page deliberately
// does not render a second viewer.
//
// The list endpoint returns metadata only (no `code`), so a card's "preview" is
// a per-kind cover; the code arrives on demand when the card is opened.

// Wire types + every call come from lib/api.ts's `artifacts` client (one source
// of truth for the contract, and it carries the shared 401 watchdog, client
// deadline and error normalisation). ApiArtifact is the PERSISTED row; the
// in-memory canvas Artifact is a different type on purpose — see the note above
// the client in lib/api.ts.

// ── Per-kind presentation ──────────────────────────────────────────────────
const KIND_ICON: Record<string, React.ReactNode> = {
  html: I.bolt,
  svg: I.gallery,
  document: I.doc,
  code: I.instructions,
};

// Turn an API rejection into copy a reader can act on.
//
// These call sites used to echo `e.error` straight through. Every string the Go
// side emits here is English-only and written for an operator — "not found",
// "internal error" — so an Arabic reader got an English fragment, and nobody
// got anything actionable. Map the two statuses that genuinely tell the user
// something (a row that is already gone, a limiter asking them to wait) into
// real localized copy, and fall back to the caller's localized message for
// everything else. A transport failure has no `status` at all and lands on the
// fallback, which is correct.
function apiErr(e: unknown, ar: boolean, fallback: string): string {
  switch ((e as { status?: number } | null)?.status) {
    case 404:
      return ar ? "لم يعد هذا العمل موجودًا — ربما حُذف من مكان آخر." : "This artifact no longer exists — it may have been deleted elsewhere.";
    case 429:
      return ar ? "محاولات كثيرة في وقت قصير. انتظر لحظة ثم أعد المحاولة." : "Too many attempts. Wait a moment and try again.";
    default:
      return fallback;
  }
}

function kindLabel(kind: string, ar: boolean): string {
  switch (kind) {
    case "html": return ar ? "تفاعلي" : "Interactive";
    case "svg": return ar ? "رسم" : "Graphic";
    case "document": return ar ? "مستند" : "Document";
    case "code": return ar ? "كود" : "Code";
    default: return kind;
  }
}

export default function ArtifactsLibraryPage() {
  const { s, locale } = useUI();
  const ar = locale === "ar";
  const { user, loading: authLoading } = useAuth();
  const canvas = useCanvas();

  const [items, setItems] = useState<ApiArtifact[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [busyId, setBusyId] = useState("");
  const [renaming, setRenaming] = useState<ApiArtifact | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [savingRename, setSavingRename] = useState(false);
  const [deleting, setDeleting] = useState<ApiArtifact | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const loadFailedMsg = ar ? "تعذّر تحميل الأعمال." : "Couldn't load your artifacts.";
  const openFailedMsg = ar ? "تعذّر فتح هذا العمل." : "Couldn't open this artifact.";
  const saveFailedMsg = ar ? "تعذّر حفظ التغييرات." : "Couldn't save changes.";
  const deleteFailedMsg = ar ? "تعذّر الحذف." : "Couldn't delete it.";
  const shareFailedMsg = ar ? "تعذّرت مشاركة الرابط." : "Couldn't share this artifact.";
  // Revoking is not sharing. Reusing shareFailedMsg here told a user whose
  // revoke had just failed "Couldn't share this artifact" — the opposite
  // action — and left them believing a link that is still live is dead.
  const revokeFailedMsg = ar ? "تعذّر إيقاف المشاركة — الرابط ما زال يعمل." : "Couldn't stop sharing — the link is still live.";

  // Mirror of items for the load handler, so it can tell a first load from a
  // refresh without re-running the effect on every list change.
  const itemsRef = useRef<ApiArtifact[]>([]);
  useEffect(() => { itemsRef.current = items; }, [items]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) { setItems([]); setLoading(false); return; }
    let cancelled = false;
    setLoading(true);
    setLoadError(false);
    artifactsApi.list()
      .then((r) => { if (!cancelled) { setItems(r.artifacts ?? []); setLoadError(false); } })
      // A failed load is NOT an empty account — keep whatever is on screen and
      // offer Retry instead of the "no artifacts yet" story.
      //
      // One failure, one notification. When the grid is empty the inline panel
      // below already states the failure AND carries Retry, so a toast on top
      // of it was the same news twice — and the weaker copy of the two, since a
      // toast expires and cannot retry. The toast is kept only for the case the
      // panel cannot cover: a refresh that fails while cards are still on
      // screen, where nothing else changes and the list silently goes stale.
      .catch(() => {
        if (cancelled) return;
        setLoadError(true);
        if (itemsRef.current.length > 0) toast.error(loadFailedMsg);
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user, reloadKey]);

  // Open → fetch the head version's code, then hand it to the existing Canvas
  // drawer. `savedId`/`version` travel with it so a later edit appends a version
  // to THIS row instead of creating a duplicate artifact.
  const openArtifact = useCallback(async (row: ApiArtifact) => {
    if (!canvas.enabled) { toast.error(openFailedMsg); return; }
    setBusyId(row.id);
    try {
      const d = await artifactsApi.get(row.id);
      canvas.open({
        code: d.code,
        kind: d.kind,
        title: d.title,
        language: d.language || undefined,
        // The drawer reads `markdown` for document artifacts; `code` carries the
        // same text so Copy/Download stay correct for every kind.
        markdown: d.kind === "document" ? d.code : undefined,
        chatId: d.chatId || undefined,
        savedId: d.id,
        version: d.version,
      });
    } catch (e) {
      toast.error(apiErr(e, ar, openFailedMsg));
    } finally {
      setBusyId("");
    }
  }, [canvas, openFailedMsg, ar]);

  function openRename(row: ApiArtifact) {
    setRenaming(row);
    setRenameDraft(row.title);
  }

  async function submitRename() {
    if (!renaming) return;
    const title = renameDraft.trim();
    if (!title || title === renaming.title) { setRenaming(null); return; }
    const id = renaming.id;
    setSavingRename(true);
    try {
      const updated = await artifactsApi.rename(id, title);
      // The rename bumps updated_at server-side and the list is newest-first, so
      // re-sort after patching the row — otherwise the card sits still now and
      // silently jumps to the front on the next load. Same fix as the projects
      // index.
      setItems((cur) =>
        cur
          .map((a) => (a.id === id ? { ...a, ...updated } : a))
          .slice()
          .sort((x, y) => (x.updatedAt < y.updatedAt ? 1 : x.updatedAt > y.updatedAt ? -1 : 0)),
      );
      setRenaming(null);
      // Name the action, not the mechanism: the card's title changing under the
      // user is ambiguous between "saved" and "still typing somewhere", and
      // "Saved" alone never said the new name reached the server.
      toast.success(ar ? `تمت إعادة التسمية إلى «${title}»` : `Renamed to “${title}”`);
    } catch (e) {
      toast.error(apiErr(e, ar, saveFailedMsg));
    } finally {
      setSavingRename(false);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    const row = deleting;
    const wasShared = !!row.shareId;
    setDeletingBusy(true);
    try {
      await artifactsApi.remove(row.id);
      setItems((cur) => cur.filter((a) => a.id !== row.id));
      setDeleting(null);
      // The vanished card only proves the card vanished. This delete is
      // permanent and cascades to every version, so there is no undo to offer —
      // what the toast adds instead is that it actually reached the server, and,
      // when the artifact was public, that the consequence the confirm dialog
      // warned about has now happened. That second half is the part a user who
      // handed the link out needs to be certain of.
      toast.success(
        wasShared
          ? (ar ? "حُذف العمل نهائيًا، وتوقّف رابط مشاركته عن العمل." : "Artifact deleted permanently — its share link no longer works.")
          : (ar ? "حُذف العمل وكل إصداراته نهائيًا." : "Artifact and all of its versions deleted permanently."),
      );
    } catch (e) {
      // The confirm dialog has no inline error region and stays open on
      // failure, so this toast is the only report — and the only reason the
      // still-listed card makes sense.
      toast.error(apiErr(e, ar, deleteFailedMsg));
    } finally {
      setDeletingBusy(false);
    }
  }

  // Share is idempotent server-side, so this doubles as "copy the link" for an
  // already-shared artifact.
  async function shareArtifact(row: ApiArtifact) {
    setBusyId(row.id);
    // One button, two different events. On an already-shared row this is just a
    // copy; on an unshared one it PUBLISHES — anyone holding the link can read
    // the artifact, with no session. Reporting both as "Share link copied" hid
    // the publish inside a clipboard confirmation, so the two are now named
    // apart and the newly-public case says what became true.
    const wasShared = !!row.shareId;
    try {
      const shareId = row.shareId || (await artifactsApi.share(row.id)).shareId;
      if (!row.shareId) setItems((cur) => cur.map((a) => (a.id === row.id ? { ...a, shareId } : a)));
      const url = `${window.location.origin}/a/${shareId}`;
      try {
        await navigator.clipboard.writeText(url);
        toast.success(
          wasShared
            ? (ar ? "تم نسخ رابط المشاركة" : "Share link copied")
            : (ar ? "أصبح العمل عامًا — أي شخص يملك الرابط يمكنه فتحه. نُسخ الرابط." : "This artifact is now public — anyone with the link can open it. Link copied."),
        );
      } catch {
        // Clipboard denied (insecure context / permission). The link is live
        // either way, so the copy failure must not read as a share failure:
        // say the copy is what broke and put the URL where it can be read and
        // selected, with a longer window since that takes more than a glance.
        toast.message(
          ar ? "تعذّر النسخ — انسخ الرابط يدويًا" : "Couldn't copy — copy the link manually",
          { description: url, duration: 12000 },
        );
      }
    } catch (e) {
      toast.error(apiErr(e, ar, shareFailedMsg));
    } finally {
      setBusyId("");
    }
  }

  async function unshareArtifact(row: ApiArtifact) {
    setBusyId(row.id);
    try {
      await artifactsApi.unshare(row.id);
      setItems((cur) => cur.map((a) => (a.id === row.id ? { ...a, shareId: null } : a)));
      // The whole point of revoking is certainty that the URL already in
      // circulation is dead, and the only visible change is a badge
      // disappearing. Say the outcome plainly: server-side share_id is NULL, so
      // every copy of the old link 404s from this moment.
      toast.success(ar ? "أُلغيت المشاركة — الرابط القديم لم يعد يعمل." : "Sharing revoked — the old link no longer works.");
    } catch (e) {
      // Must not read as a share failure: the artifact is STILL public here.
      toast.error(apiErr(e, ar, revokeFailedMsg));
    } finally {
      setBusyId("");
    }
  }

  // ── Gates ────────────────────────────────────────────────────────────────
  if (authLoading) {
    return (
      <div className="art-page">
        <div className="art-head">
          <div className="art-title-row"><h1>{ar ? "الأعمال" : "Artifacts"}</h1></div>
        </div>
        {/* The REAL loading state for this route. loading.tsx never renders
            here — this page is a client component that fetches in an effect, so
            it does not suspend and Next's Suspense fallback is never reached.
            Measured: the six bare `.art-skel` boxes that used to sit here ran
            19.7% short of the real grid at 375px and 24.0% short at 1280px,
            because a 4/3 aspect-ratio box is ~205px against a real card's
            ~282px. ArtifactsGridSkeleton is built from the real .art-card
            chrome, so it matches to the subpixel and reflows on the same
            breakpoints. */}
        <div role="status" aria-busy="true">
          <ArtifactsGridSkeleton />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="art-page">
        <div className="art-empty">
          <span className="art-empty-ico" aria-hidden="true">{I.features}</span>
          <span className="art-empty-title">{ar ? "الأعمال" : "Artifacts"}</span>
          <p className="art-empty-sub">
            {ar
              ? "سجّل الدخول لعرض كل ما أنشأته من لوحات تفاعلية ومستندات وملفات كود."
              : "Sign in to see every interactive visual, document and code file you have created."}
          </p>
          <Link href="/login" className="art-empty-cta">{s.signInCta}</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="art-page">
      <div className="art-head">
        <div className="art-title-row">
          <h1>{ar ? "الأعمال" : "Artifacts"}</h1>
          {items.length > 0 && (
            <span className="art-count">
              {ar ? `${items.length} عنصر` : `${items.length} ${items.length === 1 ? "item" : "items"}`}
            </span>
          )}
        </div>
        {items.length > 0 && (
          <p className="art-sub">
            {ar
              ? "كل ما حفظته من لوحات تفاعلية ورسومات ومستندات وملفات كود. افتح أيّها لتعديله أو مشاركته برابط."
              : "Everything you have saved from a chat: interactive visuals, graphics, documents and code. Open one to edit it, or share it with a link."}
          </p>
        )}
      </div>

      {/* The loading branch below is the REAL loading state for this route.
          loading.tsx never renders here — this page is a client component that
          fetches in an effect, so it does not suspend and Next's Suspense
          fallback is never reached. Measured: the six bare `.art-skel` boxes
          that used to sit here ran 19.7% short of the real grid at 375px and
          24.0% short at 1280px, because a 4/3 aspect-ratio box is ~205px
          against a real card's ~282px. ArtifactsGridSkeleton is built from the
          real .art-card chrome, so it matches to the subpixel and reflows on
          the same breakpoints. */}
      {loading ? (
        <div role="status" aria-busy="true">
          <ArtifactsGridSkeleton />
        </div>
      ) : loadError && items.length === 0 ? (
        <div className="art-empty">
          <span className="art-empty-ico" aria-hidden="true">{I.warn}</span>
          <span className="art-empty-title">{loadFailedMsg}</span>
          <p className="art-empty-sub">{ar ? "تحقّق من اتصالك ثم أعد المحاولة." : "Check your connection and try again."}</p>
          <button type="button" className="art-empty-cta" onClick={() => setReloadKey((k) => k + 1)}>{s.retry}</button>
        </div>
      ) : items.length === 0 ? (
        <div className="art-empty">
          <span className="art-empty-ico" aria-hidden="true">{I.features}</span>
          <span className="art-empty-title">{ar ? "لا توجد أعمال بعد" : "No artifacts yet"}</span>
          <p className="art-empty-sub">
            {ar
              ? "العمل (artifact) هو مخرج مكتمل ينشئه المساعد: لوحة تفاعلية أو رسم أو مستند أو ملف كود. اطلب في المحادثة شيئًا مثل «اصنع لي لوحة معلومات تفاعلية» ثم احفظه من نافذة اللوحة ليظهر هنا."
              : "An artifact is a finished thing the assistant builds for you — an interactive visual, a graphic, a document or a code file. Ask for one in a chat (“build me an interactive dashboard”), then hit Save in the canvas and it lands here."}
          </p>
          <Link href="/" className="art-empty-cta">{ar ? "ابدأ محادثة" : "Start a chat"}</Link>
        </div>
      ) : (
        <div className="art-grid">
          {items.map((a) => {
            const busy = busyId === a.id;
            return (
              <div key={a.id} className="art-card" data-kind={a.kind}>
                {/* The card's open control. Everything inside it is inert text —
                    the rename/share/delete controls are SIBLINGS below, never
                    nested in the line-clamped (overflow:hidden) title box. */}
                <button
                  type="button"
                  className="art-card-open"
                  onClick={() => openArtifact(a)}
                  disabled={busy}
                  aria-label={ar ? `فتح ${a.title}` : `Open ${a.title}`}
                >
                  <span className="art-cover" aria-hidden="true">
                    {KIND_ICON[a.kind] ?? I.doc}
                    {a.kind === "code" && a.language ? <span className="art-cover-lang">{a.language}</span> : null}
                  </span>
                  <span className="art-card-body">
                    <span className="art-card-title" dir="auto">{a.title || (ar ? "بدون عنوان" : "Untitled")}</span>
                    <span className="art-card-meta">
                      <span className="art-badge">{kindLabel(a.kind, ar)}</span>
                      {a.shareId ? <span className="art-badge" data-shared="true">{ar ? "مُشارَك" : "Shared"}</span> : null}
                      {a.headVersion > 1 ? <span className="art-card-ver">v{a.headVersion}</span> : null}
                      <span className="art-card-time">{relativeTime(a.updatedAt, locale)}</span>
                    </span>
                  </span>
                </button>

                <div className="art-card-foot">
                  <button
                    type="button"
                    className="art-act"
                    onClick={() => openRename(a)}
                    aria-label={`${s.rename} — ${a.title}`}
                    title={s.rename}
                  >
                    {I.edit}
                  </button>
                  <button
                    type="button"
                    className="art-act"
                    data-on={a.shareId ? "true" : undefined}
                    disabled={busy}
                    onClick={() => shareArtifact(a)}
                    aria-label={a.shareId
                      ? (ar ? `نسخ رابط المشاركة — ${a.title}` : `Copy share link — ${a.title}`)
                      : (ar ? `مشاركة — ${a.title}` : `Share — ${a.title}`)}
                    title={a.shareId ? (ar ? "نسخ رابط المشاركة" : "Copy share link") : (ar ? "مشاركة برابط" : "Share a link")}
                  >
                    {a.shareId ? I.link : I.share}
                  </button>
                  {a.shareId ? (
                    <button
                      type="button"
                      className="art-act"
                      disabled={busy}
                      onClick={() => unshareArtifact(a)}
                      aria-label={ar ? `إيقاف المشاركة — ${a.title}` : `Stop sharing — ${a.title}`}
                      title={ar ? "إيقاف المشاركة" : "Stop sharing"}
                    >
                      {I.lock}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="art-act art-act-end"
                    data-danger="true"
                    onClick={() => setDeleting(a)}
                    aria-label={`${s.delete} — ${a.title}`}
                    title={s.delete}
                  >
                    {I.trash}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal open={renaming !== null} onClose={() => setRenaming(null)} title={s.rename}>
        <input
          type="text"
          className="feat-modal-input"
          value={renameDraft}
          onChange={(e) => setRenameDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submitRename(); } }}
          maxLength={200}
          dir="auto"
          aria-label={s.rename}
          autoFocus
        />
        <div className="feat-modal-foot">
          <button type="button" className="feat-btn-secondary" onClick={() => setRenaming(null)} disabled={savingRename}>{s.cancel}</button>
          <button type="button" className="feat-btn-primary" onClick={submitRename} disabled={savingRename || !renameDraft.trim()}>
            {savingRename ? s.saving : s.save}
          </button>
        </div>
      </Modal>

      {/* Destructive action → explicit confirmation, same posture as the
          projects page (which uses a confirm before DELETE). */}
      <Modal open={deleting !== null} onClose={() => setDeleting(null)} title={s.delete} width={460}>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.65, color: "var(--ink-2)" }} dir="auto">
          {ar
            ? `سيتم حذف «${deleting?.title || ""}» وكل إصداراته نهائيًا، وسيتوقف أي رابط مشاركة عن العمل.`
            : `“${deleting?.title || ""}” and all of its versions will be deleted permanently, and any share link will stop working.`}
        </p>
        <div className="feat-modal-foot">
          <button type="button" className="feat-btn-secondary" onClick={() => setDeleting(null)} disabled={deletingBusy}>{s.cancel}</button>
          {/* .is-danger — the existing destructive treatment for a primary
              dialog button (dashboard.css), so Delete never reads as the safe
              default action. */}
          <button type="button" className="feat-btn-primary is-danger" onClick={confirmDelete} disabled={deletingBusy}>
            {deletingBusy ? s.saving : s.delete}
          </button>
        </div>
      </Modal>
    </div>
  );
}
