// Per-feature model registry.
//
// Two modalities:
//   - text   → the main dashboard chat shows TEXT_MODELS.
//   - image  → Image / Presentation show IMAGE_MODELS.
//
// VIDEO_MODELS below is no longer offered anywhere in the composer (video
// generation was removed product-wide) — it survives ONLY as a name/brand
// lookup table so historical usage rows and model ids saved before the
// removal (findModelById) still resolve to a friendly name instead of a
// raw id. Nothing here can select or configure a video model for a NEW
// generation. RETIRED_TEXT_MODELS plays the same lookup-only role for
// individually retired text models (currently just gemini-3.1-flash-lite).
//
// The feature → modality mapping lives in apps/web/app/i18n.ts
// (FeatureMeta.modality). The composer in apps/web/app/page.tsx and
// apps/web/app/features/[slug]/page.tsx read this registry to decide
// what to render.

export type ModelBrand =
  | "anthropic" | "openai" | "google" | "zhipu"
  | "deepseek" | "alibaba" | "xai" | "kling" | "bytedance" | "happyhorse";

export type TextModel = {
  id: string;
  name: string;
  brand: ModelBrand;
  short: string;
  pills: { en: string[]; ar: string[] };
  // Declared per-model token budget — the single source of truth for context
  // trimming and output clamping. The backend MUST mirror these (see
  // TEXT_MODEL_LIMITS below + the budget logic in handler.go and the output
  // clamp in client.go/dashscope.go) so no single flat cap (the old
  // 100-message / 24000-token / 4096-output constants) is applied across an
  // order-of-magnitude spread of windows (~128K → ~1M).
  contextWindow: number; // total input+output tokens the model accepts
  maxOutput: number;     // max tokens to request for a single completion
};

// VAspect is the shared aspect-ratio type for the image composer's aspect
// picker. It used to also drive the (now-removed) video settings panel,
// hence the name survives, but every remaining reader is image-only.
export type VAspect = "16:9" | "9:16" | "1:1" | "4:3" | "3:4";

export type VideoCaps = {
  // how the backend controls aspect/resolution: "size" (classic Wan t2v, a
  // fixed "<w>*<h>" set) | "resolution" (wan2.7/happyhorse refiners, fixed
  // 16:9, "720P"/"1080P") | "veo" (Google Veo — aspectRatio + resolution as
  // two INDEPENDENT lowercase params, sent via req.Aspect + req.Resolution).
  param: "size" | "resolution" | "veo";
  aspects: readonly VAspect[];
  resolutions: readonly VRes[];
  durations: readonly number[]; // selectable lengths in seconds
};
export type VRes = "480p" | "720p" | "1080p";

export type MediaModel = {
  id: string;
  name: string;
  brand: ModelBrand;
  short: string;
  kind: "image" | "video";
  pills: { en: string[]; ar: string[] };
  caps?: VideoCaps; // video only, drives the Cinema clip settings
};

