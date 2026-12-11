// Package cinema — persistence for Cinema Studio conversations.
//
// Cinema Studio is a frontend-orchestrated chat (idea -> screenplay -> images ->
// image-to-video film). The whole Turn[] transcript (text turns + movie turns
// with their screenplay + durable /api/media/<id> asset URLs) is saved here as a
// single owner-scoped JSONB blob so a refresh or "open from History" restores the
// conversation and its films. The frontend generates the id (UUID) and upserts
// via PUT.
package cinema

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/auth"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/db"
)

// Cap a saved blob so a buggy/malicious client can't bloat the DB. A chat with a
// handful of films is well under this (URLs, not bytes, are stored).
const maxBlobBytes = 4 << 20 // 4 MiB

type Service struct {
	db   *db.DB
	auth *auth.Service
}

func New(d *db.DB, a *auth.Service) *Service { return &Service{db: d, auth: a} }

func (s *Service) Register(r chi.Router, limiter func(http.Handler) http.Handler) {
	r.Route("/api/cinema/chats", func(r chi.Router) {
		r.Use(s.auth.Required)
		r.Get("/", s.handleList)
		r.Get("/{id}", s.handleGet)
		// Writes are rate-limited (the frontend autosaves on a debounce).
		r.Group(func(wr chi.Router) {
			if limiter != nil {
				wr.Use(limiter)
			}
			wr.Put("/{id}", s.handleSave)
			wr.Delete("/{id}", s.handleDelete)
		})
	})
}

type chatSummary struct {
	ID        string    `json:"id"`
	Title     string    `json:"title"`
	UpdatedAt time.Time `json:"updatedAt"`
}

type chatFull struct {
	ID        string          `json:"id"`
	Title     string          `json:"title"`
	Messages  json.RawMessage `json:"messages"`
	UpdatedAt time.Time       `json:"updatedAt"`
}

func (s *Service) handleList(w http.ResponseWriter, r *http.Request) {
	u := requireUser(w, r)
	if u == nil {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), queryTimeout)
	defer cancel()
	rows, err := s.db.Pool.Query(ctx,
		`SELECT id::text, title, updated_at FROM cinema_chats WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 100`, u.ID)
	if err != nil {
		log.Printf("cinema: list %v", err)
		writeJSON(w, 500, map[string]string{"error": "internal error"})
		return
	}
	defer rows.Close()
	out := []chatSummary{}
	for rows.Next() {
		var c chatSummary
		if err := rows.Scan(&c.ID, &c.Title, &c.UpdatedAt); err != nil {
			log.Printf("cinema: list scan %v", err)
			writeJSON(w, 500, map[string]string{"error": "internal error"})
			return
		}
		out = append(out, c)
	}
	if err := rows.Err(); err != nil {
		log.Printf("cinema: list rows %v", err)
		writeJSON(w, 500, map[string]string{"error": "internal error"})
		return
	}
	writeJSON(w, 200, out)
}

func (s *Service) handleGet(w http.ResponseWriter, r *http.Request) {
	u := requireUser(w, r)
	if u == nil {
		return
	}
	id := chi.URLParam(r, "id")
	if !looksLikeUUID(id) {
		writeJSON(w, 404, map[string]string{"error": "not found"})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), queryTimeout)
	defer cancel()
	var c chatFull
	err := s.db.Pool.QueryRow(ctx,
		`SELECT id::text, title, messages, updated_at FROM cinema_chats WHERE id = $1::uuid AND user_id = $2`,
		id, u.ID).Scan(&c.ID, &c.Title, &c.Messages, &c.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		writeJSON(w, 404, map[string]string{"error": "not found"})
		return
	}
	if err != nil {
		log.Printf("cinema: get %v", err)
		writeJSON(w, 500, map[string]string{"error": "internal error"})
		return
	}
	writeJSON(w, 200, c)
}

