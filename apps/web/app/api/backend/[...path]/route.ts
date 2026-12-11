// Runtime proxy from /api/backend/* to the Go backend.
//
// We deliberately handle this in a route handler instead of a next.config.mjs
// rewrite because Next.js evaluates `rewrites()` at build time when using
// `output: "standalone"`, so process.env.BACKEND_URL set by Kubernetes never
// reaches the rewrite destination. A route handler runs per request and
// reads the env var fresh.
import { NextRequest, NextResponse } from "next/server";
import { sameOrigin } from "../../../lib/csrf";

const BACKEND_URL = process.env.BACKEND_URL || "http://localhost:8080";

// Don't forward these — they confuse the upstream, are auto-set by fetch,
// would let a client spoof their own IP / proxy chain, or would let a
// client smuggle a bearer token aimed at a different scope. Auth lives
// in the session cookie; an Authorization header from the browser is
// always either accidental or hostile.
const STRIP_REQ_HEADERS = new Set([
  "host", "content-length", "connection",
  "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "x-forwarded-port",
  "forwarded", "x-real-ip",
  // Strip any client-supplied x-client-ip — THIS proxy is the only thing
  // allowed to set it (from the verified LB value below). Without stripping,
  // a client could spoof their rate-limit identity.
  "x-client-ip",
  "authorization",
  // Strip Origin/Referer BEFORE forwarding. This proxy already enforces
  // same-origin itself (isCrossSite() below) for every state-changing
  // method, so it is the CSRF trust boundary — and in k8s the backend is
  // a ClusterIP only reachable through this proxy (NetworkPolicy blocks
  // everything else). Forwarding the browser's public-ingress Origin made
  // the backend's own originCSRFGuard 403 every write unless ops set
  // CORS_ALLOWED_ORIGINS/PUBLIC_BASE_URL to the exact (often IP-only,
  // unknown-until-deploy) ingress origin. With the headers stripped the
  // backend sees no Origin and falls through to session auth — secure,
  // and no fragile per-deploy origin config required.
  "origin", "referer",
]);
const STRIP_RES_HEADERS = new Set(["content-encoding", "content-length", "transfer-encoding", "connection"]);
// The desktop installer + electron-updater feed are served by the backend with
// an accurate Content-Length (and Accept-Ranges / Content-Range) so downloads
// show progress and can resume. For those EXACT paths we must not strip
// Content-Length — the proxy streams the body straight through unchanged, so the
// upstream length stays correct. (Content-Encoding is still stripped; these
// responses are uncompressed octet-stream/yaml, so the length always matches.)
const STRIP_RES_HEADERS_KEEP_LENGTH = new Set(["content-encoding", "transfer-encoding", "connection"]);
const DESKTOP_PASSTHROUGH_PATHS = new Set(["api/desktop/windows", "api/desktop/latest.yml"]);

// Allow-list of path prefixes this proxy will forward to. Without this,
// a client could reach /health, /metrics, or any future debug endpoint.
const ALLOWED_PREFIXES = ["api/"];

// Mutating methods carry the session cookie automatically, so we enforce
// a same-origin Origin/Referer check as a lightweight CSRF defence — a
// belt-and-braces complement to the SameSite cookie attribute.
// The check itself lives in apps/web/app/lib/csrf.ts so it can be unit-
// tested against the matrix of (origin, referer, host) combinations.
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function isCrossSite(req: NextRequest): boolean {
  return !sameOrigin({
    origin: req.headers.get("origin"),
    referer: req.headers.get("referer"),
    host: req.headers.get("host"),
  });
}

// On page unload the app persists an in-flight assistant turn via
// navigator.sendBeacon() POST to /api/backend/api/chats/<id>/messages
// (page.tsx pagehide handler). A Blob beacon can leave BOTH Origin and
// Referer unset, which sameOrigin() rejects → the proxy 403s the beacon
// and, because sendBeacon has no failure callback, the partial answer is
// silently lost. Carve out exactly that case — and only that case — so the
// refresh-safe persistence actually works.
//
// Why this is NOT a CSRF hole:
//   * The session cookie is SameSite=Strict (backend auth.go: CookieName
//     "aiworkspace_session"), so it rides ONLY on genuinely same-site
//     requests; a cross-origin attacker's POST never carries it, and the
//     backend would reject such a request as unauthenticated anyway.
//   * A real cross-origin browser POST ALWAYS sends an Origin header, so
//     "Origin AND Referer both absent" cannot be produced by a cross-site
//     attacker — only by a same-origin unload beacon.
// We require all three: the message-append path, both headers absent, and
// the session cookie present. Any one missing falls back to the normal
// same-origin guard.
const MESSAGE_APPEND_RE = /^api\/chats\/[^/]+\/messages$/;
const SESSION_COOKIE = "aiworkspace_session";