// ── Text models (chat) ───────────────────────────────────────────────
// Used by every feature with modality = "text" + the main "/" dashboard
// chat. Order here is the order rendered in the picker.
export const TEXT_MODELS: ReadonlyArray<TextModel> = [
  // Qwen 3.7 Flash — Alibaba DashScope (dashScopeModelMap in
  // backend/internal/llm/dashscope.go maps this id to "qwen3.7-flash"). It is
  // the entry-level model unlocked for anonymous + Free users; it is FIRST so
  // it is the default pick for a visitor who can't use the rest — the role
  // Gemini Flash Lite 3.1 used to hold (retired; see RETIRED_TEXT_MODELS
  // below). Context/output budget assumed equal to its Qwen 3.7 Max sibling
  // pending real numbers from Alibaba.
  { id: "qwen-3.7-flash", name: "Qwen 3.7 Flash", brand: "alibaba", short: "Qwen 3.7 Flash",
    contextWindow: 256_000, maxOutput: 16_384,
    // Vision on the FREE model: Qwen 3.7 Flash is natively vision-language
    // (Alibaba Model Studio lists Image input for qwen3.7-flash), and the
    // backend visionModels entry now matches, which is what the comment below
    // requires before a VISION pill may be shown.
    pills: { en: ["VISION", "FAST"], ar: ["رؤية", "سريع"] } },
  // Google Gemini via Vertex AI — authenticated by the pod's attached service
  // account (Workload Identity / ADC), no API key. Backend id maps to the Vertex
  // publisher model gemini-3.1-pro-preview (global endpoint) in mapGeminiModel
  // (backend/internal/llm/client.go).
  { id: "gemini-3.1-pro", name: "Gemini Pro 3.1", brand: "google",   short: "Gemini 3.1 Pro",
    contextWindow: 1_000_000, maxOutput: 65_535,
    pills: { en: ["VISION", "REASONING"], ar: ["رؤية", "استدلال"] } },
  // Claude Opus 5 — Anthropic passthrough (anthropicModelMap in
  // backend/internal/llm/client.go maps this id to "claude-opus-5"). Context/
  // output budget assumed equal to the retired Opus 4.8 (see
  // RETIRED_TEXT_MODELS below) pending real numbers from Anthropic.
  { id: "opus-5",        name: "Claude Opus 5",   brand: "anthropic", short: "Opus 5",
    contextWindow: 200_000, maxOutput: 64_000,
    pills: { en: ["FRONTIER", "REASONING"], ar: ["متقدّم", "استدلال"] } },
  { id: "sonnet-5",      name: "Claude Sonnet 5", brand: "anthropic", short: "Sonnet 5",
    contextWindow: 200_000, maxOutput: 64_000,
    pills: { en: ["FRONTIER", "FAST"], ar: ["متقدّم", "سريع"] } },
  { id: "grok-4.5",      name: "Grok 4.5",        brand: "xai",       short: "Grok 4.5",
    contextWindow: 256_000, maxOutput: 64_000,
    pills: { en: ["FRONTIER", "REASONING"], ar: ["متقدّم", "استدلال"] } },
  // New GPT 5.6 flagships (Sol / Terra). Backend routes them via the OpenAI
  // passthrough (openAIModelMap is empty — the picker id IS the OpenAI model
  // that runs), so no backend redeploy is needed to add them. NOT in
  // VISION_MODELS yet, so no VISION pill (marking them vision needs a matching
  // backend visionModels entry first).
  { id: "gpt-5.6-sol",   name: "GPT 5.6 Sol",     brand: "openai",    short: "GPT 5.6 Sol",
    contextWindow: 400_000, maxOutput: 128_000,
    pills: { en: ["FRONTIER", "REASONING"], ar: ["متقدّم", "استدلال"] } },
  { id: "gpt-5.6-terra", name: "GPT 5.6 Terra",   brand: "openai",    short: "GPT 5.6 Terra",
    contextWindow: 400_000, maxOutput: 128_000,
    pills: { en: ["FAST", "TOOLS"], ar: ["سريع", "أدوات"] } },
  // GPT 5.6 Luna — replaces GPT 5.5's vision-capable role in the family (see
  // RETIRED_TEXT_MODELS below); carries GPT 5.5's exact VISION/TOOLS pills
  // since backend routing depends on this id being vision-capable.
  { id: "gpt-5.6-luna",  name: "GPT 5.6 Luna",    brand: "openai",    short: "GPT 5.6 Luna",
    contextWindow: 400_000, maxOutput: 128_000,
    pills: { en: ["VISION", "TOOLS"], ar: ["رؤية", "أدوات"] } },
  // Qwen 3.7 Plus, Alibaba DashScope (dashScopeModelMap already carries
  // "qwen-3.7-plus": "qwen3.7-plus"; it was leftover plumbing from an earlier
  // attempt at this exact model, now properly activated). Sits alongside its
  // Qwen 3.7 Max sibling below; same context/output budget assumed.
  { id: "qwen-3.7-plus", name: "Qwen 3.7 Plus",  brand: "alibaba",   short: "Qwen 3.7 Plus",
    contextWindow: 256_000, maxOutput: 16_384,
    pills: { en: ["VISION", "MULTILINGUAL"], ar: ["رؤية", "متعدد اللغات"] } },
  // Qwen 3.8 Max — replaces the retired Qwen 3.7 Max (see RETIRED_TEXT_MODELS
  // below); same context/output budget assumed pending real numbers from
  // Alibaba, per this file's established convention for a same-family swap.
  // qwen-3.8-max has been in the backend visionModels map all along, but
  // carried no VISION pill — so the picker under-advertised a capability the
  // product already had. The whole Qwen 3.7/3.8 line is vision-language.
  { id: "qwen-3.8-max",  name: "Qwen 3.8 Max",    brand: "alibaba",   short: "Qwen 3.8 Max",
    contextWindow: 256_000, maxOutput: 16_384,
    pills: { en: ["VISION", "MULTILINGUAL"], ar: ["رؤية", "متعدد اللغات"] } },
];

