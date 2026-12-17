// Poly AI Assistant service worker.
//
// Strategy: stale-while-revalidate for static assets, network-with-
// offline-fallback for HTML navigations (NOT cached — see below).
// We deliberately do NOT cache /api/backend/* — those carry per-user
// auth state.

// VERSION is derived from the `?v=<buildId>` query string the client
// uses when calling navigator.serviceWorker.register (see
// apps/web/app/components/ServiceWorker.tsx). Each deploy passes a
// new buildId, so a fresh worker installs with fresh caches — the
// previous version stayed "v1" forever and the install handler
// never re-ran across deploys.
const swParams = new URLSearchParams(self.location.search);
const VERSION = swParams.get("v") || "dev";
// CACHE_EPOCH is a manual escape hatch, bumped in the sw.js SOURCE. The `?v=`
// build id only rotates the cache for visitors whose PAGE JS is already fresh
// enough to register the new build id — a user stranded on a stale worker keeps
// re-registering their OLD `?v=`, so `VERSION` never advances for them and the
// per-deploy rotation can't reach them. Because this constant lives in the
// worker's own bytes, ANY change to it changes sw.js, which is what the browser
// diffs on its update check (reg.update() on focus / on navigation) — so bumping
// it force-installs a new worker for EVERYONE, including the stranded ones, and
// the new cache name it yields makes the activate handler below purge every
// prior cache. Bump this whenever a bad worker generation needs to be evicted
// fleet-wide (e.g. a past sw.js that cached HTML navigations and stranded users
// on a previous deploy's CSS/JS).
const CACHE_EPOCH = "3";
const STATIC_CACHE = `aiworkspace-static-${VERSION}-${CACHE_EPOCH}`;
const RUNTIME_CACHE = `aiworkspace-runtime-${VERSION}-${CACHE_EPOCH}`;
const OFFLINE_URL = "/offline.html";

const PRECACHE = [OFFLINE_URL, "/aiworkspace-icon.png", "/manifest.webmanifest"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(PRECACHE)),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => ![STATIC_CACHE, RUNTIME_CACHE].includes(k))
          .map((k) => caches.delete(k)),
      ),
    ),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never cache live API traffic. Auth tokens + chat streams would leak
  // between sessions if we did.
  if (url.pathname.startsWith("/api/")) return;

  // HTML navigations: network-only with offline fallback. We do NOT
  // cache the response body — Next.js injects per-user content into
  // the SSR HTML (sidebar names, draft state) and stamping that into
  // the cache would surface it to the next signed-in user on a shared
  // device. /offline.html is precached at install for the offline path.
  if (req.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          // cache:"no-store" bypasses the browser HTTP cache for the document.
          // Next.js serves static pages with `s-maxage=31536000,
          // stale-while-revalidate`, so a plain fetch() could return a STALE
          // HTML shell that still points at a previous deploy's hashed JS/CSS —
          // the "deploy doesn't show up" bug. Always pull the live HTML so the
          // asset hashes it references are current; the hashed assets themselves
          // stay immutably cached (network-first below) and 304 when unchanged.
          return await fetch(req, { cache: "no-store" });
        } catch {
          const offline = await caches.match(OFFLINE_URL);
          // Last-resort: if even /offline.html is missing from cache
          // (precache failed) return Response.error() so the browser
          // shows its native "no connection" UI rather than hanging
          // forever on a never-resolved promise.
          return offline || Response.error();
        }
      })(),
    );
    return;
  }

  // Immutable assets: CACHE-FIRST (serve from Cache Storage instantly, hit the
  // network only on a miss).
  //
  // This applies to content-hashed `/_next/static/` chunks and to fonts/images
  // (woff2, png, jpg, webp, svg, ico). These URLs are immutable WITHIN a
  // deploy, and the cache name itself rotates per deploy
  // (RUNTIME_CACHE = aiworkspace-runtime-${VERSION}, where VERSION comes from the
  // ?v=<buildId> query string). On the next deploy a brand-new cache is used
  // and the activate handler purges the old one — so a cached copy can never
  // outlive its deploy and serving it can never surface stale code. Cache-first
  // therefore saves a full network round-trip (and 304 validation latency) per
  // chunk on every repeat load, which is exactly what the precache is for.
  const isImmutableAsset =
    url.pathname.startsWith("/_next/static/") ||
    /\.(woff2?|png|jpg|webp|svg|ico)$/i.test(url.pathname);

  // Non-hashed code assets: NETWORK-FIRST (fall back to cache only when
  // offline). Stable filenames (e.g. a top-level /foo.js or /foo.css that is
  // NOT content-hashed) can change bytes across deploys, so we always pull the
  // freshest copy to avoid stranding a browser on stale code — the exact
  // "fixed it but it's still broken" symptom. The cache is a pure offline
  // fallback here.
  const isNetworkFirstAsset = /\.(js|css)$/i.test(url.pathname);

  if (isImmutableAsset) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(RUNTIME_CACHE);
        const cached = await cache.match(req);
        if (cached) return cached;
        try {
          const res = await fetch(req);
          if (res && res.ok) {
            cache.put(req, res.clone());
            trimCache(cache);
          }
          return res;
        } catch {
          return Response.error();
        }
      })(),
    );
  } else if (isNetworkFirstAsset) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(RUNTIME_CACHE);
        try {
          const res = await fetch(req);
          if (res && res.ok) {
            cache.put(req, res.clone());
            trimCache(cache);
          }
          return res;
        } catch {
          const cached = await cache.match(req);
          return cached || Response.error();
        }
      })(),
    );
  }
});

// Bound RUNTIME_CACHE growth within a single VERSION. Old-VERSION caches are
// already purged wholesale on activate, so this only caps within-version
// accumulation of lazily-loaded chunks to avoid browser-level eviction
// dropping still-needed entries. Behavior-preserving: it only bounds storage.
const RUNTIME_CACHE_MAX_ENTRIES = 60;
function trimCache(cache) {
  // Fire-and-forget; never block or fail the response on cache maintenance.
  cache
    .keys()
    .then((keys) => {
      const overflow = keys.length - RUNTIME_CACHE_MAX_ENTRIES;
      if (overflow <= 0) return;
      // Cache.keys() returns insertion order, so the first entries are oldest.
      return Promise.all(
        keys.slice(0, overflow).map((k) => cache.delete(k)),
      );
    })
    .catch(() => {});
}

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});

// ── Web Push (P6.5): notify when an async agent task finishes ──────────────
self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { /* opaque push */ }
  const title = data.title || "Poly AI Assistant";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      icon: "/aiworkspace-icon.png",
      badge: "/aiworkspace-icon.png",
      tag: "aiworkspace-task",
      data: { url: data.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      // Focus an existing Poly AI Assistant tab if one is open; else open the page.
      for (const c of clients) {
        if (c.url && c.url.indexOf(self.location.origin) === 0 && "focus" in c) {
          c.navigate(target).catch(() => {});
          return c.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(target);
    }),
  );
});
