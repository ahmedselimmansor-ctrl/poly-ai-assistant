// Package chats — persistence layer for user chat conversations.
//
// Schema lives in 001_init.up.sql (chats + chat_messages tables already
// created). This package exposes the HTTP CRUD a logged-in user needs:
// list their chats, create new, append messages as they stream in, rename
// the title, delete a chat (which cascades to its messages).
package chats

import (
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
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/features"
)

type Chat struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	Model string `json:"model"`
	Mode  string `json:"mode"`
	// Feature is the slug of the feature page the chat was opened from
	// ("image", "presentation", …) — empty string means a "general" chat
	// started from the dashboard root. The list endpoint partitions on
	// this so the general History sidebar row and each feature page's
	// sub-sidebar see disjoint sets.
	Feature string `json:"feature,omitempty"`
	// ProjectID is the Project this chat belongs to (empty for general/feature
	// chats). Surfaced so the project page can verify a ?c=<id> chat actually
	// belongs to the open project before loading it (cross-project guard).
	ProjectID string `json:"projectId,omitempty"`
	// ActiveLeafID is the id of the chat's current active-branch leaf — the last
	// message on the path the UI renders. Conversation branching: editing or
	// regenerating a turn forks a sibling and re-points this; the frontend walks
	// parent_id up from here to reconstruct the visible linear path and to know
	// which turns have alternate versions (the < N/M > switcher). Empty until the
	// chat has at least one message. Only populated by handleGet + handleSetActiveLeaf
	// (the list/create/update paths leave it blank — those callers don't need it).
	ActiveLeafID string    `json:"activeLeafId,omitempty"`
	CreatedAt    time.Time `json:"createdAt"`
	UpdatedAt    time.Time `json:"updatedAt"`
}

type Message struct {
	ID        string          `json:"id"`
	ChatID    string          `json:"chatId"`
	ParentID  *string         `json:"parentId,omitempty"` // tree parent; nil = root (conversation branching)
	Role      string          `json:"role"`
	Content   string          `json:"content"`
	Citations json.RawMessage `json:"citations,omitempty"`
	Meta      json.RawMessage `json:"meta,omitempty"`
	CreatedAt time.Time       `json:"createdAt"`
}

type Service struct {
	db   *db.DB
	auth *auth.Service
}

func New(d *db.DB, a *auth.Service) *Service {
	return &Service{db: d, auth: a}
}

// ─── HTTP ──────────────────────────────────────────────────────────────────

func (s *Service) Register(r chi.Router, limiter func(http.Handler) http.Handler) {
	r.Route("/api/chats", func(r chi.Router) {
		r.Use(s.auth.Required)
		r.Get("/", s.handleList)
		r.Get("/{id}", s.handleGet)
		r.Get("/{id}/messages", s.handleListMessages)
		// Write endpoints are rate-limited: without this, an authed user could
		// flood unbounded messages (up to maxMessageContent each), bloating the
		// DB + full-text index + disk. Mirrors the peer services (media/agent/…).
		r.Group(func(wr chi.Router) {
			if limiter != nil {
				wr.Use(limiter)
			}
			wr.Post("/", s.handleCreate)
			wr.Patch("/{id}", s.handleUpdate)
			wr.Delete("/{id}", s.handleDelete)
			wr.Post("/{id}/messages", s.handleAppendMessage)
			// Branch switching: re-point the chat's active leaf to the head of
			// another branch (the < N/M > version switcher). Rate-limited like the
			// other writes — a script could otherwise spam active_leaf flips.
			wr.Post("/{id}/active-leaf", s.handleSetActiveLeaf)
		})
	})
}

// ─── List + create ────────────────────────────────────────────────────────

