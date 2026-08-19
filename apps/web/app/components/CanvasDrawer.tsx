"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useCanvas } from "../lib/canvas-context";
import { useUI } from "../lib/ui-context";
import { useAuth } from "../lib/auth-context";
import { safeUrlTransform } from "../lib/url-transform";
import { buildArtifactSrcDoc } from "../lib/artifact-frame";
import { artifacts, type ArtifactVersionMeta } from "../lib/api";

// bare host (no www.) — renders an inline citation link as a tidy host chip.
function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; }
}

// ── kind:"code" download mapping ────────────────────────────────────────────
// A code artifact is a source FILE, so it must land on disk with the extension
// its language implies — ".html" (the old default for everything non-svg) would
// make a Python artifact unopenable by its own toolchain. Unknown languages fall
// back to the language token itself when it is a plausible extension, else .txt.
const CODE_EXT: Record<string, string> = {
  python: "py", py: "py", javascript: "js", js: "js", jsx: "jsx", node: "js",
  typescript: "ts", ts: "ts", tsx: "tsx", go: "go", golang: "go", rust: "rs", rs: "rs",
  java: "java", kotlin: "kt", swift: "swift", c: "c", "c++": "cpp", cpp: "cpp",
  "c#": "cs", csharp: "cs", ruby: "rb", rb: "rb", php: "php", perl: "pl",
  shell: "sh", bash: "sh", sh: "sh", zsh: "sh", powershell: "ps1", sql: "sql",
  json: "json", yaml: "yml", yml: "yml", toml: "toml", ini: "ini", xml: "xml",
  css: "css", scss: "scss", markdown: "md", md: "md", r: "r", lua: "lua",
  dart: "dart", scala: "scala", elixir: "ex", haskell: "hs", dockerfile: "dockerfile",
  text: "txt", plaintext: "txt", "": "txt",
};
// Only a handful of source types have a registered type worth sending; the rest
// download as text/plain so the browser never tries to RENDER a code artifact
// (a .html source file served as text/html would execute if the user opened it).
const CODE_MIME: Record<string, string> = {
  json: "application/json", xml: "application/xml", css: "text/css",
  md: "text/markdown", csv: "text/csv",
};
function codeExt(language: string | undefined): string {
  const l = (language || "").toLowerCase().trim();
  if (CODE_EXT[l]) return CODE_EXT[l];
  return /^[a-z0-9+#]{1,10}$/.test(l) ? l.replace(/[^a-z0-9]/g, "") || "txt" : "txt";
}

// Relative time for the version timeline ("2 hours ago" / "منذ ساعتين").
// Intl.RelativeTimeFormat is guarded: a runtime without it (or an unparseable
// timestamp) degrades to the plain locale date rather than throwing inside
// render and blanking the whole drawer.
function relTime(iso: string, ar: boolean): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const secs = Math.round((t - Date.now()) / 1000); // negative = past
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["second", 60], ["minute", 60], ["hour", 24], ["day", 7], ["week", 4.35], ["month", 12], ["year", Infinity],
  ];
  try {
    const rtf = new Intl.RelativeTimeFormat(ar ? "ar" : "en", { numeric: "auto" });
    let v = secs;
    for (const [unit, span] of units) {
      if (Math.abs(v) < span || span === Infinity) return rtf.format(Math.round(v), unit);
      v = v / span;
    }
    return rtf.format(Math.round(v), "year");
  } catch {
    try { return new Date(t).toLocaleString(ar ? "ar" : "en"); } catch { return ""; }
  }
}

// Error text from an api.ts rejection. call()/handle() always throw a real Error
// carrying `.error`, but a network abort throws a DOMException — never render
// "[object Object]" at the user.
function errText(e: unknown, ar: boolean): string {
  const m = (e as { error?: unknown; message?: unknown } | null)?.error ?? (e as Error | null)?.message;
  if (typeof m === "string" && m) return m;
  return ar ? "تعذّر إتمام العملية." : "Something went wrong.";
}

// Markdown rendering (react-markdown + remark-gfm) is only ever used for the
// "document" artifact branch, which is empty/closed by default and never shown
// on most routes. Lazy-load both libs via next/dynamic so the markdown parser
// stays out of the app-shell bundle (CanvasDrawer is mounted unconditionally by
// AppShell) and is only fetched when a document artifact is actually opened.
// Behavior-preserving: same components/plugins, just code-split.
const DocMarkdown = dynamic(
  async () => {
    const [{ default: ReactMarkdown }, { default: remarkGfm }] = await Promise.all([
      import("react-markdown"),
      import("remark-gfm"),
    ]);
    function DocMarkdownInner({ md }: { md: string }) {
      return (
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          urlTransform={safeUrlTransform}
          components={{
            a: ({ href, children }) =>
              href && /^https?:/i.test(href)
                ? <span className="canvas-doc-cite">{hostOf(href) || children}</span>
                : <span>{children}</span>,
            p: ({ children }) => <p dir="auto">{children}</p>,
            li: ({ children }) => <li dir="auto">{children}</li>,
            td: ({ children }) => <td dir="auto">{children}</td>,
            th: ({ children }) => <th dir="auto">{children}</th>,
            h1: ({ children }) => <h1 dir="auto">{children}</h1>,
            h2: ({ children }) => <h2 dir="auto">{children}</h2>,
            h3: ({ children }) => <h3 dir="auto">{children}</h3>,
            h4: ({ children }) => <h4 dir="auto">{children}</h4>,
            h5: ({ children }) => <h5 dir="auto">{children}</h5>,
            h6: ({ children }) => <h6 dir="auto">{children}</h6>,
            blockquote: ({ children }) => <blockquote dir="auto">{children}</blockquote>,
          }}
        >
          {md}
        </ReactMarkdown>
      );
    }
    return DocMarkdownInner;
  },
  { ssr: false },
);

