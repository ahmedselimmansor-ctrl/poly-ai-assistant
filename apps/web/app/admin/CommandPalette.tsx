"use client";

/**
 * Admin · Command Palette (⌘K / Ctrl+K)
 *
 * A lightweight, dependency-free launcher for jumping between admin sections.
 * Opens on ⌘K/Ctrl+K or the custom "admin:palette-open" window event (so a
 * topbar button can trigger it too). Fuzzy-ish substring filtering over the
 * localized section labels + their group, full keyboard navigation (↑/↓/Enter/
 * Esc), and a click-to-pick fallback. Self-contained styling via inline styles
 * on design-system tokens, so it needs no admin.css additions and is RTL-safe
 * (centered panel, logical text handling).
 */

import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent } from "react";
import { useEffect, useMemo, useRef, useState } from "react";

export type PaletteItem = { key: string; label: string; group: string };

export default function CommandPalette({
  items,
  onPick,
  ar,
}: {
  items: PaletteItem[];
  onPick: (key: string) => void;
  ar: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [sel, setSel] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Global open/close: ⌘K / Ctrl+K toggles; a custom event opens (topbar
  // button); Escape closes. Registered once.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("admin:palette-open", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("admin:palette-open", onOpen);
    };
  }, []);

  // Reset + focus whenever it opens.
  useEffect(() => {
    if (open) {
      setQuery("");
      setSel(0);
      // Lock body scroll so the admin page underneath doesn't scroll-chain/drift
      // behind the fixed backdrop on touch (mirrors Modal.tsx / Lightbox.tsx).
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      // focus after paint
      const t = setTimeout(() => inputRef.current?.focus(), 0);
      return () => {
        clearTimeout(t);
        document.body.style.overflow = prevOverflow;
      };
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) => it.label.toLowerCase().includes(q) || it.group.toLowerCase().includes(q),
    );
  }, [items, query]);

  // Keep selection in range as the list shrinks/grows.
  useEffect(() => {
    setSel((s) => Math.max(0, Math.min(s, filtered.length - 1)));
  }, [filtered.length]);

  if (!open) return null;

  function pick(key: string) {
    onPick(key);
    setOpen(false);
  }

  function onInputKey(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSel((s) => (filtered.length ? (s + 1) % filtered.length : 0)); // wrap
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSel((s) => (filtered.length ? (s - 1 + filtered.length) % filtered.length : 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const it = filtered[sel];
      if (it) pick(it.key);
    }
  }

  const backdrop: CSSProperties = {
    position: "fixed",
    inset: 0,
    zIndex: 200,
    background: "color-mix(in srgb, #05050a 62%, transparent)",
    backdropFilter: "blur(10px) saturate(140%)",
    WebkitBackdropFilter: "blur(10px) saturate(140%)",
    display: "flex",
    alignItems: "flex-start",
    justifyContent: "center",
    paddingTop: "12vh",
  };
  const panel: CSSProperties = {
    width: "min(560px, 92vw)",
    maxHeight: "70vh",
    display: "flex",
    flexDirection: "column",
    background: "var(--surface-3, #22222d)",
    border: "1px solid var(--border-strong, rgba(255,255,255,0.15))",
    borderRadius: "var(--r-lg, 12px)",
    boxShadow: "var(--shadow-3, 0 16px 48px -12px rgba(8,8,20,0.55), 0 2px 8px -2px rgba(8,8,20,0.35))",
    overflow: "hidden",
  };
  // Search row: input + an always-present close (×) button. The bottom border
  // lives on the row (not the input) so it spans the full width including the
  // close button. Gives touch users an explicit exit — no hardware Esc on phones.
  const searchRow: CSSProperties = {
    display: "flex",
    alignItems: "center",
    borderBottom: "1px solid var(--border, #2a2a33)",
  };
  const input: CSSProperties = {
    flex: 1,
    minWidth: 0,
    padding: "16px 18px",
    fontSize: 16, /* ≥16px so iOS Safari doesn't zoom the viewport on focus */
    color: "var(--ink)",
    background: "transparent",
    border: "none",
    outline: "none",
  };
  const closeBtn: CSSProperties = {
    flexShrink: 0,
    width: 44,
    height: 44, /* ≥44px touch target */
    marginInlineEnd: 6,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 0,
    border: "none",
    background: "transparent",
    color: "var(--muted)",
    cursor: "pointer",
    fontSize: 22,
    lineHeight: 1,
    borderRadius: 8,
  };

  return (
    <div
      style={backdrop}
      onClick={(e) => {
        // onClick (not onMouseDown) so synthesized tap events fire reliably on touch.
        if (e.target === e.currentTarget) setOpen(false);
      }}
      role="dialog"
      aria-modal="true"
      aria-label={ar ? "لوحة الأوامر" : "Command palette"}
    >
      {/* Bump option rows to the 44px touch minimum on phones; desktop density unchanged. */}
      <style>{`@media (max-width: 640px){.cmdk-option{min-height:44px}}`}</style>
      <div style={panel}>
        <div style={searchRow}>
          <input
            ref={inputRef}
            style={input}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSel(0); // always highlight the top match as the query narrows
            }}
            onKeyDown={onInputKey}
            placeholder={ar ? "اقفز إلى قسم…" : "Jump to a section…"}
            aria-label={ar ? "بحث الأقسام" : "Search sections"}
          />
          <button
            type="button"
            onClick={() => setOpen(false)}
            style={closeBtn}
            aria-label={ar ? "إغلاق" : "Close"}
          >
            ×
          </button>
        </div>
        <div role="listbox" aria-label={ar ? "الأقسام" : "Sections"} style={{ overflowY: "auto", padding: 6 }}>
          {filtered.length === 0 ? (
            <div style={{ padding: "18px", color: "var(--muted)", fontSize: 13, textAlign: "center" }}>
              {ar ? "لا نتائج" : "No matches"}
            </div>
          ) : (
            filtered.map((it, i) => (
              <button
                key={it.key}
                type="button"
                role="option"
                className="cmdk-option"
                aria-selected={i === sel}
                onMouseEnter={() => setSel(i)}
                onClick={() => pick(it.key)}
                style={{
                  display: "flex",
                  width: "100%",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  padding: "10px 12px",
                  borderRadius: 9,
                  border: "none",
                  cursor: "pointer",
                  textAlign: "start",
                  color: "var(--ink)",
                  background: i === sel ? "color-mix(in srgb, var(--cyan, #22d3ee) 16%, transparent)" : "transparent",
                }}
              >
                <span style={{ fontSize: 14, fontWeight: 500 }}>{it.label}</span>
                {it.group && (
                  <span
                    style={{
                      fontFamily: "var(--mono)",
                      fontSize: 11,
                      letterSpacing: "0.08em",
                      textTransform: "uppercase",
                      color: "var(--muted)",
                    }}
                  >
                    {it.group}
                  </span>
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
