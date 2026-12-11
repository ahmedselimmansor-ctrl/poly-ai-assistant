// Package projects — user-scoped collections of uploaded files (Claude Projects /
// Perplexity Projects analogue). Each project contains files; text-bearing files
// are chunked at upload time and indexed via PostgreSQL full-text search.
//
// The /api/projects/:id/context endpoint takes a free-text query and returns the
// most relevant chunks; the chat layer concatenates those into the prompt so
// model output stays grounded in the user's uploads.
package projects

import (
	"context"
	"crypto/md5"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/auth"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/db"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/llm"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/ratelimit"
)

const (
	maxUploadBytes     = 100 * 1024 * 1024 // 100 MB per file (104857600 bytes)
	chunkChars         = 500               // soft chunk size (legacy FTS chunk())
	chunkOverlap       = 60                // characters of overlap between adjacent chunks (legacy)
	maxContextHits     = 14                // chunks returned per /context call on the pure-FTS (semantic-disabled) path
	maxMemoryItems     = 200               // per-project cap on saved memory entries
	maxMemoryChars     = 2000              // per-entry content cap
	maxFilesPerProject = 50                // per-project cap on uploaded files
	maxContextQuery    = 4000              // rune cap on a /context query (rune-safe)
)

// Hybrid-retrieval tuning. These govern the lexical+semantic (RRF) path; when
// embeddings are disabled the legacy maxContextHits FTS path is used instead.
const (
	// recallCandidates is how many top-lexical chunks we pull as the candidate
	// pool before re-ranking with cosine + RRF. Broad recall so the semantic
	// signal can promote chunks that lexical rank buried.
	recallCandidates = 160
	// finalContextHits is the number of fused top chunks returned to the chat
	// layer on the hybrid path (vs. maxContextHits on the pure-FTS path).
	finalContextHits = 24
	// rrfK is the Reciprocal Rank Fusion damping constant (standard ~60): a
	// larger k flattens the contribution of top ranks, blending the two signals.
	rrfK = 60
	// embedBatch is how many chunk strings we hand to one llm.Embed call. Embed
	// itself re-chunks at its own 10-input cap, but batching here bounds the
	// number of goroutines and aligns work units to the worker pool.
	embedBatch = 10
	// embedConcurrency bounds the parallel in-flight embed requests at upload so
	// a large file's many batches don't fan out unboundedly against DashScope.
	embedConcurrency = 6
	// queryEmbedTimeout caps the single query-embedding call on the latency-
	// critical retrieval path; on timeout we fail open to pure FTS.
	queryEmbedTimeout = 3 * time.Second
	// semanticScanCap bounds how many embedded chunks one semantic-recall pass
	// pulls from a project. There is no pgvector/ANN index, so semantic recall is an
	// exact brute-force cosine scan in Go; this caps the per-query DB transfer +
	// scan. Projects are limited to maxFilesPerProject files, so real corpora stay
	// well under this. If a corpus ever exceeds it, the excess rows simply aren't
	// considered for PURE-semantic recall (lexical recall still covers them);
	// pgvector ANN is the future upgrade for very large corpora.
	semanticScanCap = 6000
)

// queryTimeout bounds a single retrieval DB call on the latency-critical RAG
// path so a stuck FTS scan releases its pooled connection instead of blocking
// time-to-first-token indefinitely.
const queryTimeout = 10 * time.Second

// allowedUploadExts is the document-only allowlist for uploads. Anything
// outside this set is rejected with 415 — the chunker / extractors only
// understand documents, and accepting arbitrary binaries widens the
// attack surface (stored XSS via filename, zip-bombs, etc.).
var allowedUploadExts = map[string]bool{
	".pdf":      true,
	".docx":     true,
	".txt":      true,
	".md":       true,
	".markdown": true,
	".csv":      true,
	".tsv":      true,
	".json":     true,
	".xml":      true,
	".yaml":     true,
	".yml":      true,
	".log":      true,
	".html":     true,
	".htm":      true,
	".rtf":      true,
	".ini":      true,
}

// allowedUploadMimes is the MIME-side allowlist. A file passes the gate if
// EITHER its extension is in allowedUploadExts OR its (sanitised) MIME is
// here — browsers are inconsistent about which they send, and we already
// magic-sniff text in extractText, so accepting either avoids false 415s
// on legitimate documents that arrive as application/octet-stream.
var allowedUploadMimes = map[string]bool{
	"application/pdf": true,
	"application/vnd.openxmlformats-officedocument.wordprocessingml.document": true,
	"application/msword":       true,
	"application/json":         true,
	"application/xml":          true,
	"application/csv":          true,
	"application/yaml":         true,
	"application/x-yaml":       true,
	"application/rtf":          true,
	"application/octet-stream": true, // sniffed downstream by looksLikeText
}

type Project struct {
	ID           string    `json:"id"`
	Name         string    `json:"name"`
	Description  string    `json:"description"`
	Icon         string    `json:"icon"`         // emoji glyph picked at create time
	Instructions string    `json:"instructions"` // custom system prompt prefix
	DefaultModel string    `json:"defaultModel"` // pinned model id for this project (Projects-style)
	CreatedAt    time.Time `json:"createdAt"`
	UpdatedAt    time.Time `json:"updatedAt"`
	FileCount    int       `json:"fileCount"`
}

type File struct {
	ID         string    `json:"id"`
	ProjectID  string    `json:"projectId"`
	Name       string    `json:"name"`
	Mime       string    `json:"mime"`
	SizeBytes  int64     `json:"sizeBytes"`
	MD5        string    `json:"md5"`
	HasText    bool      `json:"hasText"`
	ChunkCount int       `json:"chunkCount"`
	CreatedAt  time.Time `json:"createdAt"`
	// Warning is a short, user-facing note when a file was stored but its text
	// could not be used for grounding — e.g. an encrypted / scanned / corrupt
	// PDF. Empty for normal files. The extractor computes a rich per-file status
	// (see pdf.go pdfStatusWarning); surfacing it here lets the projects UI show the
	// SPECIFIC reason ("password-protected", "scanned image", "corrupt") instead
	// of one generic "no text" message. omitempty so normal files stay unchanged.
	Warning string `json:"warning,omitempty"`
}

type Chunk struct {
	ID       string  `json:"id"`
	FileID   string  `json:"fileId"`
	FileName string  `json:"fileName"`
	Idx      int     `json:"idx"`
	Content  string  `json:"content"`
	Score    float64 `json:"score"`
	// embedding is the per-chunk dense vector, hydrated only on the hybrid
	// retrieval path (lexicalChunks withEmbedding=true). Unexported so it never
	// serializes into the /context JSON response (the chat layer only needs
	// Content + Score). nil/short => treated as cosine 0 (lexical-only).
	embedding []float32
}

// MemoryItem is one durable per-project fact/preference injected into the system
// prompt on every chat turn in the project (ChatGPT-memory parity).
type MemoryItem struct {
	ID        string    `json:"id"`
	Kind      string    `json:"kind"` // 'fact' | 'preference' | 'connector_state'
	Content   string    `json:"content"`
	Source    string    `json:"source"` // 'user' | 'inferred' | 'connector:<id>'
	CreatedAt time.Time `json:"createdAt"`
}

type Service struct {
	db   *db.DB
	auth *auth.Service
	// llm is the embeddings client (nil-safe: a nil client means the semantic
	// path is skipped entirely and retrieval degrades to pure FTS).
	llm *llm.Client
	// rag delegates retrieval to the Python RAG service when RAG_SERVICE_URL is
	// set. Nil means the service is not configured and everything below runs as
	// it always has. See ragclient.go for why the local path survives as a
	// fallback rather than being deleted.
	rag *ragClient
	// embeddingsOn gates the semantic path. Set once in New from the
	// PROJECTS_EMBEDDINGS_ENABLED env (default ON; "0"/"false"/"off"/"no" => OFF)
	// AND requires a non-nil llm client. When false, UploadFile writes NULL
	// embeddings and Context runs exactly today's FTS query.
	embeddingsOn bool
}

func New(d *db.DB, a *auth.Service, l *llm.Client) *Service {
	return &Service{
		db:           d,
		auth:         a,
		llm:          l,
		rag:          newRAGClient(os.Getenv("RAG_SERVICE_URL"), os.Getenv("RAG_SERVICE_TOKEN")),
		embeddingsOn: l != nil && embeddingsEnabledEnv(),
	}
}

// embeddingsEnabledEnv reads PROJECTS_EMBEDDINGS_ENABLED once. Empty/unset => ON
// (semantic retrieval is the default); explicit "0"/"false"/"off"/"no" => OFF.
func embeddingsEnabledEnv() bool {
	switch strings.ToLower(strings.TrimSpace(os.Getenv("PROJECTS_EMBEDDINGS_ENABLED"))) {
	case "0", "false", "off", "no":
		return false
	default:
		return true
	}
}

// semanticEnabled reports whether the semantic/hybrid path is active. Single
// chokepoint so every site (upload + retrieval) makes the same fail-open
// decision.
func (s *Service) semanticEnabled() bool {
	return s != nil && s.embeddingsOn && s.llm != nil
}

// Owns reports whether userID owns projectID. Used by the chat handler for
// server-side re-validation before it injects a request's project corpus
// (projectContext/projectMemory) into the prompt — those fields are
// attacker-supplied, so the claimed projectId must be proven to belong to the
// caller. Same authority as Get's WHERE id=? AND user_id=? but without
// hydrating the row. Fails closed: any DB/scan error returns false.
func (s *Service) Owns(ctx context.Context, userID, projectID string) bool {
	if s == nil || s.db == nil || userID == "" || projectID == "" {
		return false
	}
	var ok bool
	err := s.db.Pool.QueryRow(ctx,
		`SELECT EXISTS(SELECT 1 FROM projects WHERE id = $1 AND user_id = $2)`,
		projectID, userID,
	).Scan(&ok)
	return err == nil && ok
}

// ownershipGate is the lightweight authz probe used by mutation / retrieval
// paths that only need to prove the caller owns the project — it does NOT compute
// the file-count that Get() carries, so it skips a wasted project_files aggregate
// on every UploadFile / AddMemory / Context call. Returns pgx.ErrNoRows when the
// project doesn't exist or isn't owned by userID, so callers keep the SAME 404
// mapping (via writeJSON / httpStatusFromErr) they had with Get's ErrNoRows.
func (s *Service) ownershipGate(ctx context.Context, userID, projectID string) error {
	var ok bool
	err := s.db.Pool.QueryRow(ctx,
		`SELECT EXISTS(SELECT 1 FROM projects WHERE id = $1 AND user_id = $2)`,
		projectID, userID,
	).Scan(&ok)
	if err != nil {
		return err
	}
	if !ok {
		return pgx.ErrNoRows
	}
	return nil
}

