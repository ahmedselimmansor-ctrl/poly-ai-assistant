package llm

import (
	"bufio"
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// DashScope (Alibaba Cloud Model Studio) integration.
//
// One API key (DASHSCOPE_API_KEY) drives two modalities against the
// Singapore / international endpoint by default:
//
//   - text  → OpenAI-compatible  /compatible-mode/v1/chat/completions  (streaming)
//             models: qwen3.7-max, glm-5.1, deepseek-v4-pro …
//   - image → native             /api/v1/services/aigc/multimodal-generation/generation
//             SYNCHRONOUS — the rendered image URL comes back in the response body.
//             models: qwen-image-2.0-pro, wan2.7-image-pro
//   - image → native (async)     /api/v1/services/aigc/text2image/image-synthesis
//             ASYNC submit+poll (the classic Wan t2i models). ~8-15s; we block
//             server-side polling /api/v1/tasks/{id} (see generateImageAsync).
//             models: wan2.2-t2i-flash, wan2.2-t2i-plus, wan2.5-t2i-preview, wan2.1-t2i-turbo
//
// A third modality (video → /api/v1/services/aigc/video-generation/video-
// synthesis, ASYNC submit+poll) was removed along with video GENERATION
// (product decision) — SubmitVideo/PollVideo and the Wan/Happy-Horse video
// codes are gone. Historical video assets a user generated before the removal
// are still served/listed/deleted by internal/media (unaffected — that never
// went through this file).
//
// Base URL defaults to https://dashscope-intl.aliyuncs.com (the region the
// Model Studio account lives in — Singapore). Override via DASHSCOPE_BASE_URL
// (e.g. the Beijing endpoint https://dashscope.aliyuncs.com for a CN account).
// The endpoint paths + model codes were validated live against the account's
// /models list before wiring; see dashScope*ModelMap below.

const dashScopeDefaultBase = "https://dashscope-intl.aliyuncs.com"

// Shared sampling + output-length contract for the TEXT chat path.
//
// Every text model in the picker (Qwen / GLM / DeepSeek here, Anthropic /
// OpenAI / Gemini in client.go) should sample with the SAME low-ish temperature
// and fixed top_p so formatting adherence and verbosity are deterministic and
// uniform across models — not a function of each provider's private default.
// Mirror these constants in the Anthropic/OpenAI/Gemini request assembly in
// client.go so "looks the same every time" holds across all providers.
//
// dashScopeDefaultMaxTokens matches the maxTokensOr(req, 4096) default the
// Anthropic/OpenAI paths use, so a long structured answer (big tables,
// multi-section reports) has the same output budget on every model instead of
// being clipped at DashScope's small OpenAI-compatible default (~1.5-2k).
const (
	chatSamplingTemperature   = 0.35
	chatSamplingTopP          = 0.9
	dashScopeDefaultMaxTokens = 4096
)

func (c *Client) dashScopeBase() string {
	if c.cfg.DashScopeBaseURL != "" {
		return strings.TrimRight(c.cfg.DashScopeBaseURL, "/")
	}
	return dashScopeDefaultBase
}

// validTaskID guards an async-image task id before it is interpolated into the
// upstream /api/v1/tasks/{id} URL — a URL that carries the org's DASHSCOPE
// bearer token. Without this, a crafted id (slashes, ?, CRLF) becomes
// path/query injection against the upstream API, and a malformed value made
// http.NewRequest fail → nil request → panic on r.Header.Set. DashScope ids are
// uuid-ish; restrict to a safe charset and length.
func validTaskID(s string) bool {
	if len(s) == 0 || len(s) > 64 {
		return false
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c == '-' || c == '_') {
			return false
		}
	}
	return true
}

// dashScopeModelMap maps UI picker ids (apps/web/app/lib/models.ts) to the real
// Model Studio text model codes. Unknown ids pass through verbatim so a power
// user can target a freshly released code without a backend redeploy.
var dashScopeModelMap = map[string]string{
	// qwen-3.7-max is RETIRED from availability (tier arrays / textCatalog /
	// handler vision fallback) but kept here unchanged — a historical chat row
	// referencing it must still resolve. qwen-3.8-max is its successor.
	"qwen-3.7-max": "qwen3.7-max",
	"qwen-3.8-max": "qwen3.8-max",
	// qwen-3.7-plus is now properly activated (Pro tier) — previously wired here
	// but pulled from the tier-gating lists before launch; reachable again.
	"qwen-3.7-plus":     "qwen3.7-plus",
	"qwen-3.7-flash":    "qwen3.7-flash",
	"glm-5.1":           "glm-5.1",
	"glm-5.2":           "glm-5.2",
	"deepseek-v4-pro":   "deepseek-v4-pro",
	"deepseek-v4-flash": "deepseek-v4-flash",
	// deepseek-v4-flash-0731 is a verbatim passthrough of the model's real
	// Alibaba Model Studio model code (confirmed from the provider's console).
	"deepseek-v4-flash-0731": "deepseek-v4-flash-0731",
}

// dashScopeImageModelMap maps the visual picker ids to Model Studio media codes.
var dashScopeImageModelMap = map[string]string{
	"qwen-image-2.0-pro": "qwen-image-2.0-pro",
	"qwen-image-3.0-pro": "qwen-image-3.0-pro",
	"wan2.7-image-pro":   "wan2.7-image-pro",
	// Z-Image Turbo (Alibaba) — fast/cost-effective t2i on the SAME synchronous
	// multimodal-generation endpoint as qwen-image (input.messages[].content[].text
	// + parameters.size; output.choices[].message.content[].image is an aliyuncs URL
	// the media service downloads, SSRF-allowed). Confirmed live in the z-image API ref.
	"z-image-turbo": "z-image-turbo",
}

// dashScopeVideoModelMap once mapped the visual picker ids to their DashScope
// t2v codes; video GENERATION was removed (product decision), so the map now
// exists ONLY to keep isDashScopeMediaModel's retired-id guard below correct —
// it's no longer used to build a submit request anywhere.
var dashScopeVideoModelMap = map[string]string{
	"happy-horse-1.0":  "happyhorse-1.0-t2v",
	"happy-horse-1.1":  "happyhorse-1.1-t2v",
	"wan2.7-video-pro": "wan2.7-t2v",
	"wan2.6-video":     "wan2.6-t2v",
}

// dashScopeAsyncImageModelMap maps picker ids for the classic Wan text-to-image
// models. Unlike qwen-image / wan2.7-image (synchronous multimodal-generation),
// these run on the ASYNC text2image/image-synthesis endpoint (submit then poll
// the shared /api/v1/tasks/{id}). Validated live on the account: each submits →
// SUCCEEDED in ~8-15s with output.results[].url. wanx2.1-* 404s on this account;
// the working Wan 2.1 code is wan2.1-t2i-turbo.
var dashScopeAsyncImageModelMap = map[string]string{
	"wan2.2-image-flash": "wan2.2-t2i-flash",
	"wan2.2-image-plus":  "wan2.2-t2i-plus",
	"wan2.5-image":       "wan2.5-t2i-preview",
	"wan2.1-image":       "wan2.1-t2i-turbo",
}

// asyncImageSem caps the number of in-flight server-side async-image polls.
// generateImageAsync blocks the inbound request for up to ~60s polling
// /api/v1/tasks/{id}; because a scene-by-scene caller generates one image PER SCENE and the
// frontend fans those out, an unbounded path would park dozens of goroutines
// (and outbound connections) for a minute each — the primary goroutine/
// connection-exhaustion vector. A buffered channel is the lightest possible
// semaphore (no new import) and bounds concurrency cluster-process-wide.
var asyncImageSem = make(chan struct{}, 8)

func isAsyncImageModel(id string) bool {
	_, ok := dashScopeAsyncImageModelMap[id]
	return ok
}
func dashScopeAsyncImageModel(id string) string {
	if m, ok := dashScopeAsyncImageModelMap[id]; ok {
		return m
	}
	return id
}

func dashScopeModel(id string) string {
	if m, ok := dashScopeModelMap[id]; ok {
		return m
	}
	return id
}

