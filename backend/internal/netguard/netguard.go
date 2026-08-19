// Package netguard centralises SSRF protection for every place the backend
// fetches a URL it doesn't fully control (remote MCP connectors, web-push
// endpoints, etc). It provides a syntactic host filter (IsBlockedHost) plus a
// dial-time Control hook (Control) that re-checks the RESOLVED IP — the latter
// is what actually defeats DNS rebinding. Use Client() for a ready-made,
// SSRF-guarded, non-redirecting http.Client.
package netguard

import (
	"errors"
	"fmt"
	"net"
	"net/http"
	"strings"
	"syscall"
	"time"
)

// IsBlockedHost rejects hostnames / IP literals that point at the loopback,
// link-local (incl. cloud metadata 169.254.169.254), private, or otherwise
// internal address space. Names are checked syntactically here; Control re-checks
// the resolved IP at connect time (DNS-rebinding defence).
func IsBlockedHost(host string) bool {
	host = strings.ToLower(strings.TrimSpace(host))
	if host == "" {
		return true
	}
	switch host {
	case "localhost", "metadata.google.internal":
		return true
	}
	if strings.HasSuffix(host, ".internal") || strings.HasSuffix(host, ".local") {
		return true
	}
	if ip := net.ParseIP(host); ip != nil {
		return IsBlockedIP(ip)
	}
	return false
}

// blockedNets covers ranges the stdlib predicates miss but that still point at
// internal/cloud infrastructure: carrier-grade NAT (used by GCP/AWS internal
// LBs), IETF protocol assignments, benchmarking, and the NAT64 well-known prefix.
var blockedNets = func() []*net.IPNet {
	var nets []*net.IPNet
	for _, c := range []string{
		"100.64.0.0/10", // RFC 6598 carrier-grade NAT
		"192.0.0.0/24",  // RFC 6890 IETF protocol assignments
		"198.18.0.0/15", // RFC 2544 benchmarking
		"64:ff9b::/96",  // RFC 6052 NAT64 well-known prefix
	} {
		if _, n, err := net.ParseCIDR(c); err == nil {
			nets = append(nets, n)
		}
	}
	return nets
}()

// IsBlockedIP reports whether an IP is in a range we must never dial from the
// backend's network position (loopback, link-local incl. 169.254/16 metadata,
// unspecified, private/unique-local, carrier-grade NAT, and other internal nets).
func IsBlockedIP(ip net.IP) bool {
	if ip.IsLoopback() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() ||
		ip.IsUnspecified() || ip.IsPrivate() {
		return true
	}
	if v4 := ip.To4(); v4 != nil && v4[0] == 169 && v4[1] == 254 {
		return true
	}
	for _, n := range blockedNets {
		if n.Contains(ip) {
			return true
		}
	}
	return false
}

// Control is a net.Dialer.Control hook that rejects a connection whose resolved
// address falls in a blocked range — evaluated AFTER DNS resolution, so a
// hostname that rebinds to an internal IP between validation and dial is caught.
func Control(_, address string, _ syscall.RawConn) error {
	host, _, err := net.SplitHostPort(address)
	if err != nil {
		host = address
	}
	if ip := net.ParseIP(host); ip != nil && IsBlockedIP(ip) {
		return fmt.Errorf("netguard: refusing to connect to blocked address %s", host)
	}
	return nil
}

// Client returns an http.Client that re-validates the resolved IP at dial time
// (SSRF / DNS-rebinding) and refuses to follow redirects (so a 3xx can't bounce
// a bearer-carrying request to an internal host).
func Client(timeout time.Duration) *http.Client {
	return &http.Client{
		Timeout: timeout,
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return errors.New("redirect not allowed")
		},
		Transport: &http.Transport{
			Proxy:                 http.ProxyFromEnvironment,
			DialContext:           (&net.Dialer{Timeout: 10 * time.Second, Control: Control}).DialContext,
			ForceAttemptHTTP2:     true,
			MaxIdleConns:          100,
			IdleConnTimeout:       90 * time.Second,
			TLSHandshakeTimeout:   10 * time.Second,
			ExpectContinueTimeout: 1 * time.Second,
		},
	}
}
