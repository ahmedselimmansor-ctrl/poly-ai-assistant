package admin

import (
	"context"
	"log"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"

	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/audit"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/auth"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/billing"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/db"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// sameUserID compares two user ids with Postgres uuid semantics (case-
// insensitive, format-tolerant) rather than a raw Go string ==, so an admin
// passing their own UUID in uppercase or otherwise non-canonical form can't
// slip past the self-demotion guard (the DB's `WHERE id = $1` would still match
// their row). Falls back to a plain compare only when a value doesn't parse.
func sameUserID(a, b string) bool {
	ua, ea := uuid.Parse(a)
	ub, eb := uuid.Parse(b)
	if ea == nil && eb == nil {
		return ua == ub
	}
	return a == b
}

// blobPurger lets DeleteUser drop a user's GCS-backed media without admin
// importing the media package (avoids an import cycle). The media Service
// satisfies this via PurgeUserBlobs; it is nil-safe so a DB-only build still
// works.
type blobPurger interface {
	PurgeUserBlobs(ctx context.Context, userID string)
}

type Handler struct {
	db    *db.DB
	auth  *auth.Service
	audit *audit.Service
	media blobPurger
}

func NewHandler(d *db.DB, a *auth.Service, m blobPurger) *Handler {
	return &Handler{db: d, auth: a, audit: audit.New(d), media: m}
}

func (h *Handler) Register(r chi.Router) {
	r.Group(func(r chi.Router) {
		r.Use(h.auth.Required)
		r.Use(h.requireAdmin)
		r.Get("/api/admin/stats", h.Stats)
		r.Get("/api/admin/users", h.ListUsers)
		r.Get("/api/admin/users/{id}", h.GetUser)
		r.Patch("/api/admin/users/{id}", h.UpdateUser)
		// is_admin is intentionally NOT settable via the generic PATCH
		// route. Privilege promotion / demotion goes through a separate
		// endpoint that also blocks self-demotion so a compromised admin
		// account can't lock the org out of admin access.
		r.Post("/api/admin/users/{id}/promote", h.PromoteUser)
		r.Post("/api/admin/users/{id}/demote", h.DemoteUser)
		r.Delete("/api/admin/users/{id}", h.DeleteUser)
		r.Get("/api/admin/payments", h.ListPayments)
		r.Patch("/api/admin/payments/{id}", h.UpdatePayment)
		r.Get("/api/admin/sessions", h.ListSessions)
		r.Delete("/api/admin/sessions/{id}", h.RevokeSession)

		// Analytics / reporting endpoints (analytics.go).
		r.Get("/api/admin/overview", h.Overview)
		r.Get("/api/admin/users/{id}/detail", h.UserDetail)
		r.Post("/api/admin/users/{id}/credits", h.GrantCredits)
		r.Get("/api/admin/audit", h.Audit)
		r.Get("/api/admin/usage", h.Usage)
		r.Get("/api/admin/content", h.Content)
		r.Get("/api/admin/system", h.System)

		// Entity-list surfaces the admin UI already ships sections for
		// (shares_spaces.go, media_chats.go, decks_admin.go,
		// ledger_features.go, debug_admin.go).
		r.Get("/api/admin/shares", h.ListShares)
		r.Get("/api/admin/projects", h.ListProjects)
		r.Get("/api/admin/media", h.ListMedia)
		r.Get("/api/admin/chats", h.ListChats)
		r.Get("/api/admin/presentations", h.ListPresentations)
		r.Get("/api/admin/deck-jobs", h.ListDeckJobs)
		r.Get("/api/admin/ledger", h.ListLedger)
		r.Get("/api/admin/features", h.ListFeatures)
		r.Get("/api/admin/debug", h.Debug)
	})
}

// requireAdmin runs *after* auth.Required so a user is in context.
func (h *Handler) requireAdmin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u := auth.FromContext(r.Context())
		if u == nil || !u.IsAdmin {
			writeErr(w, http.StatusForbidden, "admin only")
			return
		}
		next.ServeHTTP(w, r)
	})
}

