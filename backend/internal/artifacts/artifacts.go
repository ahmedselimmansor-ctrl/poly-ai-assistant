// Package artifacts — durable storage for Canvas deliverables.
//
// An artifact is a self-contained, model-generated deliverable the EXISTING
// Canvas already renders: "html" / "svg" (live in a sandboxed iframe),
// "document" (Markdown), "code" (read-only highlighted source). Before this
// package a deliverable lived only in the chat turn that produced it; here it
// gets an identity, an append-only revision history, and an optional public
// capability link.
//
// Schema: 059_artifacts.up.sql (artifacts + artifact_versions).
//
// Two shapes of access, deliberately kept apart:
//   - Everything under /api/artifacts is session-authenticated and every
//     statement is scoped `WHERE ... AND user_id = $n`. Ownership is enforced by
//     the SQL predicate, never by an if-statement in Go — a missing row and a
//     row someone else owns are indistinguishable to the caller (both 404).
//   - GET /api/artifacts/shared/{shareId} is PUBLIC (see Register) and returns a
//     deliberately narrower struct (SharedArtifact) that carries no user_id, no
//     chatId and no version list.
package artifacts

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/auth"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/db"
)

const (
	// maxCodeBytes is the server-side ceiling on one version's body. The
	// frontend caps at 50 KB; this is the independent backstop (a client cap is
	// a UX affordance, not a control) and is deliberately roomy enough that a
	// legitimate large document never trips it.
	maxCodeBytes = 200 << 10 // 200 KB

	// maxBodyBytes bounds the whole JSON request. It has to exceed maxCodeBytes
	// with headroom because JSON escaping inflates the body (, \", \\ …)
	// — sized so a genuine 200 KB payload is rejected by the clean 400 below,
	// not by an opaque MaxBytesReader failure mid-decode.
	maxBodyBytes = 1 << 20 // 1 MB

	maxTitleRunes    = 300
	maxPromptRunes   = 4000
	maxLanguageRunes = 40

	// maxListRows bounds the list endpoint. An unbounded SELECT on a table a
	// user can append to is a self-inflicted DoS.
	maxListRows = 500

	// appendAttempts is how many times a version append retries on a unique
	// violation. With the FOR UPDATE lock in appendVersion a collision should be
	// unreachable; this exists so that if it ever IS reachable the caller gets a
	// correct new version instead of a 409.
	appendAttempts = 3
)

// validKinds is the closed set from the Canvas contract. Rejecting anything else
// keeps the renderer's switch total — an unknown kind reaching the frontend is a
// blank pane, not a graceful degrade.
var validKinds = map[string]bool{
	"html":     true,
	"svg":      true,
	"document": true,
	"code":     true,
}

// uuidRe guards {id} / {shareId} path params so a malformed id returns 404
// instead of a Postgres "invalid input syntax for type uuid" surfacing as a 500
// (same guard, same reason, as share.go).
var uuidRe = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

// ─── wire types ────────────────────────────────────────────────────────────
//
// json tags are the TS field names verbatim (camelCase). ShareID / ChatID are
// pointers, not omitempty strings: the contract says the field is present and
// null when unset, and the frontend distinguishes "not shared" from "absent".

type Artifact struct {
	ID          string    `json:"id"`
	Title       string    `json:"title"`
	Kind        string    `json:"kind"`
	Language    string    `json:"language"`
	HeadVersion int       `json:"headVersion"`
	ShareID     *string   `json:"shareId"`
	ChatID      *string   `json:"chatId"`
	CreatedAt   time.Time `json:"createdAt"`
	UpdatedAt   time.Time `json:"updatedAt"`
}

// VersionMeta is one entry on the Canvas revision timeline — metadata only, no
// body, so listing 40 revisions doesn't ship 40 copies of the code.
type VersionMeta struct {
	Version   int       `json:"version"`
	Prompt    string    `json:"prompt"`
	CreatedAt time.Time `json:"createdAt"`
}

