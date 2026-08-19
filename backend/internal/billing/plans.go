package billing

import "strings"

// Plan is the single source of truth for what a subscription tier costs, how
// many monthly credits it grants, and WHICH models it unlocks. Derived from the
// pricing model (Downloads/ai_pricing_model.xlsx): each plan has an API-cost
// budget (Pro $10 / Max $83.50 ≈ 50% COGS); credits are that budget in cents
// (1 credit = $0.01). The frontend mirrors the model matrix in
// apps/web/app/lib/models.ts (PLAN_MODELS) — keep the two in sync.
//
// TIER COLLAPSE (5 → 3): the old 5-tier ladder (Free/Go/Plus/Pro/Max) is
// collapsed to 3 (Free/Pro/Max). "Go" ($20) is simply RELABELED "Pro" in this
// codebase and in Polar's dashboard — same product, same price, existing Go
// subscribers become Pro subscribers with no billing change. The old $40 Plus
// and old $70 Pro tiers are deleted outright (confirmed: no active subscribers
// on either), and every model that used to be exclusive to Plus or old-Pro now
// folds into Max, which is the only tier above the renamed Pro. Max's price
// rises from $100 to $167 (roughly the combined value of the tiers it
// absorbed) with credits scaled proportionally: 5000 * 167/100 = 8350.
type Plan struct {
	Name    string
	Price   int             // USD / month
	Credits int             // monthly credit allowance (shared pool)
	Models  map[string]bool // model ids unlocked on this plan
}

func modelSet(ids ...string) map[string]bool {
	m := make(map[string]bool, len(ids))
	for _, id := range ids {
		m[id] = true
	}
	return m
}

// Cumulative model lists (each tier = the one below it + more), matching the
// availability matrix in the pricing model. Model ids match apps/web/app/lib/models.ts.
var (
	// Free (and anonymous) unlock ONLY two entry-level models: the free/anonymous
	// default TEXT model, Qwen 3.7 Flash (DashScope), plus the "lite" Gemini
	// IMAGE model served via Vertex AI on the pod's Workload-Identity service
	// account (no API key). Qwen 3.7 Flash replaced Gemini Flash Lite 3.1 as the
	// free-tier text default; Gemini Flash Lite 3.1 (text) is retired from the
	// picker (kept only as a back-compat routing/display alias for chat rows
	// persisted before the switch — see anthropicModelMap-style handling in
	// client.go / apps/web/app/lib/models.ts, and textCatalog below). Everything
	// else is a paid upgrade. The frontend mirror (apps/web/app/lib/models.ts
	// PLAN_MODELS) must match.
	freeModels = []string{"qwen-3.7-flash", "gemini-3.1-flash-lite-image"}
	// Pro (formerly "Go" — same $20 Polar product, just relabeled in Polar's
	// dashboard; existing subscribers carry over with no billing change) adds the
	// mid-tier text models on top of free: Gemini Pro 3.1, DeepSeek V4 Pro, the new
	// DeepSeek V4 Flash 0731, GLM 5.2, Qwen 3.7 Plus, and Qwen 3.8 Max (the
	// vision-capable flagship Qwen model, successor to the retired qwen-3.7-max).
	// Qwen 3.7 Plus was wired into dashScopeModelMap during an earlier attempt at
	// this same tier placement but pulled from the tier-gating lists before
	// launch — it is now properly activated here, on purpose. Qwen 3.7 Plus and
	// Qwen 3.8 Max coexist deliberately: Plus is the cheaper mid-tier text model,
	// Max is the pricier flagship (and the only vision-capable Qwen id) — same
	// relationship the old goModels had with qwen-3.7-max. Mirrors
	// apps/web/app/lib/models.ts PRO_MODELS exactly.
	//
	// GPT 5.6 Luna moved DOWN from Max to Pro. Two consequences worth knowing:
	// it is the only OpenAI id available below Max, and it is vision-capable, so
	// Pro now has three vision models (gemini-3.1-pro, qwen-3.8-max, and this).
	// That second point reaches past the picker: visionModelFor
	// (internal/api/handler.go) routes a `gpt*` image turn to gpt-5.6-luna, and
	// while Luna sat in Max that route returned 402 model_locked for every user
	// below Max — the same bug class that already bit gemini-3.1-pro.
	//
	// Both DeepSeek ids (deepseek-v4-pro, deepseek-v4-flash-0731) were retired
	// from this tier. Their dashScopeModelMap routing is deliberately KEPT so a
	// stored chat row still resolves to a real provider call, and they are
	// deliberately absent from textCatalog below so AllowsModel takes the
	// fail-OPEN path for them: leaving a retired id in textCatalog would deny it
	// on every plan, because no plan's Models set lists it anymore.
	//
	// grok-4.5 moved DOWN from Max into Pro (owner's request). It is the only
	// xAI text model, so nothing else in that family changed tier. Moving it
	// required a matching change in visionModelFor (internal/api/handler.go):
	// grok-4.5 is NOT in llm.visionModels (xai.go builds no image content at
	// all), so an image turn on it gets rerouted — and "grok" matched no family
	// case, so it fell to the `default` branch, which returns the MAX-tier
	// opus-5. That was harmless while Grok was itself Max-tier; in Pro it would
	// have 402'd every Pro user who attached an image to a Grok chat. A `grok`
	// case now routes to the Pro-tier gpt-5.6-luna instead.
	proModels = append(append([]string{}, freeModels...), "gemini-3.1-pro", "qwen-3.7-plus", "qwen-3.8-max", "gpt-5.6-luna", "grok-4.5")
	// Max is now the ONLY tier above Pro, so it absorbs everything that used to be
	// split across the deleted Plus and old-Pro tiers, plus its own original
	// top-of-line models: the image set (Qwen-Image 3.0 Pro alongside Qwen-Image
	// 2.0 Pro, Wan/Z-Image/Grok/Gemini image models); Sonnet 5 + GPT 5.6 Terra +
	// the higher-end image models that used to sit in old-Pro; and the flagship
	// text models Opus 5, GPT 5.6 Sol. Grok 4.5 used to be listed here as a Max
	// addition and now arrives through proModels above.
	// (Opus 4.8 is NOT re-added: it is retired from every tier's availability,
	// though its provider routing stays intact — see anthropicModelMap.)
	// (Video model ids — happy-horse-1.0/1.1, wan2.7-video-pro, wan2.6-video,
	// grok-imagine-video, veo-3.1/-fast/-lite, gemini-omni-flash,
	// grok-imagine-video-1.5 — stay dropped; they were removed when video
	// generation itself was removed, well before this tier collapse.)
	// Mirrors apps/web/app/lib/models.ts MAX_MODELS.
	maxModels = append(append([]string{}, proModels...),
		"wan2.7-image-pro", "qwen-image-2.0-pro", "qwen-image-3.0-pro",
		"gemini-3.1-flash-image",
		"grok-imagine-image", "z-image-turbo",
		"sonnet-5", "gpt-5.6-terra",
		"gpt-image-2", "gpt-image-1.5", "gemini-3-pro-image", "grok-imagine-image-quality",
		"opus-5", "gpt-5.6-sol")
)

