package llm

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/metrics"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/tracing"
	"golang.org/x/oauth2"
	"golang.org/x/oauth2/google"
)

type Config struct {
	AnthropicKey string
	// GoogleKey is the AI Studio API key (legacy / free-tier path).
	GoogleKey string
	// VertexProject / VertexLocation switch the Google branch to Vertex AI.
	// When VertexProject is set, callGoogle uses an OAuth bearer derived from
	// Application Default Credentials (Workload Identity Federation in-pod)
	// and ignores GoogleKey.
	VertexProject  string
	VertexLocation string
	// VertexAnthropicLocation is a SEPARATE region for Anthropic-on-Vertex
	// because Claude is only available in a small set of regions (us-east5,
	// europe-west1, asia-southeast1) — distinct from the Gemini region.
	// Empty → defaults to us-east5 in the request builder.
	VertexAnthropicLocation string
	OpenAIKey               string
	// XAIKey drives xAI (Grok) — chat (grok-4.5) and image (grok-imagine-image*)
	// against api.x.ai. The chat wire is OpenAI-identical, so the OpenAI chat
	// path is reused with a per-model endpoint/key swap (see chatEndpoint);
	// image lives in xai.go. (xAI video generation was removed.)
	XAIKey string
	// DashScope (Alibaba Cloud Model Studio) — one key drives Qwen / GLM /
	// DeepSeek text and Qwen-Image / Wan image. Base URL defaults to the
	// Singapore (international) endpoint; see dashscope.go. (DashScope video
	// generation was removed.)
	DashScopeKey     string
	DashScopeBaseURL string
}

type Client struct {
	cfg Config
	// Two clients — short-deadline for one-shot completions, no-deadline
	// for streaming. http.Client.Timeout fires on the WHOLE request
	// including reading the body, which for SSE/streaming means a
	// 120 s ceiling on the entire generation; long Opus "deep thinking"
	// answers (90-120 s+) were getting SIGKILL'd mid-token. The
	// streaming client relies on per-request ctx (the caller's chat
	// request ctx, with chi's 5 min middleware ceiling) for the real
	// upper bound.
	http       *http.Client
	httpStream *http.Client
	// Vertex AI access tokens are valid for ~1h; cache + refresh through the
	// google.FindDefaultCredentials TokenSource (which itself handles the
	// federated-token → impersonation dance).
	// gcpTS is cached for the lifetime of the process once acquired.
	// Failures are NOT memoised so a brief ADC outage at startup doesn't
	// poison every later request.
	gcpTSMu sync.RWMutex
	gcpTS   oauth2.TokenSource
}

func NewClient(cfg Config) *Client {
	return &Client{
		cfg:        cfg,
		http:       tracing.HTTPClient(&http.Client{Timeout: 120 * time.Second}),
		httpStream: tracing.HTTPClient(&http.Client{Timeout: 0}),
	}
}

// vertexTokenSource lazily resolves Application Default Credentials and
// caches the resulting TokenSource. The returned source auto-refreshes
// expired tokens — we just call .Token() per request.
//
// IMPORTANT: we pass context.Background() to FindDefaultCredentials, NOT
// the per-request ctx. The TokenSource that comes back holds a long-lived
// HTTP client whose context is reused for every STS exchange + IAM
// impersonation call. If we seed it with a request context, the moment
// that request ends (or the user navigates away) all future token fetches
// blow up with "context canceled" — which is exactly the bug observed:
//
//	vertex token: oauth2/google: unable to generate access token: ...
//	:generateAccessToken: context canceled
//
// External-account credentials in particular need a stable context because
// every Token() call triggers fresh STS + impersonation HTTPs.
func (c *Client) vertexTokenSource() (oauth2.TokenSource, error) {
	// Fast path: a successful TokenSource is cached for the pod's life.
	c.gcpTSMu.RLock()
	ts := c.gcpTS
	c.gcpTSMu.RUnlock()
	if ts != nil {
		return ts, nil
	}
	// Slow path: re-attempt on every call when there's no cached source.
	// The previous sync.Once design memoised the FAILURE too, so a brief
	// ADC outage at process start poisoned every subsequent Vertex call
	// for the rest of the pod's life (only fixed by a restart). We now
	// only memo on success.
	c.gcpTSMu.Lock()
	defer c.gcpTSMu.Unlock()
	if c.gcpTS != nil {
		return c.gcpTS, nil
	}
	creds, err := google.FindDefaultCredentials(context.Background(), "https://www.googleapis.com/auth/cloud-platform")
	if err != nil {
		return nil, fmt.Errorf("ADC: %w", err)
	}
	c.gcpTS = creds.TokenSource
	return c.gcpTS, nil
}

type Message struct {
	Role    string `json:"role"`
	Content string `json:"content"`
	// Images is an OPTIONAL list of attached images for a multimodal (vision)
	// turn. Only the LAST user message carries images (the one being sent); every
	// other message omits the field entirely. A message with len(Images)==0
	// behaves byte-for-byte as a text-only turn — the request builders only switch
	// to a provider multimodal content shape for messages that actually carry
	// images AND a vision-capable model (see modelSupportsVision / the per-provider
	// builders). Data is RAW base64 (NO "data:...;base64," prefix); Mime is e.g.
	// "image/png" / "image/jpeg" / "image/webp" / "image/gif".
	Images []ImageInput `json:"images,omitempty"`
}

// ImageInput is one attached image for a vision turn. Data is RAW base64 (the
// frontend strips the "data:<mime>;base64," prefix before sending); Mime is the
// image's MIME type ("image/png", "image/jpeg", "image/webp", "image/gif").
type ImageInput struct {
	Mime string `json:"mime"`
	Data string `json:"data"`
}

// visionModels is the single source of truth for which model ids can SEE an
// attached image. Both this backend and the frontend guard on the SAME list:
//
//	Anthropic : opus-5, sonnet-4.6, sonnet-5, haiku-4.5
//	OpenAI    : gpt-5.6-luna
//	DashScope : qwen-3.8-max (Qwen-VL)
//	Vertex    : gemini-3.1-pro (Gemini is natively multimodal)
//
// gemini-3.1-pro was MISSING here while three other sources already declared it
// vision-capable (apps/web/app/lib/models.ts's VISION pill, the Android
// ModelCatalog's vision=true, and googleContents below, which has always built
// {inline_data:{mime_type,data}} parts). The capability was implemented and
// advertised; only this gate was closed. The cost was not a silently-dropped
// image: visionModelFor sends a non-vision model to the family default, gemini
// matched no family case, so it fell through to opus-5 — a MAX-tier model —
// while gemini-3.1-pro itself is PRO-tier. So a paying Pro subscriber who
// attached an image on Gemini was rerouted onto a model their plan excludes and
// got a 402 model_locked upgrade wall for a capability their plan includes.
//
// opus-4.8 / gpt-5.5 / qwen-3.7-max were the prior vision-capable ids for their
// families; qwen-3.8-max and gpt-5.6-luna now take over that role (opus-4.8 had
// no same-family successor removed from vision here, opus-5 already covered
// Anthropic). Retired from AVAILABILITY (tier arrays / textCatalog / handler
// fallback) but deliberately NOT deleted from this map's back-compat routing —
// see anthropicModelMap / dashScopeModelMap for the id->provider-string
// convention this mirrors; a historical chat row on the old id must still
// resolve correctly.
//
// NON-vision (images are ignored / the turn is routed to a vision default by the
// handler): deepseek-v4-pro, deepseek-v4-flash-0731, glm-5.1, glm-5.2,
// qwen-3.7-flash, qwen-3.7-plus (nothing confirms a Qwen-VL variant for these;
// only qwen-3.8-max is known vision-capable in the Qwen family).
var visionModels = map[string]bool{
	"opus-5":         true,
	"sonnet-4.6":     true,
	"sonnet-5":       true,
	"haiku-4.5":      true,
	"gpt-5.6-luna":   true,
	"qwen-3.8-max":   true,
	"gemini-3.1-pro": true,
	// The whole Qwen 3.7/3.8 line is natively vision-language: Alibaba Model
	// Studio lists Image in the Input Modality for qwen3.8-max, qwen3.7-plus
	// AND qwen3.7-flash (owner supplied the console docs). Only 3.8 Max was
	// flagged here, so Plus and Flash silently rerouted image turns to it.
	// No client change is needed to turn these on: dashScopeMessagesFor gates
	// the multimodal content array on ModelSupportsVision alone, and both the
	// streaming and non-streaming DashScope bodies go through it.
	//
	// NOTE this gives the FREE tier vision, because qwen-3.7-flash is the free
	// model. That is a deliberate consequence, not an oversight.
	"qwen-3.7-plus":  true,
	"qwen-3.7-flash": true,
}

// ModelSupportsVision reports whether the model id can accept image input. The
// handler uses it to decide whether to keep the user's chosen model for an
// image turn or transparently route to a vision default. Exported so the api
// package can share this one list rather than duplicating it.
func ModelSupportsVision(id string) bool {
	return visionModels[id]
}

// messageHasImages reports whether the message carries at least one image.
func messageHasImages(m Message) bool {
	return len(m.Images) > 0
}

// requestHasImages reports whether any message in the request carries images.
// Used to decide, per provider, whether to build the multimodal content shape
// at all (so a text-only turn keeps its existing simple message shape and cost).
func requestHasImages(msgs []Message) bool {
	for _, m := range msgs {
		if messageHasImages(m) {
			return true
		}
	}
	return false
}

// visionTurn reports whether THIS request should be sent as a multimodal turn:
// the model can see images AND at least one message actually carries an image.
// Both conditions must hold — a non-vision model never gets an image block (the
// provider would 400), and a text-only turn keeps its simple, cheaper shape. The
// handler already routes image turns onto a vision model, so model is the picker
// id (opus-5 / gpt-5.6-luna / qwen-3.8-max …) that ModelSupportsVision
// keys on; this guard is belt-and-braces against a request that slipped through.
func visionTurn(model string, msgs []Message) bool {
	return ModelSupportsVision(model) && requestHasImages(msgs)
}

// anthropicMessages builds the Anthropic /v1/messages "messages" array. For a
// text-only turn (or a non-vision model) it returns req.Messages verbatim (the
// []Message marshals to [{role,content}] exactly as before — the Images field is
// omitempty so it never appears). For a vision turn it emits each image-bearing
// message's content as the multimodal block array [{type:text,text},
// {type:image,source:{type:base64,media_type,data}} …]; other messages stay as
// plain {role, content: "<string>"}. Shared by streamAnthropic,
// streamVertexAnthropic, callAnthropic and callVertexAnthropic so all four speak
// the same shape. `model` is the picker id used to gate on vision capability.
func anthropicMessages(model string, msgs []Message) any {
	if !visionTurn(model, msgs) {
		return msgs
	}
	out := make([]map[string]any, 0, len(msgs))
	for _, m := range msgs {
		if !messageHasImages(m) {
			out = append(out, map[string]any{"role": m.Role, "content": m.Content})
			continue
		}
		content := make([]map[string]any, 0, len(m.Images)+1)
		content = append(content, map[string]any{"type": "text", "text": m.Content})
		for _, img := range m.Images {
			content = append(content, map[string]any{
				"type": "image",
				"source": map[string]any{
					"type":       "base64",
					"media_type": img.Mime,
					"data":       img.Data,
				},
			})
		}
		out = append(out, map[string]any{"role": m.Role, "content": content})
	}
	return out
}

// openAIMessages builds the OpenAI chat-completions "messages" array, optionally
// prepending a system turn. For a text-only turn (or a non-vision model) it
// returns the plain []Message (marshals exactly as before). For a vision turn the
// image-bearing message's content becomes the multimodal array [{type:text,text},
// {type:image_url,image_url:{url:"data:<mime>;base64,<data>"}} …]; Qwen-VL on
// DashScope accepts the identical shape, so dashScopeMessagesFor reuses this too.
// `model` is the picker id used to gate on vision capability.
func openAIMessages(model, system string, msgs []Message) any {
	if !visionTurn(model, msgs) {
		// Text-only / non-vision: preserve the exact prior shape ([]Message, system first).
		out := make([]Message, 0, len(msgs)+1)
		if system != "" {
			out = append(out, Message{Role: "system", Content: system})
		}
		return append(out, msgs...)
	}
	out := make([]map[string]any, 0, len(msgs)+1)
	if system != "" {
		out = append(out, map[string]any{"role": "system", "content": system})
	}
	for _, m := range msgs {
		if !messageHasImages(m) {
			out = append(out, map[string]any{"role": m.Role, "content": m.Content})
			continue
		}
		content := make([]map[string]any, 0, len(m.Images)+1)
		content = append(content, map[string]any{"type": "text", "text": m.Content})
		for _, img := range m.Images {
			content = append(content, map[string]any{
				"type":      "image_url",
				"image_url": map[string]any{"url": "data:" + img.Mime + ";base64," + img.Data},
			})
		}
		out = append(out, map[string]any{"role": m.Role, "content": content})
	}
	return out
}

