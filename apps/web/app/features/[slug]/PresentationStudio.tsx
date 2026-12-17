"use client";

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { useUI } from "../../lib/ui-context";
import { useAuth } from "../../lib/auth-context";
import { presentations, media, type Deck, type DeckSlide, type DeckListItem, type DeckSection, type DeckDataPoint } from "../../lib/api";
import { downscaleImage } from "../../lib/image";
import { I, FEATURE_ICONS } from "../../icons";
import type { FeatureMeta } from "../../i18n";
import { DeckChart } from "./DeckChart";
import { DeckTable } from "./DeckTable";
import "./presentation.css";

// Presentation studio: prompt → structured AI deck → real themed HTML slides
// with inline editing, per-slide AI regeneration, theme switching, fullscreen
// present mode and PDF export. Slides scale via container queries, so the
// same renderer powers thumbnails, the canvas, present mode and print.

// Narrowed shape of anything thrown by the API layer (lib/api) or fetch that
// this studio inspects. Using `catch (e: unknown)` + asApiError(e) instead of
// `catch (e: any)` makes a mistyped field (e.g. e.errror) a compile error rather
// than a silently-undefined runtime read.
type ApiError = { status?: number; error?: string; message?: string; name?: string };
function asApiError(e: unknown): ApiError {
  return e && typeof e === "object" ? (e as ApiError) : {};
}

// One parsed SSE `data:` frame. Frames arrive as untrusted JSON, so each is an
// unknown-keyed record; callers pull typed fields explicitly rather than reading
// off `any`. Returns null for non-object / unparseable data.
type SseFrame = Record<string, unknown>;
function parseSseFrame(data: string): SseFrame | null {
  try { const v: unknown = JSON.parse(data); return v && typeof v === "object" ? (v as SseFrame) : null; }
  catch { return null; }
}
// The live-build stream's "slide"/"deck"/"image" frames now carry the
// server-minted, stable Slide.id (decks.go) alongside the array index that
// DeckSlide (api.ts) doesn't declare — every OTHER caller addresses slides by
// position, where that field would just be dead weight. Narrowed locally
// rather than widening the shared type for one caller.
type StreamSlide = DeckSlide & { id?: string };

// Light editorial themes (Gamma-style) first, then dark. "commons" is default.
const THEMES = ["commons", "gamma", "sage", "ledger", "editorial", "aurora", "midnight", "forest", "noir", "slate",
  "pearl", "vortex", "clementa", "stratos", "nova", "twilight", "coral-glow", "mercury", "ashrose", "spectrum", "chisel", "stardust", "seafoam", "nebulae", "creme", "lux", "consultant", "marine", "elysia", "prism", "lunaria", "night-sky", "bonan-hale", "gamma-dark", "dialogue", "founder", "lavender", "indigo", "howlite", "onyx", "atmosphere", "blueberry", "kraft", "mystique", "petrol", "blues", "peach", "incandescent", "oatmeal", "sanguine", "verdigris", "ash", "coal", "flamingo", "canaveral", "oasis", "fluo", "finesse", "electric", "zephyr", "chimney-smoke", "chimney-dust", "icebreaker", "blue-steel", "daydream", "orbit", "dune", "mocha", "serene", "cornflower", "vanilla", "alien", "breeze", "velvet-tides", "tranquil", "borealis", "terracotta", "bubble-gum", "snowball", "pistachio", "piano", "atacama", "wireframe", "aurum", "bee-happy", "chocolate", "cigar", "cornfield", "daktilo", "dawn", "editoria", "flax", "gleam", "gold-leaf", "iris", "keepsake", "leimoon", "linen", "malibu", "moss-and-mist", "plant-shop", "rush", "shadow", "sprout", "wine", "basic-light", "basic-dark"] as const;
// Retired from the catalog, NOT from the product. decks.go's allowedThemes holds
// 110 names; THEMES above lists 107. These three still have a stylesheet block, a
// THEME_PPTX palette, a THEME_PREVIEW chip and a place in the backend allowlist —
// they were only dropped from the pickers, which made a deck stored on one of
// them one-way: change theme once and the name is unreachable from every surface
// in the product. They live behind the catalog's "Legacy" tab so the curated grid
// stays curated and the door back stays open. The two wrong fixes, for the
// record: trimming allowedThemes breaks the SAVE for every deck already on one,
// and rewriting stored decks is a migration.
const LEGACY_THEMES = ["ivory", "sand", "mono"] as const;
// Layouts whose SlideView actually paints an image (hero + split + image-focus).
// The image toggle/panel gates on THIS, not a negative exclusion list — else it
// offered (and charged for) an AI image on boxes/steps/cycle that never show one.
const IMAGE_LAYOUTS = new Set<string>(["title", "section", "quote", "bullets", "closing", "callout", "numbered", "timeline", "icons", "image-focus"]);
// The subset of those whose image sits in a SIDE COLUMN (the Gamma composite
// card) rather than full-bleed behind the text. Only these read `slide.imageSide`,
// so only these get the left/right control in the image panel. Defined once here
// and consumed by SlideView too, so the renderer and the control can't drift.
const SPLIT_IMAGE_LAYOUTS = new Set<string>(["bullets", "closing", "callout", "numbered", "timeline", "icons"]);
// The save path's own ceiling: sanitizeSlidesSaved (decks.go, maxBullets=8) caps
// every bullets/col1/col2 list at 8 and answers 200, so a 9th row is typed into,
// autosaved, silently dropped, and only missed on the next reload. The editor
// refuses to GROW past it — exactly the contract DeckTable already keeps for the
// 8x12 grid. This bounds new rows only: a legacy deck that somehow holds more is
// rendered and edited in full, because truncating what is already on screen is
// the data loss this guard exists to prevent.
const MAX_BULLETS = 8;
// The same ceiling for the OTHER two list families. sanitizeSlidesSaved slices
// stats to 4 and items to 6 (decks.go) and answers 200, so a 5th stat / 7th item
// is typed into, autosaved and silently dropped. Like MAX_BULLETS these bound
// GROWTH only — the add control disappears at the cap; a card that already holds
// more is still rendered and edited in full, because truncating what is on
// screen is the data loss the guard exists to prevent.
const MAX_STATS = 4;
const MAX_ITEMS = 6;
// The stat VALUE field has no row cap to enforce (it's one string, not a list),
// but the same silent-drop hazard applies to its length: sanitizeSlidesSaved
// caps it at statValueCapSave=48 (decks.go) and answers 200, so a longer value
// was typed, autosaved and cut on the server with nothing local ever noticing —
// slidesShrank only tracks list/array lengths, not a scalar field's character
// count, so this one case couldn't self-report. Clamped at commit, same effect
// as the alt textarea's maxLength={160}, so what's on screen never disagrees
// with what the server actually stored.
const STAT_VALUE_CAP = 48;
// The rest of the save-path character caps, mirrored here for the same reason
// STAT_VALUE_CAP is: sanitizeSlidesSaved (decks.go) cuts every one of these and
// answers 200, and slidesShrank only compares LIST lengths, so a scalar cut at
// the server was invisible to the client — the user kept typing into a field
// whose tail was being thrown away on every autosave. These are the SAVE caps
// (the generation caps are tighter on purpose: a model gets a budget, a human
// gets the storage bound), so binding the input here can only stop a keystroke
// the server was going to discard anyway.
// Slide.Title is deliberately absent: the save path runs capTitle, which backs up
// to a word boundary, so no single number describes what it will accept.
const FIELD_CAP = 300;        // maxFieldChars — subtitle, attribution, col1/col2 titles
const BULLET_CAP = 220;       // maxBulletChars — every bullet and column point
const ITEM_TITLE_CAP = 80;    // Items[].Title (timeline's tlTitleCapSave is the same 80)
const ITEM_BODY_CAP = 220;    // Items[].Body (tlBodyCapSave likewise)
const STAT_LABEL_CAP = 60;    // Stats[].Label
const SLIDE_LABEL_CAP = 48;   // labelCapSave
const BODY_CAP = 400;         // Slide.Body
const QUOTE_CAP = 500;        // quoteCapSave
const CHART_LABEL_CAP = 40;   // chartLabelCapSave
const CHART_UNIT_CAP = 4;     // maxUnitChars
// ...and for the chart's data grid. sanitizeSlides truncates chartData to 8 on
// BOTH paths (decks.go) and answers 200; the delete button already refuses to go
// below the server's floor of 2, and this is the same contract at the other end.
// Growth only: no client-side slice of chartData exists or should, so a stored
// series longer than this stays whole and editable.
const MAX_CHART_POINTS = 8;
// Did the save path STRUCTURALLY correct the deck — drop a card, or shorten one
// of its lists? `sent` is what the client PUT, `stored` is what handleUpdate
// echoed back after sanitizeSlidesSaved.
//
// Deliberately structural and not a deep/JSON equality: Go's encoder emits its
// own key order and omits empty fields, so a byte comparison against the client's
// objects reports "different" on EVERY save and would re-seat the whole slides
// array (and every memoized thumbnail) on each autosave. Prose is excluded on
// purpose too — the save path keeps historical, looser character caps precisely
// so it never truncates text a user already has on screen. What it CAN still do
// silently is drop a contentless card or a <2-point chart and trim a list past
// its cap, and that is what the editor has to notice.
function slidesShrank(sent: DeckSlide[], stored: DeckSlide[]): boolean {
  if (sent.length !== stored.length) return true;
  const n = (v?: unknown[]) => v?.length || 0;
  for (let i = 0; i < sent.length; i++) {
    const a = sent[i], b = stored[i];
    if (n(a.bullets) !== n(b.bullets) || n(a.col1) !== n(b.col1) || n(a.col2) !== n(b.col2)) return true;
    if (n(a.items) !== n(b.items) || n(a.stats) !== n(b.stats) || n(a.chartData) !== n(b.chartData)) return true;
    if (n(a.table?.rows) !== n(b.table?.rows) || n(a.table?.header) !== n(b.table?.header)) return true;
  }
  return false;
}
// Deck languages — the AI writes the ENTIRE deck in the chosen language. The
// picker shows the native name; `english` is what the model is told to write in
// ("Write the deck in <english>"). RTL languages flip the deck/editor direction.
type DeckLang = { code: string; native: string; english: string; rtl?: boolean };
const DECK_LANGUAGES: DeckLang[] = [
  { code: "en", native: "English", english: "English" },
  { code: "ar", native: "العربية", english: "Arabic", rtl: true },
];
const RTL_DECK_LANGS = new Set(DECK_LANGUAGES.filter((l) => l.rtl).map((l) => l.code));
function isRtlDeckLang(code: string): boolean { return RTL_DECK_LANGS.has(code); }
function deckLangName(code: string): string { return DECK_LANGUAGES.find((l) => l.code === code)?.english || "English"; }
// The 6 themes shown inline in the picker; the rest live behind "View more"
// (the catalog). A balanced light/dark spread of the curated set.
const POPULAR_THEMES = ["commons", "gamma", "editorial", "aurora", "midnight", "noir"] as const;
function popularSix(sel: string): string[] {
  if ((POPULAR_THEMES as readonly string[]).includes(sel)) return [...POPULAR_THEMES];
  // Keep the active theme visible even when it's not one of the six.
  return [sel, ...POPULAR_THEMES].slice(0, 6);
}
// Mirror dir="auto": the prompt is RTL when its first strong letter is Arabic/Hebrew.
// Drives which corner the regenerate button sits in (English → right, Arabic → left).
function promptIsRtl(s: string): boolean {
  const m = (s || "").match(/[A-Za-zÀ-ɏ֐-ࣿיִ-ﻼ]/);
  return !!m && /[֐-ࣿיִ-ﻼ]/.test(m[0]);
}
// The 110 catalog chips. This is a MIRROR of presentation.css's theme blocks, not
// a palette of its own: `bar` is that theme's --dk-accent and `line` is its
// --dk-muted, verbatim. It had drifted on 13 rows — including the default — so a
// user picked `commons` from a warm grey chip whose accent (#1f7a4d) and rule
// (#9a958c) belonged to no theme in the product, and got a cooler, whiter slide.
// themeIsDark() also derives the Light/Dark filter from `bg`, so a wrong stop here
// mis-files a theme in its own picker. If you change a theme in presentation.css,
// change its row here in the same edit.
const THEME_PREVIEW: Record<string, { bg: string; bar: string; line: string }> = {
  commons:  { bg: "linear-gradient(165deg,#ffffff,#f6f6f3)", bar: "#1a7f4b", line: "#61656d" },
  gamma:    { bg: "linear-gradient(160deg,#ffffff,#faf5f2)", bar: "#e0512f", line: "#6b615c" },
  sage:     { bg: "linear-gradient(160deg,#f4f7f2,#e7efe5)", bar: "#2f7d5a", line: "#5b685f" },
  ledger:   { bg: "linear-gradient(160deg,#faf8f3,#efe9dd)", bar: "#33597f", line: "#62655f" },
  editorial:{ bg: "linear-gradient(160deg,#fffdf8,#f4ece0)", bar: "#9a3b32", line: "#6a6258" },
  slate:    { bg: "linear-gradient(150deg,#0d1b2a,#16304a)", bar: "#5fa8e0", line: "#9fb3c8" },
  aurora:   { bg: "linear-gradient(135deg,#14101f,#251643)", bar: "#a78bfa", line: "#b3a9d6" },
  midnight: { bg: "linear-gradient(150deg,#07101f,#0c2347)", bar: "#4fa3ff", line: "#93a8c8" },
  forest:   { bg: "linear-gradient(150deg,#0c1812,#143024)", bar: "#4ade80", line: "#9dbfa9" },
  noir:     { bg: "#0c0c0e", bar: "#fafafa", line: "#9a9aa1" },
  pearl: { bg: "linear-gradient(165deg, #ffffff 0%, #f3f1ee 100%)", bar: "#9b8ba6", line: "#6a6770" },
  vortex: { bg: "linear-gradient(150deg, #0a0d18 0%, #121a30 55%, #1a2348 100%)", bar: "#6d8bff", line: "#9aa6cb" },
  clementa: { bg: "linear-gradient(165deg, #ffffff 0%, #fff3e8 100%)", bar: "#f07a1e", line: "#6f6056" },
  stratos: { bg: "linear-gradient(150deg, #0e151d 0%, #16222e 55%, #1c2e3c 100%)", bar: "#7fb3d5", line: "#9bb0c0" },
  nova: { bg: "linear-gradient(150deg, #120b0e 0%, #1f1115 55%, #2c1620 100%)", bar: "#ff5b8a", line: "#c89faa" },
  twilight: { bg: "linear-gradient(150deg, #14101f 0%, #1f1834 55%, #2a2150 100%)", bar: "#9a7bf0", line: "#a99fc9" },
  "coral-glow": { bg: "linear-gradient(165deg, #ffffff 0%, #fff1ee 100%)", bar: "#ff6b5e", line: "#6f5d58" },
  mercury: { bg: "linear-gradient(165deg, #ffffff 0%, #eef0f3 100%)", bar: "#5b7184", line: "#646a73" },
  ashrose: { bg: "linear-gradient(165deg, #ffffff 0%, #f6eeee 100%)", bar: "#b07882", line: "#6c6062" },
  spectrum: { bg: "linear-gradient(150deg, #120c1a 0%, #131a2e 50%, #0e2422 100%)", bar: "#3fd6c9", line: "#a3a8bd" },
  chisel: { bg: "linear-gradient(165deg, #ffffff 0%, #efece6 100%)", bar: "#8a7355", line: "#6a655c" },
  stardust: { bg: "linear-gradient(150deg, #0b0d18 0%, #131732 55%, #1b1f47 100%)", bar: "#c9b6ff", line: "#a7accb" },
  seafoam: { bg: "linear-gradient(165deg, #ffffff 0%, #ecf6f1 100%)", bar: "#36b58a", line: "#5e6c66" },
  nebulae: { bg: "linear-gradient(150deg, #120b1c 0%, #20122e 55%, #2c1640 100%)", bar: "#d36bd8", line: "#b8a3c6" },
  creme: { bg: "linear-gradient(165deg, #fffefa 0%, #f7f0e2 100%)", bar: "#c79a4e", line: "#6e6553" },
  lux: { bg: "linear-gradient(150deg, #0c0b08 0%, #161310 55%, #211b12 100%)", bar: "#e8c878", line: "#b3a98f" },
  consultant: { bg: "linear-gradient(165deg, #ffffff 0%, #f3f5f8 100%)", bar: "#2f5fa0", line: "#5d6675" },
  marine: { bg: "linear-gradient(150deg,#06182c 0%,#0a2540 55%,#0d3358 100%)", bar: "#3aa0d8", line: "#92aecb" },
  elysia: { bg: "linear-gradient(165deg,#ffffff 0%,#fdf4f1 100%)", bar: "#d96a8e", line: "#6f6168" },
  prism: { bg: "linear-gradient(155deg,#ffffff 0%,#f5f1fb 50%,#eef6fb 100%)", bar: "#7c4dff", line: "#645e72" },
  lunaria: { bg: "linear-gradient(150deg,#121320 0%,#1a1b2a 55%,#222338 100%)", bar: "#bcc4f0", line: "#a7aac4" },
  "night-sky": { bg: "linear-gradient(150deg,#070a1c 0%,#0c1230 55%,#121a44 100%)", bar: "#5b6fe0", line: "#9aa3cb" },
  "bonan-hale": { bg: "linear-gradient(165deg,#fffef8 0%,#fbf3df 100%)", bar: "#e0982f", line: "#6f6650" },
  "gamma-dark": { bg: "linear-gradient(150deg,#160f0c 0%,#221713 55%,#2d1d17 100%)", bar: "#f0653f", line: "#c2a99d" },
  dialogue: { bg: "linear-gradient(165deg,#ffffff 0%,#eef6f5 100%)", bar: "#13917e", line: "#5a6764" },
  founder: { bg: "linear-gradient(150deg,#0d0f13 0%,#15181e 55%,#1c2029 100%)", bar: "#c8a24a", line: "#9aa1ab" },
  lavender: { bg: "linear-gradient(165deg,#ffffff 0%,#f6f1fb 100%)", bar: "#9b6dd6", line: "#675f73" },
  indigo: { bg: "linear-gradient(150deg,#11142e 0%,#1a1f47 55%,#222a60 100%)", bar: "#6c7cf0", line: "#a3a9d4" },
  howlite: { bg: "linear-gradient(165deg,#ffffff 0%,#eef0f4 100%)", bar: "#5b7186", line: "#646b76" },
  onyx: { bg: "linear-gradient(150deg,#08080a 0%,#101013 55%,#16161b 100%)", bar: "#8d93a8", line: "#93939c" },
  atmosphere: { bg: "linear-gradient(150deg,#0a151d 0%,#10222f 55%,#173445 100%)", bar: "#56c4d8", line: "#97b5c6" },
  blueberry: { bg: "linear-gradient(150deg,#0f1226 0%,#191d3c 55%,#252a55 100%)", bar: "#7b86e8", line: "#a0a6c8" },
  kraft: { bg: "linear-gradient(165deg, #faf4ea 0%, #efe2cd 100%)", bar: "#b07a3c", line: "#6f6450" },
  mystique: { bg: "linear-gradient(150deg, #160f29 0%, #211842 55%, #2a1f55 100%)", bar: "#a98bff", line: "#b0a3cf" },
  petrol: { bg: "linear-gradient(150deg, #081d21 0%, #0c2a30 55%, #103840 100%)", bar: "#23b6bf", line: "#92b8b9" },
  blues: { bg: "linear-gradient(150deg, #0a1330 0%, #111f4d 55%, #16296b 100%)", bar: "#4f7fff", line: "#9fb0d8" },
  peach: { bg: "linear-gradient(165deg, #fffaf6 0%, #ffe7d6 100%)", bar: "#ff8a4c", line: "#8a675b" },
  incandescent: { bg: "linear-gradient(150deg, #160c04 0%, #261406 55%, #3a1d07 100%)", bar: "#ff9b21", line: "#c8a487" },
  oatmeal: { bg: "linear-gradient(165deg, #faf6ee 0%, #ece3d1 100%)", bar: "#a98b5d", line: "#6e6655" },
  sanguine: { bg: "linear-gradient(150deg, #1f0808 0%, #340d0d 55%, #471212 100%)", bar: "#e23b3b", line: "#c79a96" },
  verdigris: { bg: "linear-gradient(165deg, #f4faf7 0%, #d9efe6 100%)", bar: "#2fa890", line: "#577a72" },
  ash: { bg: "linear-gradient(165deg, #f7f8f9 0%, #e3e6e8 100%)", bar: "#6d7a86", line: "#646b71" },
  coal: { bg: "linear-gradient(150deg, #090a0d 0%, #121519 60%, #1a1e24 100%)", bar: "#8d99a6", line: "#9aa0a8" },
  flamingo: { bg: "linear-gradient(165deg, #fff8fa 0%, #ffdfe8 100%)", bar: "#ff5d8a", line: "#90606b" },
  canaveral: { bg: "linear-gradient(150deg, #08131f 0%, #0d2138 55%, #122c46 100%)", bar: "#ff6a3d", line: "#9bb2c8" },
  oasis: { bg: "linear-gradient(165deg, #f5fbf3 0%, #ddf0e0 100%)", bar: "#37b06a", line: "#587a64" },
  fluo: { bg: "linear-gradient(150deg, #0a0d08 0%, #131a0e 55%, #1a2412 100%)", bar: "#c4ff00", line: "#aebda0" },
  finesse: { bg: "linear-gradient(150deg, #110f16 0%, #1c1924 55%, #262030 100%)", bar: "#c9a86a", line: "#aaa2b6" },
  electric: { bg: "linear-gradient(150deg,#080b16 0%,#0d1326 55%,#111a3a 100%)", bar: "#5b6cff", line: "#9aa3c4" },
  zephyr: { bg: "linear-gradient(165deg,#ffffff 0%,#f0f6f8 100%)", bar: "#3aa6b0", line: "#5e6b75" },
  "chimney-smoke": { bg: "linear-gradient(150deg,#161719 0%,#1d1f22 55%,#26282c 100%)", bar: "#8d97a3", line: "#a3a7ac" },
  "chimney-dust": { bg: "linear-gradient(165deg,#fdfcfb 0%,#efece9 100%)", bar: "#9a8f80", line: "#6c6862" },
  icebreaker: { bg: "linear-gradient(165deg,#ffffff 0%,#e9f3f8 100%)", bar: "#2b8fc4", line: "#566976" },
  "blue-steel": { bg: "linear-gradient(150deg,#0f141a 0%,#161e27 55%,#1d2935 100%)", bar: "#6f93b8", line: "#9aaab9" },
  daydream: { bg: "linear-gradient(165deg,#ffffff 0%,#f6eefb 100%)", bar: "#a06ad4", line: "#6b6175" },
  orbit: { bg: "linear-gradient(150deg,#090a11 0%,#0e111c 55%,#141a2e 100%)", bar: "#7c5cff", line: "#969db4" },
  dune: { bg: "linear-gradient(165deg,#fffdf8 0%,#f3e9d6 100%)", bar: "#c79a4b", line: "#6f6552" },
  mocha: { bg: "linear-gradient(150deg,#1a1310 0%,#241914 55%,#30221a 100%)", bar: "#b07d54", line: "#b6a394" },
  serene: { bg: "linear-gradient(165deg,#ffffff 0%,#e8f4ef 100%)", bar: "#3fa782", line: "#566b62" },
  cornflower: { bg: "linear-gradient(165deg,#ffffff 0%,#eaf0fc 100%)", bar: "#5878d8", line: "#5d6679" },
  vanilla: { bg: "linear-gradient(165deg,#fffefa 0%,#f8f0db 100%)", bar: "#d6a93a", line: "#6e6650" },
  alien: { bg: "linear-gradient(150deg,#08110b 0%,#0c1a11 55%,#10271a 100%)", bar: "#7cff4d", line: "#9bc4a4" },
  breeze: { bg: "linear-gradient(165deg,#ffffff 0%,#eaf5f4 100%)", bar: "#34b1b0", line: "#566a6e" },
  "velvet-tides": { bg: "linear-gradient(150deg,#0c0f1c 0%,#141a33 55%,#1e2450 100%)", bar: "#8e6fe0", line: "#9aa0bd" },
  tranquil: { bg: "linear-gradient(165deg, #ffffff 0%, #eef5f5 100%)", bar: "#2f9b9b", line: "#5e6f6f" },
  borealis: { bg: "linear-gradient(150deg, #07111d 0%, #0a1f2c 55%, #0d2e34 100%)", bar: "#3ce8b0", line: "#93b8b6" },
  terracotta: { bg: "linear-gradient(165deg, #fffaf6 0%, #f7e7dc 100%)", bar: "#c45a34", line: "#7a6155" },
  "bubble-gum": { bg: "linear-gradient(165deg, #ffffff 0%, #fdeaf3 100%)", bar: "#ff4fa0", line: "#7d5a6c" },
  snowball: { bg: "linear-gradient(165deg, #ffffff 0%, #eef3f8 100%)", bar: "#5b8bbf", line: "#5f6b78" },
  pistachio: { bg: "linear-gradient(165deg, #ffffff 0%, #eef4e0 100%)", bar: "#86b94a", line: "#5f6a4e" },
  piano: { bg: "#0a0a0b", bar: "#e8e8ea", line: "#97979e" },
  atacama: { bg: "linear-gradient(165deg, #fffdf7 0%, #f4e3cb 100%)", bar: "#cf8a32", line: "#7c6750" },
  wireframe: { bg: "#f7f8f9", bar: "#4a5568", line: "#6a7079" },
  aurum: { bg: "linear-gradient(150deg, #14110a 0%, #1f1a0e 55%, #2a2210 100%)", bar: "#e8b54a", line: "#bcae8e" },
  "bee-happy": { bg: "linear-gradient(165deg, #fffef6 0%, #fbf0c8 100%)", bar: "#f5b820", line: "#766b46" },
  chocolate: { bg: "linear-gradient(150deg, #170d08 0%, #25160e 55%, #321e12 100%)", bar: "#c4854f", line: "#bb9a85" },
  cigar: { bg: "linear-gradient(150deg, #19110a 0%, #271a10 55%, #342414 100%)", bar: "#a9763a", line: "#b6a187" },
  cornfield: { bg: "linear-gradient(165deg, #fffef7 0%, #f3ecc4 100%)", bar: "#cba829", line: "#736e4a" },
  daktilo: { bg: "linear-gradient(165deg, #faf8f2 0%, #ece7da 100%)", bar: "#6b5d44", line: "#6c6757" },
  dawn: { bg: "linear-gradient(165deg, #fff8f4 0%, #fce3e6 100%)", bar: "#ec6f7e", line: "#7c6266" },
  editoria: { bg: "linear-gradient(165deg,#ffffff 0%,#f5f2ec 100%)", bar: "#9a3324", line: "#6a655c" },
  flax: { bg: "linear-gradient(165deg,#fffef8 0%,#f6efd9 100%)", bar: "#c8a035", line: "#6f6750" },
  gleam: { bg: "linear-gradient(165deg,#ffffff 0%,#f3f6fb 100%)", bar: "#2f9bd6", line: "#5f6670" },
  "gold-leaf": { bg: "linear-gradient(150deg,#161204 0%,#221b09 55%,#2c230d 100%)", bar: "#d4af37", line: "#c3b283" },
  iris: { bg: "linear-gradient(150deg,#140e26 0%,#1d1438 55%,#241a45 100%)", bar: "#8b6cf0", line: "#b1a4d6" },
  keepsake: { bg: "linear-gradient(165deg,#fffdfd 0%,#faeef0 100%)", bar: "#b1576b", line: "#6e5e62" },
  leimoon: { bg: "linear-gradient(150deg,#0f140a 0%,#161d0f 55%,#1c2613 100%)", bar: "#c4e538", line: "#b4c490" },
  linen: { bg: "linear-gradient(165deg,#fefdf9 0%,#f3ece0 100%)", bar: "#a98b63", line: "#6c6457" },
  malibu: { bg: "linear-gradient(165deg,#ffffff 0%,#e9f5fb 100%)", bar: "#00a3c4", line: "#54707c" },
  "moss-and-mist": { bg: "linear-gradient(165deg,#fbfcf9 0%,#e9efe3 100%)", bar: "#6f8f55", line: "#5f6c5b" },
  "plant-shop": { bg: "linear-gradient(150deg,#0d1710 0%,#12211a 55%,#163024 100%)", bar: "#3fbf7f", line: "#9cbfa6" },
  rush: { bg: "linear-gradient(150deg,#16090a 0%,#240f0f 55%,#311312 100%)", bar: "#f5402c", line: "#d2a39e" },
  shadow: { bg: "linear-gradient(150deg,#0b0c0e 0%,#121418 55%,#171a1f 100%)", bar: "#8a94a3", line: "#9298a1" },
  sprout: { bg: "linear-gradient(165deg,#fcfef8 0%,#eaf4dc 100%)", bar: "#7fbf3f", line: "#5e6c4d" },
  wine: { bg: "linear-gradient(150deg,#180810 0%,#260c18 55%,#33101f 100%)", bar: "#d6486f", line: "#c79aa9" },
  "basic-light": { bg: "#ffffff", bar: "#2563eb", line: "#646973" },
  "basic-dark": { bg: "#0e0e10", bar: "#e4e4e7", line: "#9a9aa1" },
  // Legacy (kept so existing decks still preview).
  ivory:    { bg: "linear-gradient(160deg,#fdfcf9,#f6f2ea)", bar: "#b3793a", line: "#6f685c" },
  sand:     { bg: "linear-gradient(150deg,#f7efe3,#efe0c8)", bar: "#c2410c", line: "#6f6049" },
  mono:     { bg: "#101013", bar: "#fafafa", line: "#9c9ca3" },
};

function themeName(t: string, ar: boolean): string {
  const names: Record<string, [string, string]> = {
    commons: ["Commons", "كومونز"], gamma: ["Gamma", "غاما"], sage: ["Sage", "سيج"], ledger: ["Ledger", "ليدجر"],
    editorial: ["Editorial", "تحريري"], slate: ["Slate", "سليت"],
    aurora: ["Aurora", "أورورا"], midnight: ["Midnight", "منتصف الليل"], forest: ["Forest", "غابة"], noir: ["Noir", "نوار"],
    ivory: ["Ivory", "عاجي"], sand: ["Sand", "رملي"], mono: ["Mono", "أحادي"],
    pearl: ["Pearl", "لؤلؤة"],
    vortex: ["Vortex", "دوامة"],
    clementa: ["Clementa", "كليمنتينا"],
    stratos: ["Stratos", "ستراتوس"],
    nova: ["Nova", "نوفا"],
    twilight: ["Twilight", "شفق"],
    "coral-glow": ["Coral Glow", "توهج مرجاني"],
    mercury: ["Mercury", "زئبق"],
    ashrose: ["Ashrose", "وردة رمادية"],
    spectrum: ["Spectrum", "طيف"],
    chisel: ["Chisel", "إزميل"],
    stardust: ["Stardust", "غبار النجوم"],
    seafoam: ["Seafoam", "زبد البحر"],
    nebulae: ["Nebulae", "سدم"],
    creme: ["Creme", "كريمة"],
    lux: ["Lux", "لوكس"],
    consultant: ["Consultant", "المستشار"],
    marine: ["Marine", "بحري"],
    elysia: ["Elysia", "إليزيا"],
    prism: ["Prism", "المنشور"],
    lunaria: ["Lunaria", "لوناريا"],
    "night-sky": ["Night Sky", "سماء الليل"],
    "bonan-hale": ["Bonan Hale", "بونان هالي"],
    "gamma-dark": ["Gamma Dark", "غاما داكن"],
    dialogue: ["Dialogue", "حوار"],
    founder: ["Founder", "المؤسس"],
    lavender: ["Lavender", "خزامى"],
    indigo: ["Indigo", "نيلي"],
    howlite: ["Howlite", "هاولايت"],
    onyx: ["Onyx", "أونيكس"],
    atmosphere: ["Atmosphere", "الغلاف الجوي"],
    blueberry: ["Blueberry", "توت أزرق"],
    kraft: ["Kraft", "ورق كرافت"],
    mystique: ["Mystique", "غموض"],
    petrol: ["Petrol", "بترولي"],
    blues: ["Blues", "أزرق بلوز"],
    peach: ["Peach", "خوخي"],
    incandescent: ["Incandescent", "متوهّج"],
    oatmeal: ["Oatmeal", "شوفان"],
    sanguine: ["Sanguine", "قرمزي دموي"],
    verdigris: ["Verdigris", "زنجار أخضر"],
    ash: ["Ash", "رمادي رماد"],
    coal: ["Coal", "فحم"],
    flamingo: ["Flamingo", "فلامنجو"],
    canaveral: ["Canaveral", "كانافيرال"],
    oasis: ["Oasis", "واحة"],
    fluo: ["Fluo", "فلورسنت"],
    finesse: ["Finesse", "أناقة"],
    electric: ["Electric", "كهربائي"],
    zephyr: ["Zephyr", "نسيم"],
    "chimney-smoke": ["Chimney Smoke", "دخان المدخنة"],
    "chimney-dust": ["Chimney Dust", "غبار المدخنة"],
    icebreaker: ["Icebreaker", "كاسحة الجليد"],
    "blue-steel": ["Blue Steel", "الفولاذ الأزرق"],
    daydream: ["Daydream", "أحلام اليقظة"],
    orbit: ["Orbit", "مدار"],
    dune: ["Dune", "كثبان رملية"],
    mocha: ["Mocha", "موكا"],
    serene: ["Serene", "صفاء"],
    cornflower: ["Cornflower", "زهرة الذرة"],
    vanilla: ["Vanilla", "فانيلا"],
    alien: ["Alien", "فضائي"],
    breeze: ["Breeze", "نسمة"],
    "velvet-tides": ["Velvet Tides", "أمواج مخملية"],
    tranquil: ["Tranquil", "هدوء"],
    borealis: ["Borealis", "الشفق القطبي"],
    terracotta: ["Terracotta", "طين محروق"],
    "bubble-gum": ["Bubble Gum", "علكة وردية"],
    snowball: ["Snowball", "كرة الثلج"],
    pistachio: ["Pistachio", "فستق"],
    piano: ["Piano", "بيانو"],
    atacama: ["Atacama", "أتاكاما"],
    wireframe: ["Wireframe", "مخطط هيكلي"],
    aurum: ["Aurum", "ذهب"],
    "bee-happy": ["Bee Happy", "نحلة سعيدة"],
    chocolate: ["Chocolate", "شوكولاتة"],
    cigar: ["Cigar", "سيجار"],
    cornfield: ["Cornfield", "حقل الذرة"],
    daktilo: ["Daktilo", "آلة كاتبة"],
    dawn: ["Dawn", "فجر"],
    editoria: ["Editoria", "إيديتوريا"],
    flax: ["Flax", "كتّان"],
    gleam: ["Gleam", "بريق"],
    "gold-leaf": ["Gold Leaf", "رقائق الذهب"],
    iris: ["Iris", "السوسن"],
    keepsake: ["Keepsake", "تذكار"],
    leimoon: ["Leimoon", "ليمون القمر"],
    linen: ["Linen", "شرشف الكتّان"],
    malibu: ["Malibu", "ماليبو"],
    "moss-and-mist": ["Moss and Mist", "طحلب وضباب"],
    "plant-shop": ["Plant Shop", "محل النباتات"],
    rush: ["Rush", "اندفاع"],
    shadow: ["Shadow", "ظل"],
    sprout: ["Sprout", "برعم"],
    wine: ["Wine", "نبيذ"],
    "basic-light": ["Basic Light", "فاتح أساسي"],
    "basic-dark": ["Basic Dark", "داكن أساسي"],
  };
  const n = names[t] || [t, t];
  return ar ? n[1] : n[0];
}

// Inline emphasis markers — the deck model stores plain strings with these
// markdown-style markers so the same value round-trips through editing,
// thumbnails, present mode and export:
//   ***bold+italic***  **bold**  *italic*  __underline__  ~~strike~~
// Parsing is done by emphasizeInline (a real delimiter tokenizer, below): each
// run must HUG its content (a run opens only if non-space follows, closes only
// if non-space precedes), so spaced prose like "price * units * margin" and
// "5 * 3 = 15" stays literal. The combined Bold+Italic toolbar gesture
// serializes to ***word*** and round-trips to clean nested <strong><em>.
const RX_CODE = /`([^`\n]+)`/g;                       // `inline code`
const RX_LINK = /\[([^\[\]\n]+)\]\(([^)\s]+)\)/g;      // [text](url) — text excludes [ ] so a link nested inside a colour marker matches the inner link, not the marker's bracket
// Bare URL — only used to STASH bare http(s) URLs so * _ ~ inside a URL path or
// query survive the emphasis passes verbatim (e.g. a__b__c is not underlined).
// Bare URLs still render as plain text (unchanged); this only shields markers.
const RX_AUTOLINK = /\bhttps?:\/\/[^\s<]+/g;
// Only http(s)/mailto links, and no chars that could break out of the href
// attribute (escaping already turned <,> into entities by this point).
function safeHref(u: string): boolean { return /^(https?:\/\/|mailto:)/i.test(u) && !/["'<>`]/.test(u); }
// Text colour / highlight markers: [[c:#hex|text]] (colour) · [[h:#hex|text]]
// (highlight). Hex-only so the value can never break out of the style attr.
// Text group excludes BOTH brackets so a nested colour marker (colour inside a
// highlight of a different extent) is matched innermost-first by the loop in
// renderInlineHTML, instead of the regex spanning an outer-open to inner-close.
const RX_DUAL = /\[\[2:(#[0-9a-fA-F]{3,8}):(#[0-9a-fA-F]{3,8})\|([^\[\]]*)\]\]/g;
const RX_COLOR = /\[\[([ch]):(#[0-9a-fA-F]{3,8})\|([^\[\]]*)\]\]/g;
// Find&replace + count run ONLY over the visible/plain text of a field — never a
// marker's delimiters, hex colour, keyword, link URL, or code span (any of which
// would corrupt the strict grammars above). Colour/highlight markers can NEST and
// their inner text is itself replaceable, so we consume the OPEN delimiter
// literally and recurse on the body up to the matching ]]; links + code spans are
// fully opaque. Order matters — longest open delimiter first.
const RX_MARK_OPEN = /\[\[2:#[0-9a-fA-F]{3,8}:#[0-9a-fA-F]{3,8}\||\[\[[ch]:#[0-9a-fA-F]{3,8}\||\[[^\[\]\n]+\]\([^)\s]+\)|`[^`\n]+`/g;
function replaceOutsideMarkers(v: string, fn: (plain: string) => string): string {
  let out = ""; let i = 0;
  while (i < v.length) {
    RX_MARK_OPEN.lastIndex = i;
    const m = RX_MARK_OPEN.exec(v);
    if (!m) { out += fn(v.slice(i)); break; }
    out += fn(v.slice(i, m.index));
    const tok = m[0];
    // Link ("[...](...)") or code ("`...`"): fully opaque, emit verbatim.
    if (tok[0] === "`" || (tok[0] === "[" && tok[1] !== "[")) {
      out += tok; i = m.index + tok.length; continue;
    }
    // Colour/dual OPEN delim consumed literally; scan body to the matching ]],
    // tracking nested [[ so an inner marker doesn't close the outer one early.
    let depth = 1; let j = m.index + tok.length; const bodyStart = j;
    while (j < v.length && depth > 0) {
      if (v.startsWith("[[", j)) { depth++; j += 2; }
      else if (v.startsWith("]]", j)) { depth--; if (depth === 0) break; j += 2; }
      else j++;
    }
    const body = v.slice(bodyStart, j);
    out += tok + replaceOutsideMarkers(body, fn) + (depth === 0 ? "]]" : "");
    i = depth === 0 ? j + 2 : v.length; // unterminated marker: stop, treat rest opaque
  }
  return out;
}
// Readable text colours for a custom card background, so a dark CardColor on a
// light theme (or vice-versa) never renders invisible text. Returns CSS-var
// overrides applied inline on the .dk-slide root.
// `overImage` = this card paints a FULL-BLEED hero photo (or its skeleton) behind
// the text. The card colour is then a thin edge sliver the text never sits on,
// while presentation.css:2057 (`[data-theme][data-hero-img]`) forces white ink
// over the scrim — and an inline style beats any stylesheet rule, so a light card
// colour used to push near-black ink onto a dark photo (~1.07:1, unreadable).
// Keep the background, drop the ink triple, and let the hero rule win: changing a
// background colour must never make the text vanish.
function cardStyle(hex: string, overImage = false): React.CSSProperties {
  if (overImage) return { background: hex } as React.CSSProperties;
  const h = hex.replace("#", "");
  const n = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.slice(0, 6);
  const r = parseInt(n.slice(0, 2), 16) || 0, g = parseInt(n.slice(2, 4), 16) || 0, b = parseInt(n.slice(4, 6), 16) || 0;
  // Pick the ink by MEASURED contrast, not by a brightness guess. The old rule was
  // the YIQ split (0.299/0.587/0.114 on raw sRGB, dark below 0.5), and a threshold
  // on a perceptual-brightness proxy is not the same question as "which of these
  // two inks is more readable on this paper". Sampled over the sRGB cube on a 16³
  // grid, YIQ picks an ink under 4.5:1 when the OTHER one would have passed on
  // 7.15% of colours — saturated mid-tones are where it fails: #0088dd and #009900
  // both get white at 3.47:1 when near-black was sitting there at 4.59:1, and
  // #00cc44 gets 1.98:1 against an available 8.02:1. So: linearise the channels,
  // take WCAG relative luminance, compute the real contrast ratio against BOTH
  // candidate inks and keep the winner. The 12 shipped CARD_COLORS all resolve to
  // the same ink they resolve to today (checked: every one, both rules agree), so
  // this changes nothing a user picked from the palette — it only rescues the
  // custom colour field, which is the control a designer actually reaches for.
  const chan = (c: number) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
  const relLum = 0.2126 * chan(r) + 0.7152 * chan(g) + 0.0722 * chan(b);
  // Contrast ratio of a known-luminance ink against this card. The two inks are
  // fixed strings, so their relative luminances are constants: #f5f5f7 → 0.914327,
  // #1a1a1f → 0.010573. Full precision on purpose — rounding them to 4 places
  // flips the choice on ~300 of the colours near the crossover.
  const ratio = (inkLum: number) => (Math.max(inkLum, relLum) + 0.05) / (Math.min(inkLum, relLum) + 0.05);
  const dark = ratio(0.914327) >= ratio(0.010573); // "dark paper" ⇒ the light ink wins
  const ink = dark ? "#f5f5f7" : "#1a1a1f";
  const muted = dark ? "rgba(245,245,247,0.66)" : "rgba(26,26,31,0.62)";
  // --dk-base is the PAPER token: eleven declarations in presentation.css mix
  // against it to knock a mark out of the card it sits on (.dk-cycle-dot's
  // 1cqw halo, the hero-image stat/icon frosting, .dk-icon-e's tint, .dk-ink-2).
  // Overriding the background without it left every one of those anchored to the
  // THEME's paper, so a light card on a dark theme ringed each of up to six cycle
  // dots in a 19.2px near-black donut. Same colour the card is actually painted
  // in — the knockout is a one-line omission, not a design trade.
  return { background: hex, "--dk-base": hex, "--dk-ink": ink, "--dk-muted": muted, "--dk-strong": ink } as React.CSSProperties;
}
// execCommand styleWithCSS emits rgb(...) — normalise to #hex for the marker.
function rgbToHex(c: string): string {
  const s = (c || "").trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(s)) return s.toLowerCase();
  const m = s.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (!m) return "";
  const hx = (n: string) => Math.max(0, Math.min(255, parseInt(n, 10))).toString(16).padStart(2, "0");
  return `#${hx(m[1])}${hx(m[2])}${hx(m[3])}`;
}
// Inline emphasis tokenizer. Input is already HTML-escaped with code spans,
// links, bare URLs and colour markers stashed as opaque @@TK<n>@@ tokens, so the
// only * _ ~ left are literal-prose or emphasis intent. We lex delimiter RUNS
// (CommonMark-style), apply the hug rule (a run can OPEN only if non-space
// follows, CLOSE only if non-space precedes — keeps "5 * 3 = 15" literal), match
// each closer to the NEAREST same-char opener while dropping any later-opened
// unclosed runs above it (so cross-family spans can never overlap), and render
// with width/count ordering so tags meeting at one delimiter nest, never cross.
// Markers: ***bold+italic*** ** *  __underline__  ~~strike~~. @@TK tokens are
// passed through verbatim and count as non-space content for the hug rule.
function emphasizeInline(h: string): string {
  type Node =
    | { t: "text"; v: string }
    | { t: "tk"; v: string }
    | { t: "run"; c: string; rem: number; canOpen: boolean; canClose: boolean };
  const TK = /@@TK\d+@@/y; // sticky: matches only at lastIndex
  const isDelim = (c: string) => c === "*" || c === "_" || c === "~";
  const sp = (x: string) => x === "" || x === " " || x === "\t" || x === "\n" || x === "\r";
  // ---- 1) lex ----
  const nodes: Node[] = [];
  for (let i = 0; i < h.length; ) {
    TK.lastIndex = i;
    const tk = TK.exec(h);
    if (tk && tk.index === i) { nodes.push({ t: "tk", v: tk[0] }); i += tk[0].length; continue; }
    const c = h[i];
    if (isDelim(c)) {
      let j = i; while (j < h.length && h[j] === c) j++;
      const before = i > 0 ? h[i - 1] : " ";
      const after = j < h.length ? h[j] : " ";
      nodes.push({ t: "run", c, rem: j - i, canOpen: !sp(after), canClose: !sp(before) });
      i = j; continue;
    }
    let j = i;
    while (j < h.length) {
      if (isDelim(h[j])) break;
      TK.lastIndex = j; const t2 = TK.exec(h);
      if (t2 && t2.index === j) break;
      j++;
    }
    if (j === i) j++;
    nodes.push({ t: "text", v: h.slice(i, j) });
    i = j;
  }
  // ---- 2) match emphasis into well-nested spans ----
  type Span = { oIdx: number; cIdx: number; tag: "strong" | "em" | "u" | "del"; cnt: number };
  const spans: Span[] = [];
  const stack: number[] = []; // indices of still-open run nodes (rem > 0)
  for (let k = 0; k < nodes.length; k++) {
    const it = nodes[k];
    if (it.t !== "run") continue;
    const c = it.c;
    if (it.canClose) {
      while (it.rem > 0) {
        let s = stack.length - 1;
        while (s >= 0) {
          const o = nodes[stack[s]];
          if (o.t === "run" && o.c === c && o.rem > 0) break;
          s--;
        }
        if (s < 0) break; // no opener: leftover stays literal
        const op = nodes[stack[s]] as Extract<Node, { t: "run" }>;
        if (c === "*") {
          const take = op.rem >= 2 && it.rem >= 2 ? 2 : 1;
          op.rem -= take; it.rem -= take;
          spans.push({ oIdx: stack[s], cIdx: k, tag: take === 2 ? "strong" : "em", cnt: take });
        } else {
          if (op.rem < 2 || it.rem < 2) break; // single _ or ~ is not a marker
          op.rem -= 2; it.rem -= 2;
          spans.push({ oIdx: stack[s], cIdx: k, tag: c === "_" ? "u" : "del", cnt: 2 });
        }
        // runs opened AFTER the matched opener but still unclosed would cross
        // this span -> drop them; drop the matched opener too once exhausted.
        stack.length = op.rem === 0 ? s : s + 1;
      }
    }
    if (it.canOpen && it.rem > 0) stack.push(k);
  }
  // ---- 3) order tags so spans nest (no crossing) ----
  const OPEN = { strong: "<strong>", em: "<em>", u: "<u>", del: "<del>" } as const;
  const CLOSE = { strong: "</strong>", em: "</em>", u: "</u>", del: "</del>" } as const;
  const width = (x: Span) => x.cIdx - x.oIdx;
  const opensAt = new Map<number, Span[]>();
  const closesAt = new Map<number, Span[]>();
  for (const x of spans) {
    (opensAt.get(x.oIdx) ?? opensAt.set(x.oIdx, []).get(x.oIdx)!).push(x);
    (closesAt.get(x.cIdx) ?? closesAt.set(x.cIdx, []).get(x.cIdx)!).push(x);
  }
  // wider span opens first (outer); tie -> larger count (strong before em) outer
  for (const [, arr] of opensAt) arr.sort((a, b) => width(b) - width(a) || b.cnt - a.cnt);
  // narrower span closes first (inner); tie -> smaller count (em before strong) inner
  for (const [, arr] of closesAt) arr.sort((a, b) => width(a) - width(b) || a.cnt - b.cnt);
  // ---- 4) render: [close tags][leftover literal delims][open tags] per node ----
  let out = "";
  for (let k = 0; k < nodes.length; k++) {
    const it = nodes[k];
    if (it.t === "text" || it.t === "tk") { out += it.v; continue; }
    for (const x of closesAt.get(k) ?? []) out += CLOSE[x.tag];
    out += it.c.repeat(it.rem);
    for (const x of opensAt.get(k) ?? []) out += OPEN[x.tag];
  }
  return out;
}
function renderInlineHTML(s: string): string {
  // Strip any literal @@TK<n>@@ sentinel a user/AI may have typed FIRST, so it
  // can never collide with our stashed tokens (or be injected into a stashed
  // link's href). Then escape, then stash code spans + links as opaque
  // @@TK<n>@@ tokens so the emphasis passes can't reach INSIDE a code span or a
  // link's href (a URL containing __ / * / ~~ must survive verbatim). Link TEXT
  // is emphasised before stashing; the rest after; tokens are restored last (a
  // link may itself contain a code token, hence the loop).
  let h = s.replace(/@@TK(\d+)@@/g, "$1").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const tokens: string[] = [];
  const stash = (html: string) => `@@TK${tokens.push(html) - 1}@@`;
  h = h.replace(RX_CODE, (_m, c: string) => stash(`<code>${c}</code>`));
  h = h.replace(RX_LINK, (m, t: string, u: string) => safeHref(u) ? stash(`<a href="${u}" target="_blank" rel="noopener noreferrer">${emphasizeInline(t)}</a>`) : m);
  // Protect bare URLs: they render as plain text, but * _ ~ in the path/query
  // must not be eaten by the emphasis passes. Trailing sentence punctuation is
  // trimmed back out of the stash so a period/paren after the URL stays literal.
  h = h.replace(RX_AUTOLINK, (m: string) => {
    let url = m, tail = "";
    const tm = url.match(/[)\].,!?;:'"]+$/);
    if (tm) { tail = tm[0]; url = url.slice(0, -tail.length); }
    return stash(url) + tail;
  });
  // Colour/highlight markers can nest (a colour inside a highlight of a wider
  // extent, or both via the combined [[2:..]] marker). Stash innermost-first.
  let cguard = 0;
  while (cguard++ < 16) {
    const before = h;
    h = h.replace(RX_DUAL, (_m, c1: string, c2: string, text: string) =>
      stash(`<span style="color:${c1};background-color:${c2}">${emphasizeInline(text)}</span>`));
    h = h.replace(RX_COLOR, (_m, kind: string, hex: string, text: string) =>
      stash(`<span style="${kind === "h" ? "background-color" : "color"}:${hex}">${emphasizeInline(text)}</span>`));
    if (h === before) break;
  }
  h = emphasizeInline(h);
  let guard = 0;
  while (guard++ < 18 && h.indexOf("@@TK") !== -1) {
    h = h.replace(/@@TK(\d+)@@/g, (m, i: string) => tokens[Number(i)] ?? m);
  }
  return h;
}
// Serialize a rich contentEditable DOM back to plain text with the markers
// above. Recursive so nested/styled spans (execCommand output) round-trip;
// handles both semantic tags (<b>/<i>/<u>/<s>) and styleWithCSS <span style>.
function serializeInline(el: HTMLElement): string {
  const walk = (node: Node): string => {
    if (node.nodeType === 3) return node.textContent || "";
    if (node.nodeType !== 1) return "";
    const e = node as HTMLElement;
    if (e.tagName === "BR") return " ";
    let inner = "";
    e.childNodes.forEach((c) => { inner += walk(c); });
    if (!inner) return "";
    let bold = e.tagName === "STRONG" || e.tagName === "B";
    let italic = e.tagName === "EM" || e.tagName === "I";
    let under = e.tagName === "U" || e.tagName === "INS";
    let strike = e.tagName === "DEL" || e.tagName === "S" || e.tagName === "STRIKE";
    // styleWithCSS output: inline styles on a generic span.
    const st = (e as HTMLElement).style;
    let col = "", bg = "";
    if (st) {
      const fw = st.fontWeight;
      if (fw === "bold" || fw === "bolder" || (fw && Number(fw) >= 600)) bold = true;
      if (st.fontStyle === "italic") italic = true;
      const deco = `${st.textDecoration || ""} ${st.textDecorationLine || ""}`;
      if (deco.includes("underline")) under = true;
      if (deco.includes("line-through")) strike = true;
      if (st.color) col = rgbToHex(st.color);
      if (st.backgroundColor) bg = rgbToHex(st.backgroundColor);
    }
    let out = inner;
    if (e.tagName === "CODE") out = "`" + out + "`";
    // Emphasis markers must HUG their content (no space just inside the marker),
    // or the tokenizer treats them as literal — so a space-padded selection (e.g.
    // bolding "word ") serializes to `**word** ` not the un-parseable `**word **`.
    // Boundary whitespace is hoisted OUTSIDE the marker (CommonMark behaviour).
    const wrap = (mk: string) => {
      const m = out.match(/^(\s*)([\s\S]*?)(\s*)$/);
      if (!m || m[2] === "") return; // only whitespace → nothing to emphasize
      out = m[1] + mk + m[2] + mk + m[3];
    };
    if (strike) wrap("~~");
    if (under) wrap("__");
    if (italic) wrap("*");
    if (bold) wrap("**");
    if (col && bg) out = `[[2:${col}:${bg}|${out}]]`;
    else if (col) out = `[[c:${col}|${out}]]`;
    else if (bg) out = `[[h:${bg}|${out}]]`;
    if (e.tagName === "A") {
      const href = e.getAttribute("href") || "";
      if (href && safeHref(href)) out = `[${out}](${href})`;
    }
    return out;
  };
  let out = "";
  el.childNodes.forEach((c) => { out += walk(c); });
  return out.trim();
}

// Every slide layout with its EN + AR label. Drives the Gamma-style layout
// picker (live mini-previews) and the right insert dock. Deliberately NO glyph
// field: the tiles draw blockIcon()'s line SVG, and this catalog plus the
// insert one carried 81 emoji literals that no call site had read since the
// icon set replaced them. Required-but-dead art reads as though the picker were
// emoji-based and made every new block invent an 82nd emoji nobody would see.
type LayoutKey = DeckSlide["layout"];
const LAYOUTS: { key: LayoutKey; en: string; ar: string }[] = [
  { key: "title",       en: "Title",        ar: "عنوان" },
  { key: "section",     en: "Section",      ar: "قسم" },
  { key: "bullets",     en: "Bullets",      ar: "نقاط" },
  { key: "stat",        en: "Big numbers",  ar: "أرقام" },
  { key: "chart",       en: "Chart",        ar: "رسم بياني" },
  { key: "table",       en: "Table",        ar: "جدول" },
  { key: "callout",     en: "Callout",      ar: "تنبيه" },
  { key: "numbered",    en: "Numbered",     ar: "مرقّم" },
  { key: "timeline",    en: "Timeline",     ar: "خط زمني" },
  { key: "icons",       en: "Feature grid", ar: "ميزات" },
  { key: "boxes",       en: "Boxes",        ar: "صناديق" },
  { key: "steps",       en: "Steps",        ar: "خطوات" },
  { key: "cycle",       en: "Cycle",        ar: "دورة" },
  { key: "two-col",     en: "Two columns",  ar: "عمودان" },
  { key: "image-focus", en: "Image",        ar: "صورة" },
  { key: "quote",       en: "Quote",        ar: "اقتباس" },
  { key: "closing",     en: "Closing",      ar: "ختام" },
];
// The Gamma-style right insert rail: the first 5 toolbar categories. Each is an
// icon that opens a panel of blocks; picking a block inserts a card of that
// layout. (Search filters every block across the categories.)
type InsertBlock = { layout: LayoutKey; en: string; ar: string; variant?: string; sec?: string };
type InsertCategory = { key: string; en: string; ar: string; desc_en: string; desc_ar: string; blocks: InsertBlock[] };
// Section headers inside a category panel (mirrors Gamma's grouped layout).
const SEC_LABELS: Record<string, { en: string; ar: string }> = {
  boxes: { en: "Boxes", ar: "صناديق" },
  bullets: { en: "Bullets", ar: "نقاط" },
  sequence: { en: "Sequence", ar: "تسلسل" },
  images: { en: "Images", ar: "صور" },
  numbers: { en: "Numbers", ar: "أرقام" },
  circles: { en: "Circles", ar: "دوائر" },
  quotes: { en: "Quotes", ar: "اقتباسات" },
  steps: { en: "Steps", ar: "خطوات" },
  other: { en: "Layouts", ar: "تخطيطات" },
};
const INSERT_CATEGORIES: InsertCategory[] = [
  { key: "search", en: "Search", ar: "بحث", desc_en: "Search every block", desc_ar: "ابحث في كل الكتل", blocks: [] },
  {
    key: "basic", en: "Basic blocks", ar: "كتل أساسية",
    desc_en: "Text, lists, quotes and callouts", desc_ar: "نصوص وقوائم واقتباسات وتنبيهات",
    blocks: [
      { layout: "title", en: "Title", ar: "عنوان" },
      { layout: "section", en: "Section", ar: "قسم" },
      { layout: "bullets", en: "Bulleted list", ar: "قائمة نقطية" },
      { layout: "numbered", en: "Numbered list", ar: "قائمة مرقّمة" },
      { layout: "quote", en: "Quote", ar: "اقتباس" },
      { layout: "callout", en: "Callout", ar: "تنبيه" },
      { layout: "table", en: "Table", ar: "جدول" },
      { layout: "closing", en: "Closing", ar: "ختام" },
    ],
  },
  {
    key: "images", en: "Images", ar: "صور",
    desc_en: "A card built around a visual", desc_ar: "بطاقة مبنيّة حول صورة",
    blocks: [{ layout: "image-focus", en: "Image card", ar: "بطاقة صورة" }],
  },
  {
    key: "layouts", en: "Smart layouts", ar: "تخطيطات ذكية",
    desc_en: "Visual layouts for key ideas", desc_ar: "تخطيطات بصرية للأفكار الأساسية",
    blocks: [
      // Boxes (12)
      { sec: "boxes", layout: "boxes", variant: "solid", en: "Solid boxes", ar: "صناديق ممتلئة" },
      { sec: "boxes", layout: "boxes", variant: "solid-icons", en: "Solid boxes with icons", ar: "صناديق ممتلئة بأيقونات" },
      { sec: "boxes", layout: "boxes", variant: "outline", en: "Outline boxes", ar: "صناديق محدّدة" },
      { sec: "boxes", layout: "boxes", variant: "side-line", en: "Side line boxes", ar: "صناديق بخط جانبي" },
      { sec: "boxes", layout: "boxes", variant: "side-line-text", en: "Side line text", ar: "نص بخط جانبي" },
      { sec: "boxes", layout: "boxes", variant: "top-line", en: "Top line text", ar: "نص بخط علوي" },
      { sec: "boxes", layout: "boxes", variant: "top-circle", en: "Top circle boxes", ar: "صناديق بدائرة علوية" },
      { sec: "boxes", layout: "boxes", variant: "joined", en: "Joined boxes", ar: "صناديق متّصلة" },
      { sec: "boxes", layout: "boxes", variant: "joined-icons", en: "Joined boxes with icons", ar: "متّصلة بأيقونات" },
      { sec: "boxes", layout: "boxes", variant: "leaf", en: "Leaf boxes", ar: "صناديق ورقية" },
      { sec: "boxes", layout: "boxes", variant: "labeled", en: "Labeled boxes", ar: "صناديق معنونة" },
      { sec: "boxes", layout: "boxes", variant: "alternating", en: "Alternating boxes", ar: "صناديق متناوبة" },
      // Bullets (5)
      { sec: "bullets", layout: "bullets", variant: "large", en: "Large bullets", ar: "نقاط كبيرة" },
      { sec: "bullets", layout: "bullets", variant: "small", en: "Small bullets", ar: "نقاط صغيرة" },
      { sec: "bullets", layout: "bullets", variant: "arrow", en: "Arrow bullets", ar: "نقاط بأسهم" },
      { sec: "bullets", layout: "bullets", variant: "process", en: "Process steps", ar: "خطوات" },
      { sec: "bullets", layout: "bullets", variant: "solid-box", en: "Solid box bullets", ar: "نقاط بصناديق" },
      // Sequence (6)
      { sec: "sequence", layout: "timeline", en: "Timeline", ar: "خط زمني" },
      { sec: "sequence", layout: "timeline", variant: "minimal", en: "Minimal timeline", ar: "خط زمني بسيط" },
      { sec: "sequence", layout: "timeline", variant: "minimal-icons", en: "Minimal timeline with icons", ar: "خط زمني بأيقونات" },
      { sec: "sequence", layout: "timeline", variant: "arrows", en: "Arrows", ar: "أسهم" },
      { sec: "sequence", layout: "timeline", variant: "pills", en: "Pills", ar: "حبوب" },
      { sec: "sequence", layout: "timeline", variant: "slanted", en: "Slanted labels", ar: "تسميات مائلة" },
      // Images (2)
      { sec: "images", layout: "image-focus", en: "Images with text", ar: "صور مع نص" },
      { sec: "images", layout: "icons", en: "Icons with text", ar: "أيقونات مع نص" },
      // Numbers (8). bar/star/dot-grid/dot-line were fully styled
      // (presentation.css .dk-stats[data-variant=…]) and icon-mapped in blockIcon,
      // but missing HERE — and variantsFor() derives the whole Restyle menu from
      // this catalog, so four finished stat treatments were unreachable from every
      // surface in the product. Listing them is what ships them.
      { sec: "numbers", layout: "stat", en: "Stats", ar: "إحصاءات" },
      { sec: "numbers", layout: "stat", variant: "circle", en: "Circle stats", ar: "إحصاءات دائرية" },
      { sec: "numbers", layout: "stat", variant: "circle-mid", en: "Circle stats, middle line", ar: "دائرية بخط أوسط" },
      { sec: "numbers", layout: "stat", variant: "circle-ext", en: "Circle stats, external line", ar: "دائرية بخط خارجي" },
      { sec: "numbers", layout: "stat", variant: "bar", en: "Bar stats", ar: "إحصاءات بأشرطة" },
      { sec: "numbers", layout: "stat", variant: "star", en: "Star ratings", ar: "تقييم بالنجوم" },
      { sec: "numbers", layout: "stat", variant: "dot-grid", en: "Dot grid stats", ar: "إحصاءات بشبكة نقاط" },
      { sec: "numbers", layout: "stat", variant: "dot-line", en: "Dot line stats", ar: "إحصاءات بخط نقاط" },
      // Circles (6)
      { sec: "circles", layout: "cycle", variant: "cycle", en: "Cycle", ar: "دورة" },
      { sec: "circles", layout: "cycle", variant: "flower", en: "Flower", ar: "زهرة" },
      { sec: "circles", layout: "cycle", variant: "circle", en: "Circle", ar: "دائرة" },
      { sec: "circles", layout: "cycle", variant: "ring", en: "Ring", ar: "حلقة" },
      { sec: "circles", layout: "cycle", variant: "semi-circle", en: "Semi-circle", ar: "نصف دائرة" },
      { sec: "circles", layout: "cycle", variant: "hub", en: "Hub & spoke", ar: "مركز وأذرع" },
      // Quotes (2)
      { sec: "quotes", layout: "boxes", variant: "quote", en: "Quote boxes", ar: "صناديق اقتباس" },
      { sec: "quotes", layout: "boxes", variant: "bubble", en: "Speech bubbles", ar: "فقاعات كلام" },
      // Steps (7)
      { sec: "steps", layout: "steps", variant: "staircase", en: "Staircase", ar: "درج" },
      // `variant` is NOT optional here even though "steps" is the renderer's
      // default: variantsFor() derives the whole Restyle menu from this catalog
      // and filters on `b.variant`, so a tile without one is insert-only. Plain
      // Steps was the single missing entry — the menu offered 6 of the 7 styles
      // allowedVariants["steps"] whitelists (decks.go) and a card restyled to
      // Staircase could never be restyled back. Writing the default explicitly
      // round-trips: sanitizeSlides whitelists "steps", and .dk-steps already
      // reads `slide.variant || "steps"`.
      { sec: "steps", layout: "steps", variant: "steps", en: "Steps", ar: "خطوات" },
      { sec: "steps", layout: "steps", variant: "box-steps", en: "Box steps", ar: "خطوات بصناديق" },
      { sec: "steps", layout: "steps", variant: "arrow-steps", en: "Arrow steps", ar: "خطوات بأسهم" },
      { sec: "steps", layout: "steps", variant: "steps-icons", en: "Steps with icons", ar: "خطوات بأيقونات" },
      { sec: "steps", layout: "steps", variant: "pyramid", en: "Pyramid", ar: "هرم" },
      { sec: "steps", layout: "steps", variant: "funnel", en: "Vertical funnel", ar: "قمع رأسي" },
      // Other
      { sec: "other", layout: "numbered", en: "Numbered", ar: "مرقّم" },
      { sec: "other", layout: "two-col", en: "Two columns", ar: "عمودان" },
      { sec: "other", layout: "chart", en: "Chart", ar: "رسم بياني" },
      { sec: "other", layout: "table", en: "Table", ar: "جدول" },
    ],
  },
  {
    key: "diagrams", en: "Smart diagrams", ar: "مخططات ذكية",
    desc_en: "Visualize ideas as diagrams", desc_ar: "صوّر الأفكار كمخططات",
    blocks: [
      { layout: "timeline", en: "Timeline", ar: "خط زمني" },
      { layout: "numbered", en: "Process / steps", ar: "عملية / خطوات" },
      { layout: "icons", en: "Feature grid", ar: "شبكة ميزات" },
    ],
  },
];
// Variants available for a layout family (derived from the insert catalog) —
// drives the per-card "Restyle" picker so a block's style can change AFTER
// insertion, not only at insert time.
// Memoized per layout: this walks the whole ~70-block catalog, and the editor
// calls it on EVERY render (the action bar) plus once per layout tile in the
// picker. INSERT_CATEGORIES is a module constant, so the answer can never go
// stale — and the cached array identity also keeps `curVariants` stable between
// renders. A useMemo can't do this job: the call sites sit below the component's
// early returns, where a hook would change the hook count (Rules of Hooks).
const VARIANTS_CACHE = new Map<LayoutKey, { variant: string; en: string; ar: string }[]>();
function variantsFor(layout: LayoutKey): { variant: string; en: string; ar: string }[] {
  const hit = VARIANTS_CACHE.get(layout);
  if (hit) return hit;
  const out: { variant: string; en: string; ar: string }[] = [];
  const seen = new Set<string>();
  for (const cat of INSERT_CATEGORIES) {
    for (const b of cat.blocks) {
      if (b.layout === layout && b.variant && !seen.has(b.variant)) {
        seen.add(b.variant);
        out.push({ variant: b.variant, en: b.en, ar: b.ar });
      }
    }
  }
  VARIANTS_CACHE.set(layout, out);
  return out;
}
const CAT_ICONS: Record<string, React.ReactNode> = {
  search: I.search, basic: I.doc, images: I.gallery, layouts: I.features, diagrams: I.research,
};
// Professional monochrome line icons for the block tiles + layout button
// (replacing the emoji glyphs). `di` builds a 24-grid stroke SVG from
// pipe-separated path data; DI maps an icon key to its paths; blockIcon picks
// the right key from a (layout, variant) pair.
// 1.8 is the house stroke: 35 of the 38 icons in app/icons.tsx are drawn at it,
// including the CAT_ICONS that sit in the insert rail one column away from these
// tiles. Drawing the tile glyphs at 1.7 made the block icons read a shade lighter
// than the category icon above them and than their own 12px/600 caption (a ~1.3px
// stem on an ~8.6px cap height ≈ 15% weight, against 1.7/24 ≈ 7.1%). One number
// for one line-icon system.
// `filled` tints every path at 25% currentColor UNDER the stroke. It exists for
// exactly one distinction the stroke grid cannot draw: a SOLID box and an OUTLINE
// box are the same rectangle, so both variants resolved to the byte-identical
// `M5 6h14v12H5z` and the picker showed the user two identical tiles for two
// different treatments. 0.25 is a tint, not a slab: a full-strength fill would
// make one tile read twice as heavy as its 11 neighbours in the same grid.
function di(paths: string, filled = false): React.ReactNode {
  return (
    <svg viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} fillOpacity={filled ? 0.25 : undefined} stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths.split("|").map((d, i) => <path key={i} d={d} />)}
    </svg>
  );
}
const DI: Record<string, string> = {
  title: "M5 7h14|M12 7v10",
  section: "M4 6h16|M4 11h11|M4 16h16",
  bullets: "M4 7h.01|M4 12h.01|M4 17h.01|M9 7h11|M9 12h11|M9 17h11",
  // "Large bullets" vs "Small bullets" also shared one drawing. Size is not
  // expressible on a 24-grid at a fixed 1.8 stroke; ITEM COUNT is, and it is what
  // the variant actually changes on the slide — two roomy rows against three.
  "bullets-lg": "M4.5 8.5h.01|M4.5 15.5h.01|M10 8.5h10|M10 15.5h10",
  numbered: "M9 7h11|M9 12h11|M9 17h11|M4 6v3|M3.2 6.2h.8",
  quote: "M6 14V9h4v5l-2 3|M14 14V9h4v5l-2 3",
  callout: "M5 5h14v10H9l-3 3v-3H5z|M12 8v3|M12 13h.01",
  closing: "M5 21V4|M5 4h12l-2 4 2 4H5",
  image: "M4 5h16v14H4z|M9 10a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0|M20 16l-5-5L6 20",
  grid: "M4 4h7v7H4z|M13 4h7v7h-7z|M4 13h7v7H4z|M13 13h7v7h-7z",
  columns: "M5 5h6v14H5z|M13 5h6v14h-6z",
  // A tile whose glyph is byte-identical to another tile's is not an icon, it is
  // a blank: the picker's whole job is to say what a variant looks like before it
  // is inserted. These keys used to collide in FOUR pairs inside the 12-tile Boxes
  // group alone (solid/outline, side-line/side-line-text, solid-icons/top-circle,
  // joined/joined-icons) — 8 of 12 tiles carrying 4 drawings. Each variant now
  // draws the thing it actually renders. `box-solid` is the one that cannot be
  // told apart by geometry, so it takes di()'s fill instead.
  "box-solid": "M5 6h14v12H5z",
  "box-outline": "M5 6h14v12H5z",
  // A filled box with a mark and a line in it — the "…with icons" sibling.
  "box-solid-icon": "M5 6h14v12H5z|M9 11.5a1.7 1.7 0 1 0 .01 0|M13.4 11.5h5",
  "box-sideline": "M5 6h14v12H5z|M5 6v12",
  // side-line TEXT is the variant with no box at all: a rule and the copy it
  // marks. Drawing it as a box was the wrong picture as well as a duplicate one.
  "box-sideline-text": "M5 6v12|M9.5 9h9|M9.5 12.5h9|M9.5 16h5.5",
  "box-topline": "M5 6h14v12H5z|M5 6h14",
  "box-circle": "M5 9h14v9H5z|M12 4a2 2 0 1 0 .01 0",
  "box-joined": "M4 7h16v10H4z|M12 7v10",
  "box-joined-icon": "M4 7h16v10H4z|M12 7v10|M8 12a1.5 1.5 0 1 0 .01 0|M16 12a1.5 1.5 0 1 0 .01 0",
  "box-leaf": "M6 6h13v13a13 13 0 0 1-13-13z",
  "box-label": "M5 8h14v10H5z|M9 5h6v3H9z",
  "box-alt": "M4 6h11v4H4z|M9 14h11v4H9z",
  arrow: "M5 12h13|M13 6l6 6-6 6",
  process: "M12 4a8 8 0 1 0 .01 0|M11.2 9h1v6|M10 15h2.4",
  timeline: "M7 4v16|M7 7a1.4 1.4 0 1 0 .01 0|M7 17a1.4 1.4 0 1 0 .01 0|M11 7h9|M11 17h9",
  pills: "M5 9h6a3 3 0 0 1 0 6H5a3 3 0 0 1 0-6z|M15 9h4",
  slant: "M7 16l3-9|M12 16l3-9|M17 16l3-9",
  "stat-num": "M7 17L17 7|M8.2 8a.6 .6 0 1 0 .01 0|M15.8 16a.6 .6 0 1 0 .01 0",
  "stat-circle": "M12 4a8 8 0 1 0 .01 0|M12 9a3 3 0 1 0 .01 0",
  // The three circle stats differ ONLY in where their label rule sits, which is
  // exactly what these draw — one key for all three said the Restyle menu had
  // three ways to do the same thing.
  "stat-circle-mid": "M12 4a8 8 0 1 0 .01 0|M4.6 12h14.8",
  "stat-circle-ext": "M12 4a8 8 0 1 0 .01 0|M4 21h16",
  "stat-bar": "M5 20V12|M10 20V6|M15 20v-9|M20 20v-5|M4 20h17",
  "stat-star": "M12 4l2.3 4.7 5.2.8-3.8 3.6.9 5.1L12 16l-4.6 2.4.9-5.1L4.5 9.1l5.2-.8z",
  // dot-GRID is a grid; dot-LINE is a line. They shared the grid.
  "stat-dots": "M6 8h.01|M12 8h.01|M18 8h.01|M6 13h.01|M12 13h.01|M18 13h.01|M6 18h.01|M12 18h.01|M18 18h.01",
  "stat-dotline": "M5 12h.01|M9.3 12h.01|M13.6 12h.01|M18 12h.01",
  cycle: "M20 12a8 8 0 1 1-2.3-5.6|M20 4v3h-3",
  flower: "M12 8.5a2.4 2.4 0 1 0 .01 0|M12 4a2 2 0 1 0 .01 0|M12 20a2 2 0 1 0 .01 0|M4 12a2 2 0 1 0 .01 0|M20 12a2 2 0 1 0 .01 0",
  ring: "M12 4a8 8 0 1 0 .01 0|M12 9a3 3 0 1 0 .01 0",
  circle: "M12 4a8 8 0 1 0 .01 0",
  semicircle: "M4 15a8 8 0 0 1 16 0",
  funnel: "M4 5h16l-6 8v5l-4 2v-7z",
  pyramid: "M12 4l8 16H4z|M9 14h6",
  staircase: "M4 19h4v-4h4v-4h4v-4h4",
  steps: "M5 8h14|M5 12h10|M5 16h14",
  // box-steps, arrow-steps and steps-icons all fell through to `steps` above, so
  // three of the seven tiles in the Steps group carried one drawing — the same
  // blank the four Boxes collisions were. The picker's job is to say what a
  // variant looks like BEFORE it is inserted, and "three rules" says nothing
  // about a tinted box, a chevron run or a glyph badge. Each key below draws what
  // its stylesheet rule actually paints (presentation.css .dk-steps[data-variant]).
  // The 10%-accent surface box-steps puts behind every step.
  "steps-box": "M4 4.5h16v5H4z|M4 14.5h16v5H4z",
  // The chevron-tipped run. The bare `arrow` above is the single arrow the
  // Bullets and Timeline groups already spend; a STEP is the bar it terminates,
  // so this draws the bars with the chevron on the end rather than the arrow alone.
  "steps-arrow": "M4 4h12l3.5 3-3.5 3H4z|M4 14h12l3.5 3-3.5 3H4z",
  // Badge + title + body. steps-icons is the variant whose ordinal disc becomes a
  // glyph chip, so the badge is a circle and not a number.
  "steps-icons": "M6.6 7.2a2.4 2.4 0 1 0 .01 0|M12 6h8|M12 9.5h5|M6.6 16.8a2.4 2.4 0 1 0 .01 0|M12 15.6h8|M12 19.1h5",
  chart: "M4 20V11|M10 20V5|M16 20v-7|M3 20h18",
  table: "M4 5h16v14H4z|M4 10h16|M4 14.5h16|M9.5 5v14|M15 5v14",
};
function blockIcon(layout: LayoutKey, variant?: string): React.ReactNode {
  const v = variant || "";
  let key: string = layout;
  if (layout === "boxes") key = ({ solid: "box-solid", "solid-icons": "box-solid-icon", outline: "box-outline", "side-line": "box-sideline", "side-line-text": "box-sideline-text", "top-line": "box-topline", "top-circle": "box-circle", joined: "box-joined", "joined-icons": "box-joined-icon", leaf: "box-leaf", labeled: "box-label", alternating: "box-alt", quote: "quote", bubble: "quote" } as Record<string, string>)[v] || "grid";
  else if (layout === "bullets") key = ({ large: "bullets-lg", arrow: "arrow", process: "process", "solid-box": "box-solid" } as Record<string, string>)[v] || "bullets";
  else if (layout === "stat") key = ({ circle: "stat-circle", "circle-mid": "stat-circle-mid", "circle-ext": "stat-circle-ext", bar: "stat-bar", star: "stat-star", "dot-grid": "stat-dots", "dot-line": "stat-dotline" } as Record<string, string>)[v] || "stat-num";
  else if (layout === "timeline") key = ({ arrows: "arrow", pills: "pills", slanted: "slant" } as Record<string, string>)[v] || "timeline";
  else if (layout === "steps") key = ({ staircase: "staircase", pyramid: "pyramid", funnel: "funnel", "box-steps": "steps-box", "arrow-steps": "steps-arrow", "steps-icons": "steps-icons" } as Record<string, string>)[v] || "steps";
  else if (layout === "cycle") key = ({ flower: "flower", ring: "ring", circle: "circle", "semi-circle": "semicircle" } as Record<string, string>)[v] || "cycle";
  else if (layout === "icons") key = "grid";
  else if (layout === "image-focus") key = "image";
  else if (layout === "two-col") key = "columns";
  // Only the keys that ARE a solid box take the fill; the outline sibling next to
  // them in the grid is the whole reason the flag exists.
  return di(DI[key] || DI.bullets, key === "box-solid" || key === "box-solid-icon");
}
// Whole-deck agent presets (Gamma's Quick edits). The instruction is sent in
// English; the agent's system prompt keeps the OUTPUT in the deck's language.
const QUICK_EDITS: { en: string; ar: string; instr: string }[] = [
  { en: "Add an executive summary", ar: "أضف ملخّصًا تنفيذيًا", instr: "Add a concise executive-summary card right after the title card." },
  { en: "Fix typos & tighten", ar: "صحّح ولخّص", instr: "Fix any typos and tighten the copy across every card without losing meaning." },
  { en: "Make it punchier", ar: "اجعله أقوى", instr: "Make every card punchier: stronger verbs, concrete numbers, and bold the single key fact per card." },
  { en: "Add 2 more cards", ar: "أضف بطاقتين", instr: "Add 2 more substantive cards that strengthen the narrative where it is thin." },
  { en: "Add speaker notes", ar: "أضف ملاحظات المتحدث", instr: "Add concise presenter notes to every card." },
];
// Per-card AI quick commands (Gamma's "Edit with AI" menu). Each is a preset
// instruction passed to regenerateSlide for the CURRENT card only.
const PER_CARD_AI: { en: string; ar: string; instr: string }[] = [
  { en: "Improve writing", ar: "حسّن الصياغة", instr: "Improve the writing on this card — clearer, stronger, more concise — keeping the same meaning, layout and language." },
  { en: "Fix spelling & grammar", ar: "صحّح الإملاء والقواعد", instr: "Fix any spelling and grammar mistakes on this card without changing the meaning or wording style." },
  { en: "Make it shorter", ar: "اجعله أقصر", instr: "Make this card's text noticeably more concise and punchy without losing the key point." },
  { en: "Make it longer", ar: "اجعله أطول", instr: "Expand this card with one more substantive sentence or a concrete detail/example, keeping the layout." },
  { en: "Simplify", ar: "بسّطه", instr: "Simplify the language on this card so it is easy to scan and understand at a glance." },
  { en: "Be more specific", ar: "كن أدقّ", instr: "Make this card more specific: add concrete numbers, names, or examples instead of vague claims." },
];
function layoutMeta(key: LayoutKey) { return LAYOUTS.find((l) => l.key === key) || LAYOUTS[2]; }

// ── Changing a card's LAYOUT ─────────────────────────────────────────────────
// The fields each layout's renderer actually paints — read straight off SlideView.
// Everything else a card carries is invisible under that layout, so it must not
// survive a layout change: a card taken through bullets → boxes → stat used to
// keep all three field sets forever, which made countInDeck report matches the
// user cannot find on screen, let "Replace all" rewrite text nobody can see, and
// inflated every full-deck PUT with dead copy the whole-deck agent can pick up
// and "improve".
const LAYOUT_FIELDS: Record<LayoutKey, readonly string[]> = {
  title: ["title", "subtitle"],
  section: ["title", "subtitle"],
  bullets: ["title", "subtitle", "bullets"],
  closing: ["title", "bullets"],
  "two-col": ["title", "col1Title", "col1", "col2Title", "col2"],
  quote: ["quote", "attribution"],
  stat: ["title", "stats"],
  callout: ["title", "emoji", "body"],
  numbered: ["title", "items"],
  chart: ["title", "chartType", "chartData"],
  table: ["title", "table"],
  timeline: ["title", "items"],
  icons: ["title", "items"],
  boxes: ["title", "items"],
  steps: ["title", "items"],
  // cycle renders `subtitle` too — the "hub" variant puts it in the middle.
  cycle: ["title", "subtitle", "items"],
  "image-focus": ["title", "subtitle"],
};
// Project one card's writing onto another layout. Restyling a card used to be
// `{ ...defaultSlide(key), ...slide, layout: key }`, which is why switching a
// written bullets card to Boxes showed "First / Second / Third": the seed copy
// filled `items` (the source had none) while the user's `bullets` stayed on the
// object, unrendered. Layout switching is a core gesture and it read as
// destructive. Here every shape the card's points could have been written in
// (bullets, items, stats, the two columns) collapses to ONE list, which is then
// re-expressed in whatever shape the target layout renders. defaultSlide's seed
// copy is the fallback ONLY where the source genuinely has nothing to give.
function projectSlide(src: DeckSlide, to: LayoutKey, fallback: DeckSlide): DeckSlide {
  const shows = (f: string) => LAYOUT_FIELDS[to].includes(f);
  const has = (s?: string) => !!(s || "").trim();
  const bullets = (src.bullets || []).filter(has);
  const items = (src.items || []).filter((it) => has(it.title) || has(it.body));
  const stats = (src.stats || []).filter((st) => has(st.value) || has(st.label));
  const cols = [...(src.col1 || []), ...(src.col2 || [])].filter(has);
  // The card's points as flat lines, in whatever shape they were authored.
  const lines: string[] = bullets.length ? bullets
    : items.length ? items.map((it) => [it.title, it.body].filter(has).join(": "))
    : stats.length ? stats.map((st) => [st.value, st.label].filter(has).join(" — "))
    : cols;
  // …and as title/body pairs, for the layouts built out of them.
  type Item = NonNullable<DeckSlide["items"]>[number];
  const asItems: Item[] = items.length ? items
    : bullets.length ? bullets.map((b) => ({ title: b }))
    : stats.length ? stats.map((st) => ({ title: st.value, body: st.label }))
    : cols.map((b) => ({ title: b }));
  // A column heading is only a candidate for the card heading when the target has
  // no columns of its own to keep it in — otherwise two-col → two-col would print
  // the same string twice.
  const heading = [src.title, shows("col1Title") ? "" : src.col1Title, src.quote && plainInline(src.quote)].find(has) || "";
  const prose = [src.body, src.subtitle, src.quote, lines[0]].find(has) || "";

  const out: DeckSlide = { ...fallback, layout: to };
  // Card-level properties belong to the CARD, not to any one layout, so they ride
  // through every switch untouched. (`variant` is validated by the caller, which
  // drops one the new family doesn't own.)
  if (src.variant !== undefined) out.variant = src.variant;
  if (src.label !== undefined) out.label = src.label;
  if (src.notes !== undefined) out.notes = src.notes;
  if (src.image !== undefined) out.image = src.image;
  if (src.imagePrompt !== undefined) out.imagePrompt = src.imagePrompt;
  if (src.imageSide !== undefined) out.imageSide = src.imageSide;
  if (src.cardColor !== undefined) out.cardColor = src.cardColor;
  if (src.contentAlign !== undefined) out.contentAlign = src.contentAlign;
  // alt rides with the image, or a restyle BETWEEN two image layouts (bullets →
  // callout: both are in IMAGE_LAYOUTS) keeps the picture and drops the sentence
  // describing it, and the exports ship an undescribed image. The loss was also
  // unreportable — eachSlideString does not visit `alt`, so contentDropped saw
  // nothing missing and setLayout's undo toast never fired. The backend goes out
  // of its way to re-attach alt across AI rewrites (mergeSlideStyling); a one-click
  // restyle has to keep the same promise.
  if (src.alt !== undefined) out.alt = src.alt;

  if (shows("title") && has(heading)) out.title = heading;
  if (shows("subtitle") && has(src.subtitle)) out.subtitle = src.subtitle;
  // Clamped to the same ceilings every other entry point enforces (the add
  // controls, the row menus, Enter-to-add-row). Projection is the one place that
  // SYNTHESIZES a list — two-col → bullets flattens up to 8+8 points, bullets →
  // boxes maps 8 bullets onto a 6-slot layout — and it was the one place that did
  // not check, so the extra rows rendered, contentDropped truthfully reported no
  // loss, and ~1.2s later the autosave trimmed them and apologised with a generic
  // "a list past its maximum length was trimmed on save" that names neither the
  // card nor the rows. Dropping them HERE puts the loss in front of contentDropped
  // below, where the honest "some content didn't fit" toast and its one-click undo
  // are waiting. (`stats` below is NOT clamped: nothing synthesizes stats, it is a
  // pass-through, and slicing it would truncate a legacy card's own data.)
  if (shows("bullets") && lines.length) out.bullets = lines.slice(0, MAX_BULLETS);
  if (shows("items") && asItems.length) out.items = asItems.slice(0, MAX_ITEMS);
  if (shows("stats") && stats.length) out.stats = stats;
  if (shows("emoji") && has(src.emoji)) out.emoji = src.emoji;
  if (shows("body") && has(prose)) out.body = prose;
  if (shows("quote")) {
    const q = [src.quote, src.body, src.subtitle, lines[0], src.title].find(has);
    if (q) out.quote = q;
    if (has(src.attribution)) out.attribution = src.attribution;
  }
  if (shows("col1")) {
    if ((src.col1 || []).length || (src.col2 || []).length) {
      if (src.col1) out.col1 = src.col1;
      if (src.col2) out.col2 = src.col2;
      if (has(src.col1Title)) out.col1Title = src.col1Title;
      if (has(src.col2Title)) out.col2Title = src.col2Title;
    } else if (lines.length) {
      // A single list becoming two columns: halve it rather than leaving the
      // right column on seed copy, which reads as a broken comparison.
      const half = Math.ceil(lines.length / 2);
      out.col1 = lines.slice(0, half);
      if (lines.length > 1) out.col2 = lines.slice(half);
      // …and drop the seeded HEADERS for the same reason. `out` starts from
      // defaultSlide("two-col"), which seeds "Before" / "After"; the guarded
      // branch above only carries titles the SOURCE actually had, so a plain
      // bullets card arriving here kept the seed. Halving a six-point "Key risks"
      // list then published "Before" over risks 1-3 and "After" over risks 4-6 —
      // a factually wrong comparison framing, on a live slide, silently. The user
      // never wrote these strings, so clearing them destroys nothing; the fields
      // stay editable and carry a placeholder.
      out.col1Title = "";
      out.col2Title = "";
    }
  }
  if (shows("chartData") && (src.chartData || []).length) {
    out.chartData = src.chartData;
    if (src.chartType) out.chartType = src.chartType;
  }
  if (shows("table") && src.table) out.table = src.table;
  return out;
}
// Did a layout change leave some of the user's writing with nowhere to go (a
// quote card has no room for six bullets; a bullets card has none for a table)?
// A string counts as kept if it survives whole or inside a longer one — a bullet
// that became a box title, or a box title + body joined into one bullet — because
// projection legitimately reshapes text. A card holds a few dozen short strings,
// so the nested scan is far cheaper than the render it precedes, and it is the
// only honest way to tell a lossless restyle from a lossy one.
function contentDropped(before: DeckSlide, after: DeckSlide): boolean {
  const kept: string[] = [];
  eachSlideString(after, (v) => { const t = plainInline(v).trim(); if (t) kept.push(t); return v; });
  let dropped = false;
  eachSlideString(before, (v) => {
    const t = plainInline(v).trim();
    if (t && !kept.some((k) => k.includes(t))) dropped = true;
    return v;
  });
  return dropped;
}

// Popover: a trigger + a click-away/Esc-dismissed floating panel. `render`
// returns the trigger wired to `toggle`; `panel` renders the contents and
// receives a `close` callback. The panel is collision-aware: it opens toward
// `prefer` (up/down) but flips and clamps its height to whatever space is
// available (accounting for the sticky topbar) so the most-used controls are
// never clipped off the viewport. Focus moves into the panel on open, Tab is
// trapped, and focus returns to the trigger on close.
const PST_FOCUSABLE = 'button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])';
// A DISABLED control is still matched by that selector but cannot take focus, so
// every Tab cycle built on it had a dead stop: during an export the disabled
// Export/PDF items absorbed the wrap and focus fell out of the panel entirely.
// The paste dialog already filtered them; this is the shared version so the
// Popover, the theme catalog and present mode all cycle the same way.
function focusablesIn(root: HTMLElement | null): HTMLElement[] {
  if (!root) return [];
  return Array.from(root.querySelectorAll<HTMLElement>(PST_FOCUSABLE)).filter((el) => !el.hasAttribute("disabled"));
}
function Popover({ render, panel, align = "end", prefer = "down", noFlip, placement = "stack", panelClass, title, label }: {
  // triggerProps carries the ARIA the trigger owes a screen reader: that it
  // opens a dialog, and whether that dialog is open right now. It rides along
  // with `open` (which every trigger already spreads into data-open for its
  // styling) so a caller cannot style the open state and forget to announce it.
  render: (p: { toggle: () => void; open: boolean; triggerProps: { "aria-expanded": boolean; "aria-haspopup": "dialog" } }) => React.ReactNode;
  panel: (close: () => void) => React.ReactNode;
  align?: "start" | "end";
  prefer?: "up" | "down";
  // Never flip against `prefer`. For a trigger inside .pst-canvas (overflow-y:
  // auto) an upward panel is clipped by the scroll container and unreachable,
  // while a downward one that runs past the fold merely has to be scrolled to.
  // The card rail lives there, so its three pickers set this.
  noFlip?: boolean;
  // "stack" = above/below the trigger (auto-flip); "left-start" = to the LEFT,
  // top-aligned (used by the right insert rail, Gamma-style).
  placement?: "stack" | "left-start";
  panelClass?: string;
  title?: string;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ place: "up" | "down"; maxH: number }>({ place: prefer, maxH: 520 });
  const wrapRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const close = useCallback(() => setOpen(false), []);

  // Pick up/down + clamp height to the available space. The sticky topbar
  // (~60px) is treated as a top inset so an upward panel never tucks under it.
  const reposition = useCallback(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const r = wrap.getBoundingClientRect();
    const TOPBAR = 60, GAP = 12;
    if (placement === "left-start") {
      // Panel sits to the left, top-aligned to the trigger; clamp to the space
      // from the trigger top down to the viewport bottom.
      const maxH = Math.max(220, Math.floor(window.innerHeight - r.top - GAP));
      setPos((p) => (p.place === "down" && p.maxH === maxH ? p : { place: "down", maxH }));
      return;
    }
    const below = window.innerHeight - r.bottom - GAP;
    const above = r.top - TOPBAR - GAP;
    let place = prefer;
    if (!noFlip) {
      if (prefer === "up" && above < 260 && below > above) place = "down";
      if (prefer === "down" && below < 260 && above > below) place = "up";
    }
    const maxH = Math.max(200, Math.floor(place === "up" ? above : below));
    // Bail when unchanged so scrolling inside the panel doesn't re-render the
    // (up to 13) live slide previews on every wheel tick.
    setPos((p) => (p.place === place && p.maxH === maxH ? p : { place, maxH }));
  }, [prefer, placement, noFlip]);

  useEffect(() => {
    if (!open) return;
    reposition();
    function onDoc(e: MouseEvent) { if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false); }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") { e.stopPropagation(); setOpen(false); return; }
      if (e.key === "Tab" && panelRef.current) {
        const items = focusablesIn(panelRef.current);
        if (!items.length) return;
        const first = items[0], last = items[items.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (!active || !panelRef.current.contains(active)) { e.preventDefault(); first.focus(); }
        else if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
      }
    }
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    const raf = requestAnimationFrame(() => focusablesIn(panelRef.current)[0]?.focus());
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
      triggerRef.current?.focus?.();
    };
  }, [open, reposition]);

  const toggle = () => {
    if (!open) triggerRef.current = wrapRef.current?.querySelector<HTMLElement>("button") || null;
    setOpen((o) => !o);
  };

  return (
    <div className="pst-pop" ref={wrapRef}>
      {render({ toggle, open, triggerProps: { "aria-expanded": open, "aria-haspopup": "dialog" } })}
      {open && (
        <div
          ref={panelRef}
          className={`pst-pop-panel ${placement === "left-start" ? "pst-pop-leftstart" : `pst-pop-${pos.place} pst-pop-${align}`}${panelClass ? " " + panelClass : ""}`}
          style={{ maxHeight: pos.maxH }}
          role="dialog"
          aria-label={label || title}
        >
          {title && <div className="pst-pop-title">{title}</div>}
          <div className="pst-pop-scroll">{panel(close)}</div>
        </div>
      )}
    </div>
  );
}

// InsertPanel renders one insert-rail category: a header (name + description)
// and a grid of block tiles (Gamma-style). The "search" category shows a filter
// box over every block in every category.
function InsertPanel({ cat, ar, onPick }: { cat: InsertCategory; ar: boolean; onPick: (l: LayoutKey, variant?: string) => void }) {
  const [q, setQ] = useState("");
  const isSearch = cat.key === "search";
  const ql = q.trim().toLowerCase();
  const tile = (b: InsertBlock, i: number) => (
    <button key={`${b.layout}-${b.variant || ""}-${i}`} type="button" className="pst-ins-tile" onClick={() => onPick(b.layout, b.variant)}>
      <span className="pst-ins-glyph" aria-hidden="true">{blockIcon(b.layout, b.variant)}</span>
      <span className="pst-ins-name">{ar ? b.ar : b.en}</span>
    </button>
  );
  const head = (
    <div className="pst-ins-head">
      <strong>{ar ? cat.ar : cat.en}</strong>
      <span>{ar ? cat.desc_ar : cat.desc_en}</span>
    </div>
  );
  if (isSearch) {
    const all = INSERT_CATEGORIES.flatMap((c) => c.blocks).filter((b) =>
      !ql || (ar ? b.ar : b.en).toLowerCase().includes(ql) || b.en.toLowerCase().includes(ql) || b.layout.includes(ql) || (b.variant || "").includes(ql));
    return (
      <div className="pst-ins">
        {head}
        <input className="pst-ins-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={ar ? "ابحث عن كتلة…" : "Search blocks…"} dir="auto" />
        <div className="pst-ins-grid">{all.map(tile)}</div>
      </div>
    );
  }
  // Group blocks by section (preserving order), Gamma-style headers.
  const groups: { sec: string; blocks: InsertBlock[] }[] = [];
  for (const b of cat.blocks) {
    const sec = b.sec || "";
    let g = groups.find((x) => x.sec === sec);
    if (!g) { g = { sec, blocks: [] }; groups.push(g); }
    g.blocks.push(b);
  }
  return (
    <div className="pst-ins">
      {head}
      {groups.map((g, gi) => (
        <div key={gi} className="pst-ins-group">
          {g.sec && SEC_LABELS[g.sec] && <div className="pst-ins-section">{ar ? SEC_LABELS[g.sec].ar : SEC_LABELS[g.sec].en}</div>}
          <div className="pst-ins-grid">{g.blocks.map(tile)}</div>
        </div>
      ))}
    </div>
  );
}

// ─── Slide renderer ──────────────────────────────────────────────────────────

// ONE rAF for every heading fitter on the page. fit() (below) writes a style and
// then reads clientWidth/scrollWidth back, so each call forces a synchronous
// layout — and it was wired straight into BOTH a ResizeObserver and a
// MutationObserver, so one edit to one heading could force three of them, and N
// headings on screen forced N interleaved. Queuing into a Set collapses the
// duplicates (the same heading queued twice in a frame fits once) and moves the
// whole batch out of the observer callbacks into a single frame. The FIRST fit of
// a mount deliberately stays synchronous — a heading must never flash unscaled.
const fitQueue = new Set<() => void>();
let fitRaf = 0;
function scheduleFit(fn: () => void) {
  fitQueue.add(fn);
  if (fitRaf) return;
  fitRaf = requestAnimationFrame(() => {
    fitRaf = 0;
    const batch = [...fitQueue];
    fitQueue.clear();
    batch.forEach((f) => f());
  });
}

// Strong-script classes for leafDir below. These are the SAME ranges as
// AssistantMessage.tsx's RTL_CHARS/LTR_CHARS (see baseDir/dirOf there), written
// as code points rather than literals and carrying `g` so they can be COUNTED.
// Kept as a local copy instead of an export so this stays one file — deckExport.ts
// duplicates catRamp for exactly the same reason (see its comment there).
// RTL: Arabic 0600–06FF, Syriac 0700–074F, Arabic Supplement 0750–077F,
// Extended-B 0870–089F, Extended-A 08A0–08FF, Presentation Forms-A FB50–FDFF
// and -B FE70–FEFF, Extended-C 10EC0–10EFF (astral → needs the /u flag).
const LEAF_RTL_CHARS = /[؀-ۿ܀-ݏݐ-ݿࡰ-࢟ࢠ-ࣿﭐ-﷿ﹰ-﻿\u{10EC0}-\u{10EFF}]/gu;
const LEAF_LTR_CHARS = /[A-Za-zÀ-ɏḀ-ỿ]/g;
// leafDir — base direction for ONE deck field, from its DOMINANT script rather
// than its FIRST strong character (what dir="auto" does). Same idea as
// AssistantMessage's dirOf, which its own comment at the components map states
// outright: "DOMINANT script (dirOf, not dir='auto')".
//
// dir="auto" resolves per string off the FIRST strong letter, so inside ONE Arabic
// deck a title opening on a Latin acronym went LTR while its own body stayed RTL —
// the two landed at opposite edges of the same frame — and a field with no strong
// letter at all ("+42%", a bare year) never got the deck's direction either. The
// PPTX has neither problem: deckExport.ts sets rtlMode from `deck.locale` on EVERY
// paragraph, which is why it is the typographically correct one of the two exports.
// Dominant-script + inherit closes most of that gap without forcing a genuinely
// Latin field in an Arabic deck to lay out RTL.
//
// NOT closed, deliberately: a figure like "500B$" or "3.2×" still resolves LTR.
// "B" IS a strong Latin letter (and × falls inside the mirrored À-ɏ range), so
// those strings do have a dominant script — it is just one character long. The
// backlog item that asked for this called them strong-character-free; they are not.
// Making a digit-dominated field defer to the deck is a different rule from this
// one, and it is not written here.
//
// Returns undefined — i.e. NO dir attribute — on a tie, which includes "no strong
// character at all". Every Editable renders inside .dk-slide, which carries an
// explicit dir={dir} minted from deck.locale, so omitting the attribute inherits
// the DECK's direction. That is the fallback, and it is the one the PPTX uses.
//
// Counted over plainInline(value), NOT the raw stored string: the inline markers
// are Latin-only (the `h`/`c`/`2` tag and the a–f of a hex colour, every letter of
// a link's URL), so measuring the markup let a highlight or a link OUTVOTE the
// Arabic it was applied to — `[[h:#fff3bf|نمو]]` scored ltr 6 / rtl 3 and laid a
// short Arabic bullet out LTR inside its own right-aligned card. The error was
// one-directional (markers only ever add Latin), and which swatch the user picked
// decided whether the line flipped. Direction belongs to the RENDERED text, which
// is exactly the projection plainInline already produces for --vlen and the build
// overlay.
function leafDir(value: string): "rtl" | "ltr" | undefined {
  const text = plainInline(value);
  const rtl = text.match(LEAF_RTL_CHARS)?.length || 0;
  const ltr = text.match(LEAF_LTR_CHARS)?.length || 0;
  if (rtl === ltr) return undefined;
  return rtl > ltr ? "rtl" : "ltr";
}

// ── Gamma-style per-part editing ───────────────────────────────────────────
// Every editable region of a card announces WHICH part of the slide it is, in
// the DOM, via data-part (+ data-pi for a row index and data-pf for the list
// field that row belongs to). One hover rail per stage reads those attributes
// and offers a ⋮ whose menu holds the options for THAT part alone — the studio's
// answer to Gamma's block handles, and the reason the permanent slide toolbar
// above every card could be deleted.
//
// A STANDALONE text field is its own part. A field that is one half of a row
// (dk-stat-v / dk-item-t / dk-box-b / …) deliberately is NOT: the useful actions
// there belong to the ROW (move it, duplicate it, delete it), and typing in the
// text needs no menu at all. So this allowlist is the whole contract — a class
// in it resolves to the deck field it edits, and anything absent from it walks
// up to the nearest marked ancestor.
const PART_FIELDS = ["title", "subtitle", "body", "quote", "attribution", "label", "col1Title", "col2Title"] as const;
export type PartField = (typeof PART_FIELDS)[number];
// class → the deck field it edits. NOT every PartField appears here: .dk-col-t
// is one class shared by col1Title and col2Title, so those two name themselves
// through Editable's `part` prop. resolvePart must therefore validate against
// PART_FIELDS (below), never against this map's values.
const FIELD_PARTS: Record<string, PartField> = {
  "dk-title": "title",        // the cover's h1
  "dk-h": "title",            // every content heading
  "dk-subtitle": "subtitle",
  "dk-lead": "subtitle",      // the two-column lead-in — same field, bigger type
  "dk-body": "body",
  "dk-callout-body": "body",
  "dk-quote": "quote",
  "dk-attr": "attribution",
  "dk-label": "label",
};
function fieldPartOf(className?: string): PartField | undefined {
  if (!className) return undefined;
  for (const c of className.split(/\s+/)) { const f = FIELD_PARTS[c]; if (f) return f; }
  return undefined;
}

// The save path's capStr (decks.go) counts RUNES; String.slice counts UTF-16
// units. On astral text (emoji, some CJK extensions) a plain slice cuts earlier
// than the server and can split a surrogate pair, leaving a lone half — a
// replacement glyph committed into the deck. Array.from iterates code points, so
// this cuts where the server would.
function capChars(s: string, n: number): string {
  const cp = Array.from(s);
  return cp.length > n ? cp.slice(0, n).join("") : s;
}

function Editable({ value, tag: Tag, className, part, onCommit, rich, placeholder, onEnter, maxLen }: {
  value: string;
  tag: "h1" | "h2" | "p" | "span" | "div";
  className?: string;
  // Overrides the class-derived part id (FIELD_PARTS). The two-column titles are
  // the only fields whose class (.dk-col-t) is shared by two DIFFERENT deck
  // fields, so they are the only ones that name themselves.
  part?: PartField;
  onCommit?: (v: string) => void;
  // rich: render **bold** as <strong> and round-trip it through editing.
  rich?: boolean;
  // placeholder: shown (via data-ph + CSS :empty::before) when the field is
  // editable and empty, so cleared fields stay visible + clickable.
  placeholder?: string;
  // onEnter: given by LIST fields only. Enter then commits this row and opens a
  // new one below it instead of blurring — see the list wiring in SlideView.
  onEnter?: (v: string) => void;
  // Contenteditable has no native maxLength, so a caller with a server-side
  // character cap (e.g. STAT_VALUE_CAP) got no client-side enforcement at all —
  // unlike the plain <textarea> fields (alt, notes, imagePrompt), which bound
  // themselves with the real attribute. Clamped on COMMIT (blur and the list
  // Enter), not blocked per-keystroke: a live block on a contentEditable has to
  // fight caret placement and IME composition, and none of the caps passed here
  // is a limit a user writes INTO — they are the storage bounds, sized so the
  // only thing that reaches them is a paste or a runaway model. Clamping at
  // commit still guarantees local state never disagrees with what the save path
  // stores, which is the whole point; the cost is that an over-long paste is cut
  // when the caret leaves rather than as it lands.
  maxLen?: number;
}) {
  // Body type is now sized STRUCTURALLY, not by a transform fitter: text fields
  // size relative to their own column (container queries) at a medium token, and
  // each list emits a single shared adaptive scale (with a medium floor) plus a
  // graceful 2-line fallback for genuinely overlong sentences — see the list
  // density pass in SlideView. The v513 per-element transform:scale "fit to one
  // line" was removed: it floored at 0.3 → microscopic, per-item-inconsistent,
  // clipped text that PPTX/PDF export could not reproduce (transform can't reflow
  // or wrap). elRef/setEl are kept — refs are still used for the editable DOM.
  const elRef = useRef<HTMLElement | null>(null);
  const setEl = useCallback((el: HTMLElement | null) => { elRef.current = el; }, []);
  // Shrink-to-ONE-LINE for CONTENT HEADINGS ONLY (.dk-h). A content heading sits
  // above a list that needs every pixel of the box, so keeping it on one line by
  // scaling its font down via transform (transform never changes
  // scrollWidth/clientWidth → no measure loop) buys the list a whole line back.
  // Floored at 0.55 so a long heading stays prominent; below that it wraps.
  //
  // .dk-title (the COVER) is deliberately excluded. It is a display element, not a
  // label: it has nothing beneath it competing for height, it is the one string in
  // the deck that carries `text-wrap: balance`, and the transform does not shrink
  // its layout box — so the fitter produced a cover whose display size was
  // 22.77/characters and whose title→subtitle gap grew with it. At 41 characters a
  // cover rendered one 85px line over an 86px gap; at 42 it snapped back to two
  // full 154px lines. No two covers in a deck library shared a size or a gap, and
  // the 2.76:1 title/subtitle hierarchy almost never rendered. A cover wraps at its
  // designed size and the card-level auto-fit (which now scales a title card about
  // its BOTTOM edge, matching the layout's justify-content: flex-end) is the only
  // fitter it needs.
  // Body/list text is deliberately NOT touched here — it sizes structurally and
  // wraps (the v513 mistake was scaling body text → microscopic).
  const fitLine = /(?:^|\s)dk-h(?:\s|$)/.test(className || "");
  const fieldPart = part || fieldPartOf(className);
  useLayoutEffect(() => {
    if (!fitLine) return;
    const el = elRef.current;
    if (!el) return;
    const cs = getComputedStyle(el);
    el.style.transformOrigin = cs.textAlign === "center" ? "center center"
      : (cs.textAlign === "right" || cs.textAlign === "end" || (cs.textAlign === "start" && cs.direction === "rtl")) ? "right center"
      : "left center";
    // Keep a heading on ONE line by scaling its font down to fit. If it is so long
    // it would have to drop below ~0.55 OF ITS FULL-RAMP SIZE to fit one line, WRAP
    // it to two complete lines instead — a clipped or microscopic heading is never
    // acceptable. "Of its full-ramp size" is load-bearing; see below.
    const fit = () => {
      el.style.whiteSpace = "nowrap";
      el.style.transform = "none";
      const cw = el.clientWidth, sw = el.scrollWidth;
      if (cw > 0 && sw > cw + 1) {
        const s = cw / sw;
        // The wrap decision is taken at --dk-fit = 1, never at whatever the CARD
        // fitter happens to have applied. The two fitters read each other through
        // the DOM: --dk-fit scales this heading's font-size, so sw — and with it
        // s = cw/sw — is a function of it, and a heading whose natural ratio sits
        // just under the threshold flipped to one line the moment SlideView shrank
        // the ramp. That returns a whole line of height, so the card fits, so
        // --dk-fit is removed, so the heading wraps again. Every state in that cycle
        // is a settled geometry, which is exactly what SlideView's echo guard cannot
        // suppress (it only drops passes where nothing moved), and FIT_PROBES bounds
        // one pass, not the number of passes — the pumping card, arrived at by two
        // fitters instead of one.
        // Font size is linear in --dk-fit, so s * fit is the ratio this heading
        // WOULD have at full ramp: the branch below becomes a pure function of the
        // string and the column width, identical at every --dk-fit, and neither
        // fitter can flip the other's answer. The SCALE still uses the live ratio —
        // it has to fit the size actually painted — and a transform moves no box, so
        // applying it feeds nothing back into either observer.
        const fitVar = parseFloat(getComputedStyle(el).getPropertyValue("--dk-fit")) || 1;
        if (s * fitVar >= 0.55) { el.style.transform = `scale(${s})`; }
        // Release the wrap by REMOVING the inline value, not by assigning
        // "normal". Since Chrome 114 `white-space` is a shorthand over
        // white-space-collapse + text-wrap, so `el.style.whiteSpace = "normal"`
        // also writes `text-wrap: wrap` inline — which outranks any `text-wrap:
        // balance/pretty` in the stylesheet, on exactly the headings long enough to
        // need it. removeProperty hands the element back to the stylesheet.
        else { el.style.removeProperty("white-space"); el.style.transform = "none"; }
      }
    };
    fit();
    if (typeof document !== "undefined" && document.fonts) document.fonts.ready.then(fit);
    // Present mode mounts + ANIMATES the stage and swaps the web font AFTER the first
    // measure (fallback font is narrower → no overflow detected → no scale → then the
    // real font paints and the heading clips), and its re-renders can bypass the
    // observers. So there — and only there — re-fit a handful of times over the first
    // ~1.4s to reliably catch the settled layout.
    // This used to run for EVERY heading in the document. Opening a 13-card deck
    // mounts 13 canvas stages plus 13 rail thumbnails, so nine ticks per heading
    // became hundreds of forced synchronous layouts inside the first 1.44s — the
    // single largest cost in the feature, and invisible everywhere but present mode:
    // nothing else animates in or swaps fonts late, and fit() + document.fonts.ready
    // + the resize/mutation observers below already cover those views.
    let iv: ReturnType<typeof setInterval> | null = null;
    if (el.closest(".pst-present")) {
      let n = 0;
      iv = setInterval(() => { fit(); if (++n >= 9 && iv) { clearInterval(iv); iv = null; } }, 160);
    }
    // Both observers refit through the shared rAF queue (see scheduleFit): a
    // resize and a text mutation in the same frame collapse to ONE forced layout
    // for this heading instead of one apiece.
    const queueFit = () => scheduleFit(fit);
    const ro = new ResizeObserver(queueFit); ro.observe(el);
    const mo = new MutationObserver(queueFit); mo.observe(el, { childList: true, characterData: true, subtree: true });
    // Drop any queued refit for this heading too — otherwise the next frame fits a
    // detached element that has already unmounted.
    return () => { if (iv) clearInterval(iv); ro.disconnect(); mo.disconnect(); fitQueue.delete(fit); };
  }, [fitLine, value]);
  // ONE resolver for BOTH branches — the editable one below passes the same
  // value through leafDir. It used to be dir="auto" on both, which is
  // first-strong-character resolution: an Arabic bullet opening on a Latin
  // acronym flipped LTR against the rest of its own card. Both branches must keep
  // agreeing, or editing and presenting lay the same string out differently — the
  // exact bug the read-only branch was given a dir for in the first place.
  const leafDirAttr = leafDir(value);
  if (!onCommit) {
    // The read-only branch — thumbnails, present mode, the PDF raster, every
    // export — once had no dir at all, so a bullet aligned one way while being
    // edited and the other way everywhere it was actually shown. Same resolver,
    // same result: what you edit is what you present.
    return rich
      ? <Tag ref={setEl} className={className} dir={leafDirAttr} dangerouslySetInnerHTML={{ __html: renderInlineHTML(value) }} />
      : <Tag ref={setEl} className={className} dir={leafDirAttr}>{value}</Tag>;
  }
  // Accessible name for the bare contentEditable: humanize the dk-* field token
  // from className (e.g. "dk-callout-body" → "callout body"); generic fallback
  // for unclassed fields (e.g. list-item spans).
  const fieldLabel = (className || "").split(/\s+/).find((c) => c.startsWith("dk-"))?.slice(3).replace(/-/g, " ").trim() || "Editable text";
  const handlers = {
    className,
    contentEditable: true,
    suppressContentEditableWarning: true,
    spellCheck: false,
    // Per-field bidi: let each leaf field resolve its own base direction so an
    // English title in an Arabic deck (or vice-versa) lays out + carets right.
    // Undefined (a field with no dominant script — "42%", or empty while the
    // placeholder shows) leaves the attribute off and inherits .dk-slide's deck
    // direction, which is also the direction the caret starts in. That is right:
    // typing into an empty field in an Arabic deck should begin RTL.
    dir: leafDirAttr,
    role: "textbox",
    "aria-label": fieldLabel,
    "data-ph": placeholder,  // CSS :empty::before placeholder when cleared
    // Every deck field is a flat single-line string, so no field is ever a
    // multiline text box: Enter blurs, except in a LIST, where it opens the next
    // row (still one string per row) — see onEnter below.
    "aria-multiline": false,
    // Marks rich fields so the floating selection toolbar (SelectionToolbar)
    // knows it may apply B/I/U/S to the live selection here.
    ...(rich ? { "data-rich-edit": "1" } : {}),
    // Names this field for the per-part hover rail. Emitted whether or not the
    // field is editable: a read-only SlideView (thumbnail, picker preview,
    // present mode) simply has no rail mounted over it, and keeping the markup
    // identical across all of them is what lets one memoized component serve
    // every surface.
    ...(fieldPart ? { "data-part": fieldPart } : {}),
    onBlur: (e: React.FocusEvent<HTMLElement>) => {
      const el = e.currentTarget;
      const raw = rich ? serializeInline(el) : (el.textContent || "").trim();
      const v = maxLen ? capChars(raw, maxLen) : raw;
      if (v !== value) { onCommit(v); return; }
      // Once the stored value is already AT the cap, the clamp commits nothing —
      // v === value, React re-renders nothing, and the over-long text the user
      // just typed stays painted over the shorter string state and the server
      // hold (type past the cap, blur, type more, blur). React owns this node's
      // children only when `value` changes, so in that one case we have to put
      // the clamped string back into the DOM ourselves.
      if (v !== raw) {
        if (rich) el.innerHTML = renderInlineHTML(v); else el.textContent = v;
      }
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
      // B/I/U have native contentEditable shortcuts; add strike on Ctrl/⌘+Shift+S.
      if (rich && (e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === "s" || e.key === "S")) {
        e.preventDefault(); document.execCommand("strikeThrough"); return;
      }
      // Every field is a flat single-line string in the deck model. Ignore the
      // Enter that CONFIRMS an IME candidate (isComposing / keyCode 229) so
      // composed input (Arabic/CJK/Indic) isn't dropped + the field ejected.
      if (e.key === "Enter") {
        if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
        e.preventDefault();
        // In a list, Enter is "next point", not "I'm done": commit this row and
        // hand the caret to a fresh one below it. Building a five-point list used
        // to cost five type → blur → mouse → click "+" → select-all cycles, with
        // the "+" at opacity .45 as the only way to add a row at all. Outside a
        // list there is nothing to continue, so Enter still commits + blurs.
        // Clamped like the blur commit: Enter is the OTHER way a list row is
        // written, and leaving it unclamped would let the whole cap be walked
        // past by typing a long point and pressing Enter instead of clicking off.
        if (onEnter) {
          const raw = rich ? serializeInline(e.currentTarget) : (e.currentTarget.textContent || "").trim();
          onEnter(maxLen ? capChars(raw, maxLen) : raw);
          return;
        }
        (e.currentTarget as HTMLElement).blur();
      }
    },
    onPaste: (e: React.ClipboardEvent<HTMLElement>) => {
      // Plain text only: rich-HTML paste would inject live markup that the
      // blur commit then flattens unpredictably.
      e.preventDefault();
      // Deck fields are flat single-line strings — collapse newlines to single
      // spaces so a multiline paste doesn't inject <div>/<br> that serialize to
      // glued words ("Revenue grew" + "by 40%" → "Revenue grewby 40%").
      const txt = e.clipboardData.getData("text/plain").replace(/\s*[\r\n]+\s*/g, " ");
      document.execCommand("insertText", false, txt);
    },
  };
  // rich: the visible content is parsed HTML; on blur we serialize <strong>
  // back to **markers**. Plain mode renders the raw string as a text child.
  return rich
    ? <Tag {...handlers} ref={setEl} dangerouslySetInnerHTML={{ __html: renderInlineHTML(value) }} />
    : <Tag {...handlers} ref={setEl}>{value}</Tag>;
}

// Floating B/I/U/S toolbar — Gamma-style inline text toolbar. Appears above any
// non-empty selection made inside a rich Editable ([data-rich-edit]). Buttons
// preventDefault on mousedown so focus stays in the field and execCommand
// applies to the live selection; the field's blur handler then serializes the
// formatting back to **/*/__/~~ markers via serializeInline.
// Curated per-card background palette (6 dark + 6 light; cardStyle() picks a
// readable ink for each).
const CARD_COLORS = ["#0d1b2a", "#16213e", "#1b2a1e", "#2d2438", "#3a2118", "#101012", "#fffdf8", "#eef2f7", "#eef7f0", "#fdeef0", "#f3eefa", "#fff7e6"];
// Curated text + highlight palettes for the selection-toolbar "A" picker.
const TEXT_SWATCHES = ["#111111", "#e5484d", "#e8590c", "#f08c00", "#2b8a3e", "#1971c2", "#7048e8", "#868e96"];
const HILITE_SWATCHES = ["#fff3bf", "#ffe3e3", "#ffe8cc", "#d3f9d8", "#d0ebff", "#ffdeeb", "#e5dbff", "#ced4da"];
function SelectionToolbar({ ar }: { ar: boolean }) {
  const [st, setSt] = useState<{ top: number; left: number; below: boolean; b: boolean; i: boolean; u: boolean; s: boolean; link: boolean } | null>(null);
  const [linkMode, setLinkMode] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [colorMode, setColorMode] = useState(false);
  const linkModeRef = useRef(false);
  const colorModeRef = useRef(false);
  linkModeRef.current = linkMode;
  colorModeRef.current = colorMode;
  const savedRange = useRef<Range | null>(null);
  // The LAST live selection compute() saw, plus the rich field that owned it.
  // Every button applies on mousedown (so focus never leaves the field), which
  // leaves the keyboard with no route at all: Enter/Space fire `click` with focus
  // ON THE BUTTON, and execCommand needs a live selection in a focused editable.
  // Re-installing this pair first is exactly what applyLink already does.
  const lastSel = useRef<{ host: HTMLElement; range: Range } | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const toolRef = useRef<HTMLDivElement | null>(null);
  const compute = useCallback(() => {
    // keep the toolbar pinned while editing a URL or picking a colour
    if (typeof window === "undefined" || linkModeRef.current || colorModeRef.current) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) { setSt(null); return; }
    const range = sel.getRangeAt(0);
    let node: Node | null = range.commonAncestorContainer;
    let host: HTMLElement | null = null;
    let inLink = false;
    while (node) {
      if (node.nodeType === 1) {
        const el = node as HTMLElement;
        if (el.tagName === "A") inLink = true;
        if (el.getAttribute?.("data-rich-edit") === "1") { host = el; break; }
      }
      node = node.parentNode;
    }
    if (!host) { setSt(null); return; }
    const r = range.getBoundingClientRect();
    if (r.width < 1 && r.height < 1) { setSt(null); return; }
    lastSel.current = { host, range: range.cloneRange() };
    const q = (c: string): boolean => { try { return document.queryCommandState(c); } catch { return false; } };
    // MOB-44: flip below the selection when it would collide with the sticky
    // chrome above the canvas rather than a hardcoded 56px band. Two candidates
    // now, not one: the panel dock only exists while a panel is open (the
    // permanent action bar it used to sit under is gone), so on an ordinary edit
    // the topbar is the thing the toolbar must clear. 56 remains the floor for
    // the frame before either has mounted.
    const bottomOf = (sel: string) => document.querySelector(sel)?.getBoundingClientRect().bottom ?? 0;
    const flipY = Math.max(bottomOf(".pst-actionbar-dock"), bottomOf(".pst-topbar"), 56);
    const below = r.top < flipY;
    // MOB-2: clamp the horizontal centre so the toolbar (and its 248px link
    // input) never overflow the viewport near a card edge. The toolbar is
    // centred on `left` via translateX(-50%), so keep half its width clear of
    // each side. Measure the live width when available; otherwise use a safe
    // constant.
    const half = (toolRef.current?.offsetWidth || 300) / 2;
    const centerX = r.left + r.width / 2;
    const left = Math.min(Math.max(centerX, half + 8), window.innerWidth - half - 8);
    setSt({ top: below ? r.bottom : r.top, left, below, b: q("bold"), i: q("italic"), u: q("underline"), s: q("strikeThrough"), link: inLink });
  }, []);
  useEffect(() => {
    document.addEventListener("selectionchange", compute);
    window.addEventListener("scroll", compute, true);
    window.addEventListener("resize", compute);
    return () => {
      document.removeEventListener("selectionchange", compute);
      window.removeEventListener("scroll", compute, true);
      window.removeEventListener("resize", compute);
    };
  }, [compute]);
  // Cmd/Ctrl+K opens the link editor for the current rich-field selection.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!((e.metaKey || e.ctrlKey) && (e.key === "k" || e.key === "K"))) return;
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
      let n: Node | null = sel.getRangeAt(0).commonAncestorContainer;
      while (n) { if (n.nodeType === 1 && (n as HTMLElement).getAttribute?.("data-rich-edit") === "1") break; n = n.parentNode; }
      if (!n) return;
      e.preventDefault();
      savedRange.current = sel.getRangeAt(0).cloneRange();
      setLinkUrl(""); setLinkMode(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => { if (linkMode) inputRef.current?.focus(); }, [linkMode]);
  // Dismiss the link/colour editors on an outside click (Esc/apply also close).
  useEffect(() => {
    if (!linkMode && !colorMode) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && t.closest?.(".pst-seltool")) return;
      linkModeRef.current = false; colorModeRef.current = false;
      setLinkMode(false); setColorMode(false); savedRange.current = null;
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [linkMode, colorMode]);
  if (!st) return null;
  const exec = (cmd: string) => { try { document.execCommand(cmd); } catch { /* unsupported */ } compute(); };
  const run = (cmd: string) => (e: React.MouseEvent) => { e.preventDefault(); exec(cmd); };
  // Keyboard route for every control. `e.detail === 0` is the standard "this click
  // came from Enter/Space, not a mouse" test, so a real click — which already ran
  // its onMouseDown handler — never applies the command twice. Restores the field
  // + selection first, because focus is on the button by the time click fires.
  // Without this the whole toolbar is keyboard-dead: inline code, colour,
  // highlight and Clear formatting have no shortcut to fall back on (WCAG 2.1.1).
  const kb = (fn: () => void) => (e: React.MouseEvent) => {
    if (e.detail !== 0) return;
    e.preventDefault();
    const s = lastSel.current;
    if (s && document.contains(s.host)) {
      s.host.focus();
      const sel = window.getSelection();
      if (sel) { sel.removeAllRanges(); sel.addRange(s.range); }
    }
    fn();
  };
  const doOpenLink = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount) savedRange.current = sel.getRangeAt(0).cloneRange();
    setLinkUrl(""); setLinkMode(true);
  };
  const openLink = (e: React.MouseEvent) => { e.preventDefault(); doOpenLink(); };
  const closeLink = () => { linkModeRef.current = false; setLinkMode(false); savedRange.current = null; compute(); };
  const applyLink = () => {
    const url = linkUrl.trim();
    const range = savedRange.current;
    linkModeRef.current = false; setLinkMode(false);
    if (range) {
      // Refocus the rich field that held the selection so execCommand applies there.
      let host: Node | null = range.commonAncestorContainer;
      while (host && !(host.nodeType === 1 && (host as HTMLElement).getAttribute?.("data-rich-edit") === "1")) host = host.parentNode;
      (host as HTMLElement | null)?.focus();
      const sel = window.getSelection();
      if (sel) { sel.removeAllRanges(); sel.addRange(range); }
      if (!url) { try { document.execCommand("unlink"); } catch { /* */ } }
      else if (/^(https?:\/\/|mailto:)/i.test(url) && !/["'<>`]/.test(url)) { try { document.execCommand("createLink", false, url); } catch { /* */ } }
    }
    savedRange.current = null;
    compute();
  };
  const doWrapCode = () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return;
    const esc = sel.toString().replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    try { document.execCommand("insertHTML", false, `<code>${esc}</code>`); } catch { /* */ }
    compute();
  };
  const wrapCode = (e: React.MouseEvent) => { e.preventDefault(); doWrapCode(); };
  const doOpenColor = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount) savedRange.current = sel.getRangeAt(0).cloneRange();
    setColorMode(true);
  };
  const openColor = (e: React.MouseEvent) => { e.preventDefault(); doOpenColor(); };
  const applyColor = (kind: "fore" | "back", color: string) => {
    const range = savedRange.current;
    colorModeRef.current = false; setColorMode(false);
    if (range) {
      let host: Node | null = range.commonAncestorContainer;
      while (host && !(host.nodeType === 1 && (host as HTMLElement).getAttribute?.("data-rich-edit") === "1")) host = host.parentNode;
      (host as HTMLElement | null)?.focus();
      const sel = window.getSelection();
      if (sel) { sel.removeAllRanges(); sel.addRange(range); }
      try {
        document.execCommand("styleWithCSS", false, "true");
        const ok = document.execCommand(kind === "fore" ? "foreColor" : "hiliteColor", false, color);
        if (!ok && kind === "back") document.execCommand("backColor", false, color); // Firefox
      } catch { /* unsupported */ }
    }
    savedRange.current = null;
    compute();
  };
  return createPortal(
    <div ref={toolRef} className={`pst-seltool${st.below ? " below" : ""}`} style={{ top: st.top, left: st.left }} onMouseDown={(e) => e.preventDefault()} role="toolbar" aria-label={ar ? "تنسيق النص" : "Text formatting"}>
      {linkMode ? (
        <div className="pst-stlink">
          <input ref={inputRef} className="pst-stlink-in" value={linkUrl} dir="ltr" spellCheck={false}
            onChange={(e) => setLinkUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); applyLink(); }
              else if (e.key === "Escape") { e.preventDefault(); closeLink(); }
            }}
            placeholder="https://…  ·  Enter to apply, empty to remove" />
          <button type="button" className="pst-stb" onMouseDown={(e) => { e.preventDefault(); applyLink(); }} onClick={kb(applyLink)} title={ar ? "تطبيق" : "Apply"} aria-label={ar ? "تطبيق الرابط" : "Apply link"}>{I.check}</button>
        </div>
      ) : colorMode ? (
        <div className="pst-stcolor">
          <div className="pst-stcolor-row">
            <span className="pst-stcolor-lbl" aria-hidden="true">A</span>
            {TEXT_SWATCHES.map((c) => (
              <button key={c} type="button" className="pst-swatch" style={{ background: c }}
                onMouseDown={(e) => { e.preventDefault(); applyColor("fore", c); }} onClick={kb(() => applyColor("fore", c))} title={ar ? `لون النص ${c}` : `Text ${c}`} aria-label={ar ? `لون النص ${c}` : `Text colour ${c}`} />
            ))}
          </div>
          <div className="pst-stcolor-row">
            <span className="pst-stcolor-lbl hl" aria-hidden="true">▮</span>
            {HILITE_SWATCHES.map((c) => (
              <button key={c} type="button" className="pst-swatch" style={{ background: c }}
                onMouseDown={(e) => { e.preventDefault(); applyColor("back", c); }} onClick={kb(() => applyColor("back", c))} title={ar ? `تمييز ${c}` : `Highlight ${c}`} aria-label={ar ? `تمييز ${c}` : `Highlight ${c}`} />
            ))}
          </div>
        </div>
      ) : (
        <>
          <button type="button" className={`pst-stb b${st.b ? " on" : ""}`} onMouseDown={run("bold")} onClick={kb(() => exec("bold"))} title={ar ? "عريض (Ctrl/⌘+B)" : "Bold (Ctrl/⌘+B)"} aria-label={ar ? "عريض" : "Bold"}>B</button>
          <button type="button" className={`pst-stb i${st.i ? " on" : ""}`} onMouseDown={run("italic")} onClick={kb(() => exec("italic"))} title={ar ? "مائل (Ctrl/⌘+I)" : "Italic (Ctrl/⌘+I)"} aria-label={ar ? "مائل" : "Italic"}>I</button>
          <button type="button" className={`pst-stb u${st.u ? " on" : ""}`} onMouseDown={run("underline")} onClick={kb(() => exec("underline"))} title={ar ? "تسطير (Ctrl/⌘+U)" : "Underline (Ctrl/⌘+U)"} aria-label={ar ? "تسطير" : "Underline"}>U</button>
          <button type="button" className={`pst-stb s${st.s ? " on" : ""}`} onMouseDown={run("strikeThrough")} onClick={kb(() => exec("strikeThrough"))} title={ar ? "يتوسطه خط (Ctrl/⌘+Shift+S)" : "Strikethrough (Ctrl/⌘+Shift+S)"} aria-label={ar ? "يتوسطه خط" : "Strikethrough"}>S</button>
          <span className="pst-stsep" />
          <button type="button" className="pst-stb mono" onMouseDown={wrapCode} onClick={kb(doWrapCode)} title={ar ? "كود مضمّن" : "Inline code"} aria-label={ar ? "كود مضمّن" : "Inline code"}>{"</>"}</button>
          <button type="button" className={`pst-stb lnk${st.link ? " on" : ""}`} onMouseDown={openLink} onClick={kb(doOpenLink)} title={ar ? "رابط (Ctrl/⌘+K)" : "Link (Ctrl/⌘+K)"} aria-label={ar ? "رابط" : "Link"}>{I.link}</button>
          <button type="button" className="pst-stb apos" onMouseDown={openColor} onClick={kb(doOpenColor)} title={ar ? "لون النص والتمييز" : "Text colour & highlight"} aria-label={ar ? "لون النص" : "Text colour"}>A</button>
          <span className="pst-stsep" />
          <button type="button" className="pst-stb clr" onMouseDown={run("removeFormat")} onClick={kb(() => exec("removeFormat"))} title={ar ? "مسح التنسيق" : "Clear formatting"} aria-label={ar ? "مسح التنسيق" : "Clear formatting"}>⌫</button>
        </>
      )}
    </div>,
    document.body,
  );
}

// Centered glyph for the image-loading skeleton: a picture icon + a soft pulsing
// dot so it reads clearly as "an image is being generated here".
function ImgSkelGlyph() {
  return (
    <span className="dk-img-skel-glyph">
      <svg viewBox="0 0 24 24" width="28" height="28" fill="none" aria-hidden="true">
        <rect x="3" y="4.5" width="18" height="15" rx="2.4" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="8.5" cy="10" r="1.7" fill="currentColor" />
        <path d="M4 16.5l4.6-5 3.4 3.8 3-2.4 4 3.6" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
      </svg>
      <span className="dk-img-skel-dot" />
    </span>
  );
}

// ── Per-list adaptive sizing (replaces the deleted per-element transform fitter)
// One size for the WHOLE list, computed from DATA (not measured pixels) so the
// editor, thumbnails, present mode and PPTX/PDF export all agree. Every item in a
// list shares one size → no ransom-note inconsistency. Returns a density bucket
// (drives grid/spacing), a multiplier `fs` in [FLOOR..1] applied to the medium
// body token via `calc(var(--dk-fs-body) * var(--dk-fs))`, and an `overflow`
// flag: when the longest item can't fit even at the floor it wraps to a graceful
// 2 lines (CSS line-clamp) instead of shrinking into microscopic text.
//   texts:   the list items' visible strings (markers stripped before counting)
//   cols:    how many grid columns the list lays out in (narrower cell ⇒ fewer
//            chars fit per line ⇒ smaller k budget). It MUST be the count the
//            stylesheet actually lays out, not the count the renderer wishes for
//            — see the icons grid, which is 2-across for every n ≥ 2.
//   opts.dir: the deck's direction. RTL is not a cosmetic flag here: .dk-slide
//            [dir="rtl"] multiplies the whole ramp by --dk-fs-scale: 1.09, so the
//            same box holds 1/1.09 as many characters per line. The model was
//            script-blind and priced Arabic as if it rendered at Latin size,
//            which is the one direction a fit model must never err in. The
//            correction is NOT one number, though — see charBudget below: which
//            cap binds decides its SIGN.
//   opts.chars: an explicit per-line character budget, for a container whose
//            width is NOT slide-width/cols (a two-col column is a half-width box
//            that still lays its list out in ONE column). Passing it also says
//            which cap binds: a fraction-of-the-card column is capped by `100%`,
//            a fixed width that does not move with the font, where the default
//            full-width list is capped by a `ch` measure that does.
// FLOOR 0.82 of the medium token ≈ 1.9cqw effective (~24px) — never lower.
const LIST_FS_FLOOR = 0.82;
// The lowest scale the last-resort card fitter will apply. Below this the shrink
// stops being a fit and starts being illegible, so we clamp — which means a card
// needing less than FIT_FLOOR is CLIPPED by .dk-slide's overflow:hidden, not
// merely small. Everything that reports on overflow compares the RAW requirement
// against this constant to tell those two states apart, so it lives here rather
// than as a literal in the measure and again in the badge.
// This is now the floor of the SECOND stage only (the transform backstop); the
// type stage below runs first and hands it a much smaller residual.
const FIT_FLOOR = 0.55;
// The lowest --dk-fit the TYPE stage will apply, before the per-stage ramp floor
// below is even considered. 0.6 of the ramp is the point where the composition
// (measures, gaps, the relationship between a heading and its body) stops being
// the one the layout was drawn for; past it, shrinking the whole card uniformly is
// the more honest answer, so the backstop takes over. It also bounds the type
// stage on the three preview surfaces, which zero the px floors and would
// otherwise have no lower bound at all.
const FIT_VAR_FLOOR = 0.6;
// How much of the transform-only outcome stage 1 must still deliver for its type
// cut to be worth taking, in the case where the two stages stop composing and
// start COMPETING. Two exits reach it. When even FIT_VAR_FLOOR overflows, stage 2
// runs anyway, and it scales the WHOLE card — so every pixel stage 1 failed to
// remove comes straight back as a smaller `t`. When the bisection SUCCEEDS the
// competition is the mirror image: stage 2 does not run at all, so stage 1 pays
// the whole overflow out of the type alone while the padding and the ornaments
// keep their natural size. Either way the comparison is net type with stage 1
// against net type under the transform alone. Net type is (lo × avail/nLo) with
// stage 1 and (avail/n0) without it, and the ratio between those two is
// lo × n0 / nLo (on the bisection exit, best.f × n0 / avail). On a card whose
// height is text that ratio is ~0.96-1.0 (the ramp removes nearly everything the
// transform would have had to). On a card whose height is a FIXED GRAPHIC BOX —
// .dk-cycle and .dk-chart-svg are `max-width: NNcqw; aspect-ratio: 1`, and neither
// cqw nor aspect-ratio consumes --dk-fit — it is ~0.62: the ramp shrinks the
// heading, buys ~3% of the height, and costs 40% of the type while the ring is
// untouched. 0.75 sits between the two populations with room on both sides.
const FIT_STAGE1_YIELD = 0.75;
// The --dk-fs-body cqw coefficient from presentation.css, mirrored here so the fit
// can predict where the ramp's px floor starts binding. Kept beside RTL_FS_SCALE
// for the same reason and with the same contract: the ramp is settled, this is a
// READ of it, and if that coefficient ever moves this constant moves with it.
const BODY_CQW = 2.3;
// Slack before a card counts as overflowing. Sub-pixel and rounding differences
// between scrollHeight and clientHeight are not overflow, and treating them as
// overflow is how a fitter starts applying a 0.998 scale to cards that fit.
const FIT_SLACK_PX = 4;
// Hysteresis on the re-measure guard: a geometry that moved by less than this is
// the same geometry. Applying --dk-fit re-wraps text, which resizes the box, which
// notifies the ResizeObserver — without a dead band the last sub-pixel of that
// echo is enough to start another pass, and passes that start each other are the
// pumping card this mechanism exists to avoid.
const FIT_HYST_PX = 1;
// Bisection steps the type stage may spend AFTER it has measured the card at its
// natural size and at the floor. Three halvings of a bracket at most 0.4 wide
// leave it 0.05 wide — 2.2px of body type on a 1920 stage — for five measurements
// worst case, and the loop is bounded by this constant, not by the content.
const FIT_PROBES = 3;
// ...and it stops early once the bracket is narrower than this, because 0.02 of the
// multiplier is 0.9px of body type on a 1920 stage and less on anything smaller.
// A card that is barely over therefore costs three measurements, not five: the
// proportional first probe lands inside 0.02 of 1 and there is nothing left to
// halve. It doubles as the "no interval to search" test on a narrow stage.
const FIT_STEP = 0.02;
// The RTL size bump the deck stylesheet applies to the whole ramp
// (presentation.css `.dk-slide[dir="rtl"] { --dk-fs-scale: 1.09 }`). Kept as a
// named constant so the fit model and the stylesheet can be checked against each
// other; if that declaration changes, this must change with it.
const RTL_FS_SCALE = 1.09;
// Mean glyph advance of IBM Plex Sans Arabic as a fraction of DM Sans's at the
// same em — presentation.css's own measured figures beside the two '0' widths,
// ~0.42em Arabic against ~0.50em Latin. Needed only where a FIXED-WIDTH cap binds:
// there the box does not move with the font, so how many characters fit is decided
// by the advance and the 1.09 bump together. Where a `ch` cap binds, the box IS
// measured in the current font's advance and this term cancels out of the ratio.
const RTL_ADVANCE_RATIO = 0.84;
// The per-line budget for a list that renders inside .dk-card-text — the text half
// of a split-image card, 1fr of a 1.42fr+1fr grid = 930.65px at a 1920 stage. That
// column is a size container and re-declares --dk-fs-body at 4cqw of ITSELF
// (presentation.css), so it holds 930.65/37.226 = 25.0 em-widths against the 34.1
// a full-width bullet gets from min(1651.2px, 62ch)/44.16 — ~0.73 of the measure.
// 46 × 0.73 ≈ 34. Passing the full-width 46 priced every image-bearing card at
// 1.35× the measure it actually has: fs came out an eighth too large and, worse,
// the `overflow` test (which drives the 2-line clamp) fired at 56 characters where
// it should fire at 42, so the clamp that bounds an overlong bullet never engaged
// on the cards with half the width. Same correction col1/col2 already spend, for
// the same half-a-card reason; it was reasoned out there and never carried across.
// Exported so deckExport.ts can reach the one declaration instead of keeping its
// own copy: the PPTX branches size their text off the same measure, and a second
// literal drifts silently the first time the derivation above is re-run.
export const SPLIT_TEXT_CHARS = 34;
type DensityOpts = { dir?: "rtl" | "ltr"; chars?: number };
function listDensity(texts: (string | undefined)[], cols = 1, opts: DensityOpts = {}): { density: "roomy" | "medium" | "compact"; fs: number; overflow: boolean } {
  const lens = texts.map((t) => plainInline(t || "").trim().length);
  const longestLen = lens.length ? Math.max(...lens) : 0;
  const itemCount = texts.length;
  // Chars that comfortably fit on ONE line at the medium token, per column. Tuned
  // so a ~medium sentence in a full-width single column (~46 chars) lands at fs≈1.
  // The RTL correction has two regimes and its SIGN flips between them, so it
  // cannot be one unconditional divide. What decides the regime is whether the
  // container's WIDTH moves with the font, and there are exactly two shapes that
  // reach here:
  //   • the full-width single column — no explicit measure and one track. The
  //     binding cap is a `ch` measure (min(100%, 62ch), 44ch in RTL), which scales
  //     with the font. Arabic renders the same tokens 1.09x larger and the ch cap
  //     does not buy that back, so the box holds 1/1.09 as many characters. Divide.
  //   • everything else — an explicit opts.chars (.dk-card-text, a col1/col2 half)
  //     OR cols > 1, which is the same statement written as a divisor: 46/cols IS a
  //     fraction-of-the-card model, and the 2-across icons/steps/boxes grids and the
  //     table reach it that way, with `100%` binding and the box width NOT moving
  //     with the font. There Arabic fits MORE: its glyphs are narrower per em
  //     (RTL_ADVANCE_RATIO), which outruns the 1.09 bump, so the budget goes UP by
  //     1/(0.84 × 1.09) ≈ 1.09.
  // Dividing in both regimes priced an Arabic split-image bullet at 34/1.09 ≈ 31
  // against a real ~37: the shared --dk-fs sat at the 0.82 floor while the English
  // twin was still at 0.895, and the 3-line clamp engaged on ordinary Arabic
  // bullets the English side wrapped in full. Keying the test on opts.chars ALONE
  // left the multi-track grids on the divide — the identical ~16% shortfall, on a
  // container that is a fraction of the card for the identical reason — and made
  // the "container is full width" claim above false for every one of them.
  const measure = opts.chars ?? 46 / Math.max(1, cols);
  const fullWidth = opts.chars == null && cols <= 1;
  const charBudget = opts.dir !== "rtl" ? measure
    : fullWidth ? measure / RTL_FS_SCALE
      : measure / (RTL_ADVANCE_RATIO * RTL_FS_SCALE);
  // Length-driven scale (clamped to the floor) blended with a gentle count step:
  // long sentences AND long lists both nudge the shared size down a touch.
  const byLen = longestLen > 0 ? Math.min(1, charBudget / longestLen) : 1;
  const byCount = itemCount >= 6 ? 0.92 : itemCount >= 4 ? 0.96 : 1;
  const fs = Math.max(LIST_FS_FLOOR, Math.min(1, byLen * byCount));
  // Would the longest item still overflow one line at the FLOOR? → wrap to 2 lines
  // rather than going below the floor (the user's stated preference).
  const overflow = longestLen > 0 && (charBudget / longestLen) < LIST_FS_FLOOR;
  const density: "roomy" | "medium" | "compact" =
    fs >= 0.97 && itemCount <= 4 ? "roomy" : fs <= 0.86 || itemCount >= 6 ? "compact" : "medium";
  return { density, fs, overflow };
}
// Spread the density result onto a list container as data-attrs + the --dk-fs var.
function densityProps(texts: (string | undefined)[], cols = 1, opts: DensityOpts = {}): {
  "data-density": string; "data-overflow"?: "2"; style: React.CSSProperties;
} {
  const d = listDensity(texts, cols, opts);
  return {
    "data-density": d.density,
    ...(d.overflow ? { "data-overflow": "2" as const } : {}),
    style: { ["--dk-fs" as string]: d.fs.toFixed(3) } as React.CSSProperties,
  };
}
// The "bar" stat's decoration is a 78%-wide track with a hard-coded 68% fill
// (presentation.css .dk-stats[data-variant="bar"] .dk-stat-deco::after), so the
// mark and the digits beside it are two independent claims and the mark is
// wrong on every card but one. This binds it to the value — but ONLY where the
// value IS a proportion. Reading "$12.5M" as a 12.5% bar is not an improvement
// on a constant: the stat grid holds up to four unrelated figures with no shared
// maximum, so outside 0-100% there is no scale to draw against. Anything else
// returns null, nothing is emitted, and the stylesheet keeps its fallback —
// which is exactly today's rendering. Commas are stripped as thousands
// separators before the match, so "12,5%" scores 125 and is REJECTED rather than
// silently redrawn as 12.5%.
// ── Per-image scrim alpha (--dk-scrim-a) ─────────────────────────────────────
// presentation.css consumes --dk-scrim-a at all three stops of the hero wash and
// documents it as "the knob a per-image mean-luminance sample sets per slide".
// Nothing in the repo ever set it, so every hero took the 0.55 fallback: that
// number was tuned against an sRGB-230 patch ("about as bright as a generated
// photo gets"), which means a night scene wore a wash built for a blown-out sky
// — the photograph the deck paid for, muddied — while a genuinely bright cover
// had no headroom left above it.
// The mapping is the one the stylesheet's note implies: brighter photo -> more
// scrim, clamped so the wash can never disappear (0.34) or swallow the image
// (0.72). The bottom stop subtracts 0.08, so 0.34 still leaves it positive.
const SCRIM_MIN = 0.34, SCRIM_MAX = 0.72, SCRIM_BASE = 0.30, SCRIM_SLOPE = 0.42;
// 16x9 — one sample per ~1/144th of the frame, taken by the engine's own box
// filter in a single drawImage, so a 12MP photo costs one downscale and 144
// reads rather than a per-pixel walk.
const SCRIM_SAMPLE_W = 16, SCRIM_SAMPLE_H = 9;
// GAMMA-ENCODED luma, deliberately NOT linearised relative luminance. A CSS
// gradient composites in sRGB by default, so what the scrim actually does to the
// photo is scale its ENCODED value; tracking the encoded mean is what keeps the
// result even. It also keeps the mapping continuous with the constant it
// replaces: a mid-grey photo (sRGB 128) lands at 0.51, next to the 0.55 that
// shipped, where linearising would drop it to 0.39 and make the typical cover
// LESS legible than it is today. Rec.709 coefficients on the encoded bytes.
function scrimAlphaOf(img: HTMLImageElement): number | null {
  if (!img.naturalWidth || !img.naturalHeight) return null;
  try {
    const cv = document.createElement("canvas");
    cv.width = SCRIM_SAMPLE_W; cv.height = SCRIM_SAMPLE_H;
    const cx = cv.getContext("2d", { willReadFrequently: true });
    if (!cx) return null;
    cx.drawImage(img, 0, 0, SCRIM_SAMPLE_W, SCRIM_SAMPLE_H);
    const d = cx.getImageData(0, 0, SCRIM_SAMPLE_W, SCRIM_SAMPLE_H).data;
    let sum = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 8) continue; // a transparent sample carries no light to darken
      sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      n++;
    }
    if (!n) return null;
    const l = sum / n / 255;
    return Math.min(SCRIM_MAX, Math.max(SCRIM_MIN, SCRIM_BASE + SCRIM_SLOPE * l));
  } catch {
    // A tainted canvas throws on getImageData. Deck images are same-origin today
    // (media.publicURL is a relative /api/backend path through the Next proxy),
    // but an imported or pasted absolute URL would not be — and the honest answer
    // there is the stylesheet's own fallback, not a broken hero. Same idiom
    // DeckChart's colour probe uses.
    return null;
  }
}
// Memoized per URL: the filmstrip renders a full SlideView per thumb and present
// mode mounts another, so the same cover would otherwise be decoded once per
// mount. Bounded FIFO — a long editing session opens many decks, and this must
// not become a leak keyed on every image the user has ever seen.
const SCRIM_CACHE = new Map<string, number>();
const SCRIM_CACHE_MAX = 240;
function scrimCachePut(src: string, a: number) {
  if (SCRIM_CACHE.size >= SCRIM_CACHE_MAX) {
    const oldest = SCRIM_CACHE.keys().next().value;
    if (oldest !== undefined) SCRIM_CACHE.delete(oldest);
  }
  SCRIM_CACHE.set(src, a);
}
function statPct(value: string): number | null {
  // Normalise the NUMERAL SYSTEM before matching. `\d` without /u is [0-9] and
  // "%" is U+0025, so the original test recognised Latin figures only — in a
  // product that ships Arabic, where the same stat is written ٤٥٪: Arabic-Indic
  // digits U+0660-0669, the Arabic percent sign U+066A, the decimal separator
  // U+066B and the thousands separator U+066C. Every Arabic bar stat therefore
  // returned null and drew the stylesheet's constant 68% fill on all four cards —
  // the exact "the mark and the digits are two independent claims" failure this
  // function exists to end, in half the decks it ships in. The character set is
  // the one DeckTable.isNumericCell and deckExport already spend for this job.
  const s = plainInline(value || "").trim()
    .replace(/[٠-٩]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0x0660 + 0x30))
    .replace(/٪/g, "%")
    .replace(/٫/g, ".")
    // ASCII comma and U+066C are thousands separators, dropped before the match so
    // "12,5%" scores 125 and is REJECTED rather than silently redrawn as 12.5%.
    .replace(/[,٬]/g, "");
  if (!s.includes("%")) return null;
  // Anchored to the percent SIGN, not the first number in the string. "$1.2M
  // (+18%)" contains a %, and an unanchored match takes 1.2 — so the bar drew at
  // 1.2% under a figure reading 18%, which is worse than the constant it replaced.
  // Both orders are written in practice (٤٥٪ and ٪٤٥), so try the digits-then-sign
  // form first and the sign-then-digits form second.
  const m = s.match(/(\d+(?:\.\d+)?)\s*%/) || s.match(/%\s*(\d+(?:\.\d+)?)/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
}

// The ghost numeral on a section divider (.dk-section-n) counts DIVIDERS, not
// slides: it is the deck's Nth section, so a divider sitting at slide 3 with a
// "LEGEND 01" chip above it reads 01, not 03. Build-Like-a-Legend shipped the
// contradiction on both of its dividers (p3: chip 01 / numeral 03, p5: chip 02 /
// numeral 05) because the renderer had only the slide index to hand.
//
// Returns a RUNNING COUNT parallel to `slides` — entry i is how many section
// slides exist in [0, i]. For a section slide that running count IS its ordinal;
// for every other layout it is the prefix count, which is what the layout picker
// needs to preview the ordinal a card WOULD get. Pure and O(n), so it can be
// recomputed from scratch on every deck mutation without a cache to invalidate.
// It reads `layout` only — the same field SlideView branches on — so the two
// cannot drift.
// Exported so deckPdf.tsx (the Library's direct deck → PDF path) can compute
// the SAME ordinals instead of falling back to `index + 1` (see sectionN's own
// doc comment below) — that fallback was a second, disagreeing source of truth
// for a deck with any section divider before its last card.
export function sectionOrdinals(slides: readonly DeckSlide[] | undefined): number[] {
  let n = 0;
  return (slides || []).map((s) => (s.layout === "section" ? ++n : n));
}

// Where the caret must land after Enter splices a new list row — MODULE scope,
// deliberately, not a ref inside SlideView. Committing the row replaces the slide
// object, which mints a fresh slideKey (see below), which changes the canvas
// child's key, which unmounts and rebuilds the whole .pst-stage-wrap subtree —
// SlideView included — between splitItem writing the target and the effect that
// reads it. A per-instance ref is written on the fiber that is about to be
// destroyed and the remounted instance reads null, which is how Enter added the
// row and then dropped focus to <body>. The handoff has to outlive the instance,
// so it lives above the remount boundary; the same shape as the studio's
// focusRowLater, which survives for the same reason.
let pendingFocusRow: { field: string; i: number } | null = null;
export function SlideView({ slide, theme, dir, index, total, sectionN, onEdit, imgPending, typing, onImagePanel, animate = true, onOverflow }: {
  slide: DeckSlide;
  theme: string;
  dir: "rtl" | "ltr";
  index: number;
  total: number;
  // 1-based SECTION ordinal for this card — read by the `section` layout alone,
  // for .dk-section-n. Supplied by whoever holds the deck (sectionOrdinals above)
  // because a lone slide cannot know how many dividers precede it. OPTIONAL, and
  // absent it the numeral falls back to `index + 1`: that is precisely the old
  // behaviour, so a caller that renders SlideView without a deck in hand degrades
  // to what it printed yesterday rather than to a new wrong number. sectionOrdinals
  // (above) is exported for exactly this, so deckPdf.tsx — the one caller that
  // used to lean on this fallback — now passes the real ordinal like every other
  // caller; the fallback is a safety net for a future caller with no deck in
  // hand, not a live path.
  sectionN?: number;
  // Does this surface WATCH the slide or SNAPSHOT it? DeckChart's entrance
  // keyframes all pin a from-state (scaleY(0) / opacity 0 / a full
  // stroke-dashoffset), so anything that captures the first painted frame — the
  // PDF raster, a 146px rail thumb — gets a blank or half-drawn chart instead of
  // the data. Snapshot surfaces pass false and get the finished frame
  // immediately. Default true: the canvas and present mode are the common case
  // and keep their entrance.
  animate?: boolean;
  // Report-only: the RAW scale this card would NEED if its frame were locked to
  // 16:9 (1 = it fits). Deliberately un-clamped — the applied fit floors at
  // FIT_FLOOR, and a raw value below that floor is the difference between "this
  // gets smaller" and "this gets cut off", which is precisely what the reader of
  // this callback exists to say. Given only by the editor canvas, for the card
  // being edited, because that is the one surface where autoFit is deliberately off —
  // the editing stage auto-grows so content stays reachable, which also means
  // the editor is the only view that does not show the user what the projector
  // will do. Never changes layout, so it cannot feed back into the observer it
  // rides.
  onOverflow?: (fit: number) => void;
  onEdit?: (patch: Partial<DeckSlide>) => void;
  // Open the studio's per-card image panel. Given only for the card being edited
  // on the canvas (like onEdit), so the empty image well of an image-focus card is
  // a real control instead of an aria-hidden decoration the user keeps clicking.
  onImagePanel?: () => void;
  // During the live build: this card WILL get an image (it carries an imagePrompt)
  // but it hasn't arrived yet — render a loading skeleton in the exact image slot
  // so the user sees where the image lands and that it's being generated.
  imgPending?: boolean;
  // typing is TRUE only for the single card currently being revealed word-by-word.
  // It suppresses auto-fit for that card alone. imgPending cannot do this job: it
  // is the deck-wide build flag, so using it here disabled auto-fit on EVERY card
  // for the whole 30-90s build — the comment above claimed only the built card was
  // excluded, and the code excluded all of them.
  typing?: boolean;
}) {
  const commit = onEdit ? (field: keyof DeckSlide) => (v: string) => onEdit({ [field]: v }) : undefined;
  // Auto-fit (PowerPoint-style): the .dk-slide is a fixed 16:9 frame; if the
  // content (.dk-fit) is taller than the frame, make it fit so the slide is never
  // clipped and never grows tall. A no-op when the content already fits or when
  // the frame auto-grows (avail==content).
  // TWO STAGES, in this order — see the --dk-fit block in presentation.css, which
  // designed this and then had nothing to drive it:
  //  1. --dk-fit, the TYPE multiplier. It is threaded through all seven ramp
  //     tokens and through the three nested size containers that re-declare them,
  //     and through NOTHING else: --dk-pad-x/y, --dk-gutter, the radii and the
  //     ch-based prose measures do not consume it. Shrinking the ramp shrinks the
  //     WORDS and lets them re-wrap inside a frame that does not move, so a dense
  //     card keeps the same 7cqw safe margin as the card next to it.
  //     MEASURED CAVEAT, recorded rather than papered over: that re-wrap premise
  //     holds only while the MEASURE is fixed, and the prose roles cap themselves
  //     in `ch` — .dk-quote 24ch, .dk-bullets li > span min(100%, 62ch) (44ch RTL),
  //     .dk-lead min(94%, 62ch). `ch` is an advance in the CURRENT font, so
  //     wherever the ch term is the binding one (any wide stage: 62ch = 1522px
  //     against a 1651px column at 1920) the column narrows in lockstep with the
  //     type and the line count is mathematically invariant — the 220-char quote
  //     card holds all nine lines at fit 0.63 and simply becomes a narrow sliver.
  //     Stage 1 is a pure linear type cut there, with none of the super-linear
  //     reflow win that justifies preferring it to stage 2. Closing that belongs in
  //     presentation.css, where the measure lives: cap prose in cqw, or divide the
  //     ch cap by the multiplier — min(100%, calc(62ch / var(--dk-fit, 1))) — so the
  //     column stays put and the words actually re-flow into it.
  //     Nothing in the repo had ever assigned --dk-fit, so every fitted card
  //     shipped on stage 2 alone:
  //     at fit 0.71 the text edge moved 191px against its neighbour and a dense
  //     deck read as two design systems.
  //  2. transform: scale() on .dk-fit — the BACKSTOP, for the residual the type
  //     could not absorb (the ramp's px floors and FIT_VAR_FLOOR both bound stage
  //     1, and on a narrow stage they bound it at 1). It shrinks the margin along
  //     with the words, which is exactly why it is now second and small instead of
  //     first and total; it is NOT deleted, because it is the only thing standing
  //     between a card that needs more than the type can give and a clipped card.
  //     Scaling only the content (not the slide) keeps the slide background filling
  //     the frame — no letterbox bands — and its transform-origin is paired with
  //     .dk-slide's justify-content in presentation.css. That pairing governs
  //     whenever this stage is live, so both halves stay exactly as they are.
  // Auto-fit runs only on NON-editable slides (inactive previews, present mode,
  // thumbnails, export). The slide being EDITED auto-grows instead (its frame is
  // not aspect-locked) so content is never shrunk-as-you-type or clipped out of
  // reach — preserving the editing guarantee while every other view stays a crisp
  // fixed 16:9.
  // EVERY layout keeps the guard, including the TITLE cover. The cover used to opt
  // out on the theory that it sizes its own hero type and would double-shrink
  // against its own balance/step-down — but at the time nothing else bounded a
  // cover title at all, so an overlong one simply ran off the very first card of
  // the deck with no guard anywhere. GENERATION is bounded now (the deck prompt
  // asks for "at most 6 words" and titleCapGen caps a cover at 60 characters in
  // decks.go), which makes an over-tall cover rare — it does NOT make the guard
  // redundant: those are generation caps, the SAVE path still admits every rune
  // titleCapSave allows, and a hand-typed cover is exactly the case that has no
  // model in front of it. Do not re-derive "the cover cannot overflow" from the
  // caps. The guard is a
  // last-resort clip-guard everywhere: because list/body type is now sized to fit
  // STRUCTURALLY it should rarely fire, and its 0.55 floor keeps it from
  // reintroducing the microscopic text the deleted transform fitter produced.
  // section + closing likewise carry more content (eyebrow label + big numeral +
  // title + subtitle / bullets) than they can always hold; section scales from its
  // bottom anchor (CSS) so the top eyebrow label is never pushed off the frame.
  // The card being TYPED is excluded — its text is revealed word-by-word every
  // 45ms and re-measuring on each word made the card visibly pump. Only that one
  // card: every OTHER card on the canvas is finished content and must keep its
  // fit, or the whole deck renders unscaled for the length of the build.
  const autoFit = !onEdit && !typing;
  const slideRef = useRef<HTMLDivElement>(null);
  const fitRef = useRef<HTMLDivElement>(null);
  const [fitScale, setFitScale] = useState(1);
  const [fitVar, setFitVar] = useState(1);
  // The geometry the last completed pass LEFT BEHIND (frame width, frame height,
  // content height at the fit it applied). The observer compares against it and
  // returns when nothing but our own writes moved anything.
  // A `busy` flag cannot do this job and is the trap to avoid here: a
  // ResizeObserver callback is delivered AFTER the pass that caused it has already
  // returned, so the flag is back to false by the time the echo arrives. The state
  // we left is the only thing that still identifies it.
  const settled = useRef<{ w: number; avail: number; n: number } | null>(null);
  useLayoutEffect(() => {
    const slideEl = slideRef.current, fitEl = fitRef.current;
    if (!slideEl || !fitEl) return;
    settled.current = null;
    // --dk-fit MUST be written on .dk-slide, not on .dk-fit. A var() is substituted
    // with the custom property's value on the element carrying the DECLARATION, and
    // all seven ramp tokens are declared on .dk-slide: by the time .dk-fit inherits
    // --dk-fs-body the multiplier in it has already resolved to the `, 1` fallback.
    // Written one level down this would reach only the three nested size containers
    // that re-declare the tokens themselves (.dk-card-text, .dk-cols > div,
    // .dk-imgfocus-text) — image and two-column cards would fit their columns and
    // no other card would fit anything.
    // Both knobs are written imperatively because the passes below MEASURE between
    // writes, which React state cannot do (a state write is a render, and the next
    // render is the next frame at best). The committed values are mirrored into
    // state at the end of a pass, so a re-render for any other reason re-applies
    // the same numbers instead of dropping them. Both sides round to 3 decimals so
    // they produce the identical string and neither churns the other.
    const writeFit = (f: number) => {
      if (f < 1) slideEl.style.setProperty("--dk-fit", f.toFixed(3));
      else slideEl.style.removeProperty("--dk-fit");
    };
    const writeScale = (t: number) => {
      if (t < 1) fitEl.style.transform = `scale(${t.toFixed(3)})`;
      else fitEl.style.removeProperty("transform");
    };
    // The edited card and the card being typed apply NEITHER stage: the editing
    // stage auto-grows so content is never shrunk-as-you-type, and the typed card
    // would re-fit on every revealed word. Clear both knobs rather than assume they
    // were never set — a card becomes the edited one while carrying the fit it had.
    if (!autoFit) { writeFit(1); writeScale(1); setFitVar(1); setFitScale(1); }
    // The edited card still runs the SAME measurement without applying it, purely
    // to report (onOverflow). Nothing to do when it neither fits nor reports.
    if (!autoFit && !onOverflow) return;
    // The frame's inner height. Locked surfaces have one to read; the editing
    // stage does NOT (it is deliberately absent from the 16:9 lock list so an
    // over-tall card grows instead of clipping), so derive the height a 16:9
    // frame of this width would have. Same comparison either way, so what the
    // editor measures and what present mode measures are the same number — the
    // two surfaces then draw DIFFERENT conclusions from it (see below), which is
    // the point, but they never disagree about the geometry.
    // On a locked surface it is also INVARIANT across the passes below: the frame
    // is sized by aspect-ratio off its width, so shrinking the type cannot move it.
    // That is what makes the target of the passes a constant instead of a thing
    // chasing them.
    const availOf = () => (autoFit ? slideEl.clientHeight : slideEl.clientWidth * 9 / 16);
    // The lowest --dk-fit this stage can take before the ramp's px floors stop
    // holding. Body resolves as max(--dk-fs-min-body, 2.3cqw) * --dk-fs-scale *
    // --dk-fit, and the DECLARED floor is min * scale, not min: the stylesheet
    // applies the optical scale once to the whole ramp, floors included
    // (presentation.css:1665-1666), because Plex Arabic reads smaller at equal px.
    // So the bound is
    //   fit >= (floor * scale) / (max(floor, 2.3cqw) * scale)
    // in which `scale` cancels and the bound is the same number for both scripts.
    // Dividing by scale WITHOUT scaling the numerator (what this used to do) let
    // Arabic fit run 1/scale further down, i.e. it cancelled exactly the
    // compensation the stylesheet had applied, and only on the narrow stages where
    // legibility is already the binding constraint.
    // Both inputs are READ from the computed style, never assumed: the floor is
    // 13px, 16px under (pointer: coarse), and 0 on the three preview surfaces that
    // zero it — where FIT_VAR_FLOOR is the only bound left, which is the job it was
    // given. The consequences are all intended: on a 1920 present stage body is
    // 44.16px and the bound is 0.29, so it never binds and FIT_VAR_FLOOR governs;
    // at a ~700px stage it is 0.81; below ~565px (~696 on touch) the floor IS the
    // body size and the bound is 1, i.e. the type may not shrink at all and the
    // backstop does the whole job — which is the trade those floors exist to make.
    // Measured gap, recorded rather than papered over: this is the SLIDE ramp, and
    // the three nested containers re-resolve the same token against their own
    // width. Measured in Chrome against this exact token shape, a .dk-card-text
    // body is 0.725x the slide's (16.68px against 23px in a 1000px frame), so on
    // any stage where the SLIDE's floor is what bounds this, the column lands ~27%
    // under the same floor — worst around 780-950px, gone above ~1300px, where the
    // column's own cqw term clears 13px unaided. That ratio is the whole error: the
    // column can never be under by more than the ratio it renders at. Closing it
    // needs a per-container coefficient table (4 / 4.6 / 4.7cqw) mirrored out of
    // presentation.css, or the floor read off a real text node; both belong with
    // the stylesheet, not as a fourth mirror in here.
    const fitFloor = () => {
      const cs = getComputedStyle(slideEl);
      const min = parseFloat(cs.getPropertyValue("--dk-fs-min-body")) || 0;
      const scale = parseFloat(cs.getPropertyValue("--dk-fs-scale")) || 1;
      const body = Math.max(min, BODY_CQW * slideEl.clientWidth / 100) * scale;
      const floorPx = min * scale;
      return body > 0 ? Math.min(1, Math.max(FIT_VAR_FLOOR, floorPx / body)) : FIT_VAR_FLOOR;
    };
    // ONE bounded fit: a BISECTION of --dk-fit over [floor, 1], five measurements
    // worst case, the count fixed by FIT_PROBES and not by the content.
    // Why a search and not a fixed point. Setting a font size changes wrap and
    // therefore scrollHeight, so f ← f × avail/height is not a contraction. Modelled
    // on a ten-bullet card 39% over frame: chase the largest type that fits and it
    // alternates 0.841 → 0.773 → 0.841 forever, each move re-wrapping the line the
    // last one dropped — the pumping card. Take the first shrink and stop instead
    // and it terminates, at 78% of the frame filled, which is the same card
    // rendering visibly smaller than the one next to it for no reason. The search
    // below lands that card at 98% in five measurements.
    // This searches instead, and it only ever COMMITS a multiplier it has measured
    // and seen fit — so `a` fits, `b` does not, and every probe halves what is left
    // between them. Termination does not depend on the height model at all, and
    // correctness (the card that ships is one that was measured to fit) does not
    // depend on height being monotone in the multiplier either; only OPTIMALITY
    // does, and that is the one property text-wrap: balance is allowed to cost us.
    // The residual below the floor goes to the transform, which does not change
    // scrollHeight and so cannot invalidate the measurement that chose it.
    const run = () => {
      const avail = availOf();
      const over = (n: number) => avail > 0 && n > avail + FIT_SLACK_PX;
      // NOT MEASURABLE is a third state, distinct from "this card has no content",
      // and every exit below conflates them. The rail thumbs carry
      // `content-visibility: auto` (presentation.css, .pst-thumb-frame .dk-slide) —
      // worth dozens of full slide layouts on a long deck, and they still run this
      // fitter, because a thumb passes no onEdit and `autoFit = !onEdit && !typing`
      // is true. While the subtree is skipped it has no layout boxes at all, so
      // scrollHeight is 0, over(0) is false, and probe 1 takes the fits-fine exit:
      // done(1, 0) throws away a fit that WAS measured, fires two React state
      // updates, and overwrites `settled` with n = 0 so the echo guard no longer
      // recognises the card when it comes back. Bail while the frame exists
      // (avail > 0) but the content cannot be read. Both knobs and `settled` keep
      // what the last real pass committed, so the thumb re-appears at the size it
      // left at, and the ResizeObserver below covers the return trip: fitEl is
      // inside the skipped subtree, and its suppressed observations are delivered
      // when the subtree becomes relevant again.
      if (avail > 0 && fitEl.scrollHeight === 0) return;
      // RAW is the honest answer ("this needs to be 36% to fit"); FIT is what we
      // are willing to apply. They diverge below FIT_FLOOR, and that divergence is
      // the interesting case, not a rounding detail: a transform preserves the
      // natural box's aspect, so a card that needs less than the floor renders
      // over-tall inside .dk-slide's overflow:hidden and the excess is CUT. The
      // clamped number used to be the only thing anyone saw, which made the badge
      // structurally unable to say the one thing that matters — it reported "55%"
      // for every card from "barely over" to "two thirds missing". Report RAW and
      // let the badge decide the copy.
      // RAW is still measured at fit 1, so it still means exactly what it did. It
      // is now CONSERVATIVE about clipping, though: the badge compares it against
      // FIT_FLOOR alone, while the applied path gets FIT_VAR_FLOOR of type shrink
      // (plus whatever re-wrap gives back) before the transform starts, so a card
      // between ~0.33 and 0.55 is warned about as CUT and will in fact fit.
      // Over-warning, in the direction of "shorten this card".
      if (!autoFit) {
        const n = fitEl.scrollHeight;
        onOverflow?.(over(n) ? avail / n : 1);
        settled.current = { w: slideEl.clientWidth, avail, n };
        return;
      }
      const done = (f: number, n: number) => {
        // Stage 2 takes ONLY the residual stage 1 could not absorb, and a transform
        // does not change scrollHeight — so applying it cannot invalidate `n`, and
        // there is nothing left to re-measure. The pass ends here, always.
        const t = over(n) ? Math.max(FIT_FLOOR, avail / n) : 1;
        writeFit(f); writeScale(t);
        setFitVar(f); setFitScale(t);
        settled.current = { w: slideEl.clientWidth, avail, n };
      };
      // PROBE 1 — the card at its natural size. Every run re-measures from fit 1
      // rather than from whatever the last run left, so the result is a function of
      // the content and the frame ALONE: re-running on unchanged content re-derives
      // the same number instead of walking a little further down each time. The
      // reset is invisible — this is a layout effect (or a ResizeObserver
      // callback), so every write and read here happens before the frame is
      // painted, and a card that already fits leaves after this one measurement.
      writeFit(1);
      const n0 = fitEl.scrollHeight;
      if (!over(n0)) { done(1, n0); return; }
      // PROBE 2 — the floor, because "is this card past what type can absorb?" is
      // the question worth answering first and it costs one measurement. If even
      // the floor overflows there is nothing to search: stage 2 takes the residual.
      const lo = fitFloor();
      // ...unless the floor IS 1 — a narrow stage where the px floors already own
      // the ramp. There is no interval to search and probe 2 would re-measure what
      // probe 1 just measured, so hand the whole card to the backstop from here.
      if (1 - lo < FIT_STEP) { done(1, n0); return; }
      writeFit(lo);
      const nLo = fitEl.scrollHeight;
      if (over(nLo)) {
        // Stage 2 is taking the residual either way, so the only question left is
        // whether stage 1's type cut earned its place in front of it. Stage 1's
        // premise (above) is that shrinking the ramp lets text REFLOW inside a frame
        // that does not move — which holds only while the height IS the text. When
        // the height is a cqw-sized diagram box the floor removes almost nothing and
        // the card pays for the fit twice: the ring or the pie renders at full size
        // and its captions render at 0.6 × the scale the backstop would have applied
        // on its own. Measure what the floor actually bought (that is what n0 and
        // nLo are) and hand the card to the backstop whole when it bought too little
        // to justify the cut — see FIT_STAGE1_YIELD.
        if (lo * n0 < nLo * FIT_STAGE1_YIELD) { done(1, n0); return; }
        done(lo, nLo); return;
      }
      // PROBES 3..5 — bisect. `a` is the largest multiplier MEASURED to fit (the
      // floor, to begin with), `b` the smallest measured not to; both are facts,
      // not estimates, so the answer is never worse than the floor and never a
      // guess that was never checked.
      // The first candidate is the proportional guess avail/n0 rather than the
      // midpoint: height is near-linear in font size for a FIXED wrap, so it lands
      // close for the common card that is a little over, and the bracket collapses
      // in one step instead of three. Where it is wrong is exactly where re-wrap
      // drops a line — and a wrong guess here is just a probe, because it is
      // measured like any other.
      const guess = avail / n0;
      let a = lo, b = 1, best = { f: lo, n: nLo };
      for (let i = 0; i < FIT_PROBES && b - a > FIT_STEP; i++) {
        const f = i === 0 && guess > a && guess < b ? guess : (a + b) / 2;
        writeFit(f);
        const n = fitEl.scrollHeight;
        if (over(n)) b = f; else { a = f; best = { f, n }; }
      }
      // The same yield test as the floor exit above, on the exit that was missing
      // it. A successful bisection means `best.n` fits, so done()'s `t` is
      // unconditionally 1 and stage 2 never runs — stage 1 is therefore absorbing
      // the WHOLE overflow out of the type's share of the card while padding, the
      // --dk-sp gaps and every cqw-sized ornament stay at full size. Net type is
      // `best.f` that way and `avail / n0` under the transform alone, so the
      // comparison is the identical one, written without the division. It can only
      // fire when avail/n0 > best.f / FIT_STAGE1_YIELD >= FIT_VAR_FLOOR / 0.75 =
      // 0.8, comfortably above FIT_FLOOR, so handing the card back to the backstop
      // here can never be the clipping case that exit is otherwise reserved for.
      if (best.f * n0 < avail * FIT_STAGE1_YIELD) { done(1, n0); return; }
      // Re-apply the winner (a no-op when the last probe WAS the winner) and settle
      // on the height that probe measured — the same multiplier re-wraps the same
      // way, so there is nothing to measure again.
      writeFit(best.f);
      done(best.f, best.n);
    };
    let live = true;
    const onChange = () => {
      if (!live) return;
      const s = settled.current;
      // The echo guard. Applying --dk-fit re-wraps the card, which resizes .dk-fit,
      // which notifies this observer, which would apply --dk-fit... If the frame
      // has not moved and the content is still the height we LEFT it at, this is
      // that echo and returning is what keeps a pass from starting another pass.
      // Read live from the DOM rather than trusting the entries, so a coalesced
      // notification is judged on the state that actually exists now.
      if (s && Math.abs(slideEl.clientWidth - s.w) <= FIT_HYST_PX
        && Math.abs(availOf() - s.avail) <= FIT_HYST_PX
        && Math.abs(fitEl.scrollHeight - s.n) <= FIT_HYST_PX) return;
      run();
    };
    run();
    if (typeof document !== "undefined" && document.fonts) document.fonts.ready.then(onChange);
    const ro = new ResizeObserver(onChange);
    ro.observe(slideEl); ro.observe(fitEl);
    return () => { live = false; ro.disconnect(); };
  }, [autoFit, onOverflow]);
  // A slide image that fails to load (dead asset, a transient 502 from storage)
  // used to be papered over with `display: none` on the <img>, which left the card
  // in one of two broken states: a hero slide kept `data-hero-img`, so the theme
  // kept its over-image ink + scrim and the text stayed near-white on a pale
  // background; a split card kept its image column, so half the slide became dead
  // space. Track the failure instead and render the card exactly as if it had no
  // image — a path both layouts already handle correctly. Reset when the URL
  // changes so a re-generated or re-uploaded image gets a fresh chance.
  const [imgFailed, setImgFailed] = useState(false);
  useEffect(() => { setImgFailed(false); }, [slide.image]);
  const onImgError = useCallback(() => setImgFailed(true), []);
  // The sampled hero scrim (see scrimAlphaOf). Seeded from the cache on mount so
  // a thumbnail of a cover the canvas already sampled paints the right wash on
  // its FIRST frame — the PDF raster and the filmstrip capture early, and a
  // scrim that arrives one frame late is a scrim the export missed. null = not
  // sampled (or not sampleable), which is the stylesheet's 0.55 fallback.
  // Seeded in the INITIALISER, not in the effect: an effect runs after the first
  // paint, and the first paint is the whole frame a rail thumb or the PDF raster
  // ever gets. The effect below only re-seeds when the URL changes on a mounted
  // card.
  const [scrimA, setScrimA] = useState<number | null>(() => (slide.image ? SCRIM_CACHE.get(slide.image) ?? null : null));
  useEffect(() => { setScrimA(slide.image ? SCRIM_CACHE.get(slide.image) ?? null : null); }, [slide.image]);
  // Sampled off the ALREADY-DECODED <img> in the DOM, never a second Image():
  // a parallel load would be a second network trip per cover (and, with
  // crossOrigin set, a second cache entry), and this node has the bytes.
  const onHeroLoad = useCallback((e: React.SyntheticEvent<HTMLImageElement>) => {
    const el = e.currentTarget, src = el.getAttribute("src") || "";
    if (!src) return;
    const hit = SCRIM_CACHE.get(src);
    if (hit !== undefined) { setScrimA(hit); return; }
    const a = scrimAlphaOf(el);
    if (a == null) return;
    scrimCachePut(src, a);
    setScrimA(a);
  }, []);
  // Enter inside a list row splices a new empty row after it; the caret has to
  // follow, and the row it must land on is a DOM node React reuses (list items are
  // index-keyed), so there is nothing to focus on mount. Park the target in
  // pendingFocusRow (module scope — see its note) and move focus once the
  // committed list has rendered, in whichever instance is alive by then.
  // Only the EDITED card may consume it: every other SlideView on screen (each
  // inactive canvas card, every rail thumbnail) runs this effect too, and one of
  // them clearing a target it can never satisfy — read-only slides render no
  // [contenteditable="true"] at all — would drop the caret just as surely.
  useEffect(() => {
    if (!onEdit) return;
    const t = pendingFocusRow;
    if (!t) return;
    pendingFocusRow = null;
    slideRef.current?.querySelector<HTMLElement>(`ul[data-field="${t.field}"] > li:nth-of-type(${t.i + 1}) [contenteditable="true"]`)?.focus();
  });
  // Clearing a bullet's text NEVER deletes the row — that was a silent data-loss
  // trap (select-all + retype, then a stray blur, wiped the line). Deletion is
  // now an explicit per-row × control below.
  const commitItem = onEdit
    ? (field: "bullets" | "col1" | "col2", i: number) => (v: string) => {
        const list = [...((slide[field] as string[] | undefined) || [])];
        list[i] = v;
        onEdit({ [field]: list });
      }
    : undefined;
  const removeItem = onEdit
    ? (field: "bullets" | "col1" | "col2", i: number) => () => {
        const list = [...((slide[field] as string[] | undefined) || [])];
        list.splice(i, 1);
        onEdit({ [field]: list });
      }
    : undefined;
  // Enter: commit this row, open an empty one under it, put the caret in it.
  // At MAX_BULLETS it commits the row and stops there rather than opening a
  // ninth the server will drop — Enter is otherwise a silent way past the cap.
  const splitItem = onEdit
    ? (field: "bullets" | "col1" | "col2", i: number) => (v: string) => {
        const list = [...((slide[field] as string[] | undefined) || [])];
        list[i] = v;
        if (list.length >= MAX_BULLETS) { onEdit({ [field]: list }); return; }
        list.splice(i + 1, 0, "");
        onEdit({ [field]: list });
        pendingFocusRow = { field, i: i + 1 };
      }
    : undefined;

  // col1/col2 lay their list out in ONE column, but that column is HALF the card:
  // measured, a two-col column carries ~42 characters per line at fs 1 against the
  // ~46 a full-width list carries. Passing cols=1 told the model the two cases were
  // identical, so every item of 43-56 characters was budgeted one line and rendered
  // two — the height model was 100% wrong across a 14-character band that ordinary
  // bullets sit right in. cols stays 1 (the layout really is one column); the
  // per-line budget is what differs, so that is what we say.
  // `bullets` itself is the SAME case whenever the card carries an image — it then
  // renders in .dk-card-text, a column of almost exactly those proportions — and it
  // was the one list left on the full-width 46. listProps says so; two-col is never
  // a split-image layout, so col1/col2 keep their own measured 42 unconditionally.
  const bullets = (field: "bullets" | "col1" | "col2") => (
    <ul className="dk-bullets" data-field={field} data-variant={field === "bullets" ? (slide.variant || undefined) : undefined}
      {...(field === "bullets"
        ? listProps((slide[field] as string[] | undefined) || [], 1)
        : densityProps((slide[field] as string[] | undefined) || [], 1, { dir, chars: 42 }))}>
      {((slide[field] as string[] | undefined) || []).map((b, i) => (
        // --i is the present-mode reveal index: presentation.css delays
        // `.pst-present-stage .dk-bullets li` by calc(var(--i, 0) * 55ms). Nothing
        // emitted it, so every row shared delay 0 and the stagger has never fired.
        // Clamped at 6 so a long list never pushes the last rows past ~330ms.
        // data-part/-pf/-pi: this ROW is the part the hover rail offers a ⋮ for
        // (move / duplicate / delete), not the span of text inside it — see
        // FIELD_PARTS. data-pf carries the list this row belongs to, because one
        // card can hold three independent bullet lists (bullets, col1, col2).
        <li key={`${field}-${i}`} data-part="bullet" data-pf={field} data-pi={i}
          style={{ ["--i" as string]: Math.min(i, 6) } as React.CSSProperties}>
          <Editable value={b} tag="span" rich maxLen={BULLET_CAP} placeholder={dir === "rtl" ? "نقطة" : "Point"} onCommit={commitItem ? commitItem(field, i) : undefined}
            onEnter={splitItem ? splitItem(field, i) : undefined} />
          {onEdit && (
            <button
              type="button"
              className="dk-li-del"
              aria-label={dir === "rtl" ? "حذف النقطة" : "Delete point"}
              title={dir === "rtl" ? "حذف" : "Delete"}
              onClick={removeItem ? removeItem(field, i) : undefined}
            >×</button>
          )}
        </li>
      ))}
      {onEdit && ((slide[field] as string[] | undefined) || []).length < MAX_BULLETS && (
        <button
          type="button"
          className="dk-add"
          // The only control that ADDS content to a list announced itself as
          // "plus, button" — named here the way its per-row sibling .dk-li-del
          // already is, so the pair reads as a pair.
          aria-label={dir === "rtl" ? "أضف نقطة" : "Add point"}
          title={dir === "rtl" ? "أضف نقطة" : "Add point"}
          onClick={() => {
            const list = [...((slide[field] as string[] | undefined) || [])];
            list.push(dir === "rtl" ? "نقطة جديدة" : "New point");
            onEdit({ [field]: list });
          }}
        >+</button>
      )}
    </ul>
  );

  // ── Generic list chrome for the items[] / stats[] families ──
  // Bullets keep their own pair above (they splice on Enter and sit inside a
  // <li>); every OTHER list family gets the same two controls from here. Until
  // now .dk-add / .dk-li-del were styled only under `.dk-bullets`, so mounting
  // them anywhere else shipped unstyled full-opacity native buttons onto a live
  // slide — which is why six of the seven item layouts had no way to add or
  // remove an entry at all, and every inserted smart layout was stuck at exactly
  // the three rows defaultSlide seeded. presentation.css now hangs the
  // APPEARANCE off .dk-slide and the PLACEMENT off each container (a grid family
  // gives the + its own cell, .dk-cycle parks it under the ring, and every × is
  // out of flow in the cell's corner), so one markup shape covers all of them.
  type ListItem = NonNullable<DeckSlide["items"]>[number];
  type ListStat = NonNullable<DeckSlide["stats"]>[number];
  const delBtn = (label: string, onClick: () => void) => (
    <button type="button" className="dk-li-del" aria-label={label} title={dir === "rtl" ? "حذف" : "Delete"} onClick={onClick}>×</button>
  );
  const addBtn = (label: string, onClick: () => void) => (
    <button type="button" className="dk-add" aria-label={label} title={label} onClick={onClick}>+</button>
  );
  // `items` is one field shared by numbered / timeline / icons / boxes / steps /
  // cycle, so one add/remove pair serves all six; only the seed differs (the
  // families that paint an emoji get one, the rest would render a blank column).
  const itemAdd = (seed: ListItem) =>
    onEdit && (slide.items || []).length < MAX_ITEMS
      ? addBtn(dir === "rtl" ? "أضف عنصرًا" : "Add item", () => onEdit({ items: [...(slide.items || []), seed] }))
      : null;
  const itemDel = (i: number) =>
    onEdit
      ? delBtn(dir === "rtl" ? "حذف العنصر" : "Delete item", () => {
          const a = [...(slide.items || [])]; a.splice(i, 1); onEdit({ items: a });
        })
      : null;
  const newItem = (emoji?: string): ListItem => ({
    ...(emoji ? { emoji } : {}),
    title: dir === "rtl" ? "عنصر جديد" : "New item",
    body: dir === "rtl" ? "وصف موجز" : "A short supporting line",
  });
  const statAdd = onEdit && (slide.stats || []).length < MAX_STATS
    ? addBtn(dir === "rtl" ? "أضف رقمًا" : "Add stat", () => onEdit({
        stats: [...(slide.stats || []), { value: "0", label: dir === "rtl" ? "تسمية" : "Label" } as ListStat],
      }))
    : null;
  const statDel = (i: number) =>
    onEdit
      ? delBtn(dir === "rtl" ? "حذف الرقم" : "Delete stat", () => {
          const a = [...(slide.stats || [])]; a.splice(i, 1); onEdit({ stats: a });
        })
      : null;

  const L = slide.layout;
  // Hero layouts get a full-bleed background image. Content layouts that reflow
  // gracefully get a large illustration in a side column (the Gamma composite
  // card). stat / chart / two-col render full-width and clean (their big
  // numbers / axes / columns need the whole canvas), so they take no image.
  // pending = a build card that will get an image but hasn't yet → show a skeleton
  // in the same slot the real image will occupy, per layout family.
  const pending = !!imgPending && !!slide.imagePrompt && !slide.image;
  // hasImg, not slide.image: a failed load is treated as "this card has no image"
  // everywhere below, so the card falls back to its own (correct) image-less
  // rendering instead of a scrimmed hero with no hero or an empty image column.
  const hasImg = !!slide.image && !imgFailed;
  const heroLayout = L === "title" || L === "section" || L === "quote";
  const heroImage = hasImg && heroLayout;
  const heroPending = pending && heroLayout;
  const splitLayouts = SPLIT_IMAGE_LAYOUTS.has(L);
  const bigImage = hasImg && splitLayouts;
  const sidePending = pending && splitLayouts;
  const focusPending = pending && L === "image-focus";
  const side = slide.imageSide === "left" ? "left" : "right";
  // TRUE when this card's content is about to be rendered inside .dk-card-text (see
  // the .dk-card branch at the bottom of this component). Two things about that
  // column belong to the density model and neither was being told: it is roughly
  // half a card wide (SPLIT_TEXT_CHARS), and presentation.css COLLAPSES the
  // multi-column item grids inside it to a single track. listDensity's own contract
  // is that `cols` is the count the stylesheet actually lays out and `chars` is the
  // measure the container really has, so every image-bearing card of these families
  // was priced for a full-width two-column list it never renders.
  const splitText = bigImage || sidePending;
  // One call for every list family: the strings, the number of grid tracks the
  // STYLESHEET draws for them, and out comes the whole density bundle. Off a split
  // card this is exactly the 46/cols default; on one, the column's own budget
  // divided across the tracks the stylesheet leaves standing there.
  const listProps = (texts: (string | undefined)[], cols: number) =>
    densityProps(texts, cols, { dir, ...(splitText ? { chars: SPLIT_TEXT_CHARS / Math.max(1, cols) } : {}) });
  const showLabel = L !== "title" && L !== "quote" && L !== "closing";
  const labelChip = showLabel && (slide.label || onEdit)
    ? <Editable value={slide.label || ""} tag="div" className="dk-label" maxLen={SLIDE_LABEL_CAP} onCommit={commit?.("label")} />
    : null;

  // Cell strings + column count for the table's density pass. Shape-defensive for
  // the same reason DeckTable itself is: header/rows arrive from raw model
  // output, a from-text import or a hand-edited saved deck, and a non-array would
  // throw here instead of inside the component that already guards it.
  const tbl = L === "table" ? slide.table : undefined;
  const tHeader: string[] = Array.isArray(tbl?.header) ? (tbl!.header as string[]) : [];
  const tRows: string[][] = Array.isArray(tbl?.rows) ? (tbl!.rows as string[][]) : [];
  // The SAME derivation DeckTable uses for the grid it draws (DeckTable.tsx, `const
  // cols = Math.max(header.length, ...rows.map(r => r.length), 1)`), not a second
  // guess at the shape. `header.length || rows[0].length` disagrees with it on
  // exactly the malformed input the note above says this block was written for: a
  // 2-cell header over 6-cell rows was priced at 46/2 = 23 characters per column
  // while DeckTable laid out six `table-layout: fixed` tracks a sixth of the width,
  // so the cells set at full body size, wrapped to four lines each, and the
  // whole-card scale absorbed it. decks.go caps header and rows independently and
  // pads neither, so that shape survives sanitisation.
  const tableCols = Math.max(1, tHeader.length, ...tRows.map((r) => (Array.isArray(r) ? r.length : 0)));
  const tableTexts = [...tHeader, ...tRows.flatMap((r) => (Array.isArray(r) ? r : []))].map((c) => (c == null ? "" : String(c)));

  const inner = (
    <>
      {/* image-focus renders the eyebrow INSIDE its text column instead (below):
          it is a two-column grid, so a chip emitted here sits above the whole
          grid — 106px of air from the title it introduces in LTR (5.3x the
          title→subtitle gap), and in RTL `align-self: flex-start` pushes it to
          the far edge of the CARD, 877px from its own heading and sitting over
          the photograph. Every other layout is a single column, where above-the-
          title is exactly right. */}
      {L !== "image-focus" && labelChip}
      {L === "title" && (
        <>
          {/* The generic :empty::before placeholder is keyed on [data-ph], which
              Editable emits only from this prop. Without it, select-all + delete on
              the cover title left an h1 with margin 0, no :empty rule and nothing
              to click — the user had to undo or change layout to get the field
              back. Matches the seed string defaultSlide("title") writes. */}
          <Editable value={slide.title || ""} tag="h1" className="dk-title" onCommit={commit?.("title")} rich
            placeholder={dir === "rtl" ? "عنوان العرض" : "Presentation title"} />
          {(slide.subtitle || onEdit) && <Editable value={slide.subtitle || ""} tag="p" className="dk-subtitle" maxLen={FIELD_CAP} onCommit={commit?.("subtitle")} rich />}
          <div className="dk-rule" aria-hidden="true" />
        </>
      )}
      {L === "section" && (
        <>
          {/* The Nth DIVIDER, not the Nth slide — see sectionOrdinals(). The
              `> 0` guard is not defensive padding: a running count of 0 can only
              reach here from a caller that passed the count for a card that is
              not a section (nothing does), and printing "00" would be a worse
              failure than the index this fell back to before. Still aria-hidden:
              it is decoration that repeats the chip beside it, and that
              declaration is also what keeps it out of the PDF text layer. */}
          <div className="dk-section-n" aria-hidden="true">{String(sectionN && sectionN > 0 ? sectionN : index + 1).padStart(2, "0")}</div>
          {/* Same .dk-title collapse-on-empty as the cover above. */}
          <Editable value={slide.title || ""} tag="h1" className="dk-title" onCommit={commit?.("title")} rich
            placeholder={dir === "rtl" ? "عنوان القسم" : "Section title"} />
          {(slide.subtitle || onEdit) && <Editable value={slide.subtitle || ""} tag="p" className="dk-subtitle" maxLen={FIELD_CAP} onCommit={commit?.("subtitle")} rich />}
        </>
      )}
      {(L === "bullets" || L === "closing") && (
        <>
          <Editable value={slide.title || ""} tag="h2" className="dk-h" onCommit={commit?.("title")} rich />
          {L === "bullets" && (slide.subtitle || onEdit) && (
            <Editable value={slide.subtitle || ""} tag="p" className="dk-lead" maxLen={FIELD_CAP} onCommit={commit?.("subtitle")} rich />
          )}
          {bullets("bullets")}
        </>
      )}
      {L === "two-col" && (
        <>
          <Editable value={slide.title || ""} tag="h2" className="dk-h" onCommit={commit?.("title")} rich />
          <div className="dk-cols">
            {/* `rich` on both: these were the only two text fields in this branch
                without it, so a bolded word in a column header rendered as literal
                `**Before**` on screen while deckExport ran the same string through
                inlineRuns() and printed real bold — one source, two documents.
                The placeholders are what a converted card lands on (projectSlide
                clears the seeded Before/After), so an empty header is a labelled
                target instead of a blank line. */}
            <div>
              <Editable value={slide.col1Title || ""} tag="p" className="dk-col-t" rich maxLen={FIELD_CAP} part="col1Title"
                placeholder={dir === "rtl" ? "عنوان العمود" : "Column heading"} onCommit={commit?.("col1Title")} />
              {bullets("col1")}
            </div>
            <div>
              <Editable value={slide.col2Title || ""} tag="p" className="dk-col-t" rich maxLen={FIELD_CAP} part="col2Title"
                placeholder={dir === "rtl" ? "عنوان العمود" : "Column heading"} onCommit={commit?.("col2Title")} />
              {bullets("col2")}
            </div>
          </div>
        </>
      )}
      {L === "quote" && (
        <>
          {/* Quotation marks are NOT in the Unicode bidi mirroring set, so dir="rtl"
              moves this glyph's box to the right edge and leaves its shape alone —
              the one class of character that needs an explicit swap, and here it is
              the largest glyph on the layout (11cqw ≈ 211px). A U+201C flush right
              above an Arabic quotation reads as the mark CLOSING it, so the card
              appears to end before it begins; U+201D is the opening mark at that
              edge. Same swap the arrow bullet already makes on U+2192 in the
              stylesheet. */}
          <div className="dk-quote-mark" aria-hidden="true">{dir === "rtl" ? "”" : "“"}</div>
          <Editable value={slide.quote || ""} tag="p" className="dk-quote" maxLen={QUOTE_CAP} onCommit={commit?.("quote")} rich />
          {(slide.attribution || onEdit) && <Editable value={slide.attribution || ""} tag="p" className="dk-attr" maxLen={FIELD_CAP} onCommit={commit?.("attribution")} />}
        </>
      )}
      {L === "stat" && (
        <>
          {(slide.title || onEdit) && <Editable value={slide.title || ""} tag="h2" className="dk-h" onCommit={commit?.("title")} rich />}
          <div className="dk-stats" data-variant={slide.variant || undefined} data-n={Math.min(4, (slide.stats || []).length) || 1}>
            {(slide.stats || []).map((st, i) => {
              // --pct is the figure re-expressed as a proportion, emitted ONLY
              // when the value is one (see statPct). It is the hook the bar
              // variant's constant 68% fill needs; absent, that rule keeps its
              // fallback, so a non-percentage stat renders exactly as it does now.
              const pct = statPct(st.value || "");
              return (
              // Same present-mode reveal index as the bullet rows above; the CSS
              // stagger rule names .dk-stat too. Stats cap at 4, so no clamp.
              // --vlen is the figure's character count. .dk-stat-v is
              // `white-space: nowrap` (a number must never break across lines), so
              // a long value cannot wrap — it runs out of its card instead, and the
              // size it runs out at is a per-n constant that knows nothing about the
              // string. The stylesheet can size a shrink-to-fit off this the way
              // every other family sizes off densityProps' --dk-fs, but only the
              // renderer can count the characters. Written unconditionally: the CSS
              // fallback (4) is the current behaviour, so this is inert until the
              // .dk-stat-v rule reads it.
              <div className="dk-stat" key={i} data-part="stat" data-pi={i} style={{ ["--i" as string]: i, ["--vlen" as string]: plainInline(st.value || "").trim().length || 1, ...(pct !== null ? { ["--pct" as string]: pct } : null) } as React.CSSProperties}>
                <span className="dk-stat-deco" aria-hidden="true" />
                {statDel(i)}
                <Editable value={st.value || ""} tag="div" className="dk-stat-v" maxLen={STAT_VALUE_CAP}
                  onCommit={onEdit ? (v) => { const a = [...(slide.stats || [])]; a[i] = { ...a[i], value: v }; onEdit({ stats: a }); } : undefined} />
                <Editable value={st.label || ""} tag="div" className="dk-stat-l" maxLen={STAT_LABEL_CAP}
                  onCommit={onEdit ? (v) => { const a = [...(slide.stats || [])]; a[i] = { ...a[i], label: v }; onEdit({ stats: a }); } : undefined} />
              </div>
              );
            })}
            {statAdd}
          </div>
        </>
      )}
      {L === "callout" && (
        <>
          {(slide.title || onEdit) && <Editable value={slide.title || ""} tag="h2" className="dk-h" onCommit={commit?.("title")} rich />}
          {/* Guarded the same way the heading right above it is. The sanitizer
              keeps a callout alive on title ALONE, and an unguarded .dk-callout
              then painted a 192px tinted card with a keyline and a shadow around
              nothing. */}
          {(slide.body || slide.emoji || onEdit) && (
          <div className="dk-callout">
            {/* The model emits a leading emoji + the CSS styles .dk-callout-emoji,
                but the renderer used to drop it — show it (read-only; preserved
                through edits via eachSlideString skipping emoji). */}
            {slide.emoji && <div className="dk-callout-emoji" aria-hidden="true">{slide.emoji}</div>}
            <Editable value={slide.body || ""} tag="p" className="dk-callout-body" maxLen={BODY_CAP} onCommit={commit?.("body")} rich />
          </div>
          )}
        </>
      )}
      {L === "numbered" && (
        <>
          {(slide.title || onEdit) && <Editable value={slide.title || ""} tag="h2" className="dk-h" onCommit={commit?.("title")} rich />}
          {/* The measured strings are the BODIES alone, in every item family. The
              multiplier this pass emits is consumed by .dk-item-b / .dk-tl-b /
              .dk-icon-b / .dk-box-b / .dk-step-b and by nothing else — the title
              roles spend a bare var(--dk-fs-sub), deliberately (presentation.css
              says so on .dk-icon-b). Feeding it `the longer of title and body` meant
              the measurement and the actuator were attached to different elements:
              a 41-character title over a 16-character body pinned that card's body
              to the 0.82 floor, so two cards in one deck with identical bodies
              typeset them at different sizes purely because one had a longer title.
              The budget is calibrated for the body token as well (~46 chars at
              fs≈1), so a string that renders at --dk-fs-sub was never the right
              thing to price against it.
              cols is the count presentation.css actually draws: .dk-card-text
              collapses .dk-items[data-n] to ONE track, so an image-bearing card is
              a single column however many items it holds. */}
          <div className="dk-items" data-n={Math.min(6, (slide.items || []).length) || 1}
            {...listProps((slide.items || []).map((it) => it.body), splitText ? 1 : ((slide.items || []).length >= 3 ? 2 : 1))}>
            {(slide.items || []).map((it, i) => (
              <div className="dk-item" key={i} data-part="item" data-pi={i}>
                <div className="dk-item-n" aria-hidden="true">{i + 1}</div>
                {itemDel(i)}
                <div className="dk-item-c">
                  <Editable value={it.title || ""} tag="div" className="dk-item-t" maxLen={ITEM_TITLE_CAP}
                    onCommit={onEdit ? (v) => { const a = [...(slide.items || [])]; a[i] = { ...a[i], title: v }; onEdit({ items: a }); } : undefined} />
                  <Editable value={it.body || ""} tag="div" className="dk-item-b" maxLen={ITEM_BODY_CAP} rich
                    onCommit={onEdit ? (v) => { const a = [...(slide.items || [])]; a[i] = { ...a[i], body: v }; onEdit({ items: a }); } : undefined} />
                </div>
              </div>
            ))}
            {itemAdd(newItem())}
          </div>
        </>
      )}
      {L === "chart" && (
        <>
          {(slide.title || onEdit) && <Editable value={slide.title || ""} tag="h2" className="dk-h" onCommit={commit?.("title")} rich />}
          <DeckChart type={slide.chartType || "bar"} data={slide.chartData || []} dir={dir} theme={theme} animate={animate} />
        </>
      )}
      {L === "table" && (
        <>
          {(slide.title || onEdit) && <Editable value={slide.title || ""} tag="h2" className="dk-h" onCommit={commit?.("title")} rich />}
          {/* caption is DeckTable's visually-hidden <caption> — the table's
              accessible name. It renders only when the prop is supplied, so
              without this the grid ships as an unnamed table of anonymous cells
              even though the slide's own heading is sitting right above it.
              densityProps is the same bundle every other list family gets: the
              table was the one content family still drawn at a single fixed
              size, so an 8x12 grid of sentences and a 2x3 grid of words were
              typeset identically and only the big one overflowed. It cannot
              compute this itself — the budget depends on the column count and
              the cell strings, which is exactly what listDensity takes — and it
              is derived from DATA, not measured pixels, so the editor,
              thumbnails, present mode and both exports stay in agreement. */}
          <DeckTable table={slide.table} dir={dir} ar={dir === "rtl"} caption={slide.title || undefined}
            {...densityProps(tableTexts, tableCols, { dir })}
            onChange={onEdit ? (t) => onEdit({ table: t }) : undefined} />
        </>
      )}
      {L === "timeline" && (
        <>
          {(slide.title || onEdit) && <Editable value={slide.title || ""} tag="h2" className="dk-h" onCommit={commit?.("title")} rich />}
          {/* Bodies only, and the split-image column's own budget — see the
              numbered card above; timeline is in SPLIT_IMAGE_LAYOUTS too. */}
          <ol className="dk-timeline" data-variant={slide.variant || undefined}
            {...listProps((slide.items || []).map((it) => it.body), 1)}>
            {(slide.items || []).map((it, i) => (
              <li className="dk-tl-item" key={i} data-part="item" data-pi={i}>
                {/* The `minimal-icons` variant strips the dot's background, size
                    and box-shadow down to `min-width: 4cqw; height: auto` and
                    disables the rail, on the assumption that a glyph fills it.
                    Nothing ever put one there, so the marker computed to 76.8 x
                    0px: one of five advertised timeline variants rendered as a
                    plain indented list with no dots, no icons and no rail. The two
                    `.dk-tl-dot svg` rules it was designed around target an icon
                    component that no longer exists in the repo; the item's own
                    emoji is what survives, and it is what the exporter prints.
                    Every OTHER variant keeps the childless disc — its size and
                    fill come from CSS, and text inside it would sit on the fill. */}
                <span className="dk-tl-dot" aria-hidden="true">{slide.variant === "minimal-icons" ? (it.emoji || "•") : null}</span>
                {itemDel(i)}
                <div className="dk-tl-c">
                  <Editable value={it.title || ""} tag="div" className="dk-tl-t" maxLen={ITEM_TITLE_CAP}
                    onCommit={onEdit ? (v) => { const a = [...(slide.items || [])]; a[i] = { ...a[i], title: v }; onEdit({ items: a }); } : undefined} />
                  <Editable value={it.body || ""} tag="div" className="dk-tl-b" maxLen={ITEM_BODY_CAP} rich
                    onCommit={onEdit ? (v) => { const a = [...(slide.items || [])]; a[i] = { ...a[i], body: v }; onEdit({ items: a }); } : undefined} />
                </div>
              </li>
            ))}
            {itemAdd(newItem())}
          </ol>
        </>
      )}
      {L === "icons" && (
        <>
          {(slide.title || onEdit) && <Editable value={slide.title || ""} tag="h2" className="dk-h" onCommit={commit?.("title")} rich />}
          {/* 2, not 3: presentation.css lays EVERY multi-cell icon grid out
              2-across (data-n 2..6 all resolve to repeat(2, 1fr)). Claiming 3
              columns cut the per-line budget from 23 to 15.33 characters — a 33%
              pessimism that pinned any real feature grid to the size floor for a
              column width that never existed.
              ...except inside .dk-card-text, which collapses EVERY data-n — not
              just 3..6 — back to a single track (`.dk-card-text .dk-icons[data-n]`
              is a bare attribute selector with no value, so it also catches n=2).
              splitText alone decides it, same as the items family above: claiming
              2 columns there for an n=2 split card cut the budget in half against
              a stylesheet drawing one track. Bodies only, as above. */}
          <div className="dk-icons" data-n={Math.min(6, (slide.items || []).length) || 1}
            {...listProps((slide.items || []).map((it) => it.body), splitText ? 1 : ((slide.items || []).length >= 2 ? 2 : 1))}>
            {(slide.items || []).map((it, i) => (
              <div className="dk-icon" key={i} data-part="item" data-pi={i}>
                {itemDel(i)}
                {/* The icon chip was a read-only aria-hidden div and `+` seeds
                    every new cell with U+2728, so adding two cells to a four-cell
                    slide produced two identical sparkles the user had no way to
                    change — there is no picker, no field, and eachSlideString skips
                    emoji by design. While editing it is a one-character text field
                    like every other cell string (type or paste any glyph, clear it
                    to drop the chip); everywhere else it stays the inert decoration
                    it was, so thumbnails, present mode and export are unchanged. */}
                {/* The chip must occupy column 1 even when the card has no emoji.
                    .dk-icon is `grid-template-columns: auto 1fr` PER CARD, and the
                    chip is the only thing in track 1 — so an emoji-less card
                    collapsed that track to zero and started its title at the card's
                    padding edge while the card beside it in the same row started
                    84.48px further in. Two text edges in one grid reads as broken
                    alignment, and it only ever showed on the surfaces the user
                    hands out: the editing branch below always renders the field, so
                    the canvas was the one place it looked right.
                    HIDDEN, not empty: .dk-icon-e is a bordered accent-tinted 4.4cqw
                    tile, so rendering it blank would paint a decorated square
                    carrying nothing — the same defect the cycle dots were fixed
                    for. `visibility: hidden` holds the track and paints nothing. */}
                {onEdit
                  ? <Editable value={it.emoji || ""} tag="div" className="dk-icon-e" placeholder="✦"
                      onCommit={(v) => { const a = [...(slide.items || [])]; a[i] = { ...a[i], emoji: v }; onEdit({ items: a }); }} />
                  : <div className="dk-icon-e" aria-hidden="true" style={it.emoji ? undefined : { visibility: "hidden" }}>{it.emoji || ""}</div>}
                <Editable value={it.title || ""} tag="div" className="dk-icon-t" maxLen={ITEM_TITLE_CAP}
                  onCommit={onEdit ? (v) => { const a = [...(slide.items || [])]; a[i] = { ...a[i], title: v }; onEdit({ items: a }); } : undefined} />
                <Editable value={it.body || ""} tag="div" className="dk-icon-b" maxLen={ITEM_BODY_CAP} rich
                  onCommit={onEdit ? (v) => { const a = [...(slide.items || [])]; a[i] = { ...a[i], body: v }; onEdit({ items: a }); } : undefined} />
              </div>
            ))}
            {itemAdd(newItem("✨"))}
          </div>
        </>
      )}
      {L === "boxes" && (
        <>
          {(slide.title || onEdit) && <Editable value={slide.title || ""} tag="h2" className="dk-h" onCommit={commit?.("title")} rich />}
          {/* `alternating` is the one variant that is NOT a 2-up grid: the
              stylesheet gives it grid-template-columns: 1fr and zig-zags the cells
              with ±14cqw margins, so a cell is ~1382px wide, not ~678px. Sizing it
              as if it were 2-across forced the widest variant in the family down to
              the type floor. */}
          <div className="dk-boxes" data-variant={slide.variant || "solid"} data-n={Math.min(6, (slide.items || []).length) || 1}
            {...listProps((slide.items || []).map((it) => it.body), slide.variant === "alternating" ? 1 : ((slide.items || []).length >= 2 ? 2 : 1))}>
            {(slide.items || []).map((it, i) => (
              <div className="dk-box" key={i} data-part="item" data-pi={i}>
                {itemDel(i)}
                {it.emoji && <div className="dk-box-e" aria-hidden="true">{it.emoji}</div>}
                <div className="dk-box-c">
                  <Editable value={it.title || ""} tag="div" className="dk-box-t" maxLen={ITEM_TITLE_CAP}
                    onCommit={onEdit ? (v) => { const a = [...(slide.items || [])]; a[i] = { ...a[i], title: v }; onEdit({ items: a }); } : undefined} />
                  <Editable value={it.body || ""} tag="div" className="dk-box-b" maxLen={ITEM_BODY_CAP} rich
                    onCommit={onEdit ? (v) => { const a = [...(slide.items || [])]; a[i] = { ...a[i], body: v }; onEdit({ items: a }); } : undefined} />
                </div>
              </div>
            ))}
            {itemAdd(newItem("✨"))}
          </div>
        </>
      )}
      {L === "steps" && (
        <>
          {(slide.title || onEdit) && <Editable value={slide.title || ""} tag="h2" className="dk-h" onCommit={commit?.("title")} rich />}
          <ol className="dk-steps" data-variant={slide.variant || "steps"} data-n={Math.min(6, (slide.items || []).length) || 1}
            {...listProps((slide.items || []).map((it) => it.body), 1)}>
            {(slide.items || []).map((it, i) => (
              // Same reveal index the bullet rows carry, clamped identically: the
              // present-mode stagger rule (presentation.css) names .dk-step, so
              // without --i a 6-step process popped in whole while the bullets
              // card before it built line by line. Clamped at 6 so a long list
              // cannot push the last row 8 beats behind the heading.
              <li className="dk-step" key={i} data-part="item" data-pi={i} style={{ ["--i" as string]: Math.min(i, 6) } as React.CSSProperties}>
                {/* "Steps with icons" drew numbers. The variant's only CSS is a
                    re-tint of this badge, so it was visually plain Steps with a
                    paler circle — while deckExport printed the emoji into the
                    .pptx, so the file and the screen disagreed about what the card
                    contained. Read the emoji the same way the boxes branch does,
                    and keep the ordinal when the item has none. */}
                <span className="dk-step-n" aria-hidden="true">{slide.variant === "steps-icons" && it.emoji ? it.emoji : i + 1}</span>
                {itemDel(i)}
                <div className="dk-step-c">
                  <Editable value={it.title || ""} tag="div" className="dk-step-t" maxLen={ITEM_TITLE_CAP}
                    onCommit={onEdit ? (v) => { const a = [...(slide.items || [])]; a[i] = { ...a[i], title: v }; onEdit({ items: a }); } : undefined} />
                  <Editable value={it.body || ""} tag="div" className="dk-step-b" maxLen={ITEM_BODY_CAP} rich
                    onCommit={onEdit ? (v) => { const a = [...(slide.items || [])]; a[i] = { ...a[i], body: v }; onEdit({ items: a }); } : undefined} />
                </div>
              </li>
            ))}
            {itemAdd(newItem())}
          </ol>
        </>
      )}
      {L === "cycle" && (() => {
        const its = (slide.items || []).slice(0, 8);
        const n = Math.max(1, its.length);
        const variant = slide.variant || "cycle";
        const semi = variant === "semi-circle";
        const hub = variant === "hub";
        // MIRRORED in RTL. The nodes are placed with `left`, a PHYSICAL property,
        // so nothing in the stylesheet flips them — and this is the one family in
        // the deck where the direction of the sweep IS the content. semi-circle is
        // the case that reads plainly wrong: it lays step ١ at x=12%, the end of an
        // Arabic line, and step n at x=88% where the line begins, so an Arabic
        // process runs backwards under numerals that count forwards. The closed ring
        // is mirrored for the same reason (PowerPoint SmartArt turns a Basic Cycle
        // counter-clockwise in an RTL document) and because leaving it physical
        // would make the two variants of one family disagree.
        // The ring's start already sits on the mirror axis (12 o'clock), so only the
        // sweep is negated; the semi-circle's start moves to the right-hand end. The
        // ARC path below needs no change: it is a semicircle between x=12 and x=88
        // bulging over the top, which is symmetric about x=50.
        const mirror = dir === "rtl";
        const start = semi ? (mirror ? 0 : Math.PI) : -Math.PI / 2;
        const span = (semi ? Math.PI : Math.PI * 2) * (mirror ? -1 : 1);
        const denom = semi ? Math.max(1, n - 1) : n;
        const radius = hub ? 40 : 38;
        const pos = its.map((_it, i) => {
          const a = start + span * (i / denom);
          return { x: 50 + radius * Math.cos(a), y: 50 + radius * Math.sin(a) };
        });
        const numbered = variant === "cycle" || variant === "ring";
        return (
          <>
            {(slide.title || onEdit) && <Editable value={slide.title || ""} tag="h2" className="dk-h" onCommit={commit?.("title")} rich />}
            {/* data-n, the way every other list family emits it. The cycle is the
                one family whose geometry is a FUNCTION of the node count — the
                ring's arc pitch is 360°/n, so the width a node label may take
                before it overprints its neighbour cannot be written in CSS at all
                without n. `its` is already capped at 8 and `n` floored at 1, so
                this is the same clamp the others spell inline. Inert until the
                stylesheet adds its per-n rules; the current bare .dk-cycle rules
                are what an absent bucket already falls back to. */}
            <div className="dk-cycle" data-variant={variant} data-n={n}>
              {/* preserveAspectRatio="none", deliberately. The nodes below are
                  placed as PERCENTAGES OF THE BOX (left/top on .dk-cycle-node)
                  while the ring, spokes and petals live in this viewBox, so the
                  two spaces coincide only while the SVG maps 1:1 onto the box —
                  which `meet` guarantees ONLY while the box is square. It is
                  (presentation.css: .dk-cycle is aspect-ratio: 1), so this is a
                  no-op today: a 100x100 viewBox in a square box scales uniformly
                  and letterboxes nothing, and all six variants render identically
                  either way. What it removes is the trap. semi-circle sweeps its
                  nodes across the TOP half only (start π, span π), so half of a
                  square box is empty by construction and the fix is a SHORTER box
                  — and under `meet` that would pin the ring to a centred square of
                  side min(w,h) while the nodes went on spreading over the full
                  width, tearing the ring off the things it threads. `none` makes
                  one SVG user unit equal one box percent whatever the box does, so
                  ring and nodes stay coupled through the height change instead of
                  after it.
                  The bill, for whoever takes that height: with `none` a circle is
                  drawn as an ellipse and stroke width scales anisotropically, so
                  the radii below (38 / hub 40 / petal 12 / hub disc 15) and the
                  arc's own rx/ry are still authored FOR A SQUARE and have to be
                  re-based against the new aspect in the same change. */}
              <svg className="dk-cycle-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                {/* semi-circle sweeps its nodes across the TOP half only (start
                    π, span π), so a full 360° ring left the bottom half of the
                    diagram as an empty accent circle — half the box, painted in
                    the loudest colour on the palette, carrying nothing. Draw the
                    arc the nodes actually sit on; the picker's own icon for this
                    variant is an arc. */}
                {semi
                  ? <path className="dk-cycle-ring" d="M12 50A38 38 0 0 1 88 50" />
                  : variant !== "flower" && !hub && <circle className="dk-cycle-ring" cx="50" cy="50" r="38" />}
                {hub && pos.map((p, i) => <line key={`s${i}`} className="dk-cycle-spoke" x1="50" y1="50" x2={p.x} y2={p.y} />)}
                {hub && <circle className="dk-cycle-hubc" cx="50" cy="50" r="15" />}
                {variant === "flower" && pos.map((p, i) => <circle key={i} className="dk-cycle-petal" cx={p.x} cy={p.y} r="12" />)}
              </svg>
              {hub && (
                <div className="dk-cycle-hub" style={{ left: "50%", top: "50%" }}>
                  <Editable value={slide.subtitle || ""} tag="div" className="dk-cycle-hub-t" part="subtitle" maxLen={FIELD_CAP} onCommit={commit?.("subtitle")} rich />
                </div>
              )}
              {its.map((it, i) => (
                <div className="dk-cycle-node" key={i} data-part="item" data-pi={i} style={{ left: `${pos[i].x}%`, top: `${pos[i].y}%` }}>
                  {itemDel(i)}
                  {/* `numbered` is only cycle/ring. The other variants passed an
                      empty string into a dot that keeps its full 7.4cqw accent
                      fill, so circle / semi-circle / hub painted up to six blank
                      142px discs — 3.7% of the slide each, in the loudest colour
                      on the palette, carrying zero information. The model already
                      writes it.emoji (the sanitizer caps it, the PPTX prints it)
                      and this renderer was the only place never reading it. */}
                  <span className="dk-cycle-dot" aria-hidden="true">{numbered ? i + 1 : (it.emoji || "")}</span>
                  <Editable value={it.title || ""} tag="div" className="dk-cycle-t" maxLen={ITEM_TITLE_CAP}
                    onCommit={onEdit ? (v) => { const a = [...(slide.items || [])]; a[i] = { ...a[i], title: v }; onEdit({ items: a }); } : undefined} />
                  {(it.body || onEdit) && (
                    <Editable value={it.body || ""} tag="div" className="dk-cycle-b" maxLen={ITEM_BODY_CAP} rich
                      onCommit={onEdit ? (v) => { const a = [...(slide.items || [])]; a[i] = { ...a[i], body: v }; onEdit({ items: a }); } : undefined} />
                  )}
                </div>
              ))}
              {/* The ring's nodes are absolutely positioned around an
                  aspect-ratio:1 box with nothing in flow, so the + gets its own
                  corner slot under the diagram (presentation.css) rather than a
                  place in a layout that has none. */}
              {itemAdd(newItem())}
            </div>
          </>
        );
      })()}
      {L === "image-focus" && (
        <div className="dk-imgfocus">
          <div className="dk-imgfocus-text">
            {labelChip}
            <Editable value={slide.title || ""} tag="h2" className="dk-h" onCommit={commit?.("title")} rich />
            {(slide.subtitle || onEdit) && <Editable value={slide.subtitle || ""} tag="p" className="dk-subtitle" maxLen={FIELD_CAP} onCommit={commit?.("subtitle")} rich />}
          </div>
          {hasImg ? (
            // eslint-disable-next-line @next/next/no-img-element
            // No fetchPriority: the filmstrip renders a full SlideView per thumb,
            // so "high" on this node raced EVERY image-focus card in the deck —
            // including the ones parked under content-visibility:auto — against the
            // active card's own hero, which asks for default. The other two image
            // nodes (.dk-bg, .dk-card-img) never set it. Priority belongs to the
            // ACTIVE card whatever its layout, which needs a prop from the canvas.
            <img className="dk-imgfocus-img" data-part="image" src={slide.image} alt={slide.alt || ""} decoding="async" onError={onImgError} />
          ) : focusPending ? (
            <div className="dk-imgfocus-img dk-img-skel" data-part="image" aria-hidden="true"><ImgSkelGlyph /></div>
          ) : onEdit && onImagePanel ? (
            // The empty well on the ONE layout that is nothing but an image was an
            // aria-hidden div: it looked like a drop target, absorbed every click,
            // and did nothing. Editing → it opens the image panel; everywhere else
            // (thumbnails, present mode, export) it stays the inert placeholder.
            // The three inline resets keep it pixel-identical to the div it
            // replaces: the global reset (dashboard.css:23) only normalises
            // font/cursor, so a bare <button> would otherwise gain the UA's
            // outset border and padding inside a fixed 3:2 slot. Not worth a rule
            // in presentation.css for one element.
            <button type="button" className="dk-imgfocus-ph" onClick={onImagePanel}
              style={{ border: 0, padding: 0, display: "block" }}
              title={dir === "rtl" ? "أضف صورة" : "Add an image"}
              aria-label={dir === "rtl" ? "أضف صورة" : "Add an image"} />
          ) : (
            <div className="dk-imgfocus-ph" aria-hidden="true" />
          )}
        </div>
      )}
    </>
  );

  // The measured type fit rides on .dk-slide (see the pass above for why it cannot
  // ride one level down on .dk-fit), so it MERGES with the per-card colour override
  // that already lives on this element instead of replacing it. Rendering it from
  // state as well as writing it imperatively is what keeps a re-render — a theme
  // switch, a colour pick, a deck mutation — from dropping the fit on the floor.
  // --dk-scrim-a joins them here rather than on .dk-bg-scrim because the wash is
  // declared on .dk-slide[data-hero-img] .dk-bg-scrim and a var() resolves on the
  // element carrying the DECLARATION's cascade — same reason --dk-fit rides here
  // and not one level down. Only on a real hero: heroPending has no photo to
  // measure, and no other layout reads the token.
  const scrimVar = heroImage && scrimA !== null ? scrimA.toFixed(3) : null;
  const slideStyle: React.CSSProperties | undefined =
    slide.cardColor || (autoFit && fitVar < 1) || scrimVar
      ? {
          ...(slide.cardColor ? cardStyle(slide.cardColor, heroImage || heroPending) : null),
          ...(autoFit && fitVar < 1 ? { ["--dk-fit" as string]: fitVar.toFixed(3) } : null),
          ...(scrimVar ? { ["--dk-scrim-a" as string]: scrimVar } : null),
        } as React.CSSProperties
      : undefined;

  // `lang` on every slide, not just `dir`: nothing in the studio declared a
  // language, so the page's static <html lang="en"> covered Arabic decks too and a
  // screen reader read them with an English speech engine — WCAG 3.1.2, and the
  // most consequential single attribute missing from a product whose pitch is
  // working equally well in English and Arabic. It is derived from `dir` rather
  // than taken as a prop because DECK_LANGUAGES ships exactly two languages and
  // every call site mints `dir` from the same deck.locale — this covers the
  // canvas, the rail, present mode and both PDF raster hosts at once. Adding a
  // third deck language means passing the locale in properly.
  return (
    <div ref={slideRef} className="dk-slide" data-theme={theme} data-layout={L} data-hero-img={(heroImage || heroPending) || undefined} data-has-img={(bigImage || sidePending) || undefined}
      data-align={slide.contentAlign || undefined} style={slideStyle} dir={dir} lang={dir === "rtl" ? "ar" : "en"}>
      {heroImage && (
        <>
          {/* `alt` is the model's own one-clause description, written in the DECK's
              language and capped at 160 chars by the sanitizer. It is what every
              slide <img> announces now — NEVER imagePrompt, which is a 320-char
              English art-direction brief and reads as a paragraph of staging notes
              over an Arabic deck; that substitution is the exact bug `alt` was
              added to fix. The full-bleed hero stays DECORATIVE when the deck has
              no alt for it: the title sitting on top is the card's content, and an
              empty alt is the correct announcement for a scrimmed backdrop. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="dk-bg" data-part="image" src={slide.image} alt={slide.alt || ""} aria-hidden={slide.alt ? undefined : true} decoding="async" onError={onImgError} onLoad={onHeroLoad} />
          <div className="dk-bg-scrim" aria-hidden="true" />
        </>
      )}
      {heroPending && (
        <>
          <div className="dk-bg dk-img-skel" data-part="image" aria-hidden="true" />
          <div className="dk-bg-scrim" aria-hidden="true" />
        </>
      )}
      {/* Stage 2. Same 3-decimal rounding the imperative write uses, so React and
          the pass never hand each other a different string for the same scale. */}
      <div ref={fitRef} className="dk-fit" style={autoFit && fitScale < 1 ? { transform: `scale(${fitScale.toFixed(3)})` } : undefined}>
        {bigImage || sidePending ? (
          <div className="dk-card" data-side={side}>
            <div className="dk-card-text" dir={dir}>{inner}</div>
            {hasImg ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="dk-card-img" data-part="image" src={slide.image} alt={slide.alt || ""} decoding="async" onError={onImgError} />
            ) : (
              <div className="dk-card-img dk-img-skel" data-part="image" aria-hidden="true"><ImgSkelGlyph /></div>
            )}
          </div>
        ) : inner}
      </div>
      {index > 0 && <span className="dk-pagenum" aria-hidden="true">{index + 1} / {total}</span>}
    </div>
  );
}

// The memoized SlideView. Filmstrip thumbnails render a full SlideView each and
// take only primitive props plus the identity-stable `slide` object (see
// slideKey/WeakMap — mutateDeck preserves untouched slide identity), so
// React.memo's default shallow compare skips re-rendering every thumb on any deck
// change. The canvas uses this SAME component for the active card too, passing a
// live `onEdit` (which changes every render, so the edited card always re-renders
// as it must) — see the canvas map. Rendering `SlideView` there and `ThumbSlide`
// elsewhere made them two different element types, so every arrow key and every
// present-mode advance UNMOUNTED two whole slide subtrees, with their observers,
// timers and measured fit state, and mounted two more.
const ThumbSlide = React.memo(SlideView);

// ── The per-part hover rail (Gamma's block handles) ────────────────────────
// What the user actually asked for: no permanent toolbar over the card, and
// every piece of a slide reachable through its own ⋮ carrying only the options
// that piece owns.
export type SlidePart =
  | { kind: "field"; field: PartField }
  | { kind: "bullet"; field: "bullets" | "col1" | "col2"; i: number }
  | { kind: "item"; i: number }
  | { kind: "stat"; i: number }
  | { kind: "image" }
  | { kind: "chart" }
  | { kind: "table" };

// Media parts take a handle INSIDE their own top corner rather than out in the
// margin: a picture, a chart and a table each fill their column edge to edge, so
// an outside handle would land on the text beside them. It is also where Gamma
// puts the button on its images.
const INSIDE_PARTS = new Set(["image", "chart", "table"]);
const FIELD_KEYS = new Set<string>(PART_FIELDS);

// Walks up from whatever the pointer is over to the nearest marked region. The
// selector carries two class fallbacks because DeckChart and DeckTable own their
// own roots and take no extra props — resolving them here beats threading an
// attribute through two more components.
function resolvePart(target: EventTarget | null): { part: SlidePart; el: HTMLElement } | null {
  const el = target instanceof Element
    ? target.closest<HTMLElement>("[data-part], .dk-chart, .dk-table-wrap")
    : null;
  if (!el) return null;
  const k = el.dataset.part;
  if (!k) {
    if (el.classList.contains("dk-chart")) return { part: { kind: "chart" }, el };
    if (el.classList.contains("dk-table-wrap")) return { part: { kind: "table" }, el };
    return null;
  }
  const i = Number(el.dataset.pi);
  if (k === "image") return { part: { kind: "image" }, el };
  if (k === "bullet") {
    const f = el.dataset.pf;
    if ((f !== "bullets" && f !== "col1" && f !== "col2") || !Number.isInteger(i)) return null;
    return { part: { kind: "bullet", field: f, i }, el };
  }
  if (k === "item") return Number.isInteger(i) ? { part: { kind: "item", i }, el } : null;
  if (k === "stat") return Number.isInteger(i) ? { part: { kind: "stat", i }, el } : null;
  // Anything else must be one of the allowlisted text fields. An unknown value
  // is dropped rather than trusted: it would open a menu that edits a field the
  // model has no slot for.
  return FIELD_KEYS.has(k) ? { part: { kind: "field", field: k as PartField }, el } : null;
}

// Two parts are "the same handle" when they name the same region — used to keep
// the handle lit while its own menu is open, and to skip no-op re-renders as the
// pointer crosses child nodes of one block.
function samePart(a: SlidePart | null, b: SlidePart | null): boolean {
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === "field" && b.kind === "field") return a.field === b.field;
  if (a.kind === "bullet" && b.kind === "bullet") return a.field === b.field && a.i === b.i;
  if ((a.kind === "item" || a.kind === "stat") && "i" in b) return a.i === (b as { i: number }).i;
  return true; // image / chart / table — one of each per card
}

// Mounted as a child of .pst-stage for the ACTIVE card only, so it inherits that
// element's containing block (container-type: inline-size already gives layout
// containment) and needs no positioning of its own. It measures with
// getBoundingClientRect, which reports POST-transform boxes — so it lands
// correctly over a card the auto-fitter has scaled down, while itself sitting
// outside .dk-fit and therefore staying full size.
function SlidePartRail({ ar, dir, pinned, onOpen }: {
  ar: boolean;
  dir: "ltr" | "rtl";
  pinned: SlidePart | null;
  onOpen: (part: SlidePart, btn: HTMLElement) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [hot, setHot] = useState<{ top: number; left: number; part: SlidePart; inside: boolean } | null>(null);
  // While a menu is up the pointer is over the menu (portalled to <body>), which
  // is a pointerleave as far as the stage is concerned. Freezing here is what
  // keeps the handle parked on the part it opened.
  const frozen = pinned !== null;

  useEffect(() => {
    const host = hostRef.current;
    const stage = host?.parentElement;
    if (!host || !stage) return;
    const GAP = 6;
    const place = (target: EventTarget | null) => {
      // Read per placement, not once at setup: the stylesheet grows the handle to
      // a 34px touch target on a hover-less device, and a stale 24 puts it on top
      // of the text it is meant to sit beside (and out of the stage in RTL). The
      // effect only re-runs on dir/frozen, so a rotation or a resize across the
      // breakpoint would otherwise keep measuring against the old size.
      const HANDLE = parseFloat(getComputedStyle(host).getPropertyValue("--pst-handle")) || 24;
      const hit = resolvePart(target);
      if (!hit || host.contains(hit.el)) return;
      const sr = stage.getBoundingClientRect();
      const er = hit.el.getBoundingClientRect();
      // A collapsed box has no edge to hang a handle off (an empty field before
      // its placeholder paints, an image still loading at 0x0).
      if (er.width < 10 || er.height < 10) return;
      const inside = INSIDE_PARTS.has(hit.part.kind);
      const rtl = dir === "rtl";
      // Inline-start edge, just outside the block — mirrored for RTL. Inside
      // parts take the same inline-start corner, but within their own box.
      const raw = rtl
        ? (inside ? er.left - sr.left + GAP : er.right - sr.left + GAP)
        : (inside ? er.right - sr.left - HANDLE - GAP : er.left - sr.left - HANDLE - GAP);
      const next = {
        left: Math.max(2, Math.min(raw, sr.width - HANDLE - 2)),
        top: Math.max(2, Math.min(er.top - sr.top + GAP, sr.height - HANDLE - 2)),
        part: hit.part,
        inside,
      };
      setHot((h) => (h && samePart(h.part, next.part) && h.left === next.left && h.top === next.top ? h : next));
    };
    const onOver = (e: Event) => { if (!frozen) place(e.target); };
    // Keyboard parity: tabbing into a field brings its handle up, and the handle
    // is a real button in the DOM, so the next Tab reaches it. Without this every
    // per-part option would be mouse-only.
    const onFocus = (e: Event) => { if (!frozen) place(e.target); };
    // A touch pointer is DESTROYED on lift, and the browser fires pointerleave
    // for it — so on a phone the handle appeared under the finger and vanished
    // before it could be tapped, making every per-part menu unreachable. Only a
    // mouse leaving the card means "you are done with this card".
    const onLeave = (e: Event) => {
      if (frozen) return;
      if ((e as PointerEvent).pointerType && (e as PointerEvent).pointerType !== "mouse") return;
      setHot(null);
    };
    stage.addEventListener("pointerover", onOver);
    stage.addEventListener("focusin", onFocus);
    stage.addEventListener("pointerleave", onLeave);
    return () => {
      stage.removeEventListener("pointerover", onOver);
      stage.removeEventListener("focusin", onFocus);
      stage.removeEventListener("pointerleave", onLeave);
    };
  }, [dir, frozen]);

  const shown = frozen && pinned ? (hot && samePart(hot.part, pinned) ? hot : null) : hot;
  return (
    <div className="pst-parts" ref={hostRef} aria-hidden={shown ? undefined : true}>
      {shown && (
        <button
          type="button"
          className="pst-part-h"
          data-inside={shown.inside || undefined}
          data-open={frozen || undefined}
          style={{ top: shown.top, left: shown.left }}
          title={partLabel(shown.part, ar)}
          aria-label={`${partLabel(shown.part, ar)} — ${ar ? "خيارات" : "options"}`}
          aria-haspopup="menu"
          onClick={(e) => { e.stopPropagation(); onOpen(shown.part, e.currentTarget); }}
        >
          {I.dotsV}
        </button>
      )}
    </div>
  );
}

// The human name of a part, used as the handle's tooltip and the menu's heading
// so a ⋮ is never anonymous.
function partLabel(p: SlidePart, ar: boolean): string {
  switch (p.kind) {
    case "field": return {
      title: ar ? "العنوان" : "Heading",
      subtitle: ar ? "العنوان الفرعي" : "Subheading",
      body: ar ? "النص" : "Text",
      quote: ar ? "الاقتباس" : "Quote",
      attribution: ar ? "المصدر" : "Attribution",
      label: ar ? "الوسم" : "Label",
      col1Title: ar ? "عنوان العمود الأول" : "First column heading",
      col2Title: ar ? "عنوان العمود الثاني" : "Second column heading",
    }[p.field];
    case "bullet": return ar ? `النقطة ${p.i + 1}` : `Point ${p.i + 1}`;
    case "item": return ar ? `العنصر ${p.i + 1}` : `Item ${p.i + 1}`;
    case "stat": return ar ? `الرقم ${p.i + 1}` : `Stat ${p.i + 1}`;
    case "image": return ar ? "الصورة" : "Image";
    case "chart": return ar ? "الرسم البياني" : "Chart";
    case "table": return ar ? "الجدول" : "Table";
  }
}

// ── The floating menu every ⋮ opens ────────────────────────────────────────
// One component for the card menu, the filmstrip's context menu and all eight
// part menus, so they cannot drift apart. Drill-down (`children`) replaces the
// panel in place with a titled sub-page rather than opening a second layer —
// nested popovers on a canvas this dense are a dismissal maze.
export type MenuNode =
  | { sep: true; key: string }
  | {
      key: string; label: string; icon?: React.ReactNode; hint?: string;
      danger?: boolean; disabled?: boolean; active?: boolean;
      onClick?: () => void; children?: MenuNode[];
    };

function FloatMenu({ x, y, title, nodes, ar, onClose }: {
  x: number; y: number; title?: string; nodes: MenuNode[]; ar: boolean; onClose: () => void;
}) {
  const [stack, setStack] = useState<{ title: string; nodes: MenuNode[] }[]>([]);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: y, left: x });
  const page = stack.length ? stack[stack.length - 1] : { title: title || "", nodes };

  // Measured, not guessed: a 3-item part menu and a 9-item card menu are very
  // different heights, and a hard-coded clamp put one of them half off-screen.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const left = Math.max(8, Math.min(x, window.innerWidth - r.width - 8));
    const top = Math.max(8, Math.min(y, window.innerHeight - r.height - 8));
    setPos((p) => (p.top === top && p.left === left ? p : { top, left }));
  }, [x, y, stack.length]);

  useEffect(() => {
    const el = ref.current;
    const raf = requestAnimationFrame(() => el?.querySelector<HTMLButtonElement>("button:not([disabled])")?.focus());
    return () => cancelAnimationFrame(raf);
  }, [stack.length]);

  return createPortal(
    <>
      <div className="pst-cmenu-scrim" onMouseDown={onClose}
        onContextMenu={(e) => { e.preventDefault(); onClose(); }} />
      <div ref={ref} className="pst-cmenu" style={{ top: pos.top, left: pos.left }} role="menu"
        aria-label={page.title || undefined}
        onKeyDown={(e) => {
          if (e.key === "Escape") { e.stopPropagation(); onClose(); return; }
          // Tab has to stay inside, like every other floating surface here
          // (Popover, the paste dialog, ThemeCatalog, present mode — all on the
          // same focusablesIn helper). This menu is portalled to the END of
          // <body>, so without the trap Tab ran off the document, wrapped to the
          // top of the page and walked forward into the card's own contenteditable
          // fields — under a pointer-only scrim, with the menu still open and still
          // aimed at that card, so "Delete slide" then deleted the card the user
          // had just typed into.
          if (e.key === "Tab") {
            const items = focusablesIn(ref.current);
            if (!items.length) return;
            const first = items[0], last = items[items.length - 1];
            const active = document.activeElement as HTMLElement | null;
            if (!active || !ref.current?.contains(active)) { e.preventDefault(); first.focus(); }
            else if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
            return;
          }
          // Back out of a sub-page before closing, so ← is an undo of the drill
          // rather than a dead key.
          if (e.key === (ar ? "ArrowRight" : "ArrowLeft") && stack.length) {
            e.preventDefault(); setStack((s) => s.slice(0, -1)); return;
          }
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
          e.preventDefault();
          const items = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>("button:not([disabled])") || []);
          if (!items.length) return;
          const idx = items.indexOf(document.activeElement as HTMLButtonElement);
          const next = e.key === "ArrowDown" ? (idx + 1) % items.length : (idx - 1 + items.length) % items.length;
          items[next].focus();
        }}>
        {stack.length > 0 ? (
          <button type="button" className="pst-cmenu-back" onClick={() => setStack((s) => s.slice(0, -1))}>
            <span className="pst-cmenu-backi">{I.chevR}</span><span>{page.title}</span>
          </button>
        ) : page.title ? (
          <div className="pst-cmenu-title">{page.title}</div>
        ) : null}
        {page.nodes.map((n) =>
          "sep" in n ? (
            <div key={n.key} className="pst-cmenu-sep" />
          ) : (
            <button key={n.key} type="button" role="menuitem" disabled={n.disabled}
              className={`pst-cmenu-item${n.danger ? " danger" : ""}`} data-active={n.active || undefined}
              onClick={() => {
                if (n.children) { setStack((s) => [...s, { title: n.label, nodes: n.children! }]); return; }
                n.onClick?.();
                onClose();
              }}>
              {n.icon ?? <span className="pst-cmenu-noico" aria-hidden="true" />}
              <span>{n.label}</span>
              {n.children && <span className="pst-cmenu-more" aria-hidden="true">{I.chevR}</span>}
              {n.hint && !n.children && <span className="pst-cmenu-hint">{n.hint}</span>}
            </button>
          ),
        )}
      </div>
    </>,
    document.body,
  );
}

// Plain text for the live-build preview: strip inline markers to bare text so the
// typewriter reveals clean words (the real editor renders the markers richly).
function plainInline(s: string): string {
  return (s || "")
    .replace(/\[\[(?:2:#[0-9a-fA-F]{3,8}:#[0-9a-fA-F]{3,8}|[ch]:#[0-9a-fA-F]{3,8})\|([^\[\]]*)\]\]/g, "$1")
    .replace(/\[([^\[\]\n]+)\]\([^)\s]+\)/g, "$1")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/\*\*\*|\*\*|\*|__|~~/g, "");
}

// ── Word-by-word reveal of a whole slide (the in-editor live build) ──
// The deck streams in as complete slide objects, so the "typing" is a frontend
// effect: we reveal the slide's text fields word-by-word, in reading order,
// across a single budget. revealSlide(slide, k) returns a copy whose prose is cut
// to the first k words (plain text — markers are dropped while typing, then the
// full marked-up slide is shown once complete). Non-text fields (image, chart,
// table, emoji, layout) pass through so the card's structure is stable as it fills.
const _wc = (t?: string): number => { const p = plainInline(t || "").trim(); return p ? p.split(/\s+/).length : 0; };
function slideWordCount(s: DeckSlide): number {
  let n = _wc(s.label) + _wc(s.title) + _wc(s.subtitle) + _wc(s.body) + _wc(s.quote) + _wc(s.attribution) + _wc(s.col1Title) + _wc(s.col2Title);
  (s.bullets || []).forEach((b) => (n += _wc(b)));
  (s.col1 || []).forEach((b) => (n += _wc(b)));
  (s.col2 || []).forEach((b) => (n += _wc(b)));
  (s.stats || []).forEach((st) => (n += _wc(st.value) + _wc(st.label)));
  (s.items || []).forEach((it) => (n += _wc(it.title) + _wc(it.body)));
  return Math.max(1, n);
}
function revealSlide(s: DeckSlide, budget: number): DeckSlide {
  let rem = budget;
  const take = (t?: string): string | undefined => {
    if (t === undefined) return undefined;
    const plain = plainInline(t).trim();
    const words = plain ? plain.split(/\s+/) : [];
    if (words.length === 0) return t; // nothing to type (e.g. emoji-only) — keep as-is
    if (rem <= 0) return "";
    const k = Math.min(rem, words.length);
    rem -= k;
    return words.slice(0, k).join(" ");
  };
  const takeArr = (a?: string[]): string[] | undefined => {
    if (!a) return a;
    const out: string[] = [];
    for (const item of a) { if (rem <= 0) break; out.push(take(item) ?? ""); }
    return out;
  };
  return {
    ...s,
    label: take(s.label),
    title: take(s.title),
    subtitle: take(s.subtitle),
    body: take(s.body),
    bullets: takeArr(s.bullets),
    col1Title: take(s.col1Title), col1: takeArr(s.col1),
    col2Title: take(s.col2Title), col2: takeArr(s.col2),
    quote: take(s.quote), attribution: take(s.attribution),
    stats: s.stats?.map((st) => ({ ...st, value: take(st.value) ?? "", label: take(st.label) ?? "" })),
    items: s.items?.map((it) => ({ ...it, title: take(it.title), body: take(it.body) })),
  };
}

// Typewriter: reveals `text` WORD-by-word (build overlay only). onDone fires once
// the whole string is shown — used to sequence the live build slide-by-slide.
function Typewriter({ text, className, wordMs = 46, onDone }: { text: string; className?: string; wordMs?: number; onDone?: () => void }) {
  // Keep whitespace as its own tokens so join("") reconstructs the text exactly.
  const words = useMemo(() => (text || "").split(/(\s+)/).filter((w) => w.length > 0), [text]);
  const [n, setN] = useState(0);
  const doneRef = useRef(onDone); doneRef.current = onDone;
  useEffect(() => {
    if (!words.length) { setN(0); doneRef.current?.(); return; }
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setN(words.length); doneRef.current?.(); return;
    }
    setN(0);
    let i = 0;
    const id = setInterval(() => { i += 1; setN(i); if (i >= words.length) { clearInterval(id); doneRef.current?.(); } }, wordMs);
    return () => clearInterval(id);
  }, [words, wordMs]);
  return (
    <span className={className}>
      {words.slice(0, n).join("")}
      {n < words.length && <span className="pst-caret" aria-hidden="true" />}
    </span>
  );
}

// LiveOutline: the outline being WRITTEN section-by-section, each section's
// heading + points typing in word-by-word, then the next — the streaming view
// shown while the outline generates (before the editable review rows appear).
function LiveOutline({ sections, ar, dir }: { sections: DeckSection[]; ar: boolean; dir: "rtl" | "ltr" }) {
  const [idx, setIdx] = useState(0);
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done || idx + 1 >= sections.length) return;
    const t = setTimeout(() => { setDone(false); setIdx((i) => i + 1); }, 260);
    return () => clearTimeout(t);
  }, [done, sections.length, idx]);
  const points = useMemo(() => {
    const cur = sections[idx];
    return cur ? (cur.points || []).map((p) => plainInline(p)).filter(Boolean) : [];
  }, [sections, idx]);
  if (!sections.length) {
    return <div className="pst-lo"><div className="pst-lo-skel" aria-hidden="true"><span /><span /><span /></div></div>;
  }
  return (
    <div className="pst-lo" dir={dir}>
      {sections.slice(0, idx + 1).map((sec, i) => (
        <div className={`pst-lo-row${i === idx ? " is-active" : ""}`} key={i}>
          <div className="pst-lo-n" aria-hidden="true">{i + 1}</div>
          <div className="pst-lo-body">
            {i < idx ? (
              <>
                <div className="pst-lo-h">{plainInline(sec.heading || "")}</div>
                {(sec.points || []).map((p, j) => <div className="pst-lo-p" key={j}>{plainInline(p)}</div>)}
              </>
            ) : (
              <>
                <Typewriter key={`h${i}`} text={plainInline(sec.heading || (ar ? "بند" : "Section"))} className="pst-lo-h" wordMs={38}
                  onDone={points.length === 0 ? () => setDone(true) : undefined} />
                <div className="pst-lo-points">
                  {points.map((p, j) => (
                    <Typewriter key={`p${i}-${j}`} text={p} className="pst-lo-p" wordMs={22}
                      onDone={j === points.length - 1 ? () => setDone(true) : undefined} />
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

// ThemeCatalog: the full theme library behind "View more" — a searchable modal so
// 100+ themes don't crowd the picker. Used by both the outline picker and the
// editor topbar; onPick is the caller's setter (setTheme / mutateDeck theme).
// Classify a theme light/dark from the first hex in its preview background
// (handles solid + gradient bgs) so the catalog can filter by tone.
function themeIsDark(t: string): boolean {
  const m = (THEME_PREVIEW[t]?.bg || "").match(/#([0-9a-fA-F]{6})/);
  if (!m) return true;
  const h = m[1];
  const r = parseInt(h.slice(0, 2), 16) / 255, g = parseInt(h.slice(2, 4), 16) / 255, b = parseInt(h.slice(4, 6), 16) / 255;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) < 0.45;
}

type CatalogFilter = "all" | "popular" | "light" | "dark" | "legacy";
function ThemeCatalog({ open, current, onPick, onClose, ar }: {
  open: boolean; current: string; onPick: (t: string) => void; onClose: () => void; ar: boolean;
}) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<CatalogFilter>("all");
  const gridRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) { setQ(""); setFilter("all"); } }, [open]);
  // The catalog claims aria-modal but behaved like a panel: Escape only worked
  // while the SEARCH BOX had focus (its own onKeyDown), so once a keyboard user
  // tabbed into the 100+ tiles there was no way out; Tab walked straight through
  // the scrim into the editor behind it; and closing dropped focus on <body>.
  // Same discipline Popover already implements, kept HERE rather than in the
  // editor's Escape stack because the outline picker mounts this catalog too and
  // that surface has no keydown handler at all.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  // Who opened us, captured on the render that flips `open` — the panel's DOM does
  // not exist yet at that point, so this is still the trigger button. An effect
  // would be too late: the search box carries autoFocus and has already taken
  // focus by the time effects run.
  const returnTo = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  if (open && !wasOpen.current && typeof document !== "undefined") returnTo.current = (document.activeElement as HTMLElement) || null;
  wasOpen.current = open;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); closeRef.current(); return; }
      if (e.key !== "Tab" || !rootRef.current) return;
      const items = focusablesIn(rootRef.current);
      if (!items.length) return;
      e.preventDefault();
      const act = document.activeElement as HTMLElement | null;
      const i = act ? items.indexOf(act) : -1;
      if (i < 0) { items[0].focus(); return; }
      items[e.shiftKey ? (i === 0 ? items.length - 1 : i - 1) : (i === items.length - 1 ? 0 : i + 1)].focus();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      const back = returnTo.current;
      returnTo.current = null;
      if (back && document.contains(back)) back.focus?.();
    };
  }, [open]);
  // Scroll the currently-applied theme into view when the catalog opens.
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => gridRef.current?.querySelector<HTMLElement>("[data-active]")?.scrollIntoView({ block: "center" }), 40);
    return () => clearTimeout(t);
  }, [open]);
  if (!open) return null;
  const ql = q.trim().toLowerCase();
  // "legacy" swaps the SOURCE list, it does not filter the curated one — the
  // three retired names are deliberately absent from All/Popular/Light/Dark so
  // the catalog a new deck browses stays the 107 that are being designed for.
  // The tab is the door back for a deck already on one of them.
  const source: readonly string[] = filter === "legacy" ? LEGACY_THEMES : THEMES;
  const list = source.filter((t) => {
    if (filter === "popular" && !(POPULAR_THEMES as readonly string[]).includes(t)) return false;
    if (filter === "light" && themeIsDark(t)) return false;
    if (filter === "dark" && !themeIsDark(t)) return false;
    return !ql || t.includes(ql) || themeName(t, false).toLowerCase().includes(ql) || themeName(t, true).includes(q.trim());
  });
  const filters: Array<[CatalogFilter, string]> = [
    ["all", ar ? "الكل" : "All"], ["popular", ar ? "الأكثر" : "Popular"],
    ["light", ar ? "فاتح" : "Light"], ["dark", ar ? "داكن" : "Dark"],
    ["legacy", ar ? "قديمة" : "Legacy"],
  ];
  return createPortal(
    <div className="pst-catalog-scrim" onMouseDown={onClose}>
      <div ref={rootRef} className="pst-catalog" role="dialog" aria-modal="true" aria-label={ar ? "كل الثيمات" : "All themes"}
        dir={ar ? "rtl" : "ltr"} onMouseDown={(e) => e.stopPropagation()}>
        <div className="pst-catalog-head">
          <div className="pst-catalog-titles">
            <strong>{ar ? "كل الثيمات" : "All themes"}</strong>
            <span className="pst-catalog-sub">{ar ? "يُطبَّق على كل الشرائح" : "Applies to all slides"}</span>
          </div>
          <span className="pst-catalog-count">{list.length}</span>
          <input className="pst-catalog-search" value={q} autoFocus dir="auto" spellCheck={false}
            placeholder={ar ? "ابحث عن ثيم…" : "Search themes…"}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") onClose(); }} />
          <button type="button" className="pst-catalog-x" aria-label={ar ? "إغلاق" : "Close"} onClick={onClose}>{I.x}</button>
        </div>
        <div className="pst-catalog-filters" role="group" aria-label={ar ? "تصفية" : "Filter"}>
          {filters.map(([k, label]) => (
            <button key={k} type="button" className="pst-catalog-filter" data-active={filter === k || undefined} onClick={() => setFilter(k)}>{label}</button>
          ))}
        </div>
        {/* One-of-many, exactly like the inline picker: without the radio roles the
            applied theme was conveyed by data-active alone — a CSS hook a screen
            reader cannot see, so 100+ tiles announced identically. */}
        <div className="pst-catalog-grid" ref={gridRef} role="radiogroup" aria-label={ar ? "كل الثيمات" : "All themes"}>
          {list.map((t) => {
            const pv = THEME_PREVIEW[t];
            return (
              <button key={t} type="button" className="pst-theme" data-active={current === t || undefined}
                role="radio" aria-checked={current === t}
                onClick={() => { onPick(t); onClose(); }}>
                <span className="pst-theme-chip" style={{ background: pv.bg }}>
                  <span className="pst-theme-bar" style={{ background: pv.bar }} />
                  <span className="pst-theme-line" style={{ background: pv.line }} />
                  <span className="pst-theme-line2" style={{ background: pv.line }} />
                </span>
                <span className="pst-theme-name">{themeName(t, ar)}</span>
              </button>
            );
          })}
          {list.length === 0 && <div className="pst-catalog-empty">{ar ? "لا ثيمات مطابقة" : "No themes match"}</div>}
        </div>
      </div>
    </div>,
    document.body,
  );
}

// ─── Keyboard shortcut cheat-sheet (toggled with "?" or the topbar button) ───
function KbHelp({ open, onClose, ar }: { open: boolean; onClose: () => void; ar: boolean }) {
  // This sheet claims aria-modal and had none of the behaviour behind it — the one
  // surface of the five in this file that skipped the pattern. Opening it moved
  // focus nowhere, so a screen-reader user was told a modal existed and never
  // reached it; Tab walked the editor's own controls beneath the scrim instead of
  // the sheet; and closing left focus on <body>. Since this dialog IS the product's
  // keyboard documentation, being the one surface a keyboard user cannot read is
  // self-defeating. Same three parts as ThemeCatalog: focus in, Tab cycles inside,
  // focus back to whoever opened it. Escape stays owned from outside (the editor's
  // key stack and present mode both close it) so there is one Escape order.
  const rootRef = useRef<HTMLDivElement>(null);
  // Captured on the RENDER that flips `open`, not in the effect: by the time
  // effects run this component has already taken focus, so the trigger is gone.
  const returnTo = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  if (open && !wasOpen.current && typeof document !== "undefined") returnTo.current = (document.activeElement as HTMLElement) || null;
  wasOpen.current = open;
  useEffect(() => {
    if (!open) return;
    focusablesIn(rootRef.current)[0]?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || !rootRef.current) return;
      const items = focusablesIn(rootRef.current);
      if (!items.length) return;
      e.preventDefault();
      const act = document.activeElement as HTMLElement | null;
      const i = act ? items.indexOf(act) : -1;
      if (i < 0) { items[0].focus(); return; }
      items[e.shiftKey ? (i === 0 ? items.length - 1 : i - 1) : (i === items.length - 1 ? 0 : i + 1)].focus();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      const back = returnTo.current;
      returnTo.current = null;
      if (back && document.contains(back)) back.focus?.();
    };
  }, [open]);
  if (!open) return null;
  const groups: Array<[string, Array<[string, string]>]> = [
    [ar ? "التنقّل" : "Navigate", [
      ["↑ / ↓", ar ? "الشريحة السابقة / التالية" : "Previous / next slide"],
      ["Home / End", ar ? "الأولى / الأخيرة" : "First / last slide"],
    ]],
    [ar ? "تحرير" : "Edit", [
      ["Ctrl + Z", ar ? "تراجع" : "Undo"],
      ["Ctrl + Shift + Z", ar ? "إعادة" : "Redo"],
      ["Ctrl + D", ar ? "تكرار الشريحة" : "Duplicate slide"],
      ["Delete", ar ? "حذف الشريحة" : "Delete slide"],
      ["Ctrl + S", ar ? "حفظ" : "Save"],
      ["Ctrl + F", ar ? "بحث واستبدال" : "Find & replace"],
      // The text keys the selection toolbar and Editable already implement and
      // nothing documented: a user who never selects text to reveal the floating
      // toolbar had no way to learn any of them.
      ["Ctrl + B / I / U", ar ? "عريض / مائل / تسطير" : "Bold / italic / underline"],
      ["Ctrl + Shift + S", ar ? "يتوسطه خط" : "Strikethrough"],
      ["Ctrl + K", ar ? "رابط على النص المحدَّد" : "Link the selected text"],
      ["Enter", ar ? "داخل قائمة: نقطة جديدة" : "In a list: new point"],
    ]],
    // Present mode ships seven keys and documented none of them. Arrow direction
    // follows the DECK's language, not the interface's — same rule the present-mode
    // handler applies — so the label says which way "next" runs.
    [ar ? "وضع العرض" : "Present mode", [
      [ar ? "مسافة / إدخال" : "Space / Enter", ar ? "التالية" : "Next slide"],
      ["→ / ←", ar ? "التالية / السابقة (تنعكس في العروض العربية)" : "Next / previous (mirrored in RTL decks)"],
      ["PageDown / PageUp", ar ? "التالية / السابقة" : "Next / previous"],
      ["Home / End", ar ? "الأولى / الأخيرة" : "First / last slide"],
      // Deliberately not "Presenter notes". There is no presenter window in the
      // product, so this key puts the notes on the screen the audience is looking
      // at; documenting them as private is what would make the leak a surprise.
      ["N", ar ? "الملاحظات على الشاشة المعروضة" : "Notes on the presented screen"],
      ["B / W", ar ? "تعتيم / تبييض الشاشة" : "Blank the screen (black / white)"],
      ["Esc", ar ? "إنهاء العرض" : "Exit present mode"],
    ]],
    [ar ? "أخرى" : "More", [
      ["Ctrl + E", ar ? "وكيل الذكاء الاصطناعي" : "AI agent"],
      ["?", ar ? "هذه القائمة" : "This menu"],
    ]],
  ];
  return createPortal(
    <div className="pst-kbhelp-scrim" onMouseDown={onClose}>
      <div ref={rootRef} className="pst-kbhelp" role="dialog" aria-modal="true" aria-label={ar ? "اختصارات لوحة المفاتيح" : "Keyboard shortcuts"} dir={ar ? "rtl" : "ltr"} onMouseDown={(e) => e.stopPropagation()}>
        <div className="pst-kbhelp-head">
          <strong>{ar ? "اختصارات لوحة المفاتيح" : "Keyboard shortcuts"}</strong>
          <button type="button" className="pst-catalog-x" aria-label={ar ? "إغلاق" : "Close"} onClick={onClose}>{I.x}</button>
        </div>
        <div className="pst-kbhelp-body">
          {groups.map(([g, rows]) => (
            <div key={g} className="pst-kbhelp-group">
              <span className="pst-kbhelp-gh">{g}</span>
              {rows.map(([k, d]) => (
                <div key={k} className="pst-kbhelp-row"><kbd>{k}</kbd><span>{d}</span></div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}

// ─── Find & replace across every text field of a deck ────────────────────────
function findRegex(find: string, caseSensitive: boolean): RegExp | null {
  if (!find) return null;
  const esc = find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  try { return new RegExp(esc, caseSensitive ? "g" : "gi"); } catch { return null; }
}
// Visit every user-editable string in a slide (NOT layout/variant/emoji/image).
function eachSlideString(s: DeckSlide, fn: (s: string) => string): DeckSlide {
  const m = (v?: string) => (v == null ? v : fn(v));
  const ma = (a?: string[]) => a?.map(fn);
  return {
    ...s,
    label: m(s.label), title: m(s.title), subtitle: m(s.subtitle), body: m(s.body),
    quote: m(s.quote), attribution: m(s.attribution), col1Title: m(s.col1Title), col2Title: m(s.col2Title), notes: m(s.notes),
    bullets: ma(s.bullets), col1: ma(s.col1), col2: ma(s.col2),
    stats: s.stats?.map((st) => ({ ...st, value: m(st.value), label: m(st.label) })),
    items: s.items?.map((it) => ({ ...it, title: m(it.title), body: m(it.body) })),
    chartData: s.chartData?.map((dp) => ({ ...dp, label: m(dp.label) })),
    table: s.table
      ? {
          ...s.table,
          header: s.table.header?.map((h) => m(String(h ?? "")) ?? ""),
          rows: s.table.rows?.map((r) => (Array.isArray(r) ? r.map((c) => m(String(c ?? "")) ?? "") : r)),
        }
      : s.table,
  };
}
function countInDeck(deck: Deck, find: string, caseSensitive: boolean): number {
  const re = findRegex(find, caseSensitive);
  if (!re) return 0;
  let n = 0;
  const scan = (v: string) => { replaceOutsideMarkers(v, (plain) => { const mm = plain.match(re); if (mm) n += mm.length; return plain; }); return v; };
  scan(deck.title);
  deck.slides.forEach((s) => eachSlideString(s, scan));
  return n;
}
function replaceInDeck(deck: Deck, find: string, replace: string, caseSensitive: boolean): { deck: Deck; count: number } {
  const re = findRegex(find, caseSensitive);
  if (!re) return { deck, count: 0 };
  let count = 0;
  const rep = (v: string) => replaceOutsideMarkers(v, (plain) => plain.replace(re, () => { count++; return replace; }));
  const next: Deck = { ...deck, title: rep(deck.title), slides: deck.slides.map((s) => eachSlideString(s, rep)) };
  return { deck: next, count };
}

// Stable React keys for slide objects. DeckSlide has no id field, and the
// filmstrip is reorderable — index keys remount the wrong thumbnail SlideView on
// a reorder/insert/delete (a perf churn the audit filed). A WeakMap keyed by
// object identity assigns a lazy, stable client-only id. mutateDeck's copy-on-
// write reuses unedited slide objects (it does [...d.slides]), so a reorder/
// insert/delete/duplicate keeps every untouched slide's id; only an edited slide
// (replaced via {...s[cur], ...patch}) gets a fresh id, and that USUALLY happens
// on blur when focus has already left, so the remount is invisible. The one
// commit that deliberately KEEPS focus is Enter-splices-a-row, and its caret
// handoff is held in module-scope pendingFocusRow rather than in a SlideView ref
// precisely so it survives the remount this key change causes. WeakMap → GC'd
// slide objects free their entry automatically; module-scope so it persists
// across renders (a per-render map would defeat the purpose).
const SLIDE_KEYS = new WeakMap<DeckSlide, string>();
let _slideKeySeq = 0;
function slideKey(s: DeckSlide): string {
  let k = SLIDE_KEYS.get(s);
  if (!k) { k = `sl_${++_slideKeySeq}`; SLIDE_KEYS.set(s, k); }
  return k;
}

// The spoken counterpart to the .pst-progress chips. The chips carry their state
// in a data attribute, which a screen reader cannot see, so the live region has
// to say the phase in words — and say a DIFFERENT sentence each time, or 30-90s
// of generation is indistinguishable from a hung job. Mirrors the wording of the
// build button beside it, plus the step position the chips convey visually.
function genPhaseStatus(phase: "structure" | "images" | "saving", withImages: boolean, ar: boolean): string {
  const steps = withImages ? 3 : 2;
  const n = phase === "structure" ? 1 : phase === "images" ? 2 : steps;
  const what = phase === "structure" ? (ar ? "يصمّم الشرائح" : "Designing slides")
    : phase === "images" ? (ar ? "يولّد الصور" : "Generating imagery")
      : (ar ? "يحفظ العرض" : "Saving the deck");
  return ar ? `${what} — الخطوة ${n} من ${steps}` : `${what} — step ${n} of ${steps}`;
}

// Present-mode clock. Past an hour it grows an hours segment — a 62-minute
// rehearsal used to read "62:14", which is not a duration anyone parses at a
// glance from the corner of a projector.
function fmtElapsed(total: number): string {
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
  return `${h > 0 ? `${h}:` : ""}${mm}:${String(s).padStart(2, "0")}`;
}

// ─── Studio ──────────────────────────────────────────────────────────────────

export function PresentationStudio({ meta }: { meta: FeatureMeta }) {
  const { locale } = useUI();
  const { user } = useAuth();
  const ar = locale === "ar";
  // "Your decks" is now its own page within the studio, reached via the
  // presentation sidebar (/features/presentation?view=decks). The default
  // /features/presentation route shows only the create composer.
  const searchParams = useSearchParams();
  const showDecks = searchParams?.get("view") === "decks";
  const [view, setView] = useState<"home" | "editor">("home");
  const [list, setList] = useState<DeckListItem[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState(false);
  const [opening, setOpening] = useState(false);
  const [deck, setDeck] = useState<Deck | null>(null);
  const [cur, setCur] = useState(0);
  const [generating, setGenerating] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [slideCount, setSlideCount] = useState(8);
  const [theme, setTheme] = useState<string>("commons");
  const [deckLocale, setDeckLocale] = useState<string>(ar ? "ar" : "en");
  // Slide imagery is always on and always painted by GPT Image 2 — the composer
  // model picker was removed, so this is a fixed default (no user override).
  const imageModel = "gpt-image-2";
  const [brief, setBrief] = useState<{ name: string; text: string; chars: number } | null>(null);
  const [briefBusy, setBriefBusy] = useState(false);
  // Reference images (optional): brand/product photos the deck-writing model can
  // SEE (backend swaps in a vision-capable model when any are attached) for
  // context while writing content — distinct from imageModel, which paints NEW
  // per-slide illustrations.
  const [refImages, setRefImages] = useState<Array<{ id: string; name: string; mime: string; data: string; previewUrl: string }>>([]);
  const [imagesBusy, setImagesBusy] = useState(false);
  const MAX_REF_IMAGES = 4;
  const [genPhase, setGenPhase] = useState<"structure" | "images" | "saving">("structure");
  // buildK = how many words of the ACTIVE card are revealed during the in-editor
  // live build. The deck streams straight into `deck` (so the real rail + canvas
  // fill in); buildK only drives the word-by-word reveal of the card at `cur`.
  const [buildK, setBuildK] = useState(0);
  // How many cards the build is EXPECTED to produce, captured the moment generation
  // starts (finish() clears `outline`, so the denominator can't be read back at
  // render time). Turns the topbar's three-state caption into a determinate
  // "Slide 4 of 12" — without it the user stares at "Writing…" for 60-120s with no
  // way to judge progress. 0 while not building.
  const [buildTotal, setBuildTotal] = useState(0);
  // Outline-first flow (Gamma-style): "form" → "outline" (editable review) →
  // build. The outline is a fast text-only step the user can edit before the
  // full deck (and its images) is generated.
  const [stage, setStage] = useState<"form" | "outline">("form");
  const [catalogOpen, setCatalogOpen] = useState(false); // "View more" theme catalog
  const [outline, setOutline] = useState<DeckSection[]>([]);
  const [outlineTitle, setOutlineTitle] = useState("");
  const [outlineBusy, setOutlineBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [exporting, setExporting] = useState<"" | "pptx" | "pdf">("");
  // Per-page progress for the PDF export. A 20-30 slide deck is 10-30s of blocked
  // main thread behind one featureless spinner, which reads as a hang and gets the
  // tab closed mid-export. downloadPdf reports each page as it rasterizes; null
  // while no export is running.
  const [pdfProgress, setPdfProgress] = useState<{ done: number; total: number } | null>(null);
  // …and a way out of it. downloadPdf checks this before every page, so a deck
  // the user no longer wants exported stops at the next slide instead of holding
  // the tab for the remaining minute.
  const pdfAbortRef = useRef<AbortController | null>(null);
  const briefInputRef = useRef<HTMLInputElement>(null);
  const imagesInputRef = useRef<HTMLInputElement>(null);
  // The per-card image panel's file picker (distinct from imagesInputRef, which
  // collects whole-deck REFERENCE images the writing model only looks at).
  const cardImgInputRef = useRef<HTMLInputElement>(null);
  // Read by doSave's title reconciliation below: the title box is a plain
  // controlled <input> with no blur-commit step (every keystroke writes straight
  // into the deck), so there is no other signal for "the user is mid-edit" to
  // gate adopting the server's echoed title against.
  const titleInputRef = useRef<HTMLInputElement>(null);
  const rasterRef = useRef<HTMLDivElement>(null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  // Mirrored into a ref for the handlers below that are bound once (empty or
  // narrow dep arrays — pst:new/pst:decks, the showDecks effect, beforeunload)
  // and so would otherwise close over whatever saveState was at mount.
  const saveStateRef = useRef(saveState);
  useEffect(() => { saveStateRef.current = saveState; }, [saveState]);
  const [presenting, setPresenting] = useState(false);
  const [elapsed, setElapsed] = useState(0); // present-mode timer (seconds)
  const [presenterNotes, setPresenterNotes] = useState(false);
  // Blank the screen mid-talk (b / w, as in Keynote and PowerPoint): the standard
  // "look at me, not the slide" gesture. "" = the deck is showing.
  const [blank, setBlank] = useState<"" | "black" | "white">("");
  // Mirrored into a ref for the same reason kbHelpRef exists: the present-mode
  // key handler is bound inside an effect keyed on [presenting, deckRtl], so a
  // plain closure over `blank` there would freeze at whatever it was when
  // presenting began and never see a later toggle.
  const blankRef = useRef<"" | "black" | "white">("");
  useEffect(() => { blankRef.current = blank; }, [blank]);
  // Presenter stopwatch. It used to be a bare start timestamp, which made it the
  // one HUD element with no controls at all: a talk that starts five minutes
  // before the presenter does, or a rehearsal run, left a wrong number on the
  // plate for the whole session and the only reset was leaving present mode.
  // Split into a banked total plus the current run's start so pause is exact and
  // reset is a single assignment. `timerEpoch` restarts the interval on reset —
  // without it a reset while RUNNING would zero the bank and then keep counting
  // from the old start, i.e. jump straight back to where it was.
  const runFromRef = useRef(0);   // Date.now() when the current run started
  const bankedRef = useRef(0);    // seconds accumulated across previous runs
  const [timerPaused, setTimerPaused] = useState(false);
  const [timerEpoch, setTimerEpoch] = useState(0);
  // The present-mode surface itself — focus parks here on enter (tabIndex -1) so the
  // deck, not the editor behind it, owns the keyboard.
  const presentRef = useRef<HTMLDivElement>(null);
  // Present-mode swipe. The dvh stage sizing and the landscape-phone correction in
  // presentation.css say mobile presenting is an intended use, but tapping the
  // correct third of the screen was the only way to move. `swipedAt` swallows the
  // click that a touch always synthesizes after the gesture, so a swipe doesn't
  // ALSO fire the tap zone it started on.
  const swipeRef = useRef<{ x: number; y: number; id: number } | null>(null);
  const swipedAt = useRef(0);
  const [regenText, setRegenText] = useState("");
  const [regenBusy, setRegenBusy] = useState(false);
  const [showAI, setShowAI] = useState(false);
  // Whole-deck AI agent (Gamma's "Edit all cards with AI").
  const [agentOpen, setAgentOpen] = useState(false);
  const [agentBusy, setAgentBusy] = useState(false);
  const [agentText, setAgentText] = useState("");
  const [agentLog, setAgentLog] = useState<{ role: "user" | "status"; text: string }[]>([]);
  // Whether the agent drawer is on screen, read synchronously at the moment a
  // run SETTLES rather than through the closure it started in — a run takes
  // minutes and Escape closes the drawer, so the two answers routinely differ.
  // It decides which channel reports the outcome: the drawer's own log while it
  // is open, a toast when it is not. See runAgent.
  const agentOpenRef = useRef(agentOpen);
  agentOpenRef.current = agentOpen;
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [pasteBusy, setPasteBusy] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savingRef = useRef(false);       // a PUT is in flight — serialize saves
  // Edits that landed mid-save and must be re-saved once the in-flight PUT ends.
  // Holds the DECKS themselves, not a boolean: the queued save used to re-read
  // deckRef.current when it finally ran, and every Back / New / "Your decks" path
  // nulls that ref synchronously, so leaving the editor during an in-flight PUT
  // dropped the queued edit on the floor (`const d = deckRef.current; if (!d)
  // return;`). Binding the queue to its deck means the write still lands after the
  // user has navigated away. A LIST (one entry per deck, latest state wins) rather
  // than one slot, because leaving deck A mid-PUT and immediately editing deck B
  // would otherwise overwrite A's queued write with B's and lose A the same way.
  const pendingSaveRef = useRef<Deck[]>([]);
  const saveRetries = useRef(0);         // transient-failure retry counter (capped)
  const genAbortRef = useRef<AbortController | null>(null); // aborts the live-build SSE fetch on unmount
  const deckRef = useRef<Deck | null>(null);
  useEffect(() => { deckRef.current = deck; }, [deck]);
  // BUILD MODE: while a deck is generating it streams into a temporary id-less deck
  // shown in the REAL editor (rail fills in, canvas types + scrolls). `building`
  // gates build behaviour AND every edit affordance — the moment `done` swaps in the
  // persisted deck (which has an id) it flips off, so the normal editor path is
  // untouched. Keyed on the missing id so a partial-flash can never hit a real deck.
  const building = generating && !!deck && !deck.id;
  // A server-side AI op that REWRITES the open deck is in flight: the whole-deck
  // agent, smart paste, or a single-card regenerate. Each one ends by REPLACING
  // what it was handed — `mutateDeck(() => updated, …)`, `slides: r.slides`,
  // `slides[r.index] = r.slide` — with skipSave, so an edit committed while the
  // request is open has two ways to die. Either the reply lands on top of it (the
  // agent's server budget is 120s, and 14 MINUTES for a deck past 24 cards), or —
  // the likelier one, because every edit schedules a save — the autosave bumps the
  // version first, the agent's write matches 0 rows, and the entire paid run is
  // thrown away with "this deck was changed in another session", about the same
  // user in the same tab. awaitSavesDrained() before the request only lands edits
  // made BEFORE it; nothing covered the window itself. So editing closes for the
  // duration, through the same mechanism `building` already uses — withhold onEdit
  // and make the writable chrome read-only — rather than inviting an edit the
  // product cannot keep.
  const aiRewriting = agentBusy || pasteBusy || regenBusy;
  // The lock is also consulted from callbacks that outlive their render — the
  // six-second Undo actions on the delete and layout toasts — so aiEditBlocked
  // reads this rather than the captured boolean. Written during render, not in an
  // effect: it is derived from state on the line above, so there is no commit to
  // wait for and no window where the ref disagrees with the value.
  const aiRewritingRef = useRef(aiRewriting);
  aiRewritingRef.current = aiRewriting;
  const prefersReduced = typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  // Mirrors presentation.css's ≤1040px rail breakpoint, where .pst-rail-scroll
  // switches from a vertical column to a horizontal row (see the terminal
  // drop-target comment below, the one place this drives layout math in JS).
  const mobileRail = typeof window !== "undefined" && !!window.matchMedia?.("(max-width: 1040px)").matches;
  // Continuous-scroll editor: the canvas shows ALL slides; bring the active one
  // into view when the selection changes (thumbnail click, arrows, insert/delete).
  const activeStageRef = useRef<HTMLDivElement>(null);
  // curSrc distinguishes a cur change that came from a CLICK/keyboard (we should
  // scroll to it) from one the scroll-observer made (we must NOT scroll, or we'd
  // fight the user). progLock ignores the observer during a programmatic scroll.
  const curSrcRef = useRef<"click" | "scroll">("click");
  const progLockRef = useRef(false);
  useEffect(() => {
    if (presenting || building) return; // build uses the line-following scroll below
    // The filmstrip never followed the selection: past ~8 cards the active thumb
    // scrolls out of the rail and the deck's own position indicator is off-screen
    // for the rest of the session. Done by scrolling the rail's OWN scroller
    // rather than scrollIntoView, which walks up and moves the canvas/page too —
    // the stage scroll below owns that, and two of them fight. Runs before the
    // scroll-sourced early return: a cur change that came FROM free-scrolling the
    // canvas is exactly when the rail is most likely to be showing the wrong card.
    const railEl = document.querySelector<HTMLElement>(".pst-rail-scroll");
    const thumb = railEl?.querySelector<HTMLElement>(`.pst-thumb-wrap[data-idx="${cur}"]`);
    if (railEl && thumb) {
      const rr = railEl.getBoundingClientRect(), tr = thumb.getBoundingClientRect();
      const behavior: ScrollBehavior = prefersReduced ? "auto" : "smooth";
      // Only when the thumb is actually clipped — re-centring a card the user can
      // already see turns every arrow-key press into a lurching rail.
      // The rail is vertical on desktop and horizontal on mobile; ask which axis
      // actually scrolls rather than assuming.
      if (railEl.scrollHeight > railEl.clientHeight + 1) {
        if (tr.top < rr.top || tr.bottom > rr.bottom) {
          railEl.scrollTo({ top: railEl.scrollTop + (tr.top - rr.top) - (rr.height - tr.height) / 2, behavior });
        }
      } else if (railEl.scrollWidth > railEl.clientWidth + 1) {
        if (tr.left < rr.left || tr.right > rr.right) {
          railEl.scrollTo({ left: railEl.scrollLeft + (tr.left - rr.left) - (rr.width - tr.width) / 2, behavior });
        }
      }
    }
    if (curSrcRef.current === "scroll") { curSrcRef.current = "click"; return; }
    progLockRef.current = true;
    // Reuse the same flag the rail scroll above just used. Hard-coding "smooth"
    // here defeated presentation.css's `scroll-behavior: auto !important`
    // reduced-motion override (an explicit `behavior` in the options wins over
    // the computed CSS value) and "auto" is not the reduced-motion answer
    // either — .pst-canvas itself sets `scroll-behavior: smooth`, so the only
    // way to get an instant jump here is to ask for one explicitly.
    activeStageRef.current?.scrollIntoView({ block: "nearest", behavior: prefersReduced ? "instant" : "smooth" });
    const t = setTimeout(() => { progLockRef.current = false; }, 500);
    return () => clearTimeout(t);
  }, [cur, presenting, building, prefersReduced]);
  // Free-scrolling the canvas updates `cur` to the most-visible slide, so the
  // actionbar / thumbnail rail always target the slide the user is looking at
  // (previously they stayed on a stale, off-screen slide → edits/Delete hit the
  // wrong card).
  useEffect(() => {
    if (building || presenting) return;
    const canvas = document.querySelector<HTMLElement>(".pst-canvas");
    if (!canvas) return;
    // The canvas is only its OWN scroll container on desktop: on mobile
    // presentation.css sets `.pst-canvas { overflow: visible }` and the page scrolls
    // as one column. Rooting the observer at the canvas then measures a box as tall
    // as the whole deck, so every card looks equally visible, `cur` never moves off
    // the first one, and the action bar / AI panel / Duplicate / Delete all target
    // the wrong card (deleting the wrong card is data loss). Resolve the real
    // scroller once and use it for both the IO root (null = the viewport) and the
    // visibility rect.
    const scroller = getComputedStyle(canvas).overflowY === "auto" ? canvas : null;
    // Visible height per stage, read from the observer's OWN entries. This used to
    // answer the same question with querySelectorAll + getBoundingClientRect over
    // every stage — an O(N) forced synchronous layout inside a callback that fires
    // several times per card per scroll. entry.intersectionRect is precisely the
    // clipped box the old code was computing by hand (against the root, which is
    // the scroller on desktop and the viewport on mobile — same two cases), so the
    // whole measurement disappears.
    // Deliberately NOT intersectionRatio: that is relative to each target's own
    // height, and the active stage is taller than its neighbours (presentation.css
    // gives it a different aspect-ratio), so a ratio would hand the selection to a
    // small fully-visible card. Visible PIXELS is what the old code compared and
    // what "the slide I'm looking at" means.
    const seen = new Map<Element, number>();
    const pick = (entries: IntersectionObserverEntry[]) => {
      for (const en of entries) seen.set(en.target, en.isIntersecting ? en.intersectionRect.height : 0);
      if (progLockRef.current) return; // programmatic scroll: keep measuring, don't steal `cur`
      let best = { idx: -1, vis: 0 };
      seen.forEach((vis, el) => {
        if (vis <= best.vis) return;
        const n = Number((el as HTMLElement).dataset.idx);
        if (Number.isInteger(n)) best = { idx: n, vis };
      });
      if (best.idx >= 0) setCur((c) => { if (c === best.idx) return c; curSrcRef.current = "scroll"; return best.idx; });
    };
    const io = new IntersectionObserver(pick, { root: scroller, threshold: [0, 0.25, 0.5, 0.75, 1] });
    canvas.querySelectorAll<HTMLElement>(".pst-stage-wrap").forEach((st) => io.observe(st));
    return () => io.disconnect();
  }, [building, presenting, deck?.slides.length]);
  // BUILD scroll: follow the WORD-BY-WORD typing line-by-line down the card (not a
  // per-slide jump). buildK marks how far down the active card the text has been
  // revealed; keep that point in a comfortable reading band and only glide the
  // canvas down when it drifts below it (CSS scroll-behavior:smooth animates it).
  useEffect(() => {
    if (!building || presenting) return;
    const stage = activeStageRef.current;
    const canvas = stage?.closest(".pst-canvas") as HTMLElement | null;
    if (!stage || !canvas) return;
    const s = deck?.slides[cur];
    const total = s ? slideWordCount(s) : 0;
    const frac = total > 0 ? Math.min(1, buildK / total) : 0;
    // Same scroller detection as the active-slide observer above: on mobile the
    // canvas doesn't scroll, so scrolling IT was a no-op and the live build never
    // followed the typing at all. Fall back to the window/viewport.
    const scroller = getComputedStyle(canvas).overflowY === "auto" ? canvas : null;
    const sRect = stage.getBoundingClientRect();
    const cTop = scroller ? scroller.getBoundingClientRect().top : 0;
    const viewH = scroller ? scroller.clientHeight : document.documentElement.clientHeight;
    const typingY = (sRect.top - cTop) + sRect.height * frac; // typing line, relative to viewport top
    if (typingY > viewH * 0.62) {
      const top = typingY - viewH * 0.42;
      // The canvas animates via CSS scroll-behavior:smooth; the window has no such
      // rule, so ask for it explicitly there.
      if (scroller) scroller.scrollBy({ top });
      else window.scrollBy({ top, behavior: "smooth" });
    }
  }, [building, cur, buildK, deck, presenting]);
  // Type the active card word-by-word. Re-runs only when we advance to a new card
  // (buildSlide keeps identity as later cards stream in, so a fresh arrival never
  // restarts the card currently typing). Fast by design — legible but brisk.
  const buildSlide = building ? deck?.slides[cur] : undefined;
  useEffect(() => {
    if (!building || !buildSlide) return;
    const total = slideWordCount(buildSlide);
    // Past the text phase (images/saving) all cards are fully written — show the
    // whole card (don't re-type when an arriving image rebuilds the slide object).
    if (prefersReduced || genPhase !== "structure") { setBuildK(total); return; }
    setBuildK(0);
    let i = 0;
    // One word at a time at a calm, readable cadence — smooth and professional
    // (the old multi-word-per-tick burst felt jumpy).
    const id = setInterval(() => { i += 1; setBuildK(i); if (i >= total) clearInterval(id); }, 45);
    return () => clearInterval(id);
  }, [building, cur, buildSlide, prefersReduced, genPhase]);
  // Keep the rail's newest thumbnail in view while the deck streams in. The
  // scroller shows ~9.5 thumbs, so on anything longer than nine cards the rail —
  // the most legible progress signal in the UI — silently stopped filling while
  // generation ran on. "nearest" so it only moves when the new card is actually
  // out of view (and so it costs nothing on a short deck).
  useEffect(() => {
    if (!building || presenting) return;
    const n = deck?.slides.length || 0;
    if (!n) return;
    document.querySelector<HTMLElement>(`.pst-rail-scroll .pst-thumb-wrap[data-idx="${n - 1}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: prefersReduced ? "auto" : "smooth" });
  }, [building, presenting, deck?.slides.length, prefersReduced]);
  // Advance to the next card the moment this one is fully typed AND has arrived —
  // deliberately INDEPENDENT of the image (the scroll moves on, the image paints in
  // behind us). The scroll effect above then glides down to the new card.
  // Reduced motion opts OUT of the walk entirely: the reveal above completes each
  // card instantly there, so this timer degenerated into a full-viewport cut every
  // 220ms — about twenty of them in four seconds on a 20-card deck, which is worse
  // than the animation it was meant to spare. The rail keeps filling and the
  // topbar's "Slide N of M" keeps counting, so progress is still legible; the
  // canvas simply stays where the reader put it until the text phase ends.
  useEffect(() => {
    if (!building || prefersReduced) return;
    const slides = deck?.slides || [];
    const total = slides[cur] ? slideWordCount(slides[cur]) : 0;
    if (buildK < total || cur + 1 >= slides.length) return;
    const t = setTimeout(() => setCur((c) => c + 1), 220);
    return () => clearTimeout(t);
  }, [building, buildK, cur, deck, prefersReduced]);
  // Once the text is fully generated (images/saving phase), make sure we have
  // walked to the last card so the remaining images paint in across the deck.
  useEffect(() => {
    if (building && genPhase !== "structure" && deck && deck.slides.length) setCur((c) => Math.max(c, deck.slides.length - 1));
  }, [building, genPhase, deck]);
  const pasteRef = useRef<HTMLDivElement>(null);
  const agentRef = useRef<HTMLElement>(null);
  // Undo/redo history. Each mutateDeck is already one user action (Editable
  // commits on blur, not per keystroke), so we snapshot per mutation. Capped.
  // A snapshot carries the SLIDE THE USER WAS ON as well as the deck: undoing an
  // edit made on a card that has since scrolled out of view produced no visible
  // change at all, so people pressed Ctrl+Z again and again and walked much
  // further back than they meant to. Restoring the index puts the change they are
  // undoing back on screen — what the delete toast already does.
  type Snapshot = { deck: Deck; cur: number };
  const undoStack = useRef<Snapshot[]>([]);
  const redoStack = useRef<Snapshot[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const lastPush = useRef(0); // timestamp of the last history snapshot (coalescing)
  // Undo/redo history is PER-DECK: clear it whenever the open deck's identity
  // changes (open another deck, generate a new one, or go Back). Without this,
  // editing deck A then opening deck B and pressing Ctrl+Z restores A's snapshot
  // onto B and autosaves it over B — cross-deck data loss.
  const lastDeckId = useRef<string | null>(null);
  useEffect(() => {
    const id = deck?.id ?? null;
    if (id === lastDeckId.current) return;
    lastDeckId.current = id;
    undoStack.current = [];
    redoStack.current = [];
    lastPush.current = 0;
    setCanUndo(false);
    setCanRedo(false);
  }, [deck?.id]);
  // Filmstrip drag-to-reorder + per-card context menu.
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  // The one floating ⋮ menu. `part` is null for a card-level menu (the card
  // rail's ⋮ and the filmstrip's right-click) and set for a per-part one, which
  // is also what keeps the hover handle parked and lit while its menu is up.
  const [cardMenu, setCardMenu] = useState<{ x: number; y: number; part: SlidePart | null } | null>(null);
  // Touch reorder (Pointer Events) session — see onThumbPointerDown far below.
  // These hooks MUST live in this top block, ABOVE the component's early returns
  // (the `if (!deck) return` editor gate), or the hook count would change between
  // the home and editor renders and React would throw (Rules of Hooks).
  type TouchSess = {
    from: number; startX: number; startY: number; pointerId: number;
    active: boolean; over: number | null; timer: ReturnType<typeof setTimeout> | null;
  };
  const touchReorder = useRef<TouchSess | null>(null);
  // Live teardown for an in-flight touch drag so an unmount mid-gesture removes
  // the window listeners + pending hold timer (mirrors the genAbort unmount cleanup).
  const touchDragCleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => { touchDragCleanup.current?.(); }, []);
  // Find & replace (Cmd/Ctrl+F).
  const [findOpen, setFindOpen] = useState(false);
  const [kbHelpOpen, setKbHelpOpen] = useState(false);
  // Mirrored into a ref because the present-mode key handler is bound once per
  // session (deps [presenting, deckRtl]) and would otherwise close over a stale
  // `false` for the whole talk.
  const kbHelpRef = useRef(false);
  useEffect(() => { kbHelpRef.current = kbHelpOpen; }, [kbHelpOpen]);
  // Distraction-free editing: hides the slide rail + panel dock and lets the
  // canvas take the full width. presentation.css already gates the whole
  // layout on `.pst-workspace[data-focus]` (grid collapses to one track) —
  // this is the toggle that was missing to ever set it.
  const [focusMode, setFocusMode] = useState(false);
  const [findText, setFindText] = useState("");
  const [replaceText, setReplaceText] = useState("");
  const [findCase, setFindCase] = useState(false);
  // Memoized full-deck match count (used by the find bar). MUST live in the
  // top hook block — above the component's early returns — or the hook count
  // changes between the home and editor renders (Rules of Hooks). Null-safe so
  // it's valid before a deck is open.
  const findCount = useMemo(() => (findOpen && findText && deck ? countInDeck(deck, findText, findCase) : 0), [deck, findOpen, findText, findCase]);
  const [showChartData, setShowChartData] = useState(false);
  const [showImage, setShowImage] = useState(false);
  // Speaker notes panel. `notes` was already written by the model, rendered in
  // present mode, find-replaced and exported — it simply had no WRITER, so fixing
  // one word of a note meant re-running an LLM over the whole card.
  const [showNotes, setShowNotes] = useState(false);
  const [imgBusy, setImgBusy] = useState(false);
  // The dock (below, .pst-actionbar-dock) mounts as the FIRST child of the
  // .pst-canvas scroll container and pushes everything after it down by its
  // own height. Desktop browsers' own scroll anchoring absorbs that (it exists
  // precisely for "content inserted above the viewport"), but at the ≤1040px
  // breakpoint .pst-actionbar-dock goes `position: static` and .pst-canvas
  // becomes one un-clipped column, so the panel mounts at the very top of the
  // canvas — possibly thousands of px above whatever card was on screen — with
  // nothing to carry the user's eye there. Fires on the open TRANSITION only
  // (not on every render while it stays open), so typing inside an open panel
  // never yanks the scroll position around.
  const dockWasOpenRef = useRef(false);
  useEffect(() => {
    const isOpen = showAI || showNotes || showChartData || showImage;
    if (isOpen && !dockWasOpenRef.current) {
      requestAnimationFrame(() => {
        document.querySelector(".pst-actionbar-dock")?.scrollIntoView({ block: "nearest", behavior: prefersReduced ? "instant" : "smooth" });
      });
    }
    dockWasOpenRef.current = isOpen;
  }, [showAI, showNotes, showChartData, showImage, prefersReduced]);
  // How far present mode / the exports would have to shrink the ACTIVE card for
  // it to fit a 16:9 frame (1 = it fits). The editing stage is deliberately left
  // out of the aspect lock so an over-tall card grows instead of clipping and
  // stays editable — the cost is that the editor is the ONLY surface that never
  // shows the user their card overflows, and they find out from the projector.
  // SlideView measures it (report-only, no layout effect) and the chip on the
  // stage says it out loud. One number, because only the edited card reports.
  const [stageFit, setStageFit] = useState(1);
  // A card image dropped straight onto the canvas. The image panel's Upload
  // button is the discoverable path; dragging a file onto the card is the one
  // people try first, and the stage already has the dashed-outline affordance.
  const [imgDropping, setImgDropping] = useState(false);

  // ── a11y focus management for the modal-ish surfaces (paste/agent dialogs,
  // the card context menu, the find bar). Each moves focus IN on open and
  // RETURNS it to the trigger on close; Escape is handled in kbRef below. ──
  // Smart-paste dialog: trap Tab inside, focus the textarea, restore on close.
  useEffect(() => {
    if (!pasteOpen) return;
    const trigger = (document.activeElement as HTMLElement) || null;
    const FOCUSABLE = 'button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])';
    const trap = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || !pasteRef.current) return;
      const items = Array.from(pasteRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => !el.hasAttribute("disabled"));
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      const a = document.activeElement as HTMLElement | null;
      if (!a || !pasteRef.current.contains(a)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && a === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
    };
    const raf = requestAnimationFrame(() => pasteRef.current?.querySelector<HTMLTextAreaElement>("textarea")?.focus());
    document.addEventListener("keydown", trap, true);
    return () => { cancelAnimationFrame(raf); document.removeEventListener("keydown", trap, true); trigger?.focus?.(); };
  }, [pasteOpen]);
  // Agent drawer: focus its input on open, restore on close.
  useEffect(() => {
    if (!agentOpen) return;
    const trigger = (document.activeElement as HTMLElement) || null;
    const raf = requestAnimationFrame(() => agentRef.current?.querySelector<HTMLInputElement>("input,textarea")?.focus());
    return () => { cancelAnimationFrame(raf); trigger?.focus?.(); };
  }, [agentOpen]);
  // Every ⋮ menu restores focus to whatever opened it. FloatMenu focuses its own
  // first item; only the return trip needs the trigger, which is why this stayed
  // here rather than moving into the component.
  useEffect(() => {
    if (!cardMenu) return;
    const trigger = (document.activeElement as HTMLElement) || null;
    return () => { trigger?.focus?.(); };
  }, [cardMenu]);
  // Find bar: restore focus to where the user was when it closes.
  const findReturn = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (findOpen) { findReturn.current = (document.activeElement as HTMLElement) || null; }
    else if (findReturn.current) { findReturn.current.focus?.(); findReturn.current = null; }
  }, [findOpen]);

  const refreshList = useCallback(() => {
    setListError(false);
    // listAll, not list: the server pages at 200 against a 500-deck ceiling, so
    // list() alone hid a user's oldest decks from the rail entirely — including
    // from its search box, which filters this array client-side.
    presentations.listAll()
      .then((rows) => setList(rows))
      .catch(() => setListError(true))
      .finally(() => setListLoading(false));
  }, []);
  // Skip the (private) decks fetch for anonymous visitors — they get the full
  // create composer, but /api/presentations would just 401.
  useEffect(() => { if (!user) { setListLoading(false); return; } refreshList(); }, [user, refreshList]);

  // Deep-link: /features/presentation?deck=<id> opens that deck directly — used
  // by the Library's Presentations tab (each deck card links here). Runs once.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const id = new URLSearchParams(window.location.search).get("deck");
    if (id) openDeck(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sidebar navigation is same-route (only the query changes), so the studio
  // component does NOT remount — without this, clicking "Your decks" / "New
  // presentation" while a deck is open in the editor did nothing (view stayed
  // "editor", masking the URL). React to the URL to actually switch surfaces.
  useEffect(() => {
    if (showDecks && (view === "editor" || presenting)) {
      // flushSave() is a no-op once doSave has exhausted its retries — the
      // terminal "error" state leaves saveTimer/savingRef/pendingSaveRef all
      // back at idle (see doSave's last catch branch) — so this used to null
      // the deck out from under a save the app already knew had failed, with
      // no warning next to the red "Unsaved — retry" chip that says so. If the
      // user cancels, stay put; the URL already reads ?view=decks, which
      // costs nothing since this deck is still open right under it.
      if (saveStateRef.current === "error" && !window.confirm(ar
        ? "تعذّر حفظ آخر التعديلات. المغادرة الآن ستفقدها. هل تريد المتابعة؟"
        : "Your last changes couldn't be saved. Leaving now will lose them. Continue anyway?")) return;
      flushSave(); setPresenting(false); setDeck(null); setView("home"); refreshList();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showDecks]);
  useEffect(() => {
    const onNew = () => {
      // Same terminal-save-error hazard as the showDecks effect above.
      if (saveStateRef.current === "error" && !window.confirm(ar
        ? "تعذّر حفظ آخر التعديلات. المغادرة الآن ستفقدها. هل تريد المتابعة؟"
        : "Your last changes couldn't be saved. Leaving now will lose them. Continue anyway?")) return;
      flushSave(); setPresenting(false); setDeck(null); setView("home");
      setStage("form"); setOutline([]); setPrompt("");
    };
    // "Your decks" also dispatches an event (the URL may already be ?view=decks
    // when a deck is open, so a same-URL click can't be observed otherwise).
    const onDecks = () => {
      if (saveStateRef.current === "error" && !window.confirm(ar
        ? "تعذّر حفظ آخر التعديلات. المغادرة الآن ستفقدها. هل تريد المتابعة؟"
        : "Your last changes couldn't be saved. Leaving now will lose them. Continue anyway?")) return;
      flushSave(); setPresenting(false); setDeck(null); setView("home"); refreshList();
    };
    window.addEventListener("pst:new", onNew);
    window.addEventListener("pst:decks", onDecks);
    return () => { window.removeEventListener("pst:new", onNew); window.removeEventListener("pst:decks", onDecks); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounced autosave of title/theme/slides. flushSave fires the pending
  // write immediately (Back button / unmount) so edits in the debounce window
  // are never dropped.
  // `target` is the deck to write. It is passed only by the queued re-dispatch in
  // the finally block, which must be able to finish a save for a deck the user has
  // already navigated away from; every other caller means "whatever is open now".
  const doSave = useCallback(async (target?: Deck) => {
    // Serialize: never let two PUTs run with the same base version, or the
    // second self-conflicts (409) against the first's write. If an edit lands
    // while a save is in flight, queue THAT deck and re-save once the current one ends.
    const d = target ?? deckRef.current;
    if (savingRef.current) { if (d) pendingSaveRef.current = [...pendingSaveRef.current.filter((p) => p.id !== d.id), d]; return; }
    if (!d) return;
    // Never autosave a deck with no id (the streaming fallback used to fabricate
    // one): the PUT would hit /api/presentations/ and 404-retry forever while the
    // user "edits" a phantom deck. Bail so the recovery path can take over.
    if (!d.id) { setSaveState("idle"); return; }
    savingRef.current = true;
    try {
      const res = await presentations.update(d.id, { title: d.title, theme: d.theme, slides: d.slides, version: d.version });
      // handleUpdate echoes the CANONICAL slides it stored: sanitizeSlidesSaved
      // runs on every PUT and can drop a contentless card or a <2-point chart and
      // trim a list past its cap — and still answers 200. Until the client adopts
      // that copy it holds a SUPERSET of the database for the rest of the session
      // and the truncation only surfaces on the next reload.
      // Narrowed locally rather than off the api.ts return type, which does not
      // declare `slides` yet (purely additive on the wire — see the contract note).
      const echoed = (res as { slides?: DeckSlide[] }).slides;
      // Two guards. Nothing may have changed locally while the PUT was in flight —
      // the person typing here wins, same rule the 409 handler below applies.
      // And the echo is adopted only when it is structurally SHORTER than what we
      // sent (see slidesShrank): swapping in a byte-different but equivalent array
      // on every autosave would re-render every memoized thumbnail for nothing.
      const corrected = Array.isArray(echoed) && echoed.length > 0 && deckRef.current === d
        && slidesShrank(d.slides, echoed) ? echoed : null;
      // The title gets the same echo, for the same reason (handleUpdate's own
      // comment: capped at maxTitleChars, and CLEARING it silently reinstates the
      // stored one — both reachable from a plain <input> with no maxLength/empty
      // guard of its own, now that maxLength=160 above only forecloses the length
      // half). Adopted only when the title box isn't focused: it is a controlled
      // input with no blur-commit step, so swapping deck.title out from under a
      // live keystroke would fight the caret the way the slides echo never has to.
      const echoedTitle = (res as { title?: string }).title;
      const correctedTitle = typeof echoedTitle === "string" && echoedTitle !== d.title
        && deckRef.current === d && document.activeElement !== titleInputRef.current ? echoedTitle : null;
      // Adopt the server's bumped version so the next save isn't a self-conflict.
      // Clone (copy-on-write) instead of mutating in place so undo snapshots and
      // any in-flight capture of the old object never see .version change underneath.
      // Guarded on the deck's IDENTITY, not just on truthiness: a PUT for deck A
      // can resolve after the user has opened deck B (openDeck sets deckRef
      // synchronously when its GET lands), and stamping A's version counter onto B
      // guarantees a spurious 409 on B's very next edit — a conflict whose two
      // outcomes are "overwrite" and "discard the edit", neither of them benign.
      // By id rather than by object because the queued re-dispatch below saves a
      // captured snapshot while deckRef already points at a newer clone of the
      // same deck; that clone still needs the new version.
      const nv = typeof res.version === "number" ? res.version : d.version;
      if (deckRef.current && deckRef.current.id === d.id) {
        deckRef.current = { ...deckRef.current, version: nv, ...(corrected ? { slides: corrected } : null), ...(correctedTitle !== null ? { title: correctedTitle } : null) };
        setDeck((cur) => (cur ? { ...cur, version: nv, ...(corrected ? { slides: corrected } : null), ...(correctedTitle !== null ? { title: correctedTitle } : null) } : cur));
      }
      // A save queued DURING this PUT was captured at the old version, so pushing
      // it as-is would self-conflict against the write that just succeeded.
      pendingSaveRef.current = pendingSaveRef.current.map((p) => (p.id === d.id ? { ...p, version: nv } : p));
      if (corrected) {
        // Adopting the echo makes the correction visible, so it also has to be
        // EXPLAINED: without a word, a card or a row the user just typed simply
        // disappears out from under them a second after they stopped typing.
        if (corrected.length !== d.slides.length) {
          // The selection can be sitting on (or past) a card that no longer exists.
          setCur((c) => Math.max(0, Math.min(c, corrected.length - 1)));
          toast.error(ar ? "حُذفت بطاقات فارغة أو غير مكتملة عند الحفظ." : "Empty or incomplete cards were dropped on save.");
        } else {
          toast.error(ar ? "قُصّت قائمة تجاوزت الحدّ المسموح عند الحفظ." : "A list past its maximum length was trimmed on save.");
        }
      }
      if (correctedTitle !== null) {
        // Reachable two ways now that maxLength=160 above forecloses the length
        // case: an all-whitespace title is trimmed (capStr) same as a real one,
        // and clearing it outright reinstates the previously stored title. Kept
        // to one neutral message rather than asserting which of the two happened
        // — nothing observable here tells them apart.
        toast.error(ar ? "تعذّر حفظ العنوان كما كُتب؛ عُدِّل عند الحفظ." : "The deck title couldn't be saved as typed; it was adjusted on save.");
      }
      saveRetries.current = 0;
      setSaveState("saved");
    } catch (e: unknown) {
      if (asApiError(e).status === 409) {
        // Another session wrote first (a second tab, or a server-side job).
        try {
          const fresh = await presentations.get(d.id);
          const local = deckRef.current;
          // The user may have left this deck (or opened another one) while the PUT
          // was in flight. Neither outcome below applies then: re-pushing would
          // clobber the session that won the conflict on a deck nobody is looking
          // at, and adopting `fresh` would yank a closed deck back into the editor.
          if (!local || local.id !== d.id) {
            pendingSaveRef.current = pendingSaveRef.current.filter((p) => p.id !== d.id);
            setSaveState("idle");
            return;
          }
          // A 409 means our write did NOT land, so everything this PUT was carrying
          // is unsaved by definition — `d` is content the user typed that the
          // database has never seen. Keep the local deck, adopt only the server's
          // version, and let the pending re-save push it forward: the person
          // actively editing here wins.
          //
          // This used to reload `fresh` over the local deck whenever no NEW edit
          // had landed DURING the PUT (`deckRef.current !== d`). That test asks the
          // wrong question — it compares against what we SENT, not against what the
          // server STORED — so an edit made 1.2s before the save was discarded
          // while the identical edit made 1.2s after it was kept, and the discard
          // was silent and un-undoable. There is no content comparison that could
          // restore the reload branch honestly: `fresh` is Go-encoded and a byte
          // comparison against the client's objects reports "different" on every
          // deck (see slidesShrank's note), so the branch is gone rather than
          // guarded — a 409 always means we are holding unsaved work.
          deckRef.current = { ...local, version: fresh.version };
          setDeck((cur) => (cur ? { ...cur, version: fresh.version } : cur));
          setSaveState("saving"); // a re-save of the kept content is still pending
          // Guarantee the kept content is re-pushed (and the "saving" indicator
          // resolves) even when the change came from a skipSave mutation that
          // scheduled no timer — the finally block will re-run doSave for it.
          pendingSaveRef.current = [...pendingSaveRef.current.filter((p) => p.id !== d.id), deckRef.current];
          toast.error(ar ? "حُدّث العرض في جلسة أخرى؛ سيُحفظ تعديلك الأحدث فوقه." : "Deck changed elsewhere — your latest edit will be saved over it.");
        } catch {
          setSaveState("error");
        }
      } else if (saveRetries.current < 3) {
        // Transient failure: honour the "will retry" promise with a bounded,
        // backed-off re-save through saveTimer so a fresh edit coalesces with it
        // and flushSave (Back/unmount) still fires it. Capped so a persistent
        // server error doesn't re-PUT the whole deck forever.
        saveRetries.current += 1;
        setSaveState("saving");
        if (saveTimer.current) clearTimeout(saveTimer.current);
        saveTimer.current = setTimeout(() => { saveTimer.current = null; void doSave(); }, 1500 * saveRetries.current);
        toast.error(ar ? "تعذّر الحفظ، سيُعاد تلقائيًا." : "Save failed, will retry.");
      } else {
        saveRetries.current = 0;
        setSaveState("error");
        toast.error(ar ? "تعذّر الحفظ. تأكّد من اتصالك ثم عدّل لإعادة المحاولة." : "Save failed. Check your connection, then edit to retry.");
      }
    } finally {
      savingRef.current = false;
      const [queued, ...rest] = pendingSaveRef.current;
      pendingSaveRef.current = rest;
      if (queued) {
        // Prefer whatever is open NOW when it is the same deck — it carries any
        // edit made after the queue was armed. Otherwise write the queued snapshot
        // itself: the user has navigated away and deckRef is null or points at
        // another deck, which is exactly how this re-dispatch used to lose the
        // edits made during the PUT the user was leaving.
        const live = deckRef.current;
        void doSave(live && live.id === queued.id ? live : queued);
      }
    }
  }, [ar]);
  const scheduleSave = useCallback(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    setSaveState("saving");
    // Null the ref when the timer fires so a later flushSave() (Back/unmount)
    // doesn't see a stale, already-elapsed id and issue a redundant full-deck PUT.
    saveTimer.current = setTimeout(() => { saveTimer.current = null; void doSave(); }, 1200);
  }, [doSave]);
  const flushSave = useCallback(() => {
    const armed = saveTimer.current !== null;
    if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null; }
    // Also fire when a PUT is already in flight, or when the debounce already
    // elapsed INTO one (the timer nulls itself, doSave sees savingRef and only
    // queues). flushSave used to act on the timer alone, so in exactly those cases
    // — the ones it exists for — it was a no-op, and the caller went straight on to
    // null the deck. doSave() here does not start a second PUT; it re-arms the
    // queue against the deck that is open RIGHT NOW, which is what the finally
    // block will write once the current PUT lands.
    if (armed || savingRef.current || pendingSaveRef.current.length) void doSave();
  }, [doSave]);
  // Flush any debounced edit and wait for the serialized PUT(s) to drain, so a
  // server-side AI op (regenerate / agent / smart-paste / image) reads the LATEST
  // deck from the DB instead of a stale base — otherwise unsaved edits are
  // stranded (the op adopts a new version via skipSave and never re-PUTs) and an
  // unsaved insert/reorder makes the op target the wrong card. savingRef is set
  // synchronously before doSave's first await and always cleared in its finally
  // (every path, incl. 409), so this poll terminates; the ~5s cap is a safety net.
  const awaitSavesDrained = useCallback(async () => {
    // Commit a focused-but-uncommitted field first — deck edits only commit on
    // blur, so without this an AI op (agent / restyle / regen / smart-paste)
    // would rewrite the deck from the user's PRE-edit text and silently lose
    // whatever they were typing when they triggered it.
    const el = document.activeElement as HTMLElement | null;
    if (el && el.isContentEditable) el.blur();
    flushSave();
    const deadline = Date.now() + 5000;
    while (savingRef.current && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 60));
    }
  }, [flushSave]);
  useEffect(() => () => { flushSave(); genAbortRef.current?.abort(); }, [flushSave]);
  // Last line of defense against losing a debounced edit on tab-close / refresh /
  // hard navigation (React unmount cleanup can't reliably complete an async PUT
  // during page teardown): flush synchronously and warn if a save is pending.
  // Mirror `generating` into a ref so the beforeunload guard can see it without
  // re-binding the listener every render — a refresh mid-build would otherwise
  // silently discard the entire (id-less, not-yet-saved) deck being streamed.
  const generatingRef = useRef(false);
  useEffect(() => { generatingRef.current = generating; }, [generating]);
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      // Commit a focused-but-uncommitted field FIRST, same as awaitSavesDrained
      // does before an AI op. Deck fields are contenteditable and commit only on
      // blur or Enter, so while the caret is still in one nothing has been
      // committed, nothing has been debounced, and every test below reads false —
      // the guard would neither flush nor ask the browser to confirm, and the
      // paragraph under the user's fingers is the one thing it cannot see. blur()
      // dispatches synchronously, so the commit's scheduleSave() has armed
      // saveTimer by the time the condition is evaluated.
      const active = document.activeElement as HTMLElement | null;
      if (active && active.isContentEditable) active.blur();
      // saveStateRef.current === "error" covers doSave's terminal-failure
      // branch, where saveTimer/savingRef/pendingSaveRef have all gone back
      // to idle (the retries are exhausted, nothing is queued) even though
      // the last edit never reached the server — the exact gap the red
      // "Unsaved — retry" chip exists to flag, which this guard used to miss.
      if (generatingRef.current || saveTimer.current || savingRef.current || pendingSaveRef.current.length || saveStateRef.current === "error") {
        flushSave();
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [flushSave]);

  // force=true ALWAYS snapshots (no time-coalescing) and closes the coalescing
  // window — used for deliberate structural ops (insert/delete/duplicate/move/
  // layout/variant) and the whole-deck agent so each is individually undoable
  // and never merged into a preceding typing burst.
  // skipSave: the change is ALREADY persisted server-side (a regenerate / agent /
  // image / smart-paste handler that wrote the deck itself), so we only snapshot
  // for undo and sync the UI — re-PUTing the whole deck would bump the version a
  // second time and needlessly widen the conflict window.
  // The aiRewriting lock (see its note above) was wired into the TEXT surfaces
  // only — onEdit, the title input, the notes/imagePrompt/alt fields — so every
  // STRUCTURAL route stayed open behind a status line that says editing is
  // paused: Ctrl+D, Delete, Ctrl+Z/Y, the ⋮ menu's Duplicate / Move / Delete /
  // Clear, filmstrip reorder, the card rail's layout and restyle pickers. Each
  // ends in scheduleSave(), and a PUT landing mid-run is exactly the version bump
  // that makes the agent's own write match 0 rows and throws the whole run away.
  // Gate the two functions all of them funnel through rather than each call site,
  // and say it out loud — a structural edit that silently does nothing reads as a
  // broken editor. skipSave writes are the AI ops applying their OWN results
  // (runAgent, regenSlide, runFromText, regenImage); they must pass. Named, not
  // cited by line: this list was written with line numbers and every one of them
  // had rotted by the next edit pass.
  // Reads the REF, not the render value: the undo actions on the layout and
  // delete toasts live for six seconds and are clicked long after the render that
  // created them, so a closure over `aiRewriting` sees whatever was true when the
  // toast was raised — false, for a run the user started in between.
  function aiEditBlocked() {
    if (!aiRewritingRef.current) return false;
    toast.error(ar ? "التحرير متوقّف حتى ينتهي الذكاء الاصطناعي من العرض." : "Editing is paused until the AI finishes with your deck.");
    return true;
  }
  // Returns whether the deck actually changed. Refusal has to be ATOMIC: every
  // structural caller runs post-mutation side effects (setCur, an undo toast, a
  // "didn't fit" warning) that are only correct if the mutation landed. Refusing
  // the write while insertSlide still advanced the selection walked `cur` past the
  // last card, `slide` went undefined and `if (!deck || !slide) return null` blanked
  // the whole studio — the failure the lock was added to prevent, re-entered from
  // the caller's side. The false return covers the no-deck and no-op exits too, and
  // no caller wants its side effects on those either.
  function mutateDeck(fn: (d: Deck) => Deck, force = false, skipSave = false): boolean {
    if (!skipSave && aiEditBlocked()) return false;
    const prev = deckRef.current;
    if (!prev) return false;
    const next = fn(prev);
    if (next === prev) return false;
    // Coalesce rapid successive edits (e.g. typing in the title/notes fields)
    // into ONE undo step: only snapshot when enough idle time passed since the
    // last edit, so a burst collapses to a single Ctrl+Z, not one-per-char.
    const now = Date.now();
    if (force || now - lastPush.current > 600) undoStack.current = [...undoStack.current.slice(-49), { deck: prev, cur }];
    lastPush.current = force ? 0 : now;
    redoStack.current = []; // any new edit invalidates the redo branch
    deckRef.current = next; // sync immediately so chained mutations build on it
    setDeck(next);
    setCanUndo(undoStack.current.length > 0); setCanRedo(false);
    if (!skipSave) scheduleSave();
    return true;
  }
  // Restore a snapshot from one stack onto the other (undo ⇄ redo).
  function timeTravel(from: React.MutableRefObject<Snapshot[]>, to: React.MutableRefObject<Snapshot[]>) {
    // Undo/redo bypasses mutateDeck but ends in the same scheduleSave(), so it
    // needs the same lock — Ctrl+Z is the fastest way to bump the version.
    if (aiEditBlocked()) return;
    const snap = from.current.pop();
    if (snap === undefined) return;
    const here = deckRef.current;
    if (here) to.current = [...to.current.slice(-49), { deck: here, cur }];
    // The version is server-sync metadata, not undoable content: a snapshot
    // carries the version from when it was taken, but the server has moved on
    // since. Restore the snapshot's CONTENT under the LATEST known version, or
    // the autosave that follows would self-conflict (409) and wipe the undo.
    const restored: Deck = { ...snap.deck, version: here?.version ?? snap.deck.version };
    deckRef.current = restored;
    lastPush.current = 0; // next edit always starts a fresh undo step
    setDeck(restored);
    // Land on the card the snapshot was taken from (clamped — an undone insert
    // makes the deck shorter), so the restored change is what the user sees.
    setCur(Math.max(0, Math.min(snap.cur, (restored.slides.length || 1) - 1)));
    setCanUndo(undoStack.current.length > 0); setCanRedo(redoStack.current.length > 0);
    scheduleSave();
  }
  const undo = () => timeTravel(undoStack, redoStack);
  const redo = () => timeTravel(redoStack, undoStack);

  // Snapshot the outline as generated so we can tell apart "untouched" from
  // "the user edited it" — and confirm before Regenerate/Back discards real edits.
  const genOutlineRef = useRef<string>("");
  useEffect(() => {
    // Snapshot only when generation finishes (not on every edit — outline is
    // intentionally absent from deps).
    if (stage === "outline" && !outlineBusy) genOutlineRef.current = JSON.stringify(outline);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outlineBusy, stage]);
  const outlineDirty = () => genOutlineRef.current !== "" && JSON.stringify(outline) !== genOutlineRef.current;
  const confirmDiscardOutline = () =>
    !outlineDirty() || window.confirm(ar ? "سيتم تجاهل تعديلاتك على المخطط. هل تريد المتابعة؟" : "This will discard your outline edits. Continue?");

  // Step 1: fast text-only outline the user reviews + edits. STREAMS the sections
  // one-by-one (Gamma's "Writing the outline…" filling in live) instead of
  // blocking ~40-60s for the whole thing — which also dodged the request timeout.
  async function makeOutline() {
    const p = prompt.trim();
    if (!p || outlineBusy) return;
    const okSec = (s: DeckSection) => (s.heading || "").trim() || (s.points || []).length;
    setOutlineBusy(true);
    setOutline([]);
    setOutlineTitle(p.slice(0, 60));
    setStage("outline"); // show the outline stage immediately; sections stream in
    try {
      const res = await fetch("/api/backend/api/presentations/outline-stream", {
        method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include",
        body: JSON.stringify({ prompt: p, slides: slideCount, locale: isRtlDeckLang(deckLocale) ? "ar" : "en", language: deckLangName(deckLocale), context: brief?.text || undefined }),
      });
      if (!res.ok) {
        let m = ""; try { const b = await res.json(); m = b?.error || ""; } catch { /* */ }
        throw Object.assign(new Error(m || "stream-unavailable"), { error: m });
      }
      if (!res.body) throw new Error("stream-unavailable");
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let sse = "", done = false, streamed = 0;
      let streamErr: SseFrame | null = null;
      for (;;) {
        const { value, done: rdone } = await reader.read();
        if (rdone) break;
        sse += dec.decode(value, { stream: true }).replace(/\r\n/g, "\n");
        let nl: number;
        while ((nl = sse.indexOf("\n\n")) >= 0) {
          const block = sse.slice(0, nl); sse = sse.slice(nl + 2);
          let ev = "", data = "";
          for (const line of block.split("\n")) {
            if (line.startsWith("event:")) ev = line.slice(6).trim();
            else if (line.startsWith("data:")) data += line.slice(5).trim();
          }
          if (!ev || !data) continue;
          const payload = parseSseFrame(data);
          if (!payload) continue;
          if (ev === "section") { streamed++; setOutline((o) => [...o, payload as unknown as DeckSection]); }
          else if (ev === "error") { streamErr = payload; }
          else if (ev === "done") {
            const rawSecs = Array.isArray(payload.sections) ? (payload.sections as DeckSection[]) : [];
            const secs = rawSecs.filter(okSec);
            if (secs.length) setOutline(secs); // replace with the authoritative sanitized list
            setOutlineTitle(typeof payload.title === "string" ? payload.title : p.slice(0, 60));
            done = true;
          }
        }
      }
      if (streamErr) {
        const errText = typeof streamErr.error === "string" ? streamErr.error : "";
        throw Object.assign(new Error(errText || "failed"), { error: errText });
      }
      // Connection cut before the authoritative `done`: keep whatever streamed
      // (already sanitized + in state); only treat as failure if nothing arrived.
      if (!done && streamed === 0) throw new Error("stream-unavailable");
    } catch (e: unknown) {
      // Stream failed — fall back to the (now timeout-fixed) non-streaming outline
      // so a flaky connection still yields a usable outline.
      try {
        const r = await presentations.outline({ prompt: p, slides: slideCount, locale: isRtlDeckLang(deckLocale) ? "ar" : "en", language: deckLangName(deckLocale), context: brief?.text || undefined });
        const secs = (r.sections || []).filter(okSec);
        if (secs.length === 0) throw new Error("empty outline");
        setOutline(secs); setOutlineTitle(r.title || p.slice(0, 60)); setStage("outline");
      } catch (e2: unknown) {
        setStage("form");
        toast.error(asApiError(e).error || asApiError(e2).error || (ar ? "تعذّر إنشاء المخطط، حاول مرة أخرى." : "Couldn't create the outline. Please try again."));
      }
    } finally {
      setOutlineBusy(false);
    }
  }

  // Step 2: build the full deck from the approved outline (async + images).
  async function generate() {
    const p = prompt.trim();
    if (!p || generating) return;
    setGenerating(true);
    setGenPhase("structure");
    setBuildK(0);
    setBuildTotal(outline.length || slideCount); // denominator for the determinate topbar counter
    // Seed an empty id-less deck the cards stream into. We DON'T switch to the editor
    // yet (it assumes a non-empty deck) — the FIRST streamed card flips the view, so
    // the editor never renders empty. `building` (no id) gates every edit affordance.
    const baseDeck: Deck = { id: "", title: outlineTitle || p.slice(0, 60) || (ar ? "عرض جديد" : "New deck"), theme, locale: isRtlDeckLang(deckLocale) ? "ar" : "en", prompt: p, slides: [], createdAt: "", updatedAt: "" };
    deckRef.current = baseDeck;
    setDeck(baseDeck); setCur(0); setSaveState("saved");
    const body = {
      prompt: p, slides: outline.length || slideCount, theme, locale: isRtlDeckLang(deckLocale) ? "ar" : "en", language: deckLangName(deckLocale),
      imageModel: imageModel || undefined,
      context: brief?.text || undefined,
      outline: outline.length ? outline : undefined,
      images: refImages.length ? refImages.map((r) => ({ mime: r.mime, data: r.data })) : undefined,
    };
    const finish = (d: Deck) => {
      deckRef.current = d; // sync the ref now so a fast undo can't read a stale deck
      setGenerating(false); // leave build mode FIRST so the swap to the real (id'd) deck never flashes a half-typed card
      setDeck(d); setCur(0); setView("editor"); setSaveState("saved");
      setPrompt(""); setBrief(null);
      refImages.forEach((r) => { try { URL.revokeObjectURL(r.previewUrl); } catch { /* noop */ } });
      setRefImages([]);
      setStage("form"); setOutline([]);
      refreshList();
    };
    const failMsg = ar ? "تعذّر إنشاء العرض، حاول مرة أخرى." : "Couldn't generate the deck. Please try again.";
    // Resilient async-job fallback (used if the live stream can't start).
    const runJob = async () => {
      const { jobId } = await presentations.generate(body);
      const started = Date.now();
      for (;;) {
        await new Promise((res) => setTimeout(res, 1500));
        if (genAbortRef.current?.signal.aborted) return; // user hit Back / unmounted — stop polling, don't re-open the editor
        // Cap the poll: if the backend goroutine dies and leaves the job row in a
        // non-terminal phase, don't spin the build overlay forever. The cap must
        // sit ABOVE the server's own ceiling — decks.go gives a detached job 14
        // minutes to generate, plus the save and this 1.5s poll gap. At the old 6
        // minutes every deck over ~24 slides was declared failed here while the
        // job ran on, finished, saved and charged: the user was told it failed,
        // retried, was charged twice, and ended up with the duplicate deck the
        // error said did not exist.
        if (Date.now() - started > 15 * 60 * 1000) throw new Error(ar ? "انتهت المهلة، حاول مرة أخرى." : "Timed out, please try again.");
        const st = await presentations.jobStatus(jobId);
        if (st.phase === "failed") throw Object.assign(new Error(st.error || "failed"), { error: st.error });
        if (st.phase === "done") { if (!st.deck) throw new Error("missing deck"); finish(st.deck); return; }
        if (st.phase === "structure" || st.phase === "images" || st.phase === "saving") setGenPhase(st.phase);
      }
    };
    try {
      // LIVE BUILD: stream the deck so cards appear one-by-one (Gamma-style).
      const ac = new AbortController();
      genAbortRef.current = ac;
      const res = await fetch("/api/backend/api/presentations/generate-stream", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: ac.signal,
        credentials: "include", // parity with lib/api.ts — never silently 401 → fall back
      });
      if (!res.ok) {
        // A 402 (quota) / 429 (deck cap) carries a readable JSON body — surface it
        // directly; do NOT fall back to runJob (which just re-hits the same gate).
        if (res.status === 402 || res.status === 429) {
          let msg = failMsg;
          try { const b = await res.json(); if (b?.error) msg = b.error; } catch { /* */ }
          toast.error(msg);
          return;
        }
        throw new Error("stream-unavailable");
      }
      if (!res.body) throw new Error("stream-unavailable");
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let sse = "", finished = false;
      const streamed: DeckSlide[] = [];
      // Parallel to `streamed`/deck.slides: the server-minted id at each position,
      // kept current by both the "slide" and "deck" frames below. The image phase
      // addresses cards the settled way (by id, via the "deck" resync frame) as
      // well as by index for older backends, and an id lookup has to run against
      // THIS array, not deck.slides — the state update from a "deck" frame and the
      // read here can't be sequenced through a ref without a render in between.
      let slideIds: (string | undefined)[] = [];
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        sse += dec.decode(value, { stream: true }).replace(/\r\n/g, "\n");
        let nl: number;
        while ((nl = sse.indexOf("\n\n")) >= 0) {
          const block = sse.slice(0, nl); sse = sse.slice(nl + 2);
          let ev = "", data = "";
          for (const line of block.split("\n")) {
            if (line.startsWith("event:")) ev = line.slice(6).trim();
            else if (line.startsWith("data:")) data += line.slice(5).trim();
          }
          if (!ev || !data) continue;
          const payload = parseSseFrame(data);
          if (!payload) continue;
          if (ev === "slide") {
            const sl = payload as unknown as StreamSlide; streamed.push(sl); slideIds.push(sl.id);
            // Append straight into the building deck so the card shows up in the rail
            // and canvas immediately; existing slide refs are reused so memoized
            // thumbnails/stages don't churn. The first card flips us into the editor.
            setDeck((d) => (d ? { ...d, slides: [...d.slides, sl] } : d));
            setView("editor");
          } else if (ev === "deck" && Array.isArray(payload.slides)) {
            // The one-time RESYNC frame, sent once the structure phase settles and
            // before the first "image" frame. enforceSlideCount/repairVariety/
            // repairDeckShape can have trimmed, added or reordered cards since the
            // "slide" frames above were appended, so the array built out of those
            // frames disagrees by index with the list the image phase actually
            // addresses — every image from the first such mutation onward landed on
            // the wrong card. Replace outright (it is the server's own settled
            // list, id for id the one image frames below use), not merge.
            const settled = payload.slides as StreamSlide[];
            streamed.length = 0; streamed.push(...settled);
            slideIds = settled.map((s) => s.id);
            setDeck((d) => (d ? { ...d, slides: settled } : d));
            // enforceSlideCount can SHORTEN the list, and by this point the reveal
            // walk has parked `cur` on the last streamed index — nothing on the
            // stream path ever lowers it (the walk and the images-phase catch-up
            // both only raise). An out-of-range `cur` makes deck.slides[cur]
            // undefined, and the editor's `if (!deck || !slide) return null` blanks
            // the entire page for the rest of the image phase. Clamp on adoption,
            // same as the save echo, the agent, deleteSlide and undo already do.
            setCur((c) => Math.max(0, Math.min(c, settled.length - 1)));
          } else if (ev === "image" && typeof payload.image === "string" && (typeof payload.id === "string" || typeof payload.index === "number")) {
            const url = payload.image;
            // Prefer the id (the settled address the "deck" frame established) over
            // the raw index, which can go stale for the rest of the image phase the
            // moment a structural fixup reorders a card. Falls back to index when no
            // id is present, or it doesn't resolve against what we've tracked.
            const byId = typeof payload.id === "string" ? slideIds.indexOf(payload.id) : -1;
            const ix = byId >= 0 ? byId : (typeof payload.index === "number" ? payload.index : -1);
            if (ix >= 0) setDeck((d) => (d ? { ...d, slides: d.slides.map((s, i) => (i === ix ? { ...s, image: url } : s)) } : d));
          } else if (ev === "phase" && (payload.phase === "structure" || payload.phase === "images" || payload.phase === "saving")) {
            setGenPhase(payload.phase);
          } else if (ev === "error") {
            const errText = typeof payload.error === "string" ? payload.error : "";
            throw Object.assign(new Error(errText || "failed"), { error: errText });
          } else if (ev === "done") {
            finished = true;
            const id = typeof payload.id === "string" ? payload.id : "";
            const full = await presentations.get(id).catch(() =>
              ({ id, title: payload.title, theme: payload.theme, locale: payload.locale, prompt: p, slides: payload.slides, createdAt: "", updatedAt: "" } as unknown as Deck));
            finish(full);
            // `partial`: the stream broke mid-deck and the backend SALVAGED the
            // cards the user had already watched appear into a real saved deck
            // rather than discarding them. It is a normal editable deck, so this
            // is a notice and not an error path — but it is text-only (the image
            // phase never ran) and shorter than they asked for, and without this
            // the only signal is a deck that mysteriously stops.
            if (payload.partial === true) {
              const n = full.slides.length;
              // toast.warning, not toast.error — the comment above already
              // called this "a notice and not an error path" while the code
              // painted it in the failure colour, so a deck that was salvaged
              // and is sitting right there, editable, announced itself as a
              // failure and sent people back to regenerate (and pay) for a deck
              // they already had.
              toast.warning(ar
                ? `انقطع الإنشاء قبل اكتماله؛ حُفظت ${n} بطاقة بدون صور. يمكنك متابعة التحرير.`
                : `Generation was cut short — ${n} cards were recovered, without imagery. You can keep editing.`);
            } else if (typeof payload.unpainted === "number" && payload.unpainted > 0) {
              // The per-deck image budget is now spread EVENLY across the deck
              // instead of front-loaded, so the user can no longer read the
              // cut-off off "where the pictures stop". This count is the
              // replacement signal, and it also covers running out of credits.
              // `unpainted` now ALSO counts a card whose image generation
              // outright failed (a provider outage), not just one the budget or a
              // credit check skipped — "(image limit reached)" named a cause that,
              // in that case, isn't the true one. Kept cause-neutral instead of
              // naming the wrong reason.
              const n = payload.unpainted;
              toast(ar
                ? `${n} بطاقة بقيت بلا صورة.`
                : `${n} ${n === 1 ? "card was" : "cards were"} left unillustrated.`);
            }
          }
        }
        if (finished) break;
      }
      if (!finished) {
        if (streamed.length) {
          // Stream cut before the persisted `done` frame. The deck is INSERTed only
          // right before `done`, so it most likely was NOT saved — and the cards live
          // only in the id-less build deck. Don't strand the user on that phantom (or
          // risk auto-opening an unrelated older deck): refresh the list (a saved one
          // shows up there) and drop back to the outline so they can rebuild.
          refreshList();
          if (deckRef.current && !deckRef.current.id) { setDeck(null); deckRef.current = null; }
          setView("home");
          toast.error(ar ? "انقطع الإنشاء قبل اكتماله، جرّب مرة أخرى (أو افتحه من عروضك إن كان قد حُفظ)." : "Generation was cut short — try again, or reopen it from your decks if it saved.");
          return;
        }
        throw new Error("stream-unavailable");
      }
    } catch (e: unknown) {
      const err = asApiError(e);
      // Deliberate cancel (unmount/navigation aborts the stream) is never a failure.
      if (err.name === "AbortError" || genAbortRef.current?.signal.aborted) { return; }
      if (err.message === "stream-unavailable") {
        try { await runJob(); return; } catch (e2: unknown) { toast.error(asApiError(e2).error || failMsg); }
      } else {
        toast.error(err.error || failMsg);
      }
      // A real failure must never strand the user on the half-streamed, unsaved build
      // deck (id:"") shown as a normal "Saved" editable deck — drop back to the outline
      // (prompt + outline are preserved) so they can rebuild.
      if (deckRef.current && !deckRef.current.id) { setDeck(null); deckRef.current = null; setView("home"); }
    } finally {
      setGenerating(false);
      setBuildK(0);
    }
  }

  async function exportPptxClick() {
    if (!deckRef.current || exporting) return;
    setExporting("pptx");
    try {
      const { downloadPptx } = await import("./deckExport");
      // downloadPptx resolves to how many slide images it could NOT embed. The
      // file still downloads (that is the right call — a deck missing two
      // pictures beats no deck), but a silent partial success meant the user
      // opened the .pptx in front of a room to find blank picture frames. Say it
      // here, where the export's only other user-visible message lives.
      const missing = await downloadPptx(deckRef.current);
      if (missing > 0) {
        toast.error(ar
          ? `تعذّر تضمين ${missing} صورة في ملف PPTX.`
          : `${missing} image${missing === 1 ? "" : "s"} couldn't be embedded in the PPTX.`);
      } else {
        // A clean export said NOTHING. Building the OOXML for a 40-card deck
        // takes long enough to switch tabs on, and the only signal it ever
        // finished is a file appearing in browser chrome this page cannot see —
        // so "did that button do anything?" was answerable only by opening the
        // downloads folder. Deliberately the `else`: the partial-export message
        // above already reports a finished download, and saying both would be
        // two toasts for one press.
        toast.success(ar ? "تم تصدير ملف PPTX" : "PPTX exported");
      }
    }
    catch { toast.error(ar ? "تعذّر تصدير PPTX." : "PPTX export failed."); }
    finally { setExporting(""); }
  }

  async function exportPdfClick() {
    if (!deckRef.current || exporting) return;
    setExporting("pdf");
    try {
      // Wait for the offscreen raster to actually SETTLE — not just mount. The old
      // preamble was one frame plus 80ms, which guarantees the container exists and
      // nothing else: not the web font (text reshapes on swap, and every heading is
      // fitted against its measured width), and not the images (html-to-image
      // captures whatever is decoded at that instant, so a slow asset exported as a
      // blank box). This is the same sequence the Library's copy of the export
      // already runs (deckPdf.tsx) — fonts, then every image settled, then two
      // frames for the auto-fit layout effect and its ResizeObserver. Raced against
      // 30s because rAF never fires in a backgrounded tab: better a "PDF export
      // failed" toast than a spinner that never resolves.
      await Promise.race([
        (async () => {
          await new Promise<void>((res) => requestAnimationFrame(() => res()));
          if (typeof document !== "undefined" && document.fonts) { try { await document.fonts.ready; } catch { /* ignore */ } }
          const imgs = Array.from(rasterRef.current?.querySelectorAll("img") || []);
          await Promise.all(imgs.map((img) => (img.complete
            ? Promise.resolve()
            : new Promise<void>((r) => { img.onload = () => r(); img.onerror = () => r(); }))));
          await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
        })(),
        new Promise<void>((_res, rej) => setTimeout(() => rej(new Error("raster-timeout")), 30000)),
      ]);
      const nodes = Array.from(rasterRef.current?.querySelectorAll<HTMLElement>(".pst-raster-page") || []);
      if (nodes.length === 0) throw new Error("no slides");
      // Every card below FIT_FLOOR renders CLIPPED here — .dk-slide's overflow:
      // hidden eats whatever the fitter couldn't absorb, the same rule present
      // mode applies. The in-editor "Content will be CUT OFF" chip warns about
      // exactly this, but only for the one card under the cursor; this raster
      // just ran the same fitter over every card in the deck; a name for the
      // damage. --dk-fit is only ever WRITTEN when it's < 1 (writeFit removes
      // the property otherwise), so a missing value means "fits at 1".
      const clipped = nodes
        .map((n, i) => ({ i, fit: parseFloat(n.querySelector<HTMLElement>(".dk-slide")?.style.getPropertyValue("--dk-fit") || "1") || 1 }))
        .filter((s) => s.fit < FIT_FLOOR);
      if (clipped.length > 0) {
        toast.error(ar
          ? `سيُقتطع محتوى ${clipped.length} بطاقة (${clipped.map((s) => s.i + 1).join("، ")}) في ملف PDF.`
          : `${clipped.length} card${clipped.length === 1 ? "" : "s"} (${clipped.map((s) => s.i + 1).join(", ")}) will be clipped in the PDF.`);
      }
      const { downloadPdf } = await import("./deckExport");
      setPdfProgress({ done: 0, total: nodes.length });
      const ac = new AbortController();
      pdfAbortRef.current = ac;
      // margin is left at its default (0 — full bleed): the old 8mm inset was
      // painted by the white PDF page, so every dark theme exported inside a
      // white frame. Pass one explicitly only if a framed export is ever wanted.
      await downloadPdf(deckRef.current, nodes, undefined, {
        onProgress: (done, total) => setPdfProgress({ done, total }),
        signal: ac.signal,
      });
      // The longest operation in the studio — every card is rasterised one by
      // one — and the only thing tracking it, the pdfProgress counter, is torn
      // down in the finally below. Failure and cancel have both had a voice for
      // a while; completion had none, so a deck left exporting while the user
      // read their mail came back to an editor that looked untouched.
      // Unconditional, unlike the PPTX one: the clipping notice above fires
      // BEFORE the export starts and warns about the file's contents — it never
      // claims the file was written, so this is not a second report of the same
      // thing.
      toast.success(ar ? "تم تصدير ملف PDF" : "PDF exported");
    } catch (e: unknown) {
      // A cancel the user asked for is not a failure — downloadPdf rejects with
      // the standard AbortError for it, so it must not raise the error toast.
      if (asApiError(e).name !== "AbortError") toast.error(ar ? "تعذّر تصدير PDF." : "PDF export failed.");
    } finally {
      pdfAbortRef.current = null;
      setExporting("");
      setPdfProgress(null);
    }
  }

  async function exportMarkdownClick() {
    if (!deckRef.current) return;
    // Instant, unlike the other two — but it sits in the same Export menu, and
    // an export that confirms nothing next to two that do reads as the one that
    // didn't work.
    try {
      const { downloadMarkdown } = await import("./deckExport");
      downloadMarkdown(deckRef.current);
      toast.success(ar ? "تم تصدير ملف Markdown" : "Markdown exported");
    }
    catch { toast.error(ar ? "تعذّر تصدير Markdown." : "Markdown export failed."); }
  }

  async function pickBrief(f: File | undefined) {
    if (!f || briefBusy) return;
    setBriefBusy(true);
    try {
      const r = await presentations.extract(f);
      setBrief({ name: r.name, text: r.text, chars: r.chars });
      toast.success(ar ? `تمت قراءة ${r.name}` : `${r.name} loaded`);
    } catch (e: unknown) {
      toast.error(asApiError(e).error || (ar ? "تعذّرت قراءة الملف. الصيغ المدعومة: PDF ونصوص." : "Couldn't read this file. PDF and text formats are supported."));
    } finally {
      setBriefBusy(false);
      if (briefInputRef.current) briefInputRef.current.value = "";
    }
  }

  async function pickImages(files: FileList | null) {
    const list = files ? Array.from(files).filter((f) => f.type.startsWith("image/")) : [];
    if (list.length === 0 || imagesBusy) return;
    const room = MAX_REF_IMAGES - refImages.length;
    if (room <= 0) {
      toast.error(ar ? `حتى ${MAX_REF_IMAGES} صور مرجعية.` : `Up to ${MAX_REF_IMAGES} reference images.`);
      return;
    }
    const picked = list.slice(0, room);
    if (list.length > picked.length) {
      toast.error(ar ? `حتى ${MAX_REF_IMAGES} صور مرجعية.` : `Up to ${MAX_REF_IMAGES} reference images.`);
    }
    setImagesBusy(true);
    try {
      // allSettled, not all: this batch is not atomic. One image the browser can't
      // decode used to reject the whole Promise.all, so three good photos were
      // thrown away with it behind a single generic toast — after the user had
      // waited through every read.
      const results = await Promise.allSettled(picked.map((f) => downscaleImage(f)));
      const added: typeof refImages = [];
      // downscaleImage falls back to the RAW bytes whenever it can't decode a file
      // (a HEIC off an iPhone is the common case), so "downscaled" is not a size
      // guarantee. The generate endpoint caps the whole body at 8MiB (decks.go) and
      // base64 costs ~4/3 of the bytes, so budget the ENCODED length here — four
      // undecodable 4MB photos otherwise sailed through the picker and failed the
      // generation itself, minutes later, with a generic message.
      const MAX_B64_PER_IMAGE = 3_500_000;   // ≈2.6MB of image
      const MAX_B64_TOTAL = 6_000_000;       // leaves room for the prompt, brief and outline
      let total = refImages.reduce((n, r) => n + r.data.length, 0);
      results.forEach((res, i) => {
        const name = picked[i].name;
        if (res.status === "rejected") {
          toast.error(ar ? `تعذّر تحميل ${name}` : `Couldn't load ${name}`);
          return;
        }
        const { mime, data, previewUrl } = res.value;
        if (data.length > MAX_B64_PER_IMAGE || total + data.length > MAX_B64_TOTAL) {
          try { URL.revokeObjectURL(previewUrl); } catch { /* noop */ }
          toast.error(ar ? `${name}: الصورة كبيرة جدًا` : `${name} is too large to attach`);
          return;
        }
        total += data.length;
        added.push({ id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name, mime, data, previewUrl });
      });
      if (added.length) setRefImages((cur) => [...cur, ...added]);
    } finally {
      setImagesBusy(false);
      if (imagesInputRef.current) imagesInputRef.current.value = "";
    }
  }

  function removeRefImage(id: string) {
    setRefImages((cur) => {
      const target = cur.find((r) => r.id === id);
      if (target?.previewUrl) { try { URL.revokeObjectURL(target.previewUrl); } catch { /* noop */ } }
      return cur.filter((r) => r.id !== id);
    });
  }

  async function openDeck(id: string) {
    setOpening(true);
    try {
      const d = await presentations.get(id);
      deckRef.current = d; // sync the ref now so a fast undo/edit can't read a stale deck
      setDeck(d);
      setCur(0);
      setView("editor");
      setSaveState("saved");
    } catch {
      toast.error(ar ? "تعذّر فتح العرض." : "Couldn't open the deck.");
    } finally {
      setOpening(false);
    }
  }

  function removeDeck(id: string) {
    // Optimistic remove + a 6s Undo window — the server delete only fires after
    // the toast elapses, so one stray click can't destroy a whole deck.
    const prev = list;
    setList((l) => l.filter((x) => x.id !== id));
    let undone = false;
    const t = setTimeout(async () => {
      if (undone) return;
      try { await presentations.remove(id); }
      catch { setList(prev); toast.error(ar ? "تعذّر الحذف." : "Couldn't delete."); }
    }, 6000);
    toast(ar ? "حُذف العرض" : "Deck deleted", {
      duration: 6000,
      action: {
        label: ar ? "تراجع" : "Undo",
        onClick: () => { undone = true; clearTimeout(t); setList(prev); },
      },
    });
  }

  async function regenSlide(instruction?: string) {
    const d = deckRef.current;
    if (!d || regenBusy) return;
    // Preset commands pass a string; the free-text box passes nothing. Guard
    // against an event object sneaking in from an onClick={regenSlide}.
    const instr = (typeof instruction === "string" ? instruction : regenText).trim();
    if (!instr) return;
    setRegenBusy(true);
    try {
      await awaitSavesDrained(); // land pending edits so the server loads the latest deck (correct content + index)
      const r = await presentations.regenerateSlide(d.id, cur, instr);
      mutateDeck((dd) => {
        const slides = [...dd.slides];
        slides[r.index] = r.slide;
        return { ...dd, slides, version: r.version ?? dd.version };
      }, true, true); // own undo step; already saved server-side
      setRegenText("");
      setSaveState("saved");
    } catch (e: unknown) {
      toast.error(asApiError(e).error || (ar ? "تعذّرت إعادة التوليد." : "Regeneration failed."));
    } finally {
      setRegenBusy(false);
    }
  }

  // Whole-deck agent: one instruction rewrites the entire deck.
  async function runAgent(instruction: string) {
    const d = deckRef.current;
    const instr = instruction.trim();
    if (!d || !instr || agentBusy) return;
    setAgentBusy(true);
    setAgentText("");
    // The status line says the deck is LOCKED, not just that work is happening:
    // the run can take minutes, editing is withheld for its duration (aiRewriting),
    // and a lock nobody explained reads as the editor having broken.
    setAgentLog((l) => [...l, { role: "user", text: instr }, { role: "status", text: ar ? "يعمل الوكيل على العرض كله — التحرير متوقّف حتى ينتهي…" : "Working across your deck — editing is paused until it finishes…" }]);
    try {
      await awaitSavesDrained(); // land pending edits so the agent rewrites the latest deck, not a stale base
      const updated = await presentations.agent(d.id, instr);
      mutateDeck(() => updated, true, true); // undoable + syncs deckRef; already saved server-side (was a raw setDeck — unrecoverable)
      setCur((c) => Math.max(0, Math.min(c, (updated.slides?.length || 1) - 1)));
      setSaveState("saved");
      setAgentLog((l) => [...l, { role: "status", text: ar ? `تم ✓ ${updated.slides?.length || 0} بطاقة.` : `Done ✓ ${updated.slides?.length || 0} cards.` }]);
      // The log line above is the whole report, and it lives inside a drawer
      // Escape closes (kbRef) — while the run itself carries on for minutes with
      // every edit affordance locked by aiRewriting. Close the drawer and both
      // the lock and its lifting were invisible: the deck rewrote itself with no
      // word about it, and the log entry was waiting behind a button nobody had
      // a reason to press again. Toast ONLY when the drawer is shut, so the two
      // channels never both report one run. Read off the ref, not `agentOpen`:
      // this closure was captured minutes ago.
      if (!agentOpenRef.current) {
        toast.success(ar
          ? `انتهى الوكيل — ${updated.slides?.length || 0} بطاقة. التحرير متاح مجددًا.`
          : `Agent finished — ${updated.slides?.length || 0} cards. Editing is available again.`);
      }
      refreshList();
    } catch (e: unknown) {
      const msg = asApiError(e).error || (ar ? "تعذّر تنفيذ الطلب، حاول صياغة أخرى." : "Couldn't apply that — try rephrasing.");
      setAgentLog((l) => [...l, { role: "status", text: msg }]);
      // Same rule, and it matters more on this branch: a failed run leaves the
      // deck exactly as it was, so with the drawer closed there was no
      // observable difference between "still running" and "gave up an hour ago".
      if (!agentOpenRef.current) {
        toast.error(ar
          ? "تعذّر تنفيذ طلب الوكيل. افتح لوحة الذكاء الاصطناعي للتفاصيل."
          : "The agent couldn't apply that. Open the AI panel for details.");
      }
    } finally {
      setAgentBusy(false);
    }
  }

  // Smart paste: turn pasted text into new cards appended to the deck.
  async function runFromText() {
    const d = deckRef.current;
    const text = pasteText.trim();
    if (!d || !text || pasteBusy) return;
    setPasteBusy(true);
    try {
      await awaitSavesDrained(); // land pending edits so new cards append onto the latest deck
      const r = await presentations.fromText(d.id, text);
      const before = deckRef.current?.slides.length || 0;
      mutateDeck((dd) => ({ ...dd, slides: r.slides, version: r.version ?? dd.version }), true, true); // own undo step; already saved server-side
      setCur(Math.min(before, Math.max(0, r.slides.length - 1))); // first new card
      setSaveState("saved");
      setPasteOpen(false);
      setPasteText("");
      // notAdded: the model can return more cards than the deck's maxSlides
      // ceiling has room for; the server lands what fits and reports the rest
      // rather than writing a deck the next autosave would silently shorten.
      // Narrowed locally, like the slides echo above — api.ts's fromText return
      // type doesn't declare it yet (purely additive on the wire).
      const notAdded = (r as { notAdded?: number }).notAdded;
      // ONE toast for one paste. This used to stack a success and an error on
      // top of each other, which in the worst case read "Added 0 cards" beside
      // "6 cards didn't fit" — two half-truths where the honest sentence is that
      // the deck is full. Sonner also renders them in whichever order the
      // animations settle, so the outcome was legible only if you read both.
      if (typeof notAdded === "number" && notAdded > 0) {
        toast.warning(ar
          ? `أُضيفت ${r.added} بطاقة؛ لم تُضَف ${notAdded} أخرى — بلغ العرض الحدّ الأقصى للبطاقات.`
          : `Added ${r.added} card${r.added === 1 ? "" : "s"}; ${notAdded} more didn't fit — this deck is at its card limit.`);
      } else {
        toast.success(ar
          ? `أُضيفت ${r.added} بطاقة`
          : `Added ${r.added} card${r.added === 1 ? "" : "s"}`);
      }
    } catch (e: unknown) {
      toast.error(asApiError(e).error || (ar ? "تعذّر بناء البطاقات." : "Couldn't build cards."));
    } finally {
      setPasteBusy(false);
    }
  }

  // Per-card speaker notes. Plain text, one string per card — the same field the
  // generator writes, present mode reads and the PPTX/Markdown exports carry.
  const setNotes = (v: string) =>
    mutateDeck((d) => { const s = [...d.slides]; s[cur] = { ...s[cur], notes: v }; return { ...d, slides: s }; });
  // Per-card image editing: edit the prompt, (re)generate, or remove the image.
  const setImagePrompt = (v: string) =>
    mutateDeck((d) => { const s = [...d.slides]; s[cur] = { ...s[cur], imagePrompt: v }; return { ...d, slides: s }; });
  // Alt text for the card's image — the accessible description SlideView reads.
  // A separate field from imagePrompt on purpose: the prompt is an English brief
  // for the image model, alt is a short sentence in the deck's own language. The
  // generator writes it and the sanitizer preserves it across AI edits, but until
  // there is a control here the user can neither fix a wrong one nor add one to
  // an image they uploaded themselves.
  const setAlt = (v: string) =>
    mutateDeck((d) => { const s = [...d.slides]; s[cur] = { ...s[cur], alt: v }; return { ...d, slides: s }; });
  // The only part deletion in this file that cannot be recreated for free: the
  // picture cost a credit to generate (or an upload to find), and "Remove image"
  // sits one row under "Regenerate image" in the same menu. Two things were
  // wrong. It passed no force flag, so within mutateDeck's 600ms coalescing
  // window the removal merged into whatever the user had just been typing and
  // Ctrl+Z took the sentence with the image. And it said nothing at all — the
  // picture vanished and the route back was an undo the user had no reason to
  // know covered it. force=true gives it its own step; the toast restores the
  // exact URL rather than calling undo(), the same contract deleteSlide and the
  // layout-switch toast already honour (by then the top of the stack may belong
  // to a later edit).
  const removeImage = () => {
    const at = cur;
    const url = deckRef.current?.slides[at]?.image;
    if (!url) return;
    if (!mutateDeck((d) => { const s = [...d.slides]; s[at] = { ...s[at], image: undefined }; return { ...d, slides: s }; }, true)) return;
    toast(ar ? "أُزيلت الصورة" : "Image removed", {
      duration: 6000,
      action: {
        label: ar ? "تراجع" : "Undo",
        onClick: () => { mutateDeck((d) => { const s = [...d.slides]; if (s[at]) s[at] = { ...s[at], image: url }; return { ...d, slides: s }; }, true); },
      },
    });
  };
  // Which column the image takes on a split card. `imageSide` is a shipped model
  // field the renderer has always read (SlideView's `side`) and nothing has ever
  // been able to write — so every composite card in every deck sat on the "right"
  // default forever. force=true: it's a deliberate layout change, not typing.
  const setImageSide = (v: "left" | "right") =>
    mutateDeck((d) => { const s = [...d.slides]; s[cur] = { ...s[cur], imageSide: v }; return { ...d, slides: s }; }, true);
  // Put the user's OWN image on a card. Until now the generator was the only
  // source, so a logo, a product shot or a screenshot could not go in a deck at
  // all — and every image cost a credit. Nothing new is needed server-side: the
  // deck sanitizer only lets same-origin stored media render (a slide image must
  // start with /api/backend/api/media/), which is exactly the URL shape
  // media.upload returns, so the asset round-trips through the normal autosave.
  // Shares imgBusy with regenImage so the panel has one busy state, not two.
  async function uploadCardImage(file: File) {
    if (imgBusy) return;
    if (!file.type.startsWith("image/")) { toast.error(ar ? "الصور فقط." : "Images only."); return; }
    setImgBusy(true);
    try {
      const { url } = await media.upload(file, "presentation");
      // force=true: swapping the card's image is a deliberate structural edit, so
      // it gets its own undo step instead of merging into a preceding typing burst.
      mutateDeck((d) => { const s = [...d.slides]; s[cur] = { ...s[cur], image: url }; return { ...d, slides: s }; }, true);
      toast.success(ar ? "أُضيفت الصورة" : "Image added");
    } catch (e: unknown) {
      toast.error(asApiError(e).error || (ar ? "تعذّر رفع الصورة." : "Couldn't upload the image."));
    } finally {
      setImgBusy(false);
      // Clear the input so re-picking the SAME file fires change again.
      if (cardImgInputRef.current) cardImgInputRef.current.value = "";
    }
  }
  async function regenImage() {
    const d = deckRef.current;
    if (!d || imgBusy) return;
    const imagePrompt = (d.slides[cur]?.imagePrompt || "").trim();
    if (!imagePrompt) { toast.error(ar ? "اكتب وصفًا للصورة أولًا." : "Describe the image first."); return; }
    setImgBusy(true);
    try {
      await awaitSavesDrained(); // land pending edits so the server loads the latest deck (correct content + index)
      const r = await presentations.regenerateImage(d.id, cur, imagePrompt);
      mutateDeck((dd) => { const s = [...dd.slides]; if (s[r.index]) s[r.index] = { ...s[r.index], image: r.image, imagePrompt: r.imagePrompt }; return { ...dd, slides: s, version: r.version ?? dd.version }; }, true, true); // own undo step; already saved server-side
      setSaveState("saved");
      toast.success(ar ? "تم توليد الصورة" : "Image generated");
    } catch (e: unknown) {
      toast.error(asApiError(e).error || (ar ? "تعذّر توليد الصورة." : "Image generation failed."));
    } finally {
      setImgBusy(false);
    }
  }

  // Present mode: keyboard + best-effort fullscreen. Arrows mirror on the
  // DECK's direction (the only thing on screen), not the UI locale.
  const deckRtl = deck?.locale === "ar";
  useEffect(() => {
    if (!presenting) return;
    document.documentElement.requestFullscreen?.().catch(() => {});
    // Hide the app chrome (top navbar + feature sidebar) so present mode is a
    // true full-bleed deck — works even when the browser blocks the Fullscreen
    // API (no trusted gesture / embedded), unlike relying on z-index alone.
    document.body.classList.add("pst-presenting");
    // Present mode is a MODAL, and until now it was the only one in this file that
    // skipped the focus discipline the paste dialog, the agent panel, the card menu
    // and the find bar all implement: park focus inside it, make the editor behind
    // it unreachable (inert, with aria-hidden as the fallback for engines that
    // haven't shipped inert), and hand focus back on exit. Without it a keyboard
    // user tabs straight into the deck behind a live presentation and edits it.
    const returnFocus = (document.activeElement as HTMLElement) || null;
    const pageEl = document.querySelector<HTMLElement>(".pst-page");
    pageEl?.setAttribute("inert", "");
    pageEl?.setAttribute("aria-hidden", "true");
    const focusRaf = requestAnimationFrame(() => presentRef.current?.focus());
    // Hold a screen wake lock while presenting. Nothing in the app asserted the
    // display before, so a long demo or a long Q&A on one slide let the machine
    // dim and lock — blanking the projector and putting a password prompt on the
    // boardroom screen. Typed structurally rather than through lib.dom so it
    // compiles regardless of the DOM typings in use, and every failure is
    // swallowed: it is a nicety, never a precondition for presenting. The browser
    // drops the lock whenever the tab is hidden, so re-acquire when it comes back.
    type ScreenWakeLock = { release: () => Promise<void> };
    const wakeApi = (navigator as unknown as { wakeLock?: { request: (type: "screen") => Promise<ScreenWakeLock> } }).wakeLock;
    let wake: ScreenWakeLock | null = null;
    let wakeReleased = false;
    const acquireWake = () => {
      if (!wakeApi || wake || document.visibilityState !== "visible") return;
      wakeApi.request("screen")
        .then((s) => { if (wakeReleased) { void s.release().catch(() => {}); return; } wake = s; })
        .catch(() => { /* denied, unsupported, or not a secure context */ });
    };
    const onVisible = () => { if (document.visibilityState === "visible") { wake = null; acquireWake(); } };
    acquireWake();
    document.addEventListener("visibilitychange", onVisible);
    function onKey(e: KeyboardEvent) {
      const tgt = e.target as HTMLElement | null;
      // The shortcut sheet portals to <body> at z-index 1300 — above this overlay
      // (1200) and outside the .pst-page subtree present mode marks inert — so it
      // is genuinely usable from here, which is the point: it is the only place
      // the seven present-mode keys are written down, and until now it could only
      // be opened from the editor buried behind the deck. While it is open IT,
      // not the deck, owns the keyboard: Escape closes the sheet rather than
      // ending the talk, and the Tab recycling below must not drag focus back out
      // of the dialog and into the HUD.
      if (kbHelpRef.current) {
        if (e.key === "Escape") { e.preventDefault(); setKbHelpOpen(false); }
        return;
      }
      // `inert` on .pst-page keeps Tab out of the editor, but body-level portals
      // (a toast, a menu left open) live outside it, and aria-modal is a promise to
      // assistive tech, not a focus boundary. Cycle Tab through this dialog's own
      // controls. Ahead of the target guard below because that guard ignores
      // BUTTON — which is exactly what has focus once you start tabbing.
      if (e.key === "Tab" && presentRef.current) {
        const items = focusablesIn(presentRef.current);
        if (!items.length) return;
        e.preventDefault();
        const act = document.activeElement as HTMLElement | null;
        const i = act ? items.indexOf(act) : -1;
        if (i < 0) { items[0].focus(); return; }
        items[e.shiftKey ? (i === 0 ? items.length - 1 : i - 1) : (i === items.length - 1 ? 0 : i + 1)].focus();
        return;
      }
      // A real text field (present mode doesn't render one today, but this is
      // the same defensive set the editor's handler uses) keeps every key.
      if (tgt && (tgt.isContentEditable || tgt.tagName === "INPUT" || tgt.tagName === "TEXTAREA" || tgt.tagName === "SELECT")) return;
      // BUTTON belongs in this guard, but ONLY for the two keys that would
      // ALSO fire the focused control's native activation — Space is both a
      // forward key below and a button's activation key, so one Space after
      // clicking a tap zone or a HUD control fired BOTH. Scoping it to those
      // two keys (rather than returning for every key, as this used to)
      // matters because Tab, just above, deliberately PARKS focus on one of
      // these buttons: swallowing every key once that happened stranded
      // Escape, the arrows, PageDown and n/b/w until the presenter pressed
      // Space/Enter to un-focus it.
      if (tgt && tgt.tagName === "BUTTON" && (e.key === " " || e.key === "Enter")) return;
      if (e.key === "Escape") { setPresenting(false); return; }
      // Don't hijack browser/OS combos (Cmd/Ctrl+N new window, Cmd+→ history) —
      // only plain keypresses drive present-mode nav + the notes toggle.
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // Same key the editor uses for the same sheet. Shift is not excluded by the
      // guard above precisely so "?" (Shift+/) still arrives here.
      if (e.key === "?") { e.preventDefault(); setKbHelpOpen(true); return; }
      if (e.key === "n" || e.key === "N") { e.preventDefault(); setPresenterNotes((v) => !v); return; }
      // Blank the screen: b / . for black, w / , for white — the same bindings
      // Keynote and PowerPoint use. Pressing the key again (or clicking anywhere)
      // brings the deck back.
      if (e.key === "b" || e.key === "B" || e.key === ".") { e.preventDefault(); setBlank((v) => (v === "black" ? "" : "black")); return; }
      if (e.key === "w" || e.key === "W" || e.key === ",") { e.preventDefault(); setBlank((v) => (v === "white" ? "" : "white")); return; }
      // PowerPoint/Keynote treat the blanked state as modal: any other key
      // restores the slide instead of navigating under it. Without this, the
      // nav block below moved `cur` while the blank overlay hid both the deck
      // and the "N / total" counter, so a presenter who kept thumbing a
      // remote's forward button out of habit during a black-out had no way to
      // know the deck had moved once they un-blanked.
      if (blankRef.current) { e.preventDefault(); setBlank(""); return; }
      const last = (deckRef.current?.slides.length || 1) - 1;
      // Enter/Backspace advance and go back alongside the arrows: they are what
      // most presenter remotes send, and what a lot of presenters reach for.
      const fwd = e.key === (deckRtl ? "ArrowLeft" : "ArrowRight") || e.key === " " || e.key === "PageDown" || e.key === "Enter";
      const back = e.key === (deckRtl ? "ArrowRight" : "ArrowLeft") || e.key === "PageUp" || e.key === "Backspace";
      // Home/End jump to the first/last card, matching the editor's own shortcuts.
      // Every consumed key preventDefaults, or the browser also scrolls the locked
      // page behind the deck (Space/PageDown/Home/End) on top of navigating.
      if (e.key === "Home") { e.preventDefault(); setCur(0); }
      else if (e.key === "End") { e.preventDefault(); setCur(last); }
      else if (fwd) { e.preventDefault(); setCur((c) => Math.min(c + 1, last)); }
      else if (back) { e.preventDefault(); setCur((c) => Math.max(c - 1, 0)); }
    }
    // Keep app state in sync when the user leaves fullscreen via F11 / Esc / an
    // OS gesture (not just our own Exit button) — otherwise present mode stayed
    // "on" with the chrome gone.
    const onFs = () => {
      if (document.fullscreenElement) return;
      // onKey's kbHelp intercept promises "Escape closes the sheet rather than
      // ending the talk" — but Escape while the browser is in (real, element)
      // fullscreen exits fullscreen at the UA level no matter what the keydown
      // handler does with it, firing this listener regardless. Without this
      // branch that promise was unreachable: every Escape aimed at the sheet
      // collapsed the whole presentation along with it. Close the sheet and
      // try to reclaim fullscreen instead of ending the talk; best-effort,
      // same as the original request (5374) — a denial just leaves present
      // mode running windowed, which the body.pst-presenting path supports.
      if (kbHelpRef.current) {
        setKbHelpOpen(false);
        document.documentElement.requestFullscreen?.().catch(() => {});
        return;
      }
      setPresenting(false);
    };
    document.addEventListener("fullscreenchange", onFs);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("fullscreenchange", onFs);
      document.removeEventListener("visibilitychange", onVisible);
      // wakeReleased also covers a request still in flight when we exit.
      wakeReleased = true;
      if (wake) { void wake.release().catch(() => {}); wake = null; }
      document.body.classList.remove("pst-presenting");
      cancelAnimationFrame(focusRaf);
      pageEl?.removeAttribute("inert");
      pageEl?.removeAttribute("aria-hidden");
      // Only restore focus to a node that is still in the document — the trigger can
      // have unmounted while we presented (e.g. the deck was reopened).
      if (returnFocus && document.contains(returnFocus)) returnFocus.focus?.();
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    };
  }, [presenting, deckRtl]);
  // Idle auto-hide — the RENDERER half of presentation.css's `.pst-present[data-idle]`
  // block. That rule (fade the HUD, the badge and the progress bar out, hide the
  // cursor, hold the HUD up for :focus-within) was written, reviewed and shipped, and
  // its own comment says "Inert until the renderer emits data-idle" — but nothing in
  // any .tsx ever wrote the attribute, so it had never once fired. The chrome sat over
  // the deck for the whole talk, on the projector and in every screen capture anyone
  // takes of present mode. This writes it.
  //
  // Written IMPERATIVELY on the ref rather than through state on purpose: the
  // attribute is read only by CSS, and a state toggle would re-render the entire
  // present subtree — SlideView, its heading fitters and their forced layouts —
  // twice per idle cycle, for something no React code reads.
  const presentMounted = presenting && !!deck;
  useEffect(() => {
    const root = presentMounted ? presentRef.current : null;
    if (!root) return;
    let t: ReturnType<typeof setTimeout> | null = null;
    const arm = () => {
      if (t) clearTimeout(t);
      t = setTimeout(() => root.setAttribute("data-idle", ""), 3000);
    };
    const wake = () => {
      // hasAttribute first: pointermove fires ~60×/s and a bare removeAttribute on
      // every one of them is a style invalidation the presenter pays for by hand.
      if (root.hasAttribute("data-idle")) root.removeAttribute("data-idle");
      arm();
    };
    // A nav key RE-ARMS the countdown but never WAKES the chrome. Advancing with the
    // arrows / space / a remote is the normal way to give a talk, so waking on it
    // would flash the HUD onto the projector at every single slide change — the very
    // thing this hides. Re-arming while the chrome is still up matters the other way
    // round: it keeps the HUD from vanishing out from under a presenter who is still
    // finding their footing in the first seconds.
    const onKey = () => { if (!root.hasAttribute("data-idle")) arm(); };
    arm();
    // On window, not the root: the HUD and the tap zones stop pointermove from
    // reaching the root by way of their own handlers being elsewhere in the tree,
    // and a pointer that leaves the deck entirely still counts as activity.
    window.addEventListener("pointermove", wake, { passive: true });
    window.addEventListener("pointerdown", wake, { passive: true });
    window.addEventListener("keydown", onKey);
    return () => {
      if (t) clearTimeout(t);
      window.removeEventListener("pointermove", wake);
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", onKey);
      // Never leave the attribute behind on a root that is about to be reused: the
      // next entry into present mode must start with its chrome visible.
      root.removeAttribute("data-idle");
    };
  }, [presentMounted]);
  // Present-mode elapsed timer. Leaving present mode also clears any blanked
  // screen, so re-entering never starts on a black rectangle — and closes the
  // speaker-notes drawer. The drawer renders INSIDE the audience overlay (a
  // presenter window is still to come), so a session that left it open would
  // project the presenter's private crib notes onto the screen the moment the
  // next talk starts, before anyone has touched a key. Until the notes move to
  // their own window, defaulting them closed on every entry is the guard — and
  // the two affordances that reach the drawer (the HUD toggle and the "?" sheet's
  // N entry) now SAY that the notes land on the presented screen, because the
  // reset only narrows the accident and the old "Presenter notes" wording was an
  // outright promise of a surface that does not exist yet.
  useEffect(() => {
    if (!presenting) {
      setElapsed(0); setBlank(""); setPresenterNotes(false);
      setTimerPaused(false); bankedRef.current = 0;
      return;
    }
    if (timerPaused) return; // the pause handler banked the run; nothing ticks
    runFromRef.current = Date.now();
    const id = setInterval(() => setElapsed(bankedRef.current + Math.floor((Date.now() - runFromRef.current) / 1000)), 1000);
    return () => clearInterval(id);
  }, [presenting, timerPaused, timerEpoch]);
  // Banking happens HERE and not in the effect's cleanup: a reset dispatches a
  // bank-zeroing and an epoch bump in one click, and a cleanup that also banked
  // would add the elapsed run back on top of the zero it just wrote.
  const toggleTimer = () => {
    if (!timerPaused) bankedRef.current += Math.floor((Date.now() - runFromRef.current) / 1000);
    setTimerPaused(!timerPaused);
  };
  const resetTimer = () => { bankedRef.current = 0; setElapsed(0); setTimerEpoch((n) => n + 1); };

  const dir: "rtl" | "ltr" = deck?.locale === "ar" ? "rtl" : "ltr";
  const slide = deck?.slides[cur];
  // Divider numbering, computed ONCE per deck and handed to every surface that
  // mounts a SlideView — canvas, filmstrip, present stage, the pickers and the
  // off-screen export raster — so the editor, the projector and the PDF cannot
  // disagree about which section a divider is. It has to live up here, above the
  // home/outline early returns, because it is a hook. `deck.slides` gets a fresh
  // identity on every keystroke, so this re-runs constantly; that is fine (an
  // O(n) map over ≤ 40 slides) and, more importantly, it yields plain numbers, so
  // ThumbSlide's React.memo still short-circuits on an unchanged card.
  const sectionNs = useMemo(() => sectionOrdinals(deck?.slides), [deck?.slides]);
  // Editor keyboard shortcuts. The handler lives in a ref (assigned below, once
  // the slide ops exist) so the listener always sees fresh state without
  // re-subscribing every render. Only active in the editor and not presenting.
  const kbRef = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    if (view !== "editor" || presenting) return;
    const h = (e: KeyboardEvent) => kbRef.current(e);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [view, presenting]);

  const defaultSlide = (layout: DeckSlide["layout"], variant?: string): DeckSlide => {
    const v = variant ? { variant } : {};
    const items3 = [
      { emoji: "🚀", title: ar ? "الأولى" : "First", body: ar ? "وصف موجز للنقطة" : "A short supporting line" },
      { emoji: "🎯", title: ar ? "الثانية" : "Second", body: ar ? "وصف موجز للنقطة" : "A short supporting line" },
      { emoji: "💡", title: ar ? "الثالثة" : "Third", body: ar ? "وصف موجز للنقطة" : "A short supporting line" },
    ];
    if (layout === "quote") return { layout, ...v, quote: ar ? "اقتباس جديد" : "A new quote", attribution: "" };
    if (layout === "two-col") return { layout, ...v, title: ar ? "مقارنة" : "Comparison", col1Title: ar ? "قبل" : "Before", col1: [ar ? "نقطة" : "Point"], col2Title: ar ? "بعد" : "After", col2: [ar ? "نقطة" : "Point"] };
    if (layout === "section") return { layout, ...v, title: ar ? "قسم جديد" : "New section", subtitle: "" };
    if (layout === "stat") return { layout, ...v, title: ar ? "بالأرقام" : "By the numbers", stats: [{ value: "42%", label: ar ? "نمو" : "Growth" }, { value: "3x", label: ar ? "أسرع" : "Faster" }, { value: "1.2M", label: ar ? "مستخدم" : "Users" }] };
    if (layout === "callout") return { layout, ...v, emoji: "💡", body: ar ? "رؤية محورية تستحق الإبراز." : "A key insight worth highlighting." };
    if (layout === "numbered") return { layout, ...v, title: ar ? "الخطوات" : "The steps", items: items3 };
    // `subtitle` only for cycle — its "hub" variant renders it in the middle of the
    // ring. boxes and steps have no subtitle in the renderer, so seeding one gave
    // every inserted card an invisible string that the PPTX exporter has to work
    // around and the whole-deck agent can pick up and rewrite as real content.
    if (layout === "cycle") return { layout, ...v, title: ar ? "الركائز" : "Key pillars", subtitle: ar ? "الفكرة المركزية" : "Core idea", items: items3 };
    if (layout === "boxes" || layout === "steps") return { layout, ...v, title: ar ? "الركائز" : "Key pillars", items: items3 };
    if (layout === "image-focus") return { layout, ...v, title: ar ? "لحظة بصرية" : "A visual moment", subtitle: "" };
    if (layout === "chart") return { layout, ...v, title: ar ? "البيانات" : "The data", chartType: "bar", chartData: [{ label: "Q1", value: 30 }, { label: "Q2", value: 45 }, { label: "Q3", value: 62 }, { label: "Q4", value: 78 }] };
    // The Users cell is "1 user", not a bare "1", in BOTH languages on purpose.
    // DeckTable right-aligns a column when MOST of its non-empty body cells read
    // as numbers. With a bare "1" the Basic column scored 2/3 ($0, 1) and went
    // right-aligned while its sibling Pro scored 1/3 ($29 only — "Unlimited" and
    // "24/7" are text) and stayed left: the shipped default table rendered two
    // sibling columns with opposite alignment on first contact. Qualifying the
    // count drops Basic to 1/3 so the pair agrees. Alignment is derived from the
    // DATA, so the seed is the only place this can be fixed.
    if (layout === "table") return { layout, ...v, title: ar ? "جدول" : "Comparison table", table: { header: ar ? ["الميزة", "الأساسي", "المتقدّم"] : ["Feature", "Basic", "Pro"], rows: [[ar ? "السعر" : "Price", "$0", "$29"], [ar ? "المستخدمون" : "Users", ar ? "مستخدم واحد" : "1 user", ar ? "غير محدود" : "Unlimited"], [ar ? "الدعم" : "Support", ar ? "بريد" : "Email", "24/7"]] } };
    if (layout === "timeline") return { layout, ...v, title: ar ? "الخط الزمني" : "Timeline", items: [{ title: "2023", body: ar ? "البداية" : "The beginning" }, { title: "2024", body: ar ? "النمو" : "Growth" }, { title: "2025", body: ar ? "التوسّع" : "Expansion" }] };
    if (layout === "icons") return { layout, ...v, title: ar ? "الميزات" : "Features", items: [{ emoji: "⚡", title: ar ? "سريع" : "Fast", body: ar ? "أداء فائق" : "Blazing performance" }, { emoji: "🔒", title: ar ? "آمن" : "Secure", body: ar ? "حماية كاملة" : "Built-in protection" }, { emoji: "🎯", title: ar ? "دقيق" : "Precise", body: ar ? "نتائج موثوقة" : "Reliable results" }] };
    if (layout === "title") return { layout, ...v, title: ar ? "عنوان العرض" : "Presentation title", subtitle: ar ? "عنوان فرعي" : "A short subtitle" };
    if (layout === "closing") return { layout, ...v, title: ar ? "شكرًا" : "Thank you", bullets: [ar ? "نقطة ختامية" : "A closing point"] };
    return { layout: "bullets", ...v, title: ar ? "عنوان جديد" : "New heading", bullets: [ar ? "نقطة أولى" : "First point", ar ? "نقطة ثانية" : "Second point"] };
  };

  // ── Your decks (its own page, reached from the presentation sidebar) ──
  if (view === "home" && showDecks) {
    return (
      <div className="pst-page pst-decks-page">
        {opening && (
          <div className="pst-opening" role="status" aria-live="polite">
            <span className="pst-spin" aria-hidden="true" />
            {ar ? "يفتح العرض…" : "Opening deck…"}
          </div>
        )}
        <div className="pst-decks-head">
          <h2>{ar ? "عروضك" : "Your decks"}</h2>
          {list.length > 0 && <span>{list.length}</span>}
        </div>
        {listLoading ? (
          <div className="pst-empty">{ar ? "جارٍ التحميل…" : "Loading…"}</div>
        ) : listError ? (
          <div className="pst-empty">
            {ar ? "تعذّر تحميل عروضك." : "Couldn't load your decks."}{" "}
            <button type="button" className="pst-empty-retry" onClick={() => { setListLoading(true); refreshList(); }}>
              {ar ? "إعادة المحاولة" : "Retry"}
            </button>
          </div>
        ) : list.length === 0 ? (
          <div className="pst-empty">{ar ? "لا عروض بعد. ابدأ عرضًا جديدًا من الشريط الجانبي." : "No decks yet. Start a new presentation from the sidebar."}</div>
        ) : (
          <div className="pst-decks">
            {list.map((d) => (
              <div key={d.id} className="pst-deck-card" role="button" tabIndex={0}
                onClick={() => openDeck(d.id)}
                onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) { e.preventDefault(); openDeck(d.id); } }}>
                <span className="pst-deck-cover">
                  <SlideView
                    slide={{ layout: "title", title: d.title, subtitle: "" }}
                    theme={d.theme}
                    dir={d.locale === "ar" ? "rtl" : "ltr"}
                    index={0}
                    total={d.slideCount}
                  />
                </span>
                <span className="pst-deck-title" dir="auto">{d.title}</span>
                <span className="pst-deck-meta">
                  <span>{d.slideCount} {ar ? "شريحة" : "slides"}</span>
                  <span>{themeName(d.theme, ar)}</span>
                </span>
                <button type="button" className="pst-deck-del" aria-label={ar ? "حذف" : "Delete"}
                  onClick={(e) => { e.stopPropagation(); removeDeck(d.id); }}>
                  {I.trash}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // ── Outline review (Gamma-style): edit the plan before building ──
  // The build no longer uses an overlay — generate() switches straight to the
  // editor and streams the cards into it (see the `building` flow).

  if (view === "home" && stage === "outline") {
    return (
      <div className="pst-page">
        <div className="pst-hero">
          <h1 dir="auto">{outlineTitle || (ar ? "راجِع المخطط" : "Review the outline")}</h1>
          <p dir="auto">{ar
            ? "عدّل العناوين والنقاط كما تريد، ثم ابنِ العرض الكامل بالتصميم والصور."
            : "Tweak the headings and points, then build the full deck with design and imagery."}</p>
        </div>

        {/* مربع الكتابة (prompt) on top — editable here too, used as context for the build. */}
        <div className="pst-form pst-form-slim">
          <textarea
            className="pst-prompt"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={ar ? "فكرة العرض…" : "Your deck idea…"}
            dir="auto"
          />
          <button type="button" className="pst-regen-outline"
            style={promptIsRtl(prompt) ? { left: 16, right: "auto" } : { right: 16, left: "auto" }}
            title={ar ? "إعادة إنشاء المخطط" : "Regenerate outline"}
            aria-label={ar ? "إعادة إنشاء المخطط" : "Regenerate outline"}
            disabled={outlineBusy || generating || !prompt.trim()} onClick={() => { if (confirmDiscardOutline()) makeOutline(); }}>
            {outlineBusy ? <span className="pst-spin" aria-hidden="true" /> : (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
                <path d="M21 3v5h-5" />
                <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
                <path d="M3 21v-5h5" />
              </svg>
            )}
          </button>
        </div>

        {outlineBusy && <LiveOutline sections={outline} ar={ar} dir={isRtlDeckLang(deckLocale) ? "rtl" : "ltr"} />}
        {/* `hidden` alone does NOT hide either of these two: it works only through
            the UA sheet's [hidden]{display:none}, and .pst-outline / .pst-ol-extras
            each declare display:flex in presentation.css — an author declaration
            beats the UA one at any specificity, and there is no [hidden] reset in
            the app's CSS. Without the inline display they rendered the whole
            editable section list UNDER the LiveOutline typewriter that is streaming
            into the same array, fully interactive, and any edit made there was
            discarded by the authoritative `done` frame. Inline style is the same
            construct .pst-dock uses for its building state. */}
        <div className="pst-outline" hidden={outlineBusy} style={outlineBusy ? { display: "none" } : undefined}>
          {outline.map((sec, si) => (
            <div className="pst-ol-card" key={si}>
              <div className="pst-ol-n" aria-hidden="true">{si + 1}</div>
              <div className="pst-ol-body">
                <input
                  className="pst-ol-heading"
                  value={sec.heading || ""}
                  dir="auto"
                  aria-label={ar ? `عنوان الشريحة ${si + 1}` : `Slide ${si + 1} heading`}
                  onChange={(e) => setOutline((o) => o.map((s, i) => i === si ? { ...s, heading: e.target.value } : s))}
                />
                <ul className="pst-ol-points">
                  {(sec.points || []).map((pt, pi) => (
                    <li key={pi}>
                      <input
                        className="pst-ol-point"
                        value={pt}
                        dir="auto"
                        aria-label={ar ? `الشريحة ${si + 1} نقطة ${pi + 1}` : `Slide ${si + 1} point ${pi + 1}`}
                        maxLength={BULLET_CAP}
                        onChange={(e) => setOutline((o) => o.map((s, i) => i === si ? { ...s, points: (s.points || []).map((p, j) => j === pi ? e.target.value : p) } : s))}
                      />
                      <button type="button" className="pst-ol-x" aria-label={ar ? "حذف النقطة" : "Remove point"}
                        onClick={() => setOutline((o) => o.map((s, i) => i === si ? { ...s, points: (s.points || []).filter((_, j) => j !== pi) } : s))}>
                        {I.x}
                      </button>
                    </li>
                  ))}
                  {/* Gated at 12 the way "Add slide" below is gated at 20:
                      outlinePointsCapSave (decks.go) trims a reviewed section to 12
                      points, so a 13th is typed into a field the prompt will never
                      carry and vanishes with no error. The per-point maxLength above
                      is the other half — maxBulletChars, the same 220 the generated
                      bullets get. */}
                  {(sec.points || []).length < 12 && (
                    <li>
                      <button type="button" className="pst-ol-add"
                        onClick={() => setOutline((o) => o.map((s, i) => i === si ? { ...s, points: [...(s.points || []), ""] } : s))}>
                        {I.plus}{ar ? "نقطة" : "Point"}
                      </button>
                    </li>
                  )}
                </ul>
              </div>
              <div className="pst-ol-side">
                <div className="pst-ol-move">
                  <button type="button" disabled={si === 0} aria-label={ar ? "تحريك لأعلى" : "Move up"}
                    onClick={() => setOutline((o) => si === 0 ? o : o.map((s, i) => i === si - 1 ? o[si] : i === si ? o[si - 1] : s))}>↑</button>
                  <button type="button" disabled={si === outline.length - 1} aria-label={ar ? "تحريك لأسفل" : "Move down"}
                    onClick={() => setOutline((o) => si >= o.length - 1 ? o : o.map((s, i) => i === si + 1 ? o[si] : i === si ? o[si + 1] : s))}>↓</button>
                </div>
                <button type="button" className="pst-ol-del" aria-label={ar ? "حذف الشريحة" : "Remove slide"}
                  disabled={outline.length <= 3}
                  onClick={() => setOutline((o) => o.filter((_, i) => i !== si))}>
                  {I.trash}
                </button>
              </div>
            </div>
          ))}
          {outline.length < 20 && (
            <button type="button" className="pst-ol-addcard"
              onClick={() => setOutline((o) => [...o, { heading: ar ? "شريحة جديدة" : "New slide", points: [] }])}>
              {I.plus}{ar ? "أضف شريحة" : "Add slide"}
            </button>
          )}
        </div>

        {/* تحت الـ outline: السياق (ملف مرفوع) + كل الثيمات */}
        <div className="pst-ol-extras" hidden={outlineBusy} style={outlineBusy ? { display: "none" } : undefined}>
          {(brief || refImages.length > 0) && (
            <div className="pst-ol-context">
              <span className="pst-ol-block-h">{ar ? "السياق" : "Context"}</span>
              {brief && (
                <span className="pst-brief-chip" dir="auto" title={brief.name}>
                  {I.doc}<span className="pst-brief-name">{brief.name}</span>
                  <button type="button" aria-label={ar ? "إزالة الملف" : "Remove file"} onClick={() => setBrief(null)}>{I.x}</button>
                </span>
              )}
              {refImages.length > 0 && (
                <div className="pst-img-chip-row">
                  {refImages.map((img) => (
                    <div key={img.id} className="pst-img-slot">
                      <span className="pst-img-box" data-has title={img.name}>
                        <img src={img.previewUrl} alt="" width={72} height={72} decoding="async" />
                      </span>
                      <button type="button" className="pst-img-box-x" onClick={() => removeRefImage(img.id)} aria-label={ar ? "إزالة الصورة" : "Remove image"}>{I.x}</button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="pst-ol-themes">
            <div className="pst-ol-themes-top">
              <span className="pst-ol-block-h">{ar ? "اختر الثيم" : "Theme"}</span>
              <button type="button" className="pst-viewmore" onClick={() => setCatalogOpen(true)}>
                {ar ? "عرض المزيد" : "View more"}{I.chev}
              </button>
            </div>
            <div className="pst-themes pst-themes-row" role="radiogroup" aria-label={ar ? "الثيم" : "Theme"}>
              {popularSix(theme).map((t) => {
                const pv = THEME_PREVIEW[t];
                return (
                  <button key={t} type="button" className="pst-theme" data-active={theme === t} role="radio" aria-checked={theme === t} onClick={() => setTheme(t)}>
                    <span className="pst-theme-chip" style={{ background: pv.bg }}>
                      <span className="pst-theme-bar" style={{ background: pv.bar }} />
                      <span className="pst-theme-line" style={{ background: pv.line }} />
                      <span className="pst-theme-line2" style={{ background: pv.line }} />
                    </span>
                    <span className="pst-theme-name">{themeName(t, ar)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        <ThemeCatalog open={catalogOpen} current={theme} onPick={setTheme} onClose={() => setCatalogOpen(false)} ar={ar} />

        <div className="pst-outline-actions">
          <button type="button" className="pst-tool" disabled={generating} onClick={() => { if (confirmDiscardOutline()) { setStage("form"); setOutline([]); } }}>
            {ar ? I.arrowR : I.arrowL}{ar ? "رجوع" : "Back"}
          </button>
          <span className="pst-ol-count">{ar ? `${outline.length} شريحة` : `${outline.length} slides`}</span>
          <button type="button" className="pst-generate" disabled={generating || outline.length < 3} onClick={generate}>
            {generating && <span className="pst-spin" aria-hidden="true" />}
            {generating
              ? (genPhase === "structure"
                  ? (ar ? "يصمّم الشرائح…" : "Designing slides…")
                  : genPhase === "images"
                    ? (ar ? "يولّد الصور…" : "Generating imagery…")
                    : (ar ? "يحفظ العرض…" : "Saving the deck…"))
              : ar ? "ابنِ العرض" : "Build deck"}
          </button>
        </div>
        {generating && (
          <div className="pst-progress" role="status" aria-live="polite">
            {([
              ["structure", ar ? "التصميم" : "Design"],
              ["images", ar ? "الصور" : "Imagery"],
              ["saving", ar ? "الحفظ" : "Saving"],
            ] as const).filter(([k]) => imageModel || k !== "images").map(([k, label], idx, arr) => {
              const order = arr.map(([kk]) => kk);
              const stateIdx = order.indexOf(genPhase as typeof order[number]);
              const me = order.indexOf(k);
              const status = me < stateIdx ? "done" : me === stateIdx ? "active" : "todo";
              return (
                // aria-hidden on the chips: which one is lit lives ONLY in
                // data-state, a CSS hook, so this live region re-announced the
                // identical "Design Imagery Saving" on every phase change and a
                // screen-reader user could not tell 90 seconds of progress from a
                // hung job. The chips are the sighted readout; the sr-only line
                // below is the spoken one, and it changes when the phase does.
                <span key={k} className="pst-step" data-state={status} aria-hidden="true">
                  <span className="pst-step-dot">{status === "done" ? I.check : null}</span>
                  {label}
                  {idx < arr.length - 1 && <span className="pst-step-line" aria-hidden="true" />}
                </span>
              );
            })}
            <span className="sr-only">{genPhaseStatus(genPhase, !!imageModel, ar)}</span>
          </div>
        )}
      </div>
    );
  }

  // ── Home ──
  if (view === "home") {
    return (
      <div className="pst-page">
        <div className="pst-aurora" aria-hidden="true"><span /><span /><span /></div>
        <div className="pst-hero">
          {/* WOW-31: a Presentation hero mark + kicker — a glowing orb +
              uppercase kicker line (Presentation previously opened with a
              bare h1). */}
          <span className="pst-hero-mark" aria-hidden="true">{FEATURE_ICONS.presentation}</span>
          <span className="pst-kicker">{ar ? "استوديو العروض" : "PRESENTATION STUDIO"}</span>
          <h1>{meta.label}</h1>
          <p>{ar
            ? "اكتب فكرتك وسيبني الذكاء الاصطناعي عرضًا كاملًا: شرائح حقيقية قابلة للتعديل، ثيمات راقية، وضع عرض، وتصدير PDF."
            : "Describe your idea and the AI builds a complete deck: real editable slides, refined themes, present mode, and PDF export."}</p>
        </div>

        <div
          className="pst-form studio-composer"
          data-drag={dragOver || undefined}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault(); setDragOver(false);
            const dropped = Array.from(e.dataTransfer.files || []);
            const imgs = dropped.filter((f) => f.type.startsWith("image/"));
            const rest = dropped.find((f) => !f.type.startsWith("image/"));
            if (imgs.length) { const dt = new DataTransfer(); imgs.forEach((f) => dt.items.add(f)); pickImages(dt.files); }
            if (rest) pickBrief(rest);
          }}
        >
          {/* WOW-16: shared conic-border ring that lights up on focus
              (feature.css .studio-ring). */}
          <div className="studio-ring" aria-hidden="true" />
          <textarea
            className="pst-prompt"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={ar
              ? "صف العرض التقديمي الذي تريده: موضوعه، جمهوره، والنقاط الأساسية التي يغطّيها."
              : "Describe the presentation you want: its topic, audience, and the key points it should cover."}
            dir="auto"
          />
          <div className="pst-form-row">
            <input
              ref={briefInputRef}
              type="file"
              hidden
              accept=".pdf,.docx,.txt,.md,.csv,.json,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown,text/csv,application/json"
              onChange={(e) => pickBrief(e.target.files?.[0])}
            />
            {brief ? (
              <span className="pst-brief-chip" dir="auto" title={brief.name}>
                {I.doc}
                <span className="pst-brief-name">{brief.name}</span>
                <button type="button" aria-label={ar ? "إزالة الملف" : "Remove file"} onClick={() => setBrief(null)}>{I.x}</button>
              </span>
            ) : (
              <button type="button" className="pst-tool" disabled={briefBusy} onClick={() => briefInputRef.current?.click()}>
                {briefBusy ? <span className="pst-spin" aria-hidden="true" /> : I.folder}
                {briefBusy ? (ar ? "جارٍ القراءة…" : "Reading…") : ar ? "ارفع ملفًا" : "Upload file"}
              </button>
            )}
            <input
              ref={imagesInputRef}
              type="file"
              hidden
              multiple
              accept="image/*"
              onChange={(e) => pickImages(e.target.files)}
            />
            {refImages.map((img) => (
              <div key={img.id} className="pst-img-slot">
                <span className="pst-img-box" data-has title={img.name}>
                  <img src={img.previewUrl} alt="" width={72} height={72} decoding="async" />
                </span>
                <button type="button" className="pst-img-box-x" onClick={() => removeRefImage(img.id)} aria-label={ar ? "إزالة الصورة" : "Remove image"}>{I.x}</button>
              </div>
            ))}
            {refImages.length < MAX_REF_IMAGES && (
              <button
                type="button" className="pst-img-box" disabled={imagesBusy}
                onClick={() => imagesInputRef.current?.click()}
                aria-label={imagesBusy ? (ar ? "جارٍ تحميل الصور" : "Loading images") : (ar ? "ارفع صورًا مرجعية" : "Upload reference images")}
                aria-busy={imagesBusy || undefined}
              >
                <span className="pst-img-box-ico">{imagesBusy ? <span className="pst-spin" aria-hidden="true" /> : I.gallery}</span>
                <span className="pst-img-box-hover">{imagesBusy ? (ar ? "جارٍ التحميل…" : "Loading…") : ar ? "ارفع صورًا" : "Upload images"}</span>
              </button>
            )}
            <label className="pst-field">
              {ar ? "عدد الشرائح" : "Slides"}
              <select value={slideCount} onChange={(e) => setSlideCount(Number(e.target.value))}>
                {[5, 6, 7, 8, 9, 10, 15, 20, 25, 30, 35, 40].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <label className="pst-field">
              {ar ? "لغة العرض" : "Deck language"}
              <select className="pst-lang-select" value={deckLocale} onChange={(e) => setDeckLocale(e.target.value)} aria-label={ar ? "لغة العرض" : "Deck language"}>
                {DECK_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>{l.native === l.english ? l.native : `${l.native} (${l.english})`}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="pst-form-actions">
            <button type="button" className="pst-generate" disabled={outlineBusy || !prompt.trim()} onClick={makeOutline}>
              {outlineBusy && <span className="pst-spin" aria-hidden="true" />}
              {outlineBusy ? (ar ? "يكتب المخطط…" : "Writing the outline…") : ar ? "أنشئ المخطط" : "Generate outline"}
            </button>
          </div>
          {generating && (
            <div className="pst-progress" role="status" aria-live="polite">
              {([
                ["structure", ar ? "هيكل العرض" : "Outline & slides"],
                ["images", ar ? "الصور" : "Imagery"],
                ["saving", ar ? "الحفظ" : "Saving"],
              ] as const).filter(([k]) => imageModel || k !== "images").map(([k, label], idx, arr) => {
                const order = arr.map(([kk]) => kk);
                const stateIdx = order.indexOf(genPhase as typeof order[number]);
                const me = order.indexOf(k);
                const status = me < stateIdx ? "done" : me === stateIdx ? "active" : "todo";
                return (
                  // See the outline stage's copy of this block: the chips carry the
                  // state in a data attribute only, so they are the visual readout
                  // and the sr-only line below is what is actually announced.
                  <span key={k} className="pst-step" data-state={status} aria-hidden="true">
                    <span className="pst-step-dot">{status === "done" ? I.check : null}</span>
                    {label}
                    {idx < arr.length - 1 && <span className="pst-step-line" aria-hidden="true" />}
                  </span>
                );
              })}
              <span className="sr-only">{genPhaseStatus(genPhase, !!imageModel, ar)}</span>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── Editor ──
  if (!deck || !slide) return null;

  const curMeta = layoutMeta(slide.layout);
  const curVariants = variantsFor(slide.layout);
  // Changing the layout FAMILY must drop a variant the new family doesn't own.
  // A "Leaf boxes" card switched to "Big numbers" used to keep variant:"leaf", which
  // trips the catch-all `.dk-stats[data-variant]` rule (it strips the stat card's
  // chrome for the variants that bring their own decoration) and renders naked metrics — and
  // the user cannot clear it by hand, because the Restyle popover is hidden whenever
  // the layout has no variants of its own (curVariants.length === 0). Silent, and
  // unfixable from the UI.
  // Build the restyled card from the LIVE ref (deckRef), like doReplaceAll: a
  // click on a layout tile blurs and commits a focused field first, so the `deck`
  // render snapshot is one edit behind.
  const relayout = (s: DeckSlide, key: LayoutKey): DeckSlide => {
    const keep = variantsFor(key).some((v) => v.variant === s.variant);
    return projectSlide({ ...s, variant: keep ? s.variant : undefined }, key, defaultSlide(key));
  };
  const setLayout = (key: LayoutKey) => {
    const before = deckRef.current?.slides[cur];
    if (!before) return;
    const next = relayout(before, key);
    if (!mutateDeck((d) => { const s2 = [...d.slides]; s2[cur] = next; return { ...d, slides: s2 }; }, true)) return;
    // Some targets simply have fewer slots than the source had content (six
    // bullets → a quote card). Projection places what it can; the rest is gone,
    // so say so and offer the card back in one click — the same contract the
    // delete toast honours, restoring the exact object rather than calling undo()
    // (which by then may belong to a later edit).
    if (contentDropped(before, next)) {
      const at = cur;
      toast(ar ? "لم يتّسع التخطيط الجديد لكل المحتوى" : "Some content didn't fit the new layout", {
        duration: 6000,
        action: {
          label: ar ? "تراجع" : "Undo",
          onClick: () => mutateDeck((d) => { const s2 = [...d.slides]; if (s2[at]) s2[at] = before; return { ...d, slides: s2 }; }, true),
        },
      });
    }
  };
  const setVariant = (v: string) =>
    mutateDeck((d) => { const s2 = [...d.slides]; s2[cur] = { ...s2[cur], variant: v || undefined }; return { ...d, slides: s2 }; }, true);
  // "Restyle" picker: live previews of every variant for the CURRENT layout,
  // rendered with the slide's OWN content so the user sees their data restyled.
  const restyleGrid = (close: () => void) => (
    <div className="pst-pick">
      {[{ variant: "", en: "Default", ar: "افتراضي" }, ...curVariants].map((vt) => (
        <button key={vt.variant || "default"} type="button" className="pst-pick-cell"
          data-active={(slide.variant || "") === vt.variant}
          onClick={() => { setVariant(vt.variant); close(); }}>
          <span className="pst-pick-frame">
            {/* Restyle previews the card in place, so it keeps the card's own
                divider ordinal — a section tile here must not renumber itself. */}
            <SlideView slide={{ ...slide, variant: vt.variant || undefined }} theme={deck.theme} dir={dir} index={cur} total={deck.slides.length} sectionN={sectionNs[cur]} />
          </span>
          <span className="pst-pick-name">{ar ? vt.ar : vt.en}</span>
        </button>
      ))}
    </div>
  );
  // Per-card styling: background colour + content vertical alignment.
  const setCardColor = (c: string) =>
    mutateDeck((d) => { const s = [...d.slides]; s[cur] = { ...s[cur], cardColor: c || undefined }; return { ...d, slides: s }; });
  const setContentAlign = (a: "top" | "center" | "bottom" | "") =>
    mutateDeck((d) => { const s = [...d.slides]; s[cur] = { ...s[cur], contentAlign: a || undefined }; return { ...d, slides: s }; });
  const cardStyleGrid = () => (
    <div className="pst-cardstyle">
      <div className="pst-cardstyle-lbl">{ar ? "خلفية البطاقة" : "Card background"}</div>
      <div className="pst-cardstyle-sw">
        <button type="button" className="pst-cs-none" data-active={!slide.cardColor || undefined}
          title={ar ? "افتراضي" : "Default"} aria-label={ar ? "خلفية افتراضية" : "Default background"} onClick={() => setCardColor("")}>{I.x}</button>
        {CARD_COLORS.map((c) => (
          <button key={c} type="button" className="pst-cs-swatch" style={{ background: c }} data-active={slide.cardColor === c || undefined}
            title={c} aria-label={`${ar ? "خلفية" : "Background"} ${c}`} onClick={() => setCardColor(c)} />
        ))}
        <label className="pst-cs-custom" title={ar ? "لون مخصّص" : "Custom"}>
          <span style={{ background: `conic-gradient(red, orange, yellow, lime, cyan, blue, magenta, red)` }} />
          <input type="color" aria-label={ar ? "لون خلفية مخصّص" : "Custom background colour"} value={slide.cardColor && /^#[0-9a-fA-F]{6}$/.test(slide.cardColor) ? slide.cardColor : "#1a1a2e"}
            onChange={(e) => setCardColor(e.target.value)} />
        </label>
      </div>
      <div className="pst-cardstyle-lbl">{ar ? "محاذاة المحتوى" : "Content alignment"}</div>
      <div className="pst-cardstyle-align">
        {([["top", ar ? "أعلى" : "Top"], ["center", ar ? "وسط" : "Middle"], ["bottom", ar ? "أسفل" : "Bottom"]] as const).map(([a, lbl]) => (
          <button key={a} type="button" data-active={(slide.contentAlign || "center") === a || undefined}
            onClick={() => setContentAlign(a === "center" ? "" : a)}>{lbl}</button>
        ))}
      </div>
    </div>
  );
  // Every structural op below advances or clamps the selection AFTER its write.
  // Bail on a refused/no-op mutateDeck rather than moving `cur` over a card that
  // was never inserted — see mutateDeck's return-value note.
  const insertSlide = (key: LayoutKey, variant?: string) => {
    if (!mutateDeck((d) => { const s2 = [...d.slides]; s2.splice(cur + 1, 0, defaultSlide(key, variant)); return { ...d, slides: s2 }; }, true)) return;
    setCur((c) => c + 1);
  };
  const duplicateSlide = () => {
    // Deep-clone: a shallow {...s2[cur]} shares nested arrays/objects (bullets,
    // stats, items, chartData, table) by reference, so an in-place edit of the
    // table on one card could corrupt the other.
    if (!mutateDeck((d) => { const s2 = [...d.slides]; s2.splice(cur + 1, 0, structuredClone(s2[cur])); return { ...d, slides: s2 }; }, true)) return;
    setCur((c) => c + 1);
  };
  const moveSlide = (delta: -1 | 1) => {
    const j = cur + delta;
    if (j < 0 || j >= deck.slides.length) return;
    if (!mutateDeck((d) => { const s2 = [...d.slides]; [s2[j], s2[cur]] = [s2[cur], s2[j]]; return { ...d, slides: s2 }; }, true)) return;
    setCur(j);
  };
  const deleteSlide = () => {
    if (deck.slides.length <= 1) return;
    const idx = cur;
    const removed = deck.slides[idx];
    if (!mutateDeck((d) => ({ ...d, slides: d.slides.filter((_, i) => i !== idx) }), true)) return;
    // Clamp against the POST-mutation length from deckRef (synced synchronously
    // by mutateDeck), not the stale render-closure deck.slides.length.
    setCur((c) => { const n = deckRef.current?.slides.length ?? 1; return Math.max(0, Math.min(c, n - 1)); });
    // Surface the (already-existing) undo as a one-tap action so a stray Delete
    // key / mis-click never silently loses a slide + its charts/notes/images.
    toast(ar ? "حُذفت الشريحة" : "Slide deleted", {
      duration: 6000,
      action: {
        label: ar ? "تراجع" : "Undo",
        onClick: () => {
          // Same atomicity rule: if a run started during the toast's six seconds
          // the re-insert is refused, and idx may be one past the shortened deck.
          if (!mutateDeck((d) => { const s = [...d.slides]; s.splice(Math.min(idx, s.length), 0, removed); return { ...d, slides: s }; }, true)) return;
          setCur(idx);
        },
      },
    });
  };

  // Assign the editor keyboard handler with fresh closures every render.
  kbRef.current = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      if (kbHelpOpen) { setKbHelpOpen(false); return; }
      // The catalog also closes itself (it is mounted on the outline surface too,
      // where this handler doesn't run); it belongs in the unwind stack so an
      // Escape aimed at it can't fall through and close the find bar underneath.
      if (catalogOpen) { setCatalogOpen(false); return; }
      if (cardMenu) { setCardMenu(null); return; }
      // The panel dock. Written out of the raw flags rather than through
      // dockOpen/closeDock: those are declared BELOW the editor's early return,
      // and this handler is assigned above it — on the home and outline surfaces
      // they would still be in the temporal dead zone when a key arrives. The
      // four setters are hooks from the top block, so they always exist.
      // Mirrors dockOpen's LAYOUT gates, not the raw flags: a showChartData left
      // true on a card that is no longer a chart renders nothing, and answering
      // Escape with an invisible close would eat the keypress the find bar or the
      // agent drawer underneath was waiting for. deckRef, because this handler is
      // assigned above the editor's early return and `slide` is not in scope.
      const kslide = deckRef.current?.slides[cur];
      if (showAI || showNotes
        || (showChartData && kslide?.layout === "chart")
        || (showImage && kslide && IMAGE_LAYOUTS.has(kslide.layout))) {
        setShowAI(false); setShowChartData(false); setShowImage(false); setShowNotes(false);
        return;
      }
      if (findOpen) { setFindOpen(false); return; }
      if (agentOpen) { setAgentOpen(false); return; }
      if (pasteOpen && !pasteBusy) { setPasteOpen(false); return; }
    }
    // Every edit affordance is gated on `building` — every topbar button is
    // disabled, the rail's drag/menu handlers are stripped — except this handler,
    // which stayed fully live while a deck streamed in: Ctrl+D spliced a card into
    // the id-less build deck, Delete removed one, Ctrl+Z undid into it, and the
    // arrows walked `cur` BACKWARDS, which unmounts every card typed so far and
    // re-types the tail. Escape (above) still unwinds dialogs.
    if (building) return;
    // A ⋮ menu owns the keyboard while it is open. Its own handler calls
    // preventDefault on the arrows but the native event still reaches this
    // window listener, so ArrowDown inside a menu ALSO stepped the deck to the
    // next slide — under the menu, which then acted on a different card.
    // Escape is handled above, before this guard, so the menu stays dismissable.
    if (cardMenu) return;
    // The other three modal-ish surfaces get the same treatment. The '?'
    // cheat-sheet and the theme catalog are both aria-modal dialogs with no
    // window-level key handler of their own beyond Escape/Tab (KbHelp: none at
    // all; ThemeCatalog: Escape and Tab only — see ~3623), so every other key,
    // including the arrows the catalog's own radiogroup tiles expect, used to
    // reach here and step `cur` behind the overlay. A Popover panel (the card
    // rail's layout/insert pickers) is the same story but has no open flag in
    // scope here — .pst-pop-panel only ever exists in the DOM while one is
    // open, so query for it rather than thread a counter through every
    // Popover instance for this one guard.
    if (kbHelpOpen || catalogOpen || document.querySelector(".pst-pop-panel")) return;
    const tgt = e.target as HTMLElement | null;
    const editing = !!tgt && (tgt.isContentEditable || tgt.tagName === "INPUT" || tgt.tagName === "TEXTAREA" || tgt.tagName === "SELECT");
    const mod = e.metaKey || e.ctrlKey;
    // The OS-standard "open the context menu for what has focus". Without it a
    // part's ⋮ is mouse-only in practice: it is the last child of the stage, so
    // Tab reaches it only after every field, and tabbing past a field moves the
    // handle to the next one before you can get there.
    if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
      const hit = resolvePart(document.activeElement);
      if (hit) {
        e.preventDefault();
        const r = hit.el.getBoundingClientRect();
        setCardMenu({ x: dir === "rtl" ? Math.max(8, r.right - 216) : r.left, y: r.bottom + 6, part: hit.part });
        return;
      }
    }
    // "?" toggles the keyboard cheat-sheet (when not typing in a field).
    if (!editing && !mod && e.key === "?") { e.preventDefault(); setKbHelpOpen((v) => !v); return; }
    if (mod && (e.key === "f" || e.key === "F")) { e.preventDefault(); setFindOpen(true); return; }
    // Intercept ⌘/Ctrl+S so it saves the deck instead of the browser's Save-page.
    if (mod && (e.key === "s" || e.key === "S")) {
      e.preventDefault();
      // flushSave() alone used to be paired with an UNCONDITIONAL success
      // toast — the one control a nervous user reaches for reported "Saved"
      // even in the terminal "error" state (where flushSave is a no-op; see
      // the Back-button note above) or ahead of a rejection that was still
      // 400ms from landing. Re-arm the retry first when a save has already
      // given up (the same step the "Unsaved — retry" chip's onClick takes),
      // then await the drain and toast from the OUTCOME, read off the ref
      // because this closure will be long stale by the time the awaited
      // promise settles.
      if (saveState === "error") { saveRetries.current = 0; scheduleSave(); }
      void awaitSavesDrained().then(() => {
        if (saveStateRef.current === "error") toast.error(ar ? "تعذّر الحفظ." : "Save failed.");
        else toast.success(ar ? "تم الحفظ" : "Saved");
      });
      return;
    }
    if (mod && (e.key === "z" || e.key === "Z")) {
      if (editing) return; // let a focused field keep its own native undo
      e.preventDefault();
      if (e.shiftKey) redo(); else undo();
      return;
    }
    if (mod && (e.key === "y" || e.key === "Y")) { if (editing) return; e.preventDefault(); redo(); return; }
    // Ctrl+D / Ctrl+E are document-level commands, not text commands — nothing
    // a focused field owns — so they belong up here with Ctrl+S/Z/Y, above the
    // editing gate. Left below it (as they used to be) they never fired while
    // a card was mid-edit, which is most of the time on this canvas: they
    // never got the chance to preventDefault either, so Ctrl+D leaked straight
    // to Chrome's "Bookmark added" popover instead of duplicating the slide.
    if (mod && (e.key === "d" || e.key === "D")) { e.preventDefault(); duplicateSlide(); return; }
    if (mod && (e.key === "e" || e.key === "E")) { e.preventDefault(); setAgentOpen((v) => !v); return; }
    if (editing) return; // the rest only fire when not typing in a field
    // Slide navigation (RTL-aware): arrows / Page keys / Home / End. Bail on
    // any modifier so the browser's own combo lands instead — present mode's
    // handler already does this (see its analogous guard); this was the one
    // place in the editor that still swallowed Alt+Left/Right (Back/Forward on
    // Windows/Linux), Cmd+Left/Right (history on macOS Safari) and Ctrl+Home /
    // Ctrl+End (scroll-to-top/bottom), re-purposing all of them as slide nav.
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    {
      const len = deck.slides.length;
      const next = () => setCur((c) => Math.min(c + 1, len - 1));
      const prev = () => setCur((c) => Math.max(c - 1, 0));
      const rtl = dir === "rtl";
      if (e.key === "ArrowDown" || e.key === "PageDown") { e.preventDefault(); next(); return; }
      if (e.key === "ArrowUp" || e.key === "PageUp") { e.preventDefault(); prev(); return; }
      if (e.key === "ArrowRight") { e.preventDefault(); rtl ? prev() : next(); return; }
      if (e.key === "ArrowLeft") { e.preventDefault(); rtl ? next() : prev(); return; }
      if (e.key === "Home") { e.preventDefault(); setCur(0); return; }
      if (e.key === "End") { e.preventDefault(); setCur(len - 1); return; }
    }
    // Delete (NOT Backspace — too easy to hit by muscle memory) removes the
    // current slide, and only when focus isn't on a button/link, so tabbing to a
    // toolbar control and hitting Delete/Backspace can't silently nuke a slide.
    if (e.key === "Delete" && tgt?.tagName !== "BUTTON" && tgt?.tagName !== "A") { e.preventDefault(); deleteSlide(); return; }
  };

  // Filmstrip drag-to-reorder. Dropping a card ONTO index i places it just
  // before that card (dest adjusts for the removal when dragging downward).
  const onThumbDragStart = (i: number) => (e: React.DragEvent) => {
    setDragIdx(i);
    e.dataTransfer.effectAllowed = "move";
    try { e.dataTransfer.setData("text/plain", String(i)); } catch { /* some browsers */ }
  };
  const onThumbDragOver = (i: number) => (e: React.DragEvent) => {
    if (dragIdx === null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (overIdx !== i) setOverIdx(i);
  };
  const onThumbDrop = (i: number) => (e: React.DragEvent) => {
    e.preventDefault();
    const from = dragIdx;
    setDragIdx(null); setOverIdx(null);
    if (from === null || from === i) return;
    const dest = from < i ? i - 1 : i;
    // Same bail as the structural ops above: a refused mutateDeck must not move
    // the selection for a reorder that never happened.
    if (!mutateDeck((d) => {
      const s2 = [...d.slides];
      const [moved] = s2.splice(from, 1);
      s2.splice(dest, 0, moved);
      return { ...d, slides: s2 };
    }, true)) return; // structural op → its own undo step
    setCur(dest);
  };
  const onThumbDragEnd = () => { setDragIdx(null); setOverIdx(null); };
  // ── Touch reorder (Pointer Events) ─────────────────────────────────────────
  // The HTML5 drag handlers above never fire from a touch gesture on iOS Safari
  // or Android Chrome, so the filmstrip can't be dragged on a phone (the per-card
  // "…" → Move up/down menu is the existing touch fallback). This adds a long-
  // press (~250ms hold with <8px wiggle) that starts a drag reusing the SAME
  // dragIdx/overIdx state and the SAME splice as onThumbDrop. It's purely
  // additive and gated to non-mouse pointers, so the desktop native-DnD path
  // above stays untouched; a quick tap still selects the slide (onClick) and a
  // pre-hold swipe still scrolls the rail (we only block scroll once dragging).
  const onThumbPointerDown = (i: number) => (e: React.PointerEvent) => {
    // Gate to a SINGLE non-mouse gesture: desktop keeps native DnD, and a second
    // finger landing mid-drag must not spawn a rival session. Its stray window
    // events are additionally filtered by pointerId in move/up/cancel below.
    if (building || e.pointerType === "mouse" || touchReorder.current) return;
    const pid = e.pointerId;
    const sess: TouchSess = { from: i, startX: e.clientX, startY: e.clientY, pointerId: pid, active: false, over: null, timer: null };
    touchReorder.current = sess;
    const ctrl = new AbortController();
    const { signal } = ctrl; // one abort() yanks every listener below — no manual removeEventListener bookkeeping
    // Map a viewport point to the thumb index under it (null = off the rail).
    const hitIdx = (x: number, y: number): number | null => {
      const wrap = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>(".pst-thumb-wrap");
      const n = wrap?.dataset.idx != null ? Number(wrap.dataset.idx) : NaN;
      return Number.isInteger(n) ? n : null;
    };
    const cleanup = () => {
      if (sess.timer) clearTimeout(sess.timer);
      touchReorder.current = null;
      touchDragCleanup.current = null;
      setDragIdx(null); setOverIdx(null);
      ctrl.abort();
    };
    touchDragCleanup.current = cleanup; // reachable from the unmount effect
    // Once the hold has armed the drag, swallow touch scrolling so the rail
    // doesn't slide out from under the finger; harmless before that (sess.active
    // is false → swipes scroll normally and the pointermove threshold bails out).
    const blockScroll = (te: TouchEvent) => { if (sess.active && te.cancelable) te.preventDefault(); };
    const move = (me: PointerEvent) => {
      if (me.pointerId !== pid) return; // another finger's move — not ours
      if (!sess.active) {
        // Pre-hold: real movement means the user is scrolling, not reordering —
        // abort so the swipe falls through to the native scroller.
        if (Math.abs(me.clientX - sess.startX) > 8 || Math.abs(me.clientY - sess.startY) > 8) cleanup();
        return;
      }
      const idx = hitIdx(me.clientX, me.clientY);
      if (idx !== sess.over) { sess.over = idx; setOverIdx(idx); } // dedupe like onThumbDragOver
      // Auto-scroll the rail toward the finger near either edge. There is no
      // scrollbar to grab under a hold, and blockScroll below preventDefaults
      // every touchmove once the drag is armed, so without this a deck longer
      // than one screen could only be reordered within the thumbs already
      // visible when the drag started. Same axis test the rail-follows-`cur`
      // effect uses (scrollHeight/Width vs. client), so it tracks whichever
      // direction the stylesheet is actually scrolling at the current width.
      const railEl = document.querySelector<HTMLElement>(".pst-rail-scroll");
      if (railEl) {
        const r = railEl.getBoundingClientRect();
        const EDGE = 40, STEP = 14;
        if (railEl.scrollHeight > railEl.clientHeight + 1) {
          if (me.clientY < r.top + EDGE) railEl.scrollTop -= STEP;
          else if (me.clientY > r.bottom - EDGE) railEl.scrollTop += STEP;
        } else if (railEl.scrollWidth > railEl.clientWidth + 1) {
          if (me.clientX < r.left + EDGE) railEl.scrollLeft -= STEP;
          else if (me.clientX > r.right - EDGE) railEl.scrollLeft += STEP;
        }
      }
    };
    const up = (ue: PointerEvent) => {
      if (ue.pointerId !== pid) return; // another finger's release — not ours
      const { active, from } = sess;
      cleanup();
      if (!active) return; // never crossed the hold → it was a tap/scroll; leave onClick alone
      const to = hitIdx(ue.clientX, ue.clientY);
      if (to === null || to === from) return; // released in place / off-rail → let the tap select
      // A real drop happened: swallow the "ghost" click the browser synthesizes on
      // release so it can't re-select a slide. Gated to a rail click within ~100ms
      // of the drop (the ghost is near-instant) so a later genuine tap — which
      // always begins with a fresh pointerdown — still passes through and selects.
      const dropAt = Date.now();
      const swallow = (ce: Event) => {
        if (Date.now() - dropAt < 100 && (ce.target as HTMLElement | null)?.closest(".pst-rail-scroll")) {
          ce.stopPropagation(); ce.preventDefault();
        }
        window.removeEventListener("click", swallow, true);
      };
      window.addEventListener("click", swallow, { capture: true });
      setTimeout(() => window.removeEventListener("click", swallow, true), 400);
      const dest = from < to ? to - 1 : to; // mirror onThumbDrop's downward-shift adjust
      // Bail like onThumbDrop. This path really can meet a refusal: pointerup is a
      // WINDOW listener registered at pointerdown, so it survives the re-render
      // that strips the thumb's drag props and still fires if an AI rewrite began
      // mid-drag.
      if (!mutateDeck((d) => {
        const s2 = [...d.slides];
        const [moved] = s2.splice(from, 1);
        s2.splice(dest, 0, moved);
        return { ...d, slides: s2 };
      }, true)) return; // structural op → its own undo step
      setCur(dest);
    };
    const cancel = (ce: PointerEvent) => { if (ce.pointerId === pid) cleanup(); };
    sess.timer = setTimeout(() => {
      sess.timer = null;
      sess.active = true;
      sess.over = i;
      setDragIdx(i); setOverIdx(i);
      try { navigator.vibrate?.(8); } catch { /* no haptics here */ }
    }, 250);
    window.addEventListener("pointermove", move, { passive: false, signal });
    window.addEventListener("pointerup", up, { signal });
    window.addEventListener("pointercancel", cancel, { signal });
    window.addEventListener("touchmove", blockScroll, { passive: false, signal });
  };
  // Open the per-card menu (right-click, the filmstrip's "…", or the card rail's
  // ⋮) at the cursor, selecting that card first so the actions target it.
  // FloatMenu measures itself and clamps to the viewport, so no guessed insets
  // here any more.
  const openCardMenu = (e: React.MouseEvent, i: number) => {
    e.preventDefault(); e.stopPropagation();
    setCur(i);
    setCardMenu({ x: e.clientX, y: e.clientY, part: null });
  };
  // Open a part menu directly under its handle, the way a menu button should —
  // the handle is already sitting on the part, so the cursor position would only
  // repeat information the anchor has.
  const openPartMenu = (part: SlidePart, btn: HTMLElement) => {
    const r = btn.getBoundingClientRect();
    setCardMenu({ x: dir === "rtl" ? r.right - 216 : r.left, y: r.bottom + 6, part });
  };
  const doReplaceAll = () => {
    if (!findText) return;
    // This rewrites the title AND every slide's text, notes, chart labels and
    // table cells (eachSlideString) in one shot, with no per-match review — the
    // deck-wide equivalent of the confirm below only matters for the case that
    // is actually irreversible-feeling: an empty Replace field turns this into
    // a deck-wide DELETE of every match. A routine word swap needs no gate.
    if (!replaceText && !window.confirm(ar
      ? `سيُحذف كل تطابق لـ"${findText}" من العرض بالكامل. متابعة؟`
      : `This deletes every occurrence of "${findText}" from the whole deck. Continue?`)) return;
    // Build from the LIVE ref inside the mutator (deckRef.current), not the
    // possibly-stale `deck` render snapshot — a mouse-click on "Replace all"
    // blurs+commits a focused field first, and reading `deck` would clobber that
    // just-committed edit. force=true so the replace is its own undo step.
    let count = 0;
    mutateDeck((d) => {
      const r = replaceInDeck(d, findText, replaceText, findCase);
      count = r.count;
      return r.count > 0 ? r.deck : d; // no-op return ignored by mutateDeck (next===prev)
    }, true);
    if (count > 0) {
      // One-tap Undo: this is the one op in the file able to rewrite every
      // slide's text at once, and every other structural op here (delete
      // slide, remove deck, a layout switch that drops content) already
      // carries one. force=true above means this replace is its own undo
      // step, so plain undo() lands exactly on it.
      // Name the unit. "Replaced 5" / "استُبدل 5" left the number hanging after
      // the one op in this file able to rewrite every card at once — the message
      // that most needs to say exactly how much it touched. Arabic keeps the
      // singular noun after the numeral, the convention every other counted
      // string in this file already uses (`أُضيفت ${n} بطاقة`).
      // Arabic number agreement, which the singular-for-everything shortcut
      // gets wrong in the most common non-trivial range: 1 singular, 2 dual,
      // 3-10 broken plural, 11+ singular accusative. "استُبدل 5 تطابق" reads as
      // broken Arabic exactly where a find-and-replace is most likely to land.
      toast.success(ar
        ? (count === 1 ? "استُبدل تطابق واحد"
          : count === 2 ? "استُبدل تطابقان"
          : count <= 10 ? `استُبدلت ${count} تطابقات`
          : `استُبدل ${count} تطابقًا`)
        : `Replaced ${count} match${count === 1 ? "" : "es"}`, {
        duration: 6000,
        action: { label: ar ? "تراجع" : "Undo", onClick: undo },
      });
    }
    // Quoting the term matters more than it looks: the find box keeps its value,
    // but a trailing space or a wrong keyboard layout is invisible in it and is
    // the usual reason a match the user can see on screen is not found.
    else toast.error(ar ? `لا توجد تطابقات لـ"${findText}"` : `No matches for "${findText}"`);
  };
  // Inline chart data-grid editing (chart slides). chartData lives in the model.
  const patchChartData = (fn: (cd: DeckDataPoint[]) => DeckDataPoint[]) =>
    mutateDeck((d) => {
      const slides = [...d.slides];
      slides[cur] = { ...slides[cur], chartData: fn([...(slides[cur].chartData || [])]) };
      return { ...d, slides };
    });
  const setChartCell = (i: number, key: "label" | "value" | "unit", val: string) => patchChartData((cd) => {
    const row = { ...cd[i] };
    if (key === "value") { const n = Number(val); row.value = val.trim() === "" || !Number.isFinite(n) ? undefined : n; }
    // Cleared to UNDEFINED, not to "": a wrong unit ("%" on a revenue series) has
    // to be removable, and DeckChart's commonUnit() plus the PPTX branch both test
    // truthiness — an empty string reads as "no unit" to them but still serializes
    // as a present field, so the deck would carry a unit the chart does not draw.
    else if (key === "unit") { row.unit = val.trim() === "" ? undefined : val; }
    else { row.label = val; }
    cd[i] = row;
    return cd;
  });
  // The new row inherits the series' unit. DeckChart's commonUnit() only labels
  // the AXIS when every point agrees on a unit, while the per-bar labels read
  // `pts[i].unit` directly — so one click on a "%" series used to drop the axis
  // suffix (unanimity broken by the blank row) while every bar kept its own, and
  // the chart printed two different scales at once. cd[0] is the series' own unit,
  // not a guess: a mixed series has no common unit to lose either way, and an
  // empty one leaves the field undefined exactly as before.
  const addChartRow = () => patchChartData((cd) => [...cd, { label: "", value: 0, ...(cd[0]?.unit ? { unit: cd[0].unit } : null) }]);
  const removeChartRow = (i: number) => patchChartData((cd) => cd.filter((_, j) => j !== i));
  const setChartType = (t: NonNullable<DeckSlide["chartType"]>) =>
    mutateDeck((d) => { const s = [...d.slides]; s[cur] = { ...s[cur], chartType: t }; return { ...d, slides: s }; });

  // The Gamma-style layout picker: a grid of LIVE themed mini-previews. In
  // "change" mode it re-lays-out the current slide (preserving its content);
  // in "insert" mode it adds a fresh slide of that type after the current one.
  // ── What each ⋮ offers ────────────────────────────────────────────────────
  // Card actions live on the card's own handle; everything else is scoped to one
  // part and appears nowhere else. That scoping is the whole point of the
  // rewrite: the old bar showed nine controls at all times, of which two or
  // three ever applied to what the user was actually looking at.
  const patchSlide = (fn: (s: DeckSlide) => DeckSlide) =>
    mutateDeck((d) => {
      const s2 = [...d.slides];
      if (!s2[cur]) return d;
      s2[cur] = fn(s2[cur]);
      return { ...d, slides: s2 };
    }, true);
  const swapAt = <T,>(a: T[], i: number, delta: -1 | 1): T[] => {
    const j = i + delta;
    if (j < 0 || j >= a.length) return a;
    const b = [...a];
    [b[i], b[j]] = [b[j], b[i]];
    return b;
  };
  // The four moves every row in every list family shares. structuredClone on
  // duplicate for the same reason duplicateSlide uses it: items and stats are
  // objects, and a shallow copy would hand two rows one nested value.
  function rowNodes<T>(list: T[], i: number, cap: number, apply: (next: T[]) => void): MenuNode[] {
    return [
      {
        key: "up", label: ar ? "تحريك لأعلى" : "Move up", disabled: i === 0,
        icon: <span className="pst-cmenu-up">{I.chev}</span>,
        onClick: () => apply(swapAt(list, i, -1)),
      },
      {
        key: "down", label: ar ? "تحريك لأسفل" : "Move down", disabled: i >= list.length - 1,
        icon: I.chev, onClick: () => apply(swapAt(list, i, 1)),
      },
      {
        key: "dup", label: ar ? "تكرار" : "Duplicate", icon: I.copy, disabled: list.length >= cap,
        onClick: () => { const b = [...list]; b.splice(i + 1, 0, structuredClone(list[i])); apply(b); },
      },
      { sep: true, key: "s" },
      {
        key: "del", label: ar ? "حذف" : "Delete", icon: I.trash, danger: true,
        onClick: () => apply(list.filter((_, j) => j !== i)),
      },
    ];
  }
  // Field-scoped AI. regenerateSlide already takes a free-text instruction and
  // returns the whole card, so naming the ONE field to touch — and saying the
  // rest must not move — is all the scoping this needs; no new endpoint.
  const FIELD_NOUN: Record<PartField, [string, string]> = {
    title: ["title", "عنوان"],
    subtitle: ["subtitle", "عنوان فرعي"],
    body: ["body text", "نص"],
    quote: ["pull quote", "اقتباس"],
    attribution: ["attribution line", "سطر المصدر"],
    label: ["eyebrow label", "وسم"],
    col1Title: ["first column heading", "عنوان العمود الأول"],
    col2Title: ["second column heading", "عنوان العمود الثاني"],
  };
  const scoped = (what: string, noun: string) =>
    `Change ONLY the ${noun} of this card. ${what}. Leave every other field on the card, the layout, and the image exactly as they are.`;
  const aiNodes = (noun: string): MenuNode[] => [
    { key: "improve", label: ar ? "حسّن الصياغة" : "Improve writing", onClick: () => regenSlide(scoped("Rewrite it more clearly and more precisely", noun)) },
    { key: "short", label: ar ? "اجعله أقصر" : "Make it shorter", onClick: () => regenSlide(scoped("Make it noticeably shorter without losing the point", noun)) },
    { key: "long", label: ar ? "اجعله أطول" : "Make it longer", onClick: () => regenSlide(scoped("Expand it with one more concrete, specific detail", noun)) },
    { key: "spell", label: ar ? "صحّح الإملاء والنحو" : "Fix spelling & grammar", onClick: () => regenSlide(scoped("Fix any spelling and grammar mistakes and change nothing else", noun)) },
    {
      key: "tr", label: deckRtl ? "ترجم إلى الإنجليزية" : (ar ? "ترجم إلى العربية" : "Translate to Arabic"),
      onClick: () => regenSlide(scoped(deckRtl
        ? "Translate it from Arabic into natural English, keeping any numbers and bold markers"
        : "Translate it into natural Modern Standard Arabic, keeping any numbers and bold markers", noun)),
    },
  ];
  // Put the caret in a part from its own menu — the one action a ⋮ over a piece
  // of text obviously owes the user. data-part is already that region's identity
  // in the DOM, so the lookup needs nothing else. Selecting the contents rather
  // than collapsing to the end means "Edit text" also arms the inline B/I/U
  // toolbar, which is what a user reaching for it usually wants next.
  // Both callers defer a frame before calling this: closing the menu runs its
  // focus-restore cleanup (which puts focus back on the ⋮ that opened it)
  // synchronously during the same commit, so a caret placed inline was yanked
  // straight back out and "Edit text" did nothing at all.
  const caretNow = (el: HTMLElement) => {
    el.focus();
    const r = document.createRange();
    r.selectNodeContents(el);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(r);
  };
  const focusField = (field: PartField) =>
    // Resolved inside the frame, not before it: the element may be re-created by
    // the render the menu's own close triggers.
    requestAnimationFrame(() => {
      const el = activeStageRef.current?.querySelector<HTMLElement>(`[data-part="${field}"]`);
      if (el) caretNow(el);
    });
  // Same frame delay, for a second reason too: the row being focused may be the
  // one the click just inserted, so it does not exist until React has committed
  // the new list.
  const focusRowLater = (field: string, i: number) =>
    requestAnimationFrame(() => {
      const el = activeStageRef.current?.querySelector<HTMLElement>(
        `[data-part="bullet"][data-pf="${field}"][data-pi="${i}"] [contenteditable]`);
      if (el) caretNow(el);
    });
  // With the permanent bar gone, the toggles that used to close these panels
  // went with it — so the dock owns one closer, and Escape reaches it too.
  // dockOpen is deliberately the EXACT render condition of the four panels
  // (each carries its own layout gate) rather than the OR of the four flags: a
  // stale showChartData on a card that is no longer a chart would otherwise
  // reserve an empty sticky strip above the canvas.
  const dockOpen = showAI || showNotes
    || (showChartData && slide.layout === "chart")
    || (showImage && IMAGE_LAYOUTS.has(slide.layout));
  const closeDock = () => { setShowAI(false); setShowChartData(false); setShowImage(false); setShowNotes(false); };
  const cardMenuNodes = (): MenuNode[] => [
    {
      key: "ai", label: ar ? "تعديل بالذكاء الاصطناعي" : "Edit with AI", icon: I.skills,
      active: showAI, onClick: () => setShowAI((v) => !v),
    },
    {
      key: "notes", label: ar ? "ملاحظات المتحدث" : "Speaker notes", icon: I.doc,
      active: showNotes, onClick: () => setShowNotes((v) => !v),
    },
    // The image entry has to live HERE as well as on the image part, because the
    // part only exists once the card HAS an image: on nine of the ten
    // image-capable layouts an image-less card renders no image node at all, so
    // hanging the only route off a ⋮ that needs one locked the user out of ever
    // adding one — and "Remove image" then unmounted the very handle that would
    // have let them undo it. This is the old bar's "Card image" button, kept.
    ...(IMAGE_LAYOUTS.has(slide.layout) ? [{
      key: "img",
      label: slide.image ? (ar ? "صورة البطاقة" : "Card image") : (ar ? "أضف صورة" : "Add an image"),
      icon: I.gallery, active: showImage, onClick: () => setShowImage((v) => !v),
    } as MenuNode] : []),
    { sep: true, key: "s1" },
    // Spelled the way KbHelp spells it, so the two can't disagree.
    { key: "dup", label: ar ? "تكرار الشريحة" : "Duplicate slide", icon: I.copy, hint: "Ctrl + D", onClick: duplicateSlide },
    {
      key: "up", label: ar ? "تحريك لأعلى" : "Move up", disabled: cur === 0,
      icon: <span className="pst-cmenu-up">{I.chev}</span>, onClick: () => moveSlide(-1),
    },
    {
      key: "down", label: ar ? "تحريك لأسفل" : "Move down", disabled: cur >= deck.slides.length - 1,
      icon: I.chev, onClick: () => moveSlide(1),
    },
    { sep: true, key: "s2" },
    {
      key: "del", label: ar ? "حذف الشريحة" : "Delete slide", icon: I.trash, danger: true,
      disabled: deck.slides.length <= 1, onClick: deleteSlide,
    },
  ];
  const partMenuNodes = (p: SlidePart): MenuNode[] => {
    switch (p.kind) {
      case "field": {
        const noun = FIELD_NOUN[p.field][ar ? 1 : 0];
        return [
          { key: "edit", label: ar ? "تحرير النص" : "Edit text", icon: I.edit, onClick: () => focusField(p.field) },
          { key: "ai", label: ar ? "الذكاء الاصطناعي" : "AI", icon: I.skills, children: aiNodes(noun) },
          { sep: true, key: "s" },
          // Clearing is the one destructive act a text field owns, and it stays
          // undoable through the normal history — mutateDeck's force flag makes
          // it its own step.
          {
            key: "clear", label: ar ? "إفراغ" : "Clear", icon: I.trash, danger: true,
            onClick: () => patchSlide((s) => ({ ...s, [p.field]: "" })),
          },
        ];
      }
      case "bullet": {
        const list = (slide[p.field] as string[] | undefined) || [];
        const apply = (next: string[]) => patchSlide((s) => ({ ...s, [p.field]: next }));
        return [
          { key: "edit", label: ar ? "تحرير النقطة" : "Edit point", icon: I.edit, onClick: () => focusRowLater(p.field, p.i) },
          {
            key: "add", label: ar ? "أضف نقطة بعدها" : "Add point below", icon: I.plus,
            disabled: list.length >= MAX_BULLETS,
            onClick: () => { const b = [...list]; b.splice(p.i + 1, 0, ""); apply(b); focusRowLater(p.field, p.i + 1); },
          },
          { sep: true, key: "s0" },
          ...rowNodes(list, p.i, MAX_BULLETS, apply),
        ];
      }
      case "item": {
        const list = slide.items || [];
        return rowNodes(list, p.i, MAX_ITEMS, (next) => patchSlide((s) => ({ ...s, items: next })));
      }
      case "stat": {
        const list = slide.stats || [];
        return rowNodes(list, p.i, MAX_STATS, (next) => patchSlide((s) => ({ ...s, stats: next })));
      }
      case "image": {
        const hasPrompt = !!(slide.imagePrompt || "").trim();
        return [
          { key: "upload", label: ar ? "رفع صورة" : "Upload image", icon: I.gallery, disabled: imgBusy, onClick: () => cardImgInputRef.current?.click() },
          {
            key: "gen",
            label: slide.image ? (ar ? "إعادة توليد الصورة" : "Regenerate image") : (ar ? "توليد صورة" : "Generate image"),
            icon: I.skills, disabled: imgBusy,
            // With no brief there is nothing to generate FROM, so the panel — the
            // only place to write one — is the honest destination.
            onClick: () => (hasPrompt ? regenImage() : setShowImage(true)),
          },
          { key: "panel", label: ar ? "الوصف والنص البديل…" : "Prompt & alt text…", icon: I.doc, active: showImage, onClick: () => setShowImage((v) => !v) },
          ...(SPLIT_IMAGE_LAYOUTS.has(slide.layout) ? [{
            key: "side",
            label: slide.imageSide === "left" ? (ar ? "الصورة يمينًا" : "Move image right") : (ar ? "الصورة يسارًا" : "Move image left"),
            icon: I.expand,
            onClick: () => setImageSide(slide.imageSide === "left" ? "right" : "left"),
          } as MenuNode] : []),
          { sep: true, key: "s" },
          { key: "rm", label: ar ? "إزالة الصورة" : "Remove image", icon: I.trash, danger: true, disabled: !slide.image || imgBusy, onClick: removeImage },
        ];
      }
      case "chart":
        return [
          { key: "data", label: ar ? "تحرير البيانات" : "Edit data", icon: I.edit, active: showChartData, onClick: () => setShowChartData((v) => !v) },
          {
            key: "type", label: ar ? "نوع الرسم" : "Chart type", icon: I.chart,
            children: (["bar", "column", "line", "area", "pie", "donut"] as const).map((t) => ({
              key: t,
              label: ar
                ? ({ bar: "شريطي", column: "أعمدة", line: "خطي", area: "مساحي", pie: "دائري", donut: "حلقي" } as const)[t]
                : ({ bar: "Bar", column: "Column", line: "Line", area: "Area", pie: "Pie", donut: "Donut" } as const)[t],
              active: (slide.chartType || "bar") === t,
              onClick: () => setChartType(t),
            })),
          },
          { sep: true, key: "s" },
          { key: "ai", label: ar ? "الذكاء الاصطناعي" : "AI", icon: I.skills, children: aiNodes(ar ? "بيانات الرسم" : "chart data") },
        ];
      case "table":
        // The grid already carries its own ± row / ± column controls under the
        // last row, so repeating them here would be two ways to do one thing.
        return [
          { key: "ai", label: ar ? "الذكاء الاصطناعي" : "AI", icon: I.skills, children: aiNodes(ar ? "جدول" : "table") },
        ];
    }
  };

  const layoutGrid = (close: () => void, mode: "change" | "insert") => (
    <div className="pst-pick">
      {LAYOUTS.map((L) => (
        <button key={L.key} type="button" className="pst-pick-cell"
          data-active={mode === "change" && slide.layout === L.key}
          onClick={() => { if (mode === "change") setLayout(L.key); else insertSlide(L.key); close(); }}>
          <span className="pst-pick-frame">
            {/* In "change" mode the tile previews THIS card through the exact
                projection the click will apply (relayout) — the reason the Restyle
                picker feels like Gamma and this one did not: it showed seed copy
                for a decision about the user's own content. "insert" is genuinely
                a new card, so it keeps the placeholder. */}
            {/* The section tile is the only one that prints a numeral, and the
                honest preview is the ordinal the click WOULD produce: "change"
                turns the card at `cur` into a divider (so, the dividers strictly
                before it, +1), "insert" drops a new one after it (the dividers
                through `cur`, +1). "change" steps back to cur-1 because sectionNs
                is inclusive: on a card that is ALREADY a divider, sectionNs[cur]
                counts that card and would preview it one too high. On any other
                layout the two entries are equal, so the step back is free.
                index={1} can no longer stand in for this — it is a fabricated
                position in a 3-slide fiction. */}
            <SlideView slide={mode === "change" ? relayout(slide, L.key) : defaultSlide(L.key)} theme={deck.theme} dir={dir} index={1} total={3}
              sectionN={(mode === "change" ? (cur > 0 ? sectionNs[cur - 1] || 0 : 0) : sectionNs[cur] || 0) + 1} />
          </span>
          <span className="pst-pick-name">{ar ? L.ar : L.en}</span>
        </button>
      ))}
    </div>
  );

  return (
    <div className="pst-page pst-editor-page">
      <SelectionToolbar ar={ar} />
      {cardMenu && (
        <FloatMenu
          x={cardMenu.x} y={cardMenu.y} ar={ar}
          title={cardMenu.part ? partLabel(cardMenu.part, ar) : undefined}
          nodes={cardMenu.part ? partMenuNodes(cardMenu.part) : cardMenuNodes()}
          onClose={() => setCardMenu(null)}
        />
      )}
      <ThemeCatalog open={catalogOpen} current={deck.theme} onPick={(t) => mutateDeck((d) => ({ ...d, theme: t }))} onClose={() => setCatalogOpen(false)} ar={ar} />
      <KbHelp open={kbHelpOpen} onClose={() => setKbHelpOpen(false)} ar={ar} />
      <div className="pst-editor">
        <header className="pst-topbar">
          <div className="pst-tb-left">
            <button type="button" className="pst-icobtn" aria-label={ar ? (building ? "إلغاء" : "رجوع") : "Back"}
              onClick={() => {
                if (building) {
                  // Cancelling a build destroys a PAID generation: the LLM has already
                  // run, so the credit (and every image credit spent so far) is NOT
                  // refunded — that is deliberate on the server. One misclick on the
                  // back arrow at second 80 must therefore never be silent. We confirm
                  // before discarding a few characters of outline text
                  // (confirmDiscardOutline); confirm before this too.
                  if (!window.confirm(ar
                    ? "سيتم إلغاء الإنشاء وفقدان ما تم توليده — ولن تُستردّ الأرصدة المستهلكة. هل تريد المتابعة؟"
                    : "This cancels the build and discards what has been generated. The credits already spent are not refunded. Continue?")) return;
                  genAbortRef.current?.abort(); setGenerating(false); setView("home"); setDeck(null); return;
                }
                // flushSave() is a no-op once doSave has exhausted its retries
                // (saveState "error" leaves saveTimer/savingRef/pendingSaveRef
                // all back at idle — see doSave's terminal catch branch), so
                // this used to discard the edit with no warning next to the
                // red "Unsaved — retry" button sitting 40px to the right of
                // this one. Same one-misclick hazard the cancel-build confirm
                // above exists for.
                if (saveState === "error" && !window.confirm(ar
                  ? "تعذّر حفظ آخر التعديلات. المغادرة الآن ستفقدها. هل تريد المتابعة؟"
                  : "Your last changes couldn't be saved. Leaving now will lose them. Continue anyway?")) return;
                flushSave(); setView("home"); setDeck(null); refreshList();
              }}>
              {ar ? I.arrowR : I.arrowL}
            </button>
            <span className="pst-tb-div" aria-hidden="true" />
            <button type="button" className="pst-icobtn" aria-label={ar ? "تراجع" : "Undo"}
              title={ar ? "تراجع (Ctrl+Z)" : "Undo (Ctrl+Z)"} disabled={building || !canUndo} onClick={undo}>
              {I.undo}
            </button>
            <button type="button" className="pst-icobtn" aria-label={ar ? "إعادة" : "Redo"}
              title={ar ? "إعادة (Ctrl+Shift+Z)" : "Redo (Ctrl+Shift+Z)"} disabled={building || !canRedo} onClick={redo}>
              {I.redo}
            </button>
            <button type="button" className="pst-icobtn pst-kbhelp-btn" aria-label={ar ? "اختصارات لوحة المفاتيح" : "Keyboard shortcuts"}
              title={ar ? "اختصارات لوحة المفاتيح (؟)" : "Keyboard shortcuts (?)"} onClick={() => setKbHelpOpen(true)}>?</button>
            <button type="button" className="pst-icobtn" aria-pressed={focusMode}
              aria-label={ar ? "وضع التركيز" : "Focus mode"}
              title={ar ? "وضع التركيز — إخفاء الشريط والألواح" : "Focus mode — hide the rail and panels"}
              onClick={() => setFocusMode((v) => !v)}>
              {I.sidebar}
            </button>
            <input
              ref={titleInputRef}
              className="pst-title-input"
              value={deck.title}
              dir="auto"
              readOnly={building || aiRewriting}
              aria-label={ar ? "عنوان العرض" : "Deck title"}
              // Mirrors the sanitizer's maxTitleChars=160 cap (decks.go) so a title
              // longer than what the save path will actually store can't be typed
              // in the first place — the truncation case doSave reconciles below
              // then only fires for the empty-title revert, not for length.
              maxLength={160}
              onChange={(e) => mutateDeck((d) => ({ ...d, title: e.target.value }))}
            />
            {!building && saveState === "error" ? (
              <button
                type="button"
                className="pst-save pst-save-err"
                aria-live="polite"
                title={ar ? "لم يُحفظ — اضغط لإعادة المحاولة" : "Unsaved — click to retry"}
                onClick={() => { saveRetries.current = 0; scheduleSave(); flushSave(); }}
              >
                <i className="pst-save-dot" aria-hidden="true" />
                {ar ? "لم يُحفظ — إعادة" : "Unsaved — retry"}
              </button>
            ) : (
              <span className="pst-save" data-state={building ? "saving" : saveState} aria-live="polite">
                <i className="pst-save-dot" aria-hidden="true" />
                {building
                  ? (genPhase === "images" ? (ar ? "نرسم الصور…" : "Painting images…") : genPhase === "saving" ? (ar ? "نحفظ…" : "Saving…") : (ar ? "نكتب عرضك…" : "Writing…"))
                  : saveState === "saving" ? (ar ? "يحفظ…" : "Saving") : (ar ? "محفوظ" : "Saved")}
              </span>
            )}
            {/* The counter stays mounted DURING the build (it used to be hidden), so the
                three-state caption above it gets a determinate companion: "Slide 4 of 12"
                counts the cards that have actually streamed in against the planned total.
                The denominator is the plan (buildTotal); the numerator can never exceed it
                even if the model returns one card more than asked. */}
            {building ? (
              (() => {
                const planned = Math.max(buildTotal, deck.slides.length);
                const madeSoFar = Math.min(deck.slides.length, planned);
                return (
                  <span className="pst-slidepos" aria-live="polite" title={ar ? "تقدّم الإنشاء" : "Build progress"}>
                    {ar ? `شريحة ${madeSoFar} من ${planned}` : `Slide ${madeSoFar} of ${planned}`}
                  </span>
                );
              })()
            ) : (
              <span className="pst-slidepos" aria-live="polite" title={ar ? "الشريحة الحالية" : "Current slide"}>
                {cur + 1} / {deck.slides.length}
              </span>
            )}
          </div>
          <div className="pst-tb-right">
            <button type="button" className="pst-tb-btn pst-agent-btn" data-open={agentOpen} disabled={building}
              title={ar ? "الوكيل" : "Agent"} onClick={() => setAgentOpen((v) => !v)}>
              {I.skills}<span className="pst-tb-lbl">{ar ? "الوكيل" : "Agent"}</span>
            </button>
            <button type="button" className="pst-tb-btn" disabled={building} onClick={() => setPasteOpen(true)}
              title={ar ? "لصق ذكي" : "Smart paste"}>
              {I.plus}<span className="pst-tb-lbl">{ar ? "لصق ذكي" : "Smart paste"}</span>
            </button>
            <button type="button" className="pst-tb-btn" disabled={building} onClick={() => setCatalogOpen(true)}
              title={ar ? "الثيم" : "Theme"}>
              <span className="pst-tb-swatch" style={{ background: THEME_PREVIEW[deck.theme]?.bar }} aria-hidden="true" />
              <span className="pst-tb-lbl">{themeName(deck.theme, ar)}</span>{I.chev}
            </button>
            <Popover
              align="end" prefer="down" label={ar ? "تصدير" : "Export"}
              render={({ toggle, open, triggerProps }) => (
                <button type="button" className="pst-tb-btn" data-open={open} disabled={building || exporting !== ""} onClick={toggle}
                  {...triggerProps} title={ar ? "تصدير" : "Export"}>
                  {exporting !== "" ? <span className="pst-spin" aria-hidden="true" /> : I.download}
                  {/* While the PDF rasterizes, the label becomes the page counter:
                      the same spinner used to sit there for up to half a minute
                      saying nothing at all. Falls back to the plain label for the
                      PPTX export, which has no per-item progress to report. */}
                  <span className="pst-tb-lbl">{exporting === "pdf" && pdfProgress
                    ? (ar ? `شريحة ${pdfProgress.done} من ${pdfProgress.total}` : `Slide ${pdfProgress.done} of ${pdfProgress.total}`)
                    : (ar ? "تصدير" : "Export")}</span>{I.chev}
                </button>
              )}
              panel={(close) => (
                <div className="pst-menu">
                  <button type="button" className="pst-menu-item" disabled={exporting !== ""} onClick={() => { close(); exportPptxClick(); }}>
                    {I.doc}<span>{ar ? "باوربوينت" : "PowerPoint"} <small>.pptx</small></span>
                  </button>
                  <button type="button" className="pst-menu-item" disabled={exporting !== ""} onClick={() => { close(); exportPdfClick(); }}>
                    {I.doc}<span>PDF <small>.pdf</small></span>
                  </button>
                  <button type="button" className="pst-menu-item" onClick={() => { close(); exportMarkdownClick(); }}>
                    {I.doc}<span>{ar ? "ماركداون" : "Markdown"} <small>.md</small></span>
                  </button>
                </div>
              )}
            />
            {/* Cancel sits BESIDE the export trigger rather than replacing it: the
                trigger is disabled mid-export, and repurposing a disabled control
                as the escape hatch is how a user ends up unable to stop a job.
                Only for PDF — the PPTX path has no per-page checkpoint to stop at. */}
            {exporting === "pdf" && (
              <button type="button" className="pst-tb-btn" onClick={() => pdfAbortRef.current?.abort()}
                title={ar ? "إلغاء التصدير" : "Cancel export"}>
                {I.x}<span className="pst-tb-lbl">{ar ? "إلغاء" : "Cancel"}</span>
              </button>
            )}
            <button type="button" className="pst-present-btn" disabled={building} onClick={() => setPresenting(true)}>
              {I.expand}{ar ? "ابدأ العرض" : "Present"}
            </button>
          </div>
        </header>

        {findOpen && (
          <div className="pst-find" role="search">
            <span className="pst-find-ico" aria-hidden="true">{I.search}</span>
            <input className="pst-find-in" value={findText} autoFocus dir="auto" spellCheck={false}
              placeholder={ar ? "بحث…" : "Find…"}
              onChange={(e) => setFindText(e.target.value)}
              // Enter in an autoFocused Find field reads as "find next" in
              // every editor this product competes with — it must not run the
              // deck-wide Replace All (see doReplaceAll's own guard for the
              // case that IS still one keystroke away). There is no find-next
              // to fall through to here yet, so Enter is a no-op; Escape still
              // closes the bar.
              onKeyDown={(e) => { if (e.key === "Escape") setFindOpen(false); }} />
            <span className="pst-find-count">{findText ? findCount : ""}</span>
            <button type="button" className="pst-find-case" data-active={findCase || undefined}
              title={ar ? "مطابقة الحالة" : "Match case"} aria-pressed={findCase} onClick={() => setFindCase((v) => !v)}>Aa</button>
            <span className="pst-find-div" aria-hidden="true" />
            <input className="pst-find-in" value={replaceText} dir="auto" spellCheck={false}
              placeholder={ar ? "استبدال بـ…" : "Replace…"}
              onChange={(e) => setReplaceText(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") doReplaceAll(); else if (e.key === "Escape") setFindOpen(false); }} />
            <button type="button" className="pst-find-btn" disabled={!findText || findCount === 0} onClick={doReplaceAll}>
              {ar ? "استبدال الكل" : "Replace all"}
            </button>
            <button type="button" className="pst-find-x" aria-label={ar ? "إغلاق" : "Close"} onClick={() => setFindOpen(false)}>{I.x}</button>
          </div>
        )}

        <div className="pst-workspace" data-focus={focusMode || undefined}>
          <aside className="pst-rail" aria-label={ar ? "الشرائح" : "Slides"}>
            {/* list / listitem, not a bare stack of buttons: aria-posinset and
                aria-setsize are not in button's supported-attribute set, so the
                position the author wrote on each thumb was discarded by every
                browser (and flagged by axe's aria-allowed-attr) — the rail is the
                primary orientation control for a 40-card deck and conveyed neither
                count nor position. The roles go on the existing divs rather than
                switching to ul/li so the (class-based) rail CSS is untouched, and
                listbox/option is deliberately avoided: an option's children are
                presentational, which would swallow each card's "…" menu button.
                The rail is a horizontal strip on mobile, so no aria-orientation. */}
            <div className="pst-rail-scroll" role="list">
              {deck.slides.map((s, i) => (
                // aiRewriting joins `building` on the reorder handlers: the drop is
                // refused by aiEditBlocked() anyway, but a card that lifts, moves and
                // then snaps back with a toast is a worse way to learn the deck is
                // locked than one that never lifts. Selection (the thumb button) and
                // the ⋮ menu stay live — reading and navigating are not editing.
                <div key={slideKey(s)} className="pst-thumb-wrap" data-idx={i}
                  role="listitem" aria-setsize={deck.slides.length} aria-posinset={i + 1}
                  data-dragging={dragIdx === i || undefined} data-drop={overIdx === i && dragIdx !== i || undefined}
                  draggable={!building && !aiRewriting} onDragStart={building || aiRewriting ? undefined : onThumbDragStart(i)} onDragOver={building || aiRewriting ? undefined : onThumbDragOver(i)}
                  onDrop={building || aiRewriting ? undefined : onThumbDrop(i)} onDragEnd={building ? undefined : onThumbDragEnd}
                  onPointerDown={building || aiRewriting ? undefined : onThumbPointerDown(i)}
                  onContextMenu={building ? undefined : (e) => openCardMenu(e, i)}>
                  {/* The one handler on this wrap that wasn't gated on `building`.
                      Clicking back to card 2 mid-build moves `cur`, and the canvas
                      renders nothing past `cur` while building — so every finished
                      card below vanished, buildK reset, and the whole tail re-typed
                      at ~3s a card while the rail still listed them. The UI
                      contradicted itself and looked like it had destroyed work. */}
                  <button type="button" className="pst-thumb" data-active={i === cur} onClick={building ? undefined : () => setCur(i)}
                    aria-label={`${ar ? "شريحة" : "Slide"} ${i + 1}`} aria-current={i === cur || undefined}>
                    <span className="pst-thumb-n">{i + 1}</span>
                    <span className="pst-thumb-frame">
                      {/* animate={false}: a rail thumb is a SNAPSHOT, and every
                          chart keyframe pins its from-state, so an entrance
                          played at 146px either finishes before anyone looks or
                          — under content-visibility:auto, which skips the thumb
                          until it scrolls near the viewport — starts over from a
                          blank chart every time the rail is scrolled past. */}
                      <ThumbSlide slide={s} theme={deck.theme} dir={dir} index={i} total={deck.slides.length} sectionN={sectionNs[i]} animate={false} />
                    </span>
                  </button>
                  {!building && (
                    <button type="button" className="pst-thumb-menu" aria-label={ar ? "خيارات الشريحة" : "Slide options"}
                      onClick={(e) => openCardMenu(e, i)}>{I.dotsV}</button>
                  )}
                </div>
              ))}
              {/* Terminal drop target. Dropping ONTO card i inserts BEFORE it, so
                  `dest = from < i ? i - 1 : i` can never resolve to the last index:
                  the final position was unreachable by drag in both the mouse and
                  the touch path (which reads the same data-idx off .pst-thumb-wrap).
                  It only exists while a drag is in flight, so the rail's resting
                  layout is untouched, and it borrows .pst-thumb-wrap purely for the
                  drop indicator both paths already paint.
                  A fixed height reads as a thin insertion gap in the desktop VERTICAL
                  rail, but presentation.css turns the rail into a horizontal row under
                  its ≤1040px breakpoint — there the same inline height pins the target
                  to a short band at the row's top edge (a definite size on the cross
                  axis suppresses flex's stretch), leaving only a sliver reachable by a
                  dragged finger. Match whichever axis the stylesheet is actually
                  scrolling: thin on the cross axis, full-length on the other. */}
              {dragIdx !== null && !building && (
                <div className="pst-thumb-wrap" data-idx={deck.slides.length} aria-hidden="true"
                  style={mobileRail ? { width: 14 } : { height: 14 }}
                  data-drop={overIdx === deck.slides.length || undefined}
                  onDragOver={onThumbDragOver(deck.slides.length)}
                  onDrop={onThumbDrop(deck.slides.length)} />
              )}
              {building && deck.slides.length === 0 && (
                <div className="pst-thumb-wrap" aria-hidden="true">
                  <span className="pst-thumb pst-thumb-skel"><span className="pst-spin" /></span>
                </div>
              )}
            </div>
            {!building && (
              <Popover
                title={ar ? "أضف شريحة" : "Add a slide"}
                align="start" prefer="up" panelClass="pst-pick-pop"
                render={({ toggle, open, triggerProps }) => (
                  <button type="button" className="pst-add-slide" data-open={open} onClick={toggle} {...triggerProps}>
                    {I.plus}{ar ? "أضف شريحة" : "Add slide"}
                  </button>
                )}
                panel={(close) => layoutGrid(close, "insert")}
              />
            )}
          </aside>

          {/* section, not main: AppShell already wraps every page in <main
              className="main app-main">, so this was a SECOND, nested main —
              axe's landmark-no-duplicate-main / landmark-unique, and a landmark
              rotor (the orientation mechanism experienced screen-reader users
              live in) with two identical "main" entries. Labelled so it is still
              a first-class stop in that rotor. */}
          <section className="pst-canvas" data-building={building || undefined} aria-label={ar ? "لوحة الشرائح" : "Slide canvas"}>
            {/* The dock is now the PANELS ONLY. The permanent bar that used to
                sit here — layout, restyle, style, duplicate, AI, chart, image,
                notes, delete, all nine visible above every card at all times —
                is gone: those actions moved onto the card's own hover ⋮ (the
                card rail below) and onto each part's ⋮ (SlidePartRail), so the
                canvas shows chrome only for the thing under the pointer.
                Rendered at all only when something is open, so an untouched
                canvas has no reserved strip above it. */}
            {dockOpen && !building && (
            <div className="pst-actionbar-dock">
              <button type="button" className="pst-dock-x" onClick={closeDock}
                title={ar ? "إغلاق" : "Close"} aria-label={ar ? "إغلاق اللوحة" : "Close panel"}>{I.x}</button>
              {showAI && (
                <div className="pst-aipanel">
                  <div className="pst-aicmds">
                    {PER_CARD_AI.map((c) => (
                      <button key={c.en} type="button" className="pst-aicmd" disabled={regenBusy}
                        onClick={() => regenSlide(c.instr)}>
                        {ar ? c.ar : c.en}
                      </button>
                    ))}
                    <button type="button" className="pst-aicmd" disabled={regenBusy}
                      onClick={() => regenSlide(deckRtl
                        ? "Translate all of this card's text from Arabic to natural English, keeping the layout, numbers and bold markers."
                        : "Translate all of this card's text to natural Modern Standard Arabic, keeping the layout, numbers and bold markers.")}>
                      {deckRtl ? "ترجم إلى الإنجليزية" : (ar ? "ترجم إلى العربية" : "Translate to Arabic")}
                    </button>
                  </div>
                  <div className="pst-aibar">
                    <span className="pst-aibar-spark" aria-hidden="true">{I.skills}</span>
                    <input
                      className="pst-aibar-input"
                      value={regenText}
                      onChange={(e) => setRegenText(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") regenSlide(); }}
                      placeholder={ar ? "أو اكتب تعليمة مخصّصة لهذه البطاقة…" : "Or type a custom instruction for this card…"}
                      dir="auto"
                      autoFocus
                    />
                    <button type="button" className="pst-aibar-send" disabled={regenBusy}
                      aria-label={ar ? "تطبيق" : "Apply"} onClick={() => regenSlide()}>
                      {regenBusy ? <span className="pst-spin" aria-hidden="true" /> : I.send}
                    </button>
                  </div>
                </div>
              )}

              {showChartData && slide.layout === "chart" && (
                <div className="pst-chartedit">
                  <div className="pst-chartedit-types">
                    {(["bar", "column", "line", "area", "pie", "donut"] as const).map((t) => {
                      const L: Record<string, [string, string]> = { bar: ["Bar", "شريطي"], column: ["Column", "أعمدة"], line: ["Line", "خطي"], area: ["Area", "مساحي"], pie: ["Pie", "دائري"], donut: ["Donut", "حلقي"] };
                      return (
                        <button key={t} type="button" className="pst-ctype" data-active={(slide.chartType || "bar") === t || undefined}
                          onClick={() => setChartType(t)}>{ar ? L[t][1] : L[t][0]}</button>
                      );
                    })}
                  </div>
                  <div className="pst-chartgrid">
                    {(slide.chartData || []).map((dp, i) => (
                      <div key={i} className="pst-chartrow">
                        {/* maxLength mirrors chartLabelCapSave (decks.go): a category
                            label is short enough that ordinary typing reaches 40, and
                            past it the save cut the tail and still answered 200. */}
                        <input className="pst-chartcell" value={dp.label || ""} dir="auto" maxLength={CHART_LABEL_CAP} placeholder={ar ? "التسمية" : "Label"}
                          onChange={(e) => setChartCell(i, "label", e.target.value)} />
                        <input className="pst-chartcell num" type="number" value={dp.value ?? ""} placeholder="0"
                          onChange={(e) => setChartCell(i, "value", e.target.value)} />
                        {/* The unit had no editor at all: it is briefed to the model,
                            capped on both save paths, drawn by DeckChart and written to
                            the PPTX — and addChartRow, which copies cd[0]?.unit onto
                            every new row, was its only writer. A model that puts "%" on
                            a revenue series was therefore uncorrectable except by
                            spending an AI credit. maxLength is maxUnitChars; the field
                            must be clearable, hence the undefined in setChartCell.
                            The inline flex basis is a BRIDGE, like the .pst-chartadd
                            dim below: .pst-chartcell is flex: 1 1 auto, so without it a
                            4-character field claims the same width as the label. Delete
                            it when a .pst-chartcell.unit rule lands next to .num's; the
                            `unit` class matches no rule today and is here only so that
                            selector has something to hook, the way `num` already does. */}
                        <input className="pst-chartcell unit" style={{ flex: "0 0 62px" }} value={dp.unit || ""} dir="auto" maxLength={CHART_UNIT_CAP}
                          placeholder={ar ? "وحدة" : "Unit"} aria-label={ar ? "وحدة القياس" : "Unit"}
                          onChange={(e) => setChartCell(i, "unit", e.target.value)} />
                        {/* Floor of 2, not 1: sanitizeSlides (decks.go) DROPS THE WHOLE
                            SLIDE when a chart is left with fewer than 2 points — and
                            answers 200, so the user loses the card with no error and no
                            undo. The client must never be able to drive the deck below
                            the server's floor. */}
                        <button type="button" className="pst-chartdel" disabled={(slide.chartData || []).length <= 2}
                          aria-label={ar ? "حذف الصف" : "Delete row"} onClick={() => removeChartRow(i)}>{I.trash}</button>
                      </div>
                    ))}
                    {/* Ceiling of 8, the mirror of the floor of 2 above:
                        sanitizeSlides truncates chartData to 8 on BOTH paths
                        (decks.go) and answers 200, so a 9th row is typed,
                        autosaved and gone on the next reload with no error.
                        This guards ENTRY only — there is deliberately no
                        client-side slice of chartData anywhere, so a deck that
                        somehow already holds more renders and edits in full and
                        the user can still delete down. Growing past the server's
                        cap is the only thing refused.
                        The inline dim is a BRIDGE: presentation.css has no
                        `.pst-chartadd:disabled` rule and its `:hover` is not
                        qualified with :not(:disabled), so without this the
                        refused button still lit orange under the cursor. Delete
                        it the moment those two rules land beside
                        .pst-chartdel's. */}
                    <button type="button" className="pst-chartadd" disabled={(slide.chartData || []).length >= MAX_CHART_POINTS}
                      style={(slide.chartData || []).length >= MAX_CHART_POINTS ? { opacity: 0.4, cursor: "default", pointerEvents: "none" } : undefined}
                      onClick={addChartRow}>{I.plus}{ar ? "أضف صفًّا" : "Add row"}</button>
                  </div>
                </div>
              )}

              {showImage && IMAGE_LAYOUTS.has(slide.layout) && (
                <div className="pst-imgpanel">
                  {/* maxLength mirrors the sanitizer's 320-char cap on ImagePrompt,
                      same contract as the alt box below: the field must not be able
                      to hold a value the save silently shortens. */}
                  <textarea className="pst-img-prompt" value={slide.imagePrompt || ""} dir="auto" disabled={imgBusy || aiRewriting} maxLength={320}
                    onChange={(e) => setImagePrompt(e.target.value)}
                    placeholder={ar ? "صف الصورة التي تريدها لهذه البطاقة…" : "Describe the image you want for this card…"} />
                  {/* Alt text. Only once the card HAS an image — on an empty well
                      it would be a field describing nothing. Reuses .pst-img-prompt
                      (the panel's one field style, as the notes writer does) with a
                      2-row box, because alt is one clause, not a brief. maxLength
                      mirrors the sanitizer's 160-char cap so the box cannot hold a
                      value the save silently shortens; no existing deck can exceed
                      it, since the server capped it on the way in. */}
                  {slide.image && (
                    <textarea className="pst-img-prompt" rows={2} style={{ minHeight: 44 }} value={slide.alt || ""} dir="auto" maxLength={160} disabled={imgBusy || aiRewriting}
                      aria-label={ar ? "النص البديل للصورة" : "Image alt text"}
                      onChange={(e) => setAlt(e.target.value)}
                      placeholder={ar ? "وصف قصير للصورة لقارئات الشاشة…" : "A short description of the image, for screen readers…"} />
                  )}
                  <div className="pst-img-actions">
                    {/* Upload sits FIRST: it's the free, instant path, and the
                        generate button beside it is the paid one. The input is
                        hidden and driven by the button so the control matches the
                        two next to it; pst-img-remove is its neutral base style and
                        pst-img-upload the hook for a dedicated one. */}
                    <button type="button" className="pst-img-remove pst-img-upload" disabled={imgBusy}
                      onClick={() => cardImgInputRef.current?.click()}>
                      {I.plus}{ar ? "رفع صورة" : "Upload"}
                    </button>
                    {/* Side toggle — only for the layouts that actually lay the
                        image out in a column (SPLIT_IMAGE_LAYOUTS); on a hero or
                        image-focus card the field means nothing. It labels the
                        DESTINATION rather than the current state, so it needs no
                        pressed styling to be unambiguous. */}
                    {SPLIT_IMAGE_LAYOUTS.has(slide.layout) && (
                      <button type="button" className="pst-img-remove" disabled={imgBusy}
                        title={ar ? "جانب الصورة" : "Image side"}
                        onClick={() => setImageSide(slide.imageSide === "left" ? "right" : "left")}>
                        {slide.imageSide === "left" ? (ar ? "الصورة يمينًا" : "Image right") : (ar ? "الصورة يسارًا" : "Image left")}
                      </button>
                    )}
                    {slide.image && (
                      <button type="button" className="pst-img-remove" disabled={imgBusy} onClick={removeImage}>{I.trash}{ar ? "إزالة" : "Remove"}</button>
                    )}
                    <button type="button" className="pst-img-gen" disabled={imgBusy || !(slide.imagePrompt || "").trim()} onClick={regenImage}>
                      {imgBusy ? <span className="pst-spin" aria-hidden="true" /> : I.gallery}{slide.image ? (ar ? "إعادة التوليد" : "Regenerate") : (ar ? "توليد صورة" : "Generate")}
                    </button>
                  </div>
                </div>
              )}

              {/* Speaker notes writer. Deliberately reuses the image panel's shell
                  (.pst-imgpanel / .pst-img-prompt): same dock, same width, same
                  textarea treatment — a notes-specific skin would only duplicate it.
                  Committed on change (not blur) like the image prompt, so the normal
                  debounced autosave carries it.
                  maxLength mirrors the sanitizer's 600-rune cap on Notes (identical
                  on the generate and the save path — there is no notesCapSave), the
                  same contract the alt box states. Without it the box happily held a
                  full presenter script that the PUT sheared mid-word, and nothing
                  told anyone: slidesShrank is array-length-only so the echo is never
                  adopted, and present mode reads the client's copy all session — the
                  truncation surfaced on stage. If the save-path cap is ever raised
                  (the split this file uses for every other prose field), raise this
                  number with it. */}
              {showNotes && (
                <div className="pst-imgpanel">
                  <textarea className="pst-img-prompt" value={slide.notes || ""} dir="auto" maxLength={600} disabled={aiRewriting}
                    aria-label={ar ? "ملاحظات المتحدث" : "Speaker notes"}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={ar ? "ملاحظات المتحدث لهذه البطاقة — تظهر في وضع العرض (N) وتُصدَّر مع الملف…" : "Speaker notes for this card — shown in present mode (N) and carried into the export…"} />
                </div>
              )}

            </div>
            )}

            {deck.slides.map((s, i) => {
              if (building && i > cur) return null; // while building, only show cards typed so far
              const buildActive = building && i === cur;
              const display = buildActive && buildK < slideWordCount(s) ? revealSlide(s, buildK) : s;
              // A dropped file only means something on the card being edited, and
              // only on a layout that actually paints an image — IMAGE_LAYOUTS is
              // the same gate the image panel uses, so a drop can never write a
              // slide.image that nothing renders (an invisible, billed asset).
              const canDropImg = !building && i === cur && IMAGE_LAYOUTS.has(s.layout);
              return (
                <div className="pst-stage-wrap" data-idx={i} key={building ? "b" + i : slideKey(s)} ref={i === cur ? activeStageRef : null}>
                  {/* The card rail — Gamma's three buttons at the card's top
                      corner, revealed on hover (or whenever one of them is open,
                      so the rail cannot vanish out from under the panel it
                      spawned). It is a child of .pst-stage-wrap and NOT of
                      .pst-stage, which is overflow:hidden — a Popover panel
                      mounted inside the stage would be clipped by the card. */}
                  {/* dir={dir} on the rail is load-bearing: inset-inline-start
                      would otherwise resolve against the UI language while the
                      part handle's placement math resolves against the DECK's, so
                      an Arabic deck in an English UI put the rail and a full-bleed
                      image's handle in the same corner, on top of each other. */}
                  {!building && i === cur && (
                    <div className="pst-cardrail" dir={dir} data-open={(showAI || showImage || showNotes || showChartData || (cardMenu !== null && cardMenu.part === null)) || undefined}>
                      <button type="button" className="pst-cr-btn" aria-haspopup="menu"
                        title={ar ? "خيارات الشريحة" : "Slide options"} aria-label={ar ? "خيارات الشريحة" : "Slide options"}
                        onClick={(e) => openCardMenu(e, i)}>
                        {I.dotsV}
                      </button>
                      <Popover
                        title={ar ? "تخطيط الشريحة" : "Slide layout"}
                        align="start" prefer="down" noFlip panelClass="pst-pick-pop"
                        render={({ toggle, open, triggerProps }) => (
                          <button type="button" className="pst-cr-btn" data-open={open} onClick={toggle}
                            {...triggerProps} title={ar ? curMeta.ar : curMeta.en} aria-label={ar ? "تخطيط الشريحة" : "Slide layout"}>
                            <span className="pst-cr-glyph" aria-hidden="true">{blockIcon(curMeta.key)}</span>{I.chev}
                          </button>
                        )}
                        panel={(close) => layoutGrid(close, "change")}
                      />
                      {/* Restyle keeps its own button rather than becoming a list
                          of variant NAMES inside the ⋮: this picker previews each
                          variant with the card's own content, and a name like
                          "Leaf boxes" decides nothing on its own. Hidden entirely
                          on the layouts that have no variants. */}
                      {curVariants.length > 0 && (
                        <Popover
                          title={ar ? "إعادة التنسيق" : "Restyle"}
                          align="start" prefer="down" noFlip panelClass="pst-pick-pop"
                          render={({ toggle, open, triggerProps }) => (
                            <button type="button" className="pst-cr-btn" data-open={open} onClick={toggle}
                              {...triggerProps} title={ar ? "إعادة التنسيق" : "Restyle"} aria-label={ar ? "إعادة التنسيق" : "Restyle"}>
                              <span className="pst-cr-glyph" aria-hidden="true">{I.regen}</span>{I.chev}
                            </button>
                          )}
                          panel={(close) => restyleGrid(close)}
                        />
                      )}
                      <Popover
                        title={ar ? "تنسيق البطاقة" : "Card style"}
                        align="start" prefer="down" noFlip panelClass="pst-cardstyle-pop"
                        render={({ toggle, open, triggerProps }) => (
                          <button type="button" className="pst-cr-btn" data-open={open} onClick={toggle}
                            {...triggerProps} title={ar ? "تنسيق البطاقة" : "Card style"} aria-label={ar ? "تنسيق البطاقة" : "Card style"}>
                            <span className="pst-cr-paint" aria-hidden="true" style={slide.cardColor ? { background: slide.cardColor } : undefined} />{I.chev}
                          </button>
                        )}
                        panel={() => cardStyleGrid()}
                      />
                    </div>
                  )}
                  <div
                    className="pst-stage"
                    data-active={i === cur || undefined}
                    data-building={building || undefined}
                    data-dropping={(canDropImg && imgDropping) || undefined}
                    role="group"
                    aria-label={ar ? `الشريحة ${i + 1}` : `Slide ${i + 1}`}
                    onClick={!building && i !== cur ? () => setCur(i) : undefined}
                    // Files only. The filmstrip's own reorder is HTML5 drag-and-drop
                    // too, so without this type check dragging a thumbnail across
                    // the canvas would light the card up as a drop target and then
                    // silently swallow the drop.
                    onDragOver={canDropImg ? (e) => {
                      if (!Array.from(e.dataTransfer.types).includes("Files")) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "copy";
                      setImgDropping(true);
                    } : undefined}
                    // dragleave fires on every child boundary crossed inside the
                    // stage; only a leave that actually exits the stage counts.
                    onDragLeave={canDropImg ? (e) => {
                      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                      setImgDropping(false);
                    } : undefined}
                    onDrop={canDropImg ? (e) => {
                      if (!Array.from(e.dataTransfer.types).includes("Files")) return;
                      e.preventDefault();
                      setImgDropping(false);
                      const f = e.dataTransfer.files?.[0];
                      // uploadCardImage rejects non-images with its own toast and
                      // targets `cur`, which is this card by construction.
                      if (f) void uploadCardImage(f);
                    } : undefined}
                  >
                    {/* ONE component type for every card on the canvas, active or
                        not. `onEdit` is what makes a card editable, and it is a
                        prop — so the active card gets one and the rest get
                        undefined, which also keeps them memoized (they re-render
                        on nothing) and shows the build skeleton via imgPending.
                        Branching on the ELEMENT TYPE instead (SlideView here,
                        React.memo(SlideView) there) made React unmount and remount
                        two entire slide subtrees — every ResizeObserver, every
                        MutationObserver, every measured fit — on each arrow key.
                        The active card re-renders per keystroke either way. */}
                    <ThumbSlide
                      slide={i === cur ? display : s}
                      theme={deck.theme}
                      dir={dir}
                      index={i}
                      total={deck.slides.length}
                      // A primitive, and identical across renders unless the deck
                      // gained or lost a divider — so it costs the memoized
                      // thumbnails nothing.
                      sectionN={sectionNs[i]}
                      imgPending={building}
                      // buildActive === building && i === cur — the ONE card
                      // being revealed. Was `building`, which turned auto-fit off
                      // deck-wide for the whole build.
                      typing={buildActive}
                      // aiRewriting joins `building` here: an AI op that is about to
                      // replace this card must not be racing the user typing into it.
                      onEdit={i !== cur || building || aiRewriting ? undefined : (patch) => mutateDeck((d) => {
                        const slides = [...d.slides];
                        slides[i] = { ...slides[i], ...patch };
                        return { ...d, slides };
                      })}
                      // Given ONLY to the card being edited — like onEdit — so the
                      // memoized thumbnails don't take a fresh closure each render.
                      onImagePanel={i !== cur || building || aiRewriting ? undefined : () => setShowImage(true)}
                      // Same rule, and a setState function is identity-stable, so
                      // handing it over costs the thumbnails nothing.
                      onOverflow={i !== cur || building ? undefined : setStageFit}
                    />
                    {/* Every part of the card gets its own ⋮ here. A direct child
                        of .pst-stage on purpose: it measures against that box, and
                        it must sit OUTSIDE .dk-fit so the handle stays full size
                        over a card the auto-fitter has scaled down. Mounted for the
                        card being edited only — the same rule onEdit follows, so
                        thumbnails and previews carry no listeners. */}
                    {/* The card image picker. It USED to live inside the image
                        panel, next to the one button that opened it — but the
                        part menu's "Upload image" now fires it from outside, and
                        with the panel closed (the normal case, and the only case
                        on a card with no image) the ref was null and the click
                        was silently swallowed. Mounted with the stage instead, so
                        it exists whenever there is a card to upload to. */}
                    {!building && i === cur && (
                      <input ref={cardImgInputRef} type="file" accept="image/*" hidden
                        aria-label={ar ? "رفع صورة للبطاقة" : "Upload a card image"}
                        onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadCardImage(f); }} />
                    )}
                    {!building && i === cur && (
                      <SlidePartRail ar={ar} dir={dir}
                        pinned={cardMenu?.part ?? null}
                        onOpen={openPartMenu} />
                    )}
                    {/* The other half of the auto-grow trade: the editing stage
                        never clips, so it also never SHOWS that the card will be
                        shrunk everywhere else. pointer-events:none in the CSS —
                        it reports on the slide, it does not edit it.
                        stageFit is the RAW requirement, not the applied scale, so
                        this chip can finally distinguish the two outcomes. Above
                        FIT_FLOOR the fitter applies exactly stageFit and the card
                        is merely smaller. BELOW it the fitter stops at the floor
                        and .dk-slide's overflow:hidden eats the rest — the card is
                        CUT, and saying "will scale to 55%" there was true about the
                        transform and a lie about what the user will see. The card
                        paints at natural×FIT_FLOOR, the frame holds avail =
                        natural×raw, so the VISIBLE share is raw/FIT_FLOOR and the
                        cut share is 1 − raw/FIT_FLOOR: at raw 0.36, ~35% of the
                        card is off-frame.
                        Now that the fit runs --dk-fit FIRST, this reads
                        CONSERVATIVE rather than exact: the type absorbs down to
                        FIT_VAR_FLOOR (and re-wrap gives more back) before the
                        transform starts, so the real clip threshold is nearer
                        raw ≈ FIT_VAR_FLOOR × FIT_FLOOR ≈ 0.33 on a wide stage —
                        cards between there and 0.55 are warned as CUT and will in
                        fact fit. Deliberately left over-warning instead of guessed
                        at: the honest number is the residual AFTER the type stage,
                        which only the fitted card measures and this card is the one
                        card that never runs the stage. Wiring it out through
                        onOverflow is the fix, and it is a change to the contract
                        this callback has with three other surfaces. */}
                    {i === cur && !building && stageFit < 1 && (
                      <span className="pst-stage-overflow" data-clipped={stageFit < FIT_FLOOR || undefined}>
                        {stageFit < FIT_FLOOR
                          ? (ar
                            ? `المحتوى يتجاوز الشريحة — سيُقتطع نحو ${Math.round((1 - stageFit / FIT_FLOOR) * 100)}٪ منه عند العرض. اختصر الشريحة.`
                            : `Content will be CUT OFF when presented — about ${Math.round((1 - stageFit / FIT_FLOOR) * 100)}% of this card won't fit. Shorten it.`)
                          : (ar
                            ? `المحتوى يتجاوز الشريحة — سيُصغَّر إلى ${Math.round(stageFit * 100)}٪ عند العرض`
                            : `Content exceeds the slide — will scale to ${Math.round(stageFit * 100)}% when presented`)}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </section>

          <aside className="pst-dock" aria-label={ar ? "إدراج" : "Insert"} style={building ? { display: "none" } : undefined}>
            {INSERT_CATEGORIES.map((cat) => (
              <Popover
                key={cat.key}
                placement="left-start"
                panelClass="pst-ins-pop"
                label={ar ? cat.ar : cat.en}
                render={({ toggle, open, triggerProps }) => (
                  <button type="button" className="pst-dock-cat" data-open={open} {...triggerProps}
                    title={ar ? cat.ar : cat.en} aria-label={ar ? cat.ar : cat.en} onClick={toggle}>
                    {CAT_ICONS[cat.key]}
                    <span className="pst-dock-lbl">{ar ? cat.ar : cat.en}</span>
                  </button>
                )}
                panel={(close) => (
                  <InsertPanel cat={cat} ar={ar} onPick={(l, variant) => { insertSlide(l, variant); close(); }} />
                )}
              />
            ))}
          </aside>
        </div>
      </div>

      {agentOpen && (
        <aside ref={agentRef} className="pst-agent" role="dialog" aria-label={ar ? "وكيل الذكاء للعرض كله" : "Whole-deck AI agent"}>
          <div className="pst-agent-head">
            <span className="pst-agent-spark" aria-hidden="true">{I.skills}</span>
            <strong>{ar ? "وكيل الذكاء" : "Agent"}</strong>
            <span className="pst-agent-sub">{ar ? "حرّر العرض كله" : "Edit all cards"}</span>
            <button type="button" className="pst-agent-x" aria-label={ar ? "إغلاق" : "Close"} onClick={() => setAgentOpen(false)}>{I.x}</button>
          </div>
          <div className="pst-agent-log">
            {agentLog.length === 0 ? (
              <p className="pst-agent-hint">{ar
                ? "اطلب مني تعديل أو إضافة أو إعادة تصميم أي شيء عبر العرض كله — أو جرّب اختصارًا بالأسفل."
                : "Ask me to edit, add, or restyle anything across the whole deck — or try a quick edit below."}</p>
            ) : agentLog.map((m, i) => (
              <div key={i} className="pst-agent-msg" data-role={m.role}>{m.text}</div>
            ))}
          </div>
          <div className="pst-agent-quick">
            {QUICK_EDITS.map((q) => (
              <button key={q.en} type="button" className="pst-agent-chip" disabled={agentBusy} onClick={() => runAgent(q.instr)}>
                {ar ? q.ar : q.en}
              </button>
            ))}
          </div>
          <div className="pst-agent-input">
            <input
              value={agentText}
              onChange={(e) => setAgentText(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") runAgent(agentText); }}
              placeholder={ar ? "اطلب تعديلًا أو إنشاءً أو إعادة تصميم…" : "Ask to edit, create, or restyle…"}
              dir="auto"
              disabled={agentBusy}
            />
            <button type="button" className="pst-aibar-send" disabled={agentBusy || !agentText.trim()}
              aria-label={ar ? "إرسال" : "Send"} onClick={() => runAgent(agentText)}>
              {agentBusy ? <span className="pst-spin" aria-hidden="true" /> : I.send}
            </button>
          </div>
        </aside>
      )}

      {pasteOpen && createPortal(
        <div className="pst-paste-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget && !pasteBusy) setPasteOpen(false); }}>
          <div ref={pasteRef} className="pst-paste" role="dialog" aria-modal="true" aria-label={ar ? "لصق ذكي" : "Smart paste"}>
            <div className="pst-paste-head">
              <strong>{ar ? "لصق ذكي" : "Smart paste"}</strong>
              <span>{ar ? "الصق نصًّا أو ملاحظات وسأبنيها بطاقات منظَّمة" : "Paste text or notes — I'll build organised cards"}</span>
              <button type="button" className="pst-paste-x" aria-label={ar ? "إغلاق" : "Close"} disabled={pasteBusy} onClick={() => setPasteOpen(false)}>{I.x}</button>
            </div>
            <textarea className="pst-paste-ta" value={pasteText} onChange={(e) => setPasteText(e.target.value)} autoFocus dir="auto"
              placeholder={ar ? "الصق هنا نصًّا طويلًا أو ملاحظات اجتماع…" : "Paste a wall of text or meeting notes here…"} disabled={pasteBusy} />
            <div className="pst-paste-foot">
              <span className="pst-paste-count">{pasteText.trim().length} {ar ? "حرف" : "chars"}</span>
              <button type="button" className="pst-paste-go" disabled={pasteBusy || pasteText.trim().length < 20} onClick={runFromText}>
                {pasteBusy ? <span className="pst-spin" aria-hidden="true" /> : I.skills}{ar ? "ابنِ البطاقات" : "Build cards"}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {presenting && deck && typeof document !== "undefined" && createPortal((
        <div ref={presentRef} tabIndex={-1} className="pst-present" dir={dir} lang={deckRtl ? "ar" : "en"} role="dialog" aria-modal="true" aria-label={ar ? "وضع العرض" : "Present mode"}
          // Swipe to navigate, mirrored on the DECK's direction exactly as the tap
          // zones are. Gated to non-mouse pointers that start on a tap zone, so the
          // desktop click path and every HUD control behave exactly as before.
          onPointerDown={(e) => {
            if (e.pointerType === "mouse" || !(e.target as HTMLElement).closest?.(".pst-present-zone")) return;
            swipeRef.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
          }}
          onPointerUp={(e) => {
            const s = swipeRef.current;
            swipeRef.current = null;
            if (!s || s.id !== e.pointerId) return;
            const dx = e.clientX - s.x, dy = e.clientY - s.y;
            // Horizontal intent only: a mostly-vertical drag is a scroll attempt or
            // the notes panel being pulled at, never a slide change.
            if (Math.abs(dx) < 50 || Math.abs(dx) <= Math.abs(dy)) return;
            swipedAt.current = Date.now();
            const fwd = deckRtl ? dx > 0 : dx < 0;
            setCur((c) => (fwd ? Math.min(c + 1, deck.slides.length - 1) : Math.max(c - 1, 0)));
          }}
          onPointerCancel={() => { swipeRef.current = null; }}>
          {/* The stage IS the live region: advancing must announce the card's content,
              not just renumber it. The HUD's "4 / 13" counter was the only polite
              region before, so a screen-reader user heard the position and never the
              slide. Marked on the existing stage rather than a new wrapper so the
              grid/container-query layout is untouched. */}
          <div className="pst-present-stage" role="region" aria-live="polite" aria-atomic="true"
            aria-label={ar ? "الشريحة الحالية" : "Current slide"}>
            <SlideView key={cur} slide={deck.slides[cur]} theme={deck.theme} dir={dir} index={cur} total={deck.slides.length} sectionN={sectionNs[cur]} />
          </div>
          {/* click zones: a third on one side goes back, the rest advances (mirrored for RTL decks).
              Each control blurs itself after acting: a present-mode button that keeps
              focus turns the next Space into both an advance and a re-activation. */}
          {/* A touch that ended in a swipe has already navigated (see onPointerUp
              above) and still synthesizes a click on the zone it started over —
              which would move a second card. 400ms covers the synthesized click
              without ever catching a deliberate follow-up tap. */}
          <button type="button" className="pst-present-zone z-left" aria-label={deckRtl ? (ar ? "التالي" : "Next") : (ar ? "السابق" : "Previous")}
            onClick={(e) => { e.currentTarget.blur(); if (Date.now() - swipedAt.current < 400) return; setCur((c) => deckRtl ? Math.min(c + 1, deck.slides.length - 1) : Math.max(c - 1, 0)); }} />
          <button type="button" className="pst-present-zone z-right" aria-label={deckRtl ? (ar ? "السابق" : "Previous") : (ar ? "التالي" : "Next")}
            onClick={(e) => { e.currentTarget.blur(); if (Date.now() - swipedAt.current < 400) return; setCur((c) => deckRtl ? Math.max(c - 1, 0) : Math.min(c + 1, deck.slides.length - 1)); }} />
          {presenterNotes && (
            <div className="pst-present-notes" dir="auto">
              <div className="pst-present-notes-col">
                <span className="pst-present-notes-h">{ar ? "ملاحظات المتحدث" : "Speaker notes"}</span>
                <p>{deck.slides[cur].notes || (ar ? "لا ملاحظات لهذه الشريحة." : "No notes for this slide.")}</p>
              </div>
              {deck.slides[cur + 1] && (
                <div className="pst-present-notes-col next">
                  <span className="pst-present-notes-h">{ar ? "التالية" : "Up next"}</span>
                  <strong>{deck.slides[cur + 1].title || deck.slides[cur + 1].label || `${ar ? "شريحة" : "Slide"} ${cur + 2}`}</strong>
                </div>
              )}
            </div>
          )}
          {/* Blanked screen (b / w). Covers the stage, the tap zones and the HUD —
              the point is that there is nothing on the projector — and any click
              brings the deck straight back. Styled inline rather than in
              presentation.css because it is two colours and a cover; the z-index is
              relative to .pst-present's own stacking context (zones 1201, notes
              1202, HUD 1203, bar 1204). */}
          {blank && (
            <button type="button"
              style={{ position: "fixed", inset: 0, zIndex: 1210, border: 0, padding: 0, cursor: "pointer", background: blank === "black" ? "#000" : "#fff" }}
              aria-label={ar ? "استئناف العرض" : "Resume the deck"}
              onClick={(e) => { e.currentTarget.blur(); setBlank(""); }} />
          )}
          <div className="pst-present-bar" aria-hidden="true"><span style={{ width: `${((cur + 1) / deck.slides.length) * 100}%` }} /></div>
          <div className="pst-present-hud">
            <span className="pst-present-time" aria-label={ar ? "الوقت المنقضي" : "Elapsed time"}>{fmtElapsed(elapsed)}</span>
            {/* Pause / reset for that stopwatch. No new CSS: .pst-present-hud
                styles its buttons generically (and sizes any svg inside to 15px),
                which is also why these can sit in the plate's existing flex row.
                Each blurs itself after acting, like every other present-mode
                control — a HUD button that keeps focus turns the next Space into
                both an advance and a re-activation. */}
            <button type="button" data-active={timerPaused || undefined}
              aria-pressed={timerPaused}
              aria-label={timerPaused ? (ar ? "متابعة المؤقّت" : "Resume timer") : (ar ? "إيقاف المؤقّت مؤقتًا" : "Pause timer")}
              onClick={(e) => { e.currentTarget.blur(); toggleTimer(); }}>
              {timerPaused ? di("M8 5l10 7-10 7") : di("M10 6v12|M14 6v12")}
            </button>
            <button type="button" aria-label={ar ? "تصفير المؤقّت" : "Reset timer"}
              onClick={(e) => { e.currentTarget.blur(); resetTimer(); }}>
              {di(DI.cycle)}
            </button>
            {/* <bdi dir="ltr">: .pst-present carries the DECK's dir, so on an Arabic
                deck the bidi algorithm reorders "1 / 12" to "12 / 1" — the counter
                reads backwards for the whole talk. The in-slide .dk-pagenum solves
                this with `direction: ltr` in CSS, which is not available here: this
                span shares a flex row with the elapsed timer, and turning the row
                LTR would move the HUD controls. Isolating the run is the fix that
                touches nothing else. */}
            <span className="pst-present-num" aria-live="polite" aria-atomic="true" aria-label={ar ? `شريحة ${cur + 1} من ${deck.slides.length}` : `Slide ${cur + 1} of ${deck.slides.length}`}><bdi dir="ltr">{cur + 1} / {deck.slides.length}</bdi></span>
            {/* NOT "Presenter notes": this drawer is a child of the audience
                overlay and there is no presenter window anywhere in the product
                yet (see the entry-reset note beside setPresenterNotes), so on an
                extended display the notes land on the projector, in front of the
                room. Until they get their own window the label has to say where
                they appear — the shortcut sheet advertising a private surface that
                does not exist is how a presenter finds out mid-talk. */}
            <button type="button" data-active={presenterNotes || undefined}
              aria-label={ar ? "إظهار الملاحظات على الشاشة المعروضة (N)" : "Show notes on the presented screen (N)"}
              title={ar ? "تظهر الملاحظات على الشاشة المعروضة — يراها الحضور" : "Notes appear on the presented screen — the audience sees them"}
              onClick={(e) => { e.currentTarget.blur(); setPresenterNotes((v) => !v); }}>{I.doc}</button>
            <button type="button" aria-label={ar ? "إنهاء العرض" : "Exit"} onClick={() => setPresenting(false)}>{I.x}</button>
          </div>
          <div className="pst-present-badge" aria-hidden="true">Made with Poly AI Assistant</div>
        </div>
      ), document.body)}

      {exporting === "pdf" && createPortal(
        <div className="pst-raster" dir={dir} lang={dir === "rtl" ? "ar" : "en"} ref={rasterRef} aria-hidden="true">
          {deck.slides.map((s, i) => (
            <div key={i} className="pst-raster-page">
              {/* animate={false}: html-to-image captures COMPUTED styles at one
                  instant. A chart mid-entrance rasterizes as scaleY(0) bars or a
                  line drawn to a partial stroke-dashoffset — i.e. a page with no
                  data on it — and the settle sequence in exportPdfClick waits on
                  fonts and images, not on animations. */}
              <SlideView slide={s} theme={deck.theme} dir={dir} index={i} total={deck.slides.length} sectionN={sectionNs[i]} animate={false} />
            </div>
          ))}
        </div>,
        document.body
      )}
    </div>
  );
}
