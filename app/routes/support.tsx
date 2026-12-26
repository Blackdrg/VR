import type { LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  void request;
  return {
    appName: process.env.APP_NAME || "Gimik AI Product FAQ",
    supportEmail:
      process.env.SUPPORT_EMAIL || "support@faq-objection-buster.app",
  };
};

export default function SupportPage() {
  const { appName, supportEmail } = useLoaderData<typeof loader>();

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
      <h1>Support — {appName}</h1>
      <p>
        Need help setting up {appName} on your Shopify store? Reach our team
        anytime at <a href={`mailto:${supportEmail}`}>{supportEmail}</a>.
      </p>

      <h2>Quick Setup Guide</h2>
      <ol>
        <li>
          Install {appName} — your products and store policies sync
          automatically.
        </li>
        <li>
          Click <strong>Open Theme Editor</strong> from the dashboard to place
          the <strong>AI Product FAQ</strong> block on your product template and
          save.
        </li>
        <li>
          Use <strong>Q&amp;A Manager</strong> to review shopper questions or
          override &amp; pin custom answers.
        </li>
      </ol>

      <h2>Links</h2>
      <ul>
        <li>
          <a href="/privacy">Privacy Policy</a>
        </li>
        <li>
          <a href="/terms">Terms of Service</a>
        </li>
      </ul>
    </main>
  );
}