// googleContents builds the Gemini "contents" array. For a text-only turn (or a
// non-vision model) each turn is {role, parts:[{text}]} exactly as before. For a
// vision turn an image-bearing message's parts become [{text},
// {inline_data:{mime_type,data}} …]. Roles are mapped (assistant→model)
// identically on both paths. `model` is the picker id used to gate on vision.
func googleContents(model string, msgs []Message) []map[string]any {
	vision := visionTurn(model, msgs)
	out := make([]map[string]any, 0, len(msgs))
	for _, m := range msgs {
		role := m.Role
		if role == "assistant" {
			role = "model"
		}
		if !vision || !messageHasImages(m) {
			out = append(out, map[string]any{"role": role, "parts": []map[string]any{{"text": m.Content}}})
			continue
		}
		parts := make([]map[string]any, 0, len(m.Images)+1)
		parts = append(parts, map[string]any{"text": m.Content})
		for _, img := range m.Images {
			parts = append(parts, map[string]any{
				"inline_data": map[string]any{"mime_type": img.Mime, "data": img.Data},
			})
		}
		out = append(out, map[string]any{"role": role, "parts": parts})
	}
	return out
}

// WebSearchBrief runs a Qwen (DashScope) call with native web search to produce
// a concise, sourced research brief for `query`. It is the SEARCH PROXY for
// models that can't search natively on DashScope (GLM, DeepSeek): the chat
// handler injects this brief into the real model's context so it can answer from
// and cite live web info. Best-effort — returns "" on any failure so the caller
// proceeds ungrounded rather than erroring.
//
// It ALSO returns the source URLs it found, parsed out of the brief's inline
// "(https://…)" citations and deduped in first-seen order, so the handler can
// surface one 'search' step for the delegated-search path. The DashScope
// OpenAI-compatible protocol does not return a structured source list, so these
// are recovered from the brief text itself — best-effort, possibly empty even
// when the brief is non-empty.
func (c *Client) WebSearchBrief(ctx context.Context, query string) (string, []Citation) {
	query = strings.TrimSpace(query)
	if query == "" || c.cfg.DashScopeKey == "" {
		return "", nil
	}
	const sys = "You are a web-search assistant. Search the web for the user's question and reply with a concise, factual brief of the key findings: the most relevant facts, figures, names and dates. After each fact put its source URL in parentheses. No preamble or commentary, only the sourced findings. VOICE: write in a plain, human voice. Do NOT use the em-dash \"—\" or en-dash \"–\" to join clauses; use a comma, colon, period, or parentheses instead. Avoid the \"rule of three\" listing tic, the \"it's not X, it's Y\" / \"not just X but Y\" antithesis cliché, and filler AI-tells (delve, seamless, unlock, \"in the realm of\")."
	cctx, cancel := context.WithTimeout(ctx, 25*time.Second)
	defer cancel()
	res, err := c.streamDashScope(cctx, CompletionRequest{
		Model:     "qwen-3.8-max",
		System:    sys,
		Messages:  []Message{{Role: "user", Content: query}},
		WebSearch: true,
	}, func(string) {}, nil)
	if err != nil || res == nil {
		return "", nil
	}
	brief := strings.TrimSpace(res.Content)
	return brief, extractBriefURLs(brief)
}

// extractBriefURLs pulls bare http(s) URLs out of a research brief and returns
// them as Citations, deduped in first-seen order. The brief puts each source in
// parentheses after a fact; we just scan for URL tokens and trim the common
// trailing punctuation a sentence wraps them in. Title/snippet are unknown from
// the brief text, so only URL is populated (the frontend can show the bare URL).
func extractBriefURLs(brief string) []Citation {
	if brief == "" {
		return nil
	}
	seen := map[string]bool{}
	var out []Citation
	for _, tok := range strings.FieldsFunc(brief, func(r rune) bool {
		// Split on whitespace and the bracket/paren characters that wrap a URL,
		// so "(https://a.com)" and "[https://a.com]" both yield a clean token.
		return r == ' ' || r == '\t' || r == '\n' || r == '\r' ||
			r == '(' || r == ')' || r == '[' || r == ']' || r == '<' || r == '>'
	}) {
		if !strings.HasPrefix(tok, "http://") && !strings.HasPrefix(tok, "https://") {
			continue
		}
		// Trim trailing sentence punctuation that abuts the URL.
		u := strings.TrimRight(tok, ".,;:!?\"'")
		if u == "" || seen[u] {
			continue
		}
		seen[u] = true
		out = append(out, Citation{URL: u})
	}
	return out
}

type CompletionRequest struct {
	Model    string    `json:"model"`
	Messages []Message `json:"messages"`
	Mode     string    `json:"mode"`
	System   string    `json:"system,omitempty"`
	// WebSearch turns on the provider's NATIVE web search for this call
	// (Anthropic web_search tool, OpenAI web_search_options + a search model,
	// Gemini google_search, DashScope/Qwen enable_search). Models that can't
	// search natively (GLM/DeepSeek on DashScope) are handled by the handler,
	// which delegates to Qwen and injects the result instead of setting this.
	WebSearch bool `json:"-"`
	// MaxTokens caps the response length for THIS call (0 → provider default of
	// 4096). Large structured outputs — a full multi-slide deck — need a much
	// higher ceiling or the JSON is truncated mid-object and fails to parse.
	MaxTokens int `json:"-"`
	// NoThink disables extended/adaptive thinking for this call. Thinking tokens
	// count against max_tokens, so for a big structured-JSON task (deck building)
	// adaptive thinking can consume the whole budget and leave NO answer text —
	// set NoThink for those so the entire budget produces the structured output.
	NoThink bool `json:"-"`
}

// maxTokensOr returns the request's MaxTokens, or the given default when unset.
func maxTokensOr(req CompletionRequest, def int) int {
	if req.MaxTokens > 0 {
		return req.MaxTokens
	}
	return def
}

// ─── Token budgeting (input context window + output ceiling) ───────────────
//
// Until now the only thing between a long chat and a provider "context length
// exceeded" 400 was the crude message-count slice in handler.go, which does NOT
// correspond to tokens, and the per-provider max_tokens defaults were each set
// independently (4096 here, none on OpenAI, none on DashScope) so the same
// prompt could clip at different lengths on different models. The helpers below
// give the whole LLM layer ONE model-aware notion of "how big is this model's
// window" and "how long may its answer be", applied uniformly at dispatch so
// every provider — Anthropic, Vertex, OpenAI, Gemini, DashScope — behaves the
// same. This is a defensive, belt-and-suspenders layer: it degrades an oversized
// history to a shorter context instead of letting it hard-fail upstream.

// defaultOutputBudget is the uniform response ceiling every text model uses when
// the caller doesn't request a specific MaxTokens. Kept at 4096 to match the
// long-standing Anthropic/Vertex default so behaviour is unchanged for the
// common case; the registry below only RAISES the cap for large-window models
// and CLAMPS it down for small-output ones.
const defaultOutputBudget = 4096

// modelOutputCeiling is the real maximum number of OUTPUT tokens each model
// family can emit in one response. A request that sets req.MaxTokens higher than
// this (e.g. a big structured deck) would otherwise earn a provider 400; we
// clamp instead. Keyed by the longest matching id PREFIX so picker ids and
// fully-qualified ids both resolve. Conservative values — when unsure we use the
// safe fallback in outputBudget rather than an optimistic guess.
var modelOutputCeiling = []struct {
	prefix  string
	ceiling int
}{
	{"opus", 32000},
	{"claude-opus", 32000},
	{"sonnet", 64000},
	{"claude-sonnet", 64000},
	{"haiku", 32000},
	{"claude-haiku", 32000},
	{"claude", 32000},
	{"gpt-5", 64000},
	{"gpt-4o", 16384},
	{"gpt", 16384},
	{"gemini", 65535},
	{"qwen", 32000},
	{"glm", 32000},
	{"deepseek", 32000},
	// "grok" matched NO prefix here, so grok-4.5 silently took the 8192
	// fallback in modelOutputCeilingFor against the 64000 the catalog
	// advertises (models.ts / the /models/grok-4-5 page). Harmless-looking
	// while Grok was a Max-tier rarity; it became a real defect the moment
	// Grok moved into Pro. Values match the catalog's declared figures.
	{"grok", 64000},
}

// modelContextWindow is the total INPUT+output context window each model family
// supports, in tokens. Used to decide whether system+transcript fits before the
// call. Keyed by longest-matching prefix; unknown ids fall back to a safe small
// window in modelContextTokens so we under- rather than over-promise.
var modelContextWindow = []struct {
	prefix string
	window int
}{
	{"opus", 200000},
	{"claude-opus", 200000},
	{"sonnet", 200000},
	{"claude-sonnet", 200000},
	{"haiku", 200000},
	{"claude-haiku", 200000},
	{"claude", 200000},
	{"gpt-5", 400000},
	{"gpt-4o", 128000},
	{"gpt", 128000},
	{"gemini", 1000000},
	{"qwen", 131072},
	{"glm", 131072},
	{"deepseek", 65536},
	// Same gap as in modelOutputCeiling above: without this, grok-4.5 was
	// budgeted against the 32000-token fallback in modelContextTokens while
	// the catalog advertises a 256K window, so long transcripts were trimmed
	// eight times harder than the product promises.
	{"grok", 256000},
}

// modelOutputCeilingFor returns the real max-output ceiling for a model id, or a
// conservative 8192 fallback for an unrecognised id.
func modelOutputCeilingFor(model string) int {
	best, bestLen := 8192, -1
	for _, e := range modelOutputCeiling {
		if strings.HasPrefix(model, e.prefix) && len(e.prefix) > bestLen {
			best, bestLen = e.ceiling, len(e.prefix)
		}
	}
	return best
}

// modelContextTokens returns the total context window for a model id, or a
// conservative 32k fallback for an unrecognised id.
func modelContextTokens(model string) int {
	best, bestLen := 32000, -1
	for _, e := range modelContextWindow {
		if strings.HasPrefix(model, e.prefix) && len(e.prefix) > bestLen {
			best, bestLen = e.window, len(e.prefix)
		}
	}
	return best
}

// outputBudget is the single source of truth for the response token ceiling. It
// takes the caller's requested MaxTokens (0 → the uniform default) and clamps it
// to the model's real max-output limit so a high request for a small-output
// model degrades to that model's max instead of a provider 400, and a too-low
// default for a large-window model is left untouched (callers raise MaxTokens
// when they need more). Every provider builder routes its max_tokens through
// this so the output ceiling is model-aware and uniform across all text models.
func outputBudget(model string, requested int) int {
	want := requested
	if want <= 0 {
		want = defaultOutputBudget
	}
	if ceiling := modelOutputCeilingFor(model); want > ceiling {
		want = ceiling
	}
	return want
}

// estimateTokens is a cheap, provider-agnostic token estimate. We deliberately
// avoid pulling a real tokenizer (one per provider) into the hot path: the
// chars/4 heuristic is a well-known upper-ish bound for English and is fine for
// a defensive budget guard. Arabic/CJK pack more characters per token, so the
// estimate is conservative (over-counts), which biases us toward trimming a hair
// early rather than overflowing — the safe direction.
func estimateTokens(s string) int {
	if s == "" {
		return 0
	}
	// utf8.RuneCountInString counts runes WITHOUT allocating a []rune the size of
	// the whole string (which len([]rune(s)) does) — identical count, no GC churn
	// on the request hot path where this runs over the entire transcript.
	return utf8.RuneCountInString(s)/4 + 1
}

// estimateMessageTokens estimates the tokens a single message contributes,
// including a small per-message role/framing overhead. Images are NOT counted in
// tokens here (providers price them separately and the count-cap upstream and
// vision-only-last-turn rule already bound them); this guard targets the text
// transcript blowing the window, which is the observed failure.
func estimateMessageTokens(m Message) int {
	return estimateTokens(m.Content) + 8
}

