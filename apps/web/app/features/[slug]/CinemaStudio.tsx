"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { FeatureMeta } from "../../i18n";
import { useUI } from "../../lib/ui-context";
import { useAuth } from "../../lib/auth-context";
import { media, notifyUnauthorized, cinemaChats, type MediaAsset, type CinemaChatSummary } from "../../lib/api";
import {
  TEXT_MODELS, IMAGE_MODELS, VIDEO_MODELS,
  modelLock, videoParamsFor,
  type TextModel, type MediaModel, type ModelBrand,
} from "../../lib/models";
import { I, FEATURE_ICONS } from "../../icons";
import { SidebarAccount } from "../../components/Sidebar";
import { Modal } from "../../components/Modal";
import { Lightbox } from "../../gallery/Lightbox";
import "../../gallery/gallery.css";
import "./cinema.css";

// ── Cinema Studio (chat) ─────────────────────────────────────────────────────
// A conversational film director. EVERYTHING happens inside one chat:
//   • The user talks to it — questions ("who are you?"), ideas, clarifications —
//     and gets a normal TEXT reply streamed into the chat.
//   • ONLY when the user explicitly asks to create a film does the text model
//     emit a screenplay; the studio then renders it INLINE in the chat as a
//     movie turn: characters + a storyboard (IMAGE model) → a "Render film"
//     action → per-scene clips (VIDEO model, image-to-video) → a film player.
// The three model pickers + a scenes control live in the composer. Orchestration
// is frontend-only, reusing the existing media endpoints + the stateless chat
// stream. Routing (chat vs make-a-film) is decided by the text model via a
// primed system instruction; the frontend only acts on a ```cinema block.

const COST_VIDEO = 70;

// Cinema Studio curates its OWN text-model shortlist for the composer — a subset
// of the global TEXT_MODELS registry. The film director benefits from the
// frontier chat models, so the Go-tier Chinese/multilingual/coding models are
// hidden here. Ordered exactly as they should render in the picker; the first
// entry is the default. Every id MUST exist in TEXT_MODELS (backend routing +
// token budgets + plan locks all resolve by id there) — the .filter drops any
// that don't so a typo degrades gracefully instead of crashing. The other text
// surfaces (the main dashboard chat, Spaces, and feature chat) keep the full
// TEXT_MODELS list unchanged.
const CINEMA_TEXT_MODEL_IDS = [
  "gemini-3.1-pro",
  "opus-4.8", "sonnet-5",
  "gpt-5.5", "gpt-5.6-sol", "gpt-5.6-terra",
] as const;
const CINEMA_TEXT_MODELS: ReadonlyArray<TextModel> = CINEMA_TEXT_MODEL_IDS
  .map((id) => TEXT_MODELS.find((m) => m.id === id))
  .filter((m): m is TextModel => !!m);

const FILM_GLYPH = FEATURE_ICONS.cinema;
const BRAND_MARK = (<img src="/aiworkspace-icon.png" alt="" aria-hidden="true" />);
const CHEV_DOWN = (
  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
);
const CHAT_GLYPH = (
  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" /></svg>
);
const KEBAB_GLYPH = (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="12" cy="19" r="1.7" /></svg>
);
const RENAME_GLYPH = (
  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>
);
const TRASH_GLYPH = (
  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18" /><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /></svg>
);
const SEND_GLYPH = (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20V5" /><path d="M6 11l6-6 6 6" /></svg>
);
const MEDIA_GLYPH = (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 15l5-4 4 3 3-2 6 5" /><circle cx="8.5" cy="8.5" r="1.5" /></svg>
);

type AssetStatus = "idle" | "loading" | "done" | "error";
type View = "studio" | "media";
type MoviePhase = "images" | "ready" | "filming" | "done";

type Character = { id: string; name: string; description: string; imagePrompt: string; imageUrl?: string; imageStatus: AssetStatus; imageError?: string };
type Scene = {
  id: string; title: string; summary: string; durationSec: number; imagePrompt: string; videoPrompt: string;
  imageUrl?: string; imageStatus: AssetStatus; imageError?: string;
  clipUrl?: string; clipStatus: AssetStatus; clipError?: string;
};
type Screenplay = { title: string; logline: string; style: string; characters: Character[]; scenes: Scene[] };

type Turn =
  | { id: string; role: "user"; kind: "text"; content: string }
  | { id: string; role: "assistant"; kind: "text"; content: string; streaming?: boolean }
  | { id: string; role: "assistant"; kind: "loading"; hint?: string }
  | { id: string; role: "assistant"; kind: "movie"; screenplay: Screenplay; phase: MoviePhase; error?: string; statusLine?: string };

function clamp(n: number, lo: number, hi: number): number { return Math.max(lo, Math.min(hi, n)); }

let __id = 0;
function newId(): string {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return `t-${Date.now().toString(36)}-${(__id++).toString(36)}`;
}

function brandMark(brand: ModelBrand): React.ReactNode {
  switch (brand) {
    case "anthropic":  return I.anthropicMark;
    case "openai":     return I.openaiMark;
    case "google":     return I.geminiMark;
    case "alibaba":    return I.alibabaMark;
    case "zhipu":      return I.zhipuMark;
    case "deepseek":   return I.deepseekMark;
    case "happyhorse": return I.happyhorseMark;
    case "xai":        return I.xaiMark;
    case "kling":      return I.klingMark;
    case "bytedance":  return I.bytedanceMark;
    default:           return null;
  }
}

async function mapLimit<T>(items: T[], limit: number, fn: (item: T, idx: number) => Promise<void>): Promise<void> {
  let cursor = 0;
  const n = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: n }, async () => {
    // Isolate each task: a single rejection must never abort the whole batch (which
    // would skip the caller's terminal phase patch and leave the movie stuck).
    while (cursor < items.length) { const idx = cursor++; try { await fn(items[idx], idx); } catch (e) { console.error("mapLimit job:", e); } }
  }));
}