// isDashScopeMediaModel reports whether a picker id belongs to an image model,
// or a (now-retired) video model id. An image id like "qwen-image-2.0-pro"
// shares the "qwen" prefix the chat router dispatches on, so without this
// guard a crafted /api/chat body could drive a media id onto the text endpoint
// (wasted round-trip + an accept/refund accounting cycle). The retired video
// ids are kept in the check too — nothing routes them anywhere anymore now
// that video generation is gone, but a stale/malicious client still shouldn't
// be able to smuggle one onto the text endpoint. The text paths reject such
// ids loudly up front; this is a self-contained defence independent of any
// handler allowlist.
func isDashScopeMediaModel(id string) bool {
	if _, ok := dashScopeImageModelMap[id]; ok {
		return true
	}
	if _, ok := dashScopeAsyncImageModelMap[id]; ok {
		return true
	}
	_, ok := dashScopeVideoModelMap[id]
	return ok
}
func dashScopeImageModel(id string) string {
	if m, ok := dashScopeImageModelMap[id]; ok {
		return m
	}
	return id
}

// dashScopeMessages converts the request into the OpenAI-compatible message
// list (system prompt prepended). Shared by the streaming + non-streaming
// text paths.
func dashScopeMessages(req CompletionRequest) []Message {
	msgs := make([]Message, 0, len(req.Messages)+1)
	if req.System != "" {
		msgs = append(msgs, Message{Role: "system", Content: req.System})
	}
	return append(msgs, req.Messages...)
}

// dashScopeMessagesFor returns the message list for the DashScope body. For a
// VISION-capable DashScope id (qwen-3.7-max → Qwen-VL) carrying images it builds
// the OpenAI-compatible multimodal content array (text + image_url data-URI
// parts), which Qwen-VL accepts. For every other case — a text-only turn, OR a
// non-vision DashScope id (glm-5.1 / deepseek-v4-pro) even if a defensive client
// somehow attached images — it falls back to the existing plain []Message shape
// so behaviour and cost are byte-for-byte unchanged. The returned value is an
// `any` so the caller can marshal either the []Message or the []map[string]any.
func dashScopeMessagesFor(req CompletionRequest) any {
	if ModelSupportsVision(req.Model) && requestHasImages(req.Messages) {
		// openAIMessages prepends the system turn and emits the multimodal content
		// array for image-bearing messages — Qwen-VL speaks the same OpenAI shape.
		return openAIMessages(req.Model, req.System, req.Messages)
	}
	return dashScopeMessages(req)
}

// streamDashScope speaks the OpenAI-compatible streaming protocol
// (choices[0].delta.content, terminated by "data: [DONE]"). Reasoning models
// (qwen3.x, glm) also emit a delta.reasoning_content field during their
// thinking phase — we forward it through onReasoning (when non-nil) while the
// final answer content still streams through onDelta. onReasoning is OPTIONAL:
// a nil callback (e.g. the WebSearchBrief proxy) silently drops reasoning,
// matching the prior behaviour.
func (c *Client) streamDashScope(ctx context.Context, req CompletionRequest, onDelta func(string), onReasoning func(string)) (*CompletionResponse, error) {
	if c.cfg.DashScopeKey == "" {
		return nil, errors.New("DASHSCOPE_API_KEY not configured")
	}
	// Reject an image/video model id before it reaches the text endpoint: its
	// "qwen" prefix collides with the chat router but it is not a chat model.
	if isDashScopeMediaModel(req.Model) {
		return nil, fmt.Errorf("dashscope: %q is a media model, not a text model", req.Model)
	}
	model := dashScopeModel(req.Model)
	dsBody := map[string]any{
		"model":    model,
		"messages": dashScopeMessagesFor(req),
		"stream":   true,
		// Uniform sampling + output budget across every text model (see the
		// chatSampling* / dashScopeDefaultMaxTokens contract). Without max_tokens
		// these OpenAI-compatible models fall back to DashScope's small default
		// cap (~1.5-2k) and long structured answers get clipped mid-sentence,
		// which finish_reason=="length" then flags as Truncated below.
		"temperature": chatSamplingTemperature,
		"top_p":       chatSamplingTopP,
		"max_tokens":  maxTokensOr(req, dashScopeDefaultMaxTokens),
	}
	// enable_search is a QWEN-ONLY feature on DashScope (GLM/DeepSeek ignore it,
	// so the handler routes those through a Qwen search proxy instead). On the
	// intl endpoint search_strategy must be "agent". Note: the OpenAI-compatible
	// protocol grounds the answer but does NOT return source URLs.
	if req.WebSearch && strings.HasPrefix(req.Model, "qwen") {
		dsBody["enable_search"] = true
		dsBody["search_options"] = map[string]any{"search_strategy": "agent"}
	}
	body, _ := json.Marshal(dsBody)
	url := c.dashScopeBase() + "/compatible-mode/v1/chat/completions"
	r, err := http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	r.Header.Set("Authorization", "Bearer "+c.cfg.DashScopeKey)
	r.Header.Set("content-type", "application/json")
	res, err := c.httpStream.Do(r)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode >= 400 {
		raw, _ := io.ReadAll(res.Body)
		return nil, fmt.Errorf("dashscope stream: %s: %s", res.Status, truncBody(raw))
	}

	var full strings.Builder
	truncated := false
	sc := bufio.NewScanner(res.Body)
	// 1 MiB per-line cap, same OOM-defence as the other SSE parsers in client.go.
	sc.Buffer(make([]byte, 0, 64*1024), 1<<20)
	for sc.Scan() {
		line := sc.Text()
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		if data == "[DONE]" {
			break
		}
		// Surface a mid-stream error object instead of swallowing it. Check this
		// FIRST and independently of the content-chunk decode: a malformed or
		// non-chunk-shaped error frame must not be dropped by the `continue`
		// below before we ever test it for an error envelope.
		var derr struct {
			Error struct {
				Message string `json:"message"`
			} `json:"error"`
		}
		if json.Unmarshal([]byte(data), &derr) == nil && derr.Error.Message != "" {
			// Return the partial answer alongside the error (mirrors streamOpenAI's
			// error-after-partial contract) instead of dropping everything streamed
			// so far: deltas up to here were already sent to the client via onDelta,
			// so the caller keeps a coherent partial + knows it failed (delivered>0 ⇒
			// no refund, matching the partial-delivery billing policy).
			return &CompletionResponse{Provider: "dashscope", Model: model, Content: full.String(), Truncated: truncated},
				fmt.Errorf("dashscope stream error: %s", derr.Error.Message)
		}
		var chunk struct {
			Choices []struct {
				Delta struct {
					Content string `json:"content"`
					// Reasoning models (qwen3.x / glm) stream their thinking phase
					// here before the answer content; forwarded to onReasoning.
					ReasoningContent string `json:"reasoning_content"`
				} `json:"delta"`
				FinishReason string `json:"finish_reason"`
			} `json:"choices"`
		}
		if err := json.Unmarshal([]byte(data), &chunk); err != nil {
			continue
		}
		if len(chunk.Choices) > 0 {
			// finish_reason=="length" means the answer was clipped at the token
			// ceiling; "content_filter" means it was cut by the safety filter.
			// Either way the text is incomplete, so flag it as truncated rather
			// than presenting a mid-sentence cutoff as a finished answer.
			if fr := chunk.Choices[0].FinishReason; fr == "length" || fr == "content_filter" {
				truncated = true
			}
			// Reasoning tokens go to onReasoning (nil-safe), NOT into `full` — the
			// answer content is the canonical text we persist and stream visibly.
			if onReasoning != nil && chunk.Choices[0].Delta.ReasoningContent != "" {
				onReasoning(chunk.Choices[0].Delta.ReasoningContent)
			}
			if chunk.Choices[0].Delta.Content != "" {
				full.WriteString(chunk.Choices[0].Delta.Content)
				onDelta(chunk.Choices[0].Delta.Content)
			}
		}
	}
	if err := sc.Err(); err != nil {
		// A single SSE frame exceeding the 1 MiB per-line cap surfaces as
		// bufio.ErrTooLong. The deltas up to that point were already streamed to
		// the client, so treat it as end-of-stream and keep the partial answer
		// rather than discarding everything with a hard error-after-partial.
		if !errors.Is(err, bufio.ErrTooLong) || full.Len() == 0 {
			return nil, fmt.Errorf("dashscope stream read: %w", err)
		}
		truncated = true
	}
	// A reasoning model (qwen3.x / glm) can emit an entire turn as
	// reasoning_content with no answer delta, leaving full empty. Returning a
	// nil error here makes the handler bill the op and render a silent blank
	// answer, so surface it as an explicit error (which triggers a refund).
	if full.Len() == 0 {
		return nil, errors.New("dashscope stream: model returned no answer content")
	}
	return &CompletionResponse{Provider: "dashscope", Model: model, Content: full.String(), Truncated: truncated}, nil
}

