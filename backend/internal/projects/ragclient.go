package projects

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"
	"sync/atomic"
	"time"
)

// ragClient talks to the Python RAG service (services/rag), which owns
// retrieval for Projects: chunking, embeddings, hybrid search, reranking and
// memory. It replaces the Go implementation in this package, which stays only
// as the fallback described below.
//
// # WHY A FALLBACK RATHER THAN A CLEAN DELETION
//
// Retrieval runs BEFORE the first streamed token on the chat path. If the RAG
// service is unreachable, deleting the local path outright turns a dependency
// blip into "the assistant cannot answer anything about your files", which the
// user experiences as the product being broken. Keeping lexical retrieval as a
// degraded fallback turns the same blip into "answers are a bit worse for a
// minute". The fallback is lexical-only and deliberately NOT a second
// implementation to maintain: it is the FTS path that already existed here.
//
// The fallback is also load-bearing during rollout. The embedding and rerank
// models are configured but were never exercised against live DashScope, so the
// first production request is genuinely the first real call. A cutover with no
// escape hatch would make that a one-way door.
//
// Set RAG_SERVICE_URL to enable. Unset, this file is inert and the local path
// runs exactly as it did before.
type ragClient struct {
	baseURL string
	token   string
	http    *http.Client

	// Consecutive failures. After ragTripThreshold the client stops calling for
	// ragCooldown, so a service that is down costs one failed request per
	// cooldown instead of adding its timeout to every single chat turn. Plain
	// atomics rather than a full circuit-breaker library: this is one endpoint
	// with one failure mode.
	failures atomic.Int32
	openedAt atomic.Int64 // unix nanos when the breaker opened; 0 = closed
}

const (
	// Retrieval sits in front of time-to-first-token, so this bound is tight on
	// purpose. Better a degraded lexical answer now than a good answer after the
	// user has given up.
	ragTimeout       = 6 * time.Second
	ragTripThreshold = 3
	ragCooldown      = 30 * time.Second
)

func newRAGClient(baseURL, token string) *ragClient {
	baseURL = strings.TrimRight(strings.TrimSpace(baseURL), "/")
	if baseURL == "" {
		return nil
	}
	return &ragClient{
		baseURL: baseURL,
		token:   strings.TrimSpace(token),
		http: &http.Client{
			Timeout: ragTimeout,
			Transport: &http.Transport{
				MaxIdleConns:        20,
				MaxIdleConnsPerHost: 10,
				IdleConnTimeout:     90 * time.Second,
			},
		},
	}
}

// available reports whether the breaker is closed (or has cooled down).
func (c *ragClient) available() bool {
	openedAt := c.openedAt.Load()
	if openedAt == 0 {
		return true
	}
	if time.Since(time.Unix(0, openedAt)) < ragCooldown {
		return false
	}
	// Cooldown elapsed: let one request through to probe. If it fails, recordFailure
	// re-opens the breaker for another cooldown.
	c.openedAt.Store(0)
	c.failures.Store(0)
	return true
}

func (c *ragClient) recordFailure() {
	if c.failures.Add(1) >= ragTripThreshold && c.openedAt.Load() == 0 {
		c.openedAt.Store(time.Now().UnixNano())
		log.Printf("projects: RAG service failing, falling back to lexical retrieval for %s", ragCooldown)
	}
}

func (c *ragClient) recordSuccess() {
	c.failures.Store(0)
	c.openedAt.Store(0)
}

type ragRetrieveRequest struct {
	OwnerID   string `json:"owner_id"`
	ProjectID string `json:"project_id"`
	Query     string `json:"query"`
	ThreadID  string `json:"thread_id,omitempty"`
}

type ragCitation struct {
	N          int     `json:"n"`
	ChunkID    string  `json:"chunk_id"`
	DocumentID string  `json:"document_id"`
	Filename   string  `json:"filename"`
	Page       int     `json:"page"`
	Heading    string  `json:"heading"`
	Score      float64 `json:"score"`
}

type ragRetrieveResponse struct {
	Context   string        `json:"context"`
	Citations []ragCitation `json:"citations"`
	Reranked  bool          `json:"reranked"`
	Degraded  []string      `json:"degraded"`
}

