"use client";

import React, { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { I } from "../icons";
import type { MediaAsset } from "../lib/api";

// Library lightbox: full-viewport viewer with a desktop info panel (model,
// full prompt, date, actions) and a mobile bottom sheet. Controls (close +
// nav) live INSIDE the media stage so they never overlap the info panel in
// either direction. Esc closes, arrows navigate with RTL-mirrored semantics,
// swipe works on touch (ignored when the gesture starts on interactive
// children), and Tab cycles focus within the dialog.
export function Lightbox({
  items, index, ar, onIndex, onClose, onDelete,
}: {
  items: MediaAsset[];
  index: number;
  ar: boolean;
  onIndex: (i: number) => void;
  onClose: () => void;
  onDelete: (asset: MediaAsset) => void;
}) {
  const a = items[index];
  const [copied, setCopied] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const touchX = useRef<number | null>(null);

  const next = () => onIndex((index + 1) % items.length);
  const prev = () => onIndex((index - 1 + items.length) % items.length);

  // Mount-only: body scroll lock + initial focus on Close. Kept separate from
  // the keydown effect so navigation never yanks focus back to Close.
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // body never scrolls in this app — the real scroller is .main — so lock it too,
    // otherwise the grid scrolls behind the lightbox on touch (scroll-bleed).
    const scroller = rootRef.current?.closest<HTMLElement>(".main") ?? null;
    const prevScrollerOverflow = scroller?.style.overflow ?? "";
    if (scroller) scroller.style.overflow = "hidden";
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = prevOverflow;
      if (scroller) scroller.style.overflow = prevScrollerOverflow;
    };
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") { onClose(); return; }
      if (e.key === (ar ? "ArrowLeft" : "ArrowRight")) { next(); return; }
      if (e.key === (ar ? "ArrowRight" : "ArrowLeft")) { prev(); return; }
      if (e.key === " " && a?.kind === "video") {
        const v = rootRef.current?.querySelector<HTMLVideoElement>(".glb-media");
        if (v) { e.preventDefault(); if (v.paused) v.play().catch(() => {}); else v.pause(); }
        return;
      }
      if (e.key === "Tab") {
        // Minimal focus trap: cycle within the dialog's focusable elements.
        const root = rootRef.current;
        if (!root) return;
        const focusables = Array.from(root.querySelectorAll<HTMLElement>("button, a[href], video, [tabindex]:not([tabindex='-1'])"))
          .filter((el) => el.offsetParent !== null || el === document.activeElement);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
        else if (e.shiftKey && (active === first || !root.contains(active))) { e.preventDefault(); last.focus(); }
        else if (active && !root.contains(active)) { e.preventDefault(); first.focus(); }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, items.length, ar, a?.kind]);

  if (!a) return null;

  // Success is the tick + "Copied" label on the action itself, so it gets no
  // toast. A clipboard rejection left the label unchanged and reported nothing.
  // sonner's host is mounted at the app shell and stacks above this dialog
  // (.glb is z-index 1000), so a toast is reachable from inside the lightbox —
  // the same reason the Library's own undo bar (z-index 1100) shows through
  // when an asset is deleted from here.
  async function copyPrompt() {
    try { await navigator.clipboard.writeText(a.prompt || ""); setCopied(true); setTimeout(() => setCopied(false), 1400); } catch {
      toast.error(ar ? "تعذّر النسخ إلى الحافظة." : "Couldn't copy to the clipboard.");
    }
  }

  const when = new Date(a.createdAt);
  const dateLabel = isNaN(when.getTime()) ? "" : when.toLocaleDateString(ar ? "ar" : "en", { year: "numeric", month: "short", day: "numeric" });

  const actions = (
    <>
      <a className="glb-action" href={a.url} download onClick={(e) => e.stopPropagation()}>
        {I.download}<span>{ar ? "تنزيل" : "Download"}</span>
      </a>
      <button type="button" className="glb-action" data-done={copied || undefined} onClick={(e) => { e.stopPropagation(); copyPrompt(); }}>
        {copied ? I.check : I.copy}<span>{copied ? (ar ? "تم النسخ" : "Copied") : ar ? "نسخ الوصف" : "Copy prompt"}</span>
      </button>
      <a className="glb-action" href={a.url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
        {I.expand}<span>{ar ? "فتح الأصل" : "Open original"}</span>
      </a>
      <button type="button" className="glb-action" data-danger onClick={(e) => { e.stopPropagation(); onDelete(a); }}>
        {I.trash}<span>{ar ? "حذف" : "Delete"}</span>
      </button>
    </>
  );

  return (
    <div
      ref={rootRef}
      className="glb"
      role="dialog"
      aria-modal="true"
      aria-label={ar ? "معاينة الوسائط" : "Media preview"}
      onClick={onClose}
      onTouchStart={(e) => {
        // A horizontal gesture on the video scrubber, sheet or panel is not a
        // navigation swipe.
        if ((e.target as HTMLElement).closest(".glb-media, .glb-sheet, .glb-panel, .glb-btn")) { touchX.current = null; return; }
        touchX.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        const x0 = touchX.current; touchX.current = null;
        if (x0 == null) return;
        const dx = (e.changedTouches[0]?.clientX ?? x0) - x0;
        if (Math.abs(dx) < 48) return;
        const fwd = ar ? dx > 0 : dx < 0;
        if (fwd) next(); else prev();
      }}
    >
      <div className="glb-stage">
        {a.kind === "video" ? (
          <video key={a.id} src={a.url} className="glb-media" controls autoPlay muted playsInline onClick={(e) => e.stopPropagation()} />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={a.id} src={a.url} alt={a.prompt} className="glb-media" decoding="async" fetchPriority="high" onClick={(e) => e.stopPropagation()} />
        )}
        <button ref={closeRef} type="button" className="glb-btn glb-close" aria-label={ar ? "إغلاق" : "Close"} data-tip={ar ? "إغلاق" : "Close"}
          onClick={(e) => { e.stopPropagation(); onClose(); }}>
          {I.x}
        </button>
        {items.length > 1 && (
          <>
            <button type="button" className="glb-btn glb-nav prev" aria-label={ar ? "التالي" : "Previous"} data-tip={ar ? "التالي" : "Previous"}
              onClick={(e) => { e.stopPropagation(); if (ar) next(); else prev(); }}>
              {I.arrowL}
            </button>
            <button type="button" className="glb-btn glb-nav next" aria-label={ar ? "السابق" : "Next"} data-tip={ar ? "السابق" : "Next"}
              onClick={(e) => { e.stopPropagation(); if (ar) prev(); else next(); }}>
              {I.arrowR}
            </button>
          </>
        )}
      </div>

      <aside className="glb-panel" onClick={(e) => e.stopPropagation()}>
        <div className="glb-chips">
          <span className="glb-chip">{a.kind === "video" ? (ar ? "فيديو" : "Video") : a.feature === "presentation" ? (ar ? "عرض تقديمي" : "Slide") : ar ? "صورة" : "Image"}</span>
          {a.model ? <span className="glb-chip">{a.model}</span> : null}
        </div>
        {a.prompt ? <p className="glb-prompt" dir="auto">{a.prompt}</p> : null}
        {dateLabel ? <span className="glb-date">{dateLabel}</span> : null}
        <div className="glb-actions">{actions}</div>
      </aside>

      <div className="glb-sheet" data-open={sheetOpen} onClick={(e) => e.stopPropagation()}>
        {a.prompt ? (
          <p className="glb-sheet-prompt" dir="auto" onClick={() => setSheetOpen((v) => !v)}>{a.prompt}</p>
        ) : null}
        <div className="glb-sheet-acts">{actions}</div>
      </div>
    </div>
  );
}