// ── Retired text models — LOOKUP DATA ONLY, no longer offered ─────────
// Follows the same shape as VIDEO_MODELS below: a retired model is never
// dropped outright, because a chat/usage row (or a "regenerate" action on an
// old message) persisted before the retirement may still be tagged with its
// id, and findModelById must keep resolving that id to a friendly name
// instead of a raw string. Gemini Flash Lite 3.1 was replaced by Qwen 3.7
// Flash as the anonymous/Free default (see TEXT_MODELS above); its backend
// routing entry in mapGeminiModel (backend/internal/llm/client.go) is left
// untouched so old rows still get a real Gemini call, matching how
// opus-4.7/opus-4.6 are kept as harmless back-compat aliases in
// anthropicModelMap. It is absent from TEXT_MODELS (so it can't be picked or
// rendered for a NEW chat) and from every PLAN_MODELS array below (so it
// can't be tier-selected either).
//
// Three more joined it with this tier restructure, same rules applying —
// their backend routing entries are left intact, only the picker/tier
// presence is removed:
//   - opus-4.8: replaced by Opus 5 as part of the Max-tier refresh.
//   - gpt-5.5: replaced by GPT 5.6 Luna (which inherits its VISION/TOOLS pills).
//   - qwen-3.7-max: replaced by Qwen 3.8 Max.
export const RETIRED_TEXT_MODELS: ReadonlyArray<TextModel> = [
  { id: "gemini-3.1-flash-lite", name: "Gemini Flash Lite 3.1", brand: "google", short: "Gemini 3.1 Flash Lite",
    contextWindow: 1_000_000, maxOutput: 65_535,
    pills: { en: ["FAST"], ar: ["سريع"] } },
  { id: "opus-4.8",      name: "Claude Opus 4.8", brand: "anthropic", short: "Opus 4.8",
    contextWindow: 200_000, maxOutput: 64_000,
    pills: { en: ["FRONTIER", "REASONING"], ar: ["متقدّم", "استدلال"] } },
  { id: "gpt-5.5",       name: "GPT 5.5",         brand: "openai",    short: "GPT 5.5",
    contextWindow: 400_000, maxOutput: 128_000,
    pills: { en: ["VISION", "TOOLS"], ar: ["رؤية", "أدوات"] } },
  { id: "qwen-3.7-max",  name: "Qwen 3.7 Max",    brand: "alibaba",   short: "Qwen 3.7 Max",
    contextWindow: 256_000, maxOutput: 16_384,
    pills: { en: ["MULTILINGUAL"], ar: ["متعدد اللغات"] } },
  // Both DeepSeek ids retired from the Pro tier. They are here, not deleted,
  // because findModelById is what turns a stored chat/usage row's model id into
  // a friendly name: without an entry, every past DeepSeek conversation and
  // every usage row would render the raw id. They cannot be picked (absent from
  // TEXT_MODELS and from every PLAN_MODELS array), and their DashScope routing
  // is deliberately left intact so an old thread can still be regenerated.
  { id: "deepseek-v4-pro", name: "DeepSeek V4 Pro", brand: "deepseek", short: "DeepSeek V4 Pro",
    contextWindow: 128_000, maxOutput: 8_192,
    pills: { en: ["CODE", "REASONING"], ar: ["كود", "استدلال"] } },
  { id: "deepseek-v4-flash-0731", name: "DeepSeek V4 Flash", brand: "deepseek", short: "DeepSeek V4 Flash",
    contextWindow: 1_000_000, maxOutput: 8_192,
    pills: { en: ["FAST", "EFFICIENT"], ar: ["سريع", "فعّال"] } },
  { id: "glm-5.2",       name: "GLM 5.2",         brand: "zhipu",     short: "GLM 5.2",
    contextWindow: 128_000, maxOutput: 8_192,
    pills: { en: ["CHINESE", "AGENT"], ar: ["صينى", "وكيل"] } },
];

