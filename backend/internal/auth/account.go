package auth

import (
	"context"
	"errors"
	"log"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/audit"
)

// AccountHandler exposes DELETE /api/auth/account — user-initiated, irreversible
// deletion of the CALLER's own account.
//
// Kept in its own file + type rather than bolted onto the main auth Handler for
// the same reason ResetHandler is (reset_handler.go): it carries a dependency
// most auth callers don't have — here the optional GCS blob purger — and
// main.go decides how to wire it. It also keeps the one destructive route in
// the auth surface reviewable on its own.
//
// Google Play's User Data policy requires an in-app path to delete the account
// and its data for any app that lets users create one. Before this the only
// deletion in the codebase was the admin-gated DELETE /api/admin/users/{id},
// which a normal user can never reach — so the Android client had no compliant
// path. The route/verb here is the contract the Android lane codes against; do
// not rename it.
type AccountHandler struct {
	s     *Service
	audit *audit.Service // optional; nil disables the deletion audit row
	blobs BlobPurger     // optional; nil skips the GCS sweep (DB-only deploys)
}

// BlobPurger lets account deletion drop a user's GCS-backed media without the
// auth package importing internal/media — media imports auth, so the reverse
// edge would be an import cycle. media.Service satisfies it via PurgeUserBlobs.
// Same shape and same reason as admin.blobPurger.
type BlobPurger interface {
	PurgeUserBlobs(ctx context.Context, userID string)
}

func NewAccountHandler(s *Service, a *audit.Service, b BlobPurger) *AccountHandler {
	return &AccountHandler{s: s, audit: a, blobs: b}
}

// Register mounts the route. The rate limiter is applied by the caller's chi
// group in main.go (same wiring as NewResetHandler) so the bucket choice stays
// visible next to every other limiter in one place.
func (h *AccountHandler) Register(r chi.Router) {
	r.Delete("/api/auth/account", h.deleteAccount)
}

// ErrAccountGone reports that the row the session pointed at no longer exists —
// a race with a concurrent admin delete. Distinct from ErrUnauthorised so the
// handler can answer 404 instead of pretending the caller's own delete did the
// work.
var ErrAccountGone = errors.New("account no longer exists")

// ErrActiveSubscription reports that the caller still has a live paid Polar
// subscription. See deleteAccount for why that blocks rather than proceeds.
var ErrActiveSubscription = errors.New("cancel your subscription before deleting your account")

// deleteAccount deletes the authenticated caller's own account.
//
// Ownership comes from the SESSION and nowhere else. The request body is never
// read and there is no id path/query parameter to supply, so there is no syntax
// in which a caller can name another user's account; the id handed to the
// DELETE is the one Me() resolved from the session cookie (or bearer token).
func (h *AccountHandler) deleteAccount(w http.ResponseWriter, r *http.Request) {
	u := FromContext(r.Context())
	if u == nil {
		var err error
		u, err = h.s.userFromRequest(r)
		if err != nil || u == nil {
			writeErr(w, 401, "not authenticated")
			return
		}
	}

	// The blob purger is handed DOWN into the transaction rather than run here
	// first: it must not fire until the subscription gate has passed, or a
	// refused (409) deletion would still have destroyed the user's gallery.
	err := h.s.DeleteOwnAccount(r.Context(), u.ID, h.blobs)
	switch {
	case errors.Is(err, ErrActiveSubscription):
		// 409, not 403: the request is well-formed and authorised, it conflicts
		// with billing state the user can resolve. The message is the whole
		// client contract here — the Android client surfaces {"error": …}
		// verbatim, so it has to say what to do next.
		writeErr(w, http.StatusConflict, ErrActiveSubscription.Error())
		return
	case errors.Is(err, ErrAccountGone):
		writeErr(w, 404, "account not found")
		return
	case err != nil:
		// writeErr logs the detail server-side and returns an opaque body — a
		// pgx/SQLSTATE string must not reach the client (statusFor's default).
		writeErr(w, 500, err.Error())
		return
	}

	// Every session row for this user cascaded away with the users row, so the
	// account is already unusable from every device. Clearing the cookie is
	// what stops THIS client from re-sending a token that now resolves to
	// nothing on each request.
	ClearCookie(w, r)

	// Accountability row for an irreversible destructive action, written AFTER
	// the commit — audit.Record writes on the pool, not our transaction, so
	// recording earlier would leave a row claiming a deletion that then failed.
	//
	// actor is deliberately empty (SQL NULL): audit_log.actor_id is
	// `REFERENCES users(id)` and the row is gone, so a non-NULL actor would fail
	// the FK and be dropped by Record's error path. The user id survives in
	// target_id, which carries no FK. The *http.Request is deliberately nil so
	// Record stores no ip / user_agent: this is the one auth event whose subject
	// has asked to be forgotten, and re-recording their address at the moment of
	// erasure would put back a slice of what we just deleted. The trade-off is
	// that a hostile deletion via a stolen session leaves no source IP — call it
	// out if that ever needs investigating.
	if h.audit != nil {
		h.audit.Record(r.Context(), nil, "", u.ID, "auth.account.delete", nil)
	}

	// 204: nothing meaningful left to return, and it matches the house shape for
	// DELETE (artifacts.handleDelete, chats delete) that the Android client
	// already treats as success.
	w.WriteHeader(http.StatusNoContent)
}