// Detail embeds Artifact so its fields marshal inline: {...Artifact, code,
// version, versions}. Version is the version whose Code is carried (the head,
// or the explicitly requested one) — NOT necessarily HeadVersion.
type Detail struct {
	Artifact
	Code     string        `json:"code"`
	Version  int           `json:"version"`
	Versions []VersionMeta `json:"versions"`
}

// SharedArtifact is the PUBLIC projection. It is a separate type on purpose:
// there is no way to accidentally widen the public response by adding a field
// to Artifact, because the public handler never touches Artifact. No user_id,
// no chatId, no updatedAt, no revision history.
type SharedArtifact struct {
	ID        string    `json:"id"`
	Title     string    `json:"title"`
	Kind      string    `json:"kind"`
	Language  string    `json:"language"`
	Code      string    `json:"code"`
	Version   int       `json:"version"`
	CreatedAt time.Time `json:"createdAt"`
}

// artifactCols is the parent-row projection, shared by every endpoint that
// returns an Artifact so the column list and the scan order cannot drift apart.
// The ::text casts let pgx scan the nullable UUIDs straight into *string (the
// same trick chats.go uses for parent_id).
const artifactCols = `id::text, title, kind, language, head_version,
               share_id::text, chat_id::text, created_at, updated_at`

// scanArtifact reads one artifactCols row, normalising "no such row" into the
// 404 sentinel so callers never have to remember to translate pgx.ErrNoRows.
func scanArtifact(row pgx.Row) (*Artifact, error) {
	var a Artifact
	err := row.Scan(&a.ID, &a.Title, &a.Kind, &a.Language, &a.HeadVersion,
		&a.ShareID, &a.ChatID, &a.CreatedAt, &a.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, errNotFound
	}
	if err != nil {
		return nil, err
	}
	return &a, nil
}

// ─── service ───────────────────────────────────────────────────────────────

type Service struct {
	db   *db.DB
	auth *auth.Service
}

func New(d *db.DB, a *auth.Service) *Service { return &Service{db: d, auth: a} }

// Register wires the artifact routes. limiter throttles the write endpoints
// (matching how decks takes toolsLimiter.Middleware).
//
// The PUBLIC route is registered on the bare router, OUTSIDE both auth.Required
// groups — exactly how share.go wires GET /api/share/{id}. There is no global
// "require a session" middleware in this app: main.go installs
// authSvc.Optional, which only populates the context and never rejects, so a
// route is public precisely when it is not wrapped in auth.Required. Register
// itself is still called from inside main.go's `if authSvc != nil` block
// (again like share.go) because that block is the DB gate, not the auth gate.
//
// Route ordering note: "/api/artifacts/shared/{shareId}" and
// "/api/artifacts/{id}" are siblings in chi's trie. chi prefers the STATIC
// segment ("shared") over the param ("{id}"), so the public route wins and the
// authenticated one never sees it. Verified, not assumed.
func (s *Service) Register(r chi.Router, limiter func(http.Handler) http.Handler) {
	if s == nil || s.db == nil || s.auth == nil {
		return
	}

	// PUBLIC — no session required. Capability URL: knowing the share_id IS the
	// authorisation, which is why it is an unguessable server-minted UUID and
	// why revoking it (share_id = NULL) is a real revocation.
	r.Get("/api/artifacts/shared/{shareID}", s.handleGetShared)

	// Authenticated reads.
	r.Group(func(gr chi.Router) {
		gr.Use(s.auth.Required)
		gr.Get("/api/artifacts", s.handleList)
		gr.Get("/api/artifacts/{id}", s.handleGet)
		gr.Get("/api/artifacts/{id}/versions/{n}", s.handleGetVersion)
	})

	// Authenticated writes — same auth, plus the throttle. Without it an authed
	// client can append 200 KB versions in a loop and bloat the table.
	r.Group(func(gr chi.Router) {
		gr.Use(s.auth.Required)
		if limiter != nil {
			gr.Use(limiter)
		}
		gr.Post("/api/artifacts", s.handleCreate)
		gr.Patch("/api/artifacts/{id}", s.handleUpdate)
		gr.Delete("/api/artifacts/{id}", s.handleDelete)
		gr.Post("/api/artifacts/{id}/versions", s.handleAppendVersion)
		gr.Post("/api/artifacts/{id}/share", s.handleShare)
		gr.Delete("/api/artifacts/{id}/share", s.handleUnshare)
	})
}