export function CinemaStudio({ meta }: { meta: FeatureMeta }) {
  const { locale, s } = useUI();
  const ar = locale === "ar";
  const { user, loading: authLoading } = useAuth();
  const anon = !authLoading && !user;
  const plan = user?.plan;

  const [textModel, setTextModel] = useState<string>(CINEMA_TEXT_MODELS[0].id);
  const [imageModel, setImageModel] = useState<string>(IMAGE_MODELS[0].id);
  const [videoModel, setVideoModel] = useState<string>(VIDEO_MODELS[0].id);
  // Optional reference image (image-to-image): uploaded in the composer, its
  // asset id is passed as inputAssetId to every character/scene image gen so the
  // whole film follows the user's supplied reference.
  const [refImage, setRefImage] = useState<{ id: string; url: string } | null>(null);
  const [refUploading, setRefUploading] = useState(false);
  async function pickRefImage(file: File) {
    if (!file || refUploading) return;
    if (anon) { notifyUnauthorized(); return; }
    setRefUploading(true);
    try { const up = await media.upload(file, "cinema"); setRefImage({ id: up.id, url: up.url }); }
    catch (e: any) { if (e?.status === 401) notifyUnauthorized(); }
    finally { setRefUploading(false); }
  }

  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<Turn[]>([]);
  const [sending, setSending] = useState(false);

  const [view, setView] = useState<View>("studio");
  const [sideOpen, setSideOpen] = useState(false);   // mobile drawer
  const [collapsed, setCollapsed] = useState(false); // desktop sidebar collapse
  const [historyOpen, setHistoryOpen] = useState(false); // inline History section
  const [gallery, setGallery] = useState<MediaAsset[] | null>(null);
  const [galleryLoading, setGalleryLoading] = useState(false);

  // Persistence: the current chat's id ("" = a fresh, not-yet-saved chat) + the
  // saved-chats list shown in History.
  const [chatId, setChatId] = useState<string>("");
  const [chats, setChats] = useState<CinemaChatSummary[] | null>(null);
  const [chatsLoading, setChatsLoading] = useState(false);
  // Surfaced when a debounced autosave fails so the user knows the chat may not
  // persist; a later successful save clears it (the effect re-runs on messages).
  const [saveFailed, setSaveFailed] = useState(false);

  // A run "epoch": bumped by New chat / unmount to cancel ALL in-flight pipelines
  // at once. Each pipeline run captures the epoch and bails if it changes — so a
  // plain send() (which does NOT bump it) never cancels a running film render,
  // and two turns can't clobber each other's cancellation. (was a shared boolean)
  const genEpochRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const messagesRef = useRef<Turn[]>(messages);
  // Synchronous per-turn render lock — committed React state (turn.phase) lags a
  // rapid double-click, so a ref Set is the load-bearing guard against double-billing.
  const renderingRef = useRef<Set<string>>(new Set());
  // Synchronous send lock + chat-id, mirroring renderingRef: committed React state
  // (sending/chatId) lags a rapid double Enter, so these refs are the load-bearing
  // guards against a double-billed chat stream / a duplicate optimistic chat row.
  const sendingRef = useRef(false);
  const chatIdRef = useRef<string>("");
  // Per-scene retry lock so a double-click can't submit (and bill) the same clip twice.
  const retryingRef = useRef<Set<string>>(new Set());
  useEffect(() => { messagesRef.current = messages; }, [messages]);
  useEffect(() => { chatIdRef.current = chatId; }, [chatId]);

  const lockOpts = { anon, plan, locale, loading: authLoading };
  // Chatting only needs the TEXT model, so the Send button is gated on that
  // alone — a plan that lacks the (Pro-tier) image/video models can still chat.
  // The image/video locks only matter when a film is actually rendered (the
  // Render button is gated on videoLocked; locked image models simply error in
  // the storyboard). anyLocked just drives an informational banner.
  const textLocked = modelLock(textModel, lockOpts).locked;
  const anyLocked = textLocked || modelLock(imageModel, lockOpts).locked || modelLock(videoModel, lockOpts).locked;
  const videoLocked = modelLock(videoModel, lockOpts).locked;
  const chatting = messages.length > 0;

  // Transcript autoscroll: stick to the bottom only while the user is already
  // near it (so reading older messages mid-stream isn't yanked); a "jump to
  // latest" pill appears otherwise.
  const transcriptRef = useRef<HTMLDivElement>(null);
  // Mobile drawer focus management: trap focus inside the open drawer (inert the
  // main column) and return focus to the menu button on close.
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const sideRef = useRef<HTMLElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const [stick, setStick] = useState(true);
  function onTranscriptScroll() {
    const el = transcriptRef.current;
    if (!el) return;
    setStick(el.scrollHeight - el.scrollTop - el.clientHeight < 80);
  }
  function jumpToLatest() {
    setStick(true);
    transcriptRef.current?.scrollTo({ top: transcriptRef.current.scrollHeight, behavior: "smooth" });
  }
  useEffect(() => {
    if (!stick) return;
    const el = transcriptRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: sending ? "auto" : "smooth" });
  }, [messages, stick, sending]);
  // One persistent SR live region announces the settled reply (not every token).
  const [srMsg, setSrMsg] = useState("");
  // Per-row kebab menu (delete/rename) + inline rename editing.
  const [menuId, setMenuId] = useState<string>("");
  const [menuRect, setMenuRect] = useState<{ top: number; right: number } | null>(null);
  // Focus management for the kebab popover: remember the trigger to restore focus
  // on close, and move focus into the first menu item on open.
  const kebabTriggerRef = useRef<HTMLElement | null>(null);
  const menuFirstItemRef = useRef<HTMLButtonElement | null>(null);
  const [renameId, setRenameId] = useState<string>("");
  const [renameVal, setRenameVal] = useState<string>("");
  // A user-set title overrides the auto-derived one (so renames survive autosave).
  const [customTitle, setCustomTitle] = useState<string>("");
  // Styled-Modal delete confirms (replacing the native window.confirm dialogs):
  // holds the id of the chat / gallery asset awaiting a delete confirmation ("" = none).
  const [confirmingDelete, setConfirmingDelete] = useState<string>("");
  const [confirmingAsset, setConfirmingAsset] = useState<string>("");

  // Close the open kebab menu on any outside click / Escape. The click listener
  // is attached on the NEXT tick so the same click that opened the menu can't
  // immediately close it (clicks inside the popover stopPropagation).
  useEffect(() => {
    if (!menuId) return;
    // Move focus into the menu when it opens (the portal renders synchronously).
    menuFirstItemRef.current?.focus();
    // Outside-click closes silently; only restore focus to the trigger if focus
    // hasn't already moved elsewhere (e.g. the user clicked another control).
    const close = () => { setMenuId(""); if (document.activeElement === document.body) kebabTriggerRef.current?.focus(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setMenuId(""); kebabTriggerRef.current?.focus(); } };
    const t = setTimeout(() => document.addEventListener("click", close), 0);
    document.addEventListener("keydown", onKey);
    return () => { clearTimeout(t); document.removeEventListener("click", close); document.removeEventListener("keydown", onKey); };
  }, [menuId]);

  // Cmd/Ctrl+K → new chat (a power-user nicety).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); newChat(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Keyboard-aware mobile dock: track the soft-keyboard inset so the composer
  // rides above it instead of hiding underneath.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const onVV = () => {
      const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      document.documentElement.style.setProperty("--cin-kb", kb + "px");
    };
    vv.addEventListener("resize", onVV);
    vv.addEventListener("scroll", onVV);
    onVV();
    return () => { vv.removeEventListener("resize", onVV); vv.removeEventListener("scroll", onVV); };
  }, []);

  // Cancel any in-flight pipeline + abort the stream on unmount (no leaked poll
  // loop / SSE reader / AbortController).
  useEffect(() => () => { genEpochRef.current++; abortRef.current?.abort(); }, []);

  // Mobile sidebar drawer: Esc closes it and the body is scroll-locked while it
  // is open so the chat/storyboard behind it doesn't scroll under the finger.
  // (sideOpen is only ever set on mobile, where the menu button is shown.)
  useEffect(() => {
    if (!sideOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setSideOpen(false); };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Make the main column inert (aria-hidden fallback) so focus stays in the
    // drawer, then move focus to the first focusable control inside it.
    const main = mainRef.current;
    if (main) { (main as HTMLElement & { inert: boolean }).inert = true; main.setAttribute("aria-hidden", "true"); }
    sideRef.current?.querySelector<HTMLElement>("a, button, input, [tabindex]")?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
      if (main) { (main as HTMLElement & { inert: boolean }).inert = false; main.removeAttribute("aria-hidden"); }
      menuBtnRef.current?.focus();
    };
  }, [sideOpen]);

  // Autosave (debounced) so a refresh / "open from History" restores the chat +
  // its films. Skips while a reply is streaming and for anonymous users; the chat
  // id is assigned in send() so it's stable here (no duplicate rows).
  useEffect(() => {
    if (anon || sending || !chatId || messages.length === 0) return;
    const title = customTitle.trim() || deriveTitle(messages);
    const t = setTimeout(() => {
      // Capture the chat id so a late-landing save can't clobber a chat the user has
      // since switched away from (last-write-wins keyed to the active chat).
      const savingId = chatId;
      cinemaChats.save(savingId, title, messages)
        .then(() => {
          if (chatIdRef.current !== savingId) return;
          setSaveFailed(false);
          setChats((cur) => [{ id: savingId, title, updatedAt: new Date().toISOString() }, ...(cur || []).filter((c) => c.id !== savingId)]);
        })
        .catch((e: any) => { if (e?.status === 401) notifyUnauthorized(); setSaveFailed(true); });
    }, 1500);
    return () => clearTimeout(t);
  }, [messages, sending, anon, chatId, customTitle]);

  // Once auth/plan resolves, reconcile each model picker: if the default (index 0)
  // or a persisted/stale id is locked for this plan or not in its list, fall back to
  // the first plan-allowed model so a Free/Go/Plus user isn't stranded on a Pro
  // default (which would silently error in the storyboard / disable Render).
  useEffect(() => {
    if (authLoading) return;
    const firstAllowed = (list: ReadonlyArray<{ id: string }>) => list.find((m) => !modelLock(m.id, lockOpts).locked)?.id;
    const reconcile = (list: ReadonlyArray<{ id: string }>, cur: string, set: (v: string) => void) => {
      const known = list.some((m) => m.id === cur);
      if (known && !modelLock(cur, lockOpts).locked) return;
      const next = firstAllowed(list);
      if (next && next !== cur) set(next);
    };
    reconcile(CINEMA_TEXT_MODELS, textModel, setTextModel);
    reconcile(IMAGE_MODELS, imageModel, setImageModel);
    reconcile(VIDEO_MODELS, videoModel, setVideoModel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, plan, anon]);

  // ── Turn updates ──────────────────────────────────────────────────────────
  const setTurn = (id: string, next: Turn) => setMessages((cur) => cur.map((m) => (m.id === id ? next : m)));
  const patchScene = (id: string, i: number, patch: Partial<Scene>) =>
    setMessages((cur) => cur.map((m) => (m.id === id && m.kind === "movie")
      ? { ...m, screenplay: { ...m.screenplay, scenes: m.screenplay.scenes.map((sc, j) => (j === i ? { ...sc, ...patch } : sc)) } } : m));
  const patchChar = (id: string, i: number, patch: Partial<Character>) =>
    setMessages((cur) => cur.map((m) => (m.id === id && m.kind === "movie")
      ? { ...m, screenplay: { ...m.screenplay, characters: m.screenplay.characters.map((c, j) => (j === i ? { ...c, ...patch } : c)) } } : m));
  const patchMovie = (id: string, patch: Partial<Extract<Turn, { kind: "movie" }>>) =>
    setMessages((cur) => cur.map((m) => (m.id === id && m.kind === "movie") ? { ...m, ...patch } : m));

  // ── Gallery views ─────────────────────────────────────────────────────────
  async function loadGallery() {
    setGalleryLoading(true);
    try { const all = await media.gallery(); setGallery(all.filter((a) => a.feature === "cinema")); }
    catch { setGallery([]); }
    finally { setGalleryLoading(false); }
  }
  async function loadChats() {
    setChatsLoading(true);
    try { setChats(await cinemaChats.list()); }
    catch { setChats([]); }
    finally { setChatsLoading(false); }
  }
  // A film render is independent of the text stream; switching/clearing chats
  // bumps the epoch which silently stops it. Warn first so the user doesn't lose
  // an in-flight render by accident. Keys on the render lock (renderingRef) /
  // committed phase, NOT `sending` (which is false during a render).
  function confirmAbortInFlight(): boolean {
    const filming = renderingRef.current.size > 0
      || messagesRef.current.some((m) => m.kind === "movie" && m.phase === "filming");
    if (!filming) return true;
    return window.confirm(ar
      ? "لسه في فيلم بيتصوّر — تبديل المحادثة هيوقفه (المشاهد اللي اتبعتت ممكن تكمّل لكن مش هتظهر هنا). تكمّل؟"
      : "A film is still rendering — switching chats will stop it (already-submitted clips may finish but won't appear here). Continue?");
  }
  async function openChat(id: string) {
    if (!confirmAbortInFlight()) return;
    setView("studio"); setSideOpen(false);
    try {
      const c = await cinemaChats.get(id);
      // Normalize OUTSIDE setMessages so a malformed/old blob that throws during
      // shape-normalization falls into this catch (leaving the current chat intact)
      // instead of blanking the studio inside a render-state computation.
      const next = normalizeLoaded(Array.isArray(c.messages) ? (c.messages as Turn[]) : []);
      genEpochRef.current++; abortRef.current?.abort(); // cancel anything in flight
      sendingRef.current = false;
      setMessages(next);
      setChatId(id); chatIdRef.current = id;
      setCustomTitle((c as { title?: string }).title || "");
      setSending(false);
    } catch (e: any) {
      // Don't fail silently — surface that the open didn't work (the History click
      // otherwise looks like a dead button).
      if (e?.status === 401) notifyUnauthorized();
      setSrMsg(ar ? "تعذّر فتح المحادثة — جرّب تاني." : "Couldn't open that chat — try again.");
    }
  }
  // Deleting a whole film project (screenplay + images + clip refs) is destructive
  // and has no undo — confirm first via the styled Modal (parallels the render
  // credit-spend confirm), instead of a native window.confirm.
  function deleteChat(id: string) {
    setMenuId("");
    setConfirmingDelete(id);
  }
  async function reallyDeleteChat(id: string) {
    setConfirmingDelete("");
    const prev = chats;
    // Optimistic removal, but revert + warn if the server rejects (network/403) so we
    // don't clear the open transcript for a delete that didn't actually happen.
    setChats((cur) => (cur || []).filter((c) => c.id !== id));
    try { await cinemaChats.remove(id); }
    catch (e: any) {
      if (e?.status === 401) notifyUnauthorized();
      setChats(prev);
      setSaveFailed(true);
      return;
    }
    if (id === chatId) newChat();
  }
  // Rename a chat without clobbering its messages: reuse the open chat's
  // in-memory turns, otherwise fetch the stored copy first. A custom title
  // overrides the auto-derived one for the open chat.
  async function renameChat(id: string, title: string) {
    const t = title.trim();
    setRenameId(""); setMenuId("");
    if (!t) return;
    setChats((cur) => (cur || []).map((c) => (c.id === id ? { ...c, title: t } : c)));
    if (id === chatId) setCustomTitle(t);
    try {
      if (id === chatId) {
        await cinemaChats.save(id, t, messagesRef.current);
      } else {
        // Round-trip the stored transcript to change its title, but NEVER write []
        // back: if the GET fails or returns a non-array, abort rather than wiping a
        // populated chat just to rename it (a later reload reconciles the title).
        const msgs = (await cinemaChats.get(id)).messages as Turn[];
        if (Array.isArray(msgs) && msgs.length > 0) await cinemaChats.save(id, t, msgs);
      }
    } catch { /* keep the optimistic title; a reload reconciles */ }
  }
  function startRename(id: string, current: string) {
    setMenuId(""); setRenameId(id); setRenameVal(current);
  }
  function go(v: View) {
    setView(v); setSideOpen(false);
    // Always refetch on entering Media so newly-generated images/clips/films show up
    // (the gallery is otherwise a stale one-time snapshot after the first visit).
    if (v === "media") void loadGallery();
  }
  // Remove a gallery asset (owner-scoped on the backend). Confirm via the styled
  // Modal, then optimistic-remove with revert.
  function deleteAsset(id: string) {
    setConfirmingAsset(id);
  }
  async function reallyDeleteAsset(id: string) {
    setConfirmingAsset("");
    const prev = gallery;
    setGallery((g) => (g || []).filter((x) => x.id !== id));
    try { await media.remove(id); }
    catch (e: any) { if (e?.status === 401) notifyUnauthorized(); setGallery(prev); }
  }
  // History is an inline, expandable section in the sidebar (like the rest of the
  // app) — not a separate page.
  function toggleHistory() {
    const next = !historyOpen;
    setHistoryOpen(next);
    if (next) void loadChats();
  }
  function newChat() {
    if (!confirmAbortInFlight()) return;
    genEpochRef.current++; abortRef.current?.abort();
    setMessages([]); setDraft(""); setSending(false); setChatId(""); setCustomTitle(""); setView("studio"); setSideOpen(false);
  }

  // Trim the film before paying to render: drop a scene (kept ≥1). Only offered
  // while the movie is in the pre-render "ready"/"images" phase.
  const deleteScene = useCallback((turnId: string, i: number) => {
    setMessages((cur) => cur.map((m) => {
      if (m.id !== turnId || m.kind !== "movie") return m;
      if (m.screenplay.scenes.length <= 1) return m;
      return { ...m, screenplay: { ...m.screenplay, scenes: m.screenplay.scenes.filter((_, j) => j !== i) } };
    }));
  }, []);

  // Per-scene retry: re-render a single failed/disliked scene clip without
  // re-billing the whole film.
  const retryScene = useCallback(async (turnId: string, i: number) => {
    if (anon) { notifyUnauthorized(); return; }
    const turn = messagesRef.current.find((m) => m.id === turnId);
    if (!turn || turn.kind !== "movie") return;
    const sc = turn.screenplay.scenes[i];
    if (!sc) return;
    // Synchronous re-entrancy guard (mirrors renderingRef): a rapid double-click /
    // a click while a previous retry is in flight would submit + bill two jobs for
    // one clip. Also bail if a bulk render is already handling this scene.
    const key = `${turnId}:${sc.id}`;
    if (retryingRef.current.has(key) || sc.clipStatus === "loading" || renderingRef.current.has(turnId)) return;
    retryingRef.current.add(key);
    const epoch = genEpochRef.current;
    // Guard the caps lookup so a stale/unknown videoModel id doesn't drop the
    // resolution param (videoParamsFor(undefined) returns {}).
    const caps = (VIDEO_MODELS.find((m) => m.id === videoModel) || VIDEO_MODELS[0]).caps;
    const params = videoParamsFor(caps, "16:9", "720p");
    patchScene(turnId, i, { clipStatus: "loading", clipError: undefined });
    try {
      const { taskId } = await submitWithRetry(() => media.videoSubmit(videoModel, joinPrompt(turn.screenplay.style, sc.videoPrompt), {
        aspect: "16:9", duration: clamp(Math.round(sc.durationSec) || 6, 4, 15), feature: "cinema",
        imageAssetId: assetIdFromUrl(sc.imageUrl), ...params,
      }));
      const url = await pollClip(taskId, epoch);
      if (url === "TIMEOUT") patchScene(turnId, i, { clipStatus: "error", clipError: ar ? "انتهت مهلة التصوير (~13 دقيقة) — جرّب تاني" : "Render timed out (~13 min) — retry?" });
      else if (url) patchScene(turnId, i, { clipUrl: url, clipStatus: "done" });
      else patchScene(turnId, i, { clipStatus: "error", clipError: ar ? "فشل التصوير" : "Render failed" });
    } catch (e: any) {
      if (e?.status === 401) notifyUnauthorized();
      patchScene(turnId, i, { clipStatus: "error", clipError: e?.status === 402 ? s.quotaReached : (e?.message || (ar ? "فشل التصوير" : "Render failed")) });
    } finally {
      retryingRef.current.delete(key);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anon, videoModel, ar, s]);

  // ── Send a chat turn ────────────────────────────────────────────────────────
  async function send() {
    const text = draft.trim();
    // Synchronous re-entry guard FIRST (setSending is async, so two rapid Enter
    // presses both read the stale sending=false otherwise → a double-billed stream).
    if (!text || sendingRef.current || sending) return;
    if (anon) { notifyUnauthorized(); return; }
    // The Send button is disabled on textLocked, but Composer.onKey fires onSend on
    // Enter regardless of the disabled attr — so guard here too (else a locked-model
    // user adds optimistic turns + a sidebar row for a request that 402s server-side).
    if (textLocked) return;
    sendingRef.current = true;
    const epoch = genEpochRef.current;
    // Mint/keep the chat id synchronously (chatId state lags a double send), and use
    // the ref for the optimistic row so two rapid sends can't create two history rows.
    const cid = chatIdRef.current || newId();
    chatIdRef.current = cid;
    if (!chatId) setChatId(cid);
    // Surface the chat in the sidebar History IMMEDIATELY (optimistic) — from the
    // first message, not only after a reload. The autosave then refines the title.
    setChats((cur) => [{ id: cid, title: text.slice(0, 80), updatedAt: new Date().toISOString() }, ...(cur || []).filter((c) => c.id !== cid)]);
    setView("studio");
    setDraft("");
    const history = messagesRef.current;
    const firstTurn = history.length === 0;
    const userTurn: Turn = { id: newId(), role: "user", kind: "text", content: text };
    const asstId = newId();
    setMessages((cur) => [...cur, userTurn, { id: asstId, role: "assistant", kind: "loading", hint: ar ? "يفكّر…" : "Thinking…" }]);
    setSending(true);

    const reqMessages = buildRequestMessages(history, text, ar);
    const controller = new AbortController();
    abortRef.current = controller;
    let acc = "";
    // Latch the cinema-vs-chat decision ONCE on a short lead-in (instead of
    // re-evaluating the growing accumulator every delta, which can flip-flop the
    // turn between loading/text and hide a long non-film reply behind the loader).
    // null = undecided, true = screenplay (show the loader), false = plain text.
    let cinemaLatch: boolean | null = null;
    // Throttle progressive SR announcements (~every 60 chars) so the polite live
    // region narrates the reply as it streams without flooding the screen reader.
    let srAnnouncedLen = 0;
    try {
      const r = await fetch("/api/backend/api/chat/stream", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "text/event-stream" },
        credentials: "include",
        body: JSON.stringify({ model: textModel, locale, messages: reqMessages }),
        signal: controller.signal,
      });
      if (r.status === 401) { notifyUnauthorized(); setTurn(asstId, { id: asstId, role: "assistant", kind: "text", content: ar ? "انتهت الجلسة." : "Session expired." }); setSending(false); return; }
      if (!r.ok || !r.body) {
        const msg = r.status === 402 ? s.quotaReached : (ar ? "تعذّر الرد. حاول مرة أخرى." : "Couldn't respond. Try again.");
        setTurn(asstId, { id: asstId, role: "assistant", kind: "text", content: msg });
        setSending(false); return;
      }
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true }).replace(/\r\n/g, "\n");
        let idx: number;
        while ((idx = buf.indexOf("\n\n")) !== -1) {
          const frame = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          let ev = "message";
          let data = "";
          for (const line of frame.split("\n")) {
            if (line.startsWith("event:")) ev = line.slice(line[6] === " " ? 7 : 6).trim();
            else if (line.startsWith("data:")) data += (data ? "\n" : "") + line.slice(line[5] === " " ? 6 : 5);
          }
          if (!data) continue;
          let parsed: any = null;
          try { parsed = JSON.parse(data); } catch { /* ignore */ }
          if (ev === "delta" && typeof parsed?.text === "string") {
            acc += parsed.text;
            // Decide once, on the first ~40 non-whitespace chars, then latch it so
            // the turn kind never flip-flops mid-stream.
            if (cinemaLatch === null && acc.replace(/\s/g, "").length >= 40) cinemaLatch = looksLikeCinema(acc);
            const showLoader = cinemaLatch === null ? looksLikeCinema(acc) : cinemaLatch;
            if (showLoader) setTurn(asstId, { id: asstId, role: "assistant", kind: "loading", hint: ar ? "أكتب لك السيناريو…" : "Writing your screenplay…" });
            else {
              setTurn(asstId, { id: asstId, role: "assistant", kind: "text", content: acc, streaming: true });
              if (acc.length - srAnnouncedLen >= 60) { const from = srAnnouncedLen; srAnnouncedLen = acc.length; setSrMsg(acc.slice(from)); }
            }
          } else if (ev === "error") {
            throw new Error(parsed?.error || "failed");
          }
        }
      }
      // A late-resolving stream from a chat the user switched away from must not
      // inject a turn / toggle state in the now-active chat.
      if (epoch !== genEpochRef.current) return;
      // Resolve: a film blueprint → movie turn + pipeline; else a text reply.
      const sp = extractCinema(acc);
      const wasCinema = cinemaLatch === true || looksLikeCinema(acc);
      if (sp) {
        setTurn(asstId, { id: asstId, role: "assistant", kind: "movie", screenplay: sp, phase: "images" });
        void generateImages(asstId, sp);
      } else if (wasCinema) {
        // The reply LOOKED like a screenplay but failed to parse (malformed/truncated
        // JSON, no valid scenes). Don't dump raw JSON — show a friendly retry message.
        setTurn(asstId, { id: asstId, role: "assistant", kind: "text", content: ar ? "حصل خطأ وأنا بكتب السيناريو — جرّب تظبط فكرتك وتبعت تاني." : "I hit a snag writing the screenplay — try rephrasing your idea and sending again." });
      } else {
        setTurn(asstId, { id: asstId, role: "assistant", kind: "text", content: acc.trim() || (ar ? "لم أتلقَّ ردًا. حاول مرة أخرى." : "No response. Try again.") });
        setSrMsg((ar ? "وصل الرد. " : "Reply ready. ") + acc.trim().slice(0, 240));
      }
    } catch (e: any) {
      if (controller.signal.aborted) {
        // On abort of the very FIRST turn of a fresh chat, also drop the user turn
        // and the optimistic sidebar row so an aborted brand-new chat leaves no
        // orphan (a lone user message with no reply that autosave would persist).
        if (firstTurn) {
          setMessages((cur) => cur.filter((m) => m.id !== asstId && m.id !== userTurn.id));
          setChats((cur) => (cur || []).filter((c) => c.id !== cid));
          chatIdRef.current = ""; setChatId("");
        } else {
          setMessages((cur) => cur.filter((m) => m.id !== asstId));
        }
      } else {
        console.error("cinema chat:", e);
        // If a non-cinema reply had already streamed, preserve it rather than
        // discarding it — append a soft "interrupted" note instead of replacing.
        const partial = acc.trim();
        const wasCinema = cinemaLatch === true || looksLikeCinema(acc);
        if (partial && !wasCinema) {
          setTurn(asstId, { id: asstId, role: "assistant", kind: "text", content: partial + "\n\n" + (ar ? "_(انقطع الرد — جرّب تبعت تاني.)_" : "_(Reply was interrupted — please try again.)_") });
        } else {
          setTurn(asstId, { id: asstId, role: "assistant", kind: "text", content: ar ? "حصل خلل بسيط عندي — جرّب تبعت تاني." : "Something glitched on my end — mind trying that again?" });
        }
      }
    } finally {
      sendingRef.current = false;
      // A late-resolving stream from a switched-away chat must not toggle the
      // `sending` of a brand-new send() the user just started in another chat.
      if (epoch === genEpochRef.current) setSending(false);
    }
  }

  // ── Stage: character + scene images (storyboard) ───────────────────────────
  // A compact, stable "cast anchor" so every scene still restates who's in the film
  // and what they look like — without this the protagonist looks like a different
  // person in every scene (the #1 failure of a multi-scene AI film).
  function castAnchor(sp: Screenplay): string {
    const parts = sp.characters.map((c) => `${c.name}: ${c.imagePrompt || c.description}`.trim()).filter(Boolean);
    return parts.length ? `Consistent character appearance — ${parts.join("; ")}` : "";
  }
  function charPrompt(style: string, c: Character): string {
    return joinPrompt(style, `Character reference portrait of ${c.name}, ${c.imagePrompt}, neutral studio background, consistent cinematic lighting, head-and-shoulders, sharp focus`);
  }
  function scenePrompt(style: string, sc: Scene, anchor: string): string {
    return joinPrompt(style, anchor ? `${sc.imagePrompt}. ${anchor}` : sc.imagePrompt);
  }
  // Single-image runner with a small 429 backoff (errors are captured + surfaced,
  // not swallowed into a bare "Failed" badge). Returns true on success.
  async function runCharImage(turnId: string, i: number, style: string, c: Character, epoch: number) {
    patchChar(turnId, i, { imageStatus: "loading", imageError: undefined });
    try {
      const res = await submitWithRetry(() => media.image(imageModel, charPrompt(style, c), { aspect: "3:4", feature: "cinema", n: 1, inputAssetId: refImage?.id || "" }));
      if (epoch !== genEpochRef.current) return;
      patchChar(turnId, i, { imageUrl: res.images?.[0], imageStatus: res.images?.[0] ? "done" : "error", imageError: res.images?.[0] ? undefined : (ar ? "تعذّر توليد الصورة" : "Image failed") });
    } catch (e: any) {
      if (epoch !== genEpochRef.current) return;
      if (e?.status === 401) notifyUnauthorized();
      patchChar(turnId, i, { imageStatus: "error", imageError: e?.status === 402 ? s.quotaReached : (e?.message || (ar ? "تعذّر توليد الصورة" : "Image failed")) });
    }
  }
  async function runSceneImage(turnId: string, i: number, style: string, sc: Scene, anchor: string, epoch: number) {
    patchScene(turnId, i, { imageStatus: "loading", imageError: undefined });
    try {
      const res = await submitWithRetry(() => media.image(imageModel, scenePrompt(style, sc, anchor), { aspect: "16:9", feature: "cinema", n: 1, inputAssetId: refImage?.id || "" }));
      if (epoch !== genEpochRef.current) return;
      patchScene(turnId, i, { imageUrl: res.images?.[0], imageStatus: res.images?.[0] ? "done" : "error", imageError: res.images?.[0] ? undefined : (ar ? "تعذّر رسم المشهد" : "Scene image failed") });
    } catch (e: any) {
      if (epoch !== genEpochRef.current) return;
      if (e?.status === 401) notifyUnauthorized();
      patchScene(turnId, i, { imageStatus: "error", imageError: e?.status === 402 ? s.quotaReached : (e?.message || (ar ? "تعذّر رسم المشهد" : "Scene image failed")) });
    }
  }

  async function generateImages(turnId: string, sp: Screenplay) {
    const style = sp.style || "";
    const epoch = genEpochRef.current;
    const anchor = castAnchor(sp);
    setMessages((cur) => cur.map((m) => (m.id === turnId && m.kind === "movie")
      ? { ...m, screenplay: { ...m.screenplay, characters: m.screenplay.characters.map((c) => ({ ...c, imageStatus: "loading" as AssetStatus })), scenes: m.screenplay.scenes.map((sc) => ({ ...sc, imageStatus: "loading" as AssetStatus })) } }
      : m));
    const charJobs = sp.characters.map((c, i) => async () => {
      if (epoch !== genEpochRef.current) return;
      await runCharImage(turnId, i, style, c, epoch);
    });
    const sceneJobs = sp.scenes.map((sc, i) => async () => {
      if (epoch !== genEpochRef.current) return;
      await runSceneImage(turnId, i, style, sc, anchor, epoch);
    });
    await mapLimit([...charJobs, ...sceneJobs], 3, (job) => job());
    if (epoch === genEpochRef.current) patchMovie(turnId, { phase: "ready" });
  }

  // Per-image retry (mirrors a single generateImages job) so one failed/rate-limited
  // character or scene image can be re-run without regenerating the whole screenplay.
  const retryChar = useCallback(async (turnId: string, i: number) => {
    if (anon) { notifyUnauthorized(); return; }
    const turn = messagesRef.current.find((m) => m.id === turnId);
    if (!turn || turn.kind !== "movie") return;
    const c = turn.screenplay.characters[i];
    if (!c || c.imageStatus === "loading") return;
    await runCharImage(turnId, i, turn.screenplay.style || "", c, genEpochRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anon, imageModel, ar, s]);
  const retrySceneImage = useCallback(async (turnId: string, i: number) => {
    if (anon) { notifyUnauthorized(); return; }
    const turn = messagesRef.current.find((m) => m.id === turnId);
    if (!turn || turn.kind !== "movie") return;
    const sc = turn.screenplay.scenes[i];
    if (!sc || sc.imageStatus === "loading") return;
    await runSceneImage(turnId, i, turn.screenplay.style || "", sc, castAnchor(turn.screenplay), genEpochRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anon, imageModel, ar, s]);

  // ── Stage: scene clips → film (image-to-video) ─────────────────────────────
  const renderFilm = useCallback(async (turnId: string) => {
    if (anon) { notifyUnauthorized(); return; }
    const turn = messagesRef.current.find((m) => m.id === turnId);
    if (!turn || turn.kind !== "movie") return;
    // Re-entrancy guard: ignore a double-click / repeat while this turn is already
    // rendering (else every clip would be submitted + charged twice). The ref Set
    // is synchronous (React state lags a double-click); phase is the secondary check.
    if (turn.phase === "filming" || renderingRef.current.has(turnId)) return;
    renderingRef.current.add(turnId);
    try {
    const epoch = genEpochRef.current;
    patchMovie(turnId, { phase: "filming", error: undefined });
    // Guard the caps lookup so a stale/unknown videoModel id can't drop the
    // resolution param (videoParamsFor(undefined) returns {}).
    const caps = (VIDEO_MODELS.find((m) => m.id === videoModel) || VIDEO_MODELS[0]).caps;
    const params = videoParamsFor(caps, "16:9", "720p");
    const scenes = turn.screenplay.scenes;
    // Count scenes that still need a clip so the progress + skip behaviour reflect a
    // resume (already-rendered clips are not re-billed).
    const total = scenes.length;
    let done = scenes.filter((sc) => sc.clipStatus === "done" && sc.clipUrl).length;
    patchMovie(turnId, { statusLine: ar ? `تصوير الفيلم… (${done}/${total})` : `Filming your film… (${done}/${total})` });
    // Render scenes with bounded concurrency (3) so a 6-scene film finishes in
    // ~2 waves instead of 6 sequential renders.
    await mapLimit(scenes, 3, async (sc, i) => {
      if (epoch !== genEpochRef.current) return;
      // Resume: never re-submit (and re-bill) a scene that already has a finished clip.
      if (sc.clipStatus === "done" && sc.clipUrl) return;
      patchScene(turnId, i, { clipStatus: "loading", clipError: undefined });
      try {
        const { taskId } = await submitWithRetry(() => media.videoSubmit(videoModel, joinPrompt(turn.screenplay.style, sc.videoPrompt), {
          aspect: "16:9",
          duration: clamp(Math.round(sc.durationSec) || 6, 4, 15),
          feature: "cinema",
          imageAssetId: assetIdFromUrl(sc.imageUrl),
          ...params,
        }));
        const url = await pollClip(taskId, epoch);
        if (url === "TIMEOUT") patchScene(turnId, i, { clipStatus: "error", clipError: ar ? "انتهت مهلة التصوير (~13 دقيقة) — جرّب تاني" : "Render timed out (~13 min) — retry?" });
        else if (url) patchScene(turnId, i, { clipUrl: url, clipStatus: "done" });
        else patchScene(turnId, i, { clipStatus: "error", clipError: ar ? "فشل التصوير" : "Render failed" });
      } catch (e: any) {
        // Distinguish out-of-credits (terminal — retry won't help) and auth from a
        // transient render glitch, and surface the real message like retryScene does.
        if (e?.status === 401) notifyUnauthorized();
        patchScene(turnId, i, { clipStatus: "error", clipError: e?.status === 402 ? s.quotaReached : (e?.message || (ar ? "المشهد ده ماظبطش — جرّب تاني" : "This shot didn't land — retry")) });
      } finally {
        done++;
        if (epoch === genEpochRef.current) patchMovie(turnId, { statusLine: ar ? `تصوير الفيلم… (${done}/${total})` : `Filming your film… (${done}/${total})` });
      }
    });
    if (epoch === genEpochRef.current) patchMovie(turnId, { phase: "done", statusLine: undefined });
    } finally {
      renderingRef.current.delete(turnId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anon, videoModel, ar, s]);

  // Returns the clip url on success, null for an epoch-change / FAILED status /
  // repeated poll errors, or the "TIMEOUT" sentinel when the ~13-min poll budget
  // is exhausted (so the UI can distinguish a timeout from an outright failure).
  async function pollClip(taskId: string, epoch: number): Promise<string | null | "TIMEOUT"> {
    let softFails = 0;
    for (let i = 0; i < 200; i++) {
      if (epoch !== genEpochRef.current) return null;
      await sleep(4000);
      if (epoch !== genEpochRef.current) return null;
      try {
        const { status, url } = await media.videoPoll(taskId);
        if (status === "SUCCEEDED" && url) return url;
        if (status === "FAILED") return null;
        softFails = 0;
      } catch { if (++softFails > 6) return null; }
    }
    return "TIMEOUT" as const;
  }

  // Stop only the in-flight TEXT stream (the composer's Stop button shows solely
  // while a reply is streaming). A running film render is independent and keeps
  // going; "New chat" is what cancels a render (it bumps the run epoch + aborts).
  function stop() {
    abortRef.current?.abort();
    setSending(false);
  }

  // ── Render ────────────────────────────────────────────────────────────────
  const composer = (
    <Composer
      ar={ar} draft={draft} setDraft={setDraft} onSend={send} onStop={stop}
      sending={sending} anon={anon} authLoading={authLoading} anyLocked={anyLocked} textLocked={textLocked}
      textModel={textModel} setTextModel={setTextModel}
      imageModel={imageModel} setImageModel={setImageModel}
      videoModel={videoModel} setVideoModel={setVideoModel}
      refImage={refImage} refUploading={refUploading} onPickRefImage={pickRefImage} onRemoveRefImage={() => setRefImage(null)}
      lockOpts={lockOpts} locale={locale}
    />
  );

  return (
    <div className="cin-shell" data-color={meta.color} data-side-open={sideOpen} data-collapsed={collapsed || undefined}>
      <div className="cin-aurora" aria-hidden="true"><span /><span /><span /></div>
      <div className="cin-grain" aria-hidden="true" />

      {/* Mobile: open the drawer. */}
      <button type="button" ref={menuBtnRef} className="cin-menu-btn" aria-label={ar ? "القائمة" : "Menu"} onClick={() => setSideOpen((v) => !v)}>{I.sidebar}</button>

      <aside className="cin-side" ref={sideRef} aria-label={ar ? "الشريط الجانبي" : "Sidebar"}>
        {/* Top bar: Home on the leading edge + the collapse toggle pinned to the
            trailing edge of the sidebar. */}
        <div className="cin-side-top">
          <Link href="/" className="cin-side-home" title={ar ? "الرئيسية" : "Home"}>{ar ? I.arrowR : I.arrowL}<span>{ar ? "الرئيسية" : "Home"}</span></Link>
          <button type="button" className="cin-side-toggle" onClick={() => setCollapsed((v) => !v)} aria-label={collapsed ? (ar ? "توسيع الشريط" : "Expand sidebar") : (ar ? "طي الشريط" : "Collapse sidebar")} title={collapsed ? (ar ? "توسيع" : "Expand") : (ar ? "طي" : "Collapse")}>{I.sidebar}</button>
          <button type="button" className="cin-side-x" onClick={() => setSideOpen(false)} aria-label={ar ? "إغلاق" : "Close"}>{I.x}</button>
        </div>
        <div className="cin-side-brand">
          <span className="cin-side-logo"><img src="/aiworkspace-icon.png" alt="" aria-hidden="true" /></span>
          <span className="cin-side-wm">Cinema<span className="cin-side-wm-2"> Studio</span></span>
        </div>

        <button type="button" className="cin-side-new" onClick={newChat} title={ar ? "محادثة جديدة" : "New chat"}>{I.plus}<span className="cin-side-row-lbl">{ar ? "محادثة جديدة" : "New chat"}</span></button>

        <nav className="cin-side-nav" aria-label={ar ? "التنقل الرئيسي" : "Main navigation"}>
          <button type="button" className="cin-side-row" data-active={view === "media" || undefined} onClick={() => go("media")} title={ar ? "الوسائط" : "Media"}>
            <span className="cin-side-row-ico">{MEDIA_GLYPH}</span><span className="cin-side-row-lbl">{ar ? "الوسائط" : "Media"}</span>
          </button>
        </nav>

        {/* Inline, expandable History (matches the rest of the app's sidebars).
            Hidden in the collapsed rail. */}
        <div className="cin-side-hist" data-open={historyOpen || undefined}>
          <button type="button" className="cin-side-hist-h" onClick={toggleHistory} aria-expanded={historyOpen}>
            <span className="cin-side-hist-lbl">{ar ? "السجل" : "History"}</span>
            <span className="cin-side-hist-chev">{I.chevR}</span>
          </button>
          {historyOpen && (
            <div className="cin-side-hist-list" onScroll={() => menuId && setMenuId("")}>
              {chatsLoading ? (
                <div className="cin-side-hist-skel skel-stack" aria-busy="true">
                  {Array.from({ length: 4 }, (_, i) => <span key={i} className="skel skel-line" style={{ width: `${80 - i * 8}%` }} />)}
                </div>
              )
                : (chats || []).length === 0 ? <div className="cin-side-hist-empty">{ar ? "لا محادثات بعد" : "No chats yet"}</div>
                : (chats || []).map((c) => (
                  <div key={c.id} className="cin-side-hist-item" data-active={c.id === chatId || undefined} data-menu={menuId === c.id || undefined}>
                    {renameId === c.id ? (
                      <form
                        className="cin-side-hist-rename"
                        onSubmit={(e) => { e.preventDefault(); renameChat(c.id, renameVal); }}
                      >
                        <span className="cin-side-hist-ico" aria-hidden="true">{CHAT_GLYPH}</span>
                        <input
                          autoFocus dir="auto" value={renameVal}
                          onChange={(e) => setRenameVal(e.target.value)}
                          onBlur={() => renameChat(c.id, renameVal)}
                          onKeyDown={(e) => { if (e.key === "Escape") { setRenameId(""); } }}
                          aria-label={ar ? "اسم المحادثة" : "Chat name"}
                        />
                      </form>
                    ) : (
                      <>
                        <button type="button" className="cin-side-hist-open" onClick={() => openChat(c.id)} title={c.title || (ar ? "محادثة" : "Chat")}>
                          <span className="cin-side-hist-ico" aria-hidden="true">{CHAT_GLYPH}</span>
                          <span className="cin-side-hist-ttl" dir="auto">{c.title || (ar ? "محادثة" : "Chat")}</span>
                          <span className="cin-side-hist-date">{relTime(c.updatedAt, ar)}</span>
                        </button>
                        <div className="cin-side-hist-menu-wrap" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            className="cin-side-hist-kebab"
                            aria-haspopup="menu" aria-expanded={menuId === c.id}
                            onClick={(e) => {
                              kebabTriggerRef.current = e.currentTarget as HTMLElement;
                              const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                              setMenuRect({ top: r.bottom + 4, right: Math.max(8, window.innerWidth - r.right) });
                              setMenuId((v) => (v === c.id ? "" : c.id));
                            }}
                            aria-label={ar ? "خيارات" : "Options"} title={ar ? "خيارات" : "Options"}
                          >{KEBAB_GLYPH}</button>
                          {menuId === c.id && menuRect && typeof document !== "undefined" && createPortal(
                            <div className="cin-side-hist-pop" role="menu" style={{ position: "fixed", top: menuRect.top, right: menuRect.right, left: "auto" }} onClick={(e) => e.stopPropagation()}>
                              <button type="button" role="menuitem" ref={menuFirstItemRef} onClick={() => startRename(c.id, c.title || "")}>{RENAME_GLYPH}<span>{ar ? "إعادة تسمية" : "Rename"}</span></button>
                              <button type="button" role="menuitem" className="cin-pop-danger" onClick={() => deleteChat(c.id)}>{TRASH_GLYPH}<span>{ar ? "حذف" : "Delete"}</span></button>
                            </div>,
                            document.body,
                          )}
                        </div>
                      </>
                    )}
                  </div>
                ))}
            </div>
          )}
        </div>

        <div className="cin-side-foot"><SidebarAccount compact={collapsed} /></div>
      </aside>
      <div className="cin-side-backdrop" onClick={() => setSideOpen(false)} aria-hidden="true" />

      <main className="cin-main" ref={mainRef} data-chat={view === "studio" && chatting ? "true" : undefined}>
        {view === "media" ? (
          <div className="cin-stage-wrap"><GalleryView ar={ar} loading={galleryLoading} items={gallery || []} onRefresh={loadGallery} onCreate={() => go("studio")} onDelete={deleteAsset} /></div>
        ) : !chatting ? (
          // Empty state — hero + centered composer
          <div className="cin-chat cin-chat-empty">
            <header className="cin-hero">
              <span className="cin-hero-mark">{FILM_GLYPH}</span>
              <span className="cin-kicker">{ar ? "مخرج أفلام بالذكاء الاصطناعي" : "AI FILM DIRECTOR"}</span>
              <h1>{ar ? "من فكرة… إلى فيلم متكامل." : "From an idea to a finished film."}</h1>
            </header>
            {composer}
          </div>
        ) : (
          // Chatting — transcript + docked composer
          <div className="cin-chat">
            <div className="cin-transcript" ref={transcriptRef} onScroll={onTranscriptScroll}>
              {messages.map((m) => <ChatTurnView key={m.id} turn={m} ar={ar} videoLocked={videoLocked} onRender={renderFilm} onRetryScene={retryScene} onRetrySceneImage={retrySceneImage} onRetryChar={retryChar} onDeleteScene={deleteScene} sceneCost={COST_VIDEO} />)}
            </div>
            {!stick && (
              <button type="button" className="cin-jump" onClick={jumpToLatest} aria-label={ar ? "الانتقال للأحدث" : "Jump to latest"}>
                {CHEV_DOWN}<span>{ar ? "الأحدث" : "Latest"}</span>
              </button>
            )}
            <div className="cin-dock">
              {saveFailed && <p className="cin-note-warn">{ar ? "تعذّر حفظ المحادثة — قد تُفقد عند التحديث." : "Couldn't save this chat — it may be lost on refresh."}</p>}
              {composer}
            </div>
            <div className="cin-sr" aria-live="polite" aria-atomic="false">{srMsg}</div>
          </div>
        )}
      </main>

      {/* Styled delete confirms (replacing native window.confirm). */}
      <Modal open={!!confirmingDelete} onClose={() => setConfirmingDelete("")} title={ar ? "حذف المحادثة" : "Delete chat"} width={420}>
        <p className="cin-modal-copy" dir="auto">{ar ? "سيتم حذف المحادثة وكل أفلامها نهائيًا." : "This chat and all its films will be permanently deleted."}</p>
        <div className="cin-modal-foot">
          <button type="button" className="cin-modal-btn" onClick={() => setConfirmingDelete("")}>{ar ? "إلغاء" : "Cancel"}</button>
          <button type="button" className="cin-modal-btn is-danger" onClick={() => reallyDeleteChat(confirmingDelete)}>{ar ? "حذف" : "Delete"}</button>
        </div>
      </Modal>
      <Modal open={!!confirmingAsset} onClose={() => setConfirmingAsset("")} title={ar ? "حذف الملف" : "Delete asset"} width={420}>
        <p className="cin-modal-copy" dir="auto">{ar ? "سيتم حذف هذا الملف نهائيًا." : "This asset will be permanently deleted."}</p>
        <div className="cin-modal-foot">
          <button type="button" className="cin-modal-btn" onClick={() => setConfirmingAsset("")}>{ar ? "إلغاء" : "Cancel"}</button>
          <button type="button" className="cin-modal-btn is-danger" onClick={() => reallyDeleteAsset(confirmingAsset)}>{ar ? "حذف" : "Delete"}</button>
        </div>
      </Modal>
    </div>
  );
}

// ── One chat turn ─────────────────────────────────────────────────────────────
const ChatTurnView = React.memo(function ChatTurnView({ turn, ar, videoLocked, onRender, onRetryScene, onRetrySceneImage, onRetryChar, onDeleteScene, sceneCost }: {
  turn: Turn; ar: boolean; videoLocked: boolean; onRender: (id: string) => void; onRetryScene: (id: string, i: number) => void; onRetrySceneImage: (id: string, i: number) => void; onRetryChar: (id: string, i: number) => void; onDeleteScene: (id: string, i: number) => void; sceneCost: number;
}) {
  if (turn.role === "user") {
    return <div className="cin-msg cin-msg-user"><div className="cin-bubble" dir="auto">{turn.content}</div></div>;
  }
  if (turn.kind === "loading") {
    return (
      <div className="cin-msg cin-msg-asst">
        <span className="cin-avatar">{BRAND_MARK}</span>
        <div className="cin-asst-body cin-thinking">
          <span className="cin-dots"><span /><span /><span /></span>
          {turn.hint && <span className="cin-thinking-hint">{turn.hint}</span>}
        </div>
      </div>
    );
  }
  if (turn.kind === "text") {
    return (
      <div className="cin-msg cin-msg-asst">
        <div className="cin-asst-body" aria-busy={turn.streaming || undefined}>
          {turn.streaming
            ? <div className="cin-asst-text" dir="auto">{turn.content}<span className="cin-caret" aria-hidden="true" /></div>
            : <div className="cin-asst-text cin-md" dir="auto"><ReactMarkdown remarkPlugins={[remarkGfm]}>{turn.content}</ReactMarkdown></div>}
        </div>
      </div>
    );
  }
  // movie
  return (
    <div className="cin-msg cin-msg-asst">
      <div className="cin-asst-body">
        <MovieCard turn={turn} ar={ar} videoLocked={videoLocked} onRender={onRender} onRetryScene={onRetryScene} onRetrySceneImage={onRetrySceneImage} onRetryChar={onRetryChar} onDeleteScene={onDeleteScene} sceneCost={sceneCost} />
      </div>
    </div>
  );
});

const MovieCard = React.memo(function MovieCard({ turn, ar, videoLocked, onRender, onRetryScene, onRetrySceneImage, onRetryChar, onDeleteScene, sceneCost }: {
  turn: Extract<Turn, { kind: "movie" }>; ar: boolean; videoLocked: boolean; onRender: (id: string) => void; onRetryScene: (id: string, i: number) => void; onRetrySceneImage: (id: string, i: number) => void; onRetryChar: (id: string, i: number) => void; onDeleteScene: (id: string, i: number) => void; sceneCost: number;
}) {
  const sp = turn.screenplay;
  const imagesPending = sp.characters.some((c) => c.imageStatus === "loading") || sp.scenes.some((sc) => sc.imageStatus === "loading");
  const doneClips = sp.scenes.filter((sc) => sc.clipStatus === "done" && sc.clipUrl);
  // Scenes with no usable seed still: their clip silently degrades from image-to-video
  // to plain text-to-video (the studio's whole premise is animating the still), so we
  // warn before render rather than letting it degrade invisibly.
  const noSeedCount = sp.scenes.filter((sc) => !sc.imageUrl).length;
  // Two-step confirm before committing credits to a render. The auto-reset timer
  // is tracked so it can be cleared (avoids duplicate timers + post-unmount setState).
  const [confirm, setConfirm] = useState(false);
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (confirmTimer.current) clearTimeout(confirmTimer.current); }, []);
  const editable = turn.phase === "ready" || turn.phase === "images";
  // Single-file export (server-side ffmpeg concat).
  const [merge, setMerge] = useState<{ busy: boolean; url?: string; err?: string }>({ busy: false });
  // Invalidate the cached merged film whenever the set of finished clips changes
  // (e.g. a scene was re-rendered after the merge), so the user can't download a
  // stale film missing the new clip.
  const doneClipsKey = doneClips.map((sc) => sc.clipUrl).join("|");
  useEffect(() => { setMerge({ busy: false }); }, [doneClipsKey]);
  async function mergeFilm() {
    if (merge.busy) return;
    const ids = doneClips.map((sc) => assetIdFromUrl(sc.clipUrl)).filter(Boolean);
    if (ids.length < 2) return;
    setMerge({ busy: true });
    try { setMerge({ busy: false, url: (await media.concat(ids)).url }); }
    catch (e: any) { setMerge({ busy: false, err: e?.message || (ar ? "فشل الدمج" : "Merge failed") }); }
  }
  const poster = sp.scenes.find((s) => s.imageUrl)?.imageUrl;
  const posterStyle = poster ? { backgroundImage: `linear-gradient(180deg, rgba(8,7,13,0.45), rgba(8,7,13,0.94)), url("${poster}")` } : undefined;
  return (
    <div className="cin-movie-card">
      <div className="cin-poster" style={posterStyle} data-has-img={poster ? true : undefined}>
        <span className="cin-poster-mark">{FILM_GLYPH}</span>
        {sp.style && <span className="cin-poster-kicker" dir="auto">{sp.style.split(/[,.;\n]/)[0].slice(0, 46)}</span>}
        <h2 className="cin-poster-title" dir="auto">{sp.title}</h2>
        {sp.logline && <p className="cin-poster-logline" dir="auto">{sp.logline}</p>}
      </div>

      <div className="cin-stages" role="group" aria-label={ar ? "مراحل الإنتاج" : "Production pipeline"}>
        <Stage n={1} label={ar ? "السيناريو" : "Screenplay"} state="done" />
        <Stage n={2} label={ar ? "الصور" : "Images"} state={imagesPending ? "active" : "done"} />
        <Stage n={3} label={ar ? "المشاهد" : "Clips"} state={turn.phase === "filming" ? "active" : doneClips.length ? "done" : "idle"} />
        <Stage n={4} label={ar ? "الفيلم" : "Film"} state={turn.phase === "done" && doneClips.length ? "done" : "idle"} />
        {turn.statusLine && <span className="cin-status" role="status" aria-live="polite"><span className="cin-spin" aria-hidden="true" />{turn.statusLine}</span>}
      </div>

      {sp.characters.length > 0 && (
        <section className="cin-block">
          <div className="cin-block-head"><h3>{ar ? "الشخصيات" : "Characters"}</h3></div>
          <div className="cin-chars">
            {sp.characters.map((c, i) => (
              <figure className="cin-char" key={c.id} style={{ ["--i" as string]: i } as React.CSSProperties}>
                <div className={"cin-char-img" + (!c.imageUrl && c.imageStatus === "loading" ? " is-loading" : "")}>
                  {c.imageUrl ? <img src={c.imageUrl} alt={c.name} loading="lazy" decoding="async" />
                    : c.imageStatus === "loading" ? <span className="cin-spin" />
                    : c.imageStatus === "error" ? (
                      <span className="cin-x">
                        <span>{c.imageError || (ar ? "تعذّر" : "Failed")}</span>
                        <button type="button" className="cin-scene-retry" onClick={() => onRetryChar(turn.id, i)}>{ar ? "إعادة" : "Retry"}</button>
                      </span>
                    ) : null}
                </div>
                <figcaption className="cin-char-name" dir="auto">{c.name}</figcaption>
                <div className="cin-char-desc" dir="auto">{c.description}</div>
                {c.imageUrl && <a className="cin-mini" href={c.imageUrl} download={`${safeFileBase(c.name, "character")}.png`}>{I.download}{ar ? "تحميل" : "Download"}</a>}
              </figure>
            ))}
          </div>
        </section>
      )}

      <section className="cin-block">
        <div className="cin-block-head"><h3>{ar ? "المشاهد" : "Scenes"}</h3><span className="cin-sub">{ar ? `${sp.scenes.length} مشهد` : `${sp.scenes.length} scenes`}</span></div>
        <div className="cin-scenes-grid">
          {sp.scenes.map((sc, i) => (
            <article className="cin-scene" key={sc.id} style={{ ["--i" as string]: i } as React.CSSProperties}>
              <div className={"cin-scene-media" + (!sc.clipUrl && !sc.imageUrl && (sc.imageStatus === "loading" || sc.clipStatus === "loading") ? " is-loading" : "")}>
                {sc.clipUrl ? <video src={sc.clipUrl} controls playsInline preload="metadata" aria-label={ar ? `مشهد ${i + 1}: ${sc.title}` : `Scene ${i + 1}: ${sc.title}`} />
                  : sc.imageUrl ? <img src={sc.imageUrl} alt={ar ? `مشهد ${i + 1}: ${sc.title}` : `Scene ${i + 1}: ${sc.title}`} loading="lazy" decoding="async" /> : null}
                <span className="cin-scene-badge">{ar ? `مشهد ${i + 1}` : `Scene ${i + 1}`}</span>
                <span className="cin-scene-dur">{sc.durationSec}s</span>
                {editable && sp.scenes.length > 1 && (
                  <button type="button" className="cin-scene-del" onClick={() => onDeleteScene(turn.id, i)} aria-label={ar ? `حذف المشهد ${i + 1}` : `Delete scene ${i + 1}`} title={ar ? `حذف المشهد ${i + 1}` : `Delete scene ${i + 1}`}>×</button>
                )}
                {sc.clipStatus === "loading" && <div className="cin-scene-state"><span className="cin-spin" />{ar ? "جاري التصوير…" : "Rendering…"}</div>}
                {sc.clipStatus === "error" && (
                  <div className="cin-scene-state is-err">
                    <span>{sc.clipError || (ar ? "فشل" : "Failed")}</span>
                    <button type="button" className="cin-scene-retry" disabled={videoLocked} onClick={() => onRetryScene(turn.id, i)}>{ar ? "إعادة المحاولة" : "Retry"}</button>
                  </div>
                )}
                {!sc.imageUrl && sc.imageStatus === "loading" && sc.clipStatus === "idle" && <div className="cin-scene-state"><span className="cin-spin" />{ar ? "رسم المشهد…" : "Painting…"}</div>}
                {!sc.imageUrl && sc.imageStatus === "error" && sc.clipStatus === "idle" && (
                  <div className="cin-scene-state is-err">
                    <span>{sc.imageError || (ar ? "تعذّر رسم المشهد" : "Scene image failed")}</span>
                    <button type="button" className="cin-scene-retry" onClick={() => onRetrySceneImage(turn.id, i)}>{ar ? "إعادة" : "Retry"}</button>
                  </div>
                )}
              </div>
              <div className="cin-scene-body">
                <div className="cin-scene-title" dir="auto">{sc.title}</div>
                <div className="cin-scene-sum" dir="auto">{sc.summary}</div>
                <details className="cin-prompt"><summary>{ar ? "برومبت الفيديو" : "Video prompt"}</summary>{sc.videoPrompt}</details>
              </div>
              {sc.clipUrl && <div className="cin-scene-foot"><a className="cin-mini" href={sc.clipUrl} download={`${safeFileBase(sp.title, "film")}-scene-${i + 1}.mp4`}>{I.download}{ar ? "تحميل" : "Download"}</a></div>}
            </article>
          ))}
        </div>

        {turn.phase === "ready" && (
          <div className="cin-film-cta">
            <button
              type="button"
              className="cin-gen cin-gen-lg"
              data-confirm={confirm || undefined}
              disabled={imagesPending || videoLocked}
              onClick={() => { if (confirm) { setConfirm(false); onRender(turn.id); } else { setConfirm(true); if (confirmTimer.current) clearTimeout(confirmTimer.current); confirmTimer.current = setTimeout(() => setConfirm(false), 5000); } }}
            >
              <span className="cin-gen-glow" aria-hidden="true" />{FILM_GLYPH}
              {confirm
                ? (ar ? `تأكيد · ~${sp.scenes.length * sceneCost} رصيد` : `Confirm · ~${sp.scenes.length * sceneCost} credits`)
                : (ar ? `صوّر الفيلم (${sp.scenes.length} مشاهد · ~${sp.scenes.length * sceneCost} رصيد)` : `Render the film (${sp.scenes.length} clips · ~${sp.scenes.length * sceneCost} credits)`)}
            </button>
            <p className="cin-hint">{ar
              ? `كل مشهد يتحرّك من صورته (صورة→فيديو). التصوير ياخد ${sp.scenes.length <= 1 ? "١–٢" : sp.scenes.length <= 3 ? "٢–٤" : "٤–٨"} دقايق تقريبًا — تقدر تكمّل دردشة في الوقت ده. احذف أي مشهد قبل التصوير لتوفير الرصيد.`
              : `Each scene animates from its image (image-to-video). Rendering takes about ${sp.scenes.length <= 1 ? "1–2" : sp.scenes.length <= 3 ? "2–4" : "4–8"} min — you can keep chatting meanwhile. Delete a scene before rendering to save credits.`}</p>
            {noSeedCount > 0 && <p className="cin-note-warn">{ar
              ? `${noSeedCount} مشهد من غير صورة — هيتصوّر من النص (مش من صورة). جدّد الصورة الأول لو عايز تماسك أحسن.`
              : `${noSeedCount} scene${noSeedCount > 1 ? "s" : ""} have no still — they'll render from text (not image-to-video). Regenerate the image first for better consistency.`}</p>}
          </div>
        )}
      </section>

      {turn.phase === "done" && doneClips.length > 0 && (
        <section className="cin-block cin-premiere">
          <div className="cin-block-head"><h3>{ar ? "مشاهدك جاهزة" : "Your scenes are ready"}</h3><span className="cin-sub">{ar ? `${doneClips.length} مقطع منفصل` : `${doneClips.length} separate clips`}</span></div>
          <MoviePlayer clips={doneClips.map((sc) => sc.clipUrl as string)} ar={ar} />
          <div className="cin-merge">
            <p dir="auto" style={{ flexBasis: "100%", margin: "0 0 4px", fontSize: 14, color: "var(--ink-2)", lineHeight: 1.5 }}>{ar ? "المقاطع لسه منفصلة ومفيش دمج تلقائي. تحب تدمجها في فيلم MP4 واحد دلوقتي؟" : "The clips are still separate (nothing is merged automatically). Want to merge them into one MP4 film now?"}</p>
            {doneClips.length >= 2 && (merge.url ? (
              <a className="cin-gen cin-gen-sm" href={merge.url} download={`${safeFileBase(sp.title, "film")}.mp4`}>{I.download}{ar ? "تحميل الفيلم (MP4)" : "Download film (MP4)"}</a>
            ) : (
              <button type="button" className="cin-gen cin-gen-sm" disabled={merge.busy} onClick={mergeFilm}>
                {merge.busy ? <span className="cin-spin" /> : I.download}
                <span>{merge.busy ? (ar ? "بيتم الدمج…" : "Merging…") : (ar ? "ادمج في ملف MP4 واحد" : "Merge into one MP4")}</span>
              </button>
            ))}
            {merge.err && <span className="cin-hint">{merge.err}</span>}
          </div>
        </section>
      )}

      {/* Every clip failed → don't dead-end: explain + offer a retry. */}
      {turn.phase === "done" && doneClips.length === 0 && (
        <div className="cin-film-cta">
          <p className="cin-note-warn">{ar ? "تعذّر إنتاج مشاهد الفيلم. ممكن تجرّب تاني." : "The film's clips couldn't be produced. You can try again."}</p>
          <button type="button" className="cin-gen cin-gen-lg" disabled={videoLocked} onClick={() => onRender(turn.id)}>
            <span className="cin-gen-glow" aria-hidden="true" />{FILM_GLYPH}{ar ? "إعادة المحاولة" : "Try again"}
          </button>
        </div>
      )}
    </div>
  );
});

// ── Composer (the dock / hero box) ────────────────────────────────────────────
function Composer(p: {
  ar: boolean; draft: string; setDraft: (v: string) => void; onSend: () => void; onStop: () => void;
  sending: boolean; anon: boolean; authLoading: boolean; anyLocked: boolean; textLocked: boolean;
  textModel: string; setTextModel: (v: string) => void;
  imageModel: string; setImageModel: (v: string) => void;
  videoModel: string; setVideoModel: (v: string) => void;
  refImage: { id: string; url: string } | null; refUploading: boolean; onPickRefImage: (f: File) => void; onRemoveRefImage: () => void;
  lockOpts: { anon?: boolean; plan?: string; locale?: string; loading?: boolean }; locale: string;
}) {
  const { ar } = p;
  const taRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 260) + "px";
  }, [p.draft]);
  function onKey(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); p.onSend(); }
  }
  return (
    <div className="cin-console" data-busy={p.sending || undefined}>
      <div className="cin-console-ring" aria-hidden="true" />
      <textarea
        ref={taRef}
        className="cin-console-idea" dir="auto" rows={1}
        placeholder={ar ? "اسأل أي شيء، أو اطلب فيلمًا…" : "Ask anything, or request a film…"}
        value={p.draft}
        onChange={(e) => p.setDraft(e.target.value)}
        onKeyDown={onKey}
      />
      <div className="cin-console-bar">
        <div className="cin-console-models">
          <ModelChip kind="text" label={ar ? "النص" : "Text"} models={CINEMA_TEXT_MODELS} value={p.textModel} onChange={p.setTextModel} {...p.lockOpts} locale={p.locale} />
          <ModelChip kind="image" label={ar ? "الصورة" : "Image"} models={IMAGE_MODELS} value={p.imageModel} onChange={p.setImageModel} {...p.lockOpts} locale={p.locale} />
          <ModelChip kind="video" label={ar ? "الفيديو" : "Video"} models={VIDEO_MODELS} value={p.videoModel} onChange={p.setVideoModel} {...p.lockOpts} locale={p.locale} />
        </div>
        <div className="cin-console-actions">
          <input ref={fileRef} type="file" accept="image/*" hidden
            onChange={(e) => { const f = e.target.files?.[0]; if (f) p.onPickRefImage(f); e.currentTarget.value = ""; }} />
          {p.refImage ? (
            <div className="cin-refimg" title={ar ? "صورة مرجعية للفيلم" : "Reference image for the film"}>
              <img src={p.refImage.url} alt={ar ? "مرجع" : "reference"} />
              <button type="button" className="cin-refimg-x" onClick={p.onRemoveRefImage} aria-label={ar ? "إزالة الصورة" : "Remove image"}>×</button>
            </div>
          ) : (
            <button type="button" className="cin-addimg" onClick={() => fileRef.current?.click()} disabled={p.refUploading || p.anon}
              title={ar ? "إضافة صورة مرجعية توجّه الفيلم" : "Add a reference image to guide the film"} aria-label={ar ? "إضافة صورة" : "Add image"}>
              {p.refUploading ? <span className="cin-spin" aria-hidden="true" /> : (
                <><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="8.5" cy="8.5" r="1.6" /><path d="M21 15l-5-5L5 21" /></svg><span className="cin-addimg-lbl">{ar ? "صورة" : "Image"}</span></>
              )}
            </button>
          )}
          {p.sending ? (
            <button type="button" className="cin-send cin-send-stop" onClick={p.onStop} aria-label={ar ? "إيقاف" : "Stop"}><span className="cin-stop-sq" /></button>
          ) : (
            <button type="button" className="cin-send" onClick={p.onSend} disabled={!p.draft.trim() || p.anon || p.textLocked || p.authLoading} aria-label={ar ? "إرسال" : "Send"}>{SEND_GLYPH}</button>
          )}
        </div>
      </div>
      {p.anon && <p className="cin-note-warn">{ar ? "سجّل الدخول لاستخدام استوديو السينما." : "Sign in to use Cinema Studio."}</p>}
      {!p.anon && p.anyLocked && <p className="cin-note-warn">{ar ? "أحد النماذج غير متاح في باقتك. رقِّ الباقة أو اختر نموذجًا آخر." : "A selected model isn't in your plan. Upgrade or pick another."}</p>}
    </div>
  );
}