// fitMessages ensures system + transcript + the reserved output budget fit
// inside the model's context window, degrading gracefully instead of letting an
// oversized history hard-fail upstream with a 400. It is the SHARED trim step so
// every provider behaves identically:
//
//   - The FIRST user turn is always pinned (the thread's origin) and the most
//     recent turns are always kept (the live exchange). Only the OLDEST
//     intermediate turns are dropped, oldest-first, until the budget fits.
//   - When any turn is dropped, a short synthetic system/context note is injected
//     right after the pinned first turn recording how many earlier turns were
//     condensed, so the model knows the thread continues from an earlier point
//     rather than silently "forgetting" the opening.
//
// It returns the (possibly trimmed) message slice. When everything already fits
// it returns msgs unchanged (no allocation, no synthetic note) so the common
// case is a cheap no-op. reservedOutput is the response budget we must leave room
// for (outputBudget for this call).
func fitMessages(model, system string, msgs []Message, reservedOutput int) []Message {
	window := modelContextTokens(model)
	// Leave headroom for the reserved output plus a safety margin for the
	// chars/4 estimate's slack and provider-side framing tokens.
	budget := window - reservedOutput - 1024
	if budget <= 0 {
		// Pathological (reservedOutput ≈ window): keep at least the live turn.
		budget = window / 2
	}

	total := estimateTokens(system)
	for _, m := range msgs {
		total += estimateMessageTokens(m)
	}
	if total <= budget || len(msgs) <= 2 {
		// Already fits, or too short to safely trim (need ≥ first + last to drop
		// anything in between).
		return msgs
	}

	// Pin the first turn; always keep the last turn (the message being answered).
	first := msgs[0]
	firstTok := estimateMessageTokens(first)
	sysTok := estimateTokens(system)

	// Walk from the newest message backward, keeping turns until we'd exceed the
	// budget (always reserving room for the pinned first turn + the synthetic
	// note). This retains recent context, which matters most, plus the origin.
	const noteReserve = 64 // tokens reserved for the synthetic "earlier turns" note
	// Force-include the LAST turn (the message being answered) unconditionally,
	// even if it alone exceeds the budget — otherwise a single oversized current
	// turn would break the loop on the first iteration and the tail would be
	// dropped, leaving the model to answer from only the pinned opening turn
	// (contradicting this function's contract). Only INTERMEDIATE turns are
	// eligible to be dropped. len(msgs) >= 3 here (the <= 2 early return above),
	// so lastIdx is always distinct from the pinned first turn.
	lastIdx := len(msgs) - 1
	used := sysTok + firstTok + noteReserve + estimateMessageTokens(msgs[lastIdx])
	keepFrom := lastIdx // index of the oldest KEPT recent message (last is always kept)
	for i := lastIdx - 1; i >= 1; i-- {
		t := estimateMessageTokens(msgs[i])
		if used+t > budget {
			break
		}
		used += t
		keepFrom = i
	}
	if keepFrom <= 1 {
		// Nothing actually got dropped (everything from index 1 fit) — return as-is.
		return msgs
	}

	dropped := keepFrom - 1 // turns between the pinned first and the kept tail
	out := make([]Message, 0, len(msgs)-dropped+1)
	// Fold the synthetic context note into the pinned first message rather than
	// emitting a separate Message{Role:"system"}: a mid-array system role makes
	// Anthropic/Vertex/Gemini 400 (their messages/contents only accept
	// user/assistant|model), which would defeat this degrade-instead-of-fail
	// layer. Prepending keeps it provider-agnostic and preserves both
	// user/assistant alternation and start-on-user (msgs[0] is the first user
	// turn). Images on the first turn are preserved so a vision opener isn't lost.
	out = append(out, Message{
		Role: first.Role,
		Content: first.Content + fmt.Sprintf(
			"\n\n[Context note: %d earlier message(s) from the middle of this conversation were omitted to fit the model's context window. This first message and the most recent messages below are preserved; continue coherently.]",
			dropped,
		),
		Images: first.Images,
	})
	out = append(out, msgs[keepFrom:]...)
	log.Printf("llm: fitMessages trimmed model=%s window=%d est=%d budget=%d dropped=%d kept=%d",
		model, window, total, budget, dropped, len(out))
	return out
}

// budgetRequest applies the shared input-window trim and the model-aware output
// clamp to a request, returning the adjusted copy. Called once at dispatch in
// both Complete and CompleteStream so EVERY provider gets identical budgeting
// without each builder reimplementing it. Idempotent and cheap when the request
// already fits.
func budgetRequest(req CompletionRequest) CompletionRequest {
	req.MaxTokens = outputBudget(req.Model, req.MaxTokens)
	req.Messages = fitMessages(req.Model, req.System, req.Messages, req.MaxTokens)
	return req
}

type CompletionResponse struct {
	Provider string `json:"provider"`
	Model    string `json:"model"`
	Content  string `json:"content"`
	// Truncated is set when the provider stopped because it hit the
	// max_tokens / length ceiling rather than finishing naturally, so the
	// handler can flag the answer as clipped instead of presenting a
	// mid-sentence cutoff as complete.
	Truncated bool `json:"truncated,omitempty"`
	// Citations carries the sources a NATIVE web-search turn grounded its
	// answer in (Anthropic web_search_result_location, OpenAI url_citation,
	// Gemini groundingMetadata). These are discovered DURING generation — too
	// late for the handler's upfront retrieval-citations event — so the handler
	// folds them into the same numbered [n] sources block after the stream ends.
	// Empty for non-search turns.
	Citations []Citation `json:"citations,omitempty"`
	// SearchSteps carries one entry PER web search the model ran this turn, in
	// order, each with the search query and the results that search returned.
	// The streaming path forwards these live via CompleteStream's onSearch
	// callback (Anthropic / Vertex-Anthropic), so for those providers SearchSteps
	// duplicates what already streamed. Providers that only surface sources at the
	// END of generation (OpenAI url_citation, Gemini groundingMetadata) populate a
	// SINGLE best-effort step here (empty query) so the handler can still emit one
	// 'search' event. Empty for non-search turns. Not serialised back to the
	// client on the final 'content' event — the handler emits its own 'search'
	// events from this instead.
	SearchSteps []SearchStep `json:"-"`
}

// SearchStep is one web search the model performed during a turn: the query it
// searched for and the results that search returned. The handler surfaces each
// as a dedicated 'search' SSE event so the frontend can render a Claude-style
// collapsible search panel per search. Results may be empty when the provider
// grounds the answer but does not expose the per-search result list.
type SearchStep struct {
	Query   string     `json:"query"`
	Results []Citation `json:"results"`
}

// Citation is one web source surfaced by a provider's native web search. The
// handler maps these into the frontend's web-search citation card shape so the
// existing numbered [n] renderer shows them without any provider-specific code.
type Citation struct {
	URL     string `json:"url"`
	Title   string `json:"title,omitempty"`
	Snippet string `json:"snippet,omitempty"`
}

// citationCollector accumulates native-search citations across a provider stream
// (or a one-shot response), deduping by URL and preserving first-seen order.
// Providers emit the same source repeatedly — once per search-result block and
// again per inline citation — and only some carry a snippet, so a later add can
// fill in a title/snippet the first occurrence lacked.
type citationCollector struct {
	order []string
	byURL map[string]*Citation
}

func newCitationCollector() *citationCollector {
	return &citationCollector{byURL: map[string]*Citation{}}
}

func (cc *citationCollector) add(url, title, snippet string) {
	url = strings.TrimSpace(url)
	if url == "" {
		return
	}
	if c, ok := cc.byURL[url]; ok {
		// Backfill fields the first occurrence didn't carry.
		if c.Title == "" && title != "" {
			c.Title = title
		}
		if c.Snippet == "" && snippet != "" {
			c.Snippet = snippet
		}
		return
	}
	cc.order = append(cc.order, url)
	cc.byURL[url] = &Citation{URL: url, Title: title, Snippet: snippet}
}

func (cc *citationCollector) list() []Citation {
	if len(cc.order) == 0 {
		return nil
	}
	out := make([]Citation, 0, len(cc.order))
	for _, u := range cc.order {
		out = append(out, *cc.byURL[u])
	}
	return out
}

// bestEffortSearchSteps packs a turn's collected citations into a SINGLE
// SearchStep (empty query) for providers that ground an answer in web results
// but do NOT expose either the per-search query OR a per-search boundary
// (OpenAI url_citation, Gemini groundingMetadata). The handler emits one
// 'search' event from this so those providers still light up the search panel;
// the query is left empty because the wire never carried it. Returns nil when
// there were no sources, so a non-search turn stays clean.
func bestEffortSearchSteps(cites []Citation) []SearchStep {
	if len(cites) == 0 {
		return nil
	}
	return []SearchStep{{Query: "", Results: cites}}
}

// CompleteStream calls the right provider with native streaming on and
// forwards each text delta through onDelta. Returns the final aggregated
// response (provider/model/full text) so the caller can persist it.
//
// onReasoning is an OPTIONAL parallel callback for the model's THINKING /
// reasoning tokens (DashScope reasoning_content, Anthropic thinking_delta,
// Gemini thought parts). It MUST be nil-safe: a nil onReasoning (or a
// non-reasoning model / provider) leaves the visible answer streaming through
// onDelta exactly as before. The streamers guard every onReasoning call with a
// nil check so passing nil is always safe.
//
// onSearch is an OPTIONAL callback fired ONCE PER web search the model performs,
// in order, as each search resolves (Anthropic / Vertex-Anthropic only — those
// are the providers that surface a per-search query + result list mid-stream).
// Like onReasoning it MUST be nil-safe: a nil onSearch (or a provider/turn that
// doesn't search natively) is a cheap no-op. Providers that only expose sources
// at the END of a turn (OpenAI, Gemini) do NOT call onSearch live; instead they
// leave a single best-effort SearchStep on CompletionResponse.SearchSteps that
// the handler turns into one 'search' event after the stream.
//
// Each provider speaks a different on-wire stream format — Anthropic + OpenAI
// emit SSE with text deltas in `content_block_delta` / `choices[].delta`;
// Vertex AI streamGenerateContent returns a JSON array streamed chunk by
// chunk where each element is a generateContent-shaped object. We normalise
// all three down to "got more text" callbacks.
func (c *Client) CompleteStream(ctx context.Context, req CompletionRequest, onDelta func(string), onReasoning func(string), onSearch func(SearchStep)) (*CompletionResponse, error) {
	start := time.Now()
	// Apply the shared, model-aware token budget ONCE at dispatch so every
	// provider below gets the same output ceiling and the same graceful
	// input-window trim (pinned first turn + dropped middle) — see budgetRequest.
	req = budgetRequest(req)
	provider := "anthropic"
	var out *CompletionResponse
	var err error
	switch {
	case strings.HasPrefix(req.Model, "opus"), strings.HasPrefix(req.Model, "claude"),
		strings.HasPrefix(req.Model, "sonnet"), strings.HasPrefix(req.Model, "haiku"):
		provider = "anthropic"
		// Prefer Anthropic-on-Vertex when a GCP project is wired — no separate
		// Anthropic API key, same Workload Identity Federation as Gemini, bills
		// against the same $300 GCP free credit. Falls back to the direct
		// Anthropic API on error if AnthropicKey is also configured.
		if c.cfg.VertexProject != "" {
			// Count emitted deltas so we only fall back when the Vertex attempt
			// produced NOTHING — otherwise streamAnthropic would re-stream a
			// duplicate of the text the user already saw (and we'd persist it
			// twice) when Vertex fails MID-stream. Only the visible ANSWER deltas
			// gate the fallback — reasoning tokens are summarised "thinking" the
			// user can lose without harm, so they don't bump `emitted`.
			emitted := 0
			wrapped := func(s string) { emitted++; onDelta(s) }
			// Track which OPTIONAL side channels the Vertex attempt actually fired
			// (search panels, reasoning) so the fallback doesn't re-emit them: the
			// handler flushes each onSearch/onReasoning event to the client
			// immediately, and the frontend APPENDS (never replaces), so a second
			// run over the same callbacks would double the search panels and the
			// thinking block. The `emitted == 0` gate already de-dupes the visible
			// ANSWER text; this extends the same idea to the side channels by
			// passing nil (every streamer treats a nil callback as a no-op) for any
			// channel the Vertex attempt already produced. nil-safety preserved:
			// onReasoning/onSearch may legitimately be nil to begin with.
			searchFired := false
			vtxSearch := onSearch
			if onSearch != nil {
				vtxSearch = func(s SearchStep) { searchFired = true; onSearch(s) }
			}
			reasoned := false
			vtxReason := onReasoning
			if onReasoning != nil {
				vtxReason = func(t string) { reasoned = true; onReasoning(t) }
			}
			out, err = c.streamVertexAnthropic(ctx, req, wrapped, vtxReason, vtxSearch)
			if err != nil && emitted == 0 && c.cfg.AnthropicKey != "" {
				fbReason := onReasoning
				if reasoned {
					fbReason = nil
				}
				fbSearch := onSearch
				if searchFired {
					fbSearch = nil
				}
				out, err = c.streamAnthropic(ctx, req, onDelta, fbReason, fbSearch)
			}
		} else {
			out, err = c.streamAnthropic(ctx, req, onDelta, onReasoning, onSearch)
		}
	case strings.HasPrefix(req.Model, "gemini"):
		provider = "google"
		out, err = c.streamGoogle(ctx, req, onDelta, onReasoning)
	case strings.HasPrefix(req.Model, "gpt"), strings.HasPrefix(req.Model, "grok"):
		// grok-* (xAI) is OpenAI-wire-identical; streamOpenAI swaps the endpoint
		// + key per model via chatEndpoint. Metric provider follows the vendor.
		if strings.HasPrefix(req.Model, "grok") {
			provider = "xai"
		} else {
			provider = "openai"
		}
		// OpenAI/xAI chat-completions expose no reasoning text we consume on the
		// wire, so the reasoning callback is simply unused for these providers.
		out, err = c.streamOpenAI(ctx, req, onDelta)
	case strings.HasPrefix(req.Model, "glm"),
		strings.HasPrefix(req.Model, "qwen"),
		strings.HasPrefix(req.Model, "deepseek"):
		// Alibaba Cloud Model Studio (DashScope) — Qwen, GLM and DeepSeek via
		// the OpenAI-compatible streaming endpoint. One DASHSCOPE_API_KEY,
		// Singapore region by default (see dashscope.go).
		provider = "dashscope"
		out, err = c.streamDashScope(ctx, req, onDelta, onReasoning)
	default:
		// Unrecognized model id — fail closed instead of silently
		// routing to a fallback the user didn't choose.
		provider = "unknown"
		err = fmt.Errorf("unrecognized model %q", req.Model)
		out = nil
	}
	model := req.Model
	if out != nil && out.Model != "" {
		model = out.Model
	}
	metrics.LLMDuration.WithLabelValues(provider, model).Observe(time.Since(start).Seconds())
	if err != nil {
		metrics.LLMCalls.WithLabelValues(provider, model, "stream_error").Inc()
	} else {
		metrics.LLMCalls.WithLabelValues(provider, model, "stream_ok").Inc()
	}
	return out, err
}