// ── Image models (Alibaba Model Studio / DashScope — synchronous) ────
export const IMAGE_MODELS: ReadonlyArray<MediaModel> = [
  { id: "gpt-image-2", name: "GPT Image 2", brand: "openai", kind: "image", short: "GPT Image 2",
    pills: { en: ["PHOTOREAL", "EDIT"], ar: ["واقعي", "تعديل"] } },
  { id: "gpt-image-1.5", name: "GPT Image 1.5", brand: "openai", kind: "image", short: "GPT Image 1.5",
    pills: { en: ["PHOTOREAL"], ar: ["واقعي"] } },
  // Google "Nano Banana" family — Gemini image models on Vertex AI, generated
  // via the pod's attached service account (Workload Identity / ADC), no API key.
  // Backend ids ARE the Vertex publisher model names (passthrough in
  // mapGeminiModel); routed to Vertex generateContent with IMAGE output.
  { id: "gemini-3-pro-image", name: "Nano Banana Pro", brand: "google", kind: "image", short: "Nano Banana Pro",
    pills: { en: ["PHOTOREAL", "PRO"], ar: ["واقعي", "برو"] } },
  { id: "gemini-3.1-flash-image", name: "Nano Banana 2", brand: "google", kind: "image", short: "Nano Banana 2",
    pills: { en: ["FAST", "EDIT"], ar: ["سريع", "تعديل"] } },
  { id: "gemini-3.1-flash-lite-image", name: "Nano Banana 2 Lite", brand: "google", kind: "image", short: "Nano Banana 2 Lite",
    pills: { en: ["FAST"], ar: ["سريع"] } },
  { id: "qwen-image-2.0-pro", name: "Qwen Image 2.0 Pro", brand: "alibaba", kind: "image", short: "Qwen Image 2.0",
    pills: { en: ["PHOTO", "DESIGN"], ar: ["صورة", "تصميم"] } },
  // Qwen-Image-3.0-Pro — Alibaba DashScope image path (dashScopeImageModelMap
  // in backend/internal/llm/dashscope.go carries this id verbatim, matching
  // qwen-image-2.0-pro's own pass-through entry). Added alongside 2.0 Pro, not
  // a replacement; same Max-and-up tier (see MAX_MODELS below).
  { id: "qwen-image-3.0-pro", name: "Qwen Image 3.0 Pro", brand: "alibaba", kind: "image", short: "Qwen Image 3.0",
    pills: { en: ["PHOTO", "DESIGN"], ar: ["صورة", "تصميم"] } },
  { id: "wan2.7-image-pro", name: "Wan 2.7 Image Pro", brand: "alibaba", kind: "image", short: "Wan 2.7 Image",
    pills: { en: ["FAST"], ar: ["سريع"] } },
  { id: "z-image-turbo", name: "Z-Image Turbo", brand: "alibaba", kind: "image", short: "Z-Image Turbo",
    pills: { en: ["FAST"], ar: ["سريع"] } },
  { id: "grok-imagine-image-quality", name: "Grok Imagine Quality", brand: "xai", kind: "image", short: "Grok Imagine Quality",
    pills: { en: ["PHOTOREAL", "QUALITY"], ar: ["واقعي", "جودة"] } },
  { id: "grok-imagine-image", name: "Grok Imagine", brand: "xai", kind: "image", short: "Grok Imagine",
    pills: { en: ["FAST"], ar: ["سريع"] } },
];