// DeleteOwnAccount hard-deletes userID and everything the schema hangs off it,
// in ONE transaction.
//
// The FK graph does most of the work and is the point: every table that belongs
// to a user is declared `REFERENCES users(id) ON DELETE CASCADE`, so a single
// `DELETE FROM users` removes them atomically and — unlike a hand-written list
// of DELETEs — cannot silently miss a table added by a later migration.
//
// CASCADES with the users row (verified against internal/db/migrations, not
// assumed):
//
//	sessions, chats (→ chat_messages), projects (→ project_files →
//	project_chunks, project_memory), features, feature_files, media_assets,
//	usage_ledger, presentations, deck_jobs, documents, agent_runs,
//	push_subscriptions, artifacts (→ artifact_versions),
//	password_reset_tokens, email_verify_tokens, user_mfa_pending,
//	user_mfa_backup_codes.
//
// The users row itself carries email, display/preferred name, profession,
// instructions, google_sub, password_hash and the encrypted TOTP secret; all of
// it goes with the DELETE.
//
// DELETED EXPLICITLY (the FK would otherwise only NULL the owner):
//
//	shares — `ON DELETE SET NULL` (022_shares), because anonymous visitors are
//	allowed to create them. Leaving them would keep the user's own authored
//	answer text published at a public /s/{id} URL with nobody left who can
//	revoke it. Deleting the account has to unpublish it.
//
// DELIBERATELY NOT DELETED:
//
//	payments — `ON DELETE SET NULL` (001_init), so the ledger row survives with
//	user_id NULL. Anonymised, not deleted: these are financial records for
//	money actually collected by Polar as Merchant of Record, and destroying
//	them would break tax/accounting reconciliation against Polar's own ledger.
//	What remains is provider, external id, plan, amount, currency and status —
//	no name, no email, no user link.
//
//	audit_log — `actor_id REFERENCES users(id) ON DELETE SET NULL`, and the
//	table is append-only (048/050 REVOKE UPDATE,DELETE plus a trigger that
//	RAISEs on anything except exactly this actor_id → NULL cascade). So past
//	rows are anonymised by the cascade and CANNOT be deleted even if we wanted
//	to. target_id has no FK and keeps the raw UUID, which after this call
//	points at no one.
//
//	app_secrets — server-wide VAPID keypair, not user-scoped.
//
// blobs is optional (nil on DB-only deploys) and is invoked from inside the
// transaction — see the call site for the ordering constraints that force it
// there.
//
// NOT EXERCISED AGAINST POSTGRES. There is no database in the build
// environment, so every statement below is statically reasoned from the
// migrations. A wrong DELETE here destroys user data irreversibly: run this
// against a real database with a seeded user before it ships.
func (s *Service) DeleteOwnAccount(ctx context.Context, userID string, blobs BlobPurger) error {
	if userID == "" {
		return ErrUnauthorised
	}
	tx, err := s.db.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	// Fresh context for the rollback: if the caller hung up mid-request the
	// request context is already cancelled and pgx cannot send the rollback on
	// it, so the connection gets discarded instead of returned to the pool.
	defer func() {
		rbCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = tx.Rollback(rbCtx)
	}()

	// Lock the row first so a Polar webhook can't grant a paid plan in the gap
	// between the subscription check below and the DELETE.
	var plan string
	if err := tx.QueryRow(ctx, `SELECT plan FROM users WHERE id = $1 FOR UPDATE`, userID).Scan(&plan); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrAccountGone
		}
		return err
	}

	// ACTIVE PAID SUBSCRIPTION: refuse, don't proceed.
	//
	// Polar is the Merchant of Record and this backend has no cancel API — it
	// only RECEIVES webhooks (internal/payments/polar.go has Checkout and
	// signature verification, no subscription mutation). So deleting the account
	// here would not stop the billing: Polar keeps charging a customer whose
	// account no longer exists, and the `subscription.revoked` webhook that
	// eventually arrives lands on a user_id that resolves to nothing. That is
	// the paying-ghost outcome, and it is worse for the user than a clear "cancel
	// first" answer.
	//
	// The gate is deliberately narrow so it can't strand anyone: BOTH the plan
	// must be non-free AND the user must have a real paid Polar row. An
	// admin-granted plan (no payments row) deletes freely, and a user whose
	// subscription was already revoked is back on 'free' (payments.SetPlanFree)
	// and deletes freely too.
	//
	// FOLLOW-UP, not shipped here: calling Polar's cancel endpoint from this
	// transaction's caller would make deletion fully self-service for paid users.
	// Until then the client must send them to billing first.
	if plan != "free" {
		var paid bool
		if err := tx.QueryRow(ctx, `
            SELECT EXISTS (
                SELECT 1 FROM payments
                WHERE user_id = $1 AND provider = 'polar' AND status = 'paid'
            )
        `, userID).Scan(&paid); err != nil {
			return err
		}
		if paid {
			return ErrActiveSubscription
		}
	}

	// Purge the GCS-backed media objects now. The window is narrow on both
	// sides and both sides matter:
	//   - AFTER the subscription gate, so a deletion we go on to REFUSE never
	//     destroys the gallery of a user who is still paying.
	//   - BEFORE the DELETE below, because media_assets cascades away with the
	//     users row and gcs_path is the only pointer to the object; once the
	//     rows are gone the objects are orphaned in the bucket forever.
	// It reads on the pool rather than this transaction, which is correct here:
	// nothing has touched media_assets yet, so it sees the committed rows.
	// Best-effort and nil-safe, exactly like admin.DeleteUser — an orphaned
	// object costs pennies and must never wedge a deletion the user asked for.
	if blobs != nil {
		blobs.PurgeUserBlobs(ctx, userID)
	}

	// See the doc comment: shares' FK only NULLs the owner, so the user's own
	// published answer text has to be removed by name.
	if _, err := tx.Exec(ctx, `DELETE FROM shares WHERE user_id = $1`, userID); err != nil {
		return err
	}

	// The anchor. Ownership is the predicate — `id = $1` with $1 from the
	// session — so there is no Go branch to get wrong.
	tag, err := tx.Exec(ctx, `DELETE FROM users WHERE id = $1`, userID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		// Unreachable in practice (the SELECT ... FOR UPDATE above already
		// matched and holds the row), but a destructive path must never report
		// success for work it did not do.
		return ErrAccountGone
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	log.Printf("auth: account %s deleted by owner", userID)
	return nil
}
