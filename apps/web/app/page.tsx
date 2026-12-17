"use client";

import { toast } from "sonner";
import { useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import React, { Suspense, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { MODELS, type Locale, type LocaleStrings } from "./i18n";
import { modelLock } from "./lib/models";
import { downscaleImage } from "./lib/image";
import { useDictation } from "./lib/useDictation";
import { I } from "./icons";
import { useUI } from "./lib/ui-context";
import { useAuth } from "./lib/auth-context";
import { usePrefs, useSession, prefs, session } from "./lib/store";
import type { Citation, WebSource, WebSearchStep } from "./components/AssistantMessage";
import HomeLoading from "./loading";
// markdownToHtml is NOT imported statically: it lives in AssistantMessage.tsx and
// pulls react-dom/server (renderToStaticMarkup) + react-markdown + remark-gfm.
// Statically importing it dragged that ~90KB-gzipped stack into the home route's
// FIRST-LOAD bundle even though the home empty state never renders markdown and
// the only caller (copyText's rich-clipboard branch) runs on demand. copyText now
// dynamic-imports it (the same already-code-split AssistantMessage chunk), so it
// loads only when a user copies rich text — never on home open. Behavior identical.

// Code-split AssistantMessage so the heavy markdown + syntax-highlight chunk
// (react-markdown / remark-gfm / rehype-highlight → lowlight/highlight.js, the
// single largest dependency in the app) is NOT shipped in the home route's
// initial JS. It is only ever mounted inside <Transcript> (isChatting === true),
// so on first load of '/' — the empty greeting + composer — none of it renders.
// ssr:false is safe: page.tsx is already a "use client" component, so deferring
// the import changes no rendered output, only when the chunk loads (on the first
// transcript render). Behavior is identical.
const AssistantMessage = dynamic(
  () => import("./components/AssistantMessage").then((m) => m.AssistantMessage),
  { ssr: false },
);
import {
  projects as projectsApi,
  chats as chatsApi,
  notifyUnauthorized,
  type Project,
  type ChatMessageRow,
} from "./lib/api";

// WOW-9 — time-of-day greeting for the home empty state (e.g. "Good morning,
// Sam"). Falls back to a name-less greeting when the user has no display name
// (anon visitors, or a signed-in user without one set) so the sentence never
// renders a trailing comma with nothing after it.
function greetingFor(hour: number, firstName: string | undefined | null, ar: boolean): string {
  const bucket = hour < 5 ? "night" : hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
  if (ar) {
    const base = bucket === "morning" ? "صباح الخير" : bucket === "afternoon" ? "طاب يومك" : bucket === "evening" ? "مساء الخير" : "مساء الخير";
    return firstName ? `${base}، ${firstName}` : base;
  }
  const base = bucket === "morning" ? "Good morning" : bucket === "afternoon" ? "Good afternoon" : bucket === "evening" ? "Good evening" : "Good evening";
  return firstName ? `${base}, ${firstName}` : base;
}

// Dashboard — Claude/Gemini-style two-phase shell:
//   • Empty state: centered greeting + composer (original look).
//   • Chat state: transcript of user/assistant turns, composer pinned bottom.
// Messages lifted here so the composer's send() can append turns and the
// transcript stays mounted across re-renders. Conversation is per-tab today
// (refresh = new chat); persistence is a follow-up when chats table ships.
// WebSource (the new `sources` SSE event shape: {title?, url}) is defined +
// exported by AssistantMessage so the component and this page agree on it
// without a circular dependency back through the route module.

type ChatMessage =
  | { id: string; role: "user"; content: string; createdAt?: number; parentId?: string | null }
  | {
      id: string;
      role: "assistant";
      content: string;
      // Tree parent (conversation branching). Present on server-loaded turns;
      // absent on live/optimistic turns (filled in on the next tree reload).
      parentId?: string | null;
      // Real server timestamp (ms) for loaded history; absent on live/streaming
      // turns (those fall back to the first-render stamp = "now", which is right).
      createdAt?: number;
      citations?: Citation[];
      // Incremental model thinking/reasoning text (new `reasoning` SSE event),
      // accumulated across the turn. Rendered in a collapsed-by-default block.
      reasoning?: string;
      // Web search source list (new `sources` SSE event). Optional so turns
      // without web search look exactly as before.
      sources?: WebSource[];
      // Per-search activity steps (new `search` SSE event): one entry per web
      // search the model ran, in order, each {query, results}. Drives the
      // Claude-style collapsible search-activity panels above the answer.
      // Optional so non-search turns are unchanged.
      searches?: WebSearchStep[];
      failed?: { prompt: string };
    }
  | { id: string; role: "loading"; hint?: string };

// ─── Conversation branching: message-tree helpers ───────────────────────────
// chat_messages form a TREE (each row has a parentId; null = a root). The chat
// tracks an active leaf, and the VISIBLE conversation is the path from that leaf
// up to its root. Editing or regenerating a turn forks a sibling under the same
// parent instead of discarding the old turn, so a < N/M > switcher can flip
// between versions (Claude-style). These pure helpers build the tree from the
// flat /messages payload and walk it; row parsing mirrors the history-load
// mapper below (same citations/meta extraction).
type TreeNode = {
  id: string;
  parentId: string | null;
  role: "user" | "assistant";
  content: string;
  createdAt?: number;
  citations?: Citation[];
  reasoning?: string;
  sources?: WebSource[];
  searches?: WebSearchStep[];
  childIds: string[]; // children in creation order (oldest → newest)
};
type ChatTree = { nodes: Map<string, TreeNode>; roots: string[] };

// A server message id is a 36-char UUID; optimistic client ids are prefixed
// ("u-…"/"a-…"/"l-…"), so this distinguishes a persisted turn from a live one.
function isServerId(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

// Parse one /messages row into a TreeNode (a system row collapses to assistant —
// it never reaches the chat UI). Mirrors the provenance extraction the
// history-load mapper uses (citations on the row; reasoning/sources/searches
// under meta with top-level fallbacks).
function rowToTreeNode(r: ChatMessageRow): TreeNode {
  const at = r.createdAt ? Date.parse(r.createdAt) : NaN;
  const createdAt = Number.isFinite(at) ? at : undefined;
  const role: "user" | "assistant" = r.role === "user" ? "user" : "assistant";
  const cs = Array.isArray(r.citations) ? (r.citations as Citation[]) : undefined;
  const meta = (r as { meta?: { reasoning?: unknown; sources?: unknown; searches?: unknown } }).meta || {};
  const rr = (r as { reasoning?: unknown }).reasoning ?? meta.reasoning;
  const reasoning = typeof rr === "string" && rr ? rr : undefined;
  const rsrc = (r as { sources?: unknown }).sources ?? meta.sources;
  const sources = Array.isArray(rsrc) ? (rsrc as WebSource[]) : undefined;
  const rsearch = (r as { searches?: unknown }).searches ?? meta.searches;
  const searches = Array.isArray(rsearch) ? (rsearch as WebSearchStep[]) : undefined;
  return {
    id: r.id, parentId: (r.parentId ?? null), role, content: r.content, createdAt,
    citations: cs, reasoning, sources, searches, childIds: [],
  };
}

// Build the tree from a flat, created_at-ASC /messages page. childIds inherit
// that ASC order so the newest sibling is last. A parentId pointing outside the
// page (e.g. truncated >500-row history) is normalized to a root so the path
// still resolves.
function buildTree(rows: ChatMessageRow[]): ChatTree {
  const nodes = new Map<string, TreeNode>();
  for (const r of rows) nodes.set(r.id, rowToTreeNode(r));
  const roots: string[] = [];
  for (const r of rows) {
    const n = nodes.get(r.id)!;
    if (n.parentId && nodes.has(n.parentId)) {
      nodes.get(n.parentId)!.childIds.push(n.id);
    } else {
      n.parentId = null; // dangling/absent parent → treat as a root
      roots.push(n.id);
    }
  }
  return { nodes, roots };
}

// The visible conversation: walk from the active leaf UP to its root via
// parentId, then reverse to chronological order. Cycle-guarded. A missing/empty
// leaf yields [].
function materializePath(tree: ChatTree, leafId: string | null): TreeNode[] {
  const { nodes } = tree;
  let cur = leafId && nodes.has(leafId) ? leafId : null;
  const out: TreeNode[] = [];
  const seen = new Set<string>();
  while (cur && nodes.has(cur) && !seen.has(cur)) {
    seen.add(cur);
    const n = nodes.get(cur)!;
    out.push(n);
    cur = n.parentId && nodes.has(n.parentId) ? n.parentId : null;
  }
  return out.reverse();
}

// Deepest leaf reachable from a node, always following the NEWEST child — the
// most recent continuation of that branch. Used when switching to a sibling: we
// re-point the active leaf here so the user sees that version plus its latest
// follow-on turns. Cycle-guarded.
function deepestLeaf(tree: ChatTree, id: string): string {
  const { nodes } = tree;
  let cur = id;
  const seen = new Set<string>();
  while (true) {
    const n = nodes.get(cur);
    if (!n || n.childIds.length === 0) return cur;
    const next = n.childIds[n.childIds.length - 1];
    if (seen.has(next)) return cur;
    seen.add(next);
    cur = next;
  }
}

// A TreeNode → ChatMessage for rendering the materialized path.
function treeNodeToChatMessage(n: TreeNode): ChatMessage {
  if (n.role === "user") {
    return { id: n.id, role: "user", content: n.content, createdAt: n.createdAt, parentId: n.parentId };
  }
  return {
    id: n.id, role: "assistant", content: n.content, createdAt: n.createdAt, parentId: n.parentId,
    citations: n.citations, reasoning: n.reasoning, sources: n.sources, searches: n.searches,
  };
}

// Per-message version-switcher state: when a turn's parent has >1 children the
// turn is one of several versions. index/total drive the "N/M" label; prevLeaf/
// nextLeaf are the active-leaf targets for the ‹ and › arrows (null at an edge).
type BranchNavInfo = { index: number; total: number; prevLeaf: string | null; nextLeaf: string | null };

// Branch instructions handed from the Transcript's edit/regenerate handlers to
// the Composer's send() via the aiworkspace:retry event. Absent on a normal turn
// (and on the failed-turn Retry), which keeps send()'s default path byte-identical.
type SendOpts = {
  // Branch the USER turn under this server message id (editing a non-first turn).
  parentId?: string;
  // Branch the USER turn as a NEW root (editing the conversation's first turn).
  rootBranch?: boolean;
  // Regenerate: append a NEW assistant sibling under this user message id — no
  // new user turn is pushed or persisted (the existing user turn stays).
  regen?: { userParentId: string };
};

// Switcher info for every message on the active path. A message has siblings
// when its parent has multiple children (or, for a root, when there are multiple
// roots). Arrow targets are the deepest (newest) leaf under the prev/next sibling.
function computeBranchNav(tree: ChatTree, path: TreeNode[]): Map<string, BranchNavInfo> {
  const out = new Map<string, BranchNavInfo>();
  const { nodes, roots } = tree;
  for (const n of path) {
    const siblings = n.parentId && nodes.has(n.parentId) ? nodes.get(n.parentId)!.childIds : roots;
    if (siblings.length <= 1) continue;
    const idx = siblings.indexOf(n.id);
    if (idx === -1) continue;
    out.set(n.id, {
      index: idx,
      total: siblings.length,
      prevLeaf: idx > 0 ? deepestLeaf(tree, siblings[idx - 1]) : null,
      nextLeaf: idx < siblings.length - 1 ? deepestLeaf(tree, siblings[idx + 1]) : null,
    });
  }
  return out;
}

// React-key generator for optimistic message rows. Falls back to a counter +
// Date.now() on environments without crypto.randomUUID (older Safari < 15.4,
// SSR contexts where the crypto polyfill hasn't loaded yet). The counter is
// what actually saves us from Date.now() collisions on rapid double-sends.
let __idCounter = 0;
function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  __idCounter = (__idCounter + 1) | 0;
  return `${Date.now().toString(36)}-${__idCounter.toString(36)}`;
}

// A composer file attachment chip. `uploading` is true while the file is in
// flight to its Project; on success `projectFileId`/`projectId` are filled (so the ×
// can best-effort detach it); on failure `error` is set and the chip turns red.
//
// IMAGE attachments (`kind === "image"`) DON'T go to a Project — they're sent to
// the model as vision input. They carry the downscaled raw base64 `data` (no
// "data:…;base64," prefix) + a `previewUrl` object-URL for the chip thumbnail
// (revoked on remove). Non-image files keep the original Project-upload fields.
type Attachment = {
  id: string;
  name: string;
  mime: string;
  uploading: boolean;
  error?: string;
  projectFileId?: string;
  projectId?: string;
  // Image-vision fields (only set when kind === "image").
  kind?: "image";
  data?: string;       // RAW base64 (no data-URL prefix) of the downscaled image
  previewUrl?: string; // object-URL for the chip thumbnail; revoked on remove
};

// Outgoing per-message image payload — matches the wire contract exactly:
// `data` is RAW base64 (no "data:…;base64," prefix), `mime` is the image type.
type MessageImage = { mime: string; data: string };

// Vision-capable model ids — the SAME list both sides of the wire agree on.
// A message's `images` are only honored when the active model is in this set;
// adding an image while on a non-vision model auto-switches to a vision one.
// Only CURRENTLY-SELECTABLE models belong here: this set exists to decide whether
// to honour a message's images or auto-switch, so an id a user cannot pick can
// never be the active model. Previously it listed "sonnet-4.6" (a phantom id that
// was never actually offered) and "haiku-4.5" (not in TEXT_MODELS), while omitting
// sonnet-5 — a real, live, vision-capable Anthropic model — so attaching an image
// on Sonnet 5 forced a pointless model switch. The backend's own visionModels map
// (backend/internal/llm/client.go) additionally keeps sonnet-4.6/haiku-4.5 as
// deliberate back-compat for historical chat rows; that is correct there and
// deliberately NOT mirrored here.
const VISION_MODELS = new Set<string>([
  "opus-5", "sonnet-5", // Anthropic
  "gpt-5.6-luna",       // OpenAI
  // The whole Qwen 3.7/3.8 line is natively vision-language — Alibaba Model
  // Studio lists Image input for qwen3.8-max, qwen3.7-plus AND qwen3.7-flash.
  // Only Max was listed here, so attaching an image on Plus or Flash needlessly
  // switched the user's model. Flash is the free/anon model, so this is what
  // gives the FREE tier image input.
  "qwen-3.8-max", "qwen-3.7-plus", "qwen-3.7-flash", // DashScope (Qwen-VL)
  "gemini-3.1-pro",     // Vertex (Gemini is natively multimodal)
]);
function modelSupportsVision(id: string): boolean {
  return VISION_MODELS.has(id);
}

// Pick a vision-capable model when the user attaches an image on a non-vision
// model. Prefer the SAME provider family (so an OpenAI user stays on OpenAI),
// else fall back. `brandOf` maps the current id → its brand via the model
// registry so we can keep the user in-family when possible.
//
// The fallback is gpt-5.6-luna, NOT opus-5. Every other brand has an in-family
// vision model, so the fallback is reached only by xai — and grok-4.5 is now a
// PRO model, so falling back to the MAX-tier opus-5 would have switched a Pro
// user to a model their plan does not grant, producing a 402 model_locked on
// send. This mirrors the `grok` case in visionModelFor
// (backend/internal/api/handler.go), which makes the same choice for the same
// reason. Keep the two in step.
function pickVisionModel(currentId: string, brandOf: (id: string) => string | undefined): string {
  const brand = brandOf(currentId);
  if (brand) {
    for (const id of VISION_MODELS) {
      if (brandOf(id) === brand) return id;
    }
  }
  return "gpt-5.6-luna";
}

// The single model anonymous (logged-out) visitors may use on the public home.
// Everything else is lock-iconed in the picker; clampForAnon enforces it too.
// Qwen 3.7 Flash replaced the retired Gemini Flash Lite 3.1 as the free/anon
// default (see RETIRED_TEXT_MODELS in lib/models.ts).
const ANON_MODEL = "qwen-3.7-flash";

// Map a failed chat/agent HTTP response to a human, localized message instead
// of an opaque "HTTP 429"/"HTTP 503" toast. Reads the JSON error body (and the
// Retry-After header for rate limits) so backend-provided hints survive. i18n
// only ships quotaReached, so the rate-limit / provider-down strings are inline
// (matching the file's existing inline AR/EN fallbacks).
async function httpErrorMessage(
  r: Response,
  s: LocaleStrings,
  locale: Locale,
): Promise<string> {
  if (r.status === 402) return s.quotaReached;
  const ar = locale === "ar";
  const body = await r.json().catch(() => null as any);
  if (r.status === 429) {
    const retryAfter = body?.retryAfter ?? r.headers.get("Retry-After") ?? "";
    const secs = String(retryAfter).trim();
    if (secs) {
      return ar
        ? `طلبات كثيرة جدًا. أعد المحاولة بعد ${secs} ثانية.`
        : `Too many requests. Try again in ${secs}s.`;
    }
    return ar
      ? "طلبات كثيرة جدًا. أمهل قليلًا ثم أعد المحاولة."
      : "Too many requests. Please wait a moment and try again.";
  }
  if (r.status >= 500) {
    return ar
      ? "الخدمة غير متاحة مؤقتًا. أعد المحاولة بعد قليل."
      : "The service is temporarily unavailable. Please try again shortly.";
  }
  return (body?.error as string) || `HTTP ${r.status}`;
}

// Normalize a raw mid-stream SSE `error` payload into a friendly, localized
// message. The backend signals the same logical failures two ways — an HTTP
// status (handled by httpErrorMessage) or an SSE `error` frame — and only the
// former was localized, so a quota/rate-limit/5xx delivered as a frame used to
// render the raw backend code. Recognize the common codes and reuse the same
// strings; fall back to the raw text for anything unknown.
function sseErrorMessage(raw: string, s: LocaleStrings, locale: Locale): string {
  const ar = locale === "ar";
  const code = String(raw || "").toLowerCase();
  if (/quota|insufficient|payment|402|plan limit/.test(code)) return s.quotaReached;
  if (/rate.?limit|too many|429/.test(code)) {
    return ar
      ? "طلبات كثيرة جدًا. أمهل قليلًا ثم أعد المحاولة."
      : "Too many requests. Please wait a moment and try again.";
  }
  if (/\b5\d\d\b|upstream|unavailable|overloaded|timeout|timed out/.test(code)) {
    return ar
      ? "الخدمة غير متاحة مؤقتًا. أعد المحاولة بعد قليل."
      : "The service is temporarily unavailable. Please try again shortly.";
  }
  return raw;
}

// Normalize a raw JS fetch/network exception message into a friendly, localized
// line before it lands in a chat bubble. err.message for a dropped connection is
// a raw English techy string ("Failed to fetch", "NetworkError when attempting
// to fetch resource", "Load failed", "HTTP 503") — pushing that verbatim makes
// the assistant look like it literally said an English error even in Arabic.
// Recognize the common connectivity failures and return the localized "couldn't
// send" copy; anything already friendly (e.g. an httpErrorMessage string thrown
// from the !r.ok branch) passes through unchanged.
function networkErrorMessage(raw: string, locale: Locale): string {
  const ar = locale === "ar";
  const msg = String(raw || "");
  if (/^HTTP \d|failed to fetch|networkerror|load failed|fetch failed|connection|err_/i.test(msg)) {
    return ar
      ? "تعذّر الإرسال. تحقّق من اتصالك ثم أعد المحاولة."
      : "Couldn't send. Check your connection and try again.";
  }
  return msg || (ar ? "حدث خطأ، حاول مرة أخرى" : "Something went wrong");
}

// Next.js 14's App Router requires components that call useSearchParams() to
// either live inside a <Suspense> boundary OR have the route opted out of
// prerendering. We use Suspense here so we keep client-side navigation fast
// (no full server roundtrip on every URL update) while satisfying the
// static-export check.
export default function Dashboard() {
  return (
    // Show the real home skeleton (icon + composer + chips placeholders) during
    // the client-render bail-out that useSearchParams() forces, instead of a
    // blank <div className="stage"/> — so opening the app paints instant structure
    // instead of an empty screen until the JS hydrates. HomeLoading is hooks-free
    // and anchored like the empty state, so there's no layout jump when the real
    // content swaps in.
    <Suspense fallback={<HomeLoading />}>
      <DashboardInner />
    </Suspense>
  );
}

function DashboardInner() {
  const { locale, s } = useUI();
  // Anonymous (logged-out) visitors get the public trial mode: deepseek only,
  // one un-saved conversation. `authLoading` guards against locking the picker
  // for a split second before a logged-in user resolves.
  const { user, loading: authLoading } = useAuth();
  const anon = !authLoading && !user;
  const params = useSearchParams();
  const chatIdParam = params?.get("c") || "";
  // 'n' is the cache-buster the sidebar's New button puts on the URL to
  // force a fresh chat even when we're already on /. Reading it here just
  // means the effect re-runs and clears state — value itself is ignored.
  const nonceParam = params?.get("n") || "";

  // Chat-lifecycle state stays local to the dashboard because it's
  // tightly coupled to the URL (?c=<id>) and the streaming-send pipeline.
  // Cross-page state (model / mode / draft / active connectors / active
  // project) lives in lib/store.ts so a quick trip to /mcps doesn't wipe
  // a half-typed message or the user's connector picks.
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  // Live mirror of `messages` so the Composer can read the latest transcript at
  // send() time WITHOUT taking `messages` as a render prop. `messages` changes
  // on every streamed token; passing it to <Composer> re-rendered the whole
  // composer subtree (textarea, model picker, attachment chips) per delta even
  // though it only needs the array lazily inside send()'s closure. Composer now
  // gets a stable getMessages() reading this ref, and is React.memo'd, so it no
  // longer re-renders per token. Updated inline during render (no effect) so a
  // send() firing in the same commit always sees the freshest array.
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const getMessages = useCallback(() => messagesRef.current, []);
  const [chatId, setChatId] = useState<string>("");
  // Streaming flag lifted out of the Composer so the Transcript (a sibling
  // component) can read it and suppress the "Open in Canvas" button on the
  // actively-streaming assistant bubble — clicking it mid-stream would freeze a
  // truncated/garbled fenced artifact (audit H29/M47). The Composer owns the
  // send pipeline and flips this; the Transcript only reads it.
  const [sending, setSending] = useState(false);

  // Track which load is "live" so a fast switch (A → B → A) doesn't let
  // A's slow response overwrite B's messages. Belt-and-braces alongside
  // the AbortController in the Composer's streaming send.
  const liveChatLoadRef = useRef<string>("");

  // ── Conversation branching state ──────────────────────────────────────────
  // The full message TREE for the open chat + its active leaf. `messages` (the
  // rendered transcript) is the materialized path from that leaf to its root;
  // the tree also tells us which turns have alternate versions (the < N/M >
  // switcher). Null tree = an un-branched / not-yet-loaded chat (the live send
  // path keeps mutating `messages` directly; the tree is (re)built from the
  // server on history-load and after each branch turn).
  const [tree, setTree] = useState<ChatTree | null>(null);
  const [activeLeafId, setActiveLeafId] = useState<string | null>(null);
  // Mirror tree/chatId/sending into refs so the stable callbacks + window event
  // listeners below read the latest values without re-subscribing every render.
  const treeRef = useRef<ChatTree | null>(null);
  const chatIdRef = useRef(chatId);
  const sendingRef = useRef(sending);
  useEffect(() => { treeRef.current = tree; }, [tree]);
  useEffect(() => { chatIdRef.current = chatId; }, [chatId]);
  useEffect(() => { sendingRef.current = sending; }, [sending]);

  // (Re)load the tree from the server: fetch all messages + the chat's active
  // leaf, build the tree, and render the materialized active path. Used by the
  // URL history-load and after a branch turn commits. Resilient: a failed
  // chat.get() (no active leaf) falls back to the newest message as the leaf, so
  // a linear chat materializes its whole transcript exactly as before.
  const loadTree = useCallback(async (cid: string, guardSending = false) => {
    liveChatLoadRef.current = cid;
    // allMessages() pages backward through the full history (the single-page
    // messages() endpoint caps at 500 newest rows and silently drops the oldest
    // turns of a long chat — see api.ts). Without this, a reloaded >500-message
    // chat would materialize a path missing its head, so buildTree re-roots the
    // first surviving turn and the model never sees the start of the conversation
    // again ("forgets early messages" on reload). Paging here keeps the whole
    // transcript intact end-to-end so send() can forward it in full.
    const [mRes, cRes] = await Promise.allSettled([chatsApi.allMessages(cid), chatsApi.get(cid)]);
    if (cid !== liveChatLoadRef.current) return; // user switched chats mid-fetch
    // A fresh send may have STARTED during the fetch window (guarded callers only
    // — i.e. the post-turn reload, not a deliberate history-load). Bail before the
    // setMessages so we never overwrite the new turn's optimistic user+loading
    // rows with a server path that predates them (which would strand the streamed,
    // already-charged answer). The next turn's reload refreshes the tree.
    if (guardSending && sendingRef.current) return;
    if (mRes.status !== "fulfilled") return; // messages failed (404/401) → leave empty
    const rows = mRes.value;
    const tr = buildTree(rows);
    const leafFromChat = cRes.status === "fulfilled" ? cRes.value.activeLeafId : undefined;
    const leaf =
      leafFromChat && tr.nodes.has(leafFromChat)
        ? leafFromChat
        : rows.length
          ? rows[rows.length - 1].id
          : null;
    setTree(tr);
    setActiveLeafId(leaf);
    setMessages(materializePath(tr, leaf).map(treeNodeToChatMessage));
  }, []);

  // Switch the visible conversation to another branch: re-point the active leaf,
  // re-materialize the path, and persist the choice so it survives a reload.
  const switchBranch = useCallback((leafId: string) => {
    const tr = treeRef.current;
    if (!tr || !tr.nodes.has(leafId)) return;
    setActiveLeafId(leafId);
    setMessages(materializePath(tr, leafId).map(treeNodeToChatMessage));
    const cid = chatIdRef.current;
    if (cid) chatsApi.setActiveLeaf(cid, leafId).catch(() => {});
  }, []);

  // Sync chat state with the URL: ?c=<id> loads that chat, no ?c means
  // brand-new chat. The nonce param also forces a reset when clicking
  // "New" while already on /.
  useEffect(() => {
    if (chatIdParam) {
      // Load existing chat. Skip if it's already the active one.
      if (chatIdParam === chatId) return;
      setChatId(chatIdParam);
      // Clear the previous chat's transcript + tree immediately so a slow load
      // doesn't keep showing chat A's messages while B is fetching (which
      // misrepresents which chat is open). The liveChatLoadRef guard inside
      // loadTree still prevents a stale resolve from repopulating the wrong chat.
      setMessages([]);
      setTree(null);
      setActiveLeafId(null);
      void loadTree(chatIdParam);
    } else {
      // No chatId in URL → fresh chat. Reset conversation-scoped bits
      // (messages, tree, chatId, active connectors + project) but DO keep the
      // user's model / mode picks across the "New" jump.
      setChatId("");
      setMessages([]);
      setTree(null);
      setActiveLeafId(null);
      liveChatLoadRef.current = "";
      session.resetForNewChat();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatIdParam, nonceParam]);

  // After a branch turn commits (edit / regenerate persisted a new sibling), the
  // Composer dispatches aiworkspace:reload-tree so we re-pull the authoritative
  // tree and surface the < N/M > switcher. Guarded to the still-open chat, and
  // skipped while a fresh send is streaming (so it can't clobber optimistic rows).
  useEffect(() => {
    const onReload = (e: Event) => {
      const detail = (e as CustomEvent).detail as { chatId?: string; force?: boolean } | undefined;
      const cid = detail?.chatId;
      if (!cid || cid !== chatIdRef.current || sendingRef.current) return;
      // Skip un-branched chats unless forced: a normal turn there has no versions
      // to surface, so there's nothing to refresh (avoids a needless fetch + the
      // optimistic→server message swap). `force` is set on a branch turn (the
      // first edit/regenerate), which must build the tree from scratch.
      if (!detail.force && !treeRef.current) return;
      void loadTree(cid, true); // guardSending: bail if a new turn starts mid-fetch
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

  const isChatting = messages.length > 0;

  return (
    <section className="stage" data-chat={isChatting} data-screen-label="01 Dashboard home">
      {!isChatting && (
        <div className="home-aurora" aria-hidden="true"><span /><span /><span /></div>
      )}
      <div className="stage-inner" data-chat={isChatting}>
        {isChatting ? (
          <Transcript messages={messages} chatId={chatId} setMessages={setMessages} locale={locale} sending={sending} tree={tree} branchNav={branchNav} onSwitchBranch={switchBranch} />
        ) : (
          <div className="greet-wrap">
            {/* Home hero: the brand icon sits BESIDE the time-of-day greeting.
              * The "Poly AI Assistant" wordmark and the tagline were removed at the
              * owner's request — the sidebar already carries the wordmark, so the
              * hero reads clean: just the mark + a personal greeting. */}
            <div className="greet-row">
              <img src="/aiworkspace-icon.png" alt="" aria-hidden="true" className="brand-greet-icon" width={56} height={56} decoding="async" fetchPriority="high" />
              <span className="greet-hello" dir="auto">
                {greetingFor(new Date().getHours(), (user?.preferredName || user?.displayName)?.split(" ")[0], locale === "ar")}
              </span>
            </div>
            {/* Descriptive, keyword-bearing H1 for crawlers/AT — the visible
              * greeting is personalized, so the page's real H1 states what the
              * product is. Visually hidden inline (no CSS-class dependency),
              * matching the loading-row pattern. */}
            <h1
              style={{
                position: "absolute",
                width: 1,
                height: 1,
                padding: 0,
                margin: -1,
                overflow: "hidden",
                clip: "rect(0 0 0 0)",
                whiteSpace: "nowrap",
                border: 0,
              }}
            >
              {locale === "ar"
                ? "Poly AI Assistant: مساعد ذكاء اصطناعي بالعربية والإنجليزية للدردشة مع Claude وGPT وتوليد الصور"
                : "Poly AI Assistant: AI assistant in English and Arabic for chat with Claude and GPT, plus image generation"}
            </h1>
          </div>
        )}
      </div>
      {/* Composer is a sibling of .stage-inner, not a child, so it lives
        * outside the scrolling area. This is the Claude/Gemini layout
        * pattern — the transcript scrolls beneath a fixed composer dock
        * instead of using position:sticky, which "un-sticks" once the
        * user scrolls past the natural end of the column. */}
      <Composer
        s={s}
        locale={locale}
        anon={anon}
        plan={user?.plan}
        authLoading={authLoading}
        getMessages={getMessages}
        setMessages={setMessages}
        chatId={chatId}
        setChatId={setChatId}
        sending={sending}
        setSending={setSending}
      />
      {/* Starter chips sit BELOW the composer (under the input box). */}
      {!isChatting && (
        <div className="home-chips">
          {(locale === "ar"
            ? [
                { emoji: "✍️", label: "اكتب بريدًا", prompt: "اكتب بريدًا احترافيًا لعميل للمتابعة بعد اجتماعنا." },
                { emoji: "💡", label: "ولّد أفكارًا", prompt: "ولّد 10 أفكار إبداعية لمحتوى إطلاق شركتي الناشئة." },
                { emoji: "📚", label: "اشرح ببساطة", prompt: "اشرح كيف تعمل نماذج اللغة الكبيرة بطريقة مبسطة." },
                { emoji: "🗺️", label: "خطّط لرحلة", prompt: "خطّط برنامج رحلة 5 أيام إلى طوكيو بميزانية متوسطة." },
              ]
            : [
                { emoji: "✍️", label: "Draft an email", prompt: "Draft a professional follow-up email to a client after our meeting." },
                { emoji: "💡", label: "Brainstorm ideas", prompt: "Brainstorm 10 creative content ideas for my startup's launch." },
                { emoji: "📚", label: "Explain simply", prompt: "Explain how large language models work, in simple terms." },
                { emoji: "🗺️", label: "Plan a trip", prompt: "Plan a 5-day itinerary for a mid-budget trip to Tokyo." },
              ]
          ).map((c, i) => (
            <button
              key={i}
              type="button"
              className="home-chip"
              style={{ "--chip-i": i } as React.CSSProperties}
              onClick={() => {
                session.setDraftText(c.prompt);
                requestAnimationFrame(() => {
                  const ta = document.querySelector(".composer textarea") as HTMLTextAreaElement | null;
                  if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
                });
              }}
            >
              <span className="home-chip-emoji" aria-hidden="true">{c.emoji}</span>
              <span className="home-chip-text" dir="auto">{c.label}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

// ─── Transcript ──────────────────────────────────────────────────────────────
// User turns render as right-aligned chips; assistant turns flow as plain
// prose (no chip) so multi-paragraph answers read naturally. The "loading"
// placeholder swaps in the pulsing brand mark while we're waiting on the LLM.
// Copy text to the clipboard with a synchronous execCommand fallback for
// non-secure origins / denied permission (mirrors CodeBlock.onCopy). Returns
// whether the copy succeeded so the caller can flash a "Copied" check.
//
// OUT-21: when `rich` is set (assistant answers only — a user turn is plain
// text, not markdown worth re-rendering) and the browser supports
// ClipboardItem, write BOTH text/plain (the raw markdown, unchanged — still
// what a markdown-aware target like a chat box or README wants) and text/html
// (the same content rendered through the shared markdown pipeline via
// markdownToHtml) so a paste into Docs/Slack/Notion lands as real headings/
// bold/lists/tables instead of literal ##/**/| syntax. Falls through to the
// plain writeText path on a non-secure origin, an older browser, or if the
// markdown render throws (markdownToHtml already catches and returns "").
async function copyText(text: string, rich = false): Promise<boolean> {
  if (!text) return false;
  if (rich && typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
    try {
      // Dynamic import keeps react-dom/server + react-markdown out of the home
      // first-load bundle; this reuses the already-code-split AssistantMessage
      // chunk (loaded by the time a user is viewing a chat to copy from).
      const { markdownToHtml } = await import("./components/AssistantMessage");
      const html = markdownToHtml(text);
      const items: Record<string, Blob> = { "text/plain": new Blob([text], { type: "text/plain" }) };
      if (html) items["text/html"] = new Blob([html], { type: "text/html" });
      await navigator.clipboard.write([new ClipboardItem(items)]);
      return true;
    } catch {
      // Fall through to the plain-text path below (covers a ClipboardItem
      // constructor rejection as well as a write() permission failure).
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

// Phase-2: compact relative timestamp ("now" / "2m" / "3h" / "5d") for the
// per-message hover meta. Locale-aware (Arabic suffixes), purely presentational.
function relativeTime(then: number, now: number, ar: boolean): string {
  const secs = Math.max(0, Math.round((now - then) / 1000));
  if (secs < 45) return ar ? "الآن" : "now";
  const mins = Math.round(secs / 60);
  if (mins < 60) return ar ? `قبل ${mins} د` : `${mins}m`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return ar ? `قبل ${hrs} س` : `${hrs}h`;
  const days = Math.round(hrs / 24);
  return ar ? `قبل ${days} ي` : `${days}d`;
}

// Auto-grow a textarea to fit its content (Claude-style edit box), capped at
// maxPx then scroll. Adds the border delta (offsetHeight − clientHeight) so a
// box that fits its content never shows a spurious 1–2px scrollbar from the
// border-box height landing a hair short of scrollHeight (which excludes the
// border). Reset to "auto" first so deleting text shrinks the box back down.
function autoGrowTextarea(el: HTMLTextAreaElement, maxPx = 340) {
  el.style.height = "auto";
  const border = el.offsetHeight - el.clientHeight; // top+bottom border
  el.style.height = `${Math.min(el.scrollHeight + border, maxPx)}px`;
}

// Per-message action bar: a subtle, hover-revealed row of actions under each
// turn (Claude-style). Copy on every message; Edit on user turns; Regenerate
// on assistant turns. Edit/Regenerate truncate the transcript and re-run the
// send pipeline via the same custom-event channel the Retry button uses.
// `createdAt` (optional) drives a quiet relative timestamp; omit it and no
// timestamp renders (keeps every existing caller unchanged).
function MessageActions({
  text,
  locale,
  createdAt,
  onEdit,
  onRegenerate,
  richText = false,
}: {
  text: string;
  locale: Locale;
  createdAt?: number;
  onEdit?: () => void;
  onRegenerate?: () => void;
  // OUT-21: true for assistant answers so Copy writes a text/html markdown
  // rendering alongside text/plain. Omitted (false) for user turns, whose
  // content is plain typed text, not markdown worth re-rendering.
  richText?: boolean;
}) {
  const ar = locale === "ar";
  const [copied, setCopied] = useState(false);
  // Store the copy-confirmation timer so it can be cleared on unmount (the row
  // unmounts within 1.6s when Regenerate/Edit truncate the transcript) and
  // before re-arming — avoids a stray setState on an unmounted component.
  const copyTimer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(copyTimer.current), []);
  return (
    <div className="msg-actions" role="group" aria-label={ar ? "إجراءات الرسالة" : "Message actions"}>
      <button
        type="button"
        className="msg-act"
        aria-label={copied ? (ar ? "تم النسخ" : "Copied") : (ar ? "نسخ" : "Copy")}
        title={copied ? (ar ? "تم النسخ" : "Copied") : (ar ? "نسخ" : "Copy")}
        onClick={async () => {
          if (await copyText(text, richText)) {
            setCopied(true);
            clearTimeout(copyTimer.current);
            copyTimer.current = setTimeout(() => setCopied(false), 1600);
          }
        }}
      >
        {copied ? (
          <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
        ) : (
          <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>
        )}
      </button>
      {onEdit && (
        <button
          type="button"
          className="msg-act"
          aria-label={ar ? "تعديل" : "Edit"}
          title={ar ? "تعديل" : "Edit"}
          onClick={onEdit}
        >
          <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
        </button>
      )}
      {onRegenerate && (
        <button
          type="button"
          className="msg-act"
          aria-label={ar ? "إعادة التوليد" : "Regenerate"}
          title={ar ? "إعادة التوليد" : "Regenerate"}
          onClick={onRegenerate}
        >
          <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></svg>
        </button>
      )}
      {createdAt ? <MessageTimestamp createdAt={createdAt} ar={ar} /> : null}
    </div>
  );
}

// ─── Shared "now" ticker ─────────────────────────────────────────────────────
// A SINGLE module-level clock that all MessageTimestamp rows read via
// useSyncExternalStore. Previously every assistant turn mounted its own
// setInterval(…, 60000), so a long transcript (50–100+ turns) held 50–100
// independent live timers each poking the main thread once a minute. Here one
// interval runs only while at least one timestamp is subscribed, and ticks the
// shared value once a minute — every row re-derives its label from it, so the
// behavior (label refreshes ~once a minute) is identical while the timer count
// drops from N to 1.
let __nowValue = Date.now();
const __nowSubscribers = new Set<() => void>();
let __nowInterval: ReturnType<typeof setInterval> | null = null;
function subscribeNow(cb: () => void): () => void {
  __nowSubscribers.add(cb);
  if (__nowInterval === null) {
    __nowInterval = setInterval(() => {
      __nowValue = Date.now();
      for (const fn of __nowSubscribers) fn();
    }, 60000);
  }
  return () => {
    __nowSubscribers.delete(cb);
    if (__nowSubscribers.size === 0 && __nowInterval !== null) {
      clearInterval(__nowInterval);
      __nowInterval = null;
    }
  };
}
const getNowSnapshot = () => __nowValue;
// SSR snapshot must be stable across the server render (and is unused here since
// the timestamps only render in the client transcript), so reuse the same value.
const getNowServerSnapshot = () => __nowValue;

// MessageTimestamp — a quiet, hover-revealed relative time ("2m") for a turn.
// Reads the shared module-level ticker (one interval for the whole transcript)
// so the label stays roughly current without a transcript-wide re-render and
// without one timer per row. Lives inside the action bar so it shares its
// hover-reveal. Presentational only.
function MessageTimestamp({ createdAt, ar }: { createdAt: number; ar: boolean }) {
  const now = useSyncExternalStore(subscribeNow, getNowSnapshot, getNowServerSnapshot);
  return (
    <time className="msg-time" dateTime={new Date(createdAt).toISOString()}>
      {relativeTime(createdAt, now, ar)}
    </time>
  );
}

// UserBubble — a user turn's chip with a Phase-2 "Show more / عرض المزيد"
// clamp for very long messages (> ~6 lines / 480 chars). Short messages render
// exactly as before (no toggle, no wrapper change). The clamp is CSS-driven
// (max-height + line-clamp via the data-clamped attribute); the toggle just
// flips the state. Purely presentational — content is never mutated.
const USER_CLAMP_CHARS = 480;
const USER_CLAMP_LINES = 6;

// Cheap heuristic: does this user message look like pasted code rather than
// prose? Either it contains a fenced ``` block, OR it has >=2 lines that begin
// with a code-ish indent (4+ spaces or a tab). Such messages render in a
// monospace <pre> that scrolls horizontally instead of wrapping mid-token, so a
// pasted snippet / ASCII table keeps its shape (the proportional bubble font
// mangles indentation-sensitive code). Plain prose stays on the pre-wrap path.
function looksLikeCode(content: string): boolean {
  if (content.includes("```")) return true;
  const indented = content
    .split("\n")
    .filter((ln) => /^(\t| {4,})\S/.test(ln)).length;
  return indented >= 2;
}

// Memoized: a settled user bubble takes only primitive props (content/locale),
// so React.memo lets it skip re-rendering on every streamed token of the active
// turn (the transcript's messages.map re-runs each delta because `messages`
// identity changes). Behavior is unchanged.
const UserBubble = memo(function UserBubble({ content, locale }: { content: string; locale: Locale }) {
  const ar = locale === "ar";
  // Hooks must run unconditionally (rules-of-hooks): declare clamp state before
  // any of the early returns below (code path / short path).
  const [expanded, setExpanded] = useState(false);

  // Code-ish messages: always render verbatim in a monospace, horizontally
  // scrolling block (kept LTR — code/commands read left-to-right even for an
  // Arabic user). Styled inline via design-system variables so it needs no new
  // CSS selector. No line-clamp here: clamping with -webkit-box would hide the
  // tail of a snippet and break the horizontal-scroll affordance.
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
  const isLong =
    content.length > USER_CLAMP_CHARS ||
    content.split("\n").length > USER_CLAMP_LINES;
  if (!isLong) {
    return <div className="msg msg-user" dir="auto">{content}</div>;
  }
  return (
    <div className="msg msg-user msg-user-clampable" dir="auto">
      {/* dir="auto" on the INNER text box (not just the outer wrapper) so the
          clamped preview resolves its paragraph direction from its own content.
          Switching this box to display:-webkit-box for the line-clamp changes the
          bidi formatting context, so without its own dir a clamped Arabic (or
          mixed) message could mis-align RTL vs the unclamped/short bubble. */}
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

// Per-turn version switcher (‹ N/M ›) shown when a turn has sibling branches
// (created by editing or regenerating). The arrows re-point the chat's active
// leaf to the deepest leaf of the previous/next sibling. Disabled at the ends.
// Forced LTR so the "N/M" reads consistently on Arabic pages.
// Memoized: its props are a stable BranchNavInfo (re-created only when the tree
// changes, not per streamed token), a stable onSwitch callback, and primitives,
// so React.memo lets it skip re-rendering during streaming. Behavior unchanged.
const BranchNav = memo(function BranchNav({
  info,
  onSwitch,
  ar,
  align,
}: {
  info: BranchNavInfo;
  onSwitch?: (leafId: string) => void;
  ar: boolean;
  align: "user" | "assistant";
}) {
  return (
    <div
      className={`branch-nav branch-nav-${align}`}
      dir="ltr"
      role="group"
      aria-label={ar ? "إصدارات الرسالة" : "Message versions"}
    >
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

// TranscriptStatus — the ONE aria-live region for the whole transcript. Visually
// hidden; announces only COARSE phase changes ("Generating answer…" the moment
// the first token lands, "Answer complete" once the turn settles) instead of
// the old role=log/aria-live=polite on the transcript ancestor, which re-fired
// on every ~120ms streamed delta (the growing answer text got re-announced in
// full, repeatedly — the worst a11y defect in answer output). Derives its own
// phase from `messages`/`sending` and only WRITES the live text on a genuine
// transition, so a screen reader hears each phase once.
function TranscriptStatus({
  messages,
  sending,
  locale,
}: {
  messages: ChatMessage[];
  sending: boolean;
  locale: Locale;
}) {
  const ar = locale === "ar";
  const last = messages[messages.length - 1];
  // Phase, derived purely from message shape (not raw content length) so it's
  // stable across the throttled re-parses that already gate AssistantMessage.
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
  // First token arriving mid-stream (loading → generating) — announce once.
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

function Transcript({
  messages,
  chatId,
  setMessages,
  locale,
  sending = false,
  tree = null,
  branchNav = null,
  onSwitchBranch,
}: {
  messages: ChatMessage[];
  chatId: string;
  setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  locale: Locale;
  // True while a turn is streaming. The last assistant bubble is the one being
  // streamed into (unless a loading row still trails it); pass done={false} to
  // that bubble so AssistantMessage suppresses the "Open in Canvas" button on a
  // half-streamed fence. Optional/defaults false so prior behaviour is kept.
  sending?: boolean;
  // Conversation branching (all optional). `tree` is the full message tree for
  // resolving the server parent of an edited/regenerated turn; `branchNav` maps
  // a message id → its < N/M > switcher state; onSwitchBranch re-points the
  // active leaf to another branch.
  tree?: ChatTree | null;
  branchNav?: Map<string, BranchNavInfo> | null;
  onSwitchBranch?: (leafId: string) => void;
}) {
  // Round 24 fix: read useUI here too so s.generating doesn't crash
  // at runtime (Transcript is a sibling component to Dashboard's
  // render, not a child — useUI in Dashboard doesn't pass `s` down).
  const { s } = useUI();
  const endRef = useRef<HTMLDivElement>(null);
  // Which user message is currently being edited inline (id), and the working
  // draft text. On Save we truncate the transcript after this message and
  // re-send the edited text through the existing send pipeline.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  // Phase-2: presentational "scroll to latest" pill. True when the user has
  // scrolled up far enough that the latest message is out of view (especially
  // mid-stream). Purely additive — it shadows the same scroll position the
  // autofollow lock reads, but never feeds back into the streaming pipeline.
  const [showScrollPill, setShowScrollPill] = useState(false);
  // Phase-2: first-seen client timestamp per message id, for the hover-revealed
  // relative time. ChatMessage carries no createdAt and we must not touch the
  // streaming insert logic, so we stamp the moment a row first renders. Loaded
  // history rows get "now" on open — acceptable for a relative "Nm" affordance.
  const seenAtRef = useRef<Map<string, number>>(new Map());
  const stampOf = (id: string): number => {
    const m = seenAtRef.current;
    let t = m.get(id);
    if (t == null) { t = Date.now(); m.set(id, t); }
    return t;
  };
  const ar = locale === "ar";

  // Index of the assistant bubble currently being streamed into: the last
  // assistant row, UNLESS a loading row trails it (first token not yet flushed).
  // Mirrors ProjectChat.tsx:587-593. Only this bubble gets done={false} below so
  // the "Open in Canvas" button is suppressed on the half-streamed fence; every
  // earlier bubble is settled and keeps the default done=true.
  const lastAssistantIdx = (() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "assistant") return i;
      if (messages[i].role === "loading") return -1;
    }
    return -1;
  })();

  // Hand the (re)send off to the Composer's send() via the same custom-event
  // channel the Retry button uses (sendRef there always points at the latest
  // send closure). Deferred a frame so the truncation setMessages commits first
  // — send() reads the current `messages` for prior context. `opts` carries the
  // branch instructions (absent = a normal turn).
  function dispatchRetry(prompt: string, opts?: SendOpts) {
    if (typeof window === "undefined") return;
    requestAnimationFrame(() =>
      window.dispatchEvent(new CustomEvent("aiworkspace:retry", { detail: { prompt, opts } })),
    );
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
      // Full-history paging (allMessages) so a >500-row chat resolves the edited
      // turn's true parent from the COMPLETE path rather than indexing into a
      // window that's missing its head (which would mis-parent the branch).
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
      // the correct user turn even on a >500-row chat whose newest page omits the
      // conversation head.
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
  // fresh answer, then reloads the tree so the switcher appears. Anonymous chats
  // (no chatId) keep the old truncate-and-resend (nothing to persist a branch in).
  async function submitEdit(messageId: string) {
    const text = editDraft.trim();
    if (!text) return;
    setEditingId(null);
    const idx = messages.findIndex((m) => m.id === messageId);
    if (idx === -1) return;
    if (!chatId) {
      setMessages((cur) => cur.slice(0, idx));
      dispatchRetry(text);
      return;
    }
    const parent = await resolveServerParent(idx);
    setMessages((cur) => cur.slice(0, idx));
    dispatchRetry(text, parent.root ? { rootBranch: true } : { parentId: parent.parentId ?? undefined });
  }

  // Regenerate an ASSISTANT turn: fork a NEW assistant sibling under the same
  // user turn (the old answer stays as a version). Keep the user turn visible,
  // drop the old assistant, and hand off in regen mode so send() appends only the
  // new assistant (no duplicate user turn). Anonymous chats fall back to the old
  // re-send. If the user-parent id can't be resolved, also fall back.
  async function regenerate(assistantId: string) {
    const idx = messages.findIndex((m) => m.id === assistantId);
    if (idx === -1) return;
    let u = idx - 1;
    while (u >= 0 && messages[u].role !== "user") u--;
    if (u < 0) return;
    const um = messages[u];
    const prompt = um.role === "user" ? um.content : "";
    if (!prompt) return;
    if (!chatId) {
      setMessages((cur) => cur.slice(0, u));
      dispatchRetry(prompt);
      return;
    }
    const userServerId = await resolveUserServerId(u);
    if (!userServerId) {
      setMessages((cur) => cur.slice(0, u));
      dispatchRetry(prompt);
      return;
    }
    setMessages((cur) => cur.slice(0, u + 1)); // keep the user turn, drop the old answer
    dispatchRetry(prompt, { regen: { userParentId: userServerId } });
  }

  // Track whether the user has manually scrolled away from the bottom. When
  // they have, we stop auto-following the stream — yanking the viewport on
  // every delta while they're reading earlier output is the single biggest
  // chat-UX irritant we had. The threshold is generous (120px) so a small
  // overshoot from inertial scrolling doesn't lose the autofollow lock.
  const stickToBottomRef = useRef(true);
  useEffect(() => {
    // The scrolling area is .stage-inner now that the composer was lifted
    // out of it (see <section className="stage">…</section> structure).
    // We watch its scroll position to decide whether to stick the view to
    // the bottom as new tokens stream in.
    const scroller = endRef.current?.closest(".stage-inner") as HTMLElement | null;
    if (!scroller) return;
    function onScroll() {
      if (!scroller) return;
      const distFromBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
      stickToBottomRef.current = distFromBottom < 120;
      // Phase-2: reveal the "scroll to latest" pill once the latest message is
      // comfortably out of view. Threshold is larger than the autofollow one so
      // the pill doesn't flicker on/off around the lock boundary.
      setShowScrollPill(distFromBottom > 240);
    }
    // Re-pin to the latest message when the viewport shrinks/changes — most
    // importantly when the mobile soft keyboard opens (visualViewport resize)
    // or the window is resized while parked at the tail. The stage is 100dvh,
    // so without this the bottom-most answer hides behind the keyboard/composer
    // because no 'scroll' event fires on a viewport resize.
    function onResize() {
      if (!stickToBottomRef.current) return;
      endRef.current?.scrollIntoView({ behavior: "auto", block: "end" });
    }
    scroller.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    const vv = window.visualViewport;
    vv?.addEventListener("resize", onResize);
    vv?.addEventListener("scroll", onResize);
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      vv?.removeEventListener("resize", onResize);
      vv?.removeEventListener("scroll", onResize);
    };
  }, []);
  // The transcript DOM node persists across chat switches (it never unmounts),
  // so its scroll position and stickToBottomRef carry over from the previous
  // chat. Re-arm the autofollow and pin to the latest message whenever the
  // chat changes, otherwise a newly-opened chat renders at the old offset.
  useLayoutEffect(() => {
    stickToBottomRef.current = true;
    endRef.current?.scrollIntoView({ block: "end" });
  }, [chatId]);
  useLayoutEffect(() => {
    if (!stickToBottomRef.current) return;
    // Instant follow while streaming. A smooth animation fired on every
    // coalesced delta stacks up and makes the chat visibly jump/scroll on its
    // own — "auto" keeps the latest line pinned without the jank.
    endRef.current?.scrollIntoView({ behavior: "auto", block: "end" });
  }, [messages]);

  // Phase-2: clicking the pill smooth-scrolls to the latest message and re-arms
  // the autofollow lock so the stream keeps the view pinned afterwards.
  function scrollToLatest() {
    stickToBottomRef.current = true;
    setShowScrollPill(false);
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }

  return (
    <div className="transcript">
      {/* A11y: the log used to carry role="log" aria-live="polite" — an ancestor
          of a subtree that re-parses ~8x/sec while a turn streams, so NVDA/JAWS/
          VoiceOver re-announced the whole growing answer on every delta. Replace
          the live region entirely with ONE visually-hidden status announcer that
          only speaks coarse phase changes (see TranscriptStatus below); the
          transcript itself is now silent to assistive tech during streaming. */}
      <TranscriptStatus messages={messages} sending={sending} locale={locale} />
      {messages.map((m, i) => {
        if (m.role === "loading") {
          return (
            <div key={m.id} className="msg msg-assistant msg-loading" role="status">
              {/* WOW-30 — the signature star mark (icons.tsx I.star) promoted
                  to the brand loader, replacing the flat per-OS PNG. Spins +
                  breathes so the wait itself carries the brand identity. */}
              <span className="msg-loading-mark brand-star-load" aria-hidden="true">{I.star}</span>
              {/* Three-dot wave so the user sees a heartbeat while the
                  retrieval + first-token phases run. The pulse on the mark
                  alone wasn't visible enough on light theme. */}
              <span className="msg-loading-dots" aria-hidden="true">
                <span /><span /><span />
              </span>
              {/* Contextual hint (e.g. "Searching the web…") so the wait isn't a
                  silent, identical spinner for every kind of work. The visible
                  hint only renders when set; always emit a real text node for AT
                  (an aria-label on the non-interactive dots span is dropped by
                  most screen readers, and Fast mode has no visible hint at all),
                  so the pre-first-token wait is never silent. */}
              {m.hint
                ? <span className="msg-loading-hint">{m.hint}</span>
                : (
                  // Visually hidden (inline clip — no CSS class dependency) so
                  // Fast mode keeps its minimal spinner look while AT still gets
                  // a spoken "Generating…" status during the first-token wait.
                  <span
                    style={{
                      position: "absolute",
                      width: 1,
                      height: 1,
                      padding: 0,
                      margin: -1,
                      overflow: "hidden",
                      clip: "rect(0 0 0 0)",
                      whiteSpace: "nowrap",
                      border: 0,
                    }}
                  >
                    {s.generating}
                  </span>
                )}
            </div>
          );
        }
        if (m.role === "user") {
          const editing = editingId === m.id;
          return (
            <div key={m.id} className="msg-group msg-group-user">
              <div className={`msg-row msg-row-user${editing ? " msg-row-editing" : ""}`}>
                {editing ? (
                  // Inline edit: the bubble becomes a textarea with Save/Cancel.
                  <div className="msg-edit" dir="auto">
                    <textarea
                      className="msg-edit-ta"
                      value={editDraft}
                      autoFocus
                      dir="auto"
                      aria-label={ar ? "تعديل الرسالة" : "Edit message"}
                      // Auto-grow to fit content (Claude-style): size to scrollHeight
                      // on mount/value change and on input, capped by the CSS max-height.
                      ref={(el) => { if (el) autoGrowTextarea(el); }}
                      onChange={(e) => {
                        setEditDraft(e.target.value);
                        autoGrowTextarea(e.currentTarget);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") { e.preventDefault(); setEditingId(null); }
                        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submitEdit(m.id); }
                      }}
                    />
                    <div className="msg-edit-actions">
                      <button type="button" className="msg-edit-cancel" onClick={() => setEditingId(null)}>
                        {ar ? "إلغاء" : "Cancel"}
                      </button>
                      <button type="button" className="msg-edit-save" onClick={() => submitEdit(m.id)} disabled={!editDraft.trim()}>
                        {ar ? "حفظ" : "Save"}
                      </button>
                    </div>
                  </div>
                ) : (
                  // dir="auto" so an Arabic chip flows RTL even on an
                  // English page, and vice versa. UserBubble clamps very long
                  // messages behind a Show more / عرض المزيد toggle.
                  <UserBubble content={m.content} locale={locale} />
                )}
              </div>
              {!editing && (
                <MessageActions
                  text={m.content}
                  locale={locale}
                  createdAt={m.createdAt ?? stampOf(m.id)}
                  onEdit={() => { setEditDraft(m.content); setEditingId(m.id); }}
                />
              )}
              {!editing && branchNav?.get(m.id) ? (
                <BranchNav info={branchNav.get(m.id)!} onSwitch={onSwitchBranch} ar={ar} align="user" />
              ) : null}
            </div>
          );
        }
        return (
          <div
            key={m.id}
            className="msg-group msg-group-assistant"
            // Mark failed/synthetic fallback turns (SSE error, network error,
            // "No response") so they can be styled as a quiet error notice rather
            // than reading like a real answer that happens to start with "⚠".
            // The CSS treatment (muted ink + start-side accent border on the
            // .md-body) lives in dashboard.css; the attribute is harmless without
            // it. dir is left to AssistantMessage's md-body (dir="auto") so an
            // Arabic fallback still flows RTL.
            data-failed={m.failed ? "true" : undefined}
          >
            <AssistantMessage
              content={m.content}
              citations={m.citations}
              reasoning={m.reasoning}
              sources={m.sources}
              searches={m.searches}
              done={!(sending && i === lastAssistantIdx)}
            />
            {m.failed ? (
              <button
                type="button"
                className="retry-btn"
                aria-label={s.retry}
                onClick={() => {
                  // Truncate BEFORE re-sending: drop the failed assistant turn
                  // AND its originating user row so send()'s optimistic push
                  // re-adds exactly one user turn (mirrors regenerate()'s
                  // no-branch path). Without this the transcript renders the
                  // user message twice and the request body carries two
                  // consecutive user turns, which providers 400.
                  let u = i - 1;
                  while (u >= 0 && messages[u].role !== "user") u--;
                  const cut = u >= 0 ? u : i;
                  setMessages((cur) => cur.slice(0, cut));
                  dispatchRetry(m.failed!.prompt);
                }}
              >
                <span aria-hidden="true">↻</span> {s.retry}
              </button>
            ) : (
              m.content ? (
                <MessageActions
                  text={m.content}
                  locale={locale}
                  createdAt={m.createdAt ?? stampOf(m.id)}
                  onRegenerate={() => regenerate(m.id)}
                  richText
                />
              ) : null
            )}
            {!m.failed && branchNav?.get(m.id) ? (
              <BranchNav info={branchNav.get(m.id)!} onSwitch={onSwitchBranch} ar={ar} align="assistant" />
            ) : null}
          </div>
        );
      })}
      <div ref={endRef} aria-hidden="true" />
      {/* Phase-2: floating "scroll to latest" pill. Sticky inside the transcript
          column so it parks just above the docked composer, centered on the
          reading measure. Hidden (not unmounted) when already at the bottom so
          the fade transition can play. Does not affect the streaming pipeline —
          it only reads scroll position and re-arms the existing autofollow. */}
      <button
        type="button"
        className="scroll-pill"
        data-show={showScrollPill}
        aria-hidden={!showScrollPill}
        tabIndex={showScrollPill ? 0 : -1}
        onClick={scrollToLatest}
        aria-label={ar ? "التمرير إلى الأسفل" : "Scroll to latest"}
        title={ar ? "التمرير إلى الأسفل" : "Scroll to latest"}
      >
        <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor"
             strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 5v14" />
          <path d="m19 12-7 7-7-7" />
        </svg>
      </button>
    </div>
  );
}

// ─── Selection → quote/reply ────────────────────────────────────────────────
// When the user selects text inside an assistant answer (.msg-assistant), a
// small floating "Reply / اقتبس" button appears just above the selection.
// Clicking it inserts the selection as a Markdown blockquote ("> …") into the
// composer draft and focuses it. Dismisses when the selection clears. Purely
// additive: it only reads the DOM Selection and calls the existing draft
// setter + textarea focus — it never touches the streaming pipeline.
function SelectionQuote({
  locale,
  onQuote,
}: {
  locale: Locale;
  onQuote: (text: string) => void;
}) {
  const ar = locale === "ar";
  const [box, setBox] = useState<{ top: number; left: number; text: string } | null>(null);
  // Keep the latest quotable selection so the button's onMouseDown (which fires
  // before the click would otherwise collapse the selection) can use it.
  const pendingRef = useRef<string>("");

  useEffect(() => {
    function readSelection() {
      const sel = typeof window !== "undefined" ? window.getSelection() : null;
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
        setBox(null);
        pendingRef.current = "";
        return;
      }
      const text = sel.toString().trim();
      if (!text) { setBox(null); pendingRef.current = ""; return; }
      // Only offer the affordance for selections that live inside an assistant
      // answer — not user chips, not the composer, not the sidebar.
      const anchor = sel.anchorNode;
      const host = anchor && (anchor.nodeType === 1 ? (anchor as Element) : anchor.parentElement);
      const inAssistant = host?.closest?.(".msg-assistant");
      if (!inAssistant) { setBox(null); pendingRef.current = ""; return; }
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      // A zero-size rect is a dismissal like every other guard above — clear the
      // prior box + pendingRef instead of a bare return, otherwise a stale button
      // lingers at old coordinates and a later click quotes the previous text.
      if (!rect || (rect.width === 0 && rect.height === 0)) { setBox(null); pendingRef.current = ""; return; }
      pendingRef.current = text;
      // Position above the selection's end; clamp into the viewport.
      const top = Math.max(8, rect.top - 40);
      const left = Math.min(window.innerWidth - 96, Math.max(8, rect.left + rect.width / 2 - 40));
      setBox({ top, left, text });
    }
    // The button is position:fixed and positioned once from viewport
    // coordinates; no scroll event re-fires selectionchange, so a selection that
    // survives a scroll would leave the button pinned to a stale viewport spot
    // (and overlapping the composer). Dismiss it on scroll/resize — the minimal
    // safe fix (repositioning would be heavier and isn't needed for correctness).
    function dismiss() {
      setBox(null);
      pendingRef.current = "";
    }
    const scroller = typeof document !== "undefined"
      ? (document.querySelector(".stage-inner") as HTMLElement | null)
      : null;
    // selectionchange fires continuously while dragging; mouseup/keyup settle it.
    document.addEventListener("selectionchange", readSelection);
    document.addEventListener("mouseup", readSelection);
    document.addEventListener("keyup", readSelection);
    scroller?.addEventListener("scroll", dismiss, { passive: true });
    window.addEventListener("resize", dismiss);
    return () => {
      document.removeEventListener("selectionchange", readSelection);
      document.removeEventListener("mouseup", readSelection);
      document.removeEventListener("keyup", readSelection);
      scroller?.removeEventListener("scroll", dismiss);
      window.removeEventListener("resize", dismiss);
    };
  }, []);

  if (!box) return null;
  return (
    <button
      type="button"
      className="sel-quote"
      style={{ top: box.top, left: box.left }}
      // mousedown (not click) so the button acts BEFORE the browser collapses
      // the selection on the press; preventDefault keeps the selection intact.
      onMouseDown={(e) => {
        e.preventDefault();
        const text = pendingRef.current || box.text;
        if (text) onQuote(text);
        // Collapse the selection so the button doesn't immediately re-appear on
        // the next selectionchange, and hide it now.
        try { window.getSelection()?.removeAllRanges(); } catch { /* noop */ }
        pendingRef.current = "";
        setBox(null);
      }}
      // Keyboard / AT path: Enter/Space on a focused button dispatch a click
      // (NOT mousedown), so the mouse-only handler above leaves the affordance
      // dead to keyboard users (WCAG 2.1.1). Reuse the captured pendingRef/box
      // text here. On a mouse press onMouseDown already setBox(null) (unmounting
      // the button) before the synthetic click, so this doesn't double-fire.
      onClick={() => {
        const text = pendingRef.current || box?.text;
        if (text) onQuote(text);
        try { window.getSelection()?.removeAllRanges(); } catch { /* noop */ }
        pendingRef.current = "";
        setBox(null);
      }}
      aria-label={ar ? "اقتبس في الرد" : "Quote in reply"}
      title={ar ? "اقتبس في الرد" : "Quote in reply"}
    >
      <svg viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {/* Speech-quote glyph: a rounded quote bubble + a small reply arrow. */}
        <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
      </svg>
      <span>{ar ? "اقتبس" : "Reply"}</span>
    </button>
  );
}

// ─── Composer ────────────────────────────────────────────────────────────────
// Memoized so a streamed-token re-render of DashboardInner (which calls
// setMessages on every delta) does NOT re-render the whole composer subtree. Its
// props are now all referentially stable across a stream: the live `messages`
// array (which changes per token) was replaced by a stable getMessages() the
// send() closure reads on demand; the remaining props (s/locale/anon/plan/
// authLoading/chatId/sending + the stable setters) only change on genuine state
// changes, not per token. Behavior is identical — send() still reads the latest
// transcript, just via getMessages() instead of a render prop.
const Composer = memo(function Composer({
  s, locale, anon, plan, authLoading,
  getMessages, setMessages,
  chatId, setChatId,
  sending, setSending,
}: {
  s: LocaleStrings;
  locale: Locale;
  anon: boolean;
  plan?: string;
  authLoading: boolean;
  // Stable getter for the live transcript (see DashboardInner's messagesRef).
  // send() calls it to read the latest messages without re-rendering per token.
  getMessages: () => ChatMessage[];
  setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  chatId: string;
  setChatId: (id: string) => void;
  // Lifted into DashboardInner so the sibling Transcript can read it (see the
  // "Open in Canvas" streaming guard). The Composer still owns the send pipeline
  // that flips it true/false.
  sending: boolean;
  setSending: React.Dispatch<React.SetStateAction<boolean>>;
}) {
  // Persisted prefs (model + mode) and in-memory session (draft, active
  // connectors / project) come from the shared store so they survive
  // navigation to /mcps, /projects, etc. and back.
  const { model, mode } = usePrefs();
  const { draftText, activeSpaceId: activeProjectId } = useSession();
  const value = draftText;
  const setValue = session.setDraftText;
  // Live mirror of the draft. The `value` captured in send()'s closure is the
  // text as it was at send time and never updates (setValue("") clears the
  // store but not the local const), so the failure-restore guard must read
  // this ref to see the CURRENT composer contents. useSyncExternalStore
  // re-renders on every setDraftText, keeping this in sync.
  const draftRef = useRef(value);
  draftRef.current = value;
  const setModel = prefs.setModel;
  const setActiveProjectId = session.setActiveSpaceId;
  // `mode` comes from the persisted prefs store (Fast / Deep / Cited).
  // Backend reads it via the chat request body — see send() below.

  const [addOpen, setAddOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [webSearch, setWebSearch] = useState(false);
  const [deepResearch, setDeepResearch] = useState(false);
  const voice = useDictation(setValue, () => value, locale === "ar" ? "ar-SA" : "en-US", () => toast.error(s.voiceUnsupported));
  // `sending` / `setSending` are now lifted into DashboardInner (props) so the
  // Transcript can suppress the streaming "Open in Canvas" button.
  const [uploading, setUploading] = useState(false);
  // Visible attachment chips in the composer (filename + spinner/error + ×),
  // so a picked/pasted file reads as "in the prompt box" like Claude. Each
  // chip tracks its own upload lifecycle; the project upload still happens via
  // uploadFiles() below. `projectFileId`/`projectId` are filled once the upload
  // resolves so the × can best-effort detach the file from its Project too.
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  // Inline note shown when adding an image auto-switches the active model to a
  // vision-capable one ("Switched to a vision model"). Cleared on next send /
  // when the user changes the model themselves; purely advisory.
  const [visionNote, setVisionNote] = useState(false);
  const [userProjects, setUserProjects] = useState<Project[]>([]);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const composerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // The two popover triggers — captured so Escape can restore focus to the
  // trigger that opened the menu (otherwise focus drops to <body>, a keyboard
  // dead-end on the two primary composer controls).
  const addTriggerRef = useRef<HTMLButtonElement>(null);
  const modelTriggerRef = useRef<HTMLButtonElement>(null);

  // AbortController of the currently-streaming chat fetch. Switching chats
  // (or unmounting) aborts the previous stream so tokens don't keep
  // arriving and writing into stale React state.
  const streamAbortRef = useRef<AbortController | null>(null);
  // Synchronous re-entrancy lock — `sending` state lags a render behind, so a
  // fast double Enter/click could fire send() twice before it flips.
  const sendLockRef = useRef(false);
  // Synchronous guard around the on-the-fly "Quick uploads" project creation.
  // Two overlapping uploads both seeing an empty activeProjectId (the closure
  // value lags the store) would otherwise each create a duplicate project.
  const projectCreateLockRef = useRef(false);
  // Holds the in-flight streamed answer so a page refresh / tab close mid-stream
  // can persist it via a pagehide beacon (the async append can't finish during
  // unload). Set as tokens flush; cleared when the turn settles.
  const inflightRef = useRef<{
    chatId: string;
    content: string;
    citations: Citation[];
    // Optional provenance so a mid-stream pagehide beacon restores the Thinking
    // block / Sources rail / search-activity for the interrupted turn (the normal
    // append persists these under `meta`; the beacon used to drop them).
    reasoning?: string;
    sources?: WebSource[];
    searches?: WebSearchStep[];
  } | null>(null);
  // Mirror of chatId in a ref so the in-flight SSE loop can detect a
  // chat switch without taking a dependency on state and re-creating the
  // closure on every change.
  const activeChatIdRef = useRef<string>(chatId);
  // Monotonic per-send token. Bumped ONLY on a real user chat-switch (the block
  // below), never on the internal setChatId(created.id) of a brand-new chat.
  // Each send captures the current value and renders only while it's unchanged.
  // This replaces the fragile chatId-equality flush guard that could spuriously
  // drop EVERY render — leaving the loader stuck on "Generating" forever while
  // the answer still streamed + persisted server-side (visible only after a hard
  // refresh). The token never mismatches for new / persisted / anon chats; it
  // only invalidates a stream when the user navigates to a different chat.
  const sendSeqRef = useRef(0);
  useEffect(() => {
    if (activeChatIdRef.current && activeChatIdRef.current !== chatId) {
      sendSeqRef.current++;
      streamAbortRef.current?.abort();
      streamAbortRef.current = null;
      // Drop the in-flight beacon snapshot too: it holds chat A's last-flushed
      // PARTIAL content keyed to A's id. Without this, switching A→B and then
      // closing the tab before the aborted reader settles (which clears the ref
      // in send()'s finally) would beacon A's truncated answer as if complete.
      inflightRef.current = null;
    }
    activeChatIdRef.current = chatId;
  }, [chatId]);
  // Composer is a stable sibling of the transcript — it is NOT unmounted on a
  // chat switch, so these per-turn mode toggles would otherwise carry over from
  // chat A into chat B (a user could unknowingly run an agent/web turn in a chat
  // where they never enabled it). Reset them on a genuine switch BETWEEN two
  // established chats. Critically, do NOT reset on the "" → newId transition that
  // fires when the first turn of a brand-new chat lazily creates its row mid-send
  // (that would yank the toggle off right after the user enabled it for the chat
  // they're actively in).
  // Set to the just-created chat id in send() immediately before setChatId, so
  // the reset effect below can tell the "" → createdId first-turn promotion (do
  // NOT reset — the user just enabled the toggle for the chat they're in) apart
  // from a genuine chat-context change (DO reset).
  const justCreatedRef = useRef<string>("");
  const prevChatIdRef = useRef(chatId);
  useEffect(() => {
    const prev = prevChatIdRef.current;
    prevChatIdRef.current = chatId;
    if (prev === chatId) return;
    // Skip the brand-new-chat promotion ("" → created.id) that send() performs
    // mid-stream; that must not yank a toggle the user just turned on.
    if (chatId && chatId === justCreatedRef.current) {
      justCreatedRef.current = "";
      return;
    }
    // Every other context change — 'New' (chatId → ''), opening an existing chat
    // from the empty home (prev ''), or switching between two chats — resets the
    // per-turn toggles so they never leak across chats. Idempotent no-ops when
    // already off.
    setWebSearch(false);
    setDeepResearch(false);
  }, [chatId]);
  // Abort on unmount.
  useEffect(() => () => { streamAbortRef.current?.abort(); }, []);

  // Live mirror of attachments so the unmount cleanup can revoke any image
  // thumbnail object-URLs still in state (avoids leaking blob: URLs when the
  // composer unmounts with images queued but unsent).
  const attachmentsRef = useRef<Attachment[]>(attachments);
  attachmentsRef.current = attachments;
  useEffect(
    () => () => {
      for (const a of attachmentsRef.current) {
        if (a.previewUrl) {
          try { URL.revokeObjectURL(a.previewUrl); } catch { /* noop */ }
        }
      }
    },
    [],
  );

  // Persist an in-flight streamed answer if the tab is refreshed/closed mid-
  // stream — the normal async append can't complete during unload, so beacon it.
  useEffect(() => {
    const persist = () => {
      const f = inflightRef.current;
      if (!f || !f.chatId || !f.content) return;
      try {
        // Include the provenance under `meta` (mirroring the normal append) when
        // any is present, so a restored chat keeps the Thinking block / Sources
        // rail / search-activity for the interrupted turn instead of bare text.
        const hasMeta = !!(f.reasoning || (f.sources && f.sources.length) || (f.searches && f.searches.length));
        const payload: Record<string, unknown> = { role: "assistant", content: f.content, citations: f.citations };
        if (hasMeta) {
          payload.meta = { reasoning: f.reasoning || undefined, sources: f.sources, searches: f.searches };
        }
        navigator.sendBeacon(
          `/api/backend/api/chats/${encodeURIComponent(f.chatId)}/messages`,
          new Blob([JSON.stringify(payload)], { type: "application/json" }),
        );
      } catch { /* best-effort */ }
      inflightRef.current = null;
    };
    window.addEventListener("pagehide", persist);
    return () => window.removeEventListener("pagehide", persist);
  }, []);

  // Retry affordance: a failed assistant turn renders a Retry button that
  // dispatches aiworkspace:retry with the original prompt; re-send it (via a ref
  // so the listener always calls the latest send closure).
  const sendRef = useRef<(t?: string, opts?: SendOpts) => void>(() => {});
  useEffect(() => {
    const onRetry = (e: Event) => {
      const detail = (e as CustomEvent).detail as { prompt?: unknown; opts?: SendOpts } | undefined;
      const prompt = detail?.prompt;
      // opts carries branch instructions from the edit/regenerate handlers
      // (absent on a plain failed-turn Retry → normal send path).
      if (typeof prompt === "string" && prompt) sendRef.current(prompt, detail?.opts);
    };
    window.addEventListener("aiworkspace:retry", onRetry as EventListener);
    return () => window.removeEventListener("aiworkspace:retry", onRetry as EventListener);
  }, []);

  // Stop the in-flight chat/agent stream (the composer's send button flips to a
  // Stop control while sending). Aborting triggers send()'s AbortError path,
  // which drops the loading row; we also clear sending for instant feedback.
  function stop() {
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
    setSending(false);
    // Release the synchronous re-entrancy lock immediately. The aborted send's
    // finally (which normally clears it) only runs a tick later after the
    // reader.read() rejects, so without this a fast Stop-then-resend (the button
    // already shows "Send") would be silently dropped by the lock guard in send().
    sendLockRef.current = false;
    // Don't let a Stop leave a partial snapshot that a subsequent pagehide could
    // beacon as a finished answer.
    inflightRef.current = null;
  }

  // Click handler for the "Add file or folder" popover row. Opens the OS
  // file picker; onFilesChosen does the actual upload + project attach.
  function openFilePicker() {
    setAddOpen(false);
    fileInputRef.current?.click();
  }

  // Upload every chosen file to a Project and pin that project as the active
  // chat context. If no project is active yet we create a "Quick uploads"
  // project on the fly so the user doesn't have to detour through /projects.
  // Shared by BOTH the hidden <input> onChange AND the textarea paste handler
  // so picked files and pasted files/screenshots take the identical path.
  // Each file shows a removable chip in the composer that flips from
  // "uploading…" to done/failed as its individual upload settles.
  async function uploadFiles(files: File[]) {
    if (files.length === 0) return;
    // Split by type: IMAGES become vision input (downscaled + base64, NOT
    // uploaded to a Project); everything else keeps the original Project-upload
    // path below. This is the only branch — a pasted screenshot and a picked
    // image file both arrive here and take the image path identically.
    const imageFiles = files.filter((f) => f.type.startsWith("image/"));
    const docFiles = files.filter((f) => !f.type.startsWith("image/"));
    if (imageFiles.length) void addImageAttachments(imageFiles);
    files = docFiles;
    if (files.length === 0) return;
    // One chip per file, each carrying a stable id so its upload result can be
    // routed back to the exact chip (filenames can collide).
    const items = files.map((f) => ({
      chipId: `att-${newId()}`,
      file: f,
    }));
    setAttachments((cur) => [
      ...cur,
      ...items.map(({ chipId, file }) => ({
        id: chipId,
        name: file.name || (file.type.startsWith("image/") ? "image" : "file"),
        mime: file.type || "",
        uploading: true,
      })),
    ]);
    setUploading(true);
    try {
      let targetProjectId = activeProjectId;
      if (!targetProjectId) {
        // Serialize the auto-create: if a prior invocation is already creating
        // the project, don't fire a second create() that would duplicate it.
        if (projectCreateLockRef.current) {
          throw new Error("A project is already being created. Try again in a moment.");
        }
        projectCreateLockRef.current = true;
        try {
          const created = await projectsApi.create({
            name: files[0].name.replace(/\.[^.]+$/, "") || "Quick uploads",
            description: "",
            icon: "📎",
            instructions: "",
          });
          setUserProjects((cur) => [created, ...cur]);
          targetProjectId = created.id;
          session.setActiveSpaceId(created.id);
        } finally {
          projectCreateLockRef.current = false;
        }
      }
      // Upload in parallel with a concurrency cap; tolerate per-file
      // failures so a single bad PDF doesn't abort the whole batch.
      // Without the cap a user dragging 1000 files would fan out 1000
      // simultaneous 10 MB uploads (10 GB in flight) and OOM the
      // browser before the backend's per-file limit even kicks in.
      const concurrency = 4;
      const queue = items.slice();
      const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
        while (queue.length) {
          const it = queue.shift();
          if (!it) break;
          try {
            const sf = await projectsApi.upload(targetProjectId!, it.file);
            // Mark this chip done + record the Project file id so the × can
            // best-effort detach it from the project too.
            setAttachments((cur) =>
              cur.map((a) =>
                a.id === it.chipId
                  ? { ...a, uploading: false, projectFileId: sf.id, projectId: targetProjectId! }
                  : a,
              ),
            );
          } catch (err: any) {
            // Per-file tolerant: tag just this chip failed, keep the batch going.
            setAttachments((cur) =>
              cur.map((a) =>
                a.id === it.chipId
                  ? { ...a, uploading: false, error: err?.error || String(err) }
                  : a,
              ),
            );
          }
        }
      });
      await Promise.all(workers);
    } catch (err: any) {
      // Project-create (or other batch-level) failure: every still-uploading chip
      // couldn't be sent, so mark them failed instead of leaving them spinning.
      const batchIds = new Set(items.map((it) => it.chipId));
      setAttachments((cur) =>
        cur.map((a) =>
          batchIds.has(a.id) && a.uploading
            ? { ...a, uploading: false, error: err?.error || String(err) }
            : a,
        ),
      );
      // Surface the failure in the transcript so the user knows the
      // attach didn't take. (We don't have a dedicated toast yet.)
      setMessages((cur) => [
        ...cur,
        {
          id: `a-${newId()}`,
          role: "assistant",
          content: "Couldn't attach those files: " + (err?.error || String(err)),
        },
      ]);
    } finally {
      setUploading(false);
    }
  }

  // Map a model id → its brand (anthropic / openai / google / …) via the
  // registry, so the vision-model guard can prefer the same provider family.
  function brandOf(id: string): string | undefined {
    return MODELS.find((m) => m.id === id)?.brand;
  }

  // IMAGE branch: turn picked/pasted image files into vision attachments. Each
  // shows a chip (with a spinner while it downscales), then flips to a thumbnail
  // once the downscale + base64 resolves. These are NEVER uploaded to a Project —
  // they ride along on the next user message as `images` (see send()). After
  // queuing them, run the vision-model guard so the active model can actually
  // see them.
  async function addImageAttachments(files: File[]) {
    if (files.length === 0) return;
    const items = files.map((f) => ({ chipId: `img-${newId()}`, file: f }));
    // Seed spinner chips immediately (kind:"image" with no data yet).
    setAttachments((cur) => [
      ...cur,
      ...items.map(({ chipId, file }) => ({
        id: chipId,
        name: file.name || "image",
        mime: file.type || "image/png",
        uploading: true,
        kind: "image" as const,
      })),
    ]);
    // Auto-switch to a vision model NOW (the moment an image is added), not at
    // send time, so the user sees the model pill update + the inline note while
    // they keep typing. Anonymous visitors are locked to one model, so skip the
    // switch for them (the backend would reject it anyway).
    if (!anon && !modelSupportsVision(currentModel.id)) {
      const next = pickVisionModel(currentModel.id, brandOf);
      if (next && next !== currentModel.id) {
        setModel(next);
        setVisionNote(true);
      }
    }
    // Downscale each in parallel; fill in data + previewUrl per chip as it lands.
    await Promise.all(
      items.map(async ({ chipId, file }) => {
        try {
          const { mime, data, previewUrl } = await downscaleImage(file);
          setAttachments((cur) =>
            cur.map((a) =>
              a.id === chipId ? { ...a, uploading: false, mime, data, previewUrl } : a,
            ),
          );
        } catch (err: any) {
          setAttachments((cur) =>
            cur.map((a) =>
              a.id === chipId ? { ...a, uploading: false, error: err?.message || String(err) } : a,
            ),
          );
        }
      }),
    );
  }

  // Thin adapter for the hidden <input type="file"> onChange.
  async function onFilesChosen(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files ? Array.from(e.target.files) : [];
    // Reset the input so picking the same file twice still triggers change.
    e.target.value = "";
    await uploadFiles(files);
  }

  // Paste-to-attach: if the clipboard carries file(s) — a copied file from the
  // OS file manager (clipboardData.files) or a screenshot/image on the
  // clipboard (items of kind "file") — route them through uploadFiles() and
  // swallow the paste. A text-only paste falls through untouched so normal
  // typing/pasting into the draft is unaffected.
  function onComposerPaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const dt = e.clipboardData;
    if (!dt) return;
    const files: File[] = [];
    // Prefer the flat files list (most browsers populate it for both pasted
    // OS files and screenshots).
    if (dt.files && dt.files.length) {
      for (let i = 0; i < dt.files.length; i++) files.push(dt.files[i]);
    } else if (dt.items && dt.items.length) {
      // Fallback: walk items and pull any kind === "file" (e.g. an image the
      // OS only exposes via items, not files).
      for (let i = 0; i < dt.items.length; i++) {
        const it = dt.items[i];
        if (it.kind === "file") {
          const f = it.getAsFile();
          if (f) files.push(f);
        }
      }
    }
    if (files.length === 0) return; // text-only paste: let it through
    e.preventDefault();
    void uploadFiles(files);
  }

  // Remove an attachment chip. Best-effort detaches the file from its Project if
  // the upload already resolved (so the × actually un-attaches), otherwise just
  // drops the chip (a still-uploading file's request is left to settle).
  function removeAttachment(id: string) {
    setAttachments((cur) => {
      const target = cur.find((a) => a.id === id);
      if (target?.projectId && target.projectFileId) {
        projectsApi.removeFile(target.projectId, target.projectFileId).catch(() => {});
      }
      // Image chips hold an object-URL thumbnail — revoke it so we don't leak.
      if (target?.previewUrl) {
        try { URL.revokeObjectURL(target.previewUrl); } catch { /* noop */ }
      }
      return cur.filter((a) => a.id !== id);
    });
  }

  useEffect(() => {
    // Anonymous visitors have no projects and this endpoint is auth-gated — skip
    // the doomed 401s entirely (the trial composer hides the project chip anyway).
    if (anon) { setUserProjects([]); return; }
    projectsApi.list().then(setUserProjects).catch(() => setUserProjects([]));
  }, [anon]);

  const activeProject = useMemo(
    () => userProjects.find((sp) => sp.id === activeProjectId),
    [userProjects, activeProjectId]
  );

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (!composerRef.current?.contains(e.target as Node)) {
        setAddOpen(false);
        setModelOpen(false);
      }
    }
    // Escape closes both popovers — keyboard parity with click-outside — and
    // restores focus to the trigger that opened the menu so focus doesn't drop
    // to <body> (a keyboard dead-end). Refocus before clearing open-state.
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        if (modelOpen) modelTriggerRef.current?.focus();
        else if (addOpen) addTriggerRef.current?.focus();
        setAddOpen(false);
        setModelOpen(false);
      }
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
    // Re-bind so the Escape handler reads the CURRENT open-state (which menu to
    // refocus). Re-binding two document listeners on toggle is negligible.
  }, [addOpen, modelOpen]);

  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    const maxPx = Math.min(280, Math.round((window.visualViewport?.height ?? window.innerHeight) * 0.4));
    ta.style.height = Math.min(ta.scrollHeight, maxPx) + "px";
  }, [value]);

  // Anonymous visitors are locked to deepseek (the one unlocked model); the
  // backend's clampForAnon enforces this server-side too. Also clamp during the
  // brief authLoading window (when `anon` is still false because the user hasn't
  // resolved yet) so a logged-out visitor can't flash — or submit — a persisted
  // paid model id before auth settles. A logged-in user resolves in the same
  // tick, so they only see the anon model for an imperceptible moment.
  const currentModel = (anon || authLoading)
    ? (MODELS.find((m) => m.id === ANON_MODEL) || MODELS[0])
    : (MODELS.find((m) => m.id === model) || MODELS[0]);

  function brandMark(brand: string): React.ReactNode {
    switch (brand) {
      case "anthropic":  return I.anthropicMark;
      case "google":     return I.geminiMark;
      case "openai":     return I.openaiMark;
      case "xai":        return I.xaiMark;
      case "deepseek":   return I.deepseekMark;
      case "alibaba":    return I.alibabaMark;
      case "zhipu":      return I.zhipuMark;
      case "bytedance":  return I.bytedanceMark;
      case "happyhorse": return I.happyhorseMark;
      case "kling":      return I.klingMark;
      default:           return <span className="brand-fallback" />;
    }
  }

  // Insert a selected passage from an assistant answer as a Markdown blockquote
  // at the START of the composer draft, then focus the textarea (caret after the
  // quote). Each line is prefixed "> " so multi-line selections quote cleanly.
  function quoteIntoDraft(selected: string) {
    const quoted = selected
      .split("\n")
      .map((line) => "> " + line)
      .join("\n");
    const cur = draftRef.current;
    // Quote block, blank line, then any existing draft so the user types below.
    const next = cur.trim() ? `${quoted}\n\n${cur}` : `${quoted}\n\n`;
    setValue(next);
    // Defer focus + caret placement until after the value commits (the textarea
    // auto-resize effect also runs on the new value).
    if (typeof requestAnimationFrame !== "undefined") {
      requestAnimationFrame(() => {
        const ta = taRef.current;
        if (!ta) return;
        ta.focus();
        const pos = quoted.length + 2; // caret on the blank line under the quote
        try { ta.setSelectionRange(pos, pos); } catch { /* older engines */ }
      });
    }
  }


  async function send(overrideText?: string, opts?: SendOpts) {
    // `overrideText` is supplied by the Retry affordance — re-send that prompt
    // without touching the (possibly half-typed) composer draft. `opts` carries
    // conversation-branching instructions from the edit/regenerate handlers:
    //   • regen      → append a NEW assistant sibling under an existing user turn
    //                  (no new user turn is pushed or persisted)
    //   • parentId   → fork the user turn under that server message id (edit)
    //   • rootBranch → fork the user turn as a new root (editing the first turn)
    // A branch turn reloads the tree after committing so the < N/M > switcher
    // surfaces. Absent opts = the normal path (byte-identical to before).
    const isRegen = !!opts?.regen;
    const isBranchTurn = !!opts;
    // Snapshot the live transcript via the stable getter. Captured here (before
    // the optimistic push below) so the request body's prior-context slice is
    // exactly the messages that existed at send() entry — byte-identical to the
    // old behavior where `messages` was a render-prop closed over at this point.
    const messages = getMessages();
    const text = (overrideText ?? value).trim();
    if (!text || sending || sendLockRef.current) return;
    sendLockRef.current = true;
    voice.stop(); // end any in-flight dictation before the box clears

    // Snapshot the IMAGE attachments for THIS send: only ready (downscaled,
    // non-errored) image chips become vision input on the last user message.
    // Captured here so the post-send clear (below) and any concurrent edits
    // don't change what this turn carries. Empty → behaves exactly as today.
    const sendImages: MessageImage[] = attachments
      .filter((a) => a.kind === "image" && a.data && !a.error)
      .map((a) => ({ mime: a.mime, data: a.data as string }));

    // Optimistically push the user message + a loading placeholder so the
    // transcript animates open immediately.
    // Date.now() collisions are theoretically possible on rapid double-send;
    // crypto.randomUUID is universally available in evergreen browsers + Node,
    // and the resulting React keys can never collide across optimistic +
    // assistant + loading placeholders inside a single render.
    const userId = `u-${newId()}`;
    const loadingId = `l-${newId()}`;
    // Regenerate keeps the existing user turn (the transcript was already
    // truncated to it) and only pushes the loading row — the new answer is a
    // sibling under that user turn. Every other path pushes the user turn too.
    setMessages((cur) => [
      ...cur,
      ...(isRegen ? [] : [{ id: userId, role: "user", content: text } as ChatMessage]),
      // Seed a contextual wait hint up front: a web/deep-research turn spends
      // its first seconds retrieving, so say what's happening instead of an
      // identical silent spinner.
      { id: loadingId, role: "loading", hint: deepResearch ? (locale === "ar" ? "بحث معمّق جارٍ، قد يستغرق دقائق…" : "Deep research in progress. This can take a few minutes…") : webSearch ? s.searchingWeb : undefined },
    ]);
    if (!overrideText) setValue(""); // keep the draft intact on a Retry
    setSending(true);

    // Install the AbortController BEFORE any await (chat create / project
    // context). On a brand-new chat the create() round-trip happens before the
    // stream opens; if the user clicks New / a sidebar chat during it, the
    // [chatId] effect calls streamAbortRef.current?.abort() — which is a no-op
    // unless the controller already exists. Installing it here makes a
    // mid-create switch actually cancel this send instead of orphaning it onto
    // the just-created chat.
    const controller = new AbortController();
    streamAbortRef.current?.abort();
    streamAbortRef.current = controller;
    // Navigation token: where the user was when this send began. If they
    // navigate away while create() is in flight, activeChatIdRef.current moves
    // off this value and we bail rather than yanking them back / splicing
    // tokens into the wrong transcript.
    const navBefore = activeChatIdRef.current;

    try {
      let projectContext: unknown[] = [];
      if (activeProjectId) {
        try {
          projectContext = await projectsApi.context(activeProjectId, text);
        } catch {
          // Non-fatal: chat still proceeds without project grounding.
        }
      }
      // Lazily create the persisted chat row on the first turn (so we don't
      // pollute history with empty drafts). Title = first 80 chars of the
      // user's first message. Best-effort — if it fails (401, etc.) we
      // still let the chat happen, just unpersisted.
      let activeChatId = chatId;
      // Anonymous visitors get ONE un-saved conversation — never persist (the
      // chats API is auth-gated anyway; skipping avoids a doomed 401 + keeps
      // the trial chat out of any history).
      if (!activeChatId && !anon) {
        try {
          // Empty feature → dashboard "general" chat. Backend stores
          // feature_slug as NULL, which the sidebar's general History row
          // filters on (?feature=general).
          const created = await chatsApi.create(text, model, mode || "bedside", "");
          // The user navigated away (New / sidebar chat) while create was in
          // flight. Don't force them back to this chat or splice the stream
          // into whatever transcript is now showing — abort and bail.
          if (activeChatIdRef.current !== navBefore) {
            controller.abort();
            return;
          }
          activeChatId = created.id;
          // Mark this as the in-send brand-new-chat promotion so the toggle-reset
          // effect skips the "" → created.id transition (it would otherwise turn
          // off the mode the user just enabled for this very chat).
          justCreatedRef.current = created.id;
          setChatId(created.id);
          // Sync the ref IMMEDIATELY (not via the async [chatId] effect). The
          // streaming flush guard compares sendingForChat (=created.id) against
          // activeChatIdRef.current; if a fast stream finishes before that
          // effect runs, every flush would be dropped — the answer streams +
          // persists but the transcript stays stuck on "Generating…" forever
          // (only a refresh shows it). Setting it here closes that race.
          activeChatIdRef.current = created.id;
          // Stamp the URL so a reload restores this conversation. Push to
          // history with replaceState so the back button doesn't ping-pong.
          // Dispatch a custom event the Sidebar listens for so the new
          // chat title appears immediately — pathname doesn't change so
          // the sidebar's path-driven effect wouldn't refire.
          if (typeof window !== "undefined") {
            const url = new URL(window.location.href);
            url.searchParams.set("c", created.id);
            url.searchParams.delete("n");
            window.history.replaceState({}, "", url.toString());
            window.dispatchEvent(new CustomEvent("aiworkspace:chat-created", { detail: { id: created.id } }));
          }
        } catch { /* persistence is best-effort */ }
      }
      // Persist the user turn (also best-effort). Regenerate has no new user turn
      // (the existing one stays); an edit forks the user turn under the supplied
      // branch parent (or as a new root) so the previous version is kept as a
      // sibling. A normal turn sends neither field → parent defaults to the active
      // leaf server-side (unchanged).
      if (activeChatId && !isRegen) {
        chatsApi.append(activeChatId, {
          role: "user",
          content: text,
          ...(opts?.rootBranch ? { root: true } : opts?.parentId ? { parentId: opts.parentId } : {}),
        }).catch(() => {});
      }

      const body = JSON.stringify({
        // Send the VALIDATED model id (currentModel falls back to MODELS[0]
        // when the persisted `model` is stale/unknown), so the request body
        // always matches the pill the user sees instead of a corrupt
        // localStorage value the picker silently coerced for display only.
        model: currentModel.id, mode: mode || "bedside", locale,
        messages: [
          // Exclude FAILED assistant turns (an SSE-error bubble like
          // "Error: HTTP 500" / "⚠ Couldn't complete…") — they are not persisted
          // and must not be fed back to the model as real prior context on the
          // next turn (or on a Retry of the failed turn itself).
          ...messages
            .filter((m) => m.role === "user" || (m.role === "assistant" && !m.failed))
            .map((m) => ({
              role: m.role,
              content: "content" in m ? m.content : "",
            })),
          // The live turn. Attach `images` ONLY to this LAST user message, and
          // ONLY when there are ready image attachments — a text-only turn omits
          // the field entirely and is byte-for-byte identical to before.
          // Regenerate omits it: the truncated transcript already ends with the
          // user turn being re-answered, so re-appending would duplicate it.
          ...(isRegen
            ? []
            : [sendImages.length
                ? { role: "user", content: text, images: sendImages }
                : { role: "user", content: text }]),
        ],
        projectContext,
        projectName: activeProject?.name || "",
        enableWebSearch: webSearch || deepResearch,
        deepResearch,
      });

      // Stream via /api/chat/stream — server emits SSE events
      // (status / citations / content / error / done). The AbortController was
      // installed at the top of the try (before the create/project awaits) so a
      // mid-create chat switch already cancels this send; reuse it here.
      const r = await fetch("/api/backend/api/chat/stream", {
        method: "POST",
        headers: { "content-type": "application/json", "accept": "text/event-stream" },
        credentials: "include",
        body,
        signal: controller.signal,
      });
      if (r.status === 401) {
        // Expired session → notifyUnauthorized() redirects an authenticated
        // user to /login. Return early so we DON'T also fall through to the
        // generic throw below, which would fire a cryptic "HTTP 401" toast and
        // restore the prompt mid-redirect. The catch's loader cleanup is skipped
        // on this early return, so drop the loading row here.
        notifyUnauthorized();
        setMessages((cur) => cur.filter((m) => m.id !== loadingId));
        return;
      }
      if (!r.ok || !r.body) {
        throw new Error(await httpErrorMessage(r, s, locale));
      }

      // The request reached the model (stream is opening) — this turn's images
      // are consumed. Clear the IMAGE attachments now (like the draft cleared on
      // entry) and revoke their thumbnails. Only image chips are dropped; any
      // doc-upload chips stay. A failed send (caught below) keeps the images so
      // a Retry still carries them. The vision-switch note also resolves here.
      if (sendImages.length) {
        setAttachments((cur) => {
          for (const a of cur) {
            if (a.kind === "image" && a.previewUrl) {
              try { URL.revokeObjectURL(a.previewUrl); } catch { /* noop */ }
            }
          }
          return cur.filter((a) => a.kind !== "image");
        });
        setVisionNote(false);
      }

      const assistantId = `a-${newId()}`;
      const reader = r.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let citationsForTurn: Citation[] | undefined;
      // New SSE contract: incremental model reasoning (accumulated) + the web
      // search source list (set once). Both optional — a turn without them
      // renders exactly as before.
      let reasoningForTurn = "";
      let sourcesForTurn: WebSource[] | undefined;
      // Ordered per-search activity steps (new `search` SSE event): appended to
      // as each web search the model runs is reported. Mirrors reasoning/sources
      // accumulation; undefined until the first search frame so non-search turns
      // are unchanged.
      let searchesForTurn: WebSearchStep[] | undefined;
      let finalContent = ""; // accumulated text — source of truth (persist + flush)
      let errored = false;   // SSE error turn → show live, but don't persist it

      // Coalesced rendering: tokens arrive faster than React should re-render +
      // re-parse the whole markdown answer (that was O(n²) over its length and
      // the source of the laggy stream). Accumulate into finalContent and flush
      // at most once per animation frame. The FIRST flush swaps the loading row
      // for the assistant row, so the wait never shows an empty bubble — the
      // dots stay until real text actually arrives.
      let assistantInserted = false;
      let flushScheduled = false;
      const flush = () => {
        flushScheduled = false;
        // Snapshot the in-flight answer for the pagehide beacon (refresh-safe).
        // Carry provenance too so a mid-stream unload restores the Thinking block
        // / Sources rail / search panels, not just the bare text.
        if (activeChatId && finalContent && !errored) {
          inflightRef.current = {
            chatId: activeChatId,
            content: finalContent,
            citations: citationsForTurn ?? [],
            reasoning: reasoningForTurn || undefined,
            sources: sourcesForTurn,
            searches: searchesForTurn,
          };
        }
        // Optional reasoning/sources only set when non-empty so untouched turns
        // keep undefined fields (and the components render exactly as before).
        const reasoning = reasoningForTurn || undefined;
        const sources = sourcesForTurn;
        // Per-search activity steps (undefined until the first `search` frame).
        const searches = searchesForTurn;
        // Decide insert-vs-update from the ACTUAL message list, NOT a closure
        // flag. The previous code keyed on `assistantInserted` (set to true
        // synchronously right AFTER setMessages) — but React 18 batches the
        // updater and runs it LATER, by which time the flag was already true,
        // so the updater took the "update existing" branch and no-op'd because
        // the assistant row had never actually been inserted. Result: tokens
        // accumulated + persisted server-side (visible after refresh) but the
        // UI was stuck on "Generating" forever. Keying on cur.some(assistantId)
        // is timing-independent and correct under batching.
        setMessages((cur) => {
          if (cur.some((m) => m.id === assistantId)) {
            return cur.map((m) =>
              m.id === assistantId && m.role === "assistant"
                ? { ...m, content: finalContent, citations: citationsForTurn, reasoning, sources, searches }
                : m,
            );
          }
          // Not yet inserted → replace our loading row, but only while it's
          // still present (a chat switch resets messages → no-op, no bleed).
          if (!cur.some((m) => m.id === loadingId)) return cur;
          return cur
            .filter((m) => m.id !== loadingId)
            .concat({ id: assistantId, role: "assistant", content: finalContent, citations: citationsForTurn, reasoning, sources, searches });
        });
        assistantInserted = true;
      };
      const scheduleFlush = () => {
        if (flushScheduled) return;
        flushScheduled = true;
        if (typeof requestAnimationFrame !== "undefined") requestAnimationFrame(flush);
        else setTimeout(flush, 50);
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        // Normalise CRLF → LF on append — many proxies (nginx variants,
        // Azure Front Door, some CDNs) emit "\r\n\r\n" between SSE
        // frames; splitting on "\n\n" alone would leave a stray "\r"
        // that breaks JSON.parse on the data line.
        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");

        // Parse SSE frames separated by blank lines.
        let idx: number;
        while ((idx = buffer.indexOf("\n\n")) !== -1) {
          const frame = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);

          let event = "message";
          let data = "";
          for (const line of frame.split("\n")) {
            // Per SSE spec: "event:" / "data:" with an optional single space
            // after the colon. Accept both `data: foo` and `data:foo`.
            if (line.startsWith("event:")) {
              event = line.slice(line[6] === " " ? 7 : 6).trim();
            } else if (line.startsWith("data:")) {
              // Multi-line data fields are joined by '\n' per spec.
              data += (data ? "\n" : "") + line.slice(line[5] === " " ? 6 : 5);
            }
          }
          if (!data) continue;
          // No fragile per-frame chat-switch guard here: on a real switch the
          // [chatIdParam] effect already abort()s this stream (reader throws →
          // caught below), and the presence-based flush above no-ops if our row
          // is gone — so a stale stream can neither bleed into the new chat nor
          // (the old bug) drop EVERY render for the active chat.

          let parsed: any = null;
          try { parsed = JSON.parse(data); } catch { /* ignore non-JSON */ }

          if (event === "citations" && Array.isArray(parsed)) {
            citationsForTurn = parsed as Citation[];
            // Carried into the message by the next flush; only force one if the
            // assistant row already exists (citations can arrive before text).
            if (assistantInserted) scheduleFlush();
          } else if (event === "reasoning" && typeof parsed?.text === "string") {
            // Incremental model thinking. Accumulate and let the rAF-coalesced
            // flush render the collapsible Thinking block. Reasoning typically
            // arrives BEFORE any answer text, so schedule a flush unconditionally
            // — flush inserts the assistant row even with empty content, so the
            // Thinking block appears live while the model is still reasoning.
            reasoningForTurn += parsed.text;
            scheduleFlush();
          } else if (event === "sources" && Array.isArray(parsed)) {
            // Web search source list. Each entry is {title?, url}; keep only the
            // ones with a usable url. Set once when available.
            sourcesForTurn = (parsed as Array<Record<string, unknown>>)
              .filter((x) => x && typeof x.url === "string" && x.url)
              .map((x) => ({ title: typeof x.title === "string" ? x.title : undefined, url: x.url as string }));
            // Carry into the row on the next flush; force one if it already exists.
            if (assistantInserted) scheduleFlush();
          } else if (event === "search" && parsed && typeof parsed.query === "string") {
            // One web-search STEP, emitted once per search the model runs, in
            // order. Append (don't replace) so 3 searches → 3 ordered panels.
            // Mirrors the reasoning/sources accumulation: build a fresh array
            // each time (new reference) so the memoized AssistantMessage re-
            // renders, and schedule a coalesced flush. Searches typically arrive
            // BEFORE answer text, so flush unconditionally — flush inserts the
            // assistant row even with empty content, surfacing the live
            // "Searching…" panel while the model is still retrieving.
            const rawResults = Array.isArray(parsed.results) ? parsed.results : [];
            const results: WebSource[] = (rawResults as Array<Record<string, unknown>>)
              .filter((x) => x && typeof x.url === "string" && x.url)
              .map((x) => ({ title: typeof x.title === "string" ? x.title : undefined, url: x.url as string }));
            searchesForTurn = [...(searchesForTurn ?? []), { query: parsed.query, results }];
            scheduleFlush();
          } else if (event === "delta" && typeof parsed?.text === "string") {
            // Real provider-side streaming: each delta is a token / small chunk.
            // Accumulate and let the rAF-coalesced flush render it.
            finalContent += parsed.text;
            // Keep the pagehide-beacon snapshot current on EVERY delta, not just
            // on the (rAF-throttled) flush. A refresh/close between the last
            // rAF flush and the next would otherwise beacon content lagging the
            // latest tokens by up to one frame.
            if (activeChatId && !errored) {
              inflightRef.current = {
                chatId: activeChatId,
                content: finalContent,
                citations: citationsForTurn ?? [],
                reasoning: reasoningForTurn || undefined,
                sources: sourcesForTurn,
                searches: searchesForTurn,
              };
            }
            scheduleFlush();
          } else if (event === "content" && parsed?.content) {
            // Final 'content' carries the canonical full text. Prefer it even
            // when deltas already streamed: the deltas were only for live
            // typing, but the backend's final content is the authoritative
            // version (whitespace/paragraph reflow, trailing-token cleanup,
            // provider post-processing) and should win for the rendered +
            // persisted answer. Only re-render when it actually differs so a
            // provider that merely re-sends the concatenation is a no-op.
            if (parsed.content !== finalContent) {
              finalContent = parsed.content;
              flush();
            }
          } else if (event === "status") {
            // Advisory progress. While the loader is still up, surface a
            // contextual hint (e.g. "Searching the web…") so the wait isn't a
            // silent, identical spinner. Once text streams, the row is gone.
            if (!assistantInserted) {
              const phase = String(parsed?.phase || "");
              // The backend emits a generic "retrieval" phase before gather()
              // on EVERY turn, even a plain chat with web search off and no
              // Project — so a literal phase match would flash "Searching the
              // web…" on ordinary turns. Only surface the web-search hint when
              // this turn actually has web/deep research on; otherwise a
              // retrieval/search phase is just generic "Generating…".
              const webActive = webSearch || deepResearch;
              const hint = (webActive && /search|retriev|research|source/i.test(phase))
                ? s.searchingWeb
                : (phase ? s.generating : undefined);
              // Don't downgrade a previously-set specific hint (e.g. the
              // line-574 seed or an earlier "Searching the web…") back to the
              // default spinner when a keepalive status frame yields no hint.
              setMessages((cur) =>
                cur.map((m) =>
                  m.id === loadingId && m.role === "loading" ? { ...m, hint: hint ?? m.hint } : m,
                ),
              );
            }
          } else if (event === "error" && parsed?.error) {
            // Render the failure in-place. Keep any partial text already streamed
            // (a mid-stream provider error shouldn't erase what arrived) and just
            // append a small note. Mark it so it is NOT persisted as a fake turn.
            // Normalize so a quota/rate-limit/5xx delivered as an SSE frame reads
            // the same friendly, localized way as the HTTP-status path.
            const errMsg = sseErrorMessage(parsed.error, s, locale);
            // Append the (already-localized) failure WITHOUT a mixed-language
            // "Error:" label or markdown emphasis:
            //  • The latin "Error:" glued to an Arabic sentence put a LTR label
            //    at the start of an RTL line — the colon/spacing rendered on the
            //    wrong side. The failed-bubble styling now conveys failure, so the
            //    body is just the localized message (the warning glyph carries it).
            //  • "_⚠ …_" is NOT valid CommonMark emphasis (a `_` followed by a
            //    non-word char isn't a left-flanking run), so remark-gfm rendered
            //    the literal underscores. Use a bare glyph + text instead.
            finalContent = finalContent
              ? finalContent + "\n\n⚠ " + errMsg
              : "⚠ " + errMsg;
            errored = true;
            // Drop the in-flight beacon snapshot: it still holds the pre-error
            // PARTIAL content (without the error marker) from the last delta. The
            // reader loop does NOT break on an error frame, so until the stream
            // closes (and the finally clears it) a pagehide would otherwise beacon
            // that stale partial as a completed, un-errored turn — violating the
            // never-persist-errored-turns policy. Mirrors stop()/chat-switch.
            inflightRef.current = null;
            flush();
            // Tag the turn so the transcript can offer a one-click Retry.
            setMessages((cur) =>
              cur.map((m) =>
                m.id === assistantId && m.role === "assistant" ? { ...m, failed: { prompt: text } } : m,
              ),
            );
          }
          // 'done' is advisory only.
        }
      }

      // Commit any tokens buffered since the last animation frame (the rAF may
      // not have fired before `done`), then handle the empty-answer case.
      if (finalContent !== "") {
        flush();
      } else if (
        (citationsForTurn && citationsForTurn.length) ||
        (sourcesForTurn && sourcesForTurn.length) ||
        (searchesForTurn && searchesForTurn.length) ||
        reasoningForTurn
      ) {
        // Citations / sources / searches / reasoning-only turn: the assistant row
        // was never inserted (the flush gate fires on the first delta), so render
        // it now so the provenance + search panels + Thinking block don't vanish
        // with the loader. Presence-guarded so a stream whose chat was switched
        // away doesn't bleed in.
        // Provider returned provenance (sources / citations / searches /
        // reasoning) but no answer text. Render a short localized note instead of
        // an empty .md-body, so a "sources found, no summary" turn reads as an
        // intentional state rather than a blank/broken reply. The note is NOT
        // persisted (finalContent is still "", so the append below is skipped).
        const noSummary =
          locale === "ar"
            ? "لم يتم إنشاء ملخّص — راجع المصادر أدناه."
            : "No summary was generated — see the sources below.";
        setMessages((cur) =>
          cur.some((m) => m.id === loadingId)
            ? cur
                .filter((m) => m.id !== loadingId)
                .concat({
                  id: assistantId,
                  role: "assistant",
                  content: noSummary,
                  citations: citationsForTurn,
                  reasoning: reasoningForTurn || undefined,
                  sources: sourcesForTurn,
                  searches: searchesForTurn,
                })
            : cur,
        );
      } else {
        // The stream ended without any delta/content/error frame. Don't silently
        // drop the loader leaving the user message with no response — swap it for
        // a failed assistant turn so the in-transcript Retry button renders.
        const msg = locale === "ar" ? "لا توجد استجابة، حاول مرة أخرى." : "No response. Please try again.";
        setMessages((cur) =>
          cur.some((m) => m.id === loadingId)
            ? cur
                .filter((m) => m.id !== loadingId)
                .concat({ id: assistantId, role: "assistant", content: msg, failed: { prompt: text } })
            : cur,
        );
      }

      // Persist the assistant turn (best-effort, fire and forget). Skip empty
      // answers and error turns (an "Error: …" row must not become history).
      if (activeChatId && finalContent !== "" && !errored) {
        const cid = activeChatId;
        chatsApi.append(activeChatId, {
          role: "assistant",
          content: finalContent,
          citations: citationsForTurn ?? [],
          // Persist reasoning/sources/searches via the existing `meta` channel
          // (no API change) so a reloaded chat can restore the Thinking block +
          // Sources rail + search-activity panels. Best-effort and omitted when
          // all are empty.
          ...((reasoningForTurn
            || (sourcesForTurn && sourcesForTurn.length)
            || (searchesForTurn && searchesForTurn.length))
            ? { meta: { reasoning: reasoningForTurn || undefined, sources: sourcesForTurn, searches: searchesForTurn } }
            : null),
          // Regenerate forks the new answer as a sibling under the original user
          // turn; an edit's assistant parents to the active leaf (the new user
          // turn) by default, so only regen needs an explicit parent here.
          ...(isRegen ? { parentId: opts!.regen!.userParentId } : null),
        })
          .then(() => {
            // After the turn actually persisted, refresh the authoritative tree
            // so the < N/M > switcher stays correct. `force` makes DashboardInner
            // (re)build the tree even when it has none yet — needed when THIS turn
            // is the first branch (edit/regenerate). A normal turn in a chat that
            // already has branches still refreshes (so a later switch sees the new
            // turn); a normal turn in an un-branched chat is a no-op there, so it
            // costs nothing. On failure we skip the reload so the live (unsaved)
            // answer stays visible instead of being dropped.
            if (typeof window !== "undefined") {
              window.dispatchEvent(new CustomEvent("aiworkspace:reload-tree", { detail: { chatId: cid, force: isBranchTurn } }));
            }
          })
          .catch(() => {});
      }
    } catch (e: unknown) {
      // Don't render an "Error: The user aborted a request" bubble when
      // the user simply switched chats / unmounted — the AbortController
      // above did its job; the stream is already orphaned to the new
      // chat's transcript and the old one shouldn't show anything.
      const err = e as { name?: string; message?: string };
      // Drop the loading row in all cases; surface real failures as a toast
      // (an intentional abort — chat switch / unmount — stays silent).
      setMessages((cur) => cur.filter((m) => m.id !== loadingId));
      if (err?.name !== "AbortError") {
        // Map a raw fetch/network exception to a friendly, localized line so an
        // Arabic user never gets a bare English "Failed to fetch" bubble (an
        // httpErrorMessage string thrown from the !r.ok branch passes through).
        const msg = networkErrorMessage(err?.message || "", locale);
        toast.error(msg);
        // Append a failed assistant turn so the in-transcript Retry button
        // (failed:{prompt}) renders for HTTP/network failures too — not just
        // for mid-stream SSE errors. Reuses the same shape the Retry handler
        // consumes, so a single ↻ click re-sends the original prompt. No English
        // "Error:" prefix: the failed-bubble styling + ⚠ glyph convey failure,
        // and gluing a latin label onto an Arabic message broke the bidi.
        setMessages((cur) => [
          ...cur,
          { id: `a-${newId()}`, role: "assistant", content: "⚠ " + msg, failed: { prompt: text } },
        ]);
        // Restore the typed message so a network/500 failure doesn't destroy it
        // (only when the composer is still empty — don't clobber a new draft).
        // Read the LIVE draft via the ref; the `value` closure is stale (it
        // still holds the original text even after setValue("") cleared it),
        // which made this guard always false and the restore dead code.
        if (!draftRef.current.trim()) setValue(text);
      }
    } finally {
      setSending(false);
      // Only clear the ref if it still points at OUR controller — a
      // navigation-bail can hand off to a newer send that already installed
      // its own controller, which we must not null out from under it.
      if (streamAbortRef.current === controller) streamAbortRef.current = null;
      sendLockRef.current = false;
      // The turn settled (persisted normally or aborted) — no beacon needed.
      inflightRef.current = null;
    }
  }
  sendRef.current = send; // keep the Retry listener pointed at the latest closure

  return (
    <div className="composer" ref={composerRef}>
      {/* Floating "Reply / اقتبس" affordance over a text selection inside an
        * assistant answer. Position:fixed (rendered into the composer subtree
        * only so it shares the draft setter); reads the DOM Selection only. */}
      <SelectionQuote locale={locale} onQuote={quoteIntoDraft} />
      {/* Hidden picker driven by the "Add file or folder" popover row. No
        * `accept` filter: the backend stores ANY file (and extracts text from
        * the ones it can), so a narrow allow-list only made the OS dialog hide
        * every other file type — which is why folders looked EMPTY. Letting all
        * files through means folders show their real contents. */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        hidden
        onChange={onFilesChosen}
      />
      {/* Attachment chips — each picked/pasted file shows as a small removable
        * pill (icon + name + spinner/×) so the user SEES the file "in the
        * prompt box" like Claude. Lives above the textarea; RTL inherits from
        * the composer's dir. */}
      {attachments.length > 0 && (
        <div className="composer-attach" role="list" aria-label={locale === "ar" ? "المرفقات" : "Attachments"}>
          {attachments.map((a) => {
            const isImage = a.kind === "image";
            return (
              <span
                key={a.id}
                role="listitem"
                className="attach-chip"
                data-uploading={a.uploading || undefined}
                data-error={!!a.error || undefined}
                data-image={isImage || undefined}
                title={a.error ? (locale === "ar" ? "فشل الرفع: " : "Upload failed: ") + a.error : a.name}
              >
                <span className="attach-ico" aria-hidden="true">
                  {a.uploading
                    ? <span className="attach-spin" />
                    : (isImage && a.previewUrl
                        // Image attachments preview the actual (downscaled) image
                        // as a small thumbnail instead of a generic gallery icon.
                        ? <img className="attach-thumb" src={a.previewUrl} alt="" width={22} height={22} decoding="async" />
                        : (a.mime.startsWith("image/") ? I.gallery : I.doc))}
                </span>
                <span className="attach-name">{a.name}</span>
                {a.error && <span className="attach-badge" aria-hidden="true">!</span>}
                <button
                  type="button"
                  className="attach-x"
                  onClick={() => removeAttachment(a.id)}
                  aria-label={(locale === "ar" ? "إزالة " : "Remove ") + a.name}
                >
                  ×
                </button>
              </span>
            );
          })}
        </div>
      )}
      {/* Inline note when adding an image auto-switched the model to a vision-
        * capable one. Advisory only — clears on next send / manual model pick. */}
      {visionNote && (
        <div className="vision-note" role="status">
          {locale === "ar" ? "التبديل لنموذج يدعم الرؤية" : "Switched to a vision model"}
        </div>
      )}
      <textarea
        ref={taRef}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={s.placeholder}
        aria-label={s.placeholder}
        rows={1}
        // Mobile keyboards show a "Send" key (plain Enter submits below); the IME
        // guard still prevents premature send mid-composition.
        enterKeyHint="send"
        // Sane upper bound so a huge paste can't trigger per-keystroke
        // scrollHeight reflow on the auto-resize effect (and an opaque backend
        // rejection on send). Comfortably above any realistic prompt.
        maxLength={32000}
        onPaste={onComposerPaste}
        onKeyDown={(e) => {
          // Claude / ChatGPT / Gemini muscle memory: plain Enter sends, and
          // Shift+Enter inserts a newline. Avoid sending while IME composition
          // is in flight (Japanese / Chinese / Arabic accent stacks would
          // submit prematurely on the candidate-selection Enter).
          // keyCode 229 is the IME "still composing" sentinel that Safari and
          // some IME stacks report even when isComposing is already false — so
          // the Enter that commits a CJK/accent candidate isn't mistaken for send.
          if (
            e.key === "Enter" &&
            !e.shiftKey &&
            !(e.nativeEvent as any).isComposing &&
            (e.nativeEvent as any).keyCode !== 229
          ) {
            e.preventDefault();
            if (!sending) send();
          }
        }}
      />
      <div className="composer-bar">
        <button
          ref={addTriggerRef}
          className="add-btn"
          type="button"
          data-open={addOpen}
          onClick={() => { setAddOpen((v) => !v); setModelOpen(false); }}
          aria-label={s.addLabel}
          aria-haspopup="menu"
          aria-expanded={addOpen}
          aria-controls="composer-add-popover"
        >
          {I.plus}
        </button>

        {activeProject && (
          <button
            type="button"
            className="model-pill"
            onClick={() => setActiveProjectId("")}
            title="Clear project"
            style={{ background: "var(--yellow-soft)", color: "var(--yellow)", borderColor: "var(--yellow-line)" }}
          >
            📁 <span>{activeProject.name}</span> ×
          </button>
        )}
        {/* Active-tool chips: an explicit ✓ marks the toggle as ON (Claude-style),
          * and the chip itself toggles the feature OFF on click. The trailing ×
          * cue reinforces "click to remove". aria-pressed exposes the on-state. */}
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

        {addOpen && (
          <div className="popover composer-add-pop" id="composer-add-popover" role="menu" aria-label={s.addLabel}>
            {/* Order: Add file → (sep) → research tools. No section labels;
              * web-search / deep-research are bare checkable toggles. */}
            <button
              type="button"
              className="popover-row"
              role="menuitem"
              onClick={openFilePicker}
              disabled={uploading}
              style={{ width: "100%", textAlign: "start", border: 0, cursor: uploading ? "progress" : "pointer" }}
            >
              {I.folder}
              <span className="col">
                <span className="ttl">{uploading ? (locale === "ar" ? "جارٍ الرفع…" : "Uploading…") : s.addFile}</span>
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

        <span className="spacer" />
        <div className="composer-actions">
        <div className="model-anchor">
          <button
            ref={modelTriggerRef}
            className="model-pill"
            type="button"
            data-open={modelOpen}
            data-brand={currentModel.brand}
            // Lock the picker while a turn is streaming: the in-flight request
            // already captured currentModel.id into the body, so switching now
            // would relabel the still-streaming answer with a model that did
            // not produce it.
            disabled={sending}
            aria-haspopup="menu"
            aria-expanded={modelOpen}
            aria-controls="composer-model-popover"
            aria-label={s.modelHeader}
            onClick={() => { if (sending) return; setModelOpen((v) => !v); setAddOpen(false); }}
          >
            <span className="brand-mark">{brandMark(currentModel.brand)}</span>
            <span>{currentModel.short}</span>
            {I.chev}
          </button>
          {modelOpen && !sending && (
            <div className="model-pop" id="composer-model-popover" role="menu" aria-label={s.modelHeader}>
              <div className="pop-header">{s.modelHeader}</div>
              {MODELS.map((m) => {
                // Anonymous → only the trial model is open (sign-in nudge).
                // Signed-in → models outside the plan nudge to upgrade.
                const lk = modelLock(m.id, { anon, anonModel: ANON_MODEL, plan, locale, loading: authLoading });
                return (
                  <button
                    key={m.id}
                    className="model-row"
                    type="button"
                    role="menuitem"
                    data-active={currentModel.id === m.id}
                    data-locked={lk.locked || undefined}
                    data-brand={m.brand}
                    onClick={() => {
                      if (lk.locked) { window.location.href = lk.href; return; }
                      setModel(m.id);
                      // A manual model pick dismisses the auto-switch note.
                      setVisionNote(false);
                      setModelOpen(false);
                    }}
                    title={lk.locked ? lk.title : undefined}
                  >
                    <span className="brand-mark">{brandMark(m.brand)}</span>
                    <span className="col">
                      <span className="nm">{m.name}</span>
                    </span>
                    <span className="check">{lk.locked ? I.lock : I.check}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <button className="cmpr-icon" type="button" data-on={voice.listening} onClick={voice.toggle} aria-label={voice.listening ? s.voiceListening : s.voiceStart} title={voice.listening ? s.voiceListening : s.voiceStart}>{I.mic}</button>
        <button
          className="cmpr-icon cmpr-send"
          type="button"
          // Keep focus on the composer after a button send. send() clears the
          // draft, so focus would otherwise fall to <body>; rAF refocuses after
          // React commits.
          onClick={
            sending
              ? stop
              : () => {
                  send();
                  if (typeof requestAnimationFrame !== "undefined") {
                    requestAnimationFrame(() => taRef.current?.focus());
                  }
                }
          }
          aria-label={sending ? s.stop : s.send}
          title={sending ? s.stop : s.send}
          // Send/stop button — state drives the CSS (.cmpr-send[data-state]).
          // While sending it becomes a Stop control (abort the stream).
          data-state={sending ? "sending" : "ready"}
        >
          {sending ? I.stop : I.send}
        </button>
        </div>
      </div>
    </div>
  );
});
