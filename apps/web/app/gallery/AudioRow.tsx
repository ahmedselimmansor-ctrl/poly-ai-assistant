"use client";

import React, { useMemo } from "react";
import { I } from "../icons";
import type { MediaAsset } from "../lib/api";

// One audio asset as a rich row: circular play toggle, a decorative
// deterministic "waveform" that doubles as a seek slider (click or arrow
// keys), prompt + meta, and always-visible download/delete actions. Playback
// runs through ONE shared HTMLAudioElement owned by the page (playing row B
// inherently stops row A).

const BAR_COUNT = 44;

// Deterministic 0..1 floats seeded from the asset id so bars never reshuffle.
function bars(id: string): number[] {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); }
  const out: number[] = [];
  for (let i = 0; i < BAR_COUNT; i++) {
    h ^= h << 13; h ^= h >>> 17; h ^= h << 5; h |= 0;
    out.push(0.25 + ((h >>> 8) % 1000) / 1450);
  }
  return out;
}

function fmt(t: number): string {
  if (!isFinite(t) || t <= 0) return "0:00";
  const m = Math.floor(t / 60); const s = Math.floor(t % 60);
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

export function AudioRow({
  a, ar, playing, progress, duration, selectMode, selected, timeLabel,
  onToggle, onSeek, onDelete, onSelect,
}: {
  a: MediaAsset;
  ar: boolean;
  playing: boolean;
  progress: number;   // 0..1 of the playing asset (0 when not playing)
  duration: number;   // seconds, 0 when unknown
  selectMode: boolean;
  selected: boolean;
  timeLabel: string;  // relative date
  onToggle: () => void;
  onSeek: (ratio: number) => void;
  onDelete: () => void;
  onSelect: () => void;
}) {
  const heights = useMemo(() => bars(a.id), [a.id]);
  const lit = playing ? Math.floor(progress * BAR_COUNT) : 0;

  return (
    <div className="lib-arow" data-selected={selected}>
      {selectMode && (
        <button type="button" className="lib-check lib-acheck" data-checked={selected}
          aria-label={ar ? "تحديد" : "Select"} onClick={onSelect}>
          {I.check}
        </button>
      )}
      <button type="button" className="lib-aplay" aria-label={playing ? (ar ? "إيقاف مؤقت" : "Pause") : ar ? "تشغيل" : "Play"} onClick={onToggle}>
        {playing ? (
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
        ) : (
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M8 5.5v13l11-6.5z" /></svg>
        )}
      </button>
      <div className="lib-amain">
        <span className="lib-aprompt" dir="auto" title={a.prompt}>{a.prompt || a.model}</span>
        <div
          className="lib-awave"
          role="slider"
          tabIndex={0}
          aria-label={ar ? "موضع التشغيل" : "Playback position"}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
          onClick={(e) => {
            const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
            let ratio = (e.clientX - r.left) / r.width;
            if (ar) ratio = 1 - ratio;
            onSeek(Math.min(1, Math.max(0, ratio)));
          }}
          onKeyDown={(e) => {
            const fwd = e.key === (ar ? "ArrowLeft" : "ArrowRight");
            const back = e.key === (ar ? "ArrowRight" : "ArrowLeft");
            if (!fwd && !back) return;
            e.preventDefault();
            const step = fwd ? 0.05 : -0.05;
            onSeek(Math.min(1, Math.max(0, progress + step)));
          }}
        >
          {heights.map((h, i) => (
            <span key={i} data-on={i < lit || undefined} style={{ height: `${Math.round(h * 32)}px` }} aria-hidden="true" />
          ))}
        </div>
        <div className="lib-ameta">
          {a.model ? <span>{a.model}</span> : null}
          <span>{timeLabel}</span>
          {playing && duration > 0 ? <span>{fmt(progress * duration)} / {fmt(duration)}</span> : null}
        </div>
      </div>
      <div className="lib-aacts">
        <a className="lib-aact" href={a.url} download aria-label={ar ? "تنزيل" : "Download"} title={ar ? "تنزيل" : "Download"}>
          {I.download}
        </a>
        <button type="button" className="lib-aact" data-danger aria-label={ar ? "حذف" : "Delete"} title={ar ? "حذف" : "Delete"} onClick={onDelete}>
          {I.trash}
        </button>
      </div>
    </div>
  );
}
