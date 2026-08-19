// Conversation-branching tree helpers — shared by the home chat (page.tsx, which
// also keeps an inline copy) and the space chat (SpaceChat.tsx). chat_messages
// form a TREE (each row has a parentId; null = a root). The chat tracks an active
// leaf, and the VISIBLE conversation is the path from that leaf up to its root.
// Editing or regenerating a turn forks a SIBLING under the same parent instead of
// discarding the old turn, so a < N/M > switcher can flip between versions.
import type { ChatMessageRow } from "./api";
import type { Citation, WebSource, WebSearchStep } from "../components/AssistantMessage";

export type TreeNode = {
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
  // True when this node was re-rooted by buildTree because its real parentId was
  // NOT present in the loaded rows (history window truncation), as opposed to a
  // genuine null-parent root. Lets the UI distinguish "conversation head dropped"
  // from "start of conversation" and surface a back-fill / truncation affordance.
  truncated?: boolean;
};
export type ChatTree = { nodes: Map<string, TreeNode>; roots: string[] };

// buildTree result enriched with truncation observability. `truncatedHead` is
// true when at least one row referenced a parentId absent from the page — i.e.
// the loaded window sliced the conversation mid-thread and an ancestor chain was
// dropped. Use it to trigger paginated back-fill (loadFullHistory) and/or show a
// subtle "older messages not loaded" state instead of silently presenting a
// shorter conversation as complete.
export type ChatTreeInfo = { tree: ChatTree; truncatedHead: boolean };

// Per-message version-switcher state: when a turn's parent has >1 children the
// turn is one of several versions. index/total drive the "N/M" label; prevLeaf/
// nextLeaf are the active-leaf targets for the ‹ and › arrows (null at an edge).
export type BranchNavInfo = { index: number; total: number; prevLeaf: string | null; nextLeaf: string | null };

// A server message id is a 36-char UUID; optimistic client ids are prefixed
// ("u-…"/"a-…"/"l-…"), so this distinguishes a persisted turn from a live one.
export function isServerId(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

// Parse one /messages row into a TreeNode (a system row collapses to assistant —
// it never reaches the chat UI). Mirrors the provenance extraction the history
// mappers use (citations on the row; reasoning/sources/searches under meta with
// top-level fallbacks).
export function rowToTreeNode(r: ChatMessageRow): TreeNode {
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

// THE 500-ROW WINDOW / CONTEXT-LOSS HAZARD: a single /messages page is capped at
// 500 rows (newest-first, returned ASC) — see chats.messages in lib/api.ts. For a
// chat with >500 turns the oldest rows are absent, so the first surviving turn
// whose real parent was truncated gets re-rooted below, and materializePath stops
// there — silently dropping every turn before the window from the model context
// ("forgets the start of the conversation"). The DURABLE fix is loadFullHistory()
// below: page the FULL ancestor chain before building the tree so no parent is
// ever outside the loaded set. The re-root here is a LAST-RESORT guard, and it now
// MARKS the node (truncated:true) and reports truncatedHead so the UI can detect
// the loss instead of presenting a shorter conversation as if it were complete.

// Build the tree + truncation info from a flat, created_at-ASC list of rows.
// childIds inherit that ASC order so the newest sibling is last. A non-null
// parentId pointing outside the loaded rows is normalized to a root (so the path
// still resolves) AND flagged as truncated.
export function buildTreeWithInfo(rows: ChatMessageRow[]): ChatTreeInfo {
  const nodes = new Map<string, TreeNode>();
  for (const r of rows) nodes.set(r.id, rowToTreeNode(r));
  const roots: string[] = [];
  let truncatedHead = false;
  for (const r of rows) {
    const n = nodes.get(r.id)!;
    if (n.parentId && nodes.has(n.parentId)) {
      nodes.get(n.parentId)!.childIds.push(n.id);
    } else {
      // A NON-NULL parentId we can't resolve means the real parent was outside
      // the loaded window (history truncation), not a genuine root: mark it.
      if (n.parentId) {
        n.truncated = true;
        truncatedHead = true;
      }
      n.parentId = null; // dangling/absent parent → treat as a root
      roots.push(n.id);
    }
  }
  return { tree: { nodes, roots }, truncatedHead };
}

// Backward-compatible wrapper: returns just the ChatTree. Prefer
// buildTreeWithInfo when you need the truncatedHead signal.
export function buildTree(rows: ChatMessageRow[]): ChatTree {
  return buildTreeWithInfo(rows).tree;
}

// Page size the backend caps a /messages response at (newest-first, returned
// ASC). A page shorter than this means we've reached the oldest history.
export const MESSAGES_PAGE_SIZE = 500;

// Load the COMPLETE message history for a chat by walking the `before=<id>`
// cursor until a page returns fewer than MESSAGES_PAGE_SIZE rows (the oldest
// page). `fetchPage` is injected (pass chatsApi.messages) to keep this module
// decoupled from the api layer. Pages come back created_at-ASC; we prepend older
// pages so the concatenated result stays globally ASC and feeds buildTree
// directly. With this, no ancestor is ever outside the loaded set, so buildTree
// never re-roots mid-thread and the full root→leaf path (and therefore the model
// context) is preserved on long chats. `maxPages` bounds worst-case fan-out.
export async function loadFullHistory(
  chatId: string,
  fetchPage: (id: string, before?: string) => Promise<ChatMessageRow[]>,
  maxPages = 200,
): Promise<ChatMessageRow[]> {
  const first = await fetchPage(chatId);
  let all = first;
  let oldest = first;
  let pages = 1;
  while (oldest.length >= MESSAGES_PAGE_SIZE && pages < maxPages) {
    const cursor = oldest[0]?.id; // ASC → first row is the oldest in this page
    if (!cursor) break;
    const prev = await fetchPage(chatId, cursor);
    if (prev.length === 0) break;
    // Guard against a backend that ignores the cursor and re-returns the same
    // page (would otherwise loop): stop if the oldest id didn't move back.
    if (prev[0]?.id === cursor || prev[prev.length - 1]?.id === cursor) break;
    all = prev.concat(all);
    oldest = prev;
    pages += 1;
  }
  return all;
}

// The visible conversation: walk from the active leaf UP to its root via
// parentId, then reverse to chronological order. Cycle-guarded. A missing/empty
// leaf yields [].
export function materializePath(tree: ChatTree, leafId: string | null): TreeNode[] {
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
export function deepestLeaf(tree: ChatTree, id: string): string {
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

// Switcher info for every message on the active path. A message has siblings when
// its parent has multiple children (or, for a root, when there are multiple
// roots). Arrow targets are the deepest (newest) leaf under the prev/next sibling.
export function computeBranchNav(tree: ChatTree, path: TreeNode[]): Map<string, BranchNavInfo> {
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
