// Tiny fetch wrapper around the backend. Always sends cookies for session auth.
const BASE = "/api/backend";

// ApiError carries the standard {error, status} pair AND any extra
// fields the backend included in its error body (e.g. mfaRequired).
// Caller-side, login() leans on the `mfaRequired` flag to decide
// whether to show the second-factor prompt vs a hard failure.
export type ApiError = { error: string; status: number; [key: string]: unknown };

// Listener for 401 responses. AuthProvider registers itself here so a
// session expiring mid-session immediately clears the in-memory user
// + redirects to /login instead of leaving the UI in a half-logged-in
// state where every subsequent call 401s and the user sees their
// chats silently fail with no feedback.
let on401: (() => void) | null = null;
export function setOn401Handler(fn: (() => void) | null) {
  on401 = fn;
}
// Fire the global 401 watchdog from code paths that bypass call() — e.g. the
// raw-fetch SSE chat/agent streams. Keeps an expired session from leaving the
// user typing into a dead chat with no redirect/feedback.
export function notifyUnauthorized() {
  if (on401) on401();
}

// Credential/probe auth endpoints where a 401 is the NORMAL "wrong
// credentials" / "not signed in" signal and must NOT trip the global
// watchdog (firing it on a failed login would flush the *current*
// session before the new one is stored). Every OTHER /api/auth/* path
// (me/usage, mfa/*, logout-all, resend-verify) carries an authenticated
// session, so a 401 there is a real mid-session expiry the watchdog
// exists to handle.
const AUTH_401_EXEMPT = new Set([
  "/api/auth/login",
  "/api/auth/signup",
  "/api/auth/google",
  "/api/auth/me",
  "/api/auth/forgot-password",
  "/api/auth/reset-password",
  "/api/auth/verify-email",
]);

// Default client-side deadline for non-streaming calls. The proxy route caps
// the proxy→backend hop at 10 min, but the browser→proxy fetch has no ceiling
// of its own — a silently dropped connection could leave a button's busy state
// spinning forever. 30s rejects with a surfaced AbortError the UI can retry.
// A caller-supplied init.signal is composed in (AbortSignal.any) rather than
// replaced, so explicit aborts still work; if AbortSignal.any is unavailable
// (older runtime) we fall back to the caller's signal or the timeout alone.
//
// `timeoutMs` overrides the 30s default for slow endpoints (e.g. media
// generation, where DashScope synth + per-image download routinely crosses
// 30s and the proxy already allows up to 10 min). Pass 0 / null to opt OUT of
// any client deadline entirely and rely on the proxy's 10-min ceiling — used
// by image generation so a long-but-successful (and already-billed)
// generation isn't aborted with a TimeoutError.
const DEFAULT_TIMEOUT_MS = 30000;
function withTimeout(signal?: AbortSignal | null, timeoutMs?: number | null): AbortSignal | undefined {
  // Explicit opt-out: no client deadline. Honor a caller signal if present.
  if (timeoutMs === 0 || timeoutMs === null) return signal ?? undefined;
  const ms = typeof timeoutMs === "number" && timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS;
  const timeout = AbortSignal.timeout(ms);
  if (!signal) return timeout;
  // AbortSignal.any merges caller abort + timeout in one shot.
  if (typeof AbortSignal.any === "function") return AbortSignal.any([signal, timeout]);
  // Runtimes lacking AbortSignal.any: compose manually so the client deadline
  // is NOT dropped (the previous fallback returned the caller signal alone,
  // silently losing the timeout). A controller aborts when EITHER input does.
  const controller = new AbortController();
  const onAbort = (src: AbortSignal) => {
    if (!controller.signal.aborted) controller.abort(src.reason);
  };
  if (signal.aborted) onAbort(signal);
  else if (timeout.aborted) onAbort(timeout);
  else {
    signal.addEventListener("abort", () => onAbort(signal), { once: true });
    timeout.addEventListener("abort", () => onAbort(timeout), { once: true });
  }
  return controller.signal;
}

// Per-call knobs that aren't part of the native RequestInit. `timeoutMs`
// overrides the default client deadline (0/null → no client timeout).
type CallOpts = { timeoutMs?: number | null };

async function call<T>(path: string, init: RequestInit = {}, opts: CallOpts = {}): Promise<T> {
  const res = await fetch(BASE + path, {
    credentials: "include",
    headers: { "content-type": "application/json", ...(init.headers || {}) },
    ...init,
    signal: withTimeout(init.signal, opts.timeoutMs),
  });
  const text = await res.text();
  let body: any = null;
  let parsed = false;
  try {
    body = text ? JSON.parse(text) : null;
    parsed = true;
  } catch {
    body = text;
    parsed = false;
  }
  if (!res.ok) {
    // Global 401 watchdog — see setOn401Handler above. Skip only the
    // exact credential/probe endpoints (AUTH_401_EXEMPT) where 401 is
    // the normal way to signal "wrong credentials" / "not signed in";
    // otherwise a failed login attempt would flush the *current* session
    // before it ever stored the new one. Authenticated /api/auth/*
    // endpoints (me/usage, mfa/*, logout-all, resend-verify) are NOT
    // exempt, so a mid-session expiry on them trips the watchdog.
    if (res.status === 401 && on401 && !AUTH_401_EXEMPT.has(path)) {
      on401();
    }
    // Spread the response body so non-error fields (mfaRequired,
    // retryAfter, etc.) survive into catch handlers. The previous
    // version dropped them — login's MFA branch would never see
    // the flag and would render a generic "Login failed" toast.
    // Prefer a string `error`, then a string `message`, then the
    // raw response text ONLY when the body wasn't JSON — so a JSON
    // body whose `error` is missing/empty/non-string never dumps the
    // whole payload (or "[object Object]") into a toast.
    const msg =
      (body && typeof body.error === "string" && body.error) ||
      (body && typeof body.message === "string" && body.message) ||
      (!parsed ? text : "") ||
      res.statusText ||
      `HTTP ${res.status}`;
    // Re-assert `message` AFTER the spread: a body field named `message` would
    // otherwise overwrite the Error's constructor-set message, so `.message`
    // would diverge from `.error`. Keep them in lockstep on `msg`.
    const err = Object.assign(new Error(msg), {
      ...(body && typeof body === "object" ? body : {}),
      error: msg,
      message: msg,
      status: res.status,
    }) as Error & ApiError;
    throw err;
  }
  // Treat non-JSON 2xx as a hard error — a proxy 200 with an HTML
  // error page used to be passed back as `T` and crash every
  // downstream `.user`, `.id`, `.title` access with
  // "Cannot read properties of undefined".
  if (text && !parsed) {
    throw Object.assign(new Error("non_json_response"), {
      error: "non_json_response",
      status: res.status,
    }) as Error & ApiError;
  }
  return body as T;
}

export const api = {
  get:  <T = unknown>(p: string, opts?: CallOpts) => call<T>(p, {}, opts),
  post: <T = unknown>(p: string, body?: unknown, opts?: CallOpts) =>
    call<T>(p, { method: "POST", body: body ? JSON.stringify(body) : undefined }, opts),
};

