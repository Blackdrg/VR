import type { LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  void request;
  return {
    appName: process.env.APP_NAME || "Gimik AI Product FAQ",
    supportEmail:
      process.env.SUPPORT_EMAIL || "support@faq-objection-buster.app",
    updatedAt: "2026-12-01",
  };
};

export default function PrivacyPolicy() {
  const { appName, supportEmail, updatedAt } = useLoaderData<typeof loader>();

  return (
    <main
      style={{
        maxWidth: 760,
        margin: "40px auto",
        padding: "0 20px",
        fontFamily: "system-ui, -apple-system, sans-serif",
        lineHeight: 1.6,
        color: "#111827",
      }}
    >
      <h1>Privacy Policy — {appName}</h1>
      <p style={{ color: "#6b7280" }}>Last updated: {updatedAt}</p>

      <h2>1. Data We Collect</h2>
      <p>
        When a merchant installs {appName}, we access only the Shopify scopes
        required to operate the widget (<code>read_products</code> and{" "}
        <code>read_legal_policies</code>). We store your shop domain, product
        titles/descriptions/variants/metafields, store shipping and refund
        policies, widget appearance settings, and anonymized shopper Q&amp;A
        logs.
      </p>

      <h2>2. Shopper Privacy (No PII)</h2>
      <p>
        Shopper questions are asked anonymously without collecting names, emails,
        or customer account identifiers. IP addresses are used solely in-memory
        (or ephemeral rate-limit counters) to prevent abuse and are not stored
        in question logs.
      </p>

      <h2>3. Third-Party Processing</h2>
      <p>
        Uncached shopper questions and grounded product/policy context are sent
        to Google Gemini solely to generate pre-purchase product answers.
      </p>

      <h2>4. GDPR &amp; Data Deletion</h2>
      <p>
        We implement Shopify&apos;s mandatory compliance webhooks (
        <code>customers/data_request</code>, <code>customers/redact</code>, and{" "}
        <code>shop/redact</code>) as well as <code>app/uninstalled</code>. On
        app uninstallation, active sessions are deleted immediately; on{" "}
        <code>shop/redact</code>, all store data is permanently deleted.
      </p>

      <h2>5. Contact</h2>
      <p>
        For privacy inquiries, contact{" "}
        <a href={`mailto:${supportEmail}`}>{supportEmail}</a>.
      </p>
    </main>
  );
}
