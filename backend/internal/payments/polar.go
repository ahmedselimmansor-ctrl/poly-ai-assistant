package payments

// Polar (polar.sh) integration — Merchant of Record.
//
// Flow:
//  1. Server creates a checkout session: POST {base}/v1/checkouts/ with the
//     plan's Polar product id + metadata{user_id, plan_id} → returns a hosted
//     checkout {id, url}.
//  2. Frontend REDIRECTS the browser to that url; the customer pays on Polar's
//     hosted checkout (no client-side SDK or overlay needed).
//  3. Polar fires webhooks → /api/payments/polar/webhook, verified via the
//     Standard Webhooks signature (webhook-id / webhook-timestamp /
//     webhook-signature headers). `order.paid` upgrades the user;
//     `subscription.revoked` / refunds downgrade them. The checkout metadata
//     propagates onto the resulting order + subscription, so the webhook can
//     attribute the payment to the user without matching the checkout id.
//
// Money flow (configured in the Polar dashboard, not in code):
//
//	Customer → pays on Polar → Polar collects payment AND handles tax (MoR)
//	→ Polar pays out via Stripe Connect Express to the connected account
//	(Egypt is a supported payout country). No payout API in this flow.
//
// Docs: https://polar.sh/docs ; webhook scheme: https://www.standardwebhooks.com/

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"
)

type Polar struct {
	accessToken   string            // organization access token (Bearer) — secret
	webhookSecret string            // Standard Webhooks signing secret (whsec_…)
	env           string            // "sandbox" | "production"
	base          string            // API base URL
	successURL    string            // where Polar redirects the browser after a paid checkout
	products      map[string]string // plan_id → Polar product id (uuid)
	http          *http.Client
}

// productEnvByPlan maps each plan id to the env var that holds its Polar
// product id (created once in the Polar dashboard, one product per tier).
//
// NOTE: POLAR_PRODUCT_PRO_MONTHLY's actual value is set via Helm/env at deploy
// time, NOT in this file, and must be the SAME Polar product UUID that used to
// be POLAR_PRODUCT_GO_MONTHLY — the underlying Polar product was only relabeled
// "Poly AI Assistant Pro" in the dashboard, it wasn't recreated. That secret-value
// change is out of scope here; it's handled separately by the deploying
// engineer.
var productEnvByPlan = map[string]string{
	"pro_monthly": "POLAR_PRODUCT_PRO_MONTHLY",
	"max_monthly": "POLAR_PRODUCT_MAX_MONTHLY",
}

func NewPolar() *Polar {
	env := os.Getenv("POLAR_ENV")
	if env == "" {
		env = "sandbox"
	}
	base := "https://api.polar.sh"
	if env == "sandbox" {
		base = "https://sandbox-api.polar.sh"
	}
	products := map[string]string{}
	for planID, envKey := range productEnvByPlan {
		if v := os.Getenv(envKey); v != "" {
			products[planID] = v
		}
	}
	// success_url: Polar substitutes the literal {CHECKOUT_ID} token. Default to
	// the billing return page on our own origin (PUBLIC_BASE_URL is the canonical
	// app origin); POLAR_SUCCESS_URL can override it explicitly.
	success := ""
	if pub := os.Getenv("PUBLIC_BASE_URL"); pub != "" {
		success = strings.TrimRight(pub, "/") + "/billing/return?checkout_id={CHECKOUT_ID}"
	}
	if v := os.Getenv("POLAR_SUCCESS_URL"); v != "" {
		success = v
	}
	return &Polar{
		accessToken:   os.Getenv("POLAR_ACCESS_TOKEN"),
		webhookSecret: os.Getenv("POLAR_WEBHOOK_SECRET"),
		env:           env,
		base:          base,
		successURL:    success,
		products:      products,
		http:          &http.Client{Timeout: 30 * time.Second},
	}
}

// Configured reports whether enough is set to run a real checkout: the
// organization access token (to create checkouts) and at least one plan product.
func (p *Polar) Configured() bool {
	return p.accessToken != "" && len(p.products) > 0
}

type PolarCheckout struct {
	URL         string `json:"url"`         // hosted checkout URL — the frontend redirects here
	ID          string `json:"id"`          // checkout session id
	Environment string `json:"environment"` // "sandbox" | "production"
}

