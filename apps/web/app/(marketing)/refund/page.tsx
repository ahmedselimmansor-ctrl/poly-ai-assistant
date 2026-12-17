import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Refund Policy: Billing & Cancellations",
  description:
    "Poly AI Assistant refund policy: a 14-day good-faith refund window on first-time subscriptions, billed through our payment processor. How to request a refund or cancel.",
  alternates: {
    canonical: "/refund",
    languages: { ar: "/ar/refund", en: "/refund", "x-default": "/refund" },
  },
  openGraph: {
    title: "Refund Policy: Billing & Cancellations · Poly AI Assistant",
    description:
      "Poly AI Assistant refund policy: a 14-day good-faith refund window on first-time subscriptions, billed through our payment processor. How to request a refund or cancel.",
    url: "https://polyaiassistant.com/refund",
    type: "website",
  },
  twitter: {
    title: "Refund Policy: Billing & Cancellations · Poly AI Assistant",
    description:
      "Poly AI Assistant refund policy: a 14-day good-faith refund window on first-time subscriptions, billed through our payment processor. How to request a refund or cancel.",
  },
};

const SCHEMA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: "https://polyaiassistant.com/" },
        { "@type": "ListItem", position: 2, name: "Refund Policy", item: "https://polyaiassistant.com/refund" },
      ],
    },
    {
      "@type": "WebPage",
      name: "Refund Policy",
      url: "https://polyaiassistant.com/refund",
      description:
        "Poly AI Assistant refund policy: a 14-day good-faith refund window for first-time subscriptions, billed by card through our payment processor, plus what is non-refundable and how to cancel.",
      isPartOf: { "@type": "WebSite", name: "Poly AI Assistant", url: "https://polyaiassistant.com/" },
      publisher: { "@type": "Organization", name: "Poly AI Assistant", url: "https://polyaiassistant.com/" },
      dateModified: "2026-06-01",
    },
  ],
};