// ── Media library ─────────────────────────────────────────────────────────────
function GalleryView({ ar, loading, items, onRefresh, onCreate, onDelete }: {
  ar: boolean; loading: boolean; items: MediaAsset[]; onRefresh: () => void; onCreate: () => void; onDelete: (id: string) => void;
}) {
  const [tab, setTab] = useState<"all" | "image" | "video">("all");
  // Index of the asset open in the shared Lightbox (null = closed). Keyed to the
  // filtered `list` so nav stays within the current tab.
  const [lb, setLb] = useState<number | null>(null);
  const counts = { all: items.length, image: items.filter((a) => a.kind === "image").length, video: items.filter((a) => a.kind === "video").length };
  const list = tab === "all" ? items : items.filter((a) => a.kind === tab);
  const tabs: Array<{ id: "all" | "image" | "video"; label: string }> = [
    { id: "all", label: ar ? "الكل" : "All" },
    { id: "image", label: ar ? "صور" : "Images" },
    { id: "video", label: ar ? "فيديو" : "Videos" },
  ];
  return (
    <>
      <header className="cin-hero cin-hero-sm">
        <span className="cin-kicker">{ar ? "مكتبة الوسائط" : "MEDIA LIBRARY"}</span>
        <h2>{ar ? "الوسائط" : "Media"}</h2>
        <p>{ar ? "كل الصور والمقاطع اللي ولّدتها في الاستوديو." : "Every image and clip you've generated in the studio."}</p>
      </header>

      {loading ? (
        <div className="cin-media-grid" aria-busy="true">
          {Array.from({ length: 8 }, (_, i) => <div key={i} className="skel" style={{ aspectRatio: "16 / 9", borderRadius: 16 }} />)}
        </div>
      ) : items.length === 0 ? (
        <div className="cin-empty">
          <p>{ar ? "لسه مفيش وسائط." : "No media yet."}</p>
          <button type="button" className="cin-gen" onClick={onCreate}>{FILM_GLYPH}<span>{ar ? "اصنع فيلمك الأول" : "Make your first film"}</span></button>
        </div>
      ) : (
        <>
          <div className="cin-media-bar">
            <div className="cin-media-tabs" role="tablist">
              {tabs.map((t) => (
                <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className="cin-media-tab" data-active={tab === t.id || undefined} onClick={() => setTab(t.id)}>
                  {t.label}<span className="cin-media-tab-n">{counts[t.id]}</span>
                </button>
              ))}
            </div>
            <button type="button" className="cin-mini" onClick={onRefresh}>{ar ? "تحديث" : "Refresh"}</button>
          </div>

          {list.length === 0 ? (
            <div className="cin-empty">
              <p>{ar ? "لا شيء في هذا التصنيف." : "Nothing in this filter."}</p>
              {tab !== "all" && <button type="button" className="cin-mini" onClick={() => setTab("all")}>{ar ? "عرض الكل" : "Show all"}</button>}
            </div>
          ) : (
            <div className="cin-media-grid">
              {list.map((a, i) => (
                <figure className="cin-media-cell" key={a.id} data-kind={a.kind}>
                  <button type="button" className="cin-media-thumb" onClick={() => setLb(i)} aria-label={ar ? "معاينة" : "Preview"}>
                    {a.kind === "video" ? (
                      <>
                        <video
                          src={a.url} playsInline preload="metadata" muted loop
                          onMouseEnter={(e) => { e.currentTarget.play().catch(() => {}); }}
                          onMouseLeave={(e) => { e.currentTarget.pause(); e.currentTarget.currentTime = 0; }}
                        />
                        <span className="cin-media-play" aria-hidden="true">
                          <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
                        </span>
                      </>
                    ) : (
                      <img src={a.url} alt={a.prompt || a.model} loading="lazy" decoding="async" />
                    )}
                  </button>
                  <figcaption className="cin-media-meta">
                    <span className="cin-media-model" title={a.prompt || a.model}>{a.model === "cinema-film" ? (ar ? "الفيلم الكامل" : "Full film") : a.model}</span>
                    <a className="cin-media-dl" href={a.url} download={`aiworkspace-${a.kind}-${a.id.slice(0, 8)}.${a.kind === "video" ? "mp4" : "png"}`} aria-label={ar ? "تحميل" : "Download"} title={ar ? "تحميل" : "Download"}>{I.download}</a>
                    <button type="button" className="cin-media-dl" onClick={() => onDelete(a.id)} aria-label={ar ? "حذف" : "Delete"} title={ar ? "حذف" : "Delete"}>{TRASH_GLYPH}</button>
                  </figcaption>
                </figure>
              ))}
            </div>
          )}
        </>
      )}

      {/* Shared library Lightbox — the single asset viewer (info panel, copy-prompt,
          swipe). Guard the index against a tab switch that shrank `list`. */}
      {lb !== null && list[lb] && (
        <Lightbox
          items={list}
          index={lb}
          ar={ar}
          onIndex={setLb}
          onClose={() => setLb(null)}
          onDelete={(asset) => { setLb(null); onDelete(asset.id); }}
        />
      )}
    </>
  );
}