// callDashScope is the non-streaming twin used by Complete().
func (c *Client) callDashScope(ctx context.Context, req CompletionRequest) (*CompletionResponse, error) {
	if c.cfg.DashScopeKey == "" {
		return nil, errors.New("DASHSCOPE_API_KEY not configured")
	}
	// Mirror streamDashScope: reject a media model id before the text endpoint.
	if isDashScopeMediaModel(req.Model) {
		return nil, fmt.Errorf("dashscope: %q is a media model, not a text model", req.Model)
	}
	model := dashScopeModel(req.Model)
	// Mirror streamDashScope: same uniform sampling + output budget so the
	// non-streaming twin produces output of the same shape and length.
	dsBody := map[string]any{
		"model":       model,
		"messages":    dashScopeMessagesFor(req),
		"temperature": chatSamplingTemperature,
		"top_p":       chatSamplingTopP,
		"max_tokens":  maxTokensOr(req, dashScopeDefaultMaxTokens),
	}
	// Mirror streamDashScope: enable_search is QWEN-ONLY on DashScope; without
	// this the non-streaming twin would silently drop a qwen WebSearch request.
	if req.WebSearch && strings.HasPrefix(req.Model, "qwen") {
		dsBody["enable_search"] = true
		dsBody["search_options"] = map[string]any{"search_strategy": "agent"}
	}
	body, _ := json.Marshal(dsBody)
	url := c.dashScopeBase() + "/compatible-mode/v1/chat/completions"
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
		return nil, fmt.Errorf("dashscope: %s: %s", res.Status, truncBody(raw))
	}
	var out struct {
		Choices []struct {
			Message Message `json:"message"`
		} `json:"choices"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, fmt.Errorf("dashscope: decode response: %w", err)
	}
	text := ""
	if len(out.Choices) > 0 {
		text = out.Choices[0].Message.Content
	}
	// Mirror streamDashScope: an empty answer (no choices, or a reasoning-only
	// turn with empty content) must be an error so the handler refunds the op
	// instead of billing a silent blank message.
	if text == "" {
		return nil, errors.New("dashscope: model returned no answer content")
	}
	return &CompletionResponse{Provider: "dashscope", Model: model, Content: text}, nil
}

// ─── Tool use / function calling (Agent Mode) ───────────────────────────────

// ToolDef is an OpenAI-compatible function tool exposed to the model.
type ToolDef struct {
	Name        string
	Description string
	Parameters  map[string]any // JSON Schema object
}

// ToolCall is the model's request to invoke a tool.
type ToolCall struct {
	ID        string
	Name      string
	Arguments string // raw JSON
}

// ChatWithTools runs ONE OpenAI-compatible chat round against DashScope with
// function tools. `messages` is the raw OpenAI messages array — the caller owns
// the roles (system/user/assistant-with-tool_calls/tool) so an agent loop can
// thread state across rounds. Returns the assistant's text content and any
// tool calls it requested. Validated live: qwen3.7-max returns tool_calls.
func (c *Client) ChatWithTools(ctx context.Context, model string, messages []map[string]any, tools []ToolDef) (string, []ToolCall, error) {
	if c.cfg.DashScopeKey == "" {
		return "", nil, errors.New("DASHSCOPE_API_KEY not configured")
	}
	toolDefs := make([]map[string]any, 0, len(tools))
	for _, t := range tools {
		toolDefs = append(toolDefs, map[string]any{
			"type":     "function",
			"function": map[string]any{"name": t.Name, "description": t.Description, "parameters": t.Parameters},
		})
	}
	payload := map[string]any{"model": dashScopeModel(model), "messages": messages}
	if len(toolDefs) > 0 {
		payload["tools"] = toolDefs
		payload["tool_choice"] = "auto"
	}
	body, _ := json.Marshal(payload)
	url := c.dashScopeBase() + "/compatible-mode/v1/chat/completions"
	r, err := http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(body))
	if err != nil {
		return "", nil, err
	}
	r.Header.Set("Authorization", "Bearer "+c.cfg.DashScopeKey)
	r.Header.Set("content-type", "application/json")
	res, err := c.http.Do(r)
	if err != nil {
		return "", nil, err
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	if res.StatusCode >= 400 {
		return "", nil, fmt.Errorf("dashscope tools: %s: %s", res.Status, truncBody(raw))
	}
	var out struct {
		Choices []struct {
			Message struct {
				Content   string `json:"content"`
				ToolCalls []struct {
					ID       string `json:"id"`
					Function struct {
						Name      string `json:"name"`
						Arguments string `json:"arguments"`
					} `json:"function"`
				} `json:"tool_calls"`
			} `json:"message"`
		} `json:"choices"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return "", nil, fmt.Errorf("dashscope tools: decode: %w", err)
	}
	if len(out.Choices) == 0 {
		return "", nil, errors.New("dashscope tools: empty response")
	}
	msg := out.Choices[0].Message
	calls := make([]ToolCall, 0, len(msg.ToolCalls))
	for _, tc := range msg.ToolCalls {
		calls = append(calls, ToolCall{ID: tc.ID, Name: tc.Function.Name, Arguments: tc.Function.Arguments})
	}
	return msg.Content, calls, nil
}

// ─── Image (synchronous) ────────────────────────────────────────────────────

// ImageOptions are the user-tunable generation controls. Zero values mean
// "model default": Seed 0 = random, empty Size = 1024*1024, N <= 0 = 1.
type ImageOptions struct {
	NegativePrompt string
	Size           string // "<w>*<h>", e.g. "1280*720"
	Seed           int
	N              int // batch count (clamped 1..4 by the caller)
	// InputImageURL, when set, conditions generation on a reference image
	// (image-to-image / product photo). A data URI or public URL. Only the
	// DashScope multimodal path uses it; OpenAI/async image paths ignore it.
	InputImageURL string
}

// GenerateImage renders 1..N images from a prompt and returns EVERY result URL.
// The multimodal-generation endpoint is synchronous (~10-30 s, within the 120 s
// non-stream client timeout) and accepts negative_prompt / seed / n / size
// (validated live). modelID is a UI picker id.
// isGoogleImageModel reports whether a UI image model id routes to Google's
// Gemini image models on Vertex AI (the "Nano Banana" family): gemini-*-image.
// They are served via generateContent with IMAGE output using ADC / Workload
// Identity — no API key.
func isGoogleImageModel(id string) bool {
	return strings.HasPrefix(id, "gemini-") && strings.Contains(id, "image")
}

