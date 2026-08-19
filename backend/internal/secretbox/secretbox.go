// Package secretbox provides authenticated symmetric encryption for small
// secrets (per-user connector credentials) stored at rest. It is deliberately
// opportunistic: if no key is configured the value passes through unchanged,
// and Decrypt transparently returns legacy plaintext (values without the
// "enc:v1:" tag) — so enabling, rotating, or losing the key never corrupts or
// hard-fails on existing rows.
package secretbox

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"io"
	"os"
	"strings"
)

const prefix = "enc:v1:"

type Box struct {
	gcm cipher.AEAD // nil when no usable key was configured
}

// New builds a Box from CONNECTOR_ENCRYPTION_KEY, falling back to
// MFA_ENCRYPTION_KEY (always present in the deployment — the chart auto-
// generates and pins it). The value is base64 of a 16/24/32-byte AES key. If
// it is absent or invalid the Box is disabled and Encrypt becomes a no-op
// passthrough, so connectors keep working without encryption.
func New() (*Box, error) {
	sawKey := false
	for _, env := range []string{"CONNECTOR_ENCRYPTION_KEY", "MFA_ENCRYPTION_KEY"} {
		v := strings.TrimSpace(os.Getenv(env))
		if v == "" {
			continue
		}
		sawKey = true
		key, err := base64.StdEncoding.DecodeString(v)
		if err != nil || (len(key) != 16 && len(key) != 24 && len(key) != 32) {
			continue
		}
		block, err := aes.NewCipher(key)
		if err != nil {
			continue
		}
		gcm, err := cipher.NewGCM(block)
		if err != nil {
			continue
		}
		return &Box{gcm: gcm}, nil
	}
	// Distinguish "intentionally no key" (dev passthrough, fine) from "a key was
	// configured but NONE was usable" (operator tried to enable encryption and
	// misconfigured it) — the latter must FAIL CLOSED at startup rather than
	// silently persisting per-user secrets in plaintext.
	if sawKey {
		return nil, errors.New("secretbox: an encryption key is set but unusable (bad base64 / wrong length / cipher init) — refusing to fall back to plaintext")
	}
	return &Box{}, nil
}

// Enabled reports whether a usable key was configured.
func (b *Box) Enabled() bool { return b != nil && b.gcm != nil }

// Encrypt returns an "enc:v1:"-tagged base64 ciphertext, or the plaintext
// unchanged when no key is configured (so the caller still stores a usable
// value). Empty input is returned as-is. It FAILS CLOSED: if the CSPRNG can't
// supply a nonce it returns an error (never plaintext) so the caller rejects the
// write rather than silently persisting an unencrypted secret. (Mirrors the MFA
// module's fail-closed behaviour.)
func (b *Box) Encrypt(plain string) (string, error) {
	if !b.Enabled() || plain == "" {
		return plain, nil
	}
	nonce := make([]byte, b.gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return "", err // fail CLOSED — never store an unencrypted credential
	}
	ct := b.gcm.Seal(nonce, nonce, []byte(plain), nil)
	return prefix + base64.StdEncoding.EncodeToString(ct), nil
}

// Decrypt reverses Encrypt. Values without the "enc:v1:" tag are treated as
// legacy plaintext and returned unchanged. A tagged value that can't be opened
// (wrong/absent key, tamper) returns "" rather than leaking the raw blob.
func (b *Box) Decrypt(stored string) string {
	if !strings.HasPrefix(stored, prefix) {
		return stored
	}
	if !b.Enabled() {
		return ""
	}
	raw, err := base64.StdEncoding.DecodeString(stored[len(prefix):])
	if err != nil || len(raw) < b.gcm.NonceSize() {
		return ""
	}
	nonce, ct := raw[:b.gcm.NonceSize()], raw[b.gcm.NonceSize():]
	pt, err := b.gcm.Open(nil, nonce, ct, nil)
	if err != nil {
		return ""
	}
	return string(pt)
}
