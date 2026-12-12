import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, redirect, useActionData, useLoaderData } from "react-router";
import prisma from "../db.server";
import {
  type BillingPlanTier,
  SAAS_PLAN_DETAILS,
  getManagedPricingUrl,
} from "../services/billing.server";
import {
  createRazorpaySubscription,
  createStripeCheckoutSession,
  createStripePortalSession,
  getGatewayCapabilities,
} from "../services/payment-gateways.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  const key = url.searchParams.get("key")?.trim() || "";
  const status = url.searchParams.get("status") || "";

  const tenant = key.startsWith("pk_")
    ? await prisma.tenant.findUnique({
        where: { publishableKey: key },
        select: {
          id: true,
          name: true,
          publishableKey: true,
          planTier: true,
          monthlyQuestionsUsed: true,
          monthlyQuestionCap: true,
          paymentProvider: true,
          externalCustomerId: true,
          subscriptionStatus: true,
          shop: { select: { shopDomain: true } },
          storeConnections: { select: { platform: true } },
        },
      })
    : null;

  const isShopifyOnlyTenant = Boolean(
    tenant?.shop &&
      !tenant.storeConnections.some((c) => c.platform !== "SHOPIFY"),
  );

  return {
    key,
    status,
    tenant,
    isShopifyOnlyTenant,
    shopifyManagedPricingUrl:
      isShopifyOnlyTenant && tenant?.shop
        ? getManagedPricingUrl(tenant.shop.shopDomain)
        : null,
    plans: SAAS_PLAN_DETAILS,
    gateways: getGatewayCapabilities(),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const form = await request.formData();
  const intent = String(form.get("intent") || "checkout");
  const publishableKey = String(form.get("publishableKey") || "").trim();
  const origin = new URL(request.url).origin;

  if (!publishableKey.startsWith("pk_")) {
    return {
      error:
        "Enter your pk_live_... publishable key first (or create one at /connect).",
    };
  }

  const tenant = await prisma.tenant.findUnique({
    where: { publishableKey },
    select: {
      id: true,
      supportEmail: true,
      externalCustomerId: true,
      paymentProvider: true,
      shop: { select: { shopDomain: true } },
      storeConnections: { select: { platform: true } },
    },
  });
  if (!tenant) {
    return { error: "Unknown publishable key." };
  }

  const isShopifyOnlyTenant = Boolean(
    tenant.shop &&
      !tenant.storeConnections.some((c) => c.platform !== "SHOPIFY"),
  );
  if (isShopifyOnlyTenant && tenant.shop) {
    return redirect(getManagedPricingUrl(tenant.shop.shopDomain));
  }

  if (intent === "portal") {
    if (tenant.paymentProvider !== "STRIPE" || !tenant.externalCustomerId) {
      return { error: "Stripe billing portal is only available for active Stripe subscribers." };
    }
    try {
      const { portalUrl } = await createStripePortalSession({
        customerId: tenant.externalCustomerId,
        returnUrl: `${origin}/pricing?key=${encodeURIComponent(publishableKey)}`,
      });
      return redirect(portalUrl);
    } catch (err) {
      return {
        error: err instanceof Error ? err.message : "Failed to open billing portal.",
      };
    }
  }

  const gateway = String(form.get("gateway") || "STRIPE").toUpperCase();
  const planTier = String(form.get("planTier") || "PRO").toUpperCase() as BillingPlanTier;
  if (planTier !== "PRO" && planTier !== "GROWTH" && planTier !== "ENTERPRISE") {
    return { error: "Select Pro, Growth, or Enterprise to subscribe." };
  }

  try {
    if (gateway === "RAZORPAY") {
      const { checkoutUrl } = await createRazorpaySubscription({
        tenantId: tenant.id,
        planTier,
      });
      return redirect(checkoutUrl);
    }

    const { checkoutUrl } = await createStripeCheckoutSession({
      tenantId: tenant.id,
      publishableKey,
      planTier,
      successUrl: `${origin}/pricing?key=${encodeURIComponent(publishableKey)}&status=success`,
      cancelUrl: `${origin}/pricing?key=${encodeURIComponent(publishableKey)}&status=canceled`,
      customerEmail: tenant.supportEmail,
    });
    return redirect(checkoutUrl);
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : "Unable to start checkout.",
    };
  }
};