// generateGoogleImage calls a Vertex Gemini image model and returns the
// generated image(s) as data: URIs. Auth is ADC (the pod's attached service
// account via Workload Identity) — NO API key. These models are served ONLY
// from the "global" endpoint. generateContent yields one image per call, so N
// is satisfied by looping; we fail only if ZERO images come back.
func (c *Client) generateGoogleImage(ctx context.Context, modelID, prompt string, opts ImageOptions) ([]string, error) {
	if c.cfg.VertexProject == "" {
		return nil, errors.New("GOOGLE_CLOUD_PROJECT (Vertex) not configured for image generation")
	}
	location := c.cfg.VertexLocation
	if location == "" {
		location = "global"
	}
	model := mapGeminiModel(modelID) // gemini-*-image ids pass through unchanged

	// Content parts: an optional reference image (image-to-image) BEFORE the text
	// prompt, matching the multimodal convention. The ref arrives as a data: URI.
	parts := []map[string]any{}
	if u := strings.TrimSpace(opts.InputImageURL); strings.HasPrefix(u, "data:") {
		if i := strings.Index(u, ","); i > 0 {
			meta, data := u[len("data:"):i], u[i+1:]
			mime := meta
			if j := strings.Index(meta, ";"); j >= 0 {
				mime = meta[:j]
			}
			if mime == "" {
				mime = "image/png"
			}
			parts = append(parts, map[string]any{"inline_data": map[string]any{"mime_type": mime, "data": data}})
		}
	}
	parts = append(parts, map[string]any{"text": prompt})

	body, _ := json.Marshal(map[string]any{
		"contents":         []map[string]any{{"role": "user", "parts": parts}},
		"generationConfig": map[string]any{"responseModalities": []string{"IMAGE"}},
	})

	ts, err := c.vertexTokenSource()
	if err != nil {
		return nil, err
	}
	tok, err := ts.Token()
	if err != nil {
		return nil, fmt.Errorf("vertex token: %w", err)
	}
	url := fmt.Sprintf(
		"https://%s/v1/projects/%s/locations/%s/publishers/google/models/%s:generateContent",
		vertexHost(location), c.cfg.VertexProject, location, model,
	)

	n := opts.N
	if n < 1 {
		n = 1
	}
	if n > 4 {
		n = 4
	}

	out := make([]string, 0, n)
	var lastErr error
	for i := 0; i < n; i++ {
		r, rerr := http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(body))
		if rerr != nil {
			return nil, rerr
		}
		r.Header.Set("Authorization", "Bearer "+tok.AccessToken)
		r.Header.Set("content-type", "application/json")
		res, derr := c.http.Do(r)
		if derr != nil {
			lastErr = derr
			continue
		}
		// Bound the read to ONE base64 image + JSON envelope (this loop fetches one
		// image per iteration), capped so a hostile/malfunctioning upstream can't
		// stream an unbounded body into memory before the media service's 30 MiB cap
		// ever applies. Read one byte past the budget so an overflow is detectable.
		imgLimit := int64(maxImageAssetBytes) + imageReadSlack
		raw, _ := io.ReadAll(io.LimitReader(res.Body, imgLimit+1))
		res.Body.Close()
		if res.StatusCode >= 400 {
			lastErr = fmt.Errorf("vertex image: %s: %s", res.Status, truncBody(raw))
			continue
		}
		if int64(len(raw)) > imgLimit {
			lastErr = fmt.Errorf("vertex image: response body exceeds %d bytes", imgLimit)
			continue
		}
		var parsed struct {
			Candidates []struct {
				Content struct {
					Parts []struct {
						InlineData struct {
							MimeType string `json:"mimeType"`
							Data     string `json:"data"`
						} `json:"inlineData"`
					} `json:"parts"`
				} `json:"content"`
			} `json:"candidates"`
		}
		if jerr := json.Unmarshal(raw, &parsed); jerr != nil {
			lastErr = jerr
			continue
		}
		for _, cand := range parsed.Candidates {
			for _, p := range cand.Content.Parts {
				if p.InlineData.Data != "" {
					mime := p.InlineData.MimeType
					if mime == "" {
						mime = "image/png"
					}
					out = append(out, "data:"+mime+";base64,"+p.InlineData.Data)
				}
			}
		}
	}
	if len(out) == 0 {
		if lastErr != nil {
			return nil, lastErr
		}
		return nil, errors.New("vertex image: no image returned")
	}
	return out, nil
}

func (c *Client) GenerateImage(ctx context.Context, modelID, prompt string, opts ImageOptions) ([]string, error) {
	// OpenAI image models (gpt-image-*) take a different API + return base64;
	// route them out before the DashScope path.
	if IsOpenAIImageModel(modelID) {
		return c.generateImageOpenAI(ctx, modelID, prompt, opts)
	}
	// xAI Grok image models (grok-imagine-image*) — OpenAI-compatible images API
	// on api.x.ai, base64 results returned as data: URIs (see xai.go).
	if c.IsXAIImageModel(modelID) {
		return c.generateImageXAI(ctx, modelID, prompt, opts)
	}
	// Google "Nano Banana" (Gemini image models on Vertex AI) — generateContent
	// with IMAGE output, authenticated by the pod's attached service account
	// (ADC / Workload Identity), no API key.
	if isGoogleImageModel(modelID) {
		return c.generateGoogleImage(ctx, modelID, prompt, opts)
	}
	// Classic Wan t2i models live on the async text2image endpoint (submit+poll),
	// not the synchronous multimodal one below.
	if isAsyncImageModel(modelID) {
		return c.generateImageAsync(ctx, modelID, prompt, opts)
	}
	if c.cfg.DashScopeKey == "" {
		return nil, errors.New("DASHSCOPE_API_KEY not configured")
	}
	model := dashScopeImageModel(modelID)
	size := opts.Size
	if size == "" {
		size = "1024*1024"
	}
	params := map[string]any{"size": size}
	if strings.TrimSpace(opts.NegativePrompt) != "" {
		params["negative_prompt"] = opts.NegativePrompt
	}
	if opts.Seed > 0 {
		params["seed"] = opts.Seed
	}
	// Defensively honour the documented 1..4 contract regardless of caller, so a
	// caller that forgets to pre-clamp cannot amplify cost/quota upstream.
	if opts.N > 4 {
		opts.N = 4
	}
	if opts.N >= 1 {
		params["n"] = opts.N
	}
	// Content parts: a reference image (image-to-image) comes BEFORE the text, the
	// conventional order for the multimodal models; plain prompt otherwise.
	content := []map[string]any{}
	if strings.TrimSpace(opts.InputImageURL) != "" {
		content = append(content, map[string]any{"image": opts.InputImageURL})
	}
	content = append(content, map[string]any{"text": prompt})
	body, _ := json.Marshal(map[string]any{
		"model": model,
		"input": map[string]any{
			"messages": []map[string]any{
				{"role": "user", "content": content},
			},
		},
		"parameters": params,
	})
	url := c.dashScopeBase() + "/api/v1/services/aigc/multimodal-generation/generation"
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
		return nil, fmt.Errorf("dashscope image: %s: %s", res.Status, truncBody(raw))
	}
	var out struct {
		Output struct {
			Choices []struct {
				Message struct {
					Content []struct {
						Image string `json:"image"`
					} `json:"content"`
				} `json:"message"`
			} `json:"choices"`
		} `json:"output"`
		Code    string `json:"code"`
		Message string `json:"message"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, fmt.Errorf("dashscope image: decode: %w", err)
	}
	// DashScope returns 200 with a top-level code/message on logical failures.
	if out.Code != "" {
		return nil, fmt.Errorf("dashscope image: %s: %s", out.Code, out.Message)
	}
	var urls []string
	for _, ch := range out.Output.Choices {
		for _, part := range ch.Message.Content {
			if part.Image != "" {
				urls = append(urls, part.Image)
			}
		}
	}
	if len(urls) == 0 {
		return nil, errors.New("dashscope image: no image in response")
	}
	return urls, nil
}

// ─── Image (async text2image — classic Wan t2i) ─────────────────────────────

type imageTask struct {
	status string
	urls   []string
}

// generateImageAsync renders images via the ASYNC text2image/image-synthesis
// endpoint used by the classic Wan t2i models (wan2.x-t2i-*). Submit returns a
// task_id; we poll the shared /api/v1/tasks/{id} until SUCCEEDED, then return
// every output.results[].url. These finish in ~8-15s (validated live) — well
// inside the request budget — so we block here rather than push submit+poll up
// to the frontend (the image flow is a single sync call, unlike video).
func (c *Client) generateImageAsync(ctx context.Context, modelID, prompt string, opts ImageOptions) ([]string, error) {
	if c.cfg.DashScopeKey == "" {
		return nil, errors.New("DASHSCOPE_API_KEY not configured")
	}
	model := dashScopeAsyncImageModel(modelID)
	// Async text2image models (classic Wan t2i) have no image-conditioning input;
	// if the caller passed a product reference, it is silently dropped here. Log it
	// so an unexpected no-op image-to-image is visible instead of mystifying.
	if strings.TrimSpace(opts.InputImageURL) != "" {
		log.Printf("dashscope image: model %q is async text2image and does not support image-to-image; ignoring InputImageURL", modelID)
	}
	size := opts.Size
	if size == "" {
		size = "1024*1024"
	}
	input := map[string]any{"prompt": prompt}
	if strings.TrimSpace(opts.NegativePrompt) != "" {
		input["negative_prompt"] = opts.NegativePrompt
	}
	params := map[string]any{"size": size}
	if opts.Seed > 0 {
		params["seed"] = opts.Seed
	}
	if opts.N > 4 {
		opts.N = 4
	}
	if opts.N >= 1 {
		params["n"] = opts.N
	}
	body, _ := json.Marshal(map[string]any{"model": model, "input": input, "parameters": params})
	url := c.dashScopeBase() + "/api/v1/services/aigc/text2image/image-synthesis"
	r, err := http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	r.Header.Set("Authorization", "Bearer "+c.cfg.DashScopeKey)
	r.Header.Set("content-type", "application/json")
	r.Header.Set("X-DashScope-Async", "enable")
	res, err := c.http.Do(r)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	if res.StatusCode >= 400 {
		return nil, fmt.Errorf("dashscope image submit: %s: %s", res.Status, truncBody(raw))
	}
	var sub struct {
		Output struct {
			TaskID string `json:"task_id"`
		} `json:"output"`
		Code    string `json:"code"`
		Message string `json:"message"`
	}
	if err := json.Unmarshal(raw, &sub); err != nil {
		return nil, fmt.Errorf("dashscope image submit: decode: %w", err)
	}
	if sub.Code != "" {
		return nil, fmt.Errorf("dashscope image submit: %s: %s", sub.Code, sub.Message)
	}
	if sub.Output.TaskID == "" {
		return nil, errors.New("dashscope image submit: no task_id")
	}
	// Bound concurrent in-flight polls so a film's fanned-out scene batch can't
	// park dozens of goroutines (each holding an outbound connection) for ~60s.
	// Acquire AFTER submit (so the task is already queued upstream) and respect
	// ctx cancellation while waiting for a slot.
	select {
	case asyncImageSem <- struct{}{}:
		defer func() { <-asyncImageSem }()
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	// Poll the shared task endpoint. ~8-15s typical; the 40×1.5s = 60s cap stays
	// well inside the request budget. A FAILED/empty terminal state returns an
	// error so the media handler refunds the charge.
	// Single reusable ticker instead of allocating a fresh time.After timer each
	// iteration (40 timers/job, kept alive until fire even after early return).
	ticker := time.NewTicker(1500 * time.Millisecond)
	defer ticker.Stop()
	for i := 0; i < 40; i++ {
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-ticker.C:
		}
		task, err := c.pollImageTask(ctx, sub.Output.TaskID)
		if err != nil {
			return nil, err
		}
		switch task.status {
		case "SUCCEEDED":
			if len(task.urls) == 0 {
				return nil, errors.New("dashscope image: SUCCEEDED with no results")
			}
			return task.urls, nil
		case "FAILED", "UNKNOWN":
			return nil, fmt.Errorf("dashscope image: task %s", task.status)
		}
	}
	return nil, errors.New("dashscope image: timed out waiting for task")
}

// pollImageTask fetches one async text2image task's state. Same /api/v1/tasks/
// endpoint as video, but the result is output.results[].url (1..n images).
func (c *Client) pollImageTask(ctx context.Context, taskID string) (imageTask, error) {
	if !validTaskID(taskID) {
		return imageTask{}, errors.New("dashscope image poll: invalid task id")
	}
	url := c.dashScopeBase() + "/api/v1/tasks/" + taskID
	r, err := http.NewRequestWithContext(ctx, "GET", url, nil)
	if err != nil {
		return imageTask{}, err
	}
	r.Header.Set("Authorization", "Bearer "+c.cfg.DashScopeKey)
	res, err := c.http.Do(r)
	if err != nil {
		return imageTask{}, err
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	if res.StatusCode >= 400 {
		return imageTask{}, fmt.Errorf("dashscope image poll: %s: %s", res.Status, truncBody(raw))
	}
	var out struct {
		Code    string `json:"code"`
		Message string `json:"message"`
		Output  struct {
			TaskStatus string `json:"task_status"`
			Results    []struct {
				URL string `json:"url"`
			} `json:"results"`
		} `json:"output"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return imageTask{}, fmt.Errorf("dashscope image poll: decode: %w", err)
	}
	// DashScope returns HTTP 200 with a top-level {code,message} on logical
	// failures — surface it immediately instead of spinning until timeout.
	if out.Code != "" {
		return imageTask{}, fmt.Errorf("dashscope image poll: %s: %s", out.Code, out.Message)
	}
	t := imageTask{status: out.Output.TaskStatus}
	for _, rs := range out.Output.Results {
		if rs.URL != "" {
			t.urls = append(t.urls, rs.URL)
		}
	}
	return t, nil
}