// Shared response handler for the hand-rolled fetch() wrappers below.
// File uploads use FormData and DELETEs have no JSON body, so they can't go
// through call()'s always-JSON path — but they still need its two guarantees:
//   1. Read the body BEFORE throwing, so the error message is meaningful even
//      under HTTP/2 (which leaves res.statusText blank — the old wrappers that
//      threw `{ error: r.statusText }` produced an EMPTY error string).
//   2. Fire the global 401 watchdog so an expired session is handled
//      identically to the call()-based endpoints (none of these are auth
//      endpoints, so firing unconditionally on 401 is safe).
async function handle<T>(r: Response): Promise<T> {
  const text = await r.text();
  let body: any = null;
  let parsed = false;
  try { body = text ? JSON.parse(text) : null; parsed = true; } catch { body = text; parsed = false; }
  if (!r.ok) {
    if (r.status === 401 && on401) on401();
    // Same error-string precedence as call(): a string `error`, then a
    // string `message`, then the raw text ONLY when it wasn't JSON, so a
    // deviating JSON envelope never dumps the whole payload / "[object Object]".
    const msg =
      (body && typeof body.error === "string" && body.error) ||
      (body && typeof body.message === "string" && body.message) ||
      (!parsed ? text : "") ||
      r.statusText ||
      `HTTP ${r.status}`;
    // Re-assert `message` AFTER the spread (see call()): a body `message` field
    // must not clobber the Error's message and make `.message` diverge `.error`.
    throw Object.assign(new Error(msg), {
      ...(body && typeof body === "object" ? body : {}),
      error: msg,
      message: msg,
      status: r.status,
    }) as Error & ApiError;
  }
  // Treat a non-JSON 2xx as a hard error, mirroring call() (lines above):
  // a proxy/CDN 200 carrying an HTML interstitial must not be handed back
  // as T and crash the next `.id`/`.user`/`.files` access downstream.
  if (text && !parsed) {
    throw Object.assign(new Error("non_json_response"), {
      error: "non_json_response",
      status: r.status,
    }) as Error & ApiError;
  }
  return body as T;
}

// ── auth ──
export type User = {
  id: string;
  email: string;
  displayName: string;
  preferredName: string;
  profession: string;
  instructions: string;
  plan: "free" | "go" | "plus" | "pro" | "max" | string;
  isAdmin: boolean;
  // ISO timestamp when the user clicked their verification link;
  // undefined → unverified. Used to render the "verify your email"
  // banner in Settings.
  emailVerifiedAt?: string | null;
  createdAt: string;
};

export type ProfilePatch = Partial<Pick<User, "displayName" | "preferredName" | "profession" | "instructions">>;

// One row of the per-model breakdown: how many ANSWERS that model produced in
// the window. Deliberately has no `limit` — a message count has no per-model
// ceiling, and the plan's ceiling is measured in credits, not messages. The
// credit budget comes from `usage.get()` (/api/usage) instead.
export type UsageItem = { model: string; count: number };
export type UsageReport = { plan: string; window: string; items: UsageItem[] };

export const auth = {
  signup: (email: string, password: string, displayName?: string) =>
    // Token is delivered via HttpOnly cookie set on the response,
    // never echoed in the body — see backend auth/handler.go.
    api.post<{ user: User }>("/api/auth/signup", { email, password, displayName }),
  login:  (email: string, password: string) =>
    api.post<{ user: User }>("/api/auth/login", { email, password }),
  // Second-leg login: same endpoint, with the TOTP / backup code added.
  // Returns the same { user } shape; the backend sets the session
  // cookie only after BOTH password + mfaCode validate.
  loginWithMFA: (email: string, password: string, mfaCode: string) =>
    api.post<{ user: User }>("/api/auth/login", { email, password, mfaCode }),
  // MFA management — all require an active session.
  mfaStatus: () =>
    api.get<{ enabled: boolean; enabledAt?: string; backupCodesLeft: number }>("/api/auth/mfa/status"),
  mfaEnrollStart: () =>
    api.post<{ uri: string; secret: string }>("/api/auth/mfa/enroll/start"),
  mfaEnrollConfirm: (code: string) =>
    api.post<{ backupCodes: string[] }>("/api/auth/mfa/enroll/confirm", { code }),
  mfaDisable: (code: string) =>
    api.post<{ ok: boolean }>("/api/auth/mfa/disable", { code }),
  // "Sign in with Google" — googleConfig is public/unauthenticated and
  // reports whether the feature is configured (and the Web Client ID the
  // button needs; not a secret). loginWithGoogle posts the ID token Google
  // Identity Services hands back after consent; same { user } response
  // shape as login/signup, same HttpOnly-cookie session delivery.
  googleConfig: () => api.get<{ clientId: string }>("/api/auth/google/config"),
  loginWithGoogle: (idToken: string) =>
    api.post<{ user: User }>("/api/auth/google", { idToken }),
  logout: () => api.post<{ ok: boolean }>("/api/auth/logout"),
  // "Sign out from all devices" — revokes every session belonging to
  // the caller, including the current one. Settings exposes this as a
  // credential-compromise affordance.
  logoutAll: () => api.post<{ ok: boolean }>("/api/auth/logout-all"),
  // Password reset — request always returns 200, even when the email
  // isn't registered, so the response code can't be used to enumerate
  // accounts. The user always sees the same "we sent a link" toast.
  forgotPassword: (email: string) =>
    api.post<{ ok: boolean }>("/api/auth/forgot-password", { email }),
  resetPassword: (email: string, token: string, newPassword: string) =>
    api.post<{ ok: boolean }>("/api/auth/reset-password", { email, token, newPassword }),
  // Email verification — sender is the authenticated session; the
  // verify call is anonymous (the link in the email IS the cred).
  resendVerifyEmail: () =>
    api.post<{ ok: boolean }>("/api/auth/resend-verify"),
  verifyEmail: (uid: string, token: string) =>
    api.post<{ ok: boolean }>("/api/auth/verify-email", { uid, token }),
  me:     () => api.get<{ user: User }>("/api/auth/me"),
  // Settings → General: PATCH the four user-editable fields. The backend
  // returns the refreshed row so the client doesn't have to re-fetch.
  updateMe: async (patch: ProfilePatch): Promise<User> => {
    const r = await fetch(`/api/backend/api/auth/me`, {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    });
    // Route through handle() like the other hand-rolled writers: it reads the
    // body before throwing (meaningful message under HTTP/2), uses the typed
    // error-string precedence (no raw-JSON / [object Object] in toasts), throws
    // a real Error instance, and treats a non-JSON 2xx as a hard error.
    const body = await handle<{ user: User } | null>(r);
    // Guard the dereference: an empty/204 2xx (or a body-stripping proxy) makes
    // body === null, and `null.user` would throw a raw TypeError the caller's
    // toast.error would surface verbatim. Return the (possibly-undefined) user.
    return (body && body.user) as User;
  },
  // Settings → Usage: counts of assistant messages grouped by model for
  // the last 30 days. Limit is plan-derived and informational only.
  usage: () => api.get<UsageReport>("/api/auth/me/usage"),
};

