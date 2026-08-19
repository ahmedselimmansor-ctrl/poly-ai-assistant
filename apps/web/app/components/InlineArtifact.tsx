"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { buildArtifactSrcDoc, type ArtifactFrameKind } from "../lib/artifact-frame";
import { useCanvas } from "../lib/canvas-context";
import type { Locale } from "../i18n";

// InlineArtifact — renders a model-authored html/svg block AS a live, on-brand
// infographic/diagram right inside the chat turn (Claude-style), in the SAME
// sandboxed, null-origin iframe the CanvasDrawer uses (isolation, not
// sanitisation — see lib/artifact-frame). The iframe auto-sizes to its content
// via the height the bootstrap posts back, so it reads as part of the message,
// not a scrollbox. Only mounted once the block has finished streaming (the
// CodeBlock caller gates on `done`) so a half-typed artifact never mounts.
export function InlineArtifact({
  code,
  kind,
  title,
  locale,
}: {
  code: string;
  kind: ArtifactFrameKind;
  title?: string;
  locale: Locale;
}) {
  const canvas = useCanvas();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  // Remembers the persisted id this block earned if the user hit Save while it
  // was expanded in the drawer. Expand builds a FRESH in-memory artifact object
  // each time, so without this a second Expand → Save would create a duplicate
  // artifact row instead of appending a version to the one already saved.
  // Learned by watching the open artifact (the drawer writes savedId back into
  // the canvas context on save); matched on this instance's own `originId` so a
  // different artifact's id is never adopted. Matching on CODE — the obvious
  // choice — is wrong: one answer can contain two byte-identical artifact
  // blocks, and then saving either makes BOTH adopt the same row, so saving the
  // second appends its content into the first artifact's history.
  // The version travels with the id: the drawer labels its Save button with the
  // NEXT version number, so re-expanding with an id but no version would offer
  // "Save v2" on an artifact that is already at v5 until the history panel
  // corrected it.
  const savedRef = useRef<{ id: string; version?: number } | null>(null);
  // Stable for the life of this mounted block, and unique across every other
  // InlineArtifact on the page — that is exactly the property the adoption
  // check needs. Travels on the artifact as `originId` when Expand opens it.
  const originId = useId();
  // A modest starting height avoids a 0px flash; the posted height replaces it
  // on first paint. Capped both ends to rule out a 0px collapse or a runaway.
  const [height, setHeight] = useState(180);
  const [errored, setErrored] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const ar = locale === "ar";

  const srcDoc = useMemo(() => {
    const light =
      typeof document !== "undefined" &&
      document.documentElement.getAttribute("data-theme") === "light";
    return buildArtifactSrcDoc(code, kind, { light });
  }, [code, kind]);

  useEffect(() => {
    if (showCode) return;
    // If the artifact never signals ready/height (silently blank or too slow),
    // reveal the "Show code" affordance — the iframe stays, this is additive.
    let readyTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => setErrored(true), 3000);
    function onMsg(e: MessageEvent) {
      // Correlate to THIS frame by source window (the frame is null-origin, so
      // e.origin is "null" and can't be used to filter — the source ref can).
      if (e.source !== iframeRef.current?.contentWindow) return;
      const d = e.data;
      if (!d || typeof d !== "object") return;
      if (typeof d.__pvArtifactHeight === "number" && d.__pvArtifactHeight > 0) {
        const next = Math.min(Math.max(Math.round(d.__pvArtifactHeight), 60), 3200);
        // Only commit a meaningful change — guards against a parent⇄child resize
        // feedback loop (set height → reflow → new scrollHeight → set height …).
        setHeight((h) => (Math.abs(h - next) > 2 ? next : h));
      }
      if (d.__canvasArtifactReady) {
        if (readyTimer) { clearTimeout(readyTimer); readyTimer = null; }
      }
      if (d.__canvasArtifactError) {
        setErrored(true);
        if (readyTimer) { clearTimeout(readyTimer); readyTimer = null; }
      }
    }
    window.addEventListener("message", onMsg);
    return () => {
      window.removeEventListener("message", onMsg);
      if (readyTimer) clearTimeout(readyTimer);
    };
  }, [srcDoc, showCode]);

  useEffect(() => {
    const open = canvas.artifact;
    if (open?.savedId && open.originId === originId) savedRef.current = { id: open.savedId, version: open.version };
  }, [canvas.artifact, originId]);

  const label = title || (ar ? "لوحة تفاعلية" : "Visual");

  if (showCode) {
    return (
      <figure className="pv-artifact" data-code>
        <figcaption className="pv-artifact-bar" dir="ltr">
          <span className="pv-artifact-title">{label}</span>
          <button type="button" className="pv-artifact-btn" onClick={() => setShowCode(false)}>
            {ar ? "معاينة" : "Preview"}
          </button>
        </figcaption>
        <pre className="pv-artifact-code" dir="ltr"><code>{code}</code></pre>
      </figure>
    );
  }

  return (
    <figure className="pv-artifact">
      <figcaption className="pv-artifact-bar" dir="ltr">
        <span className="pv-artifact-title" dir="auto">{label}</span>
        <span className="pv-artifact-actions">
          {errored ? (
            <button type="button" className="pv-artifact-btn" onClick={() => setShowCode(true)}>
              {ar ? "عرض الكود" : "Show code"}
            </button>
          ) : null}
          {canvas.enabled ? (
            <button
              type="button"
              className="pv-artifact-btn"
              onClick={() => canvas.open({ code, kind, title, originId, savedId: savedRef.current?.id, version: savedRef.current?.version })}
              title={ar ? "فتح بملء الشاشة" : "Open full screen"}
            >
              {ar ? "تكبير" : "Expand"}
            </button>
          ) : null}
        </span>
      </figcaption>
      <iframe
        ref={iframeRef}
        className="pv-artifact-frame"
        title={label}
        // allow-scripts only, NO allow-same-origin (null origin → no parent DOM/
        // cookie/storage access); a document CSP inside the srcDoc blocks the
        // artifact's own network + nested frames. See lib/artifact-frame.
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        loading="lazy"
        srcDoc={srcDoc}
        style={{ height }}
      />
    </figure>
  );
}