// Complete picks a provider by model id prefix.
func (c *Client) Complete(ctx context.Context, req CompletionRequest) (*CompletionResponse, error) {
	start := time.Now()
	// Same shared budgeting as CompleteStream: clamp the output ceiling to the
	// model's real max and trim an oversized history (keeping origin + recent)
	// before any provider call, so non-streaming turns degrade gracefully too.
	req = budgetRequest(req)
	provider := "anthropic"
	var out *CompletionResponse
	var err error
	switch {
	case strings.HasPrefix(req.Model, "opus") || strings.HasPrefix(req.Model, "claude") || strings.HasPrefix(req.Model, "sonnet") || strings.HasPrefix(req.Model, "haiku"):
		provider = "anthropic"
		// Mirror CompleteStream's preference: when a Vertex project is wired
		// we use the Vertex AI Marketplace endpoint for Claude (no separate
		// Anthropic API key, billed via GCP). Fall through to the direct
		// Anthropic path only if Vertex errors AND AnthropicKey is set.
		if c.cfg.VertexProject != "" {
			out, err = c.callVertexAnthropic(ctx, req)
			if err != nil && c.cfg.AnthropicKey != "" {
				out, err = c.callAnthropic(ctx, req)
			}
		} else {
			out, err = c.callAnthropic(ctx, req)
		}
	case strings.HasPrefix(req.Model, "gemini"):
		provider = "google"
		out, err = c.callGoogle(ctx, req)
	case strings.HasPrefix(req.Model, "gpt") || strings.HasPrefix(req.Model, "grok"):
		// grok-* (xAI) shares the OpenAI wire; callOpenAI swaps endpoint + key
		// per model via chatEndpoint. Metric provider follows the vendor.
		if strings.HasPrefix(req.Model, "grok") {
			provider = "xai"
		} else {
			provider = "openai"
		}
		out, err = c.callOpenAI(ctx, req)
	case strings.HasPrefix(req.Model, "glm"),
		strings.HasPrefix(req.Model, "qwen"),
		strings.HasPrefix(req.Model, "deepseek"):
		// Mirror CompleteStream: Qwen / GLM / DeepSeek route to Alibaba Model
		// Studio (DashScope) via the OpenAI-compatible endpoint.
		provider = "dashscope"
		out, err = c.callDashScope(ctx, req)
	default:
		// Empty id → opus default (matches resolveAnthropicModel); any
		// other unrecognized id fails closed instead of mis-routing.
		if req.Model == "" {
			provider = "anthropic"
			out, err = c.callAnthropic(ctx, req)
		} else {
			provider = "unknown"
			err = fmt.Errorf("unrecognized model %q", req.Model)
			out = nil
		}
	}
	model := req.Model
	if out != nil && out.Model != "" {
		model = out.Model
	}
	metrics.LLMDuration.WithLabelValues(provider, model).Observe(time.Since(start).Seconds())
	if err != nil {
		metrics.LLMCalls.WithLabelValues(provider, model, "error").Inc()
	} else {
		metrics.LLMCalls.WithLabelValues(provider, model, "ok").Inc()
	}
	return out, err
}

func (c *Client) callAnthropic(ctx context.Context, req CompletionRequest) (*CompletionResponse, error) {
	if c.cfg.AnthropicKey == "" {
		return nil, errors.New("ANTHROPIC_API_KEY not configured")
	}
	// Source of truth is anthropicModelMap (line 380). The local copy
	// above had drifted — a client sending model="claude-3-5-sonnet"
	// silently became Opus. Use the shared map and pass through unknown
	// IDs verbatim so power users can target a freshly released model
	// without a backend deploy.
	m := resolveAnthropicModel(req.Model)
	antBody := map[string]any{
		"model":      m,
		"max_tokens": maxTokensOr(req, 4096),
		"system":     req.System,
		// anthropicMessages returns req.Messages verbatim for a text-only turn
		// (byte-for-byte identical wire shape) and a multimodal block array only
		// for image-bearing messages on a vision model — see its doc comment.
		"messages": anthropicMessages(req.Model, req.Messages),
	}
	if req.WebSearch {
		// Native server-side web search, mirroring streamAnthropic so the
		// non-streaming path actually searches when the prompt says it will.
		antBody["tools"] = []map[string]any{{"type": "web_search_20250305", "name": "web_search", "max_uses": 5}}
	}
	body, _ := json.Marshal(antBody)
	r, _ := http.NewRequestWithContext(ctx, "POST", "https://api.anthropic.com/v1/messages", bytes.NewReader(body))
	r.Header.Set("x-api-key", c.cfg.AnthropicKey)
	r.Header.Set("anthropic-version", "2023-06-01")
	r.Header.Set("content-type", "application/json")
	res, err := c.http.Do(r)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	if res.StatusCode >= 400 {
		return nil, fmt.Errorf("anthropic: %s: %s", res.Status, truncBody(raw))
	}
	var out struct {
		Content []struct{ Text string } `json:"content"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, err
	}
	var b strings.Builder
	for _, c := range out.Content {
		b.WriteString(c.Text)
	}
	text := b.String()
	cites := newCitationCollector()
	if req.WebSearch {
		collectAnthropicResponseCitations(raw, cites)
	}
	return &CompletionResponse{Provider: "anthropic", Model: m, Content: text, Citations: cites.list()}, nil
}

// callVertexAnthropic is the non-streaming twin of streamVertexAnthropic.
// Used by Complete() (and therefore /api/chat) so anything that doesn't
// hit the SSE path can still talk to Claude via Vertex Marketplace
// without an ANTHROPIC_API_KEY. Endpoint URL ends with :rawPredict instead
// of :streamRawPredict; body identical, response shape identical to the
// direct Anthropic Messages API.
func (c *Client) callVertexAnthropic(ctx context.Context, req CompletionRequest) (*CompletionResponse, error) {
	if c.cfg.VertexProject == "" {
		return nil, errors.New("VertexProject not configured")
	}
	location := c.cfg.VertexAnthropicLocation
	if location == "" {
		location = "us-east5"
	}
	m := anthropicModel(req.Model)
	vtxBody := map[string]any{
		"anthropic_version": "vertex-2023-10-16",
		"max_tokens":        maxTokensOr(req, 4096),
		"system":            req.System,
		// Verbatim for text-only; multimodal block array for image-bearing turns.
		"messages": anthropicMessages(req.Model, req.Messages),
	}
	if req.WebSearch {
		// Native server-side web search, mirroring streamVertexAnthropic.
		vtxBody["tools"] = []map[string]any{{"type": "web_search_20250305", "name": "web_search", "max_uses": 5}}
	}
	body, _ := json.Marshal(vtxBody)
	url := fmt.Sprintf(
		"https://%s-aiplatform.googleapis.com/v1/projects/%s/locations/%s/publishers/anthropic/models/%s:rawPredict",
		location, c.cfg.VertexProject, location, m,
	)
	ts, err := c.vertexTokenSource()
	if err != nil {
		return nil, fmt.Errorf("vertex anthropic token source: %w", err)
	}
	tok, err := ts.Token()
	if err != nil {
		return nil, fmt.Errorf("vertex anthropic token: %w", err)
	}
	r, _ := http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(body))
	r.Header.Set("Authorization", "Bearer "+tok.AccessToken)
	r.Header.Set("content-type", "application/json")
	res, err := c.http.Do(r)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	if res.StatusCode >= 400 {
		return nil, fmt.Errorf("vertex anthropic: %s: %s", res.Status, truncBody(raw))
	}
	var out struct {
		Content []struct{ Text string } `json:"content"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, err
	}
	var b strings.Builder
	for _, blk := range out.Content {
		b.WriteString(blk.Text)
	}
	text := b.String()
	cites := newCitationCollector()
	if req.WebSearch {
		collectAnthropicResponseCitations(raw, cites)
	}
	return &CompletionResponse{Provider: "anthropic-vertex", Model: m, Content: text, Citations: cites.list()}, nil
}