// Plans — ordered low→high. Free is the no-card trial tier (basic text models,
// small credit grant); the paid tiers are Pro/Max (Go/Plus/old-Pro no longer
// exist — see the tier-collapse comment above).
var Plans = map[string]Plan{
	"free": {Name: "Free", Price: 0, Credits: 200, Models: modelSet(freeModels...)},
	"pro":  {Name: "Pro", Price: 20, Credits: 1000, Models: modelSet(proModels...)},
	"max":  {Name: "Max", Price: 167, Credits: 8350, Models: modelSet(maxModels...)},
}

// PlanOrder is the display / upgrade order.
var PlanOrder = []string{"free", "pro", "max"}

func normPlan(plan string) string {
	p := strings.ToLower(strings.TrimSpace(plan))
	if _, ok := Plans[p]; ok {
		return p
	}
	return "free"
}

// textCatalog is every curated TEXT model id CURRENTLY OFFERED in the picker —
// a verbatim mirror of the TEXT_MODELS list in apps/web/app/lib/models.ts.
// AllowsModel fails CLOSED for these: a text model the plan doesn't unlock is
// DENIED, never passed through, so a Max-only frontier text model (e.g.
// gpt-5.6-sol / -terra) can't leak to a Free/Pro user if the per-plan matrix
// ever lags the frontend picker.
//
// Retired ids (e.g. gemini-3.1-flash-lite, opus-4.7, opus-4.6, opus-4.8,
// gpt-5.5, qwen-3.7-max, deepseek-v4-pro, deepseek-v4-flash-0731,
// glm-5.2) are
// deliberately ABSENT here, not just absent from a
// plan's Models: keeping a retired id out of textCatalog makes AllowsModel
// fall through to the fail-OPEN "untracked id" path below, so a chat row /
// regenerate action from before the id was retired keeps working on ANY plan
// instead of being denied because no plan's Models set lists it anymore.
// Provider routing + display-name resolution for these stays intact elsewhere
// (client.go anthropicModelMap / dashscope.go dashScopeModelMap / Gemini
// mapper, apps/web/app/lib/models.ts) — this list only controls what's OFFERED.
var textCatalog = modelSet(
	"gemini-3.1-pro", "opus-5", "sonnet-5", "grok-4.5",
	"gpt-5.6-sol", "gpt-5.6-terra", "gpt-5.6-luna",
	"qwen-3.8-max", "qwen-3.7-plus", "qwen-3.7-flash",
)

// AllowsModel reports whether a plan may use a given model id. Empty model id is
// allowed (the backend resolves a default model). Curated TEXT ids fail CLOSED
// (denied unless the plan unlocks them). Other untracked ids fail OPEN — a
// freshly-added image model shouldn't be blocked before the matrix is
// updated; the picker is the primary gate, this is the secondary one.
func AllowsModel(plan, modelID string) bool {
	id := strings.TrimSpace(modelID)
	if id == "" {
		return true
	}
	p := Plans[normPlan(plan)]
	// Known text-model ids are gated strictly (fail CLOSED) — a curated text model
	// not on this plan is a definitive deny, closing the frontier-model leak.
	if textCatalog[id] {
		return p.Models[id]
	}
	// Only gate other ids we actually track in some plan; pass through unknown ones.
	if !anyPlanHas(id) {
		return true
	}
	return p.Models[id]
}

func anyPlanHas(id string) bool {
	for _, pl := range Plans {
		if pl.Models[id] {
			return true
		}
	}
	return false
}

// AllowedModels returns the unlocked model ids for a plan (unordered).
func AllowedModels(plan string) []string {
	p := Plans[normPlan(plan)]
	out := make([]string, 0, len(p.Models))
	for id := range p.Models {
		out = append(out, id)
	}
	return out
}

// CreditsFor / PriceFor expose the plan numbers.
func CreditsFor(plan string) int { return Plans[normPlan(plan)].Credits }
func PriceFor(plan string) int   { return Plans[normPlan(plan)].Price }
