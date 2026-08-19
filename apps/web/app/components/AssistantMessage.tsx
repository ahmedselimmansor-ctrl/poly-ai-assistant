"use client";

import React, { useState, useEffect, useRef, useId } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { toast } from "sonner";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
// Syntax highlighting for fenced code blocks (Claude.ai-style). rehype-highlight
// bundles lowlight/highlight.js and rewrites each <code> in a fence to
// class="hljs language-x" with token <span class="hljs-keyword|hljs-string|…">
// children. We DON'T import any highlight.js theme CSS — the colour palette is
// shipped in dashboard.css via the .hljs-* classes (dark + light, theme-aware).
// `detect:true` highlights unlabeled fences; `ignoreMissing:true` keeps an
// unknown language token from throwing (it just renders unhighlighted).
//
// PERF: rehype-highlight pulls in lowlight + highlight.js (~100KB+ parsed) and
// AssistantMessage is static-imported by the home route, so a top-level import
// would ship the highlighter in the FIRST chat bundle even on the empty greeting
// state where no code fence exists. Instead the plugin is lazy-loaded on first
// use (see useRehypeHighlight): until it resolves, fences render as plain
// (unhighlighted) <code> — identical DOM to an unknown-language fence today —
// then a follow-up render attaches highlighting once the chunk arrives. Output
// converges to the exact same highlighted tree.
// KaTeX math styling. SELF-HOSTED + CSP-safe: the stylesheet (and its woff2
// fonts, referenced by relative url()) are pulled from the `katex` npm package
// and bundled by Next's CSS loader — served same-origin from /_next/static, so
// NO CDN request and nothing that a strict style-src/font-src CSP would block.
// rehype-katex (lazy-loaded below) emits <span class="katex …"> that this CSS
// lays out; without it the math renders as unstyled inline spans. A static
// import is the reliable app-router way to ship a node_modules stylesheet.
import "katex/dist/katex.min.css";
import { safeUrlTransform } from "../lib/url-transform";
import { useUI } from "../lib/ui-context";
import { useCanvas, renderableKind } from "../lib/canvas-context";
import { InlineArtifact } from "./InlineArtifact";
import type { Locale } from "../i18n";

// Every copy control in this file (code fence, table, diagram source) confirms
// itself the same single way: its label flips to "Copied" for 1.6s. So when the
// async clipboard AND the execCommand fallback both fail — a denied permission,
// or any non-secure origin, where `navigator.clipboard` is not even defined —
// the press produced no observable effect whatsoever, and each of the three
// sites documented that as an intentional no-op. The failure mode is worse than
// nothing happening: the user believes the block is on their clipboard and
// pastes whatever was there before it. Named once so the three cannot drift.
function toastCopyFailed(ar: boolean) {
  toast.error(ar
    ? "تعذّر النسخ إلى الحافظة. حدّد النص وانسخه يدويًا."
    : "Couldn't copy to the clipboard. Select the text and copy it manually.");
}

// Citation as returned by the backend's /api/chat[/stream] handler. The
// `source` field is the MCP id (e.g. "pubmed", "fda"); `result` is whatever
// the MCP's search tool returned — the chip is now clickable and expanding
// it inline shows a JSON preview of the underlying retrieval.
export type Citation = {
  source: string;
  result?: unknown;
  // P3: provenance kind. Absent/"" → inferred (web-search vs MCP) as before.
  // "file" → an uploaded Project file that grounded the answer (rendered as a
  // document card, kept OUT of the model's numbered [n] block server-side).
  kind?: string;
};

// A single web source from the new `sources` SSE event: {"title":"…","url":"…"}.
// Distinct from Citation (which drives the numbered [n] markers + raw-retrieval
// cards) — this is the clean "Sources" rail Claude shows for web search.
export type WebSource = { title?: string; url: string };

// One web-search STEP from the new `search` SSE event: the query the model ran
// plus the results it got back (results may be [] if the provider doesn't expose
// them). Emitted once per search, in order — so an assistant turn can carry an
// ordered list of these. Drives the Claude-style collapsible search-activity
// panels rendered in the muted process layer ABOVE the answer.
export type WebSearchStep = { query: string; results: WebSource[] };

// AssistantMessage — renders one assistant turn with full markdown (GFM
// extension: tables, task lists, strikethrough, autolinks) plus the source
// chips for any MCP that fed the response. Mirrors how Claude / Gemini
// present a turn — text first, then a tidy footer of provenance.
//
// Wrapped in React.memo (see export at bottom) because the parent
// <Transcript> re-renders on every streamed token; without memo every
// previous assistant turn re-runs react-markdown on each delta — a
// measurable perf hit at 5+ turns. Referential-equality check on props
// works because content is a primitive and citations are a stable array
// reference from the SSE handler until a new one is emitted.
// useThrottledContent returns `content` but rate-limits how often the returned
// value changes to at most once per THROTTLE_MS. This caps the frequency of the
// expensive full-document <ReactMarkdown> re-parse during streaming while still
// guaranteeing the latest (final) value is rendered via a trailing-edge timer.
// When content stops changing (stream settled) the trailing update flushes the
// last value, so no tokens are ever dropped.
// While streaming, react-markdown 9 keeps a compiled-processor cache keyed on
// referential equality of the plugin arrays it's given. remarkPlugins={[remarkGfm]}
// as an inline literal allocates a NEW array every render, defeating that cache
// across the ~65 re-parses of a growing tree a long streamed answer triggers —
// each one redoes work the cache exists to skip. We can't hoist a single bare
// [remarkGfm] to module scope and use it everywhere the way a first pass at
// this fix would: OUT-23 requires a per-message clobberPrefix (see
// footnoteRemarkPlugins below) so footnote ids don't collide across messages,
// and clobberPrefix has to be an instance option, not a shared module const.
// Instead each message memoizes ITS OWN remarkPlugins array off useId(), which
// is referentially stable for the message's whole lifetime (recreated only if
// the id changes, i.e. never post-mount) — so react-markdown's cache still
// hits on every one of the ~65 re-parses of THIS message, just scoped to the
// message instance instead of shared globally across every message on the page.

// Streaming re-parses the FULL accumulated markdown on every throttled flush —
// O(N²) over the answer length. 250ms keeps the perceived typing rate smooth
// (well under human reading pace) while cutting parse frequency ~2x vs the
// previous 120ms on long answers; the done-edge snap in useThrottledContent
// guarantees the last leading/trailing partial-throttle window never shows
// stale content once the stream actually finishes.
const MARKDOWN_THROTTLE_MS = 250;

// A settled answer at least this long gets a "Download PDF" affordance — this is
// the deep-research / long-report case (a research report is always well past
// this length; short chat replies stay clean). See ReportPdfButton.
const REPORT_MIN_CHARS = 800;

// A deep-research report (vs an ordinary long answer) opens with a single "# "
// title AND has at least one "## " section AND is long. Stricter than the PDF-
// button floor because hiding a body into a drawer is more disruptive than adding
// a button — a false positive must be rarer. Pure-content so it's identical on
// first render, reload, share, and every branch (no flag threading).
const REPORT_CARD_MIN_CHARS = 1200;
function isResearchReport(content: string, done: boolean): boolean {
  if (!done) return false;
  const c = content || "";
  if (c.length < REPORT_CARD_MIN_CHARS) return false;
  if (!/^\s*#\s+\S/.test(c)) return false;      // leading H1 title
  if (!/^\s*##\s+\S/m.test(c)) return false;    // ≥1 section heading
  return true;
}
// Title = the leading "# " text, markdown-stripped, capped.
function extractReportTitle(content: string): string {
  const m = /^\s*#\s+(.+?)\s*$/m.exec(content || "");
  const raw = m ? m[1] : "";
  const clean = raw.replace(/[*_`#~]/g, "").trim();
  return (clean || "Document").slice(0, 120);
}
// Snippet = first non-heading/list/quote/table paragraph, markdown-stripped, capped.
function extractReportSnippet(content: string): string {
  const lines = (content || "").split("\n");
  for (const line of lines) {
    const t = line.trim();
    if (!t || /^#{1,6}\s/.test(t) || /^[-*>|]/.test(t)) continue;
    const clean = t.replace(/[*_`#~]/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").trim();
    if (clean.length >= 20) return clean.length > 160 ? clean.slice(0, 160) + "…" : clean;
  }
  return "";
}
// Distinct http(s) sources cited inline in the report ([label](url)), deduped by
// URL. Used to derive a sources card when the provider didn't emit live searches.
function extractReportSources(content: string): WebSource[] {
  const out: WebSource[] = [];
  const seen = new Set<string>();
  const re = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content || "")) !== null) {
    const url = m[2];
    if (seen.has(url)) continue;
    seen.add(url);
    const title = m[1].replace(/[*_`~]/g, "").trim();
    out.push({ title: title || undefined, url });
    if (out.length >= 60) break;
  }
  return out;
}

// ── Lazy rehype-highlight loader ───────────────────────────────────────────
// Module-level singleton so the heavy lowlight/highlight.js chunk is fetched +
// parsed at most ONCE per page (not per message). Cached promise + resolved
// value so every later AssistantMessage that needs highlighting reuses it
// synchronously after the first load. Until loaded, callers get `null` and
// render fences unhighlighted (identical DOM to an unknown-language fence).
let rehypeHighlightMod: unknown = null;
let rehypeHighlightPromise: Promise<unknown> | null = null;
function loadRehypeHighlight(): Promise<unknown> {
  if (rehypeHighlightMod) return Promise.resolve(rehypeHighlightMod);
  if (!rehypeHighlightPromise) {
    rehypeHighlightPromise = import("rehype-highlight").then((m) => {
      rehypeHighlightMod = m.default;
      return rehypeHighlightMod;
    });
  }
  return rehypeHighlightPromise;
}
// useRehypeHighlight returns the loaded plugin (or null until it resolves) when
// `enabled` is true. Triggers the dynamic import on first enablement; once the
// chunk is cached the value is available synchronously on the next render, so an
// already-warmed page highlights without an extra tick.
function useRehypeHighlight(enabled: boolean): unknown {
  const [plugin, setPlugin] = useState<unknown>(enabled ? rehypeHighlightMod : null);
  useEffect(() => {
    if (!enabled) return;
    if (rehypeHighlightMod) {
      setPlugin(rehypeHighlightMod);
      return;
    }
    let alive = true;
    loadRehypeHighlight().then((mod) => {
      if (alive) setPlugin(mod);
    });
    return () => {
      alive = false;
    };
  }, [enabled]);
  return enabled ? plugin : null;
}

// ── Lazy KaTeX math loader ─────────────────────────────────────────────────
// remark-math (parses $…$ / $$…$$ / \(…\) / \[…\] into math nodes) + rehype-katex
// (renders those nodes to KaTeX HTML) are dynamically imported as ONE chunk the
// first time a settled message actually contains math (see needsMath below), so
// the ~300KB katex renderer stays OUT of the initial chat bundle. Same module-
// level singleton shape as loadRehypeHighlight: fetched/parsed at most once per
// page, then reused synchronously by every later message.
let remarkMathMod: unknown = null;
let rehypeKatexMod: unknown = null;
let mathPluginsPromise: Promise<void> | null = null;
function loadMathPlugins(): Promise<void> {
  if (remarkMathMod && rehypeKatexMod) return Promise.resolve();
  if (!mathPluginsPromise) {
    mathPluginsPromise = Promise.all([
      import("remark-math"),
      import("rehype-katex"),
    ]).then(([rm, rk]) => {
      remarkMathMod = (rm as { default: unknown }).default;
      rehypeKatexMod = (rk as { default: unknown }).default;
    });
  }
  return mathPluginsPromise;
}
// Conservative math sniff used ONLY to gate the lazy import — remark-math still
// does the real, spec-accurate delimiter parsing. Matches display $$…$$, \(…\),
// \[…\], OR an inline single-$ span that CONTAINS a LaTeX-ish char (\, ^, _, {,
// }); the latter guard keeps bare currency ("$5 and $10") from ever tripping the
// katex load, which is the whole point of "single-$ conservative".
const MATH_RE =
  /\$\$[^]+?\$\$|\\\([^]+?\\\)|\\\[[^]+?\\\]|(?<![\w$])\$(?!\s)[^$\n]*[\\^_{}][^$\n]*\$(?![\w$])/;
// useMathPlugins mirrors useRehypeHighlight: returns the loaded {remarkMath,
// rehypeKatex} pair (or nulls until it resolves) when `enabled`; triggers the
// dynamic import on first enablement, then resolves synchronously once cached.
function useMathPlugins(enabled: boolean): { remarkMath: unknown; rehypeKatex: unknown } {
  const ready = enabled && !!remarkMathMod && !!rehypeKatexMod;
  const [mods, setMods] = useState<{ remarkMath: unknown; rehypeKatex: unknown }>(
    ready ? { remarkMath: remarkMathMod, rehypeKatex: rehypeKatexMod } : { remarkMath: null, rehypeKatex: null },
  );
  useEffect(() => {
    if (!enabled) return;
    if (remarkMathMod && rehypeKatexMod) {
      setMods({ remarkMath: remarkMathMod, rehypeKatex: rehypeKatexMod });
      return;
    }
    let alive = true;
    loadMathPlugins().then(() => {
      if (alive) setMods({ remarkMath: remarkMathMod, rehypeKatex: rehypeKatexMod });
    });
    return () => {
      alive = false;
    };
  }, [enabled]);
  return enabled ? mods : { remarkMath: null, rehypeKatex: null };
}

function useThrottledContent(content: string, done: boolean): string {
  const [shown, setShown] = useState(content);
  const lastShownAt = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Keep the freshest target value in a ref so a pending trailing timer (which
  // is NOT rescheduled on every render) always commits the latest content.
  const latest = useRef(content);
  latest.current = content;

  // Tracks the previous `done` so we can detect the false→true edge (stream
  // just settled) below without re-running the throttle effect on every
  // content change.
  const wasDone = useRef(done);

  useEffect(() => {
    // Done edge: the stream just settled. Skip the throttle window entirely —
    // clear any pending trailing timer and snap synchronously to the final
    // text so the settled answer never waits out a stale 250ms window (which
    // would show partial content briefly after `done` already flipped, e.g.
    // right before the highlighter/Canvas gates key off it).
    if (done && !wasDone.current) {
      wasDone.current = true;
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
      lastShownAt.current = Date.now();
      if (latest.current !== shown) setShown(latest.current);
      return;
    }
    wasDone.current = done;
    if (content === shown) return;
    const since = Date.now() - lastShownAt.current;
    const commit = () => {
      lastShownAt.current = Date.now();
      timer.current = null;
      setShown(latest.current);
    };
    if (since >= MARKDOWN_THROTTLE_MS) {
      // Outside the throttle window — render immediately (leading edge).
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
      commit();
    } else if (!timer.current) {
      // Inside the window — schedule one trailing update. Deliberately NOT
      // cleared on subsequent renders so streaming updates keep flowing at the
      // throttled cadence; `commit` reads `latest.current` for the newest text.
      timer.current = setTimeout(commit, MARKDOWN_THROTTLE_MS - since);
    }
  }, [content, shown, done]);

  // Clear the pending timer only on unmount (no per-render cleanup, so the
  // trailing update is never starved while content keeps changing).
  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  return shown;
}

// useIsStreaming returns true while `content` is actively growing — i.e. the
// last delta arrived within STREAM_IDLE_MS. Purely presentational: it drives a
// faint typing caret at the tail of the answer so a live stream feels alive.
// Derived ONLY from the `content` prop (which the parent already updates per
// flush) — it never touches the SSE read loop / setMessages pipeline. Settles
// to false a beat after the stream stops, so a finished answer shows no caret.
const STREAM_IDLE_MS = 700;
function useIsStreaming(content: string): boolean {
  const [streaming, setStreaming] = useState(false);
  const prev = useRef(content);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (content === prev.current) return;
    prev.current = content;
    // A real new chunk arrived → caret on; re-arm the idle timer.
    if (content) setStreaming(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setStreaming(false), STREAM_IDLE_MS);
  }, [content]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return streaming;
}

// ── Bidi base-direction helper ─────────────────────────────────────────────
// THE ONE base-direction rule shared across every chat surface (answer blocks,
// reasoning, table cells, user bubble). dir="auto" is NOT enough: it picks the
// base direction from the FIRST strong character only, so an Arabic sentence
// that opens with a Latin term / number / "(" ("GLM 5.2 يتفوّق على المنافسين.")
// is mis-detected as LTR — the whole paragraph then left-aligns and its
// trailing punctuation flips to the wrong side. Instead we compute the base
// direction from the DOMINANT script: if the text contains any strong Arabic
// letters we treat the block as RTL; otherwise LTR; empty/neutral → "auto" so a
// number-only / symbol-only fragment defers to the surrounding context. Digits
// and punctuation are intentionally IGNORED (they are bidi-neutral and must not
// vote). Inline Latin runs still render LTR via per-run isolation (<bdi>), so the
// embedded term reads correctly without dragging the block's base direction.
// Strong-RTL scripts. Adds Arabic Extended-B (U+0870–U+089F — sits in the gap
// between Arabic Supplement 0750–077F and Arabic Extended-A 08A0–08FF, so
// letters like the Quranic annotation marks there were previously voted LTR)
// and Arabic Extended-C (U+10EC0–U+10EFF, astral → needs the /u flag). The /u
// flag is otherwise inert for these BMP literal ranges.
const RTL_CHARS = /[؀-ۿݐ-ݿࡰ-࢟ࢠ-ࣿﭐ-﷿ﹰ-﻿܀-ݏ\u{10EC0}-\u{10EFF}]/u;
const LTR_CHARS = /[A-Za-zÀ-ɏḀ-ỿ]/;
function baseDir(text: string): "rtl" | "ltr" | "auto" {
  if (!text) return "auto";
  if (RTL_CHARS.test(text)) return "rtl";
  if (LTR_CHARS.test(text)) return "ltr";
  return "auto";
}
// dirOf(children) — base direction for a react-markdown block, derived from its
// flattened text via the shared baseDir() rule.
function dirOf(children: React.ReactNode): "rtl" | "ltr" | "auto" {
  return baseDir(extractText(children));
}

// isolateBareRuns — wraps maximal runs of Latin letters / digits / inline
// ASCII-punctuation in <bdi> so they become directional isolates inside Arabic
// (RTL) prose. This is the highest-leverage bidi fix: react-markdown emits an
// English term typed inside an Arabic sentence ("استخدم GPT 5.5 مع DeepSeek V4
// Pro.") as a BARE text node — only markdown <a>/<code>/<strong> get isolated
// today, so a plain Latin/number run lets UAX#9 reorder the surrounding Arabic
// neutrals (the full stop after "Pro", version numbers) to the wrong side. <bdi>
// defaults to unicode-bidi:isolate, turning each run into a neutral-free atom
// that can't reorder its Arabic context. Only applied when the block is RTL
// (Arabic present) — in an LTR block the bare runs are already in-context.
const BARE_LATIN_RUN =
  /[A-Za-z0-9][A-Za-z0-9 .,;:!?%$#&@~^*+=_/\\|()[\]{}<>"'`–—-]*[A-Za-z0-9)\]}]|[A-Za-z0-9]/g;
