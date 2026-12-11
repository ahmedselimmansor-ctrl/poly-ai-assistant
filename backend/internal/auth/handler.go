package auth

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/audit"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/email"
	"github.com/go-chi/chi/v5"
)

type Handler struct {
	s              *Service
	mfa            MFAGate        // optional; nil when MFA isn't configured
	audit          *audit.Service // optional; nil disables auth-event audit logging
	googleClientID string         // optional; empty hides "Sign in with Google" entirely
	email          email.Sender   // optional; nil skips the best-effort signup verification email

	// Per-account failed-MFA counter. In-process (a lockout that survives a
	// restart would need a DB column + migration, out of scope here); good
	// enough to blunt an online second-factor brute force on a single box.
	// Guarded by mfaFailMu; keyed by user ID, cleared on the next success.
	mfaFailMu sync.Mutex
	mfaFails  map[string]int
}

func NewHandler(s *Service) *Handler { return &Handler{s: s, mfaFails: map[string]int{}} }

// SetAudit plugs in the shared audit service so auth events (signup / login /
// failed login / logout / logout-all) leave an accountability trail. Best-
// effort by design: a nil service or a failed insert never blocks auth — the
// audit.Record helper is itself fire-and-forget. Safe to call once at startup
// before Register, mirroring SetMFAGate / SetGoogleClientID.
func (h *Handler) SetAudit(a *audit.Service) { h.audit = a }

// SetGoogleClientID plugs in the OAuth 2.0 Web Client ID that "Sign in with
// Google" tokens must be issued for (the JWT's "aud" claim). Safe to call
// once at startup before Register, mirroring SetMFAGate. Leaving it unset
// (GOOGLE_LOGIN_CLIENT_ID not configured) makes /api/auth/google/config
// report no client ID, so the frontend hides the button — and makes
// /api/auth/google itself 503 rather than silently accepting tokens with an
// empty expected audience.
func (h *Handler) SetGoogleClientID(id string) { h.googleClientID = strings.TrimSpace(id) }

// SetEmailSender plugs in the transactional email sender so signup can fire a
// best-effort address-verification link. Optional and nil-safe: when unset the
// signup path simply skips the send (the user can still trigger it later via
// /api/auth/resend-verify). Mirrors the other Set* startup hooks.
func (h *Handler) SetEmailSender(e email.Sender) { h.email = e }

// maxMFAFails is the per-account failed-second-factor budget before /login
// short-circuits with 429 instead of validating another code. The /login rate
// limiter is per-IP; this adds a per-ACCOUNT ceiling so a distributed spray of
// the 6-digit TOTP space against one victim is throttled too.
const maxMFAFails = 5

// mfaLocked reports whether the account has exhausted its failed-MFA budget.
func (h *Handler) mfaLocked(userID string) bool {
	h.mfaFailMu.Lock()
	defer h.mfaFailMu.Unlock()
	return h.mfaFails[userID] >= maxMFAFails
}

// recordMFAFail increments and returns the account's failed-MFA count.
func (h *Handler) recordMFAFail(userID string) int {
	h.mfaFailMu.Lock()
	defer h.mfaFailMu.Unlock()
	if h.mfaFails == nil {
		h.mfaFails = map[string]int{}
	}
	h.mfaFails[userID]++
	return h.mfaFails[userID]
}

// clearMFAFail resets the counter after a successful second factor.
func (h *Handler) clearMFAFail(userID string) {
	h.mfaFailMu.Lock()
	defer h.mfaFailMu.Unlock()
	delete(h.mfaFails, userID)
}

func (h *Handler) Register(r chi.Router) {
	h.RegisterWithLimiter(r, nil)
}

