"use client";

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useRouter, useSearchParams } from "next/navigation";
import { I } from "../../icons";
import { useUI } from "../../lib/ui-context";
import { useAuth } from "../../lib/auth-context";
import { useDictation } from "../../lib/useDictation";
import { usePrefs } from "../../lib/store";
import { chats as chatsApi, projects as projectsApi, notifyUnauthorized, type Project, type Chat, type ChatMessageRow } from "../../lib/api";
import { AssistantMessage, markdownToHtml, type Citation, type WebSource, type WebSearchStep } from "../../components/AssistantMessage";
import { buildTree, materializePath, computeBranchNav, isServerId, type ChatTree, type TreeNode, type BranchNavInfo } from "../../lib/chatTree";
import { TEXT_MODELS, modelLock, planAllowsModel, type ModelBrand } from "../../lib/models";
import { Modal } from "../../components/Modal";
import { ProjectTile } from "../ProjectTile";
import type { Locale, LocaleStrings } from "../../i18n";

// Accepted upload extensions — mirrors the backend allowlist (projects.go
// allowedUploadExts) so the composer's "Add file" picker and the paste/drop
// path agree with what the server will actually accept (the old list silently
// dropped .markdown/.tsv/.xml/.yaml/.yml/.log/.htm/.rtf the backend supports).
// Single source so the picker `accept` and the paste/drop guard can't drift.
const ACCEPTED_UPLOAD_EXTS = [
  ".pdf", ".txt", ".md", ".markdown", ".csv", ".tsv", ".json", ".docx",
  ".html", ".htm", ".xml", ".yaml", ".yml", ".log", ".rtf",
] as const;
const ACCEPTED_UPLOAD_ACCEPT = ACCEPTED_UPLOAD_EXTS.join(",");
// Client-side pre-flight cap (the backend remains the real size boundary). Keeps
// an obviously-oversized paste/drop from firing N opaque backend errors.
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

// ── Error mapping (ported from the home composer) ──────────────────────────
// Map an HTTP failure to a friendly, localized message instead of a raw
// "HTTP 429"/"HTTP 503" toast.
async function httpErrorMessage(r: Response, s: LocaleStrings, locale: Locale): Promise<string> {
  if (r.status === 402) return s.quotaReached;
  const ar = locale === "ar";
  const body = await r.json().catch(() => null as any);
  if (r.status === 429) {
    const retryAfter = body?.retryAfter ?? r.headers.get("Retry-After") ?? "";
    const secs = String(retryAfter).trim();
    if (secs) {
      return ar ? `طلبات كثيرة جدًا. أعد المحاولة بعد ${secs} ثانية.` : `Too many requests. Try again in ${secs}s.`;
    }
    return ar ? "طلبات كثيرة جدًا. أمهل قليلًا ثم أعد المحاولة." : "Too many requests. Please wait a moment and try again.";
  }
  if (r.status >= 500) {
    return ar ? "الخدمة غير متاحة مؤقتًا. أعد المحاولة بعد قليل." : "The service is temporarily unavailable. Please try again shortly.";
  }
  return (body?.error as string) || `HTTP ${r.status}`;
}
// Normalize a raw mid-stream SSE `error` payload the same way.
function sseErrorMessage(raw: string, s: LocaleStrings, locale: Locale): string {
  const ar = locale === "ar";
  const code = String(raw || "").toLowerCase();
  if (/quota|insufficient|payment|402|plan limit/.test(code)) return s.quotaReached;
  if (/rate.?limit|too many|429/.test(code)) {
    return ar ? "طلبات كثيرة جدًا. أمهل قليلًا ثم أعد المحاولة." : "Too many requests. Please wait a moment and try again.";
  }
  if (/\b5\d\d\b|upstream|unavailable|overloaded|timeout|timed out/.test(code)) {
    return ar ? "الخدمة غير متاحة مؤقتًا. أعد المحاولة بعد قليل." : "The service is temporarily unavailable. Please try again shortly.";
  }
  return raw;
}

// ProjectChat — the per-project workspace composer + transcript. Adapted from
// FeatureChat: same streaming/transcript/composer plumbing, but the request
// is grounded against the PROJECT's retrieved context instead of a feature's
// file list. On every user turn we:
//   1. retrieve top chunks via projects.context(id, userText)
//   2. send them as `projectContext` together with `projectName` and
//      `featureInstructions` (the backend's buildSystem reads all three).
// Projects are text-only, so the model picker shows the 8 chat LLMs.
// parentId → the server message this turn forks from (absent on live/optimistic
// turns; filled in on the next tree reload). Drives the < N/M > version switcher.
type Msg =
  // `at` → the server createdAt for a RELOADED user turn (live/optimistic turns
  // have none and fall back to a first-render stamp). Without it, reloaded user
  // messages from yesterday rendered as "now".
  | { id: string; role: "user"; content: string; parentId?: string | null; at?: number }
  // failed → the turn errored; the transcript renders a one-click ↻ Retry
  // with the original prompt. reasoning/sources/searches → web-search /
  // deep-research provenance (Thinking block + search-activity panels),
  // ported from the home composer.
  | { id: string; role: "assistant"; content: string; citations?: Citation[]; synthetic?: true; failed?: { prompt: string }; reasoning?: string; sources?: WebSource[]; searches?: WebSearchStep[]; at?: number; parentId?: string | null }
  // hint → contextual loader text ("Searching the web…", backend status frames).
  | { id: string; role: "loading"; hint?: string };

// Branch instructions handed from the edit/regenerate handlers to send():
//   • regen      → append a NEW assistant sibling under an existing user turn
//   • parentId   → fork the user turn under that server message id (edit)
//   • rootBranch → fork the user turn as a new root (editing the first turn)
//   • history    → the EXACT prior-turn context the model should see. Edit/
//     regenerate truncate the transcript then deferSend a frame later; relying
//     on the `messages` closure could capture the PRE-truncation array under
//     React batching/concurrent rendering, so the handler passes the truncated
//     path explicitly here and send() prefers it over the live `messages` state.
type SendOpts = { parentId?: string; rootBranch?: boolean; regen?: { userParentId: string }; history?: Msg[] };

// One tree node → the project transcript's Msg shape (mirrors the home chat's
// treeNodeToChatMessage). The assistant carries its provenance + createdAt; both
// roles keep parentId so the switcher can resolve siblings.
function treeNodeToMsg(n: TreeNode): Msg {
  if (n.role === "user") return { id: n.id, role: "user", content: n.content, parentId: n.parentId, at: n.createdAt };
  return {
    id: n.id, role: "assistant", content: n.content, citations: n.citations,
    reasoning: n.reasoning, sources: n.sources, searches: n.searches, at: n.createdAt, parentId: n.parentId,
  };
}

