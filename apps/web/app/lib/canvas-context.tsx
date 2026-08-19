"use client";

import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";

// Canvas / Artifacts — render a model-generated HTML/SVG code block in a
// sandboxed iframe split-pane, à la Claude Artifacts / ChatGPT Canvas.
//
// The app CSP allows 'unsafe-inline' scripts, so inline-script HTML artifacts
// run inside a `sandbox="allow-scripts"` (null-origin) iframe — interactive
// without being able to touch the parent page or cookies. External CDNs are
// CSP-blocked, so mermaid / React-via-CDN are deferred to a later pass.
//
// KINDS. "html"/"svg" render live in the sandboxed iframe; "document" is a
// markdown report; "code" is a READ-ONLY highlighted source file — it is NOT
// executable content and must never reach the iframe (see below).
export type ArtifactKind = "html" | "svg" | "document" | "code";
// `markdown` carries a deep-research report rendered as a DOCUMENT in the drawer
// (opened programmatically, never from a code fence). html/svg/code use `code`.
//
// PERSISTENCE FIELDS (savedId/version) — an artifact starts life purely
// in-memory. Once the user hits Save in the drawer it gains `savedId` (the
// artifacts row id) and `version` (which version the on-screen code is), which
// is how the drawer knows a second Save must APPEND a version to that row
// instead of creating a duplicate artifact. They travel on the artifact rather
// than in drawer-local state so closing and re-opening the same artifact keeps
// its identity. Set them through CanvasCtx.update, never by re-open()ing.
export type Artifact = {
  code: string;
  kind: ArtifactKind;
  title?: string;
  markdown?: string;
  // Source language for kind "code" ("python", "go", …). Drives the download
  // extension/mime in CanvasDrawer and is persisted verbatim.
  language?: string;
  // What the user asked for. Seeds the first version's timeline entry so the
  // history list has something to say about v1.
  prompt?: string;
  // Origin chat, used to attribute the saved artifact. Optional: artifacts can
  // be opened from surfaces that have no chat.
  chatId?: string;
  // Set once persisted — see above.
  savedId?: string;
  version?: number;
  // Opaque identity of the in-message block this artifact was expanded FROM
  // (InlineArtifact's useId). It exists so that block, and only that block, can
  // adopt the savedId the drawer writes back — matching on code instead would
  // make two byte-identical artifacts in one answer adopt each other's row, and
  // saving the second would append its content as a version of the first.
  // Undefined for artifacts opened from anywhere else; never persisted.
  originId?: string;
};

// The artifact most recently persisted in this browsing session.
//
// This is what makes "edit it by chatting" produce VERSIONS rather than a pile
// of near-duplicate rows. Editing happens in the conversation — the user asks
// the model to change something and it emits a WHOLE NEW artifact block, which
// is a different component instance carrying no savedId of its own. Without a
// memory of what was just saved, the only Save that block can offer is "create
// another artifact", and version history would be reachable only by restoring
// from it — inert for anyone who never opened the panel.
//
// The drawer uses this to OFFER (never to assume) filing the new block as the
// next version of that row; the user picks, so a wrong guess is impossible.
// Session-scoped and deliberately not persisted: it is a continuation hint for
// the train of thought in progress, not a durable association.
export type LastSaved = { id: string; title: string; kind: ArtifactKind; version: number };

type CanvasCtx = {
  artifact: Artifact | null;
  open: (a: Artifact) => void;
  close: () => void;
  // Merge a patch into the OPEN artifact without treating it as a new artifact.
  // `openSeq` deliberately does NOT change here, so the drawer's "a new artifact
  // was opened" effects (focus move, scroll lock, error/copy reset) don't re-run
  // — a Save must not yank focus out of the button the user just pressed.
  // No-op when nothing is open.
  //
  // `expectSeq` — pass the openSeq you read BEFORE an await, and the patch is
  // dropped if a different artifact has been opened since. Without it a save
  // that resolves late stamps its row id (and version/markdown) onto whatever
  // artifact happens to be open now, and the NEXT save on that artifact appends
  // its code as a new version inside the other artifact's history. Optional so
  // synchronous callers (which cannot race) stay untouched.
  update: (patch: Partial<Artifact>, expectSeq?: number) => void;
  // Bumped by open() only. Consumers key their reset effects off this instead
  // of the artifact object identity, which changes on every update().
  openSeq: number;
  // See LastSaved. `noteSaved(null)` forgets the row — used when the server says
  // it is gone (deleted from the library in another tab), so the drawer never
  // keeps offering to append to something that no longer exists.
  lastSaved: LastSaved | null;
  noteSaved: (l: LastSaved | null) => void;
  // false outside a provider (e.g. the public /s share page) so callers can hide an "Open in
  // Canvas" control that would otherwise be a dead no-op.
  enabled: boolean;
};

