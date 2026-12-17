// Capacity / "will the server survive load" test for polyaiassistant.com.
//
// Run with the k6 load-testing tool (https://k6.io — single static binary,
// no root/install needed: download the linux-amd64 tarball from
// https://github.com/grafana/k6/releases and run ./k6 directly).
//
//   ./k6 run scripts/loadtest/k6-capacity.js
//
// ── WHY THREE SEPARATE SCENARIOS, NOT ONE BIG HAMMER ────────────────────
// This app's real bottleneck isn't raw HTTP throughput — it's ONE modest
// (1 vCPU / 3.75GB) Cloud SQL instance behind a backend connection pool
// capped at 50 conns/pod x up to 8 autoscaled pods (see infra/helm/aiworkspace
// /values.yaml backend.autoscaling and backend/internal/db/db.go
// DB_MAX_CONNS). Frontend page loads never touch that pool at all, and the
// AI chat endpoints cost real money per call AND share a single per-IP rate
// limit (10/min — backend/main.go chatLimiter), so a single load-generator
// machine physically cannot simulate "1000 concurrent chat users" no matter
// how many virtual users (VUs) it spins up — it'll just get 429'd after the
// first ~10 requests/min. So:
//
//   1. `browse`    — free, safe, no rate limit. Tests the frontend + Cloud
//                    CDN + Load Balancer layer under real concurrency.
//   2. `db_pool`   — free (no LLM calls), hits an authenticated DB-backed
//                    endpoint (/api/auth/me). THIS is the scenario that
//                    actually stresses the real bottleneck (pgxpool /
//                    Cloud SQL connections) — ramp this one up carefully.
//   3. `chat_smoke`— costs real LLM $$ and is capped by the per-IP rate
//                    limit by design. Confirms the chat endpoint works AND
//                    that the rate limiter itself protects the server
//                    (expect a clean mix of 200s then 429s, never 5xxs).
//
// ── HOW TO RUN SAFELY AGAINST PRODUCTION ────────────────────────────────
//   - Start with LOW numbers (the defaults below) and watch `kubectl top
//     pods -n aiworkspace`, the HPA (`kubectl get hpa -n aiworkspace`), and
//     Cloud SQL CPU/connections in the GCP console WHILE it runs.
//   - Increase MAX_VUS gradually between runs, not all at once.
//   - Prefer a low-traffic hour for the first few runs.
//   - Stop immediately (Ctrl+C) if you see error rates climb or p95
//     latency spike — that IS the answer to "how many users," logged in
//     the k6 summary right before it happened.
//
// ── ENV VARS ─────────────────────────────────────────────────────────────
//   BASE_URL        default https://polyaiassistant.com — point at a staging
//                   environment instead if one exists; there currently
//                   isn't one for this project, hence the prod default.
//   MAX_VUS         peak virtual users for `browse` and `db_pool` (default 30)
//   DURATION        ramp+hold+ramp-down duration per scenario (default "3m")
//   TEST_EMAIL      email of a DISPOSABLE test account for `db_pool`.
//   TEST_PASSWORD   its password. Without both, `db_pool` is skipped
//                   automatically (logged, not a failure) — never create or
//                   guess credentials; use one you provision yourself.
//   RUN_CHAT        set to "1" to enable `chat_smoke` (off by default: it
//                   spends real API credit). Uses the anonymous chat path,
//                   no login needed.
//
// Example:
//   ALLOW_PROD=1 BASE_URL=https://polyaiassistant.com MAX_VUS=10 DURATION=2m ./k6 run scripts/loadtest/k6-capacity.js
//   TEST_EMAIL=loadtest@polyaiassistant.com TEST_PASSWORD='...' MAX_VUS=50 ./k6 run scripts/loadtest/k6-capacity.js
//   RUN_CHAT=1 ./k6 run scripts/loadtest/k6-capacity.js

import http from "k6/http";
import { check, sleep } from "k6";
import { Rate, Trend } from "k6/metrics";