// ─── Endpoints ─────────────────────────────────────────────────────────────

func (h *Handler) Stats(w http.ResponseWriter, r *http.Request) {
	type stats struct {
		Users           int64 `json:"users"`
		Admins          int64 `json:"admins"`
		ActiveSessions  int64 `json:"activeSessions"`
		PaymentsPaid    int64 `json:"paymentsPaid"`
		PaymentsPending int64 `json:"paymentsPending"`
		PaymentsFailed  int64 `json:"paymentsFailed"`
	}
	var s stats
	q := h.db.Pool.QueryRow(r.Context(), `
        SELECT
            (SELECT COUNT(*) FROM users),
            (SELECT COUNT(*) FROM users WHERE is_admin),
            (SELECT COUNT(*) FROM sessions WHERE expires_at > now()),
            (SELECT COUNT(*) FROM payments WHERE status = 'paid'),
            (SELECT COUNT(*) FROM payments WHERE status = 'pending'),
            (SELECT COUNT(*) FROM payments WHERE status = 'failed')
    `)
	if err := q.Scan(&s.Users, &s.Admins, &s.ActiveSessions, &s.PaymentsPaid, &s.PaymentsPending, &s.PaymentsFailed); err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, s)
}

type userRow struct {
	ID          string `json:"id"`
	Email       string `json:"email"`
	DisplayName string `json:"displayName"`
	Plan        string `json:"plan"`
	IsAdmin     bool   `json:"isAdmin"`
	CreatedAt   string `json:"createdAt"`
}

func (h *Handler) ListUsers(w http.ResponseWriter, r *http.Request) {
	limit := parseLimit(r, 50, 500)
	offset := parseOffset(r)
	q := r.URL.Query().Get("q")
	args := []any{limit, offset}
	where := ""
	if q != "" {
		where = "WHERE email ILIKE $3 OR display_name ILIKE $3"
		args = append(args, "%"+q+"%")
	}
	rows, err := h.db.Pool.Query(r.Context(), `
        SELECT id::text, email, COALESCE(display_name, ''), plan, is_admin, created_at::text
        FROM users `+where+` ORDER BY created_at DESC LIMIT $1 OFFSET $2
    `, args...)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	defer rows.Close()
	out := []userRow{}
	for rows.Next() {
		var u userRow
		if err := rows.Scan(&u.ID, &u.Email, &u.DisplayName, &u.Plan, &u.IsAdmin, &u.CreatedAt); err != nil {
			writeErr(w, 500, err.Error())
			return
		}
		out = append(out, u)
	}
	writeJSON(w, 200, map[string]any{"users": out, "limit": limit, "offset": offset})
}

