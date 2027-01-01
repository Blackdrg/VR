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

export default function DataProcessingAgreement() {
  const {
    productName,
    legalEntityName,
    privacyEmail,
    jurisdiction,
    dpaVersion,
    updatedAt,
  } = useLoaderData<typeof loader>();

  return (
    <LegalPageLayout
      title={`Data Processing Agreement (DPA) — ${productName}`}
      version={dpaVersion}
      updatedAt={updatedAt}
    >
      <p>
        This Data Processing Agreement (&ldquo;DPA&rdquo;) forms part of the{" "}
        <a href="/terms">Terms of Service</a> between the Merchant
        (&ldquo;Controller&rdquo;) and {legalEntityName} (&ldquo;{productName}&rdquo;,
        &ldquo;Processor&rdquo;) where {productName} processes personal data on
        the Merchant&apos;s behalf.
      </p>

      <h2>1. Subject Matter &amp; Duration</h2>
      <p>
        {productName} processes storefront shopper questions, conversation
        context, and (when enabled) WhatsApp/order-lookup inputs solely to
        provide AI-assisted product Q&amp;A and conversion analytics for the
        duration of the Merchant&apos;s active subscription, plus the retention
        period described in our <a href="/privacy">Privacy Policy</a>.
      </p>

      <h2>2. Processor Obligations</h2>
      <ul>
        <li>
          Process personal data only on documented instructions from the
          Merchant (as configured in the {productName} dashboard).
        </li>
        <li>
          Apply automated PII redaction (<code>redactPii()</code> /{" "}
          <code>maskPii()</code>) before persisting shopper questions and
          answers.
        </li>
        <li>
          Encrypt stored merchant API credentials at rest using AES-256-GCM and
          enforce tenant-scoped database access.
        </li>
        <li>
          Assist the Merchant with data subject access, export, and deletion
          requests (including Shopify&apos;s compliance webhooks and dashboard
          export tools).
        </li>
      </ul>

      <h2>3. Subprocessors</h2>
      <p>
        The Merchant provides general written authorization for {productName} to
        engage the subprocessors listed on our{" "}
        <a href="/subprocessors">Subprocessor List</a>.
      </p>

      <h2>4. International Transfers &amp; Governing Law</h2>
      <p>
        <em>
          [LAWYER: Insert Standard Contractual Clauses (SCCs) / UK IDTA / India
          DPDP cross-border transfer terms and audit/breach-notification
          timelines.]
        </em>
      </p>
      <p>
        <strong>Governing Law:</strong> {jurisdiction} ·{" "}
        <strong>Privacy Contact:</strong> {privacyEmail}
      </p>
    </LegalPageLayout>
  );
}
