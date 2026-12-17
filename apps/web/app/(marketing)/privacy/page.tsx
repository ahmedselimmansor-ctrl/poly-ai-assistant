import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy Policy: how we handle your data",
  description:
    "How Poly AI Assistant collects, uses and protects your data on the web and in the Android app: AI model providers, payment processing, data retention, account deletion, your privacy rights, and security.",
  alternates: {
    canonical: "/privacy",
    languages: { ar: "/ar/privacy", en: "/privacy", "x-default": "/privacy" },
  },
  openGraph: {
    title: "Privacy Policy · Poly AI Assistant",
    description:
      "How Poly AI Assistant collects, uses and protects your data on the web and in the Android app: AI model providers, payment processing, data retention, account deletion, your privacy rights, and security.",
    url: "https://polyaiassistant.com/privacy",
    type: "website",
  },
  twitter: {
    title: "Privacy Policy · Poly AI Assistant",
    description:
      "How Poly AI Assistant collects, uses and protects your data on the web and in the Android app: AI model providers, payment processing, data retention, account deletion, your privacy rights, and security.",
  },
};

const SCHEMA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: "https://polyaiassistant.com/" },
        { "@type": "ListItem", position: 2, name: "Privacy Policy", item: "https://polyaiassistant.com/privacy" },
      ],
    },
    {
      "@type": "WebPage",
      name: "Privacy Policy",
      url: "https://polyaiassistant.com/privacy",
      description:
        "How Poly AI Assistant, an AI assistant in English and Arabic, collects, uses, shares and protects your personal information on the web and in the Android app (com.aiworkspace.app).",
      isPartOf: { "@type": "WebSite", name: "Poly AI Assistant", url: "https://polyaiassistant.com/" },
      publisher: { "@type": "Organization", name: "Poly AI Assistant", url: "https://polyaiassistant.com/" },
      dateModified: "2026-08-05",
    },
  ],
};

