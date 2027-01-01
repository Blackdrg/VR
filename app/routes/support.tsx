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

export default function SupportPage() {
  const {
    productName,
    legalEntityName,
    registeredAddress,
    supportEmail,
    privacyEmail,
    grievanceOfficer,
    updatedAt,
  } = useLoaderData<typeof loader>();

  return (
    <LegalPageLayout
      title={`Support, Setup & Contact — ${productName}`}
      updatedAt={updatedAt}
    >
      <p>
        Need help setting up {productName} on your store? Contact our team at{" "}
        <a href={`mailto:${supportEmail}`}>{supportEmail}</a>.
      </p>

      <h2>Quick Setup Guide</h2>
      <ol>
        <li>
          Install or connect {productName} — your products and store policies
          sync automatically.
        </li>
        <li>
          For Shopify, open <strong>Theme Editor</strong> from the dashboard to
          place the <strong>AI Product FAQ</strong> block on your product
          template and save. For standalone stores, embed the Shadow DOM SDK
          snippet from <strong>Channels</strong>.
        </li>
        <li>
          Use <strong>Q&amp;A Manager / Inbox</strong> to review shopper
          questions or override &amp; pin custom answers.
        </li>
      </ol>

      <h2>Help &amp; FAQ</h2>
      <ul>
        <li>
          <strong>How does {productName} answer questions?</strong> Answers are
          grounded in your synced product catalog, policies, and uploaded
          documents using Google Gemini, and fall back to your support email
          when unsure.
        </li>
        <li>
          <strong>What happens if I hit my monthly AI Credit limit?</strong>{" "}
          Your widget automatically switches to <strong>Cache-Only Mode</strong>{" "}
          so cached FAQs continue working without downtime.
        </li>
        <li>
          <strong>How do I export or delete my data?</strong> Use{" "}
          <strong>Settings → Data Export</strong> in the dashboard, or email{" "}
          {privacyEmail}.
        </li>
      </ul>

      <h2>Accessibility Statement</h2>
      <p>
        We aim for the {productName} dashboard and storefront widget to be
        usable with keyboard navigation and screen readers. If you encounter an
        accessibility barrier, please email{" "}
        <a href={`mailto:${supportEmail}`}>{supportEmail}</a>.
      </p>

      <h2>Contact &amp; Grievance Officer</h2>
      <p>
        <strong>Entity:</strong> {legalEntityName}
        <br />
        <strong>Address:</strong> {registeredAddress}
        <br />
        <strong>Support:</strong> {supportEmail}
        <br />
        <strong>Privacy / Data Requests:</strong> {privacyEmail}
        <br />
        <strong>Grievance Officer (India DPDP):</strong> {grievanceOfficer}
      </p>
    </LegalPageLayout>
  );
}