// ── Video models — LOOKUP DATA ONLY, generation removed ──────────────
// Video generation was removed product-wide: nothing in the app can select
// one of these ids for a new generation (modelsForFeature below never
// returns them, and the composer's video mode is gone — see
// FeatureChat.tsx). This array exists solely so findModelById can still
// resolve a video model id saved on a chat/usage row from BEFORE the removal
// to its friendly name instead of a raw id (e.g. the per-model usage list in
// settings/page.tsx). The per-model capability/param descriptors that used to
// drive the video settings panel (aspect/resolution/duration controls) were
// deleted along with that panel — they had no other reader.
export const VIDEO_DURATIONS: readonly number[] = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

const WAN_T2V_SIZES: Record<string, string> = {
  "16:9|480p": "832*480",  "16:9|1080p": "1920*1080",
  "9:16|480p": "480*832",  "9:16|1080p": "1080*1920",
  "1:1|480p": "624*624",   "1:1|1080p": "1440*1440",
  "4:3|1080p": "1632*1248",
  "3:4|1080p": "1248*1632",
};

const REFINER_RES: Record<VRes, string> = { "480p": "480P", "720p": "720P", "1080p": "1080P" };

const REFINER_CAPS: VideoCaps = {
  param: "resolution",
  aspects: ["16:9"],
  resolutions: ["720p", "1080p"],
  durations: VIDEO_DURATIONS,
};

// Classic Wan t2v (2.6 and earlier): a `size` param from the fixed
// WAN_T2V_SIZES table below, spanning every aspect that table lists —
// including 9:16 portrait, which no other video model here offers.
const CLASSIC_CAPS: VideoCaps = {
  param: "size",
  aspects: ["16:9", "9:16", "1:1", "4:3", "3:4"],
  resolutions: ["480p", "1080p"],
  durations: VIDEO_DURATIONS,
};

// Google Veo: durations are a real, narrow constraint (NOT the 4-15s DashScope
// refiner range) — the backend's snapVeoDuration additionally rounds a
// screenplay-driven duration outside this set to the nearest valid value.
export const VEO_DURATIONS: readonly number[] = [4, 6, 8];

// Veo takes aspectRatio (16:9 / 9:16) and resolution (720p / 1080p, lowercase)
// as two INDEPENDENT parameters — validated live against Vertex AI.
const VEO_CAPS: VideoCaps = {
  param: "veo",
  aspects: ["16:9", "9:16"],
  resolutions: ["720p", "1080p"],
  durations: VEO_DURATIONS,
};

export const VIDEO_MODELS: ReadonlyArray<MediaModel> = [
  { id: "wan2.7-video-pro", name: "Wan 2.7 Video", brand: "alibaba", kind: "video", short: "Wan 2.7", caps: REFINER_CAPS,
    pills: { en: ["TEXT→VIDEO", "HD"], ar: ["نص→فيديو", "دقة عالية"] } },
  { id: "wan2.6-video", name: "Wan 2.6 Video", brand: "alibaba", kind: "video", short: "Wan 2.6", caps: CLASSIC_CAPS,
    pills: { en: ["TEXT→VIDEO", "VERTICAL"], ar: ["نص→فيديو", "عمودي"] } },
  { id: "happy-horse-1.0", name: "Happy Horse 1.0", brand: "happyhorse", kind: "video", short: "Happy Horse 1.0", caps: REFINER_CAPS,
    pills: { en: ["TEXT→VIDEO"], ar: ["نص→فيديو"] } },
  { id: "happy-horse-1.1", name: "Happy Horse 1.1", brand: "happyhorse", kind: "video", short: "Happy Horse 1.1", caps: REFINER_CAPS,
    pills: { en: ["TEXT→VIDEO", "NEW"], ar: ["نص→فيديو", "جديد"] } },
  // Google Veo on Vertex AI — authenticated by the pod's attached service
  // account (Workload Identity / ADC), no API key. Backend ids map to the
  // Vertex publisher models veo-3.1-generate-001 / -fast- / -lite- (validated
  // live) in veoModelMap (backend/internal/llm/dashscope.go).
  { id: "veo-3.1", name: "Veo 3.1", brand: "google", kind: "video", short: "Veo 3.1", caps: VEO_CAPS,
    pills: { en: ["TEXT→VIDEO", "HD"], ar: ["نص→فيديو", "دقة عالية"] } },
  { id: "veo-3.1-fast", name: "Veo 3.1 Fast", brand: "google", kind: "video", short: "Veo 3.1 Fast", caps: VEO_CAPS,
    pills: { en: ["FAST"], ar: ["سريع"] } },
  { id: "veo-3.1-lite", name: "Veo 3.1 Lite", brand: "google", kind: "video", short: "Veo 3.1 Lite", caps: VEO_CAPS,
    pills: { en: ["FAST", "LITE"], ar: ["سريع", "خفيف"] } },
  // Gemini Omni Flash — a synchronous Vertex generateContent call (not an
  // async predict job like every other model here); no user-facing
  // aspect/resolution controls (no `caps`), same ADC auth as Veo above.
  { id: "gemini-omni-flash", name: "Gemini Omni Flash", brand: "google", kind: "video", short: "Omni Flash",
    pills: { en: ["TEXT→VIDEO", "FAST"], ar: ["نص→فيديو", "سريع"] } },
  // xAI Grok Imagine video — async submit + poll against api.x.ai. Caps defined
  // inline (REFINER_CAPS-style) so no new caps type/helper is needed.
  { id: "grok-imagine-video-1.5", name: "Grok Imagine Video 1.5", brand: "xai", kind: "video", short: "Grok Video 1.5",
    caps: { param: "resolution", aspects: ["16:9"], resolutions: ["480p", "720p", "1080p"], durations: VIDEO_DURATIONS },
    pills: { en: ["TEXT→VIDEO", "HD"], ar: ["نص→فيديو", "دقة عالية"] } },
  { id: "grok-imagine-video", name: "Grok Imagine Video", brand: "xai", kind: "video", short: "Grok Video",
    caps: { param: "resolution", aspects: ["16:9"], resolutions: ["480p", "720p"], durations: VIDEO_DURATIONS },
    pills: { en: ["TEXT→VIDEO"], ar: ["نص→فيديو"] } },
];