function isUnloadBeaconAppend(req: NextRequest, joined: string): boolean {
  if (req.method !== "POST") return false;
  if (!MESSAGE_APPEND_RE.test(joined)) return false;
  // Only when BOTH Origin and Referer are genuinely absent — if either is
  // present we defer to the standard same-origin check.
  if (req.headers.get("origin") || req.headers.get("referer")) return false;
  // Must carry the Strict session cookie (only same-site requests can).
  return req.cookies.get(SESSION_COOKIE)?.value ? true : false;
}

// Payment-provider webhooks (e.g. Polar → api/payments/<provider>/webhook) POST
// here from the provider's own servers, so they carry NO browser Origin/Referer
// and the same-origin CSRF guard would 403 them before they ever reach the
// backend. They are not CSRF-relevant: they carry no session cookie, and the
// backend cryptographically verifies every one against the provider's signing
// secret (Standard Webhooks) over the RAW body — which the proxy streams through
// untouched. That signature check, not same-origin, is the real authenticity
// boundary, so these exact paths bypass the CSRF gate. Anything else the backend
// still rejects (401 bad signature).
const PROVIDER_WEBHOOK_RE = /^api\/payments\/[^/]+\/webhook$/;
function isProviderWebhook(req: NextRequest, joined: string): boolean {
  return req.method === "POST" && PROVIDER_WEBHOOK_RE.test(joined);
}

// realClientIp extracts the caller's true IP from the inbound X-Forwarded-For.
// This request reached us through the GCP HTTP(S) load balancer, which appends
// "<client-ip>, <lb-ip>" to XFF — so the trustworthy client IP is the
// SECOND-TO-LAST element (the last is the LB itself; any value the client
// prepended sits further left and is ignored). We forward exactly this to the
// backend as X-Client-IP so per-IP rate limiting works per real client instead
// of collapsing to the single frontend-pod IP.
function realClientIp(req: NextRequest): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const parts = xff.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 2) return parts[parts.length - 2];
    if (parts.length === 1) return parts[0];
  }
  // Next may also surface a platform-resolved IP; last resort.
  return (req as unknown as { ip?: string }).ip || "";
}

