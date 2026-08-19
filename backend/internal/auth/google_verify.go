package auth

// Google ID token verification — stdlib only, no third-party JWT/OAuth
// library. "Sign in with Google" (Google Identity Services) hands the
// frontend a signed ID token (a JWT) after the user consents; the frontend
// POSTs it to us as a normal same-origin fetch (NOT a redirect — see the
// handler), and this file verifies it came from Google, wasn't tampered
// with, and was minted for THIS app before we trust any claim inside it.
//
// Verification, per Google's documented algorithm (the same steps
// google.golang.org/api/idtoken performs internally):
//  1. Split the JWT into header.payload.signature.
//  2. Decode the header; require alg="RS256" as an ASSERTION, never as an
//     instruction — we always verify with RSA-SHA256 regardless of what the
//     token claims, so a forged header can't downgrade us to no
//     verification at all ("alg: none") or a different algorithm.
//  3. Fetch Google's public signing keys (JWKS) and find the one matching
//     the header's "kid", reconstructing an *rsa.PublicKey from the JWK's
//     base64url-encoded modulus/exponent.
//  4. Verify the RS256 signature over "header.payload" with that key.
//  5. Decode the payload and validate iss / aud / exp before trusting any
//     claim (sub / email / email_verified / name).

import (
	"context"
	"crypto"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"strings"
	"sync"
	"time"
)

// googleCertsURL is Google's stable JWKS endpoint for ID-token signing keys
// (rotated by Google every few hours; we cache and refetch on a kid miss).
const googleCertsURL = "https://www.googleapis.com/oauth2/v3/certs"

// googleIDTokenClaims is the subset of a Google ID token's payload we need.
type googleIDTokenClaims struct {
	Iss   string `json:"iss"`
	Aud   string `json:"aud"`
	Sub   string `json:"sub"`
	Email string `json:"email"`
	// Google encodes this as a JSON bool in ID tokens (unlike some access-
	// token-adjacent endpoints that stringify it), but we accept either
	// shape defensively since we're parsing a value we don't control.
	EmailVerified boolOrString `json:"email_verified"`
	Name          string       `json:"name"`
	Exp           int64        `json:"exp"`
	Iat           int64        `json:"iat"`
}

// boolOrString unmarshals a JSON bool OR the strings "true"/"false" into a
// Go bool, since different Google token surfaces have used both shapes.
type boolOrString bool

func (b *boolOrString) UnmarshalJSON(data []byte) error {
	s := strings.Trim(string(data), `"`)
	*b = boolOrString(s == "true")
	return nil
}

var (
	errBadToken   = errors.New("malformed google id token")
	errBadSig     = errors.New("google id token signature invalid")
	errBadClaims  = errors.New("google id token claims invalid")
	errExpired    = errors.New("google id token expired")
	errUnknownKey = errors.New("google id token signed with an unrecognised key")
)

// jwk is one entry of Google's JWKS response (RSA keys only — Google has
// used RS256 for ID tokens since the feature launched; we don't handle EC
// keys since Google's certs endpoint has never served one for this flow).
type jwk struct {
	Kid string `json:"kid"`
	Kty string `json:"kty"`
	Alg string `json:"alg"`
	N   string `json:"n"`
	E   string `json:"e"`
}

type jwksCache struct {
	mu      sync.Mutex
	byKid   map[string]*rsa.PublicKey
	fetched time.Time
}

var googleJWKS = &jwksCache{}