// ─── create ────────────────────────────────────────────────────────────────

type createReq struct {
	Title    string  `json:"title"`
	Kind     string  `json:"kind"`
	Language string  `json:"language"`
	Code     string  `json:"code"`
	Prompt   string  `json:"prompt"`
	ChatID   *string `json:"chatId"`
}

// Create inserts the artifact and its version 1 in one transaction — an
// artifact whose head_version points at a row that doesn't exist would be
// unreadable by every other endpoint, so the two inserts must not be able to
// half-commit.
func (s *Service) Create(ctx context.Context, userID string, in createReq) (*Artifact, error) {
	title := clampRunes(in.Title, maxTitleRunes)
	if title == "" {
		return nil, badRequest("title required")
	}
	kind := strings.TrimSpace(in.Kind)
	if !validKinds[kind] {
		return nil, badRequest("kind must be one of html, svg, document, code")
	}
	code, err := cleanCode(in.Code)
	if err != nil {
		return nil, err
	}
	language := clampRunes(in.Language, maxLanguageRunes)
	prompt := clampRunes(in.Prompt, maxPromptRunes)
	chatID, err := optionalUUID(in.ChatID)
	if err != nil {
		return nil, err
	}

	tx, err := s.db.Pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer rollback(tx)

	// chat_id is resolved through a subquery scoped to this user, so a client
	// that posts someone else's chatId gets NULL rather than a cross-account
	// backlink. Ownership in the predicate, not in Go. deleted_at IS NULL
	// matches the house predicate for chats (they soft-delete, see 012/041): a
	// backlink to an already-deleted chat points at something the user cannot
	// open, so it is better stored as NULL.
	a, err := scanArtifact(tx.QueryRow(ctx, `
        INSERT INTO artifacts (user_id, chat_id, title, kind, language, head_version)
        VALUES ($1,
                (SELECT c.id FROM chats c
                  WHERE c.id = $2::uuid AND c.user_id = $1 AND c.deleted_at IS NULL),
                $3, $4, $5, 1)
        RETURNING `+artifactCols,
		userID, chatID, title, kind, language))
	if err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, `
        INSERT INTO artifact_versions (artifact_id, version, code, prompt)
        VALUES ($1, 1, $2, $3)
    `, a.ID, code, prompt); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return a, nil
}

func (s *Service) handleCreate(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	in, err := decode[createReq](w, r)
	if err != nil {
		writeJSON(w, nil, err)
		return
	}
	a, err := s.Create(r.Context(), u.ID, in)
	if err != nil {
		writeJSON(w, nil, err)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusCreated)
	_ = json.NewEncoder(w).Encode(a)
}

// ─── list ──────────────────────────────────────────────────────────────────