export default function PricingPage() {
  const {
    key,
    status,
    tenant,
    isShopifyOnlyTenant,
    shopifyManagedPricingUrl,
    plans,
    gateways,
  } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();

  if (isShopifyOnlyTenant && shopifyManagedPricingUrl) {
    return (
      <main
        style={{
          maxWidth: "720px",
          margin: "48px auto",
          padding: "24px",
          fontFamily: "system-ui, -apple-system, sans-serif",
          color: "#111827",
          border: "1px solid #e5e7eb",
          borderRadius: "12px",
        }}
      >
        <h1 style={{ margin: "0 0 8px" }}>Shopify Managed Pricing</h1>
        <p style={{ color: "#4b5563", margin: "0 0 16px" }}>
          Shopify stores manage their subscription exclusively inside Shopify Admin.
        </p>
        <a
          href={shopifyManagedPricingUrl}
          style={{
            display: "inline-block",
            padding: "10px 16px",
            background: "#111827",
            color: "#ffffff",
            borderRadius: "8px",
            textDecoration: "none",
            fontWeight: 600,
          }}
        >
          Manage Plan in Shopify Admin →
        </a>
      </main>
    );
  }

  return (
    <main
      style={{
        maxWidth: "1020px",
        margin: "40px auto",
        padding: "0 20px",
        fontFamily: "system-ui, -apple-system, sans-serif",
        color: "#111827",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
        <div>
          <h1 style={{ margin: "0 0 6px" }}>Gimik AI Plans &amp; Subscriptions</h1>
          <p style={{ margin: 0, color: "#4b5563" }}>
            Shopify stores use Shopify Managed Pricing in Admin. WooCommerce, BigCommerce &amp; Custom stores can subscribe via Stripe or Razorpay.
          </p>
        </div>
        <a href="/connect" style={{ color: "#111827", fontWeight: 600 }}>
          + Connect a Store
        </a>
      </div>

      {status === "success" && (
        <p style={{ marginTop: "16px", padding: "12px", background: "#f0fdf4", border: "1px solid #86efac", borderRadius: "8px", color: "#166534" }}>
          Payment received! Your plan will activate as soon as the payment webhook arrives.
        </p>
      )}
      {status === "canceled" && (
        <p style={{ marginTop: "16px", padding: "12px", background: "#fefce8", border: "1px solid #fde047", borderRadius: "8px", color: "#854d0e" }}>
          Checkout was canceled. No charges were made.
        </p>
      )}
      {actionData?.error && (
        <p style={{ marginTop: "16px", padding: "12px", background: "#fef2f2", border: "1px solid #fca5a5", borderRadius: "8px", color: "#991b1b" }}>
          {actionData.error}
        </p>
      )}

      <Form
        method="get"
        style={{
          marginTop: "20px",
          display: "flex",
          gap: "8px",
          padding: "14px",
          background: "#f9fafb",
          border: "1px solid #e5e7eb",
          borderRadius: "8px",
        }}
      >
        <input
          name="key"
          defaultValue={key}
          placeholder="Paste your pk_live_... publishable key"
          style={{ flex: 1, padding: "8px 10px", border: "1px solid #d1d5db", borderRadius: "6px" }}
        />
        <button
          type="submit"
          style={{ padding: "8px 16px", background: "#111827", color: "#fff", border: 0, borderRadius: "6px", fontWeight: 600, cursor: "pointer" }}
        >
          Load Account
        </button>
      </Form>

      {tenant && (
        <div
          style={{
            marginTop: "16px",
            padding: "14px",
            background: "#f3f4f6",
            borderRadius: "8px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "10px",
          }}
        >
          <div>
            <strong>{tenant.name}</strong> — Plan: <strong>{tenant.planTier}</strong> ({tenant.subscriptionStatus}) ·{" "}
            {tenant.monthlyQuestionsUsed} / {tenant.monthlyQuestionCap} questions used
          </div>
          {tenant.paymentProvider === "STRIPE" && tenant.externalCustomerId && (
            <Form method="post">
              <input type="hidden" name="intent" value="portal" />
              <input type="hidden" name="publishableKey" value={tenant.publishableKey} />
              <button
                type="submit"
                style={{ padding: "6px 12px", background: "#fff", border: "1px solid #d1d5db", borderRadius: "6px", fontWeight: 600, cursor: "pointer" }}
              >
                Manage Stripe Billing
              </button>
            </Form>
          )}
        </div>
      )}

      <div
        style={{
          marginTop: "24px",
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
          gap: "16px",
        }}
      >
        {(["FREE", "PRO", "GROWTH", "ENTERPRISE"] as const).map((tier) => {
          const plan = plans[tier];
          const isCurrent = tenant?.planTier === tier;
          return (
            <div
              key={tier}
              style={{
                border: isCurrent ? "2px solid #111827" : "1px solid #e5e7eb",
                borderRadius: "10px",
                padding: "18px",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                gap: "14px",
              }}
            >
              <div>
                <h2 style={{ margin: "0 0 4px", fontSize: "18px" }}>{plan.name}</h2>
                <p style={{ margin: "0 0 12px", fontWeight: 700, fontSize: "16px" }}>
                  {plan.priceLabel}
                </p>
                <ul style={{ margin: 0, paddingLeft: "18px", fontSize: "13px", color: "#374151", lineHeight: 1.5 }}>
                  {plan.features.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </div>

              {tier === "FREE" ? (
                <div style={{ fontSize: "13px", color: "#6b7280", fontWeight: 600 }}>
                  {isCurrent ? "Current Plan" : "Default on signup"}
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                  <Form method="post">
                    <input type="hidden" name="intent" value="checkout" />
                    <input type="hidden" name="gateway" value="STRIPE" />
                    <input type="hidden" name="planTier" value={tier} />
                    <input type="hidden" name="publishableKey" value={tenant?.publishableKey || key} />
                    <button
                      type="submit"
                      style={{
                        width: "100%",
                        padding: "9px 12px",
                        background: "#111827",
                        color: "#fff",
                        border: 0,
                        borderRadius: "6px",
                        fontWeight: 600,
                        cursor: "pointer",
                        opacity: gateways.stripeEnabled ? 1 : 0.75,
                      }}
                    >
                      Subscribe via Stripe
                    </button>
                  </Form>
                  <Form method="post">
                    <input type="hidden" name="intent" value="checkout" />
                    <input type="hidden" name="gateway" value="RAZORPAY" />
                    <input type="hidden" name="planTier" value={tier} />
                    <input type="hidden" name="publishableKey" value={tenant?.publishableKey || key} />
                    <button
                      type="submit"
                      style={{
                        width: "100%",
                        padding: "9px 12px",
                        background: "#2563eb",
                        color: "#fff",
                        border: 0,
                        borderRadius: "6px",
                        fontWeight: 600,
                        cursor: "pointer",
                        opacity: gateways.razorpayEnabled ? 1 : 0.75,
                      }}
                    >
                      Subscribe via Razorpay
                    </button>
                  </Form>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </main>
  );
}
