// Package desktop serves the Windows desktop-app installer for public download.
//
// The installer lives in a PRIVATE GCS bucket: the org enforces Domain
// Restricted Sharing (iam.allowedPolicyMemberDomains), so `allUsers` is
// forbidden org-wide and a public storage.googleapis.com link is impossible.
// Instead this PUBLIC, unauthenticated route streams the object through the
// backend using the same keyless Workload-Identity ADC the media service uses.
//
// The clean entry point users see is https://polyaiassistant.com/download/windows,
// which 302s to /api/backend/api/desktop/windows (this route). The backend is a
// ClusterIP reachable only through the frontend's /api/backend proxy, so the
// stream rides that hop.
//
// Because it is the only public, unauthenticated, heavyweight route, it carries
// its OWN abuse controls: a per-IP rate limit (wired in main.go) AND a global
// in-flight concurrency cap (below), so a flood of slow-read connections can't
// pin unbounded goroutines/GCS connections. The read is also given a hard 30-min
// deadline so a stalled upstream is always reclaimed (see handleWindows).
package desktop

import (
	"context"
	"io"
	"log"
	"net/http"
	"os"
	"path"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/blob"
)

const (
	// Separate from the media bucket on purpose — no lifecycle/TTL rule can
	// silently reap the installer.
	defaultBucket = "aiworkspace-desktop"
	defaultObject = "Poly-AI-Assistant-Setup-1.0.0.exe"
	// electron-updater's generic provider fetches "<publish.url>/latest.yml" on
	// every update check. We serve it from the SAME bucket as the installer
	// (operator uploads electron-builder's generated dist/latest.yml alongside
	// the .exe), streamed through this public route so the private bucket needs
	// no public ACL. Env-overridable so a channel/name change needs no code edit.
	defaultFeedObject = "latest.yml"
	// Global ceiling on concurrent in-flight streams (each holds a goroutine +
	// one GCS connection for up to maxStreamAge). Bounds resource use under a
	// slow-read flood; excess requests get 503 + Retry-After. Env-overridable.
	defaultMaxConcurrent = 32
	// Hard lifetime for a single stream — matches the frontend proxy's 30-min
	// ceiling for this path. Guarantees a stalled GCS body (blocked in Read,
	// never reaching a Write to notice a client disconnect) is eventually freed.
	maxStreamAge = 30 * time.Minute
)

// Service streams the installer from its GCS bucket.
type Service struct {
	blob     *blob.Client
	object   string        // installer object key within the bucket
	feed     string        // electron-updater feed object key (latest.yml)
	filename string        // sanitized Save-as filename
	sem      chan struct{} // global in-flight concurrency cap
}

// New binds a GCS client to the desktop bucket and picks the object to serve;
// both are env-overridable (DESKTOP_BUCKET / DESKTOP_WINDOWS_OBJECT) so a new
// release needs only an object swap + env change, no code edit. Always returns
// a valid *Service — a misconfigured/disabled client just makes the handler
// 503 instead of panicking.
func New() *Service {
	object := envOr("DESKTOP_WINDOWS_OBJECT", defaultObject)
	max := defaultMaxConcurrent
	if v, err := strconv.Atoi(strings.TrimSpace(os.Getenv("DESKTOP_MAX_CONCURRENT"))); err == nil && v > 0 {
		max = v
	}
	return &Service{
		blob:     blob.For(envOr("DESKTOP_BUCKET", defaultBucket)),
		object:   object,
		feed:     envOr("DESKTOP_FEED_OBJECT", defaultFeedObject),
		filename: safeFilename(path.Base(object)),
		sem:      make(chan struct{}, max),
	}
}

func envOr(k, def string) string {
	if v := strings.TrimSpace(os.Getenv(k)); v != "" {
		return v
	}
	return def
}

// safeFilename strips anything outside a conservative filename charset so an
// operator-set object name can never inject a header (quotes, CR/LF) into
// Content-Disposition. Falls back to a fixed name if nothing survives.
func safeFilename(name string) string {
	var b strings.Builder
	for _, r := range name {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') ||
			r == '.' || r == '_' || r == '-' {
			b.WriteRune(r)
		}
	}
	if b.Len() == 0 {
		return "Poly-AI-Assistant-Setup.exe"
	}
	return b.String()
}

// Register mounts the PUBLIC download route (no auth: a logged-out visitor on
// the /download page must be able to fetch the installer). `limiter` is a
// per-IP rate-limit middleware supplied by main.go.
func (s *Service) Register(r chi.Router, limiter func(http.Handler) http.Handler) {
	r.With(limiter).Get("/api/desktop/windows", s.handleWindows)
	r.With(limiter).Method(http.MethodHead, "/api/desktop/windows", http.HandlerFunc(s.handleWindows))
	// electron-updater feed. Tiny text file, so no concurrency slot needed; it
	// still rides the per-IP limiter. HEAD is cheap and some clients probe it.
	r.With(limiter).Get("/api/desktop/latest.yml", s.handleFeed)
	r.With(limiter).Method(http.MethodHead, "/api/desktop/latest.yml", http.HandlerFunc(s.handleFeed))
}

