// Package media — image generation + durable persistence of AI-generated media.
//
// Generation is backed by Alibaba Model Studio / DashScope (see
// internal/llm/dashscope.go). DashScope returns an OSS URL that EXPIRES after a
// few hours, so we download the bytes and store them in Postgres (BYTEA, same
// pattern as space_files.raw) and serve them back via /api/media/{id}. This
// gives every result a durable URL + a per-user Gallery.
//
// Video GENERATION was removed (product decision): handleSubmitVideo /
// handlePollVideo and their DashScope/Veo/xAI plumbing are gone. Historical
// video assets a user generated before the removal are untouched — they still
// live in media_assets and serve/list/delete through the same kind-agnostic
// paths as images (handleServe/handleListGallery/handleDelete never
// distinguished kind for those operations).
package media

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	neturl "net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/auth"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/blob"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/db"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/llm"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/netguard"
)

// maxAssetBytes caps a single stored asset.
const maxAssetBytes = 30 << 20 // 30 MiB
const maxMediaPromptBytes = 4000
const maxBatch = 4

// UsageMeter enforces per-plan monthly credit caps. nil-safe + fail-open.
// Image generation is among the costliest ops.
type UsageMeter interface {
	// CheckAndCharge atomically verifies budget + records the charge (race-free).
	// Returns (allowed, charged, remaining): charged is false on a fail-open path
	// (no ledger row written) so callers must not Refund an uncharged op.
	CheckAndCharge(ctx context.Context, userID, plan, op, model string) (bool, bool, int)
	Refund(userID, op string)
	// AllowsModel reports whether the plan unlocks the model id (plan-gating).
	AllowsModel(plan, model string) bool
}

type Service struct {
	db    *db.DB
	auth  *auth.Service
	llm   *llm.Client
	http  *http.Client
	meter UsageMeter
	// blob is the GCS client for generated-media bytes; nil (no GCS_BUCKET)
	// falls back to the legacy Postgres BYTEA column.
	blob *blob.Client
}

func New(d *db.DB, a *auth.Service, l *llm.Client, meter UsageMeter) *Service {
	// Asset downloads hit a direct DashScope OSS URL. netguard.Client gives us a
	// non-redirecting client (defense against SSRF / redirect-to-internal) plus a
	// dial-time Control hook that re-validates the RESOLVED IP (DNS-rebinding
	// defence) — mirrors push.go and connectors/remote.go.
	return &Service{db: d, auth: a, llm: l, meter: meter, blob: blob.FromEnv(), http: netguard.Client(60 * time.Second)}
}

// PurgeUserBlobs best-effort deletes every GCS-backed media object owned by
// userID. Legacy BYTEA assets (gcs_path=”) need no action — they cascade away
// with the media_assets row. Failures are logged, not fatal: an orphaned object
// costs pennies and must not wedge account deletion. nil blob client (no
// GCS_BUCKET) is a no-op.
func (s *Service) PurgeUserBlobs(ctx context.Context, userID string) {
	if s.blob == nil {
		return
	}
	rows, err := s.db.Pool.Query(ctx,
		`SELECT gcs_path FROM media_assets WHERE user_id = $1 AND gcs_path <> ''`, userID)
	if err != nil {
		log.Printf("media: purge query user %s: %v", userID, err)
		return
	}
	var paths []string
	for rows.Next() {
		var p string
		if err := rows.Scan(&p); err == nil && p != "" {
			paths = append(paths, p)
		}
	}
	rows.Close()
	for _, p := range paths {
		if derr := s.blob.Delete(ctx, p); derr != nil {
			log.Printf("media: purge gcs %s (user %s): %v", p, userID, derr)
		}
	}
}

var allowedImageModels = map[string]bool{
	"gpt-image-2":   true, // OpenAI (gpt-image-1); returns base64, stored via data: URI
	"gpt-image-1.5": true, // OpenAI gpt-image-1.5; base64, data: URI
	// xAI Grok Imagine (api.x.ai, OpenAI-compatible; base64 → data: URI).
	"grok-imagine-image":         true,
	"grok-imagine-image-quality": true,
	// Google "Nano Banana" (Gemini image models on Vertex; keyless ADC / WI).
	"gemini-3-pro-image":          true, // Nano Banana Pro
	"gemini-3.1-flash-image":      true, // Nano Banana 2
	"gemini-3.1-flash-lite-image": true, // Nano Banana 2 Lite
	"qwen-image-2.0-pro":          true,
	"qwen-image-3.0-pro":          true,
	"wan2.7-image-pro":            true,
	"z-image-turbo":               true, // Alibaba Z-Image Turbo (sync multimodal-generation)
	// Classic Wan t2i (async text2image; see llm.generateImageAsync).
	// wan2.2-image-plus ("Wan 2.2 Image") and wan2.5-image ("Wan 2.5 Image")
	// were retired from the picker — removed here too so a stale client can't
	// still generate with them. dashScopeImageModelMap keeps their provider
	// routing (back-compat convention), and isVisualModel keeps both ids so a
	// stale/malicious client still can't route either onto the text endpoint.
	"wan2.2-image-flash": true,
	"wan2.1-image":       true,
}
var aspectToImageSize = map[string]string{
	"1:1": "1024*1024", "16:9": "1280*720", "9:16": "720*1280", "4:3": "1024*768", "3:4": "768*1024",
}

func imageSizeForAspect(a string) string {
	if s, ok := aspectToImageSize[a]; ok {
		return s
	}
	return "1024*1024"
}

// publicURL is the browser-usable path for an asset (through the Next proxy).
func publicURL(id string) string { return "/api/backend/api/media/" + id }

// ─── Routes ─────────────────────────────────────────────────────────────────

// Register wires the media routes. genMW is the tools rate-limiter applied to
// the (paid) generation endpoints; serve/list/delete only need auth.
func (s *Service) Register(r chi.Router, genMW func(http.Handler) http.Handler) {
	r.Group(func(gr chi.Router) {
		gr.Use(s.auth.Required)
		gr.Use(genMW)
		gr.Post("/api/generate/image", s.handleGenerateImage)
		// NOTE: video GENERATION (/api/generate/video, /api/generate/video/{taskId})
		// was removed (product decision) — handleSubmitVideo/handlePollVideo are gone.
		// Existing video assets remain fully viewable via /api/media/{id} and the
		// Gallery below; only the ability to CREATE a new one was removed.
		// The Montage editor was removed from every frontend surface, and
		// Cinema Studio's /api/media/concat (ffmpeg scene-clip merge) went the same
		// way when Cinema Studio itself was removed — both were unreachable dead
		// code and a live credit-charging abuse surface once their only caller was
		// gone. handleUpload is retained: it serves generic music/image ingest.
		// Media upload: store a user-provided music/audio/image file → owner-scoped asset.
		gr.Post("/api/generate/video", s.handleSubmitVideo)
		gr.Get("/api/generate/video/{taskId}", s.handlePollVideo)
		// Cinema Studio: concatenate the rendered scene clips into one MP4 (ffmpeg).
		gr.Post("/api/media/concat", s.handleConcat)
		gr.Post("/api/media/upload", s.handleUpload)
	})
	r.Group(func(gr chi.Router) {
		gr.Use(s.auth.Required)
		gr.Get("/api/media", s.handleListGallery)
		gr.Get("/api/media/{id}", s.handleServe)
		// HEAD on the same handler so clients/CDNs can do a cheap freshness probe
		// (validators + 304 logic, no body) without forcing a full GET.
		gr.Method(http.MethodHead, "/api/media/{id}", http.HandlerFunc(s.handleServe))
		gr.Delete("/api/media/{id}", s.handleDelete)
	})
}

type mediaRequest struct {
	Model          string `json:"model"`
	Prompt         string `json:"prompt"`
	NegativePrompt string `json:"negativePrompt"`
	Aspect         string `json:"aspect"`
	Seed           int    `json:"seed"`
	N              int    `json:"n"`
	// Video settings panel (see apps/web/app/lib/models.ts). The frontend sends
	// exactly one of Size (classic Wan t2v) / Resolution (wan2.7/happyhorse),
	// plus Duration in seconds. Empty/0 → backend falls back to the aspect map.
	// Feature tags the asset with the generating feature page (image /
	// presentation / …) so the Library can filter per-surface.
	Feature    string `json:"feature"`
	Size       string `json:"size"`
	Resolution string `json:"resolution"`
	Duration   int    `json:"duration"`
}

// capPromptBytes caps s to at most n bytes while never splitting a UTF-8 rune,
// mirroring api.capForBudget (kept local since it's unexported there). A prompt
// whose nth byte falls mid-rune would otherwise be cut into invalid UTF-8 and
// sent to DashScope/OpenAI + persisted to Postgres.
func capPromptBytes(s string, n int) string {
	if n <= 0 {
		return ""
	}
	if len(s) <= n {
		return s
	}
	cut := s[:n]
	for len(cut) > 0 && !utf8.RuneStart(cut[len(cut)-1]) {
		cut = cut[:len(cut)-1]
	}
	// Drop the final (now partial) lead byte if the rune was cut mid-sequence.
	if r, size := utf8.DecodeLastRuneInString(cut); r == utf8.RuneError && size <= 1 {
		cut = cut[:len(cut)-1]
	}
	return cut
}

