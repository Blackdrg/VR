import type { LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  void request;
  return {
    appName: process.env.APP_NAME || "Gimik AI Product FAQ",
    legalName: process.env.PRIVACY_LEGAL_NAME || "Gimik AI Product FAQ",
    supportEmail:
      process.env.SUPPORT_EMAIL || "support@faq-objection-buster.app",
    registeredAddress: process.env.PRIVACY_ADDRESS || "Punjab, India",
    jurisdiction: process.env.TERMS_JURISDICTION || "Mohali / Chandigarh, India",
    updatedAt: "2026-12-06",
  };
};

export default function TermsOfService() {
  const {
    appName,
    legalName,
    supportEmail,
    registeredAddress,
    jurisdiction,
    updatedAt,
  } = useLoaderData<typeof loader>();

  return (
    <main
      style={{
        maxWidth: 760,
        margin: "40px auto",
        padding: "0 20px",
        fontFamily: "system-ui, -apple-system, sans-serif",
        lineHeight: 1.6,
        color: "var(--p-color-text)",
      }}
    >
      <h1>Terms of Service — {appName}</h1>
      <p style={{ color: "var(--p-color-text-secondary)" }}>
        Effective Date: {updatedAt} · Last Updated: {updatedAt}
      </p>
      <p>
        These Terms of Service (&ldquo;Terms&rdquo;) govern your access to and
        use of the {appName} software, Theme App Extension, Shadow DOM SDK,
        APIs, WhatsApp/MCP integrations, and merchant dashboard
        (&ldquo;Service&rdquo;) operated by {legalName} (&ldquo;Gimik&rdquo;,
        &ldquo;we&rdquo;, &ldquo;us&rdquo;). By installing or connecting a
        store to Gimik, you agree to these Terms on behalf of your business
        (&ldquo;Merchant&rdquo;, &ldquo;you&rdquo;).
      </p>

      <h2>1. Service Scope &amp; Storefront Integrations</h2>
      <p>
        Gimik provides AI-assisted product Q&amp;A, semantic FAQ caching,
        multi-turn shopping agent tools, and conversion analytics for Shopify,
        WooCommerce, BigCommerce, and custom storefronts. You grant Gimik a
        limited, revocable licence to ingest your product catalog, variant stock,
        store policies, reviews, and uploaded documents solely to deliver the
        Service to your storefront and connected channels.
      </p>

      <h2>2. AI Output Disclaimer &amp; Merchant Responsibility</h2>
      <ul>
        <li>
          <strong>Automated Responses:</strong> Answers are generated using
          Google Gemini models grounded in your synced store data. Because
          generative AI can occasionally misinterpret ambiguous queries or
          incomplete catalog metadata,{" "}
          <strong>Gimik does not guarantee 100% accuracy</strong> of
          AI-generated responses.
        </li>
        <li>
          <strong>Merchant Oversight:</strong> You are responsible for
          maintaining accurate product descriptions, pricing, and policies in
          your store, reviewing flagged pinned answers after catalog updates,
          and verifying compliance with industry-specific regulations (including
          health, medical, cosmetic, financial, or safety claims).
        </li>
        <li>
          <strong>No Binding Legal/Promotional Authority:</strong> AI outputs
          are informational aids and do not constitute legally binding
          warranties or unauthorized discount commitments unless explicitly
          configured by you.
        </li>
      </ul>

      <h2>3. Subscriptions, Quotas &amp; Billing</h2>
      <ul>
        <li>
          <strong>Shopify Installs:</strong> Subscriptions are billed
          exclusively through <strong>Shopify Managed Pricing</strong> and
          governed by Shopify&apos;s billing terms.
        </li>
        <li>
          <strong>Non-Shopify Installs:</strong> Subscriptions are billed via{" "}
          <strong>Stripe</strong> (global) or <strong>Razorpay</strong>{" "}
          (India/global) in advance on a monthly cycle. Applicable Indian GST
          (SAC 998314) or international VAT/sales tax is added at checkout.
        </li>
        <li>
          <strong>Quotas &amp; Graceful Degradation:</strong> Cached FAQ hits
          are unlimited. Monthly AI Credits reset every 30-day billing cycle and
          do not roll over. If you exhaust your monthly AI Credit cap, Gimik
          automatically shifts your widget to <strong>Cache-Only Mode</strong>{" "}
          (serving cached FAQs and your support-email fallback) rather than
          taking the widget offline.
        </li>
        <li>
          <strong>Failed Payments &amp; Cancellation:</strong> Unpaid invoices
          enter a grace period before transitioning to Cache-Only Mode. You may
          cancel anytime from your billing portal or by uninstalling the app;
          cancellations take effect at the end of the current billing period
          with no partial-month refunds except where required by law.
        </li>
      </ul>

      <h2>4. Acceptable Use Policy</h2>
      <ul>
        <li>
          Do not use Gimik to sell illegal goods, counterfeit items, or
          prohibited content under Shopify, Meta WhatsApp, or payment-gateway
          policies.
        </li>
        <li>
          Do not attempt to reverse-engineer, scrape, bypass rate limits, spoof{" "}
          <code>Origin</code> headers, or abuse public <code>pk_live_...</code>{" "}
          keys across unauthorized domains.
        </li>
        <li>
          Do not intentionally upload sensitive personal data (such as payment
          card numbers, government IDs, or protected health records) into product
          feeds or custom PDFs.
        </li>
        <li>
          Do not send unsolicited bulk marketing messages over WhatsApp outside
          Meta&apos;s 24-hour customer service window or without valid shopper
          opt-in.
        </li>
      </ul>

      <h2>5. Intellectual Property &amp; Data Ownership</h2>
      <p>
        You retain full ownership of your catalog, policies, customer
        interactions, and exported reports. Gimik retains all rights to the
        software, SDK, prompts, caching engine, and aggregated, anonymized
        performance benchmarks that do not identify you or your shoppers.
      </p>

      <h2>6. Uptime, Third-Party Dependencies &amp; Graceful Outage</h2>
      <p>
        Gimik relies on third-party infrastructure including Google Cloud,
        Google Gemini, Shopify/platform APIs, and Meta WhatsApp. While we
        implement caching and automatic 4-second client-side outage protection so
        your storefront never breaks during an upstream disruption, the Service
        is provided <strong>&ldquo;AS IS&rdquo; and &ldquo;AS AVAILABLE&rdquo;</strong>{" "}
        without guaranteed SLA uptime unless covered by a separate Enterprise
        agreement.
      </p>

      <h2>7. Limitation of Liability</h2>
      <p>
        To the maximum extent permitted by applicable law, Gimik is not liable
        for indirect, incidental, special, consequential, or punitive damages,
        including lost profits, lost GMV, or inaccurate AI statements made to
        shoppers. Gimik&apos;s total aggregate liability arising out of or
        relating to these Terms in any 12-month period is strictly capped at the{" "}
        <strong>
          total subscription fees paid by you to Gimik during the 3 months
          immediately preceding the claim
        </strong>{" "}
        (or ₹10,000 / $100 USD, whichever is greater, for Free-tier accounts).
      </p>

      <h2>8. Governing Law &amp; Dispute Resolution</h2>
      <p>
        These Terms are governed by the laws of India, without regard to
        conflict-of-law principles. Any disputes shall be subject to the
        exclusive jurisdiction of the courts in {jurisdiction}.
      </p>

      <h2>9. Contact</h2>
      <p>
        For legal or billing notices, contact{" "}
        <a href={`mailto:${supportEmail}`}>{supportEmail}</a> at{" "}
        {registeredAddress}.
      </p>
    </main>
  );
}
