"use client";

import React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { I, FEATURE_ICONS } from "../../icons";
import { useUI } from "../../lib/ui-context";
import { usePrefs, prefs } from "../../lib/store";
import { SidebarAccount } from "../../components/Sidebar";
import type { FeatureMeta } from "../../i18n";

// PresentationSidebar — the section sidebar for the Presentation feature.
// Brand · New presentation (the composer) · Your decks · account menu (only
// when signed in). Collapsible (open/close) like the chat / image / video
// sidebars, so the whole app reads as one consistent shell.
export function PresentationSidebar({ meta, onMobileClose }: { meta: FeatureMeta; onMobileClose?: () => void }) {
  const { locale } = useUI();
  const ar = locale === "ar";
  const params = useSearchParams();
  const onDecks = params?.get("view") === "decks";
  const { subSidebarCollapsed } = usePrefs();

  return (
    <aside className="feat-subsb pst-sidebar" data-color={meta.color} data-collapsed={subSidebarCollapsed} aria-label={meta.label}>
      {/* Mobile drawer close (X) — pinned to the drawer's inner edge (CSS hides
          it on desktop); matches the home sidebar's close handle. */}
      <button type="button" className="feat-subsb-close" onClick={onMobileClose}
        aria-label={ar ? "إغلاق" : "Close"} title={ar ? "إغلاق" : "Close"}>
        {I.x}
      </button>
      {/* Top bar: Home (back to Chat) on the leading edge + the collapse toggle
          pinned to the trailing edge of the sidebar. */}
      <div className="pst-sb-top">
        <Link href="/" className="feat-subsb-back" onClick={onMobileClose} title={ar ? "الرئيسية" : "Home"} aria-label={ar ? "الرئيسية" : "Home"}>
          {ar ? I.arrowR : I.arrowL}
          <span className="feat-subsb-back-lbl">{ar ? "الرئيسية" : "Home"}</span>
        </Link>
        <button
          type="button"
          className="feat-subsb-collapse"
          onClick={prefs.toggleSubSidebar}
          aria-label={subSidebarCollapsed ? (ar ? "توسيع الشريط" : "Expand sidebar") : (ar ? "طي الشريط" : "Collapse sidebar")}
          title={subSidebarCollapsed ? (ar ? "توسيع" : "Expand") : (ar ? "طي" : "Collapse")}
        >
          {I.sidebar}
        </button>
      </div>
      <div className="pst-sb-head">
        <Link href="/" className="pst-sb-brand" aria-label="Poly AI Assistant">
          <img src="/aiworkspace-icon.png" alt="" aria-hidden="true" className="sb-brand-icon" />
          <span className="pst-sb-wm">Poly AI Assistant</span>
        </Link>
      </div>

      <Link
        href="/features/presentation"
        className="feat-subsb-new"
        data-active={!onDecks || undefined}
        title={ar ? "عرض جديد" : "New presentation"}
        onClick={() => { if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("pst:new")); onMobileClose?.(); }}
      >
        {I.plus}
        <span className="feat-subsb-new-lbl">{ar ? "عرض جديد" : "New presentation"}</span>
      </Link>

      <Link
        href="/features/presentation?view=decks"
        className="pst-sb-row"
        data-active={onDecks || undefined}
        title={ar ? "عروضك" : "Your decks"}
        onClick={() => { if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("pst:decks")); onMobileClose?.(); }}
      >
        <span className="pst-sb-row-ico" aria-hidden="true">{FEATURE_ICONS.presentation}</span>
        <span className="pst-sb-row-lbl">{ar ? "عروضك" : "Your decks"}</span>
      </Link>

      {/* Account menu foot — only when signed in (compact when collapsed). */}
      <SidebarAccount compact={subSidebarCollapsed} />
    </aside>
  );
}
