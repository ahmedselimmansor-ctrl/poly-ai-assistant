import type { Metadata } from "next";
import Link from "next/link";

// Google Play requires a PUBLICLY reachable account-deletion URL that a user can
// read without signing in and without installing the app — it is submitted in the
// Play Console "Data safety" form and linked from the store listing. That is why
// this page lives in the (marketing) group (public chrome, no auth) and why
// /account-deletion is listed in middleware.ts PUBLIC: a signed-out visitor and a
// Play reviewer must both get a 200, never the /login redirect.
export const metadata: Metadata = {
  title: "Delete your account and data",
  description:
    "How to delete your Poly AI Assistant account and data: what deletion destroys, that it cannot be undone, how to request it from the app or without it.",
  alternates: {
    canonical: "/account-deletion",
    languages: { ar: "/ar/account-deletion", en: "/account-deletion", "x-default": "/account-deletion" },
  },
  openGraph: {
    title: "Delete your account and data · Poly AI Assistant",
    description:
      "How to delete your Poly AI Assistant account and data: what deletion destroys, that it cannot be undone, how to request it from the app or without it.",
    url: "https://polyaiassistant.com/account-deletion",
    type: "website",
  },
  twitter: {
    title: "Delete your account and data · Poly AI Assistant",
    description:
      "How to delete your Poly AI Assistant account and data: what deletion destroys, that it cannot be undone, how to request it from the app or without it.",
  },
};

const SCHEMA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: "https://polyaiassistant.com/" },
        { "@type": "ListItem", position: 2, name: "Account Deletion", item: "https://polyaiassistant.com/account-deletion" },
      ],
    },
    {
      "@type": "WebPage",
      name: "Account Deletion",
      url: "https://polyaiassistant.com/account-deletion",
      description:
        "How to delete your Poly AI Assistant account (web and the Android app com.aiworkspace.app), what is destroyed, and what is retained for legal and accounting reasons.",
      isPartOf: { "@type": "WebSite", name: "Poly AI Assistant", url: "https://polyaiassistant.com/" },
      publisher: { "@type": "Organization", name: "Poly AI Assistant", url: "https://polyaiassistant.com/" },
      dateModified: "2026-08-05",
    },
  ],
};

