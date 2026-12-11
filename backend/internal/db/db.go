package db

import (
	"context"
	"embed"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"sort"
	"strconv"
	"time"

	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/tracing"
	"github.com/jackc/pgx/v5/pgxpool"
)

// envInt reads an env var as int, falling back to def on missing / invalid.
func envInt(key string, def int) int {
	if v := os.Getenv(key); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			return n
		}
	}
	return def
}

//go:embed migrations/*.sql
var migrationsFS embed.FS

type DB struct {
	Pool *pgxpool.Pool
}

func Open(ctx context.Context, dsn string) (*DB, error) {
	if dsn == "" {
		return nil, errors.New("DATABASE_URL not configured")
	}
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return nil, fmt.Errorf("parse dsn: %w", err)
	}
	// Pool sized for a chat-streaming backend doing background context
	// retrieval per request. 16 was undersized — under modest concurrent
	// SSE load the pool saturates because every query acquires its own
	// conn. Make these env-overridable so a real prod can tune without a
	// rebuild.
	cfg.MaxConns = int32(envInt("DB_MAX_CONNS", 50))
	cfg.MinConns = int32(envInt("DB_MIN_CONNS", 4))
	cfg.MaxConnIdleTime = 5 * time.Minute
	// MaxConnLifetime forces periodic re-creation so conns can't outlive
	// PgBouncer/Postgres restarts as half-dead handles. Without it, a
	// transparent failover leaves the pool full of broken sockets that
	// only fail at next query.
	cfg.MaxConnLifetime = time.Hour
	cfg.HealthCheckPeriod = 30 * time.Second
	cfg.ConnConfig.ConnectTimeout = 10 * time.Second
	// Backstop every pooled connection with a server-side statement_timeout so
	// no single query can run unbounded and pin its pooled conn indefinitely.
	// Most call sites pass r.Context() with no per-query deadline, and the SSE
	// stream path can't be cut off by the chi write-timeout once the
	// event-stream is flushed — so without this a runaway/slow query saturates
	// the pool and every other request blocks in Acquire. Applied at connect
	// time; behavior-preserving for normal fast queries, it only converts a
	// pathological hang into a fast per-query error. Env-overridable.
	if cfg.ConnConfig.RuntimeParams == nil {
		cfg.ConnConfig.RuntimeParams = map[string]string{}
	}
	cfg.ConnConfig.RuntimeParams["statement_timeout"] = strconv.Itoa(envInt("DB_STATEMENT_TIMEOUT_MS", 30000))
	// Release connections stuck in an abandoned (idle-in-transaction) tx so a
	// forgotten Begin without Commit/Rollback can't hold a pooled conn forever.
	cfg.ConnConfig.RuntimeParams["idle_in_transaction_session_timeout"] = strconv.Itoa(envInt("DB_IDLE_IN_TX_TIMEOUT_MS", 15000))
	if tracing.Enabled() {
		cfg.ConnConfig.Tracer = tracing.PgxQueryTracer{}
	}

	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, fmt.Errorf("connect: %w", err)
	}
	pingCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if err := pool.Ping(pingCtx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("ping: %w", err)
	}
	return &DB{Pool: pool}, nil
}

func (d *DB) Close() { d.Pool.Close() }

// Migrate runs every embedded *.up.sql file in lexical order, idempotently.
// Each file is wrapped in a single transaction; failures roll back cleanly.
// A schema_migrations table records what's been applied.
func (d *DB) Migrate(ctx context.Context) error {
	// Serialize the runner across replicas with a session-level advisory lock.
	// Every pod runs Migrate at boot; without this, two pods starting together
	// race — duplicate schema_migrations inserts, or a non-idempotent migration
	// applied twice. The loser blocks here, then finds everything already
	// applied and skips. The lock is held on a dedicated pooled connection and
	// MUST be explicitly released before the conn returns to the pool (Release
	// does not end the session, so the lock would otherwise leak).
	const migrationLockKey = 778921
	lockConn, err := d.Pool.Acquire(ctx)
	if err != nil {
		return fmt.Errorf("acquire migration lock conn: %w", err)
	}
	defer lockConn.Release()
	if _, err := lockConn.Exec(ctx, `SELECT pg_advisory_lock($1)`, migrationLockKey); err != nil {
		return fmt.Errorf("acquire migration advisory lock: %w", err)
	}
	// Background ctx so the unlock still runs if the caller's ctx is cancelled.
	defer func() { _, _ = lockConn.Exec(context.Background(), `SELECT pg_advisory_unlock($1)`, migrationLockKey) }()

	_, err = d.Pool.Exec(ctx, `
        CREATE TABLE IF NOT EXISTS schema_migrations (
            filename TEXT PRIMARY KEY,
            applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
    `)
	if err != nil {
		return fmt.Errorf("create migrations table: %w", err)
	}

	entries, err := fs.ReadDir(migrationsFS, "migrations")
	if err != nil {
		return fmt.Errorf("read migrations dir: %w", err)
	}
	var ups []string
	for _, e := range entries {
		if !e.IsDir() && len(e.Name()) > 7 && e.Name()[len(e.Name())-7:] == ".up.sql" {
			ups = append(ups, e.Name())
		}
	}
	sort.Strings(ups)

	for _, name := range ups {
		var exists bool
		err := d.Pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE filename = $1)`, name).Scan(&exists)
		if err != nil {
			return fmt.Errorf("check migration %s: %w", name, err)
		}
		if exists {
			continue
		}
		body, err := fs.ReadFile(migrationsFS, "migrations/"+name)
		if err != nil {
			return fmt.Errorf("read %s: %w", name, err)
		}
		tx, err := d.Pool.Begin(ctx)
		if err != nil {
			return fmt.Errorf("begin %s: %w", name, err)
		}
		// Migrations run DDL that can exceed the pool's request-serving
		// statement_timeout/idle-in-tx backstops on large prod tables. Lift
		// both for this transaction only (SET LOCAL); the 5-minute Go ctx in
		// main.go remains the migration's deadline, and the pool-wide caps
		// still protect normal request queries.
		if _, err := tx.Exec(ctx, `SET LOCAL statement_timeout = 0`); err != nil {
			_ = tx.Rollback(ctx)
			return fmt.Errorf("set local statement_timeout %s: %w", name, err)
		}
		if _, err := tx.Exec(ctx, `SET LOCAL idle_in_transaction_session_timeout = 0`); err != nil {
			_ = tx.Rollback(ctx)
			return fmt.Errorf("set local idle_in_tx_timeout %s: %w", name, err)
		}
		if _, err := tx.Exec(ctx, string(body)); err != nil {
			_ = tx.Rollback(ctx)
			return fmt.Errorf("apply %s: %w", name, err)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING`, name); err != nil {
			_ = tx.Rollback(ctx)
			return fmt.Errorf("record %s: %w", name, err)
		}
		if err := tx.Commit(ctx); err != nil {
			return fmt.Errorf("commit %s: %w", name, err)
		}
	}
	return nil
}
