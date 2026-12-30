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

export default function SecurityPage() {
  const { productName, supportEmail, updatedAt } =
    useLoaderData<typeof loader>();

  return (
    <LegalPageLayout
      title={`Security — ${productName}`}
      updatedAt={updatedAt}
    >
      <p>
        This page summarizes the technical security controls implemented in{" "}
        {productName}.
      </p>

      <ul>
        <li>
          <strong>Credential Encryption:</strong> Stored merchant API
          credentials are encrypted at rest using <strong>AES-256-GCM</strong>{" "}
          (<code>crypto.server.ts</code>).
        </li>
        <li>
          <strong>Request &amp; Webhook Verification:</strong> Shopify App
          Proxy requests and platform webhooks are verified using{" "}
          <strong>HMAC-SHA256</strong> signatures.
        </li>
        <li>
          <strong>Automated PII Redaction:</strong> Shopper questions and
          answers pass through <code>redactPii()</code> and{" "}
          <code>maskPii()</code> before database persistence.
        </li>
        <li>
          <strong>Tenant Isolation:</strong> Database queries are scoped by{" "}
          <code>tenantId</code> / <code>shop</code>.
        </li>
        <li>
          <strong>Rate Limiting &amp; Session Security:</strong> Distributed
          rate limiting via Upstash Redis and <code>HttpOnly</code>,{" "}
          <code>SameSite=Lax</code> session cookies.
        </li>
      </ul>

      <h2>Breach Response &amp; Notification</h2>
      <p>
        In the event of a confirmed personal data breach, {productName} follows
        its incident response runbook to contain the issue, assess affected
        tenants, and notify affected Merchants without undue delay so they can
        fulfil regulatory obligations.{" "}
        <em>
          [LAWYER: Confirm statutory notification timelines under EU GDPR (72
          hours) and India DPDP Act.]
        </em>
      </p>

      <h2>Responsible Disclosure</h2>
      <p>
        To report a security issue, please email{" "}
        <a href={`mailto:${supportEmail}`}>{supportEmail}</a>.
      </p>
    </LegalPageLayout>
  );
}