const Ctx = createContext<CanvasCtx | null>(null);

// useCanvas returns a safe no-op shape outside a provider so shared components
// (AssistantMessage) don't crash on pages that didn't mount the provider.
export function useCanvas(): CanvasCtx {
  return (
    useContext(Ctx) ?? {
      artifact: null,
      open: () => {},
      close: () => {},
      update: () => {},
      openSeq: 0,
      lastSaved: null,
      noteSaved: () => {},
      enabled: false,
    }
  );
}

// renderableKind maps a fenced-code language to an artifact kind, or null when
// the block isn't something we can preview.
//
// NOTE on "mermaid": a rendered+sanitized Mermaid diagram is genuine SVG
// markup by the time it reaches "Open in Canvas" (MermaidBlock.svg, already
// through DOMPurify) — it opens with kind:"svg" directly rather than gaining
// a new ArtifactKind here. CanvasDrawer's download()/buildSrcDoc() branch on
// the kind; a new kind needs matching branches added there (mime/extension +
// whether it may be fed to the iframe at all) which is out of this function's
// scope, so ```mermaid deliberately does NOT route through this lang→kind map
// (CodeBlock's kind gate is for the RAW fence text; the diagram's own
// copy-source/open-in-canvas affordances live in MermaidBlock).
//
// NOTE on "code": this map still returns ONLY html/svg/null. "code" is a real
// ArtifactKind, but it exists for artifacts opened PROGRAMMATICALLY (a saved
// source file, a shared /a/<id> link) — not for chat fences. Returning "code"
// for every ```python here would flip every ordinary code fence in every answer
// into an artifact frame, which is a product change, not a plumbing one.
//
// The "code" branches this kind needs downstream ARE in place in CanvasDrawer:
// it is rendered read-only through the code view (never the sandboxed iframe —
// a source file is meant to be read, and running it was never the intent), and
// download() maps `language` to a real extension/mime.
export function renderableKind(lang: string | undefined): ArtifactKind | null {
  const l = (lang || "").toLowerCase();
  // `pv-visual` is the model's dedicated fence tag for a VISUAL ARTIFACT that
  // should render live inline (an on-brand infographic), disambiguated from a
  // plain ```html CODE EXAMPLE the user wants to READ (which stays a code block
  // with an optional "Open in Canvas" preview). It renders through the same
  // html artifact frame, so it maps to "html".
  if (l === "pv-visual" || l === "pvvisual") return "html";
  if (l === "html" || l === "htm") return "html";
  if (l === "svg") return "svg";
  return null;
}

export function CanvasProvider({ children }: { children: React.ReactNode }) {
  const [artifact, setArtifact] = useState<Artifact | null>(null);
  // Monotonic "this is a different artifact" counter — see CanvasCtx.openSeq.
  const [openSeq, setOpenSeq] = useState(0);
  // Synchronous mirror of openSeq. update() is memoized with [] deps so it can
  // never read the openSeq STATE without going stale; the ref is the value it
  // compares expectSeq against.
  const seqRef = useRef(0);
  const open = useCallback((a: Artifact) => {
    seqRef.current += 1;
    setArtifact(a);
    setOpenSeq(seqRef.current);
  }, []);
  const close = useCallback(() => setArtifact(null), []);
  // Functional update: a save can resolve after the user has already closed or
  // swapped the artifact, and stomping a null/newer artifact with a stale patch
  // would re-open something they dismissed. Patch only what is still open —
  // and, when the caller passes expectSeq, only if it is still the SAME
  // artifact that was open when the request went out.
  const update = useCallback((patch: Partial<Artifact>, expectSeq?: number) => {
    if (expectSeq !== undefined && expectSeq !== seqRef.current) return;
    setArtifact((cur) => (cur ? { ...cur, ...patch } : cur));
  }, []);
  const [lastSaved, setLastSaved] = useState<LastSaved | null>(null);
  const noteSaved = useCallback((l: LastSaved | null) => setLastSaved(l), []);
  // useMemo so the context value isn't a fresh object every render (every
  // consumer of useCanvas re-renders on any provider render otherwise).
  const value = useMemo(
    () => ({ artifact, open, close, update, openSeq, lastSaved, noteSaved, enabled: true }),
    [artifact, open, close, update, openSeq, lastSaved, noteSaved],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
