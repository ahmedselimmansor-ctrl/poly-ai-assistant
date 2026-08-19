package admin

import (
	"net/http"
	"os"
	"runtime"
	"time"
)

// processStart is captured when the admin package is loaded (≈ process boot),
// so the debug endpoint can report an uptime without threading a start time
// through the whole server. Good enough for an operator diagnostics view.
var processStart = time.Now()

// ─── GET /api/admin/debug ─────────────────────────────────────────────────────
//
// Read-only operator diagnostics: build metadata, Go runtime stats, DB pool
// health, and a NON-SECRET view of the runtime environment. This endpoint is
// admin-guarded (registered inside the requireAdmin group) but is still written
// defensively so it can never leak a secret value: for API keys / credentials
// it reports only a boolean "is it configured", never the value itself. Only
// explicitly-safe env vars (app env, public base URL, port, region) are echoed
// verbatim.
func (h *Handler) Debug(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	// Build / platform — static facts about the running binary.
	build := map[string]any{
		"goVersion": runtime.Version(),
		"goos":      runtime.GOOS,
		"goarch":    runtime.GOARCH,
		"compiler":  runtime.Compiler,
		"numCPU":    runtime.NumCPU(),
	}

	// Runtime — live process telemetry.
	var mem runtime.MemStats
	runtime.ReadMemStats(&mem)
	now := time.Now().UTC()
	runtimeBlock := map[string]any{
		"nowUTC":        now.Format(time.RFC3339),
		"startedAt":     processStart.UTC().Format(time.RFC3339),
		"uptimeSeconds": int64(time.Since(processStart).Seconds()),
		"numGoroutine":  runtime.NumGoroutine(),
		"maxProcs":      runtime.GOMAXPROCS(0),
		"memAllocBytes": int64(mem.Alloc),
		"memSysBytes":   int64(mem.Sys),
		"numGC":         int64(mem.NumGC),
	}

	// Database — ping for liveness + expose the connection-pool stats so an
	// operator can spot pool saturation at a glance.
	dbBlock := map[string]any{"status": "ok"}
	var dbNow string
	if err := h.db.Pool.QueryRow(ctx, `SELECT (now() AT TIME ZONE 'utc')::text`).Scan(&dbNow); err != nil {
		dbBlock["status"] = "down"
		dbBlock["error"] = err.Error()
	} else {
		dbBlock["nowUTC"] = dbNow
	}
	if s := h.db.Pool.Stat(); s != nil {
		dbBlock["maxConns"] = int64(s.MaxConns())
		dbBlock["totalConns"] = int64(s.TotalConns())
		dbBlock["idleConns"] = int64(s.IdleConns())
		dbBlock["acquiredConns"] = int64(s.AcquiredConns())
		dbBlock["constructingConns"] = int64(s.ConstructingConns())
	}
	// Applied-migration count + latest filename (best-effort; leave zero/empty on
	// error so the DB being mid-migration or the table missing never 500s here).
	var migrationCount int64
	var latestMigration *string
	_ = h.db.Pool.QueryRow(ctx, `
		SELECT COUNT(*), MAX(filename) FROM schema_migrations
	`).Scan(&migrationCount, &latestMigration)
	dbBlock["migrationsApplied"] = migrationCount
	if latestMigration != nil {
		dbBlock["latestMigration"] = *latestMigration
	} else {
		dbBlock["latestMigration"] = ""
	}

	// Environment — a curated, safe view. `safe` vars are echoed verbatim
	// (public config); `configured` flags report ONLY whether a secret is set,
	// never its value.
	safeEnv := map[string]string{}
	for _, k := range []string{
		"APP_ENV", "ENV", "NODE_ENV",
		"PORT", "PUBLIC_BASE_URL", "CORS_ALLOWED_ORIGINS",
		"GOOGLE_CLOUD_PROJECT", "GOOGLE_CLOUD_LOCATION", "VERTEX_ANTHROPIC_LOCATION",
		"DASHSCOPE_BASE_URL",
	} {
		if v := os.Getenv(k); v != "" {
			safeEnv[k] = v
		}
	}
	configured := map[string]bool{}
	for _, k := range []string{
		"DATABASE_URL",
		"ANTHROPIC_API_KEY", "GOOGLE_API_KEY", "OPENAI_API_KEY", "DASHSCOPE_API_KEY",
		"GOOGLE_LOGIN_CLIENT_ID", "BOOTSTRAP_ADMIN_EMAIL",
	} {
		configured[k] = os.Getenv(k) != ""
	}
	envBlock := map[string]any{
		"safe":       safeEnv,
		"configured": configured,
	}

	writeJSON(w, 200, map[string]any{
		"build":   build,
		"runtime": runtimeBlock,
		"db":      dbBlock,
		"env":     envBlock,
	})
}