// VideoTask is the polled state of an async video-synthesis job.
type VideoTask struct {
	Status string // PENDING / RUNNING / SUCCEEDED / FAILED / UNKNOWN (CANCELED normalised to FAILED)
	URL    string // populated only when Status == SUCCEEDED
}

// VideoOptions are the user-tunable video controls. The frontend (which knows
// each model's capabilities, see lib/models.ts videoParamsFor) sends EITHER a
// Size (classic Wan t2v, a fixed valid-size set → aspect+480p/1080p) OR a
// Resolution (wan2.7/happyhorse refiner models → 720P/1080P at fixed 16:9, they
// ignore size). Duration is seconds (4-15; 0 = model default, ~5s).
type VideoOptions struct {
	Size       string // "<w>*<h>", e.g. "1920*1080" — classic Wan t2v
	Resolution string // "720P"/"1080P" (DashScope, uppercase) or "720p"/"1080p" (Veo, lowercase) — see the model-specific submit function for which case it expects
	Duration   int    // seconds (0 = model default)
	// Aspect carries the raw aspect ratio string (e.g. "16:9"/"9:16") straight
	// from the request. DashScope models derive their geometry from Size or
	// Resolution instead and ignore this; Veo takes it directly as its
	// top-level `aspectRatio` parameter (a separate field from resolution).
	Aspect string
	// ImageURL, when set, switches the job to IMAGE-TO-VIDEO: the model animates
	// this start image guided by the prompt. Accepts a public URL or a base64
	// data URI ("data:image/...;base64,..."). Used to seed each
	// clip with the scene image the image-model generated.
	ImageURL string
}