// ── Presentations (AI deck studio) ──
// A deck is structured JSON (typed slides) generated by a text LLM and
// rendered client-side as real themed HTML slides.
export type DeckStat = { value?: string; label?: string };
export type DeckItem = { title?: string; body?: string; emoji?: string };
// One labelled point on a chart slide.
//
// `value` stays OPTIONAL for the editor's sake, not the wire's: decks.go's
// DataPoint declares Value as a float64 with NO omitempty, so the key is always
// present on anything the server sends and 0 is a first-class datum (a
// zero-revenue quarter), never an absent one. The studio's data grid,
// however, holds `undefined` for the instant the user has cleared the number
// cell and not yet retyped it — a required `value: number` makes that state
// untypeable. Renderers keep their runtime isFinite() filter either way: it
// screens NaN/Infinity, which no type can.
//
// `unit` is the suffix a renderer appends to a formatted value ("%", "ms",
// "M€") so a chart can finally state what it measures. PERSISTED: decks.go's
// DataPoint carries `Unit` (capped at maxUnitChars) and both sanitize paths keep
// it, so an editor for it is safe to ship.
//
// Rendering it is NOT optional. The generation prompt now instructs the model to
// keep the unit OUT of the label — "Revenue" + unit "$M", where it used to write
// "Revenue ($M)" — so any renderer that ignores this field prints a bare number
// and the chart stops saying what it measures. DeckChart appends it per point
// (fmtVal) and on the axis only when the whole series agrees (commonUnit);
// deckExport carries it as a PPTX number-format code and inline in Markdown.
export type DeckDataPoint = { label?: string; value?: number; unit?: string };
export type DeckSlide = {
  layout: "title" | "section" | "bullets" | "two-col" | "quote" | "closing" | "stat" | "callout" | "numbered" | "image-focus" | "chart" | "timeline" | "icons" | "boxes" | "steps" | "cycle" | "table";
  label?: string;
  variant?: string;
  title?: string;
  subtitle?: string;
  bullets?: string[];
  col1Title?: string;
  col1?: string[];
  col2Title?: string;
  col2?: string[];
  quote?: string;
  attribution?: string;
  stats?: DeckStat[];
  emoji?: string;
  body?: string;
  items?: DeckItem[];
  chartType?: "bar" | "column" | "line" | "area" | "pie" | "donut";
  chartData?: DeckDataPoint[];
  table?: { header?: string[]; rows?: string[][] };
  cardColor?: string;
  contentAlign?: "top" | "center" | "bottom";
  notes?: string;
  imagePrompt?: string;
  // alt is the accessible description of `image`, written by the model in the
  // DECK's language. imagePrompt is NOT a substitute: it is a ~320-char English
  // scene brief for the image model, so announcing it reads a paragraph of
  // English staging notes over an Arabic deck. Renderers must prefer alt.
  // The server caps it at 160 chars (one clause — a screen reader reads it out
  // in full) and clears it on layouts that paint no image, so an alt-text editor
  // must cap at 160 as well or the tail disappears on the next save.
  alt?: string;
  image?: string;
  imageSide?: "left" | "right";
};
export type Deck = {
  id: string;
  title: string;
  theme: string;
  // accent overrides the theme's brand colour; every derived token (PPTX
  // palette, CSS ramp) keys off it. NOT STORED YET — `presentations` has no
  // accent column, so it is undefined on every deck today. Consumers must fall
  // back to the theme's own accent (`deck.accent || THEME.accent`) and must NOT
  // spread it in blind: `{ ...THEME_PPTX[deck.theme], accent: deck.accent }`
  // overwrites a good accent with undefined on every existing deck.
  accent?: string;
  // Free-text language the deck was AUTHORED in ("French", "日本語"), persisted
  // at generate time and echoed on every deck read. locale is only ever en/ar,
  // so it is not a substitute: the backend keeps this so a later AI edit can't
  // re-derive "English" and silently rewrite a French deck. "" on older decks.
  language?: string;
  locale: string;
  prompt: string;
  slides: DeckSlide[];
  version?: number; // optimistic-lock counter; absent on legacy decks
  createdAt: string;
  updatedAt: string;
};
export type DeckListItem = {
  id: string;
  title: string;
  theme: string;
  locale: string;
  slideCount: number;
  createdAt: string;
  updatedAt: string;
};

export type DeckSection = { heading?: string; points?: string[] };

// Keyset cursor for the deck list — the LAST row of the page you just read,
// which the server returns ready-made as `nextCursor`. Both halves travel
// together: the pair (updated_at, id) is what makes the sort total, and
// handleList 400s ("invalid cursor") if only one is supplied.
export type DeckListCursor = { beforeUpdatedAt: string; beforeId: string };