// Defaults to LOCALHOST on purpose. A load-test script whose no-argument form
// hammers production is a footgun: `./k6 run scripts/loadtest/k6-capacity.js`
// with nothing set used to drive real traffic at polyaiassistant.com, and the
// chat_smoke scenario spends real LLM money. Pointing it at the live site is
// now a deliberate two-part act — the origin AND the opt-in flag.
const BASE_URL = (__ENV.BASE_URL || "http://localhost:3000").replace(/\/$/, "");
if (/polyaiassistant\.com/i.test(BASE_URL) && __ENV.ALLOW_PROD !== "1") {
  throw new Error(
    `Refusing to load-test ${BASE_URL} without ALLOW_PROD=1. ` +
    `Re-run as: ALLOW_PROD=1 BASE_URL=${BASE_URL} ./k6 run scripts/loadtest/k6-capacity.js`,
  );
}
const MAX_VUS = parseInt(__ENV.MAX_VUS || "30", 10);
const DURATION = __ENV.DURATION || "3m";
const TEST_EMAIL = __ENV.TEST_EMAIL || "";
const TEST_PASSWORD = __ENV.TEST_PASSWORD || "";
const RUN_CHAT = __ENV.RUN_CHAT === "1";

const browseErrors = new Rate("browse_error_rate");
const dbPoolErrors = new Rate("db_pool_error_rate");
const dbPoolDuration = new Trend("db_pool_duration_ms");
const chatOk = new Rate("chat_ok_rate"); // counts 200 OR 429 as "ok" (server behaved correctly)

// Ramp up over DURATION, hold at peak for DURATION, then a fixed short
// cool-down — standard shape so the summary shows behaviour at rising AND
// sustained load. (Cool-down is a fixed "30s", not a fraction of DURATION:
// DURATION is a k6 duration string like "10s" or "3m", and deriving a
// fraction of it by parseInt()-ing the number and always re-appending "m"
// silently mis-scales for anything not already in minutes.)
function rampStages(max) {
  return [
    { duration: DURATION, target: max },
    { duration: DURATION, target: max },
    { duration: "30s", target: 0 },
  ];
}

export const options = {
  scenarios: {
    browse: {
      executor: "ramping-vus",
      exec: "browse",
      startVUs: 0,
      stages: rampStages(MAX_VUS),
      gracefulRampDown: "15s",
    },
    ...(TEST_EMAIL && TEST_PASSWORD
      ? {
          db_pool: {
            executor: "ramping-vus",
            exec: "dbPool",
            startVUs: 0,
            stages: rampStages(MAX_VUS),
            gracefulRampDown: "15s",
            // Offset so it doesn't start at the exact same instant as `browse` —
            // makes the two scenarios' impact easier to tell apart in the summary.
            startTime: "10s",
          },
        }
      : {}),
    ...(RUN_CHAT
      ? {
          // Fixed at 3 VUs with think-time, NOT ramped: the chat endpoint is
          // rate-limited to 10/min for the WHOLE machine (one source IP), so
          // more VUs here just means more 429s, not more signal.
          chat_smoke: {
            executor: "constant-vus",
            exec: "chatSmoke",
            vus: 3,
            duration: DURATION,
            startTime: "20s",
          },
        }
      : {}),
  },
  thresholds: {
    browse_error_rate: ["rate<0.01"], // >1% errors on plain page loads = real problem
    ...(TEST_EMAIL && TEST_PASSWORD ? { db_pool_error_rate: ["rate<0.02"] } : {}),
    ...(RUN_CHAT ? { chat_ok_rate: ["rate>0.98"] } : {}), // 200s+429s together should cover ~everything
  },
};