// callGoogle dispatches Gemini calls to either Vertex AI (when
// VertexProject is set; uses OAuth bearer from ADC / Workload Identity
// Federation) or the AI Studio generativelanguage endpoint with an API
// key. The wire-level request body shape is identical between the two —
// only the URL + auth header differ.
func (c *Client) callGoogle(ctx context.Context, req CompletionRequest) (*CompletionResponse, error) {
	if c.cfg.VertexProject == "" && c.cfg.GoogleKey == "" {
		return nil, errors.New("neither GOOGLE_CLOUD_PROJECT (Vertex) nor GOOGLE_API_KEY (AI Studio) configured")
	}

	// Body is the same for both endpoints. googleContents emits {role,parts:[{text}]}
	// per turn for text-only, and adds {inline_data:{mime_type,data}} parts for any
	// image-bearing message (only the last user turn carries images).
	gemBody := map[string]any{
		"contents":          googleContents(req.Model, req.Messages),
		"systemInstruction": map[string]any{"parts": []map[string]string{{"text": req.System}}},
	}
	if req.WebSearch {
		// Grounding with Google Search. The answer text still streams as normal
		// candidates[].content.parts[].text; groundingMetadata (sources) arrives
		// on a late chunk and is parsed into res.Citations (see callGoogle /
		// streamGoogle) so it joins the numbered [n] sources block.
		gemBody["tools"] = []map[string]any{{"google_search": map[string]any{}}}
	}
	body, _ := json.Marshal(gemBody)

	// Build the request — URL + auth differ per path.
	var r *http.Request
	if c.cfg.VertexProject != "" {
		location := c.cfg.VertexLocation
		if location == "" {
			location = "us-central1"
		}
		// publisher endpoint, the model name is mapped from req.Model.
		geminiModel := mapGeminiModel(req.Model)
		url := fmt.Sprintf(
			"https://%s/v1/projects/%s/locations/%s/publishers/google/models/%s:generateContent",
			vertexHost(location), c.cfg.VertexProject, location, geminiModel,
		)
		ts, err := c.vertexTokenSource()
		if err != nil {
			return nil, err
		}
		tok, err := ts.Token()
		if err != nil {
			return nil, fmt.Errorf("vertex token: %w", err)
		}
		r, _ = http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(body))
		r.Header.Set("Authorization", "Bearer "+tok.AccessToken)
	} else {
		url := "https://generativelanguage.googleapis.com/v1beta/models/" + mapGeminiModel(req.Model) + ":generateContent?key=" + c.cfg.GoogleKey
		r, _ = http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(body))
	}
	r.Header.Set("content-type", "application/json")

	res, err := c.http.Do(r)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	if res.StatusCode >= 400 {
		return nil, fmt.Errorf("google: %s: %s", res.Status, truncBody(raw))
	}
	var out struct {
		Candidates []struct {
			Content struct {
				Parts []struct{ Text string } `json:"parts"`
			} `json:"content"`
			GroundingMetadata struct {
				GroundingChunks []struct {
					Web struct {
						URI   string `json:"uri"`
						Title string `json:"title"`
					} `json:"web"`
				} `json:"groundingChunks"`
			} `json:"groundingMetadata"`
		} `json:"candidates"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, fmt.Errorf("google: decode response: %w", err)
	}
	var b strings.Builder
	cites := newCitationCollector()
	if len(out.Candidates) > 0 {
		for _, p := range out.Candidates[0].Content.Parts {
			b.WriteString(p.Text)
		}
		if req.WebSearch {
			for _, gc := range out.Candidates[0].GroundingMetadata.GroundingChunks {
				cites.add(gc.Web.URI, gc.Web.Title, "")
			}
		}
	}
	return &CompletionResponse{Provider: "google", Model: req.Model, Content: b.String(), Citations: cites.list()}, nil
}

// ─── Streaming implementations ─────────────────────────────────────────────
// anthropicModelMap reused by both Complete and CompleteStream.
//
// Power users can also pass a fully-qualified model ID (anything starting
// with "claude-") and we forward it verbatim, so a freshly-released
// Anthropic model doesn't need a backend redeploy.
var anthropicModelMap = map[string]string{
	"opus-4.8": "claude-opus-4-8",
	"opus-5":   "claude-opus-5",
	// 4.7 / 4.6 kept as harmless back-compat aliases for any chat rows
	// persisted before the picker moved to 4.8 — they resolve to 4.8.
	"opus-4.7":   "claude-opus-4-8",
	"opus-4.6":   "claude-opus-4-8",
	"sonnet":     "claude-sonnet-4-6",
	"sonnet-4.6": "claude-sonnet-4-6",
	"sonnet-5":   "claude-sonnet-5",
	"haiku":      "claude-haiku-4-5",
}

func anthropicModel(id string) string {
	return resolveAnthropicModel(id)
}

func resolveAnthropicModel(id string) string {
	if id == "" {
		return "claude-opus-4-8"
	}
	if m, ok := anthropicModelMap[id]; ok {
		return m
	}
	// Pass through fully-qualified IDs unchanged.
	if strings.HasPrefix(id, "claude-") {
		return id
	}
	// A future picker id like "sonnet-4.7"/"haiku-4.6" is routed here by the
	// prefix switch but is absent from anthropicModelMap; fall back to the
	// right tier instead of silently billing the user for (pricier) Opus.
	if strings.HasPrefix(id, "sonnet") {
		return "claude-sonnet-4-6"
	}
	if strings.HasPrefix(id, "haiku") {
		return "claude-haiku-4-5"
	}
	return "claude-opus-4-8"
}

// openAIModelMap translates UI picker ids whose product label differs from the
// real OpenAI API code. GPT picker ids (gpt-5.5 / gpt-5.4) intentionally call
// the SAME-named real OpenAI model — the displayed name IS the model that runs —
// so they are NOT remapped here. Unmapped ids pass through unchanged (see
// mapOpenAIModel), so a freshly-released model needs no redeploy. If OpenAI does
// not actually serve a given id it will 400; that surfaces as a chat error
// rather than a silent relabel to a different model.
var openAIModelMap = map[string]string{}

func mapOpenAIModel(id string) string {
	if m, ok := openAIModelMap[id]; ok {
		return m
	}
	if id == "" {
		return "gpt-4o"
	}
	return id
}

// openAISearchModelMap maps a resolved OpenAI chat model (post-mapOpenAIModel)
// to its native web-search variant. OpenAI's web_search_options only works on a
// "-search-preview" model id, so a normal gpt id has to be swapped for its
// search sibling when WebSearch is requested. Previously this was a single
// hardcoded "gpt-4o-search-preview" override that discarded the user's GPT
// choice and would break every web-search chat if OpenAI renamed that id.
var openAISearchModelMap = map[string]string{
	"gpt-4o":      "gpt-4o-search-preview",
	"gpt-4o-mini": "gpt-4o-mini-search-preview",
}

// mapSearchModel returns the web-search variant for a resolved OpenAI model id.
// Falls back to gpt-4o-search-preview (the prior hardcoded default) for ids we
// don't have an explicit search mapping for, so behaviour is unchanged for the
// gpt-4o path while a future search sibling only needs a map entry.
func mapSearchModel(resolved string) string {
	if m, ok := openAISearchModelMap[resolved]; ok {
		return m
	}
	return "gpt-4o-search-preview"
}

// chatEndpoint resolves the OpenAI-compatible chat base URL + bearer key for a
// model id. grok-* routes to xAI (api.x.ai, XAIKey); everything else keeps the
// OpenAI endpoint + OpenAIKey. The chat wire is byte-identical between the two
// vendors, so streamOpenAI/callOpenAI share all of their logic and only differ
// in which host + credential this returns. Base is returned WITHOUT the
// "/chat/completions" suffix so the caller appends it.
func (c *Client) chatEndpoint(model string) (base, key string) {
	if strings.HasPrefix(model, "grok") {
		return "https://api.x.ai/v1", c.cfg.XAIKey
	}
	return "https://api.openai.com/v1", c.cfg.OpenAIKey
}

// streamAnthropic POSTs with stream:true and parses the SSE response. The
// only events we care about are content_block_delta with type==text_delta.
func (c *Client) streamAnthropic(ctx context.Context, req CompletionRequest, onDelta func(string), onReasoning func(string), onSearch func(SearchStep)) (*CompletionResponse, error) {
	if c.cfg.AnthropicKey == "" {
		return nil, errors.New("ANTHROPIC_API_KEY not configured")
	}
	model := anthropicModel(req.Model)
	antBody := map[string]any{
		"model":      model,
		"max_tokens": maxTokensOr(req, 4096),
		"system":     req.System,
		// Verbatim for text-only; multimodal block array for image-bearing turns.
		"messages": anthropicMessages(req.Model, req.Messages),
		"stream":   true,
	}
	// Adaptive/summarized thinking surfaces the model's reasoning as
	// content_block_delta of type "thinking_delta" — forwarded to onReasoning
	// below. "adaptive" lets the model decide how much to think; "summarized"
	// keeps the visible thinking short. The visible answer still arrives as
	// text_delta, so the existing parser is unchanged. SKIP it when NoThink is
	// set: thinking tokens count against max_tokens, so for a large structured
	// JSON task (deck build) it would eat the whole budget and emit no answer.
	if !req.NoThink {
		antBody["thinking"] = map[string]any{"type": "adaptive", "display": "summarized"}
	}
	if req.WebSearch {
		// Native server-side web search; the answer text still streams as
		// text_delta blocks, so the existing parser is unchanged.
		antBody["tools"] = []map[string]any{{"type": "web_search_20250305", "name": "web_search", "max_uses": 5}}
	}
	body, _ := json.Marshal(antBody)
	r, _ := http.NewRequestWithContext(ctx, "POST", "https://api.anthropic.com/v1/messages", bytes.NewReader(body))
	r.Header.Set("x-api-key", c.cfg.AnthropicKey)
	r.Header.Set("anthropic-version", "2023-06-01")
	r.Header.Set("content-type", "application/json")
	// httpStream has no client-level Timeout so long deep-thinking
	// streams don't get SIGKILL'd mid-token; the per-request ctx
	// (chi's 5-min middleware) is the real ceiling.
	res, err := c.httpStream.Do(r)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode >= 400 {
		// Status-only; the upstream body contains request_id + partial
		// system prompt and is logged server-side via tracing rather
		// than echoed back through err.Error() to the client.
		_, _ = io.Copy(io.Discard, io.LimitReader(res.Body, 4<<10))
		return nil, fmt.Errorf("anthropic stream: %s", res.Status)
	}

	var full strings.Builder
	truncated := false
	// Native web-search sources (only populated when WebSearch is on); folded
	// into the handler's numbered [n] block after the stream ends.
	cites := newCitationCollector()
	// Per-search collector: fires onSearch once per web search the model runs.
	// nil-safe — a nil onSearch makes observe() a no-op.
	searchC := newAnthropicSearchCollector(onSearch)
	sc := bufio.NewScanner(res.Body)
	// 1 MiB max per SSE line. SSE frames are line-oriented; even a long
	// thinking block arrives as many small lines, not one giant one. The
	// previous 16 MiB cap made a misbehaving provider's no-newline stream
	// a backend-OOM vector multiplied by concurrency.
	sc.Buffer(make([]byte, 0, 64*1024), 1<<20)
	for sc.Scan() {
		line := sc.Text()
		// SSE spec permits `data:value` with no space; mirror dashscope.go so a
		// space-less data line (or a stray trailing CR) isn't silently dropped.
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		var evt struct {
			Type  string `json:"type"`
			Delta struct {
				Type       string `json:"type"`
				Text       string `json:"text"`
				Thinking   string `json:"thinking"`
				StopReason string `json:"stop_reason"`
			} `json:"delta"`
		}
		if err := json.Unmarshal([]byte(data), &evt); err != nil {
			continue
		}
		// A mid-stream provider error must NOT be swallowed: surface it (after
		// the deltas already sent) so the handler flags the truncation instead
		// of presenting a partial answer as complete. Return the partial text
		// alongside the error so the handler can persist what the user already
		// saw rather than discarding it.
		if evt.Type == "error" {
			var ee struct {
				Error struct {
					Type    string `json:"type"`
					Message string `json:"message"`
				} `json:"error"`
			}
			_ = json.Unmarshal([]byte(data), &ee)
			return &CompletionResponse{Provider: "anthropic", Model: model, Content: full.String()},
				fmt.Errorf("anthropic stream error: %s %s", ee.Error.Type, ee.Error.Message)
		}
		// message_delta carries the terminal stop_reason; max_tokens means the
		// answer was clipped at the ceiling, not finished.
		if evt.Type == "message_delta" && evt.Delta.StopReason == "max_tokens" {
			truncated = true
		}
		if evt.Type == "content_block_delta" && evt.Delta.Type == "text_delta" && evt.Delta.Text != "" {
			full.WriteString(evt.Delta.Text)
			onDelta(evt.Delta.Text)
		}
		// Reasoning/thinking tokens — forwarded to onReasoning (not onDelta) so
		// the visible answer is unaffected. nil-safe for non-reasoning callers.
		if onReasoning != nil && evt.Type == "content_block_delta" && evt.Delta.Type == "thinking_delta" && evt.Delta.Thinking != "" {
			onReasoning(evt.Delta.Thinking)
		}
		if req.WebSearch {
			collectAnthropicCitations(data, evt.Type, cites)
			// Surface each web search (query + its results) as it resolves.
			searchC.observe(data, evt.Type)
		}
	}
	if err := sc.Err(); err != nil {
		return &CompletionResponse{Provider: "anthropic", Model: model, Content: full.String()},
			fmt.Errorf("anthropic stream read: %w", err)
	}
	// A 200-OK stream that yielded no text (safety/refusal block, metadata-only
	// stream, model-not-found that still 200s) must surface an error so the
	// handler refunds the op instead of persisting a blank answer as complete.
	if full.Len() == 0 {
		return &CompletionResponse{Provider: "anthropic", Model: model},
			errors.New("anthropic stream: empty completion")
	}
	return &CompletionResponse{Provider: "anthropic", Model: model, Content: full.String(), Truncated: truncated, Citations: cites.list()}, nil
}

// collectAnthropicCitations extracts native web-search sources from one
// Anthropic/Vertex SSE event into cc. Two shapes carry sources (verified
// against the live web_search_20250305 stream):
//   - content_block_start with a `web_search_tool_result` block, whose `content`
//     is an array of {type:"web_search_result", url, title} — every searched
//     source, arriving complete in the start frame.
//   - content_block_delta with delta.type "citations_delta", whose `citation`
//     is a {type:"web_search_result_location", url, title, cited_text} — the
//     sources the answer text actually cites, with cited_text as a snippet.
//
// Each shape is unmarshalled into its own narrow struct (not the caller's text
// struct) so a shape mismatch — e.g. a web_search_tool_result_error whose
// `content` is an object, not an array — fails in isolation and never disturbs
// text-delta streaming.
func collectAnthropicCitations(data, evtType string, cc *citationCollector) {
	switch evtType {
	case "content_block_start":
		var cbs struct {
			ContentBlock struct {
				Type    string `json:"type"`
				Content []struct {
					URL   string `json:"url"`
					Title string `json:"title"`
				} `json:"content"`
			} `json:"content_block"`
		}
		if json.Unmarshal([]byte(data), &cbs) == nil && cbs.ContentBlock.Type == "web_search_tool_result" {
			for _, r := range cbs.ContentBlock.Content {
				cc.add(r.URL, r.Title, "")
			}
		}
	case "content_block_delta":
		var cd struct {
			Delta struct {
				Type     string `json:"type"`
				Citation struct {
					URL       string `json:"url"`
					Title     string `json:"title"`
					CitedText string `json:"cited_text"`
				} `json:"citation"`
			} `json:"delta"`
		}
		if json.Unmarshal([]byte(data), &cd) == nil && cd.Delta.Type == "citations_delta" {
			cc.add(cd.Delta.Citation.URL, cd.Delta.Citation.Title, cd.Delta.Citation.CitedText)
		}
	}
}

// anthropicSearchCollector reconstructs each web search from an Anthropic /
// Vertex-Anthropic SSE stream so the handler can emit one 'search' step per
// search, in order. The wire shape (verified against web_search_20250305):
//
//   - content_block_start { index, content_block:{type:"server_tool_use",
//     name:"web_search", input:{}} } — the search begins; the query is NOT here.
//   - content_block_delta  { index, delta:{type:"input_json_delta",
//     partial_json:"…"} } — the tool input (a JSON object {"query":"…"}) streams
//     in fragments under the SAME index.
//   - content_block_stop   { index } — input complete; we now have the full query.
//   - content_block_start  { index, content_block:{type:"web_search_tool_result",
//     content:[{type:"web_search_result", url, title}, …]} } — the results for the
//     search that just ran. We pair these with the most recently completed query
//     and fire onSearch.
//
// Anthropic runs searches sequentially (a server_tool_use + its result block
// resolve before the next search starts), so a single "pending query" slot is
// sufficient and preserves order. A result block with no preceding query (shape
// drift) still fires with an empty query rather than being dropped. onSearch is
// nil-safe: a nil callback turns every method into a cheap no-op so non-search
// turns and providers that don't search are unaffected.
type anthropicSearchCollector struct {
	onSearch func(SearchStep)
	// toolIdx is the content-block index of the in-flight server_tool_use
	// web_search block, or -1 when none is open. queryBuf accumulates that
	// block's streamed input JSON.
	toolIdx  int
	queryBuf strings.Builder
	pendingQ string
}

func newAnthropicSearchCollector(onSearch func(SearchStep)) *anthropicSearchCollector {
	return &anthropicSearchCollector{onSearch: onSearch, toolIdx: -1}
}

// observe feeds one decoded SSE event into the collector. data is the raw JSON
// of the event; evtType is its top-level "type". Safe to call for every event —
// it ignores anything that isn't part of a web-search exchange.
func (sc *anthropicSearchCollector) observe(data, evtType string) {
	if sc == nil || sc.onSearch == nil {
		return
	}
	switch evtType {
	case "content_block_start":
		// Decode `content` lazily as RawMessage (mirroring
		// collectAnthropicResponseCitations): a successful web_search_tool_result
		// carries an ARRAY of results, but an errored one
		// (web_search_tool_result_error) carries an OBJECT — unmarshalling that
		// straight into a []struct would fail the whole event and drop the search.
		var cbs struct {
			Index        int `json:"index"`
			ContentBlock struct {
				Type    string          `json:"type"`
				Name    string          `json:"name"`
				Content json.RawMessage `json:"content"`
			} `json:"content_block"`
		}
		if json.Unmarshal([]byte(data), &cbs) != nil {
			return
		}
		switch cbs.ContentBlock.Type {
		case "server_tool_use":
			if cbs.ContentBlock.Name == "web_search" {
				// A new search begins; reset the query buffer to this block index.
				sc.toolIdx = cbs.Index
				sc.queryBuf.Reset()
			}
		case "web_search_tool_result":
			// Results for the search that just ran — pair with the pending query.
			// Attempt the results-array decode separately; if it fails the block
			// is the error-object shape (web_search_tool_result_error), so we still
			// fire onSearch with no results rather than silently dropping the
			// search activity (which would leave the UX panel unrendered and leak
			// the pending query into the next search).
			q := sc.pendingQ
			sc.pendingQ = ""
			var raw []struct {
				URL   string `json:"url"`
				Title string `json:"title"`
			}
			if json.Unmarshal(cbs.ContentBlock.Content, &raw) != nil {
				sc.onSearch(SearchStep{Query: q, Results: nil})
				return
			}
			results := make([]Citation, 0, len(raw))
			for _, r := range raw {
				if r.URL == "" {
					continue
				}
				results = append(results, Citation{URL: r.URL, Title: r.Title})
			}
			sc.onSearch(SearchStep{Query: q, Results: results})
		}
	case "content_block_delta":
		// Accumulate the in-flight server_tool_use input JSON ({"query":"…"}),
		// matched by content-block index.
		if sc.toolIdx < 0 {
			return
		}
		var cd struct {
			Index int `json:"index"`
			Delta struct {
				Type        string `json:"type"`
				PartialJSON string `json:"partial_json"`
			} `json:"delta"`
		}
		if json.Unmarshal([]byte(data), &cd) != nil {
			return
		}
		if cd.Index == sc.toolIdx && cd.Delta.Type == "input_json_delta" {
			sc.queryBuf.WriteString(cd.Delta.PartialJSON)
		}
	case "content_block_stop":
		var cbe struct {
			Index int `json:"index"`
		}
		if json.Unmarshal([]byte(data), &cbe) != nil {
			return
		}
		if sc.toolIdx >= 0 && cbe.Index == sc.toolIdx {
			// The server_tool_use input is complete — parse out the query.
			var in struct {
				Query string `json:"query"`
			}
			_ = json.Unmarshal([]byte(sc.queryBuf.String()), &in)
			sc.pendingQ = strings.TrimSpace(in.Query)
			sc.toolIdx = -1
			sc.queryBuf.Reset()
		}
	}
}

// collectAnthropicResponseCitations is the non-streaming twin of
// collectAnthropicCitations: it walks a full Messages-API response body for the
// same two source shapes — web_search_tool_result blocks (every searched
// source) and text-block `citations` of type web_search_result_location (the
// cited sources, with cited_text snippets). A block's `content` is decoded
// lazily as json.RawMessage so a web_search_tool_result_error (whose `content`
// is an object, not an array) is skipped without failing the whole parse.
func collectAnthropicResponseCitations(raw []byte, cc *citationCollector) {
	var out struct {
		Content []struct {
			Type      string `json:"type"`
			Citations []struct {
				URL       string `json:"url"`
				Title     string `json:"title"`
				CitedText string `json:"cited_text"`
			} `json:"citations"`
			Content json.RawMessage `json:"content"`
		} `json:"content"`
	}
	if json.Unmarshal(raw, &out) != nil {
		return
	}
	for _, blk := range out.Content {
		for _, c := range blk.Citations {
			cc.add(c.URL, c.Title, c.CitedText)
		}
		if blk.Type == "web_search_tool_result" && len(blk.Content) > 0 {
			var results []struct {
				URL   string `json:"url"`
				Title string `json:"title"`
			}
			if json.Unmarshal(blk.Content, &results) == nil {
				for _, r := range results {
					cc.add(r.URL, r.Title, "")
				}
			}
		}
	}
}

// streamVertexAnthropic calls Claude through Vertex AI's publishers/anthropic
// endpoint. Auth piggybacks on the SAME Workload Identity Federation that
// drives Gemini — no Anthropic API key required. The SSE wire format is
// identical to direct api.anthropic.com (content_block_delta with text_delta),
// so the parser is shared in spirit but inlined here to keep the dependency
// graph flat.
//
// Region defaults to us-east5 because that's where Anthropic's models are
// hosted on Vertex AI today. The Gemini region (typically us-central1) does
// NOT host Anthropic models; calls there 404. Override via env var
// VERTEX_ANTHROPIC_LOCATION if Anthropic adds new regions.
//
// Model availability requires a one-time Marketplace subscription per model:
// see https://console.cloud.google.com/vertex-ai/publishers/anthropic — each
// Claude tier (Opus, Sonnet, Haiku) is its own product to enable.
func (c *Client) streamVertexAnthropic(ctx context.Context, req CompletionRequest, onDelta func(string), onReasoning func(string), onSearch func(SearchStep)) (*CompletionResponse, error) {
	if c.cfg.VertexProject == "" {
		return nil, errors.New("VertexProject not configured")
	}
	location := c.cfg.VertexAnthropicLocation
	if location == "" {
		location = "us-east5"
	}
	model := anthropicModel(req.Model)

	// Vertex-on-Anthropic body intentionally has NO "model" field — the model
	// is in the URL. It DOES need "anthropic_version" set to the Vertex SKU
	// string ("vertex-2023-10-16" at the time of writing). max_tokens is
	// required, same as direct Anthropic.
	vtxBody := map[string]any{
		"anthropic_version": "vertex-2023-10-16",
		"max_tokens":        maxTokensOr(req, 4096),
		"system":            req.System,
		// Verbatim for text-only; multimodal block array for image-bearing turns.
		"messages": anthropicMessages(req.Model, req.Messages),
		"stream":   true,
	}
	// Same adaptive/summarized thinking as direct Anthropic — reasoning arrives as
	// thinking_delta and is forwarded to onReasoning below. Skipped when NoThink
	// is set (large structured JSON like a deck) so thinking can't eat the budget.
	if !req.NoThink {
		vtxBody["thinking"] = map[string]any{"type": "adaptive", "display": "summarized"}
	}
	if req.WebSearch {
		vtxBody["tools"] = []map[string]any{{"type": "web_search_20250305", "name": "web_search", "max_uses": 5}}
	}
	body, _ := json.Marshal(vtxBody)

	url := fmt.Sprintf(
		"https://%s-aiplatform.googleapis.com/v1/projects/%s/locations/%s/publishers/anthropic/models/%s:streamRawPredict",
		location, c.cfg.VertexProject, location, model,
	)

	ts, err := c.vertexTokenSource()
	if err != nil {
		return nil, fmt.Errorf("vertex anthropic token source: %w", err)
	}
	tok, err := ts.Token()
	if err != nil {
		return nil, fmt.Errorf("vertex anthropic token: %w", err)
	}

	r, _ := http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(body))
	r.Header.Set("Authorization", "Bearer "+tok.AccessToken)
	r.Header.Set("content-type", "application/json")

	res, err := c.httpStream.Do(r)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode >= 400 {
		raw, _ := io.ReadAll(res.Body)
		return nil, fmt.Errorf("vertex anthropic stream: %s: %s", res.Status, truncBody(raw))
	}

	var full strings.Builder
	truncated := false
	// Native web-search sources — same wire shape as direct Anthropic; folded
	// into the handler's numbered [n] block after the stream ends.
	cites := newCitationCollector()
	// Per-search collector — same wire shape as direct Anthropic. nil-safe.
	searchC := newAnthropicSearchCollector(onSearch)
	sc := bufio.NewScanner(res.Body)
	// 1 MiB max per SSE line. SSE frames are line-oriented; even a long
	// thinking block arrives as many small lines, not one giant one. The
	// previous 16 MiB cap made a misbehaving provider's no-newline stream
	// a backend-OOM vector multiplied by concurrency.
	sc.Buffer(make([]byte, 0, 64*1024), 1<<20)
	for sc.Scan() {
		line := sc.Text()
		// SSE spec permits `data:value` with no space; mirror dashscope.go so a
		// space-less data line (or a stray trailing CR) isn't silently dropped.
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		var evt struct {
			Type  string `json:"type"`
			Delta struct {
				Type       string `json:"type"`
				Text       string `json:"text"`
				Thinking   string `json:"thinking"`
				StopReason string `json:"stop_reason"`
			} `json:"delta"`
		}
		if err := json.Unmarshal([]byte(data), &evt); err != nil {
			continue
		}
		// A mid-stream provider error must NOT be swallowed: surface it (after
		// the deltas already sent) so the handler flags the truncation instead
		// of presenting a partial answer as complete. Return the partial text
		// alongside the error so the handler can persist what the user already
		// saw rather than discarding it.
		if evt.Type == "error" {
			var ee struct {
				Error struct {
					Type    string `json:"type"`
					Message string `json:"message"`
				} `json:"error"`
			}
			_ = json.Unmarshal([]byte(data), &ee)
			return &CompletionResponse{Provider: "anthropic-vertex", Model: model, Content: full.String()},
				fmt.Errorf("anthropic stream error: %s %s", ee.Error.Type, ee.Error.Message)
		}
		// message_delta carries the terminal stop_reason; max_tokens means the
		// answer was clipped at the ceiling, not finished.
		if evt.Type == "message_delta" && evt.Delta.StopReason == "max_tokens" {
			truncated = true
		}
		if evt.Type == "content_block_delta" && evt.Delta.Type == "text_delta" && evt.Delta.Text != "" {
			full.WriteString(evt.Delta.Text)
			onDelta(evt.Delta.Text)
		}
		// Reasoning/thinking tokens — forwarded to onReasoning (not onDelta) so
		// the visible answer is unaffected. nil-safe for non-reasoning callers.
		if onReasoning != nil && evt.Type == "content_block_delta" && evt.Delta.Type == "thinking_delta" && evt.Delta.Thinking != "" {
			onReasoning(evt.Delta.Thinking)
		}
		if req.WebSearch {
			collectAnthropicCitations(data, evt.Type, cites)
			// Surface each web search (query + its results) as it resolves.
			searchC.observe(data, evt.Type)
		}
	}
	if err := sc.Err(); err != nil {
		return &CompletionResponse{Provider: "anthropic-vertex", Model: model, Content: full.String()},
			fmt.Errorf("vertex anthropic stream read: %w", err)
	}
	// A 200-OK stream that yielded no text (safety/refusal block, metadata-only
	// stream) must surface an error so the handler refunds the op instead of
	// persisting a blank answer as complete.
	if full.Len() == 0 {
		return &CompletionResponse{Provider: "anthropic-vertex", Model: model},
			errors.New("vertex anthropic stream: empty completion")
	}
	return &CompletionResponse{Provider: "anthropic-vertex", Model: model, Content: full.String(), Truncated: truncated, Citations: cites.list()}, nil
}

// streamGoogle calls either Vertex AI streamGenerateContent (when
// VertexProject is set) or AI Studio streamGenerateContent (with API key).
// Vertex returns a streaming JSON array — each chunk decoded as one
// generateContent response. AI Studio's same endpoint returns the same shape.
// mapGeminiModel maps the UI's friendly model id (apps/web/app/lib/models.ts)
// to the actual Google API model name. Per the audit, the previous code
// hardcoded "gemini-2.5-pro" no matter what the user picked.
// vertexHost returns the Vertex AI API host for a location. The multi-region
// "global" endpoint has NO location prefix (aiplatform.googleapis.com), unlike
// regional endpoints (e.g. us-central1-aiplatform.googleapis.com). Newer Gemini
// preview models (gemini-3.1-pro-preview) are served ONLY from "global", so the
// prefix form would 404 there.
func vertexHost(location string) string {
	if location == "global" {
		return "aiplatform.googleapis.com"
	}
	return location + "-aiplatform.googleapis.com"
}

func mapGeminiModel(id string) string {
	switch id {
	case "gemini-pro", "gemini-2.5-pro":
		return "gemini-2.5-pro"
	case "gemini-3.1-pro", "gemini-3.1-pro-preview":
		// UI-facing "Gemini Pro 3.1" → the Vertex publisher model name
		// (still a -preview; update here when it goes GA). Global endpoint only.
		return "gemini-3.1-pro-preview"
	case "gemini-3.1-flash-lite", "gemini-3.1-flash-lite-preview":
		// UI-facing "Gemini 3.1 Flash-Lite" → Vertex publisher model
		// (owner-confirmed -preview id). Global endpoint only, like Pro above.
		return "gemini-3.1-flash-lite-preview"
	case "gemini-flash", "gemini-2.5-flash":
		return "gemini-2.5-flash"
	default:
		// Unknown gemini id — pass through if it starts with `gemini-`,
		// otherwise default to the GA Pro model.
		if strings.HasPrefix(id, "gemini-") {
			return id
		}
		return "gemini-2.5-pro"
	}
}

func (c *Client) streamGoogle(ctx context.Context, req CompletionRequest, onDelta func(string), onReasoning func(string)) (*CompletionResponse, error) {
	if c.cfg.VertexProject == "" && c.cfg.GoogleKey == "" {
		return nil, errors.New("neither GOOGLE_CLOUD_PROJECT (Vertex) nor GOOGLE_API_KEY (AI Studio) configured")
	}

	// Body shape: same as non-streaming. googleContents adds inline_data image
	// parts for any image-bearing turn; text-only turns keep {role,parts:[{text}]}.
	body, _ := json.Marshal(map[string]any{
		"contents":          googleContents(req.Model, req.Messages),
		"systemInstruction": map[string]any{"parts": []map[string]string{{"text": req.System}}},
	})

	var r *http.Request
	// Map the UI-facing model id to the actual Google API endpoint name
	// so the user's pick reaches the wire instead of a hardcoded value.
	model := mapGeminiModel(req.Model)
	if c.cfg.VertexProject != "" {
		location := c.cfg.VertexLocation
		if location == "" {
			location = "us-central1"
		}
		// alt=sse asks Vertex to return SSE-framed JSON deltas rather than a
		// streamed JSON array — easier to parse and matches the AI Studio
		// streaming response shape.
		url := fmt.Sprintf(
			"https://%s/v1/projects/%s/locations/%s/publishers/google/models/%s:streamGenerateContent?alt=sse",
			vertexHost(location), c.cfg.VertexProject, location, model,
		)
		ts, err := c.vertexTokenSource()
		if err != nil {
			return nil, err
		}
		tok, err := ts.Token()
		if err != nil {
			return nil, fmt.Errorf("vertex token: %w", err)
		}
		r, _ = http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(body))
		r.Header.Set("Authorization", "Bearer "+tok.AccessToken)
	} else {
		url := fmt.Sprintf(
			"https://generativelanguage.googleapis.com/v1beta/models/%s:streamGenerateContent?alt=sse&key=%s",
			model, c.cfg.GoogleKey,
		)
		r, _ = http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(body))
	}
	r.Header.Set("content-type", "application/json")

	res, err := c.httpStream.Do(r)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode >= 400 {
		raw, _ := io.ReadAll(res.Body)
		return nil, fmt.Errorf("google stream: %s: %s", res.Status, truncBody(raw))
	}

	var full strings.Builder
	truncated := false
	// Native google_search sources; folded into the handler's numbered [n]
	// block after the stream ends.
	cites := newCitationCollector()
	sc := bufio.NewScanner(res.Body)
	// 1 MiB SSE line cap (see other providers in this file).
	sc.Buffer(make([]byte, 0, 64*1024), 1<<20)
	for sc.Scan() {
		line := sc.Text()
		// SSE spec permits `data:value` with no space; mirror dashscope.go so a
		// space-less data line (or a stray trailing CR) isn't silently dropped.
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		var chunk struct {
			Candidates []struct {
				Content struct {
					// Gemini marks reasoning parts with "thought":true; those route
					// to onReasoning, normal parts stay on onDelta.
					Parts []struct {
						Text    string `json:"text"`
						Thought bool   `json:"thought"`
					} `json:"parts"`
				} `json:"content"`
				FinishReason string `json:"finishReason"`
				// groundingMetadata arrives on a late chunk (often the last),
				// not alongside the text parts — see the comment in callGoogle.
				// groundingChunks[].web carries the cited source uri + title.
				GroundingMetadata struct {
					GroundingChunks []struct {
						Web struct {
							URI   string `json:"uri"`
							Title string `json:"title"`
						} `json:"web"`
					} `json:"groundingChunks"`
				} `json:"groundingMetadata"`
			} `json:"candidates"`
		}
		if err := json.Unmarshal([]byte(data), &chunk); err != nil {
			continue
		}
		// Surface a mid-stream error object instead of swallowing it. Return the
		// partial text alongside the error so the handler can persist what the
		// user already saw rather than discarding it.
		var gerr struct {
			Error struct {
				Message string `json:"message"`
			} `json:"error"`
		}
		if json.Unmarshal([]byte(data), &gerr) == nil && gerr.Error.Message != "" {
			return &CompletionResponse{Provider: "google", Model: req.Model, Content: full.String()},
				fmt.Errorf("google stream error: %s", gerr.Error.Message)
		}
		if len(chunk.Candidates) > 0 {
			// MAX_TOKENS means the answer was clipped at the ceiling, not finished.
			if chunk.Candidates[0].FinishReason == "MAX_TOKENS" {
				truncated = true
			}
			for _, p := range chunk.Candidates[0].Content.Parts {
				if p.Text == "" {
					continue
				}
				// A "thought" part is the model's reasoning — route it to
				// onReasoning (nil-safe) and keep it OUT of the visible answer.
				if p.Thought {
					if onReasoning != nil {
						onReasoning(p.Text)
					}
					continue
				}
				full.WriteString(p.Text)
				onDelta(p.Text)
			}
			if req.WebSearch {
				for _, gc := range chunk.Candidates[0].GroundingMetadata.GroundingChunks {
					cites.add(gc.Web.URI, gc.Web.Title, "")
				}
			}
		}
	}
	if err := sc.Err(); err != nil {
		return &CompletionResponse{Provider: "google", Model: req.Model, Content: full.String()},
			fmt.Errorf("google stream read: %w", err)
	}
	// A 200-OK stream that yielded no text (Gemini SAFETY block, content filter,
	// metadata-only stream) must surface an error so the handler refunds the op
	// instead of persisting a blank answer as complete.
	if full.Len() == 0 {
		return &CompletionResponse{Provider: "google", Model: req.Model},
			errors.New("google stream: empty completion")
	}
	gCites := cites.list()
	return &CompletionResponse{Provider: "google", Model: req.Model, Content: full.String(), Truncated: truncated, Citations: gCites, SearchSteps: bestEffortSearchSteps(gCites)}, nil
}

// streamOpenAI: vanilla SSE with choices[0].delta.content, terminated by
// "data: [DONE]".
func (c *Client) streamOpenAI(ctx context.Context, req CompletionRequest, onDelta func(string)) (*CompletionResponse, error) {
	// grok-* resolves to api.x.ai + XAIKey; every other id to OpenAI + OpenAIKey.
	chatBase, chatKey := c.chatEndpoint(req.Model)
	if chatKey == "" {
		if strings.HasPrefix(req.Model, "grok") {
			return nil, errors.New("XAI_API_KEY not configured")
		}
		return nil, errors.New("OPENAI_API_KEY not configured")
	}
	// openAIMessages returns the plain []Message (system first) for a text-only
	// turn — identical wire shape to before — and the multimodal content array for
	// any image-bearing message (vision works on the normal gpt id; the WebSearch
	// model swap below is independent and unaffected by images).
	msgs := openAIMessages(req.Model, req.System, req.Messages)
	oaiModel := mapOpenAIModel(req.Model)
	// max_completion_tokens (NOT max_tokens — newer chat-completions models reject
	// the legacy field) gives GPT the SAME model-aware output ceiling every other
	// provider gets via budgetRequest, so the same prompt clips at the same length
	// across all text models instead of using OpenAI's server default.
	oaiBody := map[string]any{
		"model":                 oaiModel,
		"messages":              msgs,
		"stream":                true,
		"max_completion_tokens": maxTokensOr(req, defaultOutputBudget),
	}
	if req.WebSearch && !strings.HasPrefix(req.Model, "grok") {
		// Native web search on chat-completions requires a search-capable model
		// id + web_search_options; normal gpt ids ignore the param. These
		// models also reject temperature/top_p (we send neither). The answer
		// text streams unchanged as delta.content; url_citation annotations on
		// delta.annotations are parsed below into res.Citations. Map the user's
		// chosen model to its search sibling rather than forcing a hardcoded id.
		// grok has no "-search-preview" sibling, so this swap is OpenAI-only.
		oaiModel = mapSearchModel(oaiModel)
		oaiBody["model"] = oaiModel
		oaiBody["web_search_options"] = map[string]any{}
	}
	body, _ := json.Marshal(oaiBody)
	r, _ := http.NewRequestWithContext(ctx, "POST", chatBase+"/chat/completions", bytes.NewReader(body))
	r.Header.Set("Authorization", "Bearer "+chatKey)
	r.Header.Set("content-type", "application/json")
	res, err := c.httpStream.Do(r)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode >= 400 {
		raw, _ := io.ReadAll(res.Body)
		return nil, fmt.Errorf("openai stream: %s: %s", res.Status, truncBody(raw))
	}

	var full strings.Builder
	truncated := false
	// Native web-search sources (url_citation annotations); folded into the
	// handler's numbered [n] block after the stream ends.
	cites := newCitationCollector()
	sc := bufio.NewScanner(res.Body)
	// 1 MiB max per SSE line. SSE frames are line-oriented; even a long
	// thinking block arrives as many small lines, not one giant one. The
	// previous 16 MiB cap made a misbehaving provider's no-newline stream
	// a backend-OOM vector multiplied by concurrency.
	sc.Buffer(make([]byte, 0, 64*1024), 1<<20)
	for sc.Scan() {
		line := sc.Text()
		// SSE spec permits `data:value` with no space; mirror dashscope.go so a
		// space-less data line (or a stray trailing CR) isn't silently dropped.
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		if data == "[DONE]" {
			break
		}
		var chunk struct {
			Choices []struct {
				Delta struct {
					Content string `json:"content"`
					// Native web search streams its sources as url_citation
					// annotations on the delta of the chunk where the cited
					// span ends. {type:"url_citation", url_citation:{url,title}}.
					Annotations []struct {
						Type        string `json:"type"`
						URLCitation struct {
							URL   string `json:"url"`
							Title string `json:"title"`
						} `json:"url_citation"`
					} `json:"annotations"`
				} `json:"delta"`
				FinishReason string `json:"finish_reason"`
			} `json:"choices"`
		}
		if err := json.Unmarshal([]byte(data), &chunk); err != nil {
			continue
		}
		// Surface a mid-stream error object instead of swallowing it. Return the
		// partial text alongside the error so the handler can persist what the
		// user already saw rather than discarding it.
		var oerr struct {
			Error struct {
				Message string `json:"message"`
			} `json:"error"`
		}
		if json.Unmarshal([]byte(data), &oerr) == nil && oerr.Error.Message != "" {
			return &CompletionResponse{Provider: providerLabel(req.Model), Model: req.Model, Content: full.String()},
				fmt.Errorf("openai stream error: %s", oerr.Error.Message)
		}
		if len(chunk.Choices) > 0 {
			// finish_reason=="length" means the answer was clipped at the ceiling.
			if chunk.Choices[0].FinishReason == "length" {
				truncated = true
			}
			if chunk.Choices[0].Delta.Content != "" {
				full.WriteString(chunk.Choices[0].Delta.Content)
				onDelta(chunk.Choices[0].Delta.Content)
			}
			if req.WebSearch {
				for _, an := range chunk.Choices[0].Delta.Annotations {
					if an.Type == "url_citation" {
						cites.add(an.URLCitation.URL, an.URLCitation.Title, "")
					}
				}
			}
		}
	}
	if err := sc.Err(); err != nil {
		return &CompletionResponse{Provider: providerLabel(req.Model), Model: req.Model, Content: full.String()},
			fmt.Errorf("openai stream read: %w", err)
	}
	// A 200-OK stream that yielded no text (content filter, metadata-only stream)
	// must surface an error so the handler refunds the op instead of persisting a
	// blank answer as complete.
	if full.Len() == 0 {
		return &CompletionResponse{Provider: providerLabel(req.Model), Model: req.Model},
			errors.New("openai stream: empty completion")
	}
	// Report the model that ACTUALLY served the answer. When WebSearch is on we
	// swapped to a "-search-preview" sibling (oaiModel), so persisting req.Model
	// (e.g. "gpt-5.5") would be a metadata lie — the handler's final 'content'
	// event carries this id to the client and it gets persisted. Non-search turns
	// keep req.Model unchanged to preserve the existing picker label.
	servedModel := req.Model
	if req.WebSearch {
		servedModel = oaiModel
	}
	oCites := cites.list()
	return &CompletionResponse{Provider: providerLabel(req.Model), Model: servedModel, Content: full.String(), Truncated: truncated, Citations: oCites, SearchSteps: bestEffortSearchSteps(oCites)}, nil
}

// providerLabel maps a chat model id to the telemetry provider that actually
// serves it. grok-* runs through the OpenAI-compatible streamOpenAI/callOpenAI
// path (chatEndpoint routes it to api.x.ai), so labelling its persisted
// CompletionResponse "openai" is a metadata lie — return "xai" so stored/analytics
// provider matches the real upstream. Everything else on this path is OpenAI.
func providerLabel(model string) string {
	if strings.HasPrefix(model, "grok") {
		return "xai"
	}
	return "openai"
}

func (c *Client) callOpenAI(ctx context.Context, req CompletionRequest) (*CompletionResponse, error) {
	// grok-* resolves to api.x.ai + XAIKey; every other id to OpenAI + OpenAIKey.
	chatBase, chatKey := c.chatEndpoint(req.Model)
	if chatKey == "" {
		if strings.HasPrefix(req.Model, "grok") {
			return nil, errors.New("XAI_API_KEY not configured")
		}
		return nil, errors.New("OPENAI_API_KEY not configured")
	}
	// Verbatim []Message (system first) for text-only; multimodal content array
	// for image-bearing turns. Mirrors streamOpenAI.
	msgs := openAIMessages(req.Model, req.System, req.Messages)
	oaiModel := mapOpenAIModel(req.Model)
	// Same model-aware output ceiling as streamOpenAI / the other providers, via
	// max_completion_tokens (newer models reject the legacy max_tokens field).
	oaiBody := map[string]any{"model": oaiModel, "messages": msgs, "max_completion_tokens": maxTokensOr(req, defaultOutputBudget)}
	if req.WebSearch && !strings.HasPrefix(req.Model, "grok") {
		// Native web search on chat-completions needs a search-capable model id +
		// web_search_options; normal gpt ids ignore the param. Mirrors streamOpenAI:
		// map the chosen model to its search sibling rather than a hardcoded id.
		// grok has no "-search-preview" sibling, so this swap is OpenAI-only.
		oaiModel = mapSearchModel(oaiModel)
		oaiBody["model"] = oaiModel
		oaiBody["web_search_options"] = map[string]any{}
	}
	body, _ := json.Marshal(oaiBody)
	r, _ := http.NewRequestWithContext(ctx, "POST", chatBase+"/chat/completions", bytes.NewReader(body))
	r.Header.Set("Authorization", "Bearer "+chatKey)
	r.Header.Set("content-type", "application/json")
	res, err := c.http.Do(r)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	if res.StatusCode >= 400 {
		return nil, fmt.Errorf("openai: %s: %s", res.Status, truncBody(raw))
	}
	var out struct {
		Choices []struct {
			Message struct {
				Content     string `json:"content"`
				Annotations []struct {
					Type        string `json:"type"`
					URLCitation struct {
						URL   string `json:"url"`
						Title string `json:"title"`
					} `json:"url_citation"`
				} `json:"annotations"`
			} `json:"message"`
		} `json:"choices"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, fmt.Errorf("openai: decode response: %w", err)
	}
	text := ""
	cites := newCitationCollector()
	if len(out.Choices) > 0 {
		text = out.Choices[0].Message.Content
		if req.WebSearch {
			for _, an := range out.Choices[0].Message.Annotations {
				if an.Type == "url_citation" {
					cites.add(an.URLCitation.URL, an.URLCitation.Title, "")
				}
			}
		}
	}
	// Report the model that actually served the answer: when WebSearch swapped in
	// a "-search-preview" sibling, persisting req.Model would be a metadata lie
	// (mirrors streamOpenAI). Non-search turns keep req.Model unchanged.
	servedModel := req.Model
	if req.WebSearch {
		servedModel = oaiModel
	}
	return &CompletionResponse{Provider: providerLabel(req.Model), Model: servedModel, Content: text, Citations: cites.list()}, nil
}