// Checkout creates a Polar checkout session for the plan and returns the hosted
// URL the frontend redirects to. user_id + plan_id are stamped into metadata so
// the order/subscription webhook can attribute the payment.
func (p *Polar) Checkout(ctx context.Context, userID, planID string) (*PolarCheckout, error) {
	if !p.Configured() {
		return nil, errors.New("polar not configured")
	}
	productID, ok := p.products[planID]
	if !ok {
		return nil, errors.New("no product configured for plan")
	}
	if _, ok := GetPlan(planID); !ok {
		return nil, errors.New("unknown plan")
	}
	payload := map[string]any{
		"products": []string{productID},
		"metadata": map[string]string{"user_id": userID, "plan_id": planID},
	}
	if p.successURL != "" {
		payload["success_url"] = p.successURL
	}
	body, _ := json.Marshal(payload)
	req, err := http.NewRequestWithContext(ctx, "POST", p.base+"/v1/checkouts/", bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+p.accessToken)
	req.Header.Set("content-type", "application/json")
	res, err := p.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	if res.StatusCode >= 400 {
		return nil, fmt.Errorf("polar create checkout: %s: %s", res.Status, string(raw))
	}
	var out struct {
		ID  string `json:"id"`
		URL string `json:"url"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, err
	}
	if out.URL == "" || out.ID == "" {
		return nil, errors.New("polar: empty checkout url/id")
	}
	return &PolarCheckout{URL: out.URL, ID: out.ID, Environment: p.env}, nil
}

// VerifyWebhook validates a Polar webhook using the Standard Webhooks scheme
// (https://www.standardwebhooks.com/). Polar sends three headers:
//
//	webhook-id:        the message id
//	webhook-timestamp: unix seconds
//	webhook-signature: space-separated "v1,<base64sig>" entries
//
// The signed content is "<id>.<timestamp>.<rawBody>", HMAC-SHA256 keyed by the
// secret, base64-encoded. The secret is the "whsec_<base64>" value from the
// Polar dashboard; the part after the prefix is base64-decoded to the raw key
// (falling back to the raw secret bytes if it isn't base64).
func (p *Polar) VerifyWebhook(id, ts, sigHeader string, body []byte) bool {
	if p.webhookSecret == "" || id == "" || ts == "" || sigHeader == "" {
		return false
	}
	// Freshness: a real Polar timestamp is numeric unix-seconds; a parse failure
	// is a malformed/forged header. Reject anything outside a 5-minute window so a
	// captured event can't be replayed indefinitely.
	tsInt, err := strconv.ParseInt(strings.TrimSpace(ts), 10, 64)
	if err != nil {
		return false
	}
	if delta := time.Now().Unix() - tsInt; delta > 300 || delta < -300 {
		return false
	}
	// Derive the HMAC key. Standard Webhooks secrets are "whsec_<base64>"; strip
	// the prefix and base64-decode to the raw key bytes. Polar emits an UNPADDED
	// base64 secret (e.g. 43 chars → 32 bytes), which Go's StdEncoding rejects for
	// missing padding — so try padded StdEncoding first, then RawStdEncoding for
	// the unpadded case, and only then fall back to the literal secret bytes. This
	// MUST match how Polar derives the key or every real webhook fails to verify
	// (a padded-only decode silently falls back to the wrong key and 401s them).
	secret := strings.TrimPrefix(p.webhookSecret, "whsec_")
	key, derr := base64.StdEncoding.DecodeString(secret)
	if derr != nil {
		if k, e := base64.RawStdEncoding.DecodeString(secret); e == nil {
			key = k
		} else {
			key = []byte(p.webhookSecret)
		}
	}
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte(id))
	mac.Write([]byte("."))
	mac.Write([]byte(strings.TrimSpace(ts)))
	mac.Write([]byte("."))
	mac.Write(body)
	want := base64.StdEncoding.EncodeToString(mac.Sum(nil))
	// webhook-signature is a space-separated list of "v<ver>,<sig>". Accept if any
	// v1 entry matches in constant time.
	for _, part := range strings.Fields(sigHeader) {
		kv := strings.SplitN(part, ",", 2)
		if len(kv) != 2 || kv[0] != "v1" {
			continue
		}
		if hmac.Equal([]byte(kv[1]), []byte(want)) {
			return true
		}
	}
	return false
}
