package payments

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/db"
	"github.com/jackc/pgx/v5"
)

// Store records payment intents and updates them when webhooks confirm them.
// Wired into the payments handler when a *db.DB is provided.
type Store struct{ DB *db.DB }

func NewStore(d *db.DB) *Store { return &Store{DB: d} }

// Record creates or upserts a payment row keyed by (provider, external_id).
func (s *Store) Record(ctx context.Context, userID *string, provider, externalID, planID string, amountMinor int64, currency, status string, raw any) error {
	if s == nil || s.DB == nil {
		return nil
	}
	// Bind a true SQL NULL when raw is nil. string([]byte(nil)) is "", and
	// ''::jsonb is rejected by Postgres ("invalid input syntax for type
	// json"), which would fail the pending-checkout INSERT. A nil `any` is
	// encoded by pgx as SQL NULL, and NULL::jsonb is valid.
	var rawArg any
	if raw != nil {
		if b, err := json.Marshal(raw); err == nil {
			rawArg = string(b)
		}
	}
	_, err := s.DB.Pool.Exec(ctx, `
        INSERT INTO payments (user_id, provider, external_id, plan_id, amount_minor, currency, status, raw)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
        ON CONFLICT (provider, external_id) DO UPDATE
            SET status = EXCLUDED.status, raw = EXCLUDED.raw
    `, userID, provider, externalID, planID, amountMinor, currency, status, rawArg)
	return err
}