export default function RefundPolicyPage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(SCHEMA) }}
      />

      {/* Hero */}
      <section className="mkt-section mkt-hero mkt-hero--legal">
        <div className="mkt-wrap">
          <span className="mkt-eyebrow">Legal</span>
          <h1 className="mkt-h1">Refund Policy</h1>
          <p className="mkt-sub">Last updated: June 2026</p>
        </div>
      </section>

      {/* Legal body */}
      <section className="mkt-section" style={{ paddingTop: 0 }}>
        <div className="mkt-wrap">
          <div className="mkt-legal-shell">
            <aside className="mkt-toc" aria-label="On this page">
              <details className="mkt-toc-details">
                <summary className="mkt-toc-title">On this page</summary>
                <nav>
                  <ol>
                    <li><a href="#overview">1. Overview</a></li>
                    <li><a href="#free-plan">2. The Free plan</a></li>
                    <li><a href="#subscriptions">3. Subscriptions and billing</a></li>
                    <li><a href="#refund-window">4. 14-day refund window for first-time purchases</a></li>
                    <li><a href="#non-refundable">5. What is non-refundable</a></li>
                    <li><a href="#how-to-request">6. How to request a refund</a></li>
                    <li><a href="#cancellation">7. Cancellation</a></li>
                    <li><a href="#chargebacks">8. Chargebacks</a></li>
                    <li><a href="#contact">9. Contact</a></li>
                  </ol>
                </nav>
              </details>
            </aside>

            <div className="mkt-doc-card mkt-legal">
            <h2 className="mkt-h2" id="overview">1. Overview</h2>
            <p>
              This Refund Policy explains how refunds and cancellations work for paid
              subscriptions to Poly AI Assistant (&ldquo;Poly AI Assistant&rdquo;, &ldquo;we&rdquo;,
              &ldquo;us&rdquo; or &ldquo;our&rdquo;), the English and Arabic AI assistant
              available on the web. We want you to feel confident trying Poly AI Assistant, so we keep this
              policy clear and fair. It forms part of, and should be read together with, our{" "}
              <Link href="/terms">Terms of Service</Link>.
            </p>
            <p>
              In short: the Free plan never charges you, paid plans come with a 14-day good-faith
              refund window on your first subscription purchase, you can cancel at any time, and
              refunds are processed through our payment processor.
            </p>

            <h2 className="mkt-h2" id="free-plan">2. The Free plan</h2>
            <p>
              The Poly AI Assistant Free plan includes 200 monthly credits and does not require a payment
              method. Because the Free plan never charges you, there is nothing to refund. You can
              use the Free plan for as long as you like, and you can upgrade to a paid plan whenever
              you are ready.
            </p>

            <h2 className="mkt-h2" id="subscriptions">3. Subscriptions and billing</h2>
            <p>
              Poly AI Assistant paid plans are recurring subscriptions, billed monthly:
            </p>
            <ul>
              <li>
                <strong>Pro</strong>: $20 per month, including 1,000 credits.
              </li>
              <li>
                <strong>Max</strong>: $167 per month, including 8,350 credits.
              </li>
            </ul>
            <p>
              Every plan draws from a single shared monthly credit pool, where 1 credit equals one US
              cent. Paid plans are billed securely by card (Visa, Mastercard and American Express)
              through our <strong>payment processor</strong>, which handles checkout, billing,
              payment methods, and the calculation and collection of any applicable taxes and VAT. We
              work with our payment processor to review and issue eligible refunds in line with this
              policy. Paid plans are billed monthly, and you can cancel at any time.
            </p>

            <h2 className="mkt-h2" id="refund-window">4. 14-day refund window for first-time purchases</h2>
            <p>
              We offer a <strong>14-day refund window</strong> on your first subscription purchase.
              If you are a first-time subscriber to a paid plan and Poly AI Assistant is not the right fit for
              you, contact us within 14 days of that first charge and we will arrange a full refund of
              that initial payment. No long forms, no hard sell.
            </p>
            <p>
              Beyond this window, we still aim to be fair. We review every request on a good-faith
              basis and will consider refunds where there is a genuine issue, for example a
              double charge, a clear billing error, or a service problem that prevented you from
              using what you paid for. Where required by the consumer-protection laws of your
              country, you may also have additional statutory rights that this policy does not limit.
            </p>

            <h2 className="mkt-h2" id="non-refundable">5. What is non-refundable</h2>
            <p>
              To keep pricing sustainable and fair to everyone, the following are generally not
              refundable:
            </p>
            <ul>
              <li>
                <strong>Consumed credits and usage.</strong> Credits and usage already spent during a
                billing period (for example chat, deep research, image generation, and
                presentations) reflect real compute costs and are not refundable.
              </li>
              <li>
                <strong>Partial periods after the refund window.</strong> Once the 14-day window has
                passed, renewal charges and the remaining, unused portion of a current billing
                period are generally not refunded. Instead, your plan continues to work until the
                end of the period you already paid for (see Cancellation below).
              </li>
              <li>
                <strong>Repeat or abusive requests.</strong> We may decline refunds that appear to
                misuse this policy, for example repeatedly subscribing, using a large share of
                credits, and then requesting a refund.
              </li>
            </ul>

            <h2 className="mkt-h2" id="how-to-request">6. How to request a refund</h2>
            <p>
              There are two simple ways to request a refund:
            </p>
            <ul>
              <li>
                <strong>Email us</strong> at{" "}
                <a href="mailto:support@polyaiassistant.com">support@polyaiassistant.com</a> from the address on
                your account and tell us briefly what happened.
              </li>
              <li>
                <strong>Use your payment receipt.</strong> The receipt emailed to you after checkout
                includes the details needed to identify your purchase and contact billing support.
              </li>
            </ul>
            <p>
              To help us process your request quickly, please include your{" "}
              <strong>order ID</strong> (shown on your payment receipt), the email on your account,
              and the reason for the request. We aim to acknowledge refund requests within a few
              business days. Once a refund is approved, it is issued to your original payment method;
              the time it takes to appear on your statement depends on your bank or card provider.
            </p>

            <h2 className="mkt-h2" id="cancellation">7. Cancellation</h2>
            <p>
              You can <strong>cancel at any time</strong> through our payment processor&rsquo;s customer
              portal, or by contacting us at{" "}
              <a href="mailto:support@polyaiassistant.com">support@polyaiassistant.com</a>. When you cancel:
            </p>
            <ul>
              <li>
                Your paid features and credits remain active until the{" "}
                <strong>end of the current billing period</strong> you have already paid for.
              </li>
              <li>
                Your subscription <strong>does not auto-renew</strong> after cancellation, so you
                will not be charged again.
              </li>
              <li>
                At the end of the period, your account moves to the Free plan; your Projects and files
                remain associated with your account in line with our{" "}
                <Link href="/terms">Terms</Link>.
              </li>
            </ul>
            <p>
              Cancelling stops future renewals but is not by itself a refund. If you also want a
              refund of a recent charge, request one as described above so we can review it under
              this policy.
            </p>

            <h2 className="mkt-h2" id="chargebacks">8. Chargebacks</h2>
            <p>
              If you believe you have been charged in error, please contact us first at{" "}
              <a href="mailto:support@polyaiassistant.com">support@polyaiassistant.com</a>. We can almost always
              resolve billing issues faster and more easily than a bank dispute. Filing a chargeback
              or payment dispute with your bank or card provider before contacting us may result in
              your account being suspended while the dispute is investigated. We reserve the right to
              contest chargebacks that conflict with this policy or our{" "}
              <Link href="/terms">Terms of Service</Link>.
            </p>

            <h2 className="mkt-h2" id="contact">9. Contact</h2>
            <p>
              Questions about a charge, a refund, or a cancellation? We are happy to help. Email us
              at <a href="mailto:support@polyaiassistant.com">support@polyaiassistant.com</a> and include your
              order ID so we can find your purchase quickly.
            </p>

            <p className="mkt-legal-note">
              <em>
                This Refund Policy is provided for general information and should be reviewed with
                qualified legal counsel before you rely on it. Where local consumer-protection laws
                grant you greater rights, those rights apply.
              </em>
            </p>

            <div className="mkt-cta-row" style={{ marginTop: 32 }}>
              <Link href="/pricing" className="mkt-btn mkt-btn-primary">
                View pricing
              </Link>
              <Link href="/terms" className="mkt-btn mkt-btn-ghost">
                Read the Terms
              </Link>
            </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