// keys returns the current cached key set, refreshing it if it's stale or
// empty. force bypasses the freshness check for a single retry when a kid
// isn't found (Google rotates keys; a cached miss might just be stale).
func (c *jwksCache) keys(force bool) (map[string]*rsa.PublicKey, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if !force && c.byKid != nil && time.Since(c.fetched) < time.Hour {
		return c.byKid, nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, googleCertsURL, nil)
	if err != nil {
		return c.byKid, err
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		// Fetch failed — serve the stale cache if we have one rather than
		// hard-failing every login because of a transient network blip.
		if c.byKid != nil {
			return c.byKid, nil
		}
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		if c.byKid != nil {
			return c.byKid, nil
		}
		return nil, fmt.Errorf("google certs endpoint: status %d", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return nil, err
	}
	var parsed struct {
		Keys []jwk `json:"keys"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return nil, err
	}
	fresh := make(map[string]*rsa.PublicKey, len(parsed.Keys))
	for _, k := range parsed.Keys {
		if k.Kty != "RSA" || k.Kid == "" || k.N == "" || k.E == "" {
			continue
		}
		pub, err := rsaPublicKeyFromJWK(k.N, k.E)
		if err != nil {
			continue // skip a malformed entry rather than fail the whole set
		}
		fresh[k.Kid] = pub
	}
	if len(fresh) == 0 {
		if c.byKid != nil {
			return c.byKid, nil
		}
		return nil, errors.New("google certs endpoint returned no usable RSA keys")
	}
	c.byKid = fresh
	c.fetched = time.Now()
	return c.byKid, nil
}

func (c *jwksCache) find(kid string) (*rsa.PublicKey, error) {
	keys, err := c.keys(false)
	if err != nil {
		return nil, err
	}
	if k, ok := keys[kid]; ok {
		return k, nil
	}
	// Miss — Google may have rotated since our last fetch. Force one
	// refresh and try again before giving up.
	keys, err = c.keys(true)
	if err != nil {
		return nil, err
	}
	if k, ok := keys[kid]; ok {
		return k, nil
	}
	return nil, errUnknownKey
}

// rsaPublicKeyFromJWK reconstructs an RSA public key from a JWK's
// base64url-encoded (no padding) big-endian modulus (n) and exponent (e).
func rsaPublicKeyFromJWK(n, e string) (*rsa.PublicKey, error) {
	nb, err := base64.RawURLEncoding.DecodeString(n)
	if err != nil {
		return nil, err
	}
	eb, err := base64.RawURLEncoding.DecodeString(e)
	if err != nil {
		return nil, err
	}
	if len(nb) == 0 || len(eb) == 0 {
		return nil, errors.New("empty jwk modulus/exponent")
	}
	modulus := new(big.Int).SetBytes(nb)
	exponent := new(big.Int).SetBytes(eb)
	if !exponent.IsInt64() {
		return nil, errors.New("jwk exponent out of range")
	}
	return &rsa.PublicKey{N: modulus, E: int(exponent.Int64())}, nil
}

// verifyGoogleIDToken validates a Google ID token's signature and standard
// claims against the given audience (our OAuth client ID), and returns the
// verified claims. Never trusts sub/email/name until the signature AND
// iss/aud/exp have all checked out.
func verifyGoogleIDToken(idToken, audience string) (*googleIDTokenClaims, error) {
	if audience == "" {
		return nil, errors.New("google sign-in is not configured")
	}
	parts := strings.Split(idToken, ".")
	if len(parts) != 3 {
		return nil, errBadToken
	}
	headerRaw, payloadRaw, sigRaw := parts[0], parts[1], parts[2]

	headerJSON, err := base64.RawURLEncoding.DecodeString(headerRaw)
	if err != nil {
		return nil, errBadToken
	}
	var header struct {
		Alg string `json:"alg"`
		Kid string `json:"kid"`
	}
	if err := json.Unmarshal(headerJSON, &header); err != nil {
		return nil, errBadToken
	}
	// Hard requirement, not a dispatch key: we ALWAYS verify with RSA-SHA256
	// below regardless of this field. Rejecting anything else here just
	// stops us wasting a verification attempt on a token we know is wrong
	// (e.g. a symmetric-alg or "none" token can never satisfy the RSA check
	// anyway, but failing fast here also means we never call the RSA verify
	// step with attacker-influenced key material selection).
	if header.Alg != "RS256" || header.Kid == "" {
		return nil, errBadToken
	}

	pubKey, err := googleJWKS.find(header.Kid)
	if err != nil {
		return nil, err
	}

	sig, err := base64.RawURLEncoding.DecodeString(sigRaw)
	if err != nil {
		return nil, errBadToken
	}
	signedContent := headerRaw + "." + payloadRaw
	digest := sha256.Sum256([]byte(signedContent))
	if err := rsa.VerifyPKCS1v15(pubKey, crypto.SHA256, digest[:], sig); err != nil {
		return nil, errBadSig
	}

	payloadJSON, err := base64.RawURLEncoding.DecodeString(payloadRaw)
	if err != nil {
		return nil, errBadToken
	}
	var claims googleIDTokenClaims
	if err := json.Unmarshal(payloadJSON, &claims); err != nil {
		return nil, errBadToken
	}

	if claims.Iss != "https://accounts.google.com" && claims.Iss != "accounts.google.com" {
		return nil, errBadClaims
	}
	if claims.Aud != audience {
		return nil, errBadClaims
	}
	// 60s leeway for clock skew between us and Google, same order of
	// magnitude as the standard library's own TLS clock-skew tolerance.
	if time.Now().Add(-60 * time.Second).Unix() > claims.Exp {
		return nil, errExpired
	}
	if !bool(claims.EmailVerified) {
		return nil, errBadClaims
	}
	if claims.Sub == "" || !looksLikeEmail(claims.Email) {
		return nil, errBadClaims
	}

	return &claims, nil
}