export const presentations = {
  // The deck list is paged, not capped: handleList returns 200 rows and the
  // per-user ceiling is 500, so a user past the first page could not list, open
  // or even DELETE their oldest decks — a dead end with no self-service exit.
  // Pass the previous response's `nextCursor` verbatim to walk backwards;
  // `nextCursor` is ABSENT on the last page, which is the loop's stop signal.
  // Called with no argument (the existing call site) it is byte-identical to
  // before: newest page, no query string.
  list: (cursor?: DeckListCursor) => {
    const p = new URLSearchParams();
    // Send both halves or neither — a half-cursor is a 400, not a partial sort.
    if (cursor?.beforeUpdatedAt && cursor?.beforeId) {
      p.set("beforeUpdatedAt", cursor.beforeUpdatedAt);
      p.set("beforeId", cursor.beforeId);
    }
    const qs = p.toString();
    return api.get<{ presentations: DeckListItem[]; nextCursor?: DeckListCursor }>(
      `/api/presentations${qs ? `?${qs}` : ""}`
    );
  },
  // listAll drains every page. `list` alone left the dead end in place: the
  // server grew a cursor but both call sites (the studio rail and the gallery)
  // called it with no argument, so they still only ever saw the newest 200 and
  // a user at the 500-deck ceiling still could not reach their oldest decks.
  //
  // Draining is the right shape here rather than a "Load more" control: the
  // per-user ceiling is 500 against a 200-row page, so this is at most three
  // requests, and both surfaces render a COMPLETE list (the rail is searched and
  // the gallery is filtered client-side — a partial list makes both silently
  // lie). `hardCap` is a runaway guard, not a product limit: it only binds if
  // the server's ceiling is raised without this being revisited.
  listAll: async (hardCap = 10): Promise<DeckListItem[]> => {
    const out: DeckListItem[] = [];
    let cursor: DeckListCursor | undefined;
    for (let i = 0; i < hardCap; i++) {
      const r = await presentations.list(cursor);
      out.push(...(r.presentations || []));
      if (!r.nextCursor?.beforeUpdatedAt || !r.nextCursor?.beforeId) break;
      cursor = r.nextCursor;
    }
    return out;
  },
  get: (id: string) => api.get<Deck>(`/api/presentations/${encodeURIComponent(id)}`),
  // Fast text-only editable outline (sync) — the review step before building.
  outline: (body: { prompt: string; slides: number; locale: string; language?: string; context?: string }) =>
    // No client deadline: a long outline (20 sections) can take 40-60s — well
    // past the 30s default — and the frontend was aborting it as "Couldn't
    // create the outline" even though the backend (90s budget) succeeds. Matches
    // agent/fromText/regenerateImage.
    api.post<{ title: string; sections: DeckSection[] }>("/api/presentations/outline", body, { timeoutMs: 0 }),
  // Async: returns a job id immediately; poll jobStatus until done/failed.
  // Pass `outline` to build the deck from the user-approved outline.
  generate: (body: { prompt: string; slides: number; theme: string; locale: string; language?: string; imageModel?: string; context?: string; outline?: DeckSection[]; images?: { mime: string; data: string }[] }) =>
    api.post<{ jobId: string }>("/api/presentations/generate", body),
  jobStatus: (id: string) =>
    api.get<{ phase: "structure" | "images" | "saving" | "done" | "failed"; error?: string; deck?: Deck; deckId?: string }>(
      `/api/presentations/jobs/${encodeURIComponent(id)}`),
  // Turn an uploaded brief (PDF / text file) into prompt context.
  extract: async (file: File): Promise<{ text: string; chars: number; name: string }> => {
    const fd = new FormData();
    fd.append("file", file);
    const r = await fetch("/api/backend/api/presentations/extract", {
      method: "POST",
      credentials: "include",
      body: fd,
    });
    return handle<{ text: string; chars: number; name: string }>(r);
  },
  // The response echoes the CANONICAL slides the server actually stored:
  // sanitizeSlidesSaved may have truncated a bullet, dropped a chart left with
  // fewer than 2 points or capped a table, and a client that keeps its own
  // unsanitized copy then shows content the database does not hold until the
  // next reload. Reconcile local state against `slides`.
  // Typed OPTIONAL deliberately: a stale backend or a body-stripping proxy would
  // leave it undefined at runtime while a required type promised an array — and
  // assigning that straight back into the deck would blank every slide the user
  // has. Callers must guard (`if (res.slides) …`).
  update: (id: string, body: { title?: string; theme?: string; slides?: DeckSlide[]; version?: number }) =>
    fetch(`/api/backend/api/presentations/${encodeURIComponent(id)}`, {
      method: "PUT",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then((r) => handle<{ ok: boolean; version?: number; updatedAt: string; slides?: DeckSlide[] }>(r)),
  regenerateSlide: (id: string, index: number, instruction: string) =>
    // No client deadline (timeoutMs:0): the per-card LLM call has a 60s server
    // budget, so the default 30s client timeout would abort long regenerations
    // that actually succeed server-side. Matches agent/fromText/regenerateImage.
    api.post<{ slide: DeckSlide; index: number; version?: number }>(`/api/presentations/${encodeURIComponent(id)}/regenerate-slide`, { index, instruction }, { timeoutMs: 0 }),
  // Whole-deck AI agent (Gamma's "Edit all cards with AI"): one instruction
  // rewrites the entire deck and returns the updated deck. Text-only — long
  // timeout, no client deadline (the deck LLM call can cross 30s).
  agent: (id: string, instruction: string) =>
    api.post<Deck>(`/api/presentations/${encodeURIComponent(id)}/agent`, { instruction }, { timeoutMs: 0 }),
  // Smart paste: turn a wall of pasted text into a few new cards appended to
  // the deck; returns the full updated slides list.
  fromText: (id: string, text: string) =>
    api.post<{ slides: DeckSlide[]; added: number; version?: number }>(`/api/presentations/${encodeURIComponent(id)}/from-text`, { text }, { timeoutMs: 0 }),
  // (Re)generate one slide's AI image from a prompt; returns the stored URL.
  regenerateImage: (id: string, index: number, prompt?: string, model?: string) =>
    api.post<{ index: number; image: string; imagePrompt: string; version?: number }>(`/api/presentations/${encodeURIComponent(id)}/regenerate-image`, { index, prompt, model }, { timeoutMs: 0 }),
  remove: (id: string) =>
    fetch(`/api/backend/api/presentations/${encodeURIComponent(id)}`, {
      method: "DELETE",
      credentials: "include",
    }).then((r) => handle<void>(r)),
};

// ── admin ──
export type AdminStats = {
  users: number;
  admins: number;
  activeSessions: number;
  paymentsPaid: number;
  paymentsPending: number;
  paymentsFailed: number;
};
export type AdminUser = User;
export type AdminPayment = {
  id: string;
  userId: string;
  userEmail: string;
  provider: string;
  externalId: string;
  planId: string;
  amountMinor: number;
  currency: string;
  status: "pending" | "paid" | "failed" | "refunded";
  createdAt: string;
};
export type AdminSession = {
  id: string;
  userId: string;
  userEmail: string;
  userAgent: string;
  ip: string;
  expiresAt: string;
  createdAt: string;
};

// ── admin: dashboard / detail / audit / usage / content / system ──
// Result types for the richer admin endpoints (see the admin API contract).
// Shapes mirror the backend handler 1:1 so sections can destructure directly.

export type AdminOpCredits = { operation: string; credits: number };
export type AdminTrendPoint = { date: string; count: number };
export type AdminRevenueTrendPoint = { date: string; amountMinor: number };
export type AdminUsageTrendPoint = { date: string; credits: number };
export type AdminPlanCount = { plan: string; count: number };

export type AdminOverview = {
  users: { total: number; admins: number; newToday: number; new7d: number; new30d: number };
  revenue: {
    totalPaidMinor: number;
    paidCount: number;
    pendingCount: number;
    failedCount: number;
    refundedCount: number;
    usersOnPaidPlans: number;
    currency: string;
    byCurrency?: { currency: string; totalMinor: number; count: number }[];
  };
  sessions: { active: number };
  plans: AdminPlanCount[];
  content: {
    chats: number;
    messages: number;
    images: number;
    videos: number;
    presentations: number;
    projects: number;
    agentRuns: number;
    connectors: number;
  };
  usage: { creditsThisMonth: number; byOperation: AdminOpCredits[] };
  signupTrend: AdminTrendPoint[];
  revenueTrend: AdminRevenueTrendPoint[];
  usageTrend: AdminUsageTrendPoint[];
  mediaTrend: AdminTrendPoint[];
  sessionTrend: AdminTrendPoint[];
  subTrend: AdminTrendPoint[];
  recentSignups: { id: string; email: string; plan: string; createdAt: string }[];
  recentPayments: {
    id: string;
    userEmail: string;
    planId: string;
    amountMinor: number;
    currency: string;
    status: AdminPayment["status"];
    createdAt: string;
  }[];
};

export type AdminUserDetail = {
  user: {
    id: string;
    email: string;
    displayName: string;
    plan: string;
    isAdmin: boolean;
    createdAt: string;
    emailVerified: boolean;
    mfaEnabled: boolean;
    lastActiveAt: string | null;
    suspended: boolean;
  };
  usage: {
    creditsThisMonth: number;
    total: number;
    byOperation: { operation: string; credits: number; count: number }[];
  };
  content: {
    chats: number;
    images: number;
    videos: number;
    presentations: number;
    projects: number;
    agentRuns: number;
    connectors: number;
  };
  sessions: { id: string; ip: string; userAgent: string; createdAt: string; expiresAt: string }[];
  payments: {
    id: string;
    planId: string;
    amountMinor: number;
    currency: string;
    status: AdminPayment["status"];
    createdAt: string;
  }[];
  recentActivity: { action: string; details: unknown; ip: string; createdAt: string }[];
};

export type AdminAuditEvent = {
  id: string;
  actorId: string | null;
  actorEmail: string | null;
  targetId: string | null;
  targetEmail: string | null;
  action: string;
  details: unknown;
  ip: string;
  userAgent: string;
  createdAt: string;
};

export type AdminUsageReport = {
  trend: { date: string; credits: number; operations: number }[];
  byOperation: { operation: string; credits: number; count: number }[];
  byModel: { model: string; credits: number; count: number }[];
  topUsers: { userId: string; email: string; credits: number }[];
  totalCredits: number;
  totalOps: number;
};

export type AdminContentReport = {
  counts: {
    chats: number;
    images: number;
    videos: number;
    presentations: number;
    projects: number;
    agentRuns: number;
  };
  recent: {
    media: {
      id: string;
      userEmail: string;
      kind: string;
      model: string;
      prompt: string;
      status: string;
      sizeBytes: number;
      createdAt: string;
    }[];
    presentations: {
      id: string;
      userEmail: string;
      title: string;
      theme: string;
      locale: string;
      slides: number;
      createdAt: string;
    }[];
    chats: { id: string; userEmail: string; title: string; model: string; createdAt: string }[];
    projects: { id: string; userEmail: string; name: string; createdAt: string }[];
  };
};

export type AdminSystemInfo = {
  plans: { id: string; name: string; price: number; credits: number; models: string[] }[];
  models: {
    text: { id: string; name: string }[];
    image: { id: string; name: string }[];
    video: { id: string; name: string }[];
  };
  health: { db: "ok" | "down"; nowUTC: string };
  totals: { users: number; activeSessions: number; auditEvents: number };
};

// ── Chats (persisted conversations) ──
//
// `feature` is "" for main-dashboard chats and a feature slug
// ("image" / "presentation" / …) for chats started from a feature page.
// The sidebar filters by feature so each feature has its own history; the
// general History row uses ?feature=general (NULL / empty backend-side).
export type Chat = {
  id: string;
  title: string;
  model: string;
  mode: string;
  feature?: string;
  projectId?: string;
  // Active-branch leaf (conversation branching): the id of the last message on
  // the path the UI should render. The frontend walks parentId up from here to
  // reconstruct the visible linear conversation. Empty/absent on chats with no
  // messages or from list/create (only the GET + set-active-leaf paths set it).
  activeLeafId?: string;
  createdAt: string;
  updatedAt: string;
};
export type ChatMessageRow = {
  id: string;
  chatId: string;
  // Tree parent (conversation branching): the message this one was forked from.
  // Absent/null = a root message. Drives the < N/M > version switcher.
  parentId?: string | null;
  role: "user" | "assistant" | "system";
  content: string;
  citations?: unknown;
  meta?: unknown;
  createdAt: string;
};
export const chats = {
  // `feature` filters chats by ownership:
  //   undefined          → every chat the user has (admin/debug only)
  //   "general"          → only main-dashboard chats (feature_slug IS NULL)
  //   <slug>             → only chats started from /features/<slug>
  // Pass `project` (a project id) to list that project's threads; otherwise
  // `feature` partitions general vs per-feature chats.
  list:        (feature?: string, project?: string) => {
    const p = new URLSearchParams();
    if (project) p.set("project", project);
    else if (feature) p.set("feature", feature);
    const qs = p.toString();
    return api.get<Chat[]>(`/api/chats${qs ? `?${qs}` : ""}`);
  },
  create:      (title: string, model: string, mode: string, feature?: string, projectId?: string) =>
    api.post<Chat>("/api/chats", { title, model, mode, feature, projectId }),
  get:         (id: string) => api.get<Chat>(`/api/chats/${encodeURIComponent(id)}`),
  // `before` is a message id cursor for paging into older history. The
  // backend caps a page at 1000 (newest-first, returned ASC) and supports
  // `?before=<id>` to fetch the page preceding that row; omit it for the
  // most recent page. Without a cursor, chats with >1000 messages silently
  // truncate their oldest turns.
  messages:    (id: string, before?: string) =>
    api.get<ChatMessageRow[]>(
      `/api/chats/${encodeURIComponent(id)}/messages${before ? `?before=${encodeURIComponent(before)}` : ""}`
    ),
  // Full-history load: page backward through `messages(id, before)` until the
  // whole conversation is in hand, so a reload of a long-running chat doesn't
  // start mid-conversation. A single `messages()` call returns only the newest
  // page (backend caps at 500, newest-first → ASC); buildTree would then re-root
  // any turn whose parent fell outside that window, silently dropping every turn
  // before it — and the model would receive a transcript missing the start.
  //
  // Strategy: fetch the newest page, then keep requesting the page that PRECEDES
  // the oldest row we hold (cursor = first row's id) until a short page comes
  // back (no more history) or we hit a hard safety cap. Pages arrive ASC, so we
  // PREPEND older pages to keep the combined list in chronological order.
  // PAGE_SIZE mirrors the backend's documented per-page cap; MAX_MESSAGES bounds
  // pathological histories so this can't loop unbounded or exhaust memory.
  allMessages: async (id: string): Promise<ChatMessageRow[]> => {
    const PAGE_SIZE = 1000;      // backend page cap = maxMessagesPerList (backend/internal/chats/chats.go)
    const MAX_MESSAGES = 20000;  // hard ceiling: ~20 pages, then stop paging
    let all = await chats.messages(id);
    // A first page shorter than the cap means there's nothing older to fetch.
    if (all.length < PAGE_SIZE) return all;
    // Walk backward from the oldest loaded row.
    for (let guard = 0; guard < 200; guard++) {
      const oldest = all[0];
      if (!oldest) break;
      const older = await chats.messages(id, oldest.id);
      if (older.length === 0) break;          // reached the start
      all = older.concat(all);                // older page is chronologically first
      if (older.length < PAGE_SIZE) break;    // partial page → no more history
      if (all.length >= MAX_MESSAGES) break;  // safety cap
    }
    return all;
  },
  // `clientMsgId` is an optional per-logical-turn idempotency token. When the
  // composer reuses the SAME id across Retry attempts, the backend can UPSERT /
  // ON CONFLICT DO NOTHING on (chat_id, client_msg_id) so a retried prompt is
  // persisted once, not duplicated. Optional + omitted by default → current
  // (unconditional-insert) behavior is preserved until callers opt in.
  append:      (id: string, body: { role: string; content: string; citations?: unknown; meta?: unknown; clientMsgId?: string; parentId?: string; root?: boolean }) =>
    api.post<ChatMessageRow>(`/api/chats/${encodeURIComponent(id)}/messages`, body),
  // Conversation branching: re-point the chat's active leaf to `leafId` (the head
  // of the branch the user switched to via < N/M >). Persists the choice so it
  // survives a reload. Returns the updated chat (with activeLeafId set).
  setActiveLeaf: (id: string, leafId: string) =>
    api.post<Chat>(`/api/chats/${encodeURIComponent(id)}/active-leaf`, { leafId }),
  rename:      async (id: string, title: string): Promise<Chat> => {
    const r = await fetch(`/api/backend/api/chats/${encodeURIComponent(id)}`, {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title }),
    });
    return handle<Chat>(r);
  },
  remove:      (id: string) =>
    fetch(`/api/backend/api/chats/${encodeURIComponent(id)}`, {
      method: "DELETE", credentials: "include",
    }).then((r) => handle<void>(r)),
};

