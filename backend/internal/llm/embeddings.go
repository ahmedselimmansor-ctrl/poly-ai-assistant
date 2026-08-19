package llm

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
)

// Text embeddings via DashScope's OpenAI-compatible endpoint.
//
// Shares the same account key (DASHSCOPE_API_KEY), base URL, *http.Client
// (c.http — the non-stream client, same one callDashScope uses), and
// Authorization/content-type header convention as the chat path in
// dashscope.go. Used by the spaces RAG pipeline to embed chunk text and query
// text into a shared 1024-dim space (native float4[] in Postgres, no pgvector).
const (
	// EmbedDims is the requested output dimensionality. text-embedding-v3/v4 both
	// support configurable dims; 1024 matches the space_chunks.embed_dim column.
	EmbedDims = 1024
	// embedMaxBatch is the per-request input cap on the OpenAI-compatible
	// embeddings endpoint (~10 inputs/request). Embed chunks larger callers
	// internally so callers may pass an arbitrary number of inputs.
	embedMaxBatch = 10
)

// EmbedModel is DashScope's embedding model id. It defaults to the multilingual
// text-embedding-v4 (ideal for the mixed Arabic+English corpus) but is
// OVERRIDABLE via DASHSCOPE_EMBED_MODEL so a model swap (e.g. to text-embedding-v3
// if v4 is unavailable on the account/region) needs only an env change + pod
// restart — NOT a rebuild. Read once at init; the value is also stored per chunk
// (space_chunks.embed_model) for provenance.
var EmbedModel = func() string {
	if m := os.Getenv("DASHSCOPE_EMBED_MODEL"); m != "" {
		return m
	}
	return "text-embedding-v4"
}()

// Embed returns one EmbedDims-length vector per input string, in the SAME order
// as inputs. It fails closed-loud (returns an error, never panics) on any
// misconfiguration, transport/decode failure, or shape mismatch so callers can
// fail-open (skip vector search, fall back to lexical) rather than crash.
//
// DashScope caps each request at ~10 inputs, so Embed internally chunks inputs
// into <=embedMaxBatch sub-batches and concatenates the results preserving
// order. The endpoint does NOT guarantee response order == input order, so each
// sub-batch is reordered by the per-item .index field.
func (c *Client) Embed(ctx context.Context, inputs []string) ([][]float32, error) {
	if c.cfg.DashScopeKey == "" {
		return nil, errors.New("embed: DASHSCOPE_API_KEY not configured")
	}
	if len(inputs) == 0 {
		return [][]float32{}, nil
	}
	out := make([][]float32, 0, len(inputs))
	for start := 0; start < len(inputs); start += embedMaxBatch {
		end := start + embedMaxBatch
		if end > len(inputs) {
			end = len(inputs)
		}
		vecs, err := c.embedBatch(ctx, inputs[start:end])
		if err != nil {
			return nil, err
		}
		out = append(out, vecs...)
	}
	return out, nil
}

// embedBatch sends a single <=embedMaxBatch request and returns the vectors in
// input order (reordered by the response .index field).
func (c *Client) embedBatch(ctx context.Context, inputs []string) ([][]float32, error) {
	reqBody := map[string]any{
		"model":           EmbedModel,
		"input":           inputs,
		"dimensions":      EmbedDims,
		"encoding_format": "float",
	}
	body, _ := json.Marshal(reqBody)
	url := c.dashScopeBase() + "/compatible-mode/v1/embeddings"
	r, err := http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	r.Header.Set("Authorization", "Bearer "+c.cfg.DashScopeKey)
	r.Header.Set("content-type", "application/json")
	res, err := c.http.Do(r)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	if res.StatusCode >= 400 {
		return nil, fmt.Errorf("embed: %s: %s", res.Status, truncBody(raw))
	}
	var out struct {
		Data []struct {
			Embedding []float32 `json:"embedding"`
			Index     int       `json:"index"`
		} `json:"data"`
		Code    string `json:"code"`
		Message string `json:"message"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, fmt.Errorf("embed: decode response: %w", err)
	}
	// DashScope can return HTTP 200 with a top-level error envelope.
	if out.Code != "" {
		return nil, fmt.Errorf("embed: %s: %s", out.Code, out.Message)
	}
	if len(out.Data) != len(inputs) {
		return nil, fmt.Errorf("embed: expected %d vectors, got %d", len(inputs), len(out.Data))
	}
	// Reorder by .index — DashScope does NOT guarantee response order == input
	// order. Validate each index is in range and unfilled, and each vector has
	// exactly EmbedDims, so a malformed response is an error (not a silent
	// mis-aligned or short vector).
	vecs := make([][]float32, len(inputs))
	for _, d := range out.Data {
		if d.Index < 0 || d.Index >= len(inputs) {
			return nil, fmt.Errorf("embed: index %d out of range [0,%d)", d.Index, len(inputs))
		}
		if vecs[d.Index] != nil {
			return nil, fmt.Errorf("embed: duplicate index %d in response", d.Index)
		}
		if len(d.Embedding) != EmbedDims {
			return nil, fmt.Errorf("embed: vector at index %d has dim %d, want %d", d.Index, len(d.Embedding), EmbedDims)
		}
		vecs[d.Index] = d.Embedding
	}
	for i, v := range vecs {
		if v == nil {
			return nil, fmt.Errorf("embed: missing vector for index %d", i)
		}
	}
	return vecs, nil
}
