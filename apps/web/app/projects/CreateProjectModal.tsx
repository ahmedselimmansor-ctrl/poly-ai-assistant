"use client";

import React, { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useUI } from "../lib/ui-context";
import { Modal } from "../components/Modal";
import "./projects.css";

// A small, curated set of project icons. The default (first) is the folder.
const PROJECT_ICONS = [
  "📁", "📚", "🔬", "💼", "🧠", "🎓",
  "📝", "💡", "🚀", "⚖️", "🩺", "🌐",
];

// CreateProjectModal — shared create-project dialog used by both the /projects
// index header and the sidebar's "+ New project" button. A stacked, labeled form
// (keyboard-accessible icon picker + a labeled name field + an optional
// description) with a Cancel / Create footer. On submit it calls
// onCreate(name, icon, description); the caller decides where to navigate after.
export function CreateProjectModal({
  open,
  onClose,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  onCreate: (name: string, icon: string, description: string) => Promise<void>;
}) {
  const { s } = useUI();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [icon, setIcon] = useState("📁");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);

  // Reset the form whenever the dialog (re)opens.
  useEffect(() => {
    if (open) {
      setName(""); setDescription(""); setIcon("📁");
      setPickerOpen(false); setSaving(false);
    }
  }, [open]);

  // Close the icon picker on outside click / Escape.
  useEffect(() => {
    if (!pickerOpen) return;
    function onDoc(e: MouseEvent) {
      if (!pickerRef.current?.contains(e.target as Node)) setPickerOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") { e.stopPropagation(); setPickerOpen(false); }
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [pickerOpen]);

  async function submit() {
    const n = name.trim();
    if (!n || saving) return;
    setSaving(true);
    try {
      await onCreate(n, icon.trim() || "📁", description.trim());
      onClose();
    } catch (e) {
      // Leave the dialog open AND toast why, so a failed create isn't silent.
      toast.error((e as { error?: string })?.error || s.createFailed);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={s.createProject} width={460}>
      <div className="sp-create-row">
        {/* Keyboard-accessible icon picker: a real button that opens a small
            grid of emoji choices. Defaults to 📁. */}
        <div className="sp-icon-pick" ref={pickerRef} style={{ position: "relative" }}>
          <button
            type="button"
            className="sp-icon-tile"
            aria-label={s.chooseIcon}
            aria-haspopup="true"
            aria-expanded={pickerOpen}
            onClick={() => setPickerOpen((v) => !v)}
            style={{ cursor: "pointer" }}
          >
            <span aria-hidden="true">{icon}</span>
          </button>
          {pickerOpen && (
            <div
              className="sp-card-menu"
              role="menu"
              aria-label={s.chooseIcon}
              style={{
                position: "absolute",
                top: "calc(100% + 6px)", insetInlineStart: 0, zIndex: 30,
                display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: 2,
                width: "max-content", maxWidth: 240,
              }}
            >
              {PROJECT_ICONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  role="menuitemradio"
                  aria-checked={icon === emoji}
                  aria-label={emoji}
                  className="sp-card-menu-item"
                  onClick={() => { setIcon(emoji); setPickerOpen(false); }}
                  style={{
                    justifyContent: "center", padding: 6, fontSize: 20,
                    minWidth: 44, minHeight: 44,
                    background: icon === emoji ? "var(--bg-2)" : undefined,
                  }}
                >
                  <span aria-hidden="true">{emoji}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="sp-field" style={{ flex: 1, minWidth: 0 }}>
          <label className="sp-field-label" htmlFor="sp-name">{s.projectNameLabel}</label>
          <input
            id="sp-name"
            type="text"
            className="feat-modal-input"
            placeholder={s.projectNamePlaceholder}
            value={name}
            dir="auto"
            maxLength={200}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } }}
            autoFocus
          />
        </div>
      </div>
      <div className="sp-field" style={{ marginTop: 14 }}>
        <label className="sp-field-label" htmlFor="sp-desc">{s.projectDescriptionLabel}</label>
        <textarea
          id="sp-desc"
          className="feat-modal-input"
          placeholder={s.projectDescriptionPlaceholder}
          value={description}
          dir="auto"
          rows={3}
          maxLength={2000}
          onChange={(e) => setDescription(e.target.value)}
          style={{ resize: "vertical", minHeight: 64 }}
        />
      </div>
      <div className="feat-modal-foot">
        <button
          type="button"
          className="feat-btn-secondary"
          onClick={onClose}
          disabled={saving}
        >{s.cancel}</button>
        <button
          type="button"
          className="feat-btn-primary"
          onClick={submit}
          disabled={saving || !name.trim()}
        >{saving ? s.saving : s.createProject}</button>
      </div>
    </Modal>
  );
}