export function setup() {
  console.log(`[setup] target = ${BASE_URL}`);
  if (!TEST_EMAIL || !TEST_PASSWORD) {
    console.log("[setup] TEST_EMAIL/TEST_PASSWORD not set — db_pool scenario SKIPPED. " +
      "Provide a disposable test account's credentials to exercise the real " +
      "backend-pool/Cloud-SQL bottleneck.");
    return { sessionCookie: null };
  }
  // One login for the WHOLE run (not per-VU, not per-iteration) — the auth
  // endpoint is rate-limited to 5/min, and DB-pool pressure comes from many
  // concurrent /api/auth/me calls sharing one valid session, not from many
  // logins.
  const res = http.post(
    `${BASE_URL}/api/backend/api/auth/login`,
    JSON.stringify({ email: TEST_EMAIL, password: TEST_PASSWORD }),
    { headers: { "Content-Type": "application/json" } },
  );
  if (res.status !== 200) {
    console.error(`[setup] login failed (status ${res.status}) — db_pool scenario SKIPPED. ` +
      `Response: ${res.body}`);
    return { sessionCookie: null };
  }
  const setCookie = res.headers["Set-Cookie"] || "";
  const match = /aiworkspace_session=([^;]+)/.exec(setCookie);
  if (!match) {
    console.error("[setup] login succeeded but no aiworkspace_session cookie found — db_pool scenario SKIPPED.");
    return { sessionCookie: null };
  }
  console.log("[setup] test-account session acquired for db_pool scenario.");
  return { sessionCookie: match[1] };
}

// ── Scenario 1: browse — public marketing pages, no auth, no DB, no $$ ───
// /ar/pricing now EXISTS (added alongside the AR marketing tree; it prerenders
// statically and is linked from the Arabic nav), so it is included below. It was
// previously excluded because it 404'd and would have been miscounted as a
// server error in browse_error_rate.
const PAGES = ["/", "/pricing", "/models", "/ar", "/ar/pricing"];

export function browse() {
  const path = PAGES[Math.floor(Math.random() * PAGES.length)];
  const res = http.get(`${BASE_URL}${path}`, { tags: { name: "browse" } });
  const ok = check(res, {
    "browse: status 200": (r) => r.status === 200,
  });
  browseErrors.add(!ok);
  sleep(1 + Math.random() * 2); // 1-3s "reading" think-time, like a real visitor
}

// ── Scenario 2: db_pool — authenticated, DB-backed, no LLM call ─────────
export function dbPool(data) {
  if (!data.sessionCookie) {
    // setup() already logged why. Without this sleep, a failed/absent login
    // turns this into a no-HTTP busy loop — k6 re-invokes the function as
    // fast as the CPU allows (millions of iterations/sec, verified live),
    // burning local CPU for no signal. No network calls happen either way,
    // so this never risked hitting the server or costing money — just wasted
    // the load-generator's own CPU.
    sleep(1);
    return;
  }
  const res = http.get(`${BASE_URL}/api/backend/api/auth/me`, {
    headers: { Cookie: `aiworkspace_session=${data.sessionCookie}` },
    tags: { name: "db_pool" },
  });
  const ok = check(res, {
    "db_pool: status 200": (r) => r.status === 200,
  });
  dbPoolErrors.add(!ok);
  dbPoolDuration.add(res.timings.duration);
  sleep(0.5); // tight loop on purpose — this is the one meant to find the ceiling
}

// ── Scenario 3: chat_smoke — real LLM cost, deliberately rate-limit-shaped ─
export function chatSmoke() {
  const res = http.post(
    `${BASE_URL}/api/backend/api/chat`,
    JSON.stringify({
      model: "qwen-3.7-flash", // the anon/free default — cheapest real path
      messages: [{ role: "user", content: "Reply with exactly the word: pong" }],
    }),
    { headers: { "Content-Type": "application/json" }, tags: { name: "chat" } },
  );
  // 429 is a CORRECT outcome here (the limiter doing its job), not a failure.
  // A 5xx or a hang would be the actual failure signal.
  const ok = check(res, {
    "chat: status is 200 or 429 (never 5xx)": (r) => r.status === 200 || r.status === 429,
  });
  chatOk.add(ok);
  sleep(6); // matches the limiter's 1-per-6s sustained rate — see backend/main.go
}