// ─── OpenAI image generation ───────────────────────────────────────────────

// maxImageAssetBytes bounds a SINGLE generated image read from a provider before
// the media service's own 30 MiB asset cap (media.maxAssetBytes) applies, so a
// hostile/huge upstream body can't OOM the 1Gi pod through an unbounded
// io.ReadAll on the synchronous image paths (OpenAI / xAI / Vertex). Mirrors
// media.maxAssetBytes.
const maxImageAssetBytes = 30 << 20 // 30 MiB per image
// imageReadSlack is JSON-envelope headroom (base64 ≈ 4/3 overhead + field names)
// added on top of the per-image byte budget so a legitimate response is never
// tripped by the wrapper bytes.
const imageReadSlack = 1 << 20 // 1 MiB

// openAIImageModelMap maps UI image-picker ids to real OpenAI image models.
// "gpt-image-2" is the product label the composer advertises; gpt-image-1 is
// the actual API model. Mirrors openAIModelMap for chat.
var openAIImageModelMap = map[string]string{
	"gpt-image-2":   "gpt-image-1",
	"gpt-image-1.5": "gpt-image-1.5", // real OpenAI model id (validated live)
}

// IsOpenAIImageModel reports whether a UI image model id routes to OpenAI
// (vs DashScope). The media service uses it to pick the generation path.
func IsOpenAIImageModel(id string) bool {
	_, ok := openAIImageModelMap[id]
	return ok
}

