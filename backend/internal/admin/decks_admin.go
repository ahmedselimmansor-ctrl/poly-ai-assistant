package admin

import (
	"net/http"
	"strconv"
)

// deckRow mirrors AdminDeckRow in apps/web/app/lib/api.ts — a finished
// presentation with its metadata and slide count (slides = jsonb array length).
type deckRow struct {
	ID        string `json:"id"`
	UserID    string `json:"userId"`
	UserEmail string `json:"userEmail"`
	Title     string `json:"title"`
	Theme     string `json:"theme"`
	Locale    string `json:"locale"`
	Version   int    `json:"version"`
	Slides    int    `json:"slides"`
	CreatedAt string `json:"createdAt"`
	UpdatedAt string `json:"updatedAt"`
}

// ListPresentations backs GET /api/admin/presentations (sections/Decks.tsx).
// Search matches title OR owner email. Slide count comes from
// jsonb_array_length(slides), COALESCE'd to 0 for empty/invalid decks.
func (h *Handler) ListPresentations(w http.ResponseWriter, r *http.Request) {
	limit := parseLimit(r, 50, 500)
	offset := parseOffset(r)
	q := r.URL.Query().Get("q")
	args := []any{limit, offset}
	where := ""
	if q != "" {
		where = "WHERE p.title ILIKE $3 OR u.email ILIKE $3"
		args = append(args, "%"+q+"%")
	}
	rows, err := h.db.Pool.Query(r.Context(), `
        SELECT p.id::text, p.user_id::text, COALESCE(u.email, ''),
               p.title, p.theme, p.locale, p.version,
               -- Prefer the denormalised count (migration 053): jsonb_array_length
               -- has to detoast and decompress the whole multi-MiB slides value
               -- just to count its elements, and this admin list is unbounded by
               -- user. jsonb_array_length stays as the fallback for rows that
               -- have not been saved since 053 — the fill is lazy, not migrated.
               COALESCE(p.slide_count, jsonb_array_length(p.slides), 0),
               p.created_at::text, p.updated_at::text
        FROM presentations p LEFT JOIN users u ON u.id = p.user_id
        `+where+` ORDER BY p.created_at DESC LIMIT $1 OFFSET $2
    `, args...)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	defer rows.Close()
	out := []deckRow{}
	for rows.Next() {
		var d deckRow
		if err := rows.Scan(&d.ID, &d.UserID, &d.UserEmail, &d.Title, &d.Theme,
			&d.Locale, &d.Version, &d.Slides, &d.CreatedAt, &d.UpdatedAt); err != nil {
			writeErr(w, 500, err.Error())
			return
		}
		out = append(out, d)
	}
	if err := rows.Err(); err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, map[string]any{"presentations": out, "limit": limit, "offset": offset})
}

// deckJobRow mirrors AdminDeckJobRow in apps/web/app/lib/api.ts — one async
// deck-generation job (phase state machine + optional resulting deck id).
type deckJobRow struct {
	ID        string `json:"id"`
	UserID    string `json:"userId"`
	UserEmail string `json:"userEmail"`
	Phase     string `json:"phase"`
	DeckID    string `json:"deckId"`
	Error     string `json:"error"`
	CreatedAt string `json:"createdAt"`
	UpdatedAt string `json:"updatedAt"`
}

// ListDeckJobs backs GET /api/admin/deck-jobs (sections/Jobs.tsx). Search
// matches owner email; the optional `phase` filter narrows to one phase
// (structure|images|saving|done|failed). deck_id is a nullable UUID, so it's
// COALESCE'd to an empty string.
func (h *Handler) ListDeckJobs(w http.ResponseWriter, r *http.Request) {
	limit := parseLimit(r, 50, 500)
	offset := parseOffset(r)
	q := r.URL.Query().Get("q")
	phase := r.URL.Query().Get("phase")
	args := []any{limit, offset}
	conds := []string{}
	if q != "" {
		args = append(args, "%"+q+"%")
		conds = append(conds, "u.email ILIKE $"+strconv.Itoa(len(args)))
	}
	if phase != "" {
		args = append(args, phase)
		conds = append(conds, "j.phase = $"+strconv.Itoa(len(args)))
	}
	where := ""
	if len(conds) > 0 {
		where = "WHERE " + join(conds, " AND ")
	}
	rows, err := h.db.Pool.Query(r.Context(), `
        SELECT j.id::text, j.user_id::text, COALESCE(u.email, ''),
               j.phase, COALESCE(j.deck_id::text, ''), j.error,
               j.created_at::text, j.updated_at::text
        FROM deck_jobs j LEFT JOIN users u ON u.id = j.user_id
        `+where+` ORDER BY j.created_at DESC LIMIT $1 OFFSET $2
    `, args...)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	defer rows.Close()
	out := []deckJobRow{}
	for rows.Next() {
		var j deckJobRow
		if err := rows.Scan(&j.ID, &j.UserID, &j.UserEmail, &j.Phase,
			&j.DeckID, &j.Error, &j.CreatedAt, &j.UpdatedAt); err != nil {
			writeErr(w, 500, err.Error())
			return
		}
		out = append(out, j)
	}
	if err := rows.Err(); err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, map[string]any{"jobs": out, "limit": limit, "offset": offset})
}
