package payments

import (
	"encoding/json"
	"io"
	"log"
	"net/http"
	"strings"

	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/auth"
	"github.com/go-chi/chi/v5"
)

// Required is the subset of *auth.Service we depend on; declared as an
// interface so test handlers don't need a full Service.
type Required interface {
	Required(http.Handler) http.Handler
}

type Handler struct {
	po      *Polar
	store   *Store   // nil if DB not configured — webhooks still verify, just don't persist
	authSvc Required // nil → checkout endpoints stay anonymous
}

func NewHandler() *Handler {
	return &Handler{po: NewPolar()}
}

// WithStore wires DB-backed persistence into the handler.
func (h *Handler) WithStore(s *Store) *Handler {
	h.store = s
	return h
}

// WithAuth gates checkout behind a real user session. The webhook stays
// unauthenticated — it's verified by Polar's signature instead, because the
// upstream call comes from Polar's servers, not the user's browser.
func (h *Handler) WithAuth(a Required) *Handler {
	h.authSvc = a
	return h
}

func (h *Handler) Register(r chi.Router) {
	r.Get("/api/payments/plans", h.ListPlans)
	r.Get("/api/payments/providers", h.Providers)

	gated := func(p string, f http.HandlerFunc) {
		if h.authSvc != nil {
			r.With(h.authSvc.Required).Post(p, f)
		} else {
			r.Post(p, f)
		}
	}
	gated("/api/payments/polar/checkout", h.PolarCheckout)

	// Webhook is signature-verified, not session-verified.
	r.Post("/api/payments/polar/webhook", h.PolarWebhook)
}

// ─── Discovery ─────────────────────────────────────────────────────────────

func (h *Handler) ListPlans(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, 200, map[string]any{"plans": ListPlans()})
}

func (h *Handler) Providers(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, 200, map[string]any{
		"polar": h.po.Configured(),
	})
}

// isAllowedReturn checks that a return/success URL stays on our own origin so
// the checkout flow can't be turned into an open redirect. Empty publicBase
// means the env var isn't set — we treat every URL as disallowed to force the
// caller into the safe default branch.
func isAllowedReturn(raw, publicBase string) bool {
	if publicBase == "" || raw == "" {
		return false
	}
	// strings.HasPrefix is intentional: PUBLIC_BASE_URL is the app origin (no
	// trailing slash) and we require the URL to start with that origin + "/" so
	// "https://app.polyaiassistant.com.evil.com/x" can't match.
	return strings.HasPrefix(raw, publicBase+"/")
}

// ─── Polar ─────────────────────────────────────────────────────────────────

type polarReq struct {
	PlanID string `json:"plan_id"`
}

// PolarCheckout creates a Polar checkout session and returns the hosted URL the
// frontend redirects the browser to. No client token or client-side SDK is
// involved — Polar hosts the whole payment page.
func (h *Handler) PolarCheckout(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 16<<10)
	var b polarReq
	if err := json.NewDecoder(r.Body).Decode(&b); err != nil {
		http.Error(w, "invalid json", 400)
		return
	}
	uid := ""
	if u := auth.FromContext(r.Context()); u != nil {
		uid = u.ID
	}
	out, err := h.po.Checkout(r.Context(), uid, b.PlanID)
	if err != nil {
		// Don't echo upstream provider errors verbatim — Polar responses can
		// include internal ids. Log full text server-side; give the client a
		// generic message.
		log.Printf("payments: 502 upstream error: %v", err)
		writeJSON(w, 502, map[string]string{"error": "payment provider unavailable"})
		return
	}
	// No speculative "pending" ledger row is written here. The checkout id never
	// matches the order/subscription ids the webhooks carry, so a pending row
	// could never be reconciled — it would only ever be orphaned and would
	// double-count the purchase in revenue analytics. The single source of truth
	// for revenue is the paid row MarkPaid writes on order.paid.
	writeJSON(w, 200, out)
}