// generateImageOpenAI renders images via OpenAI's images API. gpt-image-1 only
// returns base64 (no URL response_format), so each result is handed back as a
// data: URI which the media service decodes + stores directly (its download()
// path is SSRF-locked to DashScope's CDN and can't fetch these).
func (c *Client) generateImageOpenAI(ctx context.Context, modelID, prompt string, opts ImageOptions) ([]string, error) {
	if c.cfg.OpenAIKey == "" {
		return nil, errors.New("OPENAI_API_KEY not configured")
	}
	model := openAIImageModelMap[modelID]
	if model == "" {
		model = "gpt-image-1"
	}
	// gpt-image-1 has no negative_prompt / seed params — fold the negative
	// prompt into the instruction so the control still has an effect.
	p := prompt
	if np := strings.TrimSpace(opts.NegativePrompt); np != "" {
		p = p + "\n\nDo not include: " + np
	}
	n := opts.N
	if n < 1 {
		n = 1
	}
	if n > 4 {
		// Honour the documented 1..4 contract regardless of caller, so a caller
		// that forgets to pre-clamp cannot amplify cost/quota (mirrors the
		// Google / DashScope / async image paths).
		n = 4
	}
	body, _ := json.Marshal(map[string]any{
		"model":  model,
		"prompt": p,
		"n":      n,
		"size":   openAIImageSize(opts.Size),
	})
	r, err := http.NewRequestWithContext(ctx, "POST", "https://api.openai.com/v1/images/generations", bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	r.Header.Set("Authorization", "Bearer "+c.cfg.OpenAIKey)
	r.Header.Set("content-type", "application/json")
	res, err := c.http.Do(r)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	// Bound the read: up to n base64 images + JSON envelope, capped so a hostile
	// or malfunctioning upstream can't stream an unbounded body into memory before
	// the media service's 30 MiB cap ever applies. Read one byte past the budget so
	// an overflow is detectable.
	imgLimit := int64(n)*maxImageAssetBytes + imageReadSlack
	raw, _ := io.ReadAll(io.LimitReader(res.Body, imgLimit+1))
	if res.StatusCode >= 400 {
		return nil, fmt.Errorf("openai image: %s: %s", res.Status, truncBody(raw))
	}
	if int64(len(raw)) > imgLimit {
		return nil, fmt.Errorf("openai image: response body exceeds %d bytes", imgLimit)
	}
	var out struct {
		Data []struct {
			B64 string `json:"b64_json"`
			URL string `json:"url"`
		} `json:"data"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, fmt.Errorf("openai image: decode: %w", err)
	}
	urls := make([]string, 0, len(out.Data))
	for _, d := range out.Data {
		// gpt-image-1 returns base64 by contract. A provider URL (non-b64) can't be
		// fetched by the media service's download() (SSRF-locked to DashScope's CDN)
		// and would be silently dropped downstream into a 502 DESPITE a billed
		// success — so drop the URL branch and let a URL-only response fall through
		// to the explicit error below (→ the op is refunded, not billed for nothing).
		if d.B64 != "" {
			urls = append(urls, "data:image/png;base64,"+d.B64)
		}
	}
	if len(urls) == 0 {
		return nil, errors.New("openai image: no inline image bytes returned")
	}
	return urls, nil
}

// openAIImageSize maps a DashScope-style "w*h" size to one of gpt-image-1's
// allowed sizes (1024x1024 / 1536x1024 / 1024x1536), by aspect.
func openAIImageSize(dashSize string) string {
	w, h := 1024, 1024
	if parts := strings.Split(dashSize, "*"); len(parts) == 2 {
		if a, err := strconv.Atoi(strings.TrimSpace(parts[0])); err == nil && a > 0 {
			w = a
		}
		if b, err := strconv.Atoi(strings.TrimSpace(parts[1])); err == nil && b > 0 {
			h = b
		}
	}
	switch {
	case w > h:
		return "1536x1024"
	case h > w:
		return "1024x1536"
	default:
		return "1024x1024"
	}
}
