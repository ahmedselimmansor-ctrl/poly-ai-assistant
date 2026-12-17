package payments

import "sort"

// Plans is the canonical price list. Amounts are in MINOR units (cents) for
// display; the actual charge is driven by the matching Polar product id
// (POLAR_PRODUCT_* env vars, see polar.go).
type Plan struct {
	ID            string
	Name          string
	DescriptionEN string
	DescriptionAR string
	// FeaturesEN / FeaturesAR are the canonical per-tier checklist copy. The
	// backend is the single owner of the model-name strings so the web billing
	// page and the marketing pricing card can't drift apart (they previously
	// named the same models three different ways). Both web surfaces reuse the
	// exact strings defined here.
	FeaturesEN []string
	FeaturesAR []string
	EGP        int64  // EGP in piasters
	USD        int64  // USD in cents
	Interval   string // "month" | "year" | "one_time"
}

// Two monthly tiers: Pro $20, Max $167.
//
// This collapses the previous four-tier lineup (Go $20, Plus $40, Pro $70, Max
// $100). Pro here is the OLD "go_monthly" tier renamed in place: the underlying
// Polar product was relabeled "Poly AI Assistant Pro" directly in the Polar dashboard
// (same product id/UUID), so only the plan-id key and display name changed —
// price and model set are untouched. Plus and the old $70 Pro tiers had zero
// active subscribers and were deleted outright; their models (image generation,
// Claude Sonnet) folded into Max, which is why Max's price jumped from $100 to
// $167. EGP amounts are the USD figure at ~50 EGP/$.
var Plans = map[string]Plan{
	"pro_monthly": {
		ID:   "pro_monthly",
		Name: "Pro",
		// This copy is the /billing card, and it must name only models proModels
		// actually unlocks (billing/plans.go). It previously advertised DeepSeek
		// V4 Pro & Flash and GLM 5.2, all three retired from every tier, while
		// omitting GPT 5.6 Luna, which moved down INTO Pro. A card that sells a
		// model the plan does not grant is the worst kind of stale copy.
		DescriptionEN: "Core text models: Gemini Pro 3.1, GPT 5.6 Luna, Grok 4.5, Qwen 3.8 Max and Qwen 3.7 Plus",
		DescriptionAR: "نماذج النصوص الأساسية: Gemini Pro 3.1 و GPT 5.6 Luna و Grok 4.5 و Qwen 3.8 Max و Qwen 3.7 Plus",
		FeaturesEN:    []string{"1,000 monthly credits", "Gemini Pro 3.1, GPT 5.6 Luna & Grok 4.5", "Qwen 3.8 Max & Qwen 3.7 Plus", "Image input on every model except Grok"},
		FeaturesAR:    []string{"1,000 رصيد شهريًا", "Gemini Pro 3.1 و GPT 5.6 Luna و Grok 4.5", "Qwen 3.8 Max و Qwen 3.7 Plus", "إدخال الصور في كل النماذج عدا Grok"},
		EGP:           100000, // 1000 EGP (unchanged from the old go_monthly — same price, $20)
		USD:           2000,   // $20
		Interval:      "month",
	},
	"max_monthly": {
		ID:            "max_monthly",
		Name:          "Max",
		DescriptionEN: "Every model we offer, including Claude Opus 5 & Sonnet 5",
		DescriptionAR: "كل النماذج التي نقدّمها، بما فيها Claude Opus 5 و Sonnet 5",
		// Luna dropped from the GPT line: it moved into Pro, and this list sits
		// under "Everything in Pro", so naming it here sold a Pro model as a Max
		// upgrade. Same reason Grok 4.5 is not listed here.
		FeaturesEN: []string{"8,350 monthly credits", "Everything in Pro", "Claude Opus 5 & Sonnet 5", "GPT 5.6 Sol & Terra", "Every text & image model"},
		FeaturesAR: []string{"8,350 رصيد شهريًا", "كل مزايا Pro", "Claude Opus 5 و Sonnet 5", "GPT 5.6 Sol و Terra", "كل نماذج النصوص والصور"},
		EGP:        835000, // 8350 EGP (was 500000/$100; now $167 at the same ~50 EGP/$ rate)
		USD:        16700,  // $167
		Interval:   "month",
	},
}

func GetPlan(id string) (Plan, bool) {
	p, ok := Plans[id]
	return p, ok
}

// ListPlans returns the plans in ascending price order (Pro, Max) so the
// billing page renders them low→high. Ranging the map directly gave a
// non-deterministic order.
func ListPlans() []Plan {
	out := make([]Plan, 0, len(Plans))
	for _, p := range Plans {
		out = append(out, p)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].USD < out[j].USD })
	return out
}
