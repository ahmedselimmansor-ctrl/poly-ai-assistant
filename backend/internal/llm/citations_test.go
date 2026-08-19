package llm

import "testing"

func TestCitationCollectorDedupAndBackfill(t *testing.T) {
	cc := newCitationCollector()
	// First sight: url + title, no snippet.
	cc.add("https://a.com", "A", "")
	// Same url again, this time carrying a snippet — should backfill, not duplicate.
	cc.add("https://a.com", "A (dupe title ignored)", "snippet for a")
	// A second distinct url.
	cc.add("https://b.com", "", "")
	// Empty url is dropped; whitespace-only too.
	cc.add("", "ghost", "x")
	cc.add("   ", "ghost", "x")

	got := cc.list()
	if len(got) != 2 {
		t.Fatalf("want 2 citations, got %d: %+v", len(got), got)
	}
	// Order preserved (first-seen).
	if got[0].URL != "https://a.com" || got[1].URL != "https://b.com" {
		t.Fatalf("order not preserved: %+v", got)
	}
	// Title kept from first occurrence; snippet backfilled from the later add.
	if got[0].Title != "A" {
		t.Errorf("title should keep first occurrence, got %q", got[0].Title)
	}
	if got[0].Snippet != "snippet for a" {
		t.Errorf("snippet should backfill, got %q", got[0].Snippet)
	}
}

func TestCitationCollectorEmptyListIsNil(t *testing.T) {
	if got := newCitationCollector().list(); got != nil {
		t.Fatalf("empty collector should list nil, got %+v", got)
	}
}

func TestCollectAnthropicCitationsStreaming(t *testing.T) {
	cc := newCitationCollector()

	// web_search_tool_result content block — arrives complete in content_block_start.
	start := `{"type":"content_block_start","index":2,"content_block":{"type":"web_search_tool_result","tool_use_id":"srvtoolu_x","content":[{"type":"web_search_result","url":"https://en.wikipedia.org/wiki/Claude_Shannon","title":"Claude Shannon - Wikipedia"}]}}`
	collectAnthropicCitations(start, "content_block_start", cc)

	// A text block start carries no sources and must not error or add anything.
	collectAnthropicCitations(`{"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}`, "content_block_start", cc)

	// An error result block has content as an OBJECT, not an array — must be
	// skipped cleanly (the []struct unmarshal fails in isolation).
	errBlock := `{"type":"content_block_start","index":3,"content_block":{"type":"web_search_tool_result","tool_use_id":"srvtoolu_y","content":{"type":"web_search_tool_result_error","error_code":"max_uses_exceeded"}}}`
	collectAnthropicCitations(errBlock, "content_block_start", cc)

	// citations_delta — inline cited source with cited_text (becomes the snippet).
	cd := `{"type":"content_block_delta","index":4,"delta":{"type":"citations_delta","citation":{"type":"web_search_result_location","url":"https://en.wikipedia.org/wiki/Claude_Shannon","title":"Claude Shannon - Wikipedia","cited_text":"Claude Elwood Shannon (April 30, 1916 ...)"}}}`
	collectAnthropicCitations(cd, "content_block_delta", cc)

	// A plain text_delta must add no citation.
	collectAnthropicCitations(`{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"hello"}}`, "content_block_delta", cc)

	got := cc.list()
	if len(got) != 1 {
		t.Fatalf("want 1 deduped citation (tool_result + citations_delta share a URL), got %d: %+v", len(got), got)
	}
	if got[0].URL != "https://en.wikipedia.org/wiki/Claude_Shannon" {
		t.Errorf("unexpected url: %q", got[0].URL)
	}
	if got[0].Title != "Claude Shannon - Wikipedia" {
		t.Errorf("unexpected title: %q", got[0].Title)
	}
	if got[0].Snippet == "" {
		t.Error("cited_text should have backfilled the snippet")
	}
}

func TestCollectAnthropicResponseCitations(t *testing.T) {
	// A full Messages-API response: a search-result block (one extra source),
	// a text block citing one source, and an error block that must be skipped.
	raw := []byte(`{
      "role":"assistant",
      "content":[
        {"type":"text","text":"I'll search."},
        {"type":"web_search_tool_result","tool_use_id":"t1","content":[
          {"type":"web_search_result","url":"https://a.com","title":"A"},
          {"type":"web_search_result","url":"https://b.com","title":"B"}
        ]},
        {"type":"text","text":"Shannon was born in 1916","citations":[
          {"type":"web_search_result_location","url":"https://a.com","title":"A","cited_text":"born April 30, 1916"}
        ]},
        {"type":"web_search_tool_result","tool_use_id":"t2","content":{"type":"web_search_tool_result_error","error_code":"unavailable"}}
      ]
    }`)
	cc := newCitationCollector()
	collectAnthropicResponseCitations(raw, cc)
	got := cc.list()
	if len(got) != 2 {
		t.Fatalf("want 2 deduped sources (a.com, b.com), got %d: %+v", len(got), got)
	}
	if got[0].URL != "https://a.com" || got[1].URL != "https://b.com" {
		t.Fatalf("unexpected sources/order: %+v", got)
	}
	// a.com appears in both the result block and the text citation; the snippet
	// comes from the citation's cited_text.
	if got[0].Snippet != "born April 30, 1916" {
		t.Errorf("a.com snippet should come from cited_text, got %q", got[0].Snippet)
	}
}