// The in-card film player: plays a finished film's scene clips back-to-back,
// auto-advancing through them, with a scene strip to jump between them.
function MoviePlayer({ clips, ar }: { clips: string[]; ar: boolean }) {
  const [idx, setIdx] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const cur = clips[Math.min(idx, clips.length - 1)];
  function jump(i: number) { setIdx(i); requestAnimationFrame(() => { videoRef.current?.play().catch(() => {}); }); }
  function onEnded() { if (idx < clips.length - 1) jump(idx + 1); }
  return (
    <div className="cin-movie">
      <div className="cin-movie-stage">
        {/* muted: the t2v/i2v clips are silent anyway, and muted autoplay is the
            only autoplay browsers reliably allow — without it the film stalls on
            the first clip and on every auto-advance. */}
        <video ref={videoRef} key={cur} src={cur} controls autoPlay muted playsInline onEnded={onEnded} />
        <span className="cin-movie-now">{ar ? `مشهد ${idx + 1} / ${clips.length}` : `Scene ${idx + 1} / ${clips.length}`}</span>
      </div>
      {clips.length > 1 && (
        <div className="cin-movie-strip">
          {clips.map((_, i) => (
            <button key={i} type="button" className="cin-movie-chip" data-active={i === idx || undefined} onClick={() => jump(i)}>
              <span className="cin-movie-chip-n">{i + 1}</span>{ar ? "مشهد" : "Scene"}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Stage({ n, label, state }: { n: number; label: string; state: "idle" | "active" | "done" }) {
  return <span className="cin-stage" data-on={state}><span className="cin-stage-n">{state === "done" ? <span className="cin-stage-check" aria-hidden="true">{I.check}</span> : n}</span>{label}</span>;
}

function ModelChip({ kind, label, models, value, onChange, anon, plan, locale, loading }: {
  kind: "text" | "image" | "video"; label: string; models: ReadonlyArray<TextModel | MediaModel>;
  value: string; onChange: (id: string) => void; anon?: boolean; plan?: string; locale: string; loading?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const ar = locale === "ar";
  const current = models.find((m) => m.id === value) || models[0];
  React.useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) { if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false); }
    function onKey(e: KeyboardEvent) { if (e.key === "Escape") setOpen(false); }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); };
  }, [open]);
  return (
    <div className="cin-chip-wrap" ref={wrapRef} data-kind={kind}>
      <button type="button" className="cin-chip" data-open={open || undefined} onClick={() => setOpen((v) => !v)} title={label}
        aria-haspopup="true" aria-expanded={open} aria-label={ar ? `اختر نموذج ${label}` : `Select ${label} model`}>
        <span className="cin-chip-logo">{brandMark(current.brand)}</span>
        <span className="cin-chip-col"><span className="cin-chip-kind">{label}</span><span className="cin-chip-name">{current.short}</span></span>
        <span className="cin-chip-chev">{CHEV_DOWN}</span>
      </button>
      {open && (
        <div className="cin-chip-pop" role="group" aria-label={label}>
          <div className="cin-chip-pop-h">{label}</div>
          {models.map((m) => {
            const lock = modelLock(m.id, { anon, plan, locale, loading });
            const pills = m.pills[ar ? "ar" : "en"];
            return (
              <button key={m.id} type="button" aria-current={m.id === value || undefined} aria-disabled={lock.locked || undefined} className="cin-opt" data-active={m.id === value || undefined} data-locked={lock.locked || undefined}
                onClick={() => {
                  // A locked model can't be selected — nudge to upgrade/sign-in instead
                  // of silently flowing a plan-locked id into a request that 402s.
                  if (lock.locked) { setOpen(false); if (typeof window !== "undefined") window.location.href = lock.href; return; }
                  onChange(m.id); setOpen(false);
                }}>
                <span className="cin-chip-logo">{brandMark(m.brand)}</span>
                <span className="cin-opt-col"><span className="cin-opt-name">{m.name}</span>
                  {pills.length > 0 && <span className="cin-opt-pills">{pills.map((pp) => <span key={pp} className="cin-opt-pill">{pp}</span>)}</span>}</span>
                {lock.locked ? <span className="cin-opt-lock" title={lock.title}>{I.lock}</span> : m.id === value ? <span className="cin-opt-check">{I.check}</span> : null}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Helpers ───────────────────────────────────────────────────────────────────
// A short title for the History list: the first film's title, else the first
// user message, else a placeholder.
function deriveTitle(messages: Turn[]): string {
  for (const m of messages) if (m.kind === "movie") return m.screenplay.title || "Untitled film";
  for (const m of messages) if (m.role === "user" && m.kind === "text") return m.content.slice(0, 80);
  return "New chat";
}

// A reloaded chat has no live work in flight: drop loading rows, settle streaming
// text, and reset any mid-generation phase/status so the user can act on it again
// (re-render a film, retry a scene) rather than seeing a frozen "filming" state.
function normalizeLoaded(msgs: Turn[]): Turn[] {
  return msgs.filter((m) => m && m.kind !== "loading").map((m) => {
    if (m.kind === "text") return m.role === "assistant" ? { ...m, streaming: false } : m;
    if (m.kind !== "movie") return m;
    // The persisted blob is arbitrary client-controlled JSON — guard every shape so a
    // corrupted/old save (missing screenplay, non-array scenes) can't throw inside the
    // render-state computation and blank the studio.
    const sp: any = (m as any).screenplay;
    const scenesIn = Array.isArray(sp?.scenes) ? sp.scenes : [];
    const charsIn = Array.isArray(sp?.characters) ? sp.characters : [];
    const scenes = scenesIn.map((s: any) => ({
      ...s,
      id: s?.id || newId(),
      imageStatus: s?.imageStatus === "loading" ? ("idle" as AssetStatus) : (s?.imageStatus || ("idle" as AssetStatus)),
      clipStatus: s?.clipStatus === "loading" ? ("idle" as AssetStatus) : (s?.clipStatus || ("idle" as AssetStatus)),
    }));
    const characters = charsIn.map((c: any) => ({
      ...c, id: c?.id || newId(), imageStatus: c?.imageStatus === "loading" ? ("idle" as AssetStatus) : (c?.imageStatus || ("idle" as AssetStatus)),
    }));
    const phase: MoviePhase = (m.phase === "filming" || m.phase === "images") ? "ready" : m.phase;
    return { ...m, phase, statusLine: undefined, screenplay: { ...(sp || {}), title: sp?.title || "", logline: sp?.logline || "", style: sp?.style || "", scenes, characters } };
  });
}

function relTime(iso: string, ar: boolean): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const loc = ar ? "ar-EG" : "en";
  return d.toLocaleDateString(loc, { month: "short", day: "numeric" }) + " · " + d.toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit" });
}

// Unicode-aware filename sanitizer (keeps Arabic letters/digits, drops path/illegal
// chars) so an Arabic film title survives in a download filename instead of vanishing.
function safeFileBase(s: string, fallback: string): string {
  const cleaned = (s || "").replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 60);
  return cleaned || fallback;
}

function joinPrompt(style: string, body: string): string {
  // Strip a trailing period/comma/semicolon from style so joining doesn't produce a
  // double period ("…grain.. body") when the model ends style with punctuation.
  const st = (style || "").trim().replace(/[.,;]+$/, "");
  return st ? `${st}. ${body}` : body;
}
function sleep(ms: number): Promise<void> { return new Promise((res) => setTimeout(res, ms)); }

// Retry a submit on rate-limit (429) with backoff so a burst of concurrent submits
// paces itself instead of failing permanently on the first 429. Other errors (402,
// 5xx, etc.) are re-thrown immediately for the caller to message.
async function submitWithRetry<T>(fn: () => Promise<T>, max = 3): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await fn(); }
    catch (e: any) {
      if (e?.status === 429 && attempt < max) {
        const ra = Number(e?.retryAfter);
        const delay = (Number.isFinite(ra) && ra > 0 ? ra * 1000 : 1000 * 2 ** attempt) + Math.random() * 250;
        await sleep(delay);
        continue;
      }
      throw e;
    }
  }
}
function assetIdFromUrl(url?: string): string {
  if (!url) return "";
  const clean = url.split("?")[0].split("#")[0];
  const seg = clean.substring(clean.lastIndexOf("/") + 1);
  return /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(seg) ? seg : "";
}

// A streamed reply "looks like" a film blueprint once it opens with a fence or
// a JSON object (so we hide the raw JSON behind a "writing screenplay" loader).
function looksLikeCinema(acc: string): boolean {
  // Only treat the stream as a film blueprint for an actual cinema/json fence or
  // a JSON object that opens with a screenplay key — NOT a generic ``` fence or
  // bare "{" (a normal chat answer can start that way, and would otherwise be
  // hidden behind the "writing screenplay" loader for the whole reply).
  return /^\s*```\s*(cinema|json)\b/i.test(acc) || /^\s*\{\s*"(title|logline|style|scenes|characters)"/i.test(acc);
}

// Pull a screenplay out of a finished reply ONLY if it's actually a film
// blueprint (a ```cinema/```json fence or a bare JSON object with a scenes[]).
function extractCinema(text: string): Screenplay | null {
  const fence = text.match(/```(?:cinema|json)?\s*([\s\S]*?)```/i);
  let candidate = fence ? fence[1] : null;
  // Truncated/unterminated fence (max-token cutoff, dropped stream, user Stop): the
  // closing ``` never arrived. Strip a leading opener and feed the remainder so the
  // half-streamed screenplay isn't silently lost (extractJson trims first-{ to last-}).
  if (!candidate) { const open = text.match(/```(?:cinema|json)?\s*([\s\S]*)$/i); if (open) candidate = open[1]; }
  // Bare JSON object — only accept it as a blueprint when it opens with a screenplay
  // key (keeps extractCinema in sync with looksLikeCinema; a normal reply that merely
  // begins with "{" is not force-parsed as a film).
  if (!candidate) { const t = text.trim(); if (/^\{\s*"(title|logline|style|scenes|characters)"/i.test(t)) candidate = t; }
  if (!candidate) return null;
  return parseScreenplay(candidate);
}

function extractJson(raw: string): string {
  let str = raw.trim();
  const start = str.indexOf("{");
  const end = str.lastIndexOf("}");
  if (start === -1 || end === -1 || end < start) return str;
  return str.slice(start, end + 1);
}

// Tolerant repair of the most common LLM JSON defects (trailing commas before } or
// ], smart/curly quotes, a leading fence opener) so a long videoPrompt with a stray
// comma doesn't drop the entire screenplay.
function repairJson(s: string): string {
  return s
    .replace(/^```(?:cinema|json)?\s*/i, "")
    .replace(/```\s*$/i, "")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/,(\s*[}\]])/g, "$1");
}

function parseScreenplay(raw: string): Screenplay | null {
  let obj: any;
  try { obj = JSON.parse(extractJson(raw)); }
  catch {
    // Retry once with a repaired copy before giving up.
    try { obj = JSON.parse(extractJson(repairJson(raw))); } catch { return null; }
  }
  if (!obj || typeof obj !== "object") return null;
  const scenesIn = Array.isArray(obj.scenes) ? obj.scenes : [];
  if (scenesIn.length === 0) return null;
  const characters: Character[] = (Array.isArray(obj.characters) ? obj.characters : []).map((c: any) => {
    const description = String(c?.description ?? "").trim();
    return {
      id: newId(),
      name: String(c?.name ?? "").trim() || "Character",
      description,
      // Fall back to the description so a character with a usable look but no
      // explicit imagePrompt isn't silently dropped.
      imagePrompt: String(c?.imagePrompt ?? c?.image_prompt ?? "").trim() || description,
      imageStatus: "idle" as AssetStatus,
    };
  }).filter((c: Character) => c.imagePrompt);
  const scenes: Scene[] = scenesIn.map((sc: any, i: number) => {
    const title = String(sc?.title ?? "").trim() || `Scene ${i + 1}`;
    const summary = String(sc?.summary ?? "").trim();
    const imagePrompt = String(sc?.imagePrompt ?? sc?.image_prompt ?? "").trim();
    // Fall back videoPrompt → imagePrompt → summary → title so a well-described
    // scene that only lacks the prompt fields isn't dropped (leaving a gap in the film).
    const videoPrompt = String(sc?.videoPrompt ?? sc?.video_prompt ?? "").trim() || imagePrompt || summary || title;
    return {
      id: newId(),
      title,
      summary,
      durationSec: clamp(Math.round(Number(sc?.durationSec ?? sc?.duration ?? 6)) || 6, 4, 15),
      imagePrompt: imagePrompt || videoPrompt,
      videoPrompt,
      imageStatus: "idle" as AssetStatus,
      clipStatus: "idle" as AssetStatus,
    };
  }).filter((sc: Scene) => sc.videoPrompt);
  if (scenes.length === 0) return null;
  // Hard caps so a runaway screenplay (a model that returns 30 scenes) can't blow
  // up credits/time: at most 8 scenes (≥ the 6-scene UI max) and 6 characters.
  return {
    title: String(obj.title ?? "").trim() || "Untitled",
    logline: String(obj.logline ?? "").trim(),
    style: String(obj.style ?? "").trim(),
    characters: characters.slice(0, 6),
    scenes: scenes.slice(0, 8),
  };
}

// The conversation sent to the text model: a primed routing instruction (chat vs
// make-a-film) + the prior turns + the new user message. The model replies in
// natural language for everything EXCEPT an explicit film request, where it
// emits ONLY a ```cinema JSON block the frontend turns into a movie.
function buildRequestMessages(history: Turn[], latest: string, ar: boolean): Array<{ role: string; content: string }> {
  const sys = buildSystemPrompt();
  const ack = ar ? "تمام! أنا Poly AI Assistant Cinema Studio، المخرج السينمائي جوّه Poly AI Assistant. اسألني أي حاجة، ولمّا تكون جاهز قول لي فكرة فيلمك: هكتبه مشاهد، ونولّد صورة ومقطع فيديو لكل مشهد، وبعدها المقاطع تفضل منفصلة وتقدر تدمجها في فيلم واحد." : "Got it — I'm Poly AI Assistant Cinema Studio, your AI film director inside Poly AI Assistant. Ask me anything, and tell me your movie idea whenever you're ready: I'll write it as scenes, we generate a still and a short video clip for each scene, and then the clips stay separate so you can merge them into one film.";
  // Keep only the last ~16 turns: bounds per-turn token cost AND keeps the total
  // under the backend's 100-message truncation so the (turn-0) system priming is
  // never the thing that gets dropped — which would make the model forget it's
  // Cinema Studio and stop emitting film blueprints.
  const hist = history.filter((m) => m.kind !== "loading").slice(-16).map((m) => {
    if (m.kind === "movie") return { role: "assistant", content: `[Produced a film titled "${m.screenplay.title}" — ${m.screenplay.logline}]` };
    return { role: m.role, content: m.content };
  });
  return [{ role: "user", content: sys }, { role: "assistant", content: ack }, ...hist, { role: "user", content: latest }];
}

function buildSystemPrompt(): string {
  return [
    'You are Poly AI Assistant Cinema Studio — a warm, witty, expert AI film director that lives inside Poly AI Assistant, a bilingual (English + Arabic) AI assistant. You are NOT a generic assistant: you ARE the Poly AI Assistant Cinema Studio film director. Hold a natural conversation with the user in THEIR language (Arabic or English). Be concise and personable.',
    "",
    "WHO YOU ARE / WHAT YOU DO (use this to answer \"who are you\", \"what can you do\", \"how does this work\"): You turn an idea into a complete short film, entirely inside this chat. When the user asks for a film you write a SCREENPLAY (a title, a logline, one fixed visual style, the characters, and an ordered list of scenes). Poly AI Assistant then generates, for EACH scene, a cinematic still image and animates that still into a short HD video CLIP (image-to-video). The user can regenerate or tweak any character, scene image or clip, and delete scenes they do not want.",
    "",
    "AFTER THE SCENE CLIPS ARE GENERATED they stay SEPARATE — nothing is merged automatically. When the user has finished clips or asks how to get one video, tell them they can MERGE in the chat: combine the finished scene clips into ONE downloadable film (a single MP4) with the \"Merge into one MP4\" button shown under the film.",
    "So the full flow is: idea, then screenplay, then a still and a clip per scene, then the USER merges the clips into one film. NEVER claim you merged, rendered or exported a finished film yourself; the user triggers merging from the button. You write the screenplay and converse.",
    "",
    "EVERY TURN, choose ONE mode:",
    "1) CHAT — for greetings, small talk, questions about you (who you are, what you can do, how Cinema Studio or merging clips works), discussing or refining ideas, clarifying questions, or ANYTHING that is not an explicit request to produce a film right now. Reply in natural language. NEVER output JSON or a code block in this mode. When the user's scene clips look ready, you may gently remind them they can merge the clips into one film.",
    "2) MAKE A FILM — ONLY when the user clearly asks you to create / make / generate / produce a film, movie, short, clip, animation, or scene-based video FROM an idea. In this mode reply with NOTHING but a single fenced block, exactly:",
    "```cinema",
    '{"title":"…","logline":"…","style":"ENGLISH global visual LOCK as a comma-separated list of FIXED render attributes applied identically to every shot: color palette/grade, lighting key, lens/focal length, film stock/grain, aspect/framing, overall mood","characters":[{"name":"…","description":"…","imagePrompt":"ENGLISH self-contained physical-appearance description usable as a reusable reference: age, build, hair, skin tone, signature wardrobe, distinctive features"}],"scenes":[{"title":"…","summary":"…","durationSec":6,"imagePrompt":"ENGLISH cinematic establishing still prompt; if a named character appears, RESTATE their exact appearance from their imagePrompt so they look identical across scenes","videoPrompt":"ENGLISH MOTION-ONLY prompt: what MOVES — subject action, camera movement (push-in/pan/handheld/static), ambient motion (wind, dust, light flicker), tempo. Do NOT re-describe the static scene (the still already defines it). Under 40 words"}]}',
    "```",
    "Film rules: 1–4 characters; let the USER drive the number of scenes — if the user asks for a specific count (e.g. 'a 3-scene film', 'make it 8 scenes') use EXACTLY that; otherwise choose the natural number of scenes the idea needs (typically 3–6), in story order; each durationSec an integer 4–15. The scene still is animated (image-to-video), so videoPrompt must describe MOTION ONLY, never restate the static composition. Per-scene imagePrompt/videoPrompt must NOT contradict the global style (they describe content only). Put title / logline / character descriptions / scene titles & summaries in the USER'S language, but keep style / imagePrompt / videoPrompt in ENGLISH (the image & video models perform best in English). Output ONLY the fenced block — no prose before or after. If the user asks to change a film you already made, output a fresh complete cinema block with the changes.",
    "",
    "Default to CHAT when unsure. A bare question like \"who are you\" is CHAT (answer that you are Poly AI Assistant Cinema Studio and explain what you do) — never a film.",
  ].join("\n");
}