// ── Convenience: feature slug → models to show ──────────────────────
import type { FeatureMeta } from "../i18n";

export type ModelGroup =
  | { kind: "text"; models: ReadonlyArray<TextModel> }
  | { kind: "media"; image: ReadonlyArray<MediaModel> };

export function modelsForFeature(feature: FeatureMeta | null): ModelGroup {
  // Image is the only visual modality left (video generation was removed —
  // there is no feature.modality === "video" anymore). A feature may further
  // narrow its composer to an explicit allowlist via meta.models (e.g.
  // Presentation offers a curated trio of image models).
  const allow = <T extends { id: string }>(list: ReadonlyArray<T>): ReadonlyArray<T> =>
    feature?.models?.length ? list.filter((m) => feature.models!.includes(m.id)) : list;
  if (feature && feature.modality === "image") {
    return { kind: "media", image: allow(IMAGE_MODELS) };
  }
  return { kind: "text", models: allow(TEXT_MODELS) };
}

// Default model id picked when a feature page first loads (or when the
// user's persisted choice isn't valid for the current modality).
export function defaultModelId(feature: FeatureMeta | null): string {
  // Route through modelsForFeature so a feature's meta.models allowlist is
  // honoured (e.g. Presentation defaults to its first allowed model, not the
  // global first image model).
  const group = modelsForFeature(feature);
  if (group.kind === "media") {
    // Always default to a media id for a media feature. If the feature's
    // allowlist matched nothing, fall back to the global first image model.
    const first = group.image[0];
    if (first) return first.id;
    return IMAGE_MODELS[0].id;
  } else if (group.models[0]) {
    return group.models[0].id;
  }
  return TEXT_MODELS[0].id;
}

// Lookup by id across every list, including the retired/lookup-only ones
// (RETIRED_TEXT_MODELS, VIDEO_MODELS), so a historical chat/usage row tagged
// with a since-retired id still resolves to a friendly name instead of a raw
// id string. Returns undefined only if the id was never valid at all.
export function findModelById(id: string): TextModel | MediaModel | undefined {
  return TEXT_MODELS.find((m) => m.id === id)
    || IMAGE_MODELS.find((m) => m.id === id)
    || VIDEO_MODELS.find((m) => m.id === id)
    || RETIRED_TEXT_MODELS.find((m) => m.id === id);
}

