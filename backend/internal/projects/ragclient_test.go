package projects

import "testing"

func TestPassageRecovery(t *testing.T) {
	block := "What you remember about this user:\n- likes brevity\n\n---\n\n" +
		"Excerpts from this project's files. Cite the bracketed number when you use one:\n\n" +
		"[1] (refund.md · p.1 · Refund Policy)\nCustomers may request a refund within 14 days.\n\n" +
		"[2] (refund.md · p.1 · Eligibility)\nAnnual plans are non-refundable."
	resp := ragRetrieveResponse{
		Context: block,
		Citations: []ragCitation{
			{N: 1, ChunkID: "c1", DocumentID: "d1", Filename: "refund.md", Page: 1, Heading: "Refund Policy", Score: 0.9},
			{N: 2, ChunkID: "c2", DocumentID: "d1", Filename: "refund.md", Page: 1, Heading: "Eligibility", Score: 0.7},
		},
	}
	got := chunksFromContext(resp)
	if len(got) != 2 {
		t.Fatalf("got %d chunks, want 2", len(got))
	}
	if got[0].Content != "Customers may request a refund within 14 days." {
		t.Errorf("chunk 1 content = %q", got[0].Content)
	}
	if got[1].Content != "Annual plans are non-refundable." {
		t.Errorf("chunk 2 content = %q", got[1].Content)
	}
	if got[0].FileName != "refund.md (Refund Policy)" {
		t.Errorf("filename = %q", got[0].FileName)
	}
	// A citation whose passage is missing must be dropped, not emitted empty.
	resp.Citations = append(resp.Citations, ragCitation{N: 9, ChunkID: "c9"})
	if n := len(chunksFromContext(resp)); n != 2 {
		t.Errorf("unrecoverable citation not dropped: got %d chunks", n)
	}
}

func TestBreakerOpensAndCools(t *testing.T) {
	c := newRAGClient("http://example.invalid", "")
	if !c.available() {
		t.Fatal("new client should be available")
	}
	for i := 0; i < ragTripThreshold; i++ {
		c.recordFailure()
	}
	if c.available() {
		t.Error("breaker should be open after the threshold")
	}
	c.recordSuccess()
	if !c.available() {
		t.Error("success should close the breaker")
	}
}

func TestNilURLDisablesClient(t *testing.T) {
	if newRAGClient("", "") != nil {
		t.Error("empty URL must yield a nil client so the local path runs")
	}
	var c *ragClient
	if _, ok := c.Retrieve(nil, "u", "p", "q"); ok {
		t.Error("nil client must report not-ok")
	}
}