// handleList returns the user's chats. A ?feature=<slug> filter narrows
// to chats started inside that feature page; ?feature=general (or
// the alias "" via ?feature=) returns chats with NULL feature_slug,
// i.e. those started from the dashboard root.
func (s *Service) handleList(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	feature := r.URL.Query().Get("feature")
	project := r.URL.Query().Get("project")

	var (
		rows pgx.Rows
		err  error
	)
	// All list paths filter `deleted_at IS NULL` so soft-deleted chats stay
	// recoverable. A ?project=<uuid> filter returns that project's threads (shown
	// on the project page); feature=general now ALSO excludes project chats so
	// project threads never leak into the general sidebar history.
	switch {
	case project != "":
		if !looksLikeUUID(project) {
			writeJSON(w, []Chat{})
			return
		}
		rows, err = s.db.Pool.Query(r.Context(), `
			SELECT id, COALESCE(title, ''), COALESCE(model, ''), COALESCE(mode, ''),
			       COALESCE(feature_slug, ''), COALESCE(project_id::text, ''), created_at, updated_at
			FROM chats WHERE user_id = $1 AND deleted_at IS NULL AND project_id = $2::uuid
			ORDER BY updated_at DESC LIMIT 200
		`, u.ID, project)
	case feature == "":
		rows, err = s.db.Pool.Query(r.Context(), `
			SELECT id, COALESCE(title, ''), COALESCE(model, ''), COALESCE(mode, ''),
			       COALESCE(feature_slug, ''), COALESCE(project_id::text, ''), created_at, updated_at
			FROM chats WHERE user_id = $1 AND deleted_at IS NULL
			ORDER BY updated_at DESC LIMIT 200
		`, u.ID)
	case feature == "general":
		rows, err = s.db.Pool.Query(r.Context(), `
			SELECT id, COALESCE(title, ''), COALESCE(model, ''), COALESCE(mode, ''),
			       COALESCE(feature_slug, ''), COALESCE(project_id::text, ''), created_at, updated_at
			FROM chats WHERE user_id = $1 AND deleted_at IS NULL AND feature_slug IS NULL AND project_id IS NULL
			ORDER BY updated_at DESC LIMIT 200
		`, u.ID)
	default:
		rows, err = s.db.Pool.Query(r.Context(), `
			SELECT id, COALESCE(title, ''), COALESCE(model, ''), COALESCE(mode, ''),
			       COALESCE(feature_slug, ''), COALESCE(project_id::text, ''), created_at, updated_at
			FROM chats WHERE user_id = $1 AND deleted_at IS NULL AND feature_slug = $2
			ORDER BY updated_at DESC LIMIT 200
		`, u.ID, feature)
	}
	if err != nil {
		internalServerError(w, err)
		return
	}
	defer rows.Close()
	out := []Chat{}
	for rows.Next() {
		var c Chat
		if err := rows.Scan(&c.ID, &c.Title, &c.Model, &c.Mode, &c.Feature, &c.ProjectID, &c.CreatedAt, &c.UpdatedAt); err != nil {
			internalServerError(w, err)
			return
		}
		out = append(out, c)
	}
	if err := rows.Err(); err != nil {
		internalServerError(w, err)
		return
	}
	writeJSON(w, out)
}

