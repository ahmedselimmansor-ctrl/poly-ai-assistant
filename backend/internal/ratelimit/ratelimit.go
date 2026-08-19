// Package ratelimit — small in-process token bucket for per-IP rate
// limiting on hot endpoints. Designed for the auth + chat paths where:
//   - we want to throttle credential-stuffing on /login and /signup
//   - we want to cap chat-stream concurrency from a single client so
//     one runaway browser tab can't fan-out 1 000 SSE streams
//
// Why not Redis: this runs in-process so a network outage or Redis
// blip doesn't take auth offline. We trade off perfect accuracy across
// replicas for resilience — a determined attacker can still distribute
// across IPs / replicas, but credential stuffing from a single source
// stops dead at the bucket's refill rate.
package ratelimit

import (
	"hash/fnv"
	"net"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"
)

// numShards splits the keyspace across independent locked sub-buckets so
// concurrent requests on different keys rarely contend the same mutex, and the
// periodic sweep walks only ~1/numShards of the entries while holding a lock.
// Power of two so the hash can mask instead of mod. Per-shard limiting math is
// identical to a single map — a key always lands in the same shard, so its
// token-bucket state is consistent across requests.
const numShards = 32

// shard is one independently-locked slice of the keyspace.
type shard struct {
	mu        sync.Mutex
	state     map[string]*entry
	lastSweep time.Time
}

// Bucket is a sharded token bucket keyed by an identifier (usually IP).
// Capacity = max burst, refillPer = how often one token is added back.
type Bucket struct {
	capacity   int
	refillPer  time.Duration
	shards     [numShards]shard
	maxEntries int // per-shard cap on tracked keys
}

type entry struct {
	tokens   int
	lastFill time.Time
}

// New constructs a bucket. capacity is the max burst (tokens spent
// before throttling); refillPer is how often a single token regenerates.
// E.g. New(10, time.Minute) → 10-request burst, +1 token / minute, so
// sustained max 60 req/h.
func New(capacity int, refillPer time.Duration) *Bucket {
	if capacity < 1 {
		capacity = 1
	}
	if refillPer < time.Millisecond {
		refillPer = time.Second
	}
	// maxEntries: total tracked-key ceiling stays ~100_000 (the original
	// single-map cap), now spread evenly across shards.
	b := &Bucket{
		capacity:   capacity,
		refillPer:  refillPer,
		maxEntries: 100_000 / numShards,
	}
	now := time.Now()
	for i := range b.shards {
		b.shards[i].state = make(map[string]*entry)
		b.shards[i].lastSweep = now
	}
	return b
}

// shardFor selects a key's shard via FNV-1a so the keyspace spreads evenly and
// a given key always maps to the same shard (stable bucket state per key).
func (b *Bucket) shardFor(key string) *shard {
	h := fnv.New32a()
	_, _ = h.Write([]byte(key))
	return &b.shards[h.Sum32()&(numShards-1)]
}

// Allow returns true if the key has at least one token left (and
// consumes one). Returns false if the bucket is empty.
func (b *Bucket) Allow(key string) bool {
	now := time.Now()
	s := b.shardFor(key)
	s.mu.Lock()
	defer s.mu.Unlock()

	// Time-gated idle sweep: prevents unbounded memory growth from the long
	// tail of single-request IPs. Only drop entries that have FULLY refilled
	// (idle ≥ capacity×refillPer); evicting a partially-refilled bucket would
	// let a throttled key re-mint a full bucket early. This runs on a timer
	// (not on every over-cap request) so the hot path stays O(1) amortised.
	if now.Sub(s.lastSweep) > 10*b.refillPer {
		cutoff := now.Add(-time.Duration(b.capacity) * b.refillPer)
		for k, e := range s.state {
			if e.lastFill.Before(cutoff) {
				delete(s.state, k)
			}
		}
		s.lastSweep = now
	}

	// Hard cap: under a sustained flood of DISTINCT keys every entry is fresh,
	// so the idle sweep above reclaims nothing and the map would grow without
	// bound (memory exhaustion) while an over-cap `len > maxEntries` test would
	// re-run a full O(n) scan on EVERY request (lock/CPU DoS). When the shard is
	// genuinely over its ceiling, evict the oldest-lastFill buckets (approximate
	// LRU) down to a low-water mark below the cap. Evicting to 3/4 leaves
	// headroom so this O(n) pass fires at most once per ~maxEntries/4 insertions
	// — amortised O(1) per request. Dropping a live bucket only means the
	// flooding key gets a fresh bucket (fail-open), an acceptable trade for a
	// bounded map.
	if len(s.state) > b.maxEntries {
		evictOldest(s, b.maxEntries*3/4)
	}

	e, ok := s.state[key]
	if !ok {
		// First sighting: full bucket, consume one and persist.
		s.state[key] = &entry{tokens: b.capacity - 1, lastFill: now}
		return true
	}
	// Refill based on elapsed time.
	elapsed := now.Sub(e.lastFill)
	add := int(elapsed / b.refillPer)
	if add > 0 {
		e.tokens += add
		if e.tokens > b.capacity {
			e.tokens = b.capacity
		}
		e.lastFill = e.lastFill.Add(time.Duration(add) * b.refillPer)
	}
	if e.tokens <= 0 {
		return false
	}
	e.tokens--
	return true
}