// SubmitVideo kicks off an async text-to-video job (or image-to-video when
// opts.ImageURL is set) and returns its task id.
// The X-DashScope-Async header is REQUIRED — without it the endpoint 400s with
// a confusing "url error". The caller polls PollVideo until the task finishes.
func (c *Client) SubmitVideo(ctx context.Context, modelID, prompt string, opts VideoOptions) (string, error) {
	// Google Veo — a genuinely different provider/protocol (Vertex AI
	// predictLongRunning, ADC auth, no DashScope key) — route out before any
	// DashScope-specific logic below.
	if isVeoModel(modelID) {
		return c.submitVeoVideo(ctx, modelID, prompt, opts)
	}
	// xAI Grok video (grok-imagine-video*) — a different provider (api.x.ai,
	// XAIKey, its own request_id async protocol). Route out before DashScope.
	if isXAIVideoModel(modelID) {
		return c.submitXAIVideo(ctx, modelID, prompt, opts)
	}
	if c.cfg.DashScopeKey == "" {
		return "", errors.New("DASHSCOPE_API_KEY not configured")
	}
	model := dashScopeVideoModel(modelID)
	// Image-to-video: a seed image switches the job to the model's i2v variant and
	// rides along as input.img_url (the model animates the image, guided by the
	// prompt). Without it this stays a plain text-to-video job, unchanged.
	input := map[string]any{"prompt": prompt}
	isI2V := false
	if opts.ImageURL != "" {
		// Only go image-to-video when the model HAS an i2v variant — otherwise an
		// img_url attached to a text-to-video model code is rejected by the
		// provider. No i2v code → stay text-to-video and drop the seed image.
		if m, ok := dashScopeVideoI2VModelMap[modelID]; ok {
			model = m
			input["img_url"] = opts.ImageURL
			isI2V = true
		} else {
			// A seed image was supplied for a model with no i2v variant: the clip
			// silently degrades to text-to-video (the seed image is dropped). Log
			// once so this config-level downgrade is observable rather than an
			// invisible quality regression. (If a new video model is added to
			// dashScopeVideoModelMap, mirror it in dashScopeVideoI2VModelMap.)
			log.Printf("dashscope video: model %q has no i2v variant; ignoring seed image and falling back to text-to-video", modelID)
		}
	}
	// Refiner models (wan2.7/happyhorse) take `resolution` and ignore `size`;
	// classic Wan t2v take `size`. The frontend sends exactly one. Duration
	// (validated live: respected up to 15s) is sent whenever set.
	//
	// For image-to-video the OUTPUT dimensions are governed by the start image's
	// aspect ratio, so an explicit conflicting size/resolution can be rejected by
	// the provider or force a letterboxed/stretched clip. Omit it in the i2v
	// branch and let the seed image drive the geometry.
	params := map[string]any{}
	if !isI2V {
		if opts.Resolution != "" {
			params["resolution"] = opts.Resolution
		} else {
			size := opts.Size
			if size == "" {
				size = "1280*720"
			}
			params["size"] = size
		}
	}
	if opts.Duration > 0 {
		params["duration"] = opts.Duration
	}
	body, _ := json.Marshal(map[string]any{
		"model":      model,
		"input":      input,
		"parameters": params,
	})
	url := c.dashScopeBase() + "/api/v1/services/aigc/video-generation/video-synthesis"
	r, err := http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(body))
	if err != nil {
		return "", err
	}
	r.Header.Set("Authorization", "Bearer "+c.cfg.DashScopeKey)
	r.Header.Set("content-type", "application/json")
	r.Header.Set("X-DashScope-Async", "enable")
	res, err := c.http.Do(r)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	if res.StatusCode >= 400 {
		return "", fmt.Errorf("dashscope video submit: %s: %s", res.Status, truncBody(raw))
	}
	var out struct {
		Output struct {
			TaskID string `json:"task_id"`
		} `json:"output"`
		Code    string `json:"code"`
		Message string `json:"message"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return "", fmt.Errorf("dashscope video submit: decode: %w", err)
	}
	if out.Code != "" {
		return "", fmt.Errorf("dashscope video submit: %s: %s", out.Code, out.Message)
	}
	if out.Output.TaskID == "" {
		return "", errors.New("dashscope video submit: no task_id in response")
	}
	return out.Output.TaskID, nil
}

// PollVideo fetches the current state of an async video task. The frontend
// polls this until Status is SUCCEEDED (URL ready) or FAILED. modelID is needed
// (not just the opaque taskID) because Veo's poll endpoint is scoped to the
// same publisher-model resource path the submit call used — DashScope's task
// endpoint ignores it.
func (c *Client) PollVideo(ctx context.Context, modelID, taskID string) (VideoTask, error) {
	if isVeoModel(modelID) {
		return c.pollVeoVideo(ctx, modelID, taskID)
	}
	// xAI Grok video — poll its request_id and inline the finished clip (see xai.go).
	if isXAIVideoModel(modelID) {
		return c.pollXAIVideo(ctx, taskID)
	}
	if c.cfg.DashScopeKey == "" {
		return VideoTask{}, errors.New("DASHSCOPE_API_KEY not configured")
	}
	if !validTaskID(taskID) {
		return VideoTask{}, errors.New("dashscope video poll: invalid task id")
	}
	url := c.dashScopeBase() + "/api/v1/tasks/" + taskID
	r, err := http.NewRequestWithContext(ctx, "GET", url, nil)
	if err != nil {
		return VideoTask{}, err
	}
	r.Header.Set("Authorization", "Bearer "+c.cfg.DashScopeKey)
	res, err := c.http.Do(r)
	if err != nil {
		return VideoTask{}, err
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	if res.StatusCode >= 400 {
		return VideoTask{}, fmt.Errorf("dashscope video poll: %s: %s", res.Status, truncBody(raw))
	}
	var out struct {
		Output struct {
			TaskStatus string `json:"task_status"`
			VideoURL   string `json:"video_url"`
		} `json:"output"`
		Code    string `json:"code"`
		Message string `json:"message"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return VideoTask{}, fmt.Errorf("dashscope video poll: decode: %w", err)
	}
	// DashScope can return HTTP 200 with a top-level error envelope; surface it
	// as an error so the caller stops polling instead of spinning forever.
	if out.Code != "" {
		return VideoTask{}, fmt.Errorf("dashscope video poll: %s: %s", out.Code, out.Message)
	}
	// DashScope can terminally CANCEL a task (e.g. moderation / content rejected)
	// or report UNKNOWN (an expired/purged task id — terminal per DashScope's
	// task_status enum, and already treated as terminal-failed on the async image
	// path). Normalise both to FAILED so handlePollVideo terminalises + refunds
	// and the client stops polling a dead task, instead of passing the raw status
	// through and spinning until the frontend's poll timeout (which refunds nothing).
	status := out.Output.TaskStatus
	if status == "CANCELED" || status == "UNKNOWN" {
		status = "FAILED"
	}
	return VideoTask{Status: status, URL: out.Output.VideoURL}, nil
}

// GenerateOmniVideo returns the generated clip as raw bytes + mime type. The
// caller (media.go's handleSubmitVideo) special-cases the "gemini-omni-flash"
// UI model id directly — this synchronous method is never routed through
// SubmitVideo/PollVideo's async dispatch, unlike Veo.
func (c *Client) GenerateOmniVideo(ctx context.Context, prompt string, opts VideoOptions) ([]byte, string, error) {
	if c.cfg.VertexProject == "" {
		return nil, "", errors.New("GOOGLE_CLOUD_PROJECT (Vertex) not configured for video generation")
	}
	parts := []map[string]any{}
	if mime, data, ok := parseDataURI(opts.ImageURL); ok {
		parts = append(parts, map[string]any{"inline_data": map[string]any{"mime_type": mime, "data": data}})
	}
	parts = append(parts, map[string]any{"text": prompt})

	body, _ := json.Marshal(map[string]any{
		"contents":         []map[string]any{{"role": "user", "parts": parts}},
		"generationConfig": map[string]any{"responseModalities": []string{"TEXT", "VIDEO"}},
	})

	ts, err := c.vertexTokenSource()
	if err != nil {
		return nil, "", err
	}
	tok, err := ts.Token()
	if err != nil {
		return nil, "", fmt.Errorf("vertex token: %w", err)
	}
	url := fmt.Sprintf(
		"https://aiplatform.googleapis.com/v1/projects/%s/locations/global/publishers/google/models/%s:generateContent",
		c.cfg.VertexProject, geminiOmniFlashModel,
	)
	r, err := http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(body))
	if err != nil {
		return nil, "", err
	}
	r.Header.Set("Authorization", "Bearer "+tok.AccessToken)
	r.Header.Set("content-type", "application/json")
	// Video generation can run well past a typical HTTP timeout — use the
	// no-deadline streaming client (the caller supplies its own generous ctx
	// deadline; see media.go's background goroutine) instead of the 120s-capped
	// default client every other synchronous call in this file uses.
	res, err := c.httpStream.Do(r)
	if err != nil {
		return nil, "", err
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(res.Body)
	if err != nil {
		return nil, "", err
	}
	if res.StatusCode >= 400 {
		return nil, "", fmt.Errorf("vertex omni video: %s: %s", res.Status, truncBody(raw))
	}
	var parsed struct {
		Candidates []struct {
			Content struct {
				Parts []struct {
					InlineData struct {
						MimeType string `json:"mimeType"`
						Data     string `json:"data"`
					} `json:"inlineData"`
				} `json:"parts"`
			} `json:"content"`
		} `json:"candidates"`
	}
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return nil, "", fmt.Errorf("vertex omni video: decode: %w", err)
	}
	for _, cand := range parsed.Candidates {
		for _, p := range cand.Content.Parts {
			if p.InlineData.Data == "" || !strings.HasPrefix(p.InlineData.MimeType, "video/") {
				continue
			}
			data, derr := base64.StdEncoding.DecodeString(p.InlineData.Data)
			if derr != nil {
				return nil, "", fmt.Errorf("vertex omni video: bad base64: %w", derr)
			}
			mime := p.InlineData.MimeType
			if mime == "" {
				mime = "video/mp4"
			}
			return data, mime, nil
		}
	}
	return nil, "", errors.New("vertex omni video: no video returned")
}

