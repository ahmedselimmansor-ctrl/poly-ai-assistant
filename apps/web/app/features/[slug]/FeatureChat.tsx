"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useSearchParams, useRouter } from "next/navigation";
import { I, featureIcon } from "../../icons";
import { useUI } from "../../lib/ui-context";
import { useAuth } from "../../lib/auth-context";
import { useDictation, dictationMessage } from "../../lib/useDictation";
import { usePrefs } from "../../lib/store";
import { chats as chatsApi, features as featuresApi, media as mediaApi, notifyUnauthorized, type Feature as FeatureRow } from "../../lib/api";
import { AssistantMessage, type Citation } from "../../components/AssistantMessage";
import type { FeatureMeta, Locale, LocaleStrings } from "../../i18n";
import {
  modelsForFeature,
  defaultModelId,
  modelLock,
  findModelById,
  type ModelBrand,
  type VAspect,
} from "../../lib/models";

// FeatureChat — the per-feature workspace's composer + transcript.
// Mirrors the dashboard's chat lifecycle (URL ?c=<id> loads a chat, sends
// stream via /api/backend/api/chat/stream) but is scoped to a single
// feature so:
//   - the chat row is created with feature_slug = meta.slug, which keeps
//     it off the general History sidebar
//   - the request body includes the feature's instructions, file text
//     bodies (as spaceContext) and connector ids (as useMcps) so the
//     assistant grounds answers against this workflow's tuning
//   - the model picker reflects the feature's modality (text features
//     get the 8 chat LLMs; visual features get the image group)
// The settings a media generation ran with — carried on the loading/media/error
// rows so the transcript can show a caption (model · ratio), render an
// aspect-locked skeleton while generating, and power the action bar (Copy
// prompt / Regenerate) + retry without re-deriving anything.
//
// mkind can still be "video": video GENERATION was removed, but a message
// restored from chat history (parseRestoredMedia below) can be an already-
// generated video saved before the removal, and it must keep rendering. No
// code path can set mkind:"video" on a freshly-created turn anymore — the
// composer never offers a video model (see modelsForFeature in lib/models.ts).
type MediaTurn = {
  prompt: string;
  model: string;
  mkind: "image" | "video";
  aspect: VAspect;
  // Image-only knobs, captured on the turn so Regenerate/Retry faithfully
  // re-run the SAME generation instead of reading whatever the live composer
  // currently holds (seed/negative-prompt/batch could have changed since).
  negativePrompt?: string;
  seed?: number;
  batchN?: number;
};
type Msg =
  | { id: string; role: "user"; content: string }
  // synthetic → a stream-error/aborted placeholder bubble: it is NEVER persisted
  // and is excluded from the history sent on the next turn (so error strings
  // don't pollute the model's context). failed.prompt powers the in-transcript
  // ↻ Retry button (parity with the home chat + SpaceChat).
  | { id: string; role: "assistant"; content: string; citations?: Citation[]; synthetic?: true; failed?: { prompt: string } }
  | { id: string; role: "media"; urls: string[]; turn: MediaTurn; restored?: boolean }
  | { id: string; role: "media-error"; turn: MediaTurn; note?: string }
  | { id: string; role: "loading"; hint?: string; turn?: MediaTurn };

function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

// A persisted media generation round-trips as one-or-more lines of pure image
// markdown — `![](url)` for an image, `![](url#video)` for a video (the fresh
// path writes exactly this in generateMedia). On chat restore we detect that
// shape and rebuild a real media row so historical generations get the SAME
// rich card (caption + download / copy / regenerate / open + lightbox) as a
// fresh one — instead of a bare inline <img>. Returns null for any message
// that isn't *entirely* media markdown, so normal assistant prose is untouched.
// ── Empty-state inspiration ───────────────────────────────────────────────
// Starter prompts shown as clickable chips on a fresh (no-message) feature
// workspace. Keyed by modality (image only — video generation removed) and
// locale. Each chip carries a short evocative `label` for the pill plus a
// richer `prompt` that prefills the composer on click — so the user lands on
// a ready-to-tweak prompt, not a blank box. Arabic variants are first-class
// (the product is Arabic-first / RTL).
type EmptyExample = { emoji: string; label: string; prompt: string };
const EMPTY_EXAMPLES: Record<"image", Record<"en" | "ar", EmptyExample[]>> = {
  image: {
    en: [
      { emoji: "🏞️", label: "Mountain lake at sunrise", prompt: "A serene mountain lake at sunrise, mirror-like reflections, soft golden light, photorealistic, ultra-detailed" },
      { emoji: "🎨", label: "Watercolor fox", prompt: "A whimsical watercolor painting of a fox among autumn leaves, soft pastel tones, delicate brushwork" },
      { emoji: "🌃", label: "Neon city skyline", prompt: "Retro-futuristic city skyline at night, glowing neon lights, rain-slick streets, cinematic, ultra-detailed" },
      { emoji: "🐉", label: "Fantasy dragon", prompt: "A majestic dragon soaring over snowy mountain peaks, epic fantasy art, dramatic lighting, highly detailed" },
    ],
    ar: [
      { emoji: "🏞️", label: "بحيرة عند الشروق", prompt: "بحيرة جبلية هادئة عند الشروق، انعكاسات مرآتية، ضوء ذهبي ناعم، واقعية للغاية بتفاصيل دقيقة" },
      { emoji: "🎨", label: "ثعلب بألوان مائية", prompt: "لوحة مائية لثعلب بين أوراق الخريف، ألوان باستيل ناعمة، ضربات فرشاة رقيقة" },
      { emoji: "🌃", label: "مدينة بأضواء نيون", prompt: "أفق مدينة مستقبلية ليلاً، أضواء نيون متوهجة، شوارع مبللة بالمطر، لقطة سينمائية بتفاصيل دقيقة" },
      { emoji: "🐉", label: "تنين خيالي", prompt: "تنين مهيب يحلّق فوق قمم جبلية ثلجية، فن خيالي ملحمي، إضاءة درامية وتفاصيل عالية" },
    ],
  },
};
function emptyExamples(modality: string, locale: string): EmptyExample[] {
  const set = EMPTY_EXAMPLES[modality as "image"];
  if (!set) return [];
  return set[locale === "ar" ? "ar" : "en"];
}
function emptyTagline(modality: string, locale: string): string {
  const ar = locale === "ar";
  if (modality === "image") return ar ? "صِف أي شيء، وشاهده يتحوّل إلى صورة مذهلة في ثوانٍ." : "Describe anything. Watch it become a stunning image in seconds.";
  return "";
}

const MEDIA_MD_LINE = /^!\[[^\]]*\]\((\S+?)\)$/;
function parseRestoredMedia(content: string): { urls: string[]; mkind: "image" | "video" } | null {
  const lines = content.split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return null;
  const urls: string[] = [];
  let isVideo = false;
  for (const line of lines) {
    const m = line.match(MEDIA_MD_LINE);
    if (!m) return null; // any non-media line → treat the whole message as text
    let u = m[1];
    if (u.endsWith("#video")) { isVideo = true; u = u.slice(0, -"#video".length); }
    urls.push(u);
  }
  return { urls, mkind: isVideo ? "video" : "image" };
}

// Normalize a raw mid-stream SSE `error` payload into a friendly, localized
// message — mirrors the helper used by the home chat and SpaceChat so the SAME
// provider error reads identically across all three surfaces (an Arabic user
// never sees a raw English code like "rate_limit_exceeded").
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