func (h *Handler) GetUser(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var u userRow
	err := h.db.Pool.QueryRow(r.Context(), `
        SELECT id::text, email, COALESCE(display_name, ''), plan, is_admin, created_at::text
        FROM users WHERE id = $1
    `, id).Scan(&u.ID, &u.Email, &u.DisplayName, &u.Plan, &u.IsAdmin, &u.CreatedAt)
	if err != nil {
		// Distinguish "row doesn't exist" from a real DB outage so
		// operators don't see "user not found" while Postgres is down.
		if errors.Is(err, pgx.ErrNoRows) {
			writeErr(w, 404, "user not found")
			return
		}
		writeErr(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, u)
}

// userPatch deliberately does NOT include IsAdmin. Privilege changes go
// through PromoteUser / DemoteUser so we get audit-able dedicated
// endpoints (rather than a generic PATCH that happens to flip the bit)
// and so we can refuse self-demotion at the handler level. A compromised
// admin session can no longer escalate other users by stuffing
// `{"isAdmin": true}` into a generic edit.
type userPatch struct {
	Plan        *string `json:"plan"`
	DisplayName *string `json:"displayName"`
}

func (h *Handler) UpdateUser(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	// 64 KiB is generous for a 3-field patch and stops a 100 MB
	// streaming body from pinning a backend goroutine.
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	var p userPatch
	if err := json.NewDecoder(r.Body).Decode(&p); err != nil {
		writeErr(w, 400, "invalid json")
		return
	}
	set := []string{}
	args := []any{}
	if p.Plan != nil {
		// Validate the incoming plan against the canonical billing plan
		// keys (free/go/plus/pro/max). Without this, an unrecognised
		// string is written verbatim and the read-time normPlan() coercion
		// silently maps it back to 'free', stripping a paying user's
		// entitlements. Pure narrowing: reject bad input with 400 instead
		// of persisting a value that corrupts the user's plan. A DB CHECK
		// constraint is deliberately NOT added here (dirty rows may exist).
		if _, ok := billing.Plans[*p.Plan]; !ok {
			writeErr(w, 400, "invalid plan")
			return
		}
		args = append(args, *p.Plan)
		set = append(set, "plan = $"+strconv.Itoa(len(args)))
	}
	if p.DisplayName != nil {
		args = append(args, *p.DisplayName)
		set = append(set, "display_name = NULLIF($"+strconv.Itoa(len(args))+", '')")
	}
	if len(set) == 0 {
		writeErr(w, 400, "no fields to update")
		return
	}
	args = append(args, id)
	q := "UPDATE users SET " + join(set, ", ") + " WHERE id = $" + strconv.Itoa(len(args))
	tag, err := h.db.Pool.Exec(r.Context(), q, args...)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	if tag.RowsAffected() == 0 {
		writeErr(w, 404, "user not found")
		return
	}
	h.audit.Record(r.Context(), r, actorID(r), id, "admin.user.update", auditPatchDetails(p))
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// PromoteUser flips is_admin = true on the target user. Self-promotion
// is a no-op (the caller is already admin); the endpoint is kept for
// symmetry with DemoteUser.
func (h *Handler) PromoteUser(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	tag, err := h.db.Pool.Exec(r.Context(), `UPDATE users SET is_admin = TRUE WHERE id = $1`, id)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	if tag.RowsAffected() == 0 {
		writeErr(w, 404, "user not found")
		return
	}
	h.audit.Record(r.Context(), r, actorID(r), id, "admin.user.promote", nil)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// DemoteUser flips is_admin = false, refusing to demote the caller —
// otherwise an admin could accidentally lock the org out of admin
// access. To leave the admin role, an operator must have another
// admin demote them.
func (h *Handler) DemoteUser(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	me := auth.FromContext(r.Context())
	if me != nil && sameUserID(me.ID, id) {
		writeErr(w, http.StatusBadRequest, "an admin cannot demote themselves — ask another admin")
		return
	}
	// Last-admin guard: never drop the final admin, otherwise the org is
	// permanently locked out of admin access (PromoteUser itself requires an
	// admin). The count check runs in the SAME statement so two admins racing
	// to demote each other can't both pass a stale count and reach zero.
	tag, err := h.db.Pool.Exec(r.Context(),
		`UPDATE users SET is_admin = FALSE
		   WHERE id = $1 AND (SELECT COUNT(*) FROM users WHERE is_admin) > 1`, id)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	if tag.RowsAffected() == 0 {
		// 0 rows means either no such user, or the guard blocked demoting the
		// last remaining admin. Distinguish so the caller gets the right error.
		var isAdmin bool
		if err := h.db.Pool.QueryRow(r.Context(), `SELECT is_admin FROM users WHERE id = $1`, id).Scan(&isAdmin); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				writeErr(w, 404, "user not found")
				return
			}
			writeErr(w, 500, err.Error())
			return
		}
		if isAdmin {
			writeErr(w, http.StatusConflict, "cannot demote the last remaining admin")
			return
		}
		// Target exists and is already a non-admin — idempotent success.
		writeJSON(w, 200, map[string]bool{"ok": true})
		return
	}
	h.audit.Record(r.Context(), r, actorID(r), id, "admin.user.demote", nil)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// actorID returns the ID of the admin making the request — empty if
// the auth context is somehow missing (defensive; requireAdmin should
// have already gated this).
func actorID(r *http.Request) string {
	if u := auth.FromContext(r.Context()); u != nil {
		return u.ID
	}
	return ""
}

// auditPatchDetails captures only the fields that were actually
// modified so the audit row reads as a diff rather than a snapshot of
// the whole struct.
func auditPatchDetails(p userPatch) map[string]any {
	out := map[string]any{}
	if p.Plan != nil {
		out["plan"] = *p.Plan
	}
	if p.DisplayName != nil {
		out["displayName"] = *p.DisplayName
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

func (h *Handler) DeleteUser(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	me := auth.FromContext(r.Context())
	if me != nil && me.ID == id {
		writeErr(w, 400, "cannot delete your own account from admin panel")
		return
	}
	// Purge the user's GCS-backed media BEFORE the cascade drops the
	// media_assets rows — once DELETE FROM users runs, ON DELETE CASCADE
	// removes the rows and their gcs_path values become unrecoverable,
	// orphaning the objects in the bucket. Best-effort + nil-safe; a
	// failed purge must never block the account deletion, and running it
	// against a non-existent id is a harmless no-op (empty query result).
	if h.media != nil {
		h.media.PurgeUserBlobs(r.Context(), id)
	}
	tag, err := h.db.Pool.Exec(r.Context(), `DELETE FROM users WHERE id = $1`, id)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	if tag.RowsAffected() == 0 {
		// target_id intentionally omitted on the not-found path — there
		// is no surviving row to reference, but we still log the
		// attempted delete so a brute-force scan of UUIDs leaves a
		// trail.
		h.audit.Record(r.Context(), r, actorID(r), "", "admin.user.delete.miss", map[string]any{"id": id})
		writeErr(w, 404, "user not found")
		return
	}
	h.audit.Record(r.Context(), r, actorID(r), id, "admin.user.delete", nil)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

type paymentRow struct {
	ID          string `json:"id"`
	UserID      string `json:"userId"`
	UserEmail   string `json:"userEmail"`
	Provider    string `json:"provider"`
	ExternalID  string `json:"externalId"`
	PlanID      string `json:"planId"`
	AmountMinor int64  `json:"amountMinor"`
	Currency    string `json:"currency"`
	Status      string `json:"status"`
	CreatedAt   string `json:"createdAt"`
}

func (h *Handler) ListPayments(w http.ResponseWriter, r *http.Request) {
	limit := parseLimit(r, 50, 500)
	offset := parseOffset(r)
	args := []any{limit, offset}
	where := ""
	if s := r.URL.Query().Get("status"); s != "" {
		args = append(args, s)
		where = "WHERE p.status = $3"
	}
	rows, err := h.db.Pool.Query(r.Context(), `
        SELECT p.id::text, COALESCE(p.user_id::text, ''), COALESCE(u.email, ''),
               p.provider, p.external_id, p.plan_id, p.amount_minor, p.currency,
               p.status, p.created_at::text
        FROM payments p LEFT JOIN users u ON u.id = p.user_id
        `+where+` ORDER BY p.created_at DESC LIMIT $1 OFFSET $2
    `, args...)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	defer rows.Close()
	out := []paymentRow{}
	for rows.Next() {
		var p paymentRow
		if err := rows.Scan(&p.ID, &p.UserID, &p.UserEmail, &p.Provider, &p.ExternalID,
			&p.PlanID, &p.AmountMinor, &p.Currency, &p.Status, &p.CreatedAt); err != nil {
			writeErr(w, 500, err.Error())
			return
		}
		out = append(out, p)
	}
	writeJSON(w, 200, map[string]any{"payments": out, "limit": limit, "offset": offset})
}

type paymentPatch struct {
	Status *string `json:"status"`
}

func (h *Handler) UpdatePayment(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	var p paymentPatch
	if err := json.NewDecoder(r.Body).Decode(&p); err != nil || p.Status == nil {
		writeErr(w, 400, "status required")
		return
	}
	switch *p.Status {
	case "pending", "paid", "failed", "refunded":
	default:
		writeErr(w, 400, "invalid status")
		return
	}
	// Provider guard: rows owned by Polar (the Merchant of Record) must
	// never have their status hand-edited here. A cosmetic status flip
	// desyncs the admin view from Polar's ledger and the user's
	// entitlement without actually touching Polar — a corrupting edit.
	// Refunds on Polar rows must go through the (later-phase) real refund
	// action that calls Polar's API and lets the idempotent webhook update
	// the row. Pure narrowing: reject instead of corrupting; non-polar
	// rows keep working exactly as before.
	var provider string
	err := h.db.Pool.QueryRow(r.Context(), `SELECT provider FROM payments WHERE id = $1`, id).Scan(&provider)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeErr(w, 404, "payment not found")
			return
		}
		writeErr(w, 500, err.Error())
		return
	}
	if provider == "polar" {
		writeErr(w, http.StatusConflict, "payment is managed by Polar — use the refund action")
		return
	}
	tag, err := h.db.Pool.Exec(r.Context(), `UPDATE payments SET status = $1 WHERE id = $2`, *p.Status, id)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	if tag.RowsAffected() == 0 {
		writeErr(w, 404, "payment not found")
		return
	}
	h.audit.Record(r.Context(), r, actorID(r), id, "admin.payment.update", map[string]any{"status": *p.Status})
	writeJSON(w, 200, map[string]bool{"ok": true})
}

type sessionRow struct {
	ID        string `json:"id"`
	UserID    string `json:"userId"`
	UserEmail string `json:"userEmail"`
	UserAgent string `json:"userAgent"`
	IP        string `json:"ip"`
	ExpiresAt string `json:"expiresAt"`
	CreatedAt string `json:"createdAt"`
}

func (h *Handler) ListSessions(w http.ResponseWriter, r *http.Request) {
	rows, err := h.db.Pool.Query(r.Context(), `
        SELECT s.id::text, s.user_id::text, u.email,
               COALESCE(s.user_agent, ''), COALESCE(s.ip, ''),
               s.expires_at::text, s.created_at::text
        FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.expires_at > now()
        ORDER BY s.created_at DESC LIMIT 200
    `)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	defer rows.Close()
	out := []sessionRow{}
	for rows.Next() {
		var s sessionRow
		if err := rows.Scan(&s.ID, &s.UserID, &s.UserEmail, &s.UserAgent, &s.IP, &s.ExpiresAt, &s.CreatedAt); err != nil {
			writeErr(w, 500, err.Error())
			return
		}
		out = append(out, s)
	}
	writeJSON(w, 200, map[string]any{"sessions": out})
}

func (h *Handler) RevokeSession(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	tag, err := h.db.Pool.Exec(r.Context(), `DELETE FROM sessions WHERE id = $1`, id)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	if tag.RowsAffected() == 0 {
		writeErr(w, 404, "session not found")
		return
	}
	h.audit.Record(r.Context(), r, actorID(r), id, "admin.session.revoke", nil)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// ─── helpers ────────────────────────────────────────────────────────────────

func parseLimit(r *http.Request, def, max int) int {
	v, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	if v <= 0 {
		v = def
	}
	if v > max {
		v = max
	}
	return v
}

func parseOffset(r *http.Request) int {
	v, _ := strconv.Atoi(r.URL.Query().Get("offset"))
	if v < 0 {
		v = 0
	}
	return v
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("content-type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}
// writeErr serialises a single-line JSON error. 5xx codes are logged
// in full and downgraded to an opaque "internal error" body so SQL /
// SQLSTATE / file-path detail doesn't bleed through to clients. 4xx
// codes keep the original message so callers can recover.
func writeErr(w http.ResponseWriter, code int, msg string) {
	if code >= 500 {
		log.Printf("admin: %d %s", code, msg)
		writeJSON(w, code, map[string]string{"error": "internal error"})
		return
	}
	writeJSON(w, code, map[string]string{"error": msg})
}

func join(parts []string, sep string) string {
	out := ""
	for i, p := range parts {
		if i > 0 {
			out += sep
		}
		out += p
	}
	return out
}