func (s *Service) handleCreate(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	var body struct {
		Title, Model, Mode, Feature string
		ProjectID                   string `json:"projectId"`
	}
	if r.ContentLength != 0 {
		if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body); err != nil {
			http.Error(w, "invalid json", http.StatusBadRequest)
			return
		}
	}
	body.Title = trimTitle(body.Title)
	// model / mode are opaque strings forwarded to the provider — there is no
	// exported model registry to whitelist against here, so clamp their length
	// (rune-safe, valid UTF-8) to keep a buggy/abusive client from spilling junk
	// that skews the per-model usage breakdown (auth.UsageByModel groups on model)
	// or wastes storage.
	body.Model = clampMeta(body.Model)
	body.Mode = clampMeta(body.Mode)
	// Feature whitelist mirrors backend/internal/features. Anything else
	// is treated as "no feature" (general chat). We don't 400 because
	// older clients may send empty strings or absent fields.
	if !validFeatureSlug(body.Feature) {
		body.Feature = ""
	}
	// A chat belongs to at most one project. Drop a malformed id rather than
	// 500 on the ::uuid cast; a project + a feature are mutually exclusive
	// in the UI, but storing both is harmless.
	if !looksLikeUUID(body.ProjectID) {
		body.ProjectID = ""
	}

	var c Chat
	err := s.db.Pool.QueryRow(r.Context(), `
		INSERT INTO chats (user_id, title, model, mode, feature_slug, project_id)
		VALUES ($1, NULLIF($2, ''), NULLIF($3, ''), NULLIF($4, ''), NULLIF($5, ''),
		        (SELECT id FROM projects WHERE id = NULLIF($6, '')::uuid AND user_id = $1))
		RETURNING id, COALESCE(title, ''), COALESCE(model, ''), COALESCE(mode, ''),
		          COALESCE(feature_slug, ''), COALESCE(project_id::text, ''), created_at, updated_at
	`, u.ID, body.Title, body.Model, body.Mode, body.Feature, body.ProjectID).
		Scan(&c.ID, &c.Title, &c.Model, &c.Mode, &c.Feature, &c.ProjectID, &c.CreatedAt, &c.UpdatedAt)
	if err != nil {
		internalServerError(w, err)
		return
	}
	writeJSON(w, c)
}

// validFeatureSlug defers to internal/features so the chats package
// and the features package share one source of truth (see
// internal/features/slugs.go).
func validFeatureSlug(s string) bool {
	return features.IsValidSlug(s)
}