function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function ProjectChat({ project, memory, onProjectChange }: { project: Project; memory?: string[]; onProjectChange?: (patch: Partial<Project>) => void }) {
  const params = useSearchParams();
  const router = useRouter();
  const { s, locale } = useUI();
  const { user, loading: authLoading } = useAuth();
  const chatIdParam = params?.get("c") || "";
  const nonceParam  = params?.get("n") || "";

  const [messages, setMessages] = useState<Msg[]>([]);
  const isChatting = messages.length > 0;
  const [chatId, setChatId] = useState<string>("");
  // Draft persists PER PROJECT in sessionStorage so navigating away (e.g. to the
  // billing page from a locked model) doesn't wipe a half-typed message, and a
  // draft typed in project A never bleeds into project B's composer.
  const [value, setValue] = useState(() => {
    if (typeof window === "undefined") return "";
    try { return sessionStorage.getItem(`aiworkspace:project-draft:${project.id}`) || ""; } catch { return ""; }
  });
  // Mirror of `value` so async failure paths can check/restore the CURRENT
  // draft (the closure's `value` is stale after setValue("")).
  const draftRef = useRef("");
  useEffect(() => {
    draftRef.current = value;
    try { sessionStorage.setItem(`aiworkspace:project-draft:${project.id}`, value); } catch { /* quota */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  // Chat id that the CURRENTLY in-flight send owns. Set synchronously before
  // history.replaceState writes ?c=<created>, so the URL-load effect can tell
  // "our own send pushed the id" (don't abort/reload) from a genuine switch.
  const genOwnChatRef = useRef<string | null>(null);
  // In-flight streamed answer snapshot for the pagehide beacon — a mid-stream
  // refresh/close persists the partial answer instead of losing it.
  const inflightRef = useRef<{ chatId: string; content: string; citations?: Citation[] } | null>(null);
  // Corpus-deleted guard: a long session can outlive the project itself (deleted
  // from another tab). Once we detect a 404 on re-fetch we stop injecting this
  // project's (now-stale) corpus and surface a gentle one-time notice. The ref is
  // read synchronously inside send() (state would be stale in that closure).
  const corpusDeletedRef = useRef(false);
  const [corpusDeleted, setCorpusDeleted] = useState(false);
  // A transient (non-404) failure to load an existing ?c thread → show an inline
  // Retry banner instead of redirecting to home (which looked like deletion).
  const [historyLoadError, setHistoryLoadError] = useState(false);
  // Bumped by the Retry button to re-run the URL-load effect for the same ?c.
  const [historyRetryTick, setHistoryRetryTick] = useState(0);
  const lastLoadTickRef = useRef(0);
  const [sending, setSending] = useState(false);
  // Pinned-per-project model (Projects-style): open the project with the model you
  // last used here; fall back to the first text model if unset/stale.
  const [model, setModel] = useState<string>(() =>
    TEXT_MODELS.some((m) => m.id === project.defaultModel) ? project.defaultModel : TEXT_MODELS[0].id,
  );
  // mode comes from the global prefs store so it persists across pages.
  const { mode } = usePrefs();
  const [modelOpen, setModelOpen] = useState(false);
  const [webSearch, setWebSearch] = useState(false);
  // Composer (+) menu — file upload into the project + research tools
  // (web search / deep research).
  const [addOpen, setAddOpen] = useState(false);
  const [deepResearch, setDeepResearch] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Speech-to-text for the mic button (Web Speech API; appends to the prompt).
  const voice = useDictation(setValue, () => value, locale === "ar" ? "ar-SA" : "en-US", () => toast.error(s.voiceUnsupported));

  const liveLoadRef = useRef<string>("");
  const streamAbortRef = useRef<AbortController | null>(null);
  // Synchronous re-entrancy guard: `sending` is async state, so two send()
  // calls dispatched within one tick (rapid double Enter/click) would both see
  // sending===false and chatId==="" and each create a chat row. This ref flips
  // synchronously so the second caller bails immediately.
  const sendingRef = useRef(false);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const composerRef = useRef<HTMLDivElement>(null);
  const transcriptEndRef = useRef<HTMLDivElement>(null);

  // ── Conversation branching state (mirrors the home chat) ────────────────────
  // The full message TREE for the open chat + its active leaf. `messages` (the
  // rendered transcript) is the materialized path from that leaf to its root; the
  // tree also tells us which turns have alternate versions (the < N/M > switcher).
  // Null tree = an un-branched / not-yet-loaded chat (the live send path keeps
  // mutating `messages` directly; the tree is (re)built from the server on
  // history-load and after each branch turn).
  const [tree, setTree] = useState<ChatTree | null>(null);
  const [activeLeafId, setActiveLeafId] = useState<string | null>(null);
  // Mirror tree/chatId into refs so the stable callbacks + the reload-tree window
  // listener read the latest values without re-subscribing every render. (sending
  // is already mirrored by the synchronous sendingRef above.)
  const treeRef = useRef<ChatTree | null>(null);
  const chatIdRef = useRef(chatId);
  useEffect(() => { treeRef.current = tree; }, [tree]);
  useEffect(() => { chatIdRef.current = chatId; }, [chatId]);

  // Build the tree from a /messages page + the chat's active leaf, then render
  // the materialized active path. Shared by the URL history-load and loadTree.
  const applyTree = useCallback((rows: ChatMessageRow[], leafFromChat?: string) => {
    const tr = buildTree(rows);
    const leaf = leafFromChat && tr.nodes.has(leafFromChat)
      ? leafFromChat
      : rows.length ? rows[rows.length - 1].id : null;
    setTree(tr);
    setActiveLeafId(leaf);
    setMessages(materializePath(tr, leaf).map(treeNodeToMsg));
  }, []);

  // (Re)load the tree from the server (used by the post-branch reload-tree
  // listener). Resilient: a failed chat.get() falls back to the newest message as
  // the leaf, so a linear chat materializes its whole transcript exactly as
  // before. guardSending bails if a fresh send started mid-fetch so we never
  // overwrite the new turn's optimistic rows with a pre-turn server path.
  const loadTree = useCallback(async (cid: string, guardSending = false) => {
    liveLoadRef.current = cid;
    // allMessages() pages backward through the WHOLE history (the single-page
    // messages() caps at 500 newest-first, so a >500-turn project chat would
    // re-root across the window boundary and silently drop its oldest turns —
    // and every later send would then ship a transcript missing the start).
    const [mRes, cRes] = await Promise.allSettled([chatsApi.allMessages(cid), chatsApi.get(cid)]);
    if (cid !== liveLoadRef.current) return; // user switched chats mid-fetch
    if (guardSending && sendingRef.current) return;
    if (mRes.status !== "fulfilled") return; // messages failed (404/401) → leave as-is
    const leaf = cRes.status === "fulfilled" ? cRes.value.activeLeafId : undefined;
    applyTree(mRes.value, leaf);
  }, [applyTree]);

  // Switch the visible conversation to another branch: re-point the active leaf,
  // re-materialize the path, and persist the choice so it survives a reload.
  const switchBranch = useCallback((leafId: string) => {
    const tr = treeRef.current;
    if (!tr || !tr.nodes.has(leafId)) return;
    setActiveLeafId(leafId);
    setMessages(materializePath(tr, leafId).map(treeNodeToMsg));
    const cid = chatIdRef.current;
    if (cid) chatsApi.setActiveLeaf(cid, leafId).catch(() => {});
  }, []);

  // After a branch turn commits (edit / regenerate persisted a new sibling),
  // send() dispatches aiworkspace:reload-tree so we re-pull the authoritative tree
  // and surface the < N/M > switcher. Guarded to the still-open chat, skipped
  // while a fresh send is streaming, and skipped on un-branched chats unless
  // forced (a normal turn there has no versions to surface).
  useEffect(() => {
    const onReload = (e: Event) => {
      const detail = (e as CustomEvent).detail as { chatId?: string; force?: boolean } | undefined;
      const cid = detail?.chatId;
      if (!cid || cid !== chatIdRef.current || sendingRef.current) return;
      if (!detail.force && !treeRef.current) return;
      void loadTree(cid, true);
    };
    window.addEventListener("aiworkspace:reload-tree", onReload as EventListener);
    return () => window.removeEventListener("aiworkspace:reload-tree", onReload as EventListener);
  }, [loadTree]);

  // Per-message version-switcher info for the active path (null when the chat has
  // no tree yet — i.e. no branches). Recomputed when the tree or active leaf moves.
  const branchNav = useMemo(
    () => (tree ? computeBranchNav(tree, materializePath(tree, activeLeafId)) : null),
    [tree, activeLeafId],
  );

  // Load chat messages on URL change.
  useEffect(() => {
    if (chatIdParam) {
      // Normally skip a reload when the URL chat is already loaded — EXCEPT when
      // a Retry bumped historyRetryTick (a prior transient load failure): re-run
      // the fetch even though chatIdParam is unchanged.
      const retrying = historyRetryTick !== lastLoadTickRef.current;
      lastLoadTickRef.current = historyRetryTick;
      if (chatIdParam === chatId && !retrying) return;
      // Our own in-flight send just wrote ?c=<created> via replaceState — the
      // router re-render can land BEFORE setChatId commits, so without this
      // guard we'd abort our own live stream and reload over it (the classic
      // first-turn self-abort race, same fix as the feature media chat).
      if (genOwnChatRef.current === chatIdParam) {
        genOwnChatRef.current = null;
        setChatId(chatIdParam);
        return;
      }
      streamAbortRef.current?.abort();
      setChatId(chatIdParam);
      const requestedId = chatIdParam;
      liveLoadRef.current = requestedId;
      // Clear the PREVIOUS thread's transcript + tree immediately — otherwise it
      // keeps showing (stale) for the whole get+messages round-trip.
      setMessages([]);
      setTree(null);
      setActiveLeafId(null);
      setHistoryLoadError(false);
      // Verify the chat belongs to THIS project before loading it — a stale or
      // hand-edited ?c=<id> must not load another project's (or a general/
      // feature) conversation into this project. Capture the chat so we can seed
      // the branch tree from its active leaf (the < N/M > switcher).
      let loadedChat: Chat | null = null;
      chatsApi.get(requestedId)
        .then((chat) => {
          if (requestedId !== liveLoadRef.current) return null;
          if ((chat.projectId || "") !== project.id) {
            router.replace(`/projects/${encodeURIComponent(project.id)}`);
            return null;
          }
          loadedChat = chat;
          // Full-history paging (allMessages) so a long-running project thread
          // reloads its COMPLETE root-to-leaf path. A single messages() page
          // (500 newest-first) would leave buildTree re-rooting at the window
          // edge — the reloaded transcript (and thus the model context on every
          // subsequent send) would start mid-conversation.
          return chatsApi.allMessages(requestedId);
        })
        .then((rows) => {
          if (!rows || requestedId !== liveLoadRef.current) return;
          stickRef.current = true;
          // Build the message tree + materialize the active path (a linear chat
          // falls back to the newest message as the leaf, rendering identically
          // to before; a branched chat surfaces its < N/M > switchers).
          applyTree(rows, loadedChat?.activeLeafId);
        })
        .catch((e) => {
          if (requestedId !== liveLoadRef.current) return;
          const status = (e as { status?: number })?.status;
          // A genuine 404 (deleted/foreign ?c) → back to the project home instead
          // of a stale chatId pointing at a thread that won't load. A transient
          // error (5xx / network) must NOT masquerade as deletion: keep ?c in
          // place and surface an inline Retry state so a recoverable blip isn't
          // presented as "the thread vanished".
          if (status === 404) {
            router.replace(`/projects/${encodeURIComponent(project.id)}`);
          } else {
            setHistoryLoadError(true);
          }
        });
    } else {
      // Navigated back to the project home (no ?c=) — kill any in-flight stream,
      // invalidate any pending load so a late .then() can't repopulate the
      // transcript, and re-pin scroll so the next thread opens at its latest
      // message.
      streamAbortRef.current?.abort();
      liveLoadRef.current = "";
      stickRef.current = true;
      setChatId("");
      setMessages([]);
      setTree(null);
      setActiveLeafId(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatIdParam, nonceParam, historyRetryTick]);

  // The parent reuses this component instance across /projects/A → /projects/B
  // navigation (no `key` on <ProjectChat>), so only the `project` prop changes.
  // When the chat id was written to the URL via history.replaceState (which
  // bypasses Next's router), chatIdParam stays "" and the loader effect above
  // never re-runs on a plain /projects/B navigation — leaving project A's
  // transcript/chatId (and any in-flight stream) bleeding into project B. Reset
  // the conversation when the project changes, but only when the URL has no chat
  // to load (?c / ?n) — otherwise the loader effect owns that load and we must
  // not clobber it.
  useEffect(() => {
    // Composer toggles + draft are PER PROJECT: don't leak web-search /
    // deep-research (or a half-typed message) from project A into
    // project B on the reused instance.
    setWebSearch(false);
    setDeepResearch(false);
    try { setValue(sessionStorage.getItem(`aiworkspace:project-draft:${project.id}`) || ""); } catch { setValue(""); }
    // ALWAYS abort an in-flight stream when the project identity changes, BEFORE
    // the chatIdParam early-return. If the user opened an existing thread (URL
    // already had ?c set) and switches projects mid-stream, the early-return used
    // to leave project A's stream running — it would keep appending tokens and
    // could persist an assistant row into project A's chat after the user moved to
    // project B. Aborting + clearing the inflight snapshot here closes that hole;
    // the loader effect re-establishes the ?c load for project B afterward.
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
    inflightRef.current = null;
    if (chatIdParam) return;
    liveLoadRef.current = "";
    stickRef.current = true;
    setChatId("");
    setMessages([]);
    setTree(null);
    setActiveLeafId(null);
    // Only react to the project identity changing; chatIdParam is read to avoid
    // racing a legitimate ?c load on the new project.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);

  // Persist an in-flight streamed answer if the tab is refreshed/closed mid-
  // stream — the async append can't complete during unload, so beacon it.
  useEffect(() => {
    const persist = () => {
      const f = inflightRef.current;
      if (!f || !f.chatId || !f.content) return;
      try {
        navigator.sendBeacon(
          `/api/backend/api/chats/${encodeURIComponent(f.chatId)}/messages`,
          new Blob([JSON.stringify({ role: "assistant", content: f.content, citations: f.citations ?? [] })], { type: "application/json" }),
        );
      } catch { /* best-effort */ }
      inflightRef.current = null;
    };
    window.addEventListener("pagehide", persist);
    return () => window.removeEventListener("pagehide", persist);
  }, []);

  // Re-sync the pinned-per-project model when navigating to a different project
  // (the lazy useState initializer only runs once for the reused instance), and
  // when the user's plan resolves/changes. Fall back to the first ALLOWED model,
  // not just the first existing one: a project pinned to a higher-tier id (e.g. the
  // user downgraded, or the project was created on a richer plan) must not leave
  // `model` holding a locked id that 402s every turn with no lock indication.
  // When the stored default is locked/stale, self-heal it server-side so the
  // project stops re-triggering the 402 on every fresh open.
  useEffect(() => {
    // Don't move off the stored default while the plan is still resolving —
    // modelLock suppresses locks during authLoading, so we'd briefly mis-pick.
    if (authLoading) return;
    const allowed = (id: string) => TEXT_MODELS.some((m) => m.id === id) && planAllowsModel(user?.plan, id);
    const fallback = TEXT_MODELS.find((m) => planAllowsModel(user?.plan, m.id))?.id ?? TEXT_MODELS[0].id;
    const pick = allowed(project.defaultModel) ? project.defaultModel : fallback;
    setModel(pick);
    // If the stored default is locked/stale (resolved fallback differs), repair
    // the project so it self-heals to a model the user can actually use.
    if (project.defaultModel && pick !== project.defaultModel && !allowed(project.defaultModel)) {
      onProjectChange?.({ defaultModel: pick });
      projectsApi.update(project.id, { defaultModel: pick }).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, project.defaultModel, user?.plan, authLoading]);

  // Reset the corpus-deleted guard when the project identity changes (a fresh
  // project is live again even if the previous one was deleted mid-session).
  useEffect(() => {
    corpusDeletedRef.current = false;
    setCorpusDeleted(false);
  }, [project.id]);

  // Read onProjectChange through a ref so the corpus-refresh effect below doesn't
  // tear down + re-subscribe its window listeners on every parent render (the
  // parent passes a fresh inline arrow each time). A focus/corpus-changed event
  // firing during that resubscribe gap would otherwise be dropped.
  const onProjectChangeRef = useRef(onProjectChange);
  useEffect(() => { onProjectChangeRef.current = onProjectChange; }, [onProjectChange]);

  // Keep the grounding corpus fresh across a long session: re-fetch the project
  // (and its memory) on window focus and after edits, so a thread that's been
  // open for an hour doesn't ground on an outdated instructions/files/
  // memory snapshot. We lift the result to the parent via onProjectChange (the
  // parent owns `project`/`memory`); a 404 means the project was deleted elsewhere,
  // so we flip the corpus-deleted guard (stop injecting the stale corpus +
  // surface a gentle notice) instead of silently grounding on a dead project.
  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      if (cancelled || corpusDeletedRef.current) return;
      try {
        const sp = await projectsApi.get(project.id);
        if (cancelled) return;
        onProjectChangeRef.current?.(sp);
      } catch (e) {
        if (cancelled) return;
        if ((e as { status?: number })?.status === 404) {
          corpusDeletedRef.current = true;
          setCorpusDeleted(true);
        }
        // Other errors (transient network/401) → keep the current corpus.
      }
    };
    const onFocus = () => { void refresh(); };
    const onCorpusChanged = () => { void refresh(); };
    window.addEventListener("focus", onFocus);
    // Fired by the rail cards (Instructions / Files / Memory) after an
    // edit so an open chat re-grounds immediately instead of waiting for focus.
    window.addEventListener("aiworkspace:project-corpus-changed", onCorpusChanged);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("aiworkspace:project-corpus-changed", onCorpusChanged);
    };
    // onProjectChange is read via ref so the listeners bind once per project.id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);

  // Abort any in-flight stream when the chat changes or the page unmounts.
  useEffect(() => () => { streamAbortRef.current?.abort(); }, []);

  // Auto-grow textarea.
  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    // Cap the grow height by the viewport on short/landscape phones so a long
    // paste can't swallow the whole transcript; desktop keeps the 280px cap.
    const cap = typeof window !== "undefined"
      ? Math.min(280, Math.round(window.innerHeight * 0.35))
      : 280;
    ta.style.height = Math.min(ta.scrollHeight, cap) + "px";
  }, [value]);

  // Auto-scroll transcript to bottom on new tokens, with a "user has
  // scrolled up" suppression so reading earlier output doesn't yank.
  const stickRef = useRef(true);
  // Floating "scroll to latest" pill — shown once the tail scrolls out of view.
  const [showScrollPill, setShowScrollPill] = useState(false);
  useEffect(() => {
    const scroller = transcriptEndRef.current?.closest(".feat-chat-scroll") as HTMLElement | null;
    if (!scroller) return;
    const onScroll = () => {
      if (!scroller) return;
      const dist = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
      stickRef.current = dist < 120;
      // Reveal the "scroll to latest" pill once the tail is well out of view
      // (larger threshold than the autofollow lock so it doesn't flicker).
      setShowScrollPill(dist > 240);
    };
    // Re-pin to the tail when the viewport shrinks (mobile soft keyboard /
    // window resize) while parked at the bottom — no scroll event fires then.
    function onResize() {
      if (!stickRef.current) return;
      transcriptEndRef.current?.scrollIntoView({ behavior: "auto", block: "end" });
    }
    scroller.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    const vv = window.visualViewport;
    vv?.addEventListener("resize", onResize);
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      vv?.removeEventListener("resize", onResize);
    };
    // Re-bind once the chatting branch mounts .feat-chat-scroll with the
    // transcript (on the home screen it isn't present, so the listener would
    // otherwise never attach).
  }, [isChatting]);
  useLayoutEffect(() => {
    if (!stickRef.current) return;
    transcriptEndRef.current?.scrollIntoView({ behavior: "auto", block: "end" });
  }, [messages]);
  function scrollToLatest() {
    stickRef.current = true;
    setShowScrollPill(false);
    transcriptEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }

  // Close model popover on outside click / Escape.
  useEffect(() => {
    if (!modelOpen) return;
    function onDoc(e: MouseEvent) {
      if (!composerRef.current?.contains(e.target as Node)) {
        setModelOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") { setModelOpen(false); taRef.current?.focus(); }
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [modelOpen]);

  // Close the (+) menu on outside click / Escape (mirrors the model popover).
  useEffect(() => {
    if (!addOpen) return;
    function onDoc(e: MouseEvent) {
      if (!composerRef.current?.contains(e.target as Node)) setAddOpen(false);
    }
    function onKey(e: KeyboardEvent) { if (e.key === "Escape") { setAddOpen(false); taRef.current?.focus(); } }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [addOpen]);

  // (+) → Add file: upload straight into THIS project's Files & folders, then
  // tell the page (FilesCard) to refresh via a window event.
  async function onPickFiles(fl: FileList | null) {
    if (!fl || fl.length === 0) return;
    // Client-side pre-flight: the <input accept> is only a picker HINT and is NOT
    // enforced for paste/drop (onPaste hands us the raw FileList). Reject
    // unsupported extensions + oversized files HERE with a clear message instead
    // of POSTing them and surfacing N opaque per-file backend errors. The backend
    // validation stays the real boundary.
    const errs: string[] = [];
    const queue: File[] = [];
    for (const f of Array.from(fl)) {
      const dot = f.name.lastIndexOf(".");
      const ext = dot >= 0 ? f.name.slice(dot).toLowerCase() : "";
      if (!(ACCEPTED_UPLOAD_EXTS as readonly string[]).includes(ext)) {
        errs.push(`${f.name}: ${locale === "ar" ? "نوع غير مدعوم" : "unsupported type"}`);
      } else if (f.size > MAX_UPLOAD_BYTES) {
        errs.push(`${f.name}: ${locale === "ar" ? "حجم كبير جدًا" : "too large"}`);
      } else {
        queue.push(f);
      }
    }
    if (queue.length === 0) {
      const msg = errs.join("; ");
      if (msg) toast.error(msg.length > 200 ? `${msg.slice(0, 200)}…` : msg);
      return;
    }
    setUploading(true);
    let okCount = 0;
    // Concurrency-4 worker pool (a 10-file drop used to upload one-at-a-time).
    let qi = 0;
    const worker = async () => {
      while (qi < queue.length) {
        const f = queue[qi++];
        try { await projectsApi.upload(project.id, f); okCount++; }
        catch (e) { errs.push(`${f.name}: ${(e as { error?: string })?.error || "failed"}`); }
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, queue.length) }, worker));
    setUploading(false);
    if (errs.length) {
      const msg = errs.join("; ");
      toast.error(msg.length > 200 ? `${msg.slice(0, 200)}…` : msg);
    }
    if (okCount > 0) {
      toast.success(locale === "ar"
        ? `تمت إضافة ${okCount} ${okCount === 1 ? "ملف" : "ملفات"} إلى هذا المشروع`
        : `${okCount} file${okCount === 1 ? "" : "s"} added to this project`);
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("aiworkspace:project-files-changed"));
      // Also fire the corpus-changed event so the (own) ProjectChat corpus effect
      // re-fetches the project — the just-uploaded file's chunks are now part of
      // this project's grounding corpus.
      if (okCount > 0) window.dispatchEvent(new CustomEvent("aiworkspace:project-corpus-changed"));
    }
  }

  const currentModel = TEXT_MODELS.find((m) => m.id === model) || TEXT_MODELS[0];
  // Per-row lock for the model picker (projects are auth-gated → plan gating only).
  const lockOf = (id: string) => modelLock(id, { plan: user?.plan, locale, loading: authLoading });

  // Stop the in-flight stream (the send button becomes a Stop control while
  // sending). Abort triggers send()'s AbortError path which drops the loader.
  function stop() {
    // Capture the partial answer BEFORE aborting so a user-initiated Stop keeps
    // what was already streamed instead of discarding it. The live transcript
    // already shows this text (the assistant bubble); persist it so it survives
    // a reload too. (A genuine error path leaves inflightRef null, so this only
    // fires for real partial output.)
    const partial = inflightRef.current;
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
    setSending(false);
    // Release the synchronous re-entry lock too — without this a quick
    // Stop-then-send was silently swallowed while the button read "ready".
    sendingRef.current = false;
    // Clear the snapshot so the pagehide beacon doesn't also re-persist it.
    inflightRef.current = null;
    if (partial && partial.chatId && partial.content.trim()) {
      chatsApi.append(partial.chatId, {
        role: "assistant",
        content: partial.content,
        citations: partial.citations ?? [],
      }).catch(() => { /* best-effort: the live bubble already shows it */ });
    }
  }

  // overrideText → a Retry re-send of a failed turn: send that exact prompt
  // WITHOUT touching whatever the user has since typed in the box. `opts` carries
  // conversation-branching instructions from the edit/regenerate handlers (regen
  // → append a new assistant sibling; parentId/rootBranch → fork the user turn).
  // A branch turn reloads the tree after committing so the < N/M > switcher shows.
  async function send(overrideText?: string, opts?: SendOpts) {
    const isRegen = !!opts?.regen;
    const isBranchTurn = !!opts;
    const text = (overrideText ?? value).trim();
    if (!text || sending || sendingRef.current) return;
    sendingRef.current = true;
    voice.stop(); // end any in-flight dictation before the box clears

    // Create + own the abort controller FIRST, before the awaited chat-create
    // and RAG retrieval below, so a user pressing Stop during those pre-fetch
    // steps can actually cancel them (previously Stop did nothing until the SSE
    // read began). `myController` is captured so the finally block only clears
    // the shared ref if THIS send still owns it (a superseded/overlapping send
    // must not null out the newer send's controller or flip its flags).
    const myController = new AbortController();
    streamAbortRef.current?.abort();
    streamAbortRef.current = myController;

    // The backend's sanitiseChatRequest only accepts 'deep' | 'cited' and drops
    // everything else (including the prefs default 'bedside') to ''. Agree with
    // that vocabulary client-side instead of sending a dead token.
    const sanitizedMode = mode === "deep" || mode === "cited" ? mode : "";

    const userMsgId = `u-${newId()}`;
    const loadingId = `l-${newId()}`;
    // Hoisted so the catch can address the streaming assistant bubble + persist
    // partial output when a mid-stream drop leaves content to preserve (these
    // are only populated once the stream begins delivering frames).
    let assistantId = "";
    let activeChatId = chatId;
    let finalContent = "";
    let cites: Citation[] | undefined;
    // Tracks whether finalContent is a synthetic placeholder (stream error or
    // empty-response fallback) so we never persist it as real history.
    let synthetic = false;
    // Pending rAF id for the streamed-token coalescing below (hoisted like the
    // vars above so the catch can cancel a queued frame and stop it overwriting
    // an error / partial-preserved bubble with stale streamed content).
    let flushId: number | null = null;
    const cancelStreamFlush = () => {
      if (flushId === null) return;
      if (typeof cancelAnimationFrame !== "undefined") cancelAnimationFrame(flushId);
      else clearTimeout(flushId);
      flushId = null;
    };
    // Contextual loader hint so a minutes-long deep-research turn doesn't look
    // identical to a 2-second chat turn (refined by backend `status` frames).
    // For a normal grounded project turn we surface "Searching your files…" while
    // the RAG round-trip (projects.context) is in flight — the core retrieval step
    // was previously invisible behind a generic, hint-less spinner.
    const initialHint = deepResearch
      ? (locale === "ar" ? "بحث معمّق جارٍ، قد يستغرق دقائق…" : "Deep research in progress. This can take a few minutes…")
      : webSearch
        ? (locale === "ar" ? "يبحث في الويب…" : "Searching the web…")
        : (corpusDeletedRef.current ? undefined : (locale === "ar" ? "يبحث في ملفاتك…" : "Searching your files…"));
    // Regenerate keeps the existing user turn (the transcript was already
    // truncated to it) and only pushes the loading row — the new answer is a
    // sibling under that user turn. Every other path pushes the user turn too.
    setMessages((cur) => [
      ...cur,
      ...(isRegen ? [] : [{ id: userMsgId, role: "user", content: text } as Msg]),
      { id: loadingId, role: "loading", hint: initialHint },
    ]);
    if (!overrideText) {
      setValue("");
      try { sessionStorage.removeItem(`aiworkspace:project-draft:${project.id}`); } catch { /* ignore */ }
    }
    setSending(true);

    try {
      // Lazily create the persisted chat row on first turn, tagged with THIS
      // project so it shows up in the project's own threads list and is kept out
      // of the general sidebar history.
      if (!activeChatId) {
        try {
          // The backend whitelist only honours 'deep' | 'cited' (it deliberately
          // dropped 'bedside'); send '' for anything else so the created row
          // isn't tagged with a mode the server silently discards.
          const created = await chatsApi.create(text, model, sanitizedMode, undefined, project.id);
          activeChatId = created.id;
          setChatId(created.id);
          // Claim ownership BEFORE replaceState so the URL-load effect doesn't
          // abort this very send when the router re-render lands first.
          genOwnChatRef.current = created.id;
          if (typeof window !== "undefined") {
            const url = new URL(window.location.href);
            url.searchParams.set("c", created.id);
            url.searchParams.delete("n");
            window.history.replaceState({}, "", url.toString());
            window.dispatchEvent(new CustomEvent("aiworkspace:chat-created", { detail: { id: created.id } }));
          }
        } catch {
          // The conversation will NOT be saved — say so instead of failing
          // silently (the turn still streams locally either way).
          toast.error(locale === "ar" ? "تعذّر حفظ المحادثة، هذه الجلسة لن تُحفظ في السجل." : "Couldn't save the chat. This session won't appear in History.");
        }
      }
      // Persist the user turn (best-effort). Regenerate has no new user turn (the
      // existing one stays); an edit forks the user turn under the supplied branch
      // parent (or as a new root) so the previous version is kept as a sibling. A
      // normal turn sends neither field → parent defaults to the active leaf
      // server-side (unchanged).
      if (activeChatId && !isRegen) {
        chatsApi.append(activeChatId, {
          role: "user",
          content: text,
          ...(opts?.rootBranch ? { root: true } : opts?.parentId ? { parentId: opts.parentId } : {}),
        }).catch(() => {});
      }

      // The conversation context the model + retrieval should use. Prefer the
      // history explicitly threaded by an edit/regenerate handler (which already
      // truncated the path) over the live `messages` closure, which a deferred
      // resend can capture PRE-truncation under React batching — grounding the
      // turn on stale, longer history.
      const priorContext = opts?.history ?? messages;

      // Retrieve the project's most relevant chunks for this question and pass
      // them to the backend's prompt builder (projectContext / projectName /
      // featureInstructions).
      // Build the retrieval query from a short rolling window of the conversation
      // rather than the latest message alone. Follow-up / anaphoric turns ("what
      // about the second option?", "explain the second clause", "and the
      // penalty?") carry almost no content words, so a query of `text` alone
      // matches the wrong chunks or nothing. The antecedent often lives in the
      // model's PRIOR ANSWER (e.g. the model listed the clauses), so the window
      // includes the last non-synthetic turns — assistant AND user — before
      // `text`, not just the previous user turn. The query MUST correspond to the
      // user turn being (re)answered: on regen/edit `text` is the actual
      // prior-turn content, so any window turn equal to `text` (regen's history
      // ends with that very turn) is skipped to keep the real antecedent. The
      // server caps q (~4000 chars, rune-safe).
      const windowTurns: string[] = [];
      for (let j = priorContext.length - 1; j >= 0 && windowTurns.length < 2; j--) {
        const m = priorContext[j];
        const c = "content" in m ? m.content : "";
        if (!c || c === text) continue;
        if (m.role === "user" || (m.role === "assistant" && !m.synthetic)) windowTurns.unshift(c);
      }
      const retrievalQuery = [...windowTurns, text].filter(Boolean).join("\n").slice(0, 4000);

      // Distinguish "no relevant chunks found" (a legitimate empty []) from
      // "retrieval errored" (network / 500 / timeout). On error we still stream,
      // but Projects is a RAG product — the answer is now UNGROUNDED, so warn the
      // user instead of silently presenting it as grounded.
      let retrievalFailed = false;
      const chunks = corpusDeletedRef.current
        ? []
        : await projectsApi.context(project.id, retrievalQuery).catch(() => { retrievalFailed = true; return []; });
      if (retrievalFailed) {
        toast.warning(locale === "ar"
          ? "تعذّر البحث في ملفاتك لهذه الرسالة؛ تمت الإجابة دون الاستناد إليها."
          : "Couldn't search your files for this message; answering without file context.");
      }

      // A deleted project must stop grounding on its (now-stale) corpus entirely —
      // not just the retrieved chunks but instructions/memory too — so a
      // continued chat becomes a plain conversation rather than one anchored to
      // a workspace that no longer exists.
      const corpusGone = corpusDeletedRef.current;
      const body = JSON.stringify({
        model,
        mode: sanitizedMode,
        locale,
        projectId: project.id, // backend re-validates ownership before trusting the project fields below
        featureInstructions: corpusGone ? "" : (project.instructions || ""),
        projectName: project.name,
        projectMemory: corpusGone ? [] : (memory || []),
        projectContext: chunks,
        messages: [
          ...priorContext
            .filter((m) => m.role === "user" || (m.role === "assistant" && !m.synthetic))
            .map((m) => ({ role: m.role, content: "content" in m ? m.content : "" })),
          // Regenerate omits the live user turn: the truncated transcript already
          // ends with the user turn being re-answered, so re-appending would
          // duplicate it in the model context.
          ...(isRegen ? [] : [{ role: "user", content: text }]),
        ],
        // Deep research implies web search (mirrors the home composer).
        enableWebSearch: webSearch || deepResearch,
        deepResearch,
      });

      // Stop pressed during chat-create / retrieval already aborted myController;
      // bail before firing the stream fetch so a cancelled turn never streams.
      if (myController.signal.aborted) throw new DOMException("aborted", "AbortError");
      const r = await fetch("/api/backend/api/chat/stream", {
        method: "POST",
        headers: { "content-type": "application/json", "accept": "text/event-stream" },
        credentials: "include",
        body,
        signal: myController.signal,
      });
      if (r.status === 401) {
        // notifyUnauthorized() already surfaces a localized "please sign in"
        // prompt; throw an AbortError so the generic catch below (which
        // suppresses AbortError) does NOT also fire a raw "HTTP 401" toast.
        notifyUnauthorized();
        throw new DOMException("unauthorized", "AbortError");
      }
      if (!r.ok || !r.body) throw new Error(await httpErrorMessage(r, s, locale));

      assistantId = `a-${newId()}`;
      // Keep the LOADER (with its contextual hint) until the first real
      // event arrives — inserting an empty assistant row up-front left a
      // dead-blank transcript for the whole web-search/think phase.
      let assistantInserted = false;
      const ensureAssistant = () => {
        if (assistantInserted) return;
        assistantInserted = true;
        setMessages((cur) =>
          cur.filter((m) => m.id !== loadingId).concat({ id: assistantId, role: "assistant", content: "", at: Date.now() })
        );
      };

      const reader = r.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      // Web-search / deep-research provenance (Thinking + search panels).
      let reasoningAcc = "";
      let sourcesAcc: WebSource[] | undefined;
      let searchesAcc: WebSearchStep[] | undefined;
      // An `error` frame is TERMINAL: some backends keep the SSE socket open
      // after emitting it, which would block reader.read() forever and leave the
      // turn stuck (spinner up, composer locked). This flag breaks both loops.
      let streamErrored = false;

      // Coalesce streamed token deltas into ONE render per animation frame
      // (~60fps) instead of a setMessages per token — the per-token path re-ran
      // the full markdown parse of the growing answer on EVERY token (O(n²), the
      // visible typing lag on long project answers). Mirrors the home + Feature
      // chats. inflightRef is still updated per-token (a cheap ref write, the
      // unload-beacon recovery snapshot), and the complete answer is flushed
      // synchronously after the loop, so the SETTLED bubble + persisted content
      // are identical to the per-token path — only render frequency drops.
      const applyStreaming = () => {
        flushId = null;
        const next = finalContent;
        setMessages((cur) =>
          cur.map((m) => m.id === assistantId && m.role === "assistant" ? { ...m, content: next, citations: cites } : m),
        );
      };
      const scheduleFlush = () => {
        if (flushId !== null) return;
        flushId = typeof requestAnimationFrame !== "undefined"
          ? requestAnimationFrame(applyStreaming)
          : (setTimeout(applyStreaming, 32) as unknown as number);
      };

      while (true) {
        const { done, value: chunk } = await reader.read();
        if (done) break;
        buffer += decoder.decode(chunk, { stream: true }).replace(/\r\n/g, "\n");

        let idx: number;
        while ((idx = buffer.indexOf("\n\n")) !== -1) {
          const frame = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);

          let event = "message";
          let data = "";
          for (const line of frame.split("\n")) {
            if (line.startsWith("event:")) {
              event = line.slice(line[6] === " " ? 7 : 6).trim();
            } else if (line.startsWith("data:")) {
              data += (data ? "\n" : "") + line.slice(line[5] === " " ? 6 : 5);
            }
          }
          if (!data) continue;

          let parsed: any = null;
          try { parsed = JSON.parse(data); } catch { /* ignore */ }

          if (event === "citations" && Array.isArray(parsed)) {
            ensureAssistant();
            cites = parsed as Citation[];
            setMessages((cur) =>
              cur.map((m) => m.id === assistantId && m.role === "assistant" ? { ...m, citations: cites } : m),
            );
          } else if (event === "reasoning" && typeof parsed?.text === "string") {
            // Incremental model thinking → collapsible "Thinking" block.
            ensureAssistant();
            reasoningAcc += parsed.text;
            const rsn = reasoningAcc;
            setMessages((cur) =>
              cur.map((m) => m.id === assistantId && m.role === "assistant" ? { ...m, reasoning: rsn } : m),
            );
          } else if (event === "sources" && Array.isArray(parsed)) {
            ensureAssistant();
            sourcesAcc = (parsed as Array<Record<string, unknown>>)
              .filter((x) => x && typeof x.url === "string" && x.url)
              .map((x) => ({ title: typeof x.title === "string" ? x.title : undefined, url: x.url as string }));
            const srcs = sourcesAcc;
            setMessages((cur) =>
              cur.map((m) => m.id === assistantId && m.role === "assistant" ? { ...m, sources: srcs } : m),
            );
          } else if (event === "search" && parsed && typeof parsed.query === "string") {
            // One web-search step per frame, in order → Claude-style activity panels.
            ensureAssistant();
            const rawResults = Array.isArray(parsed.results) ? parsed.results : [];
            const results: WebSource[] = (rawResults as Array<Record<string, unknown>>)
              .filter((x) => x && typeof x.url === "string" && x.url)
              .map((x) => ({ title: typeof x.title === "string" ? x.title : undefined, url: x.url as string }));
            searchesAcc = [...(searchesAcc ?? []), { query: parsed.query as string, results }];
            const srch = searchesAcc;
            setMessages((cur) =>
              cur.map((m) => m.id === assistantId && m.role === "assistant" ? { ...m, searches: srch } : m),
            );
          } else if (event === "status") {
            // Advisory progress frames (`phase`) — feed the loader hint while
            // it's still up (mirrors the home composer: only surface the
            // web-search hint when web/deep research is actually on, and never
            // downgrade an already-specific hint on keepalive frames).
            const phase = String(parsed?.phase || "");
            const webActive = webSearch || deepResearch;
            const hint = (webActive && /search|retriev|research|source/i.test(phase))
              ? (locale === "ar" ? "يبحث في الويب…" : "Searching the web…")
              : undefined;
            setMessages((cur) =>
              cur.map((m) => (m.id === loadingId && m.role === "loading" ? { ...m, hint: hint ?? m.hint } : m)),
            );
          } else if (event === "delta" && typeof parsed?.text === "string") {
            ensureAssistant();
            finalContent += parsed.text;
            // Keep the recovery snapshot exact per-token (cheap ref write); only
            // the render is coalesced to one frame (see the rAF machinery above).
            if (activeChatId) inflightRef.current = { chatId: activeChatId, content: finalContent, citations: cites };
            scheduleFlush();
          } else if (event === "content" && parsed?.content) {
            ensureAssistant();
            if (finalContent === "") {
              finalContent = parsed.content;
              if (activeChatId) inflightRef.current = { chatId: activeChatId, content: finalContent, citations: cites };
              setMessages((cur) =>
                cur.map((m) => m.id === assistantId && m.role === "assistant" ? { ...m, content: parsed.content, citations: cites } : m),
              );
            }
          } else if (event === "error" && parsed?.error) {
            // Cancel any queued token flush so it can't fire after and overwrite
            // this synthetic/failed error bubble with stale streamed content.
            cancelStreamFlush();
            ensureAssistant();
            toast.error(sseErrorMessage(parsed.error, s, locale));
            synthetic = true;
            finalContent = finalContent || (locale === "ar" ? "⚠ حدث خطأ" : "⚠ Something went wrong");
            const fc = finalContent;
            setMessages((cur) =>
              cur.map((m) => m.id === assistantId && m.role === "assistant" ? { ...m, content: fc, synthetic: true, failed: { prompt: text } } : m),
            );
            // Terminal: stop reading so a later `delta` can't overwrite the
            // synthetic/failed bubble and the loop can't hang on a held-open socket.
            streamErrored = true;
            break;
          }
        }
        if (streamErrored) { reader.cancel().catch(() => {}); break; }
      }

      // Stream ended: flush the complete accumulated answer synchronously (the
      // last coalesced rAF may not have fired before `done`) so the settled
      // bubble shows the full content — identical to the pre-coalescing path.
      // Skipped when there's nothing streamed (handled by the empty-response
      // fallback just below) or after a synthetic error turn.
      cancelStreamFlush();
      if (finalContent !== "" && !synthetic) {
        setMessages((cur) =>
          cur.map((m) => m.id === assistantId && m.role === "assistant" ? { ...m, content: finalContent, citations: cites } : m),
        );
      }

      if (finalContent === "") {
        ensureAssistant();
        // Stream ended with no content — could be an empty model completion, a
        // backend timeout, or a connection that closed with zero deltas (not
        // necessarily a model-config problem, which a brand-new empty project
        // would otherwise be wrongly blamed for). Show a neutral, retryable
        // message. This is a synthetic placeholder, so it must NOT be persisted.
        synthetic = true;
        finalContent = locale === "ar"
          ? "لم تُولَّد أي استجابة. يرجى المحاولة مجددًا."
          : "No response was generated. Please try again.";
        const fc = finalContent;
        setMessages((cur) =>
          cur.map((m) => (m.id === assistantId && m.role === "assistant" ? { ...m, content: fc, synthetic: true, failed: { prompt: text } } : m)),
        );
      }
      // Persist only genuine model output — synthetic fallbacks and stream
      // errors must not pollute the saved transcript (they would reload as
      // fake assistant history on the next visit). For those non-persisted
      // cases drop the beacon snapshot now so pagehide can't save a placeholder.
      if (!(activeChatId && finalContent !== "" && !synthetic)) inflightRef.current = null;
      if (activeChatId && finalContent !== "" && !synthetic) {
        // Keep inflightRef populated with the FINAL answer until the append
        // promise settles: if an unload races the append (component unmount /
        // navigation aborts the fetch), the pagehide beacon can still persist the
        // completed turn. Nulling it before the append (as before) left a window
        // where neither the beacon nor the cancelled append guaranteed it.
        inflightRef.current = { chatId: activeChatId, content: finalContent, citations: cites };
        // Persist provenance under `meta` so a reload restores the Thinking
        // block + search panels (same channel the home chat uses).
        const hasMeta = !!(reasoningAcc || (sourcesAcc && sourcesAcc.length) || (searchesAcc && searchesAcc.length));
        const cid = activeChatId;
        chatsApi.append(activeChatId, {
          role: "assistant",
          content: finalContent,
          citations: cites ?? [],
          ...(hasMeta ? { meta: { reasoning: reasoningAcc || undefined, sources: sourcesAcc, searches: searchesAcc } } : {}),
          // Regenerate forks the new answer as a sibling under the original user
          // turn; an edit's assistant parents to the active leaf (the new user
          // turn) by default, so only regen needs an explicit parent here.
          ...(isRegen ? { parentId: opts!.regen!.userParentId } : null),
        })
          .then(() => {
            // Append confirmed → the answer is durably saved; clear the beacon
            // snapshot so pagehide doesn't double-persist it. (The finally guard
            // also clears it, but only for the owning send.)
            if (inflightRef.current?.chatId === cid && inflightRef.current?.content === finalContent) inflightRef.current = null;
            // After the turn persisted, refresh the authoritative tree so the
            // < N/M > switcher stays correct. `force` makes us (re)build the tree
            // even when it has none yet (the first branch turn).
            if (typeof window !== "undefined") {
              window.dispatchEvent(new CustomEvent("aiworkspace:reload-tree", { detail: { chatId: cid, force: isBranchTurn } }));
            }
          })
          .catch(() => {
            // Append failed: the assistant bubble keeps its optimistic id, so its
            // version switcher would silently vanish. Fall back to a tree reload
            // so the materialized path (stable server ids + branchNav) is
            // restored once the server settles, rather than left on the
            // optimistic id. Only meaningful on an already-branched chat (or a
            // branch turn that forced one).
            if (typeof window !== "undefined" && (treeRef.current || isBranchTurn)) {
              window.dispatchEvent(new CustomEvent("aiworkspace:reload-tree", { detail: { chatId: cid, force: isBranchTurn } }));
            }
          });
      }
    } catch (e: unknown) {
      // Cancel any queued token flush so it can't fire after the handlers below
      // settle the bubble into an aborted / partial-preserved / failed state.
      cancelStreamFlush();
      const err = e as { name?: string; message?: string };
      if (err?.name === "AbortError") {
        // User-stopped / superseded: drop the loader quietly.
        setMessages((cur) => cur.filter((m) => m.id !== loadingId));
      } else {
        const friendly = /^HTTP \d|failed to fetch|networkerror|load failed/i.test(err?.message || "")
          ? (locale === "ar" ? "تعذّر الإرسال، تحقق من الاتصال وحاول مجددًا." : "Couldn't send. Check your connection and try again.")
          : (err?.message || String(e));
        // A mid-stream network drop that already streamed visible paragraphs must
        // NOT throw them away: if there is non-trivial partial content, keep it in
        // the assistant bubble (with a small inline "connection lost" marker) and
        // persist it — same preservation a user-initiated Stop gets — rather than
        // replacing it with a bare failure bubble. Only a turn with no partial
        // output falls back to the synthetic failure bubble + ↻ Retry.
        const partial = (finalContent || "").trim();
        if (partial && !synthetic && assistantId) {
          const marker = locale === "ar" ? "\n\n⚠ انقطع الاتصال قبل اكتمال الرد." : "\n\n⚠ The connection was lost before this response finished.";
          const kept = finalContent + marker;
          setMessages((cur) =>
            cur.map((m) => (m.id === assistantId && m.role === "assistant" ? { ...m, content: kept } : m)),
          );
          if (activeChatId) {
            chatsApi.append(activeChatId, { role: "assistant", content: kept, citations: cites ?? [] }).catch(() => {});
          }
          inflightRef.current = null;
        } else {
          // No partial output: a failed turn must not be a dead end — replace the
          // loader with a failed bubble that renders a one-click ↻ Retry. We do
          // NOT also restore the draft into the composer: two recovery
          // affordances (box + bubble Retry) let the user submit the same prompt
          // twice, producing near-duplicate turns. The bubble Retry is canonical.
          setMessages((cur) =>
            cur.map((m) => (m.id === loadingId
              ? { id: m.id, role: "assistant", content: locale === "ar" ? "⚠ تعذّر إكمال هذا الرد." : "⚠ Couldn't complete this response.", synthetic: true, failed: { prompt: text } }
              : m)) as Msg[],
          );
          inflightRef.current = null;
        }
        toast.error(friendly);
      }
    } finally {
      // Ownership-aware teardown: only the send that still OWNS the shared slot
      // may flip the in-flight flags / clear the controller. An older,
      // superseded send reaching its finally must not unlock the composer or
      // null out the newer send's controller (which would make Stop / a project
      // switch unable to cancel the live stream).
      // NOTE: inflightRef is intentionally NOT cleared here — a successful turn
      // keeps it populated until the assistant append resolves (finding: pagehide
      // beacon coverage), and the success/synthetic/error paths above clear it
      // themselves once persistence is settled.
      if (streamAbortRef.current === myController) {
        streamAbortRef.current = null;
        setSending(false);
        sendingRef.current = false;
      }
    }
  }

  // Keep the latest send closure in a ref so the edit/regenerate handlers can
  // re-send AFTER truncating the transcript — the deferred rAF reads the
  // post-truncation closure (so the model gets the right prior context). `opts`
  // carries the branch instructions.
  const sendRef = useRef<(t?: string, opts?: SendOpts) => void>(() => {});
  sendRef.current = send;
  // rAF helper: defer the (re)send a frame so the truncation setMessages commits
  // before send() reads `messages` for the new request context.
  function deferSend(text: string, opts?: SendOpts) {
    if (typeof requestAnimationFrame !== "undefined") requestAnimationFrame(() => sendRef.current(text, opts));
    else sendRef.current(text, opts);
  }

  // Resolve the SERVER parent of the turn at `idx` (the parent the backend should
  // fork the edited sibling under). idx 0 → a new root. Prefers the tree, then a
  // server-id predecessor, then a one-off fetch for a fresh client-id chat.
  async function resolveServerParent(idx: number): Promise<{ root: boolean; parentId: string | null }> {
    if (idx <= 0) return { root: true, parentId: null };
    const edited = messages[idx];
    if (tree && edited && tree.nodes.has(edited.id)) {
      const p = tree.nodes.get(edited.id)!.parentId;
      return p ? { root: false, parentId: p } : { root: true, parentId: null };
    }
    const prev = messages[idx - 1];
    if (prev && isServerId(prev.id)) return { root: false, parentId: prev.id };
    try {
      // Full-history paging (allMessages) so the edited turn's true parent is
      // resolved from the COMPLETE path — indexing into a 500-row window that's
      // missing its head would mis-parent the branch on a long project thread.
      const [rows, chat] = await Promise.all([chatsApi.allMessages(chatId), chatsApi.get(chatId)]);
      const tr = buildTree(rows);
      const leaf = chat.activeLeafId && tr.nodes.has(chat.activeLeafId) ? chat.activeLeafId : (rows.length ? rows[rows.length - 1].id : null);
      const path = materializePath(tr, leaf);
      const p = path[idx - 1];
      return p ? { root: false, parentId: p.id } : { root: true, parentId: null };
    } catch {
      // Unresolvable → no explicit parent; the backend safely falls back to the
      // active leaf (a linear continuation rather than a stray detached root).
      return { root: false, parentId: null };
    }
  }

  // Resolve the SERVER id of the user turn at `u` (the parent for a regenerated
  // assistant sibling). Same precedence as resolveServerParent.
  async function resolveUserServerId(u: number): Promise<string | null> {
    const um = messages[u];
    if (um && isServerId(um.id)) return um.id;
    if (tree && um && tree.nodes.has(um.id)) return um.id;
    try {
      // Full-history paging (allMessages) so the regenerated answer parents to
      // the correct user turn even on a >500-row project thread whose newest page
      // omits the conversation head.
      const [rows, chat] = await Promise.all([chatsApi.allMessages(chatId), chatsApi.get(chatId)]);
      const tr = buildTree(rows);
      const leaf = chat.activeLeafId && tr.nodes.has(chat.activeLeafId) ? chat.activeLeafId : (rows.length ? rows[rows.length - 1].id : null);
      const path = materializePath(tr, leaf);
      const p = path[u];
      return p ? p.id : null;
    } catch {
      return null;
    }
  }

  // Edit a USER turn. Instead of discarding the old version, fork a SIBLING under
  // the same parent so the previous turn stays reachable via the < N/M > switcher
  // (Claude-style). The transcript truncates to the edited turn for the live view;
  // send() re-pushes the edited user message (with its branch parent) + streams a
  // fresh answer, then reloads the tree so the switcher appears. Anonymous /
  // unsaved chats (no chatId) keep the old truncate-and-resend.
  async function editUserMessage(id: string, text: string) {
    const t = text.trim();
    if (!t) return;
    // Don't truncate the transcript for a branch action while a stream is in
    // flight: send()'s re-entrancy guard would swallow the deferred resend,
    // leaving the conversation truncated with an orphaned loader and no answer.
    if (sendingRef.current) { toast.error(locale === "ar" ? "انتظر حتى يكتمل الرد الحالي." : "Wait for the current response to finish."); return; }
    const idx = messages.findIndex((m) => m.id === id);
    if (idx === -1) return;
    // Capture the truncated path NOW and thread it to send() so the resend's
    // model context can't depend on whether React committed the truncation
    // before the deferred send reads `messages`.
    const history = messages.slice(0, idx);
    if (!chatId) {
      setMessages((cur) => cur.slice(0, idx));
      deferSend(t, { history });
      return;
    }
    const parent = await resolveServerParent(idx);
    setMessages((cur) => cur.slice(0, idx));
    deferSend(t, parent.root ? { rootBranch: true, history } : { parentId: parent.parentId ?? undefined, history });
  }

  // Regenerate an ASSISTANT turn: fork a NEW assistant sibling under the same user
  // turn (the old answer stays as a version). Keep the user turn visible, drop the
  // old answer, and hand off in regen mode so send() appends only the new
  // assistant. Anonymous / unresolvable chats fall back to the old re-send.
  async function regenerateMessage(assistantId: string) {
    // Same in-flight guard as editUserMessage: a competing branch action mid-
    // stream would truncate the transcript only for send() to swallow the resend.
    if (sendingRef.current) { toast.error(locale === "ar" ? "انتظر حتى يكتمل الرد الحالي." : "Wait for the current response to finish."); return; }
    const idx = messages.findIndex((m) => m.id === assistantId);
    if (idx === -1) return;
    let u = idx - 1;
    while (u >= 0 && messages[u].role !== "user") u--;
    if (u < 0) return;
    const um = messages[u];
    const prompt = um.role === "user" ? um.content : "";
    if (!prompt) return;
    // For the fallback (no-chatId / unresolvable) re-send the context is the path
    // up to (not including) the user turn — send() re-appends the prompt itself.
    // For a regen the context INCLUDES the user turn being re-answered (regen
    // omits re-appending it). Capture both now so the deferred send doesn't read
    // a possibly-uncommitted `messages` snapshot.
    const fallbackHistory = messages.slice(0, u);
    const regenHistory = messages.slice(0, u + 1);
    if (!chatId) {
      setMessages((cur) => cur.slice(0, u));
      deferSend(prompt, { history: fallbackHistory });
      return;
    }
    const userServerId = await resolveUserServerId(u);
    if (!userServerId) {
      setMessages((cur) => cur.slice(0, u));
      deferSend(prompt, { history: fallbackHistory });
      return;
    }
    setMessages((cur) => cur.slice(0, u + 1)); // keep the user turn, drop the old answer
    deferSend(prompt, { regen: { userParentId: userServerId }, history: regenHistory });
  }

  const composerInner = (
    <div className="composer">
      <textarea
        ref={taRef}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={s.projectChatPlaceholder}
        aria-label={s.projectChatPlaceholder}
        // dir="auto" so Arabic input aligns RTL (and English LTR) per first
        // strong character, matching the RTL-safe edit textarea above.
        dir="auto"
        maxLength={32000}
        rows={1}
        onPaste={(e) => {
          // Pasting a file/screenshot uploads it to this project's Files &
          // folders instead of being silently swallowed.
          const files = e.clipboardData?.files;
          if (files && files.length > 0) {
            e.preventDefault();
            onPickFiles(files);
          }
        }}
        onKeyDown={(e) => {
          // Guard against IME composition: `isComposing` is the standard signal,
          // but some engines fire the Enter that commits a composition with
          // keyCode 229 while isComposing has already flipped to false — that
          // Enter must select the candidate, not submit. Check both.
          const ne = e.nativeEvent as any;
          if (e.key === "Enter" && !e.shiftKey && !ne.isComposing && ne.keyCode !== 229) {
            e.preventDefault();
            if (!sending) send();
          }
        }}
      />
      <div className="composer-bar">
        <input
          ref={fileInputRef}
          type="file"
          multiple
          // Mirror the backend allowlist so the composer's "Add file" can't pick
          // an unsupported file the project-files upload would reject (shared
          // constant keeps it in sync with the paste/drop guard).
          accept={ACCEPTED_UPLOAD_ACCEPT}
          style={{ display: "none" }}
          onChange={(e) => { onPickFiles(e.target.files); e.target.value = ""; }}
        />
        <button
          type="button"
          className="add-btn"
          data-open={addOpen}
          aria-label={s.addLabel}
          title={s.addLabel}
          onClick={(e) => { e.preventDefault(); setAddOpen((v) => !v); setModelOpen(false); }}
          aria-haspopup="menu"
          aria-expanded={addOpen}
        >
          {I.plus}
        </button>
        {addOpen && (
          <div className="popover composer-add-pop" role="menu" aria-label={s.addLabel}>
            {/* Order: Add file → (sep) → research tools. No section labels;
              * web-search / deep-research are bare toggles. */}
            <button
              type="button"
              className="popover-row"
              role="menuitem"
              onClick={() => { setAddOpen(false); fileInputRef.current?.click(); }}
              disabled={uploading}
              style={{ width: "100%", textAlign: "start", border: 0, cursor: uploading ? "progress" : "pointer" }}
            >
              {I.folder}
              <span className="col">
                <span className="ttl">{uploading ? s.saving : s.addFile}</span>
              </span>
            </button>

            <div className="popover-sep" role="separator" />

            <button
              type="button"
              className="popover-row"
              role="menuitemcheckbox"
              data-active={deepResearch || undefined}
              aria-checked={deepResearch}
              onClick={() => { setDeepResearch((v) => !v); setAddOpen(false); }}
              style={{ width: "100%", textAlign: "start", border: 0, cursor: "pointer" }}
            >
              {I.research}
              <span className="col">
                <span className="ttl">{s.deepResearch}</span>
              </span>
              <span className="check-end" aria-hidden="true" style={{ opacity: deepResearch ? 1 : 0 }}>{I.check}</span>
            </button>
            <button
              type="button"
              className="popover-row"
              role="menuitemcheckbox"
              data-active={webSearch || undefined}
              aria-checked={webSearch}
              onClick={() => { setWebSearch((v) => !v); setAddOpen(false); }}
              style={{ width: "100%", textAlign: "start", border: 0, cursor: "pointer" }}
            >
              {I.globe}
              <span className="col">
                <span className="ttl">{s.webSearch}</span>
              </span>
              <span className="check-end" aria-hidden="true" style={{ opacity: webSearch ? 1 : 0 }}>{I.check}</span>
            </button>
          </div>
        )}
        {uploading && (
          <span
            className="model-pill"
            role="status"
            style={{ background: "var(--indigo-soft)", color: "var(--indigo)", border: "1px solid var(--indigo-line)", display: "inline-flex", alignItems: "center", gap: 6 }}
          >
            <span className="ps-spinner" style={{ width: 12, height: 12, borderWidth: 2 }} aria-hidden="true" />
            <span>{locale === "ar" ? "جارٍ رفع الملفات…" : "Uploading files…"}</span>
          </span>
        )}
        {webSearch && (
          <button
            type="button"
            className="model-pill ws-chip ws-chip-on ws-chip-icon"
            aria-pressed={true}
            aria-label={locale === "ar" ? "بحث الويب مُفعّل، انقر للإيقاف" : "Web search on. Click to turn off."}
            onClick={() => setWebSearch(false)}
            title={locale === "ar" ? "بحث الويب مُفعّل، انقر للإيقاف" : "Web search on. Click to turn off."}
            style={{ background: "var(--cyan-soft)", color: "var(--cyan)", border: "1px solid var(--cyan-line)", display: "inline-flex", alignItems: "center" }}
          >
            {I.globe}
          </button>
        )}
        {deepResearch && (
          <button
            type="button"
            className="model-pill ws-chip ws-chip-on ws-chip-icon"
            aria-pressed={true}
            aria-label={locale === "ar" ? "بحث معمّق مُفعّل، انقر للإيقاف" : "Deep research on. Click to turn off."}
            onClick={() => setDeepResearch(false)}
            title={locale === "ar" ? "بحث معمّق مُفعّل، انقر للإيقاف" : "Deep research on. Click to turn off."}
            style={{ background: "var(--indigo-soft)", color: "var(--indigo)", border: "1px solid var(--indigo-line)", display: "inline-flex", alignItems: "center" }}
          >
            {I.research}
          </button>
        )}
        <span className="spacer" />
        <div className="composer-actions">
        {/* Model picker — projects are text-only, so the 8 chat LLMs. */}
        <div className="feat-model-wrap">
          <button
            type="button"
            className="model-pill"
            data-open={modelOpen}
            // Locked mid-stream: the in-flight request already captured the
            // model id; switching now would relabel the streaming turn AND
            // silently re-pin the project default.
            disabled={sending}
            aria-haspopup="menu"
            aria-expanded={modelOpen}
            aria-label={s.modelHeader}
            onClick={() => { setModelOpen((v) => !v); setAddOpen(false); }}
          >
            <span className="brand-mark">{brandMark(currentModel.brand)}</span>
            <span>{currentModel.short}</span>
            {I.chev}
          </button>
          {modelOpen && (
            <div
              className="model-pop feat-model-pop"
              role="menu"
              aria-label={s.modelHeader}
              // Arrow-key roving focus between model rows (Up/Down + Home/End),
              // so the picker is keyboard-navigable like a real menu.
              onKeyDown={(e) => {
                if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
                e.preventDefault();
                const rows = Array.from(
                  e.currentTarget.querySelectorAll<HTMLButtonElement>(".model-row"),
                );
                if (!rows.length) return;
                const cur = rows.indexOf(document.activeElement as HTMLButtonElement);
                let next = cur;
                if (e.key === "ArrowDown") next = cur < 0 ? 0 : (cur + 1) % rows.length;
                else if (e.key === "ArrowUp") next = cur <= 0 ? rows.length - 1 : cur - 1;
                else if (e.key === "Home") next = 0;
                else if (e.key === "End") next = rows.length - 1;
                rows[next]?.focus();
              }}
            >
              <div className="pop-header">{s.modelHeader}</div>
              {TEXT_MODELS.map((m) => {
                const lk = lockOf(m.id);
                return (
                <button
                  key={m.id}
                  type="button"
                  className="model-row"
                  role="menuitemradio"
                  aria-checked={model === m.id}
                  data-active={model === m.id}
                  // Locked rows stay focusable (the upgrade path must be
                  // reachable) but announce their locked state to screen readers,
                  // since activating them navigates to billing instead of
                  // selecting the model — the lock-vs-check icon is the only
                  // other (purely visual) cue.
                  aria-label={lk.locked
                    ? `${m.name} — ${locale === "ar" ? "يتطلب ترقية" : "requires upgrade"}`
                    : undefined}
                  onClick={() => {
                    // Client-side router navigation (not window.location.href) so
                    // the billing detour doesn't hard-reload and drop the open
                    // chat / in-progress transcript, matching the rest of the UI.
                    if (lk.locked) { router.push(lk.href); return; }
                    if (m.id === model) { setModelOpen(false); return; }
                    const previousModel = model;
                    setModel(m.id);
                    setModelOpen(false);
                    // Persist the choice as this project's pinned default AND lift it
                    // to the parent so project.defaultModel doesn't go stale (the
                    // rail / header read the parent's copy). On a persist failure,
                    // roll the optimistic pin back to server truth + toast, so the
                    // displayed default can't diverge from what was saved.
                    onProjectChange?.({ defaultModel: m.id });
                    projectsApi.update(project.id, { defaultModel: m.id }).catch(() => {
                      setModel(previousModel);
                      onProjectChange?.({ defaultModel: previousModel });
                      toast.error(locale === "ar" ? "تعذّر حفظ النموذج الافتراضي." : "Couldn't save the default model.");
                    });
                  }}
                  title={lk.locked ? lk.title : undefined}
                  style={lk.locked ? { opacity: 0.55 } : undefined}
                >
                  <span className="brand-mark">{brandMark(m.brand)}</span>
                  <span className="col">
                    <span className="nm">{m.name}</span>
                  </span>
                  <span className="check">
                    {lk.locked
                      ? <><span className="sr-only-inline" style={{ position: "absolute", width: 1, height: 1, padding: 0, margin: -1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap", border: 0 }}>{locale === "ar" ? "مُقفل" : "Locked"}</span>{I.lock}</>
                      : I.check}
                  </span>
                </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Only render the mic when the browser actually supports the Web Speech
            API — otherwise it looked like a working control but was a dead end
            that only toasted "unsupported" on click (e.g. Firefox). */}
        {voice.supported && (
          <button className="cmpr-icon" type="button" data-on={voice.listening} onClick={voice.toggle} aria-label={voice.listening ? s.voiceListening : s.voiceStart} title={voice.listening ? s.voiceListening : s.voiceStart}>{I.mic}</button>
        )}
        <button
          type="button"
          className="cmpr-icon cmpr-send"
          // Disabled when the composer is empty (and not sending) so an empty
          // box doesn't render an active-looking button that silently no-ops.
          // Stays enabled while sending so it can act as Stop.
          disabled={!sending && value.trim().length === 0}
          // Keep keyboard focus in the textarea after a click-send so the
          // user can keep typing (focus used to drop to <body>).
          onClick={() => { if (sending) { stop(); } else { send(); taRef.current?.focus(); } }}
          aria-label={sending ? s.stop : s.send}
          title={sending ? s.stop : s.send}
          data-state={sending ? "sending" : (value.trim().length === 0 ? "disabled" : "ready")}
        >
          {sending ? I.stop : I.send}
        </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="feat-chat" data-chat={isChatting}>
      {/* Stable, always-present page heading so the project keeps a single <h1>
          for a11y even after a chat opens (the visible empty-state title is an
          <h2>, and it disappears once chatting). Visually hidden via inline
          styles so we don't depend on a shared sr-only class. */}
      <h1
        style={{
          position: "absolute", width: 1, height: 1, padding: 0, margin: -1,
          overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap", border: 0,
        }}
      >
        {project.name}
      </h1>
      {corpusDeleted && (
        <div
          role="status"
          className="project-corpus-notice"
          dir="auto"
          style={{
            margin: "8px auto", maxWidth: 620, padding: "8px 12px", borderRadius: 10,
            background: "var(--warn-soft)", color: "var(--warn)",
            border: "1px solid var(--warn-line)", fontSize: 13, lineHeight: 1.5,
            textAlign: "center",
          }}
        >
          {locale === "ar"
            ? "حُذف هذا المشروع في مكان آخر، لذا لم تَعُد الإجابات مُستندة إلى ملفاته وتعليماته."
            : "This project was deleted elsewhere, so answers are no longer grounded in its files and instructions."}
        </div>
      )}
      {historyLoadError && !isChatting && (
        <div
          role="status"
          dir="auto"
          style={{
            margin: "8px auto", maxWidth: 620, padding: "8px 12px", borderRadius: 10,
            background: "var(--error-soft)", color: "var(--error)",
            border: "1px solid var(--error-line)", fontSize: 13, lineHeight: 1.5,
            textAlign: "center", display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
          }}
        >
          <span>{locale === "ar" ? "تعذّر تحميل هذه المحادثة." : "Couldn't load this conversation."}</span>
          <button
            type="button"
            onClick={() => { setHistoryLoadError(false); setHistoryRetryTick((t) => t + 1); }}
            style={{ background: "none", border: 0, color: "inherit", cursor: "pointer", padding: 0, font: "inherit", textDecoration: "underline" }}
          >
            {locale === "ar" ? "إعادة المحاولة" : "Retry"}
          </button>
        </div>
      )}
      {isChatting ? (
        <>
          <div className="feat-chat-scroll">
            <Transcript messages={messages} endRef={transcriptEndRef} sending={sending} onRetry={(p) => send(p)} onEdit={editUserMessage} onRegenerate={regenerateMessage} branchNav={branchNav} onSwitchBranch={switchBranch} />
            {/* Floating "scroll to latest" — sticky just above the composer. */}
            <button
              type="button"
              className="scroll-pill"
              data-show={showScrollPill}
              aria-hidden={!showScrollPill}
              tabIndex={showScrollPill ? 0 : -1}
              onClick={scrollToLatest}
              aria-label={locale === "ar" ? "التمرير إلى الأسفل" : "Scroll to latest"}
              title={locale === "ar" ? "التمرير إلى الأسفل" : "Scroll to latest"}
            >
              <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor"
                   strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 5v14" />
                <path d="m19 12-7 7-7-7" />
              </svg>
            </button>
          </div>
          <div className="feat-composer" ref={composerRef}>{composerInner}</div>
        </>
      ) : (
        <div className="feat-chat-scroll">
          {/* Project home: hero, a centered composer, then this project's threads. */}
          <div className="project-home">
            <div className="feat-chat-empty">
              <ProjectTile icon={project.icon} className="sp-tile-lg" />
              <h2 dir="auto">{project.name}</h2>
              {/* A purpose-built first-run state: a real description if the user
                  set one, otherwise a one-line explainer of how a project works so
                  a brand-new project isn't just an icon + a blank box. */}
              {project.description
                ? <p dir="auto">{project.description}</p>
                : <p dir="auto">{locale === "ar"
                    ? "أضِف التعليمات والملفات، ثم اسأل أي شيء. تبقى الإجابات مُستندة إلى هذا المشروع."
                    : "Add instructions and files, then ask anything. Answers stay grounded in this project."}</p>}
            </div>
            <div className="project-home-composer" ref={composerRef}>{composerInner}</div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Threads list (this project's recorded chats, shown under the composer) ────
// Exported: rendered by the project page inside the sub-sidebar (below the
// workspace panels), feature-sidebar style.
export function ProjectThreads({ projectId, onOpen }: { projectId: string; onOpen: (id: string) => void }) {
  const { s, locale } = useUI();
  const router = useRouter();
  // Highlight the OPEN thread (?c=) so the list shows where you are.
  const params = useSearchParams();
  const activeId = params?.get("c") || "";
  const [items, setItems] = useState<Chat[]>([]);
  // Distinguish "no threads yet" from "history fetch failed": returning null on
  // both made a transient failure look like an empty project (the whole section
  // silently vanished). On error we render a small Retry row instead.
  const [loadError, setLoadError] = useState(false);
  // Per-row ⋮ menu + rename / delete-confirm dialogs (mirrors the feature
  // sub-sidebar's chat-row affordances).
  const [menuOpenId, setMenuOpenId] = useState<string>("");
  const [renaming, setRenaming] = useState<Chat | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [savingRename, setSavingRename] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState<Chat | null>(null);
  const [deleting, setDeleting] = useState(false);
  // Collapsible "History ›" header — same localStorage key as the main/feature
  // sidebars so the preference stays consistent across the app.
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
  const [retryTick, setRetryTick] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const load = () =>
      chatsApi.list(undefined, projectId)
        .then((rows) => { if (!cancelled) { setItems(rows); setLoadError(false); } })
        .catch(() => { if (!cancelled) { setItems([]); setLoadError(true); } });
    load();
    const onCreated = () => load();
    if (typeof window !== "undefined") window.addEventListener("aiworkspace:chat-created", onCreated);
    return () => {
      cancelled = true;
      if (typeof window !== "undefined") window.removeEventListener("aiworkspace:chat-created", onCreated);
    };
    // reloadKey bump → user-triggered Retry re-runs the fetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, retryTick]);

  // Close any open row menu on outside click / Escape.
  useEffect(() => {
    if (!menuOpenId) return;
    function onDoc(e: MouseEvent) {
      const t = e.target as HTMLElement;
      // Close unless the click is inside the open menu itself or its trigger —
      // clicking ANOTHER row used to leave a stale menu floating open.
      if (!t.closest?.(".project-thread-menu") && !t.closest?.(".project-thread-menu-btn")) setMenuOpenId("");
    }
    function onKey(e: KeyboardEvent) { if (e.key === "Escape") setMenuOpenId(""); }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpenId]);

  async function submitRename() {
    if (!renaming) return;
    const title = renameDraft.trim();
    if (!title || title === renaming.title) { setRenaming(null); return; }
    setSavingRename(true);
    try {
      const updated = await chatsApi.rename(renaming.id, title);
      setItems((cur) => cur.map((c) => (c.id === updated.id ? { ...c, title: updated.title } : c)));
      setRenaming(null);
    } catch (e) {
      toast.error((e as { error?: string })?.error || s.rename);
    } finally {
      setSavingRename(false);
    }
  }
  async function confirmDelete() {
    const c = confirmingDelete;
    if (!c) return;
    setDeleting(true);
    try {
      await chatsApi.remove(c.id);
      setItems((cur) => cur.filter((x) => x.id !== c.id));
      // Deleting the thread that's OPEN must not strand the user inside its
      // dead transcript with a stale ?c= — go back to the project home.
      if (c.id === activeId) {
        router.replace(`/projects/${encodeURIComponent(projectId)}`);
      }
    } catch (e) {
      toast.error((e as { error?: string })?.error || s.delete);
    } finally {
      setDeleting(false);
      setConfirmingDelete(null);
    }
  }

  // Always render the History section header in the project sidebar so it's a
  // persistent, discoverable area (parity with the main sidebar) — even before
  // the project has any chats. Inside, depending on state: a Retry row on a
  // fetch failure, a muted "no chats yet" hint when the project is empty, or the
  // thread list. Previously this whole section returned null when empty, so a
  // brand-new project showed no History at all.
  return (
    <div className="project-threads">
      <button
        type="button"
        className="project-threads-label sb-sec-toggle"
        onClick={toggleHistory}
        aria-expanded={historyExpanded}
      >
        <span>{s.recent}</span>
        <span className="sb-sec-chev" aria-hidden="true">{I.chevR}</span>
      </button>
      {historyExpanded && (loadError && items.length === 0 ? (
        <div className="project-threads-error" role="status" style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 10px", fontSize: 13, color: "var(--muted)" }}>
          <span dir="auto">{locale === "ar" ? "تعذّر تحميل السجل." : "Couldn't load history."}</span>
          <button type="button" className="link-btn" onClick={() => setRetryTick((t) => t + 1)} style={{ background: "none", border: 0, color: "var(--indigo)", cursor: "pointer", padding: 0, font: "inherit" }}>
            {locale === "ar" ? "إعادة المحاولة" : "Retry"}
          </button>
        </div>
      ) : items.length === 0 ? (
        <p className="project-threads-empty" dir="auto" style={{ margin: 0, padding: "6px 10px", fontSize: 13, color: "var(--muted)", lineHeight: 1.5 }}>
          {locale === "ar" ? "لا توجد محادثات بعد في هذا المشروع." : "No chats here yet."}
        </p>
      ) : (
      <ul className="project-threads-list">
        {items.slice(0, 50).map((c) => (
          <li key={c.id} className="project-thread-li">
            <button type="button" className="project-thread-row" data-active={c.id === activeId || undefined} onClick={() => onOpen(c.id)} title={c.title || s.untitledChat}>
              <span className="project-thread-icon" aria-hidden="true">{I.chatBubble}</span>
              <span className="project-thread-title">{c.title || s.untitledChat}</span>
            </button>
            <button
              type="button"
              className="project-thread-menu-btn"
              aria-label={s.more}
              aria-haspopup="menu"
              aria-expanded={menuOpenId === c.id}
              onClick={(e) => { e.stopPropagation(); setMenuOpenId((v) => (v === c.id ? "" : c.id)); }}
            >
              {I.dotsV}
            </button>
            {menuOpenId === c.id && (
              <div className="sp-menu project-thread-menu" role="menu">
                <button
                  type="button"
                  className="sp-menu-item"
                  onClick={() => { setMenuOpenId(""); setRenaming(c); setRenameDraft(c.title || ""); }}
                >
                  {I.edit}<span>{s.rename}</span>
                </button>
                <button
                  type="button"
                  className="sp-menu-item is-danger"
                  onClick={() => { setMenuOpenId(""); setConfirmingDelete(c); }}
                >
                  {I.trash}<span>{s.delete}</span>
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      ))}

      <Modal open={renaming !== null} onClose={() => { if (!savingRename) setRenaming(null); }} title={s.rename} width={420}>
        <input
          type="text"
          className="feat-modal-input"
          value={renameDraft}
          onChange={(e) => setRenameDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submitRename(); } }}
          autoFocus
        />
        <div className="feat-modal-foot">
          <button type="button" className="feat-btn-secondary" onClick={() => setRenaming(null)} disabled={savingRename}>{s.cancel}</button>
          <button type="button" className="feat-btn-primary" onClick={submitRename} disabled={savingRename || !renameDraft.trim()}>
            {savingRename ? s.saving : s.save}
          </button>
        </div>
      </Modal>

      <Modal
        open={confirmingDelete !== null}
        onClose={() => { if (!deleting) setConfirmingDelete(null); }}
        title={locale === "ar" ? "حذف المحادثة" : "Delete chat"}
        width={420}
      >
        <p style={{ margin: 0, color: "var(--muted)", fontSize: 14, lineHeight: 1.5 }}>
          {locale === "ar"
            ? `سيتم حذف "${confirmingDelete?.title || s.untitledChat}" نهائيًا. لا يمكن التراجع عن هذا الإجراء.`
            : `"${confirmingDelete?.title || s.untitledChat}" will be permanently deleted. This can't be undone.`}
        </p>
        <div className="feat-modal-foot">
          <button type="button" className="feat-btn-secondary" onClick={() => setConfirmingDelete(null)} disabled={deleting}>{s.cancel}</button>
          <button type="button" className="feat-btn-primary is-danger" onClick={confirmDelete} disabled={deleting}>
            {deleting ? (locale === "ar" ? "جارٍ الحذف…" : "Deleting…") : s.delete}
          </button>
        </div>
      </Modal>
    </div>
  );
}

// Per-turn version switcher (‹ N/M ›) shown when a turn has sibling branches
// (created by editing or regenerating). The arrows re-point the chat's active
// leaf to the deepest leaf of the previous/next sibling. Disabled at the ends.
// Forced LTR so the "N/M" reads consistently on Arabic pages. (Mirrors the home
// chat's BranchNav; reuses its global .branch-nav* CSS.)
const BranchNav = React.memo(function BranchNav({ info, onSwitch, ar, align }: { info: BranchNavInfo; onSwitch?: (leafId: string) => void; ar: boolean; align: "user" | "assistant" }) {
  return (
    <div className={`branch-nav branch-nav-${align}`} dir="ltr" role="group" aria-label={ar ? "إصدارات الرسالة" : "Message versions"}>
      <button
        type="button"
        className="branch-nav-btn"
        disabled={!info.prevLeaf}
        aria-label={ar ? "الإصدار السابق" : "Previous version"}
        title={ar ? "الإصدار السابق" : "Previous version"}
        onClick={() => info.prevLeaf && onSwitch?.(info.prevLeaf)}
      >
        <svg viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
      </button>
      <span className="branch-nav-count" aria-live="polite">
        {info.index + 1}<span className="branch-nav-sep">/</span>{info.total}
      </span>
      <button
        type="button"
        className="branch-nav-btn"
        disabled={!info.nextLeaf}
        aria-label={ar ? "الإصدار التالي" : "Next version"}
        title={ar ? "الإصدار التالي" : "Next version"}
        onClick={() => info.nextLeaf && onSwitch?.(info.nextLeaf)}
      >
        <svg viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
      </button>
    </div>
  );
});

// MsgStamp — quiet relative time ("2m") for a settled turn, refreshed each
// minute (mirrors the home chat's MessageTimestamp, reuses its .msg-time CSS).
const MsgStamp = React.memo(function MsgStamp({ at, ar }: { at: number; ar: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(t);
  }, []);
  const secs = Math.max(0, Math.floor((now - at) / 1000));
  let label: string;
  if (secs < 60) label = ar ? "الآن" : "now";
  else if (secs < 3600) label = `${Math.floor(secs / 60)}${ar ? " د" : "m"}`;
  else if (secs < 86400) label = `${Math.floor(secs / 3600)}${ar ? " س" : "h"}`;
  else label = `${Math.floor(secs / 86400)}${ar ? " ي" : "d"}`;
  return (
    <time className="msg-time" dateTime={new Date(at).toISOString()}>
      {label}
    </time>
  );
});

function brandMark(brand: ModelBrand): React.ReactNode {
  switch (brand) {
    case "anthropic":  return I.anthropicMark;
    case "google":     return I.geminiMark;
    case "openai":     return I.openaiMark;
    case "xai":        return I.xaiMark;
    case "deepseek":   return I.deepseekMark;
    case "alibaba":    return I.alibabaMark;
    case "zhipu":      return I.zhipuMark;
    case "kling":      return I.klingMark;
    case "bytedance":  return I.bytedanceMark;
    case "happyhorse": return I.happyhorseMark;
    default:           return <span className="brand-fallback" />;
  }
}

// UserBubble — a user turn's chip with the SAME premium behaviour as the home
// chat (page.tsx): a "Show more / عرض المزيد" clamp for very long messages so a
// long paste doesn't dump full-height into the transcript, a monospace LTR
// block for code-ish pastes (indentation kept, no mid-token wrap), and dir
// (auto / bidi-plaintext) so Arabic flows RTL and English LTR — uniform across
// all three chat surfaces. Purely presentational: content is never mutated.
// (Mirrors page.tsx's UserBubble; the shared-extraction into a common component
// belongs in a follow-up that also rewires page.tsx + FeatureChat.)
const USER_CLAMP_CHARS = 480;
const USER_CLAMP_LINES = 6;

// Cheap heuristic: does this user message look like pasted code rather than
// prose? Either a fenced ``` block, OR >=2 lines starting with a code-ish indent
// (4+ spaces or a tab). Such messages render in a monospace, horizontally
// scrolling <pre> so a snippet / ASCII table keeps its shape; prose stays on the
// pre-wrap path.
function looksLikeCode(content: string): boolean {
  if (content.includes("```")) return true;
  const indented = content.split("\n").filter((ln) => /^(\t| {4,})\S/.test(ln)).length;
  return indented >= 2;
}

const UserBubble = React.memo(function UserBubble({ content, locale }: { content: string; locale: Locale }) {
  const ar = locale === "ar";
  // Hooks must run unconditionally (rules-of-hooks): declare clamp state before
  // the early returns (code path / short path) below.
  const [expanded, setExpanded] = useState(false);

  // Code-ish messages render verbatim in a monospace, horizontally scrolling
  // block — kept LTR (code/commands read left-to-right even for an Arabic user).
  // No line-clamp here (it would hide a snippet's tail + break horizontal scroll).
  if (looksLikeCode(content)) {
    return (
      <div className="msg msg-user msg-user-code">
        <pre
          dir="ltr"
          style={{
            margin: 0,
            fontFamily: "var(--mono)",
            fontSize: "0.85em",
            lineHeight: 1.55,
            whiteSpace: "pre",
            overflowX: "auto",
            tabSize: 2,
            MozTabSize: 2,
            textAlign: "start",
          } as React.CSSProperties}
        >
          {content}
        </pre>
      </div>
    );
  }

  // Only long messages get the clamp affordance. Count newlines too so a short
  // char-count message with many hard line breaks (a pasted list) also clamps.
  const isLong = content.length > USER_CLAMP_CHARS || content.split("\n").length > USER_CLAMP_LINES;
  if (!isLong) {
    return <div className="msg msg-user" dir="auto">{content}</div>;
  }
  return (
    <div className="msg msg-user msg-user-clampable" dir="auto">
      {/* dir="auto" on the INNER text box too: switching it to -webkit-box for
          the line-clamp changes the bidi context, so without its own dir a
          clamped Arabic/mixed preview could mis-align vs the unclamped bubble. */}
      <div className="msg-user-text" data-clamped={!expanded} dir="auto">{content}</div>
      <button
        type="button"
        className="msg-user-more"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
      >
        {expanded ? (ar ? "عرض أقل" : "Show less") : (ar ? "عرض المزيد" : "Show more")}
      </button>
    </div>
  );
});

// Copy icon (clipboard ↔ check) shared by the user/assistant action bars.
function CopyGlyph({ copied }: { copied: boolean }) {
  return copied ? (
    <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
  ) : (
    <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>
  );
}

// Per-row action bar under a USER turn (Copy / Edit / timestamp). Memoized on
// primitive props + stable callbacks so a streaming SSE delta (which calls
// setMessages every token) no longer re-renders every settled user row's chrome
// — only the row whose `copied`/`at` actually changed reconciles. Behaviour and
// markup are identical to the previous inline JSX.
const UserActions = React.memo(function UserActions({
  id, content, at, copied, canEdit, ar, onCopy, onEdit,
}: {
  id: string;
  content: string;
  at: number;
  copied: boolean;
  canEdit: boolean;
  ar: boolean;
  onCopy: (id: string, content: string) => void;
  onEdit: (id: string, content: string) => void;
}) {
  return (
    <div className="msg-actions" role="group" aria-label={ar ? "إجراءات الرسالة" : "Message actions"}>
      <button
        type="button"
        className="msg-act"
        aria-label={copied ? (ar ? "تم النسخ" : "Copied") : (ar ? "نسخ" : "Copy")}
        title={copied ? (ar ? "تم النسخ" : "Copied") : (ar ? "نسخ" : "Copy")}
        onClick={() => onCopy(id, content)}
      >
        <CopyGlyph copied={copied} />
      </button>
      {canEdit ? (
        <button
          type="button"
          className="msg-act"
          aria-label={ar ? "تعديل" : "Edit"}
          title={ar ? "تعديل" : "Edit"}
          onClick={() => onEdit(id, content)}
        >
          <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
        </button>
      ) : null}
      <MsgStamp at={at} ar={ar} />
    </div>
  );
});

// Per-row action bar under a settled ASSISTANT turn (Copy / Regenerate /
// timestamp). Same memoization rationale as UserActions.
const AssistantActions = React.memo(function AssistantActions({
  id, content, at, copied, canRegenerate, ar, onCopy, onRegenerate,
}: {
  id: string;
  content: string;
  at?: number;
  copied: boolean;
  canRegenerate: boolean;
  ar: boolean;
  onCopy: (id: string, content: string) => void;
  onRegenerate: (assistantId: string) => void;
}) {
  return (
    <div className="msg-actions" role="group" aria-label={ar ? "إجراءات الرسالة" : "Message actions"}>
      <button
        type="button"
        className="msg-act"
        aria-label={copied ? (ar ? "تم النسخ" : "Copied") : (ar ? "نسخ" : "Copy")}
        title={copied ? (ar ? "تم النسخ" : "Copied") : (ar ? "نسخ" : "Copy")}
        onClick={() => onCopy(id, content)}
      >
        <CopyGlyph copied={copied} />
      </button>
      {canRegenerate ? (
        <button
          type="button"
          className="msg-act"
          aria-label={ar ? "إعادة التوليد" : "Regenerate"}
          title={ar ? "إعادة التوليد" : "Regenerate"}
          onClick={() => onRegenerate(id)}
        >
          <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></svg>
        </button>
      ) : null}
      {at ? <MsgStamp at={at} ar={ar} /> : null}
    </div>
  );
});

// ProjectChatStatus — mirrors page.tsx's TranscriptStatus: the ONE visually-
// hidden aria-live=polite region for this transcript, announcing only coarse
// phase changes ("Generating answer…" / "Answer complete") instead of the old
// role=log/aria-live=polite on the transcript ancestor (which re-announced the
// whole growing answer on every streamed delta — see OUT-9).
function ProjectChatStatus({ messages, sending, locale }: { messages: Msg[]; sending: boolean; locale: Locale }) {
  const ar = locale === "ar";
  const last = messages[messages.length - 1];
  const phase: "idle" | "generating" | "complete" = !sending
    ? "idle"
    : last && last.role === "assistant" && last.content
      ? "generating"
      : last && last.role === "loading"
        ? "generating"
        : "idle";
  const [announced, setAnnounced] = useState<string>("");
  const prevSending = useRef(sending);
  useEffect(() => {
    if (sending && !prevSending.current) {
      setAnnounced(ar ? "جارٍ إنشاء الإجابة…" : "Generating answer…");
    } else if (!sending && prevSending.current) {
      setAnnounced(ar ? "اكتملت الإجابة" : "Answer complete");
    }
    prevSending.current = sending;
  }, [sending, ar]);
  const prevPhase = useRef(phase);
  useEffect(() => {
    if (phase === "generating" && prevPhase.current !== "generating" && sending) {
      setAnnounced(ar ? "جارٍ إنشاء الإجابة…" : "Generating answer…");
    }
    prevPhase.current = phase;
  }, [phase, sending, ar]);
  return (
    <div className="sr-only" role="status" aria-live="polite">
      {announced}
    </div>
  );
}

function Transcript({ messages, endRef, sending = false, onRetry, onEdit, onRegenerate, branchNav = null, onSwitchBranch }: { messages: Msg[]; endRef: React.RefObject<HTMLDivElement>; sending?: boolean; onRetry?: (prompt: string) => void; onEdit?: (id: string, text: string) => void; onRegenerate?: (assistantId: string) => void; branchNav?: Map<string, BranchNavInfo> | null; onSwitchBranch?: (leafId: string) => void }) {
  const { s, locale } = useUI();
  // Per-message Copy feedback (✓ flash on the copied row).
  const [copiedId, setCopiedId] = useState("");
  // Copy with a real failure path AND a synchronous fallback so a non-secure
  // origin (http LAN, older WebView) where navigator.clipboard is undefined
  // still copies — matching the home chat exactly, instead of silently failing
  // in projects. Tries the async Clipboard API first, then falls back to a hidden
  // textarea + execCommand('copy'); only a genuine failure of BOTH toasts.
  //
  // OUT-21: `rich` (assistant answers only, via copyRichText below) additionally
  // writes a text/html markdown rendering (markdownToHtml) alongside the plain
  // text, via a ClipboardItem, so a paste into Docs/Slack lands as a real
  // document instead of literal ##/**/| markdown syntax. A user turn is plain
  // typed text — never rich — so its call site keeps the original signature.
  const copyText = useCallback((id: string, content: string, rich = false) => {
    if (!content) return;
    const done = () => { setCopiedId(id); setTimeout(() => setCopiedId(""), 1600); };
    const fail = () => toast.error(locale === "ar" ? "تعذّر النسخ." : "Couldn't copy.");
    const legacyCopy = (): boolean => {
      try {
        const ta = document.createElement("textarea");
        ta.value = content;
        ta.style.position = "fixed";
        ta.style.left = "-9999px";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(ta);
        return ok;
      } catch { return false; }
    };
    if (rich && typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
      try {
        const html = markdownToHtml(content);
        const items: Record<string, Blob> = { "text/plain": new Blob([content], { type: "text/plain" }) };
        if (html) items["text/html"] = new Blob([html], { type: "text/html" });
        navigator.clipboard.write([new ClipboardItem(items)]).then(done).catch(() => {
          const p = navigator.clipboard?.writeText(content);
          if (p && typeof p.then === "function") p.then(done).catch(() => { legacyCopy() ? done() : fail(); });
          else legacyCopy() ? done() : fail();
        });
        return;
      } catch {
        // Fall through to the plain-text path below.
      }
    }
    try {
      const p = navigator.clipboard?.writeText(content);
      if (p && typeof p.then === "function") {
        p.then(done).catch(() => { legacyCopy() ? done() : fail(); });
      } else {
        legacyCopy() ? done() : fail();
      }
    } catch { legacyCopy() ? done() : fail(); }
  }, [locale]);
  // Stable wrapper so AssistantActions' onCopy always passes rich=true without
  // threading a new prop through the memoized component's signature.
  const copyRichText = useCallback((id: string, content: string) => {
    copyText(id, content, true);
  }, [copyText]);
  // Inline edit of a USER turn + a first-render timestamp (user msgs carry no
  // server `at`, so stamp the moment they first render — Claude-style).
  const [editingId, setEditingId] = useState("");
  const [editDraft, setEditDraft] = useState("");
  // Stable callback for the memoized UserActions edit button: seeding the draft +
  // entering edit mode. setState setters are stable, so no deps are needed and the
  // reference survives every streaming re-render (keeping UserActions memoized).
  const startEdit = useCallback((id: string, content: string) => {
    setEditDraft(content);
    setEditingId(id);
  }, []);
  // Stable wrapper around the optional onRegenerate prop so AssistantActions
  // receives a constant reference (its memo holds across streaming re-renders).
  // The button is only shown when onRegenerate exists (canRegenerate gate), so
  // the optional-chaining is a belt-and-braces no-op when absent.
  const handleRegenerate = useCallback((assistantId: string) => {
    onRegenerate?.(assistantId);
  }, [onRegenerate]);
  const seenAtRef = useRef<Map<string, number>>(new Map());
  const stampOf = (id: string): number => {
    const mp = seenAtRef.current;
    let t = mp.get(id);
    if (t == null) { t = Date.now(); mp.set(id, t); }
    return t;
  };
  // The last assistant bubble is still streaming while `sending` is true and no
  // loading row follows it; pass done={false} so AssistantMessage suppresses
  // the "Open in Canvas" button (which would otherwise freeze a half-streamed
  // artifact). All earlier messages are settled. `sending` is optional and
  // defaults to false so callers that don't pass it keep the prior behaviour.
  const lastAssistantIdx = (() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "assistant") return i;
      if (messages[i].role === "loading") return -1;
    }
    return -1;
  })();
  return (
    <div className="transcript feat-transcript">
      <ProjectChatStatus messages={messages} sending={sending} locale={locale} />
      {messages.map((m, i) => {
        if (m.role === "loading") {
          return (
            <div key={m.id} className="msg msg-assistant msg-loading" role="status" aria-label={s.generating}>
              <img src="/aiworkspace-icon.png" alt="" className="msg-loading-mark" width={40} height={40} aria-hidden="true" />
              <span className="msg-loading-dots" aria-hidden="true"><span /><span /><span /></span>
              {m.hint ? <span className="msg-loading-hint">{m.hint}</span> : null}
            </div>
          );
        }
        if (m.role === "user") {
          const editing = editingId === m.id;
          return (
            <div key={m.id} className="msg-group msg-group-user">
              <div className="msg-row msg-row-user">
                {editing ? (
                  <div className="msg-edit" dir="auto">
                    <textarea
                      className="msg-edit-ta"
                      value={editDraft}
                      autoFocus
                      dir="auto"
                      aria-label={locale === "ar" ? "تعديل الرسالة" : "Edit message"}
                      ref={(el) => { if (el) { el.style.height = "auto"; el.style.height = `${Math.min(el.scrollHeight + (el.offsetHeight - el.clientHeight), 340)}px`; } }}
                      onChange={(e) => {
                        setEditDraft(e.target.value);
                        const t = e.currentTarget;
                        t.style.height = "auto";
                        t.style.height = `${Math.min(t.scrollHeight + (t.offsetHeight - t.clientHeight), 340)}px`;
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") { e.preventDefault(); setEditingId(""); }
                        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); if (editDraft.trim()) { setEditingId(""); onEdit?.(m.id, editDraft); } }
                      }}
                    />
                    <div className="msg-edit-actions">
                      <button type="button" className="msg-edit-cancel" onClick={() => setEditingId("")}>{locale === "ar" ? "إلغاء" : "Cancel"}</button>
                      <button type="button" className="msg-edit-save" onClick={() => { if (editDraft.trim()) { setEditingId(""); onEdit?.(m.id, editDraft); } }} disabled={!editDraft.trim()}>{locale === "ar" ? "حفظ" : "Save"}</button>
                    </div>
                  </div>
                ) : (
                  // Shared UserBubble behaviour: long-message Show more / عرض
                  // المزيد clamp, monospace LTR block for code pastes, and dir
                  // (auto) bidi — identical to the home chat, so output is
                  // uniform across surfaces (no more full-height long pastes).
                  <UserBubble content={m.content} locale={locale} />
                )}
              </div>
              {!editing && (
                <UserActions
                  id={m.id}
                  content={m.content}
                  at={m.at ?? stampOf(m.id)}
                  copied={copiedId === m.id}
                  canEdit={!!onEdit}
                  ar={locale === "ar"}
                  onCopy={copyText}
                  onEdit={startEdit}
                />
              )}
              {!editing && branchNav?.get(m.id) ? (
                <BranchNav info={branchNav.get(m.id)!} onSwitch={onSwitchBranch} ar={locale === "ar"} align="user" />
              ) : null}
            </div>
          );
        }
        const settled = !(sending && i === lastAssistantIdx);
        // The user prompt that produced this turn (for Regenerate).
        const promptOf = (() => {
          for (let j = i - 1; j >= 0; j--) {
            const p = messages[j];
            if (p.role === "user") return p.content;
          }
          return "";
        })();
        return (
          <React.Fragment key={m.id}>
            <AssistantMessage content={m.content} citations={m.citations} reasoning={m.reasoning} sources={m.sources} searches={m.searches} done={settled} />
            {m.failed && onRetry ? (
              <button
                type="button"
                className="retry-btn"
                aria-label={s.retry}
                onClick={() => onRetry(m.failed!.prompt)}
              >
                <span aria-hidden="true">↻</span> {s.retry}
              </button>
            ) : settled && !m.synthetic && m.content ? (
              <AssistantActions
                id={m.id}
                content={m.content}
                at={m.at}
                copied={copiedId === m.id}
                canRegenerate={!!onRegenerate && !!promptOf}
                ar={locale === "ar"}
                onCopy={copyRichText}
                onRegenerate={handleRegenerate}
              />
            ) : null}
            {!m.failed && branchNav?.get(m.id) ? (
              <BranchNav info={branchNav.get(m.id)!} onSwitch={onSwitchBranch} ar={locale === "ar"} align="assistant" />
            ) : null}
          </React.Fragment>
        );
      })}
      <div ref={endRef} aria-hidden="true" />
    </div>
  );
}
