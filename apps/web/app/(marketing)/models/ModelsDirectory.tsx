"use client";

import { useMemo, useState } from "react";
import type { CSSProperties, ReactElement } from "react";
import Link from "next/link";
import { modelsByType, planLabel, TYPE_LABEL, type ModelEntry, type ModelType, type PlanTier } from "./catalog";
import { MktIcon } from "../mkt-icons";
import { MAKER_MARK } from "../maker-marks";

// The official maker marks live in the server-safe ../maker-marks module (so
// server components like the /product logo wall can use them too); re-export
// here for compatibility with existing importers.
export { MAKER_MARK } from "../maker-marks";

// DES-14 — the filterable, branded model directory.
//
// This is the client half of /models: the static hero + copy stay in the
// server page.tsx, while the grid (which needs interactive maker/plan filters)
// lives here. It renders each model card with a monochrome MAKER_MARK so the
// directory reads as branded rather than a wall of generic type glyphs, and
// titles each group with the shared .mkt-h2 + count.

const ICON: Record<ModelType, ReactElement> = {
  chat: MktIcon.chat,
  image: MktIcon.image,
  // ModelType still allows "video" (see catalog.ts) even though no model here
  // has that type anymore — this key only exists to satisfy the Record.
  video: MktIcon.video,
};


// Per-maker accent hue (tokens.css) so each provider's icon tile and flagship
// border read in a brand-adjacent color instead of one uniform tint.
// Every value here MUST be a token that tokens.css actually declares in BOTH
// themes: an undefined var() makes --card-accent guaranteed-invalid, which
// silently kills the .mkt-card-ic color/tint/border (border-style falls back to
// none) and the .mkt-card-arrow accent for every card of that maker.
const MAKER_HUE: Record<string, string> = {
  Anthropic: "var(--orange)",
  OpenAI: "var(--green)",
  // The token set has no --blue, and there are 9 makers for 8 hue tokens, so a
  // straight --indigo here would have collided with DeepSeek below. Mix toward
  // cyan instead: lands on Google's blue AND stays distinct from every token.
  Google: "color-mix(in srgb, var(--indigo) 55%, var(--cyan))",
  Alibaba: "var(--purple)",
  "Zhipu AI": "var(--cyan)",
  DeepSeek: "var(--indigo)",
  xAI: "var(--fuchsia)",
  "Poly AI Assistant": "var(--rose)",
};

const TYPE_ORDER: ModelType[] = ["chat", "image"];

// The plan tiers that unlock the flagship / max-capability models. Cards for
// these get a resting --card-accent border so the directory signals its top
// tier at a glance (DES-14).
const FLAGSHIP_PLANS: PlanTier[] = ["max"];

type MakerFilter = "all" | string;
type PlanFilter = "all" | PlanTier;

function ModelCard({ m }: { m: ModelEntry }) {
  const isFlagship = FLAGSHIP_PLANS.includes(m.plan);
  const cardStyle = {
    textDecoration: "none",
    ["--card-accent"]: MAKER_HUE[m.maker] ?? "var(--cyan)",
    ...(isFlagship
      ? { borderColor: "color-mix(in srgb, var(--card-accent) 45%, var(--border))" }
      : {}),
  } as CSSProperties;
  return (
    <Link href={`/models/${m.slug}`} className="mkt-card" style={cardStyle}>
      {/* Official maker mark, tinted to the provider's brand hue via
          --card-accent — replaces the generic per-type glyph so every card is
          recognizable at a glance (the section header already carries the type). */}
      <span className="mkt-card-ic">{MAKER_MARK[m.maker] ?? ICON[m.type]}</span>
      <h3 className="mkt-h3">{m.name}</h3>
      <p style={{ marginBottom: 8 }}>{m.taglineEn}</p>
      {/* Capability pills, mirrored from the in-app model picker (catalog
          pills ← app/lib/models.ts) so the card surfaces PHOTOREAL/HD/REASONING
          tags at a glance, tinted to the maker's --card-accent. */}
      {m.pills.en.length > 0 && (
        <span
          style={{
            display: "flex",
            gap: "clamp(4px, 1.5vw, 6px)",
            flexWrap: "wrap",
            marginBottom: 10,
            minWidth: 0,
            maxWidth: "100%",
          }}
        >
          {m.pills.en.map((pill) => (
            <span key={pill} className="mkt-chip mkt-chip--on">{pill}</span>
          ))}
        </span>
      )}
      <span
        style={{
          marginTop: "auto",
          display: "flex",
          gap: "clamp(4px, 1.5vw, 8px)",
          alignItems: "center",
          flexWrap: "wrap",
          minWidth: 0,
          maxWidth: "100%",
        }}
      >
        {/* Data chips, not eyebrows — the gradient eyebrow pill is reserved
            for the hero + one conversion moment (DES-3). */}
        <span className="mkt-chip">{m.maker}</span>
        <span className="mkt-chip mkt-chip--plan">{planLabel(m.plan)}</span>
      </span>
    </Link>
  );
}