// ── Projects ──
export type Project = {
  id: string;
  name: string;
  description: string;
  icon: string;          // emoji glyph picked at create time, "" if unset
  instructions: string;  // custom system-prompt prefix for the agent
  defaultModel: string;  // pinned model id for this project ("" → app default)
  fileCount: number;
  createdAt: string;
  updatedAt: string;
};
export type CreateProjectInput = {
  name: string;
  description?: string;
  icon?: string;
  instructions?: string;
};
export type ProjectFile = {
  id: string;
  projectId: string;
  name: string;
  mime: string;
  sizeBytes: number;
  md5: string;
  hasText: boolean;
  chunkCount: number;
  createdAt: string;
};
export type ProjectChunk = {
  id: string;
  fileId: string;
  fileName: string;
  idx: number;
  content: string;
  score: number;
};
export type ProjectMemoryItem = {
  id: string;
  kind: string;     // 'fact' | 'preference' | 'connector_state'
  content: string;
  source: string;   // 'user' | 'inferred' | 'connector:<id>'
  createdAt: string;
};

export const projects = {
  list:   () => api.get<Project[]>("/api/projects"),
  create: (input: CreateProjectInput) =>
    api.post<Project>("/api/projects", {
      name: input.name,
      description: input.description || "",
      icon: input.icon || "",
      instructions: input.instructions || "",
    }),
  get:    (id: string) => api.get<Project>(`/api/projects/${encodeURIComponent(id)}`),
  update: async (id: string, patch: Partial<Pick<Project, "name"|"description"|"icon"|"instructions"|"defaultModel">>): Promise<Project> => {
    const r = await fetch(`/api/backend/api/projects/${encodeURIComponent(id)}`, {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    });
    return handle<Project>(r);
  },
  remove: (id: string) =>
    fetch(`/api/backend/api/projects/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "include" })
      .then((r) => handle<void>(r)),
  files:  (id: string) => api.get<ProjectFile[]>(`/api/projects/${encodeURIComponent(id)}/files`),
  upload: async (id: string, file: File): Promise<ProjectFile> => {
    const fd = new FormData();
    fd.append("file", file);
    const r = await fetch(`/api/backend/api/projects/${encodeURIComponent(id)}/files`, {
      method: "POST",
      credentials: "include",
      body: fd,
    });
    return handle<ProjectFile>(r);
  },
  removeFile: (projectId: string, fileId: string) =>
    fetch(`/api/backend/api/projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(fileId)}`, {
      method: "DELETE",
      credentials: "include",
    }).then((r) => handle<void>(r)),
  // RAG retrieval for the project chat. POST (not GET) so the full user query
  // travels in a JSON body — a GET put `q` in the URL where long prompts were
  // truncated (~1000 chars, losing RAG signal) and risked HTTP 414. The server
  // caps `q` (~4000 chars, rune-safe); response shape is unchanged (ProjectChunk[]).
  context: (id: string, q: string) =>
    api.post<ProjectChunk[]>(`/api/projects/${encodeURIComponent(id)}/context`, { q }),
  memory: (id: string) =>
    api.get<ProjectMemoryItem[]>(`/api/projects/${encodeURIComponent(id)}/memory`),
  // `kind` is optional ('fact' | 'preference' | …); omitted → backend default.
  addMemory: (id: string, content: string, kind?: string) =>
    api.post<ProjectMemoryItem>(`/api/projects/${encodeURIComponent(id)}/memory`, { content, kind }),
  removeMemory: (projectId: string, memId: string) =>
    fetch(`/api/backend/api/projects/${encodeURIComponent(projectId)}/memory/${encodeURIComponent(memId)}`, {
      method: "DELETE",
      credentials: "include",
    }).then((r) => handle<void>(r)),
};

// ── Usage metering (per-plan monthly credit caps) ──────────────────────────
export type UsageSummary = { plan: string; used: number; limit: number; remaining: number };
export const usage = {
  get: () => api.get<UsageSummary>("/api/usage"),
};

// ── Public answer snapshots (zero-login trial share/remix loop, P4) ─────────
export type SharedAnswer = { title: string; content: string; citations?: unknown };
export const share = {
  create: (payload: { title?: string; content: string; citations?: unknown }) =>
    api.post<{ id: string }>("/api/share", payload),
  get: (id: string) => api.get<SharedAnswer>(`/api/share/${encodeURIComponent(id)}`),
};

// ── Artifacts (Canvas: save + version history + public share links) ─────────
//
// An artifact is a self-contained model-generated deliverable already rendered
// by the Canvas system (CanvasDrawer / InlineArtifact). Persisting it gives it
// an id, an append-only version timeline, and an optional capability URL.
//
// TWO "Artifact" TYPES EXIST ON PURPOSE and they are not interchangeable:
//   * lib/canvas-context#Artifact — the IN-MEMORY thing on screen (code, kind,
//     title, optional savedId/version once it has been persisted);
//   * this one — the PERSISTED row. Import it aliased (`type ApiArtifact`) in
//     any file that also touches the canvas type.
//
// HISTORY IS APPEND-ONLY. There is no "update the code of version N" endpoint
// and there is deliberately none here: a save writes a NEW version and bumps
// head_version, and "restore v2" means "append v2's code as v5". Every version
// the user ever saw stays reachable, matching how chats/decks treat history.
export type ArtifactKind = "html" | "svg" | "document" | "code";

export type ApiArtifact = {
  id: string;
  title: string;
  kind: ArtifactKind;
  // Only meaningful for kind "code" (e.g. "python"); "" everywhere else. NOT
  // optional on the wire — the column is NOT NULL DEFAULT ''.
  language: string;
  // Which version is current. Version numbers are 1-based and contiguous.
  headVersion: number;
  // NULL until the artifact is shared. Present → `/a/${shareId}` is live and
  // PUBLIC to anyone holding the URL (capability URL, no expiry).
  shareId: string | null;
  // Origin chat, or null (ON DELETE SET NULL — deleting the chat keeps the
  // artifact, so this legitimately turns null on a row that once had one).
  chatId: string | null;
  createdAt: string;
  updatedAt: string;
};

// One row of the version timeline (metadata only — no code).
export type ArtifactVersionMeta = { version: number; prompt: string; createdAt: string };

// A single version's full payload: the artifact envelope + the code of the
// version being read + the whole timeline (newest first) for the history list.
// `version` is the version this `code` belongs to, which is NOT necessarily
// `headVersion` (reading /versions/2 of a 5-version artifact returns
// version: 2, headVersion: 5). Render the header off headVersion and the
// preview off version, or an older preview will claim to be current.
export type ArtifactDetail = ApiArtifact & {
  code: string;
  version: number;
  versions: ArtifactVersionMeta[];
};

// What the PUBLIC share endpoint returns — deliberately a strict SUBSET of
// ArtifactDetail. The server never sends user_id, chatId, updatedAt or the
// version list to an unauthenticated reader, so this type omits them rather
// than promising fields that arrive undefined (a public page that typed this
// as ArtifactDetail would crash on `.versions.map`).
export type SharedArtifact = Pick<
  ArtifactDetail,
  "id" | "title" | "kind" | "language" | "code" | "version" | "createdAt"
>;

export type CreateArtifactInput = {
  title: string;
  kind: ArtifactKind;
  code: string;
  language?: string;
  prompt?: string;
  chatId?: string;
};

export const artifacts = {
  // Creates the artifact AND its version 1 in one call (201).
  create: (input: CreateArtifactInput) =>
    api.post<ApiArtifact>("/api/artifacts", {
      title: input.title,
      kind: input.kind,
      code: input.code,
      language: input.language || "",
      prompt: input.prompt || "",
      // Omit rather than send "" — chat_id is a UUID FK, and an empty string
      // is not a UUID (the backend would have to special-case it).
      ...(input.chatId ? { chatId: input.chatId } : {}),
    }),
  // Current user's artifacts, newest first. Envelope-wrapped ({artifacts:[…]})
  // per the contract — unwrap at the call site.
  list: () => api.get<{ artifacts: ApiArtifact[] }>("/api/artifacts"),
  // Head version + the full version list.
  get: (id: string) => api.get<ArtifactDetail>(`/api/artifacts/${encodeURIComponent(id)}`),
  // One specific version's code (same envelope; `version` is the one you asked
  // for, `headVersion` still points at the current one).
  version: (id: string, n: number) =>
    api.get<ArtifactDetail>(`/api/artifacts/${encodeURIComponent(id)}/versions/${encodeURIComponent(String(n))}`),
  // Append a version and bump head. `prompt` is the one-line "what changed"
  // shown in the history timeline; it is stored as '' when omitted.
  addVersion: (id: string, code: string, prompt?: string) =>
    api.post<ArtifactDetail>(`/api/artifacts/${encodeURIComponent(id)}/versions`, { code, prompt: prompt || "" }),
  // Rename. PATCH has no api.* helper (the wrapper only exposes get/post), so
  // this is a hand-rolled fetch through handle() like chats.rename/projects.update.
  rename: async (id: string, title: string): Promise<ApiArtifact> => {
    const r = await fetch(`/api/backend/api/artifacts/${encodeURIComponent(id)}`, {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title }),
    });
    return handle<ApiArtifact>(r);
  },
  // 204, no body — handle<void>() still reads the body first so a 4xx/5xx
  // carries a real message and a 401 trips the session watchdog.
  remove: (id: string) =>
    fetch(`/api/backend/api/artifacts/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "include" })
      .then((r) => handle<void>(r)),
  // Idempotent: re-sharing an already-shared artifact returns the SAME shareId
  // rather than rotating it, so an existing link never silently dies.
  share: (id: string) =>
    api.post<{ shareId: string }>(`/api/artifacts/${encodeURIComponent(id)}/share`),
  // Revoke: sets share_id NULL, so every copy of the old URL 404s immediately.
  // A later share() mints a NEW id — the revoked link never comes back.
  unshare: (id: string) =>
    fetch(`/api/backend/api/artifacts/${encodeURIComponent(id)}/share`, { method: "DELETE", credentials: "include" })
      .then((r) => handle<void>(r)),
  // PUBLIC — no auth. `shareId` is the capability; anyone holding it can read.
  // Still goes through the same proxy/credentials path (a signed-in owner
  // hitting their own link is fine); the server ignores the session here.
  shared: (shareId: string) =>
    api.get<SharedArtifact>(`/api/artifacts/shared/${encodeURIComponent(shareId)}`),
};