func isVeoModel(id string) bool {
	_, ok := veoModelMap[id]
	return ok
}

// submitVeoVideo kicks off a Veo predictLongRunning job and returns Google's
// operation name as the task id (it's a long opaque string, not a short
// DashScope-style id, but media_assets.task_id is TEXT/unbounded so it fits
// unchanged; pollVeoVideo passes it straight back to fetchPredictOperation).
func (c *Client) submitVeoVideo(ctx context.Context, modelID, prompt string, opts VideoOptions) (string, error) {
	if c.cfg.VertexProject == "" {
		return "", errors.New("GOOGLE_CLOUD_PROJECT (Vertex) not configured for video generation")
	}
	model := veoModelMap[modelID]
	instance := map[string]any{"prompt": prompt}
	if opts.ImageURL != "" {
		if mime, data, ok := parseDataURI(opts.ImageURL); ok {
			instance["image"] = map[string]any{"bytesBase64Encoded": data, "mimeType": mime}
		}
		// A non-data-URI ImageURL (shouldn't happen — media.go always base64s the
		// owner-scoped asset first) is silently dropped rather than sent verbatim;
		// Veo's `image` field only accepts inline bytes, not a fetchable URL.
	}
	// Whitelist the aspect ratio Veo actually supports — anything else (including
	// an empty/tampered value) falls back to 16:9, mirroring the same
	// defense-in-depth already applied to size/resolution in media.go.
	aspect := opts.Aspect
	if aspect != "16:9" && aspect != "9:16" {
		aspect = "16:9"
	}
	params := map[string]any{
		"aspectRatio":     aspect,
		"durationSeconds": snapVeoDuration(opts.Duration),
		"sampleCount":     1,
	}
	if opts.Resolution != "" {
		// The frontend sends lowercase ("720p"/"1080p") for Veo specifically (see
		// VEO_CAPS.param="veo" in lib/models.ts) — Veo's own `resolution` enum is
		// lowercase, unlike DashScope's uppercase "720P"/"1080P".
		params["resolution"] = strings.ToLower(opts.Resolution)
	}
	body, _ := json.Marshal(map[string]any{
		"instances":  []map[string]any{instance},
		"parameters": params,
	})

	ts, err := c.vertexTokenSource()
	if err != nil {
		return "", err
	}
	tok, err := ts.Token()
	if err != nil {
		return "", fmt.Errorf("vertex token: %w", err)
	}
	url := fmt.Sprintf(
		"https://%s-aiplatform.googleapis.com/v1/projects/%s/locations/%s/publishers/google/models/%s:predictLongRunning",
		veoLocation, c.cfg.VertexProject, veoLocation, model,
	)
	r, err := http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(body))
	if err != nil {
		return "", err
	}
	r.Header.Set("Authorization", "Bearer "+tok.AccessToken)
	r.Header.Set("content-type", "application/json")
	res, err := c.http.Do(r)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	if res.StatusCode >= 400 {
		return "", fmt.Errorf("vertex veo submit: %s: %s", res.Status, truncBody(raw))
	}
	var out struct {
		Name string `json:"name"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return "", fmt.Errorf("vertex veo submit: decode: %w", err)
	}
	if out.Name == "" {
		return "", errors.New("vertex veo submit: no operation name in response")
	}
	return out.Name, nil
}

// isXAIVideoModel reports whether a video id routes to xAI's async video API.
// Both grok-imagine-video and grok-imagine-video-1.5 share this prefix.
func isXAIVideoModel(id string) bool { return strings.HasPrefix(id, "grok-imagine-video") }

// submitXAIVideo starts an async xAI video job and returns its request id.
// Body: {model, prompt, duration, image?:{url}} — image present ⇒ image-to-video.
func (c *Client) submitXAIVideo(ctx context.Context, modelID, prompt string, opts VideoOptions) (string, error) {
	if c.cfg.XAIKey == "" {
		return "", errors.New("XAI_API_KEY not configured")
	}
	dur := opts.Duration
	switch {
	case dur <= 0:
		dur = 5
	case dur < 4:
		dur = 4
	case dur > 12:
		dur = 12
	}
	payload := map[string]any{
		"model":    modelID,
		"prompt":   prompt,
		"duration": dur,
	}
	if opts.ImageURL != "" {
		payload["image"] = map[string]any{"url": opts.ImageURL}
	}
	body, _ := json.Marshal(payload)
	r, err := http.NewRequestWithContext(ctx, "POST", xaiBase+"/videos/generations", bytes.NewReader(body))
	if err != nil {
		return "", err
	}
	r.Header.Set("Authorization", "Bearer "+c.cfg.XAIKey)
	r.Header.Set("content-type", "application/json")
	res, err := c.http.Do(r)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	if res.StatusCode >= 400 {
		return "", fmt.Errorf("xai video submit: %s: %s", res.Status, truncBody(raw))
	}
	var out struct {
		RequestID string `json:"request_id"`
		ID        string `json:"id"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return "", fmt.Errorf("xai video submit: decode: %w", err)
	}
	id := out.RequestID
	if id == "" {
		id = out.ID
	}
	if id == "" {
		return "", errors.New("xai video submit: no request_id in response")
	}
	return id, nil
}

func dashScopeVideoModel(id string) string {
	if m, ok := dashScopeVideoModelMap[id]; ok {
		return m
	}
	return id
}

// dashScopeVideoI2VModelMap maps the picker ids to their IMAGE-TO-VIDEO codes —
// used when the caller seeds the clip with a start image (image-to-video: animating
// the image the image-model produced). Mirrors the -t2v map with the -i2v
// variant. Both wan2.7 and happyhorse expose i2v; if a code drifts, only this
// map needs updating (the request shape is identical bar input.img_url).
var dashScopeVideoI2VModelMap = map[string]string{
	"happy-horse-1.0":  "happyhorse-1.0-i2v",
	"happy-horse-1.1":  "happyhorse-1.1-i2v", // validated live (2026-07-05)
	"wan2.7-video-pro": "wan2.7-i2v",
	"wan2.6-video":     "wan2.6-i2v", // validated live (2026-07-05)
}