func decode(w http.ResponseWriter, r *http.Request) (mediaRequest, bool) {
	var req mediaRequest
	r.Body = http.MaxBytesReader(w, r.Body, 1<<16)
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, 400, map[string]string{"error": "invalid json"})
		return req, false
	}
	req.Prompt = strings.TrimSpace(req.Prompt)
	if req.Prompt == "" {
		writeJSON(w, 400, map[string]string{"error": "prompt required"})
		return req, false
	}
	if len(req.Prompt) > maxMediaPromptBytes {
		req.Prompt = capPromptBytes(req.Prompt, maxMediaPromptBytes)
	}
	req.NegativePrompt = strings.TrimSpace(req.NegativePrompt)
	if len(req.NegativePrompt) > maxMediaPromptBytes {
		req.NegativePrompt = capPromptBytes(req.NegativePrompt, maxMediaPromptBytes)
	}
	if req.Seed < 0 {
		req.Seed = 0
	}
	return req, true
}

func paramsJSON(req mediaRequest) []byte {
	b, _ := json.Marshal(map[string]any{
		"aspect": req.Aspect, "seed": req.Seed, "negativePrompt": req.NegativePrompt, "feature": req.Feature,
	})
	return b
}

// checkQuotaN enforces the per-plan monthly credit cap for media generation,
// scaled to a batch of `units` provider-billed outputs (e.g. handleGenerateImage's
// req.N=1..4). One image "op" that fans out to N
// upstream image generations must consume N × the op's credit weight, otherwise
// N=4 bills the provider four times for a single 8-credit charge (cost/credit
// amplification) AND the flat refund can never reconcile the overcharge. It
// charges the op up to `units` times and returns how many REAL positive ledger
// rows were written (chargedUnits): a fail-open meter path writes none, so a
// later refund stays correctly gated on chargedUnits>0. If the user runs out of
// budget partway through the batch, any units already charged are reversed and
// the whole request is denied with a 402 (all-or-nothing, no partial charge).
func (s *Service) checkQuotaN(w http.ResponseWriter, r *http.Request, op, model string, units int) (ok bool, chargedUnits int) {
	u := auth.FromContext(r.Context())
	if u == nil || s.meter == nil {
		return true, 0
	}
	// Admins get unlimited usage + every model unlocked (owner/staff accounts).
	if u.IsAdmin {
		return true, 0
	}
	// Plan-gating: the chosen image model must be unlocked by the plan.
	if !s.meter.AllowsModel(u.Plan, model) {
		writeJSON(w, http.StatusPaymentRequired, map[string]any{
			"error": "This model isn't included in your plan — upgrade to use it.",
			"code":  "model_locked",
		})
		return false, 0
	}
	if units < 1 {
		units = 1
	}
	for i := 0; i < units; i++ {
		allowed, charged, _ := s.meter.CheckAndCharge(r.Context(), u.ID, u.Plan, op, model)
		if !allowed {
			// Over budget partway through the batch: reverse the units we already
			// charged so a denied request never leaves a partial charge, then 402.
			for j := 0; j < chargedUnits; j++ {
				s.meter.Refund(u.ID, op)
			}
			writeJSON(w, http.StatusPaymentRequired, map[string]any{
				"error": "Monthly usage limit reached for your plan — upgrade to continue.",
				"code":  "quota_exceeded",
			})
			return false, 0
		}
		// charged==false means the meter failed open (no positive row written) — a
		// later refund would insert an unmatched negative row, so only count real ones.
		if charged {
			chargedUnits++
		}
	}
	return true, chargedUnits
}

// refund reverses the credit charged by checkQuotaN when a post-charge failure
// path produces nothing. It is gated on the charged flag captured at charge
// time: a refund is only issued when a real positive charge actually occurred
// (not for admins/nil-meter/anon, and not when the meter failed open without a
// ledger row), preventing an unmatched negative-credit gift.
func (s *Service) refund(u *auth.User, op string, charged bool) {
	if !charged {
		return
	}
	s.refundN(u, op, 1)
}

// refundN reverses `units` real charges recorded by checkQuotaN (the batch
// counterpart of refund). units is the chargedUnits count from checkQuotaN, so a
// fail-open (units==0) or admin/nil-meter request refunds nothing — no unmatched
// negative ledger rows.
func (s *Service) refundN(u *auth.User, op string, units int) {
	if units <= 0 || u == nil || s.meter == nil || u.IsAdmin {
		return
	}
	for i := 0; i < units; i++ {
		s.meter.Refund(u.ID, op)
	}
}

// ─── Image (sync) ─────────────────────────────────────────────────────────

func (s *Service) handleGenerateImage(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	req, ok := decode(w, r)
	if !ok {
		return
	}
	if !allowedImageModels[req.Model] {
		writeJSON(w, 400, map[string]string{"error": "unknown image model"})
		return
	}
	// Resolve the batch size BEFORE charging: req.N=1..4 fans out to N upstream,
	// provider-billed image generations, so the charge must scale by N. Charging
	// once (the old flat op) let N=4 bill the provider four times for a single
	// 8-credit charge (cost/credit amplification) and left the refund unable to
	// reconcile the overcharge.
	n := req.N
	if n < 1 {
		n = 1
	}
	if n > maxBatch {
		n = maxBatch
	}
	ok, charged := s.checkQuotaN(w, r, "image", req.Model, n)
	if !ok {
		return
	}
	urls, err := s.llm.GenerateImage(r.Context(), req.Model, req.Prompt, llm.ImageOptions{
		NegativePrompt: req.NegativePrompt,
		Size:           imageSizeForAspect(req.Aspect),
		Seed:           req.Seed,
		N:              n,
	})
	if err != nil {
		log.Printf("media: image gen (%s) failed: %v", req.Model, err)
		s.refundN(u, "image", charged)
		writeJSON(w, 502, map[string]string{"error": "image generation failed"})
		return
	}
	params := paramsJSON(req)
	out := s.persistImages(r.Context(), u.ID, req.Model, req.Prompt, string(params), urls)
	if len(out) == 0 {
		s.refundN(u, "image", charged)
		writeJSON(w, 502, map[string]string{"error": "image generation failed"})
		return
	}
	// Partial success: the provider (or persistence) produced fewer images than
	// were charged for. Refund the shortfall so the user is billed per delivered
	// image, keeping the charge reconciled with the N-scaled charge above.
	if delivered := len(out); delivered < charged {
		s.refundN(u, "image", charged-delivered)
	}
	writeJSON(w, 200, map[string]any{"images": out, "requested": n})
}

// persistImages turns provider results (data: URIs or fetchable URLs) into
// stored media assets, returning their public serve URLs. Failures on
// individual results are skipped (partial success is fine).
//
// Each url's unit (download/decode → GCS upload → DB insert) is fully
// independent, so for a multi-image request (n=2..4) they run concurrently in
// bounded goroutines instead of serially: wall time drops from sum(units) to
// ~max(unit) while output ordering, partial-success, and error semantics are
// unchanged. Results are written into a fixed-index slice so the final order
// matches the input urls; the same ctx is carried into every goroutine so
// client-disconnect cancellation still propagates. A buffered semaphore caps
// concurrency at maxBatch (=n's own ceiling) to avoid oversubscribing
// download/upload bandwidth.
func (s *Service) persistImages(ctx context.Context, userID, model, prompt, params string, urls []string) []string {
	results := make([]string, len(urls))
	sem := make(chan struct{}, maxBatch)
	var wg sync.WaitGroup
	for i, src := range urls {
		wg.Add(1)
		sem <- struct{}{}
		go func(i int, src string) {
			defer wg.Done()
			defer func() { <-sem }()
			var (
				b    []byte
				mime string
				derr error
			)
			// OpenAI image models hand back a base64 data: URI (no fetchable URL);
			// decode it inline. DashScope returns an aliyuncs CDN URL we download
			// (SSRF-guarded). Routing on the prefix keeps both paths in one unit.
			if strings.HasPrefix(src, "data:") {
				b, mime, derr = decodeDataURI(src, maxAssetBytes)
			} else {
				b, mime, derr = s.download(ctx, src, maxAssetBytes)
			}
			if derr != nil {
				log.Printf("media: fetch generated image failed: %v", derr)
				return
			}
			gcsPath, byteCol := s.storeBlob(ctx, userID, mime, b)
			var id string
			err := s.db.Pool.QueryRow(ctx, `
				INSERT INTO media_assets (user_id, kind, model, prompt, params, status, mime, bytes, size_bytes, gcs_path)
				VALUES ($1, 'image', $2, $3, $4::jsonb, 'ready', $5, $6, $7, $8)
				RETURNING id::text
			`, userID, model, prompt, params, mime, byteCol, len(b), gcsPath).Scan(&id)
			if err != nil {
				log.Printf("media: persist image failed: %v", err)
				// The blob uploaded but its row never landed — drop it so it isn't
				// orphaned in GCS with no media_assets row pointing at it.
				s.deleteBlobBestEffort(gcsPath)
				return
			}
			results[i] = publicURL(id)
		}(i, src)
	}
	wg.Wait()
	// Drop the nils (failed/skipped units) to preserve the original
	// 'partial success is fine' contract while keeping input ordering.
	out := []string{}
	for _, u := range results {
		if u != "" {
			out = append(out, u)
		}
	}
	return out
}

// GenerateStoredImages generates ONE image with the given model and persists
// it as a media asset, returning its public serve URL. Exposed for sibling
// services (the Presentation studio's slide imagery). The caller owns quota
// charging; model must be one of the allowed image models.
func (s *Service) GenerateStoredImages(ctx context.Context, userID, model, prompt, feature string) (string, error) {
	if !allowedImageModels[model] {
		return "", errors.New("unknown image model")
	}
	urls, err := s.llm.GenerateImage(ctx, model, prompt, llm.ImageOptions{Size: imageSizeForAspect("16:9"), N: 1})
	if err != nil {
		return "", err
	}
	params, _ := json.Marshal(map[string]any{"feature": feature, "aspect": "16:9"})
	out := s.persistImages(ctx, userID, model, prompt, string(params), urls)
	if len(out) == 0 {
		return "", errors.New("image persist failed")
	}
	return out[0], nil
}

