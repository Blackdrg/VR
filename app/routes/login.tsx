import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, redirect, useActionData, useLoaderData } from "react-router";
import prisma from "../db.server";
import {
  createMagicLink,
  getTrustedOrigin,
  resolveStandaloneSession,
} from "../utils/auth-context.server";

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
  const publishableKey = String(form.get("publishableKey") || "").trim();

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: "Please enter a valid email address." };
  }

  let tenantId: string | null = null;
  if (publishableKey) {
    const tenant = await prisma.tenant.findUnique({
      where: { publishableKey },
      select: {
        id: true,
        _count: { select: { members: true } },
        members: {
          where: { user: { email } },
          select: { id: true },
          take: 1,
        },
      },
    });
    if (!tenant) {
      return { error: "Unknown publishable key (pk_live_...)." };
    }
    // Prevent unauthenticated tenant takeover using a public pk_live_ key:
    // only allow claiming if the workspace has no members yet or this email is already a member.
    if (tenant._count.members > 0 && tenant.members.length === 0) {
      return {
        error:
          "This email is not a member of that store workspace. Ask the store owner to invite you from Settings.",
      };
    }
    tenantId = tenant.id;
  }

  const origin = getTrustedOrigin(request);
  const result = await createMagicLink({ email, origin, tenantId });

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
    <main
      style={{
        maxWidth: "460px",
        margin: "60px auto",
        padding: "0 20px",
        fontFamily: "system-ui, -apple-system, sans-serif",
        color: "#111827",
      }}
    >
      <h1 style={{ marginBottom: "8px" }}>Sign in to Gimik AI</h1>
      <p style={{ color: "#4b5563", marginTop: 0 }}>
        Passwordless magic-link login for WooCommerce, BigCommerce, and Headless store owners.
      </p>

      {actionData?.error && (
        <p style={{ color: "#b91c1c", fontWeight: 600 }}>{actionData.error}</p>
      )}

      {actionData?.submitted && (
        <div
          style={{
            padding: "12px",
            background: "#f0fdf4",
            border: "1px solid #86efac",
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
            style={{ width: "100%", padding: "8px", marginTop: "4px" }}
          />
        </label>

        <label>
          Store Publishable Key (optional on first login)
          <input
            type="text"
            name="publishableKey"
            placeholder="pk_live_..."
            style={{ width: "100%", padding: "8px", marginTop: "4px" }}
          />
        </label>

        <button
          type="submit"
          style={{
            padding: "10px 14px",
            background: "#111827",
            color: "#fff",
            border: 0,
            borderRadius: "6px",
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          Send Magic Sign-In Link
        </button>
      </Form>

      <p style={{ marginTop: "20px", fontSize: "14px", color: "#6b7280" }}>
        New store? <a href="/connect">Connect a store</a> · Shopify merchant?{" "}
        <a href="/">Sign in with Shopify</a>
      </p>
    </main>
  );
}