// RegisterWithLimiter mounts the auth routes. When limiter is non-nil
// it is wrapped around the credential-stuffing-prone endpoints
// (/signup, /login) only — /logout / /me / PATCH /me are session-
// cookie-bound and not a credential-stuffing target, so we leave them
// at the global default. Calling with limiter=nil is equivalent to
// Register(r) and is kept so tests stay short.
func (h *Handler) RegisterWithLimiter(r chi.Router, limiter func(http.Handler) http.Handler) {
	if limiter == nil {
		r.Post("/api/auth/signup", h.signup)
		r.Post("/api/auth/login", h.login)
		r.Post("/api/auth/google", h.googleLogin)
	} else {
		r.With(limiter).Post("/api/auth/signup", h.signup)
		r.With(limiter).Post("/api/auth/login", h.login)
		// Same credential-stuffing-adjacent bucket as signup/login — a
		// forged/replayed-token spray is the equivalent risk here.
		r.With(limiter).Post("/api/auth/google", h.googleLogin)
	}
	// Public, unauthenticated, no rate limit: just reports whether Google
	// sign-in is configured (and the client ID, which is not secret — it's
	// meant to be embedded in every page that renders the button).
	r.Get("/api/auth/google/config", h.googleConfig)
	r.Post("/api/auth/logout", h.logout)
	r.Post("/api/auth/logout-all", h.logoutAll)
	r.Get("/api/auth/me", h.me)
	// User-facing Settings page endpoints. PATCH is for the General tab
	// (preferred name, profession, instructions); /usage drives the Usage
	// tab. Both require a valid session — anonymous callers get 401.
	r.Patch("/api/auth/me", h.updateMe)
	r.Get("/api/auth/me/usage", h.usage)
}

type signupReq struct {
	Email       string `json:"email"`
	Password    string `json:"password"`
	DisplayName string `json:"displayName"`
}

func (h *Handler) signup(w http.ResponseWriter, r *http.Request) {
	// Cap request body so a 100 MB streaming "password" can't pin a
	// backend goroutine or overflow the bcrypt 72-byte ceiling check
	// with a deceptively-large payload.
	r.Body = http.MaxBytesReader(w, r.Body, 16<<10)
	var b signupReq
	if err := json.NewDecoder(r.Body).Decode(&b); err != nil {
		writeErr(w, 400, "invalid json")
		return
	}
	u, token, err := h.s.Signup(r.Context(), b.Email, b.Password, b.DisplayName)
	if err != nil {
		statusFor(err, w)
		return
	}
	SetCookie(w, r, token)
	// Best-effort audit of the successful signup. The new user is both
	// actor and target of their own account creation.
	if h.audit != nil {
		h.audit.Record(r.Context(), r, u.ID, u.ID, "auth.signup", nil)
	}
	// Best-effort address-verification email. Fired on a DETACHED context in
	// its own goroutine so a slow/unreachable SMTP relay never delays (or
	// fails) the signup response — the account is already created and usable;
	// the banner just nudges the user to confirm. Skipped when no sender is
	// wired (dev / SMTP-less deploys); recovered so an SMTP panic on this
	// path can't take down the process.
	if h.email != nil {
		go func(uid, mail string) {
			defer func() {
				if rec := recover(); rec != nil {
					log.Printf("auth: signup verify email panic: %v", rec)
				}
			}()
			ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
			defer cancel()
			if err := h.s.SendVerificationEmail(ctx, h.email, uid, mail); err != nil {
				log.Printf("auth: signup verify email send: %v", err)
			}
		}(u.ID, u.Email)
	}
	// Token deliberately omitted from the JSON body — the HttpOnly cookie
	// already carries the session, and echoing the raw token leaks into
	// HAR exports, server access logs, and any client-side error reporter
	// (Sentry, LogRocket, etc).
	writeJSON(w, 201, map[string]any{"user": u})
}

type loginReq struct {
	Email    string `json:"email"`
	Password string `json:"password"`
	// Optional second-factor code, supplied on the SECOND login POST
	// after the first one returned {mfaRequired: true}. Format is
	// either "######" (6-digit TOTP) or "XXXX-XXXX" (one of the
	// pre-generated backup codes).
	MFACode string `json:"mfaCode,omitempty"`
}

// MFAGate is the surface the handler needs from the mfa package — kept
// as an interface so the auth package doesn't import mfa (avoids a
// circular-import risk if mfa later wants to read auth.FromContext).
// Wired in main.go via SetMFAGate; when nil (e.g. MFA_ENCRYPTION_KEY
// not configured), login skips the second-factor check entirely.
type MFAGate interface {
	IsEnabled(ctx context.Context, userID string) (bool, error)
	Validate(ctx context.Context, userID, code string) error
}

