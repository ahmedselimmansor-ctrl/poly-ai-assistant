"use client";

/**
 * Admin dashboard SHELL.
 *
 * Auth-gates on useAuth (loading / signed-out / non-admin), then renders the
 * fixed-sidebar + sticky-topbar layout from admin.css. The sidebar nav switches
 * between the seven section components (each self-fetches its own data). The
 * Refresh button bumps a key so the active section remounts and re-fetches.
 *
 * On <=900px the sidebar collapses to a horizontal scrollable tab strip — that
 * is handled entirely in admin.css; the markup is identical for both layouts.
 * RTL-safe: all spacing here uses logical CSS props from admin.css and no
 * physical left/right is hard-coded.
 */

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { type AdminUser } from "../lib/api";
import { useAuth } from "../lib/auth-context";
import { useUI } from "../lib/ui-context";
import "./admin.css";

import {
  IconActivity,
  IconBolt,
  IconBook,
  IconCard,
  IconClock,
  IconClose,
  IconDatabase,
  IconFlag,
  IconGrid,
  IconImage,
  IconLink,
  IconMenu,
  IconMessage,
  IconPresentation,
  IconRefresh,
  IconSearch,
  IconServer,
  IconShield,
  IconUsers,
} from "./icons";
import AdminSkeleton from "./AdminSkeleton";
import CommandPalette from "./CommandPalette";
import OverviewSection from "./sections/Overview";
import UsersSection from "./sections/Users";
import RevenueSection from "./sections/Revenue";
import UsageSection from "./sections/Usage";
import AuditSection from "./sections/Audit";
import SystemSection from "./sections/System";
import MediaSection from "./sections/Media";
import ProjectsSection from "./sections/Projects";
import DecksSection from "./sections/Decks";
import JobsSection from "./sections/Jobs";
import SharesSection from "./sections/Shares";
import FeaturesSection from "./sections/Features";
import LedgerSection from "./sections/Ledger";
import ChatsSection from "./sections/Chats";

/* ── Section registry ──────────────────────────────────────────────────────── */
type SectionKey =
  | "overview" | "users" | "revenue" | "ledger"
  | "media" | "projects" | "decks" | "chats"
  | "jobs" | "usage"
  | "shares" | "audit"
  | "features" | "system";

type GroupKey = "" | "people" | "money" | "content" | "ops" | "safety" | "platform";

type SectionProps = { me: AdminUser | null };

type SectionDef = {
  key: SectionKey;
  group: GroupKey;
  label: string;
  labelAr: string;
  title: string;
  titleAr: string;
  subtitle: string;
  subtitleAr: string;
  icon: ReactNode;
  Component: (props: SectionProps) => ReactNode;
};

/** Nav groups, in display order. Overview (group "") renders above all. */
const GROUPS: { key: GroupKey; label: string; labelAr: string }[] = [
  { key: "people", label: "People", labelAr: "الأشخاص" },
  { key: "money", label: "Money", labelAr: "المالية" },
  { key: "content", label: "Content", labelAr: "المحتوى" },
  { key: "ops", label: "Operations", labelAr: "العمليات" },
  { key: "safety", label: "Trust & Safety", labelAr: "الثقة والأمان" },
  { key: "platform", label: "Platform", labelAr: "المنصة" },
];