func (s *Service) List(ctx context.Context, userID string) ([]Artifact, error) {
	rows, err := s.db.Pool.Query(ctx, `
        SELECT `+artifactCols+`
        FROM artifacts
        WHERE user_id = $1
        ORDER BY updated_at DESC, id DESC
        LIMIT $2
    `, userID, maxListRows)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	// Non-nil so an empty result marshals as [] and not null — the frontend
	// maps over this directly.
	out := make([]Artifact, 0, 16)
	for rows.Next() {
		var a Artifact
		if err := rows.Scan(&a.ID, &a.Title, &a.Kind, &a.Language, &a.HeadVersion,
			&a.ShareID, &a.ChatID, &a.CreatedAt, &a.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

func (s *Service) handleList(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	out, err := s.List(r.Context(), u.ID)
	if err != nil {
		writeJSON(w, nil, err)
		return
	}
	writeJSON(w, map[string]any{"artifacts": out}, nil)
}

// ─── read one (head or a pinned version) ───────────────────────────────────

// Detail loads the artifact plus one version's body plus the full timeline.
// version <= 0 means "the head". Every query is user-scoped; a non-owner sees
// exactly what a non-existent id produces.
func (s *Service) Detail(ctx context.Context, userID, id string, version int) (*Detail, error) {
	a, err := scanArtifact(s.db.Pool.QueryRow(ctx, `
        SELECT `+artifactCols+`
        FROM artifacts
        WHERE id = $1 AND user_id = $2
    `, id, userID))
	if err != nil {
		return nil, err
	}
	d := Detail{Artifact: *a}

	want := version
	if want <= 0 {
		want = d.HeadVersion
	}
	err = s.db.Pool.QueryRow(ctx, `
        SELECT version, code FROM artifact_versions
        WHERE artifact_id = $1 AND version = $2
    `, d.ID, want).Scan(&d.Version, &d.Code)
	if errors.Is(err, pgx.ErrNoRows) {
		// A requested version that was never written. (For the head this would
		// mean the invariant "head_version always names a real row" is broken —
		// 404 is still the honest answer to the caller.)
		return nil, errNotFound
	}
	if err != nil {
		return nil, err
	}

	rows, err := s.db.Pool.Query(ctx, `
        SELECT version, prompt, created_at FROM artifact_versions
        WHERE artifact_id = $1
        ORDER BY version DESC
    `, d.ID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	d.Versions = make([]VersionMeta, 0, 8)
	for rows.Next() {
		var v VersionMeta
		if err := rows.Scan(&v.Version, &v.Prompt, &v.CreatedAt); err != nil {
			return nil, err
		}
		d.Versions = append(d.Versions, v)
	}
	return &d, rows.Err()
}

func (s *Service) handleGet(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	id, ok := uuidParam(w, r, "id")
	if !ok {
		return
	}
	d, err := s.Detail(r.Context(), u.ID, id, 0)
	writeJSON(w, d, err)
}

func (s *Service) handleGetVersion(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	id, ok := uuidParam(w, r, "id")
	if !ok {
		return
	}
	// Parse before touching the DB: "abc" must be a 404, not a 500 from an
	// int4 cast failure.
	n, err := strconv.Atoi(chi.URLParam(r, "n"))
	if err != nil || n <= 0 {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	d, derr := s.Detail(r.Context(), u.ID, id, n)
	writeJSON(w, d, derr)
}

// ─── append a version (the race-critical path) ─────────────────────────────

type appendReq struct {
	Code   string `json:"code"`
	Prompt string `json:"prompt"`
}

// AppendVersion adds a revision and moves the head to it, atomically.
//
// Two concurrent POSTs must not both write version N. The number is NEVER read
// into Go and incremented there — it is derived inside a single INSERT ...
// SELECT COALESCE(MAX(version),0)+1 and returned. Three layers, cheapest first:
//
//  1. SELECT ... FOR UPDATE on the parent artifacts row. This both proves
//     ownership (the predicate carries user_id) and serialises concurrent
//     appends for THIS artifact: the second transaction blocks here until the
//     first commits, so its MAX() sees the committed row. Appends to different
//     artifacts never contend.
//  2. The derivation and the head bump happen in the same transaction, so
//     head_version can never name a version that isn't committed.
//  3. UNIQUE (artifact_id, version) is the backstop. If a collision were ever
//     reachable it surfaces as SQLSTATE 23505, and the whole attempt is retried
//     on a fresh transaction (appendAttempts) rather than returned as a
//     spurious conflict.
func (s *Service) AppendVersion(ctx context.Context, userID, id string, in appendReq) (*Detail, error) {
	code, err := cleanCode(in.Code)
	if err != nil {
		return nil, err
	}
	prompt := clampRunes(in.Prompt, maxPromptRunes)

	for attempt := 0; attempt < appendAttempts; attempt++ {
		var next int
		next, err = s.appendOnce(ctx, userID, id, code, prompt)
		if err == nil {
			// Pin the response to the version THIS call inserted, not to
			// whatever the head happens to be now. The transaction has already
			// committed by the time we re-read, so a concurrent append can have
			// moved the head past us — asking for version 0 ("the head") would
			// then hand this caller the other request's code and number, and the
			// drawer would write that back as the version its on-screen code is.
			// Detail still reports the true current HeadVersion alongside it.
			return s.Detail(ctx, userID, id, next)
		}
		if !isUniqueViolation(err) {
			return nil, err
		}
		// Lost a race that layer 1 should have prevented; take a fresh snapshot
		// and re-derive.
	}
	log.Printf("artifacts: append %s exhausted %d attempts: %v", id, appendAttempts, err)
	return nil, &clientError{code: http.StatusConflict, msg: "version conflict, retry"}
}

// appendOnce writes one version and returns the version number it assigned, so
// the caller can report exactly what it inserted rather than re-reading a head
// that another transaction may already have moved.
func (s *Service) appendOnce(ctx context.Context, userID, id, code, prompt string) (int, error) {
	tx, err := s.db.Pool.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer rollback(tx)

	// Lock the parent. Doubles as the ownership + existence check.
	var locked string
	err = tx.QueryRow(ctx, `
        SELECT id::text FROM artifacts WHERE id = $1 AND user_id = $2 FOR UPDATE
    `, id, userID).Scan(&locked)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, errNotFound
	}
	if err != nil {
		return 0, err
	}

	var next int
	// Single statement: the new number is computed by Postgres from the table
	// it is inserting into, under the lock taken above. No read-then-write.
	err = tx.QueryRow(ctx, `
        INSERT INTO artifact_versions (artifact_id, version, code, prompt)
        SELECT $1, COALESCE(MAX(v.version), 0) + 1, $2, $3
        FROM artifact_versions v
        WHERE v.artifact_id = $1
        RETURNING version
    `, locked, code, prompt).Scan(&next)
	if err != nil {
		return 0, err
	}

	// Bump the head in the same transaction. GREATEST is belt-and-braces: the
	// head only ever moves forward.
	if _, err := tx.Exec(ctx, `
        UPDATE artifacts SET head_version = GREATEST(head_version, $2)
        WHERE id = $1 AND user_id = $3
    `, locked, next, userID); err != nil {
		return 0, err
	}
	if err := tx.Commit(ctx); err != nil {
		return 0, err
	}
	return next, nil
}

func (s *Service) handleAppendVersion(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	id, ok := uuidParam(w, r, "id")
	if !ok {
		return
	}
	in, err := decode[appendReq](w, r)
	if err != nil {
		writeJSON(w, nil, err)
		return
	}
	d, err := s.AppendVersion(r.Context(), u.ID, id, in)
	writeJSON(w, d, err)
}

// ─── rename / delete ───────────────────────────────────────────────────────

type updateReq struct {
	Title *string `json:"title"`
}

func (s *Service) handleUpdate(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	id, ok := uuidParam(w, r, "id")
	if !ok {
		return
	}
	in, err := decode[updateReq](w, r)
	if err != nil {
		writeJSON(w, nil, err)
		return
	}
	// PATCH with nothing to change must NOT run an UPDATE: the artifacts_touch
	// trigger would restamp updated_at and jump the artifact to the top of the
	// (updated_at DESC) list for no reason — a visible reordering bug from a
	// no-op request. Read instead.
	if in.Title == nil {
		a, err := scanArtifact(s.db.Pool.QueryRow(r.Context(), `
            SELECT `+artifactCols+` FROM artifacts WHERE id = $1 AND user_id = $2
        `, id, u.ID))
		writeJSON(w, a, err)
		return
	}
	// An explicit empty title is a client bug, not a request to blank the list row.
	t := clampRunes(*in.Title, maxTitleRunes)
	if t == "" {
		writeJSON(w, nil, badRequest("title cannot be empty"))
		return
	}
	// updated_at is left alone deliberately — the artifacts_touch BEFORE UPDATE
	// trigger stamps it.
	a, err := scanArtifact(s.db.Pool.QueryRow(r.Context(), `
        UPDATE artifacts SET title = $3
        WHERE id = $1 AND user_id = $2
        RETURNING `+artifactCols,
		id, u.ID, t))
	writeJSON(w, a, err)
}

func (s *Service) handleDelete(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	id, ok := uuidParam(w, r, "id")
	if !ok {
		return
	}
	// artifact_versions goes with it via ON DELETE CASCADE.
	tag, err := s.db.Pool.Exec(r.Context(), `
        DELETE FROM artifacts WHERE id = $1 AND user_id = $2
    `, id, u.ID)
	if err != nil {
		writeJSON(w, nil, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeJSON(w, nil, errNotFound)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ─── share / revoke ────────────────────────────────────────────────────────

// handleShare mints (or returns) the capability id. Idempotent in ONE
// statement: COALESCE keeps an existing share_id, so calling it twice returns
// the same link and never invalidates a URL already in circulation. The id
// itself comes from Postgres's gen_random_uuid() — the same source as every
// other id in the schema — not from a hand-rolled token in Go.
func (s *Service) handleShare(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	id, ok := uuidParam(w, r, "id")
	if !ok {
		return
	}
	var shareID string
	err := s.db.Pool.QueryRow(r.Context(), `
        UPDATE artifacts SET share_id = COALESCE(share_id, gen_random_uuid())
        WHERE id = $1 AND user_id = $2
        RETURNING share_id::text
    `, id, u.ID).Scan(&shareID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeJSON(w, nil, errNotFound)
		return
	}
	writeJSON(w, map[string]string{"shareId": shareID}, err)
}

// handleUnshare is a real revocation, not a soft flag: share_id goes to NULL, so
// the public lookup (WHERE share_id = $1) matches nothing and the old link 404s.
func (s *Service) handleUnshare(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	id, ok := uuidParam(w, r, "id")
	if !ok {
		return
	}
	tag, err := s.db.Pool.Exec(r.Context(), `
        UPDATE artifacts SET share_id = NULL WHERE id = $1 AND user_id = $2
    `, id, u.ID)
	if err != nil {
		writeJSON(w, nil, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeJSON(w, nil, errNotFound)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// handleGetShared is the PUBLIC read. No session is consulted at all — not even
// optionally — so it behaves identically for a logged-out visitor and for the
// owner. The SELECT list IS the privacy boundary: it names exactly the seven
// contract fields and scans into SharedArtifact, so user_id, chat_id,
// updated_at and the revision history cannot leak even by accident.
func (s *Service) handleGetShared(w http.ResponseWriter, r *http.Request) {
	shareID := chi.URLParam(r, "shareID")
	if !uuidRe.MatchString(shareID) {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	var out SharedArtifact
	err := s.db.Pool.QueryRow(r.Context(), `
        SELECT a.id::text, a.title, a.kind, a.language, v.code, v.version, a.created_at
        FROM artifacts a
        JOIN artifact_versions v ON v.artifact_id = a.id AND v.version = a.head_version
        WHERE a.share_id = $1
    `, shareID).Scan(&out.ID, &out.Title, &out.Kind, &out.Language,
		&out.Code, &out.Version, &out.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	if err != nil {
		log.Printf("artifacts: shared get %v", err)
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	// no-store so revocation is immediate: a cached copy at a CDN or in the
	// browser would otherwise keep serving an artifact after DELETE /share.
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(out)
}

// ─── helpers ───────────────────────────────────────────────────────────────

// clientError is a caller-fixable failure carrying its own status code. Kept
// distinct from DB/transport errors so writeJSON can echo the message safely —
// a 5xx message is never shown to the client (it can carry SQLSTATE / pgx
// internals), a clientError message always is.
type clientError struct {
	code int
	msg  string
}

func (e *clientError) Error() string { return e.msg }

func badRequest(msg string) error { return &clientError{code: http.StatusBadRequest, msg: msg} }

var errNotFound = &clientError{code: http.StatusNotFound, msg: "not found"}

func httpStatusFromErr(err error) int {
	if err == nil {
		return http.StatusOK
	}
	var ce *clientError
	if errors.As(err, &ce) {
		return ce.code
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return http.StatusNotFound
	}
	// A client hanging up mid-request is not a server fault; don't log it as a 500.
	if errors.Is(err, context.Canceled) {
		return 499 // client closed request (nginx convention)
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return http.StatusGatewayTimeout
	}
	if isUniqueViolation(err) {
		return http.StatusConflict
	}
	return http.StatusInternalServerError
}

// writeJSON mirrors the projects package's helper: v on success, and on error a
// status derived from the error's shape with an OPAQUE body for anything 5xx so
// pgx / SQLSTATE detail can't bleed to the client. The full text is logged.
func writeJSON(w http.ResponseWriter, v any, err error) {
	if err != nil {
		code := httpStatusFromErr(err)
		if code >= 500 {
			log.Printf("artifacts: %d %v", code, err)
			http.Error(w, "internal error", code)
			return
		}
		http.Error(w, err.Error(), code)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(v)
}

// decode reads a bounded JSON body. An oversize body becomes a 413 rather than
// a confusing "bad json" 400 — the difference matters when the payload is a
// 200 KB artifact and the caller needs to know WHICH limit it hit.
func decode[T any](w http.ResponseWriter, r *http.Request) (T, error) {
	var in T
	r.Body = http.MaxBytesReader(w, r.Body, maxBodyBytes)
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			return in, &clientError{code: http.StatusRequestEntityTooLarge, msg: "request too large"}
		}
		return in, badRequest("bad json")
	}
	return in, nil
}

// cleanCode validates and sanitises a version body. Invalid UTF-8 and NUL bytes
// are stripped because Postgres TEXT rejects them outright (a 22021 surfacing as
// an opaque 500), and the size is checked AFTER sanitising so the stored length
// is the length that was measured.
func cleanCode(s string) (string, error) {
	s = strings.ToValidUTF8(s, "")
	s = strings.ReplaceAll(s, "\x00", "")
	if strings.TrimSpace(s) == "" {
		return "", badRequest("code required")
	}
	if len(s) > maxCodeBytes {
		return "", badRequest("code too large (max 200 KB)")
	}
	return s, nil
}

// clampRunes trims, drops invalid UTF-8 + NULs, and truncates on a RUNE
// boundary — byte-slicing a multi-byte string produces invalid UTF-8 that
// Postgres then rejects.
func clampRunes(s string, n int) string {
	s = strings.ToValidUTF8(strings.TrimSpace(s), "")
	s = strings.ReplaceAll(s, "\x00", "")
	if r := []rune(s); len(r) > n {
		s = strings.TrimSpace(string(r[:n]))
	}
	return s
}

// optionalUUID validates a nullable client-supplied id. Nil / blank means "no
// chat"; anything present must be UUID-shaped so it never reaches the ::uuid
// cast malformed.
func optionalUUID(v *string) (*string, error) {
	if v == nil {
		return nil, nil
	}
	s := strings.TrimSpace(*v)
	if s == "" {
		return nil, nil
	}
	if !uuidRe.MatchString(s) {
		return nil, badRequest("chatId must be a uuid")
	}
	return &s, nil
}

// uuidParam reads a chi URL param and 404s when it isn't UUID-shaped, so a
// scanner probe never falls through to a 500 from the ::uuid cast.
func uuidParam(w http.ResponseWriter, r *http.Request, key string) (string, bool) {
	v := chi.URLParam(r, key)
	if !uuidRe.MatchString(v) {
		http.Error(w, "not found", http.StatusNotFound)
		return "", false
	}
	return v, true
}

// rollback releases the transaction on every non-commit path. It uses a FRESH
// context: if the request context is already cancelled (client hung up), a
// rollback on it never reaches the server and pgx has to discard the connection
// instead of returning it to the pool.
func rollback(tx pgx.Tx) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = tx.Rollback(ctx)
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}