// SetMFAGate plugs in the optional MFA layer. Safe to call once at
// startup before Register; subsequent logins read the field through
// the handler's mfa pointer.
func (h *Handler) SetMFAGate(g MFAGate) { h.mfa = g }

func (h *Handler) login(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 16<<10)
	var b loginReq
	if err := json.NewDecoder(r.Body).Decode(&b); err != nil {
		writeErr(w, 400, "invalid json")
		return
	}
	// Step 1: password check ONLY. No session yet — if MFA is enabled
	// we'd otherwise mint a session before the second factor and a
	// compromised password would be enough.
	u, err := h.s.CheckPassword(r.Context(), b.Email, b.Password)
	if err != nil {
		// Best-effort audit of the failed attempt. NULL-actor row storing
		// the submitted email as PII, mirroring the password-reset failure
		// path. Only records credential failures (wrong password / no such
		// account); transport-level 500s from statusFor aren't security
		// events worth an audit row.
		if h.audit != nil && (errors.Is(err, ErrInvalidCreds) || errors.Is(err, ErrUnauthorised)) {
			h.audit.Record(r.Context(), r, "", "", "auth.login.fail", map[string]any{"email": b.Email})
		}
		statusFor(err, w)
		return
	}
	// Step 2: MFA gate. If enabled and no code: respond 401 with
	// mfaRequired so the frontend can re-prompt. If enabled with a
	// code: validate; bad code is collapsed back to ErrInvalidCreds
	// so the response surface is identical to "wrong password" from
	// an attacker's view.
	if h.mfa != nil {
		enabled, err := h.mfa.IsEnabled(r.Context(), u.ID)
		if err != nil {
			writeErr(w, 500, err.Error())
			return
		}
		if enabled {
			// Per-account lockout: once the failed-code budget is spent,
			// stop validating and reject with 429 until a later success (or
			// a process restart) clears the counter. Audited so an operator
			// can see the account under attack.
			if h.mfaLocked(u.ID) {
				if h.audit != nil {
					h.audit.Record(r.Context(), r, u.ID, u.ID, "auth.mfa.fail", map[string]any{"reason": "locked"})
				}
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(http.StatusTooManyRequests)
				_ = json.NewEncoder(w).Encode(map[string]any{
					"mfaRequired": true,
					"error":       "too many incorrect codes, try again later",
				})
				return
			}
			if b.MFACode == "" {
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(http.StatusUnauthorized)
				_ = json.NewEncoder(w).Encode(map[string]any{"mfaRequired": true})
				return
			}
			if err := h.mfa.Validate(r.Context(), u.ID, b.MFACode); err != nil {
				// Count the miss against the per-account budget and audit it
				// (NULL details beyond the running count) so repeated failures
				// leave an accountability trail distinct from a wrong password.
				n := h.recordMFAFail(u.ID)
				if h.audit != nil {
					h.audit.Record(r.Context(), r, u.ID, u.ID, "auth.mfa.fail", map[string]any{"count": n})
				}
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(http.StatusUnauthorized)
				_ = json.NewEncoder(w).Encode(map[string]any{
					"mfaRequired": true,
					"error":       "invalid second-factor code",
				})
				return
			}
			// Cleared the second factor — reset the failed-MFA counter.
			h.clearMFAFail(u.ID)
		}
	}
	// Step 3: mint the session. Same session-rotation guarantee as
	// before — any prior cookie on the request is invalidated.
	var prior string
	if c, err := r.Cookie(CookieName); err == nil {
		prior = c.Value
	}
	token, err := h.s.MintSession(r.Context(), u.ID, prior, r.UserAgent(), r.RemoteAddr)
	if err != nil {
		statusFor(err, w)
		return
	}
	SetCookie(w, r, token)
	// Best-effort audit of the successful login (post-MFA when enabled).
	if h.audit != nil {
		h.audit.Record(r.Context(), r, u.ID, u.ID, "auth.login", nil)
	}
	// See signup() for why the token is omitted from the body.
	writeJSON(w, 200, map[string]any{"user": u})
}

