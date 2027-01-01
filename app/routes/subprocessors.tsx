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

const SUBPROCESSORS = [
  {
    name: "Google Cloud Platform (GCP)",
    purpose: "Application hosting (Cloud Run), task queues (Cloud Tasks), and PostgreSQL/pgvector database.",
    data: "Merchant catalog, configuration, and PII-redacted shopper logs.",
  },
  {
    name: "Google Gemini API",
    purpose: "AI answer generation, text embeddings, and WhatsApp voice note transcription.",
    data: "Storefront questions, product context, and voice audio (when WhatsApp voice is used).",
  },
  {
    name: "Shopify",
    purpose: "App hosting/OAuth, Admin GraphQL catalog sync, App Proxy, and Managed Pricing billing.",
    data: "Shopify store domain, catalog, and billing status (for Shopify merchants).",
  },
  {
    name: "Upstash Redis",
    purpose: "Distributed rate limiting and short-lived caching.",
    data: "Hashed IP rate-limit keys and cache keys.",
  },
  {
    name: "Resend",
    purpose: "Transactional email delivery (magic login links, onboarding, and weekly digests).",
    data: "Merchant email addresses.",
  },
  {
    name: "Stripe / Razorpay",
    purpose: "Subscription billing and invoicing for standalone (non-Shopify) merchants.",
    data: "Merchant billing identifiers, email, and tax/GSTIN details.",
  },
  {
    name: "Meta (WhatsApp Cloud API)",
    purpose: "Optional WhatsApp storefront Q&A channel.",
    data: "Shopper WhatsApp ID, messages, and voice notes (only when enabled by Merchant).",
  },
];

export default function SubprocessorsPage() {
  const { productName, privacyEmail, updatedAt } =
    useLoaderData<typeof loader>();

  return (
    <LegalPageLayout
      title={`Subprocessor List — ${productName}`}
      updatedAt={updatedAt}
    >
      <p>
        {productName} uses the following third-party subprocessors to deliver
        the Service. This list reflects the integrations active in the{" "}
        {productName} codebase.
      </p>

      <div style={{ overflowX: "auto", maxWidth: "100%" }}>
      <table
        style={{
          width: "100%",
          borderCollapse: "collapse",
          marginTop: 16,
          fontSize: 14,
        }}
      >
        <thead>
          <tr style={{ borderBottom: "2px solid #e5e7eb", textAlign: "left" }}>
            <th style={{ padding: "8px 10px" }}>Subprocessor</th>
            <th style={{ padding: "8px 10px" }}>Purpose</th>
            <th style={{ padding: "8px 10px" }}>Data Processed</th>
          </tr>
        </thead>
        <tbody>
          {SUBPROCESSORS.map((sp) => (
            <tr key={sp.name} style={{ borderBottom: "1px solid #e5e7eb" }}>
              <td style={{ padding: "10px", fontWeight: 600, verticalAlign: "top" }}>
                {sp.name}
              </td>
              <td style={{ padding: "10px", verticalAlign: "top" }}>{sp.purpose}</td>
              <td style={{ padding: "10px", verticalAlign: "top" }}>{sp.data}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>

      <p style={{ marginTop: 20 }}>
        For questions about subprocessors, contact {privacyEmail}.
      </p>
    </LegalPageLayout>
  );
}
