import type { LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  void request;
  return {
    appName: process.env.APP_NAME || "Gimik AI Product FAQ",
    legalName: process.env.PRIVACY_LEGAL_NAME || "Gimik AI Product FAQ",
    supportEmail:
      process.env.SUPPORT_EMAIL || "support@faq-objection-buster.app",
    registeredAddress:
      process.env.PRIVACY_ADDRESS || "Punjab, India",
    updatedAt: "2026-12-06",
  };
};

export default function PrivacyPolicy() {
  const { appName, legalName, supportEmail, registeredAddress, updatedAt } =
    useLoaderData<typeof loader>();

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
      <h1>Privacy Policy — {appName}</h1>
      <p style={{ color: "var(--p-color-text-secondary)" }}>
        Effective Date: {updatedAt} · Last Updated: {updatedAt}
      </p>
      <p>
        {legalName} (&ldquo;Gimik&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;)
        provides AI-powered product Q&amp;A, shopping assistant widgets, and
        omnichannel commerce tools for online merchants on Shopify, WooCommerce,
        BigCommerce, and custom storefronts. This Privacy Policy explains how we
        collect, process, retain, and protect personal data in compliance with
        the EU/UK GDPR, India&apos;s Digital Personal Data Protection Act, 2023
        (DPDP Act), and Shopify&apos;s API Terms.
      </p>

      <h2>1. Roles Under Data Protection Law</h2>
      <ul>
        <li>
          <strong>For Merchants (Store Owners &amp; Team Members):</strong>{" "}
          Gimik acts as a <strong>Data Controller / Data Fiduciary</strong> for
          account, billing, and dashboard usage data.
        </li>
        <li>
          <strong>For Storefront Shoppers:</strong> Gimik acts as a{" "}
          <strong>Data Processor</strong> on behalf of the Merchant.
        </li>
      </ul>

      <h2>2. Information We Collect</h2>
      <ul>
        <li>
          <strong>Merchant Data:</strong> Store domain, catalog metadata
          (products, variants, policies, pages, uploaded PDFs, synced reviews),
          merchant email, billing identifiers (Shopify Managed Pricing, Stripe,
          or Razorpay), encrypted store credentials, and GSTIN/tax details where
          applicable.
        </li>
        <li>
          <strong>Shopper Interaction Data:</strong> Questions submitted in the
          Q&amp;A or chat widget, selected product/variant context, helpfulness
          votes, anonymized Add-to-Cart/order attribution events, and—when a
          shopper initiates WhatsApp or verified order lookup—their WhatsApp ID
          and order verification inputs.
        </li>
        <li>
          <strong>Technical &amp; Security Data:</strong> Hashed IP addresses
          (for rate limiting and abuse prevention) and
          browser locale/origin headers.
        </li>
      </ul>

      <h2>3. Automated PII Redaction &amp; AI Processing</h2>
      <ul>
        <li>
          <strong>PII Redaction:</strong> Before shopper questions, cached FAQ
          entries, or conversation logs are persisted, our automated{" "}
          <code>redactPii()</code> and <code>maskPii()</code> pipelines strip
          email addresses, phone numbers, and order identifiers.
        </li>
        <li>
          <strong>AI Sub-Processor:</strong> Grounded product answers and
          embeddings are generated via <strong>Google Gemini API</strong> over
          TLS; merchant and shopper data is not used to train public foundation
          models.
        </li>
        <li>
          <strong>Sub-Processors:</strong> Google Cloud Platform (hosting,
          Postgres/pgvector, Cloud Tasks), Upstash Redis, Resend, Cloudflare,
          and Stripe/Razorpay.
        </li>
      </ul>

      <h2>4. Data Retention &amp; Automated Deletion</h2>
      <ul>
        <li>
          <strong>Shopper Question, Conversation &amp; Attribution Logs:</strong>{" "}
          Retained for <strong>90 days</strong> by default (or the
          merchant&apos;s configured retention window) and permanently deleted
          thereafter via our automated nightly retention job, while preserving
          aggregate monthly usage counts.
        </li>
        <li>
          <strong>Cached Product FAQs:</strong> Anonymized Q&amp;A pairs expire
          automatically after 14–30 days unless pinned by the merchant.
        </li>
        <li>
          <strong>Store Uninstall / Redaction:</strong> On{" "}
          <code>app/uninstalled</code>, OAuth tokens and active sessions are
          revoked immediately. On <code>shop/redact</code> (or direct deletion
          request), all tenant data is permanently erased within 30 days, except
          statutory tax/invoicing records.
        </li>
      </ul>

      <h2>5. GDPR, Shopify Compliance &amp; India DPDP Act Rights</h2>
      <p>
        We implement Shopify&apos;s mandatory compliance webhooks (
        <code>customers/data_request</code>, <code>customers/redact</code>, and{" "}
        <code>shop/redact</code>). Under GDPR and the India DPDP Act 2023,
        individuals have the right to access, correct, erase, or export their
        data, withdraw consent (including replying <code>STOP</code> on
        WhatsApp), and raise a grievance.
      </p>

      <h2>6. Security Measures</h2>
      <p>
        Stored credentials and helpdesk tokens are encrypted at rest using{" "}
        <strong>AES-256-GCM</strong>. Webhook, proxy, and internal task traffic
        is verified with timing-safe HMAC signatures or OIDC tokens, and public
        SDK keys are restricted via per-tenant origin allowlists.
      </p>

      <h2>7. Grievance Officer &amp; Contact</h2>
      <p>
        <strong>Grievance Officer / Privacy Lead:</strong> {legalName} Privacy
        Team
        <br />
        <strong>Email:</strong>{" "}
        <a href={`mailto:${supportEmail}`}>{supportEmail}</a>
        <br />
        <strong>Address:</strong> {registeredAddress}
        <br />
        <strong>Response SLA:</strong> We acknowledge all requests within 48
        hours and resolve verified deletion requests within 30 days.
      </p>
    </main>
  );
}