// ── Per-model token budgets (SOURCE OF TRUTH for the backend mirror) ──────────
// id → { contextWindow, maxOutput }. The backend handler.go context-trimming
// and the client.go/dashscope.go output clamp MUST read these declared limits
// (mirrored verbatim, e.g. via a generated constants file) instead of a single
// hardcoded 100-message / 24000-token / 4096-output cap — the picker spans
// ~128K up to ~400K windows, an order-of-magnitude spread one flat cap cannot
// serve. Unknown ids should fall back to TEXT_MODEL_LIMIT_FALLBACK, not crash.
export type TextModelLimit = { contextWindow: number; maxOutput: number };

// Includes RETIRED_TEXT_MODELS so a "regenerate" on a chat row still tagged
// with a retired id (e.g. gemini-3.1-flash-lite) gets that model's real
// budget instead of silently falling back to TEXT_MODEL_LIMIT_FALLBACK.
export const TEXT_MODEL_LIMITS: Readonly<Record<string, TextModelLimit>> =
  Object.fromEntries(
    [...TEXT_MODELS, ...RETIRED_TEXT_MODELS].map((m) => [m.id, { contextWindow: m.contextWindow, maxOutput: m.maxOutput }]),
  );

// Conservative fallback for an unknown/stale text-model id (smallest window in
// the picker), so trimming never over-feeds a model it can't size.
export const TEXT_MODEL_LIMIT_FALLBACK: TextModelLimit = { contextWindow: 128_000, maxOutput: 8_192 };

// textModelLimit — declared budget for a text-model id, fallback for unknowns.
export function textModelLimit(id: string): TextModelLimit {
  return TEXT_MODEL_LIMITS[id] ?? TEXT_MODEL_LIMIT_FALLBACK;
}

// ── Plan → unlocked models (MIRROR of backend internal/billing/plans.go) ──────
// Cumulative tiers, restructured from five down to three. Keep in sync with
// the backend (the backend is the real gate; this drives the lock icons in
// the model picker). Prices: Free $0 (no-card trial) / Pro $20 / Max $167.
// Pro is the renamed Go tier — same Polar product, same $20 price, just a new
// name. Plus and the old Pro tier are retired outright; every model id they
// used to gate is folded into Max instead.
// Free/anon unlock ONLY the entry-level text model (Qwen 3.7 Flash, replacing
// the retired Gemini Flash Lite 3.1 — see RETIRED_TEXT_MODELS above) plus the
// entry-level "lite" Gemini image model.
const FREE_MODELS = ["qwen-3.7-flash", "gemini-3.1-flash-lite-image"];
// Pro (renamed Go) adds the mid-tier text models on top of free, including
// Gemini Pro 3.1, DeepSeek V4 Pro and its new Flash 0731 sibling, GLM 5.2, and
// both Qwen 3.7 Plus and 3.8 Max.
//
// GPT 5.6 Luna moved DOWN from Max to Pro. It is the only OpenAI id below Max,
// and it is vision-capable, so this also gives Pro a third vision model beside
// gemini-3.1-pro and qwen-3.8-max. That matters beyond the picker: visionModelFor
// (backend/internal/api/handler.go) routes a `gpt*` image turn to gpt-5.6-luna,
// and while Luna sat in Max that route was a 402 for anyone below Max.
// Order is load-bearing: this array is byte-for-byte mirrored by proModels in
// backend/internal/billing/plans.go. Change both together.
// grok-4.5 moved down from Max into Pro (owner's request). It is NOT vision-
// capable here (xai.go builds no image content), so the backend reroutes an
// image turn on it — see the new `grok` case in visionModelFor, which had to be
// added in the same change or a Pro user attaching an image to a Grok chat
// would have been escalated to the Max-tier opus-5 and 402'd.
const PRO_MODELS = [...FREE_MODELS, "gemini-3.1-pro", "qwen-3.7-plus", "qwen-3.8-max", "gpt-5.6-luna", "grok-4.5"];
// Max absorbs every model id the retired Plus and old-Pro tiers used to gate
// (the image models + Sonnet 5/GPT 5.6 Terra/frontier-image lineup below),
// plus its own top-of-line additions (Opus 5, GPT 5.6 Sol),
// mirroring backend/internal/billing/plans.go. Adjust both together if the
// tier changes. GPT 5.6 Luna and Grok 4.5 used to be listed here and now come
// in through PRO_MODELS above. The video-model ids old Pro used to gate (happy-horse-*,
// wan*-video, grok-imagine-video*, Veo, Gemini Omni Flash) were dropped along
// with video generation, so nothing renders them in a picker anymore and
// gating them here would be dead weight.
const MAX_MODELS = [...PRO_MODELS,
  "wan2.7-image-pro", "qwen-image-2.0-pro", "qwen-image-3.0-pro",
  "gemini-3.1-flash-image", "grok-imagine-image", "z-image-turbo",
  "sonnet-5", "gpt-5.6-terra", "gpt-image-2", "gpt-image-1.5", "gemini-3-pro-image", "grok-imagine-image-quality",
  "opus-5", "gpt-5.6-sol"];

