package llm

// xAI (Grok) integration. The chat path (grok-4.5) is OpenAI-wire-identical and
// is handled by streamOpenAI/callOpenAI via chatEndpoint() in client.go — only
// the image path lives here now.
//
// The image path deliberately returns its result as a base64 data: URI rather
// than a provider URL: the media service's download() is SSRF-locked to
// DashScope's CDN and cannot fetch an api.x.ai URL, so — exactly like the OpenAI
// image path — we inline the bytes and let the media layer's existing data: URI
// branch store them.
//
// The xAI VIDEO path (grok-imagine-video*, async request_id submit+poll) was
// removed along with video GENERATION (product decision) —
// isXAIVideoModel/submitXAIVideo/pollXAIVideo/fetchVideoAsDataURI are gone.

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
)

// xaiBase is the OpenAI-compatible xAI API root.
const xaiBase = "https://api.x.ai/v1"

// ─── Image (grok-imagine-image*) ────────────────────────────────────────────

var xaiImageModels = map[string]bool{
	"grok-imagine-image":         true,
	"grok-imagine-image-quality": true,
}

// IsXAIImageModel reports whether a UI image model id routes to xAI (vs OpenAI /
// DashScope / Google). GenerateImage uses it to pick the generation path.
func (c *Client) IsXAIImageModel(id string) bool { return xaiImageModels[id] }

// generateImageXAI renders images via xAI's OpenAI-compatible images API. We ask
// for response_format=b64_json so each result comes back inline (data[].b64_json
// + data[].mime_type) and is handed back as a data: URI the media service stores
// directly. Mirrors generateImageOpenAI.
func (c *Client) generateImageXAI(ctx context.Context, modelID, prompt string, opts ImageOptions) ([]string, error) {
	if c.cfg.XAIKey == "" {
		return nil, errors.New("XAI_API_KEY not configured")
	}
	// grok-imagine has no negative_prompt param — fold it into the instruction so
	// the control still has an effect (mirrors the OpenAI image path).
	p := prompt
	if np := strings.TrimSpace(opts.NegativePrompt); np != "" {
		p = p + "\n\nDo not include: " + np
	}
	n := opts.N
	if n < 1 {
		n = 1
	}
	if n > 4 {
		// Honour the documented 1..4 contract so a caller that forgets to clamp
		// can't amplify cost/quota (mirrors every other image path).
		n = 4
	}
	body, _ := json.Marshal(map[string]any{
		"model":           modelID,
		"prompt":          p,
		"n":               n,
		"response_format": "b64_json",
	})
	r, err := http.NewRequestWithContext(ctx, "POST", xaiBase+"/images/generations", bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	r.Header.Set("Authorization", "Bearer "+c.cfg.XAIKey)
	r.Header.Set("content-type", "application/json")
	res, err := c.http.Do(r)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	// Bound the read: up to n base64 images + JSON envelope, capped so a hostile or
	// malfunctioning upstream can't stream an unbounded body into memory before the
	// media service's 30 MiB cap ever applies. Read one byte past the budget so an
	// overflow is detectable.
	imgLimit := int64(n)*maxImageAssetBytes + imageReadSlack
	raw, _ := io.ReadAll(io.LimitReader(res.Body, imgLimit+1))
	if res.StatusCode >= 400 {
		return nil, fmt.Errorf("xai image: %s: %s", res.Status, truncBody(raw))
	}
	if int64(len(raw)) > imgLimit {
		return nil, fmt.Errorf("xai image: response body exceeds %d bytes", imgLimit)
	}
	var out struct {
		Data []struct {
			B64      string `json:"b64_json"`
			URL      string `json:"url"`
			MimeType string `json:"mime_type"`
		} `json:"data"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, fmt.Errorf("xai image: decode: %w", err)
	}
	urls := make([]string, 0, len(out.Data))
	for _, d := range out.Data {
		// We request response_format=b64_json, so results come back as inline bytes.
		// A provider URL (non-b64) is an api.x.ai CDN link the media service's
		// download() (SSRF-locked to DashScope's CDN) can't fetch — it would be
		// silently dropped downstream into a 502 DESPITE a billed success. Drop the
		// URL branch and let a URL-only response fall through to the error below
		// (→ the op is refunded, not billed for nothing).
		if d.B64 != "" {
			mime := d.MimeType
			if mime == "" {
				mime = "image/jpeg"
			}
			urls = append(urls, "data:"+mime+";base64,"+d.B64)
		}
	}
	if len(urls) == 0 {
		return nil, errors.New("xai image: empty result")
	}
	return urls, nil
}

