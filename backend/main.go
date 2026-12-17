package main

import (
	"context"
	"log"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
	"github.com/joho/godotenv"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/admin"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/api"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/artifacts"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/audit"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/auth"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/billing"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/cache"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/chats"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/cinema"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/db"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/decks"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/desktop"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/email"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/features"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/llm"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/media"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/metrics"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/mfa"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/payments"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/projects"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/push"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/ratelimit"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/share"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/tracing"
	"github.com/riandyrn/otelchi"
)

func main() {
	_ = godotenv.Load()

	// Tracing — picks up OTEL_EXPORTER_OTLP_ENDPOINT etc. or stays a no-op.
	shutdownTracing, err := tracing.Init(context.Background(), "aiworkspace-backend", "0.1.0")
	if err != nil {
		log.Printf("tracing init: %v", err)
	}

	// MCP connectors were removed. Chat grounding is web search + uploaded-Project files.

	// Database — optional. Backend runs without it; auth + persistence are disabled.
	var dbConn *db.DB
	var authSvc *auth.Service
	var payStore *payments.Store
	if dsn := os.Getenv("DATABASE_URL"); dsn != "" {
		// Connect with a 15 s budget — pgx's pool needs a tight ceiling
		// to surface "DB unreachable" loudly instead of letting the
		// process appear to be starting indefinitely.
		connectCtx, connectCancel := context.WithTimeout(context.Background(), 15*time.Second)
		dbConn, err = db.Open(connectCtx, dsn)
		connectCancel()
		if err != nil {
			log.Fatalf("db open: %v", err)
		}
		// Migrations get their OWN ctx with a much larger budget — a
		// cold-start running 14 migrations against a freshly created
		// DB easily exceeds 15 s (the previous shared 15 s ctx
		// occasionally aborted mid-migration on a slow node, leaving
		// partial schema).
		migrateCtx, migrateCancel := context.WithTimeout(context.Background(), 5*time.Minute)
		if err := dbConn.Migrate(migrateCtx); err != nil {
			migrateCancel()
			log.Fatalf("db migrate: %v", err)
		}
		migrateCancel()
		log.Printf("db connected, migrations up")
		authSvc = auth.New(dbConn)
		payStore = payments.NewStore(dbConn)
		// Bootstrap: promote the configured email(s) to admin on every startup.
		// Accepts a comma-separated list so multiple owners can be admins. Safe &
		// idempotent — only updates rows that already exist. Admins are also put
		// on the top "max" plan so the frontend model picker unlocks every model
		// (the backend additionally bypasses quota + model-gating for admins, see
		// checkQuota), giving them unlimited, everything-unlocked access.
		if emails := os.Getenv("BOOTSTRAP_ADMIN_EMAIL"); emails != "" {
			ctx2, cancel2 := context.WithTimeout(context.Background(), 8*time.Second)
			for _, email := range strings.Split(emails, ",") {
				email = strings.TrimSpace(email)
				if email == "" {
					continue
				}
				tag, err := dbConn.Pool.Exec(ctx2, `UPDATE users SET is_admin = TRUE, plan = 'max' WHERE lower(email) = lower($1)`, email)
				if err != nil {
					log.Printf("admin bootstrap %s: %v", email, err)
				} else if tag.RowsAffected() > 0 {
					log.Printf("admin bootstrap: promoted %s (admin + max plan)", email)
				} else {
					log.Printf("admin bootstrap: %s not signed up yet — will promote on next startup", email)
				}
			}
			cancel2()
		}
		// One-time demotion: strip admin from explicitly-listed email(s) — the
		// promote block above only ever GRANTS admin, never revokes it. Set
		// BOOTSTRAP_DEMOTE_EMAIL (comma-separated) to remove an owner. Idempotent
		// (demoting a non-admin is a harmless no-op), so it is safe to leave set.
		if demote := os.Getenv("BOOTSTRAP_DEMOTE_EMAIL"); demote != "" {
			ctx3, cancel3 := context.WithTimeout(context.Background(), 8*time.Second)
			for _, email := range strings.Split(demote, ",") {
				email = strings.TrimSpace(email)
				if email == "" {
					continue
				}
				tag, err := dbConn.Pool.Exec(ctx3, `UPDATE users SET is_admin = FALSE WHERE lower(email) = lower($1)`, email)
				if err != nil {
					log.Printf("admin demote %s: %v", email, err)
				} else if tag.RowsAffected() > 0 {
					log.Printf("admin demote: revoked admin from %s", email)
				}
			}
			cancel3()
		}
	} else {
		log.Printf("DATABASE_URL not set — auth + persistence disabled")
	}

	llmClient := llm.NewClient(llm.Config{
		AnthropicKey: os.Getenv("ANTHROPIC_API_KEY"),
		GoogleKey:    os.Getenv("GOOGLE_API_KEY"),
		// Vertex AI takes precedence over AI Studio when GOOGLE_CLOUD_PROJECT
		// is set. GOOGLE_APPLICATION_CREDENTIALS (mounted external-account
		// JSON pointing at the projected WIF token) drives ADC.
		VertexProject:  os.Getenv("GOOGLE_CLOUD_PROJECT"),
		VertexLocation: os.Getenv("GOOGLE_CLOUD_LOCATION"),
		// Anthropic-on-Vertex runs in a different region set than Gemini —
		// us-east5 is the canonical one. Empty → llm client defaults to that.
		VertexAnthropicLocation: os.Getenv("VERTEX_ANTHROPIC_LOCATION"),
		OpenAIKey:               os.Getenv("OPENAI_API_KEY"),
		// xAI (Grok) — OpenAI-wire-compatible chat + image against api.x.ai.
		// One key drives grok-4.5 text and grok-imagine-image(-quality) images
		// (see internal/llm/xai.go; xAI video generation was removed).
		XAIKey: os.Getenv("XAI_API_KEY"),
		// Alibaba Cloud Model Studio (DashScope) — Qwen/GLM/DeepSeek text +
		// Qwen-Image/Wan image. Base URL optional (defaults to the Singapore
		// international endpoint). DashScope video generation was removed.
		DashScopeKey:     os.Getenv("DASHSCOPE_API_KEY"),
		DashScopeBaseURL: os.Getenv("DASHSCOPE_BASE_URL"),
	})

	// Redis cache wrapper — gathers MCP search results so identical queries
	// inside a 5-min window skip the upstream call. Returns a no-op cache
	// when REDIS_URL is unset, so this is safe to construct unconditionally.
	cacheClient := cache.New()
	// Usage metering: per-plan monthly credit caps on expensive ops (wrapper
	// economics). nil when there's no DB — Check/Record are nil-safe + fail-open.
	var billingSvc *billing.Service
	// Web Push (P6.5): notifies a user when their async agent run finishes.
	// Generates/loads a VAPID keypair on construction; disabled if that fails.
	var pushSvc *push.Service
	if dbConn != nil {
		billingSvc = billing.New(dbConn, authSvc)
		pushSvc = push.New(dbConn, authSvc)
	}
	apiH := api.NewHandler(llmClient, cacheClient, billingSvc)

	r := chi.NewRouter()
	r.Use(middleware.RequestID)
	r.Use(middleware.RealIP)
	if tracing.Enabled() {
		r.Use(otelchi.Middleware("aiworkspace-backend", otelchi.WithChiRoutes(r)))
	}
	r.Use(tracing.TraceIDHeader)
	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)
	// Response compression — gzip JSON/text payloads when the client
	// advertises Accept-Encoding: gzip. chi's Compress only compresses an
	// allow-list of content types (application/json, text/*, …) and leaves
	// text/event-stream untouched, so the SSE chat stream (/api/chat/stream)
	// is NOT buffered/delayed — time-to-first-token is unaffected. Decoded
	// bytes are byte-identical; this only shrinks the wire transfer of the
	// hot history/list endpoints (chats, messages, projects, billing/models).
	r.Use(middleware.Compress(5))
	// 5 min covers the worst-case streamed LLM response (Gemini "long-form
	// clinical reasoning" answers can run ~60-90s end-to-end). The chat
	// streaming handler honours ctx cancellation early once the client
	// disconnects, so this large ceiling only kicks in for legitimately
	// long-running answers, not as a "hide leaks" knob.
	r.Use(middleware.Timeout(5 * time.Minute))
	r.Use(metrics.Middleware())
	// CORS — wildcard origin + AllowCredentials=true is invalid per spec
	// (browsers reject the response), so we read an explicit allow-list
	// from CORS_ALLOWED_ORIGINS (comma-separated). PUBLIC_BASE_URL is
	// always allowed because that's where the canonical web client lives.
	allowedOrigins := buildAllowedOrigins(
		os.Getenv("CORS_ALLOWED_ORIGINS"),
		os.Getenv("PUBLIC_BASE_URL"),
	)
	// Loud failure beats silent misconfig — if neither CORS_ALLOWED_ORIGINS
	// nor PUBLIC_BASE_URL was set AND the dev fallbacks are disabled
	// (publicBase non-empty), the list will be publicBase only.
	// We only fatal when the list is *truly* empty, which buildAllowedOrigins
	// guarantees can't happen — but keep this guard for posterity if the
	// helper ever changes.
	if len(allowedOrigins) == 0 {
		log.Fatalf("CORS allow-list resolved to empty — set CORS_ALLOWED_ORIGINS or PUBLIC_BASE_URL")
	}
	log.Printf("CORS allow-list: %v", allowedOrigins)
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   allowedOrigins,
		AllowedMethods:   []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Authorization", "Content-Type", "X-Requested-With"},
		ExposedHeaders:   []string{"Content-Type", "X-Trace-Id"},
		AllowCredentials: true,
		MaxAge:           300,
	}))
	// Origin/Referer CSRF defence for state-changing methods. CORS only
	// stops *browsers* from reading the response — it does not stop the
	// request from arriving, and SameSite=Lax cookies still ride along on
	// top-level POST/PUT/PATCH/DELETE from a malicious origin (esp. the
	// multipart upload endpoint). Reject any non-safe method whose Origin
	// (preferred) or Referer (fallback for Safari quirks) does not match
	// the same allow-list CORS uses. Safe methods (GET/HEAD/OPTIONS) bypass.
	r.Use(originCSRFGuard(allowedOrigins))
	r.Use(securityHeaders)
	if authSvc != nil {
		r.Use(authSvc.Optional)
	}

	// /health stays the rich dashboard endpoint (fans out to MCPs);
	// /livez + /readyz are the cheap probes Kubernetes should target so
	// one sick MCP can't restart the whole backend pod (see
	// templates/backend.yaml liveness/readiness probes).
	r.Get("/health", apiH.Health)
	r.Get("/livez", apiH.Live)
	r.Get("/readyz", apiH.Ready)
	r.Method("GET", "/metrics", metrics.Handler())

	// Rate-limit buckets — separate budgets so a chat spree can't lock
	// out a login retry and vice versa. Burst is generous enough for
	// normal humans (10 chat sends in a minute, 5 logins / signups in
	// 5 minutes) while still throttling credential stuffing + runaway
	// SSE fan-out from a single client.
	chatLimiter := ratelimit.New(10, 6*time.Second) // ~10 burst, +1 every 6 s → 10/min sustained
	authLimiter := ratelimit.New(5, time.Minute)    // ~5 burst, +1/min → defeats password spraying
	// Dedicated MFA bucket so a successful password-stuffing attempt
	// doesn't share the 5-burst budget with the login bucket — that
	// gave the attacker a free 5-code burst at the 6-digit TOTP space
	// before throttling kicked in.
	mfaLimiter := ratelimit.New(3, 30*time.Second) // 3 burst, +1 every 30 s → 2/min sustained
	// Tools bucket — /api/mcp/call fans out to paid upstream APIs
	// (FDA, PubMed, OpenAI image gen, …). Without a cap, a single
	// authenticated user can drain the org's API budget in a loop.
	// 20-burst absorbs a "load the connector dropdown" UI moment;
	// +1 every 3s = 20/min sustained, well above human use but tight
	// enough to flag a runaway script.
	toolsLimiter := ratelimit.New(20, 3*time.Second)
	// Media generation bucket — image/upload are expensive (paid model
	// calls). BUG-8: this previously shared the IP-keyed toolsLimiter, which
	// over-throttled users behind a NAT/shared egress IP AND let an abuser
	// rotate source IPs to dodge the cap entirely. Key on the authenticated
	// user id instead (via KeyedMiddleware), falling back to client IP only
	// for the anonymous case. 20-burst absorbs an N-image batch plus a few
	// uploads in quick succession; +1 every 3s = 20/min sustained.
	//
	// NOTE (follow-up): this rekeys the whole media generation group per-user;
	// giving /api/montage/render its OWN dedicated bucket, and adding a per-user
	// in-flight guard so one user can't occupy both ffmpegSem slots, needs a
	// small media.Register signature change (out of scope for this file).
	mediaGenKey := func(r *http.Request) string {
		if u := auth.FromContext(r.Context()); u != nil {
			return u.ID
		}
		return ""
	}
	mediaLimiter := ratelimit.New(20, 3*time.Second)
	// Uploads bucket — file ingest does PDF parsing + text chunking
	// per call. A single client looping 100 uploads/sec can starve
	// CPU. 10-burst tolerates a multi-file drop; +1/5s sustains 12/min.
	uploadLimiter := ratelimit.New(10, 5*time.Second)

	// (Self-hosted MCP browse/call endpoints removed with the registry.)

	// Chat — usable anonymously, but if auth is on we'll persist messages.
	r.With(chatLimiter.Middleware).Post("/api/chat", apiH.Chat)
	r.With(chatLimiter.Middleware).Post("/api/chat/stream", apiH.ChatStream)

	// Desktop installer download — PUBLIC (no auth): the /download marketing
	// page links here for logged-out visitors. Streams the Windows installer
	// from its private GCS bucket (org policy forbids a public bucket). It's the
	// only public, unauthenticated, heavyweight route, so it gets its own per-IP
	// rate limit here (6 burst, +1/10s) on top of the service's global in-flight
	// concurrency cap — a single IP can't open a flood of slow-read streams.
	downloadLimiter := ratelimit.New(6, 10*time.Second)
	desktop.New().Register(r, downloadLimiter.Middleware)

	// Media generation + durable persistence (DashScope) lives in the media
	// service — it needs DB + auth (results are stored as owned assets and
	// served back from /api/media/{id}), so it is registered inside the
	// authSvc block below alongside projects/features/connectors.

	// Auth + persistence (DB-backed)
	if authSvc != nil {
		// MFA service: nil-tolerant. New() returns a no-op-but-valid
		// service when MFA_ENCRYPTION_KEY isn't set — endpoints then
		// 503 with "mfa not configured" rather than silently storing
		// plaintext secrets, and Login() skips the second-factor gate
		// entirely (treats every user as MFA-disabled).
		mfaSvc, mfaErr := mfa.New(dbConn, "Poly AI Assistant")
		if mfaErr != nil {
			log.Fatalf("mfa init: %v", mfaErr)
		}
		emailSender := email.NewFromEnv()
		auditSvc := audit.New(dbConn)
		authSvc.StartSessionSweeper() // periodically purge expired session rows

		authHandler := auth.NewHandler(authSvc)
		authHandler.SetMFAGate(mfaSvc)
		// Give the auth handler the shared audit service so signup / login /
		// failed-login / logout / logout-all leave an accountability trail
		// (best-effort — never blocks auth on an audit failure).
		authHandler.SetAudit(auditSvc)
		// "Sign in with Google" — Client ID only (never a secret; this flow
		// verifies a Google-signed ID token, it doesn't exchange an
		// authorization code). Empty when unset, which hides the button
		// client-side and 503s the login endpoint rather than silently
		// accepting tokens against an empty expected audience.
		authHandler.SetGoogleClientID(os.Getenv("GOOGLE_LOGIN_CLIENT_ID"))
		authHandler.RegisterWithLimiter(r, authLimiter.Middleware)

		// Password reset + email verification — both rate-limited (the
		// /forgot endpoint is an obvious enumeration + SMTP-spam target).
		r.Group(func(pr chi.Router) {
			pr.Use(authLimiter.Middleware)
			auth.NewResetHandler(authSvc, emailSender, auditSvc).Register(pr)
		})
		// MFA enrollment / disable endpoints — all behind auth.Required
		// (handler enforces). Uses the dedicated mfaLimiter (3 burst,
		// 2/min sustained) so a leaked password + login throttle bypass
		// doesn't grant 5 free TOTP guesses through the login budget.
		r.Group(func(pr chi.Router) {
			pr.Use(mfaLimiter.Middleware)
			mfa.NewHandler(mfaSvc, authSvc, auditSvc).Register(pr)
		})
		mediaSvc := media.New(dbConn, authSvc, llmClient, billingSvc)
		// admin gets mediaSvc so DeleteUser can purge the user's GCS-backed
		// media before the user-row cascade orphans it in the bucket.
		admin.NewHandler(dbConn, authSvc, mediaSvc).Register(r)
		// DELETE /api/auth/account — the user's OWN account deletion, which
		// Google Play's User Data policy requires the Android client to offer.
		// Registered here rather than beside the other auth routes because it
		// needs mediaSvc (same GCS purge as admin.DeleteUser, same reason: the
		// user-row cascade would otherwise orphan the objects in the bucket).
		//
		// Shares the authLimiter bucket (5 burst, +1/min) with signup / login /
		// password reset. Deleting your account is a once-in-a-lifetime action,
		// so the tightest existing bucket is the right one — and it means a
		// script driving a hijacked session can't retry the destructive call
		// freely.
		r.Group(func(pr chi.Router) {
			pr.Use(authLimiter.Middleware)
			auth.NewAccountHandler(authSvc, auditSvc, mediaSvc).Register(pr)
		})
		mediaSvc.Register(r, mediaLimiter.KeyedMiddleware(mediaGenKey))
		decks.New(dbConn, authSvc, llmClient, billingSvc, mediaSvc).Register(r, toolsLimiter.Middleware)
		// Cinema Studio: film/screenplay conversation persistence. Restored with
		// the feature; the package holds no generation logic of its own, it stores
		// the chat and the scene list (see internal/cinema/cinema.go).
		cinema.New(dbConn, authSvc).Register(r, toolsLimiter.Middleware)
		// Canvas artifacts — persistence + revision history for model-generated
		// deliverables. Writes are auth'd + toolsLimiter-throttled (same shape as
		// decks); the reads by id are auth'd and user-scoped in SQL. Registered
		// here inside the authSvc block because that is the DB gate, exactly like
		// share below — the service's own Register decides what is public:
		// GET /api/artifacts/shared/{shareID} is wired OUTSIDE its auth.Required
		// groups, so it is served with no session (the global authSvc.Optional
		// never rejects), while every other route is wrapped in auth.Required.
		artifacts.New(dbConn, authSvc).Register(r, toolsLimiter.Middleware)
		projectsSvc := projects.New(dbConn, authSvc, llmClient)
		projectsSvc.Register(r, uploadLimiter.Middleware)
		// Wire project-ownership re-validation into the chat handler so a chat turn's
		// attacker-supplied project corpus (projectContext/projectMemory) is
		// only injected when the authenticated caller actually owns the claimed
		// projectId. apiH is built earlier (before the DB-gated block), so set it here.
		apiH.SetProjectOwnership(projectsSvc)
		features.New(dbConn, authSvc).Register(r, uploadLimiter.Middleware)
		billingSvc.Register(r)
		pushSvc.Register(r) // P6.5: GET /api/push/config + POST /api/push/subscribe
		// Public answer snapshots for the zero-login trial (P4): POST /api/share
		// (anon-writable, IP-throttled) + GET /api/share/{id} (public).
		share.New(dbConn).Register(r, chatLimiter.Middleware)
		chats.New(dbConn, authSvc).Register(r, chatLimiter.Middleware)
	}

	// Payments
	payH := payments.NewHandler()
	if payStore != nil {
		payH.WithStore(payStore)
	}
	if authSvc != nil {
		payH.WithAuth(authSvc)
	}
	payH.Register(r)

	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	srv := &http.Server{
		Addr:              ":" + port,
		Handler:           r,
		ReadHeaderTimeout: 10 * time.Second,
		// ReadTimeout 2× the chi Timeout middleware so slow uploaders
		// (e.g. mobile networks finishing a multi-MB Project upload) aren't
		// cut off mid-body. IdleTimeout matches typical reverse-proxy
		// keep-alive caps so dead connections don't camp on goroutines.
		ReadTimeout: 10 * time.Minute,
		// WriteTimeout: 0 because /api/chat/stream legitimately runs
		// past 10 min in "deep" mode (Opus extended thinking). The
		// previous 10 m ceiling SIGKILL'd long answers mid-token. The
		// REAL per-request ceiling is the chi Timeout middleware
		// (5 min) at the handler level — chat-stream wires its own
		// longer per-request ctx where needed. Slowloris is bounded
		// by ReadTimeout + ReadHeaderTimeout above; an attacker can't
		// pin connections with WriteTimeout: 0 because the response
		// stream is server-driven (we write or close).
		WriteTimeout: 0,
		IdleTimeout:  120 * time.Second,
	}

	go func() {
		log.Printf("backend listening on :%s", port)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("listen: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop
	log.Printf("shutdown signal received, draining…")
	// Drain budget: 25s leaves ~5s of slack before K8s sends SIGKILL
	// at the default 30s terminationGracePeriodSeconds. Chat-stream
	// SSE handlers honour ctx cancellation, so most active streams
	// finish their current token + close cleanly. Bumped from 10s
	// because a 10s ceiling truncated mid-answer chat streams on
	// every rollout — users saw the spinner restart instead of the
	// answer completing.
	// Separate ctx per shutdown stage so a slow srv.Shutdown doesn't
	// eat the budget for closing the DB pool + flushing tracing
	// spans. The previous shared 25 s ctx caused tracing.Shutdown to
	// run on an already-deadlined ctx and drop the final span batch
	// on every rollout.
	httpCtx, httpCancel := context.WithTimeout(context.Background(), 25*time.Second)
	_ = srv.Shutdown(httpCtx)
	httpCancel()
	if dbConn != nil {
		dbConn.Close()
	}
	if shutdownTracing != nil {
		traceCtx, traceCancel := context.WithTimeout(context.Background(), 5*time.Second)
		_ = shutdownTracing(traceCtx)
		traceCancel()
	}
}

// buildAllowedOrigins assembles the CORS allow-list from env. Empty
// originCSRFGuard wraps state-changing requests with a same-origin
// check. CORS allow-lists the origin for *reading*; this middleware
// rejects writes whose Origin (or Referer fallback) is not in the
// same allow-list. Belt-and-braces alongside SameSite cookies.
func originCSRFGuard(allowed []string) func(http.Handler) http.Handler {
	allowedSet := map[string]bool{}
	for _, o := range allowed {
		allowedSet[strings.TrimRight(o, "/")] = true
	}
	originOf := func(rawURL string) string {
		if rawURL == "" {
			return ""
		}
		u, err := url.Parse(rawURL)
		if err != nil || u.Host == "" {
			return ""
		}
		return strings.TrimRight(u.Scheme+"://"+u.Host, "/")
	}
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			switch r.Method {
			case http.MethodGet, http.MethodHead, http.MethodOptions:
				next.ServeHTTP(w, r)
				return
			}
			origin := r.Header.Get("Origin")
			if origin == "" {
				origin = originOf(r.Header.Get("Referer"))
			} else {
				origin = strings.TrimRight(origin, "/")
			}
			// Same-origin in-app navigation (server-to-server, server-side
			// rendered POST) can lack both headers — only enforce when at
			// least one is set; if neither is set we fall through to the
			// auth middleware which still requires a valid session.
			if origin != "" && !allowedSet[origin] {
				http.Error(w, "origin not allowed", http.StatusForbidden)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// securityHeaders sets baseline defence-in-depth response headers on every API
// response (clickjacking, MIME-sniffing, TLS downgrade, referrer leakage). They
// ride through the frontend proxy to the browser; harmless if the edge LB also
// sets some. media.go additionally sets nosniff per-asset.
func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "strict-origin-when-cross-origin")
		h.Set("Strict-Transport-Security", "max-age=63072000; includeSubDomains")
		next.ServeHTTP(w, r)
	})
}

// PUBLIC_BASE_URL is OK during local dev — we fall back to a sensible
// set of localhost origins so `npm run dev` works out of the box.
func buildAllowedOrigins(csv, publicBase string) []string {
	seen := map[string]bool{}
	out := []string{}
	add := func(o string) {
		o = strings.TrimSpace(strings.TrimRight(o, "/"))
		if o == "" || seen[o] {
			return
		}
		seen[o] = true
		out = append(out, o)
	}
	for _, o := range strings.Split(csv, ",") {
		add(o)
	}
	add(publicBase)
	// Local dev — Next.js dev server.
	if publicBase == "" {
		add("http://localhost:3000")
		add("http://127.0.0.1:3000")
	}
	// Caller (main) guards against an empty list with log.Fatalf, so
	// we no longer return a sentinel here — the previous
	// "http://invalid.local" placeholder masked misconfiguration.
	return out
}