// MarkPaid flips a payment row to "paid" and bumps the linked user's plan.
//
// IMPORTANT: no "pending" row is written at checkout time (the checkout id can
// never be reconciled against the order id the webhook carries), so the plan is
// taken from the webhook's plan_id, which Polar propagates from the checkout
// metadata onto every order. A genuine order.paid therefore always carries a
// plan_id (and user_id). If BOTH the UPDATE misses (no prior pending/paid row)
// AND plan_id/user_id are empty, we do NOT silently commit a no-op: that would
// lose a real payment (money collected, no ledger row, no upgrade). We return
// an error instead so the webhook responds non-2xx and Polar retries / the
// order is dead-lettered for reconciliation.
//
// amountMinor/currency come from the verified webhook payload (the order's real
// charged amount, e.g. EGP). They're only used when this call INSERTs a fresh
// renewal ledger row; the plan's sticker price (GetPlan().USD / "USD") is the
// fallback ONLY when the payload omitted them.
func (s *Store) MarkPaid(ctx context.Context, provider, externalID, userID, planID string, amountMinor int64, currency string) error {
	if s == nil || s.DB == nil {
		return nil
	}
	tx, err := s.DB.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	// Rollback uses a fresh context: the request context may already be
	// cancelled if the webhook caller hung up, and pgx requires a live ctx
	// to send the rollback message — otherwise the connection is dropped
	// into the pool in a half-broken state.
	defer func() {
		rbCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = tx.Rollback(rbCtx)
	}()

	var uidPtr *string
	if userID != "" {
		uidPtr = &userID
	}

	var rowUser *string
	var rowPlanID string
	// Flip an existing PENDING row to paid if present. Idempotent AND terminal-
	// state-safe: we only ever promote a 'pending' row, never a 'paid' (replay
	// no-op) or 'refunded' one. Matching `status IS DISTINCT FROM 'paid'` here
	// was a money bug — an at-least-once redelivery of the original order.paid
	// arriving AFTER an order.refunded would flip 'refunded' back to 'paid' and
	// re-grant the (already-refunded) plan. `= 'pending'` makes that a no-op:
	// the UPDATE misses, we fall to the ErrNoRows branch, and the INSERT ...
	// ON CONFLICT DO NOTHING leaves the terminal row untouched (RowsAffected 0).
	err = tx.QueryRow(ctx, `
        UPDATE payments SET status = 'paid'
        WHERE provider = $1 AND external_id = $2
          AND status = 'pending'
        RETURNING user_id, COALESCE(plan_id, '')
    `, provider, externalID).Scan(&rowUser, &rowPlanID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		// No pending row to flip. Two cases to tell apart:
		//   (a) REPLAY of an already-paid txn id — must NOT re-upgrade, or a
		//       replayed/out-of-order 'completed' would re-grant a user who has
		//       since canceled/refunded.
		//   (b) a recurring RENEWAL with a brand-new txn id — insert a paid
		//       ledger row (so revenue after month one isn't lost) and upgrade.
		// plan_id/user_id are what we need to write a ledger row AND grant the
		// plan. If EITHER is empty there is nothing to record or grant — but this
		// is NOT a safe no-op on an initial order.paid: the money was already
		// collected, so a silent Commit here would drop the payment (no ledger
		// row, no upgrade, no trace). Dead-letter instead: roll back (deferred)
		// and return an error so the webhook responds non-2xx, Polar retries (up
		// to 10x), and a genuinely metadata-less order surfaces for reconciliation
		// rather than vanishing.
		if planID == "" || userID == "" {
			return fmt.Errorf("payments: order.paid %s has no pending row and empty metadata (plan_id=%q user_id=%q) — refusing silent no-op", externalID, planID, userID)
		}
		// Ledger amount/currency come from the verified webhook payload; fall
		// back to the plan's sticker price only when the payload omitted them.
		amount := amountMinor
		cur := currency
		if amount == 0 {
			if p, ok := GetPlan(planID); ok {
				amount = p.USD
			}
		}
		if cur == "" {
			cur = "USD"
		}
		// ON CONFLICT DO NOTHING also refuses to promote a terminal row: if a
		// refund tombstone (status='refunded') already exists for this order id
		// the INSERT no-ops (RowsAffected 0) and we commit WITHOUT upgrading, so
		// an out-of-order or duplicate order.paid can't resurrect a refund.
		tag, ierr := tx.Exec(ctx, `
            INSERT INTO payments (user_id, provider, external_id, plan_id, amount_minor, currency, status)
            VALUES ($1, $2, $3, $4, $5, $6, 'paid')
            ON CONFLICT (provider, external_id) DO NOTHING
        `, uidPtr, provider, externalID, planID, amount, cur)
		if ierr != nil {
			return ierr
		}
		if tag.RowsAffected() == 0 {
			// The row already existed (already-paid replay) — DON'T re-upgrade.
			return tx.Commit(ctx)
		}
		rowUser = uidPtr
		rowPlanID = planID
	case err != nil:
		return err
	}

	// Upgrade the user's plan — prefer the persisted plan_id, fall back to the
	// webhook's custom_data plan id (renewals / legacy rows).
	effUser := rowUser
	if effUser == nil {
		effUser = uidPtr
	}
	effPlan := rowPlanID
	if effPlan == "" {
		effPlan = planID
	}
	if effUser == nil {
		// We just wrote/flipped a PAID ledger row but there's no user to grant
		// the plan to. Never silently commit an ungranted paid row: roll back
		// (deferred) and return an error so the webhook responds non-2xx. The
		// empty user_id is logged by the caller and Polar can retry / it
		// surfaces for reconciliation instead of a paid-but-unentitled account.
		return fmt.Errorf("payments: paid order %s has no user_id to grant plan", externalID)
	}
	if effPlan != "" {
		if _, err := tx.Exec(ctx, `UPDATE users SET plan = $1 WHERE id = $2`, planFromPlanID(effPlan), *effUser); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

// SetPlanFree downgrades a user to the free plan. Called ONLY on
// subscription.revoked — the event Polar fires when billing actually stops and
// benefits are revoked (cancel-at-period-end reached, or dunning exhausted) —
// so paid access doesn't persist indefinitely after billing ends. Refunds do
// NOT come through here (see MarkRefunded). Idempotent.
//
// It ALSO persists a terminal 'revoked' tombstone keyed on the subscription id.
// Polar delivery is at-least-once and unordered, so a redelivered (stale)
// subscription.active can arrive AFTER the revoke; without the tombstone
// EnsurePlan would happily re-grant the paid plan. The tombstone makes revoke
// terminal for THIS subscription id: a genuine future re-subscribe gets a new
// subscription id and is unaffected. The tombstone is written even when userID
// is empty so a later active carrying a user_id is still blocked.
func (s *Store) SetPlanFree(ctx context.Context, provider, subID, userID string) error {
	if s == nil || s.DB == nil {
		return nil
	}
	if subID != "" {
		var uidArg *string
		if userID != "" {
			uidArg = &userID
		}
		// Placeholder plan_id/amount/currency satisfy the NOT NULL columns only
		// when the tombstone is freshly inserted; an existing row (e.g. the paid
		// ledger row for a matching order id namespace) keeps its real values and
		// is merely flipped to 'revoked' status.
		if _, err := s.DB.Pool.Exec(ctx, `
	        INSERT INTO payments (user_id, provider, external_id, plan_id, amount_minor, currency, status)
	        VALUES ($1, $2, $3, '', 0, 'USD', 'revoked')
	        ON CONFLICT (provider, external_id) DO UPDATE SET status = 'revoked'
	    `, uidArg, provider, subID); err != nil {
			return err
		}
	}
	if userID == "" {
		return nil
	}
	_, err := s.DB.Pool.Exec(ctx, `UPDATE users SET plan = 'free' WHERE id = $1`, userID)
	return err
}

// EnsurePlan idempotently grants a user their subscription plan WITHOUT
// recording a ledger row. Used for subscription.active (e.g. recovery from a
// past_due lapse) so access is restored without double-counting revenue — the
// payment itself is recorded exactly once, by MarkPaid on order.paid. It is a
// no-op for an empty user, empty plan, or an unrecognised plan id, so it can
// never accidentally downgrade a user.
//
// It ALSO refuses to grant when a terminal 'revoked' tombstone exists for the
// subscription id (written by SetPlanFree on subscription.revoked). Polar
// redelivers events at-least-once and out of order, so a stale subscription.
// active can land after the revoke; without this guard it would resurrect a
// paid plan the user is no longer entitled to.
func (s *Store) EnsurePlan(ctx context.Context, provider, subID, userID, planID string) error {
	if s == nil || s.DB == nil || userID == "" || planID == "" {
		return nil
	}
	plan := planFromPlanID(planID)
	if plan == "free" {
		return nil
	}
	if subID != "" {
		var revoked bool
		if err := s.DB.Pool.QueryRow(ctx, `
	        SELECT EXISTS(
	            SELECT 1 FROM payments
	            WHERE provider = $1 AND external_id = $2 AND status = 'revoked'
	        )
	    `, provider, subID).Scan(&revoked); err != nil {
			return err
		}
		if revoked {
			return nil
		}
	}
	_, err := s.DB.Pool.Exec(ctx, `UPDATE users SET plan = $1 WHERE id = $2`, plan, userID)
	return err
}

// MarkRefunded flags the ledger row for a refunded order as refunded, for
// accounting only. It deliberately does NOT change the user's plan: Polar fires
// order.refunded for full OR partial refunds and each subscription renewal is
// its own order, so a single-order/partial refund must not revoke access to an
// otherwise-active subscription. Access removal is driven solely by
// subscription.revoked. Idempotent; a no-op if the order was never recorded.
func (s *Store) MarkRefunded(ctx context.Context, provider, externalID string) error {
	if s == nil || s.DB == nil || externalID == "" {
		return nil
	}
	// Durable regardless of arrival order. Polar delivery is at-least-once and
	// unordered, so order.refunded can arrive before (or without) the matching
	// order.paid ever creating the ledger row. Upsert a refund tombstone: if the
	// row exists, flip it to 'refunded'; if it doesn't, insert one now. A later
	// or duplicate order.paid then can't resurrect it — MarkPaid only promotes
	// 'pending' rows and its INSERT ... ON CONFLICT DO NOTHING no-ops here.
	// Placeholder plan_id/amount/currency satisfy the NOT NULL columns only when
	// the tombstone is freshly inserted; an existing row keeps its real values.
	_, err := s.DB.Pool.Exec(ctx, `
        INSERT INTO payments (user_id, provider, external_id, plan_id, amount_minor, currency, status)
        VALUES (NULL, $1, $2, '', 0, 'USD', 'refunded')
        ON CONFLICT (provider, external_id) DO UPDATE SET status = 'refunded'
    `, provider, externalID)
	return err
}

func planFromPlanID(planID string) string {
	switch planID {
	case "max_monthly":
		return "max"
	case "pro_monthly":
		return "pro"
	default:
		return "free"
	}
}
