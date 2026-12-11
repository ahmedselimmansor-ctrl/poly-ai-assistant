package artifacts

import (
	"net/http"
	"net/http/httptest"
	"sort"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"

	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/auth"
	"github.com/ahmedselimmansor-ctrl/ai-workspace-all-in-one/backend/internal/db"
)

// The whole point of these tests is the one thing `go build` cannot check: that
// GET /api/artifacts/shared/{shareID} is served WITHOUT a session while every
// sibling route demands one. Getting that backwards either breaks public
// sharing or leaks private artifacts, and both compile identically.
//
// No database is needed. auth.Required rejects an anonymous request (no cookie,
// no bearer token) before it ever touches the pool, so a 401 is reachable with a
// nil pool; a request that gets PAST auth reaches a handler that dereferences
// the nil pool and panics, which middleware.Recoverer turns into a 500. So:
//
//	401 => the route is behind auth.   500 => the route is public.
//
// That asymmetry is what makes the assertions below meaningful.
func testRouter() *chi.Mux {
	r := chi.NewRouter()
	r.Use(quietRecover) // chi's Recoverer would dump the (expected) stack to stderr
	// db.DB with a nil Pool: non-nil so Register's guard passes, unusable so any
	// handler that actually runs announces itself with a panic.
	New(&db.DB{}, auth.New(nil)).Register(r, nil)
	return r
}

// quietRecover converts the expected nil-pool panic into a 500 without printing
// a stack, so a passing run stays readable.
func quietRecover(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if rec := recover(); rec != nil {
				w.WriteHeader(http.StatusInternalServerError)
			}
		}()
		next.ServeHTTP(w, r)
	})
}

const sampleUUID = "11111111-2222-3333-4444-555555555555"

func status(t *testing.T, r http.Handler, method, path string) int {
	t.Helper()
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(method, path, strings.NewReader(`{}`)))
	return rec.Code
}

func TestPublicSharedRouteBypassesAuth(t *testing.T) {
	r := testRouter()
	// Anonymous. Must NOT be 401 — this is the capability URL.
	if got := status(t, r, "GET", "/api/artifacts/shared/"+sampleUUID); got == http.StatusUnauthorized {
		t.Fatalf("public shared GET is behind auth (401) — public sharing is broken")
	} else if got != http.StatusInternalServerError {
		// 500 == reached the handler and hit the nil pool, i.e. genuinely public.
		t.Fatalf("public shared GET: expected to reach the handler (500 w/ nil pool), got %d", got)
	}
	// A malformed shareID must 404 at the regexp guard, never reach the ::uuid cast.
	if got := status(t, r, "GET", "/api/artifacts/shared/not-a-uuid"); got != http.StatusNotFound {
		t.Fatalf("malformed shareID: want 404, got %d", got)
	}
}

func TestEveryOtherRouteRequiresAuth(t *testing.T) {
	r := testRouter()
	cases := []struct{ method, path string }{
		{"GET", "/api/artifacts"},
		{"POST", "/api/artifacts"},
		{"GET", "/api/artifacts/" + sampleUUID},
		{"PATCH", "/api/artifacts/" + sampleUUID},
		{"DELETE", "/api/artifacts/" + sampleUUID},
		{"GET", "/api/artifacts/" + sampleUUID + "/versions/2"},
		{"POST", "/api/artifacts/" + sampleUUID + "/versions"},
		{"POST", "/api/artifacts/" + sampleUUID + "/share"},
		{"DELETE", "/api/artifacts/" + sampleUUID + "/share"},
	}
	for _, c := range cases {
		if got := status(t, r, c.method, c.path); got != http.StatusUnauthorized {
			t.Errorf("%s %s: want 401 for an anonymous caller, got %d", c.method, c.path, got)
		}
	}
}

// TestSharedRouteWinsOverIDParam pins chi's precedence explicitly. "shared" is a
// static segment and "{id}" is a param at the same trie position; chi prefers
// static. If that ever changed, /api/artifacts/shared/... would fall into the
// authenticated GET /api/artifacts/{id} and 401 instead of serving publicly —
// which the assertion above would catch, but this names the reason.
func TestSharedRouteWinsOverIDParam(t *testing.T) {
	r := testRouter()
	var routes []string
	err := chi.Walk(r, func(method, route string, _ http.Handler, _ ...func(http.Handler) http.Handler) error {
		routes = append(routes, method+" "+route)
		return nil
	})
	if err != nil {
		t.Fatalf("walk: %v", err)
	}
	sort.Strings(routes)
	want := []string{
		"DELETE /api/artifacts/{id}",
		"DELETE /api/artifacts/{id}/share",
		"GET /api/artifacts",
		"GET /api/artifacts/shared/{shareID}",
		"GET /api/artifacts/{id}",
		"GET /api/artifacts/{id}/versions/{n}",
		"PATCH /api/artifacts/{id}",
		"POST /api/artifacts",
		"POST /api/artifacts/{id}/share",
		"POST /api/artifacts/{id}/versions",
	}
	if strings.Join(routes, "\n") != strings.Join(want, "\n") {
		t.Fatalf("route table drifted from the contract:\ngot:\n%s\nwant:\n%s",
			strings.Join(routes, "\n"), strings.Join(want, "\n"))
	}
}

// Input guards are pure functions — cheap to pin, and each one exists because
// the alternative is an opaque 500 from Postgres.
func TestCleanCodeGuards(t *testing.T) {
	if _, err := cleanCode("   "); err == nil {
		t.Error("blank code should be rejected")
	}
	if _, err := cleanCode(strings.Repeat("a", maxCodeBytes+1)); err == nil {
		t.Error("oversize code should be rejected")
	}
	if got := httpStatusFromErr(func() error {
		_, err := cleanCode(strings.Repeat("a", maxCodeBytes+1))
		return err
	}()); got != http.StatusBadRequest {
		t.Errorf("oversize code: want 400, got %d", got)
	}
	// NUL bytes are stripped, not rejected: Postgres TEXT cannot store them.
	got, err := cleanCode("ok\x00fine")
	if err != nil || strings.ContainsRune(got, 0) {
		t.Errorf("NUL should be stripped, got %q err %v", got, err)
	}
	// Exactly at the cap is allowed.
	if _, err := cleanCode(strings.Repeat("a", maxCodeBytes)); err != nil {
		t.Errorf("code at the cap should be accepted: %v", err)
	}
}

func TestClampRunesIsRuneSafe(t *testing.T) {
	// Byte-slicing this would produce invalid UTF-8 and a Postgres write error.
	in := strings.Repeat("ن", 10)
	if got := clampRunes(in, 4); len([]rune(got)) != 4 || !utf8Valid(got) {
		t.Errorf("clampRunes: want 4 valid runes, got %q", got)
	}
}

func utf8Valid(s string) bool { return strings.ToValidUTF8(s, "�") == s }

func TestOptionalUUIDRejectsGarbage(t *testing.T) {
	if _, err := optionalUUID(nil); err != nil {
		t.Errorf("nil chatId is valid: %v", err)
	}
	blank := "  "
	if v, err := optionalUUID(&blank); err != nil || v != nil {
		t.Errorf("blank chatId should mean NULL, got %v %v", v, err)
	}
	bad := "'; DROP TABLE artifacts; --"
	if _, err := optionalUUID(&bad); err == nil {
		t.Error("non-uuid chatId should be rejected before the ::uuid cast")
	}
}