async function proxy(
  req: NextRequest,
  ctx: { params: Promise<{ path: string[] }> }
): Promise<Response> {
  const { path } = await ctx.params;
  const joined = path.join("/");

  // Reject dot-segments BEFORE the allow-list check. The target string is
  // later resolved by fetch()/WHATWG-URL, which collapses `..` — so a path
  // whose segments decode to e.g. `api/../metrics` would pass
  // startsWith("api/") yet fetch would normalize the target to /metrics,
  // defeating the allow-list that exists to block /health, /metrics, and
  // other non-api backend routes. Any "." or ".." segment is never
  // legitimate here.
  if (path.some((s) => s === "." || s === "..")) {
    return NextResponse.json({ error: "not_proxied" }, { status: 404 });
  }

  if (!ALLOWED_PREFIXES.some((p) => joined.startsWith(p))) {
    return NextResponse.json({ error: "not_proxied" }, { status: 404 });
  }
  if (
    !SAFE_METHODS.has(req.method) &&
    isCrossSite(req) &&
    !isUnloadBeaconAppend(req, joined) &&
    !isProviderWebhook(req, joined)
  ) {
    return NextResponse.json({ error: "csrf_check_failed" }, { status: 403 });
  }

  const target = `${BACKEND_URL}/${joined}${req.nextUrl.search}`;

  // Defence-in-depth for the allow-list: the segment check above rejects literal
  // "." / ".." but not double-encoded forms (e.g. %252e%252e, which Next decodes
  // once to %2e%2e). fetch()/WHATWG-URL then collapses %2e%2e to ".." while
  // parsing `target`, so such a request could still resolve to /metrics or
  // /health. Validate the RESOLVED pathname — after that same normalization — so
  // nothing outside /api/ is ever forwarded, however the segments were encoded.
  if (!new URL(target).pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "not_proxied" }, { status: 404 });
  }

  const forwardHeaders = new Headers();
  req.headers.forEach((v, k) => {
    if (!STRIP_REQ_HEADERS.has(k.toLowerCase())) forwardHeaders.set(k, v);
  });
  // Set the ONE trusted client-IP header the backend reads for rate limiting
  // (it ignores XFF). Computed from the LB-verified XFF above; any inbound
  // x-client-ip was stripped, so this can't be spoofed through the proxy.
  const clientIp = realClientIp(req);
  if (clientIp) forwardHeaders.set("x-client-ip", clientIp);
  // Forward a single trusted X-Forwarded-Proto so the backend issues session +
  // CSRF cookies with the Secure flag on HTTPS (auth.isSecure reads this; the
  // proxy→backend hop itself is plain HTTP). The inbound value is set by the
  // GCP load balancer (https for real traffic); fall back to the request's own
  // protocol so local-dev http doesn't get Secure cookies the browser rejects.
  const fwdProto = req.headers.get("x-forwarded-proto")
    || (req.nextUrl.protocol === "https:" ? "https" : "http");
  forwardHeaders.set("x-forwarded-proto", fwdProto);

  // 10-minute hard ceiling so a hung backend can't pin a Node worker
  // forever. SSE streams (chat) legitimately run several minutes; a
  // shorter cap would kill them mid-response. Real per-request limits
  // are enforced in the Go layer via http.MaxBytesReader + context
  // timeouts; this is purely a last-resort circuit breaker.
  // The desktop installer is a ~78 MB binary streamed from the backend; on a
  // slow link it legitimately outruns the normal 10-min ceiling (78 MB at
  // ~1 Mbps is ~10 min). Give exactly that path a 30-min ceiling so slow
  // clients still finish; every other path keeps the tighter breaker.
  const ceilingMs = (joined === "api/desktop/windows" ? 30 : 10) * 60 * 1000;
  const init: RequestInit & { duplex?: "half"; signal?: AbortSignal } = {
    method: req.method,
    headers: forwardHeaders,
    redirect: "manual",
    // Abort the upstream call when EITHER the client disconnects (req.signal)
    // OR the ceiling hits. Without req.signal, a user navigating away
    // mid-stream left the backend → LLM generation running (and billing) for
    // the full window.
    signal: AbortSignal.any([req.signal, AbortSignal.timeout(ceilingMs)]),
  };
  if (req.method !== "GET" && req.method !== "HEAD") {
    // Stream the body straight through instead of buffering the whole
    // payload into a single ArrayBuffer. Buffering held every concurrent
    // upload (multipart FormData POSTs) fully in the Node worker's heap and
    // delayed the first byte until the entire body arrived, so the backend's
    // MaxBytesReader could never short-circuit an oversized stream early.
    // req.body is a web ReadableStream and duplex:"half" lets undici forward
    // bytes as they come in; the Go layer's size/timeout guards are the real
    // limit.
    init.body = req.body;
    init.duplex = "half";
  }

  let upstream: Response;
  try {
    upstream = await fetch(target, init);
  } catch (e) {
    // The upstream signal aborts for THREE distinct reasons (line 125):
    // the client disconnected (req.signal), the 10-min ceiling fired
    // (TimeoutError), or the connection genuinely failed. Conflating all
    // three as "backend_unreachable" 502 logged a false "upstream fetch
    // failed" error on every navigated-away SSE stream (drowning real
    // backend-down incidents) and mislabelled a timeout as the backend
    // being down. Disambiguate before falling through to the genuine-error
    // path.
    const name = (e as { name?: string } | null)?.name;
    if (name === "AbortError" && req.signal.aborted) {
      // Client closed the connection — the socket is already gone, so there
      // is nothing to return and nothing worth logging as an error.
      return new NextResponse(null, { status: 499 });
    }
    if (name === "TimeoutError") {
      console.warn("[/api/backend] upstream timeout:", target);
      return NextResponse.json({ error: "upstream_timeout" }, { status: 504 });
    }
    // Server-side log keeps the diagnostic value (the cluster-internal
    // BACKEND_URL + error chain) for ops. Echoing it to clients on a
    // 502 used to leak the internal Service DNS name + node error
    // detail — useful to attackers mapping the cluster topology.
    console.error("[/api/backend] upstream fetch failed:", target, e);
    return NextResponse.json(
      { error: "backend_unreachable" },
      { status: 502 }
    );
  }

  const stripRes = DESKTOP_PASSTHROUGH_PATHS.has(joined)
    ? STRIP_RES_HEADERS_KEEP_LENGTH
    : STRIP_RES_HEADERS;
  const respHeaders = new Headers();
  upstream.headers.forEach((v, k) => {
    if (!stripRes.has(k.toLowerCase())) respHeaders.set(k, v);
  });
  // The forEach above uses .set(), which OVERWRITES — so when the upstream
  // sends multiple Set-Cookie headers (e.g. session + CSRF together, or a
  // token rotation), only the last one would survive and the rest would be
  // silently dropped. Re-apply every Set-Cookie individually via the array
  // accessor so each cookie is forwarded as its own header entry.
  const setCookies = upstream.headers.getSetCookie?.();
  if (setCookies?.length) {
    respHeaders.delete("set-cookie");
    for (const c of setCookies) respHeaders.append("set-cookie", c);
  }

  return new NextResponse(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: respHeaders,
  });
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
export const OPTIONS = proxy;
export const HEAD = proxy;

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