// ─── Persistence ───────────────────────────────────────────────────────────

// CreateInput is what the HTTP handler decodes from the POST body. icon /
// instructions are optional (empty string = "default").
type CreateInput struct {
	Name         string `json:"name"`
	Description  string `json:"description"`
	Icon         string `json:"icon"`
	Instructions string `json:"instructions"`
}

func (s *Service) Create(ctx context.Context, userID string, in CreateInput) (*Project, error) {
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return nil, errors.New("name required")
	}
	if len(name) > 200 {
		return nil, errors.New("name too long")
	}
	// Clamp instructions/icon defensively; the chat layer concatenates these
	// into the system prompt, so we don't want a 1 MB blob sneaking in.
	icon := truncateRunes(strings.TrimSpace(in.Icon), 16)
	instr := truncateRunes(strings.TrimSpace(in.Instructions), 8000)
	var sp Project
	err := s.db.Pool.QueryRow(ctx, `
        INSERT INTO projects (user_id, name, description, icon, instructions)
        VALUES ($1, $2, NULLIF($3, ''), $4, $5)
        RETURNING id, name, COALESCE(description, ''), icon, instructions, created_at, updated_at, COALESCE(default_model, '')
    `, userID, name, in.Description, icon, instr).Scan(
		&sp.ID, &sp.Name, &sp.Description, &sp.Icon, &sp.Instructions, &sp.CreatedAt, &sp.UpdatedAt, &sp.DefaultModel,
	)
	if err != nil {
		return nil, err
	}
	return &sp, nil
}