// pollVeoVideo checks a Veo long-running operation. Without an explicit
// storage destination Vertex returns the finished clip inline as base64 (the
// same shape Nano Banana's generateGoogleImage already handles for images) —
// we hand it back as a data: URI so handlePollVideo's existing
// download-vs-decodeDataURI branch (already used for the OpenAI image path)
// picks it up with no network fetch.
func (c *Client) pollVeoVideo(ctx context.Context, modelID, opName string) (VideoTask, error) {
	if c.cfg.VertexProject == "" {
		return VideoTask{}, errors.New("GOOGLE_CLOUD_PROJECT (Vertex) not configured for video generation")
	}
	model := veoModelMap[modelID]
	if model == "" {
		return VideoTask{}, fmt.Errorf("vertex veo poll: unknown model id %q", modelID)
	}
	ts, err := c.vertexTokenSource()
	if err != nil {
		return VideoTask{}, err
	}
	tok, err := ts.Token()
	if err != nil {
		return VideoTask{}, fmt.Errorf("vertex token: %w", err)
	}
	url := fmt.Sprintf(
		"https://%s-aiplatform.googleapis.com/v1/projects/%s/locations/%s/publishers/google/models/%s:fetchPredictOperation",
		veoLocation, c.cfg.VertexProject, veoLocation, model,
	)
	body, _ := json.Marshal(map[string]any{"operationName": opName})
	r, err := http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(body))
	if err != nil {
		return VideoTask{}, err
	}
	r.Header.Set("Authorization", "Bearer "+tok.AccessToken)
	r.Header.Set("content-type", "application/json")
	res, err := c.http.Do(r)
	if err != nil {
		return VideoTask{}, err
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	if res.StatusCode >= 400 {
		return VideoTask{}, fmt.Errorf("vertex veo poll: %s: %s", res.Status, truncBody(raw))
	}
	var out struct {
		Done  bool `json:"done"`
		Error *struct {
			Message string `json:"message"`
		} `json:"error"`
		Response struct {
			Videos []struct {
				GCSURI             string `json:"gcsUri"`
				BytesBase64Encoded string `json:"bytesBase64Encoded"`
				MimeType           string `json:"mimeType"`
			} `json:"videos"`
		} `json:"response"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return VideoTask{}, fmt.Errorf("vertex veo poll: decode: %w", err)
	}
	if !out.Done {
		return VideoTask{Status: "RUNNING"}, nil
	}
	if out.Error != nil {
		log.Printf("vertex veo poll: operation %s failed: %s", opName, out.Error.Message)
		return VideoTask{Status: "FAILED"}, nil
	}
	if len(out.Response.Videos) == 0 {
		log.Printf("vertex veo poll: operation %s done with no videos in response", opName)
		return VideoTask{Status: "FAILED"}, nil
	}
	v := out.Response.Videos[0]
	if v.BytesBase64Encoded != "" {
		mime := v.MimeType
		if mime == "" {
			mime = "video/mp4"
		}
		return VideoTask{Status: "SUCCEEDED", URL: "data:" + mime + ";base64," + v.BytesBase64Encoded}, nil
	}
	if v.GCSURI != "" {
		// We never set a storageUri parameter, so Vertex should always inline the
		// bytes above — a gcsUri-only response means Google changed the default
		// behaviour. Fail loudly rather than silently mishandling a gs:// URI our
		// download() (https + aliyuncs-only SSRF guard) can't fetch anyway.
		log.Printf("vertex veo poll: operation %s returned a gcsUri (%s) with no inline bytes — unsupported, no gs:// fetcher wired up", opName, v.GCSURI)
	}
	return VideoTask{Status: "FAILED"}, nil
}

// pollXAIVideo checks an xAI video job by request id. On completion the clip URL
// is an api.x.ai CDN URL the media service's SSRF-locked download() can't fetch,
// so we inline the bytes here as a data:video/…;base64 URI (mirrors pollVeoVideo)
// — the media layer already decodes that branch locally. Non-terminal states map
// to RUNNING so the caller keeps polling.
func (c *Client) pollXAIVideo(ctx context.Context, requestID string) (VideoTask, error) {
	if c.cfg.XAIKey == "" {
		return VideoTask{}, errors.New("XAI_API_KEY not configured")
	}
	r, err := http.NewRequestWithContext(ctx, "GET", xaiBase+"/videos/"+url.PathEscape(requestID), nil)
	if err != nil {
		return VideoTask{}, err
	}
	r.Header.Set("Authorization", "Bearer "+c.cfg.XAIKey)
	res, err := c.http.Do(r)
	if err != nil {
		return VideoTask{}, err
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	if res.StatusCode >= 400 {
		return VideoTask{}, fmt.Errorf("xai video poll: %s: %s", res.Status, truncBody(raw))
	}
	var out struct {
		Status string `json:"status"`
		Video  struct {
			URL string `json:"url"`
		} `json:"video"`
		URL string `json:"url"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return VideoTask{}, fmt.Errorf("xai video poll: decode: %w", err)
	}
	switch strings.ToLower(strings.TrimSpace(out.Status)) {
	case "done", "completed", "succeeded", "success":
		vurl := out.Video.URL
		if vurl == "" {
			vurl = out.URL
		}
		// "done" with no URL yet: report RUNNING so the caller keeps polling
		// rather than treating an empty URL as a successful (blank) result.
		if vurl == "" {
			return VideoTask{Status: "RUNNING"}, nil
		}
		dataURI, ferr := c.fetchVideoAsDataURI(ctx, vurl)
		if ferr != nil {
			return VideoTask{}, ferr
		}
		return VideoTask{Status: "SUCCEEDED", URL: dataURI}, nil
	case "failed", "error", "canceled", "cancelled", "rejected":
		return VideoTask{Status: "FAILED"}, nil
	default:
		return VideoTask{Status: "RUNNING"}, nil
	}
}

// parseDataURI splits a "data:<mime>;base64,<payload>" string into its mime
// type and raw base64 payload. Returns ok=false for anything else (a plain
// http(s) URL, an empty string, a malformed URI).
func parseDataURI(s string) (mime, data string, ok bool) {
	if !strings.HasPrefix(s, "data:") {
		return "", "", false
	}
	comma := strings.IndexByte(s, ',')
	if comma < 0 {
		return "", "", false
	}
	meta := s[len("data:"):comma]
	mime = meta
	if i := strings.IndexByte(meta, ';'); i >= 0 {
		mime = meta[:i]
	}
	if mime == "" {
		mime = "image/png"
	}
	return mime, s[comma+1:], true
}

// ─── Google Veo (Vertex AI, async predictLongRunning) ──────────────────────
//
// Veo is a genuinely different provider from DashScope: Vertex AI's
// predictLongRunning/fetchPredictOperation protocol, authenticated by the
// pod's attached service account (Workload Identity / ADC) — no API key, same
// vertexTokenSource() the chat + Nano Banana image models already use.
//
// veoModelMap and the "us-central1" region were validated live against the
// real Vertex API (2026-07-05): a predictLongRunning submit against each id
// below returns 200 with a real operation name in that region; the fictional
// "3.1" ids 404 in every OTHER region tried (us-east4, europe-west4, global),
// so this region is NOT interchangeable with the chat models' VertexLocation.
var veoModelMap = map[string]string{
	"veo-3.1":      "veo-3.1-generate-001",
	"veo-3.1-fast": "veo-3.1-fast-generate-001",
	"veo-3.1-lite": "veo-3.1-lite-generate-001",
}

// Validated live (2026-07-05): only reachable at the GLOBAL endpoint (bare
// aiplatform.googleapis.com, no region prefix) — every regional host 404s.
// generateContent additionally REQUIRES responseModalities to list BOTH
// "TEXT" and "VIDEO" together (VIDEO alone 400s: "this model requires both
// text and video response modalities"). The account hit a 429 quota-exceeded
// on the full end-to-end call (a real generation, not a 404/400), so the
// request shape is confirmed correct even though a complete round-trip
// couldn't be observed under the current per-minute quota — request a Vertex
// AI quota increase for this preview model before relying on it at volume.
const geminiOmniFlashModel = "gemini-omni-flash-preview"

func snapVeoDuration(d int) int {
	if d <= 0 {
		return 8
	}
	best := veoValidDurations[0]
	bestDiff := absInt(d - best)
	for _, v := range veoValidDurations[1:] {
		if diff := absInt(d - v); diff < bestDiff {
			best, bestDiff = v, diff
		}
	}
	return best
}

// fetchVideoAsDataURI downloads the finished clip and returns it as a
// data:video/…;base64 URI. The Authorization header is sent ONLY to x.ai hosts
// so the API key is never leaked to a third-party signed URL.
func (c *Client) fetchVideoAsDataURI(ctx context.Context, mediaURL string) (string, error) {
	u, perr := url.Parse(mediaURL)
	if perr != nil || (u.Scheme != "http" && u.Scheme != "https") {
		return "", fmt.Errorf("xai video: bad clip url")
	}
	r, err := http.NewRequestWithContext(ctx, "GET", mediaURL, nil)
	if err != nil {
		return "", err
	}
	if u.Host == "api.x.ai" || strings.HasSuffix(u.Host, ".x.ai") {
		r.Header.Set("Authorization", "Bearer "+c.cfg.XAIKey)
	}
	res, err := c.http.Do(r)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	if res.StatusCode >= 400 {
		return "", fmt.Errorf("xai video fetch: %s", res.Status)
	}
	b, err := io.ReadAll(io.LimitReader(res.Body, maxXAIVideoBytes))
	if err != nil {
		return "", fmt.Errorf("xai video fetch: read: %w", err)
	}
	mime := res.Header.Get("Content-Type")
	if !strings.HasPrefix(mime, "video/") {
		mime = "video/mp4"
	}
	return "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(b), nil
}

const veoLocation = "us-central1"

var veoValidDurations = []int{4, 6, 8}

func absInt(n int) int {
	if n < 0 {
		return -n
	}
	return n
}

const maxXAIVideoBytes = 256 << 20 // 256 MiB
