"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useUI } from "../lib/ui-context";
import { useAuth } from "../lib/auth-context";
import { media as mediaApi, presentations as deckApi, type MediaAsset, type DeckListItem } from "../lib/api";
import { toast } from "sonner";
import { I, FEATURE_ICONS } from "../icons";
import { Lightbox } from "./Lightbox";
import { AudioRow } from "./AudioRow";
import GallerySkeleton from "./GallerySkeleton";
import "../dashboard.css";
import "./gallery.css";

// Library: the user's durable home for everything they generate. Premium
// media-library surface: searchable, sortable, uniform-tile grid with hover
// scrim + actions, lightbox with info panel, rich audio rows, multi-select
// with bulk delete, and an optimistic delete with a real Undo window (the
// network call is deferred until the toast times out).
type LibTab = "files" | "images" | "videos" | "audio" | "presentations";
// Audio is intentionally NOT in the visible tab list (removed from the Library UI);
// the "audio" union member + its dead render branches are kept harmless so a stale
// ?tab=audio link simply falls back to the default tab.
const TAB_IDS: LibTab[] = ["files", "images", "videos", "presentations"];

// Arabic count phrase with correct number agreement: singular, dual,
// 3-10 plural, 11+ singular tamyiz.
function arCount(n: number, forms: { one: string; two: string; few: string; many: string }): string {
  if (n === 1) return forms.one;
  if (n === 2) return forms.two;
  if (n >= 3 && n <= 10) return `${n} ${forms.few}`;
  return `${n} ${forms.many}`;
}

function timeAgo(iso: string, ar: boolean): string {
  const t = new Date(iso).getTime();
  if (isNaN(t)) return "";
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 3600) { const m = Math.max(1, Math.floor(s / 60)); return ar ? arCount(m, { one: "دقيقة", two: "دقيقتان", few: "دقائق", many: "دقيقة" }) : `${m}m`; }
  if (s < 86400) { const h = Math.floor(s / 3600); return ar ? arCount(h, { one: "ساعة", two: "ساعتان", few: "ساعات", many: "ساعة" }) : `${h}h`; }
  if (s < 86400 * 7) { const d = Math.floor(s / 86400); return ar ? (d === 1 ? "أمس" : arCount(d, { one: "يوم", two: "يومان", few: "أيام", many: "يومًا" })) : `${d}d`; }
  const w = Math.floor(s / (86400 * 7));
  if (w < 5) return ar ? arCount(w, { one: "أسبوع", two: "أسبوعان", few: "أسابيع", many: "أسبوعًا" }) : `${w}w`;
  const mo = Math.floor(s / (86400 * 30));
  return ar ? arCount(mo, { one: "شهر", two: "شهران", few: "أشهر", many: "شهرًا" }) : `${mo}mo`;
}

const UNDO_MS = 6000;

// Local theme → swatch map for the Library deck covers, so a deck card renders a
// miniature themed cover (matching the studio's picker chips) instead of a flat
// generic icon. Kept as a small local copy — the studio owns the canonical
// THEME_PREVIEW and must not be edited from here (avoids a cross-file import that
// would pull the heavy studio chunk into the gallery bundle). Unknown themes fall
// back to the neutral panel look via `?.`.
// `dark` mirrors the studio's luminance test on the theme's base color so the
// mini-cover title picks a legible ink (light title on dark themes, dark on light).
const DECK_COVER: Record<string, { bg: string; bar: string; dark: boolean }> = {
  commons:      { bg: "linear-gradient(160deg,#fbfaf7,#f2f0e8)", bar: "#1f7a4d", dark: false },
  gamma:        { bg: "linear-gradient(160deg,#ffffff,#faf5f2)", bar: "#e0512f", dark: false },
  sage:         { bg: "linear-gradient(160deg,#f4f7f2,#e7efe5)", bar: "#2f7d5a", dark: false },
  ledger:       { bg: "linear-gradient(160deg,#faf8f3,#efe9dd)", bar: "#33597f", dark: false },
  editorial:    { bg: "linear-gradient(160deg,#fffdf8,#f4ece0)", bar: "#9a3b32", dark: false },
  slate:        { bg: "linear-gradient(150deg,#0d1b2a,#16304a)", bar: "#5fa8e0", dark: true },
  aurora:       { bg: "linear-gradient(135deg,#14101f,#251643)", bar: "#a78bfa", dark: true },
  midnight:     { bg: "linear-gradient(150deg,#07101f,#0c2347)", bar: "#4fa3ff", dark: true },
  forest:       { bg: "linear-gradient(150deg,#0c1812,#143024)", bar: "#4ade80", dark: true },
  noir:         { bg: "#0c0c0e", bar: "#f5f5f5", dark: true },
  pearl:        { bg: "linear-gradient(165deg,#ffffff,#f3f1ee)", bar: "#9b8ba6", dark: false },
  vortex:       { bg: "linear-gradient(150deg,#0a0d18,#121a30 55%,#1a2348)", bar: "#6d8bff", dark: true },
  clementa:     { bg: "linear-gradient(165deg,#ffffff,#fff3e8)", bar: "#f07a1e", dark: false },
  stratos:      { bg: "linear-gradient(150deg,#0e151d,#16222e 55%,#1c2e3c)", bar: "#7fb3d5", dark: true },
  nova:         { bg: "linear-gradient(150deg,#120b0e,#1f1115 55%,#2c1620)", bar: "#ff5b8a", dark: true },
  twilight:     { bg: "linear-gradient(150deg,#14101f,#1f1834 55%,#2a2150)", bar: "#9a7bf0", dark: true },
  "coral-glow": { bg: "linear-gradient(165deg,#ffffff,#fff1ee)", bar: "#ff6b5e", dark: false },
  mercury:      { bg: "linear-gradient(165deg,#ffffff,#eef0f3)", bar: "#5b7184", dark: false },
  ashrose:      { bg: "linear-gradient(165deg,#ffffff,#f6eeee)", bar: "#b07882", dark: false },
  spectrum:     { bg: "linear-gradient(150deg,#120c1a,#131a2e 50%,#0e2422)", bar: "#3fd6c9", dark: true },
};