// ── Media generation (Alibaba Model Studio / DashScope) ────────────────────
// Image is synchronous (one call → url).
export type AspectRatio = "1:1" | "16:9" | "9:16" | "4:3" | "3:4";
export type ImageGenOpts = {
  negativePrompt?: string;
  aspect?: AspectRatio;
  seed?: number;   // 0/undefined → random
  n?: number;      // batch 1..4
  feature?: string;
  // Cinema conditions character/scene stills on an uploaded reference image.
  inputAssetId?: string;
};
export const media = {
  // Image generation is synchronous and slow: DashScope synth (~10-30s) plus a
  // per-image download routinely crosses the 30s default deadline. Opt OUT of
  // the client timeout ({ timeoutMs: 0 }) and rely on the proxy's 10-min
  // ceiling — otherwise a long-but-successful (already-billed) generation is
  // aborted with a TimeoutError and the result is lost.
  image:       (model: string, prompt: string, opts: ImageGenOpts = {}) =>
    api.post<{ images: string[] }>("/api/generate/image", {
      model, prompt,
      negativePrompt: opts.negativePrompt || "",
      aspect: opts.aspect || "1:1",
      seed: opts.seed && opts.seed > 0 ? opts.seed : 0,
      n: opts.n && opts.n > 0 ? opts.n : 1,
      feature: opts.feature || "",
      inputAssetId: opts.inputAssetId || "",
    }, { timeoutMs: 0 }),
  // Submit kicks off an async render that can take a while to even enqueue;
  // opt out of the 30s deadline like image() so a slow submit isn't aborted.
  // The composer's video-settings panel resolves the right backend param per
  // model (size for classic Wan t2v / resolution for wan2.7+happyhorse) via
  // lib/models.ts videoParamsFor, plus a duration in seconds. aspect is kept as
  // a backwards-compat fallback the backend maps when size+resolution are empty.
  videoSubmit: (model: string, prompt: string, opts: { aspect?: AspectRatio; size?: string; resolution?: string; duration?: number; feature?: string; imageAssetId?: string } = {}) =>
    api.post<{ taskId: string }>("/api/generate/video", {
      model, prompt,
      aspect: opts.aspect || "16:9",
      size: opts.size || "",
      resolution: opts.resolution || "",
      duration: opts.duration || 0,
      feature: opts.feature || "",
      // Cinema seeds each clip from the scene still it just generated.
      imageAssetId: opts.imageAssetId || "",
    }, { timeoutMs: 0 }),
  videoPoll:   (taskId: string) =>
    api.get<{ status: VideoTaskStatus; url: string }>(`/api/generate/video/${encodeURIComponent(taskId)}`),
  // Cinema's single-file export: server-side ffmpeg concat of the scene clips
  // in order. Takes asset ids, not URLs, so the backend re-resolves ownership
  // per id rather than trusting a client-supplied path.
  concat:      (ids: string[]) => api.post<{ url: string }>("/api/media/concat", { ids }, { timeoutMs: 0 }),
  // Upload an image/audio file → owner-scoped media asset. `feature` tags it for
  // gallery filtering. Returns the asset id/url.
  upload:      async (file: File, feature = ""): Promise<{ id: string; url: string; kind: string; name: string }> => {
    const fd = new FormData();
    fd.append("file", file);
    if (feature) fd.append("feature", feature);
    const r = await fetch(`${BASE}/api/media/upload`, { method: "POST", credentials: "include", body: fd });
    // Route through handle() (like projects.upload) so a mid-session 401 fires
    // the on401 watchdog (→ /login), the backend error body is read before
    // throwing, and a non-JSON 2xx becomes a standardized non_json_response.
    return handle<{ id: string; url: string; kind: string; name: string }>(r);
  },
  // Gallery — durable, self-hosted assets (generation persists every result).
  gallery:     () => api.get<MediaAsset[]>("/api/media"),
  remove:      (id: string) =>
    fetch(`/api/backend/api/media/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "include" })
      .then((r) => handle<void>(r)),
};

export type VideoTaskStatus = "PENDING" | "RUNNING" | "SUCCEEDED" | "FAILED" | string;

export type MediaAsset = {
  id: string;
  url: string;       // browser-usable, proxy-relative (/api/backend/api/media/<id>)
  kind: "image" | "video" | "audio" | string;
  model: string;
  prompt: string;
  feature?: string;
  createdAt: string;
};

export type CinemaChatSummary = { id: string; title: string; updatedAt: string };
export type CinemaChatFull = { id: string; title: string; messages: unknown[]; updatedAt: string };
export const cinemaChats = {
  list: () => api.get<CinemaChatSummary[]>("/api/cinema/chats"),
  get: (id: string) => api.get<CinemaChatFull>(`/api/cinema/chats/${encodeURIComponent(id)}`),
  save: async (id: string, title: string, messages: unknown): Promise<{ id: string }> => {
    const r = await fetch(`/api/backend/api/cinema/chats/${encodeURIComponent(id)}`, {
      method: "PUT",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title, messages }),
    });
    return handle<{ id: string }>(r);
  },
  remove: (id: string) =>
    fetch(`/api/backend/api/cinema/chats/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "include" })
      .then((r) => handle<void>(r)),
};

