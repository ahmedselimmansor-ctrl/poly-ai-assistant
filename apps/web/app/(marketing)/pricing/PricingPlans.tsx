"use client";

import Link from "next/link";
import { useId } from "react";
import { MktIcon } from "../mkt-icons";

// DES-13: interactive pricing island. Lives in its own client module so the
// server pricing/page.tsx can keep exporting `metadata` (client components may
// not). Renders the unified 3-tier plan grid (Free/Pro/Max). All three cards get
// the same gradient ring + glow; Pro is distinguished only by its primary CTA.
//
// There is no annual billing: Polar (internal/payments/plans.go) only has
// monthly products configured. This component used to render a Monthly/
// Annual toggle with a derived "~2 months free" annual price, but that
// billing option never actually existed on the backend, so it was removed outright
// rather than left as a dead/misleading UI affordance.

type Plan = {
  name: string;
  slug: string; // ELT-10: signup deep-link plan identifier
  monthly: number; // USD / mo (0 = free)
  blurb: string;
  cta: string;
  anchor: string; // DES-13 per-tier value line
  features: string[];
};

const PLANS: Plan[] = [
  {
    name: "Free",
    slug: "free",
    monthly: 0,
    blurb: "The real product, at no cost. No card required.",
    cta: "Start free",
    anchor: "≈ 20 chat replies or 2 images / mo",
    features: [
      "200 credits every month",
      "Qwen 3.7 Flash chat, with image input",
      "Nano Banana 2 Lite image",
      "Projects with files & memory",
    ],
  },
  {
    name: "Pro",
    slug: "pro",
    monthly: 20,
    blurb: "More room for everyday chat across the open models.",
    cta: "Get Pro",
    anchor: "≈ 100 chat replies or 12 images / mo",
    // These lists are hand-maintained here and are NOT derived from the backend,
    // despite what payments/plans.go claims — that drift is exactly how this card
    // ended up omitting GPT 5.6 Luna (which had moved down into Pro) while naming
    // "Qwen 3.7 Plus & Flash" and then repeating Qwen 3.7 Plus on the next line.
    // The tier authority is proModels in backend/internal/billing/plans.go; check
    // this against it whenever a model changes tier.
    features: [
      "1,000 credits every month",
      "Everything in Free, plus:",
      "Gemini Pro 3.1, GPT 5.6 Luna & Grok 4.5",
      "Qwen 3.8 Max & Qwen 3.7 Plus",
      "Image input on every model except Grok",
    ],
  },
  {
    name: "Max",
    slug: "max",
    monthly: 167,
    blurb: "Every model we offer, with the highest limits.",
    cta: "Get Max",
    anchor: "≈ 835 chat replies or 100 images / mo",
    features: [
      "8,350 credits every month",
      "Everything in Pro, plus:",
      "Claude Opus 5 & Sonnet 5",
      // Luna dropped from this line: it sits in Pro now, so naming it under
      // "Everything in Pro, plus:" advertised it as a Max-only upgrade.
      "GPT 5.6 Sol & Terra",
      "All 10 text models, plus every image model",
    ],
  },
];

export default function PricingPlans() {
  const groupId = useId();

  return (
    <>
      <div className="mkt-plan-grid" aria-describedby={`${groupId}-note`}>
        {PLANS.map((plan) => {
          const isFree = plan.monthly === 0;
          // All three cards are styled identically on purpose: same gradient ring +
          // glow (marketing.css `.mkt-plan`) and the same primary-gradient CTA. The
          // old `mkt-plan--featured` variant, the "Most popular" badge, the -8px
          // box-model lift and the secondary-button fallback singled Pro out and left
          // Free and Max looking flat beside it; they are all gone. Nothing here
          // ranks the plans now; the prices do that.
          return (
            <div key={plan.name} className="mkt-plan">
              <h3 className="mkt-plan-name">{plan.name}</h3>
              <div className="mkt-price">
                ${plan.monthly}
                <small>{isFree ? " forever" : "/mo"}</small>
              </div>
              <p className="mkt-plan-anchor">{plan.anchor}</p>
              <p className="mkt-sub" style={{ marginTop: 4 }}>
                {plan.blurb}
              </p>
              <Link
                href={isFree ? "/signup" : `/signup?plan=${plan.slug}`}
                className="mkt-btn mkt-btn-primary"
              >
                {plan.cta}
              </Link>
              <ul className="mkt-plan-features">
                {/* "Everything in X, plus:" is a divider label, not a feature,
                    rendered without the green checkmark (.mkt-plan-divider). */}
                {plan.features.map((f) =>
                  f.endsWith("plus:") ? (
                    <li key={f} className="mkt-plan-divider">
                      {f}
                    </li>
                  ) : (
                    <li key={f}>{f}</li>
                  ),
                )}
              </ul>
            </div>
          );
        })}
      </div>

      {/* DES-13: under-grid trust / security row. */}
      <div className="mkt-security-row" id={`${groupId}-note`}>
        <span className="mkt-security-pill">
          {MktIcon.shield}
          Card billed securely via Polar
        </span>
        <span className="mkt-security-pill">
          {MktIcon.shield}
          Cancel anytime, no lock-in
        </span>
        {/* ELT-19: 14-day refund guarantee, links to the refund policy. */}
        <Link href="/refund" className="mkt-security-pill">
          {MktIcon.shield}
          14-day refund guarantee
        </Link>
        <span className="mkt-security-pill">
          {MktIcon.shield}
          Your Projects and data stay yours
        </span>
      </div>
    </>
  );
}
