// Package blob is a minimal Google Cloud Storage client for generated-media
// blobs. It speaks the JSON API directly with Application Default Credentials
// (on GKE: Workload Identity via the metadata server), mirroring the zero-key
// auth pattern the llm package uses for Vertex. Deliberately tiny: Put, Open,
// Delete. A nil *Client is a valid no-op ("GCS disabled") so callers can fall
// back to legacy Postgres BYTEA storage when no bucket is configured.
package blob

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"

	"golang.org/x/oauth2"
	"golang.org/x/oauth2/google"
)

type Client struct {
	bucket string
	http   *http.Client
	// stream has NO overall timeout: handleServe pipes object bodies straight
	// to slow browsers, and a 30 MiB video on a 1 Mbps link takes minutes. The
	// request context still bounds dial/TLS/header time and cancels on client
	// disconnect.
	stream *http.Client

	tsMu sync.RWMutex
	ts   oauth2.TokenSource
}

// FromEnv returns a client for $GCS_BUCKET, or nil when unset (feature off).
func FromEnv() *Client {
	return For(strings.TrimSpace(os.Getenv("GCS_BUCKET")))
}

// For returns a client bound to an explicit bucket (same keyless ADC/Workload
// Identity auth as FromEnv), or nil when bucket is empty. Used to reach a
// bucket other than $GCS_BUCKET — e.g. the desktop-installer bucket, kept
// deliberately separate so that IF a temp/staging reaper lifecycle is ever
// added it applies only there. NOTE: the user-media bucket ($GCS_BUCKET) itself
// must carry NO age-based Delete lifecycle rule — gallery assets are permanent,
// and an age-delete would vanish objects while their media_assets rows survive,
// 502-ing every later serve (see infra/helm/aiworkspace/values.yaml storage.bucket).
func For(bucket string) *Client {
	bucket = strings.TrimSpace(bucket)
	if bucket == "" {
		return nil
	}
	return &Client{
		bucket: bucket,
		http:   &http.Client{Timeout: 120 * time.Second},
		stream: &http.Client{},
	}
}

func (c *Client) Enabled() bool { return c != nil && c.bucket != "" }

// tokenSource lazily resolves ADC once per process, memoising ONLY success
// (the same hard-won pattern as llm.vertexTokenSource: a transient metadata
// outage at boot must not poison the pod for life). Background context on
// purpose: the source's internal refresh HTTP client outlives any request.
func (c *Client) tokenSource() (oauth2.TokenSource, error) {
	c.tsMu.RLock()
	ts := c.ts
	c.tsMu.RUnlock()
	if ts != nil {
		return ts, nil
	}
	c.tsMu.Lock()
	defer c.tsMu.Unlock()
	if c.ts != nil {
		return c.ts, nil
	}
	creds, err := google.FindDefaultCredentials(context.Background(), "https://www.googleapis.com/auth/devstorage.read_write")
	if err != nil {
		return nil, fmt.Errorf("ADC: %w", err)
	}
	c.ts = creds.TokenSource
	return c.ts, nil
}

func (c *Client) authedReq(ctx context.Context, method, u string, body io.Reader) (*http.Request, error) {
	ts, err := c.tokenSource()
	if err != nil {
		return nil, err
	}
	tok, err := ts.Token()
	if err != nil {
		return nil, fmt.Errorf("gcs token: %w", err)
	}
	req, err := http.NewRequestWithContext(ctx, method, u, body)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+tok.AccessToken)
	return req, nil
}

// Put uploads bytes under key with the given content type (simple media
// upload; generated assets are well under the 5 MB-per-request resumable
// threshold concern — the simple path supports up to 5 TB anyway).
func (c *Client) Put(ctx context.Context, key, mime string, data []byte) error {
	if !c.Enabled() {
		return errors.New("gcs disabled")
	}
	u := fmt.Sprintf("https://storage.googleapis.com/upload/storage/v1/b/%s/o?uploadType=media&name=%s",
		url.PathEscape(c.bucket), url.QueryEscape(key))
	// bytes.NewReader(data), NOT strings.NewReader(string(data)): the latter copies
	// the entire payload into a fresh string (a full second ~200 MiB buffer for a
	// video upload) purely to satisfy the io.Reader interface. bytes.NewReader wraps
	// the existing slice with zero copy.
	req, err := c.authedReq(ctx, http.MethodPost, u, bytes.NewReader(data))
	if err != nil {
		return err
	}
	if mime == "" {
		mime = "application/octet-stream"
	}
	req.Header.Set("Content-Type", mime)
	res, err := c.http.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode >= 300 {
		b, _ := io.ReadAll(io.LimitReader(res.Body, 2048))
		return fmt.Errorf("gcs put %d: %s", res.StatusCode, strings.TrimSpace(string(b)))
	}
	io.Copy(io.Discard, res.Body) //nolint:errcheck
	return nil
}