// CanvasDrawer — the right-side preview pane for an HTML/SVG artifact. Renders
// in a sandboxed iframe (allow-scripts, null origin) so the artifact is
// interactive but cannot reach the parent page, cookies, or storage. Mounted
// once at the app shell; opens whenever useCanvas().open(...) is called.
//
// PUBLIC SURFACES. There is deliberately no `publicView` prop. AppShell mounts
// CanvasProvider (and this drawer) ONLY on the chrome'd, signed-in branch — the
// public readers /s/<id> and /a/<shareId> take the bare branch, where useCanvas()
// returns the no-op {enabled:false} shape and this component is never rendered
// at all. So `enabled` IS the public/private distinction, and Save / History /
// Share below can gate on it alone. An earlier draft carried a publicView prop
// for this, but nothing ever passed it: a prop that reads as a safety control
// while defaulting to "off" is worse than no prop. Any future surface that wants
// the drawer WITHOUT persistence must re-introduce a real, passed opt-out —
// do not assume this one still exists.
export function CanvasDrawer() {
  const { artifact, close, update, openSeq, enabled, lastSaved, noteSaved } = useCanvas();
  const { user } = useAuth();
  const { s, locale } = useUI();
  const [tab, setTab] = useState<"preview" | "code">("preview");
  const dialogRef = useRef<HTMLElement | null>(null);
  const ar = locale === "ar";
  // A "document" artifact = a deep-research report rendered as markdown (no
  // iframe, no Preview/Code tabs — just a readable doc + Copy / Markdown / PDF).
  const isDoc = artifact?.kind === "document";
  // A "code" artifact = a read-only source file. Like a document it has NO
  // iframe: it is meant to be read, not executed, so it never goes near
  // buildArtifactSrcDoc and renders through the existing read-only code view.
  const isCode = artifact?.kind === "code";
  const usesFrame = !!artifact && !isDoc && !isCode;
  const md = artifact?.markdown ?? "";
  const [pdfBusy, setPdfBusy] = useState(false);
  // Brief "Copied ✓" confirmation on the header Copy button (it had no feedback).
  const [copied, setCopied] = useState(false);
  // Freeform model-authored HTML/JS has far higher malformed-output variance
  // than a themed SVG, and (unlike MermaidBlock's parse-then-degrade path) a
  // broken artifact just renders blank/frozen in the iframe the user opened.
  // artifactError surfaces a dismissable "show the code instead" banner when the
  // sandboxed doc reports an error via postMessage (see the bootstrap in
  // buildSrcDoc) or never signals ready; reloadKey re-mounts the iframe (fresh
  // JS realm) to recover a stuck setInterval/animation without closing the drawer.
  const [artifactError, setArtifactError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flashCopied = () => {
    setCopied(true);
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(false), 1500);
  };

  // ── Persistence: Save / version history / Share ───────────────────────────
  // Which secondary panel is open under the header. Rendered INLINE (a stacked
  // section, not an absolutely-positioned popover) so it can never push the
  // 100vw phone drawer into horizontal scroll.
  const [panel, setPanel] = useState<"none" | "history" | "share">("none");
  const [busy, setBusy] = useState<"" | "save" | "share" | "revoke" | "restore" | "versions">("");
  const [err, setErr] = useState<string | null>(null);
  // lastSavedCode is what the head version currently holds, so the Save button
  // can say "Saved" vs "Save version" instead of blindly appending duplicates.
  const [lastSavedCode, setLastSavedCode] = useState<string | null>(null);
  const [head, setHead] = useState(1);
  const [versions, setVersions] = useState<ArtifactVersionMeta[]>([]);
  // Non-null while the user is previewing an OLDER version. Kept separate from
  // the artifact's own code so browsing history never mutates what is saved —
  // leaving the preview restores the current version untouched.
  const [preview, setPreview] = useState<{ version: number; code: string } | null>(null);
  const [shareId, setShareId] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  // One fetch per opened artifact: GET /artifacts/{id} backs BOTH the history
  // list and the share state, so the panels share it rather than each refetching.
  const detailLoaded = useRef(false);
  const linkTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const savedId = artifact?.savedId;
  // The content that IS the artifact: a document's payload lives in `markdown`,
  // everything else in `code`. Both persist into artifact_versions.code.
  const ownCode = (isDoc ? md : artifact?.code) || "";
  // What is on screen right now (an older version while previewing). Copy,
  // Download and the iframe all follow this, so the user always acts on what
  // they can see.
  const shownCode = preview ? preview.code : ownCode;

  // openKey changes ONLY when a different artifact is opened — never when
  // update() merges savedId/version back in after a Save. Effects that mean "a
  // new artifact appeared" (focus move, scroll lock, state reset) key off this;
  // keying them off the artifact OBJECT would re-run them on every save and yank
  // focus out from under the user mid-click.
  const openKey = artifact ? openSeq : -1;

  // Every persistence handler here awaits the network, and the user is free to
  // close the drawer and open a DIFFERENT artifact while the request is in
  // flight. Without a guard the late response writes its results into the new
  // artifact's drawer: the version list, head, share id and (via update) the
  // saved row id all belong to the artifact that is no longer on screen — and
  // the next Save then appends the new artifact's code as a version inside the
  // OLD artifact's history. Handlers snapshot openSeq before their first await
  // and drop everything after it if `stale()` says a different artifact opened.
  //
  // A ref, not the state value: the memoized loadDetail below and the resolved
  // promise bodies both need the LATEST seq, not the one their closure captured.
  const openSeqRef = useRef(openSeq);
  useEffect(() => { openSeqRef.current = openSeq; }, [openSeq]);
  const stale = (seq: number) => openSeqRef.current !== seq;

  // Reset the flash when the artifact changes / closes, and clear the timer on unmount.
  useEffect(() => {
    setCopied(false);
    setArtifactError(false);
    setReloadKey(0);
    return () => { if (copiedTimer.current) clearTimeout(copiedTimer.current); };
  }, [openKey]);

  // Reset all persistence state for a newly opened artifact. An artifact that
  // arrives already persisted (opened from a saved list) seeds lastSavedCode
  // from its own code, so it reads "Saved" rather than offering a no-op version.
  useEffect(() => {
    setPanel("none");
    setErr(null);
    setBusy("");
    setPreview(null);
    setVersions([]);
    setShareId(null);
    setLinkCopied(false);
    setSavedFlash(false);
    detailLoaded.current = false;
    setHead(artifact?.version || 1);
    setLastSavedCode(artifact?.savedId ? (artifact.kind === "document" ? artifact.markdown || "" : artifact.code || "") : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openKey]);

  // Timers are fire-and-forget UI flashes; drop them on unmount so a late
  // callback can't setState on an unmounted drawer.
  useEffect(() => () => {
    if (linkTimer.current) clearTimeout(linkTimer.current);
    if (savedTimer.current) clearTimeout(savedTimer.current);
  }, []);

  // Documents and code artifacts never touch the sandboxed iframe — skip
  // building a srcDoc for them. Shared builder (lib/artifact-frame) owns the
  // sandbox CSP + bootstrap + the on-brand design system, so the drawer preview
  // and the inline in-message renderer are byte-identical in security posture
  // and styling.
  const srcDoc = useMemo(() => {
    if (!usesFrame) return "";
    const light = typeof document !== "undefined" && document.documentElement.getAttribute("data-theme") === "light";
    return buildArtifactSrcDoc(shownCode, artifact?.kind === "svg" ? "svg" : "html", { light });
  }, [usesFrame, shownCode, artifact?.kind]);

  // Listen for the sandboxed artifact's error/ready signals (posted by the
  // bootstrap injected in buildSrcDoc). If it errors, or never reports ready
  // within a generous window (silently stuck/blank), flag it so the UI can offer
  // the code view. Re-armed on tab→preview and on reload. Only for html/svg
  // preview — documents and code artifacts have no iframe.
  //
  // Deps are openKey + srcDoc, NOT the artifact object: re-arming the 2.5s
  // "never became ready" timer after a Save (which changes the object but not
  // the frame) would raise a bogus error banner over a perfectly healthy
  // preview, because a frame that never reloaded never posts ready again.
  useEffect(() => {
    if (!usesFrame || tab !== "preview") return;
    let readyTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => setArtifactError(true), 2500);
    function onMsg(e: MessageEvent) {
      const d = e.data;
      if (!d || typeof d !== "object") return;
      if (d.__canvasArtifactError) {
        setArtifactError(true);
        if (readyTimer) { clearTimeout(readyTimer); readyTimer = null; }
      } else if (d.__canvasArtifactReady) {
        // A working artifact reports ready fast (inline content), so cancelling
        // the timeout here means a healthy preview never shows the banner.
        if (readyTimer) { clearTimeout(readyTimer); readyTimer = null; }
      }
    }
    window.addEventListener("message", onMsg);
    return () => { window.removeEventListener("message", onMsg); if (readyTimer) clearTimeout(readyTimer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openKey, srcDoc, usesFrame, tab, reloadKey]);

  useEffect(() => {
    if (openKey < 0) return;
    setTab("preview");
    // Lock body scroll so the page behind the modal can't be scrolled.
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Also flag the app (existing contract) so the floating mobile nav — which
    // hides on body.modal-open — doesn't bleed over the drawer.
    document.body.classList.add("modal-open");
    // Remember the trigger so focus can be restored on close, then move focus
    // into the dialog so keyboard/screen-reader users start inside the modal.
    const prevActive = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") { close(); return; }
      // Trap Tab within the dialog while it is open.
      if (e.key !== "Tab") return;
      const root = dialogRef.current;
      if (!root) return;
      const focusable = root.querySelectorAll<HTMLElement>(
        'button, [href], input, textarea, select, iframe, [tabindex]:not([tabindex="-1"])'
      );
      if (focusable.length === 0) { e.preventDefault(); root.focus(); return; }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey) {
        if (active === first || active === root || !root.contains(active)) { e.preventDefault(); last.focus(); }
      } else if (active === last) {
        e.preventDefault(); first.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      document.body.classList.remove("modal-open");
      prevActive?.focus?.();
    };
  }, [openKey, close]);

  // Load the version list + share state for an already-saved artifact. Called
  // lazily when History/Share is first opened (and after a save that created the
  // row), so merely viewing an artifact costs no request.
  const loadDetail = useCallback(async (id: string) => {
    const seq = openSeqRef.current;
    setBusy("versions");
    setErr(null);
    try {
      const d = await artifacts.get(id);
      if (openSeqRef.current !== seq) return;
      // Deliberately does NOT touch the on-screen code: the drawer already holds
      // the artifact the user is looking at, and overwriting it here would make
      // opening the History panel silently swap their unsaved edits for the
      // stored head version.
      setVersions(d.versions || []);
      setHead(d.headVersion || 1);
      setShareId(d.shareId ?? null);
      detailLoaded.current = true;
    } catch (e) {
      setErr(errText(e, ar));
    } finally {
      setBusy("");
    }
  }, [ar]);

  if (!artifact) return null;

  const safeBase = (artifact.title || "report").replace(/[^\w.\- ]+/g, " ").replace(/\s+/g, " ").slice(0, 64).trim() || "report";

  // Save / Share are offered only when there is a real session AND a canvas
  // provider. `enabled` is sufficient for the public/private split — the share
  // readers never mount a provider (see the header comment).
  const canPersist = enabled && !!user && shownCode.trim().length > 0;
  const isSaved = !!savedId;
  const previewing = !!preview;
  // Nothing to append when the head version already holds exactly this code.
  const dirty = !isSaved || (lastSavedCode !== null && ownCode !== lastSavedCode);
  const shareUrl = shareId
    ? `${typeof window !== "undefined" ? window.location.origin : ""}/a/${shareId}`
    : "";

  function copy() {
    navigator.clipboard?.writeText(shownCode).then(flashCopied).catch(() => {});
  }
  function download() {
    if (!artifact) return;
    // kind → extension + mime. "code" downloads as its language's source file
    // (never text/html, which a browser would try to RENDER); svg keeps its
    // image type; html stays a page.
    const ext = artifact.kind === "svg" ? "svg" : artifact.kind === "code" ? codeExt(artifact.language) : "html";
    const type =
      artifact.kind === "svg" ? "image/svg+xml"
        : artifact.kind === "code" ? `${CODE_MIME[ext] || "text/plain"};charset=utf-8`
          : "text/html";
    const blob = new Blob([shownCode], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const base = (artifact.title || "artifact").replace(/[^\w.-]+/g, "_").slice(0, 64) || "artifact";
    a.href = url; a.download = `${base}.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  // Document actions (markdown report).
  function copyDoc() { navigator.clipboard?.writeText(shownCode || md).then(flashCopied).catch(() => {}); }
  function downloadMd() {
    const blob = new Blob([shownCode || md], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `${safeBase}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function downloadPdf() {
    if (pdfBusy || !md) return;
    setPdfBusy(true);
    try {
      const { downloadReportPdf } = await import("../lib/reportPdf");
      await downloadReportPdf(md, artifact?.title);
    } catch { /* best-effort */ }
    finally { setPdfBusy(false); }
  }

  function flashSaved() {
    setSavedFlash(true);
    if (savedTimer.current) clearTimeout(savedTimer.current);
    savedTimer.current = setTimeout(() => setSavedFlash(false), 1600);
  }

  // Save = create the artifact (version 1) the first time, append a version
  // every time after. Never overwrites: history is append-only.
  async function onSave() {
    if (!artifact || busy) return;
    const code = shownCode;
    if (!code.trim()) return;
    const seq = openSeq;
    setErr(null);
    setBusy("save");
    try {
      if (artifact.savedId) {
        const d = await artifacts.addVersion(artifact.savedId, code, artifact.prompt || "");
        if (stale(seq)) return;
        setVersions(d.versions || []);
        setHead(d.headVersion || d.version || head + 1);
        setLastSavedCode(code);
        // `version` on the artifact means "which version the code ON SCREEN is",
        // so it takes d.version (the one this append created) — NOT headVersion,
        // which a concurrent append from another tab may already have moved past
        // us. head is tracked separately above for the "Save vN+1" label.
        update({ version: d.version || d.headVersion }, seq);
        noteSaved({ id: artifact.savedId, title: artifact.title || "", kind: artifact.kind, version: d.version || d.headVersion || head + 1 });
      } else {
        const created = await artifacts.create({
          title: artifact.title || (locale === "ar" ? "قطعة بلا عنوان" : "Untitled artifact"),
          kind: artifact.kind,
          code,
          language: artifact.language,
          prompt: artifact.prompt,
          chatId: artifact.chatId,
        });
        if (stale(seq)) return;
        setLastSavedCode(code);
        setHead(created.headVersion || 1);
        setShareId(created.shareId ?? null);
        // A brand-new artifact has exactly one version; synthesise the row
        // rather than spending a round-trip to be told so.
        setVersions([{ version: created.headVersion || 1, prompt: artifact.prompt || "", createdAt: created.createdAt }]);
        detailLoaded.current = true;
        update({ savedId: created.id, version: created.headVersion || 1 }, seq);
        noteSaved({ id: created.id, title: created.title || artifact.title || "", kind: artifact.kind, version: created.headVersion || 1 });
      }
      flashSaved();
    } catch (e) {
      setErr(errText(e, locale === "ar"));
    } finally {
      setBusy("");
    }
  }

  // saveAsVersionOf — file THIS (as-yet unsaved) artifact as the next version of
  // the row the user last saved, instead of creating a second row beside it.
  //
  // This is the other half of "you edit an artifact by asking the model to
  // change it": the revised artifact arrives as a brand-new chat block with no
  // identity of its own, so something has to say "that thing and this thing are
  // the same artifact". The user says it, by pressing this button — nothing is
  // ever linked automatically, so the wrong answer is never silently recorded.
  async function saveAsVersionOf(target: { id: string; title: string; version: number }) {
    if (!artifact || busy) return;
    const code = shownCode;
    if (!code.trim()) return;
    const seq = openSeq;
    setErr(null);
    setBusy("save");
    try {
      const d = await artifacts.addVersion(target.id, code, artifact.prompt || "");
      if (stale(seq)) return;
      setVersions(d.versions || []);
      setHead(d.headVersion || d.version || target.version + 1);
      setLastSavedCode(code);
      setShareId(d.shareId ?? null);
      detailLoaded.current = true;
      // Adopting the id is what turns the NEXT Save on this same block into
      // another append rather than a third row.
      update({ savedId: target.id, version: d.version || d.headVersion }, seq);
      noteSaved({ id: target.id, title: target.title, kind: artifact.kind, version: d.version || d.headVersion || target.version + 1 });
      flashSaved();
    } catch (e) {
      // 404 = that row was deleted (library, another tab). Forget it rather than
      // keep offering to append to something that is gone; plain Save still works.
      if ((e as { status?: number })?.status === 404) noteSaved(null);
      setErr(errText(e, locale === "ar"));
    } finally {
      setBusy("");
    }
  }

  function toggleHistory() {
    const next = panel === "history" ? "none" : "history";
    setPanel(next);
    setErr(null);
    if (next === "history" && savedId && !detailLoaded.current) void loadDetail(savedId);
  }
  function toggleShare() {
    const next = panel === "share" ? "none" : "share";
    setPanel(next);
    setErr(null);
    setLinkCopied(false);
    if (next === "share" && savedId && !detailLoaded.current) void loadDetail(savedId);
  }

  // Preview a version. Selecting the CURRENT version just leaves preview mode
  // (no request) so "back to current" is instant and can't fail.
  async function selectVersion(n: number) {
    if (!savedId || busy) return;
    if (n === head) { setPreview(null); return; }
    const seq = openSeq;
    setErr(null);
    setBusy("versions");
    try {
      const d = await artifacts.version(savedId, n);
      if (stale(seq)) return;
      setPreview({ version: n, code: d.code || "" });
    } catch (e) {
      setErr(errText(e, locale === "ar"));
    } finally {
      setBusy("");
    }
  }

  // Restore = APPEND the old code as a new version. Non-destructive by design:
  // the version you restored from is still there, and so is the one you were on.
  async function restoreVersion() {
    if (!savedId || !preview || busy) return;
    const seq = openSeq;
    setErr(null);
    setBusy("restore");
    try {
      const label = locale === "ar" ? `استعادة النسخة ${preview.version}` : `Restored version ${preview.version}`;
      const d = await artifacts.addVersion(savedId, preview.code, label);
      if (stale(seq)) return;
      setVersions(d.versions || []);
      setHead(d.headVersion || d.version || head + 1);
      setLastSavedCode(preview.code);
      // The restored code becomes the live artifact, then preview mode ends —
      // what's on screen is now the current version, not a historical view.
      // A DOCUMENT artifact renders from `markdown`, not `code`: patching only
      // `code` there would append the version and then snap the pane back to the
      // pre-restore text, i.e. a restore that visibly did nothing.
      update(
        artifact?.kind === "document"
          ? { markdown: preview.code, version: d.version || d.headVersion }
          : { code: preview.code, version: d.version || d.headVersion },
        seq,
      );
      setPreview(null);
      flashSaved();
    } catch (e) {
      setErr(errText(e, locale === "ar"));
    } finally {
      setBusy("");
    }
  }

  async function onShare() {
    if (!savedId || busy) return;
    const seq = openSeq;
    setErr(null);
    setBusy("share");
    try {
      const r = await artifacts.share(savedId);
      if (stale(seq)) return;
      setShareId(r.shareId || null);
    } catch (e) {
      setErr(errText(e, locale === "ar"));
    } finally {
      setBusy("");
    }
  }
  async function onRevoke() {
    if (!savedId || busy) return;
    const seq = openSeq;
    setErr(null);
    setBusy("revoke");
    try {
      await artifacts.unshare(savedId);
      if (stale(seq)) return;
      setShareId(null);
      setLinkCopied(false);
    } catch (e) {
      setErr(errText(e, locale === "ar"));
    } finally {
      setBusy("");
    }
  }
  function copyLink() {
    if (!shareUrl) return;
    navigator.clipboard?.writeText(shareUrl).then(() => {
      setLinkCopied(true);
      if (linkTimer.current) clearTimeout(linkTimer.current);
      linkTimer.current = setTimeout(() => setLinkCopied(false), 1600);
    }).catch(() => {});
  }

  // Save button label: unsaved → Save; saving → Saving…; saved with local
  // changes → Save version; saved and identical → Saved ✓ (inert).
  const saveLabel = busy === "save"
    ? (s.saving || "…")
    : savedFlash
      ? (ar ? "✓ تم الحفظ" : "✓ Saved")
      : !isSaved
        ? (ar ? "حفظ" : "Save")
        : dirty
          // "Save v4", not "Save version": it fits the header row without
          // squeezing its neighbours AND says outright that saving appends the
          // NEXT version rather than overwriting the one on screen.
          ? `${ar ? "حفظ" : "Save"} v${head + 1}`
          : (ar ? "✓ محفوظ" : "✓ Saved");

  // The "continue an existing artifact" offer. Shown only when ALL of:
  //   • this artifact has never been saved (an already-saved one appends to
  //     its own row — offering a second target would just be a way to move
  //     content into the wrong history),
  //   • something WAS saved earlier this session and still exists,
  //   • it isn't this same row (re-opening a saved artifact must not offer to
  //     append to itself twice),
  //   • the kinds match — an html artifact is not a revision of a document,
  //   • we're not browsing history (Restore is the action there),
  //   • it has a title to name; an untitled row gives the user nothing to
  //     recognise, and a button that says "+ v3 of" is worse than no button.
  const continueTarget =
    canPersist && !isSaved && !previewing && lastSaved && lastSaved.id !== savedId &&
      lastSaved.kind === artifact.kind && lastSaved.title.trim()
      ? lastSaved
      : null;

  // The persistence cluster, shared by the document and html/svg/code branches.
  const persistActions = canPersist ? (
    <>
      <button
        type="button"
        className="canvas-act"
        data-copied={savedFlash || undefined}
        onClick={onSave}
        // Inert only when there is genuinely nothing to append, or while
        // previewing history (Restore is the action there, not Save).
        disabled={busy === "save" || previewing || (isSaved && !dirty)}
        title={ar ? "حفظ في مساحتك" : "Save to your workspace"}
      >
        {saveLabel}
      </button>
      {continueTarget && (
        <button
          type="button"
          className="canvas-act canvas-act-continue"
          onClick={() => saveAsVersionOf(continueTarget)}
          disabled={busy === "save"}
          // The title carries the full name; the label truncates it, because a
          // model-authored title can be arbitrarily long and this button shares
          // a row with Save.
          title={ar
            ? `احفظه كنسخة ${continueTarget.version + 1} من «${continueTarget.title}» بدل إنشاء عمل جديد`
            : `File this as version ${continueTarget.version + 1} of “${continueTarget.title}” instead of creating a separate artifact`}
        >
          {ar ? `+ نسخة ${continueTarget.version + 1} من ` : `+ v${continueTarget.version + 1} of `}
          <span className="canvas-act-name">{continueTarget.title}</span>
        </button>
      )}
      {isSaved && (
        <button
          type="button"
          className="canvas-act"
          onClick={toggleHistory}
          aria-expanded={panel === "history"}
          title={ar ? "سجل النسخ" : "Version history"}
        >
          {ar ? "السجل" : "History"}
        </button>
      )}
      {isSaved && (
        <button
          type="button"
          className="canvas-act"
          onClick={toggleShare}
          aria-expanded={panel === "share"}
          title={ar ? "مشاركة برابط عام" : "Share a public link"}
        >
          {ar ? "مشاركة" : "Share"}
        </button>
      )}
    </>
  ) : null;

  return (
    <>
      <div className="canvas-backdrop" onClick={close} aria-hidden="true" />
      <aside ref={dialogRef} tabIndex={-1} className="canvas-drawer" role="dialog" aria-modal="true" aria-label={s.canvasTitle}>
        {/*
          Touch-only dismiss affordance. On phones the drawer is width:100vw so it
          fully covers .canvas-backdrop — tap-outside-to-close is impossible and the
          header × can be clipped by the un-wrapped header on a 320px row, leaving a
          touch user with no reliable way out. This grab-handle + full-width Close is
          rendered always but only revealed on coarse-pointer phones via the scoped
          media query below, so desktop layout is byte-identical.
        */}
        <button
          type="button"
          className="canvas-touch-close"
          onClick={close}
          aria-label={s.close}
        >
          <span className="canvas-touch-grip" aria-hidden="true" />
          {s.close}
        </button>
        <header className="canvas-head">
          <span className="canvas-title">{artifact.title || s.canvasTitle}</span>
          {usesFrame && (
            <div className="canvas-tabs">
              <button type="button" data-active={tab === "preview"} onClick={() => setTab("preview")}>{s.canvasPreview}</button>
              <button type="button" data-active={tab === "code"} onClick={() => setTab("code")}>{s.canvasCode}</button>
            </div>
          )}
          <span className="canvas-spacer" />
          {isDoc ? (
            <>
              <button type="button" className="canvas-act" data-copied={copied || undefined} onClick={copyDoc} title={s.copy}>
                {copied ? (ar ? "✓ تم النسخ" : "✓ Copied") : s.copy}
              </button>
              <button type="button" className="canvas-act" onClick={downloadMd} title={s.downloadMd}>{s.downloadMd}</button>
              <button type="button" className="canvas-act" onClick={downloadPdf} disabled={pdfBusy} title={s.downloadPdf}>
                {pdfBusy ? (s.saving || "…") : s.downloadPdf}
              </button>
              {persistActions}
            </>
          ) : (
            <>
              <button type="button" className="canvas-act" data-copied={copied || undefined} onClick={copy} title={s.copy}>
                {copied ? (ar ? "✓ تم النسخ" : "✓ Copied") : s.copy}
              </button>
              {/* Reload re-mounts the iframe — meaningless for a read-only code
                  artifact, which has no frame to reset. */}
              {usesFrame && (
                <button
                  type="button"
                  className="canvas-act"
                  onClick={() => { setReloadKey((k) => k + 1); setArtifactError(false); }}
                  title={ar ? "إعادة تحميل المعاينة" : "Reload preview"}
                >
                  {ar ? "إعادة" : "Reload"}
                </button>
              )}
              <button type="button" className="canvas-act" onClick={download} title={s.download}>{s.download}</button>
              {persistActions}
            </>
          )}
          <button type="button" className="canvas-act canvas-close" onClick={close} aria-label={s.close}>×</button>
        </header>

        {/* Inline error for a failed save/share, outside the panels so it is
            visible even when the panel that caused it is closed. */}
        {err && panel === "none" && (
          <div className="canvas-panel canvas-panel-err" role="alert" dir="auto">{err}</div>
        )}

        {panel === "history" && (
          <section className="canvas-panel" aria-label={ar ? "سجل النسخ" : "Version history"}>
            <div className="canvas-panel-head">
              <strong>{ar ? "سجل النسخ" : "Version history"}</strong>
              <span className="canvas-panel-note">
                {ar ? "الاستعادة تضيف نسخة جديدة ولا تحذف شيئًا." : "Restoring adds a new version — nothing is ever deleted."}
              </span>
            </div>
            {err && <div className="canvas-panel-err" role="alert" dir="auto">{err}</div>}
            {busy === "versions" && versions.length === 0 ? (
              <p className="canvas-panel-note">{ar ? "جارٍ التحميل…" : "Loading…"}</p>
            ) : versions.length === 0 ? (
              <p className="canvas-panel-note">{ar ? "لا توجد نسخ بعد." : "No versions yet."}</p>
            ) : (
              <ul className="canvas-vlist">
                {/* Newest first. The server already orders DESC; sorting here
                    keeps the list right even if a client-side append lands out
                    of order. */}
                {[...versions].sort((a, b) => b.version - a.version).map((v) => {
                  const current = v.version === head;
                  const active = preview ? preview.version === v.version : current;
                  return (
                    <li key={v.version}>
                      <button
                        type="button"
                        className="canvas-vrow"
                        data-active={active || undefined}
                        aria-current={active || undefined}
                        onClick={() => selectVersion(v.version)}
                        disabled={busy !== "" && busy !== "versions"}
                      >
                        <span className="canvas-vnum">v{v.version}</span>
                        <span className="canvas-vmain">
                          <span className="canvas-vprompt" dir="auto">
                            {v.prompt || (ar ? "بدون وصف" : "No description")}
                          </span>
                          <span className="canvas-vmeta">
                            {relTime(v.createdAt, ar)}
                            {current ? ` · ${ar ? "الحالية" : "Current"}` : ""}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}

        {panel === "share" && (
          <section className="canvas-panel" aria-label={ar ? "مشاركة" : "Share"}>
            <div className="canvas-panel-head">
              <strong>{ar ? "رابط عام" : "Public link"}</strong>
            </div>
            {err && <div className="canvas-panel-err" role="alert" dir="auto">{err}</div>}
            {shareId ? (
              <>
                {/* Say plainly what the link is. No expiry is mentioned because
                    there is none — the link works until it is revoked. */}
                <p className="canvas-panel-note" dir="auto">
                  {ar
                    ? "أي شخص يملك هذا الرابط يمكنه عرض هذه القطعة — لا يحتاج حسابًا، والرابط لا ينتهي. أبطِله لإيقافه."
                    : "Anyone with this link can view this artifact — no account needed, and the link does not expire. Revoke it to switch it off."}
                </p>
                <div className="canvas-share-url" dir="ltr">{shareUrl}</div>
                <div className="canvas-panel-actions">
                  <button type="button" className="canvas-act" data-copied={linkCopied || undefined} onClick={copyLink}>
                    {linkCopied ? (ar ? "✓ تم النسخ" : "✓ Copied") : (ar ? "نسخ الرابط" : "Copy link")}
                  </button>
                  <button type="button" className="canvas-act canvas-act-danger" onClick={onRevoke} disabled={busy === "revoke"}>
                    {busy === "revoke" ? (ar ? "…" : "…") : (ar ? "إبطال" : "Revoke")}
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="canvas-panel-note" dir="auto">
                  {ar
                    ? "سينشئ هذا رابطًا عامًا: أي شخص يملكه يستطيع عرض هذه القطعة دون تسجيل دخول، ولا ينتهي الرابط تلقائيًا."
                    : "This creates a PUBLIC link: anyone who has it can view this artifact without signing in, and it does not expire on its own."}
                </p>
                <div className="canvas-panel-actions">
                  <button type="button" className="canvas-act" onClick={onShare} disabled={busy === "share"}>
                    {busy === "share" ? (s.saving || "…") : (ar ? "إنشاء رابط عام" : "Create public link")}
                  </button>
                </div>
              </>
            )}
          </section>
        )}

        {/* Viewing an older version — a persistent, unmissable bar (not a toast)
            so the user can never mistake a historical preview for the live one. */}
        {preview && (
          <div className="canvas-panel canvas-viewing" role="status">
            <span dir="auto">
              {ar ? `تعرض النسخة ${preview.version} (ليست الحالية)` : `Viewing version ${preview.version} — not the current one`}
            </span>
            <span className="canvas-panel-actions">
              <button type="button" className="canvas-act" onClick={restoreVersion} disabled={busy === "restore"}>
                {busy === "restore" ? (s.saving || "…") : (ar ? "استعادة كنسخة جديدة" : "Restore as new version")}
              </button>
              <button type="button" className="canvas-act" onClick={() => setPreview(null)}>
                {ar ? "العودة للحالية" : "Back to current"}
              </button>
            </span>
          </div>
        )}

        <div className="canvas-body">
          {isDoc ? (
            // Deep-research report: render the markdown into a readable, scrollable
            // pane (citations → compact host chips, per-block dir="auto" for RTL).
            <div className="canvas-doc" dir="auto">
              <DocMarkdown md={shownCode || md} />
            </div>
          ) : isCode ? (
            // Read-only source artifact: the SAME code view the Code tab uses
            // (scroll, wrapping, LTR isolation all inherited) — never the iframe.
            <pre className="canvas-codeview" dir="ltr">{shownCode}</pre>
          ) : tab === "preview" ? (
            <div className="canvas-preview-wrap">
              <iframe
                // key re-mounts the iframe on Reload → a fresh JS realm that
                // discards a stuck setInterval/animation without a full close.
                key={reloadKey}
                className="canvas-frame"
                title={s.canvasTitle}
                // allow-scripts only (null origin) — NO allow-same-origin (that
                // pairing would defeat the sandbox), NO allow-popups/allow-modals
                // (untrusted model HTML could otherwise spoof native dialogs or
                // auto-open phishing pages attributed to us). A document-level CSP
                // (see buildSrcDoc) additionally blocks the artifact's own
                // outbound network + nested frames, which the sandbox does not.
                sandbox="allow-scripts"
                srcDoc={srcDoc}
              />
              {artifactError && (
                <div className="canvas-artifact-error" role="alert">
                  <span>{ar ? "تعذّر عرض المعاينة بشكل صحيح." : "This preview hit an error."}</span>
                  <button type="button" onClick={() => setTab("code")}>
                    {ar ? "عرض الكود" : "Show code"}
                  </button>
                  <button type="button" className="canvas-artifact-error-x" onClick={() => setArtifactError(false)} aria-label={s.close}>×</button>
                </div>
              )}
            </div>
          ) : (
            <pre className="canvas-codeview" dir="ltr">{shownCode}</pre>
          )}
        </div>
      </aside>
      {/*
        Scoped, self-contained styling for the touch-only close affordance above
        and the Save / History / Share panels. Default (desktop) is display:none
        for the touch control, so layout is unchanged at >=561px; it is only
        revealed inside the phone media query. Kept in this file so it does not
        depend on dashboard.css (owned elsewhere).

        MOBILE CONTRACT (a 5-agent audit just fixed dozens of these): every panel
        is a full-width block in normal flow — no absolutely-positioned popovers
        that could stick out past the 100vw phone drawer — everything that can
        hold a long string wraps (overflow-wrap:anywhere) instead of scrolling
        sideways, every flex container that holds text carries min-width:0, and
        every interactive row is >=44px tall on coarse pointers.
      */}
      <style>{`
        /* ── Header row escape valve ──
           The header gained three controls (Save / History / Share). Above
           560px dashboard.css does NOT set flex-wrap, so the row's only way to
           absorb them was flex-shrink: measured at the default 760px drawer
           every .canvas-act squeezed until its label wrapped to two lines and
           the header grew to 59px. Wrapping the ROW (which is what already
           happens <=560px) and pinning each action to its natural width keeps
           labels on one line at every width, and — because the items still
           wrap — never trades the squeeze for horizontal overflow. */
        .canvas-head { flex-wrap: wrap; }
        .canvas-head > .canvas-act { flex: 0 0 auto; white-space: nowrap; }
        .canvas-head > .canvas-tabs { flex: 0 0 auto; }

        .canvas-preview-wrap { position: relative; width: 100%; height: 100%; }
        /* Dismissable fallback banner over a broken/stuck artifact preview. */
        .canvas-artifact-error {
          position: absolute;
          inset-block-start: 12px;
          inset-inline: 12px;
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 10px 12px;
          border-radius: 10px;
          background: var(--panel-solid, #16131f);
          border: 1px solid var(--error-line, rgba(251,111,146,0.32));
          color: var(--ink, #f5f4fb);
          font-size: 13px;
          box-shadow: 0 8px 24px rgba(0,0,0,0.35);
          z-index: 2;
        }
        .canvas-artifact-error > span { flex: 1; min-width: 0; }
        .canvas-artifact-error button {
          flex-shrink: 0;
          border: 1px solid var(--border-strong, rgba(255,255,255,0.17));
          background: var(--panel, transparent);
          color: inherit;
          font: inherit;
          font-size: 12.5px;
          font-weight: 600;
          padding: 5px 10px;
          border-radius: 8px;
          cursor: pointer;
        }
        .canvas-artifact-error button:hover { border-color: var(--cyan, #818cf8); }
        .canvas-artifact-error-x { padding: 5px 9px !important; line-height: 1; }

        /* ── Save / history / share panels ── */
        .canvas-panel {
          flex: none;
          box-sizing: border-box;
          width: 100%;
          max-width: 100%;
          min-width: 0;
          max-height: 46vh;
          overflow-y: auto;
          overflow-x: hidden;
          padding: 10px 12px;
          border-block-end: 1px solid var(--border, rgba(127,127,127,0.2));
          background: var(--bg-2, var(--panel, transparent));
          font-size: 12.5px;
          overflow-wrap: anywhere;
        }
        .canvas-panel-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; margin-bottom: 8px; min-width: 0; }
        .canvas-panel-head strong { font-size: 12.5px; }
        .canvas-panel-note { margin: 0 0 8px; color: var(--muted, #9c95b8); line-height: 1.5; min-width: 0; }
        .canvas-panel-err {
          margin: 0 0 8px;
          color: var(--error, #fb6f92);
          border: 1px solid var(--error-line, rgba(251,111,146,0.32));
          border-radius: 8px;
          padding: 8px 10px;
          background: transparent;
          line-height: 1.5;
        }
        .canvas-panel-actions { display: flex; flex-wrap: wrap; gap: 8px; min-width: 0; }
        .canvas-act-danger { color: var(--error, #fb6f92); }
        .canvas-act-danger:hover { border-color: var(--error, #fb6f92); }
        .canvas-share-url {
          margin: 0 0 8px;
          padding: 8px 10px;
          border: 1px solid var(--border, rgba(127,127,127,0.2));
          border-radius: 8px;
          background: var(--panel, transparent);
          font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
          font-size: 12px;
          direction: ltr;
          unicode-bidi: isolate;
          /* A share URL is one unbroken token — it MUST wrap or it forces the
             whole drawer into horizontal scroll on a 375px screen. */
          overflow-wrap: anywhere;
          word-break: break-all;
          user-select: all;
        }
        .canvas-vlist { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; min-width: 0; }
        .canvas-vrow {
          display: flex;
          align-items: flex-start;
          gap: 10px;
          box-sizing: border-box;
          width: 100%;
          min-width: 0;
          min-height: 44px;
          padding: 8px 10px;
          border: 1px solid var(--border, rgba(127,127,127,0.2));
          border-radius: 10px;
          background: var(--panel, transparent);
          color: inherit;
          font: inherit;
          font-size: 12.5px;
          text-align: start;
          cursor: pointer;
        }
        .canvas-vrow:hover:not(:disabled) { border-color: var(--cyan, #818cf8); }
        .canvas-vrow:disabled { opacity: .55; cursor: default; }
        .canvas-vrow[data-active] { border-color: var(--cyan, #818cf8); background: var(--panel-solid, var(--panel, transparent)); }
        .canvas-vnum { flex: none; font-weight: 700; font-variant-numeric: tabular-nums; direction: ltr; unicode-bidi: isolate; }
        .canvas-vmain { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
        .canvas-vprompt {
          min-width: 0;
          overflow-wrap: anywhere;
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          overflow: hidden;
        }
        .canvas-vmeta { color: var(--muted, #9c95b8); font-size: 11.5px; }
        .canvas-viewing { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
        .canvas-viewing > span:first-child { flex: 1 1 200px; min-width: 0; }

        .canvas-touch-close { display: none; }
        @media (max-width: 560px) {
          .canvas-touch-close {
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 8px;
            width: 100%;
            min-height: 44px;
            padding: 8px 12px;
            padding-top: max(8px, env(safe-area-inset-top));
            border: none;
            border-bottom: 1px solid var(--border, rgba(127,127,127,0.2));
            background: var(--panel-solid, var(--panel, transparent));
            color: inherit;
            font: inherit;
            font-size: 13px;
            cursor: pointer;
          }
          .canvas-touch-grip {
            width: 36px;
            height: 4px;
            border-radius: 999px;
            background: currentColor;
            opacity: 0.4;
          }
          /* The drawer is 100vw here; keep every panel inside it and let the
             version list have a little more room now the header wraps. */
          .canvas-panel { max-height: 40vh; }
        }
        /* Coarse pointers: match the 44px floor dashboard.css already applies to
           .canvas-act / .canvas-tabs button, for the controls that live in the
           panels rather than the header. */
        @media (hover: none) {
          .canvas-vrow { min-height: 48px; }
        }
      `}</style>
    </>
  );
}

// The sandboxed-iframe document (CSP + error/height bootstrap + on-brand design
// system) is built by the shared lib/artifact-frame#buildArtifactSrcDoc, reused
// verbatim by the inline in-message renderer — one source of truth for the
// artifact security posture and styling.
