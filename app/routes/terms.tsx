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

export default function TermsOfService() {
  const {
    productName,
    legalEntityName,
    registeredAddress,
    supportEmail,
    jurisdiction,
    refundPeriod,
    termsVersion,
    updatedAt,
  } = useLoaderData<typeof loader>();

  return (
    <LegalPageLayout
      title={`Terms of Service — ${productName}`}
      version={termsVersion}
      updatedAt={updatedAt}
    >
      <p>
        These Terms of Service (&ldquo;Terms&rdquo;, version{" "}
        <code>{termsVersion}</code>) govern your access to and use of{" "}
        {productName}, including the merchant dashboard, Theme App Extension,
        Shadow DOM SDK, APIs, and WhatsApp/MCP integrations (&ldquo;Service&rdquo;)
        operated by {legalEntityName} (&ldquo;we&rdquo;, &ldquo;us&rdquo;). By
        creating an account, installing, or connecting a store to {productName},
        you agree to these Terms on behalf of your business
        (&ldquo;Merchant&rdquo;, &ldquo;you&rdquo;).
      </p>

      <h2>1. Service Scope &amp; Storefront Integrations</h2>
      <p>
        {productName} provides AI-assisted product Q&amp;A, semantic FAQ
        caching, shopping assistant tools, and conversion analytics for
        Shopify, WooCommerce, BigCommerce, and custom storefronts. You grant{" "}
        {productName} a limited, revocable licence to ingest your product
        catalog, variant stock, store policies, reviews, and uploaded documents
        solely to deliver the Service.
      </p>

      <h2>2. AI Output, Voice &amp; WhatsApp Disclosure</h2>
      <ul>
        <li>
          <strong>Automated Responses:</strong> Answers are generated using
          Google Gemini models grounded in your synced store data. Because
          generative AI can misinterpret ambiguous queries or incomplete
          catalog data, <strong>{productName} does not guarantee 100% accuracy</strong>{" "}
          of AI-generated responses.
        </li>
        <li>
          <strong>Merchant Oversight:</strong> You are responsible for
          maintaining accurate product descriptions, pricing, and policies in
          your store, reviewing flagged answers in your dashboard, and ensuring
          compliance with applicable laws (including health, medical, cosmetic,
          financial, or safety claims).
        </li>
        <li>
          <strong>WhatsApp &amp; Voice Notes:</strong> If you enable WhatsApp,
          you are responsible for obtaining any required shopper consent before
          initiating or automating WhatsApp conversations and voice note
          transcription.
        </li>
      </ul>

      <h2>3. Subscriptions, Quotas &amp; Refund Policy</h2>
      <ul>
        <li>
          <strong>Shopify Installs:</strong> Subscriptions are billed through{" "}
          <strong>Shopify Managed Pricing</strong> and governed by
          Shopify&apos;s billing terms.
        </li>
        <li>
          <strong>Standalone Installs:</strong> Subscriptions are billed via{" "}
          <strong>Stripe</strong> or <strong>Razorpay</strong>. Applicable
          taxes (such as Indian GST or VAT/sales tax) are added at checkout.
        </li>
        <li>
          <strong>Quotas &amp; Cache-Only Mode:</strong> If you exhaust your
          monthly AI Credit cap, {productName} shifts your widget to{" "}
          <strong>Cache-Only Mode</strong> (serving cached FAQs and your
          support-email fallback) rather than taking the widget offline.
        </li>
        <li>
          <strong>Cancellation &amp; Refunds:</strong> You may cancel anytime
          from your billing portal or by uninstalling the app.{" "}
          <strong>Refund Policy:</strong> {refundPeriod}
        </li>
      </ul>

      <h2>4. Acceptable Use Policy</h2>
      <ul>
        <li>
          Do not use {productName} to sell illegal goods, counterfeit items, or
          products prohibited by our payment or AI providers.
        </li>
        <li>
          Do not attempt to bypass rate limits, reverse-engineer the Service,
          or inject prompt-injection payloads.
        </li>
        <li>
          We may suspend or terminate accounts that violate these Terms or
          generate abusive traffic.
        </li>
      </ul>

      <h2>5. Limitation of Liability &amp; Governing Law</h2>
      <p>
        <em>
          [LAWYER: Review limitation of liability, indemnification, and dispute
          resolution clauses before publication.]
        </em>
      </p>
      <p>
        <strong>Governing Law &amp; Jurisdiction:</strong> {jurisdiction}
      </p>

      <h2>6. Contact</h2>
      <p>
        {legalEntityName} · {registeredAddress} ·{" "}
        <a href={`mailto:${supportEmail}`}>{supportEmail}</a>
      </p>
    </LegalPageLayout>
  );
}
