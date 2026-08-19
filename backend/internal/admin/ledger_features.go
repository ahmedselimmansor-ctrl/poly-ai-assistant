package admin

import (
	"net/http"
	"strconv"
)

// ─── GET /api/admin/ledger ───────────────────────────────────────────────────
//
// Append-only credit ledger, newest first. Positive credits = consumed
// (debit); negative = grant/refund. Frontend contract (AdminLedgerRow):
// id, userId, userEmail, operation, credits, model, note, createdAt.
// Envelope: {entries:[...], limit, offset}. Query params: q (email or
// model), operation (exact filter), limit, offset.

type ledgerRow struct {
	ID        string `json:"id"`
	UserID    string `json:"userId"`
	UserEmail string `json:"userEmail"`
	Operation string `json:"operation"`
	Credits   int64  `json:"credits"`
	Model     string `json:"model"`
	Note      string `json:"note"`
	CreatedAt string `json:"createdAt"`
}

func (h *Handler) ListLedger(w http.ResponseWriter, r *http.Request) {
	limit := parseLimit(r, 50, 500)
	offset := parseOffset(r)
	args := []any{limit, offset}
	where := []string{}
	if op := r.URL.Query().Get("operation"); op != "" {
		args = append(args, op)
		where = append(where, "ul.operation = $"+strconv.Itoa(len(args)))
	}
	if q := r.URL.Query().Get("q"); q != "" {
		args = append(args, "%"+q+"%")
		n := strconv.Itoa(len(args))
		where = append(where, "(u.email ILIKE $"+n+" OR ul.model ILIKE $"+n+")")
	}
	whereSQL := ""
	if len(where) > 0 {
		whereSQL = "WHERE " + join(where, " AND ")
	}

	rows, err := h.db.Pool.Query(r.Context(), `
        SELECT ul.id::text, ul.user_id::text, COALESCE(u.email, ''),
               ul.operation, ul.credits,
               COALESCE(ul.model, ''), COALESCE(ul.note, ''),
               ul.created_at::text
        FROM usage_ledger ul LEFT JOIN users u ON u.id = ul.user_id
        `+whereSQL+`
        ORDER BY ul.created_at DESC LIMIT $1 OFFSET $2
    `, args...)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	defer rows.Close()
	out := []ledgerRow{}
	for rows.Next() {
		var l ledgerRow
		if err := rows.Scan(&l.ID, &l.UserID, &l.UserEmail, &l.Operation,
			&l.Credits, &l.Model, &l.Note, &l.CreatedAt); err != nil {
			writeErr(w, 500, err.Error())
			return
		}
		out = append(out, l)
	}
	if err := rows.Err(); err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, map[string]any{"entries": out, "limit": limit, "offset": offset})
}

// ─── GET /api/admin/features ─────────────────────────────────────────────────
//
// Per-user feature customisations — instruction text is deliberately NOT
// returned (it may contain sensitive prompt content). Frontend contract
// (AdminFeatureRow): userId, userEmail, slug, connectors (count), updatedAt.
// Envelope: {features:[...], limit, offset}. Query params: q (email or
// category/slug), limit, offset.

type featureRow struct {
	UserID     string `json:"userId"`
	UserEmail  string `json:"userEmail"`
	Slug       string `json:"slug"`
	Connectors int    `json:"connectors"`
	UpdatedAt  string `json:"updatedAt"`
}

func (h *Handler) ListFeatures(w http.ResponseWriter, r *http.Request) {
	limit := parseLimit(r, 50, 500)
	offset := parseOffset(r)
	args := []any{limit, offset}
	where := []string{}
	if slug := r.URL.Query().Get("slug"); slug != "" {
		args = append(args, slug)
		where = append(where, "f.slug = $"+strconv.Itoa(len(args)))
	}
	if q := r.URL.Query().Get("q"); q != "" {
		args = append(args, "%"+q+"%")
		n := strconv.Itoa(len(args))
		where = append(where, "(u.email ILIKE $"+n+" OR f.slug ILIKE $"+n+")")
	}
	whereSQL := ""
	if len(where) > 0 {
		whereSQL = "WHERE " + join(where, " AND ")
	}

	rows, err := h.db.Pool.Query(r.Context(), `
        SELECT f.user_id::text, COALESCE(u.email, ''), f.slug,
               COALESCE(jsonb_array_length(f.connectors), 0),
               f.updated_at::text
        FROM features f LEFT JOIN users u ON u.id = f.user_id
        `+whereSQL+`
        ORDER BY f.updated_at DESC LIMIT $1 OFFSET $2
    `, args...)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	defer rows.Close()
	out := []featureRow{}
	for rows.Next() {
		var f featureRow
		if err := rows.Scan(&f.UserID, &f.UserEmail, &f.Slug, &f.Connectors, &f.UpdatedAt); err != nil {
			writeErr(w, 500, err.Error())
			return
		}
		out = append(out, f)
	}
	if err := rows.Err(); err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, map[string]any{"features": out, "limit": limit, "offset": offset})
}