export function ModelsDirectory() {
  const [maker, setMaker] = useState<MakerFilter>("all");
  const [plan, setPlan] = useState<PlanFilter>("all");

  // Distinct makers, in catalog order, for the maker filter chips.
  const makers = useMemo(() => {
    const seen: string[] = [];
    for (const t of TYPE_ORDER) {
      for (const m of modelsByType(t)) {
        if (!seen.includes(m.maker)) seen.push(m.maker);
      }
    }
    return seen;
  }, []);

  const matches = (m: ModelEntry) =>
    (maker === "all" || m.maker === maker) && (plan === "all" || m.plan === plan);

  const groups = TYPE_ORDER.map((type) => ({
    type,
    list: modelsByType(type).filter(matches),
  })).filter((g) => g.list.length > 0);

  // Total across all visible groups, so the aria-live region can announce the
  // result of every filter change to screen-reader users.
  const shownCount = groups.reduce((n, g) => n + g.list.length, 0);

  // Tiers collapsed from 5 to 3 (free/pro/max) — "go" and "plus" chips were
  // dropped since no catalog entry uses those plan values anymore (they'd
  // always render zero results).
  const planChips: { value: PlanFilter; label: string }[] = [
    { value: "all", label: "All plans" },
    { value: "free", label: "Free" },
    { value: "pro", label: "Pro" },
    { value: "max", label: "Max" },
  ];

  return (
    <>
      {/* Filter bar — by maker, then by plan tier. */}
      <div className="mkt-filter-bar" role="group" aria-label="Filter models">
        <button
          type="button"
          className={`mkt-filter-chip${maker === "all" ? " mkt-filter-chip--on" : ""}`}
          aria-pressed={maker === "all"}
          onClick={() => setMaker("all")}
        >
          All makers
        </button>
        {makers.map((mk) => (
          <button
            key={mk}
            type="button"
            className={`mkt-filter-chip${maker === mk ? " mkt-filter-chip--on" : ""}`}
            aria-pressed={maker === mk}
            onClick={() => setMaker(mk)}
          >
            <span className="mkt-maker-mark" aria-hidden="true">{MAKER_MARK[mk] ?? ICON.chat}</span>
            {mk}
          </button>
        ))}
      </div>
      <div className="mkt-filter-bar" role="group" aria-label="Filter by plan" style={{ marginBlockStart: 10 }}>
        {planChips.map((p) => (
          <button
            key={p.value}
            type="button"
            className={`mkt-filter-chip${plan === p.value ? " mkt-filter-chip--on" : ""}`}
            aria-pressed={plan === p.value}
            onClick={() => setPlan(p.value)}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Results region — announced on every filter change so screen-reader
          users hear the new count instead of a silent grid re-render. */}
      <div role="status" aria-live="polite">
        <span
          style={{
            position: "absolute",
            width: 1,
            height: 1,
            padding: 0,
            margin: -1,
            overflow: "hidden",
            clip: "rect(0 0 0 0)",
            whiteSpace: "nowrap",
            border: 0,
          }}
        >
          {shownCount === 0 ? "No models match those filters" : `${shownCount} models shown`}
        </span>
        {groups.length === 0 ? (
          <p className="mkt-sub" style={{ marginBlockStart: 32 }}>
            No models match those filters yet. Try a different maker or plan.
          </p>
        ) : (
          groups.map((g) => (
            <div key={g.type} style={{ marginTop: 44 }}>
              <h2 className="mkt-h2" style={{ fontSize: 28 }}>
                {TYPE_LABEL[g.type].en}s{" "}
                <span style={{ color: "var(--muted-2)", fontFamily: "var(--sans)", fontWeight: 600, fontSize: 20 }}>
                  ({g.list.length})
                </span>
              </h2>
              <div className="mkt-grid">
                {g.list.map((m) => (
                  <ModelCard key={m.slug} m={m} />
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </>
  );
}