function isolateBareRuns(children: React.ReactNode, rtl: boolean): React.ReactNode {
  if (!rtl) return children;
  return React.Children.map(children, (child) => {
    if (React.isValidElement(child)) {
      const el = child as React.ReactElement<{ children?: React.ReactNode }>;
      // Don't descend into elements that already isolate their own content
      // (links, code, citation chips, bdi) — re-wrapping would be redundant and
      // could double-isolate. Other inline wrappers (strong/em) are recursed.
      if (el.type === "a" || el.type === "code" || el.type === "bdi" || el.props?.children == null) return child;
      return React.cloneElement(el, undefined, isolateBareRuns(el.props.children, rtl));
    }
    if (typeof child !== "string" || !LTR_CHARS.test(child)) return child;
    const parts: React.ReactNode[] = [];
    let last = 0;
    let m: RegExpExecArray | null;
    BARE_LATIN_RUN.lastIndex = 0;
    let key = 0;
    while ((m = BARE_LATIN_RUN.exec(child)) !== null) {
      if (m.index > last) parts.push(child.slice(last, m.index));
      parts.push(<bdi key={`b${key++}`}>{m[0]}</bdi>);
      last = m.index + m[0].length;
    }
    if (last === 0) return child;
    if (last < child.length) parts.push(child.slice(last));
    return parts;
  });
}