// Open streams an object's bytes. Caller must Close the reader.
func (c *Client) Open(ctx context.Context, key string) (io.ReadCloser, error) {
	if !c.Enabled() {
		return nil, errors.New("gcs disabled")
	}
	u := fmt.Sprintf("https://storage.googleapis.com/storage/v1/b/%s/o/%s?alt=media",
		url.PathEscape(c.bucket), url.PathEscape(key))
	req, err := c.authedReq(ctx, http.MethodGet, u, nil)
	if err != nil {
		return nil, err
	}
	res, err := c.stream.Do(req)
	if err != nil {
		return nil, err
	}
	if res.StatusCode >= 300 {
		b, _ := io.ReadAll(io.LimitReader(res.Body, 2048))
		res.Body.Close()
		return nil, fmt.Errorf("gcs get %d: %s", res.StatusCode, strings.TrimSpace(string(b)))
	}
	return res.Body, nil
}

// Fetched is a streamed object plus the metadata a caller needs to serve it as
// a resumable download (Content-Length / Range / ETag). Body must be Closed.
type Fetched struct {
	Body         io.ReadCloser
	Status       int    // 200 (full) or 206 (partial)
	Size         int64  // bytes in THIS response body (-1 if unknown); for 206 this is the slice length
	ContentType  string // stored object content type
	ETag         string // strong validator from GCS
	ContentRange string // "bytes a-b/total", set only when Status==206
}

// Fetch streams an object, honoring an optional HTTP Range header (pass "" for
// the whole object). It surfaces the GCS response's Content-Length / Content-
// Range / ETag so the caller can serve a progress-reporting, resumable download
// — unlike Open, which discards all of that. GCS's media endpoint honors Range
// and answers 206 + Content-Range for a byte slice.
func (c *Client) Fetch(ctx context.Context, key, rangeHeader string) (*Fetched, error) {
	if !c.Enabled() {
		return nil, errors.New("gcs disabled")
	}
	u := fmt.Sprintf("https://storage.googleapis.com/storage/v1/b/%s/o/%s?alt=media",
		url.PathEscape(c.bucket), url.PathEscape(key))
	req, err := c.authedReq(ctx, http.MethodGet, u, nil)
	if err != nil {
		return nil, err
	}
	if rangeHeader != "" {
		req.Header.Set("Range", rangeHeader)
	}
	res, err := c.stream.Do(req)
	if err != nil {
		return nil, err
	}
	// 200 (full) and 206 (partial) are both success; everything else is an error.
	if res.StatusCode != http.StatusOK && res.StatusCode != http.StatusPartialContent {
		b, _ := io.ReadAll(io.LimitReader(res.Body, 2048))
		res.Body.Close()
		return nil, fmt.Errorf("gcs get %d: %s", res.StatusCode, strings.TrimSpace(string(b)))
	}
	return &Fetched{
		Body:         res.Body,
		Status:       res.StatusCode,
		Size:         res.ContentLength,
		ContentType:  res.Header.Get("Content-Type"),
		ETag:         res.Header.Get("ETag"),
		ContentRange: res.Header.Get("Content-Range"),
	}, nil
}

// Delete removes an object; 404 is treated as success (idempotent cleanup).
func (c *Client) Delete(ctx context.Context, key string) error {
	if !c.Enabled() {
		return nil
	}
	u := fmt.Sprintf("https://storage.googleapis.com/storage/v1/b/%s/o/%s",
		url.PathEscape(c.bucket), url.PathEscape(key))
	req, err := c.authedReq(ctx, http.MethodDelete, u, nil)
	if err != nil {
		return err
	}
	res, err := c.http.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	io.Copy(io.Discard, res.Body) //nolint:errcheck
	if res.StatusCode >= 300 && res.StatusCode != http.StatusNotFound {
		return fmt.Errorf("gcs delete %d", res.StatusCode)
	}
	return nil
}