const SECTIONS: SectionDef[] = [
  {
    key: "overview", group: "",
    label: "Overview", labelAr: "نظرة عامة",
    title: "Overview", titleAr: "نظرة عامة",
    subtitle: "Platform health, growth, and revenue at a glance.",
    subtitleAr: "صحة المنصة والنمو والإيرادات في لمحة.",
    icon: <IconGrid />, Component: OverviewSection,
  },
  {
    key: "users", group: "people",
    label: "Users", labelAr: "المستخدمون",
    title: "Users", titleAr: "المستخدمون",
    subtitle: "Search, inspect, and manage every account.",
    subtitleAr: "ابحث وافحص وأدِر كل حساب.",
    icon: <IconUsers />, Component: UsersSection,
  },
  {
    key: "revenue", group: "money",
    label: "Revenue", labelAr: "الإيرادات",
    title: "Revenue", titleAr: "الإيرادات",
    subtitle: "Payments, MRR, and billing activity.",
    subtitleAr: "المدفوعات والإيرادات المتكرّرة ونشاط الفواتير.",
    icon: <IconCard />, Component: RevenueSection,
  },
  {
    key: "ledger", group: "money",
    label: "Credit Ledger", labelAr: "سجل الأرصدة",
    title: "Credit Ledger", titleAr: "سجل الأرصدة",
    subtitle: "Every credit movement, line by line.",
    subtitleAr: "كل حركة رصيد سطرًا بسطر.",
    icon: <IconBook />, Component: LedgerSection,
  },
  {
    key: "media", group: "content",
    label: "Media", labelAr: "الوسائط",
    title: "Media", titleAr: "الوسائط",
    subtitle: "Generated images and videos.",
    subtitleAr: "الصور والفيديوهات المولّدة.",
    icon: <IconImage />, Component: MediaSection,
  },
  {
    key: "projects", group: "content",
    label: "Projects", labelAr: "المشاريع",
    title: "Projects", titleAr: "المشاريع",
    subtitle: "RAG knowledge bases.",
    subtitleAr: "قواعد المعرفة (RAG).",
    icon: <IconDatabase />, Component: ProjectsSection,
  },
  {
    key: "decks", group: "content",
    label: "Decks", labelAr: "العروض",
    title: "Decks", titleAr: "العروض التقديمية",
    subtitle: "Finished presentations.",
    subtitleAr: "العروض التقديمية المكتملة.",
    icon: <IconPresentation />, Component: DecksSection,
  },
  {
    key: "chats", group: "content",
    label: "Chats", labelAr: "المحادثات",
    title: "Chats", titleAr: "المحادثات",
    subtitle: "Chat sessions (metadata only).",
    subtitleAr: "جلسات المحادثة (بيانات وصفية فقط).",
    icon: <IconMessage />, Component: ChatsSection,
  },
  {
    key: "jobs", group: "ops",
    label: "Jobs", labelAr: "المهام",
    title: "Jobs", titleAr: "المهام",
    subtitle: "Async deck-generation jobs.",
    subtitleAr: "مهام توليد العروض غير المتزامنة.",
    icon: <IconClock />, Component: JobsSection,
  },
  {
    key: "usage", group: "ops",
    label: "Usage", labelAr: "الاستخدام",
    title: "Usage", titleAr: "الاستخدام",
    subtitle: "Credit consumption across models and operations.",
    subtitleAr: "استهلاك الأرصدة عبر الموديلات والعمليات.",
    icon: <IconActivity />, Component: UsageSection,
  },
  {
    key: "shares", group: "safety",
    label: "Shares", labelAr: "المشاركات",
    title: "Shares", titleAr: "المشاركات العامة",
    subtitle: "Public share snapshots.",
    subtitleAr: "لقطات المشاركة العامة.",
    icon: <IconLink />, Component: SharesSection,
  },
  {
    key: "audit", group: "safety",
    label: "Audit", labelAr: "التدقيق",
    title: "Audit log", titleAr: "سجل التدقيق",
    subtitle: "Every administrative and security-relevant action.",
    subtitleAr: "كل إجراء إداري أو أمني.",
    icon: <IconShield />, Component: AuditSection,
  },
  {
    key: "features", group: "platform",
    label: "Features", labelAr: "الميزات",
    title: "Features", titleAr: "الميزات",
    subtitle: "Per-user feature customisations.",
    subtitleAr: "تخصيصات الميزات لكل مستخدم.",
    icon: <IconFlag />, Component: FeaturesSection,
  },
  {
    key: "system", group: "platform",
    label: "System", labelAr: "النظام",
    title: "System", titleAr: "النظام",
    subtitle: "Plans, model registry, and service health.",
    subtitleAr: "الخطط وسجل الموديلات وصحة الخدمة.",
    icon: <IconServer />, Component: SystemSection,
  },
];

