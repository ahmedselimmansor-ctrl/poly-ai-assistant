package auth

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"time"

	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/audit"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/email"
	"github.com/go-chi/chi/v5"
)

// ResetHandler exposes the password-reset + email-verify HTTP routes.
// Kept separate from the main auth Handler so the dependency on the
// email package (which most auth callers don't need) stays optional —
// main.go decides whether to register these routes based on whether
// SMTP is configured. Console driver is acceptable in dev, so the
// routes register unconditionally and the messages just hit the log.
type ResetHandler struct {
	s     *Service
	email email.Sender
	audit *audit.Service
}

func NewResetHandler(s *Service, e email.Sender, a *audit.Service) *ResetHandler {
	return &ResetHandler{s: s, email: e, audit: a}
}

func (h *ResetHandler) Register(r chi.Router) {
	r.Post("/api/auth/forgot-password", h.forgot)
	r.Post("/api/auth/reset-password", h.reset)
	r.Post("/api/auth/resend-verify", h.resendVerify)
	r.Post("/api/auth/verify-email", h.verify)
}

type forgotReq struct {
	Email string `json:"email"`
}

func (h *ResetHandler) forgot(w http.ResponseWriter, r *http.Request) {
	var b forgotReq
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&b); err != nil {
		writeErr(w, 400, "invalid json")
		return
	}
	// Audit the request synchronously (constant work — safe to touch r here).
	if h.audit != nil {
		h.audit.Record(r.Context(), r, "", "", "auth.password.reset_request", map[string]any{"email": b.Email})
	}
	// Send asynchronously so the response time is CONSTANT whether or not the
	// address maps to an account — closing the timing oracle (status + body are
	// already identical; SendPasswordResetEmail is opaque and never errors on
	// "no such email", so an existing address used to take measurably longer).
	// Detached context + captured value: r must not be touched after return.
	addr := b.Email
	go func() {
		// Detached from chi's request goroutine, so middleware.Recoverer does not
		// cover it — an unrecovered panic in the SMTP dial / template render (on
		// this UNAUTHENTICATED path) would crash the whole process. Contain it.
		defer func() {
			if rec := recover(); rec != nil {
				log.Printf("auth: reset email panic: %v", rec)
			}
		}()
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		if err := h.s.SendPasswordResetEmail(ctx, h.email, addr); err != nil {
			log.Printf("auth: reset email send: %v", err) // e.g. SMTP outage
		}
	}()
	writeJSON(w, 200, map[string]bool{"ok": true})
}

type resetReq struct {
	Email       string `json:"email"`
	Token       string `json:"token"`
	NewPassword string `json:"newPassword"`
}

func (h *ResetHandler) reset(w http.ResponseWriter, r *http.Request) {
	var b resetReq
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&b); err != nil {
		writeErr(w, 400, "invalid json")
		return
	}
	err := h.s.CompletePasswordReset(r.Context(), b.Email, b.Token, b.NewPassword)
	if err != nil {
		// ErrWeakPassword is the one error we DO surface specifically
		// (otherwise the UI can't tell the user "use more characters"
		// vs "your link expired"). Everything else collapses to a
		// vague 400 so a token-fishing attacker can't distinguish
		// expired-but-real from never-existed.
		if errors.Is(err, ErrWeakPassword) {
			writeErr(w, 400, ErrWeakPassword.Error())
			return
		}
		if h.audit != nil {
			h.audit.Record(r.Context(), r, "", "", "auth.password.reset_complete.fail", map[string]any{"email": b.Email})
		}
		writeErr(w, 400, "invalid or expired reset token")
		return
	}
	if h.audit != nil {
		h.audit.Record(r.Context(), r, "", "", "auth.password.reset_complete", map[string]any{"email": b.Email})
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// resendVerify is authenticated — only the logged-in user can request a
// new link to their own email. Anonymous "resend to X" would let an
// attacker pummel the SMTP relay with bogus verifies aimed at any
// known address.
func (h *ResetHandler) resendVerify(w http.ResponseWriter, r *http.Request) {
	u, err := h.s.userFromRequest(r)
	if err != nil || u == nil {
		writeErr(w, 401, "not authenticated")
		return
	}
	if err := h.s.SendVerificationEmail(r.Context(), h.email, u.ID, u.Email); err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

type verifyReq struct {
	UserID string `json:"uid"`
	Token  string `json:"token"`
}

func (h *ResetHandler) verify(w http.ResponseWriter, r *http.Request) {
	var b verifyReq
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&b); err != nil {
		writeErr(w, 400, "invalid json")
		return
	}
	if err := h.s.CompleteEmailVerification(r.Context(), b.UserID, b.Token); err != nil {
		writeErr(w, 400, "invalid or expired verification token")
		return
	}
	if h.audit != nil {
		h.audit.Record(r.Context(), r, "", b.UserID, "auth.email.verify_complete", nil)
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}