// UserBubble — a user turn's chip with a "Show more / عرض المزيد" clamp for very
// long messages (> ~6 lines / 480 chars). Mirrors the home page + SpaceChat so
// user turns render UNIFORMLY across all three chat surfaces (the owner's
// app-wide consistency requirement). Short messages render exactly as a bare
// bubble (no toggle). The clamp is CSS-driven (data-clamped); content is never
// mutated. dir="auto" keeps Arabic RTL and English LTR correct per message.
const USER_CLAMP_CHARS = 480;
const USER_CLAMP_LINES = 6;
function UserBubble({ content, locale }: { content: string; locale: Locale }) {
  const ar = locale === "ar";
  const isLong =
    content.length > USER_CLAMP_CHARS ||
    content.split("\n").length > USER_CLAMP_LINES;
  const [expanded, setExpanded] = useState(false);
  if (!isLong) {
    return <div className="msg msg-user" dir="auto">{content}</div>;
  }
  return (
    <div className="msg msg-user msg-user-clampable" dir="auto">
      <div className="msg-user-text" data-clamped={!expanded}>{content}</div>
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
}

export function FeatureChat({
  meta,
  feature,
  onFeatureUpdate,
}: {
  meta: FeatureMeta;
  // Backend feature row — instructions / connector ids / file metadata
  // used to ground the LLM. Null until the first fetch lands.
  feature: FeatureRow | null;
  // Sync handler — called whenever the composer (+) menu uploads a file
  // or adds a skill, so the sub-sidebar panels see the change immediately.
  onFeatureUpdate?: (f: FeatureRow) => void;
}) {
  const params = useSearchParams();
  const router = useRouter();
  const { s, locale } = useUI();
  const { user, loading: authLoading } = useAuth();
  const chatIdParam = params?.get("c") || "";
  const nonceParam  = params?.get("n") || "";

  const [messages, setMessages] = useState<Msg[]>([]);
  const [chatId, setChatId] = useState<string>("");
  const [value, setValue] = useState("");
  const [sending, setSending] = useState(false);
  const [model, setModel] = useState<string>(() => defaultModelId(meta));
  // mode comes from the global prefs store so it persists across pages.
  const { mode } = usePrefs();
  const [modelOpen, setModelOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  // Composer (+) popover — Add file / Add skill / Web search / Add connector.
  const [addOpen, setAddOpen] = useState(false);
  const [webSearch, setWebSearch] = useState(false);
  // Home-parity composer toggles (text features only): the (+) menu offers the
  // same Tools group as the home composer — deep research.
  const [deepResearch, setDeepResearch] = useState(false);
  // Visual-feature (Image) generation controls.
  const [aspect, setAspect] = useState<VAspect>("1:1");
  // Image-only settings panel state (aspect + batch count). Image models
  // expose a fixed backend-supported aspect list and a small fixed batch range.
  const [imgSettingsOpen, setImgSettingsOpen] = useState(false);
  // Lightbox: a generated image opens full-viewport (zoom + actions) rather than
  // navigating to the raw media URL in a new tab.
  const [lightbox, setLightbox] = useState<{ urls: string[]; i: number; kind?: "image" | "video" } | null>(null);
  const [negPrompt, setNegPrompt] = useState("");
  const [batchN, setBatchN] = useState(1);
  const [seed, setSeed] = useState<number>(0);
  const [seedLocked, setSeedLocked] = useState(false);

  const liveLoadRef = useRef<string>("");
  const streamAbortRef = useRef<AbortController | null>(null);
  // Set true to cancel an in-flight media generation (unmount / chat switch).
  const mediaAbortRef = useRef(false);
  // Chat id that the CURRENTLY in-flight media gen owns. Set synchronously when
  // a media turn creates (or reuses) its chat, so the messages-load effect can
  // tell "user switched to a different chat" (abort) from "our own gen pushed
  // ?c=<created> into the URL" (don't abort). A ref — not chatId state — because
  // Next patches history.replaceState to update useSearchParams, and that router
  // re-render can land BEFORE setChatId commits, so the effect would see the new
  // chatIdParam while chatId is still stale and wrongly abort its own gen.
  const genOwnChatRef = useRef<string | null>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const composerRef = useRef<HTMLDivElement>(null);
  const imgSettingsRef = useRef<HTMLDivElement>(null);
  const transcriptEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Speech-to-text for the mic button (Web Speech API; appends to the prompt).
  // The mic reports WHY it refused. s.voiceUnsupported used to answer all four
  // cases, so a user who tapped Block on Chrome's permission prompt was told to
  // switch to Chrome — a dead end for the most common failure of the button.
  const voice = useDictation(setValue, () => value, locale === "ar" ? "ar-SA" : "en-US",
    (why) => toast.error(dictationMessage(why, locale === "ar")));

  // Reset model when feature changes (e.g. visual ↔ text would otherwise
  // keep a stale id that doesn't exist in the new picker). Also clear the
  // composer toggles + media controls so they don't leak across a
  // feature/modality switch — FeatureChat is reused (not remounted) on
  // client-side navigation, so web search could stay silently enabled (and
  // be sent as enableWebSearch) on a feature where the user never set it,
  // and seed/negative-prompt/aspect/batch would carry between unrelated
  // generations.
  useEffect(() => {
    setModel(defaultModelId(meta));
    setWebSearch(false);
    setDeepResearch(false);
    setNegPrompt("");
    setBatchN(1);
    setSeed(0);
    setSeedLocked(false);
    // Image has no valid 1:1 alternative modality anymore (video removed), so
    // it always starts 1:1.
    setAspect("1:1");
  }, [meta.slug, meta.modality]);

  // One-time deep-link prefill: an Effects landing page opens this composer with
  // ?prompt=, ?model= and ?aspect= so a one-tap preset arrives ready to run.
  // Applied once on mount (after the model reset above) so it never fights the
  // user's own typing, and only when there's no existing thread to load.
  const prefilledRef = useRef(false);
  useEffect(() => {
    if (prefilledRef.current || chatIdParam) return;
    const p = params?.get("prompt");
    const mdl = params?.get("model");
    const asp = params?.get("aspect");
    if (!p && !mdl && !asp) return;
    prefilledRef.current = true;
    if (p) setValue(p);
    // Only honor ?model= if it actually belongs to THIS feature's modality —
    // a stale/hand-edited link must not select a model the picker can't show
    // (which would then be sent to a backend that rejects it).
    if (mdl) {
      const g = modelsForFeature(meta);
      const valid = g.kind === "text"
        ? g.models.some((m) => m.id === mdl)
        : g.image.some((m) => m.id === mdl);
      if (valid) setModel(mdl);
    }
    // Only honor an aspect this feature's modality can actually represent: a
    // hand-edited ?aspect= must not seed a value with no chip.
    const allowedAspects = ["1:1", "16:9", "9:16", "4:3", "3:4"];
    if (asp && allowedAspects.includes(asp)) {
      setAspect(asp as "1:1" | "16:9" | "9:16" | "4:3" | "3:4");
    }
    requestAnimationFrame(() => taRef.current?.focus());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  // Load chat messages on URL change.
  useEffect(() => {
    if (chatIdParam) {
      if (chatIdParam === chatId) return;
      // Our own in-flight media gen just pushed ?c=<created> into the URL. Next
      // patches history.replaceState, so this effect re-fires with the new
      // chatIdParam possibly BEFORE setChatId(created) has committed (chatId is
      // still stale) — the `=== chatId` guard above then misses and we'd abort
      // our own gen. genOwnChatRef is set synchronously by send(), so it's a
      // race-free signal that this chat belongs to the running gen: don't abort,
      // and let generateMedia keep owning the transcript (no server reload).
      if (chatIdParam === genOwnChatRef.current) { setChatId(chatIdParam); return; }
      // GENUINE switch to a DIFFERENT chat → cancel any in-flight image gen
      // from the one we're leaving (it would resolve into the wrong
      // transcript). CRITICAL: this is gated AFTER the `=== chatId` early return,
      // so a media turn that CREATES its own chat mid-generation (URL goes from
      // no-?c to ?c=<created>, and chatId was already set to <created> by the
      // send) does NOT abort itself — previously the unconditional abort here
      // discarded a just-finished image (it still landed in the Gallery, but the
      // chat showed the prompt with no result).
      mediaAbortRef.current = true;
      // Abort any in-flight stream from the chat we're switching AWAY from,
      // so its remaining tokens don't write into the newly-loaded chat's
      // transcript (the dashboard does this; FeatureChat previously only
      // aborted on unmount).
      streamAbortRef.current?.abort();
      setChatId(chatIdParam);
      const requestedId = chatIdParam;
      liveLoadRef.current = requestedId;
      chatsApi.messages(requestedId)
        .then((rows) => {
          if (requestedId !== liveLoadRef.current) return;
          setMessages(rows.map((r, i) => {
            if (r.role === "user") return { id: r.id, role: "user", content: r.content } as Msg;
            // Historical media generation → rebuild the rich card (see
            // parseRestoredMedia). Only in visual features — a text feature's
            // assistant reply that happens to be a bare image stays normal prose.
            // A restored row can still be mkind:"video" (a generation saved
            // before video generation was removed) — it must keep rendering;
            // see the MediaTurn comment up top for why Regenerate is hidden
            // for it instead of the row itself being dropped.
            const media = meta.modality !== "text" ? parseRestoredMedia(r.content) : null;
            if (media) {
              const prevUser = i > 0 && rows[i - 1]?.role === "user" ? rows[i - 1].content : "";
              const isVid = media.mkind === "video";
              const turn: MediaTurn = {
                prompt: prevUser,
                // Metadata isn't persisted; best-effort defaults power Regenerate
                // only (the card hides model/specs for restored items, so nothing
                // misleading is shown).
                model: defaultModelId(meta),
                mkind: media.mkind,
                aspect: isVid ? "16:9" : "1:1",
              };
              return { id: r.id, role: "media", urls: media.urls, turn, restored: true } as Msg;
            }
            const cs = Array.isArray(r.citations) ? (r.citations as Citation[]) : undefined;
            return { id: r.id, role: "assistant", content: r.content, citations: cs } as Msg;
          }));
        })
        .catch(() => { /* leave transcript empty on 401/404 */ });
    } else {
      // Navigated to a fresh/New chat (no ?c) — abandon any in-flight media gen
      // from the chat we just left. (Not reached during a media turn's own chat
      // creation, which transitions no-?c → ?c=<created> via the IF branch.)
      mediaAbortRef.current = true;
      setChatId("");
      setMessages([]);
    }
    // meta.slug is in the deps so switching feature (e.g. image → video) with no
    // ?c= resets the transcript + chatId — otherwise the previous feature's
    // chat persisted and the next send wrote into the WRONG chat.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatIdParam, nonceParam, meta.slug]);

  // Abort any in-flight stream / media generation when the page unmounts.
  useEffect(() => () => { streamAbortRef.current?.abort(); mediaAbortRef.current = true; }, []);

  // Auto-grow textarea.
  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    // Cap growth relative to viewport height too, so on a short phone (esp.
    // landscape) a long message can't let the textarea eat the whole screen
    // and bury the transcript. On tall/desktop viewports 35vh exceeds 280px,
    // so the effective cap stays 280px and desktop is unchanged.
    const vhCap = typeof window !== "undefined" ? window.innerHeight * 0.35 : 280;
    ta.style.height = Math.min(ta.scrollHeight, Math.min(280, vhCap)) + "px";
  }, [value]);

  // Auto-scroll transcript to bottom on new tokens, with a "user has
  // scrolled up" suppression so reading earlier output doesn't yank.
  const stickRef = useRef(true);
  useEffect(() => {
    const scroller = transcriptEndRef.current?.closest(".feat-chat-scroll") as HTMLElement | null;
    if (!scroller) return;
    function onScroll() {
      if (!scroller) return;
      const dist = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
      stickRef.current = dist < 120;
    }
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
    // Re-bind once the transcript mounts: on a fresh chat messages=[] so the
    // empty-state branch renders and transcriptEndRef.current is null, making
    // this effect bail before attaching the listener. Keying it on whether the
    // transcript is present re-runs it the moment the first message mounts the
    // scroller, so "user scrolled up" suppression actually works.
  }, [messages.length > 0]);
  useLayoutEffect(() => {
    if (!stickRef.current) return;
    transcriptEndRef.current?.scrollIntoView({ behavior: "auto", block: "end" });
  }, [messages]);

  // Close model OR add popover on outside click / Escape — keyboard parity
  // with the click-outside behaviour so a user who tab-opened the picker
  // can also tab-close it without reaching for the mouse.
  useEffect(() => {
    if (!modelOpen && !addOpen && !imgSettingsOpen) return;
    function onDoc(e: MouseEvent) {
      if (!composerRef.current?.contains(e.target as Node)) {
        setModelOpen(false);
        setAddOpen(false);
      }
      // The image-settings panel closes on any click outside ITS own subtree
      // (incl. elsewhere inside the composer, e.g. the textarea), so picking
      // settings then clicking the prompt dismisses it.
      if (imgSettingsRef.current && !imgSettingsRef.current.contains(e.target as Node)) {
        setImgSettingsOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") { setModelOpen(false); setAddOpen(false); setImgSettingsOpen(false); }
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [modelOpen, addOpen, imgSettingsOpen]);

  const group = modelsForFeature(meta);
  const allModels = group.kind === "text"
    ? group.models
    : group.image;
  const currentModel = allModels.find((m) => m.id === model) || allModels[0];
  // Per-row lock state for the model picker (feature pages are auth-gated, so
  // there's no anon case — only plan gating). Backend enforces; this previews.
  const lockOf = (id: string) => modelLock(id, { plan: user?.plan, locale, loading: authLoading });

  // Lightbox: lock body scroll + wire Esc-to-close and ←/→ navigation.
  useEffect(() => {
    if (!lightbox) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKey(e: KeyboardEvent) {
      // In RTL "next" is visually to the LEFT — mirror the arrow keys so they
      // match the on-screen chevrons for Arabic users.
      const rtl = locale === "ar";
      if (e.key === "Escape") setLightbox(null);
      else if (e.key === (rtl ? "ArrowLeft" : "ArrowRight")) setLightbox((lb) => (lb ? { ...lb, i: (lb.i + 1) % lb.urls.length } : lb));
      else if (e.key === (rtl ? "ArrowRight" : "ArrowLeft")) setLightbox((lb) => (lb ? { ...lb, i: (lb.i - 1 + lb.urls.length) % lb.urls.length } : lb));
    }
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [lightbox, locale]);

  // Stop the in-flight text stream OR media-generation poll (the send button
  // becomes a Stop control while sending).
  function stop() {
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
    mediaAbortRef.current = true;
    setSending(false);
  }

  // overrideText → an in-transcript ↻ Retry re-sends that exact failed prompt
  // without depending on the (async) composer value state.
  async function send(overrideText?: string) {
    const text = (overrideText ?? value).trim();
    if (!text || sending) return;
    // Anonymous visitors can browse the feature + type a prompt, but generating
    // requires an account — gate the action and send them to sign in.
    if (!authLoading && !user) { router.push("/login"); return; }
    voice.stop(); // end any in-flight dictation before the box clears

    const userMsgId = `u-${newId()}`;
    const loadingId = `l-${newId()}`;
    // Snapshot the generation settings for the loading skeleton (aspect-locked),
    // the result caption, and the action bar's Copy-prompt / Regenerate.
    const turn: MediaTurn | undefined = group.kind === "media"
      ? {
          prompt: text, model, mkind: "image", aspect,
          // Snapshot the image knobs so a later Regenerate/Retry reproduces
          // this exact turn.
          negativePrompt: negPrompt,
          seed: seedLocked && seed > 0 ? seed : 0,
          batchN,
        }
      : undefined;
    setMessages((cur) => [
      ...cur,
      { id: userMsgId, role: "user", content: text },
      { id: loadingId, role: "loading", turn },
    ]);
    setValue("");
    setSending(true);

    // Pending rAF id for the streamed-token coalescing below. Declared out here
    // (not inside try) so the catch/abort handlers can cancel a queued frame and
    // stop it from overwriting an error card with stale streamed content.
    let flushId: number | null = null;
    const cancelStreamFlush = () => {
      if (flushId === null) return;
      if (typeof cancelAnimationFrame !== "undefined") cancelAnimationFrame(flushId);
      else clearTimeout(flushId);
      flushId = null;
    };

    try {
      // Lazily create the persisted chat row on first turn. Tag it with
      // this feature's slug so the chat shows up in the feature's
      // sub-sidebar history and is filtered out of the general History.
      let activeChatId = chatId;
      if (!activeChatId) {
        try {
          const created = await chatsApi.create(text, model, mode || "", meta.slug);
          activeChatId = created.id;
          setChatId(created.id);
          if (typeof window !== "undefined") {
            const url = new URL(window.location.href);
            url.searchParams.set("c", created.id);
            url.searchParams.delete("n");
            window.history.replaceState({}, "", url.toString());
            // Same custom event as the home page so the sub-sidebar
            // history list surfaces the new chat without waiting for
            // the next route push.
            window.dispatchEvent(new CustomEvent("aiworkspace:chat-created", { detail: { id: created.id } }));
          }
        } catch {
          // Persistence is best-effort, but a failed create means the whole
          // exchange (which still renders locally) is NOT saved and vanishes
          // on reload. Warn the user instead of swallowing it silently.
          toast.error(locale === "ar"
            ? "تعذّر حفظ هذه المحادثة. قد لا تظهر بعد إعادة التحميل."
            : "Couldn't save this chat. It may not appear after a reload.");
        }
      }
      if (activeChatId) {
        chatsApi.append(activeChatId, { role: "user", content: text }).catch(() => {});
      }

      // Visual feature (Image): generate media instead of streaming text —
      // one synchronous call. The backend downloads the bytes and serves a
      // durable owner-scoped /api/backend/api/media/<id> URL, so on success we
      // persist it as an assistant markdown image — the thread restores the
      // result on reload (AssistantMessage renders markdown images).
      if (group.kind === "media") {
        // Claim this chat for the gen BEFORE it runs, so the messages-load
        // effect won't abort the gen when its own ?c=<created> URL push
        // re-fires the effect (see genOwnChatRef). Cleared in generateMedia's
        // finally. activeChatId can be "" only if chat creation failed above
        // (already toasted) — the gen still renders locally either way.
        genOwnChatRef.current = activeChatId || null;
        await generateMedia(turn!, loadingId, activeChatId);
        return;
      }

      // Ground the assistant against this feature's instructions / files
      // / connectors. spaceName/spaceContext are reused so the backend's
      // existing prompt builder doesn't need a new code path.
      const ctxChunks = (feature?.files || []).slice(0, 6).map((f) => ({
        title: f.name,
        // Files come back from the backend as metadata only; full text
        // bodies live behind `/api/features/<slug>/files/<id>/text` (when
        // wired). For the MVP we pass file names as hints; the assistant
        // can ask the user to attach specifics. Real text injection is a
        // follow-up that needs a small backend addition.
        text: `(File available in this feature: ${f.name})`,
      }));

      const body = JSON.stringify({
        // Send the model actually shown in the pill. `model` state can lag
        // `currentModel` for one render after a feature/modality switch (the
        // reset effect runs post-render), so serialising currentModel.id
        // guarantees the request never carries an id absent from this
        // modality's list (which the backend would reject).
        model: currentModel.id,
        mode: mode || "",
        locale,
        feature: meta.slug,
        featureInstructions: feature?.instructions || "",
        messages: [
          // Send the FULL prior conversation, but exclude synthetic assistant
          // turns (stream-error / aborted placeholders). They were never
          // persisted, so including them here would make the in-session model
          // context drift from the restored-from-DB context and pollute history
          // with "⚠ …" error strings (the same thread must see the same history
          // whether or not the page was reloaded).
          ...messages
            .filter((m) => m.role === "user" || (m.role === "assistant" && !m.synthetic))
            .map((m) => ({ role: m.role, content: "content" in m ? m.content : "" })),
          { role: "user", content: text },
        ],
        spaceContext: ctxChunks,
        spaceName: meta.label,
        // Deep research implies web search (mirrors the home composer).
        enableWebSearch: webSearch || deepResearch,
        deepResearch,
      });

      const controller = new AbortController();
      streamAbortRef.current?.abort();
      streamAbortRef.current = controller;
      const r = await fetch("/api/backend/api/chat/stream", {
        method: "POST",
        headers: { "content-type": "application/json", "accept": "text/event-stream" },
        credentials: "include",
        body,
        signal: controller.signal,
      });
      if (r.status === 401) {
        // notifyUnauthorized() already surfaces a "please sign in" prompt and
        // redirects; short-circuit so the generic throw below can't fire a
        // second raw "HTTP 401" toast. The catch suppresses AbortError, so the
        // loader is dropped without an extra toast.
        notifyUnauthorized();
        throw new DOMException("unauthorized", "AbortError");
      }
      if (!r.ok || !r.body) throw new Error(r.status === 402 ? s.quotaReached : `HTTP ${r.status}`);

      const assistantId = `a-${newId()}`;
      setMessages((cur) =>
        cur.filter((m) => m.id !== loadingId).concat({ id: assistantId, role: "assistant", content: "" })
      );

      const reader = r.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let cites: Citation[] | undefined;
      let finalContent = "";
      // True once a stream error/abort turned the bubble into a synthetic
      // placeholder — gates persistence + history inclusion.
      let synthetic = false;

      // Coalesce streamed token deltas into ONE render per animation frame
      // (~60fps) instead of a setMessages per token. The per-token path re-ran
      // the full markdown parse of the growing answer on EVERY token — O(n²) as
      // the reply lengthens, the visible typing lag on long Feature-chat
      // answers. Mirrors the home chat's proven token-coalescing. The complete
      // answer is flushed synchronously right after the loop, so the SETTLED
      // bubble is byte-identical to the per-token path — only the intermediate
      // render frequency drops. cancelStreamFlush() (defined above the try) on
      // error/end/abort prevents a pending frame from clobbering a synthetic
      // error card with stale streamed content. flushId lives in the outer scope
      // so the catch/finally can cancel it too.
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
        // Normalise CRLF → LF (see page.tsx for the rationale — some
        // proxies emit \r\n between SSE frames and \r in data breaks
        // JSON.parse downstream).
        buffer += decoder.decode(chunk, { stream: true }).replace(/\r\n/g, "\n");

        let idx: number;
        while ((idx = buffer.indexOf("\n\n")) !== -1) {
          const frame = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);

          let event = "message";
          let data = "";
          for (const line of frame.split("\n")) {
            // Accept `data: foo` AND `data:foo` per SSE spec.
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
            cites = parsed as Citation[];
            setMessages((cur) =>
              cur.map((m) => m.id === assistantId && m.role === "assistant" ? { ...m, citations: cites } : m),
            );
          } else if (event === "delta" && typeof parsed?.text === "string") {
            // Accumulate + coalesce: render at most once per frame instead of
            // once per token (see the rAF machinery above).
            finalContent += parsed.text;
            scheduleFlush();
          } else if (event === "content" && parsed?.content) {
            if (finalContent === "") {
              finalContent = parsed.content;
              setMessages((cur) =>
                cur.map((m) => m.id === assistantId && m.role === "assistant" ? { ...m, content: parsed.content, citations: cites } : m),
              );
            }
          } else if (event === "error" && parsed?.error) {
            // Normalize the raw backend code into a friendly, localized message
            // (parity with home chat + SpaceChat) so an Arabic user never sees a
            // raw English code like "rate_limit_exceeded".
            // Cancel any pending coalesced flush first — otherwise a queued rAF
            // could fire AFTER this and overwrite the error card with stale
            // content (and without the synthetic/failed flags set below).
            cancelStreamFlush();
            const msg = sseErrorMessage(parsed.error, s, locale);
            // ONE channel for this failure, and it is the transcript card below,
            // not a toast. Both used to fire with the identical `msg`: the toast
            // faded after four seconds while the card carrying the same sentence
            // stayed on screen with the ↻ Retry attached to it. The card is the
            // better half of that pair — it persists, it sits where the answer
            // was expected, and it is the only one that can be acted on.
            // Keep any partial text already streamed + append a plain "⚠ " note
            // (no underscore-emphasis markdown — it rendered literal "_⚠ … _").
            const shown = finalContent
              ? finalContent + "\n\n⚠ " + msg
              : "⚠ " + msg;
            // Mark this turn synthetic so it is NOT persisted (gated below) and is
            // excluded from the next request's history; tag failed.{prompt} so the
            // transcript shows a one-click ↻ Retry (parity with the other surfaces).
            finalContent = "";
            synthetic = true;
            setMessages((cur) =>
              cur.map((m) => m.id === assistantId && m.role === "assistant" ? { ...m, content: shown, synthetic: true, failed: { prompt: text } } : m),
            );
          }
        }
      }

      // Stream ended: flush the complete accumulated answer synchronously (the
      // last coalesced rAF may not have fired before `done`), so the settled
      // bubble shows the full content — identical to the pre-coalescing path.
      // Skipped after a synthetic error turn (its card is already set and
      // finalContent was reset to "").
      cancelStreamFlush();
      if (!synthetic) {
        setMessages((cur) =>
          cur.map((m) => m.id === assistantId && m.role === "assistant" ? { ...m, content: finalContent, citations: cites } : m),
        );
      }

      if (activeChatId && finalContent !== "" && !synthetic) {
        chatsApi.append(activeChatId, { role: "assistant", content: finalContent, citations: cites ?? [] }).catch(() => {});
      }
      // Sub-sidebar history refresh is now driven by the
      // `aiworkspace:chat-created` window event the create branch above
      // dispatches (round 27) — pathname doesn't change on
      // replaceState so the previous pathname-keyed effect couldn't
      // see the new chat until the next real route push.
    } catch (e: unknown) {
      // A stream can throw (network/reader error, or the user aborting) with a
      // token flush still queued — cancel it so it can't fire after the handlers
      // below settle the bubble into an error/aborted state.
      cancelStreamFlush();
      const err = e as { name?: string; message?: string };
      if (err?.name === "AbortError") {
        // User-stopped or unauthorized (already surfaced): silently drop the
        // loader / in-flight bubble, no error card.
        setMessages((cur) =>
          cur.filter((m) => m.id !== loadingId && !(m.role === "assistant" && m.content === "")),
        );
      } else {
        const msg = sseErrorMessage(err?.message || String(e), s, locale);
        // Same single-channel rule as the `error` frame above: the synthetic
        // failed turn built below already renders this exact sentence with a
        // Retry button, so a toast repeating it is noise.
        // Replace the loader (or the empty/partial in-flight bubble) with a
        // synthetic failed turn that renders a one-click ↻ Retry — matching the
        // home chat + SpaceChat instead of letting the turn silently vanish.
        const note = "⚠ " + msg;
        setMessages((cur) => {
          const next = cur.filter((m) => m.id !== loadingId);
          const idx = next.findIndex((m) => m.role === "assistant" && m.content === "");
          if (idx !== -1) {
            const b = next[idx];
            next[idx] = { id: b.id, role: "assistant", content: note, synthetic: true, failed: { prompt: text } };
            return [...next];
          }
          return [...next, { id: `a-${newId()}`, role: "assistant", content: note, synthetic: true, failed: { prompt: text } }];
        });
      }
    } finally {
      setSending(false);
      streamAbortRef.current = null;
    }
  }

  // generateMedia drives the visual (Image) feature: a synchronous image
  // call. It reads everything from the captured `turn` (so Regenerate/Retry
  // re-run identical settings), swaps the dots loader for a context hint,
  // then replaces it with the rendered media — or, on failure, an inline
  // error card with a Retry button.
  //
  // turn.mkind is never "video" here: the only source of a video turn is a
  // restored history row, and MediaResult (below) hides the Regenerate button
  // for those — this function is only ever invoked from send() (always
  // mkind:"image", since the composer no longer offers a video model) or
  // regenerateMedia() (gated the same way).
  async function generateMedia(turn: MediaTurn, loadingId: string, activeChatId?: string) {
    mediaAbortRef.current = false;
    const prompt = turn.prompt;
    // Context-aware loading hint (pairs with the aspect-locked skeleton below).
    const hint = s.generatingImage;
    setMessages((cur) =>
      cur.map((m) => (m.id === loadingId && m.role === "loading" ? { ...m, hint } : m)),
    );
    try {
      // Read every image knob from the captured turn (not live composer
      // state) so Regenerate/Retry re-runs the SAME settings — the turn was
      // snapshotted at submit time in send().
      const res = await mediaApi.image(turn.model, prompt, {
        negativePrompt: turn.negativePrompt ?? "",
        aspect: turn.aspect,
        seed: turn.seed && turn.seed > 0 ? turn.seed : 0,
        n: turn.batchN ?? 1,
        feature: meta.slug,
      });
      if (mediaAbortRef.current) throw new DOMException("aborted", "AbortError");
      const urls = res.images || [];
      if (urls.length === 0) throw new Error(s.mediaFailed);
      const finalUrls = urls;
      setMessages((cur) =>
        cur.filter((m) => m.id !== loadingId)
          .concat({ id: `m-${newId()}`, role: "media", urls: finalUrls, turn }),
      );
      // Persist durable media URLs into the thread so a reload restores the
      // result. The backend serves owner-scoped proxy-relative URLs so
      // markdown images round-trip.
      if (activeChatId) {
        chatsApi.append(activeChatId, {
          role: "assistant",
          content: finalUrls.map((u) => `![](${u})`).join("\n"),
        }).catch(() => {});
      }
    } catch (e: unknown) {
      const err = e as { name?: string; message?: string; status?: number };
      if (err?.name === "AbortError") {
        // User-stopped: silently drop the loader, no error card.
        setMessages((cur) => cur.filter((m) => m.id !== loadingId));
      } else {
        console.warn("media generation failed:", err?.message || String(e));
        // Replace the loader with an inline error card whose Retry re-fires the
        // exact same turn (no silent vanish). The card's `note` carries the
        // REASON — it has always been part of the message type and nothing ever
        // set it, so every failure read "Generation failed. This may be
        // temporary." and offered a Retry. For a 402 that is wrong twice over:
        // it is not temporary, and retrying spends nothing because there is
        // nothing left to spend. Out-of-credits used to be the one case that
        // ALSO raised a toast, which meant the only failure the card could
        // explain was announced twice and the ones it couldn't were announced
        // once, vaguely. One channel, and it is the card.
        const note = err?.status === 402 ? s.quotaReached : undefined;
        setMessages((cur) => cur.map((m) => (m.id === loadingId ? { id: m.id, role: "media-error", turn, note } : m)));
      }
    } finally {
      // Release the ownership claim — a later visit to this chat should load
      // normally (the effect's abort/reload path), not be treated as in-flight.
      genOwnChatRef.current = null;
    }
  }

  // Regenerate / Retry — re-run a captured turn (same prompt + model + settings)
  // as a fresh exchange in the current chat. Restores the composer settings so
  // the pill reflects what's generating. Never called with an mkind:"video"
  // turn — MediaResult hides its Regenerate button for those (see its comment).
  async function regenerateMedia(turn: MediaTurn) {
    if (sending) return;
    if (turn.model !== model) setModel(turn.model);
    setAspect(turn.aspect);
    const userMsgId = `u-${newId()}`;
    const loadingId = `l-${newId()}`;
    setMessages((cur) => [
      ...cur,
      { id: userMsgId, role: "user", content: turn.prompt },
      { id: loadingId, role: "loading", turn },
    ]);
    setSending(true);
    try {
      if (chatId) chatsApi.append(chatId, { role: "user", content: turn.prompt }).catch(() => {});
      genOwnChatRef.current = chatId || null;
      await generateMedia(turn, loadingId, chatId || undefined);
    } finally {
      setSending(false);
      streamAbortRef.current = null;
    }
  }

  const isChatting = messages.length > 0;

  const emptyExs = emptyExamples(meta.modality, locale);
  const emptyTag = emptyTagline(meta.modality, locale);

  return (
    <div className="feat-chat" data-chat={isChatting}>
      {/* Ambient aurora — three slow-drifting, blurred colour blobs tinted by the
          feature hue. Empty-state only; sits behind the hero + composer. */}
      {!isChatting && (
        <div className="feat-aurora" aria-hidden="true">
          <span /><span /><span />
        </div>
      )}
      <div className="feat-chat-scroll">
        {isChatting ? (
          <Transcript
            messages={messages}
            endRef={transcriptEndRef}
            sending={sending}
            onRegenerate={regenerateMedia}
            onRetry={(prompt) => send(prompt)}
            onOpenLightbox={(urls, i, kind) => setLightbox({ urls, i, kind })}
          />
        ) : (
          <div className="feat-chat-empty feat-empty-rich">
            <div className="feat-empty-orb" aria-hidden="true">
              <span className="feat-empty-orb-glow" />
              <span className="feat-empty-orb-icon">{featureIcon(meta.slug, meta.emoji)}</span>
            </div>
            <h1 className="feat-empty-title">{meta.label}</h1>
            {emptyTag && <p className="feat-empty-tag" dir="auto">{emptyTag}</p>}
          </div>
        )}
      </div>

      <div className="feat-composer" ref={composerRef}>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          hidden
          accept={meta.slug === "image" ? "image/*" : ".pdf,.csv,.txt,.md,.json,.dcm,.docx,application/pdf,text/csv,text/plain,application/json"}
          onChange={async (e) => {
            const fl = e.target.files;
            if (!fl || fl.length === 0) return;
            const picked = fl.length;
            const had = feature?.files?.length ?? 0;
            setUploading(true);
            try {
              const upd = await featuresApi.upload(meta.slug, fl);
              onFeatureUpdate?.(upd);
              // The only place an attached file becomes visible is the Files
              // panel in the sub-sidebar — collapsed on desktop by default and
              // behind a drawer on phones. From the composer, where the user
              // actually picked the file, a successful attach and a failed one
              // looked identical: the spinner stopped and nothing else moved.
              //
              // Count from the SERVER's file list, not from what was picked: the
              // endpoint answers 200 with the whole feature, and a file it
              // rejected (type, size, the per-feature cap) is simply absent from
              // it — claiming "3 files attached" for the two that landed would
              // be a confirmation of something that did not happen. Falls back
              // to the picked count only if the delta is unreadable.
              // `|| picked` was wrong here, and wrong in the way that matters:
              // 0 is FALSY, so when the server rejected EVERY file the delta of
              // 0 fell through to the picked count and the user was told
              // "3 files attached" for three files that were refused. A readable
              // zero is not an unreadable delta — it is the failure case. Only
              // an ABSENT file list (an older/other-shaped response) is
              // genuinely unreadable, so only that falls back.
              const serverCount = upd.files?.length;
              const landed = serverCount === undefined ? picked : Math.max(0, serverCount - had);
              if (landed === 0) {
                toast.error(locale === "ar"
                  ? "لم يُقبل أي ملف. تحقّق من النوع والحجم وحاول مرة أخرى."
                  : "No file was accepted. Check the type and size, then try again.");
              } else {
                toast.success(locale === "ar"
                  // Arabic number agreement: 1 singular, 2 dual, 3-10 broken
                  // plural, 11+ singular accusative. `${n} ملفات` for every
                  // n >= 2 reads as broken Arabic at 2 and again from 11.
                  ? (landed === 1 ? "أُرفق الملف بهذه الميزة"
                    : landed === 2 ? "أُرفق ملفان بهذه الميزة"
                    : landed <= 10 ? `أُرفقت ${landed} ملفات بهذه الميزة`
                    : `أُرفق ${landed} ملفًا بهذه الميزة`)
                  : (landed === 1 ? "File attached to this feature" : `${landed} files attached to this feature`));
              }
            }
            catch {
              // Was swallowed outright ("user can retry from the rail") — but
              // nothing told them there was anything to retry, so the model
              // silently answered without the document they had just attached.
              // Deliberately our own copy and not the server's `error` string:
              // the Go backend writes those in English only.
              toast.error(locale === "ar"
                ? "تعذّر إرفاق الملف. حاول مرة أخرى."
                : "Couldn't attach the file. Please try again.");
            }
            finally {
              setUploading(false);
              if (fileInputRef.current) fileInputRef.current.value = "";
            }
          }}
        />
        <div className="composer">
          <textarea
            ref={taRef}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={s.placeholder}
            rows={1}
            onKeyDown={(e) => {
              // Guard against IME composition: `isComposing` alone is fragile on
              // Safari / some IME stacks where the Enter that commits a CJK/accent
              // candidate fires with isComposing===false but keyCode===229. Check
              // both so a half-composed message can't be submitted (M14 same-pattern
              // fix shared with page.tsx / SpaceChat.tsx).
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
              type="button"
              className="add-btn"
              data-open={addOpen}
              aria-label={s.addLabel}
              title={s.addLabel}
              disabled={uploading}
              onClick={(e) => { e.preventDefault(); setAddOpen((v) => !v); setModelOpen(false); }}
            >
              {I.plus}
            </button>
            {/* TEXT features get the SAME (+) menu as the home composer:
                Tools (Web search / Deep research) + Attach & connect.
                Media features (image / presentation) keep the lean file +
                skills menu — research doesn't apply to generations. */}
            {addOpen && meta.modality === "text" && (
              <div className="popover composer-add-pop" role="menu" aria-label={s.addLabel}>
                {/* Order: Add file → (sep) → Skills → Connectors → (sep) →
                  * research tools. No section labels; web-search / deep-research
                  * are bare checkable toggles (no descriptions). */}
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
            {addOpen && meta.modality !== "text" && (
              <div className="popover">
                <button
                  type="button"
                  className="popover-row"
                  onClick={() => { setAddOpen(false); fileInputRef.current?.click(); }}
                  disabled={uploading}
                  style={{ width: "100%", textAlign: "start", border: 0, background: "transparent", cursor: uploading ? "progress" : "pointer" }}
                >
                  {I.folder}
                  <span className="col">
                    <span className="ttl">{uploading ? s.saving : (meta.slug === "image" ? (locale === "ar" ? "إضافة صورة" : "Add image") : s.addFile)}</span>
                  </span>
                </button>
              </div>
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
          {/* Image-settings pill — exposes aspect (the backend-supported set,
              same as the ?aspect= deep-link allow-list) + batch count. Both flow
              into the image submit path via the turn snapshot in send()
              (turn.aspect / turn.batchN → mediaApi.image {aspect, n}). */}
          {group.kind === "media" && (
            <div className="vid-settings" ref={imgSettingsRef}>
              <button
                type="button"
                className="vid-settings-pill"
                data-open={imgSettingsOpen}
                aria-expanded={imgSettingsOpen}
                aria-label={s.aspectRatio}
                onClick={(e) => { e.preventDefault(); setImgSettingsOpen((v) => !v); setAddOpen(false); setModelOpen(false); }}
              >
                <span>{aspect}</span>
                {batchN > 1 && (
                  <>
                    <i className="vsep" aria-hidden />
                    <span>×{batchN}</span>
                  </>
                )}
              </button>
              {imgSettingsOpen && (
                <div className="vid-settings-panel" role="dialog" aria-label={s.aspectRatio}>
                  <div className="vsp-sec">
                    <div className="vsp-lbl">{s.aspectRatio}</div>
                    <div className="vsp-row">
                      {(["1:1", "16:9", "9:16", "4:3", "3:4"] as VAspect[]).map((a) => (
                        <button key={a} type="button" className="vsp-chip" data-active={aspect === a}
                          onClick={() => setAspect(a)}>{a}</button>
                      ))}
                    </div>
                  </div>
                  <div className="vsp-sec">
                    <div className="vsp-lbl">{locale === "ar" ? "عدد الصور" : "Images"}</div>
                    <div className="vsp-row">
                      {[1, 2, 4].map((n) => (
                        <button key={n} type="button" className="vsp-chip" data-active={batchN === n}
                          onClick={() => setBatchN(n)}>{n}</button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
          {/* Model picker — text features show one list of 8 chat LLMs;
              the visual feature (image) shows the image model list. */}
          <div className="feat-model-wrap">
            <button
              type="button"
              className="model-pill"
              data-open={modelOpen}
              onClick={() => setModelOpen((v) => !v)}
            >
              <span className="brand-mark">{brandMark(currentModel.brand)}</span>
              <span>{currentModel.short}</span>
              {I.chev}
            </button>
            {modelOpen && (
              <div className="model-pop feat-model-pop">
                {group.kind === "text" ? (
                  <>
                    <div className="pop-header">{s.modelHeader}</div>
                    {group.models.map((m) => {
                      const lk = lockOf(m.id);
                      return (
                      <button
                        key={m.id}
                        type="button"
                        className="model-row"
                        data-active={model === m.id}
                        onClick={() => { if (lk.locked) { router.push(lk.href); return; } setModel(m.id); setModelOpen(false); }}
                        title={lk.locked ? lk.title : undefined}
                        style={lk.locked ? { opacity: 0.55 } : undefined}
                      >
                        <span className="brand-mark">{brandMark(m.brand)}</span>
                        <span className="col">
                          <span className="nm">{m.name}</span>
                        </span>
                        <span className="check">{lk.locked ? I.lock : I.check}</span>
                      </button>
                      );
                    })}
                  </>
                ) : (
                  <>
                    <div className="pop-header">{s.imageGroup}</div>
                    {group.image.map((m) => {
                      const lk = lockOf(m.id);
                      return (
                      <button
                        key={m.id}
                        type="button"
                        className="model-row"
                        data-active={model === m.id}
                        onClick={() => { if (lk.locked) { router.push(lk.href); return; } setModel(m.id); setModelOpen(false); }}
                        title={lk.locked ? lk.title : undefined}
                        style={lk.locked ? { opacity: 0.55 } : undefined}
                      >
                        <span className="brand-mark">{brandMark(m.brand)}</span>
                        <span className="col">
                          <span className="nm">{m.name}</span>
                        </span>
                        <span className="check">{lk.locked ? I.lock : I.check}</span>
                      </button>
                      );
                    })}
                  </>
                )}
              </div>
            )}
          </div>

            <button className="cmpr-icon" type="button" data-on={voice.listening} onClick={voice.toggle} aria-label={voice.listening ? s.voiceListening : s.voiceStart} title={voice.listening ? s.voiceListening : s.voiceStart}>{I.mic}</button>
            <button
              type="button"
              className="cmpr-icon cmpr-send"
              onClick={() => (sending ? stop() : send())}
              aria-label={sending ? s.stop : s.send}
              title={sending ? s.stop : s.send}
              disabled={!sending && value.trim() === ""}
              data-state={sending ? "sending" : value.trim() === "" ? "idle" : "ready"}
            >
              {sending ? I.stop : I.send}
            </button>
          </div>
          </div>
        </div>
      </div>
      {/* Starter chips sit BELOW the composer (under the input box). */}
      {!isChatting && emptyExs.length > 0 && (
        <div className="feat-empty-chips">
          {emptyExs.map((ex, i) => (
            <button
              key={i}
              type="button"
              className="feat-empty-chip"
              style={{ "--chip-i": i } as React.CSSProperties}
              onClick={() => {
                setValue(ex.prompt);
                requestAnimationFrame(() => {
                  const ta = taRef.current;
                  if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
                });
              }}
            >
              <span className="feat-empty-chip-emoji" aria-hidden="true">{ex.emoji}</span>
              <span className="feat-empty-chip-text" dir="auto">{ex.label}</span>
            </button>
          ))}
        </div>
      )}
      {lightbox && (
        <div
          className="media-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={lightbox.kind === "video"
            ? (locale === "ar" ? "عرض الفيديو" : "Video preview")
            : (locale === "ar" ? "عرض الصورة" : "Image preview")}
          onClick={() => setLightbox(null)}
        >
          <button
            type="button"
            className="media-lightbox-btn media-lightbox-close"
            aria-label={locale === "ar" ? "إغلاق" : "Close"}
            onClick={() => setLightbox(null)}
          >
            {I.x}
          </button>
          {lightbox.urls.length > 1 && (
            <button
              type="button"
              className="media-lightbox-btn media-lightbox-nav prev"
              aria-label={locale === "ar" ? "السابق" : "Previous"}
              onClick={(e) => { e.stopPropagation(); setLightbox((lb) => (lb ? { ...lb, i: (lb.i - 1 + lb.urls.length) % lb.urls.length } : lb)); }}
            >
              {locale === "ar" ? I.arrowR : I.arrowL}
            </button>
          )}
          {lightbox.kind === "video" ? (
            <video
              src={lightbox.urls[lightbox.i]}
              className="media-lightbox-img"
              controls
              autoPlay
              playsInline
              aria-label={locale === "ar" ? "فيديو مولّد" : "Generated video"}
              onClick={(e) => e.stopPropagation()}
            />
          ) : (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={lightbox.urls[lightbox.i]}
              alt={locale === "ar" ? "صورة مولّدة" : "Generated image"}
              className="media-lightbox-img"
              onClick={(e) => e.stopPropagation()}
            />
          )}
          {lightbox.urls.length > 1 && (
            <button
              type="button"
              className="media-lightbox-btn media-lightbox-nav next"
              aria-label={locale === "ar" ? "التالي" : "Next"}
              onClick={(e) => { e.stopPropagation(); setLightbox((lb) => (lb ? { ...lb, i: (lb.i + 1) % lb.urls.length } : lb)); }}
            >
              {locale === "ar" ? I.arrowL : I.arrowR}
            </button>
          )}
          <a
            className="media-lightbox-btn media-lightbox-dl"
            href={lightbox.urls[lightbox.i]}
            download
            aria-label={s.download}
            title={s.download}
            onClick={(e) => e.stopPropagation()}
          >
            {I.download}
          </a>
        </div>
      )}
    </div>
  );
}

// CSS aspect-ratio string for a generation aspect — used to size the loading
// skeleton + the video element so the transcript never reflows when media lands.
function aspectCss(a: VAspect): string {
  switch (a) {
    case "16:9": return "16 / 9";
    case "9:16": return "9 / 16";
    case "4:3":  return "4 / 3";
    case "3:4":  return "3 / 4";
    default:     return "1 / 1";
  }
}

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

// FeatureChatStatus — mirrors page.tsx's TranscriptStatus / SpaceChat's
// SpaceChatStatus: the ONE visually-hidden aria-live=polite region for this
// transcript, announcing only coarse phase changes instead of the old
// role=log/aria-live=polite on the transcript ancestor (see OUT-9).
function FeatureChatStatus({ messages, sending, locale }: { messages: Msg[]; sending: boolean; locale: Locale }) {
  const ar = locale === "ar";
  const last = messages[messages.length - 1];
  const phase: "idle" | "generating" = !sending
    ? "idle"
    : last && (last.role === "assistant" && last.content) ? "generating"
    : last && last.role === "loading" ? "generating"
    : "idle";
  const [announced, setAnnounced] = useState<string>("");
  const prevSending = useRef(sending);
  useEffect(() => {
    if (sending && !prevSending.current) {
      setAnnounced(ar ? "جارٍ الإنشاء…" : "Generating…");
    } else if (!sending && prevSending.current) {
      setAnnounced(ar ? "اكتمل" : "Complete");
    }
    prevSending.current = sending;
  }, [sending, ar]);
  const prevPhase = useRef(phase);
  useEffect(() => {
    if (phase === "generating" && prevPhase.current !== "generating" && sending) {
      setAnnounced(ar ? "جارٍ الإنشاء…" : "Generating…");
    }
    prevPhase.current = phase;
  }, [phase, sending, ar]);
  return (
    <div className="sr-only" role="status" aria-live="polite">
      {announced}
    </div>
  );
}

function Transcript({ messages, endRef, sending = false, onRegenerate, onRetry, onOpenLightbox }: {
  messages: Msg[];
  endRef: React.RefObject<HTMLDivElement>;
  sending?: boolean;
  onRegenerate: (turn: MediaTurn) => void;
  onRetry?: (prompt: string) => void;
  onOpenLightbox: (urls: string[], i: number, kind?: "image" | "video") => void;
}) {
  // `s` lives on FeatureChat's scope; read useUI here so Transcript is
  // self-contained (a loading row used to crash on a bare `s` reference).
  const { s, locale } = useUI();
  // The last assistant bubble is the one being streamed into while `sending`
  // (unless a loading row trails it). It's passed done={false} so a long answer
  // doesn't prematurely collapse into a report card mid-stream.
  const lastAssistantIdx = (() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "assistant") return i;
      if (messages[i].role === "loading") return -1;
    }
    return -1;
  })();
  return (
    <div className="transcript feat-transcript">
      <FeatureChatStatus messages={messages} sending={sending} locale={locale} />
      {messages.map((m, i) => {
        if (m.role === "loading") {
          // A media generation reserves its real footprint via an aspect-locked
          // shimmer skeleton so the transcript never jumps when the result lands.
          if (m.turn) {
            return (
              <div key={m.id} className="msg-row">
                <div className="msg msg-assistant msg-media">
                  <div className="msg-media-skeleton" data-kind={m.turn.mkind} style={{ aspectRatio: aspectCss(m.turn.aspect) }}>
                    <span className="msg-loading-dots" aria-label={s.generating}><span /><span /><span /></span>
                    {m.hint ? <span className="msg-loading-hint">{m.hint}</span> : null}
                  </div>
                </div>
              </div>
            );
          }
          return (
            <div key={m.id} className="msg msg-assistant msg-loading">
              <img src="/aiworkspace-icon.png" alt="" className="msg-loading-mark" width={40} height={40} aria-hidden="true" />
              <span className="msg-loading-dots" aria-label={s.generating}><span /><span /><span /></span>
              {m.hint ? <span className="msg-loading-hint">{m.hint}</span> : null}
            </div>
          );
        }
        if (m.role === "user") {
          return (
            <div key={m.id} className="msg-row msg-row-user">
              <UserBubble content={m.content} locale={locale} />
            </div>
          );
        }
        if (m.role === "media") {
          return <MediaResult key={m.id} msg={m} onRegenerate={onRegenerate} onOpenLightbox={onOpenLightbox} />;
        }
        if (m.role === "media-error") {
          return (
            <div key={m.id} className="msg-row">
              <div className="msg-media-error" role="alert">
                <span className="msg-media-error-ico" aria-hidden>{I.warn}</span>
                <span className="msg-media-error-txt">
                  {m.note ?? (locale === "ar" ? "فشل التوليد، قد تكون المشكلة مؤقتة." : "Generation failed. This may be temporary.")}
                </span>
                <button type="button" className="msg-media-retry" onClick={() => onRegenerate(m.turn)}>
                  {I.regen}<span>{locale === "ar" ? "إعادة المحاولة" : "Retry"}</span>
                </button>
              </div>
            </div>
          );
        }
        return (
          <React.Fragment key={m.id}>
            <AssistantMessage content={m.content} citations={m.citations} done={!(sending && i === lastAssistantIdx)} />
            {m.failed && onRetry ? (
              <button
                type="button"
                className="retry-btn"
                aria-label={s.retry}
                onClick={() => onRetry(m.failed!.prompt)}
              >
                <span aria-hidden="true">↻</span> {s.retry}
              </button>
            ) : null}
          </React.Fragment>
        );
      })}
      <div ref={endRef} aria-hidden="true" />
    </div>
  );
}

// One generated result: the media itself + a caption (model · settings) and a
// hover-reveal action bar (Download / Copy prompt / Regenerate / Open). Images
// open a lightbox on click instead of navigating to the raw URL.
function MediaResult({ msg, onRegenerate, onOpenLightbox }: {
  msg: Extract<Msg, { role: "media" }>;
  onRegenerate: (turn: MediaTurn) => void;
  onOpenLightbox: (urls: string[], i: number, kind?: "image" | "video") => void;
}) {
  const { s, locale } = useUI();
  const { turn, urls } = msg;
  const isVideo = turn.mkind === "video";
  const [copied, setCopied] = useState(false);
  const copyPrompt = () => {
    // The whole confirmation for this button is the icon flipping to a tick, so
    // a rejected clipboard write (no permission, or an insecure context) left
    // the user pressing a button that never acknowledged anything. Optional
    // chaining on `clipboard` means the promise can also be undefined outright,
    // which the old .catch could not see at all.
    const p = navigator.clipboard?.writeText(turn.prompt);
    const failed = () => toast.error(locale === "ar"
      ? "تعذّر النسخ إلى الحافظة."
      : "Couldn't copy to the clipboard.");
    if (!p) { failed(); return; }
    p.then(() => { setCopied(true); setTimeout(() => setCopied(false), 1400); }).catch(failed);
  };
  // Restored history rows carry no real model/specs (not persisted) — show an
  // accurate kind badge (derived from the saved #video hint) rather than a
  // guessed model + ratio, so nothing misleading appears.
  // Share/Remix: copy a deep link that opens this feature's composer prefilled
  // with the same prompt + settings (rides the existing ?prompt/?model/?aspect
  // prefill) — every generation becomes a shareable, remixable link.
  const tShare = locale === "ar" ? "نسخ رابط ريمكس" : "Copy remix link";
  const sharePrompt = () => {
    // The `video` feature route was removed from the frontend (absent from i18n
    // FEATURES and middleware FEATURE_PUBLIC), so a /features/video remix link
    // 404s. `image` is the only media-producing feature route left.
    const slug = "image";
    const q = new URLSearchParams({ prompt: turn.prompt, model: turn.model, aspect: turn.aspect });
    // Success already toasts; the failure was the silent half. Nothing else on
    // screen moves when this button is pressed, so a swallowed rejection meant
    // the user walked away believing a link was on their clipboard.
    const p = navigator.clipboard?.writeText(`${window.location.origin}/features/${slug}?${q.toString()}`);
    const failed = () => toast.error(locale === "ar"
      ? "تعذّر نسخ الرابط إلى الحافظة."
      : "Couldn't copy the link to the clipboard.");
    if (!p) { failed(); return; }
    p.then(() => toast.success(locale === "ar" ? "تم نسخ رابط الريمكس، ابعته لأي حد يجرّب نفس الوصف" : "Remix link copied. Send it to anyone to try this prompt"))
      .catch(failed);
  };
  const modelLabel = msg.restored
    ? (isVideo ? (locale === "ar" ? "فيديو" : "Video") : (locale === "ar" ? "صورة" : "Image"))
    : (findModelById(turn.model)?.short || turn.model);
  // isVideo is only ever true for a restored row (see the MediaTurn comment),
  // and restored rows always show "" here — so this can just read turn.aspect.
  const specs = msg.restored ? "" : turn.aspect;
  const tCopy = copied ? (locale === "ar" ? "تم النسخ" : "Copied") : (locale === "ar" ? "نسخ الوصف" : "Copy prompt");
  // For a restored history item the original settings weren't persisted —
  // Regenerate runs with the CURRENT composer defaults; say so in the label.
  const tRegen = msg.restored
    ? (locale === "ar" ? "إعادة التوليد بالإعدادات الحالية" : "Regenerate (current settings)")
    : (locale === "ar" ? "إعادة التوليد" : "Regenerate");
  const tOpen = isVideo
    ? (locale === "ar" ? "تكبير الفيديو" : "Open video")
    : (locale === "ar" ? "تكبير الصورة" : "Open image");
  const [broken, setBroken] = useState<Record<number, boolean>>({});
  return (
    <div className="msg-row">
      <div className="msg msg-assistant msg-media" dir="auto">
        {isVideo ? (
          <video
            src={urls[0]}
            className="msg-media-video"
            style={{ aspectRatio: aspectCss(turn.aspect) }}
            controls
            playsInline
            aria-label={locale === "ar" ? "فيديو مولّد" : "Generated video"}
          />
        ) : (
          <div className="media-grid" data-count={urls.length}>
            {urls.map((u, i) => (
              <button
                key={i}
                type="button"
                className="media-grid-item"
                onClick={() => onOpenLightbox(urls, i, "image")}
                aria-label={tOpen}
                title={tOpen}
              >
                {broken[i] ? (
                  <span className="msg-media-broken" role="img" aria-label={tOpen}>
                    {I.warn}
                    <span>{locale === "ar" ? "تعذّر تحميل الوسائط" : "Media unavailable"}</span>
                  </span>
                ) : (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={u}
                    alt={turn.prompt || (locale === "ar" ? "صورة مولّدة" : "Generated image")}
                    className="msg-media-img"
                    loading="lazy"
                    onError={() => setBroken((b) => ({ ...b, [i]: true }))}
                  />
                )}
                <span className="media-zoom" aria-hidden>{I.expand}</span>
              </button>
            ))}
          </div>
        )}
        <div className="msg-media-foot">
          <div className="msg-media-meta">
            <span className="msg-media-badge">{modelLabel}</span>
            <span className="msg-media-spec">{specs}</span>
          </div>
          <div className="msg-media-actions">
            {/* Same-origin proxy URL → no target="_blank", so the download
                attribute actually saves the file instead of opening a tab. */}
            <a className="msg-media-act" href={urls[0]} download aria-label={s.download} title={s.download}>{I.download}</a>
            <button type="button" className="msg-media-act" onClick={sharePrompt} aria-label={tShare} title={tShare}>{I.share}</button>
            <button type="button" className="msg-media-act" onClick={copyPrompt} aria-label={tCopy} title={tCopy} data-done={copied}>{copied ? I.check : I.copy}</button>
            {/* Regenerate re-triggers GENERATION, which no longer exists for
                video — a restored video row can only be viewed/downloaded/
                shared, never re-run. Image rows keep the button. */}
            {!isVideo && (
              <button type="button" className="msg-media-act" onClick={() => onRegenerate(turn)} aria-label={tRegen} title={tRegen}>{I.regen}</button>
            )}
            <button type="button" className="msg-media-act" onClick={() => onOpenLightbox(urls, 0, isVideo ? "video" : "image")} aria-label={tOpen} title={tOpen}>{I.expand}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