// storeBlob places an asset's bytes in GCS when configured, returning the
// object key to persist in gcs_path (bytes column stays NULL). On any GCS
// failure, or when GCS is disabled, it falls back to returning the raw bytes
// for the legacy BYTEA column so generation NEVER fails on storage plumbing.
func (s *Service) storeBlob(ctx context.Context, userID, mime string, b []byte) (gcsPath string, byteCol []byte) {
	if s.blob.Enabled() {
		key := "media/" + userID + "/" + uuid.NewString()
		if err := s.blob.Put(ctx, key, mime, b); err == nil {
			return key, nil
		} else {
			log.Printf("media: gcs put failed, falling back to db bytes: %v", err)
		}
	}
	return "", b
}

// deleteBlobBestEffort removes a GCS object that storeBlob uploaded but whose
// recording DB write then failed (or was superseded by a concurrent poll),
// preventing a permanent orphan: the object would otherwise live in the bucket
// with no media_assets row referencing it. No-op for the legacy BYTEA path
// (empty gcsPath — the bytes live in Postgres, nothing to delete). Fire-and-
// forget on a fresh background context (the request ctx may itself be the cause
// of the failure/cancellation) and log-only, so cleanup never blocks or fails
// the response.
func (s *Service) deleteBlobBestEffort(gcsPath string) {
	if gcsPath == "" || !s.blob.Enabled() {
		return
	}
	go func(key string) {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := s.blob.Delete(ctx, key); err != nil {
			log.Printf("media: orphan blob cleanup %s: %v", key, err)
		}
	}(gcsPath)
}

// handleUpload stores a user-provided audio file as an owner-scoped media asset
// (the Montage editor's music track). Audio-only for now.
func (s *Service) handleUpload(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	r.Body = http.MaxBytesReader(w, r.Body, 40<<20) // hard cap the request body (~40 MB)
	if err := r.ParseMultipartForm(32 << 20); err != nil {
		writeJSON(w, 400, map[string]string{"error": "invalid upload"})
		return
	}
	// ParseMultipartForm spills parts above the in-memory budget to temp files;
	// Go does not GC them, so release on handler return (matches decks.go).
	defer func() {
		if r.MultipartForm != nil {
			_ = r.MultipartForm.RemoveAll()
		}
	}()
	file, hdr, err := r.FormFile("file")
	if err != nil {
		writeJSON(w, 400, map[string]string{"error": "no file"})
		return
	}
	defer file.Close()
	raw, err := io.ReadAll(io.LimitReader(file, 40<<20)) // match the 40 MB body cap
	if err != nil || len(raw) == 0 {
		writeJSON(w, 400, map[string]string{"error": "empty file"})
		return
	}
	mimeType := hdr.Header.Get("Content-Type")
	if !strings.HasPrefix(mimeType, "audio/") && !strings.HasPrefix(mimeType, "image/") {
		mimeType = http.DetectContentType(raw)
	}
	// Defense-in-depth: never trust the declared Content-Type to smuggle markup
	// or scripts. Sniff the real bytes — reject anything that sniffs as text
	// (HTML/SVG/JS) and require a declared image to actually sniff as an image
	// (images sniff reliably; audio containers like AAC/M4A may sniff as
	// octet-stream, so we don't force a sniff-match for audio).
	sniffed := http.DetectContentType(raw)
	if strings.HasPrefix(sniffed, "text/") {
		writeJSON(w, 415, map[string]string{"error": "audio or image files only"})
		return
	}
	if strings.HasPrefix(mimeType, "image/") && !strings.HasPrefix(sniffed, "image/") {
		writeJSON(w, 415, map[string]string{"error": "that doesn't look like a valid image"})
		return
	}
	// audio → music track; image → title/overlay PNG. Nothing else.
	kind := ""
	if strings.HasPrefix(mimeType, "audio/") {
		kind = "audio"
	} else if strings.HasPrefix(mimeType, "image/") {
		kind = "image"
	} else {
		writeJSON(w, 415, map[string]string{"error": "audio or image files only"})
		return
	}
	name := capPromptBytes(hdr.Filename, 120) // UTF-8-safe (Arabic/emoji filenames)
	feature := capPromptBytes(strings.TrimSpace(r.FormValue("feature")), 32)
	if feature == "" {
		feature = "montage"
	}
	gcsPath, byteCol := s.storeBlob(r.Context(), u.ID, mimeType, raw)
	params, _ := json.Marshal(map[string]any{"feature": feature, "kind": kind})
	var newID string
	if ierr := s.db.Pool.QueryRow(r.Context(), `
		INSERT INTO media_assets (user_id, kind, model, prompt, params, status, mime, bytes, size_bytes, gcs_path)
		VALUES ($1, $2, 'upload', $3, $4::jsonb, 'ready', $5, $6, $7, $8)
		RETURNING id::text
	`, u.ID, kind, name, string(params), mimeType, byteCol, len(raw), gcsPath).Scan(&newID); ierr != nil {
		log.Printf("media: upload persist: %v", ierr)
		writeJSON(w, 500, map[string]string{"error": "upload failed"})
		return
	}
	writeJSON(w, 200, map[string]any{"id": newID, "url": publicURL(newID), "kind": kind, "name": name})
}

// loadImageBytes loads an owner-scoped image asset's raw bytes (GCS or BYTEA).
func (s *Service) loadImageBytes(ctx context.Context, userID, id string) ([]byte, error) {
	if !looksLikeUUID(id) {
		return nil, errors.New("invalid id")
	}
	var gcsPath string
	var raw []byte
	err := s.db.Pool.QueryRow(ctx, `
		SELECT bytes, gcs_path FROM media_assets
		WHERE id = $1::uuid AND user_id = $2 AND kind = 'image' AND status = 'ready'
		  AND (bytes IS NOT NULL OR gcs_path <> '')
	`, id, userID).Scan(&raw, &gcsPath)
	if err != nil {
		return nil, err
	}
	if gcsPath != "" {
		rc, oerr := s.blob.Open(ctx, gcsPath)
		if oerr != nil {
			return nil, oerr
		}
		defer rc.Close()
		if raw, err = io.ReadAll(rc); err != nil {
			return nil, err
		}
	}
	return raw, nil
}

// loadAudioBytes loads an owner-scoped audio asset's raw bytes (GCS or BYTEA).
func (s *Service) loadAudioBytes(ctx context.Context, userID, id string) ([]byte, error) {
	if !looksLikeUUID(id) {
		return nil, errors.New("invalid id")
	}
	var gcsPath string
	var raw []byte
	err := s.db.Pool.QueryRow(ctx, `
		SELECT bytes, gcs_path FROM media_assets
		WHERE id = $1::uuid AND user_id = $2 AND kind = 'audio' AND status = 'ready'
		  AND (bytes IS NOT NULL OR gcs_path <> '')
	`, id, userID).Scan(&raw, &gcsPath)
	if err != nil {
		return nil, err
	}
	if gcsPath != "" {
		rc, oerr := s.blob.Open(ctx, gcsPath)
		if oerr != nil {
			return nil, oerr
		}
		defer rc.Close()
		if raw, err = io.ReadAll(rc); err != nil {
			return nil, err
		}
	}
	return raw, nil
}

// overlayXY maps a PiP corner preset to ffmpeg overlay x/y expressions (with a
// 20px margin). Expressions contain no comma/colon so they're safe option values.
// overlayXY returns the ffmpeg x/y overlay expressions for a PiP corner. The
// margin is PROPORTIONAL (~3% of the main frame) so it matches the relaxed
// preview CSS (which insets PiP by ~3% of the canvas) instead of a fixed 20px
// gap that drifts visually across canvas sizes. Convention: these expressions
// use the PHYSICAL main_w/main_h corners only — any RTL mirroring of the corner
// is applied upstream in the frontend render payload (it swaps the `pos` value),
// so we must NOT also swap corners here or the flip would cancel out.
func overlayXY(pos string) (string, string) {
	const mx = "round(main_w*0.03)"
	const my = "round(main_h*0.03)"
	switch pos {
	case "tl":
		return mx, my
	case "tr":
		return "main_w-overlay_w-" + mx, my
	case "bl":
		return mx, "main_h-overlay_h-" + my
	case "center":
		return "(main_w-overlay_w)/2", "(main_h-overlay_h)/2"
	}
	return "main_w-overlay_w-" + mx, "main_h-overlay_h-" + my // br (default)
}

