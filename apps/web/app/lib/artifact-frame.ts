// Shared builder for the sandboxed-iframe artifact document (srcDoc). Used by
// BOTH the inline in-message renderer (InlineArtifact in AssistantMessage) and
// the full-screen CanvasDrawer, so the security posture + on-brand design system
// live in exactly ONE place.
//
// SECURITY MODEL — isolation, not sanitisation. The frame is rendered with
// sandbox="allow-scripts" and NO allow-same-origin, so it runs as a unique
// (null) origin: model JS cannot touch the parent DOM, cookies, or storage
// (localStorage is unavailable in a null origin). A document-level CSP (injected
// below) additionally denies the artifact's OWN network (connect-src 'none') +
// nested frames + form posts, so a hostile artifact cannot exfiltrate or phish.
// This is why we can render freeform model HTML/JS at all — see CanvasDrawer's
// original note. Do NOT add allow-same-origin.

export type ArtifactFrameKind = "html" | "svg";

// ── Document CSP (load-bearing) ─────────────────────────────────────────────
// A srcdoc/about:srcdoc document does NOT inherit the embedder's HTTP CSP (by
// spec), so without this <meta> CSP the sandbox blocks parent access but leaves
// the artifact's own script free to fetch()/XHR/beacon out or open frames.
// 'unsafe-inline' on script/style stays permitted (the interactive artifact
// legitimately needs its inline <script>/<style>); postMessage (used by the
// bootstrap) is not governed by CSP.
const CSP_META =
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; ' +
  "script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; " +
  "font-src data:; connect-src 'none'; frame-src 'none'; form-action 'none'\">";

// ── Bootstrap ───────────────────────────────────────────────────────────────
// Leads the <head> (before the model's own script). Three jobs:
//   1. report a throwing / rejecting artifact so the host can offer the code
//      view instead of a frozen blank pane (__canvasArtifactError);
//   2. signal ready once the DOM parses (__canvasArtifactReady);
//   3. INLINE AUTO-HEIGHT: post the document scrollHeight to the parent on load
//      and on every content resize (ResizeObserver), rAF-debounced, so the
//      in-message iframe grows to fit its content with no scrollbar. The
//      full-screen drawer ignores the height message (its iframe is 100% tall).
// '*' target origin is safe: the receiver filters on the sentinel keys and the
// frame is null-origin, so nothing meaningful can spoof it.
const BOOTSTRAP =
  "<script>(function(){" +
  "function post(o){try{parent.postMessage(o,'*')}catch(e){}}" +
  "function err(m){post({__canvasArtifactError:String(m)})}" +
  "window.onerror=function(m){err(m);return false};" +
  "window.addEventListener('unhandledrejection',function(e){err(e&&e.reason)});" +
  "var raf=0;function h(){var d=document.documentElement,b=document.body;" +
  "var y=Math.max(d?d.scrollHeight:0,b?b.scrollHeight:0,b?b.offsetHeight:0);" +
  "if(y)post({__pvArtifactHeight:y})}" +
  "function ping(){if(raf)cancelAnimationFrame(raf);raf=requestAnimationFrame(h)}" +
  "window.addEventListener('load',ping);window.addEventListener('resize',ping);" +
  "document.addEventListener('DOMContentLoaded',function(){" +
  "try{post({__canvasArtifactReady:true})}catch(e){}ping();" +
  "try{var ro=new ResizeObserver(ping);ro.observe(document.documentElement);if(document.body)ro.observe(document.body)}catch(e){}" +
  "setTimeout(ping,60);setTimeout(ping,300);setTimeout(ping,1000)});" +
  "})();</script>";

