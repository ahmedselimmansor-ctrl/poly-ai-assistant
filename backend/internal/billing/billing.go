// Package billing — per-user usage metering + per-plan monthly credit caps.
//
// Why: Poly AI Assistant is a WRAPPER — it pays upstream model providers (Anthropic /
// OpenAI / DashScope) per token. Without a ceiling, a single logged-in user
// running unbounded agent runs / image generations / deep-research drains real
// money. Each plan (free/go/plus/pro/max) gets a monthly credit allowance; the
// expensive handlers Check() before proceeding and Record() after.
//
// Anonymous traffic is intentionally NOT metered here — it's already bounded by
// clampForAnon (cheapest model only, no web/MCP/agent/deep-research) plus the
// per-IP rate limiter. A hard anonymous cap belongs with the signed anon_id
// cookie of the trial surface (roadmap P4).
//
// Design: methods are nil-receiver-safe and FAIL-OPEN — a nil service, empty
// user, or a transient DB error returns "allowed" (logged), because a metering
// hiccup must never take down chat. We fail CLOSED only on a definitive
// over-budget result.
package billing

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/auth"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/db"
	"github.com/go-chi/chi/v5"
)

// opCost is the credit weight of each metered operation. These are rough
// RELATIVE weights (image ≫ agent ≈ deep-research ≫ chat), tuned to
// upstream cost — not exact billing. Unknown ops cost 1.
// opCost is the credit weight of each metered op, tuned so 1 credit ≈ $0.01 of
// upstream API cost (see plans.go / the pricing model). image ≫ agent ≈
// deep-research ≫ chat. Unknown ops cost 1.
//
// The "video" op (was 70 credits) was removed along with video GENERATION
// (product decision) — it has no remaining caller. Past ledger rows tagged
// "video" are untouched (this map only prices NEW charges; Refund below looks
// up the ORIGINAL charge amount, not this map, so historical video charges and
// refunds still reconcile correctly).
var opCost = map[string]int{
	"chat":          1,
	"deep_research": 3,
	"agent":         5,
	"presentation":  5,
	"image":         8,
}

// The monthly credit allowance per plan lives in plans.go (the single source of
// truth that also holds prices + the per-plan model matrix).

func costOf(op string) int {
	if c, ok := opCost[op]; ok {
		return c
	}
	return 1
}

func allowanceOf(plan string) int { return CreditsFor(plan) }

type Service struct {
	db   *db.DB
	auth *auth.Service
}

func New(d *db.DB, a *auth.Service) *Service { return &Service{db: d, auth: a} }