// evictOldest removes the oldest-lastFill entries from a shard until its size
// is at or below target. The caller MUST hold s.mu. This is the hard bound that
// keeps the map finite even under a flood of distinct, freshly-active keys that
// the idle sweep can never reclaim.
func evictOldest(s *shard, target int) {
	if target < 0 {
		target = 0
	}
	excess := len(s.state) - target
	if excess <= 0 {
		return
	}
	type kt struct {
		key      string
		lastFill time.Time
	}
	all := make([]kt, 0, len(s.state))
	for k, e := range s.state {
		all = append(all, kt{k, e.lastFill})
	}
	sort.Slice(all, func(i, j int) bool { return all[i].lastFill.Before(all[j].lastFill) })
	for i := 0; i < excess && i < len(all); i++ {
		delete(s.state, all[i].key)
	}
}

// Middleware wraps an HTTP handler, throttling per remote IP. Returns
// 429 when the bucket is empty. The Retry-After header points at the
// next refill so well-behaved clients can back off.
func (b *Bucket) Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		key := clientIP(r)
		if !b.Allow(key) {
			w.Header().Set("Retry-After", retryAfter(b.refillPer))
			http.Error(w, "rate limit exceeded — try again shortly", http.StatusTooManyRequests)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// KeyedMiddleware is like Middleware but lets the caller choose the bucket
// key per request instead of always keying on IP. This exists for the
// authenticated, legitimately-bursty generation endpoints (e.g. media
// generation, which fans a single request out into up to maxBatch image
// generation calls): keying on the auth user id rather than the egress IP
// means (a) one user's metered batch gets its own budget instead of being
// throttled mid-batch, and (b) distinct users behind one corporate-NAT IP
// don't share a bucket.
//
// keyFn MUST return a stable, non-empty, trust-worthy key for authenticated
// requests — derive it from the authenticated identity in the request context
// (set by the auth middleware), never from a client-supplied header. If keyFn
// returns "" (e.g. the request somehow reached here unauthenticated) we fall
// back to the IP key so the endpoint is never left completely ungoverned.
//
// This package stays decoupled from the auth package on purpose (cf. the
// clientIP duplication in internal/audit): the caller supplies the extractor.
func (b *Bucket) KeyedMiddleware(keyFn func(*http.Request) string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			key := keyFn(r)
			if key == "" {
				key = clientIP(r)
			}
			if !b.Allow(key) {
				w.Header().Set("Retry-After", retryAfter(b.refillPer))
				http.Error(w, "rate limit exceeded — try again shortly", http.StatusTooManyRequests)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

func retryAfter(d time.Duration) string {
	s := int(d.Seconds())
	if s < 1 {
		s = 1
	}
	return itoa(s)
}

// itoa avoids dragging strconv in just for one int-to-string call.
func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	var buf [20]byte
	i := len(buf)
	for n > 0 {
		i--
		buf[i] = byte('0' + n%10)
		n /= 10
	}
	return string(buf[i:])
}

// clientIP resolves the caller's real IP. In production EVERY request reaches
// the backend through the Next.js proxy, which is the trust boundary: it strips
// any client-supplied X-Forwarded-For / X-Real-IP / X-Client-IP and sets a
// single X-Client-IP derived from the GCP load balancer's verified value
// (see apps/web/app/api/backend/[...path]/route.ts). So we trust X-Client-IP
// first.
//
// We deliberately do NOT read X-Forwarded-For here. Its leftmost element is
// attacker-controllable on any direct-to-backend path; trusting it previously
// (a) let an attacker mint a fresh rate-limit bucket per request by rotating
// the header, defeating brute-force/spray limits, and (b) let them forge audit
// source IPs. Worse, because the proxy actually STRIPS XFF, the old code fell
// through to RemoteAddr — the single frontend-pod IP — collapsing every
// per-IP limiter (auth, MFA, chat, upload, tools) into ONE global bucket.
func clientIP(r *http.Request) string {
	if ip := strings.TrimSpace(r.Header.Get("X-Client-IP")); ip != "" {
		return ip
	}
	// net.SplitHostPort correctly strips the port AND the brackets from an
	// IPv6 RemoteAddr ("[::1]:54321" → "::1"); the old LastIndexByte(':') split
	// inside the IPv6 literal and returned a bracketed/truncated address, so
	// every IPv6 client shared one mangled bucket.
	if host, _, err := net.SplitHostPort(r.RemoteAddr); err == nil {
		return host
	}
	return r.RemoteAddr
}