// handleFeed streams the electron-updater feed (latest.yml) from the bucket.
// Kept uncached (no-cache) so a fresh release is picked up immediately; it is a
// few hundred bytes, so it does not consume a streaming slot.
func (s *Service) handleFeed(w http.ResponseWriter, r *http.Request) {
	if s == nil || s.blob == nil || !s.blob.Enabled() {
		http.Error(w, "desktop feed unavailable", http.StatusServiceUnavailable)
		return
	}
	w.Header().Set("Content-Type", "text/yaml; charset=utf-8")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "no-cache")
	if r.Method == http.MethodHead {
		w.WriteHeader(http.StatusOK)
		return
	}
	f, err := s.blob.Fetch(r.Context(), s.feed, "")
	if err != nil {
		log.Printf("desktop: feed open %q: %v", s.feed, err)
		http.Error(w, "feed unavailable", http.StatusBadGateway)
		return
	}
	defer f.Body.Close()
	if f.Size >= 0 {
		w.Header().Set("Content-Length", strconv.FormatInt(f.Size, 10))
	}
	if f.ETag != "" {
		w.Header().Set("ETag", f.ETag)
	}
	if _, cerr := io.Copy(w, f.Body); cerr != nil {
		log.Printf("desktop: feed stream interrupted: %v", cerr)
	}
}

func (s *Service) handleWindows(w http.ResponseWriter, r *http.Request) {
	if s == nil || s.blob == nil || !s.blob.Enabled() {
		http.Error(w, "desktop download unavailable", http.StatusServiceUnavailable)
		return
	}

	// HEAD is a cheap availability probe some download managers issue before
	// the real GET. Headers only, no slot. We learn the total size via a 1-byte
	// ranged read (GCS answers 206 + "Content-Range: bytes 0-0/<total>") so a
	// download manager sees an accurate Content-Length before committing.
	if r.Method == http.MethodHead {
		s.setHeaders(w)
		w.Header().Set("Accept-Ranges", "bytes")
		if probe, err := s.blob.Fetch(r.Context(), s.object, "bytes=0-0"); err == nil {
			probe.Body.Close()
			if total := parseRangeTotal(probe.ContentRange); total >= 0 {
				w.Header().Set("Content-Length", strconv.FormatInt(total, 10))
			}
			if probe.ETag != "" {
				w.Header().Set("ETag", probe.ETag)
			}
		}
		w.WriteHeader(http.StatusOK)
		return
	}

	// Global concurrency gate — only the body-streaming GET path consumes a
	// slot. Non-blocking: if every slot is busy, shed load with 503 rather than
	// queueing (and pinning) yet another connection.
	select {
	case s.sem <- struct{}{}:
		defer func() { <-s.sem }()
	default:
		w.Header().Set("Retry-After", "15")
		http.Error(w, "too many downloads in progress — try again shortly", http.StatusServiceUnavailable)
		return
	}

	// Detach the read from the request context so chi's global
	// middleware.Timeout(5m) can't truncate a slow download mid-stream (a 78 MB
	// installer on a ~1 Mbps link takes ~10 min), but bound it with a hard
	// 30-min deadline so a stalled-but-live GCS upstream — where io.Copy parks
	// in Read() and never reaches the Write that would surface a client
	// disconnect — is always reclaimed. WithoutCancel keeps request values.
	//
	// (One benign side effect: for downloads past 5 min, chi's Timeout still
	// fires its own deadline and logs a superfluous WriteHeader(504) at unwind;
	// the bytes are fully delivered — it's log noise only.)
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), maxStreamAge)
	defer cancel()

	// Forward the client's Range header so electron-updater (and browsers) can
	// RESUME an interrupted download of the ~90 MB installer instead of
	// restarting from byte 0. GCS honors Range on its media endpoint and answers
	// 206 + Content-Range; a full GET keeps its accurate Content-Length so the
	// progress bar works (previously the response was chunked with no total).
	f, err := s.blob.Fetch(ctx, s.object, r.Header.Get("Range"))
	if err != nil {
		log.Printf("desktop: open %q: %v", s.object, err)
		http.Error(w, "download unavailable", http.StatusBadGateway)
		return
	}
	defer f.Body.Close()

	s.setHeaders(w)
	w.Header().Set("Accept-Ranges", "bytes")
	if f.ETag != "" {
		w.Header().Set("ETag", f.ETag)
	}
	if f.Size >= 0 {
		w.Header().Set("Content-Length", strconv.FormatInt(f.Size, 10))
	}
	if f.Status == http.StatusPartialContent {
		if f.ContentRange != "" {
			w.Header().Set("Content-Range", f.ContentRange)
		}
		w.WriteHeader(http.StatusPartialContent)
	}
	if _, cerr := io.Copy(w, f.Body); cerr != nil {
		// Headers are already sent, so there's nothing to signal — just note it.
		log.Printf("desktop: stream interrupted: %v", cerr)
	}
}

// parseRangeTotal pulls the total size out of a Content-Range value such as
// "bytes 0-0/94371840", returning -1 when it is absent or unparseable ("*").
func parseRangeTotal(cr string) int64 {
	i := strings.LastIndex(cr, "/")
	if i < 0 {
		return -1
	}
	total := strings.TrimSpace(cr[i+1:])
	if total == "" || total == "*" {
		return -1
	}
	n, err := strconv.ParseInt(total, 10, 64)
	if err != nil {
		return -1
	}
	return n
}

func (s *Service) setHeaders(w http.ResponseWriter) {
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Disposition", `attachment; filename="`+s.filename+`"`)
	// The URL is STABLE across releases (the object behind it is swapped), so a
	// long TTL could serve the previous installer after a release. Keep it short
	// and pair it with the per-object ETag set by the handlers for revalidation.
	w.Header().Set("Cache-Control", "public, max-age=300")
}