export default function AdminPage() {
  const { user, loading } = useAuth();
  const ar = useUI().locale === "ar";
  const [active, setActive] = useState<SectionKey>("overview");
  // Bumped by Refresh to force-remount the active section (re-runs its fetch).
  const [refreshNonce, setRefreshNonce] = useState(0);
  // Refresh feedback: each section owns its fetch lifecycle, so the shell drives
  // a brief busy window (spinning + disabled button) keyed to the remount. The
  // button re-enables when the window elapses — long enough to read as deliberate
  // feedback, never a flash. Tracked via a ref so rapid clicks don't leak timers.
  const [refreshing, setRefreshing] = useState(false);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Mobile nav: the sidebar is an off-canvas drawer toggled by the topbar
  // hamburger (≤900px only). Closes on the X, backdrop, Escape, or a selection.
  const [navOpen, setNavOpen] = useState(false);
  // Per-section nav-button refs so we can scroll the ACTIVE tab into view on the
  // mobile top tab-strip (overflow-x scroller). On desktop the nav doesn't
  // overflow, so scrollIntoView is a no-op there — behavior stays mobile-scoped.
  const navItemRefs = useRef<Partial<Record<SectionKey, HTMLButtonElement | null>>>({});
  // Platform-aware ⌘K vs Ctrl+K keycap. Default to the Mac glyph on the server
  // and correct on mount so there is no SSR/hydration mismatch.
  const [isMac, setIsMac] = useState(true);
  useEffect(() => {
    if (typeof navigator !== "undefined") {
      setIsMac(/Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || ""));
    }
  }, []);

  const section = useMemo(
    () => SECTIONS.find((s) => s.key === active) ?? SECTIONS[0],
    [active],
  );

  // Localized items for the ⌘K palette (label + its group, for context).
  const paletteItems = useMemo(
    () =>
      SECTIONS.map((s) => {
        const g = GROUPS.find((x) => x.key === s.group);
        return {
          key: s.key,
          label: ar ? s.labelAr : s.label,
          group: g ? (ar ? g.labelAr : g.label) : "",
        };
      }),
    [ar],
  );

  // Keep the active tab visible in the horizontal tab-strip: when the selection
  // changes (and on first mount) bring the active button into view. inline:
  // "nearest" only nudges the overflowing strip — never the page's block scroll —
  // and is RTL-safe. block:"nearest" avoids any vertical jump on desktop.
  useEffect(() => {
    const el = navItemRefs.current[active];
    if (!el) return;
    el.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [active]);

  // Clear any pending refresh timer on unmount so it never fires post-teardown.
  useEffect(() => () => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
  }, []);

  // Deep-link: honour ?section= on first mount so a bookmarked/shared admin URL
  // opens straight to that section. Read once (effect → no SSR mismatch);
  // subsequent in-app switches are driven by switchTo, which writes the URL.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const s = new URLSearchParams(window.location.search).get("section");
    if (s && SECTIONS.some((x) => x.key === s)) setActive(s as SectionKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Close the mobile nav drawer on Escape.
  useEffect(() => {
    if (!navOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setNavOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navOpen]);

  function handleRefresh() {
    setRefreshNonce((n) => n + 1); // force-remount → section refetches
    setRefreshing(true);
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => setRefreshing(false), 650);
  }

  // Switching sections also remounts the target section (fresh fetch + the
  // admin-section-in fade/slide). Cancel any in-flight refresh-busy state so the
  // Refresh button doesn't appear stuck spinning on the newly-shown section.
  function switchTo(key: SectionKey) {
    setNavOpen(false); // picking a section closes the mobile drawer
    if (key === active) return;
    if (refreshTimer.current) {
      clearTimeout(refreshTimer.current);
      refreshTimer.current = null;
    }
    setRefreshing(false);
    setActive(key);
    // Bookmarkable: reflect the section in the URL. Drop any prior section's
    // filter params (they are section-specific) by writing a clean query.
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", `${window.location.pathname}?section=${key}`);
    }
  }

  // While auth resolves, render the SAME shared shell skeleton the route
  // loading.tsx uses, so the gate and the route placeholder are identical and
  // mirror the real fixed-sidebar + topbar + KPI/chart layout.
  if (loading) {
    return <AdminSkeleton />;
  }

  if (!user) {
    return (
      <div className="admin-layout">
        <div className="admin-loading">
          <div className="admin-blocked">
            You need to sign in to view the admin panel.{" "}
            <Link href="/login" style={{ color: "var(--cyan)" }}>Sign in</Link>.
          </div>
        </div>
      </div>
    );
  }

  if (!user.isAdmin) {
    return (
      <div className="admin-layout">
        <div className="admin-loading">
          <div className="admin-blocked">
            Admin access required. Ask an administrator to promote your account, or set
            BOOTSTRAP_ADMIN_EMAIL to your address and restart the backend.
          </div>
        </div>
      </div>
    );
  }

  // user is the authenticated admin; AdminUser is structurally a User, so it
  // satisfies the { id, email, isAdmin } shape every section expects.
  const me: AdminUser = user;
  const Section = section.Component;

  const renderNavItem = (s: SectionDef) => (
    <button
      key={s.key}
      ref={(el) => {
        navItemRefs.current[s.key] = el;
      }}
      type="button"
      className="admin-nav-item"
      data-active={s.key === active}
      aria-current={s.key === active ? "page" : undefined}
      onClick={() => switchTo(s.key)}
    >
      {s.icon}
      <span>{ar ? s.labelAr : s.label}</span>
    </button>
  );

  return (
    <div className="admin-layout" data-nav-open={navOpen || undefined}>
      <CommandPalette items={paletteItems} onPick={(k) => switchTo(k as SectionKey)} ar={ar} />
      {navOpen && (
        <button
          type="button"
          className="admin-nav-backdrop"
          aria-label={ar ? "إغلاق القائمة" : "Close menu"}
          onClick={() => setNavOpen(false)}
        />
      )}
      <aside className="admin-sidebar">
        <div className="admin-brand">
          <span className="admin-brand-mark" aria-hidden>
            <IconBolt />
          </span>
          <span className="admin-brand-text">
            <strong>Poly AI Assistant</strong>
            <span>{ar ? "الإدارة" : "Admin"}</span>
          </span>
          <button
            type="button"
            className="admin-nav-close"
            onClick={() => setNavOpen(false)}
            aria-label={ar ? "إغلاق القائمة" : "Close menu"}
          >
            <IconClose />
          </button>
        </div>

        <nav className="admin-nav" aria-label={ar ? "أقسام الإدارة" : "Admin sections"}>
          {SECTIONS.filter((s) => s.group === "").map(renderNavItem)}
          {GROUPS.map((g) => {
            const items = SECTIONS.filter((s) => s.group === g.key);
            if (items.length === 0) return null;
            return (
              <div className="admin-nav-group" key={g.key}>
                <div className="admin-nav-group-label">{ar ? g.labelAr : g.label}</div>
                {items.map(renderNavItem)}
              </div>
            );
          })}
        </nav>

        <div className="admin-nav-foot">
          <Link href="/" style={{ color: "inherit", textDecoration: "none" }}>
            {ar ? "لوحة التحكم ←" : "← Dashboard"}
          </Link>
        </div>
      </aside>

      <main className="admin-main">
        <header className="admin-topbar">
          <button
            type="button"
            className="admin-mobile-nav-btn"
            onClick={() => setNavOpen(true)}
            aria-label={ar ? "فتح القائمة" : "Open menu"}
            aria-expanded={navOpen}
          >
            <IconMenu />
          </button>
          <div className="admin-topbar-title">
            <h1>{ar ? section.titleAr : section.title}</h1>
            <span>{ar ? section.subtitleAr : section.subtitle}</span>
          </div>

          <div className="admin-topbar-actions">
            <button
              type="button"
              className="admin-btn ghost sm admin-cmdk-btn"
              onClick={() => window.dispatchEvent(new Event("admin:palette-open"))}
              title={`${ar ? "لوحة الأوامر" : "Command palette"} (${isMac ? "⌘K" : "Ctrl+K"})`}
              aria-label={ar ? "افتح لوحة الأوامر" : "Open command palette"}
            >
              <IconSearch />
              <span className="admin-cmdk-hint">{isMac ? "⌘K" : "Ctrl K"}</span>
            </button>
            <button
              type="button"
              className="admin-btn"
              onClick={handleRefresh}
              disabled={refreshing}
              data-busy={refreshing || undefined}
              aria-busy={refreshing || undefined}
              title={ar ? "أعد تحميل هذا القسم" : "Reload this section"}
            >
              <IconRefresh />
              <span>{refreshing ? (ar ? "جارٍ التحديث…" : "Refreshing…") : ar ? "تحديث" : "Refresh"}</span>
            </button>

            <div className="admin-me">
              <span className="admin-me-avatar" aria-hidden>
                {(me.email[0] ?? "?").toUpperCase()}
              </span>
              <span>{me.email}</span>
            </div>
          </div>
        </header>

        {/* The content wrapper owns the centered, padded page column so EVERY
            section is laid out identically — whether it renders a `.admin-section`
            or a bare Fragment. The key lives here (not on <Section>) so switching
            sections / Refresh remounts the whole subtree: the section re-runs its
            fetch from a clean state and the fade-in re-triggers. */}
        <div className="admin-content" key={`${section.key}:${refreshNonce}`}>
          <Section me={me} />
        </div>
      </main>
    </div>
  );
}

