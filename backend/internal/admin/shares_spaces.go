package admin

import "net/http"

// GET /api/admin/shares — public answer snapshots (the data-exposure surface).
// Mirrors ListUsers: admin-guarded (registered inside the admin group),
// limit/offset pagination, optional `q` search over title or owner email.
// user_id is nullable (anonymous shares → ON DELETE SET NULL), so the join is a
// LEFT JOIN and user_id / email are COALESCE'd to ” rather than scanned into a
// pointer. Content and citations are deliberately NOT selected — the admin view
// only exposes metadata, never the shared answer body.
type shareRow struct {
	ID        string `json:"id"`
	UserID    string `json:"userId"`
	UserEmail string `json:"userEmail"`
	Title     string `json:"title"`
	CreatedAt string `json:"createdAt"`
}

func (h *Handler) ListShares(w http.ResponseWriter, r *http.Request) {
	limit := parseLimit(r, 50, 500)
	offset := parseOffset(r)
	q := r.URL.Query().Get("q")
	args := []any{limit, offset}
	where := ""
	if q != "" {
		// $3 matches either the share title or the owner's email.
		where = "WHERE s.title ILIKE $3 OR u.email ILIKE $3"
		args = append(args, "%"+q+"%")
	}
	rows, err := h.db.Pool.Query(r.Context(), `
        SELECT s.id::text, COALESCE(s.user_id::text, ''), COALESCE(u.email, ''),
               COALESCE(s.title, ''), s.created_at::text
        FROM shares s LEFT JOIN users u ON u.id = s.user_id
        `+where+` ORDER BY s.created_at DESC LIMIT $1 OFFSET $2
    `, args...)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	defer rows.Close()
	out := []shareRow{}
	for rows.Next() {
		var s shareRow
		if err := rows.Scan(&s.ID, &s.UserID, &s.UserEmail, &s.Title, &s.CreatedAt); err != nil {
			writeErr(w, 500, err.Error())
			return
		}
		out = append(out, s)
	}
	if err := rows.Err(); err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, map[string]any{"shares": out, "limit": limit, "offset": offset})
}

// GET /api/admin/projects — RAG knowledge bases (counts only, never contents).
// Mirrors ListUsers pagination + `q` search (over project name or owner email).
// projects.user_id is NOT NULL (ON DELETE CASCADE) but a LEFT JOIN is used
// defensively so an orphaned row can't drop the project from the list.
// default_model is a nullable column (migration 016) → COALESCE to ”; icon is
// NOT NULL DEFAULT ” (migration 004). files / chunks are correlated COUNT
// subqueries against project_files / project_chunks — never the document text.
type projectRow struct {
	ID           string `json:"id"`
	UserID       string `json:"userId"`
	UserEmail    string `json:"userEmail"`
	Name         string `json:"name"`
	Icon         string `json:"icon"`
	DefaultModel string `json:"defaultModel"`
	Files        int64  `json:"files"`
	Chunks       int64  `json:"chunks"`
	CreatedAt    string `json:"createdAt"`
	UpdatedAt    string `json:"updatedAt"`
}

func (h *Handler) ListProjects(w http.ResponseWriter, r *http.Request) {
	limit := parseLimit(r, 50, 500)
	offset := parseOffset(r)
	q := r.URL.Query().Get("q")
	args := []any{limit, offset}
	where := ""
	if q != "" {
		where = "WHERE s.name ILIKE $3 OR u.email ILIKE $3"
		args = append(args, "%"+q+"%")
	}
	rows, err := h.db.Pool.Query(r.Context(), `
        SELECT s.id::text, s.user_id::text, COALESCE(u.email, ''),
               s.name, COALESCE(s.icon, ''), COALESCE(s.default_model, ''),
               (SELECT COUNT(*) FROM project_files  f WHERE f.project_id = s.id),
               (SELECT COUNT(*) FROM project_chunks c WHERE c.project_id = s.id),
               s.created_at::text, s.updated_at::text
        FROM projects s LEFT JOIN users u ON u.id = s.user_id
        `+where+` ORDER BY s.updated_at DESC LIMIT $1 OFFSET $2
    `, args...)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	defer rows.Close()
	out := []projectRow{}
	for rows.Next() {
		var s projectRow
		if err := rows.Scan(&s.ID, &s.UserID, &s.UserEmail, &s.Name, &s.Icon,
			&s.DefaultModel, &s.Files, &s.Chunks, &s.CreatedAt, &s.UpdatedAt); err != nil {
			writeErr(w, 500, err.Error())
			return
		}
		out = append(out, s)
	}
	if err := rows.Err(); err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, map[string]any{"projects": out, "limit": limit, "offset": offset})
}