function AssistantMessageInner({
  content,
  citations,
  // Incremental model thinking text (new `reasoning` SSE event). Optional —
  // when present, a Claude-style collapsible "Thinking" block renders ABOVE the
  // answer (collapsed by default). Absent → nothing renders, unchanged layout.
  reasoning,
  // Web search source list (new `sources` SSE event): [{title?, url}]. Optional.
  // P3: the bottom "Sources" rail of web cards was REMOVED (it duplicated the
  // inline citation pills + the collapsed search-activity panel), so this prop
  // is intentionally no longer destructured/rendered here. It stays on the prop
  // TYPE (and the memo comparator) so callers in page.tsx pass it unchanged and
  // a future re-introduction is a one-line revert.
  // Per-search activity steps (new `search` SSE event): [{query, results}], one
  // per web search the model ran, in order. Optional — when present, a Claude-
  // style collapsible panel renders per search in the muted process layer ABOVE
  // the answer (same family as the Thinking block). Absent → nothing renders.
  searches,
  // `done` is true once this turn has finished streaming. It is OPTIONAL and
  // defaults to true so every existing caller (which passes only content +
  // citations) keeps the prior behaviour. The streaming chat surfaces can pass
  // done={!sending} so the "Open in Canvas" button is suppressed while the
  // fenced code block is still half-streamed (clicking it then would freeze a
  // truncated/garbled artifact — see audit H29/M47).
  done = true,
}: {
  content: string;
  citations?: Citation[];
  reasoning?: string;
  sources?: WebSource[];
  searches?: WebSearchStep[];
  done?: boolean;
}) {
  // Holds the 1-based citation number (card.n) whose raw-retrieval excerpt is
  // expanded in the bottom doc-card grid, or null. Keyed by `n` (not array
  // index) so it stays correct now that the grid renders a FILTERED subset of
  // cards (mcp/file only) — the index no longer equals card.n - 1.
  const [openCitation, setOpenCitation] = useState<number | null>(null);
  const { s, locale } = useUI();

  // Stable per-mount id used ONLY to namespace GFM footnote anchors
  // (user-content-fn-1, user-content-fn-1-back, …). remark-gfm's default
  // clobberPrefix is the same literal string for every message, so two
  // footnoted turns in one transcript collide on id — clicking turn A's
  // footnote-1 back-reference can jump into turn B's DOM. useId() gives each
  // mounted AssistantMessage its own namespace with zero prop-threading.
  const footnoteId = useId();

  // The parent <Transcript> updates this row's `content` on every streamed
  // flush (~60/s while a turn streams). Re-running <ReactMarkdown> over the
  // FULL accumulated string on each flush is O(N²) over the answer length and
  // pins the main thread on long answers. Throttle the value actually handed
  // to the parser to at most one parse per THROTTLE_MS, with a trailing-edge
  // update so the final, complete answer is always rendered once the stream
  // settles. Identity (===) of `content` short-circuits when unchanged.
  const renderContent = useThrottledContent(content || "", done);
  // Faint typing caret at the tail while the answer is still streaming in.
  const streaming = useIsStreaming(content || "");

  // KaTeX math (deferred item C). Same lazy-gate shape as needsHighlight: only a
  // SETTLED message whose answer body OR reasoning contains a plausible math
  // delimiter (MATH_RE — display $$…$$, \(…\), \[…\], or a conservative single-$
  // span) pays for the remark-math + rehype-katex chunk. Gating on `done` also
  // avoids re-parsing a half-typed `$…` mid-stream (which would flash broken).
  const needsMath = done && (MATH_RE.test(renderContent || "") || MATH_RE.test(reasoning || ""));
  const { remarkMath: remarkMathPlugin, rehypeKatex: rehypeKatexPlugin } = useMathPlugins(needsMath);

  // Message-scoped remark pipelines. remark-gfm carries the per-message footnote
  // clobberPrefix (OUT-23); remark-math is appended ONLY once loaded so math
  // delimiters become math nodes for rehype-katex to render. Depends on
  // remarkMathPlugin so the array identity flips (forcing a re-parse) the tick
  // the plugin resolves.
  const footnoteRemarkPlugins = React.useMemo(() => {
    const arr: unknown[] = [[remarkGfm, { clobberPrefix: `fn-${footnoteId}-` }]];
    if (remarkMathPlugin) arr.push([remarkMathPlugin, {}]);
    return arr as never;
  }, [footnoteId, remarkMathPlugin]);
  // Reasoning gets its OWN clobberPrefix suffix so a footnoted Thinking block
  // can't collide with a footnoted answer body in the same message (both
  // would otherwise number from footnote 1 under the same fn-{id}- prefix).
  const reasoningRemarkPlugins = React.useMemo(() => {
    const arr: unknown[] = [[remarkGfm, { clobberPrefix: `fn-${footnoteId}-r-` }]];
    if (remarkMathPlugin) arr.push([remarkMathPlugin, {}]);
    return arr as never;
  }, [footnoteId, remarkMathPlugin]);

  // A settled deep-research REPORT is shown as a compact Document card that opens
  // the full report in the right-side Canvas panel (Claude-style) — NOT dumped
  // inline. Detection is pure-content (leading "# " title + a "## " section +
  // length) so it recomputes identically on reload/share/branch with no flag
  // threading. Falls back to the inline render where Canvas isn't available
  // (the public /s share page has no CanvasProvider → enabled:false).
  const canvas = useCanvas();
  const isReport = isResearchReport(content || "", done);
  const asDocumentCard = isReport && canvas.enabled;

  // Web-search activity to surface above the answer. Some providers (Qwen /
  // DeepSeek via DashScope) ground a deep-research report in the web but do NOT
  // emit structured per-search results, so `searches` arrives empty even though
  // the report is full of inline citations. For a settled report we fall back to
  // DERIVING the source list from the report's own inline links, so the chat
  // always shows "Researching the web… → sources" between Thinking and the result.
  const effectiveSearches = React.useMemo<WebSearchStep[] | undefined>(() => {
    if (searches && searches.length) return searches;
    if (!isReport) return undefined;
    const src = extractReportSources(content || "");
    return src.length ? [{ query: "", results: src }] : undefined;
  }, [searches, isReport, content]);

  const cards = React.useMemo(
    () => (citations && citations.length ? normaliseCitations(citations) : []),
    [citations],
  );
  // P3: the bottom numbered-source grid now renders ONLY for non-web grounding
  // (MCP connectors + uploaded files). Web sources are surfaced INLINE as
  // citation pills inside the prose (see CitationPill / the `a` override) plus
  // in the collapsed "Searched the web" activity panel, so a duplicate bottom
  // grid of the same web pages is dropped. Keep web cards' `n`/ordering intact
  // for the [n] markers (linkify still resolves them) — we just don't render
  // the web cards in the footer.
  const docCards = React.useMemo(
    () => cards.filter((c) => c.kind === "mcp" || c.kind === "file"),
    [cards],
  );
  const cardByN = React.useMemo(() => {
    const m = new Map<number, SourceCardData>();
    for (const c of cards) m.set(c.n, c);
    return m;
  }, [cards]);

  // Turn inline [n] markers in the prose into clickable references: web sources
  // open the page in a new tab; MCP/file sources scroll to and expand their
  // card in the Sources footer. Applied to the text-bearing markdown elements.
  const linkifyRefs = (children: React.ReactNode): React.ReactNode => {
    if (cardByN.size === 0) return children;
    return React.Children.map(children, (child) => {
      // Recurse into nested inline elements (emphasis, etc.) so a [n] marker
      // that react-markdown split into a child element is still linkified.
      // Skip <a> elements — linkifying inside an anchor would nest <a> in <a>.
      if (React.isValidElement(child)) {
        const el = child as React.ReactElement<{ children?: React.ReactNode }>;
        if (el.type === "a" || el.props?.children == null) return child;
        return React.cloneElement(el, undefined, linkifyRefs(el.props.children));
      }
      if (typeof child !== "string" || !child.includes("[")) return child;
      const parts = child.split(/(\[\d+\])/g);
      if (parts.length === 1) return child;
      return parts.map((part, i) => {
        const mt = /^\[(\d+)\]$/.exec(part);
        const card = mt ? cardByN.get(Number(mt[1])) : undefined;
        if (!card) return part;
        if (card.url) {
          return (
            <CiteRef key={i} card={card} label={part}
              href={card.url} external locale={locale} />
          );
        }
        return (
          <CiteRef key={i} card={card} label={part}
            href={`#src-${card.n}`}
            locale={locale}
            onClick={(e) => {
              e.preventDefault();
              setOpenCitation(card.n);
              if (typeof document !== "undefined") {
                document.getElementById(`src-${card.n}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
              }
            }} />
        );
      });
    });
  };

  // Compose the two text transforms applied to every prose block: (1) turn [n]
  // markers into citation chips, then (2) isolate bare Latin/number runs in
  // <bdi> when the block is RTL so they can't reorder the surrounding Arabic.
  // `rtl` is the block's computed base direction (dominant-script, NOT first-
  // strong-char) — only RTL blocks need the inline isolation pass.
  const linkify = (children: React.ReactNode, rtl: boolean): React.ReactNode =>
    isolateBareRuns(linkifyRefs(children), rtl);

  // Highlight plugin: gated on `done` AND on the content actually containing a
  // fenced code block, then LAZY-LOADED. Two wins folded together:
  //   * Streaming gate — while `!done` the highlighter is OFF entirely (empty
  //     plugin array), not just its auto-detect. lowlight/highlight.js tokenizes
  //     the WHOLE growing code block on every ~120ms re-parse, which is O(N²) CPU
  //     on the main thread for long/code-heavy answers; an unlabeled fence
  //     already renders plain while streaming, so plain-during-stream is the
  //     existing behaviour. The done false→true flip already forces a re-render
  //     (memo comparator), so the final settled parse highlights everything once.
  //   * Lazy load — the plugin (lowlight + highlight.js) is fetched only once a
  //     settled answer contains a ``` fence, keeping it OUT of the home/chat
  //     initial bundle. Until it resolves a fence renders unhighlighted (same DOM
  //     as an unknown language), then a follow-up render attaches the classes.
  // `detect: true` once settled matches the prior final-render behaviour
  // (auto-detect unlabeled fences); `ignoreMissing: true` keeps an unknown
  // language token a no-op instead of throwing.
  // Gate on a fence existing anywhere that uses this plugin array: the answer
  // body OR the reasoning panel (both render through the same rehypePlugins), so
  // a Thinking block that contains a fence still highlights once settled exactly
  // as before. (reasoning is the only other consumer of this array.)
  const needsHighlight =
    done && (/```/.test(renderContent || "") || /```/.test(reasoning || ""));
  const rehypeHighlightPlugin = useRehypeHighlight(needsHighlight);
  // rehype pipeline: rehype-katex first (turns remark-math's math nodes into
  // KaTeX HTML — throwOnError:false so a malformed \frac renders the raw source
  // in an error span instead of crashing the whole tree), then rehype-highlight
  // for code fences. Each plugin is appended only once its lazy chunk resolves,
  // so the array is empty on the initial render of a plain answer.
  const rehypePlugins = React.useMemo(() => {
    const arr: unknown[] = [];
    if (rehypeKatexPlugin) arr.push([rehypeKatexPlugin, { throwOnError: false }]);
    if (rehypeHighlightPlugin) arr.push([rehypeHighlightPlugin, { detect: true, ignoreMissing: true }]);
    return arr as never;
  }, [rehypeHighlightPlugin, rehypeKatexPlugin]);

  // OUT-1: same shape as needsHighlight above — gate the `pre` override's
  // mermaid-routing check (and the mermaid+DOMPurify lazy-load it triggers)
  // on the SETTLED content actually containing a ```mermaid fence, so a
  // message with zero diagrams never pays for the language-detection lookup
  // (let alone the dynamic import). Derived from renderContent (the same
  // pre-fence-balancing throttled text needsHighlight already reads) rather
  // than the later renderMarkdown memo — a ```mermaid fence's presence as a
  // substring is unaffected by renderMarkdown's trailing-line/fence-balancing
  // touch-ups, so this fires on the identical set of messages either way,
  // without needing to hoist renderMarkdown above this line. Reasoning panels
  // don't get diagrams (Thinking text is prose, not an answer surface with
  // Canvas/Copy affordances) — this only gates the answer body's own pre.
  const needsMermaid = done && /```mermaid\b/.test(renderContent || "");

  // The shared markdown components map — reused for BOTH the answer body and the
  // reasoning panel so Thinking text gets identical paragraph/list/table/code
  // formatting + bidi handling. linkify/locale/done are closed over.
  // baseRtl — is THIS message's base direction RTL? Threaded into the table
  // cell overrides so a model-authored `---:` (physical text-align:right) is
  // remapped to the LOGICAL end in a mirrored RTL table (see td/th below).
  const baseRtl = baseDir(renderContent || "") === "rtl";
  const mdComponents = React.useMemo(
    () => makeMarkdownComponents({ linkify, locale, done, allowDiagrams: needsMermaid, baseRtl }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [locale, done, cardByN, needsMermaid, baseRtl],
  );

  // Normalize the throttled render copy, then stabilize partial markdown WHILE
  // STREAMING so half-typed constructs don't render broken-then-snap:
  //   * collapse 3+ blank-line runs + strip leading blanks (no empty leading
  //     paragraph / top gap from a model that emits a leading "\n\n");
  //   * (streaming only) if the tail is inside an unterminated ``` fence (odd
  //     count of fence lines), append a temporary closing ``` so the half-fence
  //     renders as a bounded code block instead of swallowing the rest of the
  //     message into one giant <pre> that reflows when the fence finally closes;
  //   * (streaming only) drop a trailing partial line so a half-typed table row
  //     / heading isn't parsed mid-token (boundary-aware render).
  // The raw `content` used for copy/persistence is NEVER touched.
  const renderMarkdown = React.useMemo(() => {
    let md = (renderContent || "")
      .replace(/\r\n?/g, "\n")
      .replace(/[ \t]+$/gm, "")
      .replace(/\n{3,}/g, "\n\n")
      .replace(/^\n+/, "");
    if (!done) {
      // Render only up to the last completed line so a half-typed final line is
      // never parsed (kills most mid-line table/heading flicker).
      const nl = md.lastIndexOf("\n");
      if (nl >= 0) md = md.slice(0, nl + 1);
      // Balance an unterminated fence so the open code block is bounded. Match
      // CommonMark's actual fence grammar — up to 3 leading spaces of
      // indentation, then 3+ backticks OR 3+ tildes — not just an
      // unindented ``` literal. The old /^```/gm missed an indented fence
      // (common inside a list item) or a ~~~ fence entirely, so an odd count
      // went undetected and the rest of the stream got swallowed into one
      // giant unbounded <pre> until the real closer finally arrived.
      const fenceMatches = md.match(/^ {0,3}(```+|~~~+)/gm) || [];
      if (fenceMatches.length % 2 === 1) {
        // Close with a fence matching the LAST opener's marker + run length
        // (a ```` closer can't close a ~~~ opener, and a shorter run can't
        // close a longer one per CommonMark) so the synthesized closer is
        // actually valid against whichever fence is left open.
        const lastOpener = fenceMatches[fenceMatches.length - 1].trimStart();
        md += `${lastOpener}\n`;
      }
    }
    return md;
  }, [renderContent, done]);

  return (
    <div className="msg msg-assistant">
      {reasoning ? (
        <ReasoningBlock
          text={reasoning}
          // While the answer hasn't started yet, the model is still thinking —
          // show the animated dots. Once content streams, the reasoning is done.
          streaming={!content}
          locale={locale}
          components={mdComponents}
          rehypePlugins={rehypePlugins}
          remarkPlugins={reasoningRemarkPlugins}
        />
      ) : null}
      {effectiveSearches && effectiveSearches.length > 0 ? (
        // A deep-research turn runs many searches — collapse them into ONE tidy
        // "Research complete · N searches · M sources" card (Claude-style) instead
        // of a tall ladder of panels. A report always uses the summary card (even
        // when its sources were derived from inline citations); a plain 1-2 search
        // turn keeps the inline list.
        isReport || effectiveSearches.length >= 3 ? (
          <ResearchSummary searches={effectiveSearches} streaming={!content} locale={locale} />
        ) : (
          <SearchActivity
            // While no answer text has arrived yet, the latest search is still in
            // flight ("Searching…" + dots). Once content streams, they all settle.
            searches={effectiveSearches}
            streaming={!content}
            locale={locale}
          />
        )
      ) : null}
      {asDocumentCard ? (
        // The report body lives in the right-side Canvas panel — the chat shows
        // only a compact, clickable Document card (Claude-style).
        <ReportDocumentCard
          title={extractReportTitle(content)}
          snippet={extractReportSnippet(content)}
          locale={locale}
          onOpen={() => canvas.open({ kind: "document", markdown: content, code: content, title: extractReportTitle(content) })}
        />
      ) : (
        <>
      <div className="md-body" dir={baseDir(renderMarkdown)} lang={baseDir(renderMarkdown) === "rtl" ? "ar" : "en"} data-streaming={streaming && !!content && !done ? "true" : undefined}>
        <ReactMarkdown
          remarkPlugins={footnoteRemarkPlugins}
          // Syntax-highlight fenced code blocks. rehype runs AFTER remark on the
          // parsed tree, so this adds class="hljs language-x" to each fence's
          // <code> and wraps tokens in <span class="hljs-*"> children — coloured
          // by the .hljs-* theme in dashboard.css. The plugin array is empty
          // while streaming (highlighter gated OFF until `done` — fences render
          // plain, exactly as an unlabeled fence already does mid-stream) and is
          // additionally lazy-loaded only when a settled answer contains a ```
          // fence (see the rehypePlugins memo). The final settled parse runs the
          // highlighter once with detect:true + ignoreMissing:true, so the
          // finished answer is highlighted identically to before.
          rehypePlugins={rehypePlugins}
          // Allow only http(s):, mailto:, and relative URLs. Defence in depth
          // against a future regression where the backend forwards user-
          // controlled markdown — javascript:, data:, and chrome-extension:
          // URLs are stripped (rendered as plain text). Tested by
          // apps/web/app/lib/url-transform.test.ts.
          urlTransform={safeUrlTransform}
          components={mdComponents}
        >
          {renderMarkdown}
        </ReactMarkdown>
      </div>
      {/* Bottom source-card grid: ONLY non-web grounding (MCP connectors +
          uploaded files) — those still need an inspectable card with a
          raw-retrieval excerpt. Web sources are inline pills + in the collapsed
          search-activity panel, so their bottom grid (and the duplicate
          WebSources rail) is intentionally NOT rendered. */}
      {docCards.length > 0 && (
        <SourceCards
          cards={docCards}
          label={s.sources}
          openN={openCitation}
          onToggle={(n) => setOpenCitation(openCitation === n ? null : n)}
          locale={locale}
        />
      )}
      {/* "Export report (PDF)" — shown on a settled REPORT: a long answer that
          opens with a top-level "# " title (deep-research reports always do; the
          backend prompt enforces it). Gating on the leading H1 keeps the button
          off ordinary chat replies (and the public share page) without threading
          a deepResearch flag through the streaming/persistence pipeline. */}
      {done && (content?.length ?? 0) >= REPORT_MIN_CHARS && /^\s*#\s/.test(content) ? (
        <ReportPdfButton markdown={content} locale={locale} />
      ) : null}
        </>
      )}
    </div>
  );
}

// NUMERIC_CELL — matches a cell whose content is a bare number/money/percent/
// multiplier (optionally signed, thousands-separated, parenthesised for
// negatives). Used to auto-detect numeric columns for right-alignment when
// the model didn't author explicit GFM `---:` alignment.
const NUMERIC_CELL = /^[\s]*[-+(]?[$€£¥]?\s?\d[\d,._\s]*(\.\d+)?\s?[%×xX]?\)?\s*$/;

// columnNumericMask — walks an already-rendered <thead>/<tbody> tree (the
// `children` a `table` override receives are the FULLY rendered <tr>/<td>
// elements from the td/th overrides below, since React renders depth-first)
// and returns, per column index, whether ≥60% of that column's DATA cells
// (header excluded) look numeric. Used only as a fallback — an explicit GFM
// alignment (style.textAlign from `:---:`/`---:`) always wins over this guess.
function columnNumericMask(children: React.ReactNode): boolean[] {
  const counts: { num: number; total: number }[] = [];
  const visitRow = (row: React.ReactNode, isHeaderRow: boolean) => {
    if (!React.isValidElement(row)) return;
    const cells = React.Children.toArray(
      (row as React.ReactElement<{ children?: React.ReactNode }>).props?.children
    );
    cells.forEach((cell, i) => {
      if (isHeaderRow) return; // header text itself never votes
      if (!counts[i]) counts[i] = { num: 0, total: 0 };
      const txt = extractText(cell).trim();
      if (!txt) return;
      counts[i].total++;
      if (NUMERIC_CELL.test(txt)) counts[i].num++;
    });
  };
  const visitSection = (section: React.ReactNode) => {
    if (!React.isValidElement(section)) return;
    const tag = (section as React.ReactElement).type;
    const isHead = tag === "thead";
    const rows = React.Children.toArray(
      (section as React.ReactElement<{ children?: React.ReactNode }>).props?.children
    );
    rows.forEach((row) => visitRow(row, isHead));
  };
  React.Children.forEach(children, visitSection);
  return counts.map((c) => c.total > 0 && c.num / c.total >= 0.6);
}

// applyColumnAlign — clones each data cell in the tree, stamping
// data-align="right" on columns the numeric mask flagged UNLESS the cell
// already carries an explicit inline textAlign (author's GFM `:---:`/`---:`
// wins). Header cells in numeric columns are stamped too so the label sits
// over its column.
function applyColumnAlign(children: React.ReactNode, mask: boolean[]): React.ReactNode {
  if (!mask.some(Boolean)) return children;
  const mapRow = (row: React.ReactNode) => {
    if (!React.isValidElement(row)) return row;
    const rowEl = row as React.ReactElement<{ children?: React.ReactNode }>;
    const cells = React.Children.toArray(rowEl.props?.children).map((cell, i) => {
      if (!React.isValidElement(cell) || !mask[i]) return cell;
      const cellEl = cell as React.ReactElement<{ style?: React.CSSProperties }>;
      if (cellEl.props?.style?.textAlign) return cell; // explicit GFM alignment wins
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- stamping
      // an extra DOM data-* attribute onto a typed td/th element; cloneElement's
      // generic can't express "existing props + one more arbitrary attribute".
      return React.cloneElement(cellEl as React.ReactElement<any>, { "data-align": "right" });
    });
    return React.cloneElement(rowEl, undefined, cells);
  };
  const mapSection = (section: React.ReactNode) => {
    if (!React.isValidElement(section)) return section;
    const sectionEl = section as React.ReactElement<{ children?: React.ReactNode }>;
    const rows = React.Children.toArray(sectionEl.props?.children).map(mapRow);
    return React.cloneElement(sectionEl, undefined, rows);
  };
  return React.Children.map(children, mapSection);
}

// makeMarkdownComponents — the ONE react-markdown components map, shared by the
// answer body AND the reasoning panel so both render with identical typography
// + bidi handling. Each text-bearing block computes its base direction from its
// DOMINANT script (dirOf, not dir="auto") so an Arabic sentence opening with a
// Latin token / number stays RTL; inline Latin runs are isolated LTR via <bdi>
// (linkify's isolateBareRuns pass) so the embedded term still reads correctly.
function makeMarkdownComponents({
  linkify,
  locale,
  done,
  // OUT-1: true only when the SETTLED message actually contains a
  // ```mermaid fence (see needsMermaid in AssistantMessageInner). Defaults to
  // false so every OTHER caller of makeMarkdownComponents (the reasoning
  // panel via ReasoningBlock, and any future consumer that doesn't pass it)
  // keeps today's exact behaviour — a ```mermaid fence there still renders as
  // plain code, never attempts a diagram.
  allowDiagrams = false,
  // True when the whole message reads RTL. In a mirrored RTL table a physical
  // text-align (from GFM `---:`/`:---`) lands numeric columns on the wrong
  // (visual) side; when this is set the td/th overrides remap right→end and
  // left→start so author alignment follows the logical, mirrored axis.
  baseRtl = false,
}: {
  linkify: (children: React.ReactNode, rtl: boolean) => React.ReactNode;
  locale: Locale;
  done: boolean;
  allowDiagrams?: boolean;
  baseRtl?: boolean;
}): Components {
  // logicalAlign — remap remark-gfm's PHYSICAL text-align (from `---:`/`:---`)
  // to the LOGICAL axis when the table is mirrored RTL. react-markdown renders
  // `---:` as style.textAlign:"right" (absolute) which, in an RTL table, lands a
  // numeric column on the left — the opposite side from the auto-detected
  // (logical `end`) fallback and colliding with the row-label column. In RTL we
  // therefore translate right→end and left→start; center is unaffected, and the
  // no-style / LTR cases pass through untouched (identical to before).
  const logicalAlign = (style: React.CSSProperties | undefined): React.CSSProperties | undefined => {
    if (!baseRtl || !style || !style.textAlign) return style;
    if (style.textAlign === "right") return { ...style, textAlign: "end" };
    if (style.textAlign === "left") return { ...style, textAlign: "start" };
    return style;
  };
  return {
    // Links. The model writes each factual claim followed immediately by a
    // Markdown link whose visible text is JUST the source host. Those in-answer
    // source links render as compact Claude-style CITATION PILLS; a regular
    // descriptive link keeps the plain bidi-isolated anchor (dir="auto" so an
    // Arabic-led label self-orients). Gated on looksLikeCitationLink(href,
    // children): only a link whose visible text IS (or looks like) a bare host
    // pills — a descriptive anchor ("the official pricing page") falls through
    // to the plain <a> so its wording survives instead of being replaced by a
    // domain chip.
    a: ({ href, children }) =>
      looksLikeCitationLink(href, children) ? (
        <CitationPill href={href || ""} locale={locale}>{children}</CitationPill>
      ) : (
        <a href={href} target="_blank" rel="noopener noreferrer" dir="auto"><bdi>{children}</bdi></a>
      ),
    // Markdown images route through MediaEmbed (persisted Image/Video gens; an
    // onError swap self-heals older video saves). Sizing/rounding is in CSS
    // (.md-body img.msg-media-img) so a model-supplied inline image can't
    // overflow the reading column.
    img: ({ src, alt }) => (
      <MediaEmbed src={typeof src === "string" ? src : ""} alt={typeof alt === "string" ? alt : ""} />
    ),
    // Inline `code` (latin identifiers, model ids, $prices) inside Arabic text
    // reorders wrong without isolation. react-markdown v9 dropped the `inline`
    // prop, so distinguish inline from a fenced block by the absence of a
    // `language-*` class (fences carry it). dir="ltr" on the element is the
    // load-bearing isolation source (not just the shared CSS rule), so a latin
    // code span embedded in Arabic prose stays LTR even if the CSS cascade
    // changes; the <bdi> is dropped as redundant. Block code stays in CodeBlock.
    code: ({ className, children }) =>
      /\blanguage-/.test(className || "") ? (
        <code className={className}>{children}</code>
      ) : (
        <code className={className} dir="ltr">{children}</code>
      ),
    // Fenced code → CodeBlock (hover Copy + Open in Canvas). OUT-1: when this
    // settled message contains a ```mermaid fence (allowDiagrams), route
    // through DiagramOrCode instead, which renders the diagram and degrades
    // to this SAME CodeBlock on any parse/render/sanitize failure — every
    // non-mermaid fence, and every fence while allowDiagrams is false (no
    // mermaid anywhere in this message, or still streaming), takes the exact
    // pre-OUT-1 CodeBlock path with zero added work.
    pre: ({ children }) =>
      allowDiagrams ? (
        <DiagramOrCode done={done} locale={locale}>{children}</DiagramOrCode>
      ) : (
        <CodeBlock done={done}>{children}</CodeBlock>
      ),
    // Block text. Base direction is the DOMINANT script of the block (dirOf),
    // not dir="auto"'s first-strong-char heuristic — so a number/latin-led
    // Arabic sentence stays RTL and its neutrals/punctuation resolve correctly.
    // linkify(children, rtl) turns [n] into chips AND isolates bare latin runs
    // in <bdi> when the block is RTL.
    p: ({ children }) => { const d = dirOf(children); return <p dir={d} lang={d === "rtl" ? "ar" : undefined}>{linkify(children, d === "rtl")}</p>; },
    // Forward remark-gfm's `className` ("task-list-item" on a GFM `- [ ]`
    // item) — dropping it (destructuring only children, as before) silently
    // broke the .md-body li.task-list-item CSS: the checkbox rendered raw/
    // unstyled and the item kept its stray bullet.
    li: ({ children, className }) => { const d = dirOf(children); return <li className={className} dir={d} lang={d === "rtl" ? "ar" : undefined}>{linkify(children, d === "rtl")}</li>; },
    // List CONTAINERS need their OWN direction: the marker side + the logical
    // padding-inline-start resolve against the <ul>/<ol>'s computed direction,
    // not the <li>'s. dir="auto" here picks RTL from the items' first strong
    // char so Arabic bullets/numbers sit on the right. `start` is preserved so
    // ordered lists that begin at n≠1 keep their numbering. className is
    // forwarded too — GFM stamps "contains-task-list" on a task-list <ul> so
    // .md-body ul.contains-task-list (kill the disc, tighten inset) can match.
    ul: ({ children, className }) => <ul className={className} dir={dirOf(children)}>{children}</ul>,
    ol: ({ children, start }) => <ol dir={dirOf(children)} start={typeof start === "number" ? start : undefined}>{children}</ol>,
    // GFM task-list checkbox. remark-gfm emits a disabled <input type=checkbox
    // checked?> as the first child of a task-list <li> — react-markdown has no
    // default override, so it previously fell through to a bare, unthemed
    // native control. Force it read-only (checked state is fixed content, not
    // user-editable) and drop any non-checkbox input defensively (markdown
    // never emits one, but this keeps the override inert if it ever does).
    input: ({ type, checked }) =>
      type === "checkbox" ? (
        <input type="checkbox" checked={!!checked} disabled readOnly />
      ) : null,
    // strong/em are inline subtrees ALWAYS nested inside a linkifying block
    // override whose linkify already recurses into them, so they must NOT call
    // linkify again. <bdi> gives belt-and-braces isolation parity with code/a
    // even if the shared unicode-bidi CSS rule ever regresses.
    strong: ({ children }) => <strong><bdi>{children}</bdi></strong>,
    em: ({ children }) => <em><bdi>{children}</bdi></em>,
    // Tables. tableDir is computed ONCE from the table's flattened text and put
    // on BOTH the wrapper and the <table> itself: the wrapper needs it so the
    // scroll/frame chrome (OUT-4) reads the right way in a mixed-direction
    // message, and the <table> needs an ACTUAL dir=rtl (not dir="auto") for the
    // dashboard.css `[dir="rtl"] .md-body table` column-mirroring rule to fire
    // (auto never matches an attribute selector). tabIndex is gated to tables
    // that can actually overflow (>4 cols is a cheap, cache-free proxy — a
    // real overflow check would need a post-mount ref measurement) so a short
    // 2-3 column table isn't a pointless tab stop. Numeric columns are
    // detected from the fully-rendered cell tree (columnNumericMask) and
    // stamped as data-align="right" (applyColumnAlign) so money/%/count
    // columns align like a real spreadsheet without the model having to author
    // GFM `---:` alignment (explicit author alignment still wins).
    table: ({ children }) => {
      const tableDir = dirOf(children);
      const mask = columnNumericMask(children);
      const aligned = applyColumnAlign(children, mask);
      const colCount = mask.length;
      return (
        <div
          className="md-table-wrap"
          dir={tableDir}
          role="region"
          aria-label={locale === "ar" ? "جدول" : "table"}
          tabIndex={colCount > 4 ? 0 : undefined}
        >
          {/* OUT-21: a per-table hover Copy so a table drops into Sheets/Excel
              as real cells (TSV) instead of markdown pipes when pasted, while
              still copying an HTML <table> (text/html) for Docs/Slack. Reads
              the LIVE DOM at click time (post-render, incl. any RTL column
              mirroring) rather than re-deriving from `children`, so the copy
              always matches what's on screen. */}
          <TableCopyButton locale={locale} />
          <table dir={tableDir}>{aligned}</table>
        </div>
      );
    },
    // Cells forward remark-gfm's computed alignment (style={{textAlign}} from
    // `:---:` / `---:`) — destructuring only `children` before silently dropped
    // every author-intended right/center column. <bdi> isolates each cell value
    // so a numeric cell (with $/%/parentheses/ranges) can't leak its direction
    // into neighbours or flip its punctuation in an RTL table. th gets
    // scope="col" (GFM only emits column headers) for screen-reader association.
    // data-align is stamped post-hoc by applyColumnAlign (OUT-11) in the table
    // override above, once the full column is visible — not computable here
    // per-cell.
    td: ({ children, style }) => { const d = dirOf(children); return <td dir={d} lang={d === "rtl" ? "ar" : undefined} style={logicalAlign(style)}><bdi>{linkify(children, d === "rtl")}</bdi></td>; },
    th: ({ children, style }) => { const d = dirOf(children); return <th scope="col" dir={d} lang={d === "rtl" ? "ar" : undefined} style={logicalAlign(style)}><bdi>{linkify(children, d === "rtl")}</bdi></th>; },
    blockquote: ({ children }) => {
      // GitHub-style callout? `> [!NOTE]` etc. → tinted admonition box.
      const co = parseCallout(children);
      // Children are ALREADY rendered (and [n]-linkified) by the nested block
      // overrides, so render co.body as-is — re-linkifying would re-walk it.
      if (co) return <Callout kind={co.kind} locale={locale}>{co.body}</Callout>;
      // Set dir from the quote's OWN dominant script (dirOf), not the inherited
      // message direction: a lone Arabic quote inside an otherwise-English answer
      // would otherwise inherit LTR and put its accent border-inline-start bar on
      // the LEFT — the wrong side for RTL prose. With dir on the wrapper the
      // logical border side (and the inner <p dir=…>) both resolve to the quote's
      // actual direction. dirOf is dominant-script (not first-strong-char), so a
      // leading latin term no longer flips the bar.
      const d = dirOf(children);
      return <blockquote dir={d} lang={d === "rtl" ? "ar" : undefined}>{linkify(children, d === "rtl")}</blockquote>;
    },
    h1: ({ children }) => { const d = dirOf(children); return <h1 dir={d} lang={d === "rtl" ? "ar" : undefined}>{linkify(children, d === "rtl")}</h1>; },
    h2: ({ children }) => { const d = dirOf(children); return <h2 dir={d} lang={d === "rtl" ? "ar" : undefined}>{linkify(children, d === "rtl")}</h2>; },
    h3: ({ children }) => { const d = dirOf(children); return <h3 dir={d} lang={d === "rtl" ? "ar" : undefined}>{linkify(children, d === "rtl")}</h3>; },
    h4: ({ children }) => { const d = dirOf(children); return <h4 dir={d} lang={d === "rtl" ? "ar" : undefined}>{linkify(children, d === "rtl")}</h4>; },
    h5: ({ children }) => { const d = dirOf(children); return <h5 dir={d} lang={d === "rtl" ? "ar" : undefined}>{linkify(children, d === "rtl")}</h5>; },
    h6: ({ children }) => { const d = dirOf(children); return <h6 dir={d} lang={d === "rtl" ? "ar" : undefined}>{linkify(children, d === "rtl")}</h6>; },
  };
}

// ReportDocumentCard — Claude-style compact document chip for a settled deep-
// research report. The whole card is the click target (a real <button>, keyboard
// accessible); clicking opens the full report in the right-side Canvas panel.
// The report body is NOT rendered inline.
function ReportDocumentCard({
  title,
  snippet,
  onOpen,
  locale,
}: {
  title: string;
  snippet: string;
  onOpen: () => void;
  locale: Locale;
}) {
  const ar = locale === "ar";
  return (
    <div className="report-doc-row">
      <button
        type="button"
        className="report-doc-card"
        onClick={onOpen}
        aria-label={`${ar ? "افتح المستند" : "Open document"}: ${title}`}
        dir="auto"
      >
        <span className="report-doc-thumb" aria-hidden="true">
          <svg viewBox="0 0 24 24" width={22} height={22} fill="none" stroke="currentColor"
               strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <path d="M14 2v6h6" />
            <path d="M8 13h8M8 17h6" />
          </svg>
        </span>
        <span className="report-doc-text">
          <span className="report-doc-title" dir="auto">{title}</span>
          {snippet ? <span className="report-doc-snippet" dir="auto">{snippet}</span> : null}
          <span className="report-doc-kind">{ar ? "مستند" : "Document"}</span>
        </span>
        <svg className="report-doc-go" viewBox="0 0 24 24" width={16} height={16} fill="none"
             stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m9 18 6-6-6-6" />
        </svg>
      </button>
    </div>
  );
}

// "Download PDF" for a long report. Lazily imports the (heavy) jspdf +
// html-to-image pipeline only on click, renders the report markdown to a
// light-themed multi-page A4 PDF, and downloads it. Arabic/RTL-safe (the export
// rasterizes a browser-rendered sheet — see lib/reportPdf).
function ReportPdfButton({ markdown, locale }: { markdown: string; locale: Locale }) {
  const [busy, setBusy] = useState(false);
  const ar = locale === "ar";
  const label = ar ? "تصدير التقرير (PDF)" : "Export report (PDF)";
  return (
    <div className="report-pdf-row">
      <button
        type="button"
        className="report-pdf-btn"
        disabled={busy}
        aria-label={label}
        title={label}
        onClick={async () => {
          if (busy) return;
          setBusy(true);
          try {
            const { downloadReportPdf } = await import("../lib/reportPdf");
            await downloadReportPdf(markdown);
            // Rasterising a long report runs for many seconds and the whole
            // in-app trace of it — the spinner and the "Preparing…" label — is
            // gone by the time it lands, so success and failure both ended as a
            // button that had simply gone back to normal. Nothing else here can
            // say the file reached the disk: the download itself happens in
            // browser chrome the page cannot observe.
            toast.success(ar ? "تم حفظ ملف PDF" : "PDF saved");
          } catch {
            toast.error(ar ? "تعذّر إنشاء ملف PDF. حاول مجددًا." : "Couldn't generate the PDF. Please try again.");
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? (
          <span className="report-pdf-spinner" aria-hidden="true" />
        ) : (
          <svg viewBox="0 0 24 24" width={15} height={15} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <path d="M14 2v6h6" />
            <path d="M12 18v-5" />
            <path d="m9.5 15.5 2.5 2.5 2.5-2.5" />
          </svg>
        )}
        <span>{busy ? (ar ? "جارٍ التحضير…" : "Preparing…") : label}</span>
      </button>
    </div>
  );
}

// ReasoningBlock — Claude-style collapsible "Thinking" panel rendered ABOVE the
// answer. Collapsed by default (user requirement); a small header with a chevron
// toggles it, and subtle animated dots play while the model is still reasoning.
function ReasoningBlock({
  text,
  streaming,
  locale,
  components,
  rehypePlugins,
  remarkPlugins,
}: {
  text: string;
  streaming: boolean;
  locale: Locale;
  // Shared markdown pipeline from the parent so the Thinking body renders with
  // the SAME formatting + bidi handling as the answer (models emit markdown in
  // reasoning too — bold, headings, lists, code, tables).
  components: Components;
  rehypePlugins: never;
  // Message-scoped remark-gfm + clobberPrefix (see footnoteRemarkPlugins in
  // the parent) so footnote ids in a Thinking block don't collide across
  // messages or with the answer body's own footnotes.
  remarkPlugins: unknown;
}) {
  const [open, setOpen] = useState(false);
  const ar = locale === "ar";
  const label = streaming ? (ar ? "يفكّر…" : "Thinking…") : (ar ? "التفكير" : "Thinking");
  // Phase-2 live peek: while the model is still reasoning (no answer text yet),
  // surface the latest ~1 line of reasoning as a muted, truncated subtitle on
  // the COLLAPSED header so the wait feels alive. Once answer content arrives
  // (streaming flips false) the subtitle drops and the header returns to the
  // plain "Thinking" affordance. Presentational only — derived from `text`,
  // which is still received/stored exactly as before.
  const peek = React.useMemo(() => {
    if (!streaming || !text) return "";
    // Last non-empty line, whitespace-collapsed and capped so a long reasoning
    // line can't push the header wider than the column (CSS also ellipsises it).
    const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
    const last = lines.length ? lines[lines.length - 1] : "";
    return last.length > 140 ? last.slice(0, 140) + "…" : last;
  }, [streaming, text]);
  // Show the live subtitle only while collapsed (open state shows the full body).
  const showPeek = streaming && !open && !!peek;
  return (
    <div className="reasoning" data-open={open} data-live={streaming}>
      <button
        type="button"
        className="reasoning-head"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        dir="auto"
      >
        <svg className="reasoning-chev" viewBox="0 0 24 24" width={14} height={14} fill="none"
             stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m9 18 6-6-6-6" />
        </svg>
        <span className="reasoning-headtext">
          <span className="reasoning-label">{label}</span>
          {streaming ? (
            <span className="reasoning-dots" aria-hidden="true"><span /><span /><span /></span>
          ) : null}
          {showPeek ? (
            <span className="reasoning-peek" dir="auto" aria-hidden="true">{peek}</span>
          ) : null}
        </span>
      </button>
      {open ? (
        // Render reasoning through the SAME markdown pipeline as the answer so
        // **bold**/##/lists/`code`/tables format identically (not as literal
        // asterisks/hashes/pipes). CSS keeps .reasoning-body muted via colour
        // only. dir="auto" on the wrapper; each block self-orients via the map.
        <div className="reasoning-body md-body" dir={baseDir(text)} lang={baseDir(text) === "rtl" ? "ar" : "en"}>
          <ReactMarkdown remarkPlugins={remarkPlugins as never} rehypePlugins={rehypePlugins} urlTransform={safeUrlTransform} components={components}>
            {text}
          </ReactMarkdown>
        </div>
      ) : null}
    </div>
  );
}

// SearchActivity — the ordered list of per-search collapsible panels (one per
// web search the model ran), rendered in the muted PROCESS layer above the
// answer (same secondary family as the ReasoningBlock). Only the LAST panel is
// "live" while the turn is still streaming and no answer text has arrived yet;
// once content settles, every panel is a static collapsed header. After all
// searches, a quiet "✓ Done" affordance reassures the search phase finished.
// ResearchSummary — a deep-research turn's many searches folded into ONE
// collapsible card (Claude-style): "Researching the web… / Research complete ·
// N searches · M sources". Collapsed by default; expanding reveals the existing
// per-search panels verbatim. Reuses the quiet .search-panel/.search-head visual
// language so it sits in the same muted process layer above the answer.
function ResearchSummary({
  searches,
  streaming,
  locale,
}: {
  searches: WebSearchStep[];
  streaming: boolean;
  locale: Locale;
}) {
  const ar = locale === "ar";
  const [open, setOpen] = useState(false);
  // Distinct web sources across every search (same de-dupe policy as SearchPanel).
  const sourceCount = React.useMemo(() => {
    const seen = new Set<string>();
    for (const step of searches) {
      for (const r of step.results || []) {
        const url = safeUrlTransform(r.url);
        if (url && /^https?:/i.test(url)) seen.add(url);
      }
    }
    return seen.size;
  }, [searches]);
  // Real (non-empty) queries. Sources derived from a report's inline links carry
  // an empty query, so we then show just the source count (no misleading "1 search").
  const queryCount = searches.filter((s) => s.query && s.query.trim()).length;
  const headLabel = streaming
    ? (ar ? "يبحث في الويب…" : "Researching the web…")
    : (ar ? "اكتمل البحث" : "Research complete");
  const searchPart = ar
    ? `${queryCount} ${queryCount <= 10 ? "عمليات بحث" : "عملية بحث"} · `
    : `${queryCount} ${queryCount === 1 ? "search" : "searches"} · `;
  const sourcesPart = ar
    ? `${sourceCount} مصدر`
    : `${sourceCount} ${sourceCount === 1 ? "source" : "sources"}`;
  const meta = (queryCount > 0 ? searchPart : "") + sourcesPart;
  return (
    <div className="search-panel research-summary" data-open={open} data-live={streaming || undefined}>
      <button type="button" className="search-head" aria-expanded={open} onClick={() => setOpen((v) => !v)} dir="auto">
        <svg className="search-chev" viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor"
             strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
        <span className="search-label">{headLabel}</span>
        <span className="research-summary-meta">{meta}</span>
        {streaming ? (
          <span className="search-dots" aria-hidden="true"><span /><span /><span /></span>
        ) : (
          <svg className="research-summary-check" viewBox="0 0 24 24" width={13} height={13} fill="none" stroke="currentColor"
               strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
        )}
      </button>
      {open ? (
        <div className="research-summary-body">
          {searches.map((step, i) => (
            <SearchPanel key={`search-${i}`} step={step} live={streaming && i === searches.length - 1} locale={locale} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function SearchActivity({
  searches,
  streaming,
  locale,
}: {
  searches: WebSearchStep[];
  streaming: boolean;
  locale: Locale;
}) {
  const ar = locale === "ar";
  return (
    <div className="search-activity">
      {searches.map((step, i) => (
        <SearchPanel
          key={`search-${i}`}
          step={step}
          // The most-recent search is the one in flight while the turn streams
          // and no answer text has landed yet. Earlier searches already settled.
          live={streaming && i === searches.length - 1}
          locale={locale}
        />
      ))}
      {/* Settled affordance: once the answer is streaming/done, mark the search
          phase complete (Claude-style "✓ Done"). Hidden while still searching. */}
      {!streaming ? (
        <div className="search-done" aria-hidden="true">
          <svg viewBox="0 0 24 24" width={13} height={13} fill="none" stroke="currentColor"
               strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
          <span>{ar ? "تم" : "Done"}</span>
        </div>
      ) : null}
    </div>
  );
}

// SearchPanel — one collapsible search step. Collapsed by default; the header
// shows a globe/search icon + the query + the result count on the inline-end
// (or a live "Searching…" + dots while in flight). Expanding reveals the source
// cards for that search. Mirrors the ReasoningBlock header + WebSources cards so
// it shares the muted-secondary look. RTL-correct via logical properties.
function SearchPanel({
  step,
  live,
  locale,
}: {
  step: WebSearchStep;
  live: boolean;
  locale: Locale;
}) {
  const [open, setOpen] = useState(false);
  const ar = locale === "ar";
  // Sanitize + de-dupe the results by URL (same policy as WebSources / markdown
  // links): drop any whose url is stripped as unsafe by safeUrlTransform.
  const items = React.useMemo(() => {
    const seen = new Set<string>();
    const out: { url: string; title: string; domain: string }[] = [];
    for (const r of step.results || []) {
      const url = safeUrlTransform(r.url);
      if (!url || seen.has(url)) continue;
      // safeUrlTransform also passes relative / mailto: / hostname-less URLs;
      // those have no real host (domainOf → "" → "web" favicon) and a relative
      // href would SPA-navigate in a target=_blank card. Require http(s) so a
      // non-web url is simply dropped from this external-web rail.
      if (!/^https?:/i.test(url)) continue;
      seen.add(url);
      const domain = domainOf(url) || "web";
      out.push({ url, title: r.title || domain, domain });
    }
    return out;
  }, [step.results]);
  const count = items.length;
  // Some providers (OpenAI url_citation / Gemini groundingMetadata) emit search
  // events with an empty query, so don't render `Searched the web: ""` — gate
  // the quoted span on a non-empty query and use a colon-less label without it.
  const hasQuery = !!step.query.trim();
  // Header label: live "Searching…" while in flight, else the static
  // "Searched the web: «query»". The query is shown in guillemets/quotes.
  const quoted = ar ? `«${step.query}»` : `"${step.query}"`;
  const headLabel = live
    ? (ar ? "يبحث…" : "Searching…")
    : hasQuery
    ? (ar ? "بحث في الويب:" : "Searched the web:")
    : (ar ? "بحث في الويب" : "Web search");
  const countLabel = ar ? `${count} نتيجة` : `${count} ${count === 1 ? "result" : "results"}`;
  return (
    <div className="search-panel" data-open={open} data-live={live}>
      <button
        type="button"
        className="search-head"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        dir="auto"
      >
        <svg className="search-chev" viewBox="0 0 24 24" width={14} height={14} fill="none"
             stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m9 18 6-6-6-6" />
        </svg>
        {/* Globe glyph — the web-search affordance. */}
        <svg className="search-globe" viewBox="0 0 24 24" width={14} height={14} fill="none"
             stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18" />
          <path d="M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18z" />
        </svg>
        <span className="search-headtext">
          <span className="search-label">{headLabel}</span>
          {hasQuery ? <span className="search-query" dir="auto">{quoted}</span> : null}
          {live ? (
            <span className="search-dots" aria-hidden="true"><span /><span /><span /></span>
          ) : null}
        </span>
        {/* Result count on the inline-end. Hidden while live (count not final). */}
        {!live ? <span className="search-count">{countLabel}</span> : null}
      </button>
      {open && count > 0 ? (
        // Quiet source ROWS (Claude-style): favicon + title (single-line
        // ellipsis) + domain muted on the inline-end. Layout/styling is in
        // .search-body .src-card (dashboard.css); markup order is title before
        // the inline-end domain so it reads left-to-right as a list row.
        <div className="search-body msg-sources-grid">
          {items.map((it, i) => (
            <a
              key={`sp-${i}-${it.url}`}
              className="src-card"
              href={it.url}
              target="_blank"
              rel="noopener noreferrer"
              title={it.url}
              aria-label={`${ar ? "مصدر" : "Source"}: ${it.title}`}
            >
              <span className="src-card-head">
                <Favicon domain={it.domain} />
              </span>
              <span className="src-title" dir="auto">{it.title}</span>
              <span className="src-domain-end"><bdi>{it.domain}</bdi></span>
            </a>
          ))}
        </div>
      ) : null}
      {/* Expanded but the provider exposed no results → a tidy empty note. */}
      {open && count === 0 ? (
        <div className="search-empty" dir="auto">
          {ar ? "لا توجد نتائج معروضة لهذا البحث." : "No results exposed for this search."}
        </div>
      ) : null}
    </div>
  );
}

// NOTE: the WebSources bottom rail (a grid of favicon cards for the `sources`
// SSE list) was REMOVED in P3. It duplicated the web sources that are now shown
// (a) inline as citation pills inside the answer prose and (b) in the collapsed
// "Searched the web … N results" activity panel's expandable source rows. The
// `sources` prop / WebSource type are retained on the component + page.tsx so
// re-introducing the rail is a clean revert. (Web grounding therefore no longer
// produces ANY bottom source-card grid — only MCP/file grounding does, via
// SourceCards.)

// CiteRef — an inline [n] citation pill that keeps its exact click/scroll
// behaviour (web → new tab; mcp/file → scroll-and-expand its card) but adds a
// Phase-2 hover/focus PREVIEW card (favicon + title + domain). The preview is
// CSS-driven off :hover / :focus-within of the wrapping span, so it's keyboard
// accessible (the anchor is focusable; blur or Escape dismisses it) and adds no
// extra JS state. The anchor itself is unchanged from before — same className,
// aria-label, title, href and handlers — so nothing about the citation link is
// broken. role="tooltip" + aria-hidden on the card keep AT from double-reading
// (the anchor's aria-label already names the source).
function CiteRef({
  card,
  label,
  href,
  external,
  onClick,
  locale,
}: {
  card: SourceCardData;
  label: string;
  href: string;
  external?: boolean;
  onClick?: (e: React.MouseEvent) => void;
  locale: Locale;
}) {
  const ar = locale === "ar";
  const name = card.title || card.source;
  const domain = card.url ? domainOf(card.url) || card.source : card.source;
  return (
    <span className="cite-wrap">
      <a
        href={href}
        {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
        className="cite-ref"
        title={name}
        aria-label={ar ? `المصدر ${card.n}: ${name}` : `Source ${card.n}: ${name}`}
        onClick={onClick}
      >
        {/* The bracketed number is bidi-neutral ("[", "]" mirror); inside an
            Arabic sentence it can render "]3[" and detach from the word it
            follows. Force it to a self-contained LTR isolate so it always reads
            "[3]" and stays glued to the preceding word in both scripts. */}
        <bdi dir="ltr">{label}</bdi>
      </a>
      <span className="cite-preview" role="tooltip" aria-hidden="true" dir="auto">
        <span className="cite-preview-head">
          {card.url ? (
            <Favicon domain={domain} className="cite-preview-fav" />
          ) : (
            <span className="cite-preview-fav" aria-hidden="true" style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 14, height: 14, borderRadius: 4, fontSize: 9, fontWeight: 700, background: "var(--border)", color: "var(--ink-2)" }}>{(card.source || "?").slice(0, 1).toUpperCase()}</span>
          )}
          <span className="cite-preview-domain">{domain}</span>
        </span>
        {card.title ? <span className="cite-preview-title">{card.title}</span> : null}
      </span>
    </span>
  );
}


// looksLikeCitationLink decides whether an in-answer Markdown link should render
// as a compact source PILL. Gated to links whose VISIBLE TEXT already looks like
// a bare host — a citation the model wrote as "cnbc.com" or "(nytimes.com)" pills
// cleanly, but a descriptive anchor ("the official pricing page") must NOT be
// pilled: CitationPill's label prefers the real host over the model's anchor
// text, so pilling every http(s) link (the old behaviour) silently replaced the
// author's wording with a bare domain chip on every normal in-prose link. Only
// real http(s) links are eligible; relative/mailto/anchor links stay normal.
function looksLikeCitationLink(href: string | undefined, children?: React.ReactNode): boolean {
  if (!href || !/^https?:/i.test(href)) return false;
  const t = extractText(children).trim();
  const host = domainOf(href);
  if (!t) return true;
  if (t === host || t === host.replace(/^www\./, "")) return true;
  // Bare-host-shaped text even when it isn't exactly the resolved href's host
  // (e.g. the model wrote a shortened/aliased domain as the label).
  return /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(t);
}

// CitationPill — a compact, Claude-style inline source citation: a tiny favicon
// + the source host in a subtle rounded pill, sitting on the baseline right
// after the sentence (no underline). On hover/focus it reveals the shared
// .cite-preview hover-card (favicon + host + full URL). Opens in a new tab; the
// href is already passed through safeUrlTransform by ReactMarkdown's
// urlTransform, so it's the sanitized http(s) URL. Keyboard-accessible: the
// anchor is focusable, so Tab reveals the preview and blur/Escape dismisses it.
function CitationPill({ href, children, locale }: { href: string; children: React.ReactNode; locale: Locale }) {
  const ar = locale === "ar";
  const host = domainOf(href);
  // Visible label: prefer the model's own anchor text (looksLikeCitationLink
  // already gated us to only bare-host-shaped text, so this is normally just
  // the host anyway), then fall back to the resolved host, then a stripped-
  // scheme host-ish string. Never fall back to the full href as the VISIBLE
  // label (a long LTR URL scrambles inside an RTL pill and ellipsises mid-URL
  // unhelpfully) — the full URL lives in the title/preview only.
  const label = extractText(children).trim() || host || href.replace(/^[a-z]+:\/\//i, "").replace(/\/.*$/, "") || href;
  return (
    <span className="cite-wrap cite-pill-wrap">
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="cite-pill"
        title={href}
        aria-label={ar ? `المصدر: ${label}` : `Source: ${label}`}
      >
        {host ? <Favicon domain={host} className="cite-pill-fav" /> : null}
        <span className="cite-pill-host"><bdi dir="ltr">{label}</bdi></span>
      </a>
      <span className="cite-preview" role="tooltip" aria-hidden="true" dir="auto">
        <span className="cite-preview-head">
          {host ? <Favicon domain={host} className="cite-preview-fav" /> : null}
          <span className="cite-preview-domain">{label}</span>
        </span>
        <span className="cite-preview-title">{href}</span>
      </span>
    </span>
  );
}

// ── Citations → numbered source cards ──────────────────────────────────────
// A flat, numbered list whose `n` matches the [n] markers the model is asked
// to emit (backend buildSystem uses the identical flattening + ordering):
// each web result is its own card; each MCP connector is one card.
type SourceCardData = {
  n: number;
  kind: "web" | "mcp" | "file";
  source: string;        // mcp id, domain for web, or filename for file
  title?: string;
  url?: string;
  snippet?: string;
  raw?: unknown;         // mcp/file raw retrieval (expandable)
};

function normaliseCitations(citations: Citation[]): SourceCardData[] {
  const cards: SourceCardData[] = [];
  let n = 0;
  for (const c of citations) {
    if (c.source === "web-search" && Array.isArray(c.result)) {
      for (const w of c.result as Array<Record<string, unknown>>) {
        const rawUrl = typeof w.url === "string" ? w.url : "";
        // Sanitize through the same allow-list ReactMarkdown applies to all
        // markdown links: a javascript:/data: citation url is stripped to ""
        // (so it renders as an inert, non-anchored card) rather than becoming
        // a live script-executing href in the authenticated origin. Also treat
        // a non-http(s) url (relative / mailto: / hostname-less — which
        // safeUrlTransform passes) as empty so it falls into the inert mcp
        // downgrade below instead of a broken kind:"web" card (href="/foo"
        // target=_blank + domain="web" favicon).
        const safe = safeUrlTransform(rawUrl);
        const url = /^https?:/i.test(safe) ? safe : "";
        n++;
        const title = typeof w.title === "string" ? w.title : rawUrl;
        const snippet = typeof w.description === "string" ? w.description : undefined;
        if (!url) {
          // A web result whose url is missing/non-string or was stripped as
          // unsafe (javascript:/data:) has no navigable target. Rendering it as
          // a web <a> would be inert at best and, with an inline [n], the
          // scroll-and-open ref handler would open a card that has no excerpt
          // panel (audit L60/L66). Downgrade it to an expandable card so the
          // [n] scroll-to-open has something to reveal and clicking the card
          // never reloads the SPA.
          cards.push({
            n,
            kind: "mcp",
            source: domainOf(rawUrl) || (title && title !== rawUrl ? title : "web"),
            title,
            raw: snippet ?? w,
          });
          continue;
        }
        cards.push({
          n,
          kind: "web",
          source: domainOf(url) || "web",
          title,
          url,
          snippet,
        });
      }
      continue;
    }
    if (c.kind === "file") {
      n++;
      cards.push({ n, kind: "file", source: c.source, raw: c.result });
      continue;
    }
    n++;
    cards.push({ n, kind: "mcp", source: c.source, raw: c.result });
  }
  return cards;
}

// SourceCards — the bottom doc-card grid. P3: now driven by docCards, which is
// MCP-connector + uploaded-FILE grounding only (web cards are inline pills now),
// so the open/expanded state is keyed by the card's 1-based number `n` rather
// than its array index (the grid no longer holds every card, so index ≠ n - 1).
// The web branch is retained for defensiveness/reversibility but is unreachable
// with the current docCards filter.
function SourceCards({
  cards,
  label,
  openN,
  onToggle,
  locale,
}: {
  cards: SourceCardData[];
  label: string;
  openN: number | null;
  onToggle: (n: number) => void;
  locale: Locale;
}) {
  if (cards.length === 0) return null;
  const ar = locale === "ar";
  // Localized expand/collapse affordance labels (inline AR/EN — no i18n.ts).
  const toggleAria = (open: boolean, n: number, source: string) =>
    ar
      ? `${open ? "إخفاء" : "إظهار"} المصدر ${n}: ${source}`
      : `${open ? "Hide" : "Show"} source ${n}: ${source}`;
  return (
    <div className="msg-sources">
      <div className="msg-sources-label">{label}</div>
      <div className="msg-sources-grid">
        {cards.map((card) =>
          card.kind === "web" ? (
            <a
              key={`w-${card.n}`}
              id={`src-${card.n}`}
              className="src-card"
              // url is pre-sanitized in normaliseCitations; an empty url
              // (missing, or stripped as unsafe) yields href={undefined},
              // which React omits so the anchor is inert instead of an
              // href="" that reloads the SPA on click.
              href={card.url || undefined}
              target="_blank"
              rel="noopener noreferrer"
              title={card.url || undefined}
            >
              <span className="src-card-head">
                <span className="src-num" aria-hidden="true">{card.n}</span>
                {card.url ? <Favicon domain={card.source} /> : null}
                <span className="src-domain"><bdi>{card.source}</bdi></span>
              </span>
              <span className="src-title" dir="auto">{card.title}</span>
              {card.snippet ? <span className="src-snippet">{card.snippet}</span> : null}
            </a>
          ) : card.kind === "file" ? (
            <div key={`f-${card.n}`} id={`src-${card.n}`} className="src-card src-card-mcp">
              <button
                type="button"
                className="src-card-head src-card-mcp-btn"
                aria-expanded={openN === card.n}
                aria-label={toggleAria(openN === card.n, card.n, card.source)}
                onClick={() => onToggle(card.n)}
                title={openN === card.n ? (ar ? "إخفاء المقتطف" : "Hide excerpt") : (ar ? "إظهار المقتطف" : "Show excerpt")}
              >
                <span className="src-num" aria-hidden="true">{card.n}</span>
                <svg viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor"
                     strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M14 3v4a1 1 0 0 0 1 1h4" />
                  <path d="M17 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2z" />
                </svg>
                <span className="src-title">{card.source}</span>
              </button>
              {openN === card.n && card.raw !== undefined && (
                // Raw machine output (JSON/text dump) is always LTR — dir="auto"
                // would flip an Arabic-leading excerpt to RTL and scramble its
                // braces/brackets/quotes. Matches the MCP branch below.
                <pre className="msg-citation-detail" dir="ltr">
                  {typeof card.raw === "string" ? card.raw : jsonPreview(card.raw)}
                </pre>
              )}
            </div>
          ) : (
            <div key={`m-${card.n}`} id={`src-${card.n}`} className="src-card src-card-mcp">
              <button
                type="button"
                className="src-card-head src-card-mcp-btn"
                aria-expanded={openN === card.n}
                aria-label={toggleAria(openN === card.n, card.n, card.source)}
                onClick={() => onToggle(card.n)}
                title={openN === card.n ? (ar ? "إخفاء الاسترجاع الخام" : "Hide raw retrieval") : (ar ? "إظهار الاسترجاع الخام" : "Show raw retrieval")}
              >
                <span className="src-num" aria-hidden="true">{card.n}</span>
                <span aria-hidden="true" style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 14, height: 14, borderRadius: 4, fontSize: 9, fontWeight: 700, background: "var(--border)", color: "var(--ink-2)" }}>{(card.source || "?").slice(0, 1).toUpperCase()}</span>
                <span className="src-title">{card.source}</span>
              </button>
              {openN === card.n && card.raw !== undefined && (
                <pre className="msg-citation-detail" dir="ltr">{jsonPreview(card.raw)}</pre>
              )}
            </div>
          ),
        )}
      </div>
    </div>
  );
}

// domainOf extracts a bare host (no www.) for the favicon + label.
function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

// MediaEmbed renders a persisted `![](url)` generation from the Image/Video
// feature pages. A media-proxy url carries no extension, so we can't tell image
// from video by the url alone; both modalities are saved with the same image
// markdown. Strategy: a `#video` hint (added to new video saves) renders a
// <video> immediately (no flicker); anything else renders an <img> that, IF it
// fails to load AND points at the media proxy, swaps to <video> — so older
// video threads saved before the hint still play after reload instead of
// showing a broken-image glyph. The `#video` fragment never reaches the server
// (browsers strip it before the request), so it doesn't affect the media fetch.
function MediaEmbed({ src, alt }: { src: string; alt: string }) {
  const isMediaProxy = /\/api\/backend\/api\/media\//.test(src);
  const [asVideo, setAsVideo] = useState(/#video\b/i.test(src));
  if (asVideo) {
    return (
      <video
        className="msg-media-video"
        src={src}
        controls
        playsInline
        preload="metadata"
        aria-label="Generated video"
      />
    );
  }
  return (
    <img
      className="msg-media-img"
      src={src}
      alt={alt || "Generated image"}
      loading="lazy"
      // Decode off the main thread so a transcript with several generated images
      // doesn't block streaming INP on synchronous image decodes as it renders.
      // Aspect-ratio CSS already reserves the box (no CLS); src/onError untouched
      // so the media-proxy video fallback still self-heals older saves.
      decoding="async"
      onError={() => { if (isMediaProxy) setAsVideo(true); }}
    />
  );
}

// Favicon — the shared 14×14 source glyph (google s2 favicons). A blocked /
// unknown / "web"-fallback domain would otherwise show the browser's broken-
// image placeholder, so hide the <img> on load failure (onError) — the
// surrounding domain label still identifies the source.
//
// PRIVACY: the favicon src points at a THIRD PARTY (google.com/s2/favicons),
// so each cited host leaks to Google on render. In a Project chat the cited
// hosts can be derived from private uploaded-file content, so this discloses
// the domain set of a private, file-grounded workspace. Two mitigations here:
//   * referrerPolicy="no-referrer" — never send the (private) Project/chat URL
//     as the Referer, so Google sees only the queried domain, not where it was
//     queried from.
//   * crossOrigin/credentials-less <img> (default) — no cookies ride along.
// The full fix is to proxy this glyph through a same-origin backend image
// endpoint so NO per-citation request leaves the origin; that needs a new
// backend route and so is out of scope for this file (see "skipped").
function Favicon({ domain, className = "src-fav" }: { domain: string; className?: string }) {
  return (
    <img
      className={className}
      src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=32`}
      alt=""
      width={14}
      height={14}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={(e) => {
        (e.currentTarget as HTMLImageElement).style.display = "none";
      }}
    />
  );
}

// React.memo wrapper — primitive `content` + stable citations reference
// short-circuit re-render when nothing relevant changed. The custom
// equality fn is necessary because citations defaults to undefined and
// the default shallow compare treats undefined as equal-to-undefined,
// but we want a length+ref check on the array too.
export const AssistantMessage = React.memo(AssistantMessageInner, (prev, next) => {
  if (prev.content !== next.content) return false;
  // A done false→true flip (stream settled) must re-render so the now-safe
  // "Open in Canvas" button appears even if the final flush carried no content
  // change. Both sides default to true, so non-streaming callers never differ.
  if ((prev.done ?? true) !== (next.done ?? true)) return false;
  // Reasoning streams in over the turn — a longer string must re-render the
  // Thinking block. (Primitive compare; cheap.)
  if (prev.reasoning !== next.reasoning) return false;
  // Sources are set once (a fresh array). Reference compare catches the
  // undefined→array transition and any later replacement.
  if (prev.sources !== next.sources) return false;
  // Searches grow over the turn — each `search` frame rebuilds the array (new
  // reference), so a reference compare catches both the undefined→array
  // transition and every appended step. A streaming!=! flip (live→settled, when
  // content lands) is already covered by the content compare above.
  if (prev.searches !== next.searches) return false;
  if (prev.citations === next.citations) return true;
  if (!prev.citations || !next.citations) return false;
  if (prev.citations.length !== next.citations.length) return false;
  // Length match alone fooled the comparator into skipping renders
  // when a stream emitted a same-count citations list with different
  // sources (e.g. an MCP swap mid-answer). Compare source IDs in
  // order — cheap (citations are typically ≤8) and catches the case.
  // Also compare `kind` (a "" ↔ "file" flip changes card rendering and
  // the numbered ordering) and `result` by reference (a filled-in/swapped
  // raw retrieval allocates a fresh object), so a same-length/same-source
  // array with new payloads still re-renders the Sources footer instead of
  // showing stale cards.
  for (let i = 0; i < prev.citations.length; i++) {
    if (prev.citations[i].source !== next.citations[i].source) return false;
    if (prev.citations[i].kind !== next.citations[i].kind) return false;
    if (prev.citations[i].result !== next.citations[i].result) return false;
  }
  return true;
});

// ── GitHub-style callouts / admonitions ────────────────────────────────────
// A blockquote whose first line is `[!NOTE]` / `[!TIP]` / `[!WARNING]` /
// `[!IMPORTANT]` / `[!CAUTION]` renders as a tinted callout box (icon + accent
// bar + localized title) instead of a plain quote. Plain quotes are untouched
// and keep the phase-2 inline-start accent-bar styling.
type CalloutKind = "note" | "tip" | "warning" | "important" | "caution";
const CALLOUT_KINDS: Record<string, CalloutKind> = {
  NOTE: "note", TIP: "tip", WARNING: "warning", IMPORTANT: "important", CAUTION: "caution",
};
// Localized titles. Inline AR/EN (per the task's "no i18n.ts" rule).
const CALLOUT_TITLES: Record<CalloutKind, { ar: string; en: string }> = {
  note:      { ar: "ملاحظة",  en: "Note" },
  tip:       { ar: "نصيحة",   en: "Tip" },
  warning:   { ar: "تحذير",   en: "Warning" },
  important: { ar: "مهم",     en: "Important" },
  caution:   { ar: "تنبيه",   en: "Caution" },
};

// Detect the `[!TYPE]` marker at the very start of the blockquote's first text
// node. Returns the kind plus the children with the marker token stripped (so
// the callout body renders without the literal "[!NOTE]"). Returns null for a
// plain quote. Walks into the first child element (react-markdown wraps the
// quote text in a <p>) and trims a single leading marker + optional newline.
function parseCallout(children: React.ReactNode): { kind: CalloutKind; body: React.ReactNode } | null {
  // react-markdown emits whitespace text nodes ("\n") between block children, so
  // the real first node (the <p> holding "[!NOTE]") isn't always arr[0]. Drop the
  // whitespace-only strings first or the marker check below misses every callout.
  const arr = React.Children.toArray(children).filter(
    (n) => !(typeof n === "string" && n.trim() === ""),
  );
  if (arr.length === 0) return null;
  // The leading text lives inside the first element (a <p>) or, rarely, is a
  // bare string. Find the first string this subtree starts with.
  const lead = leadingText(arr[0]);
  const mt = /^\s*\[!(NOTE|TIP|WARNING|IMPORTANT|CAUTION)\]\s*\n?/i.exec(lead);
  if (!mt) return null;
  const kind = CALLOUT_KINDS[mt[1].toUpperCase()];
  if (!kind) return null;
  // Strip the marker from the first leading string only.
  const stripped = stripLeading(arr[0], mt[0]);
  // When the marker was alone on its quoted line (Case B), react-markdown put
  // it in its own <p>; stripping the marker collapses that node to empty, which
  // Callout would render as a stray empty paragraph above the real body. Drop
  // the stripped node when it has no remaining text (empty string, or an empty
  // <p>) so only non-empty content reaches the callout body.
  const strippedEmpty =
    (typeof stripped === "string" && stripped.trim() === "") ||
    (React.isValidElement(stripped) && leadingText(stripped).trim() === "");
  const body = strippedEmpty ? arr.slice(1) : [stripped, ...arr.slice(1)];
  return { kind, body };
}

// leadingText returns the first string a node subtree begins with (recursing
// into the first child of elements), used only to test for the marker prefix.
function leadingText(node: React.ReactNode): string {
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.length ? leadingText(node[0]) : "";
  if (React.isValidElement(node)) {
    return leadingText((node as React.ReactElement<{ children?: React.ReactNode }>).props?.children);
  }
  return "";
}

// stripLeading removes `prefix` from the first leading string of a node subtree,
// cloning the wrapping elements so the rest of the rich content is preserved.
function stripLeading(node: React.ReactNode, prefix: string): React.ReactNode {
  if (typeof node === "string") {
    return node.startsWith(prefix) ? node.slice(prefix.length) : node.replace(/^\s*\[![A-Z]+\]\s*\n?/i, "");
  }
  if (Array.isArray(node)) {
    if (node.length === 0) return node;
    return [stripLeading(node[0], prefix), ...node.slice(1)];
  }
  if (React.isValidElement(node)) {
    const el = node as React.ReactElement<{ children?: React.ReactNode }>;
    return React.cloneElement(el, undefined, stripLeading(el.props?.children, prefix));
  }
  return node;
}

function CalloutIcon({ kind }: { kind: CalloutKind }) {
  const common = { viewBox: "0 0 24 24", width: 16, height: 16, fill: "none", stroke: "currentColor", strokeWidth: 1.9, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  switch (kind) {
    case "tip":
      return <svg {...common}><path d="M9 18h6" /><path d="M10 21h4" /><path d="M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z" /></svg>;
    case "warning":
    case "caution":
      return <svg {...common}><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /><path d="M12 9v4" /><path d="M12 17h.01" /></svg>;
    case "important":
      return <svg {...common}><path d="M12 2 2 7v6c0 5 4 8 10 9 6-1 10-4 10-9V7l-10-5z" /><path d="M12 8v4" /><path d="M12 16h.01" /></svg>;
    default: // note
      return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M12 8h.01" /><path d="M11 12h1v4h1" /></svg>;
  }
}

// Callout — the rendered admonition box. RTL-correct: the icon + title sit on
// the inline-start, the accent bar is the inline-start border, all driven by
// logical CSS properties so it mirrors automatically in Arabic.
function Callout({ kind, children, locale }: { kind: CalloutKind; children: React.ReactNode; locale: Locale }) {
  const title = CALLOUT_TITLES[kind][locale === "ar" ? "ar" : "en"];
  return (
    // No dir="auto" on the wrapper: the head title (CALLOUT_TITLES, locale-fixed)
    // is the only strong-directional descendant without its own dir, so an
    // auto wrapper would resolve the WHOLE box to the UI locale and mirror an
    // Arabic-body callout LTR under an English UI. Let the wrapper inherit page
    // direction and self-orient the body (its <p>s already carry dir="auto").
    <div className={`md-callout md-callout-${kind}`} role="note" aria-label={title}>
      {/* The icon is decorative (aria-hidden lives on the SVG in CalloutIcon),
          but the TYPE word must reach AT — a "Caution" box and a "Note" box must
          not announce identically. The box's aria-label carries the severity. */}
      <div className="md-callout-head">
        <CalloutIcon kind={kind} />
        <span className="md-callout-title"><bdi>{title}</bdi></span>
      </div>
      <div className="md-callout-body" dir="auto">{children}</div>
    </div>
  );
}

// CodeBlock — pre tag with a Copy button revealed on hover. Pure CSS reveal
// would have worked but we also need to swap the label to "Copied!" for two
// seconds after a successful write, which needs JS state. The button skips
// rendering when the block contains no text (defensive — react-markdown
// occasionally passes empty children for unclosed fences mid-stream).
// WRAP_STORAGE_KEY persists the user's long-line wrap preference across code
// blocks/reloads (Claude-style "Wrap" toggle). Read lazily (guarded for SSR —
// this component only ever mounts client-side, but useState initializers can
// run during a server render pass) so a returning user's choice sticks.
const WRAP_STORAGE_KEY = "pv-code-wrap";
function readWrapPref(): boolean | null {
  if (typeof window === "undefined") return null;
  try {
    const v = window.localStorage.getItem(WRAP_STORAGE_KEY);
    return v === "1" ? true : v === "0" ? false : null;
  } catch {
    return null;
  }
}

function CodeBlock({ children, done = true }: { children: React.ReactNode; done?: boolean }) {
  const [copied, setCopied] = useState(false);
  const ref = React.useRef<HTMLPreElement>(null);
  const { s, locale } = useUI();
  const canvas = useCanvas();

  // Long-line wrap toggle (OUT-20c). Default OFF on desktop (matches today's
  // horizontal-scroll behaviour) but ON by default ≤560px, where a horizontal
  // scroll region inside an already-narrow chat column is much harder to use
  // than wrapped lines. An explicit stored preference (from either device)
  // always wins over the width default.
  const [wrap, setWrap] = useState(() => {
    const stored = readWrapPref();
    if (stored !== null) return stored;
    return typeof window !== "undefined" && window.innerWidth <= 560;
  });
  const toggleWrap = () => {
    setWrap((v) => {
      const next = !v;
      try { window.localStorage.setItem(WRAP_STORAGE_KEY, next ? "1" : "0"); } catch { /* private mode / quota — non-fatal */ }
      return next;
    });
  };

  // Detect the fenced-code language + raw text from react-markdown's <code>
  // child so we can offer "Open in Canvas" for renderable (html/svg) blocks.
  // react-markdown can pass children as a single <code> element OR as an array
  // (a whitespace text node + the <code>, common for unlabeled/streaming
  // fences). Find the first valid <code> element either way so the language
  // label + the Canvas gate work for EVERY fence shape (a single-element check
  // alone missed the array case → codeText "" → no Canvas affordance).
  const codeEl = React.useMemo<React.ReactElement<{ className?: string; children?: React.ReactNode }> | null>(() => {
    const find = (node: React.ReactNode): React.ReactElement<{ className?: string; children?: React.ReactNode }> | null => {
      for (const c of React.Children.toArray(node)) {
        if (React.isValidElement(c)) {
          const el = c as React.ReactElement<{ className?: string; children?: React.ReactNode }>;
          if (el.type === "code" || /language-/.test(el.props?.className || "")) return el;
        }
      }
      return null;
    };
    return find(children);
  }, [children]);
  const lang = /language-([\w-]+)/.exec(codeEl?.props?.className || "")?.[1];
  const kind = renderableKind(lang);
  const codeText = extractText(codeEl?.props?.children);
  // Whether to offer the interactive Canvas preview for THIS fence. Freeform
  // model-authored HTML executes real JS in the sandboxed iframe, so — unlike an
  // already-DOMPurify-sanitized svg — gate the html case on two cheap, purely
  // client-side backstops (independent of prompt compliance): a trivial
  // well-formedness check (a fence that won't even parse as HTML would only
  // render blank), and a hard size cap (generous headroom over the ~6KB prompt
  // target, but rules out a runaway/looping or truncated-mid-stream artifact
  // ever reaching the iframe / clipboard / Blob-download paths). svg is unchanged
  // (validated upstream). Either failure falls back to the plain, still-copyable
  // syntax-highlighted code block — only the Canvas affordance is withheld.
  const canPreview =
    kind === "svg" ||
    (kind === "html" &&
      codeText.length <= 50_000 &&
      (() => {
        try {
          return new DOMParser().parseFromString(codeText, "text/html").querySelector("parsererror") === null;
        } catch {
          return false;
        }
      })());

  async function onCopy() {
    // Scope the DOM fallbacks to the inner <code> so the .md-code-actions
    // button labels ("Open in Canvas"/"Copy") are never copied/selected along
    // with the code (only reached when codeText extraction came back empty).
    const codeNode = ref.current?.querySelector("code") ?? ref.current;
    // Prefer codeText (extractText of the react children — the model's exact
    // source). textContent is the risky last resort: inside an RTL answer the
    // DOM can carry injected bidi controls (FSI/PDI/LRM/RLM/isolates) that
    // would make the copied code non-byte-clean and fail to run when pasted —
    // strip those invisible controls from the fallback path.
    const text = codeText || (codeNode?.textContent || "").replace(/[‎‏‪-‮⁦-⁩]/g, "");
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Async clipboard unavailable (non-secure origin / denied permission):
      // fall back to selecting the block and issuing a synchronous copy.
      // execCommand is deprecated but the only synchronous fallback here.
      const sel = window.getSelection();
      const range = document.createRange();
      let ok = false;
      if (codeNode) {
        range.selectNodeContents(codeNode);
        sel?.removeAllRanges();
        sel?.addRange(range);
        try {
          ok = document.execCommand("copy");
          if (ok) {
            setCopied(true);
            setTimeout(() => setCopied(false), 1600);
          }
        } catch {
          /* execCommand unsupported — nothing more we can do */
        } finally {
          sel?.removeAllRanges();
        }
      }
      // Both paths exhausted (or there was no node to select): say so rather
      // than leave the button looking unpressed. execCommand also returns
      // FALSE without throwing, which the old code treated the same as success.
      if (!ok) toastCopyFailed(locale === "ar");
    }
  }

  // Localized labels for the header (inline AR/EN — no i18n.ts per the task).
  const ar = locale === "ar";
  const copyLabel = copied ? (ar ? "تم النسخ" : "Copied") : (ar ? "نسخ" : "Copy");
  // Display label for the language tag: prettify a couple of common aliases,
  // otherwise show the fence's language verbatim, or a neutral "code"/"كود".
  const langLabel = prettyLang(lang) || (ar ? "كود" : "code");

  const wrapLabel = ar ? "التفاف" : "Wrap";
  const codeRegionLabel = ar ? `شفرة ${langLabel}` : `${langLabel} code`;

  // A settled, well-formed VISUAL fence renders as a LIVE inline artifact
  // (Claude-style infographic/diagram) inside the sandboxed frame — Expand
  // (full-screen Canvas) + Show-code fallbacks live on the artifact itself.
  // Only the dedicated `pv-visual` tag (an infographic the model MEANT to be
  // seen) and `svg` (a static picture) auto-render; a plain ```html CODE
  // EXAMPLE the user wants to READ stays a code block with its optional
  // "Open in Canvas" preview button below. Gated on `done` so a half-streamed
  // artifact shows as (copyable) code until it settles, then swaps to the view.
  if (done && codeText && canPreview && (lang === "pv-visual" || lang === "pvvisual" || lang === "svg")) {
    return <InlineArtifact code={codeText} kind={lang === "svg" ? "svg" : "html"} locale={locale} />;
  }

  return (
    // figure wraps a header row (language label inline-start + actions
    // inline-end) above the scrollable <pre>. The header is always LTR so the
    // language tag + Copy keep their order even inside an RTL answer.
    // data-wrap drives the .md-code-wrap[data-wrap] long-line wrap CSS.
    <figure className="md-code-wrap" dir="ltr" data-wrap={wrap || undefined}>
      <figcaption className="md-code-head">
        <span className="md-code-lang">{langLabel}</span>
        <span className="md-code-actions">
          <button
            type="button"
            className="md-code-wraptoggle"
            aria-pressed={wrap}
            onClick={toggleWrap}
            title={wrapLabel}
          >
            {wrapLabel}
          </button>
          {done && kind && codeText && canvas.enabled && canPreview ? (
            <button
              type="button"
              className="md-code-canvas"
              onClick={() => canvas.open({ code: codeText, kind })}
            >
              {s.openInCanvas}
            </button>
          ) : null}
          <button
            type="button"
            className="md-code-copy"
            data-copied={copied || undefined}
            onClick={onCopy}
            aria-label={copied ? (ar ? "تم النسخ" : "Copied") : (ar ? "نسخ الكود" : "Copy code")}
          >
            {copied ? (
              <>
                <svg viewBox="0 0 24 24" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
                <span className="md-code-copy-label">{copyLabel}</span>
              </>
            ) : (
              <>
                <svg viewBox="0 0 24 24" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>
                <span className="md-code-copy-label">{copyLabel}</span>
              </>
            )}
          </button>
        </span>
      </figcaption>
      <pre
        ref={ref}
        className="md-code"
        tabIndex={0}
        role="region"
        aria-label={codeRegionLabel}
      >
        {children}
      </pre>
    </figure>
  );
}

// prettyLang maps a fence language token to a tidy display label. Unknown
// tokens are returned title-cased; an empty/absent language yields "".
function prettyLang(lang?: string): string {
  if (!lang) return "";
  const map: Record<string, string> = {
    js: "JavaScript", jsx: "JSX", ts: "TypeScript", tsx: "TSX",
    py: "Python", rb: "Ruby", sh: "Shell", bash: "Bash", zsh: "Zsh",
    yml: "YAML", yaml: "YAML", md: "Markdown", html: "HTML", css: "CSS",
    json: "JSON", sql: "SQL", go: "Go", rs: "Rust", c: "C", cpp: "C++",
    cs: "C#", php: "PHP", kt: "Kotlin", swift: "Swift", java: "Java",
    text: "Text", plaintext: "Text",
  };
  const k = lang.toLowerCase();
  if (map[k]) return map[k];
  return lang.charAt(0).toUpperCase() + lang.slice(1);
}

// extractText flattens react-markdown's code children (string | string[] |
// nested elements) into the raw source text.
function extractText(node: React.ReactNode): string {
  if (node == null || node === false) return "";
  if (typeof node === "string") return node;
  if (typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (React.isValidElement(node)) {
    return extractText((node as React.ReactElement<{ children?: React.ReactNode }>).props?.children);
  }
  return "";
}

// Format the citation's raw result for the expand-on-click panel. Capped at
// 2 KB so a 50 KB PubMed JSON dump doesn't blow up the chat column.
function jsonPreview(v: unknown): string {
  try {
    const s = JSON.stringify(v, null, 2);
    return s.length > 2048 ? s.slice(0, 2048) + "\n… (truncated)" : s;
  } catch {
    return String(v);
  }
}

// ── OUT-21: rich-text clipboard ─────────────────────────────────────────────
// markdownToHtml renders the SAME markdown pipeline (remark-gfm) a settled
// answer uses, but through a deliberately MINIMAL components map — no
// CitationPill/CodeBlock/MediaEmbed/Canvas (those are interactive, chat-only
// affordances with no meaning in a pasted document). Citation-pill anchors and
// media collapse to a plain <a>/<img> so a paste into Docs/Slack/Sheets gets
// real HTML (headings, bold, lists, tables, links) instead of literal
// markdown syntax (##, **, | pipes). Exported so page.tsx / SpaceChat.tsx's
// answer-copy paths can build a text/html ClipboardItem from raw markdown
// without duplicating the parsing pipeline.
const CLIPBOARD_COMPONENTS: Components = {
  a: ({ href, children }) => <a href={href}>{children}</a>,
  img: ({ src, alt }) => (typeof src === "string" ? <img src={src} alt={typeof alt === "string" ? alt : ""} /> : null),
  code: ({ className, children }) => <code className={className}>{children}</code>,
  pre: ({ children }) => <pre>{children}</pre>,
};
export function markdownToHtml(markdown: string): string {
  if (!markdown) return "";
  try {
    return renderToStaticMarkup(
      <ReactMarkdown remarkPlugins={[remarkGfm]} urlTransform={safeUrlTransform} components={CLIPBOARD_COMPONENTS}>
        {markdown}
      </ReactMarkdown>,
    );
  } catch {
    // Malformed/partial markdown (e.g. mid-stream) — the caller always keeps
    // writeText(markdown) as the text/plain member, so a thrown render here
    // just means the paste falls back to plain text, never a broken copy.
    return "";
  }
}

// tableToTsv — the LIVE DOM <table> (post-render, including any RTL column
// mirroring / numeric alignment already applied) to a TSV string for a clean
// paste into Sheets/Excel: one row per <tr>, cells tab-separated, internal
// tabs/newlines collapsed to a single space so they can't fracture the grid.
function tableToTsv(table: HTMLTableElement): string {
  const rows = Array.from(table.rows);
  return rows
    .map((row) =>
      Array.from(row.cells)
        .map((cell) => (cell.textContent || "").replace(/[\t\n\r]+/g, " ").trim())
        .join("\t"),
    )
    .join("\n");
}

// stripBdi — clone a table's outerHTML with <bdi> unwrapped (kept text, tag
// dropped) so a table pasted into Sheets/Excel/Docs doesn't carry an unknown
// element that some consumers render as literal text or drop the cell content
// from.
function stripBdiHtml(table: HTMLTableElement): string {
  const clone = table.cloneNode(true) as HTMLTableElement;
  clone.querySelectorAll("bdi").forEach((b) => {
    b.replaceWith(document.createTextNode(b.textContent || ""));
  });
  return clone.outerHTML;
}

// TableCopyButton — a quiet, hover-revealed "Copy" affordance in the corner of
// every rendered table (OUT-21). Writes TWO clipboard representations so the
// paste target picks whichever it understands: text/plain as TSV (Sheets/
// Excel parse tab-separated cells into real columns) and text/html as the
// table's own outerHTML (Docs/Slack render a real table). Falls back to
// writeText(tsv) on a non-secure origin / older browser without ClipboardItem.
function TableCopyButton({ locale }: { locale: Locale }) {
  const [copied, setCopied] = useState(false);
  // The button lives INSIDE .md-table-wrap, immediately before <table> — reach
  // the table via the shared wrapper ref's next sibling at click time so the
  // copy always reflects the current DOM (incl. streaming updates).
  const btnRef = useRef<HTMLButtonElement>(null);
  const ar = locale === "ar";
  const label = copied ? (ar ? "تم النسخ" : "Copied") : (ar ? "نسخ الجدول" : "Copy table");
  async function onCopy() {
    const table = btnRef.current?.closest(".md-table-wrap")?.querySelector("table");
    if (!table) return;
    const tsv = tableToTsv(table);
    if (!tsv) return;
    const flash = () => { setCopied(true); setTimeout(() => setCopied(false), 1600); };
    try {
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        const html = stripBdiHtml(table);
        await navigator.clipboard.write([
          new ClipboardItem({
            "text/plain": new Blob([tsv], { type: "text/plain" }),
            "text/html": new Blob([html], { type: "text/html" }),
          }),
        ]);
        flash();
        return;
      }
      await navigator.clipboard.writeText(tsv);
      flash();
    } catch {
      try {
        const ta = document.createElement("textarea");
        ta.value = tsv;
        ta.style.position = "fixed";
        ta.style.left = "-9999px";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(ta);
        if (ok) flash();
        // execCommand can report false without throwing, so this is not dead
        // code behind the catch below — it is the common half of the failure.
        else toastCopyFailed(ar);
      } catch {
        toastCopyFailed(ar);
      }
    }
  }
  return (
    <button
      type="button"
      ref={btnRef}
      className="md-table-copy"
      data-copied={copied || undefined}
      onClick={onCopy}
      aria-label={label}
      title={label}
    >
      {copied ? (
        <svg viewBox="0 0 24 24" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
      ) : (
        <svg viewBox="0 0 24 24" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>
      )}
      <span className="md-table-copy-label">{label}</span>
    </button>
  );
}

// ════════════════════════════════════════════════════════════════════════
// OUT-1 — inline Mermaid diagram rendering.
//
// Everything below is self-contained: the lazy mermaid+DOMPurify loader, the
// theme-sync helper, the sanitizer, and MermaidBlock/DiagramOrCode
// themselves. The ONLY hook back into the rest of the file is a single
// language check inside the shared `pre` override in makeMarkdownComponents
// (routes a ```mermaid fence to DiagramOrCode instead of straight to
// CodeBlock — every other language is byte-for-byte unchanged).
// ════════════════════════════════════════════════════════════════════════

// ── Lazy mermaid + DOMPurify loader ────────────────────────────────────────
// Same module-level-singleton shape as loadRehypeHighlight/useRehypeHighlight
// above: mermaid (its own layout/render engine) and DOMPurify are fetched +
// parsed at most ONCE per page, not per message/diagram, and stay OUT of the
// initial chat bundle — they're only pulled in the first time a settled
// answer actually contains a ```mermaid fence (see needsMermaid in
// AssistantMessageInner). Until the promise resolves, DiagramOrCode renders a
// quiet "preparing…" placeholder (never a broken diagram) and the fence's raw
// text stays available for the <CodeBlock> fallback the whole time, via the
// same `children` the `pre` override already received.
//
// mermaid.initialize() runs exactly once, at load time, with
// suppressErrorRendering so mermaid never injects its own red "Syntax error"
// SVG into our sanitize-then-innerHTML path — MermaidBlock does its OWN
// parse-then-degrade-to-CodeBlock instead (see the CRITICAL comment there).
// theme:"base" is seeded here; the actual per-render colours come from
// useMermaidThemeVars() below (re-derived from live CSS on every theme flip),
// passed as a render-time config override rather than relying on this
// one-time initialize() call to stay fresh forever.
// The dynamic import resolves to the module NAMESPACE (whose .default holds
// the actual API instance) — the types below name that resolved instance
// directly (both packages export it: mermaid's `Mermaid` interface, dompurify's
// `DOMPurify` interface), not `typeof import(...)` (the namespace itself),
// which is what mermaidImport.default / purifyImport.default actually are.
type MermaidMod = import("mermaid").Mermaid;
type DOMPurifyMod = import("dompurify").DOMPurify;
let mermaidMod: MermaidMod | null = null;
let mermaidLoadPromise: Promise<{ mermaid: MermaidMod; purify: DOMPurifyMod }> | null = null;
let purifyMod: DOMPurifyMod | null = null;
function loadMermaid(): Promise<{ mermaid: MermaidMod; purify: DOMPurifyMod }> {
  if (mermaidMod && purifyMod) {
    return Promise.resolve({ mermaid: mermaidMod, purify: purifyMod });
  }
  if (!mermaidLoadPromise) {
    mermaidLoadPromise = Promise.all([import("mermaid"), import("dompurify")]).then(
      ([mermaidImport, purifyImport]) => {
        const mermaid = (mermaidImport.default ?? mermaidImport) as MermaidMod;
        const purify = (purifyImport.default ?? purifyImport) as DOMPurifyMod;
        mermaid.initialize({
          startOnLoad: false,
          theme: "base",
          securityLevel: "strict",
          suppressErrorRendering: true,
          fontFamily: 'var(--sans), "IBM Plex Sans Arabic", ui-sans-serif, system-ui, sans-serif',
        });
        mermaidMod = mermaid;
        purifyMod = purify;
        return { mermaid, purify };
      },
    );
  }
  return mermaidLoadPromise;
}
// useMermaid mirrors useRehypeHighlight's enabled-gated lazy trigger.
function useMermaid(enabled: boolean): { mermaid: MermaidMod; purify: DOMPurifyMod } | null {
  const [mod, setMod] = useState<{ mermaid: MermaidMod; purify: DOMPurifyMod } | null>(
    enabled && mermaidMod && purifyMod ? { mermaid: mermaidMod, purify: purifyMod } : null,
  );
  useEffect(() => {
    if (!enabled) return;
    if (mermaidMod && purifyMod) {
      setMod({ mermaid: mermaidMod, purify: purifyMod });
      return;
    }
    let alive = true;
    loadMermaid().then((m) => {
      if (alive) setMod(m);
    });
    return () => {
      alive = false;
    };
  }, [enabled]);
  return enabled ? mod : null;
}

// ── Diagram theme sync ─────────────────────────────────────────────────────
// Mermaid needs concrete colour STRINGS at render time (its theme engine does
// not understand `var(--cyan)`), so we read the app's real, currently-active
// token values off getComputedStyle(document.documentElement) — the exact
// values dashboard.css resolved data-theme to for THIS paint — rather than
// hand-duplicating the dark/light hex pairs from tokens.css a second time
// (which would silently drift the day either file is retuned). A
// MutationObserver on <html data-theme> (set by ui-context.tsx) re-reads and
// bumps a tick so every mounted MermaidBlock re-renders with the new palette
// the instant the user flips the theme toggle — no polling, no prop drilling.
const MERMAID_TOKEN_VARS = [
  "--cyan", "--cyan-line", "--cyan-soft",
  "--purple", "--purple-line",
  "--ink", "--ink-2", "--muted", "--muted-2",
  "--border", "--border-strong",
  "--panel", "--panel-solid", "--surface-2",
  "--rose", "--rose-line",
  "--mono", "--sans",
] as const;
type MermaidTokens = Record<(typeof MERMAID_TOKEN_VARS)[number], string>;
function readMermaidTokens(): MermaidTokens {
  // SSR / no-DOM guard — callers only invoke this client-side, but keep the
  // helper itself safe regardless of call site.
  if (typeof window === "undefined") {
    return Object.fromEntries(MERMAID_TOKEN_VARS.map((k) => [k, ""])) as MermaidTokens;
  }
  const cs = getComputedStyle(document.documentElement);
  const out = {} as MermaidTokens;
  for (const k of MERMAID_TOKEN_VARS) out[k] = cs.getPropertyValue(k).trim();
  return out;
}
// mermaid's `theme:"base"` themeVariables keys are a long-stable PUBLIC config
// surface (documented at mermaid.js.org/config/theming.html) even though the
// package's own .d.ts types themeVariables as `any` — mapped once here from
// the live app tokens so a diagram always matches the surrounding chat chrome
// instead of shipping a second hardcoded palette that can drift from it.
function tokensToThemeVariables(t: MermaidTokens): Record<string, string> {
  return {
    fontFamily: t["--sans"] || "inherit",
    primaryColor: t["--cyan-soft"] || t["--panel"],
    primaryTextColor: t["--ink"],
    primaryBorderColor: t["--cyan-line"] || t["--border-strong"],
    secondaryColor: t["--purple-line"] || t["--panel"],
    tertiaryColor: t["--surface-2"] || t["--panel"],
    lineColor: t["--muted"] || t["--border-strong"],
    textColor: t["--ink"],
    mainBkg: t["--panel-solid"],
    nodeBorder: t["--border-strong"],
    clusterBkg: t["--panel"],
    clusterBorder: t["--border"],
    titleColor: t["--ink"],
    edgeLabelBackground: t["--panel-solid"],
    errorBkgColor: t["--rose-line"] || t["--rose"],
    errorTextColor: t["--rose"],
    noteBkgColor: t["--panel"],
    noteBorderColor: t["--border-strong"],
    noteTextColor: t["--ink-2"],
    actorBkg: t["--panel-solid"],
    actorBorder: t["--border-strong"],
    actorTextColor: t["--ink"],
    signalColor: t["--muted"],
    signalTextColor: t["--ink-2"],
  };
}
function useMermaidThemeVars(): Record<string, string> {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (typeof MutationObserver === "undefined") return;
    const target = document.documentElement;
    const obs = new MutationObserver((muts) => {
      if (muts.some((m) => m.attributeName === "data-theme")) setTick((n) => n + 1);
    });
    obs.observe(target, { attributes: true, attributeFilter: ["data-theme"] });
    return () => obs.disconnect();
  }, []);
  // `tick` is the intentional re-derive trigger; readMermaidTokens() itself
  // reads live DOM state each call, so it's deliberately not a dependency.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return React.useMemo(() => tokensToThemeVariables(readMermaidTokens()), [tick]);
}

// ── SVG sanitizer ───────────────────────────────────────────────────────────
// FAIL CLOSED: sanitizeDiagramSvg returns null (never the unsanitized input)
// on any failure — no purify instance, a throwing purify call, or an empty
// result after purification — so a caller that forgets to null-check can
// never accidentally innerHTML raw, unsanitized SVG. `purify` is injected
// (not imported directly in this function) so the fail-closed CONTRACT is
// unit-testable without a real DOM/browser (see the .test.ts file).
//
// SVG-profile config: USE_PROFILES restricts the allowed tag/attribute
// vocabulary to the SVG+MathML+HTML-text profile DOMPurify ships (blocks
// <script>, <foreignObject> event handlers, etc. by construction rather than
// via a hand-maintained denylist); ADD_TAGS/ADD_ATTR are NOT used (no
// widening) so mermaid output is sanitized against DOMPurify's own vetted
// SVG allow-list, unmodified. FORBID_ATTR strips every on* handler (belt and
// braces on top of the profile). RETURN_DOM_FRAGMENT:false (the default)
// gives back a serialized string, which is what gets set via innerHTML —
// never React's dangerouslySetInnerHTML on unsanitized input.
export type SanitizeFn = (html: string, cfg?: unknown) => string | { toString(): string };
export function sanitizeDiagramSvg(svg: string, purify: SanitizeFn | null | undefined): string | null {
  if (!svg || !purify) return null;
  try {
    const out = purify(svg, {
      USE_PROFILES: { svg: true, svgFilters: true },
      FORBID_TAGS: ["script", "foreignObject"],
      FORBID_ATTR: ["onerror", "onload", "onclick", "onmouseover", "onfocus", "onanimationstart"],
      ALLOW_UNKNOWN_PROTOCOLS: false,
    });
    const str = typeof out === "string" ? out : String(out ?? "");
    const trimmed = str.trim();
    // Purify legitimately returns "" for genuinely empty/garbage input, but we
    // can't distinguish that from "purify silently ate everything because the
    // input was hostile" — either way there is nothing safe to render, so
    // fail closed and let the caller fall back to <CodeBlock> (raw text, never
    // executed) rather than mount an empty/broken diagram figure.
    if (!trimmed || !/^<svg[\s>]/i.test(trimmed)) return null;
    return trimmed;
  } catch {
    // A throwing sanitizer (e.g. called with no `window` under strict SSR, or
    // an internal DOMPurify error) must degrade exactly like "no sanitizer at
    // all" — never let the ORIGINAL unsanitized `svg` leak through here.
    return null;
  }
}

// ── MermaidBlock ────────────────────────────────────────────────────────────
// Renders one ```mermaid fence's SANITIZED SVG once available. Failure
// signalling is via `onFail()` (called AT MOST ONCE) rather than "return
// null and hope the parent notices" — the parent (DiagramOrCode) owns the
// actual fallback-to-CodeBlock swap, so a parse/render/sanitize failure is
// guaranteed to surface as a REAL fallback render, never a silently-empty gap
// where a diagram used to be.
//
// CRITICAL: mermaid.parse() is called FIRST as a pure syntax pre-check
// (suppressErrors:true — branch on the boolean, not a thrown error) so a
// syntactically invalid diagram from a drifting model never reaches
// mermaid.render() at all. render() is still wrapped in try/catch
// (parse-valid ≠ render-safe for every edge case mermaid's own parser
// accepts), and the resulting SVG string ALWAYS goes through
// sanitizeDiagramSvg before touching innerHTML — never rendered unsanitized,
// even though mermaid's securityLevel:"strict" already runs its own internal
// purify pass (defence in depth: that pass targets mermaid's own label/HTML-
// in-node concerns, not specifically safe innerHTML in OUR page).
function MermaidBlock({
  source,
  done,
  locale,
  onFail,
}: {
  source: string;
  done: boolean;
  locale: Locale;
  onFail: () => void;
}) {
  const ar = locale === "ar";
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const mod = useMermaid(done);
  const themeVariables = useMermaidThemeVars();
  const canvas = useCanvas();
  const [svg, setSvg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const renderTick = useRef(0);
  const onFailRef = useRef(onFail);
  onFailRef.current = onFail;

  useEffect(() => {
    if (!mod || !done) return;
    const myTick = ++renderTick.current;
    let alive = true;
    (async () => {
      try {
        const { mermaid, purify } = mod;
        const parseOk = await mermaid.parse(source, { suppressErrors: true });
        if (!parseOk) throw new Error("mermaid: invalid diagram syntax");
        const id = `md-diagram-${uid}-${myTick}`;
        const { svg: rawSvg } = await mermaid.render(id, source, undefined);
        const clean = sanitizeDiagramSvg(rawSvg, purify.sanitize.bind(purify) as SanitizeFn);
        if (!alive || renderTick.current !== myTick) return;
        if (!clean) {
          onFailRef.current();
          return;
        }
        setSvg(clean);
      } catch {
        // Any parse/render/sanitize failure notifies the parent to swap to
        // the CodeBlock fallback — never a thrown error, never a blank panel.
        if (alive && renderTick.current === myTick) onFailRef.current();
      }
    })();
    return () => {
      alive = false;
    };
    // themeVariables is intentionally excluded: a live theme flip re-renders
    // the SAME diagram with fresh colours via the effect below re-keying on
    // its own value, not by re-running the parse/render pipeline (which would
    // flash the diagram to a placeholder on every toggle).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mod, done, source, uid]);

  // A live theme flip: re-render the SAME already-validated source with the
  // new palette. Split from the effect above so toggling dark/light doesn't
  // re-run mermaid.parse() (no syntax risk there — it's the same text) and
  // doesn't show the "preparing…" placeholder mid-toggle. A failure HERE
  // does not call onFail — the diagram already rendered successfully once;
  // keep showing the last good SVG rather than yanking a working diagram off
  // the screen because a re-theme pass hit a transient error.
  const themeKey = JSON.stringify(themeVariables);
  const prevThemeKey = useRef(themeKey);
  useEffect(() => {
    if (!mod || !done || !svg) { prevThemeKey.current = themeKey; return; }
    if (prevThemeKey.current === themeKey) return;
    prevThemeKey.current = themeKey;
    const myTick = ++renderTick.current;
    let alive = true;
    (async () => {
      try {
        const { mermaid, purify } = mod;
        const id = `md-diagram-${uid}-retheme-${myTick}`;
        const { svg: rawSvg } = await mermaid.render(id, source, undefined);
        const clean = sanitizeDiagramSvg(rawSvg, purify.sanitize.bind(purify) as SanitizeFn);
        if (!alive || renderTick.current !== myTick || !clean) return;
        setSvg(clean);
      } catch {
        /* keep showing the last good render — see comment above. */
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeKey]);

  async function onCopySource() {
    try {
      await navigator.clipboard.writeText(source);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Was a deliberate no-op "matching CodeBlock" — CodeBlock now reports the
      // same failure, so this matches it by reporting too. There is no
      // execCommand fallback here (the source is a string, not a selectable
      // node), which makes this the one copy button with nothing left to try.
      toastCopyFailed(ar);
    }
  }

  if (!svg) {
    // Loading/streaming placeholder — quiet, not an error state. Keeps the
    // figure chrome identical to the settled state so there's no layout pop.
    return (
      <figure className="md-diagram md-diagram-pending" dir="ltr" aria-busy="true">
        <figcaption className="md-code-head">
          <span className="md-code-lang">{ar ? "رسم بياني" : "Diagram"}</span>
        </figcaption>
        <div className="md-diagram-body">
          <span className="md-diagram-pending-text">{ar ? "جارٍ التحضير…" : "Preparing diagram…"}</span>
        </div>
      </figure>
    );
  }

  const large = source.length > 600 || (source.match(/\n/g) || []).length > 18;
  const label = ar ? "رسم بياني" : "Diagram";
  const copyLabel = copied ? (ar ? "تم النسخ" : "Copied") : (ar ? "نسخ المصدر" : "Copy source");

  return (
    // NOTE: role="img" lives on the INNER .md-diagram-body (the actual
    // picture), not this outer <figure> — putting it here would flatten the
    // Copy/Open-in-Canvas buttons in the header into an opaque "image" for
    // assistive tech and make them unreachable. The figure itself carries no
    // explicit role (same as CodeBlock's figure), just the implicit
    // figure/group semantics a <figure>+<figcaption> pair already has.
    // dir="ltr": diagram node LABELS can contain Arabic text (mermaid shapes
    // them fine either way), but the CHROME (header, buttons) matches the
    // code/table figure frame, which is always LTR regardless of answer
    // language — same rationale as CodeBlock's figure.
    <figure className="md-diagram" dir="ltr">
      <figcaption className="md-code-head">
        <span className="md-code-lang">{label}</span>
        <span className="md-code-actions">
          {canvas.enabled ? (
            <button
              type="button"
              className="md-code-canvas"
              onClick={() => canvas.open({ code: svg, kind: "svg", title: ar ? "رسم بياني" : "Diagram" })}
            >
              {ar ? "فتح في القماش" : "Open in Canvas"}
            </button>
          ) : null}
          <button
            type="button"
            className="md-code-copy"
            data-copied={copied || undefined}
            onClick={onCopySource}
            aria-label={copied ? (ar ? "تم نسخ المصدر" : "Source copied") : (ar ? "نسخ مصدر الرسم البياني" : "Copy diagram source")}
          >
            {copied ? (
              <svg viewBox="0 0 24 24" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
            ) : (
              <svg viewBox="0 0 24 24" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>
            )}
            {copyLabel}
          </button>
        </span>
      </figcaption>
      {/* The sanitized SVG string is the ONLY thing ever set via innerHTML in
          this component — see sanitizeDiagramSvg's fail-closed contract
          above. `svg` here can only hold a value that already passed through
          it (never the raw mermaid.render() output). themeVariables is read
          but not applied here directly — it's baked into `svg` by mermaid's
          own render pass in the effects above (mermaid.render doesn't take a
          runtime theme override at call time in this API surface, so a theme
          flip re-renders through the effect instead of restyling this DOM).
          role="img" + a localized aria-label: mermaid's own <title>/<desc>,
          if present, survive sanitization and are what a screen reader
          actually reads inside role="img" — this label is the fallback.
          tabIndex+role="region" would conflict with role="img" on the SAME
          element, so keyboard-scroll access for an oversized diagram is via
          the CSS :focus-visible ring + native scroll-on-focus behavior of a
          tabbable element instead — same pragmatic tradeoff the table
          wrapper makes (region) vs. this being fundamentally an image. */}
      <div
        className="md-diagram-body"
        role="img"
        aria-label={ar ? "رسم بياني تم إنشاؤه" : "Generated diagram"}
        tabIndex={0}
        data-large={large || undefined}
        dangerouslySetInnerHTML={{ __html: svg }}
      />
    </figure>
  );
}

// MermaidErrorBoundary — belt-and-braces on top of MermaidBlock's internal
// try/catch. The try/catch covers the async parse/render/sanitize pipeline;
// this covers any SYNCHRONOUS throw during React's own render/commit of the
// dangerouslySetInnerHTML subtree (a pathological sanitized-but-still-
// unexpected SVG shape crashing layout, a future mermaid version throwing
// during its own post-render bindFunctions hook, etc.) — so a render-phase
// crash inside the diagram can NEVER blank the rest of the assistant message,
// only this one figure, which falls back to the exact same <CodeBlock> the
// async failure path already uses. `resetKey` remounts the boundary when the
// source text changes (a NEW fence shouldn't stay stuck in a crashed state
// from a PREVIOUS fence's crash).
type MermaidBoundaryProps = { fallback: React.ReactNode; resetKey: string; children: React.ReactNode };
type MermaidBoundaryState = { crashed: boolean; lastResetKey: string };
class MermaidErrorBoundary extends React.Component<MermaidBoundaryProps, MermaidBoundaryState> {
  state: MermaidBoundaryState = { crashed: false, lastResetKey: this.props.resetKey };
  static getDerivedStateFromError(): Partial<MermaidBoundaryState> {
    return { crashed: true };
  }
  // The sanctioned React pattern for "reset internal state when a prop
  // changes": derive it from props on every render pass rather than mutating
  // this.state directly inside render() (which bypasses the update queue and
  // can misbehave under StrictMode's double-invoke). A NEW/changed diagram
  // source (a different fence, or the same fence's streaming tail settling
  // into different final text) gets a clean try rather than staying
  // permanently pinned to a PREVIOUS diagram's crashed state.
  static getDerivedStateFromProps(
    props: MermaidBoundaryProps,
    state: MermaidBoundaryState,
  ): Partial<MermaidBoundaryState> | null {
    if (props.resetKey !== state.lastResetKey) {
      return { crashed: false, lastResetKey: props.resetKey };
    }
    return null;
  }
  componentDidCatch(err: Error) {
    // eslint-disable-next-line no-console
    console.error("MermaidBlock render crashed, falling back to CodeBlock:", err);
  }
  render() {
    return this.state.crashed ? this.props.fallback : this.props.children;
  }
}

// DiagramOrCode — the actual routing used by the `pre` override: renders the
// mermaid path for a language-mermaid fence, wrapped in the error boundary
// with <CodeBlock> as BOTH the boundary's crash fallback and the target of
// MermaidBlock's onFail callback (a diagram that failed to parse/render/
// sanitize) — literally the SAME <CodeBlock> element either way, so the raw
// fenced text is what the user always sees when the diagram couldn't be
// shown. Any other language, or streaming mid-fence (!done), renders
// CodeBlock directly — mid-stream a half-typed ```mermaid fence is not yet
// valid Mermaid syntax anyway, so gating the diagram attempt on `done` avoids
// a guaranteed-fail parse on every keystroke and matches the same `done` gate
// the syntax highlighter already uses.
function DiagramOrCode({ children, done, locale }: { children: React.ReactNode; done: boolean; locale: Locale }) {
  const codeEl = React.useMemo<React.ReactElement<{ className?: string; children?: React.ReactNode }> | null>(() => {
    const find = (node: React.ReactNode): React.ReactElement<{ className?: string; children?: React.ReactNode }> | null => {
      for (const c of React.Children.toArray(node)) {
        if (React.isValidElement(c)) {
          const el = c as React.ReactElement<{ className?: string; children?: React.ReactNode }>;
          if (el.type === "code" || /language-/.test(el.props?.className || "")) return el;
        }
      }
      return null;
    };
    return find(children);
  }, [children]);
  const lang = /language-([\w-]+)/.exec(codeEl?.props?.className || "")?.[1];
  const isMermaid = (lang || "").toLowerCase() === "mermaid";
  const source = isMermaid ? extractText(codeEl?.props?.children).replace(/\n$/, "") : "";
  const [failed, setFailed] = useState(false);
  const prevSource = useRef(source);
  if (prevSource.current !== source) {
    // A NEW/changed fence source (streaming tail growing, or a different
    // message) gets a fresh attempt rather than staying pinned to a stale
    // failure from a prior render of a different diagram.
    prevSource.current = source;
    if (failed) setFailed(false);
  }

  const codeBlockFallback = <CodeBlock done={done}>{children}</CodeBlock>;
  if (!isMermaid || !done || !source.trim() || failed) return codeBlockFallback;

  return (
    <MermaidErrorBoundary fallback={codeBlockFallback} resetKey={source}>
      <MermaidBlock source={source} done={done} locale={locale} onFail={() => setFailed(true)} />
    </MermaidErrorBoundary>
  );
}