// ── Features ─────────────────────────────────────────────────────────────
// Per-feature workspace (Image, Presentation). The backend upserts
// on first GET so the frontend never has to handle a 404 for one of the
// fixed slugs. Each feature stores instructions, connectors, and a flat
// file list (PDFs/text uploaded for grounding).
export type FeatureFile = {
  id: string;
  name: string;
  size: number;
  mime: string;
  createdAt: string;
};
export type Feature = {
  slug: string;
  instructions: string;
  connectors: string[];  // mcp ids the user wants used for this feature
  files: FeatureFile[];
  updatedAt: string;
};
export type FeaturePatch = Partial<Pick<Feature, "instructions" | "connectors">>;

export const features = {
  get: (slug: string) => api.get<Feature>(`/api/features/${encodeURIComponent(slug)}`),
  update: async (slug: string, patch: FeaturePatch): Promise<Feature> => {
    // Route through handle() so an expired-session 401 fires the global
    // watchdog (handle() calls on401() on 401), matching the call()-based
    // endpoints — the inline fetch+parse this replaced never did.
    const r = await fetch(`/api/backend/api/features/${encodeURIComponent(slug)}`, {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    });
    return handle<Feature>(r);
  },
  upload: async (slug: string, files: FileList): Promise<Feature> => {
    const fd = new FormData();
    for (const f of Array.from(files)) fd.append("file", f);
    const r = await fetch(`/api/backend/api/features/${encodeURIComponent(slug)}/files`, {
      method: "POST",
      credentials: "include",
      body: fd,
    });
    return handle<Feature>(r);
  },
  removeFile: async (slug: string, fileId: string): Promise<Feature> => {
    const r = await fetch(
      `/api/backend/api/features/${encodeURIComponent(slug)}/files/${encodeURIComponent(fileId)}`,
      { method: "DELETE", credentials: "include" },
    );
    return handle<Feature>(r);
  },
};

// ── Phase-2 read-only entity surfaces (entities.go) ──
export type AdminMediaRow = {
  id: string; userId: string; userEmail: string; kind: string; model: string;
  prompt: string; status: string; mime: string; sizeBytes: number; createdAt: string;
};
export type AdminProjectRow = {
  id: string; userId: string; userEmail: string; name: string; icon: string;
  defaultModel: string; files: number; chunks: number; createdAt: string; updatedAt: string;
};
export type AdminDeckRow = {
  id: string; userId: string; userEmail: string; title: string; theme: string;
  locale: string; version: number; slides: number; createdAt: string; updatedAt: string;
};
export type AdminDeckJobRow = {
  id: string; userId: string; userEmail: string; phase: string; deckId: string;
  error: string; createdAt: string; updatedAt: string;
};
export type AdminShareRow = {
  id: string; userId: string; userEmail: string; title: string; createdAt: string;
};
export type AdminFeatureRow = {
  userId: string; userEmail: string; slug: string; connectors: number; updatedAt: string;
};
export type AdminLedgerRow = {
  id: string; userId: string; userEmail: string; operation: string; credits: number;
  model: string; note: string; createdAt: string;
};
export type AdminChatRow = {
  id: string; userId: string; userEmail: string; title: string; model: string;
  featureSlug: string; projectId: string; messages: number; createdAt: string; updatedAt: string; deletedAt: string;
};