func (s *Service) handleSave(w http.ResponseWriter, r *http.Request) {
	u := requireUser(w, r)
	if u == nil {
		return
	}
	id := chi.URLParam(r, "id")
	if !looksLikeUUID(id) {
		writeJSON(w, 404, map[string]string{"error": "not found"})
		return
	}
	// Read the body with a hard ceiling that leaves slack for the title/envelope
	// over the messages cap. Reading one extra byte past the ceiling lets us
	// distinguish "oversized payload" (413) from "malformed json" (400) instead of
	// the LimitReader truncating mid-stream and surfacing a misleading 400.
	const ceil = maxBlobBytes + (1 << 16)
	data, err := io.ReadAll(io.LimitReader(r.Body, ceil+1))
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "internal error"})
		return
	}
	if len(data) > ceil {
		writeJSON(w, 413, map[string]string{"error": "chat too large"})
		return
	}
	var body struct {
		Title    string          `json:"title"`
		Messages json.RawMessage `json:"messages"`
	}
	if err := json.Unmarshal(data, &body); err != nil {
		writeJSON(w, 400, map[string]string{"error": "invalid json"})
		return
	}
	if len(body.Messages) == 0 {
		body.Messages = json.RawMessage("[]")
	}
	if len(body.Messages) > maxBlobBytes {
		writeJSON(w, 413, map[string]string{"error": "chat too large"})
		return
	}
	if !json.Valid(body.Messages) {
		writeJSON(w, 400, map[string]string{"error": "invalid messages"})
		return
	}
	// Require the transcript to be a JSON array of turns. Accepting a scalar/object
	// here would round-trip through the DB and then be silently discarded by the
	// frontend's Array.isArray guard on load — data loss with no error surfaced.
	if trimmed := bytes.TrimSpace(body.Messages); len(trimmed) == 0 || trimmed[0] != '[' {
		writeJSON(w, 400, map[string]string{"error": "messages must be an array"})
		return
	}
	body.Title = strings.ToValidUTF8(body.Title, "")
	if r := []rune(body.Title); len(r) > 300 {
		body.Title = string(r[:300])
	}
	ctx, cancel := context.WithTimeout(r.Context(), queryTimeout)
	defer cancel()
	// Upsert, owner-scoped. The id is a client UUID; the WHERE on the UPDATE keeps
	// one user from overwriting another user's row on a (vanishingly unlikely) id
	// collision. On such a collision the UPDATE matches 0 rows and Postgres still
	// reports success, so we inspect RowsAffected and return 409 rather than a
	// misleading 200 that silently drops the user's save.
	tag, err := s.db.Pool.Exec(ctx, `
		INSERT INTO cinema_chats (id, user_id, title, messages, updated_at)
		VALUES ($1::uuid, $2, $3, $4::jsonb, now())
		ON CONFLICT (id) DO UPDATE
		   SET title = EXCLUDED.title, messages = EXCLUDED.messages, updated_at = now()
		   WHERE cinema_chats.user_id = $2
	`, id, u.ID, body.Title, string(body.Messages))
	if err != nil {
		log.Printf("cinema: save %v", err)
		writeJSON(w, 500, map[string]string{"error": "internal error"})
		return
	}
	if tag.RowsAffected() == 0 {
		writeJSON(w, 409, map[string]string{"error": "id conflict"})
		return
	}
	writeJSON(w, 200, map[string]string{"id": id})
}

func (s *Service) handleDelete(w http.ResponseWriter, r *http.Request) {
	u := requireUser(w, r)
	if u == nil {
		return
	}
	id := chi.URLParam(r, "id")
	if !looksLikeUUID(id) {
		writeJSON(w, 404, map[string]string{"error": "not found"})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), queryTimeout)
	defer cancel()
	if _, err := s.db.Pool.Exec(ctx,
		`DELETE FROM cinema_chats WHERE id = $1::uuid AND user_id = $2`, id, u.ID); err != nil {
		log.Printf("cinema: delete %v", err)
		writeJSON(w, 500, map[string]string{"error": "internal error"})
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// queryTimeout bounds each DB call so a stuck query releases the pool connection
// instead of being tied to the client connection lifetime.
const queryTimeout = 10 * time.Second

// requireUser fails closed: if the owner identity is absent from context (e.g. a
// future middleware-wiring change), return 401 instead of nil-deref panicking on
// u.ID downstream.
func requireUser(w http.ResponseWriter, r *http.Request) *auth.User {
	u := auth.FromContext(r.Context())
	if u == nil {
		http.Error(w, "unauthorised", http.StatusUnauthorized)
		return nil
	}
	return u
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

// looksLikeUUID guards the {id} path param before a $1::uuid cast so a malformed
// id returns 404 instead of a Postgres "invalid input syntax" 500.
func looksLikeUUID(s string) bool {
	if len(s) != 36 {
		return false
	}
	for i, c := range s {
		if i == 8 || i == 13 || i == 18 || i == 23 {
			if c != '-' {
				return false
			}
			continue
		}
		if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')) {
			return false
		}
	}
	return true
}