// `onlyOverride` lets a feature page embed the Library as a scoped view (keeping
// the feature sidebar) instead of navigating to the standalone /gallery route.
// Exposed as a named component; the default export below is the prop-less page
// (Next's PageProps type check rejects extra props on a route's default export).
export function GalleryView({ onlyOverride }: { onlyOverride?: "images" | "videos" } = {}) {
  const { s, locale } = useUI();
  const ar = locale === "ar";
  const loadFailedMsg = ar ? "تعذّر تحميل مكتبتك." : "Couldn't load your library.";
  const { user, loading: authLoading } = useAuth();
  const [items, setItems] = useState<MediaAsset[]>([]);
  const [loading, setLoading] = useState(true);
  // Distinguish a failed load (network/5xx/expired session) from a genuinely
  // empty library so a failure doesn't masquerade as "your canvas is empty".
  // `reloadKey` re-runs both load effects when the user hits Retry.
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  // Presentations tab shows the actual DECK FILES (not the generated images that
  // went into them), loaded from the presentations API and downloadable as
  // PowerPoint / Markdown (PDF export, which needs rendered slides, lives in the
  // studio — the card opens it there).
  const [decks, setDecks] = useState<DeckListItem[]>([]);
  const [decksLoading, setDecksLoading] = useState(true);
  const [deckBusy, setDeckBusy] = useState("");
  // Initialized to a fixed tab so SSR and first client render agree (reading
  // location.search in the initializer caused a hydration mismatch on shared
  // ?tab= links); the mount effect below adopts the query value.
  const [tab, setTab] = useState<LibTab>("images");
  // `?only=images|videos` (images: set by the Image feature sidebar; videos:
  // reachable only via a direct link/bookmark now that video generation — and
  // its feature sidebar — is gone, but still a valid way to view past videos)
  // pins a single media kind and hides the tab bar — a focused, chromeless
  // feature library.
  const [only, setOnly] = useState<"images" | "videos" | null>(null);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"new" | "old">("new");
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkArm, setBulkArm] = useState(false);
  const [lightbox, setLightboxState] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState("");
  // Deferred-commit delete: assets leave `items` immediately; the DELETE call
  // fires only when the undo window lapses. Single slot: a new deletion
  // commits the previous one first. `seq` remounts the toast so its countdown
  // bar restarts per batch.
  const [pendingDel, setPendingDel] = useState<{ assets: { a: MediaAsset; idx: number }[]; seq: number } | null>(null);
  const pendingRef = useRef<{ assets: { a: MediaAsset; idx: number }[]; timer: ReturnType<typeof setTimeout> } | null>(null);
  const delSeqRef = useRef(0);
  // Mirror of items for event handlers, so deleteAssets stays pure + stable.
  const itemsRef = useRef<MediaAsset[]>([]);
  useEffect(() => { itemsRef.current = items; }, [items]);

  // Shared audio engine: one element, one playing row at a time.
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [audioState, setAudioState] = useState<{ id: string; t: number; dur: number; playing: boolean }>({ id: "", t: 0, dur: 0, playing: false });
  const audioStateRef = useRef(audioState);
  useEffect(() => { audioStateRef.current = audioState; }, [audioState]);

  // Hover video preview: one playing tile, started after a hover-intent delay,
  // skipped entirely under prefers-reduced-motion.
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const playingTile = useRef<HTMLVideoElement | null>(null);
  useEffect(() => () => { if (hoverTimer.current) clearTimeout(hoverTimer.current); }, []);

  // Adopt ?only= (feature-scoped, chromeless) or ?tab= from the URL on mount.
  // Declared BEFORE the writer effect so the first writer run cannot strip the
  // param before it is read. `only` wins and forces its tab.
  useEffect(() => {
    if (onlyOverride === "images" || onlyOverride === "videos") { setOnly(onlyOverride); setTab(onlyOverride); return; }
    const sp = new URLSearchParams(window.location.search);
    const o = sp.get("only");
    if (o === "images" || o === "videos") { setOnly(o); setTab(o); return; }
    const q = sp.get("tab");
    if ((TAB_IDS as string[]).includes(q || "")) setTab(q as LibTab);
  }, [onlyOverride]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) { setItems([]); setLoading(false); return; }
    let cancelled = false;
    setLoading(true);
    setLoadError(false);
    mediaApi.gallery()
      .then((rows) => { if (!cancelled) setItems(rows); })
      .catch(() => { if (!cancelled) setLoadError(true); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [authLoading, user, reloadKey]);

  // Load the user's presentation decks (the Presentations tab's data source).
  useEffect(() => {
    if (authLoading) return;
    if (!user) { setDecks([]); setDecksLoading(false); return; }
    let cancelled = false;
    setDecksLoading(true);
    // listAll, not list: the gallery filters and sorts this array client-side,
    // so a first-page-only fetch silently drops the user's oldest decks from
    // every view and every count.
    deckApi.listAll()
      .then((rows) => { if (!cancelled) setDecks(rows); })
      .catch(() => { if (!cancelled) setLoadError(true); })
      .finally(() => { if (!cancelled) setDecksLoading(false); });
    return () => { cancelled = true; };
  }, [authLoading, user, reloadKey]);

  // Keep ?tab= shareable without a router dependency. In `only` mode we leave
  // the URL alone (the ?only= param is the source of truth and the tab bar is
  // hidden, so there's no tab to persist).
  useEffect(() => {
    if (typeof window === "undefined" || only) return;
    const u = new URL(window.location.href);
    if (tab === "images") u.searchParams.delete("tab"); else u.searchParams.set("tab", tab);
    window.history.replaceState(null, "", u.toString());
  }, [tab, only]);

  const commitPending = useCallback(() => {
    const p = pendingRef.current;
    if (!p) return;
    clearTimeout(p.timer);
    pendingRef.current = null;
    setPendingDel(null);
    Promise.allSettled(p.assets.map(({ a }) => mediaApi.remove(a.id))).then((res) => {
      const failed = p.assets.filter((_, i) => res[i].status === "rejected");
      if (failed.length > 0) {
        setItems((cur) => {
          const next = [...cur];
          for (const { a, idx } of failed) next.splice(Math.min(idx, next.length), 0, a);
          return next;
        });
        // A restore the user did not ask for must be explained. The undo bar has
        // already said "Deleted" and the tiles are gone; putting them back with
        // no word reads as a UI glitch rather than as a delete the server
        // refused, and this is the ONLY place the user can learn the difference.
        // Fired from the promise callback, never from the updater above, so
        // StrictMode's double-invoke can't produce two toasts.
        // The success path stays silent on purpose: the undo bar already
        // confirmed the deletion, and a second toast 6s later for the same
        // click is noise.
        toast.error(
          failed.length === 1
            ? (ar ? "تعذّر حذف العنصر، فأعدناه إلى مكتبتك." : "Couldn't delete that item — it's back in your library.")
            // Phrased so the count leads and nothing refers back to it: a
            // pronoun would have to agree with dual vs plural separately, and
            // arCount already carries the singular/dual/3-10/11+ agreement.
            : ar
              ? `تعذّر الحذف — أعدنا ${arCount(failed.length, { one: "عنصرًا", two: "عنصرين", few: "عناصر", many: "عنصرًا" })} إلى مكتبتك.`
              : `Couldn't delete ${failed.length} items — they're back in your library.`,
        );
      }
    });
  }, [ar]);

  // Flush a pending deletion if the user leaves mid-window. Builds the DELETE
  // URL from the id (matching mediaApi.remove) rather than trusting a.url.
  //
  // Deliberately NOT notified, either way. A keepalive request outlives the
  // document precisely so its result lands nowhere: by the time the server
  // answers there is no React tree, no Toaster and often no page left to draw
  // on, and deferring the news to the next visit would mean a toast about a
  // click from another session — which the user cannot connect to anything and
  // cannot act on. The honest fallback is the list itself: the next load reads
  // the server, so an asset whose flushed DELETE failed simply comes back as a
  // normal row.
  useEffect(() => {
    function flush() {
      const p = pendingRef.current;
      if (!p) return;
      clearTimeout(p.timer);
      pendingRef.current = null;
      for (const { a } of p.assets) {
        try { fetch(`/api/backend/api/media/${encodeURIComponent(a.id)}`, { method: "DELETE", credentials: "include", keepalive: true }); } catch { /* ignore */ }
      }
    }
    window.addEventListener("pagehide", flush);
    return () => { window.removeEventListener("pagehide", flush); flush(); };
  }, []);

  // Pure event-handler delete: all side effects happen OUTSIDE the setItems
  // updater (StrictMode double-invokes updaters), reading the current list
  // from itemsRef.
  const deleteAssets = useCallback((assets: MediaAsset[]) => {
    if (assets.length === 0) return;
    commitPending();
    const cur = itemsRef.current;
    const withIdx = assets
      .map((a) => ({ a, idx: cur.findIndex((x) => x.id === a.id) }))
      .filter((e) => e.idx >= 0)
      .sort((x, y) => x.idx - y.idx);
    if (withIdx.length === 0) return;
    const ids = new Set(withIdx.map((e) => e.a.id));
    // Stop the shared audio engine if the loaded track is being deleted.
    if (ids.has(audioStateRef.current.id)) {
      audioRef.current?.pause();
      audioRef.current?.removeAttribute("src");
      setAudioState({ id: "", t: 0, dur: 0, playing: false });
    }
    const timer = setTimeout(commitPending, UNDO_MS);
    pendingRef.current = { assets: withIdx, timer };
    delSeqRef.current += 1;
    setPendingDel({ assets: withIdx, seq: delSeqRef.current });
    setItems((c) => c.filter((a) => !ids.has(a.id)));
    setSelected(new Set());
    setSelectMode(false);
    setBulkArm(false);
  }, [commitPending]);

  function undoDelete() {
    const p = pendingRef.current;
    if (!p) return;
    clearTimeout(p.timer);
    pendingRef.current = null;
    setPendingDel(null);
    setItems((cur) => {
      const next = [...cur];
      for (const { a, idx } of p.assets) next.splice(Math.min(idx, next.length), 0, a);
      return next;
    });
  }

  // Search filters BEFORE tab partitioning so the tab counts follow the query.
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let arr = items;
    if (q) arr = arr.filter((a) => (a.prompt + " " + a.model).toLowerCase().includes(q));
    const dir = sort === "new" ? -1 : 1;
    return [...arr].sort((x, y) => (x.createdAt < y.createdAt ? dir : x.createdAt > y.createdAt ? -dir : 0));
  }, [items, query, sort]);

  const byTab = useMemo(() => ({
    files: [] as MediaAsset[],
    images: filtered.filter((a) => a.kind === "image" && a.feature !== "presentation"),
    videos: filtered.filter((a) => a.kind === "video"),
    audio: filtered.filter((a) => a.kind === "audio"),
    presentations: filtered.filter((a) => a.kind === "image" && a.feature === "presentation"),
  }), [filtered]);

  // Decks for the Presentations tab — searched by title, sorted like the media.
  const decksFiltered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let arr = decks;
    if (q) arr = arr.filter((d) => (d.title || "").toLowerCase().includes(q));
    const dir = sort === "new" ? -1 : 1;
    return [...arr].sort((x, y) => (x.createdAt < y.createdAt ? dir : x.createdAt > y.createdAt ? -dir : 0));
  }, [decks, query, sort]);

  const visible = byTab[tab];
  // Videos are 16:9; deck cards have their own layout (not the media grid).
  const wide = tab === "videos";

  // Lazy <video> sources: one IntersectionObserver hands data-src → src so a
  // large grid doesn't fire hundreds of metadata range requests on mount.
  // Re-runs only when the rendered tile set can change.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        const v = en.target as HTMLVideoElement;
        const src = v.dataset.src;
        if (src && !v.src) { v.preload = "metadata"; v.src = src; }
        io.unobserve(v);
      }
    }, { rootMargin: "400px" });
    document.querySelectorAll<HTMLVideoElement>(".lib-media[data-src]").forEach((v) => { if (!v.src) io.observe(v); });
    return () => io.disconnect();
  }, [loading, tab, visible]);

  // Esc exits select mode (the lightbox handles its own Esc).
  useEffect(() => {
    if (!selectMode || lightbox !== null) return;
    function onKey(e: KeyboardEvent) { if (e.key === "Escape") { setSelectMode(false); setSelected(new Set()); setBulkArm(false); } }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectMode, lightbox]);

  function toggleSelect(id: string) {
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
    setSelectMode(true);
  }

  function ensureAudio(): HTMLAudioElement {
    if (!audioRef.current) {
      const el = new Audio();
      el.addEventListener("timeupdate", () => setAudioState((st) => ({ ...st, t: el.currentTime })));
      el.addEventListener("loadedmetadata", () => setAudioState((st) => ({ ...st, dur: el.duration || 0 })));
      el.addEventListener("ended", () => setAudioState((st) => ({ ...st, playing: false, t: 0 })));
      audioRef.current = el;
    }
    return audioRef.current;
  }
  useEffect(() => () => { const el = audioRef.current; el?.pause(); if (el) { el.src = ""; el.load(); } }, []);

  function toggleAudio(a: MediaAsset) {
    const el = ensureAudio();
    if (audioState.id === a.id && audioState.playing) {
      el.pause();
      setAudioState((st) => ({ ...st, playing: false }));
      return;
    }
    if (audioState.id !== a.id) {
      el.src = a.url;
      setAudioState({ id: a.id, t: 0, dur: 0, playing: true });
    } else {
      setAudioState((st) => ({ ...st, playing: true }));
    }
    el.play().catch(() => setAudioState((st) => ({ ...st, playing: false })));
  }

  function hoverPlay(e: React.MouseEvent<HTMLVideoElement>) {
    const v = e.currentTarget;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => {
      if (!v.isConnected) return;
      if (playingTile.current && playingTile.current !== v) {
        playingTile.current.pause();
        playingTile.current.currentTime = 0;
      }
      playingTile.current = v;
      v.muted = true; v.loop = true;
      v.play().catch(() => {});
    }, 150);
  }
  function hoverStop(e: React.MouseEvent<HTMLVideoElement>) {
    if (hoverTimer.current) { clearTimeout(hoverTimer.current); hoverTimer.current = null; }
    const v = e.currentTarget;
    v.pause(); v.currentTime = 0;
    if (playingTile.current === v) playingTile.current = null;
  }

  async function copyPrompt(a: MediaAsset) {
    // Success is the tick swapped onto the button, so it needs no toast. A
    // clipboard rejection (insecure context, permission denied) left the icon
    // unchanged and said nothing at all — indistinguishable from a dead button.
    try { await navigator.clipboard.writeText(a.prompt || ""); setCopiedId(a.id); setTimeout(() => setCopiedId(""), 1400); } catch {
      toast.error(ar ? "تعذّر النسخ إلى الحافظة." : "Couldn't copy to the clipboard.");
    }
  }

  // Download a deck as a file. PowerPoint + Markdown build straight from the deck
  // data; PDF renders the slides OFF-SCREEN (deckPdf) so it works right here in the
  // Library without opening the studio. All heavy libs are dynamic-imported only
  // on click. `deckBusy` is "<id>:<fmt>" so the clicked button shows the spinner.
  async function downloadDeck(id: string, fmt: "pptx" | "pdf" | "md") {
    if (deckBusy) return;
    setDeckBusy(`${id}:${fmt}`);
    try {
      const deck = await deckApi.get(id);
      if (fmt === "pdf") {
        const { downloadDeckPdf } = await import("../features/[slug]/deckPdf");
        await downloadDeckPdf(deck);
      } else {
        const mod = await import("../features/[slug]/deckExport");
        if (fmt === "pptx") await mod.downloadPptx(deck);
        else mod.downloadMarkdown(deck);
      }
    } catch {
      toast.error(ar ? "تعذّر تنزيل الملف." : "Couldn't download the file.");
    } finally {
      setDeckBusy("");
    }
  }
  // Optimistic remove + a 6s Undo window — mirrors the studio's removeDeck and the
  // media-delete flow above so one stray trash click in the Library can't destroy a
  // whole deck. The deck leaves the list immediately; the DELETE call is deferred
  // until the toast times out, and rolls back the row if the network call fails.
  function deleteDeck(id: string) {
    const idx = decks.findIndex((d) => d.id === id);
    if (idx < 0) return;
    const row = decks[idx];
    setDecks((cur) => cur.filter((d) => d.id !== id));
    let undone = false;
    // Re-insert THIS row at THIS index, rather than restoring a whole-list
    // snapshot taken at click time: two deletes inside one 6s window would
    // otherwise have the first rollback resurrect the second deck, leaving a
    // card on screen for a deck that is already gone server-side.
    const restore = () => setDecks((cur) => {
      const next = [...cur];
      next.splice(Math.min(idx, next.length), 0, row);
      return next;
    });
    const t = setTimeout(() => {
      if (undone) return;
      deckApi.remove(id).catch(() => {
        restore();
        // Same contract as the media rollback above: the card reappearing is
        // not self-explanatory, so it arrives with the reason.
        toast.error(ar ? "تعذّر حذف العرض، فأعدناه إلى مكتبتك." : "Couldn't delete the presentation — it's back in your library.");
      });
    }, UNDO_MS);
    // Confirms the action and carries the recovery, which the vanished card
    // cannot: the DELETE has not been sent yet and Undo still works.
    toast.success(ar ? "تم حذف العرض" : "Presentation deleted", {
      action: {
        label: ar ? "تراجع" : "Undo",
        onClick: () => { undone = true; clearTimeout(t); restore(); },
      },
      duration: UNDO_MS,
    });
  }

  // WOW-19 — per-tab hue so the tab bar stops reading as one flavourless
  // indigo row; matches the per-tab empty-state hues already defined below.
  const TABS: Array<{ id: LibTab; label: string; icon: React.ReactNode; hue: string }> = [
    { id: "files", label: ar ? "الملفات" : "Files", icon: I.folder, hue: "indigo" },
    { id: "images", label: ar ? "الصور" : "Images", icon: FEATURE_ICONS.image, hue: "fuchsia" },
    { id: "videos", label: ar ? "الفيديوهات" : "Videos", icon: FEATURE_ICONS.video, hue: "purple" },
    { id: "presentations", label: ar ? "العروض التقديمية" : "Presentations", icon: FEATURE_ICONS.presentation, hue: "orange" },
  ];

  // Roving arrow-key navigation for the tab bar (mirrored under RTL).
  function onTablistKey(e: React.KeyboardEvent<HTMLDivElement>) {
    const idx = TAB_IDS.indexOf(tab);
    let nextIdx = -1;
    if (e.key === (ar ? "ArrowLeft" : "ArrowRight")) nextIdx = (idx + 1) % TAB_IDS.length;
    else if (e.key === (ar ? "ArrowRight" : "ArrowLeft")) nextIdx = (idx - 1 + TAB_IDS.length) % TAB_IDS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = TAB_IDS.length - 1;
    if (nextIdx < 0) return;
    e.preventDefault();
    setTab(TAB_IDS[nextIdx]);
    // Clear selection when switching tabs (mirror the tab onClick handler),
    // else a stale cross-tab selection could bulk-delete assets not visible
    // in the new tab.
    setSelectMode(false); setSelected(new Set()); setBulkArm(false);
    const btn = e.currentTarget.querySelectorAll<HTMLButtonElement>(".lib-tab")[nextIdx];
    btn?.focus();
  }

  if (authLoading) {
    // Pass the tab through: the skeleton draws a different body per tab (a 4/3
    // deck grid, audio rows, an empty state for files, wide video tiles), and
    // without it every tab got the images shape. `tab` is already correct here —
    // it is adopted from ?tab= / ?only= in the mount effect, which runs well
    // before authLoading clears on the /me round-trip.
    return <GallerySkeleton hideTabs={!!onlyOverride} tab={tab} />;
  }
  if (!user) {
    return (
      <div className="lib-page">
        <div className="lib-empty">
          <span className="lib-empty-ico">{I.gallery}</span>
          <span className="lib-empty-title">{s.galleryTitle}</span>
          <p className="lib-empty-sub">{ar ? "سجّل الدخول لعرض كل ما أنشأته من صور وفيديو وصوت." : "Sign in to view everything you have generated."}</p>
          <Link href="/login" className="lib-empty-cta">{ar ? "تسجيل الدخول" : "Sign in"}</Link>
        </div>
      </div>
    );
  }

  // Per-tab empty states: hue, icon, copy, CTA. href/cta are optional — the
  // videos tab has none, since there is no page left that can generate one
  // (video generation was removed; this tab only ever shows PAST videos).
  const emptyFor: Record<LibTab, { hue: string; icon: React.ReactNode; title: string; sub: string; href?: string; cta?: string; ghost?: boolean }> = {
    files: {
      hue: "", icon: I.folder,
      title: ar ? "الملفات تعيش داخل مشاريعك" : "Files live inside your Projects",
      sub: ar ? "الملفات التي ترفقها بميزة أو مشروع تُدار من هناك." : "Files you attach to a feature or Project are managed there.",
      href: "/projects", cta: ar ? "افتح المشاريع" : "Open Projects", ghost: true,
    },
    images: {
      hue: "fuchsia", icon: FEATURE_ICONS.image,
      title: ar ? "لوحتك فارغة" : "Your canvas is empty",
      sub: ar ? "كل ما تولّده من صور يُحفظ هنا دائمًا." : "Everything you generate lands here, forever.",
      href: "/features/image", cta: ar ? "أنشئ صورة" : "Create an image",
    },
    videos: {
      hue: "purple", icon: FEATURE_ICONS.video,
      title: ar ? "لا فيديوهات بعد" : "No videos yet",
      sub: ar ? "الفيديوهات التي أنشأتها سابقًا تظهر هنا." : "Videos you've generated in the past show up here.",
      // No href/cta: video generation was removed, so there is nowhere left
      // to send a "create one" click.
    },
    audio: {
      hue: "green", icon: FEATURE_ICONS.video,
      title: ar ? "لا صوتيات بعد" : "No audio yet",
      sub: ar ? "الموسيقى التي ترفعها تظهر هنا." : "Music you upload shows up here.",
      href: "/features/image", cta: ar ? "ابدأ الإنشاء" : "Start creating",
    },
    presentations: {
      hue: "orange", icon: FEATURE_ICONS.presentation,
      title: ar ? "لا عروض تقديمية بعد" : "No presentations yet",
      sub: ar ? "أنشئ أول شريحة وستجدها هنا." : "Create your first slide and it will be saved here.",
      href: "/features/presentation", cta: ar ? "أنشئ عرضًا" : "Create a presentation",
    },
  };

  const lightboxItems = tab === "audio" || tab === "files" || tab === "presentations" ? [] : visible;
  const emp = emptyFor[tab];
  const hueStyle = emp.hue
    ? ({ "--hue": `var(--${emp.hue})`, "--hue-soft": `var(--${emp.hue}-soft)`, "--hue-line": `var(--${emp.hue}-line)` } as React.CSSProperties)
    : undefined;

  return (
    <div className="lib-page">
      <div className="lib-head">
        <div className="lib-title-row">
          <h1>{s.galleryTitle}</h1>
          {items.length > 0 && (
            <span className="lib-total">
              {ar ? arCount(items.length, { one: "عنصر واحد", two: "عنصران", few: "عناصر", many: "عنصرًا" }) : `${items.length} items`}
            </span>
          )}
        </div>
        <div className="lib-toolbar">
          <div className="lib-search">
            <span className="lib-search-ico" aria-hidden="true">{I.search}</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={ar ? "ابحث في الأوامر…" : "Search prompts…"}
              aria-label={ar ? "بحث" : "Search"}
            />
            {query && (
              <button type="button" className="lib-search-clear" aria-label={ar ? "مسح البحث" : "Clear search"} onClick={() => setQuery("")}>
                {I.x}
              </button>
            )}
          </div>
          <div className="lib-sort" role="group" aria-label={ar ? "الترتيب" : "Sort"}>
            <button type="button" data-active={sort === "new"} onClick={() => setSort("new")}>{ar ? "الأحدث" : "Newest"}</button>
            <button type="button" data-active={sort === "old"} onClick={() => setSort("old")}>{ar ? "الأقدم" : "Oldest"}</button>
          </div>
          {tab !== "files" && tab !== "presentations" && visible.length > 0 && (
            <button
              type="button"
              className="lib-select-btn"
              data-on={selectMode || undefined}
              onClick={() => { setSelectMode((v) => !v); setSelected(new Set()); setBulkArm(false); }}
            >
              {selectMode ? (ar ? "إلغاء" : "Cancel") : ar ? "تحديد" : "Select"}
            </button>
          )}
        </div>
      </div>

      {!only && (
      <div className="lib-tabs" role="tablist" aria-label={s.galleryTitle} onKeyDown={onTablistKey}>
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            tabIndex={tab === t.id ? 0 : -1}
            className="lib-tab"
            data-active={tab === t.id}
            style={{ "--tab-hue": `var(--${t.hue})`, "--tab-soft": `var(--${t.hue}-soft)`, "--tab-line": `var(--${t.hue}-line)` } as React.CSSProperties}
            onClick={() => { setTab(t.id); setSelectMode(false); setSelected(new Set()); setBulkArm(false); }}
          >
            <span className="lib-tab-ico" aria-hidden="true">{t.icon}</span>
            {t.label}
            {t.id !== "files" && <span className="lib-tab-count">{t.id === "presentations" ? decksFiltered.length : byTab[t.id].length}</span>}
          </button>
        ))}
      </div>
      )}

      {tab === "presentations" ? (
        // The Presentations tab shows the actual DECK FILES (not the images that
        // went into them): each opens in the studio + downloads as .pptx / .md.
        decksLoading ? (
          <div className="lib-deck-grid">{Array.from({ length: 6 }, (_, i) => <div key={i} className="lib-skel lib-deck-skel" />)}</div>
        ) : decksFiltered.length === 0 ? (
          loadError && !query.trim() ? (
            <div className="lib-empty">
              <span className="lib-empty-ico">{I.gallery}</span>
              <span className="lib-empty-title">{loadFailedMsg}</span>
              <p className="lib-empty-sub">{ar ? "تحقّق من اتصالك ثم أعد المحاولة." : "Check your connection and try again."}</p>
              <button type="button" className="lib-empty-cta" onClick={() => setReloadKey((k) => k + 1)}>{s.retry}</button>
            </div>
          ) : query.trim() ? (
            <div className="lib-noresults">
              {ar ? <>لا نتائج عن &laquo;{query.trim()}&raquo;. </> : <>No results for &ldquo;{query.trim()}&rdquo;. </>}
              <button type="button" onClick={() => setQuery("")}>{ar ? "امسح البحث" : "Clear search"}</button>
            </div>
          ) : (
            <div className="lib-empty" style={hueStyle}>
              <span className="lib-empty-ico">{emp.icon}</span>
              <span className="lib-empty-title">{emp.title}</span>
              <p className="lib-empty-sub">{emp.sub}</p>
              {emp.href && emp.cta && <Link href={emp.href} className="lib-empty-cta">{emp.cta}</Link>}
            </div>
          )
        ) : (
          <div className="lib-deck-grid" key="presentations">
            {decksFiltered.map((d) => (
              <div key={d.id} className="lib-deck-card">
                <Link
                  href={`/features/presentation?deck=${encodeURIComponent(d.id)}`}
                  className="lib-deck-open"
                  aria-label={`${ar ? "افتح العرض" : "Open presentation"}: ${d.title || (ar ? "بدون عنوان" : "Untitled")}`}
                >
                  {DECK_COVER[d.theme] ? (
                    // Miniature themed cover matching the studio's picker chips —
                    // full-fidelity SlideView would pull the heavy studio chunk into
                    // the gallery bundle, so we render the swatch + title instead.
                    <span className="lib-deck-cover lib-deck-cover-themed" style={{ background: DECK_COVER[d.theme].bg }} aria-hidden="true">
                      <span className="lib-deck-cover-bar" style={{ background: DECK_COVER[d.theme].bar }} />
                      <span className="lib-deck-cover-title" dir="auto" style={{ color: DECK_COVER[d.theme].dark ? "#fff" : "#1a1a1f" }}>{d.title || (ar ? "بدون عنوان" : "Untitled")}</span>
                    </span>
                  ) : (
                    <span className="lib-deck-cover" aria-hidden="true">{FEATURE_ICONS.presentation}</span>
                  )}
                  <span className="lib-deck-body">
                    <span className="lib-deck-title" dir="auto">{d.title || (ar ? "عرض بدون عنوان" : "Untitled presentation")}</span>
                    <span className="lib-deck-meta">
                      {ar ? `${d.slideCount} شريحة` : `${d.slideCount} ${d.slideCount === 1 ? "slide" : "slides"}`} · {timeAgo(d.createdAt, ar)}
                    </span>
                  </span>
                </Link>
                <div className="lib-deck-foot">
                  {(["pptx", "pdf", "md"] as const).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      className="lib-deck-dl"
                      disabled={deckBusy.startsWith(`${d.id}:`)}
                      title={fmt === "pptx" ? "PowerPoint (.pptx)" : fmt === "pdf" ? "PDF (.pdf)" : "Markdown (.md)"}
                      onClick={() => downloadDeck(d.id, fmt)}
                    >
                      <span className="lib-deck-dl-ico" aria-hidden="true">
                        {deckBusy === `${d.id}:${fmt}` ? <span className="lib-deck-spin" /> : I.download}
                      </span>.{fmt}
                    </button>
                  ))}
                  <button type="button" className="lib-deck-trash" aria-label={ar ? "حذف" : "Delete"} data-tip={ar ? "حذف" : "Delete"} onClick={() => deleteDeck(d.id)}>
                    {I.trash}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      ) : loading ? (
        tab === "audio" ? (
          <div className="lib-audio-list">{Array.from({ length: 5 }, (_, i) => <div key={i} className="lib-skel" style={{ aspectRatio: "auto", height: 86 }} />)}</div>
        ) : (
          <div className="lib-grid">{Array.from({ length: 12 }, (_, i) => <div key={i} className="lib-skel" data-wide={wide || undefined} />)}</div>
        )
      ) : loadError && visible.length === 0 && tab !== "files" ? (
        <div className="lib-empty">
          <span className="lib-empty-ico">{I.gallery}</span>
          <span className="lib-empty-title">{loadFailedMsg}</span>
          <p className="lib-empty-sub">{ar ? "تحقّق من اتصالك ثم أعد المحاولة." : "Check your connection and try again."}</p>
          <button type="button" className="lib-empty-cta" onClick={() => setReloadKey((k) => k + 1)}>{s.retry}</button>
        </div>
      ) : visible.length === 0 && tab !== "files" ? (
        query.trim() ? (
          <div className="lib-noresults">
            {ar ? <>لا نتائج عن &laquo;{query.trim()}&raquo;. </> : <>No results for &ldquo;{query.trim()}&rdquo;. </>}
            <button type="button" onClick={() => setQuery("")}>{ar ? "امسح البحث" : "Clear search"}</button>
          </div>
        ) : (
          <div className="lib-empty" style={hueStyle}>
            <span className="lib-empty-ico">{emp.icon}</span>
            <span className="lib-empty-title">{emp.title}</span>
            <p className="lib-empty-sub">{emp.sub}</p>
            {emp.href && emp.cta && <Link href={emp.href} className="lib-empty-cta" data-ghost={emp.ghost || undefined}>{emp.cta}</Link>}
          </div>
        )
      ) : tab === "files" ? (
        <div className="lib-empty" style={hueStyle}>
          <span className="lib-empty-ico">{emp.icon}</span>
          <span className="lib-empty-title">{emp.title}</span>
          <p className="lib-empty-sub">{emp.sub}</p>
          {emp.href && emp.cta && <Link href={emp.href} className="lib-empty-cta" data-ghost>{emp.cta}</Link>}
        </div>
      ) : tab === "audio" ? (
        <div className="lib-audio-list" key={tab}>
          {visible.map((a) => (
            <AudioRow
              key={a.id}
              a={a}
              ar={ar}
              playing={audioState.id === a.id && audioState.playing}
              progress={audioState.id === a.id && audioState.dur > 0 ? audioState.t / audioState.dur : 0}
              duration={audioState.id === a.id ? audioState.dur : 0}
              selectMode={selectMode}
              selected={selected.has(a.id)}
              timeLabel={timeAgo(a.createdAt, ar)}
              onToggle={() => toggleAudio(a)}
              onSeek={(ratio) => {
                const el = ensureAudio();
                if (audioState.id !== a.id) { toggleAudio(a); return; }
                if (el.duration > 0) el.currentTime = ratio * el.duration;
              }}
              onDelete={() => deleteAssets([a])}
              onSelect={() => toggleSelect(a.id)}
            />
          ))}
        </div>
      ) : (
        <div className="lib-grid" key={tab} data-select={selectMode || undefined}>
          {visible.map((a, i) => (
            <div
              key={a.id}
              className="lib-card"
              data-selected={selected.has(a.id)}
              role="button"
              tabIndex={0}
              aria-label={a.prompt || a.model}
              style={{ "--i": i } as React.CSSProperties}
              onClick={() => { if (selectMode) toggleSelect(a.id); else setLightboxState(i); }}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (selectMode) toggleSelect(a.id); else setLightboxState(i); } }}
            >
              <div className="lib-frame" data-wide={wide || undefined}>
                {a.kind === "video" ? (
                  <video className="lib-media" data-src={a.url} muted playsInline onMouseEnter={hoverPlay} onMouseLeave={hoverStop} />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={a.url} alt={a.prompt} className="lib-media" loading="lazy" decoding="async" />
                )}
                {a.kind === "video" && (
                  <span className="lib-play" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5z" /></svg>
                  </span>
                )}
                <div className="lib-scrim" aria-hidden="true" />
                <div className="lib-overlay">
                  <div className="lib-chiprow">
                    {a.model ? <span className="lib-chip">{a.model}</span> : null}
                    <span className="lib-when">{timeAgo(a.createdAt, ar)}</span>
                  </div>
                  <div className="lib-actions">
                    <a className="lib-act" href={a.url} download aria-label={ar ? "تنزيل" : "Download"} data-tip={ar ? "تنزيل" : "Download"} onClick={(e) => e.stopPropagation()}>
                      {I.download}
                    </a>
                    <button type="button" className="lib-act" data-done={copiedId === a.id || undefined} aria-label={ar ? "نسخ الوصف" : "Copy prompt"} data-tip={ar ? "نسخ الوصف" : "Copy prompt"}
                      onClick={(e) => { e.stopPropagation(); copyPrompt(a); }}>
                      {copiedId === a.id ? I.check : I.copy}
                    </button>
                    <button type="button" className="lib-act" aria-label={ar ? "تكبير" : "Open"} data-tip={ar ? "تكبير" : "Open"}
                      onClick={(e) => { e.stopPropagation(); setLightboxState(i); }}>
                      {I.expand}
                    </button>
                    <button type="button" className="lib-act" data-danger aria-label={ar ? "حذف" : "Delete"} data-tip={ar ? "حذف" : "Delete"}
                      onClick={(e) => { e.stopPropagation(); deleteAssets([a]); }}>
                      {I.trash}
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  className="lib-check"
                  data-checked={selected.has(a.id)}
                  aria-label={ar ? "تحديد" : "Select"}
                  onClick={(e) => { e.stopPropagation(); toggleSelect(a.id); }}
                >
                  {I.check}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {selectMode && selected.size > 0 && (
        <div className="lib-bulkbar">
          <span className="lib-bulk-count">{ar ? `${selected.size} محدد` : `${selected.size} selected`}</span>
          <button type="button" className="lib-bulk-all" onClick={() => setSelected(new Set(visible.map((a) => a.id)))}>
            {ar ? `تحديد الكل (${visible.length})` : `Select all (${visible.length})`}
          </button>
          <span className="lib-bulk-sep" aria-hidden="true" />
          <button
            type="button"
            className="lib-bulk-del"
            onClick={() => {
              if (selected.size >= 10 && !bulkArm) { setBulkArm(true); setTimeout(() => setBulkArm(false), 3000); return; }
              deleteAssets(items.filter((a) => selected.has(a.id)));
            }}
          >
            {bulkArm
              ? (ar ? `متأكد؟ احذف ${selected.size}` : `Are you sure? Delete ${selected.size}`)
              : ar ? `حذف ${selected.size}` : `Delete ${selected.size}`}
          </button>
          <button type="button" className="lib-bulk-cancel" onClick={() => { setSelectMode(false); setSelected(new Set()); setBulkArm(false); }}>
            {ar ? "إلغاء" : "Cancel"}
          </button>
        </div>
      )}

      {pendingDel && (
        <div className="lib-undo" key={pendingDel.seq} role="status">
          <span>
            {pendingDel.assets.length === 1
              ? (ar ? "تم الحذف" : "Deleted")
              : ar ? `تم حذف ${arCount(pendingDel.assets.length, { one: "عنصر", two: "عنصرين", few: "عناصر", many: "عنصرًا" })}` : `${pendingDel.assets.length} items deleted`}
          </span>
          <button type="button" className="lib-undo-btn" onClick={undoDelete}>{ar ? "تراجع" : "Undo"}</button>
          <span className="lib-undo-bar" aria-hidden="true" />
        </div>
      )}

      {lightbox !== null && lightboxItems[lightbox] && (
        <Lightbox
          items={lightboxItems}
          index={lightbox}
          ar={ar}
          onIndex={(i) => setLightboxState(i)}
          onClose={() => setLightboxState(null)}
          onDelete={(a) => {
            const wasLast = lightboxItems.length <= 1;
            const cur = lightbox;
            deleteAssets([a]);
            if (wasLast) setLightboxState(null);
            else setLightboxState(Math.min(cur, lightboxItems.length - 2));
          }}
        />
      )}
    </div>
  );
}