// Build a query string from a filter object: drop undefined/empty values,
// always send a limit + offset default so pagination is well-defined.
function adminQS(o: Record<string, string | number | undefined>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) {
    if (v === undefined || v === "") continue;
    p.set(k, String(v));
  }
  if (!p.has("limit")) p.set("limit", "50");
  if (!p.has("offset")) p.set("offset", "0");
  return p.toString();
}

export const admin = {
  stats:         () => api.get<AdminStats>("/api/admin/stats"),
  users:         (q = "", limit = 50, offset = 0) =>
    api.get<{ users: AdminUser[]; limit: number; offset: number }>(
      `/api/admin/users?q=${encodeURIComponent(q)}&limit=${limit}&offset=${offset}`
    ),
  // Throw on non-2xx so admin UI surfaces failures instead of silently
  // ignoring 401/403/500 (the previous .then((r) => r.json()) treated
  // every response as success, leaving operators confused).
  // NOTE: the API contract supports only plan/displayName here — admin status
  // is toggled via the dedicated promote/demote endpoints below, NOT by
  // PATCHing isAdmin (the backend ignores it on this route).
  updateUser:    async (id: string, patch: Partial<{ plan: string; displayName: string }>) => {
    const r = await fetch(`/api/backend/api/admin/users/${encodeURIComponent(id)}`, {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (!r.ok) throw new Error(`updateUser: HTTP ${r.status}`);
    return r.json();
  },
  // Promote/demote use the dedicated endpoints — the admin-toggle path must
  // go through these, not updateUser({ isAdmin }), which the backend drops.
  promoteUser:   async (id: string) => {
    const r = await fetch(`/api/backend/api/admin/users/${encodeURIComponent(id)}/promote`, {
      method: "POST",
      credentials: "include",
    });
    if (!r.ok) throw new Error(`promoteUser: HTTP ${r.status}`);
    return r.json() as Promise<{ ok: boolean }>;
  },
  demoteUser:    async (id: string) => {
    const r = await fetch(`/api/backend/api/admin/users/${encodeURIComponent(id)}/demote`, {
      method: "POST",
      credentials: "include",
    });
    if (!r.ok) throw new Error(`demoteUser: HTTP ${r.status}`);
    return r.json() as Promise<{ ok: boolean }>;
  },
  // Reversible ban. suspend sets a flag + revokes the user's sessions (they're
  // logged out and blocked from signing in); unsuspend lifts it. No data deleted.
  suspendUser:   async (id: string) => {
    const r = await fetch(`/api/backend/api/admin/users/${encodeURIComponent(id)}/suspend`, {
      method: "POST",
      credentials: "include",
    });
    return handle<{ ok: boolean }>(r);
  },
  unsuspendUser: async (id: string) => {
    const r = await fetch(`/api/backend/api/admin/users/${encodeURIComponent(id)}/unsuspend`, {
      method: "POST",
      credentials: "include",
    });
    return handle<{ ok: boolean }>(r);
  },
  deleteUser:    async (id: string) => {
    const r = await fetch(`/api/backend/api/admin/users/${encodeURIComponent(id)}`, {
      method: "DELETE",
      credentials: "include",
    });
    if (!r.ok) throw new Error(`deleteUser: HTTP ${r.status}`);
    return r.json();
  },
  payments:      (status = "", limit = 50, offset = 0) =>
    api.get<{ payments: AdminPayment[]; limit: number; offset: number }>(
      `/api/admin/payments?status=${encodeURIComponent(status)}&limit=${limit}&offset=${offset}`
    ),
  updatePayment: async (id: string, status: AdminPayment["status"]) => {
    const r = await fetch(`/api/backend/api/admin/payments/${encodeURIComponent(id)}`, {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status }),
    });
    return handle<{ ok: boolean }>(r);
  },
  sessions:      () => api.get<{ sessions: AdminSession[] }>("/api/admin/sessions"),
  revokeSession: async (id: string) => {
    const r = await fetch(`/api/backend/api/admin/sessions/${encodeURIComponent(id)}`, {
      method: "DELETE",
      credentials: "include",
    });
    return handle<{ ok: boolean }>(r);
  },

  // ── richer dashboard endpoints ──
  overview:    () => api.get<AdminOverview>("/api/admin/overview"),
  userDetail:  (id: string) =>
    api.get<AdminUserDetail>(`/api/admin/users/${encodeURIComponent(id)}/detail`),
  // Grant `credits` to a user (positive grants; see contract — the backend
  // records a negative usage_ledger row so "used = SUM(credits)" decreases).
  grantCredits: (id: string, credits: number, note?: string) =>
    api.post<{ ok: boolean }>(`/api/admin/users/${encodeURIComponent(id)}/credits`, { credits, note }),
  audit:       (opts: { action?: string; q?: string; limit?: number; offset?: number } = {}) => {
    const p = new URLSearchParams();
    if (opts.action) p.set("action", opts.action);
    if (opts.q) p.set("q", opts.q);
    p.set("limit", String(opts.limit ?? 50));
    p.set("offset", String(opts.offset ?? 0));
    return api.get<{ events: AdminAuditEvent[]; limit: number; offset: number }>(
      `/api/admin/audit?${p.toString()}`
    );
  },
  usage:       (days = 30) =>
    api.get<AdminUsageReport>(`/api/admin/usage?days=${days}`),
  content:     () => api.get<AdminContentReport>("/api/admin/content"),
  system:      () => api.get<AdminSystemInfo>("/api/admin/system"),

  // ── read-only entity surfaces (all pure GET; sensitive columns omitted server-side) ──
  media:         (o: { q?: string; kind?: string; status?: string; limit?: number; offset?: number } = {}) =>
    api.get<{ media: AdminMediaRow[]; limit: number; offset: number }>(`/api/admin/media?${adminQS(o)}`),
  projects:      (o: { q?: string; limit?: number; offset?: number } = {}) =>
    api.get<{ projects: AdminProjectRow[]; limit: number; offset: number }>(`/api/admin/projects?${adminQS(o)}`),
  presentations: (o: { q?: string; limit?: number; offset?: number } = {}) =>
    api.get<{ presentations: AdminDeckRow[]; limit: number; offset: number }>(`/api/admin/presentations?${adminQS(o)}`),
  deckJobs:      (o: { q?: string; phase?: string; limit?: number; offset?: number } = {}) =>
    api.get<{ jobs: AdminDeckJobRow[]; limit: number; offset: number }>(`/api/admin/deck-jobs?${adminQS(o)}`),
  shares:        (o: { q?: string; limit?: number; offset?: number } = {}) =>
    api.get<{ shares: AdminShareRow[]; limit: number; offset: number }>(`/api/admin/shares?${adminQS(o)}`),
  features:      (o: { q?: string; slug?: string; limit?: number; offset?: number } = {}) =>
    api.get<{ features: AdminFeatureRow[]; limit: number; offset: number }>(`/api/admin/features?${adminQS(o)}`),
  ledger:        (o: { q?: string; operation?: string; limit?: number; offset?: number } = {}) =>
    api.get<{ entries: AdminLedgerRow[]; limit: number; offset: number }>(`/api/admin/ledger?${adminQS(o)}`),
  chats:         (o: { q?: string; feature?: string; deleted?: string; limit?: number; offset?: number } = {}) =>
    api.get<{ chats: AdminChatRow[]; limit: number; offset: number }>(`/api/admin/chats?${adminQS(o)}`),
};