export default function AccountDeletionPage() {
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
          <h1 className="mkt-h1">Delete your account and data</h1>
          <p className="mkt-sub">Last updated: August 2026</p>
        </div>
      </section>

      {/* Body */}
      <section className="mkt-section" style={{ paddingTop: 0 }}>
        <div className="mkt-wrap">
          <div className="mkt-legal-shell">
            <aside className="mkt-toc" aria-label="On this page">
              <details className="mkt-toc-details">
                <summary className="mkt-toc-title">On this page</summary>
                <nav>
                  <ol>
                    <li><a href="#summary">Summary</a></li>
                    <li><a href="#what-gets-deleted">What deletion destroys</a></li>
                    <li><a href="#irreversible">Deletion is irreversible</a></li>
                    <li><a href="#how-to-request">How to request deletion</a></li>
                    <li><a href="#shared-links">Links you made public</a></li>
                    <li><a href="#what-we-keep">What we keep, and for how long</a></li>
                    <li><a href="#device-data">Data on your Android device</a></li>
                    <li><a href="#contact-us">Contact us</a></li>
                  </ol>
                </nav>
              </details>
            </aside>

            <div className="mkt-doc-card mkt-legal">
            <h2 className="mkt-h2" id="summary">Summary</h2>
            <p>
              This page explains how to delete your Poly AI Assistant account and the data attached to
              it. It applies to the website at <Link href="/">polyaiassistant.com</Link> and to the
              Poly AI Assistant Android app (package <strong>com.aiworkspace.app</strong>). Both use the
              same account, so deleting the account deletes it everywhere.
            </p>
            <div className="mkt-legal-callout">
              <p>
                <strong>In the app:</strong> open the Poly AI Assistant Android app and go to{" "}
                <strong>Settings &rarr; Delete account</strong>. You will be asked to confirm; the
                deletion then happens immediately and signs you out.
              </p>
              <p>
                <strong>Without the app:</strong> email{" "}
                <a href="mailto:support@polyaiassistant.com?subject=Delete%20my%20account">support@polyaiassistant.com</a>{" "}
                from the address you signed up with, with the subject{" "}
                <strong>&ldquo;Delete my account&rdquo;</strong>. You do not need the app installed,
                and you do not need to be signed in, to send this request.
              </p>
            </div>

            <h2 className="mkt-h2" id="what-gets-deleted">What deletion destroys</h2>
            <p>
              When we delete your account, the following are deleted from our systems along with
              it:
            </p>
            <ul>
              <li>
                <strong>Your account.</strong> Your profile, email address, authentication
                details, plan and remaining credits, and any active sessions on every device.
              </li>
              <li>
                <strong>Your chats.</strong> Every conversation and message, including uploaded
                files and images, prompts, model responses and their citations.
              </li>
              <li>
                <strong>Your Projects.</strong> Each Project together with its custom
                instructions, uploaded knowledge files, persistent memory and default-model
                settings.
              </li>
              <li>
                <strong>Your generated images.</strong> Everything in your Gallery, including the
                stored image files themselves, not only the database records pointing at them.
              </li>
              <li>
                <strong>Your presentations.</strong> Every generated deck, its slides and the jobs
                that produced them.
              </li>
              <li>
                <strong>Everything else tied to the account.</strong> Artifacts, saved
                preferences, connectors and your credit-usage history.
              </li>
            </ul>

            <h2 className="mkt-h2" id="irreversible">Deletion is irreversible</h2>
            <p>
              <strong>
                Account deletion is permanent and cannot be undone.
              </strong>{" "}
              We cannot restore a deleted account, recover deleted chats, Projects, images or
              presentations, or transfer them to a new account. Creating a new account with the
              same email address afterwards gives you an empty account, not your old one. If you
              want to keep anything, export or download it before you send the request.
            </p>
            <p>
              Deleting your account does not by itself cancel a subscription billed by our payment
              processor. Cancel your subscription first (see the{" "}
              <Link href="/refund">Refund Policy</Link>) so you are not billed for a period you
              cannot use.
            </p>

            <h2 className="mkt-h2" id="how-to-request">How to request deletion</h2>
            {/* This section used to say there was NO in-app control and email was the
                whole mechanism. That is no longer true: the Android app ships
                Settings -> Delete account (ui/settings/SettingsScreen.kt) against
                DELETE /api/auth/account (backend/internal/auth/account.go). Both
                routes are documented because Play requires the web page to work for
                someone who has already uninstalled the app, or never installed it.
                Keep this in step with the Arabic twin (app/ar/account-deletion/page.tsx),
                and do not describe a control a reviewer cannot actually find. */}
            <p>
              <strong>In the app.</strong> Open <strong>Settings</strong> and choose{" "}
              <strong>Delete account</strong>. You will be asked to confirm, and the
              deletion runs immediately. If you have a paid subscription the app will
              tell you to cancel it first, so you are not billed for a period after the
              account is gone.
            </p>
            <p>
              <strong>Without the app.</strong> Send an email to{" "}
              <a href="mailto:support@polyaiassistant.com?subject=Delete%20my%20account">support@polyaiassistant.com</a>{" "}
              from the email address on the account, asking us to delete it. This route works from
              any browser or mail client. You do not need to have the app installed, and you do
              not need to sign in. Please include:
            </p>
            <ul>
              <li>The email address of the account to delete;</li>
              <li>A clear statement that you want the account and its data deleted; and</li>
              <li>
                Whether you also want any public share links you created removed (see below).
              </li>
            </ul>
            <p>
              We may need to verify that you control the account before we act: a deletion
              request we cannot attribute to the account owner is a way to attack someone else&rsquo;s
              account, so we would rather ask one extra question than delete the wrong data. We
              respond within the timeframes required by applicable law and, once the request is
              verified, delete the data as described in the{" "}
              <Link href="/privacy">Privacy Policy</Link>.
            </p>

            <h2 className="mkt-h2" id="shared-links">Links you made public</h2>
            <p>
              If you used the share feature to publish an answer at a{" "}
              <strong>polyaiassistant.com/s/&hellip;</strong> link, that snapshot is stored separately from
              your account so the link keeps working for the people you sent it to. It is{" "}
              <strong>not</strong> removed automatically when your account is deleted: its
              connection to you is severed, but the page stays up. Say so in your deletion request
              and we will delete those snapshots too.
            </p>

            <h2 className="mkt-h2" id="what-we-keep">What we keep, and for how long</h2>
            <p>
              We keep only what we are required or permitted by law to keep. In practice that
              means billing and tax records of purchases you already made. Our payment processor
              is the merchant of record and must retain transaction records for accounting, tax
              and anti-fraud purposes, and we keep the limited billing information we received
              from it (such as plan, transaction status and the country used for tax purposes),
              detached from your deleted account.
            </p>
            <p>
              As stated in our <Link href="/privacy">Privacy Policy</Link>, when you close your
              account we delete or anonymize the associated personal data within a reasonable
              period, except where we are required or permitted by law to retain it, and backups
              are purged on a rolling schedule. A copy may therefore persist in an encrypted
              backup for a short time after your live data is gone. We have not fixed a single
              numeric retention period for these records, because the applicable accounting and tax
              retention periods differ by jurisdiction; if you need the exact period that applies
              to you, ask us and we will tell you.
            </p>

            <h2 className="mkt-h2" id="device-data">Data on your Android device</h2>
            <p>
              The Android app stores two things on your device: your session cookie (encrypted
              with a key held in the Android Keystore) and your app preferences (theme and
              language). Signing out clears the stored session immediately, and uninstalling the
              app removes both. The app opts out of Android backup, so nothing is copied off the
              device to be restored later. Uninstalling the app does <strong>not</strong> delete
              your account or the data we hold on our servers; use the request route above for
              that.
            </p>
            <p>
              Images you saved from the app to your device&rsquo;s gallery (under
              Pictures/Poly AI Assistant) are your own files on your own device. They stay there after
              deletion, and only you can remove them.
            </p>

            <h2 className="mkt-h2" id="contact-us">Contact us</h2>
            <p>
              Questions about deletion, about what we hold, or about exercising any other
              privacy right (access, correction, portability) go to{" "}
              <a href="mailto:support@polyaiassistant.com">support@polyaiassistant.com</a>. Your rights and
              how we handle your data are described in full in our{" "}
              <Link href="/privacy">Privacy Policy</Link>.
            </p>

            <p className="mkt-legal-note">
              <em>
                This page describes our account-deletion process for informational purposes and
                does not constitute legal advice. It should be read together with our Privacy
                Policy and Terms of Service.
              </em>
            </p>

            <div className="mkt-cta-row" style={{ marginTop: 32 }}>
              <Link href="/privacy" className="mkt-btn mkt-btn-primary">
                Privacy Policy
              </Link>
              <Link href="/terms" className="mkt-btn mkt-btn-ghost">
                Terms of Service
              </Link>
            </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
