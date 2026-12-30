import type { LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { LegalPageLayout } from "../components/LegalPageLayout";
import { getLegalConfig } from "../utils/legal";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  void request;
  return {
    ...getLegalConfig(),
    updatedAt: "2026-12-29",
  };
};

export default function PrivacyPolicy() {
  const {
    productName,
    legalEntityName,
    registeredAddress,
    supportEmail,
    privacyEmail,
    grievanceOfficer,
    privacyVersion,
    updatedAt,
  } = useLoaderData<typeof loader>();

  return (
    <LegalPageLayout
      title={`Privacy Policy — ${productName}`}
      version={privacyVersion}
      updatedAt={updatedAt}
    >
      <p>
        {legalEntityName} (&ldquo;{productName}&rdquo;, &ldquo;we&rdquo;,
        &ldquo;us&rdquo;) provides AI-powered product Q&amp;A, shopping
        assistant widgets, and omnichannel commerce tools for online merchants
        on Shopify, WooCommerce, BigCommerce, and custom storefronts. This
        Privacy Policy explains what personal data {productName} processes, how
        it is used, and how merchants and shoppers can exercise their rights.
      </p>

      <h2>1. Roles Under Data Protection Law</h2>
      <ul>
        <li>
          <strong>For Merchants (Store Owners &amp; Team Members):</strong>{" "}
          {productName} acts as a{" "}
          <strong>Data Controller (EU/UK GDPR) / Data Fiduciary (India DPDP Act)</strong>{" "}
          for merchant account, billing, and dashboard usage data.{" "}
          <em>[LAWYER: Confirm controller/fiduciary classification.]</em>
        </li>
        <li>
          <strong>For Storefront Shoppers:</strong> {productName} acts as a{" "}
          <strong>Data Processor</strong> on behalf of the Merchant.
        </li>
      </ul>

      <h2>2. Information We Process</h2>
      <ul>
        <li>
          <strong>Merchant Data:</strong> Store domain, catalog metadata
          (products, variants, policies, pages, uploaded PDFs, synced reviews),
          merchant email, billing identifiers (Shopify Managed Pricing, Stripe,
          or Razorpay), encrypted store API credentials, and GSTIN/tax details
          where applicable.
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
          (for rate limiting and abuse prevention) and browser locale/origin
          headers.
        </li>
      </ul>

      <h2>3. AI, Voice &amp; WhatsApp Processing Disclosure</h2>
      <ul>
        <li>
          <strong>AI-Generated Answers:</strong> Storefront Q&amp;A and chat
          responses are generated using the <strong>Google Gemini API</strong>{" "}
          grounded in the merchant&apos;s synced catalog and policy data.
        </li>
        <li>
          <strong>Automated PII Redaction:</strong> Before shopper questions,
          cached FAQ entries, or conversation logs are stored, automated{" "}
          <code>redactPii()</code> and <code>maskPii()</code> pipelines strip
          email addresses, phone numbers, and order identifiers.
        </li>
        <li>
          <strong>WhatsApp &amp; Voice Notes:</strong> When a merchant enables
          the WhatsApp channel, incoming messages and voice notes are processed
          via the Meta WhatsApp Cloud API, and voice audio is transcribed using
          the Google Gemini API to generate a grounded reply.
        </li>
      </ul>

      <h2>4. Subprocessors</h2>
      <p>
        We use third-party infrastructure and service providers to operate{" "}
        {productName}. See our full{" "}
        <a href="/subprocessors">Subprocessor List</a> and{" "}
        <a href="/dpa">Data Processing Agreement (DPA)</a>.
      </p>

      <h2>5. Data Retention &amp; Deletion</h2>
      <ul>
        <li>
          <strong>Shopper Question, Conversation &amp; Attribution Logs:</strong>{" "}
          Retained for <strong>90 days</strong> by default (or the
          merchant&apos;s configured retention window) and permanently deleted
          thereafter by our automated retention job, while preserving aggregate
          monthly usage counts.
        </li>
        <li>
          <strong>Cached Product FAQs:</strong> Anonymized Q&amp;A pairs expire
          automatically unless pinned by the merchant.
        </li>
        <li>
          <strong>Shopify Compliance Webhooks &amp; Uninstall:</strong> On{" "}
          <code>app/uninstalled</code>, OAuth tokens and active sessions are
          revoked. We implement Shopify&apos;s{" "}
          <code>customers/data_request</code>, <code>customers/redact</code>,
          and <code>shop/redact</code> webhooks.
        </li>
      </ul>

      <h2>6. International Transfers &amp; Regional Rights</h2>
      <ul>
        <li>
          <strong>EU/UK GDPR:</strong> Data subjects may request access,
          correction, export, or deletion of personal data.{" "}
          <em>
            [LAWYER: Confirm lawful basis, international transfer mechanism
            (SCCs), and EU/UK representative requirements.]
          </em>
        </li>
        <li>
          <strong>India DPDP Act, 2023:</strong> Data Principals may request
          access, correction, erasure, or grievance redressal.{" "}
          <em>
            [LAWYER: Confirm DPDP consent notice and Data Fiduciary obligations.]
          </em>
        </li>
      </ul>

      <h2>7. Contact &amp; Grievance Officer</h2>
      <p>
        <strong>Entity:</strong> {legalEntityName}
        <br />
        <strong>Address:</strong> {registeredAddress}
        <br />
        <strong>Support Email:</strong> {supportEmail}
        <br />
        <strong>Privacy / Data Requests:</strong> {privacyEmail}
        <br />
        <strong>Grievance Officer (India DPDP):</strong> {grievanceOfficer}
      </p>
    </LegalPageLayout>
  );
}
