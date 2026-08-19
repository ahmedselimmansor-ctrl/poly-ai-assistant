package admin

import (
	"net/http"
	"strconv"
)

// ─── GET /api/admin/media ────────────────────────────────────────────────────
//
// Read-only surface for sections/Media.tsx. Lists every generated media asset
// (metadata only — the BYTEA `bytes` / `gcs_path` blob columns are never
// selected here). Supports a `kind` filter (image|video) and a free-text `q`
// search over owner email, prompt, and model. Mirrors ListPayments: dynamic
// $N placeholders, parameterized SQL, [] (never null) on empty results,
// {media, limit, offset} envelope the frontend's admin.media() expects.

type adminMediaRow struct {
	ID        string `json:"id"`
	UserID    string `json:"userId"`
	UserEmail string `json:"userEmail"`
	Kind      string `json:"kind"`
	Model     string `json:"model"`
	Prompt    string `json:"prompt"`
	Status    string `json:"status"`
	Mime      string `json:"mime"`
	SizeBytes int64  `json:"sizeBytes"`
	CreatedAt string `json:"createdAt"`
}

func (h *Handler) ListMedia(w http.ResponseWriter, r *http.Request) {
	limit := parseLimit(r, 50, 500)
	offset := parseOffset(r)

	args := []any{limit, offset}
	where := []string{}
	if kind := r.URL.Query().Get("kind"); kind != "" {
		args = append(args, kind)
		where = append(where, "m.kind = $"+strconv.Itoa(len(args)))
	}
	if q := r.URL.Query().Get("q"); q != "" {
		args = append(args, "%"+q+"%")
		n := strconv.Itoa(len(args))
		where = append(where, "(u.email ILIKE $"+n+" OR m.prompt ILIKE $"+n+" OR m.model ILIKE $"+n+")")
	}
	whereSQL := ""
	if len(where) > 0 {
		whereSQL = "WHERE " + join(where, " AND ")
	}

	rows, err := h.db.Pool.Query(r.Context(), `
		SELECT m.id::text, m.user_id::text, COALESCE(u.email, ''),
		       m.kind, m.model, m.prompt, m.status, m.mime, m.size_bytes, m.created_at::text
		FROM media_assets m LEFT JOIN users u ON u.id = m.user_id
		`+whereSQL+`
		ORDER BY m.created_at DESC LIMIT $1 OFFSET $2
	`, args...)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	defer rows.Close()
	out := []adminMediaRow{}
	for rows.Next() {
		var m adminMediaRow
		if err := rows.Scan(&m.ID, &m.UserID, &m.UserEmail, &m.Kind, &m.Model,
			&m.Prompt, &m.Status, &m.Mime, &m.SizeBytes, &m.CreatedAt); err != nil {
			writeErr(w, 500, err.Error())
			return
		}
		out = append(out, m)
	}
	if err := rows.Err(); err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, map[string]any{"media": out, "limit": limit, "offset": offset})
}

// ─── GET /api/admin/chats ────────────────────────────────────────────────────
//
// Read-only surface for sections/Chats.tsx. Lists chat sessions (metadata only
// — message bodies are never listed; `messages` is just a per-chat COUNT).
// Supports a `feature` filter (feature_slug), a `deleted` state filter
// ("0" = active / deleted_at IS NULL, "1" = deleted), and a free-text `q`
// search over title and owner email. deletedAt is COALESCE'd to '' so the
// frontend's `c.deletedAt ? Deleted : Active` pill logic reads a plain string.

type adminChatRow struct {
	ID          string `json:"id"`
	UserID      string `json:"userId"`
	UserEmail   string `json:"userEmail"`
	Title       string `json:"title"`
	Model       string `json:"model"`
	FeatureSlug string `json:"featureSlug"`
	ProjectID   string `json:"projectId"`
	Messages    int64  `json:"messages"`
	CreatedAt   string `json:"createdAt"`
	UpdatedAt   string `json:"updatedAt"`
	DeletedAt   string `json:"deletedAt"`
}

func (h *Handler) ListChats(w http.ResponseWriter, r *http.Request) {
	limit := parseLimit(r, 50, 500)
	offset := parseOffset(r)

	args := []any{limit, offset}
	where := []string{}
	if feature := r.URL.Query().Get("feature"); feature != "" {
		args = append(args, feature)
		where = append(where, "c.feature_slug = $"+strconv.Itoa(len(args)))
	}
	// State filter: the frontend sends "0" for active and "1" for deleted.
	// Any other value (incl. "") means "all", so no predicate is added.
	switch r.URL.Query().Get("deleted") {
	case "0":
		where = append(where, "c.deleted_at IS NULL")
	case "1":
		where = append(where, "c.deleted_at IS NOT NULL")
	}
	if q := r.URL.Query().Get("q"); q != "" {
		args = append(args, "%"+q+"%")
		n := strconv.Itoa(len(args))
		where = append(where, "(c.title ILIKE $"+n+" OR u.email ILIKE $"+n+")")
	}
	whereSQL := ""
	if len(where) > 0 {
		whereSQL = "WHERE " + join(where, " AND ")
	}

	rows, err := h.db.Pool.Query(r.Context(), `
		SELECT c.id::text, c.user_id::text, COALESCE(u.email, ''),
		       COALESCE(c.title, ''), COALESCE(c.model, ''),
		       COALESCE(c.feature_slug, ''), COALESCE(c.project_id::text, ''),
		       (SELECT COUNT(*) FROM chat_messages cm WHERE cm.chat_id = c.id),
		       c.created_at::text, c.updated_at::text, COALESCE(c.deleted_at::text, '')
		FROM chats c LEFT JOIN users u ON u.id = c.user_id
		`+whereSQL+`
		ORDER BY c.created_at DESC LIMIT $1 OFFSET $2
	`, args...)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	defer rows.Close()
	out := []adminChatRow{}
	for rows.Next() {
		var c adminChatRow
		if err := rows.Scan(&c.ID, &c.UserID, &c.UserEmail, &c.Title, &c.Model,
			&c.FeatureSlug, &c.ProjectID, &c.Messages, &c.CreatedAt, &c.UpdatedAt, &c.DeletedAt); err != nil {
			writeErr(w, 500, err.Error())
			return
		}
		out = append(out, c)
	}
	if err := rows.Err(); err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, map[string]any{"chats": out, "limit": limit, "offset": offset})
}
