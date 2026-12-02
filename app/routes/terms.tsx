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

export default function TermsOfService() {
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
      <h1>Terms of Service — {appName}</h1>
      <p style={{ color: "#6b7280" }}>Last updated: {updatedAt}</p>

      <h2>1. Service Description</h2>
      <p>
        {appName} provides an AI-powered pre-purchase product Q&amp;A widget for
        Shopify storefronts, grounded in merchant-synced product data and store
        policies.
      </p>

      <h2>2. Plans &amp; Billing</h2>
      <p>
        Subscriptions (Free, Pro, and Growth) are billed through Shopify Managed
        Pricing. Usage caps reset on a rolling 30-day cycle. You may upgrade,
        downgrade, or uninstall at any time from your Shopify Admin.
      </p>

      <h2>3. AI Accuracy &amp; Merchant Responsibility</h2>
      <p>
        While {appName} is engineered to answer strictly from synced store
        context and allows merchants to override or pin any answer, merchants
        remain responsible for reviewing storefront answers and keeping product
        descriptions and policies accurate.
      </p>

      <h2>4. Contact</h2>
      <p>
        Questions about these terms? Email{" "}
        <a href={`mailto:${supportEmail}`}>{supportEmail}</a>.
      </p>
    </main>
  );
}