// PolarWebhook verifies a Polar webhook (Standard Webhooks signature) and maps
// the event to a plan change. Polar propagates the checkout metadata onto the
// order and subscription objects, so data.metadata carries user_id + plan_id.
func (h *Handler) PolarWebhook(w http.ResponseWriter, r *http.Request) {
	// Cap body so a malicious request can't OOM the process. Polar events are a
	// few KB; 1 MiB is generously above any real payload.
	body, _ := io.ReadAll(io.LimitReader(r.Body, 1<<20))
	if !h.po.VerifyWebhook(
		r.Header.Get("webhook-id"),
		r.Header.Get("webhook-timestamp"),
		r.Header.Get("webhook-signature"),
		body,
	) {
		http.Error(w, "bad signature", 401)
		return
	}
	var env struct {
		Type string `json:"type"`
		Data struct {
			ID       string `json:"id"`
			Amount   int64  `json:"amount"`   // order amount in minor units (from the verified payload)
			Currency string `json:"currency"` // ISO currency of the charge
			Metadata struct {
				UserID string `json:"user_id"`
				PlanID string `json:"plan_id"`
			} `json:"metadata"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &env); err != nil {
		// Malformed body is the caller's fault → 400 so Polar's retry loop doesn't
		// hammer a message we'd never accept.
		writeJSON(w, 400, map[string]string{"error": "bad webhook body"})
		return
	}
	// Persistence errors below return 500 ON PURPOSE: Polar retries a non-2xx
	// delivery (up to 10x, exponential backoff), whereas any 2xx is treated as
	// delivered and never retried. Swallowing a failed DB write behind a 200
	// would silently lose a paid upgrade with no recovery path. Every handler
	// below is idempotent, so a retried delivery can't double-apply.
	switch env.Type {
	case "order.paid":
		// The canonical money event — the initial payment AND every renewal.
		// This is the ONLY event that records revenue (a paid ledger row keyed on
		// the order id) and upgrades the user, so a single purchase can't be
		// double-counted. data.id here is the order id.
		if h.store != nil {
			if err := h.store.MarkPaid(r.Context(), "polar", env.Data.ID, env.Data.Metadata.UserID, env.Data.Metadata.PlanID, env.Data.Amount, env.Data.Currency); err != nil {
				log.Printf("payments: MarkPaid failed (order=%s): %v", env.Data.ID, err)
				writeJSON(w, 500, map[string]string{"error": "internal"})
				return
			}
		}
	case "subscription.active":
		// Subscription (re)activated — e.g. recovery from a past_due lapse.
		// Ensure the plan is granted, but DON'T record a ledger row (the money was
		// already recorded by the matching order.paid). subscription.created is
		// deliberately NOT handled: it can fire before the first payment clears
		// (status "incomplete"), which would grant paid access to an unpaid sub.
		if h.store != nil {
			if err := h.store.EnsurePlan(r.Context(), "polar", env.Data.ID, env.Data.Metadata.UserID, env.Data.Metadata.PlanID); err != nil {
				log.Printf("payments: EnsurePlan failed (user=%s): %v", env.Data.Metadata.UserID, err)
				writeJSON(w, 500, map[string]string{"error": "internal"})
				return
			}
		}
	case "subscription.revoked":
		// The ONLY access-removal trigger: fires when billing actually stops and
		// benefits are revoked (cancel-at-period-end reached, or dunning
		// exhausted). subscription.canceled is intentionally NOT handled — a
		// canceled Polar subscription keeps access until period end. Refunds are
		// handled below as ledger-only and never revoke access, because a partial
		// or single-order refund leaves an otherwise-active subscription intact.
		// Called unconditionally (even without user_id) so the terminal 'revoked'
		// tombstone keyed on the subscription id is always recorded — that
		// tombstone is what stops a later stale subscription.active from
		// re-granting the plan (see EnsurePlan). data.id is the subscription id.
		if h.store != nil {
			if err := h.store.SetPlanFree(r.Context(), "polar", env.Data.ID, env.Data.Metadata.UserID); err != nil {
				log.Printf("payments: SetPlanFree failed (sub=%s user=%s): %v", env.Data.ID, env.Data.Metadata.UserID, err)
				writeJSON(w, 500, map[string]string{"error": "internal"})
				return
			}
		}
	case "order.refunded":
		// Money reversed for one order → flag that ledger row refunded for
		// accounting. Deliberately does NOT downgrade the user (see above).
		// data.id is the order id, which matches the row MarkPaid wrote.
		if h.store != nil {
			if err := h.store.MarkRefunded(r.Context(), "polar", env.Data.ID); err != nil {
				log.Printf("payments: MarkRefunded failed (order=%s): %v", env.Data.ID, err)
				writeJSON(w, 500, map[string]string{"error": "internal"})
				return
			}
		}
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("content-type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}