export const PLAN_ORDER = ["free", "pro", "max"] as const;
export const PLAN_MODELS: Record<string, readonly string[]> = {
  free: FREE_MODELS, // free/anon = only the entry-level Qwen 3.7 Flash (text) + Gemini Flash Lite (image)
  pro: PRO_MODELS,
  max: MAX_MODELS,
};

const ALL_GATED = new Set(MAX_MODELS); // every id that appears in some plan

// planAllowsModel: does this plan unlock the model? Unknown ids (not in any
// plan) pass through, matching the backend's fail-open behaviour.
export function planAllowsModel(plan: string | undefined, id: string): boolean {
  if (!ALL_GATED.has(id)) return true;
  const list = PLAN_MODELS[(plan || "free").toLowerCase()] || PLAN_MODELS.free;
  return list.includes(id);
}

// minPlanFor: the lowest plan that unlocks a model (for "upgrade to X" copy).
export function minPlanFor(id: string): string | null {
  for (const p of PLAN_ORDER) if ((PLAN_MODELS[p] || []).includes(id)) return p;
  return null;
}

// ── Model-picker lock state ──────────────────────────────────────────────────
// Single source of truth for the lock icon + click behaviour in every composer
// model picker (home page, feature chat, space chat). The backend is the real
// gate (402 on a locked model); this just surfaces it BEFORE the user sends.
export type ModelLock = { locked: boolean; href: string; title: string };
const NO_LOCK: ModelLock = { locked: false, href: "", title: "" };

export function modelLock(
  id: string,
  opts: { anon?: boolean; anonModel?: string; plan?: string; locale?: string; loading?: boolean },
): ModelLock {
  // Don't flash locks while auth/plan is still resolving.
  if (opts.loading) return NO_LOCK;
  const ar = opts.locale === "ar";
  // Anonymous visitors (public home trial): only the trial model is open.
  if (opts.anon) {
    if (opts.anonModel && id === opts.anonModel) return NO_LOCK;
    return {
      locked: true,
      href: "/login",
      title: ar ? "سجّل الدخول لفتح هذا النموذج" : "Sign in to unlock this model",
    };
  }
  // Signed-in: models outside the user's plan nudge to upgrade.
  if (planAllowsModel(opts.plan, id)) return NO_LOCK;
  const min = minPlanFor(id);
  const cap = min ? min.charAt(0).toUpperCase() + min.slice(1) : (ar ? "أعلى" : "a higher");
  return {
    locked: true,
    href: "/billing",
    title: ar ? `الترقية إلى باقة ${cap} لفتح هذا النموذج` : `Upgrade to ${cap} to unlock this model`,
  };
}

export function videoParamsFor(caps: VideoCaps | undefined, aspect: VAspect, res: VRes): { size?: string; resolution?: string } {
  if (!caps) return {};
  if (caps.param === "veo") return { resolution: res };
  if (caps.param === "resolution") return { resolution: REFINER_RES[res] };
  const size = WAN_T2V_SIZES[`${aspect}|${res}`];
  return size ? { size } : {};
}

// ── Convenience: feature slug → models to show ──────────────────────