// ── On-brand design system injected into EVERY artifact ─────────────────────
// The null-origin frame can't read the app's CSS custom properties, so we
// hardcode the Poly AI Assistant palette here (mirrors tokens.css). Provides: a reset,
// system-font typography (no external webfonts — font-src is data: only), the
// core tokens, and a small library of component classes (pv-*) the model is
// told about in the system prompt so infographics come out consistent and
// on-brand instead of each one reinventing colours/spacing. Model-authored
// <style> comes later in document order and still wins on any conflict, so this
// is a floor, not a straitjacket.
function designSystem(light: boolean): string {
  const t = light
    ? { bg: "#ffffff", panel: "#f6f5fb", panel2: "#eeecf6", ink: "#1a1626", ink2: "#4a4560", muted: "#6b6482", border: "rgba(20,16,38,0.12)", borderStrong: "rgba(20,16,38,0.2)" }
    : { bg: "#0b0a13", panel: "#16131f", panel2: "#1e1a2c", ink: "#f5f4fb", ink2: "#cbc8dc", muted: "#9c95b8", border: "rgba(255,255,255,0.10)", borderStrong: "rgba(255,255,255,0.17)" };
  return (
    "<style>" +
    ":root{--bg:" + t.bg + ";--panel:" + t.panel + ";--panel-2:" + t.panel2 + ";--ink:" + t.ink + ";--ink-2:" + t.ink2 + ";--muted:" + t.muted + ";--border:" + t.border + ";--border-strong:" + t.borderStrong + ";" +
    "--cyan:#818cf8;--purple:#a78bfa;--green:#56d39a;--yellow:#f0c674;--orange:#f4a672;--rose:#fb6f92;--fuchsia:#e07bef;--indigo:#8b93ff;" +
    "--grad:linear-gradient(135deg,#818cf8,#9a86fb 50%,#a78bfa);--radius:14px;--sp:16px;" +
    "--sans:system-ui,-apple-system,'Segoe UI',Roboto,'Helvetica Neue',Arial,'IBM Plex Sans Arabic','Noto Sans Arabic',sans-serif;" +
    "--mono:ui-monospace,'SF Mono',Menlo,Consolas,monospace}" +
    "*,*::before,*::after{box-sizing:border-box}" +
    "html{-webkit-text-size-adjust:100%}" +
    "body{margin:0;padding:18px;background:var(--bg);color:var(--ink);font-family:var(--sans);font-size:15px;line-height:1.55;-webkit-font-smoothing:antialiased;overflow-x:hidden}" +
    "[dir=rtl] body,body[dir=rtl]{text-align:right}" +
    "h1,h2,h3,h4{margin:0 0 .5em;line-height:1.25;font-weight:700;color:var(--ink)}" +
    "h1{font-size:1.6rem}h2{font-size:1.3rem}h3{font-size:1.08rem}h4{font-size:.98rem}" +
    "p{margin:0 0 .8em}a{color:var(--cyan)}" +
    "code,kbd{font-family:var(--mono);font-size:.88em;background:var(--panel-2);padding:.1em .4em;border-radius:6px;direction:ltr;unicode-bidi:isolate}" +
    "small,.pv-muted{color:var(--muted)}" +
    // layout
    ".pv-wrap{max-width:100%;margin:0 auto}" +
    ".pv-grid{display:grid;gap:14px;grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr))}" +
    ".pv-row{display:flex;flex-wrap:wrap;gap:14px}" +
    // card
    ".pv-card{background:var(--panel);border:1px solid var(--border);border-radius:var(--radius);padding:16px;min-width:0}" +
    ".pv-card--accent{border-color:var(--cyan);box-shadow:0 0 0 1px rgba(129,140,248,.25),0 10px 30px -12px rgba(129,140,248,.4)}" +
    // stat / metric
    ".pv-stat{background:var(--panel);border:1px solid var(--border);border-radius:var(--radius);padding:16px 18px}" +
    ".pv-stat .pv-num{font-size:2rem;font-weight:800;line-height:1.05;background:var(--grad);-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;color:var(--cyan);direction:ltr;unicode-bidi:isolate}" +
    ".pv-stat .pv-label{color:var(--muted);font-size:.82rem;margin-top:6px}" +
    // badge / pill
    ".pv-badge{display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:999px;font-size:.78rem;font-weight:600;background:var(--panel-2);border:1px solid var(--border);color:var(--ink-2)}" +
    ".pv-badge--good{background:rgba(86,211,154,.13);border-color:rgba(86,211,154,.32);color:var(--green)}" +
    ".pv-badge--bad{background:rgba(251,111,146,.13);border-color:rgba(251,111,146,.32);color:var(--rose)}" +
    ".pv-badge--warn{background:rgba(240,198,116,.13);border-color:rgba(240,198,116,.32);color:var(--yellow)}" +
    // score / progress bar
    ".pv-bar{height:9px;border-radius:999px;background:var(--panel-2);overflow:hidden}" +
    ".pv-bar>span{display:block;height:100%;border-radius:999px;background:var(--grad)}" +
    ".pv-bar--good>span{background:var(--green)}.pv-bar--warn>span{background:var(--yellow)}.pv-bar--bad>span{background:var(--rose)}" +
    // callout / panel
    ".pv-callout{border:1px solid var(--border);border-inline-start:3px solid var(--cyan);background:var(--panel);border-radius:12px;padding:12px 14px;margin:0 0 12px}" +
    ".pv-callout--warn{border-inline-start-color:var(--yellow)}.pv-callout--bad{border-inline-start-color:var(--rose)}.pv-callout--good{border-inline-start-color:var(--green)}" +
    // table
    ".pv-table{width:100%;border-collapse:collapse;font-size:.92rem}" +
    ".pv-table th,.pv-table td{padding:9px 12px;border-bottom:1px solid var(--border);text-align:start}" +
    ".pv-table thead th{color:var(--muted);font-weight:600;font-size:.8rem;text-transform:uppercase;letter-spacing:.03em}" +
    // pills / tabs (interactive)
    ".pv-tabs{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 14px}" +
    ".pv-tab{appearance:none;cursor:pointer;font:inherit;font-weight:600;font-size:.86rem;padding:7px 14px;border-radius:999px;border:1px solid var(--border);background:var(--panel);color:var(--ink-2)}" +
    ".pv-tab[aria-pressed=true]{background:var(--grad);border-color:transparent;color:#0b0a13}" +
    // timeline
    ".pv-timeline{list-style:none;margin:0;padding:0}" +
    ".pv-timeline li{position:relative;padding-inline-start:22px;padding-bottom:14px;border-inline-start:2px solid var(--border);margin-inline-start:5px}" +
    ".pv-timeline li::before{content:'';position:absolute;inset-inline-start:-6px;top:2px;width:10px;height:10px;border-radius:50%;background:var(--cyan)}" +
    ".pv-timeline li:last-child{border-inline-start-color:transparent}" +
    "</style>"
  );
}