// ffFilterFor maps a Montage colour-grade preset to an ffmpeg filter chain
// fragment (leading comma so it inserts into the per-clip chain). "" = none.
// These are tuned to MATCH the CSS preview look in MontageStudio (the preview is
// the source of truth). warm/cool are APPROXIMATE: ffmpeg has no direct sepia/
// hue-rotate equivalent, so they're reconstructed from colorbalance/curves +
// saturation constants that match the CSS exactly.
func ffFilterFor(name string) string {
	switch name {
	case "bw":
		// CSS: grayscale(1) + contrast(1.05). hue=s=0 desaturates; eq contrast matches.
		return ",hue=s=0,eq=contrast=1.05"
	case "warm":
		// APPROXIMATE: CSS sepia/warm tilt. Push reds/yellows up & blues down via
		// colorbalance; saturation=1.18 matches the CSS exactly.
		return ",colorbalance=rs=0.06:rm=0.05:gh=0.02:bs=-0.06:bm=-0.05,eq=saturation=1.18"
	case "cool":
		// APPROXIMATE: CSS cool/blue tilt. Push blues up & reds down via colorbalance;
		// saturation=1.08 matches the CSS exactly.
		return ",colorbalance=bs=0.06:bm=0.05:rs=-0.05:rm=-0.04,eq=saturation=1.08"
	case "vivid":
		// CSS: saturate(1.45) + contrast(1.1).
		return ",eq=saturation=1.45:contrast=1.1"
	case "cine":
		// CSS: contrast(1.12) + saturate(0.92) + brightness(~0.97). eq brightness is
		// additive (-0.03 ≈ ×0.97) and tracks the CSS better than gamma=0.96.
		return ",eq=contrast=1.12:saturation=0.92:brightness=-0.03"
	}
	return ""
}

// ─── Serve + gallery ──────────────────────────────────────────────────────