// googleConfig reports whether "Sign in with Google" is configured and, if
// so, the Web Client ID every page needs to initialise the button. Not a
// secret — Client IDs are meant to be embedded in client-side code; only a
// Client SECRET would need to stay server-side, and this flow (ID-token
// verification, not an authorization-code exchange) never uses one.
func (h *Handler) googleConfig(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, 200, map[string]string{"clientId": h.googleClientID})
}

type googleLoginReq struct {
	IDToken string `json:"idToken"`
}

// googleLogin verifies a Google Identity Services credential (an ID token,
// NOT an authorization code — see google_verify.go) and logs the user in,
// creating an account on first sign-in. This is a normal same-origin POST
// from the login/signup page's own JS after Google's client-side consent
// flow completes — never a cross-site redirect landing — so the response's
// session cookie uses the exact same SetCookie() as password login, with no
// SameSite relaxation needed.
func (h *Handler) googleLogin(w http.ResponseWriter, r *http.Request) {
	if h.googleClientID == "" {
		writeErr(w, 503, "google sign-in is not configured")
		return
	}
	// ID tokens run a few KB (header + payload + RSA signature); 16 KiB is
	// generous headroom, matching the cap on the password login/signup body.
	r.Body = http.MaxBytesReader(w, r.Body, 16<<10)
	var b googleLoginReq
	if err := json.NewDecoder(r.Body).Decode(&b); err != nil || b.IDToken == "" {
		writeErr(w, 400, "invalid json")
		return
	}
	claims, err := verifyGoogleIDToken(b.IDToken, h.googleClientID)
	if err != nil {
		// Every verification failure (bad signature, wrong audience,
		// expired, unverified email, malformed token, …) collapses to one
		// client-facing message — the specific reason is server-log-only so
		// it can't be used to probe the verifier's internals.
		log.Printf("auth: google id token rejected: %v", err)
		writeErr(w, 401, "invalid google sign-in")
		return
	}
	// Rotate any session the request already carried, matching the password
	// login's session-fixation defence — without this the Google path minted
	// a fresh session but left a pre-existing cookie's session alive.
	var prior string
	if c, err := r.Cookie(CookieName); err == nil {
		prior = c.Value
	}
	u, token, err := h.s.LoginOrSignupWithGoogle(r.Context(), claims.Sub, claims.Email, claims.Name, prior, r.UserAgent(), r.RemoteAddr)
	if err != nil {
		statusFor(err, w)
		return
	}
	SetCookie(w, r, token)
	// See signup() for why the raw token is omitted from the body.
	writeJSON(w, 200, map[string]any{"user": u})
}