export default function PrivacyPage() {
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
          <h1 className="mkt-h1">Privacy Policy</h1>
          <p className="mkt-sub">Last updated: August 2026</p>
        </div>
      </section>

      {/* Policy body */}
      <section className="mkt-section" style={{ paddingTop: 0 }}>
        <div className="mkt-wrap">
          <div className="mkt-legal-shell">
            <aside className="mkt-toc" aria-label="On this page">
              <details className="mkt-toc-details">
                <summary className="mkt-toc-title">On this page</summary>
                <nav>
                  <ol>
                    <li><a href="#introduction">Introduction</a></li>
                    <li><a href="#information-we-collect">Information we collect</a></li>
                    <li><a href="#mobile-app">The Poly AI Assistant Android app</a></li>
                    <li><a href="#how-we-use-information">How we use information</a></li>
                    <li><a href="#ai-model-providers">AI model providers</a></li>
                    <li><a href="#payments">Payments</a></li>
                    <li><a href="#how-we-share-information">How we share information</a></li>
                    <li><a href="#data-retention">Data retention</a></li>
                    <li><a href="#account-deletion">Deleting your account</a></li>
                    <li><a href="#your-rights">Your rights</a></li>
                    <li><a href="#security">Security</a></li>
                    <li><a href="#childrens-privacy">Children&rsquo;s privacy</a></li>
                    <li><a href="#international-transfers">International transfers</a></li>
                    <li><a href="#changes-to-this-policy">Changes to this policy</a></li>
                    <li><a href="#contact-us">Contact us</a></li>
                  </ol>
                </nav>
              </details>
            </aside>

            <div className="mkt-doc-card mkt-legal">
            <h2 className="mkt-h2" id="introduction">Introduction</h2>
            <p>
              This Privacy Policy explains how Poly AI Assistant (&ldquo;Poly AI Assistant&rdquo;,
              &ldquo;we&rdquo;, &ldquo;us&rdquo; or &ldquo;our&rdquo;) collects, uses, shares and
              protects your personal information when you use our website at{" "}
              <Link href="/">polyaiassistant.com</Link>, our Android app, and the related services
              (together, the &ldquo;Service&rdquo;). Poly AI Assistant is an all-in-one AI assistant in Arabic
              and English (with full right-to-left support) offering multi-model chat across leading
              text models (with web search, deep research and cited answers), Projects with
              file-grounded knowledge and memory, built-in image generation, and AI
              presentations.
            </p>
            <p>
              The Service is available both through your browser and through the native Poly AI Assistant
              app for Android (package <strong>com.aiworkspace.app</strong>), published on Google
              Play. This policy covers both: they share one account and one backend, so everything
              below applies however you reach us. The section{" "}
              <a href="#mobile-app">The Poly AI Assistant Android app</a> describes what is specific to the
              app.
            </p>
            <p>
              By creating an account or using the Service, you agree to the practices described in
              this policy. If you do not agree, please do not use the Service. Where required by
              law, we rely on a lawful basis such as your consent, the performance of our contract
              with you, our legitimate interests, or compliance with a legal obligation.
            </p>

            <h2 className="mkt-h2" id="information-we-collect">Information we collect</h2>
            <p>We collect the following categories of information:</p>
            <ul>
              <li>
                <strong>Account information.</strong> When you sign up we collect your name, email
                address, authentication details and, for paid plans, the billing information
                handled by our payment processor (see Payments below).
              </li>
              <li>
                <strong>Content you submit.</strong> The prompts, messages, files, images,
                documents, custom instructions, Project settings, memory and other
                content you create or upload while using the Service.
              </li>
              <li>
                <strong>Project data.</strong> When you create a Project, we process the custom
                instructions, uploaded files, persistent memory and default-model settings you add
                to it, so the Service can ground answers in your documents and recall context across
                sessions. You can edit or delete a Project and its files at any time.
              </li>
              <li>
                <strong>Usage data.</strong> Information about how you interact with the Service,
                such as features used, credits consumed, models selected, log data, device and
                browser type, approximate location derived from your IP address, timestamps and
                diagnostic information.
              </li>
              <li>
                <strong>Cookies and similar technologies.</strong> We use cookies and similar
                technologies to keep you signed in, remember your preferences, secure the Service
                and understand aggregate usage. You can control cookies through your browser
                settings, though some features may not work without them.
              </li>
            </ul>

            <h2 className="mkt-h2" id="mobile-app">The Poly AI Assistant Android app</h2>
            <p>
              The Android app (<strong>com.aiworkspace.app</strong>) is a native app that talks to the
              same Poly AI Assistant backend as the website. Everything above applies to it; this section
              describes what is specific to using Poly AI Assistant on an Android device.
            </p>
            <ul>
              <li>
                <strong>Sign in with Google.</strong> If you choose &ldquo;Continue with
                Google&rdquo;, the app asks Android&rsquo;s Credential Manager to hand it a Google
                ID token for the account you pick, and sends that token to our server, which
                verifies it against Google&rsquo;s public keys. From the verified token we read
                your Google account&rsquo;s email address, whether Google has verified that
                address, your name, and Google&rsquo;s stable account identifier; we store the
                email address, the account identifier and the name to create or find your
                Poly AI Assistant account. We never receive your Google password, and we do not request
                access to your Gmail, Drive, Contacts or any other Google service. You can also
                sign in with an email address and password instead.
              </li>
              <li>
                <strong>Images you send from your device.</strong> When you attach an image to a
                message, Android&rsquo;s system photo picker lets you choose one picture; only that
                picture is handed to the app, which downscales and compresses it and uploads it
                with your message so the model can see it. The app cannot browse your photo library
                and asks for no storage or media permission.
              </li>
              <li>
                <strong>Images you save to your gallery.</strong> When you save or share a
                generated image, the app downloads it over your signed-in connection and writes it
                into your device gallery (Pictures/Poly AI Assistant) or hands it to the app you choose to
                share with. Those files then belong to you and your device; we do not read them
                back, and we never scan your gallery.
              </li>
              <li>
                <strong>What is stored on your device.</strong> Two things: the session cookie that
                keeps you signed in (encrypted at rest with a key held in the Android Keystore)
                and your app preferences (theme and language). Signing out clears the stored
                session immediately, and uninstalling the app removes both. The app opts out of
                Android backup, so neither is copied off the device.
              </li>
              <li>
                <strong>No tracking, at all.</strong> The Android app contains{" "}
                <strong>no analytics SDK, no advertising SDK, no crash-reporting SDK and no
                third-party tracking library</strong>. It does not read the Android advertising ID
                or any device identifier, does not build an advertising profile, and shares nothing
                with data brokers or ad networks. It requests no location, contacts, camera,
                microphone or file-storage permission, only internet access and network state.
                (Android&rsquo;s own Credential Manager may ask you to confirm your identity with
                your screen lock or fingerprint when you sign in with Google; that check happens on
                your device and its result never reaches us.) Our servers still keep the ordinary
                operational logs described under <a href="#information-we-collect">Usage data</a>{" "}
                above, because the app makes requests to them like any other client.
              </li>
            </ul>

            <h2 className="mkt-h2" id="how-we-use-information">How we use information</h2>
            <p>We use the information we collect to:</p>
            <ul>
              <li>Provide, operate, maintain and improve the Service and its features;</li>
              <li>Generate AI responses, images and presentations in answer to your requests;</li>
              <li>Authenticate users, manage accounts and provide customer support;</li>
              <li>Process subscriptions, credits and billing through our payment processor;</li>
              <li>Monitor, prevent and address fraud, abuse, security and technical issues;</li>
              <li>Understand usage trends and develop new features and improvements;</li>
              <li>Communicate with you about your account, updates and service-related notices; and</li>
              <li>Comply with legal obligations and enforce our terms.</li>
            </ul>

            <h2 className="mkt-h2" id="ai-model-providers">AI model providers</h2>
            <div className="mkt-legal-callout">
              <p>
                The Service uses leading large language and media models to generate responses. To do
                this, the prompts, messages and related content you submit may be transmitted to and
                processed by third-party AI model providers (for example, the providers behind the
                chat models we offer, such as Anthropic and OpenAI, as well as the providers powering
                our built-in image generation) solely to generate the output you requested.
                These providers process your content as our service providers and under their own
                terms and privacy commitments.
              </p>
              <p>
                We aim to work with providers that do not use customer content submitted through their
                business APIs to train their foundation models, but the exact handling is governed by
                each provider&rsquo;s terms. Please avoid submitting sensitive personal data,
                regulated data or confidential information you are not authorized to share into any AI
                prompt.
              </p>
            </div>

            <h2 className="mkt-h2" id="payments">Payments</h2>
            <p>
              Our order process and billing are handled by Polar (Polar Software Inc.), a third-party
              payment processor acting as our reseller and merchant of record. Polar is the seller of
              record for purchases made through the Service and handles checkout, subscription billing,
              payment processing and the calculation and collection of applicable taxes and VAT.
            </p>
            <p>
              When you make a purchase, your payment details (such as card information) are collected
              and processed directly by Polar, not by Poly AI Assistant. We do not store your
              full payment card numbers. Polar&rsquo;s handling of your information is governed
              by its own privacy policy. We receive limited billing-related information from the
              processor (such as your plan, transaction status and the country used for tax purposes)
              so that we can manage your subscription and provide support.
            </p>

            <h2 className="mkt-h2" id="how-we-share-information">How we share information</h2>
            <p>We do not sell your personal information. We share information only as needed to run the Service:</p>
            <ul>
              <li>
                <strong>Service providers.</strong> With the AI model providers, our payment processor
                (Polar), cloud hosting, analytics and support vendors who process data on our behalf under
                appropriate confidentiality and data-protection obligations.
              </li>
              <li>
                <strong>At your direction.</strong> When you explicitly ask the Service to perform an
                action that involves a third party (for example, processing a file or generating
                output you choose to export), we share only what is necessary to carry out your request.
              </li>
              <li>
                <strong>Legal and safety.</strong> When required to comply with applicable law, legal
                process or governmental request, or to protect the rights, property or safety of
                Poly AI Assistant, our users or others.
              </li>
              <li>
                <strong>Business transfers.</strong> In connection with a merger, acquisition,
                financing or sale of assets, in which case we will require any successor to honor
                this policy.
              </li>
            </ul>

            <h2 className="mkt-h2" id="data-retention">Data retention</h2>
            <p>
              We retain your personal information for as long as your account is active or as needed
              to provide the Service, comply with our legal obligations, resolve disputes and enforce
              our agreements. Content such as your chats, Projects, files and Gallery is retained while
              your account exists so you can return to it. When you delete content or close your
              account, we delete or anonymize the associated personal data within a reasonable period,
              except where we are required or permitted by law to retain it (for example, billing
              records). Backups are purged on a rolling schedule.
            </p>

            <h2 className="mkt-h2" id="account-deletion">Deleting your account</h2>
            <p>
              You can ask us to delete your Poly AI Assistant account and its data at any time, whether you
              signed up on the web or in the Android app. Deleting the account destroys the account
              itself and the content attached to it: your chats, Projects and their files, your
              generated images and your presentations. It cannot be undone. Uninstalling the
              app does not delete your account; it only removes what was stored on the device.
            </p>
            <p>
              Our{" "}
              <Link href="/account-deletion">Account Deletion page</Link> sets out exactly what is
              destroyed, what we keep for legal and accounting reasons, and how to make the
              request, including how to do it without the app and without signing in. It is a
              public page: you do not need an account to read it.
            </p>

            <h2 className="mkt-h2" id="your-rights">Your rights</h2>
            <p>
              Depending on where you live, you may have rights under laws such as the EU/UK GDPR and
              the California Consumer Privacy Act (CCPA/CPRA), including the right to:
            </p>
            <ul>
              <li>Access the personal information we hold about you and request a copy;</li>
              <li>Correct inaccurate or incomplete information;</li>
              <li>
                Delete your personal information (see{" "}
                <Link href="/account-deletion">Account Deletion</Link>);
              </li>
              <li>Restrict or object to certain processing, and withdraw consent where applicable;</li>
              <li>Request portability of information you provided to us; and</li>
              <li>
                Not receive discriminatory treatment for exercising your rights. We do not sell or
                &ldquo;share&rdquo; personal information for cross-context behavioral advertising.
              </li>
            </ul>
            <p>
              To exercise any of these rights, contact us at{" "}
              <a href="mailto:support@polyaiassistant.com">support@polyaiassistant.com</a>. We will respond within
              the timeframes required by applicable law and may need to verify your identity. You also
              have the right to lodge a complaint with your local data protection authority.
            </p>

            <h2 className="mkt-h2" id="security">Security</h2>
            <p>
              We take the security of your data seriously and use technical and organizational
              measures designed to protect it, including encryption in transit, access controls,
              encryption of stored content and regular review of our systems. No method
              of transmission or storage is completely secure, however, and we cannot guarantee
              absolute security. Please use a strong, unique password and keep your credentials
              confidential.
            </p>

            <h2 className="mkt-h2" id="childrens-privacy">Children&rsquo;s privacy</h2>
            <p>
              The Service is not directed to children. It is intended for users aged 16 and older (or
              the minimum age of digital consent in your country, and in no case under 13). We do not
              knowingly collect personal information from children under these ages. If you believe a
              child has provided us with personal information, please contact us and we will take steps
              to delete it.
            </p>

            <h2 className="mkt-h2" id="international-transfers">International transfers</h2>
            <p>
              Poly AI Assistant operates globally and our service providers, including AI model providers and
              our payment processor, may be located in countries other than your own. This means your
              information may be transferred to, stored in and processed in countries whose data
              protection laws differ from those in your jurisdiction. Where required, we put in place
              appropriate safeguards (such as standard contractual clauses) to protect
              your information when it is transferred internationally.
            </p>

            <h2 className="mkt-h2" id="changes-to-this-policy">Changes to this policy</h2>
            <p>
              We may update this Privacy Policy from time to time to reflect changes in our practices,
              technology, legal requirements or other factors. When we make material changes, we will
              update the &ldquo;Last updated&rdquo; date above and, where appropriate, provide
              additional notice. Your continued use of the Service after an update takes effect
              constitutes acceptance of the revised policy.
            </p>

            <h2 className="mkt-h2" id="contact-us">Contact us</h2>
            <p>
              If you have any questions, requests or concerns about this Privacy Policy or how we
              handle your information, please contact us at{" "}
              <a href="mailto:support@polyaiassistant.com">support@polyaiassistant.com</a>. To delete your
              account and data, see <Link href="/account-deletion">Account Deletion</Link>. You can
              also review our <Link href="/about">company information</Link> and{" "}
              <Link href="/pricing">plans and pricing</Link>.
            </p>

            <p className="mkt-legal-note">
              <em>
                This Privacy Policy is provided as a general template for informational purposes and
                does not constitute legal advice. It should be reviewed and adapted by qualified legal
                counsel to ensure it accurately reflects your specific practices and complies with all
                applicable laws.
              </em>
            </p>

            <div className="mkt-cta-row" style={{ marginTop: 32 }}>
              <Link href="/terms" className="mkt-btn mkt-btn-primary">
                Read the Terms
              </Link>
              <Link href="/account-deletion" className="mkt-btn mkt-btn-ghost">
                Delete your account
              </Link>
              <Link href="/refund" className="mkt-btn mkt-btn-ghost">
                Refund Policy
              </Link>
            </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