func (s *Service) List(ctx context.Context, userID string) ([]Project, error) {
	// File counts come from a single grouped aggregate (LEFT JOIN) instead of a
	// per-row correlated subquery, so N projects cost one aggregate scan over the
	// project_files index rather than N separate count probes. COALESCE(fc.cnt,0)
	// preserves the count=0 case for projects with no files (identical to count(*)).
	rows, err := s.db.Pool.Query(ctx, `
        SELECT s.id, s.name, COALESCE(s.description, ''), s.icon, s.instructions,
               s.created_at, s.updated_at,
               COALESCE(s.default_model, ''),
               COALESCE(fc.cnt, 0)
        FROM projects s
        LEFT JOIN (
            SELECT project_id, count(*) AS cnt FROM project_files GROUP BY project_id
        ) fc ON fc.project_id = s.id
        WHERE s.user_id = $1
        ORDER BY s.updated_at DESC
    `, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Project{}
	for rows.Next() {
		var sp Project
		if err := rows.Scan(
			&sp.ID, &sp.Name, &sp.Description, &sp.Icon, &sp.Instructions,
			&sp.CreatedAt, &sp.UpdatedAt, &sp.DefaultModel, &sp.FileCount,
		); err != nil {
			return nil, err
		}
		out = append(out, sp)
	}
	return out, rows.Err()
}

// Get returns the project row owned by `userID`. Returns pgx.ErrNoRows
// when no row matches — callers can `errors.Is(err, pgx.ErrNoRows)` to
// distinguish "not found / not yours" from a real DB error.
//
// Previously this returned (nil, nil) for the missing-row case, which
// forced every caller into a nil-check pattern that's easy to forget
// in a refactor; the writeJSON helper also maps ErrNoRows to 404, so
// surfacing it is strictly better.
func (s *Service) Get(ctx context.Context, userID, projectID string) (*Project, error) {
	var sp Project
	err := s.db.Pool.QueryRow(ctx, `
        SELECT id, name, COALESCE(description, ''), icon, instructions,
               created_at, updated_at,
               COALESCE(default_model, ''),
               (SELECT count(*) FROM project_files f WHERE f.project_id = $1)
        FROM projects WHERE id = $1 AND user_id = $2
    `, projectID, userID).Scan(
		&sp.ID, &sp.Name, &sp.Description, &sp.Icon, &sp.Instructions,
		&sp.CreatedAt, &sp.UpdatedAt, &sp.DefaultModel, &sp.FileCount,
	)
	if err != nil {
		return nil, err
	}
	return &sp, nil
}

// UpdateInput is the PATCH body — every field optional so callers send only
// what changed. Empty (zero-length) strings are stored as such; pass nil to
// leave a column untouched.
type UpdateInput struct {
	Name         *string `json:"name,omitempty"`
	Description  *string `json:"description,omitempty"`
	Icon         *string `json:"icon,omitempty"`
	Instructions *string `json:"instructions,omitempty"`
	DefaultModel *string `json:"defaultModel,omitempty"` // pinned model id; nil = leave untouched
}

func (s *Service) Update(ctx context.Context, userID, projectID string, in UpdateInput) (*Project, error) {
	// COALESCE pattern: $N is nil => keep current value; non-nil => overwrite.
	// Apply defensive length clamps (same as Create) so a misbehaving client
	// can't blow up the system prompt.
	if in.Name != nil {
		n := strings.TrimSpace(*in.Name)
		if n == "" {
			return nil, errors.New("name cannot be empty")
		}
		n = truncateRunes(n, 200)
		in.Name = &n
	}
	if in.Icon != nil {
		v := truncateRunes(strings.TrimSpace(*in.Icon), 16)
		in.Icon = &v
	}
	if in.Instructions != nil {
		v := truncateRunes(strings.TrimSpace(*in.Instructions), 8000)
		in.Instructions = &v
	}
	if in.DefaultModel != nil {
		v := truncateRunes(strings.TrimSpace(*in.DefaultModel), 64)
		in.DefaultModel = &v
	}
	var sp Project
	// NB: do NOT set updated_at here. The spaces_touch BEFORE-UPDATE trigger
	// (migration 057 renamed tables/columns/indexes/the normalize function but
	// NOT this trigger, so the DB-side name is still literally "spaces_touch")
	// already stamps updated_at = now() on every row update; setting it
	// again is redundant and (once the trigger is taught to skip no-op
	// touches) would needlessly re-sort the project to the top of the list
	// on a silent save (e.g. defaultModel autosave).
	err := s.db.Pool.QueryRow(ctx, `
        UPDATE projects
        SET name          = COALESCE($3, name),
            description   = COALESCE($4, description),
            icon          = COALESCE($5, icon),
            instructions  = COALESCE($6, instructions),
            default_model = COALESCE($7, default_model)
        WHERE id = $1 AND user_id = $2
        RETURNING id, name, COALESCE(description, ''), icon, instructions, created_at, updated_at,
                  (SELECT count(*) FROM project_files f WHERE f.project_id = id),
                  COALESCE(default_model, '')
    `, projectID, userID, in.Name, in.Description, in.Icon, in.Instructions, in.DefaultModel).Scan(
		&sp.ID, &sp.Name, &sp.Description, &sp.Icon, &sp.Instructions,
		&sp.CreatedAt, &sp.UpdatedAt, &sp.FileCount, &sp.DefaultModel,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, errors.New("not found")
	}
	if err != nil {
		return nil, err
	}
	return &sp, nil
}

func (s *Service) Delete(ctx context.Context, userID, projectID string) error {
	tag, err := s.db.Pool.Exec(ctx, `DELETE FROM projects WHERE id = $1 AND user_id = $2`, projectID, userID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return errors.New("not found")
	}
	return nil
}

func (s *Service) ListFiles(ctx context.Context, userID, projectID string) ([]File, error) {
	// Per-file chunk counts come from one grouped aggregate scoped to this project
	// (project_id = $1) instead of a per-row correlated subquery, collapsing N
	// chunk-count probes into one index-driven aggregate. COALESCE(cc.cnt,0)
	// preserves the 0-chunk case (filename-only files) identically.
	rows, err := s.db.Pool.Query(ctx, `
        SELECT f.id, f.project_id, f.name, f.mime, f.size_bytes, COALESCE(f.md5, ''),
               (f.raw_text IS NOT NULL) AS has_text,
               COALESCE(cc.cnt, 0),
               f.created_at
        FROM project_files f
        JOIN projects s ON s.id = f.project_id
        LEFT JOIN (
            SELECT file_id, count(*) AS cnt FROM project_chunks WHERE project_id = $1 GROUP BY file_id
        ) cc ON cc.file_id = f.id
        WHERE f.project_id = $1 AND s.user_id = $2
        ORDER BY f.created_at DESC
    `, projectID, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []File{}
	for rows.Next() {
		var f File
		if err := rows.Scan(&f.ID, &f.ProjectID, &f.Name, &f.Mime, &f.SizeBytes, &f.MD5, &f.HasText, &f.ChunkCount, &f.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, f)
	}
	return out, rows.Err()
}

func (s *Service) UploadFile(ctx context.Context, userID, projectID, name, mime string, body []byte) (*File, error) {
	// Confirm the project belongs to this user before storing anything.
	// Ownership gate: ownershipGate returns pgx.ErrNoRows when the project doesn't
	// exist OR isn't owned by this user; the writeJSON helper maps that to 404 so
	// the caller never sees an IDOR fingerprint. Uses the count-free EXISTS probe
	// (not Get) since the discarded file-count is pure waste on this path.
	if err := s.ownershipGate(ctx, userID, projectID); err != nil {
		return nil, err
	}
	if len(body) == 0 {
		return nil, errors.New("empty file")
	}
	if len(body) > maxUploadBytes {
		return nil, fmt.Errorf("file too large (max %d bytes)", maxUploadBytes)
	}
	// Strip any path components from the supplied filename so a user
	// can't store "../../etc/passwd" — even though we never write to
	// disk, the name surfaces in UI / future download endpoints and
	// would let a malicious filename hijack a download dialog.
	name = sanitiseFilename(name)
	if name == "" {
		return nil, errors.New("invalid filename")
	}
	mime = sanitiseMime(mime)

	// Document-only allowlist: accept the file if EITHER its extension OR its
	// MIME is permitted (browsers send one or the other inconsistently). The
	// "unsupported file type" wording maps to 415 in httpStatusFromErr.
	ext := strings.ToLower(filepath.Ext(name))
	extAllowed := allowedUploadExts[ext]
	if !extAllowed && !allowedUploadMimes[mime] {
		return nil, errUnsupportedType
	}

	// octet-stream is a wildcard the MIME allowlist only tolerates because
	// browsers mislabel legitimate documents with it. When the EXTENSION is ALSO
	// not on the document allowlist, that tolerance would let an arbitrary binary
	// (disallowed extension + application/octet-stream) ride the wildcard straight
	// into authenticated storage. Require a POSITIVE content sniff — recognisable
	// PDF magic or decodable text — before persisting such a file; otherwise 415.
	if !extAllowed && mime == "application/octet-stream" && !sniffAllowedDocument(body) {
		return nil, errUnsupportedType
	}

	sum := md5.Sum(body)
	digest := hex.EncodeToString(sum[:])

	rawText, textWarning := extractTextStatus(mime, name, body)

	// Give the ingest (dedup SELECT + N chunk INSERTs + commit) its own bounded
	// deadline, detached from the request context's cancellation. A large doc
	// can produce thousands of chunk inserts; if the client disconnects or the
	// HTTP write-timeout fires mid-loop, an otherwise-valid upload would abort
	// with context.Canceled (a spurious 500). The ownership Get() above already
	// ran on the request ctx, so the caller is still proven.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 60*time.Second)
	defer cancel()

	tx, err := s.db.Pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	// Use a fresh context for rollback so a cancelled request ctx (client
	// disconnected mid-upload) doesn't leave the connection in a half-
	// broken state. pgx returns the connection to the pool only if the
	// rollback message actually goes through.
	defer func() {
		rbCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = tx.Rollback(rbCtx)
	}()

	// md5 dedup: if a byte-identical file already exists in this project, return
	// the existing row instead of inserting a duplicate (which would also
	// duplicate every chunk and double-weight its excerpts in retrieval).
	// Done inside the tx so the count cap below sees a consistent snapshot.
	var existing File
	err = tx.QueryRow(ctx, `
        SELECT f.id, f.project_id, f.name, f.mime, f.size_bytes, COALESCE(f.md5, ''),
               (f.raw_text IS NOT NULL),
               (SELECT count(*) FROM project_chunks c WHERE c.file_id = f.id),
               f.created_at
        FROM project_files f
        WHERE f.project_id = $1 AND f.md5 = $2
        ORDER BY f.created_at
        LIMIT 1
    `, projectID, digest).Scan(
		&existing.ID, &existing.ProjectID, &existing.Name, &existing.Mime, &existing.SizeBytes,
		&existing.MD5, &existing.HasText, &existing.ChunkCount, &existing.CreatedAt,
	)
	if err == nil {
		// Found a duplicate — commit the (empty) tx and return it. No bump
		// of updated_at: nothing actually changed.
		return &existing, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}

	// Re-upload / edit semantics: if a file with the same (sanitised) name but
	// DIFFERENT bytes already exists in this project, treat this upload as a
	// replacement. We reached here only on an md5 miss, so an existing same-name
	// row is necessarily an edited version. DELETE it first (the ON DELETE
	// CASCADE on project_chunks.file_id drops its stale chunks) so retrieval can't
	// keep injecting the old version's passages and ListFiles never shows two
	// entries with the same name. Done inside the tx so the swap is atomic and
	// also frees the file-count slot before the cap check below.
	if _, err := tx.Exec(ctx, `DELETE FROM project_files WHERE project_id = $1 AND name = $2`, projectID, name); err != nil {
		return nil, err
	}

	// Per-project file-count cap. Checked inside the tx so two concurrent
	// uploads can't both slip past a stale count. "max files" maps to 409.
	var fileCount int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM project_files WHERE project_id = $1`, projectID).Scan(&fileCount); err != nil {
		return nil, err
	}
	if fileCount >= maxFilesPerProject {
		return nil, fmt.Errorf("project file limit reached (max %d files)", maxFilesPerProject)
	}

	var f File
	err = tx.QueryRow(ctx, `
        INSERT INTO project_files (project_id, name, mime, size_bytes, md5, raw, raw_text)
        VALUES ($1, $2, $3, $4, $5, $6, NULLIF($7, ''))
        RETURNING id, project_id, name, mime, size_bytes, md5, created_at
    `, projectID, name, mime, int64(len(body)), digest, body, rawText).Scan(
		&f.ID, &f.ProjectID, &f.Name, &f.Mime, &f.SizeBytes, &f.MD5, &f.CreatedAt,
	)
	if err != nil {
		return nil, err
	}
	f.HasText = rawText != ""
	// Surface the extractor's rich per-file status (encrypted / scanned / corrupt
	// PDF) so the UI can show the SPECIFIC reason instead of a generic warning.
	f.Warning = textWarning

	if rawText != "" {
		// Structure-aware chunking (chunker.go): typed, rune-counted, multilingual
		// pieces carrying a heading breadcrumb. We store piece.Content (optionally
		// prefixed with the heading so the FTS tsv indexes the breadcrumb too).
		pieces := chunkStructured(rawText)
		f.ChunkCount = len(pieces)

		// Build the per-chunk text to store. Deterministically (no LLM) prepend the
		// heading breadcrumb so the generated tsv column indexes it as well; this
		// also gives the embedder the section context.
		contents := make([]string, len(pieces))
		for i, p := range pieces {
			c := p.Content
			if p.Heading != "" {
				c = p.Heading + "\n" + c
			}
			// to_tsvector('simple', $1) fails noisily on invalid UTF-8. Coerce here
			// so a misdetected binary file doesn't poison the whole transaction.
			// (chunkStructured already ToValidUTF8s, but the heading prefix join is
			// belt-and-suspenders cheap.)
			if !utf8.ValidString(c) {
				c = strings.ToValidUTF8(c, "�")
			}
			contents[i] = c
		}

		// FAIL-OPEN embedding: compute one vector per chunk BEFORE the insert.
		// embedChunks returns a slice aligned to `contents`; any entry may be nil
		// (disabled, client nil, batch error) — those chunks store NULL embedding
		// and remain FTS-searchable. embedChunks NEVER returns an error.
		vectors := s.embedChunks(ctx, contents)

		for i, c := range contents {
			// Zero value of an interface is nil, which pgx encodes as SQL NULL.
			var embArg, dimArg, modelArg, headArg any
			if p := pieces[i]; p.Heading != "" {
				headArg = p.Heading
			}
			if i < len(vectors) && vectors[i] != nil {
				embArg = vectors[i]
				dimArg = llm.EmbedDims
				modelArg = llm.EmbedModel
			}
			// ON CONFLICT guards the UNIQUE(file_id, idx) constraint so a
			// retried/partial re-chunk can't abort the whole transaction.
			_, err := tx.Exec(ctx, `
                INSERT INTO project_chunks (file_id, project_id, idx, content, embedding, embed_dim, embed_model, heading)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                ON CONFLICT (file_id, idx) DO NOTHING
            `, f.ID, projectID, i, c, embArg, dimArg, modelArg, headArg)
			if err != nil {
				return nil, err
			}
		}
	}

	// Bump the project's updated_at so it sorts to the top of the list. Owner-
	// scoped (AND user_id) for consistency with DeleteFile/DeleteMemory, even
	// though $1 is already proven owned by the Get() gate above.
	if _, err := tx.Exec(ctx, `UPDATE projects SET updated_at = now() WHERE id = $1 AND user_id = $2`, projectID, userID); err != nil {
		return nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return &f, nil
}

// embedChunks computes one embedding per input string, aligned by index, using
// a bounded worker pool over embedBatch-sized groups. It is FAIL-OPEN by
// contract: it NEVER returns an error and NEVER panics. When the semantic path
// is disabled (or any sub-batch errors) the corresponding entries are left nil,
// and the caller stores NULL for those chunks (FTS-only). A per-call deadline
// derived from the passed ctx bounds the whole embedding phase.
func (s *Service) embedChunks(ctx context.Context, contents []string) [][]float32 {
	out := make([][]float32, len(contents))
	if !s.semanticEnabled() || len(contents) == 0 {
		return out
	}

	// Bound the embedding phase generously but finitely so a slow upstream can't
	// hold the upload's 60s tx deadline hostage indefinitely.
	ectx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()

	type job struct{ start, end int }
	jobs := make(chan job)
	var wg sync.WaitGroup
	var errMu sync.Mutex
	var firstErr error
	workers := embedConcurrency
	if workers < 1 {
		workers = 1
	}
	for w := 0; w < workers; w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for j := range jobs {
				vecs, err := s.llm.Embed(ectx, contents[j.start:j.end])
				if err != nil || len(vecs) != j.end-j.start {
					// FAIL-OPEN: leave this batch's slots nil (NULL embedding).
					if err != nil {
						errMu.Lock()
						if firstErr == nil {
							firstErr = err
						}
						errMu.Unlock()
					}
					continue
				}
				for k, v := range vecs {
					out[j.start+k] = v
				}
			}
		}()
	}
	for start := 0; start < len(contents); start += embedBatch {
		end := start + embedBatch
		if end > len(contents) {
			end = len(contents)
		}
		jobs <- job{start, end}
	}
	close(jobs)
	wg.Wait()
	// Observability: fail-open is silent by contract, so a TOTAL embedding outage
	// (bad/absent key, model unavailable, wrong region) would otherwise be
	// invisible — retrieval would just quietly degrade to FTS-only and the
	// "semantic" layer would never actually run. Log whenever any chunk missed a
	// vector so the cause (firstErr) is traceable in prod.
	embedded := 0
	for _, v := range out {
		if v != nil {
			embedded++
		}
	}
	if embedded < len(contents) {
		log.Printf("projects: embedded %d/%d chunks (rest stored NULL, fail-open to FTS); firstErr=%v", embedded, len(contents), firstErr)
	}
	return out
}

func (s *Service) DeleteFile(ctx context.Context, userID, projectID, fileID string) error {
	tag, err := s.db.Pool.Exec(ctx, `
        DELETE FROM project_files f
        USING projects s
        WHERE f.id = $1 AND f.project_id = $2 AND f.project_id = s.id AND s.user_id = $3
    `, fileID, projectID, userID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return errors.New("not found")
	}
	// Mirror UploadFile: bump the project's updated_at so its "last activity"
	// and list ordering stay correct after a file is removed. Log (don't fail
	// the delete on) a transient bump error so a silent ordering drift leaves
	// a trace.
	if _, err := s.db.Pool.Exec(ctx, `UPDATE projects SET updated_at = now() WHERE id = $1 AND user_id = $2`, projectID, userID); err != nil {
		log.Printf("projects: updated_at bump failed (DeleteFile) project=%s: %v", projectID, err)
	}
	return nil
}

// Context returns the chunks from the project that best match q, ready to be
// concatenated into the chat prompt.
//
// Two paths, both fail-open:
//   - Semantic DISABLED (s.llm==nil or PROJECTS_EMBEDDINGS_ENABLED off): runs
//     EXACTLY today's pure-FTS query (websearch_to_tsquery + ts_rank_cd 1|4|32,
//     LIMIT maxContextHits) and regroups in document order. ZERO behavior change.
//   - Semantic ENABLED: embeds the query, broadens lexical recall to
//     recallCandidates, fuses lexical rank with cosine rank via RRF in Go, and
//     returns the top finalContextHits. ANY failure in the semantic steps (query
//     embed error/empty, no candidate embeddings) degrades to the lexical result;
//     only a real DB error propagates as today.
func (s *Service) Context(ctx context.Context, userID, projectID, q string) ([]Chunk, error) {
	q = strings.TrimSpace(q)
	if q == "" {
		return []Chunk{}, nil
	}
	// FTS needs only a handful of terms; cap so a huge q can't amplify the
	// tsquery parse cost on every retrieval. Rune-safe so a
	// multi-byte Arabic/emoji at the boundary isn't sliced into invalid UTF-8.
	q = truncateRunes(q, maxContextQuery)
	// Bound this retrieval on the latency-critical RAG path: it runs BEFORE the
	// first SSE token and holds a pooled connection for its whole duration. A
	// per-query deadline (the same bound-the-DB-call pattern as queryTimeout above) caps
	// time-to-first-token and guarantees the connection is returned. Behavior-
	// preserving for normal-latency queries; only changes the error returned when
	// a query genuinely exceeds the bound (httpStatusFromErr maps DeadlineExceeded
	// to 504). Covers both the ownership probe and the FTS query below.
	ctx, cancel := context.WithTimeout(ctx, queryTimeout)
	defer cancel()
	// Ownership gate: ownershipGate returns pgx.ErrNoRows when the project doesn't
	// exist OR isn't owned by this user; the writeJSON helper maps that to 404 so
	// the caller never sees an IDOR fingerprint. Uses the count-free EXISTS probe
	// (not Get) to drop the discarded file-count from this pre-token path.
	if err := s.ownershipGate(ctx, userID, projectID); err != nil {
		return nil, err
	}

	// ── RAG service path (the replacement). ──
	// Ownership is proven ABOVE this call, deliberately: the RAG service scopes
	// its own queries by owner_id, but this service must not rely on a second
	// service's tenancy filter for its own authorisation decision. Two systems
	// independently deciding who owns what eventually disagree, and that
	// disagreement is a cross-tenant read.
	//
	// A false second return means "could not retrieve", NOT "nothing relevant",
	// so it falls through to the local path below instead of returning an empty
	// result that would ground the answer on nothing while looking successful.
	if s.rag != nil {
		if chunks, ok := s.rag.Retrieve(ctx, userID, projectID, q); ok {
			return chunks, nil
		}
	}

	// ── Pure-FTS path (semantic disabled). ──
	// websearch_to_tsquery ANDs unquoted terms, so a long natural-language
	// question forces ALL of its (often dozens of) lexemes to co-occur in ONE
	// chunk — which almost never happens, yielding near-zero recall and silently
	// ungrounding the answer. Widen recall exactly as the hybrid path does: union
	// the AND result with the OR-of-lexemes fallback (any matching term
	// contributes), deduped by chunk id, capped at maxContextHits.
	if !s.semanticEnabled() {
		out, err := s.lexicalChunks(ctx, projectID, q, maxContextHits, false)
		if err != nil {
			return nil, err
		}
		if len(out) < maxContextHits {
			if extra, orErr := s.lexicalChunksOR(ctx, projectID, q, maxContextHits, false); orErr == nil {
				seen := make(map[string]bool, len(out))
				for _, c := range out {
					seen[c.ID] = true
				}
				for _, c := range extra {
					if len(out) >= maxContextHits {
						break
					}
					if !seen[c.ID] {
						out = append(out, c)
						seen[c.ID] = true
					}
				}
			}
			// An OR-widener error is non-fatal: keep the primary AND result.
		}
		return regroupByDocOrder(out), nil
	}

	// ── Hybrid path. ──
	// (1) Embed the query under a tight sub-deadline. On error/empty, fall back
	// to today's pure-FTS result — never fail the retrieval for a semantic miss.
	qctx, qcancel := context.WithTimeout(ctx, queryEmbedTimeout)
	qvecs, qerr := s.llm.Embed(qctx, []string{q})
	qcancel()
	var qvec []float32
	if qerr == nil && len(qvecs) == 1 && len(qvecs[0]) == llm.EmbedDims {
		qvec = l2normalize(qvecs[0])
	}

	// (2) Broaden recall: pull recallCandidates top-lexical chunks WITH their
	// embeddings. A real DB error propagates.
	cands, err := s.lexicalChunks(ctx, projectID, q, recallCandidates, true)
	if err != nil {
		return nil, err
	}
	// If lexical recall is thin, widen the pool with an OR-of-lexemes fallback
	// (plainto ANDs terms; we OR them) and union+dedup by chunk id.
	if len(cands) < recallCandidates/4 {
		if extra, err := s.lexicalChunksOR(ctx, projectID, q, recallCandidates, true); err == nil {
			seen := make(map[string]bool, len(cands))
			for _, c := range cands {
				seen[c.ID] = true
			}
			for _, c := range extra {
				if !seen[c.ID] {
					cands = append(cands, c)
					seen[c.ID] = true
				}
			}
		}
		// An error here is non-fatal: we keep the primary recall set.
	}

	// SEMANTIC recall arm: pull the chunks NEAREST the query vector regardless of
	// lexical overlap and union them in. This is what makes retrieval truly
	// semantic — without it the candidate pool is lexical-only, so a query sharing
	// no lexemes with the corpus (cross-lingual, paraphrase, synonym) would recall
	// nothing for the cosine step to re-rank. Dedup by id, keeping the lexical
	// Score for chunks that matched BOTH arms (the FTS copy is appended first).
	if qvec != nil {
		if sem := s.semanticChunks(ctx, projectID, qvec, recallCandidates); len(sem) > 0 {
			seen := make(map[string]bool, len(cands))
			for _, c := range cands {
				seen[c.ID] = true
			}
			for _, c := range sem {
				if !seen[c.ID] {
					cands = append(cands, c)
					seen[c.ID] = true
				}
			}
		}
	}

	if len(cands) == 0 {
		return []Chunk{}, nil
	}

	// (3) Cosine in Go (query vec is L2-normalized; each candidate embedding is
	// normalized on the fly). NULL/short embedding => cosine 0 (lexical-only via
	// RRF). If we have no query vector at all, this stays a pure-lexical RRF
	// (identical ordering to lexical rank), i.e. graceful fall-back.
	cos := make([]float64, len(cands))
	if qvec != nil {
		for i := range cands {
			cos[i] = cosineToQuery(qvec, cands[i].embedding)
		}
	}

	// (4) RRF over TWO ranked lists, each contributing ONLY to the chunks it
	// actually retrieved (canonical Reciprocal Rank Fusion). A chunk that matched
	// FTS (lex>0) earns a lexical-rank term; a chunk with a usable embedding earns
	// a cosine-rank term; a chunk earns BOTH only if it appears in both arms.
	//
	// The gate is CRITICAL: a purely-semantic candidate (cross-lingual / no lexical
	// overlap) has lex==0, so it must NOT receive a lexical rank. Otherwise the
	// document-order tiebreak among all-zero-lex candidates would hand the earliest
	// chunks (title/overview) the top lexical ranks and bury the truly-relevant
	// one — exactly the bug where an Arabic "warranty" query ranked the title chunk
	// first. With the gate, a no-lexical-overlap query ranks purely by cosine.
	type ranked struct {
		key    Chunk
		lex    float64
		cos    float64
		hasLex bool
		hasCos bool
	}
	rs := make([]ranked, len(cands))
	for i, c := range cands {
		rs[i] = ranked{
			key:    c,
			lex:    c.Score,
			cos:    cos[i],
			hasLex: c.Score > 0,
			hasCos: qvec != nil && len(c.embedding) == llm.EmbedDims,
		}
	}
	// rank_lex over ONLY the FTS-matched candidates.
	lexOrder := make([]int, 0, len(rs))
	for i := range rs {
		if rs[i].hasLex {
			lexOrder = append(lexOrder, i)
		}
	}
	sort.SliceStable(lexOrder, func(a, b int) bool {
		ia, ib := lexOrder[a], lexOrder[b]
		if rs[ia].lex != rs[ib].lex {
			return rs[ia].lex > rs[ib].lex
		}
		if rs[ia].key.FileID != rs[ib].key.FileID {
			return rs[ia].key.FileID < rs[ib].key.FileID
		}
		return rs[ia].key.Idx < rs[ib].key.Idx
	})
	rankLex := make([]int, len(rs))
	for rank, i := range lexOrder {
		rankLex[i] = rank
	}
	// rank_cos over ONLY the embedding-bearing candidates.
	cosOrder := make([]int, 0, len(rs))
	for i := range rs {
		if rs[i].hasCos {
			cosOrder = append(cosOrder, i)
		}
	}
	sort.SliceStable(cosOrder, func(a, b int) bool {
		ia, ib := cosOrder[a], cosOrder[b]
		if rs[ia].cos != rs[ib].cos {
			return rs[ia].cos > rs[ib].cos
		}
		if rs[ia].key.FileID != rs[ib].key.FileID {
			return rs[ia].key.FileID < rs[ib].key.FileID
		}
		return rs[ia].key.Idx < rs[ib].key.Idx
	})
	rankCos := make([]int, len(rs))
	for rank, i := range cosOrder {
		rankCos[i] = rank
	}

	// fused = (lexical RRF term if FTS-matched) + (cosine RRF term if embedded).
	fused := make([]float64, len(rs))
	for i := range rs {
		if rs[i].hasLex {
			fused[i] += 1.0 / float64(rrfK+rankLex[i]+1)
		}
		if rs[i].hasCos {
			fused[i] += 1.0 / float64(rrfK+rankCos[i]+1)
		}
	}

	// (5) Take top finalContextHits by fused score (deterministic tiebreak:
	// fused, lex, file_id, idx).
	fusedOrder := make([]int, len(rs))
	for i := range fusedOrder {
		fusedOrder[i] = i
	}
	sort.SliceStable(fusedOrder, func(a, b int) bool {
		ia, ib := fusedOrder[a], fusedOrder[b]
		if fused[ia] != fused[ib] {
			return fused[ia] > fused[ib]
		}
		if rs[ia].lex != rs[ib].lex {
			return rs[ia].lex > rs[ib].lex
		}
		if rs[ia].key.FileID != rs[ib].key.FileID {
			return rs[ia].key.FileID < rs[ib].key.FileID
		}
		return rs[ia].key.Idx < rs[ib].key.Idx
	})

	limit := finalContextHits
	if limit > len(fusedOrder) {
		limit = len(fusedOrder)
	}
	top := make([]Chunk, 0, limit)
	for _, i := range fusedOrder[:limit] {
		c := rs[i].key
		c.Score = fused[i] // surface the fused score
		top = append(top, c)
	}

	// (6) Keep the existing document-order regroup and the same []Chunk return
	// shape (Score now carries the fused score).
	return regroupByDocOrder(top), nil
}

// lexicalChunks runs the canonical FTS query (websearch_to_tsquery + ts_rank_cd
// 1|4|32) and returns up to `limit` chunks ordered by lexical rank desc. When
// withEmbedding is true it also hydrates each Chunk's (unexported) embedding so
// the hybrid path can compute cosine without a second query.
//
// The websearch query semantics, the project_normalize_ar() symmetry with the
// generated tsv column (migration 040), and the 1|4|32 normalization are
// IDENTICAL to the original Context() so the pure-FTS path is behavior-preserving.
func (s *Service) lexicalChunks(ctx context.Context, projectID, q string, limit int, withEmbedding bool) ([]Chunk, error) {
	// websearch_to_tsquery is tolerant of free-form input (no need to escape).
	// NOTE: it ANDs unquoted terms together (whitespace => '&'), just like
	// plainto_tsquery — so a long natural-language question requires EVERY lexeme
	// to co-occur in one chunk, which tanks recall. Callers that need broad recall
	// (the pure-FTS and hybrid paths) union this with lexicalChunksOR (the
	// OR-of-lexemes widener) and dedup by chunk id.
	//
	// CRITICAL: the generated tsv column is built with
	// to_tsvector('simple', project_normalize_ar(content)) (migration 040), so the
	// query side MUST apply the SAME project_normalize_ar() normalization or Arabic
	// (diacritics/tatweel/alef-hamza/taa-marbuta variants) never matches.
	sel := "c.id, c.file_id, f.name, c.idx, c.content"
	if withEmbedding {
		sel += ", c.embedding"
	}
	sql := `
        WITH q AS (
            SELECT websearch_to_tsquery('simple', project_normalize_ar($2)) AS tq
        )
        SELECT ` + sel + `,
               ts_rank_cd(c.tsv, q.tq, 1|4|32) AS score
        FROM project_chunks c
        JOIN project_files f ON f.id = c.file_id AND f.project_id = c.project_id
        CROSS JOIN q
        WHERE c.project_id = $1
          AND c.tsv @@ q.tq
        ORDER BY score DESC, c.file_id, c.idx
        LIMIT $3`
	return s.scanChunks(ctx, sql, projectID, q, limit, withEmbedding)
}

// lexicalChunksOR is the OR-of-lexemes recall widener used only when the primary
// websearch recall is thin. plainto_tsquery ANDs every lexeme; we rebuild it as
// an OR (replace the '&' operators with '|') so ANY matching term contributes a
// candidate. Same normalization symmetry and ranking as lexicalChunks.
func (s *Service) lexicalChunksOR(ctx context.Context, projectID, q string, limit int, withEmbedding bool) ([]Chunk, error) {
	sel := "c.id, c.file_id, f.name, c.idx, c.content"
	if withEmbedding {
		sel += ", c.embedding"
	}
	// tsquery_or() does not exist; we OR the lexemes by string-replacing the
	// AND operator in plainto_tsquery's output. Cast tsquery::text, swap '&'->'|',
	// cast back. NULLIF guards an empty query (all stopwords) so ::tsquery of ''
	// doesn't error — an empty tsquery matches nothing, yielding zero extra rows.
	sql := `
        WITH q AS (
            SELECT NULLIF(replace(plainto_tsquery('simple', project_normalize_ar($2))::text, '&', '|'), '')::tsquery AS tq
        )
        SELECT ` + sel + `,
               ts_rank_cd(c.tsv, q.tq, 1|4|32) AS score
        FROM project_chunks c
        JOIN project_files f ON f.id = c.file_id AND f.project_id = c.project_id
        CROSS JOIN q
        WHERE c.project_id = $1
          AND q.tq IS NOT NULL
          AND c.tsv @@ q.tq
        ORDER BY score DESC, c.file_id, c.idx
        LIMIT $3`
	return s.scanChunks(ctx, sql, projectID, q, limit, withEmbedding)
}

// scanChunks executes a chunk-selecting query (with the canonical $1=projectID,
// $2=query, $3=limit parameter shape) and scans the rows, optionally hydrating
// the embedding column.
func (s *Service) scanChunks(ctx context.Context, sql, projectID, q string, limit int, withEmbedding bool) ([]Chunk, error) {
	rows, err := s.db.Pool.Query(ctx, sql, projectID, q, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Chunk{}
	for rows.Next() {
		var c Chunk
		if withEmbedding {
			var emb []float32
			if err := rows.Scan(&c.ID, &c.FileID, &c.FileName, &c.Idx, &c.Content, &emb, &c.Score); err != nil {
				return nil, err
			}
			c.embedding = emb
		} else {
			if err := rows.Scan(&c.ID, &c.FileID, &c.FileName, &c.Idx, &c.Content, &c.Score); err != nil {
				return nil, err
			}
		}
		out = append(out, c)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

// semanticChunks is the SEMANTIC recall arm of the hybrid retriever. Unlike
// lexicalChunks it applies NO tsquery gate: it pulls the project's embedded chunks
// (bounded by semanticScanCap), scores each by cosine similarity to qvec in Go,
// and returns the top `limit`. This is what lets a query surface chunks that
// share ZERO lexemes with it — paraphrase, synonym, and cross-lingual
// (e.g. an Arabic query over an English document), which pure FTS can NEVER
// reach. Without this arm the hybrid path could only RE-RANK lexical hits, so a
// no-keyword-overlap query returned nothing. qvec MUST be L2-normalized.
// Fail-open: returns nil on any DB error (caller keeps the lexical candidates).
//
// Two-pass to bound the per-turn DB transfer. There is no ANN index, so recall
// is an exact brute-force cosine scan, but the SCAN pass selects ONLY the
// columns needed to score+order — id, file_id, idx, embedding — deliberately NOT
// content (nor the joined file name). Content is the heavy column; pulling it for
// every embedded chunk (up to semanticScanCap) on this pre-first-token path
// transfers tens of MB per chat turn for nothing, since all but the top `limit`
// are discarded. The HYDRATE pass then fetches content + file name for ONLY the
// selected top-k rows (finalContextHits-scale). A pgvector ANN index is the
// longer-term upgrade that would replace the brute-force scan entirely.
func (s *Service) semanticChunks(ctx context.Context, projectID string, qvec []float32, limit int) []Chunk {
	if qvec == nil || limit <= 0 {
		return nil
	}
	// SCAN PASS: score+order columns only (no content, no file name).
	rows, err := s.db.Pool.Query(ctx, `
        SELECT c.id, c.file_id, c.idx, c.embedding
        FROM project_chunks c
        WHERE c.project_id = $1 AND c.embedding IS NOT NULL
        LIMIT $2`, projectID, semanticScanCap)
	if err != nil {
		return nil
	}
	defer rows.Close()
	type scored struct {
		c   Chunk
		cos float64
	}
	all := make([]scored, 0, 256)
	for rows.Next() {
		var c Chunk
		var emb []float32
		if err := rows.Scan(&c.ID, &c.FileID, &c.Idx, &emb); err != nil {
			return nil
		}
		c.embedding = emb
		// Semantic-only candidates carry no lexical score; Score stays 0 so the
		// RRF lexical rank places them after genuine FTS hits while their cosine
		// rank still promotes them. (Chunks that ALSO matched FTS are deduped by
		// id in Context, keeping their lexical Score.)
		all = append(all, scored{c: c, cos: cosineToQuery(qvec, emb)})
	}
	if err := rows.Err(); err != nil {
		return nil
	}
	sort.SliceStable(all, func(a, b int) bool {
		if all[a].cos != all[b].cos {
			return all[a].cos > all[b].cos
		}
		if all[a].c.FileID != all[b].c.FileID {
			return all[a].c.FileID < all[b].c.FileID
		}
		return all[a].c.Idx < all[b].c.Idx
	})
	if limit > len(all) {
		limit = len(all)
	}
	if limit == 0 {
		return nil
	}
	out := make([]Chunk, 0, limit)
	ids := make([]string, 0, limit)
	for i := 0; i < limit; i++ {
		out = append(out, all[i].c)
		ids = append(ids, all[i].c.ID)
	}
	// HYDRATE PASS: pull content + file name for ONLY the selected top-k ids.
	// Project-scoped id = ANY($2) keeps it a single indexed lookup. Fail-open: on
	// any error the caller still gets embedding-bearing candidates (their cosine
	// rank is intact); only Content/FileName would be blank, so degrade to nil.
	hydrated := make(map[string]Chunk, len(ids))
	hr, herr := s.db.Pool.Query(ctx, `
        SELECT c.id, f.name, c.content
        FROM project_chunks c
        JOIN project_files f ON f.id = c.file_id AND f.project_id = c.project_id
        WHERE c.project_id = $1 AND c.id = ANY($2)`, projectID, ids)
	if herr != nil {
		return nil
	}
	defer hr.Close()
	for hr.Next() {
		var id, name, content string
		if err := hr.Scan(&id, &name, &content); err != nil {
			return nil
		}
		hydrated[id] = Chunk{FileName: name, Content: content}
	}
	if err := hr.Err(); err != nil {
		return nil
	}
	for i := range out {
		if h, ok := hydrated[out[i].ID]; ok {
			out[i].FileName = h.FileName
			out[i].Content = h.Content
		}
	}
	return out
}

// regroupByDocOrder re-orders the selected hits so multi-chunk passages read
// coherently: keep chunks WITHIN a file in document order (idx), but order the
// files themselves by their best (max) chunk Score so the most relevant document
// leads the prompt. Group by FileID (not the user-supplied FileName, which isn't
// unique) so two distinct same-named files don't interleave. Identical to the
// original Context() regroup so the pure-FTS path is behavior-preserving.
func regroupByDocOrder(out []Chunk) []Chunk {
	bestScore := map[string]float64{}
	for _, c := range out {
		if c.Score > bestScore[c.FileID] {
			bestScore[c.FileID] = c.Score
		}
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].FileID != out[j].FileID {
			bi, bj := bestScore[out[i].FileID], bestScore[out[j].FileID]
			if bi != bj {
				return bi > bj
			}
			return out[i].FileID < out[j].FileID
		}
		return out[i].Idx < out[j].Idx
	})
	return out
}

// l2normalize returns a unit-length copy of v (or v unchanged if its norm is 0
// or it is nil). Used so cosine = dot product.
func l2normalize(v []float32) []float32 {
	var sum float64
	for _, x := range v {
		sum += float64(x) * float64(x)
	}
	if sum == 0 {
		return v
	}
	inv := 1.0 / math.Sqrt(sum)
	out := make([]float32, len(v))
	for i, x := range v {
		out[i] = float32(float64(x) * inv)
	}
	return out
}

// cosineToQuery returns the cosine similarity between an already-L2-normalized
// query vector and a raw candidate embedding. A nil/wrong-length candidate (or
// zero-norm) yields 0 so a missing/garbage embedding simply contributes nothing
// to the semantic rank (lexical-only via RRF).
func cosineToQuery(qNorm []float32, cand []float32) float64 {
	if len(cand) != len(qNorm) {
		return 0
	}
	var dot, candSum float64
	for i := range cand {
		dot += float64(qNorm[i]) * float64(cand[i])
		candSum += float64(cand[i]) * float64(cand[i])
	}
	if candSum == 0 {
		return 0
	}
	return dot / math.Sqrt(candSum)
}

// ─── Memory (persistent per-project facts) ─────────────────────────────────────

// ListMemory returns the project's saved memory items, newest first. Ownership is
// enforced by joining the parent project on user_id (same idiom as ListFiles).
func (s *Service) ListMemory(ctx context.Context, userID, projectID string) ([]MemoryItem, error) {
	rows, err := s.db.Pool.Query(ctx, `
        SELECT m.id, m.kind, m.content, m.source, m.created_at
        FROM project_memory m
        JOIN projects s ON s.id = m.project_id
        WHERE m.project_id = $1 AND s.user_id = $2
        ORDER BY m.created_at DESC
        LIMIT $3
    `, projectID, userID, maxMemoryItems)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []MemoryItem{}
	for rows.Next() {
		var m MemoryItem
		if err := rows.Scan(&m.ID, &m.Kind, &m.Content, &m.Source, &m.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

// AddMemoryInput is the POST body — content is required, kind optional.
type AddMemoryInput struct {
	Content string `json:"content"`
	Kind    string `json:"kind"`
}

func (s *Service) AddMemory(ctx context.Context, userID, projectID string, in AddMemoryInput) (*MemoryItem, error) {
	// Ownership gate: ownershipGate returns pgx.ErrNoRows (→ 404) when the project
	// isn't the caller's, so we never write into someone else's project. Uses the
	// count-free EXISTS probe (not Get) to skip the discarded file-count.
	if err := s.ownershipGate(ctx, userID, projectID); err != nil {
		return nil, err
	}
	content := truncateRunes(strings.TrimSpace(in.Content), maxMemoryChars)
	if content == "" {
		return nil, errors.New("content required")
	}
	kind := strings.TrimSpace(in.Kind)
	switch kind {
	case "fact", "preference", "connector_state":
	default:
		kind = "fact"
	}
	// Per-project cap: every saved item is injected into the prompt on every
	// turn, so refuse once full instead of letting the prompt grow unbounded.
	//
	// Atomic enforcement: do the count + insert in a single statement so two
	// concurrent POSTs can't both read count == cap-1 and both insert (the
	// old read-then-insert was a TOCTOU race). When the project is already at
	// the cap the SELECT yields no rows, so the INSERT inserts nothing and
	// RETURNING gives pgx.ErrNoRows — which we translate to "memory full".
	//
	// Dedup: skip the insert when a case-insensitive identical fact already
	// exists in this project, so re-saving a fact doesn't burn a slot or clutter
	// the UI list. The INSERT yields no row in that case (just like the cap),
	// so on ErrNoRows we re-select to tell "already saved" (return the existing
	// row) apart from "memory full".
	var m MemoryItem
	err := s.db.Pool.QueryRow(ctx, `
        INSERT INTO project_memory (project_id, kind, content, source)
        SELECT $1, $2, $3, 'user'
        WHERE (SELECT count(*) FROM project_memory WHERE project_id = $1) < $4
          AND NOT EXISTS (
              SELECT 1 FROM project_memory
              WHERE project_id = $1 AND lower(content) = lower($3)
          )
        RETURNING id, kind, content, source, created_at
    `, projectID, kind, content, maxMemoryItems).Scan(&m.ID, &m.Kind, &m.Content, &m.Source, &m.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		// Either a duplicate (return the existing row) or the project is full.
		dErr := s.db.Pool.QueryRow(ctx, `
            SELECT id, kind, content, source, created_at
            FROM project_memory
            WHERE project_id = $1 AND lower(content) = lower($2)
            ORDER BY created_at
            LIMIT 1
        `, projectID, content).Scan(&m.ID, &m.Kind, &m.Content, &m.Source, &m.CreatedAt)
		if dErr == nil {
			return &m, nil
		}
		if !errors.Is(dErr, pgx.ErrNoRows) {
			return nil, dErr
		}
		return nil, fmt.Errorf("memory full (max %d items)", maxMemoryItems)
	}
	if err != nil {
		return nil, err
	}
	// Bump the project's updated_at so it sorts to the top, like file upload.
	// Owner-scoped + logged so a transient failure leaves a trace instead of a
	// silent ordering drift.
	if _, err := s.db.Pool.Exec(ctx, `UPDATE projects SET updated_at = now() WHERE id = $1 AND user_id = $2`, projectID, userID); err != nil {
		log.Printf("projects: updated_at bump failed (AddMemory) project=%s: %v", projectID, err)
	}
	return &m, nil
}

func (s *Service) DeleteMemory(ctx context.Context, userID, projectID, memID string) error {
	tag, err := s.db.Pool.Exec(ctx, `
        DELETE FROM project_memory m
        USING projects s
        WHERE m.id = $1 AND m.project_id = $2 AND m.project_id = s.id AND s.user_id = $3
    `, memID, projectID, userID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return errors.New("not found")
	}
	return nil
}

// ─── HTTP layer ────────────────────────────────────────────────────────────

// Register wires the projects routes. uploadLimit is an optional
// per-IP throttle around the multipart upload endpoint — pass nil to
// skip (the in-process default in main.go is 10-burst / 12/min sustained).
// File ingest does PDF parse + text chunking per call, so a script
// looping uploads at 100/s can starve CPU without it.
//
// contextLimit is an OPTIONAL per-user throttle (variadic so the existing
// two-arg call sites keep compiling) wrapped around the PAID, pre-first-token
// paths: /context and /memory. /context embeds the query via a metered
// embeddings API while holding a pooled DB connection on the latency-critical
// RAG path, so an unthrottled loop could BOTH drain the embeddings budget and
// exhaust the connection pool. When no middleware is injected we build a
// per-user keyed token bucket (like mediaLimiter) so the endpoint is NEVER left
// ungoverned even if the caller forgets to pass one.
func (s *Service) Register(r chi.Router, uploadLimit func(http.Handler) http.Handler, contextLimit ...func(http.Handler) http.Handler) {
	var ctxLimit func(http.Handler) http.Handler
	if len(contextLimit) > 0 && contextLimit[0] != nil {
		ctxLimit = contextLimit[0]
	} else {
		// 30-token burst, +1 token / 2s ≈ 30 req/min sustained per USER (keyed on
		// the authenticated identity, not IP, so distinct users behind one NAT
		// don't share a bucket). Generous for legitimate chat-turn retrieval while
		// stopping a scripted drain loop cold at the refill rate.
		bucket := ratelimit.New(30, 2*time.Second)
		ctxLimit = bucket.KeyedMiddleware(userRateKey)
	}
	r.Route("/api/projects", func(r chi.Router) {
		r.Use(s.auth.Required)
		r.Get("/", s.handleList)
		r.Post("/", s.handleCreate)
		r.Get("/{id}", s.handleGet)
		r.Patch("/{id}", s.handleUpdate)
		r.Delete("/{id}", s.handleDelete)
		r.Get("/{id}/files", s.handleListFiles)
		if uploadLimit != nil {
			r.With(uploadLimit).Post("/{id}/files", s.handleUpload)
		} else {
			r.Post("/{id}/files", s.handleUpload)
		}
		r.Delete("/{id}/files/{fileID}", s.handleDeleteFile)
		// Context is POST (not GET): the body carries the full user query so
		// RAG retrieval works on long prompts that would otherwise be truncated
		// by URL/query-string length limits. See CONTRACT #2. Throttled per-user
		// (ctxLimit) because it triggers a paid Embed() on a pooled connection.
		r.With(ctxLimit).Post("/{id}/context", s.handleContext)
		// Memory endpoints share the same per-user bucket: AddMemory writes on the
		// pooled connection and the whole subtree is on the hot per-turn path.
		r.With(ctxLimit).Get("/{id}/memory", s.handleListMemory)
		r.With(ctxLimit).Post("/{id}/memory", s.handleAddMemory)
		r.With(ctxLimit).Delete("/{id}/memory/{memID}", s.handleDeleteMemory)
	})
}

// userRateKey derives the per-user rate-limit bucket key from the authenticated
// identity in the request context (set by s.auth.Required on the /api/projects
// subtree). Returns "" when somehow unauthenticated, in which case
// KeyedMiddleware falls back to the client IP so the endpoint is never left
// completely ungoverned. Never derived from a client-supplied header.
func userRateKey(r *http.Request) string {
	if u := auth.FromContext(r.Context()); u != nil {
		return u.ID
	}
	return ""
}

// uuidParam reads a chi URL param and 404s when it isn't UUID-shaped, so a
// malformed id never falls through to an opaque 500 from the ::uuid cast.
// Returns ("", false) and writes the 404 itself when invalid.
func uuidParam(w http.ResponseWriter, r *http.Request, key string) (string, bool) {
	v := chi.URLParam(r, key)
	if !looksLikeUUID(v) {
		http.Error(w, "not found", http.StatusNotFound)
		return "", false
	}
	return v, true
}

func (s *Service) handleList(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	out, err := s.List(r.Context(), u.ID)
	writeJSON(w, out, err)
}

func (s *Service) handleCreate(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	var in CreateInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		http.Error(w, "bad json", http.StatusBadRequest)
		return
	}
	sp, err := s.Create(r.Context(), u.ID, in)
	writeJSON(w, sp, err)
}

func (s *Service) handleGet(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	id, ok := uuidParam(w, r, "id")
	if !ok {
		return
	}
	sp, err := s.Get(r.Context(), u.ID, id)
	writeJSON(w, sp, err)
}

func (s *Service) handleUpdate(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	id, ok := uuidParam(w, r, "id")
	if !ok {
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	var in UpdateInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		http.Error(w, "bad json", http.StatusBadRequest)
		return
	}
	sp, err := s.Update(r.Context(), u.ID, id, in)
	writeJSON(w, sp, err)
}

func (s *Service) handleDelete(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	id, ok := uuidParam(w, r, "id")
	if !ok {
		return
	}
	if err := s.Delete(r.Context(), u.ID, id); err != nil {
		writeJSON(w, nil, err) // classify: 404 for not-found, opaque 500 for a DB error
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Service) handleListFiles(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	id, ok := uuidParam(w, r, "id")
	if !ok {
		return
	}
	out, err := s.ListFiles(r.Context(), u.ID, id)
	writeJSON(w, out, err)
}

// uploadMemThreshold is the in-memory cutover: parts at or below this are read
// straight into RAM; larger parts spill to a temp file first to avoid io.ReadAll's
// growth-doubling transient allocation.
const uploadMemThreshold = 8 << 20 // 8 MB

// readUploadPart reads a multipart file part with a bounded memory profile.
// It returns the bytes, a tooBig flag (the part exceeded maxUploadBytes), and an
// error only on an actual I/O failure. For parts larger than uploadMemThreshold
// it streams to a temp file (capped at maxUploadBytes+1 via io.LimitReader) and
// then reads it back into a single right-sized buffer — peak RAM stays ~1x the
// file size instead of the ~2x io.ReadAll can transiently use while growing.
func readUploadPart(fh io.Reader) (body []byte, tooBig bool, err error) {
	limited := io.LimitReader(fh, maxUploadBytes+1)

	// Peek up to the threshold into memory. If the part fits, we're done with no
	// temp file.
	head := make([]byte, 0, uploadMemThreshold+1)
	buf := make([]byte, 64<<10)
	for len(head) <= uploadMemThreshold {
		n, rerr := limited.Read(buf)
		if n > 0 {
			head = append(head, buf[:n]...)
		}
		if rerr == io.EOF {
			// Whole part fit under the threshold.
			return head, false, nil
		}
		if rerr != nil {
			return nil, false, rerr
		}
	}
	// head now holds > uploadMemThreshold bytes. Spill the rest to a temp file
	// (head + remaining stream) so the growing buffer doesn't live in RAM.
	tmp, terr := os.CreateTemp("", "project-upload-*.tmp")
	if terr != nil {
		return nil, false, terr
	}
	defer os.Remove(tmp.Name())
	defer tmp.Close()

	if _, werr := tmp.Write(head); werr != nil {
		return nil, false, werr
	}
	// limited is already capped at maxUploadBytes+1 total; we've consumed
	// len(head) of that budget, so what remains streams the rest under the cap.
	written := int64(len(head))
	n, cerr := io.Copy(tmp, limited)
	if cerr != nil {
		return nil, false, cerr
	}
	written += n
	if written > maxUploadBytes {
		return nil, true, nil
	}
	// Read the temp file back into one right-sized buffer (single allocation).
	if _, serr := tmp.Seek(0, io.SeekStart); serr != nil {
		return nil, false, serr
	}
	out := make([]byte, written)
	if _, rerr := io.ReadFull(tmp, out); rerr != nil && rerr != io.ErrUnexpectedEOF {
		return nil, false, rerr
	}
	return out, false, nil
}

func (s *Service) handleUpload(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	projectID, ok := uuidParam(w, r, "id")
	if !ok {
		return
	}
	// Wrap r.Body BEFORE ParseMultipartForm so an enormous multipart upload
	// can't spill the per-file overflow to disk unbounded: MaxBytesReader is the
	// HARD global ceiling (single 100MB file + multipart envelope headroom).
	// ParseMultipartForm's own arg only caps how much it keeps in RAM before
	// spilling to its own temp files — keep it SMALL (uploadMemThreshold) so a
	// 100MB part doesn't get buffered in memory here; oversized parts spill to a
	// temp file and readUploadPart streams them back. This bounds peak RAM in a
	// 1Gi pod instead of holding the whole file in memory twice.
	r.Body = http.MaxBytesReader(w, r.Body, maxUploadBytes+(1<<20))
	if err := r.ParseMultipartForm(uploadMemThreshold); err != nil {
		// Distinguish an oversized body (MaxBytesReader tripped) from a
		// genuinely malformed multipart envelope so both limit paths (here and
		// the inner len(body) check below) return a consistent 413.
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			http.Error(w, "file too large", http.StatusRequestEntityTooLarge)
			return
		}
		http.Error(w, "bad form: "+err.Error(), http.StatusBadRequest)
		return
	}
	// ParseMultipartForm spills parts above the in-memory budget (uploadMemThreshold)
	// to temp files; Go does not GC them, so release on handler return (matches decks.go).
	defer func() {
		if r.MultipartForm != nil {
			_ = r.MultipartForm.RemoveAll()
		}
	}()
	fh, hdr, err := r.FormFile("file")
	if err != nil {
		http.Error(w, "file field missing", http.StatusBadRequest)
		return
	}
	defer fh.Close()
	// Read the part with a bounded memory ceiling. To avoid the ~2x transient
	// allocation io.ReadAll incurs while growing its slice (a real OOM risk for a
	// 100MB part in a 1Gi pod), spill the part to a temp file and then read it
	// back into a single right-sized buffer. The MaxBytesReader installed on
	// r.Body above is still the HARD envelope guard; io.LimitReader here is the
	// per-part stop. Small parts (<= memThreshold) skip the temp file entirely.
	body, tooBig, err := readUploadPart(fh)
	if err != nil {
		http.Error(w, "read: "+err.Error(), http.StatusBadRequest)
		return
	}
	// Detect "hit the limit": io.LimitReader stops at N+1 returning a short read
	// instead of an error, so without this check the caller can push past the cap
	// before the inner UploadFile re-checks.
	if tooBig || len(body) > maxUploadBytes {
		http.Error(w, "file too large", http.StatusRequestEntityTooLarge)
		return
	}
	mime := hdr.Header.Get("Content-Type")
	if mime == "" {
		mime = "application/octet-stream"
	}
	out, err := s.UploadFile(r.Context(), u.ID, projectID, hdr.Filename, mime, body)
	writeJSON(w, out, err)
}

func (s *Service) handleDeleteFile(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	id, ok := uuidParam(w, r, "id")
	if !ok {
		return
	}
	fileID, ok := uuidParam(w, r, "fileID")
	if !ok {
		return
	}
	if err := s.DeleteFile(r.Context(), u.ID, id, fileID); err != nil {
		writeJSON(w, nil, err) // classify: 404 for not-found, opaque 500 for a DB error
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// contextQuery is the POST body for /context: {"q": "..."}. The query moves
// from the URL into the body so long user prompts aren't truncated by
// query-string length limits (CONTRACT #2). Context() caps q server-side.
type contextQuery struct {
	Q string `json:"q"`
}

func (s *Service) handleContext(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	id, ok := uuidParam(w, r, "id")
	if !ok {
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	var in contextQuery
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		http.Error(w, "bad json", http.StatusBadRequest)
		return
	}
	out, err := s.Context(r.Context(), u.ID, id, in.Q)
	writeJSON(w, out, err)
}

func (s *Service) handleListMemory(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	id, ok := uuidParam(w, r, "id")
	if !ok {
		return
	}
	out, err := s.ListMemory(r.Context(), u.ID, id)
	writeJSON(w, out, err)
}

func (s *Service) handleAddMemory(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	id, ok := uuidParam(w, r, "id")
	if !ok {
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	var in AddMemoryInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		http.Error(w, "bad json", http.StatusBadRequest)
		return
	}
	m, err := s.AddMemory(r.Context(), u.ID, id, in)
	writeJSON(w, m, err)
}

func (s *Service) handleDeleteMemory(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	id, ok := uuidParam(w, r, "id")
	if !ok {
		return
	}
	memID, ok := uuidParam(w, r, "memID")
	if !ok {
		return
	}
	if err := s.DeleteMemory(r.Context(), u.ID, id, memID); err != nil {
		writeJSON(w, nil, err) // classify: 404 for not-found, opaque 500 for a DB error
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// writeJSON serialises v or, when err != nil, picks an HTTP status code
// from the error shape. Previously every error became 400 — including
// lookups for missing resources and genuine DB outages — which confused
// callers and hid real failures. 5xx responses now return an opaque
// "internal error" body so pgx / SQLSTATE / file-path detail can't
// bleed through; the full text is logged server-side.
func writeJSON(w http.ResponseWriter, v any, err error) {
	if err != nil {
		code := httpStatusFromErr(err)
		if code >= 500 {
			log.Printf("projects: %d %v", code, err)
			http.Error(w, "internal error", code)
			return
		}
		http.Error(w, err.Error(), code)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(v)
}

// errUnsupportedType is returned by UploadFile when the file's extension /
// MIME isn't on the document allowlist. httpStatusFromErr maps it to 415.
var errUnsupportedType = errors.New("unsupported file type")

func httpStatusFromErr(err error) int {
	if err == nil {
		return http.StatusOK
	}
	// Typed classification first — robust against locale changes and pgx
	// wrapping, where substring matching on the message silently breaks.
	if errors.Is(err, pgx.ErrNoRows) {
		return http.StatusNotFound
	}
	if errors.Is(err, errUnsupportedType) {
		return http.StatusUnsupportedMediaType
	}
	// Context cancellation isn't a server fault: a client disconnecting mid-
	// upload shouldn't be logged as an opaque 500, and a deadline overrun maps
	// to 504. Checked before the pgx/PgError branches because a cancelled query
	// can surface either as a context error or a wrapped driver error.
	if errors.Is(err, context.Canceled) {
		return 499 // client closed request (nginx convention)
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return http.StatusGatewayTimeout
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		switch pgErr.Code {
		case "23505": // unique_violation
			return http.StatusConflict
		case "23503": // foreign_key_violation
			// Every projects FK references a parent project/file; a violation means
			// that parent vanished (e.g. the project was concurrently deleted
			// mid-upload), which is a not-found condition, not a conflict.
			return http.StatusNotFound
		case "23502", "23514", "22001", "22P02": // not-null / check / string-too-long / invalid-text-representation
			return http.StatusBadRequest
		}
		// Any other genuine DB error → 500.
		return http.StatusInternalServerError
	}
	// Fall back to message matching for the hand-rolled errors.New(...) cases
	// (these strings are ours, not the DB's, so they're stable).
	low := strings.ToLower(err.Error())
	switch {
	case strings.Contains(low, "not found"), strings.Contains(low, "no such"):
		return http.StatusNotFound
	case strings.Contains(low, "forbidden"), strings.Contains(low, "not allowed"):
		return http.StatusForbidden
	case strings.Contains(low, "too large"), strings.Contains(low, "exceeds"):
		return http.StatusRequestEntityTooLarge
	case strings.Contains(low, "unsupported"), strings.Contains(low, "media type"):
		return http.StatusUnsupportedMediaType
	case strings.Contains(low, "limit reached"), strings.Contains(low, "full"),
		strings.Contains(low, "conflict"), strings.Contains(low, "exists"):
		return http.StatusConflict
	case strings.Contains(low, "invalid"), strings.Contains(low, "required"),
		strings.Contains(low, "too long"), strings.Contains(low, "cannot be empty"):
		return http.StatusBadRequest
	}
	// Unrecognised → 500. Genuine DB outages now surface correctly instead
	// of being mis-reported as 400s.
	return http.StatusInternalServerError
}

// looksLikeUUID is a cheap 8-4-4-4-12 hex shape check so a malformed path
// param is treated as "not found" (404) instead of falling through to an
// opaque 500 from the Postgres ::uuid cast. Mirrors chats.go's helper.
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

// truncateRunes clamps s to at most n runes, cutting on a rune boundary so a
// multi-byte Arabic letter / emoji at the limit isn't sliced into invalid
// UTF-8. A raw byte slice (s[:n]) can land mid-rune; this never does.
func truncateRunes(s string, n int) string {
	if n < 0 {
		n = 0
	}
	// Fast path: a string of len <= n bytes can't have more than n runes.
	if len(s) <= n {
		return s
	}
	count := 0
	for i := range s { // range over a string yields rune-start byte offsets
		if count == n {
			return s[:i]
		}
		count++
	}
	return s
}

// ─── Text utilities ────────────────────────────────────────────────────────

// extractText returns plain text from `body` for supported MIMEs, or "" if the
// content isn't safely decodable as text. Thin wrapper over extractTextStatus
// that drops the per-file warning, kept for callers (ExtractFileText in
// export.go) that only need the text.
func extractText(mime, name string, body []byte) string {
	out, _ := extractTextStatus(mime, name, body)
	return out
}

// extractTextStatus is extractText plus a short user-facing `warning` — non-empty
// only for PDFs that parsed to no usable text (encrypted / scanned / corrupt),
// mapped from the rich pdfStatus. The upload path plumbs it into the File
// response so the UI can show the SPECIFIC reason instead of a generic "no text"
// message. warning is "" for normal files and for all non-PDF paths. PDFs go
// through extractPDFTextStatus (ledongthuc/pdf, pure Go, no OCR).
func extractTextStatus(mime, name string, body []byte) (out string, warning string) {
	// Panic guard: extractPDFTextStatus has its own recover, but extractDOCXText
	// runs archive/zip + regexp over attacker-supplied bytes with none. A crafted
	// .docx that panics inside zip iteration would otherwise crash the handler
	// goroutine (and, under net/http defaults, the process). Degrade to
	// filename-only indexing instead.
	defer func() {
		if r := recover(); r != nil {
			log.Printf("projects: extractText panic (mime=%s name=%s): %v", mime, name, r)
			out, warning = "", ""
		}
	}()
	mime = strings.ToLower(mime)
	// PDF: dedicated parser. Detected by MIME OR the magic "%PDF-" header
	// (browsers occasionally mis-label as application/octet-stream). Use the
	// status-returning variant so a per-file warning survives to the response.
	if mime == "application/pdf" || strings.HasSuffix(strings.ToLower(name), ".pdf") || isPDFHeader(body) {
		text, st := extractPDFTextStatus(body)
		return text, pdfStatusWarning(st)
	}
	if isDOCX(mime, name, body) {
		return extractDOCXText(body), ""
	}
	switch {
	case strings.HasPrefix(mime, "text/"),
		mime == "application/json",
		mime == "application/xml",
		mime == "application/csv",
		mime == "application/yaml" || mime == "application/x-yaml":
		// fall through
	default:
		// Fallback: sniff the bytes — if they're mostly printable ASCII/UTF-8
		// without NULs, treat as text. This catches .md, .log, .ini etc. that
		// browsers report as octet-stream.
		if !looksLikeText(body) {
			return "", ""
		}
	}
	// Trim to a sane upper bound so a huge log doesn't explode the chunk count.
	// Raised from 1M with the 100MB upload cap so large valid docs aren't
	// over-truncated; embedding work stays bounded because chunkStructured +
	// embedChunks batch/concurrency-limit the per-chunk work.
	const maxTextChars = 4_000_000
	s := string(body)
	if len(s) > maxTextChars {
		s = s[:maxTextChars]
		// The byte slice above can cut a multi-byte UTF-8 rune (Arabic, CJK,
		// emoji) in half. Trim back to a valid boundary so the tail chunk of a
		// large doc doesn't get a stray U+FFFD replacement char.
		for len(s) > 0 && !utf8.ValidString(s) {
			s = s[:len(s)-1]
		}
	}
	return s, ""
}

// sniffAllowedDocument returns true when body positively looks like one of the
// document types this package can actually ingest: a PDF (by its "%PDF" magic)
// or decodable text. It is the content gate for application/octet-stream uploads
// whose extension is NOT on the allowlist, so a disallowed-extension binary
// can't bypass the document allowlist by riding the octet-stream wildcard MIME.
// (A DOCX arrives as a zip; a genuine document with a .docx name is already
// extension-allowed and never reaches this gate.)
func sniffAllowedDocument(body []byte) bool {
	return isPDFHeader(body) || looksLikeText(body)
}

func looksLikeText(b []byte) bool {
	if len(b) == 0 {
		return false
	}
	probe := b
	if len(probe) > 2048 {
		probe = probe[:2048]
	}
	nonPrintable := 0
	for _, c := range probe {
		if c == 0 {
			return false
		}
		if c < 0x09 || (c > 0x0d && c < 0x20) {
			nonPrintable++
		}
	}
	return nonPrintable*100/len(probe) < 5
}

// chunk splits text into overlapping ~chunkChars windows broken on paragraph or
// sentence boundaries when possible. Returns at least one chunk for non-empty
// input.
func chunk(text string) []string {
	text = strings.TrimSpace(text)
	if text == "" {
		return nil
	}
	if len(text) <= chunkChars {
		return []string{text}
	}
	var out []string
	pos := 0
	for pos < len(text) {
		end := pos + chunkChars
		if end >= len(text) {
			if c := strings.TrimSpace(text[pos:]); c != "" {
				out = append(out, c)
			}
			break
		}
		// Prefer paragraph break inside last 100 chars, then sentence break.
		window := text[pos:end]
		split := strings.LastIndex(window, "\n\n")
		if split < chunkChars-200 {
			s := strings.LastIndexAny(window, ".!?\n")
			if s > chunkChars/2 {
				split = s + 1
			}
		}
		if split < chunkChars/2 {
			// No paragraph/sentence boundary in the back half — back up to the
			// nearest whitespace before the hard cut so a long table row, code
			// block, URL or unbroken token isn't severed mid-word (which would
			// index two partial tokens that match neither). Falls back to the
			// hard chunkChars cut when there's no whitespace at all.
			split = chunkChars
			if w := strings.LastIndexAny(window, " \t\n"); w > chunkChars/2 {
				split = w + 1
			}
		}
		// UTF-8 safety: split is a byte index into `window` (a slice of
		// `text`). For Latin-1 input every byte is a rune so this is
		// fine, but Arabic / CJK / emoji are 2-4 bytes per rune. A
		// raw byte-slice at `pos+split` can land mid-rune, producing an
		// invalid UTF-8 sequence that to_tsvector silently drops AND
		// that downstream prompt construction (which round-trips through
		// json.Marshal) would render as the U+FFFD replacement char.
		// Walk backwards to the nearest rune boundary so each chunk is
		// always valid UTF-8.
		for split > 0 && !utf8.RuneStart(text[pos+split]) {
			split--
		}
		if split <= 0 {
			split = chunkChars
		}
		// Skip all-whitespace windows: a long interior run of whitespace can
		// yield an empty chunk after TrimSpace, which would inflate ChunkCount
		// and write an empty-tsvector row that never matches.
		if c := strings.TrimSpace(text[pos : pos+split]); c != "" {
			out = append(out, c)
		}
		// Guarantee forward progress: if the chosen split equals (or is
		// less than) chunkOverlap, pos won't advance and the loop spins
		// forever. The math above currently can't produce this, but a
		// future tweak to chunkOverlap or split's lower bound would —
		// and a silent infinite loop with allocations is much worse to
		// debug than a slightly-imperfect chunk boundary.
		step := split - chunkOverlap
		if step <= 0 {
			step = chunkChars / 2
		}
		pos += step
		if pos < 0 {
			pos = 0
		}
		// Also align `pos` to a rune boundary for the same reason —
		// the overlap math might back us up onto a continuation byte.
		for pos < len(text) && pos > 0 && !utf8.RuneStart(text[pos]) {
			pos++
		}
	}
	return out
}

// sanitiseFilename strips any path components from a user-supplied
// filename and clamps its length. Even though we don't write to disk
// (files live in bytea), the name is surfaced in UI and future
// download endpoints — a malicious "../../etc/passwd" would otherwise
// flow through to the Content-Disposition header on the download path
// and could trick a download dialog.
func sanitiseFilename(name string) string {
	name = strings.TrimSpace(name)
	// filepath.Base drops any directory traversal; ReplaceAll removes the
	// NUL bytes Windows would otherwise smuggle in via NTFS ADS.
	name = filepath.Base(name)
	name = strings.ReplaceAll(name, "\x00", "")
	// Drop ASCII control bytes and anything that would let a malicious
	// filename render as a script tag when shown in HTML.
	var b strings.Builder
	for _, r := range name {
		if r < 0x20 || r == 0x7f || r == '<' || r == '>' {
			continue
		}
		b.WriteRune(r)
	}
	out := b.String()
	if len(out) > 200 {
		out = out[:200]
	}
	// "" or "." or ".." are not valid filenames in any context.
	if out == "" || out == "." || out == ".." {
		return ""
	}
	return out
}

// sanitiseMime keeps only the type/subtype portion of a Content-Type
// header. Parameters (charset, boundary) are dropped because we never
// actually need them server-side and they widen the surface area for
// header smuggling when the value is later echoed back.
func sanitiseMime(mime string) string {
	mime = strings.TrimSpace(mime)
	if i := strings.IndexByte(mime, ';'); i >= 0 {
		mime = strings.TrimSpace(mime[:i])
	}
	// Allow only RFC 6838 type/subtype characters.
	for _, r := range mime {
		if r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' ||
			r == '/' || r == '+' || r == '-' || r == '.' {
			continue
		}
		return "application/octet-stream"
	}
	if mime == "" {
		return "application/octet-stream"
	}
	if len(mime) > 100 {
		return "application/octet-stream"
	}
	return mime
}