// Retrieve asks the RAG service for context. Returns (chunks, true) on success
// and (nil, false) whenever the caller should fall back, so a failure is never
// mistaken for "this project genuinely has nothing relevant".
//
// That distinction matters: an empty result and a failed result look identical
// downstream, and conflating them means a broken retrieval service silently
// produces answers that claim the project contains nothing.
func (c *ragClient) Retrieve(ctx context.Context, userID, projectID, q string) ([]Chunk, bool) {
	if c == nil || !c.available() {
		return nil, false
	}

	body, err := json.Marshal(ragRetrieveRequest{
		OwnerID: userID, ProjectID: projectID, Query: q,
	})
	if err != nil {
		return nil, false
	}

	ctx, cancel := context.WithTimeout(ctx, ragTimeout)
	defer cancel()

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/v1/retrieve", bytes.NewReader(body))
	if err != nil {
		return nil, false
	}
	req.Header.Set("Content-Type", "application/json")
	if c.token != "" {
		req.Header.Set("Authorization", "Bearer "+c.token)
	}

	resp, err := c.http.Do(req)
	if err != nil {
		c.recordFailure()
		log.Printf("projects: RAG retrieve failed: %v", err)
		return nil, false
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		c.recordFailure()
		snippet, _ := io.ReadAll(io.LimitReader(resp.Body, 300))
		log.Printf("projects: RAG retrieve returned %d: %s", resp.StatusCode, bytes.TrimSpace(snippet))
		return nil, false
	}

	var out ragRetrieveResponse
	if err := json.NewDecoder(io.LimitReader(resp.Body, 4<<20)).Decode(&out); err != nil {
		c.recordFailure()
		log.Printf("projects: RAG retrieve decode failed: %v", err)
		return nil, false
	}
	c.recordSuccess()

	// A degraded stage is a real quality event, not noise. Logged so a silently
	// worse answer is attributable after the fact instead of a mystery.
	if len(out.Degraded) > 0 {
		log.Printf("projects: RAG retrieval degraded for project %s: %v", projectID, out.Degraded)
	}

	// The RAG service returns a numbered context block plus per-passage
	// citations. This package's contract is []Chunk, so the citations are mapped
	// back and the passage text is recovered from the block by its marker. That
	// keeps the chat layer, the ownership revalidation and the frontend
	// completely unchanged by this cutover.
	return chunksFromContext(out), true
}

// chunksFromContext splits the assembled context block back into per-citation
// chunks. The service formats each passage as:
//
//	[N] (filename · p.X · Heading)
//	<passage text>
//
// separated by blank lines, so the marker "[N] (" is an unambiguous delimiter.
func chunksFromContext(out ragRetrieveResponse) []Chunk {
	chunks := make([]Chunk, 0, len(out.Citations))
	for _, cit := range out.Citations {
		text := passageFor(out.Context, cit.N)
		if text == "" {
			// Citation with no recoverable passage: skip rather than emit an
			// empty chunk that would occupy a context slot with nothing in it.
			continue
		}
		name := cit.Filename
		if cit.Heading != "" {
			name = fmt.Sprintf("%s (%s)", cit.Filename, cit.Heading)
		}
		chunks = append(chunks, Chunk{
			ID:       cit.ChunkID,
			FileID:   cit.DocumentID,
			FileName: name,
			Idx:      cit.N,
			Content:  text,
			Score:    cit.Score,
		})
	}
	return chunks
}

func passageFor(block string, n int) string {
	marker := fmt.Sprintf("[%d] (", n)
	start := strings.Index(block, marker)
	if start < 0 {
		return ""
	}
	// Skip the citation header line; the passage begins on the next line.
	nl := strings.IndexByte(block[start:], '\n')
	if nl < 0 {
		return ""
	}
	rest := block[start+nl+1:]

	// The passage ends at the next citation marker, or at the section separator
	// the service writes between blocks, whichever comes first.
	end := len(rest)
	if next := strings.Index(rest, fmt.Sprintf("\n\n[%d] (", n+1)); next >= 0 && next < end {
		end = next
	}
	if sep := strings.Index(rest, "\n\n---\n\n"); sep >= 0 && sep < end {
		end = sep
	}
	return strings.TrimSpace(rest[:end])
}