function head(light: boolean, withDesignSystem: boolean): string {
  // CSP first (a <meta> CSP only governs what FOLLOWS it), then the bootstrap,
  // then the design system so the model's own styles (later in doc order) win.
  return CSP_META + BOOTSTRAP + (withDesignSystem ? designSystem(light) : "");
}

// A model-authored FULL document is passed through but MUST still get the CSP +
// bootstrap spliced into its head (so it can't dodge isolation reporting). We do
// NOT inject the design system into a full document — the model chose to author
// the whole page, so respect its <head>/<style>; it still gets CSP + bootstrap.
function injectHead(html: string, light: boolean): string {
  const h = head(light, false);
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (m) => m + h);
  if (/<html[^>]*>/i.test(html)) return html.replace(/<html[^>]*>/i, (m) => `${m}<head>${h}</head>`);
  if (/<!doctype[^>]*>/i.test(html)) return html.replace(/<!doctype[^>]*>/i, (m) => `${m}<head>${h}</head>`);
  return `<head>${h}</head>${html}`;
}

// dir="auto" would pick the frame's base direction from the first strong char
// only; for a mostly-Arabic artifact that opens with a Latin term that mis-fires.
// The model is told to set dir on its own root when Arabic, so we default the
// wrapper to "auto" and let the content override — good enough for the fragment
// shell; a full document sets its own <html dir>.
export function buildArtifactSrcDoc(
  code: string,
  kind: ArtifactFrameKind,
  opts?: { light?: boolean },
): string {
  const light = !!opts?.light;
  if (kind === "svg") {
    const bg = light ? "#fff" : "#0b0a13";
    return (
      `<!doctype html><html><head><meta charset="utf-8">${head(light, false)}` +
      `<style>html,body{margin:0;height:100%;display:flex;align-items:center;justify-content:center;background:${bg}}svg{max-width:100%;max-height:100%;height:auto}</style>` +
      `</head><body>${code}</body></html>`
    );
  }
  // html — a full document is CSP-locked + bootstrapped in place; a fragment is
  // wrapped in the themed, dir-aware, design-system shell (the common case: the
  // model emits <div>/<section> panels per the artifact prompt bullet).
  const looksFull = /<html[\s>]/i.test(code) || /<!doctype/i.test(code);
  if (looksFull) return injectHead(code, light);
  return (
    `<!doctype html><html dir="auto"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">` +
    `${head(light, true)}</head><body dir="auto"><div class="pv-wrap">${code}</div></body></html>`
  );
}