// CheckAndCharge atomically verifies the user is under budget for `op` and, if
// so, records the charge — in ONE transaction guarded by a per-user advisory
// lock, so N concurrent requests can't all read the same pre-charge total and
// overspend (the TOCTOU race that a separate Check()+Record() had). Returns
// (allowed, charged, remaining-after-charge). `charged` reports whether a REAL
// positive ledger row was written: a FAIL-OPEN path is (true, false, -1) so a
// metering hiccup never blocks the op yet callers know NOT to Refund() it (an
// unmatched negative row would gift credits). FAIL-OPEN (allowed, not-charged)
// on nil service / empty user / any transaction error; fail-CLOSED (not allowed,
// not charged) only on a definitive over-budget. The op should be Refund()ed —
// gated on `charged` — if it ultimately fails upstream.
func (s *Service) CheckAndCharge(ctx context.Context, userID, plan, op, model string) (allowed bool, charged bool, remaining int) {
	if s == nil || s.db == nil || userID == "" {
		return true, false, -1
	}
	cost := costOf(op)
	limit := allowanceOf(plan)
	tx, err := s.db.Pool.Begin(ctx)
	if err != nil {
		log.Printf("billing: charge begin %v", err)
		return true, false, -1 // metering hiccup must not block the op
	}
	defer tx.Rollback(ctx) // no-op once committed
	// Serialise concurrent check-and-charge for THIS user (xact-scoped lock auto-
	// released on commit/rollback). hashtext → bigint key; collisions only cause
	// rare extra serialisation between two distinct users, never a missed charge.
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtext($1))`, userID); err != nil {
		log.Printf("billing: charge lock %v", err)
		return true, false, -1
	}
	// Collapse the pre-charge SUM and the charging INSERT into a single round
	// trip (was two), shortening how long the per-user advisory lock is held on
	// the synchronous TTFB path. `cur` always yields exactly one row, so `used`
	// is the live in-period total and `charged` reports whether the conditional
	// INSERT fired — i.e. whether the user was under budget. The WHERE guard
	// `cur.used + cost <= limit` is the exact complement of the prior
	// `used+cost > limit` deny test, so the rows written and values returned are
	// identical to the previous SUM-then-INSERT sequence.
	var used int
	var inserted bool
	if err := tx.QueryRow(ctx, `
        WITH cur AS (
            SELECT COALESCE(SUM(credits), 0) AS used FROM usage_ledger
            WHERE user_id = $1 AND created_at >= date_trunc('month', now())
        ),
        ins AS (
            INSERT INTO usage_ledger (user_id, operation, credits, model)
            SELECT $1, $2, $3, NULLIF($4, '') FROM cur WHERE cur.used + $3 <= $5
            RETURNING 1
        )
        SELECT cur.used, EXISTS (SELECT 1 FROM ins) FROM cur
    `, userID, op, cost, model, limit).Scan(&used, &inserted); err != nil {
		log.Printf("billing: charge sum %v", err)
		return true, false, -1
	}
	remaining = limit - used
	if remaining < 0 {
		remaining = 0
	}
	if !inserted {
		return false, false, remaining // definitive over-budget → deny (lock released on rollback)
	}
	if err := tx.Commit(ctx); err != nil {
		log.Printf("billing: charge commit %v", err)
		return true, false, -1
	}
	r := remaining - cost
	if r < 0 {
		r = 0
	}
	return true, true, r
}

// AllowsModel reports whether this user's plan unlocks the given model id
// (plan-gating). nil-safe + fail-open so a nil service never blocks chat.
func (s *Service) AllowsModel(plan, model string) bool {
	if s == nil {
		return true
	}
	return AllowsModel(plan, model)
}

// Refund reverses a Record/charge for an op that ultimately failed (e.g. the
// upstream model errored before producing any answer) by inserting a
// negative-credit ledger row so the month's SUM nets back out. Best-effort,
// detached context.
// NOT for client mid-stream disconnects — partial tokens were delivered there.
//
// It refunds the EXACT amount of the original charge, not costOf(op) recomputed
// from the current opCost map: op weights may be retuned (or, as with "video",
// retired) between a charge and its later refund, and recomputing would leave
// credit drift. We look
// up the most recent un-refunded positive charge for this user+op this month and
// negate its credits; if none is found (e.g. already refunded), we no-op rather
// than minting a spurious credit.
func (s *Service) Refund(userID, op string) {
	if s == nil || s.db == nil || userID == "" {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	// Serialise concurrent refunds for THIS user under the same per-user advisory
	// lock CheckAndCharge uses, so two Refund calls can't both read the same
	// pre-refund counts and each insert a negative row (double-credit race).
	tx, err := s.db.Pool.Begin(ctx)
	if err != nil {
		log.Printf("billing: refund begin %v", err)
		return
	}
	defer tx.Rollback(ctx) // no-op once committed
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtext($1))`, userID); err != nil {
		log.Printf("billing: refund lock %v", err)
		return
	}
	// Pair refunds to charges by COUNT, not magnitude. costOf(op) is a FIXED
	// per-op weight, so every same-op charge this month has identical credits; a
	// magnitude match (rfd.credits = -c.credits) would treat ALL same-op charges
	// as already refunded once ONE negative row exists, making Refund a permanent
	// no-op after the first reversal (systematic under-refund of legitimate
	// failures). Instead reverse the most-recent positive charge only while there
	// are more positive than negative rows for this user+op this month — so N
	// failed ops receive exactly N refunds, and a double-Refund past parity is a
	// no-op instead of minting a spurious credit.
	if _, err := tx.Exec(ctx, `
        INSERT INTO usage_ledger (user_id, operation, credits, model)
        SELECT c.user_id, c.operation, -c.credits, NULL
        FROM usage_ledger c
        WHERE c.user_id = $1 AND c.operation = $2 AND c.credits > 0
          AND c.created_at >= date_trunc('month', now())
          AND (
              SELECT COUNT(*) FILTER (WHERE credits > 0)
                   - COUNT(*) FILTER (WHERE credits < 0)
              FROM usage_ledger
              WHERE user_id = $1 AND operation = $2
                AND created_at >= date_trunc('month', now())
          ) > 0
        ORDER BY c.created_at DESC
        LIMIT 1
    `, userID, op); err != nil {
		log.Printf("billing: refund %v", err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		log.Printf("billing: refund commit %v", err)
	}
}

func (s *Service) usedThisMonth(ctx context.Context, userID string) (int, error) {
	var sum int
	err := s.db.Pool.QueryRow(ctx, `
        SELECT COALESCE(SUM(credits), 0) FROM usage_ledger
        WHERE user_id = $1 AND created_at >= date_trunc('month', now())
    `, userID).Scan(&sum)
	return sum, err
}

// ─── HTTP: GET /api/usage ────────────────────────────────────────────────────

func (s *Service) Register(r chi.Router) {
	if s == nil || s.auth == nil {
		return
	}
	r.Group(func(gr chi.Router) {
		gr.Use(s.auth.Required)
		gr.Get("/api/usage", s.handleUsage)
	})
}

func (s *Service) handleUsage(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	plan := "free"
	used := 0
	if u != nil {
		if u.Plan != "" {
			plan = strings.ToLower(u.Plan)
		}
		if n, err := s.usedThisMonth(r.Context(), u.ID); err == nil {
			used = n
		}
	}
	limit := allowanceOf(plan)
	remaining := limit - used
	if remaining < 0 {
		remaining = 0
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{
		"plan": plan, "used": used, "limit": limit, "remaining": remaining,
		"price": PriceFor(plan), "allowedModels": AllowedModels(plan),
	})
}