// looksLikeUUID is a cheap 8-4-4-4-12 hex shape check so a malformed project
// id is treated as "no project" instead of erroring the Postgres ::uuid cast.
func looksLikeUUID(s string) bool {
	if len(s) != 36 {
		return false
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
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

// ─── Get + update + delete ────────────────────────────────────────────────

func (s *Service) handleGet(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	var c Chat
	err := s.db.Pool.QueryRow(r.Context(), `
		SELECT id, COALESCE(title, ''), COALESCE(model, ''), COALESCE(mode, ''),
		       COALESCE(feature_slug, ''), COALESCE(project_id::text, ''),
		       COALESCE(active_leaf_id::text, ''), created_at, updated_at
		FROM chats WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL
	`, chi.URLParam(r, "id"), u.ID).Scan(&c.ID, &c.Title, &c.Model, &c.Mode, &c.Feature, &c.ProjectID, &c.ActiveLeafID, &c.CreatedAt, &c.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		http.Error(w, "not found", 404)
		return
	}
	if err != nil {
		internalServerError(w, err)
		return
	}
	writeJSON(w, c)
}

func (s *Service) handleUpdate(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	var patch struct{ Title, Model, Mode *string }
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&patch); err != nil {
		http.Error(w, "bad json", 400)
		return
	}
	// Short-circuit a no-op PATCH (`{}` or all-null fields). Without this the
	// UPDATE below still fires the chats_touch BEFORE UPDATE trigger, which
	// re-stamps updated_at and yanks an untouched conversation to the top of
	// the recency-sorted sidebar for zero actual change. Return the current
	// row unchanged instead (404 if it isn't an owned, live chat), preserving
	// the success contract that a PATCH echoes the chat back.
	if patch.Title == nil && patch.Model == nil && patch.Mode == nil {
		var c Chat
		err := s.db.Pool.QueryRow(r.Context(), `
			SELECT id, COALESCE(title, ''), COALESCE(model, ''), COALESCE(mode, ''),
			       COALESCE(feature_slug, ''), COALESCE(project_id::text, ''), created_at, updated_at
			FROM chats WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL
		`, chi.URLParam(r, "id"), u.ID).
			Scan(&c.ID, &c.Title, &c.Model, &c.Mode, &c.Feature, &c.ProjectID, &c.CreatedAt, &c.UpdatedAt)
		if errors.Is(err, pgx.ErrNoRows) {
			http.Error(w, "not found", 404)
			return
		}
		if err != nil {
			internalServerError(w, err)
			return
		}
		writeJSON(w, c)
		return
	}
	if patch.Title != nil {
		t := trimTitle(*patch.Title)
		patch.Title = &t
	}
	// Clamp model / mode length on update too (mirrors handleCreate); no model
	// registry exists to validate against, so length is the minimal guard.
	if patch.Model != nil {
		m := clampMeta(*patch.Model)
		patch.Model = &m
	}
	if patch.Mode != nil {
		m := clampMeta(*patch.Mode)
		patch.Mode = &m
	}
	var c Chat
	err := s.db.Pool.QueryRow(r.Context(), `
		UPDATE chats
		SET title      = COALESCE($3, title),
		    model      = COALESCE($4, model),
		    mode       = COALESCE($5, mode),
		    updated_at = now()
		WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL
		RETURNING id, COALESCE(title, ''), COALESCE(model, ''), COALESCE(mode, ''),
		          COALESCE(feature_slug, ''), COALESCE(project_id::text, ''), created_at, updated_at
	`, chi.URLParam(r, "id"), u.ID, patch.Title, patch.Model, patch.Mode).
		Scan(&c.ID, &c.Title, &c.Model, &c.Mode, &c.Feature, &c.ProjectID, &c.CreatedAt, &c.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		http.Error(w, "not found", 404)
		return
	}
	if err != nil {
		internalServerError(w, err)
		return
	}
	writeJSON(w, c)
}

func (s *Service) handleDelete(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	// Soft-delete by stamping deleted_at — preserves message history for
	// audit / GDPR-export / accidental-undo. The list and messages
	// queries filter on `deleted_at IS NULL` so the user sees the chat
	// disappear immediately. A future admin tool can hard-purge after
	// a retention window.
	tag, err := s.db.Pool.Exec(r.Context(),
		`UPDATE chats SET deleted_at = now() WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
		chi.URLParam(r, "id"), u.ID)
	if err != nil {
		internalServerError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		http.Error(w, "not found", 404)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ─── Messages ─────────────────────────────────────────────────────────────

// Hard cap on /messages payload size (per page). Without it, a chat with
// 50k messages streams every row into RAM and JSON-encodes them — a single
// request can OOM the pod. Raised to 1000 so the common case (a long but
// finite conversation) reloads in one shot and the model keeps full context;
// the ?before=<id> cursor (see handleListMessages) remains the path for
// arbitrarily long chats — the client walks it oldest-ward until a page
// returns < maxMessagesPerList rows, concatenating ASC pages into the full
// transcript. This page cap is the per-request OOM guard, NOT a ceiling on
// total reloadable history.
const maxMessagesPerList = 1000

func (s *Service) handleListMessages(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	// `before` cursor: ?before=<message-uuid> returns the page strictly
	// older than that message. Returns the most recent maxMessages
	// rows ordered ASC so the frontend can append on append.
	beforeID := r.URL.Query().Get("before")
	// A malformed cursor would otherwise blow up on the anchor.id ::uuid
	// comparison and surface a 500; reject it cleanly as a client bug.
	if beforeID != "" && !looksLikeUUID(beforeID) {
		http.Error(w, "invalid cursor", http.StatusBadRequest)
		return
	}
	chatID := chi.URLParam(r, "id")
	// Assert ownership up front so a missing / soft-deleted / cross-user chat
	// returns 404 (matching handleGet/handleUpdate/handleDelete) instead of a
	// misleading 200 [] that the UI can't distinguish from a valid-but-empty
	// chat. The JOINs below would otherwise yield an empty result for all three
	// of those cases.
	var owns bool
	if err := s.db.Pool.QueryRow(r.Context(),
		`SELECT EXISTS(SELECT 1 FROM chats WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL)`,
		chatID, u.ID).Scan(&owns); err != nil {
		internalServerError(w, err)
		return
	}
	if !owns {
		http.Error(w, "not found", 404)
		return
	}
	// Two SQL shapes so the planner uses the right index:
	//   - no cursor → newest N (DESC LIMIT) then we reverse to ASC
	//   - with cursor → newest N strictly older than the cursor
	var rows pgx.Rows
	var err error
	if beforeID == "" {
		rows, err = s.db.Pool.Query(r.Context(), `
			SELECT m.id, m.chat_id, m.parent_id::text, m.role, m.content, m.citations, m.meta, m.created_at
			FROM chat_messages m
			JOIN chats c ON c.id = m.chat_id
			WHERE c.id = $1 AND c.user_id = $2 AND c.deleted_at IS NULL
			ORDER BY m.created_at DESC, m.id DESC
			LIMIT $3
		`, chatID, u.ID, maxMessagesPerList)
	} else {
		// Resolve the cursor anchor explicitly inside this owned chat. If it
		// doesn't resolve (stale id, or a real message id from a different
		// chat), reject as an invalid cursor instead of silently returning []
		// — an empty page would otherwise look like "no older messages" and
		// dead-end pagination mid-thread.
		var aCreated time.Time
		var aID string
		anchorErr := s.db.Pool.QueryRow(r.Context(), `
			SELECT m.created_at, m.id
			FROM chat_messages m
			JOIN chats c ON c.id = m.chat_id
			WHERE m.id = $1 AND m.chat_id = $2
			  AND c.user_id = $3 AND c.deleted_at IS NULL
		`, beforeID, chatID, u.ID).Scan(&aCreated, &aID)
		if errors.Is(anchorErr, pgx.ErrNoRows) {
			http.Error(w, "invalid cursor", http.StatusBadRequest)
			return
		}
		if anchorErr != nil {
			internalServerError(w, anchorErr)
			return
		}
		rows, err = s.db.Pool.Query(r.Context(), `
			SELECT m.id, m.chat_id, m.parent_id::text, m.role, m.content, m.citations, m.meta, m.created_at
			FROM chat_messages m
			JOIN chats c ON c.id = m.chat_id
			WHERE c.id = $1 AND c.user_id = $2 AND c.deleted_at IS NULL
			  AND (m.created_at, m.id) < ($3, $4)
			ORDER BY m.created_at DESC, m.id DESC
			LIMIT $5
		`, chatID, u.ID, aCreated, aID, maxMessagesPerList)
	}
	if err != nil {
		internalServerError(w, err)
		return
	}
	defer rows.Close()
	out := []Message{}
	// Cumulative byte budget. maxMessagesPerList caps ROW count, but each row's
	// content can be up to maxMessageContent (3 MiB) — so 1000 rows is a ~3 GB
	// worst-case response that JSON-encodes fully into RAM and OOMs the pod.
	// Stop accumulating once the assembled page crosses maxPageBytes; because
	// this query is ordered newest-first (DESC), the rows we keep are the most
	// recent ones and the client walks older history via ?before=<oldest id in
	// this page> exactly as it does when the row cap is hit. We break AFTER
	// appending the row that tips the budget so a single oversized message can
	// still make forward progress (a page is never empty of a fetchable row).
	const maxPageBytes = 12 << 20 // ~12 MiB assembled per page
	var pageBytes int
	for rows.Next() {
		var m Message
		if err := rows.Scan(&m.ID, &m.ChatID, &m.ParentID, &m.Role, &m.Content, &m.Citations, &m.Meta, &m.CreatedAt); err != nil {
			internalServerError(w, err)
			return
		}
		pageBytes += len(m.Content) + len(m.Citations) + len(m.Meta)
		out = append(out, m)
		if pageBytes >= maxPageBytes {
			break
		}
	}
	if err := rows.Err(); err != nil {
		internalServerError(w, err)
		return
	}
	// Caller expects ASC order for natural append; reverse the DESC
	// page before sending. In-place reverse is allocation-free.
	for i, j := 0, len(out)-1; i < j; i, j = i+1, j-1 {
		out[i], out[j] = out[j], out[i]
	}
	writeJSON(w, out)
}

func (s *Service) handleAppendMessage(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	chatID := chi.URLParam(r, "id")
	var body struct {
		Role      string          `json:"role"`
		Content   string          `json:"content"`
		Citations json.RawMessage `json:"citations,omitempty"`
		Meta      json.RawMessage `json:"meta,omitempty"`
		// ParentID forks a branch: the new message is inserted as a child of this
		// message (a sibling of whatever child the active path had). Omitted on a
		// normal turn, where parent defaults to the chat's current active leaf.
		ParentID string `json:"parentId,omitempty"`
		// Root forks a NEW root-level sibling — used when editing the conversation's
		// very first message (whose parent is nil). Takes precedence over ParentID;
		// the new message gets a nil parent regardless of the current active leaf.
		Root bool `json:"root,omitempty"`
	}
	// 4 MiB request body cap. A typed message + citations + meta should be
	// well under 1 MB; capping keeps a runaway client from spilling tens
	// of MB into Postgres on every persist.
	if err := json.NewDecoder(io.LimitReader(r.Body, 4<<20)).Decode(&body); err != nil {
		http.Error(w, "bad json", 400)
		return
	}
	if body.Role != "user" && body.Role != "assistant" && body.Role != "system" {
		http.Error(w, "invalid role", 400)
		return
	}
	// content_length cap: anything wildly larger than the request budget
	// indicates a client bug, not a legitimate message.
	const maxMessageContent = 3 * 1024 * 1024
	if len(body.Content) > maxMessageContent {
		http.Error(w, "message too large", http.StatusRequestEntityTooLarge)
		return
	}

	// Three-step write — ownership check, message INSERT, updated_at
	// bump — wrapped in a single transaction. Previously each ran as a
	// separate pool call, so a concurrent DELETE between the ownership
	// SELECT and the INSERT could land an orphaned message attempt (the
	// ON DELETE CASCADE saves it but the trailing UPDATE then targets a
	// vanished row, surfacing 500 errors at the user). Single TX with
	// the SELECT inside removes the race.
	tx, err := s.db.Pool.Begin(r.Context())
	if err != nil {
		internalServerError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(context.Background()) }()

	var owns bool
	if err := tx.QueryRow(r.Context(),
		`SELECT EXISTS(SELECT 1 FROM chats WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL)`,
		chatID, u.ID).Scan(&owns); err != nil {
		internalServerError(w, err)
		return
	}
	if !owns {
		http.Error(w, "not found", 404)
		return
	}

	var m Message
	// created_at uses clock_timestamp() (wall-clock at statement execution),
	// NOT the column DEFAULT now() (which is transaction-start time and is
	// identical for two appends committed in the same DB tick). Each append
	// is its own transaction, so clock_timestamp() gives the user and
	// assistant turns distinct, monotonically-increasing timestamps, keeping
	// the (created_at DESC, id DESC) read order insertion-faithful instead of
	// breaking same-tick ties on the random gen_random_uuid() id.
	// Resolve the tree parent (see Message.ParentID). Precedence:
	//   1. body.Root → an explicit ROOT sibling (editing the conversation's very
	//      first message forks a second root-level turn); parent stays nil.
	//   2. a valid body.ParentID that resolves to a message IN THIS chat → that
	//      message (message editing / regenerate forking a sibling).
	//   3. otherwise (no / blank / unresolvable parent) → the chat's current active
	//      leaf, so a normal turn just extends the active path (byte-identical to
	//      the old linear behaviour). A supplied-but-unresolvable parent falls
	//      through to here too — a safe linear continuation rather than a stray
	//      detached root. nil parent = a root message.
	var parentID *string
	resolved := body.Root // Root=true keeps parentID nil and skips the lookups
	if !resolved {
		if pid := strings.TrimSpace(body.ParentID); pid != "" && looksLikeUUID(pid) {
			var ok bool
			if err := tx.QueryRow(r.Context(),
				`SELECT EXISTS(SELECT 1 FROM chat_messages WHERE id = $1 AND chat_id = $2)`, pid, chatID).Scan(&ok); err != nil {
				internalServerError(w, err)
				return
			}
			if ok {
				parentID = &pid
				resolved = true
			}
		}
	}
	if !resolved {
		// FOR UPDATE row-locks the chat while we read the current active leaf so
		// two concurrent appends to the same chat serialize here instead of both
		// reading the SAME leaf and parenting their new messages at it — which
		// would fork the thread and orphan one turn off the active path. The lock
		// is held until this tx commits (which also bumps active_leaf_id below),
		// so the second append observes the first's new leaf and chains onto it.
		if err := tx.QueryRow(r.Context(),
			`SELECT active_leaf_id::text FROM chats WHERE id = $1 FOR UPDATE`, chatID).Scan(&parentID); err != nil {
			internalServerError(w, err)
			return
		}
	}

	err = tx.QueryRow(r.Context(), `
		INSERT INTO chat_messages (chat_id, parent_id, role, content, citations, meta, created_at)
		VALUES ($1, $2, $3, $4, COALESCE($5, '[]'::jsonb), COALESCE($6, '{}'::jsonb), clock_timestamp())
		RETURNING id, chat_id, parent_id::text, role, content, citations, meta, created_at
	`, chatID, parentID, body.Role, body.Content, body.Citations, body.Meta).
		Scan(&m.ID, &m.ChatID, &m.ParentID, &m.Role, &m.Content, &m.Citations, &m.Meta, &m.CreatedAt)
	if err != nil {
		internalServerError(w, err)
		return
	}
	// Bump the chat's updated_at so it sorts to the top of the sidebar list.
	// The ownership EXISTS check above does NOT row-lock the parent, so a
	// concurrent handleDelete can stamp deleted_at between that check and this
	// INSERT (Read Committed). This `deleted_at IS NULL`-filtered UPDATE then
	// matches 0 rows; treat that as the chat having vanished and roll the whole
	// tx back so we never commit a durable message into a soft-deleted chat
	// (which would be permanently invisible, every read filters deleted_at).
	// Also advance the active leaf to the just-inserted message (so the next
	// append extends THIS branch, and Phase-2 branch switching can re-point it) —
	// in the SAME deleted_at-guarded statement, so a concurrent soft-delete rolls
	// the whole turn back cleanly.
	bump, err := tx.Exec(r.Context(),
		`UPDATE chats SET active_leaf_id = $2, updated_at = now() WHERE id = $1 AND deleted_at IS NULL`, chatID, m.ID)
	if err != nil {
		internalServerError(w, err)
		return
	}
	if bump.RowsAffected() == 0 {
		_ = tx.Rollback(r.Context())
		http.Error(w, "not found", 404)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		internalServerError(w, err)
		return
	}
	writeJSON(w, m)
}

// handleSetActiveLeaf re-points a chat's active leaf to `leafId` — the head of
// the branch the user switched to via the < N/M > version switcher. Persisting
// it means the chosen branch survives a reload (the frontend walks parent_id up
// from active_leaf_id to rebuild the visible path). The single UPDATE both
// asserts ownership + liveness (user_id + deleted_at) AND validates that leafId
// is a real message in THIS chat (the EXISTS subquery), so a client can never
// aim active_leaf at a foreign or bogus id — a mismatch yields 0 rows → 404.
func (s *Service) handleSetActiveLeaf(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	chatID := chi.URLParam(r, "id")
	var body struct {
		LeafID string `json:"leafId"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body); err != nil {
		http.Error(w, "bad json", 400)
		return
	}
	leaf := strings.TrimSpace(body.LeafID)
	if leaf == "" || !looksLikeUUID(leaf) {
		http.Error(w, "invalid leaf", 400)
		return
	}
	var c Chat
	err := s.db.Pool.QueryRow(r.Context(), `
		UPDATE chats SET active_leaf_id = $3
		WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL
		  AND active_leaf_id IS DISTINCT FROM $3
		  AND EXISTS (SELECT 1 FROM chat_messages WHERE id = $3 AND chat_id = $1)
		RETURNING id, COALESCE(title, ''), COALESCE(model, ''), COALESCE(mode, ''),
		          COALESCE(feature_slug, ''), COALESCE(project_id::text, ''),
		          COALESCE(active_leaf_id::text, ''), created_at, updated_at
	`, chatID, u.ID, leaf).
		Scan(&c.ID, &c.Title, &c.Model, &c.Mode, &c.Feature, &c.ProjectID, &c.ActiveLeafID, &c.CreatedAt, &c.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		// The UPDATE matches 0 rows in two very different situations, only one of
		// which is an error:
		//   (a) the leaf is ALREADY the active leaf — the `IS DISTINCT FROM $3`
		//       guard intentionally skips the write so we don't fire the chats
		//       updated_at trigger and yank an untouched chat to the top of the
		//       recency sidebar. This is a legitimate no-op that must return 200
		//       with the current chat state, not a 404.
		//   (b) the chat is missing / not owned / soft-deleted, or the leaf isn't
		//       a real message in this chat — a genuine 404.
		// Re-read the chat (owned + live) to tell them apart; only when it exists
		// AND its active leaf already equals the requested leaf do we treat the
		// no-op as success.
		selErr := s.db.Pool.QueryRow(r.Context(), `
			SELECT id, COALESCE(title, ''), COALESCE(model, ''), COALESCE(mode, ''),
			       COALESCE(feature_slug, ''), COALESCE(project_id::text, ''),
			       COALESCE(active_leaf_id::text, ''), created_at, updated_at
			FROM chats
			WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL
			  AND active_leaf_id = $3
		`, chatID, u.ID, leaf).
			Scan(&c.ID, &c.Title, &c.Model, &c.Mode, &c.Feature, &c.ProjectID, &c.ActiveLeafID, &c.CreatedAt, &c.UpdatedAt)
		if errors.Is(selErr, pgx.ErrNoRows) {
			http.Error(w, "not found", 404)
			return
		}
		if selErr != nil {
			internalServerError(w, selErr)
			return
		}
		writeJSON(w, c)
		return
	}
	if err != nil {
		internalServerError(w, err)
		return
	}
	writeJSON(w, c)
}

// ─── Helpers ──────────────────────────────────────────────────────────────

// trimTitle clamps the title to a sane width — first 80 chars, single line.
// Empty input is allowed (NULL in DB); a fallback "New chat" can be set by
// the frontend on display if it wants one.
func trimTitle(s string) string {
	s = strings.TrimSpace(s)
	s = strings.ReplaceAll(s, "\n", " ")
	// Sanitize to valid UTF-8 and clamp by runes (not bytes) so a non-ASCII
	// (Arabic/CJK/emoji) title longer than 80 bytes is never sliced mid-rune
	// into invalid UTF-8 that 500s on the Postgres write.
	s = strings.ToValidUTF8(s, "")
	if r := []rune(s); len(r) > 80 {
		s = string(r[:80])
	}
	return s
}

// clampMeta bounds an opaque model/mode identifier: trimmed, sanitized to valid
// UTF-8, and capped at 100 runes (not bytes, so a non-ASCII id is never sliced
// mid-rune into invalid UTF-8 that 500s on the Postgres write). Empty stays
// empty (stored as NULL via NULLIF on create).
func clampMeta(s string) string {
	s = strings.TrimSpace(s)
	s = strings.ToValidUTF8(s, "")
	if r := []rune(s); len(r) > 100 {
		s = string(r[:100])
	}
	return s
}

func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(v)
}

var _ = context.Background // ensure import isn't dropped if the helpers shrink

// internalServerError logs the full error server-side and returns an opaque
// "internal error" body — keeps pgx / SQLSTATE / file paths from bleeding
// into client-visible responses (info-disclosure on every 500 site).
func internalServerError(w http.ResponseWriter, err error) {
	log.Printf("chats: 500 %v", err)
	http.Error(w, "internal error", http.StatusInternalServerError)
}