func (h *Handler) logout(w http.ResponseWriter, r *http.Request) {
	// Accept the session token from either the cookie or
	// Authorization: Bearer <token>. Without the bearer path, native
	// clients (mobile/desktop) that authenticate via header alone could
	// never invalidate their session server-side — a stolen token would
	// stay valid until expiry.
	// Resolve the acting user BEFORE the session is destroyed so the audit
	// row has a real actor id. Best-effort: an anonymous/expired caller
	// simply yields no actor and we skip the audit rather than fail logout.
	var actorID string
	if u, err := h.s.userFromRequest(r); err == nil && u != nil {
		actorID = u.ID
	}
	if c, err := r.Cookie(CookieName); err == nil && c.Value != "" {
		_ = h.s.Logout(r.Context(), c.Value)
	}
	if tok := bearerToken(r); tok != "" {
		_ = h.s.Logout(r.Context(), tok)
	}
	ClearCookie(w, r)
	if h.audit != nil && actorID != "" {
		h.audit.Record(r.Context(), r, actorID, actorID, "auth.logout", nil)
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// logoutAll revokes every session belonging to the authenticated user.
// Mounted as POST /api/auth/logout-all and surfaced as a "Sign out from
// all devices" affordance in Settings. Requires a valid session (so
// anonymous callers get 401 — without this gate, an attacker who
// learned a user_id could nuke their sessions remotely).
func (h *Handler) logoutAll(w http.ResponseWriter, r *http.Request) {
	u, err := h.s.userFromRequest(r)
	if err != nil || u == nil {
		writeErr(w, 401, "not authenticated")
		return
	}
	if err := h.s.LogoutAll(r.Context(), u.ID); err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	ClearCookie(w, r)
	// Best-effort audit of the "sign out from all devices" action.
	if h.audit != nil {
		h.audit.Record(r.Context(), r, u.ID, u.ID, "auth.logout_all", nil)
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func bearerToken(r *http.Request) string {
	h := r.Header.Get("Authorization")
	if !strings.HasPrefix(h, "Bearer ") {
		return ""
	}
	return strings.TrimSpace(strings.TrimPrefix(h, "Bearer "))
}

func (h *Handler) me(w http.ResponseWriter, r *http.Request) {
	u := FromContext(r.Context())
	if u == nil {
		// optional middleware didn't populate — try directly so /me works standalone
		var err error
		u, err = h.s.userFromRequest(r)
		if err != nil {
			writeErr(w, 401, "not authenticated")
			return
		}
	}
	writeJSON(w, 200, map[string]any{"user": u})
}

// updateMe lets a signed-in user edit their own profile fields. Mirrors the
// shape of the General Settings tab. We never let a user change their own
// plan / isAdmin / email here — those go through the admin path.
func (h *Handler) updateMe(w http.ResponseWriter, r *http.Request) {
	u := FromContext(r.Context())
	if u == nil {
		var err error
		u, err = h.s.userFromRequest(r)
		if err != nil {
			writeErr(w, 401, "not authenticated")
			return
		}
	}
	// 64 KiB covers a generous instructions field; round 5 also enforces
	// per-field caps inside UpdateProfile.
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	var b ProfilePatch
	if err := json.NewDecoder(r.Body).Decode(&b); err != nil {
		writeErr(w, 400, "invalid json")
		return
	}
	if err := h.s.UpdateProfile(r.Context(), u.ID, b); err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	refreshed, err := h.s.GetUser(r.Context(), u.ID)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, map[string]any{"user": refreshed})
}

// usage returns a simple per-model query count for the signed-in user.
// Grouped on chats.model so users can see how many conversations they've
// run against each backing model (Opus 4.7 / Sonnet 4.6 / etc.) over the
// chosen window. No token / dollar accounting today — we'd need provider
// usage hooks for that and the test cluster isn't enforcing limits yet.
func (h *Handler) usage(w http.ResponseWriter, r *http.Request) {
	u := FromContext(r.Context())
	if u == nil {
		var err error
		u, err = h.s.userFromRequest(r)
		if err != nil {
			writeErr(w, 401, "not authenticated")
			return
		}
	}
	rows, err := h.s.UsageByModel(r.Context(), u.ID)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, map[string]any{
		"plan":   u.Plan,
		"window": "30d",
		"items":  rows,
	})
}

func statusFor(err error, w http.ResponseWriter) {
	switch {
	case errors.Is(err, ErrAlreadyExists):
		// Return a generic invalid-creds error to prevent account
		// enumeration via the signup endpoint. The caller still gets a
		// 4xx so the UI can show "check your credentials"; an attacker
		// can't tell whether the email is registered or just bad input.
		// (See reset/forgot which uses the same opacity pattern.)
		writeErr(w, 400, "invalid signup request")
	case errors.Is(err, ErrInvalidCreds):
		writeErr(w, 401, err.Error())
	case errors.Is(err, ErrWeakPassword), errors.Is(err, ErrInvalidEmail):
		writeErr(w, 400, err.Error())
	case errors.Is(err, ErrUnauthorised), errors.Is(err, ErrSessionExpired):
		writeErr(w, 401, err.Error())
	default:
		// Don't leak err.Error() to the client — could expose pgx /
		// SQLSTATE / internal paths. Server-log full detail, return
		// opaque message.
		log.Printf("auth: 500 %v", err)
		writeErr(w, 500, "internal error")
	}
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("content-type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}
// writeErr serialises {"error": …}. 5xx codes get the full message
// logged server-side and an opaque "internal error" body returned so
// pgx/SMTP/file-path detail can't leak through. 4xx callers are
// trusted to use generic messages — handler.go already returns
// "invalid email or password" rather than the underlying mismatch.
func writeErr(w http.ResponseWriter, code int, msg string) {
	if code >= 500 {
		log.Printf("auth: %d %s", code, msg)
		writeJSON(w, code, map[string]string{"error": "internal error"})
		return
	}
	writeJSON(w, code, map[string]string{"error": msg})
}
