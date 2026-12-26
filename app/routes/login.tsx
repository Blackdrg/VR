import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, redirect, useActionData, useLoaderData } from "react-router";
import prisma from "../db.server";
import { checkRateLimitAsync } from "../services/ratelimit.server";
import {
  createMagicLink,
  getTrustedOrigin,
  resolveStandaloneSession,
} from "../utils/auth-context.server";
import { getClientIp } from "../utils/proxy-hmac.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  const allowSwitch = url.searchParams.get("switch") === "1";
  const session = await resolveStandaloneSession(request);
  if (session && !allowSwitch) {
    const tenant = await prisma.tenant.findUnique({
      where: { id: session.tenantId },
      select: { publishableKey: true },
    });
    if (tenant) {
      throw redirect("/app");
    }
  }
  return { ok: true, switching: allowSwitch };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const form = await request.formData();
  const email = String(form.get("email") || "").trim().toLowerCase();

  const ip = getClientIp(request);
  const ipRate = await checkRateLimitAsync(`login:${ip}`, 10, 60_000);
  if (!ipRate.allowed) {
    return { error: "Too many sign-in attempts. Please wait a minute and try again." };
  }

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: "Please enter a valid email address." };
  }

  const emailRate = await checkRateLimitAsync(`login-email:${email}`, 5, 15 * 60_000);
  if (!emailRate.allowed) {
    return { error: "Too many magic links requested for this email. Please wait 15 minutes." };
  }

  const origin = getTrustedOrigin(request);
  const result = await createMagicLink({ email, origin, tenantId: null });

  return {
    submitted: true,
    sent: result.sent,
    devMagicUrl: result.devMagicUrl,
  };
};

export default function StandaloneLoginPage() {
  useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();

  return (
    <div style={{ minHeight: "100vh", background: "var(--p-color-bg)", padding: "60px 20px", boxSizing: "border-box" }}>
    <main
      style={{
        maxWidth: "460px",
        margin: "0 auto",
        padding: "28px",
        background: "var(--p-color-bg-surface)",
        border: "1px solid rgba(15, 23, 42, 0.08)",
        borderRadius: "12px",
        fontFamily: "Inter, system-ui, -apple-system, sans-serif",
        color: "var(--p-color-text)",
      }}
    >
      <h1 style={{ marginBottom: "8px" }}>Sign in to Gimik AI</h1>
      <p style={{ color: "var(--p-color-text-secondary)", marginTop: 0 }}>
        Passwordless magic-link login for WooCommerce, BigCommerce, and Headless store owners.
      </p>

      {actionData?.error && (
        <p style={{ color: "var(--p-color-text-critical)", fontWeight: 600 }}>{actionData.error}</p>
      )}

      {actionData?.submitted && (
        <div
          style={{
            padding: "12px",
            background: "var(--p-color-bg-surface-success)",
            border: "1px solid var(--p-color-text)",
            borderRadius: "8px",
            marginBottom: "16px",
          }}
        >
          <strong>Check your inbox!</strong> A 15-minute sign-in link has been generated.
          {actionData.devMagicUrl && (
            <p style={{ margin: "8px 0 0", fontSize: "13px", wordBreak: "break-all" }}>
              Dev link: <a href={actionData.devMagicUrl}>{actionData.devMagicUrl}</a>
            </p>
          )}
        </div>
      )}

      <Form
        method="post"
        style={{ display: "flex", flexDirection: "column", gap: "12px" }}
      >
        <label>
          Work Email
          <input
            type="email"
            name="email"
            required
            placeholder="founder@mystore.com"
            style={{
              width: "100%",
              padding: "10px 12px",
              marginTop: "4px",
              border: "1px solid var(--gimik-border)",
              borderRadius: "var(--gimik-radius-sm)",
              background: "var(--gimik-surface)",
              color: "var(--gimik-ink)",
              boxSizing: "border-box",
            }}
          />
        </label>

        <button
          type="submit"
          style={{
            padding: "10px 14px",
            background: "var(--p-color-bg-fill-brand)",
            color: "var(--p-color-bg-surface)",
            border: 0,
            borderRadius: "8px",
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          Send Magic Sign-In Link
        </button>
      </Form>

      <p style={{ marginTop: "20px", fontSize: "14px", color: "var(--p-color-text-secondary)" }}>
        New store? <a href="/connect">Connect a store</a> · Shopify merchant?{" "}
        <a href="/">Sign in with Shopify</a>
      </p>
    </main>
    </div>
  );
}
