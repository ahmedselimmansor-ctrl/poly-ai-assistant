package auth

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/go-chi/chi/v5"
)

// There is no Postgres in CI, so these tests cover exactly the parts of the
// account-deletion path that are reachable without one: the route contract the
// Android client codes against, and the anonymous-caller rejection. The SQL in
// DeleteOwnAccount is NOT exercised here — it needs a real database (see the
// note in that function's doc comment).

// newTestAccountRouter mounts the handler the same way main.go does. The
// Service carries a nil *db.DB deliberately: every assertion below must be
// answered before any query is attempted, so a panic here would itself be the
// bug report.
func newTestAccountRouter() chi.Router {
	r := chi.NewRouter()
	NewAccountHandler(&Service{}, nil, nil).Register(r)
	return r
}

// The Android lane codes against DELETE /api/auth/account verbatim. If this
// ever fails, the app's "Delete account" button 404s and the Play submission
// is blocked again.
func TestAccountRoute_MethodAndPath(t *testing.T) {
	r := newTestAccountRouter()

	// Wrong verb on the right path must not reach the handler.
	for _, method := range []string{http.MethodGet, http.MethodPost, http.MethodPatch} {
		rec := httptest.NewRecorder()
		r.ServeHTTP(rec, httptest.NewRequest(method, "/api/auth/account", nil))
		if rec.Code != http.StatusMethodNotAllowed {
			t.Errorf("%s /api/auth/account = %d, want 405 (only DELETE is mounted)", method, rec.Code)
		}
	}

	// Right verb, right path: reaches the handler, which rejects the missing
	// session. 404 here would mean the route is not mounted at all.
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodDelete, "/api/auth/account", nil))
	if rec.Code == http.StatusNotFound {
		t.Fatal("DELETE /api/auth/account is not mounted")
	}
}

// Ownership comes from the session only. An anonymous caller must be turned
// away before any deletion is attempted — with a nil DB behind the Service,
// reaching a query at all would panic rather than return 401.
func TestDeleteAccount_AnonymousIsRejected(t *testing.T) {
	r := newTestAccountRouter()
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodDelete, "/api/auth/account", nil))
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("anonymous DELETE = %d, want 401", rec.Code)
	}
}

// A caller cannot name someone else's account: there is no id parameter in the
// route, and a body/query attempt must change nothing about the outcome — an
// anonymous request stays a 401 rather than becoming a deletion of the named
// user.
func TestDeleteAccount_IgnoresCallerSuppliedIdentity(t *testing.T) {
	r := newTestAccountRouter()

	// A query parameter naming a victim.
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodDelete,
		"/api/auth/account?id=00000000-0000-0000-0000-000000000001", nil))
	if rec.Code != http.StatusUnauthorized {
		t.Errorf("query-param id = %d, want 401 (the parameter must not be honoured)", rec.Code)
	}

	// A sub-path naming a victim is a different route entirely, and none is
	// mounted — so there is no per-id deletion surface to reach.
	rec = httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodDelete,
		"/api/auth/account/00000000-0000-0000-0000-000000000001", nil))
	if rec.Code != http.StatusNotFound {
		t.Errorf("DELETE /api/auth/account/{id} = %d, want 404 (no per-id route may exist)", rec.Code)
	}
}

// DeleteOwnAccount must refuse an empty user id outright rather than issuing a
// WHERE clause against the empty string.
func TestDeleteOwnAccount_EmptyUserID(t *testing.T) {
	s := &Service{}
	if err := s.DeleteOwnAccount(t.Context(), "", nil); err != ErrUnauthorised {
		t.Fatalf("DeleteOwnAccount(ctx, \"\") = %v, want ErrUnauthorised", err)
	}
}
