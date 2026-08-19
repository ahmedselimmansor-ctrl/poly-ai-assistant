// OUT-1: sanitizeDiagramSvg's FAIL-CLOSED contract — the load-bearing
// security property for the whole inline-diagram feature. The rendered
// Mermaid SVG is model-influenced (diagram node labels can echo user/model
// text) and is set via dangerouslySetInnerHTML, so any regression here that
// lets an unsanitized/partially-sanitized string through is a direct XSS
// vector against every chat user, exactly like url-transform.test.ts guards
// the equivalent property for markdown links.
//
// `purify` is dependency-injected (SanitizeFn) rather than imported from the
// real `dompurify` package here on purpose: dompurify requires a live
// browser DOM (`window`/`document`) to construct its sanitizer, which this
// plain `node --import tsx --test` runner does not provide (no jsdom in this
// workspace). Testing via injection still exercises the EXACT property that
// matters most — sanitizeDiagramSvg must return null, never the raw input,
// whenever the sanitizer is absent, throws, or hands back garbage — without
// adding a new dependency or a DOM shim. DOMPurify's own SVG-sanitization
// correctness is covered by its upstream test suite; this file guards OUR
// wrapper's contract with callers (MermaidBlock), not DOMPurify's internals.
//
// Run with: npx tsx --test app/lib/mermaid-sanitize.test.ts
// (covered by the existing `npm test` glob: app/lib/*.test.ts)

import { strict as assert } from "node:assert";
import { test } from "node:test";
import { sanitizeDiagramSvg, type SanitizeFn } from "../components/AssistantMessage";

const VALID_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';

// A "pass-through" fake sanitizer — stands in for a correctly-behaving
// DOMPurify that doesn't need to strip anything from an already-clean input.
const passthrough: SanitizeFn = (html) => html;

test("returns the sanitized string on a clean SVG + working sanitizer", () => {
  const out = sanitizeDiagramSvg(VALID_SVG, passthrough);
  assert.equal(out, VALID_SVG);
});

test("fails CLOSED when no sanitizer is provided (null)", () => {
  assert.equal(sanitizeDiagramSvg(VALID_SVG, null), null);
});

test("fails CLOSED when no sanitizer is provided (undefined)", () => {
  assert.equal(sanitizeDiagramSvg(VALID_SVG, undefined), null);
});

test("fails CLOSED on empty input SVG", () => {
  assert.equal(sanitizeDiagramSvg("", passthrough), null);
});

test("fails CLOSED when the sanitizer THROWS", () => {
  const throwing: SanitizeFn = () => {
    throw new Error("sanitizer exploded");
  };
  assert.equal(sanitizeDiagramSvg(VALID_SVG, throwing), null);
});

test("fails CLOSED when the sanitizer returns an empty string (input was fully stripped)", () => {
  // This is the case that matters most: a hostile input got neutralized down
  // to nothing by a REAL DOMPurify. We cannot tell "nothing dangerous was
  // here" apart from "everything dangerous was removed" — either way there
  // is nothing safe to innerHTML, so this must return null, not "".
  const strips: SanitizeFn = () => "";
  assert.equal(sanitizeDiagramSvg(VALID_SVG, strips), null);
});

test("fails CLOSED when the sanitizer returns whitespace-only output", () => {
  const whitespaceOnly: SanitizeFn = () => "   \n\t  ";
  assert.equal(sanitizeDiagramSvg(VALID_SVG, whitespaceOnly), null);
});

test("fails CLOSED when the sanitized output is not actually an <svg> root (e.g. a stripped-to-plain-text remnant)", () => {
  // If a sanitizer implementation ever regressed to returning inert leftover
  // text instead of "", this still must not be treated as renderable markup.
  const notSvg: SanitizeFn = () => "just some text, not markup";
  assert.equal(sanitizeDiagramSvg(VALID_SVG, notSvg), null);
});

test("accepts a SanitizeFn that returns a toString()-able object (DOMPurify's actual return contract)", () => {
  // Real DOMPurify.sanitize can return a Node/TrustedHTML wrapper depending on
  // config; our wrapper must coerce via toString() rather than assuming a
  // plain string, since RETURN_DOM_FRAGMENT/RETURN_DOM are not what we pass
  // but the coercion path should still be exercised defensively.
  const wrapper: SanitizeFn = () => ({ toString: () => VALID_SVG });
  assert.equal(sanitizeDiagramSvg(VALID_SVG, wrapper), VALID_SVG);
});

test("never returns the original UNSANITIZED string when the sanitizer mutates it", () => {
  // The strongest end-to-end assertion: simulate a sanitizer that actually
  // strips a <script> tag, and confirm the function's output is the
  // SANITIZER'S result, never a fallback to the raw, still-dangerous input.
  const dangerous = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect/></svg>';
  const stripsScript: SanitizeFn = (html) => html.replace(/<script>.*?<\/script>/gi, "");
  const out = sanitizeDiagramSvg(dangerous, stripsScript);
  assert.ok(out !== null);
  assert.ok(!out!.includes("<script>"));
  assert.ok(!out!.includes("alert(1)"));
});

test("trims surrounding whitespace from a valid sanitized result", () => {
  const padded: SanitizeFn = () => `\n  ${VALID_SVG}  \n`;
  assert.equal(sanitizeDiagramSvg(VALID_SVG, padded), VALID_SVG);
});
