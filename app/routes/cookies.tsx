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

export default function CookiePolicy() {
  const { productName, privacyEmail, cookiePolicyVersion, updatedAt } =
    useLoaderData<typeof loader>();

  return (
    <LegalPageLayout
      title={`Cookie & Storage Policy — ${productName}`}
      version={cookiePolicyVersion}
      updatedAt={updatedAt}
    >
      <p>
        This Cookie &amp; Storage Policy explains how {productName} uses
        cookies and browser storage (<code>localStorage</code>) on the merchant
        dashboard and storefront widget.
      </p>

      <h2>1. Strictly Necessary Cookies</h2>
      <p>
        {productName} sets only <strong>strictly necessary</strong>{" "}
        authentication and session cookies:
      </p>
      <ul>
        <li>
          <code>gimik_session</code> / <code>__session</code>: <code>HttpOnly</code>,{" "}
          <code>SameSite=Lax</code> session cookie used to keep signed-in
          merchants authenticated on the dashboard.
        </li>
        <li>
          <strong>Shopify Embedded Session:</strong> Managed by Shopify App
          Bridge / OAuth for merchants using {productName} inside Shopify Admin.
        </li>
      </ul>

      <h2>2. Storefront Widget Browser Storage</h2>
      <p>
        The {productName} storefront widget uses <code>localStorage</code>{" "}
        solely for functional state (such as preventing duplicate helpfulness
        votes and maintaining widget session state). It does not set
        cross-site advertising or analytics cookies.
      </p>

      <h2>3. No Non-Essential Tracking Cookies</h2>
      <p>
        {productName} does <strong>not</strong> load third-party advertising
        pixels, behavioural tracking cookies, or cross-site analytics scripts
        (such as Google Analytics, Meta Pixel, or Mixpanel). Because only
        strictly necessary cookies and functional storage are used, no
        third-party tracking consent banner is required.{" "}
        <em>
          [LAWYER: Confirm ePrivacy / GDPR strictly necessary exemption.]
        </em>
      </p>

      <h2>4. Questions</h2>
      <p>
        If you have questions about cookies or storage, contact{" "}
        {privacyEmail}.
      </p>
    </LegalPageLayout>
  );
}