func (s *Service) handleServe(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	id := chi.URLParam(r, "id")
	if !looksLikeUUID(id) {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	var mime, gcsPath string
	var bytes []byte
	var createdAt time.Time
	err := s.db.Pool.QueryRow(r.Context(), `
		SELECT COALESCE(mime, 'application/octet-stream'), bytes, gcs_path, created_at
		FROM media_assets WHERE id = $1::uuid AND user_id = $2 AND (bytes IS NOT NULL OR gcs_path <> '')
	`, id, u.ID).Scan(&mime, &bytes, &gcsPath, &createdAt)
	if errors.Is(err, pgx.ErrNoRows) {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	if err != nil {
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	smime := safeMediaMime(mime)
	w.Header().Set("Content-Type", smime)
	// Generated media is keyed by an immutable UUID and its bytes never change,
	// so the URL is safe to cache for a year as `immutable`. A strong ETag
	// (derived from the stable id) + Last-Modified (created_at) give a cheap
	// conditional-request path so even a forced reload past the freshness window
	// resolves to a 304 instead of re-streaming the whole (possibly multi-MB)
	// blob through the proxy. `private` is kept (per-user auth).
	etag := "\"" + id + "\""
	w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
	w.Header().Set("ETag", etag)
	w.Header().Set("Last-Modified", createdAt.UTC().Format(http.TimeFormat))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	// Default to inline (previews). ?download=1 forces a Save-as with a correct
	// extension derived from the stored mime, independent of the client `download`
	// attribute (which is ignored cross-origin / on Save-as / new-tab opens).
	if r.URL.Query().Get("download") != "" {
		w.Header().Set("Content-Disposition", "attachment; filename=\""+id+extForMime(smime)+"\"")
	} else {
		w.Header().Set("Content-Disposition", "inline")
	}
	// Conditional request short-circuit: when the client already holds the asset
	// (matching If-None-Match, or an If-Modified-Since at/after created_at), reply
	// 304 BEFORE opening GCS / writing any bytes. Content is immutable so a match
	// is always current. This also covers HEAD freshness probes.
	if inm := r.Header.Get("If-None-Match"); inm != "" {
		if etagMatches(inm, etag) {
			w.WriteHeader(http.StatusNotModified)
			return
		}
	} else if ims := r.Header.Get("If-Modified-Since"); ims != "" {
		if t, perr := http.ParseTime(ims); perr == nil && !createdAt.Truncate(time.Second).After(t) {
			w.WriteHeader(http.StatusNotModified)
			return
		}
	}
	// HEAD: headers (including validators) are set above; no body. Pairs with the
	// ETag/Last-Modified addition so a HEAD is a cheap freshness check without a
	// full GET. Returns here before any GCS open / BYTEA write.
	if r.Method == http.MethodHead {
		return
	}
	// New assets stream from GCS (gcs_path set); legacy rows still serve
	// straight from the BYTEA column. Same URL either way.
	if gcsPath != "" {
		rc, oerr := s.blob.Open(r.Context(), gcsPath)
		if oerr != nil {
			log.Printf("media: gcs open %s: %v", gcsPath, oerr)
			// The immutable 1-year Cache-Control + ETag were staged above for the
			// success path. A transient GCS 502 must NOT be cached for a year (that
			// would pin the broken asset URL until the cache expires), so strip the
			// freshness headers before writing the error.
			w.Header().Del("Cache-Control")
			w.Header().Del("ETag")
			w.Header().Del("Last-Modified")
			http.Error(w, "storage unavailable", http.StatusBadGateway)
			return
		}
		defer rc.Close()
		_, _ = io.Copy(w, rc)
		return
	}
	_, _ = w.Write(bytes)
}

// safeMediaMime restricts a stored MIME to the image/* and video/* families the
// media service actually produces. A MIME taken verbatim from an external
// provider (OpenAI data: URI / DashScope Content-Type) that claimed e.g.
// text/html would otherwise be served same-origin from /api/media/{id} with
// nosniff → stored XSS. Anything outside image/* and video/* (or with odd
// characters) collapses to application/octet-stream.
func safeMediaMime(mime string) string {
	mime = strings.ToLower(strings.TrimSpace(mime))
	if i := strings.IndexByte(mime, ';'); i >= 0 {
		mime = strings.TrimSpace(mime[:i])
	}
	if !strings.HasPrefix(mime, "image/") && !strings.HasPrefix(mime, "video/") && !strings.HasPrefix(mime, "audio/") {
		return "application/octet-stream"
	}
	if len(mime) > 100 {
		return "application/octet-stream"
	}
	for _, r := range mime {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r == '/' || r == '+' || r == '-' || r == '.' {
			continue
		}
		return "application/octet-stream"
	}
	return mime
}

// extForMime returns a leading-dot file extension for a sanitized media mime,
// used to give downloads a sensible Save-as filename. Falls back to ".bin".
func extForMime(mime string) string {
	switch mime {
	case "video/mp4":
		return ".mp4"
	case "video/webm":
		return ".webm"
	case "image/png":
		return ".png"
	case "image/jpeg":
		return ".jpg"
	case "image/webp":
		return ".webp"
	case "image/gif":
		return ".gif"
	case "audio/mpeg":
		return ".mp3"
	case "audio/wav", "audio/x-wav":
		return ".wav"
	case "audio/mp4", "audio/aac":
		return ".m4a"
	}
	if i := strings.IndexByte(mime, '/'); i >= 0 && i < len(mime)-1 {
		sub := mime[i+1:]
		if len(sub) <= 5 {
			ok := true
			for _, c := range sub {
				if !((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')) {
					ok = false
					break
				}
			}
			if ok {
				return "." + sub
			}
		}
	}
	return ".bin"
}

type galleryItem struct {
	ID        string `json:"id"`
	URL       string `json:"url"`
	Kind      string `json:"kind"`
	Model     string `json:"model"`
	Prompt    string `json:"prompt"`
	Feature   string `json:"feature,omitempty"`
	CreatedAt string `json:"createdAt"`
}

func (s *Service) handleListGallery(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	// Optional ?feature= filters server-side so the LIMIT applies WITHIN the
	// requested surface (e.g. image), instead of the cap being consumed by other
	// features' newer rows and leaving the per-feature library short or empty.
	feature := capPromptBytes(strings.TrimSpace(r.URL.Query().Get("feature")), 32)
	rows, err := s.db.Pool.Query(r.Context(), `
		SELECT id::text, kind, model, COALESCE(prompt, ''), COALESCE(params->>'feature', ''), created_at
		FROM media_assets
		WHERE user_id = $1 AND status = 'ready'
		  AND ($2 = '' OR COALESCE(params->>'feature', '') = $2)
		ORDER BY created_at DESC LIMIT 120
	`, u.ID, feature)
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "internal error"})
		return
	}
	defer rows.Close()
	out := []galleryItem{}
	for rows.Next() {
		var it galleryItem
		var created time.Time
		if err := rows.Scan(&it.ID, &it.Kind, &it.Model, &it.Prompt, &it.Feature, &created); err != nil {
			writeJSON(w, 500, map[string]string{"error": "internal error"})
			return
		}
		it.URL = publicURL(it.ID)
		it.CreatedAt = created.UTC().Format(time.RFC3339)
		out = append(out, it)
	}
	writeJSON(w, 200, out)
}

func (s *Service) handleDelete(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	id := chi.URLParam(r, "id")
	if !looksLikeUUID(id) {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	var gcsPath string
	err := s.db.Pool.QueryRow(r.Context(),
		`DELETE FROM media_assets WHERE id = $1::uuid AND user_id = $2 RETURNING gcs_path`, id, u.ID).Scan(&gcsPath)
	if errors.Is(err, pgx.ErrNoRows) {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	if err != nil {
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	if gcsPath != "" {
		// Best-effort: an orphaned object only costs pennies; the row is gone.
		if derr := s.blob.Delete(r.Context(), gcsPath); derr != nil {
			log.Printf("media: gcs delete %s: %v", gcsPath, derr)
		}
	}
	w.WriteHeader(http.StatusNoContent)
}

// ─── Helpers ──────────────────────────────────────────────────────────────

// isAliyuncsHost reports whether h is the aliyuncs.com domain or a subdomain of
// it. A real domain match (exact host or a dot-prefixed suffix) — so a hostile
// host like "evil-aliyuncs.com" or "aliyuncs.com.attacker.test" is rejected,
// unlike a naive "ends-with aliyuncs.com" check.
func isAliyuncsHost(h string) bool {
	h = strings.ToLower(h)
	return h == "aliyuncs.com" || strings.HasSuffix(h, ".aliyuncs.com")
}

// download fetches a generated asset's bytes from the (short-lived) upstream
// URL, capped (maxBytes) so a single asset can't blow memory. The only
// remaining caller passes maxAssetBytes (images).
func (s *Service) download(ctx context.Context, rawURL string, maxBytes int) ([]byte, string, error) {
	// The TTS endpoints return PLAIN-HTTP OSS links (validated live:
	// dashscope-result-{sgp,bj}.oss-*.aliyuncs.com) — upgrade those to https
	// before the guard below; OSS serves the same signed URL over TLS.
	if u, perr := neturl.Parse(rawURL); perr == nil && u.Scheme == "http" && isAliyuncsHost(u.Hostname()) {
		u.Scheme = "https"
		rawURL = u.String()
	}
	// SSRF guard: only fetch https DashScope OSS URLs. The URL comes from the
	// upstream response, but validating defends against a manipulated/poisoned
	// response pointing the server-side fetch at an internal address.
	if u, perr := neturl.Parse(rawURL); perr != nil || u.Scheme != "https" || !isAliyuncsHost(u.Hostname()) {
		return nil, "", errors.New("refusing to fetch non-DashScope asset URL")
	}
	req, err := http.NewRequestWithContext(ctx, "GET", rawURL, nil)
	if err != nil {
		return nil, "", err
	}
	res, err := s.http.Do(req)
	if err != nil {
		return nil, "", err
	}
	defer res.Body.Close()
	if res.StatusCode >= 400 {
		return nil, "", fmt.Errorf("download: %s", res.Status)
	}
	b, err := io.ReadAll(io.LimitReader(res.Body, int64(maxBytes)+1))
	if err != nil {
		return nil, "", err
	}
	if len(b) > maxBytes {
		return nil, "", errors.New("asset too large")
	}
	mime := res.Header.Get("Content-Type")
	if mime == "" {
		mime = "application/octet-stream"
	}
	return b, mime, nil
}

// decodeDataURI decodes a base64 "data:<mime>;base64,<payload>" URI (produced
// by the OpenAI image path) into raw bytes + mime, enforcing the same size cap
// as download(). No network fetch, so no SSRF surface.
func decodeDataURI(s string, maxBytes int) ([]byte, string, error) {
	if !strings.HasPrefix(s, "data:") {
		return nil, "", errors.New("not a data uri")
	}
	comma := strings.IndexByte(s, ',')
	if comma < 0 {
		return nil, "", errors.New("malformed data uri")
	}
	meta := s[len("data:"):comma] // e.g. "image/png;base64"
	mime := "image/png"
	if i := strings.IndexByte(meta, ';'); i >= 0 {
		if m := strings.TrimSpace(meta[:i]); m != "" {
			mime = m
		}
	} else if m := strings.TrimSpace(meta); m != "" {
		mime = m
	}
	b, err := base64.StdEncoding.DecodeString(s[comma+1:])
	if err != nil {
		return nil, "", fmt.Errorf("data uri base64: %w", err)
	}
	if len(b) > maxBytes {
		return nil, "", errors.New("asset too large")
	}
	return b, mime, nil
}

// etagMatches reports whether an If-None-Match header value matches our strong
// ETag. Handles the `*` wildcard and a comma-separated list, and tolerates a
// `W/` weak prefix on the inbound tags (we compare on the opaque tag value).
func etagMatches(inm, etag string) bool {
	inm = strings.TrimSpace(inm)
	if inm == "*" {
		return true
	}
	for _, part := range strings.Split(inm, ",") {
		t := strings.TrimSpace(part)
		t = strings.TrimPrefix(t, "W/")
		if t == etag {
			return true
		}
	}
	return false
}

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

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func videoSizeForAspect(a string) string {
	if a == "9:16" {
		return "720*1280"
	}
	return "1280*720"
}

func (s *Service) handleSubmitVideo(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	req, ok := decode(w, r)
	if !ok {
		return
	}
	if !allowedVideoModels[req.Model] {
		writeJSON(w, 400, map[string]string{"error": "unknown video model"})
		return
	}
	// Whitelist resolution/size/aspect so a tampered or buggy client can't
	// forward an invalid combo to the provider (which returns an opaque 400).
	// Anything outside the known sets is dropped → the aspect-map fallback below
	// picks a valid size, or (for Veo) submitVeoVideo's own default kicks in.
	if req.Resolution != "" && !allowedVideoResolutions[req.Resolution] {
		req.Resolution = ""
	}
	if req.Size != "" && !allowedVideoSizes[req.Size] {
		req.Size = ""
	}
	if req.Aspect != "" && !allowedVideoAspects[req.Aspect] {
		req.Aspect = ""
	}
	ok, charged := s.checkQuota(w, r, "video", req.Model)
	if !ok {
		return
	}
	opts := llm.VideoOptions{Size: req.Size, Resolution: req.Resolution, Duration: req.Duration, Aspect: req.Aspect}
	// Backwards-compat: an old client that sent only `aspect` (no size/resolution)
	// still gets a size from the aspect map.
	if opts.Size == "" && opts.Resolution == "" {
		opts.Size = videoSizeForAspect(req.Aspect)
	}
	// Gemini Omni Flash is a SYNCHRONOUS Vertex call (generateContent), not an
	// async submit+poll job like every other video model here — there is no
	// external task id to hand back. We fake the same contract: mint a row id
	// up front, return it immediately as the "taskId", and run the actual
	// (possibly multi-minute) generation in the background, writing the result
	// straight into media_assets. handlePollVideo already checks status='ready'
	// in the DB before ever calling the provider (see below), so any pod can
	// answer the poll regardless of which pod's goroutine is doing the work —
	// the DB row, not process memory, is the source of truth across replicas.
	if req.Model == "gemini-omni-flash" {
		rowID := uuid.NewString()
		params := map[string]any{
			"aspect": req.Aspect, "seed": req.Seed, "negativePrompt": req.NegativePrompt,
			"feature": req.Feature, "charged": charged,
		}
		paramsB, _ := json.Marshal(params)
		if _, ierr := s.db.Pool.Exec(r.Context(), `
			INSERT INTO media_assets (id, user_id, kind, model, prompt, params, task_id, status)
			VALUES ($1::uuid, $2, 'video', $3, $4, $5::jsonb, $1, 'pending')
		`, rowID, u.ID, req.Model, req.Prompt, string(paramsB)); ierr != nil {
			log.Printf("media: bind gemini-omni-flash task (%s) failed: %v", rowID, ierr)
			s.refund(u, "video", charged)
			writeJSON(w, 500, map[string]string{"error": "video generation failed"})
			return
		}
		go func(rowID, prompt string, opts llm.VideoOptions, owner *auth.User, charged bool) {
			// This goroutine is detached from chi's request goroutine, so
			// middleware.Recoverer does not cover it — an unrecovered panic here
			// (provider decode, storeBlob, DB Exec) would crash the whole process.
			// Contain it: log, mark the row failed and refund the charge.
			defer func() {
				if rec := recover(); rec != nil {
					log.Printf("media: gemini-omni-flash video job %s panic: %v", rowID, rec)
					if s.terminalizeVideo(rowID) {
						s.refund(owner, "video", charged)
					}
				}
			}()
			// Detached from the request context (which ends the moment this handler
			// returns) with its own generous ceiling — well under the 20-min reaper
			// in handlePollVideo so a genuinely stuck generation still gets caught.
			ctx, cancel := context.WithTimeout(context.Background(), 8*time.Minute)
			defer cancel()
			videoBytes, mime, gerr := s.llm.GenerateOmniVideo(ctx, prompt, opts)
			if gerr != nil {
				log.Printf("media: gemini-omni-flash generate (%s) failed: %v", rowID, gerr)
				if s.terminalizeVideo(rowID) {
					s.refund(owner, "video", charged)
				}
				return
			}
			gcsPath, byteCol := s.storeBlob(ctx, owner.ID, mime, videoBytes)
			if _, uerr := s.db.Pool.Exec(ctx, `
				UPDATE media_assets SET bytes = $1, mime = $2, size_bytes = $3, status = 'ready', gcs_path = $5
				WHERE id = $4::uuid
			`, byteCol, mime, len(videoBytes), rowID, gcsPath); uerr != nil {
				log.Printf("media: persist gemini-omni-flash video (%s) failed: %v", rowID, uerr)
				if s.terminalizeVideo(rowID) {
					s.refund(owner, "video", charged)
				}
			}
		}(rowID, req.Prompt, opts, u, charged)
		writeJSON(w, 200, map[string]string{"taskId": rowID})
		return
	}
	taskID, err := s.llm.SubmitVideo(r.Context(), req.Model, req.Prompt, opts)
	if err != nil && opts.ImageURL != "" {
		// Image-to-video submit failed (e.g. the provider rejected the seed image,
		// the base64 data URI, or the i2v model code). Fall back to plain
		// text-to-video so the clip is still produced rather than lost + refunded.
		log.Printf("media: i2v submit (%s) failed, retrying as text-to-video: %v", req.Model, err)
		opts.ImageURL = ""
		taskID, err = s.llm.SubmitVideo(r.Context(), req.Model, req.Prompt, opts)
	}
	if err != nil {
		log.Printf("media: video submit (%s) failed: %v", req.Model, err)
		s.refund(u, "video", charged)
		writeJSON(w, 502, map[string]string{"error": "video generation failed"})
		return
	}
	// Persist whether a real charge occurred on the row so the (possibly later /
	// out-of-band) poll terminalization can refund correctly without re-deriving
	// the meter state.
	params := map[string]any{
		"aspect": req.Aspect, "seed": req.Seed, "negativePrompt": req.NegativePrompt,
		"feature": req.Feature, "charged": charged,
	}
	paramsB, _ := json.Marshal(params)
	// Bind the task to its owner so PollVideo can authorize by (task_id, user).
	// If this fails the task is unpollable, so surface an error rather than
	// returning a taskId that can never resolve (orphaned billed job).
	if _, ierr := s.db.Pool.Exec(r.Context(), `
		INSERT INTO media_assets (user_id, kind, model, prompt, params, task_id, status)
		VALUES ($1, 'video', $2, $3, $4::jsonb, $5, 'pending')
	`, u.ID, req.Model, req.Prompt, string(paramsB), taskID); ierr != nil {
		log.Printf("media: bind video task (%s) failed: %v", taskID, ierr)
		s.refund(u, "video", charged)
		writeJSON(w, 500, map[string]string{"error": "video generation failed"})
		return
	}
	writeJSON(w, 200, map[string]string{"taskId": taskID})
}

func (s *Service) handlePollVideo(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	taskID := chi.URLParam(r, "taskId")
	if taskID == "" {
		writeJSON(w, 400, map[string]string{"error": "task id required"})
		return
	}
	// Ownership gate — only the user who submitted the task can poll it.
	var id, status, model string
	var charged bool
	var createdAt time.Time
	err := s.db.Pool.QueryRow(r.Context(), `
		SELECT id::text, status, model, COALESCE((params->>'charged')::bool, false), created_at
		FROM media_assets
		WHERE task_id = $1 AND user_id = $2 AND kind = 'video'
	`, taskID, u.ID).Scan(&id, &status, &model, &charged, &createdAt)
	if errors.Is(err, pgx.ErrNoRows) {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "internal error"})
		return
	}
	if status == "ready" {
		writeJSON(w, 200, map[string]string{"status": "SUCCEEDED", "url": publicURL(id)})
		return
	}
	if status == "failed" {
		writeJSON(w, 200, map[string]string{"status": "FAILED"})
		return
	}
	// Gemini Omni Flash has no external task to poll (see handleSubmitVideo) —
	// its own background goroutine is the ONLY thing that ever flips this row to
	// ready/failed. Report RUNNING directly rather than calling s.llm.PollVideo,
	// which would try (and fail) to poll a provider task id that was never real.
	if model == "gemini-omni-flash" {
		if time.Since(createdAt) > maxVideoTaskAge {
			if s.terminalizeVideo(id) {
				s.refund(u, "video", charged)
			}
			log.Printf("media: gemini-omni-flash task %s stuck past ceiling, terminalized", taskID)
			writeJSON(w, 200, map[string]string{"status": "FAILED"})
			return
		}
		writeJSON(w, 200, map[string]string{"status": "RUNNING"})
		return
	}
	task, err := s.llm.PollVideo(r.Context(), model, taskID)
	if err != nil {
		log.Printf("media: video poll (%s) failed: %v", taskID, err)
		writeJSON(w, 502, map[string]string{"error": "video status check failed"})
		return
	}
	// Server-side reaper: a task stuck in PENDING/RUNNING past a hard ceiling is
	// terminalized + refunded here so the row never lingers 'pending' forever and
	// the charge is reversed even if upstream never reaches a terminal state.
	if (task.Status == "RUNNING" || task.Status == "PENDING" || task.Status == "") &&
		time.Since(createdAt) > maxVideoTaskAge {
		if s.terminalizeVideo(id) {
			s.refund(u, "video", charged)
		}
		log.Printf("media: video task %s stuck %s past ceiling, terminalized", taskID, task.Status)
		writeJSON(w, 200, map[string]string{"status": "FAILED"})
		return
	}
	switch task.Status {
	case "SUCCEEDED":
		// DashScope can report SUCCEEDED before video_url populates (status and
		// URL are mapped from independent JSON fields). Treat an empty URL as
		// still-running so the client keeps polling — don't attempt a download
		// (which the SSRF guard would reject) and don't terminalize the row.
		if task.URL == "" {
			writeJSON(w, 200, map[string]string{"status": "RUNNING"})
			return
		}
		// Veo hands back the finished clip inline as a "data:video/...;base64,…"
		// URI (see pollVeoVideo) — decode it locally instead of an HTTP fetch,
		// mirroring the existing OpenAI-image data: URI branch below in this file.
		var b []byte
		var mime string
		var derr error
		if strings.HasPrefix(task.URL, "data:") {
			b, mime, derr = decodeDataURI(task.URL, maxVideoAssetBytes)
		} else {
			b, mime, derr = s.download(r.Context(), task.URL, maxVideoAssetBytes)
		}
		if derr != nil {
			// A non-empty URL that we still can't fetch (e.g. non-aliyuncs host)
			// is terminal — mark the row failed and refund so the client stops
			// polling forever and the charge is reversed (status only ever
			// flips in the FAILED branch otherwise).
			log.Printf("media: download generated video failed: %v", derr)
			if s.terminalizeVideo(id) {
				s.refund(u, "video", charged)
			}
			writeJSON(w, 502, map[string]string{"error": "video fetch failed"})
			return
		}
		gcsPath, byteCol := s.storeBlob(r.Context(), u.ID, mime, b)
		// Guard the success UPDATE on status='pending' so only ONE poll wins the
		// pending→ready transition. Without the guard, two concurrent polls each
		// storeBlob the clip into a DISTINCT gcs key and both UPDATE the row, so the
		// row ends up pointing at the second key and the first blob is orphaned in
		// GCS forever. RowsAffected()==0 means another poll already finalized the
		// row → best-effort delete THIS poll's now-orphaned upload and report the
		// winner's result.
		tag, uerr := s.db.Pool.Exec(r.Context(), `
			UPDATE media_assets SET bytes = $1, mime = $2, size_bytes = $3, status = 'ready', gcs_path = $5
			WHERE id = $4::uuid AND status = 'pending'
		`, byteCol, mime, len(b), id, gcsPath)
		if uerr == nil && tag.RowsAffected() == 0 {
			// Another concurrent poll already finalized this row; drop our dup blob.
			s.deleteBlobBestEffort(gcsPath)
			writeJSON(w, 200, map[string]string{"status": "SUCCEEDED", "url": publicURL(id)})
			return
		}
		if uerr != nil {
			log.Printf("media: persist video failed: %v", uerr)
			// Our upload never got recorded on the row (UPDATE errored) — drop it so
			// the failed write doesn't strand an orphan blob in GCS.
			s.deleteBlobBestEffort(gcsPath)
			// Terminalize + refund so the row doesn't stay 'pending' forever
			// (which loops the client into endless re-poll/re-download) and the
			// charge is reversed. terminalizeVideo uses a fresh background context
			// (the request context may itself be the cause of the failure) and is
			// atomic+idempotent, so concurrent polls can't double-refund.
			if s.terminalizeVideo(id) {
				s.refund(u, "video", charged)
			}
			writeJSON(w, 500, map[string]string{"error": "internal error"})
			return
		}
		writeJSON(w, 200, map[string]string{"status": "SUCCEEDED", "url": publicURL(id)})
	case "FAILED":
		// Atomic+idempotent terminalize: only the poll that actually flips the row
		// pending→failed refunds, so two concurrent polls can't both refund.
		if s.terminalizeVideo(id) {
			s.refund(u, "video", charged)
		}
		writeJSON(w, 200, map[string]string{"status": "FAILED"})
	default:
		writeJSON(w, 200, map[string]string{"status": task.Status})
	}
}

// terminalizeVideo atomically flips a pending video row to 'failed' and reports
// whether THIS call performed the transition (RowsAffected==1). The status guard
// (WHERE status='pending') makes terminalization idempotent: under concurrent
// polls of the same task, exactly one caller gets true, so refunds gated on the
// return value fire exactly once per charge. Uses a fresh background context so
// the bookkeeping completes even if the request was cancelled.
func (s *Service) terminalizeVideo(id string) bool {
	bg, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	tag, err := s.db.Pool.Exec(bg,
		`UPDATE media_assets SET status = 'failed' WHERE id = $1::uuid AND status = 'pending'`, id)
	if err != nil {
		log.Printf("media: terminalize video %s: %v", id, err)
		return false
	}
	return tag.RowsAffected() == 1
}

// handleConcat stitches a Cinema Studio film's scene clips into one MP4 via
// ffmpeg, persists it as a new media asset, and returns its URL. The clips were
// already paid for, so this assembly isn't separately metered. Best-effort: on
// any failure the frontend keeps the seamless sequential player.
func (s *Service) handleConcat(w http.ResponseWriter, r *http.Request) {
	u := auth.FromContext(r.Context())
	var body struct {
		ClipIDs []string `json:"clipIds"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 8192)).Decode(&body); err != nil {
		writeJSON(w, 400, map[string]string{"error": "invalid json"})
		return
	}
	if len(body.ClipIDs) < 2 || len(body.ClipIDs) > 12 {
		writeJSON(w, 400, map[string]string{"error": "need 2-12 clips"})
		return
	}
	// Meter + charge BEFORE acquiring the ffmpeg slot (mirrors handleGenerateImage /
	// handleSubmitVideo): an ffmpeg concat is expensive compute, so a merge must
	// consume plan credits. checkQuota writes the 402 on over-budget and FAILS OPEN
	// on any DB error (the duration/byte caps bound abuse in that case). Every early
	// exit after this point refunds via s.refund gated on `charged`.
	ok, charged := s.checkQuota(w, r, "video_concat", "")
	if !ok {
		return
	}
	select {
	case ffmpegSem <- struct{}{}:
		defer func() { <-ffmpegSem }()
	default:
		s.refund(u, "video_concat", charged)
		writeJSON(w, 429, map[string]string{"error": "render queue is busy, try again in a moment"})
		return
	}
	dir, err := os.MkdirTemp("", "cinema-concat-")
	if err != nil {
		log.Printf("media: concat tmp: %v", err)
		s.refund(u, "video_concat", charged)
		writeJSON(w, 500, map[string]string{"error": "merge failed"})
		return
	}
	defer os.RemoveAll(dir)

	// Common canvas all clips are scaled+padded onto (16:9 720p). DashScope can
	// return scenes at differing resolutions/SAR (model/resolution switched between
	// generations), so we normalise every input rather than relying on the concat
	// DEMUXER (which requires identical width/height/timebase). Mirrors the montage
	// render path.
	const cw, ch = 1280, 720
	args := []string{"-y", "-protocol_whitelist", "file"}
	var segs []string
	totalBytes := 0
	valid := 0
	skipped := 0
	var clipHasAudio []bool         // per valid clip: carries a decodable audio stream
	var clipDur []float64           // per valid clip: duration (s), for silence synthesis
	const maxTotalBytes = 320 << 20 // cap aggregate clip bytes (~320 MB) to avoid OOM
	for _, id := range body.ClipIDs {
		raw, lerr := s.loadVideoBytes(r.Context(), u.ID, id)
		if lerr != nil {
			// Best-effort: a single deleted/unreachable scene clip shouldn't kill the
			// whole export. Skip it and keep going; only fail if too few remain.
			log.Printf("media: concat skip clip %s: %v", id, lerr)
			skipped++
			continue
		}
		totalBytes += len(raw)
		if totalBytes > maxTotalBytes {
			s.refund(u, "video_concat", charged)
			writeJSON(w, 413, map[string]string{"error": "clips are too large to merge together"})
			return
		}
		fp := filepath.Join(dir, fmt.Sprintf("clip%d.mp4", valid))
		if werr := os.WriteFile(fp, raw, 0o600); werr != nil {
			s.refund(u, "video_concat", charged)
			writeJSON(w, 500, map[string]string{"error": "merge failed"})
			return
		}
		args = append(args, "-i", fp)
		// Scale+pad onto the canvas, normalise SAR/fps/pixel-format so the concat
		// filter accepts heterogeneous inputs.
		segs = append(segs, fmt.Sprintf(
			"[%d:v]scale=%d:%d:force_original_aspect_ratio=decrease,pad=%d:%d:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p[v%d]",
			valid, cw, ch, cw, ch, valid))
		// Probe each clip's audio presence AND duration. Both are needed so the
		// audio graph can emit exactly one segment per valid clip in video order —
		// real audio where present, synthesised silence of matching length where
		// absent — keeping [outa] aligned with [outv] (feeding a missing [i:a] to a
		// filter would also abort the whole run).
		clipHasAudio = append(clipHasAudio, audioStreamPresent(r.Context(), fp))
		clipDur = append(clipDur, videoDurationSeconds(r.Context(), fp))
		valid++
	}
	if valid < 2 {
		s.refund(u, "video_concat", charged)
		writeJSON(w, 422, map[string]any{"error": "not enough clips could be loaded to merge", "skipped": skipped})
		return
	}
	var fc strings.Builder
	for i := 0; i < valid; i++ {
		fc.WriteString(fmt.Sprintf("[v%d]", i))
	}
	fc.WriteString(fmt.Sprintf("concat=n=%d:v=1:a=0[outv]", valid))
	segs = append(segs, fc.String())

	// Preserve each clip's OWN audio while keeping [outa] perfectly aligned with
	// [outv]: emit EXACTLY `valid` audio segments in the SAME order as the video
	// segments. A clip that carries audio is normalised to a common format; a clip
	// WITHOUT audio gets a synthesised silent segment (anullsrc) trimmed to that
	// clip's own duration, added as an extra lavfi input AFTER the file inputs.
	// Previously only audio-bearing clips were mapped, so a gap in the middle made
	// [outa] shorter than [outv] and every scene after the gap played over the
	// WRONG clip's audio (desync). If NO clip has any audio the output stays silent
	// (-an), matching the prior behavior for silent films.
	realAudio := 0
	for _, h := range clipHasAudio {
		if h {
			realAudio++
		}
	}
	hasConcatAudio := realAudio > 0
	if hasConcatAudio {
		var alabels []string
		// lavfi silence inputs are appended after the `valid` file inputs (indices
		// 0..valid-1), so the first synthesised input takes index `valid`.
		silenceInput := valid
		for i := 0; i < valid; i++ {
			lbl := fmt.Sprintf("[ca%d]", i)
			if clipHasAudio[i] {
				segs = append(segs, fmt.Sprintf(
					"[%d:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo%s", i, lbl))
			} else {
				dur := clipDur[i]
				if dur <= 0 {
					dur = 5 // ffprobe couldn't read a duration → safe default clip length
				}
				args = append(args, "-f", "lavfi", "-t", strconv.FormatFloat(dur, 'f', 3, 64),
					"-i", "anullsrc=channel_layout=stereo:sample_rate=48000")
				segs = append(segs, fmt.Sprintf(
					"[%d:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo%s", silenceInput, lbl))
				silenceInput++
			}
			alabels = append(alabels, lbl)
		}
		if len(alabels) == 1 {
			segs = append(segs, alabels[0]+"anull[outa]")
		} else {
			var ac strings.Builder
			for _, l := range alabels {
				ac.WriteString(l)
			}
			ac.WriteString(fmt.Sprintf("concat=n=%d:v=0:a=1[outa]", len(alabels)))
			segs = append(segs, ac.String())
		}
	}
	outPath := filepath.Join(dir, "film.mp4")

	// Decouple the encode deadline from the request: an established merge should
	// finish + persist even if the client navigates away (the artifact is then
	// re-fetchable by asset id), rather than being killed mid-encode.
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Minute)
	defer cancel()
	// Concat FILTER (not the demuxer) so mixed-resolution/SAR clips merge reliably.
	// faststart → instant web playback. Clip audio is preserved when any clip has an
	// audio stream ([outa]); otherwise the output is silent (-an).
	if hasConcatAudio {
		args = append(args,
			"-filter_complex", strings.Join(segs, ";"), "-map", "[outv]", "-map", "[outa]",
			"-c:v", "libx264", "-preset", "veryfast", "-threads", ffmpegThreads, "-pix_fmt", "yuv420p",
			"-c:a", "aac", "-b:a", "192k",
			"-movflags", "+faststart", outPath)
	} else {
		args = append(args,
			"-filter_complex", strings.Join(segs, ";"), "-map", "[outv]",
			"-c:v", "libx264", "-preset", "veryfast", "-threads", ffmpegThreads, "-pix_fmt", "yuv420p",
			"-movflags", "+faststart", "-an", outPath)
	}
	cmd := exec.CommandContext(ctx, ffmpegBin, args...)
	if cout, cerr := cmd.CombinedOutput(); cerr != nil {
		if errors.Is(cerr, exec.ErrNotFound) {
			log.Printf("media: concat ffmpeg binary missing at %q: %v", ffmpegBin, cerr)
			s.refund(u, "video_concat", charged)
			writeJSON(w, 503, map[string]string{"error": "video rendering is temporarily unavailable"})
			return
		}
		tail := cout
		if len(tail) > 500 {
			tail = tail[len(tail)-500:]
		}
		log.Printf("media: concat ffmpeg: %v: %s", cerr, string(tail))
		s.refund(u, "video_concat", charged)
		writeJSON(w, 502, map[string]string{"error": "merge failed"})
		return
	}
	// Guard against reading a pathologically large file fully into RAM (the input
	// is already capped at 320 MB; 350 MB leaves headroom for valid re-encodes).
	if st, serr := os.Stat(outPath); serr == nil && st.Size() > 350<<20 {
		log.Printf("media: concat output too large: %d bytes", st.Size())
		s.refund(u, "video_concat", charged)
		writeJSON(w, 413, map[string]string{"error": "merged film is too large"})
		return
	}
	out, rerr := os.ReadFile(outPath)
	if rerr != nil || len(out) == 0 {
		s.refund(u, "video_concat", charged)
		writeJSON(w, 500, map[string]string{"error": "merge failed"})
		return
	}
	// Persist with a fresh context decoupled from the request — the encode just
	// consumed minutes of CPU; if the client disconnected during it, r.Context()
	// is already cancelled and we'd silently discard a finished, paid-for film.
	persistCtx, pcancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer pcancel()
	gcsPath, byteCol := s.storeBlob(persistCtx, u.ID, "video/mp4", out)
	params, _ := json.Marshal(map[string]any{"feature": "cinema", "kind": "film"})
	var newID string
	if ierr := s.db.Pool.QueryRow(persistCtx, `
		INSERT INTO media_assets (user_id, kind, model, prompt, params, status, mime, bytes, size_bytes, gcs_path)
		VALUES ($1, 'video', 'cinema-film', '', $2::jsonb, 'ready', 'video/mp4', $3, $4, $5)
		RETURNING id::text
	`, u.ID, string(params), byteCol, len(out), gcsPath).Scan(&newID); ierr != nil {
		log.Printf("media: concat persist: %v", ierr)
		// The merged film uploaded but its row never landed — drop the orphan blob.
		s.deleteBlobBestEffort(gcsPath)
		s.refund(u, "video_concat", charged)
		writeJSON(w, 500, map[string]string{"error": "merge failed"})
		return
	}
	writeJSON(w, 200, map[string]any{"url": publicURL(newID), "skipped": skipped})
}

// ffmpegBin is the ffmpeg path. Overridable via FFMPEG_BIN for non-container dev
// (the Docker image ships it at the default path). Resolved once at init so a
// missing binary is logged loudly at startup rather than surfacing only as an
// opaque per-request 502.
var ffmpegBin = func() string {
	if v := strings.TrimSpace(os.Getenv("FFMPEG_BIN")); v != "" {
		return v
	}
	return "/usr/local/bin/ffmpeg"
}()

func init() {
	if _, err := os.Stat(ffmpegBin); err != nil {
		if p, lerr := exec.LookPath("ffmpeg"); lerr == nil {
			log.Printf("media: ffmpeg not at %q (%v); falling back to %q on PATH", ffmpegBin, err, p)
			ffmpegBin = p
		} else {
			log.Printf("media: WARNING ffmpeg not found at %q and not on PATH — concat/montage renders will fail", ffmpegBin)
		}
	}
}

var allowedVideoModels = map[string]bool{
	"happy-horse-1.0":   true,
	"happy-horse-1.1":   true, // Alibaba DashScope, validated live 2026-07-05
	"wan2.7-video-pro":  true, // Wan 2.7 refiner (resolution param, 16:9, 4-15s)
	"wan2.6-video":      true, // classic Wan 2.6 (size param, multi-aspect incl. 9:16), validated live 2026-07-05
	"veo-3.1":           true, // Google Veo on Vertex AI (ADC / Workload Identity, no key), validated live 2026-07-05
	"veo-3.1-fast":      true,
	"veo-3.1-lite":      true,
	"gemini-omni-flash": true, // Google Vertex AI, synchronous generateContent (see handleSubmitVideo)
	// xAI Grok Imagine video (api.x.ai async request_id; clip inlined as data: URI, see xai.go).
	"grok-imagine-video":     true,
	"grok-imagine-video-1.5": true,
}

// allowedVideoResolutions / allowedVideoSizes whitelist the resolution + size
// strings the frontend may send for a video submit. Values outside these sets
// are dropped server-side (→ aspect-map fallback) so a tampered client can't
// push an invalid combo to the provider. Uppercase entries are DashScope's
// refiner models (wan2.7/happyhorse); lowercase are Veo's own enum casing
// (VEO_CAPS in lib/models.ts sends lowercase — Veo 400s on uppercase).
var allowedVideoResolutions = map[string]bool{
	"720P": true, "1080P": true,
	"720p": true, "1080p": true, "480p": true,
}
var allowedVideoSizes = map[string]bool{
	"1280*720": true, "720*1280": true, "1920*1080": true, "1080*1920": true,
	"832*480": true, "480*832": true, "1024*1024": true,
}

// allowedVideoAspects whitelists the raw aspect ratio Veo's `aspectRatio`
// parameter accepts (submitVeoVideo also defaults an invalid value to 16:9 as
// a second layer of defense — this whitelist stops a bad value from ever
// reaching that point, matching the resolution/size whitelisting philosophy).
var allowedVideoAspects = map[string]bool{"16:9": true, "9:16": true}

// checkQuota enforces the per-plan monthly credit cap for media generation.
// Writes a 402 and returns ok=false when over budget; charges the op on accept.
// No-op when there's no meter (these endpoints are already auth.Required).
//
// The second return (charged) reports whether a REAL positive credit charge was
// recorded — billing.CheckAndCharge FAILS OPEN on any DB/transaction error
// (returns true with remaining=-1 and NO ledger row), and admins/nil-meter/anon
// are never charged. Callers MUST gate every refund on charged, mirroring
// decks.go, so a never-charged request can't be gifted credits via an unmatched
// negative ledger row.
func (s *Service) checkQuota(w http.ResponseWriter, r *http.Request, op, model string) (ok, charged bool) {
	ok, units := s.checkQuotaN(w, r, op, model, 1)
	return ok, units > 0
}

// maxVideoTaskAge is the hard ceiling after which a still-pending video task is
// terminalized + refunded server-side, so a task DashScope never resolves (or
// one whose client stopped polling) can't strand the charge or leave the row
// pending forever.
const maxVideoTaskAge = 20 * time.Minute

// maxVideoAssetBytes caps the video download path specifically. 1080P/15s clips
// routinely exceed the 30 MiB image cap and were being terminalized to FAILED
// (the costliest op, permanently lost). 200 MiB stays well under the 1Gi pod
// memory limit while still buffering the whole asset in memory; this is the
// same order of magnitude the concat/montage paths already tolerate (320-350
// MiB). It does NOT change the write path — storeBlob/ffmpeg still receive the
// full buffered bytes exactly as before, just with a larger ceiling. If video
// sizes grow past this, switch to streaming the download to GCS instead of
// buffering (a larger refactor, intentionally out of scope here).
const maxVideoAssetBytes = 200 << 20 // 200 MiB

// ffmpegSem bounds concurrent ffmpeg renders per instance so a burst of export
// requests can't exhaust CPU/disk/memory (each render is a heavy re-encode).
// Capped at 2: each in-flight re-encode can hold ~1GB of decode/scale/xfade
// buffers, and the pod's memory limit is 1Gi — 3 concurrent renders reliably
// OOM-kills the container, so keep at most 2 heavy jobs resident at once.
var ffmpegSem = make(chan struct{}, 2)

// loadVideoBytes loads an owner-scoped, ready VIDEO asset's raw bytes (GCS or
// BYTEA). Used by the Cinema Studio film concat.
func (s *Service) loadVideoBytes(ctx context.Context, userID, id string) ([]byte, error) {
	if !looksLikeUUID(id) {
		return nil, errors.New("invalid id")
	}
	var gcsPath string
	var raw []byte
	err := s.db.Pool.QueryRow(ctx, `
		SELECT bytes, gcs_path FROM media_assets
		WHERE id = $1::uuid AND user_id = $2 AND kind = 'video' AND status = 'ready'
		  AND (bytes IS NOT NULL OR gcs_path <> '')
	`, id, userID).Scan(&raw, &gcsPath)
	if err != nil {
		return nil, err
	}
	if gcsPath != "" {
		rc, oerr := s.blob.Open(ctx, gcsPath)
		if oerr != nil {
			return nil, oerr
		}
		defer rc.Close()
		if raw, err = io.ReadAll(rc); err != nil {
			return nil, err
		}
	}
	if len(raw) == 0 {
		return nil, errors.New("empty clip")
	}
	return raw, nil
}

// audioStreamPresent reports whether the file at path has at least one audio
// stream. On any ffprobe error (binary missing, unreadable) it returns true so a
// missing-ffprobe environment degrades to the prior best-effort behavior rather
// than silently dropping music.
func audioStreamPresent(ctx context.Context, path string) bool {
	cmd := exec.CommandContext(ctx, ffprobeBin, "-v", "error",
		"-select_streams", "a", "-show_entries", "stream=index",
		"-of", "csv=p=0", path)
	out, err := cmd.Output()
	if err != nil {
		if errors.Is(err, exec.ErrNotFound) {
			return true // no ffprobe: don't block music
		}
		return false
	}
	return len(strings.TrimSpace(string(out))) > 0
}

// videoDurationSeconds returns a clip's container duration in seconds via
// ffprobe, or 0 when it can't be determined (missing ffprobe, unreadable
// container). Callers synthesise a silent audio segment of this length for clips
// that carry no audio, so a merged film's [outa] stays 1:1 with [outv].
func videoDurationSeconds(ctx context.Context, path string) float64 {
	cmd := exec.CommandContext(ctx, ffprobeBin, "-v", "error",
		"-show_entries", "format=duration", "-of", "csv=p=0", path)
	out, err := cmd.Output()
	if err != nil {
		return 0
	}
	d, perr := strconv.ParseFloat(strings.TrimSpace(string(out)), 64)
	if perr != nil || d < 0 {
		return 0
	}
	return d
}

// ffmpegThreads is a per-process encoder-thread budget so up to ffmpegSem
// concurrent re-encodes don't oversubscribe the CPU (libx264 otherwise spawns
// one thread per core each). Computed once from GOMAXPROCS / the concurrency cap.
var ffmpegThreads = func() string {
	t := runtime.GOMAXPROCS(0) / cap(ffmpegSem)
	if t < 1 {
		t = 1
	}
	return strconv.Itoa(t)
}()

// ffprobeBin is the ffprobe path, derived from ffmpegBin (they ship together).
// Overridable via FFPROBE_BIN. Used to detect whether a music input actually
// carries an audio stream before wiring it into the filtergraph.
var ffprobeBin = func() string {
	if v := strings.TrimSpace(os.Getenv("FFPROBE_BIN")); v != "" {
		return v
	}
	if p, err := exec.LookPath("ffprobe"); err == nil {
		return p
	}
	// Sibling of ffmpegBin (e.g. /usr/local/bin/ffmpeg → /usr/local/bin/ffprobe).
	if d := filepath.Dir(ffmpegBin); d != "" && d != "." {
		return filepath.Join(d, "ffprobe")
	}
	return "ffprobe"
}()
