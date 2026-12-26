import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, redirect, useActionData, useLoaderData } from "react-router";
import prisma from "../db.server";
import { requireDashboardAuth } from "../services/auth.server";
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

async function resolveOptionalAuthTenantId(request: Request): Promise<string | null> {
  try {
    const auth = await requireDashboardAuth(request);
    return auth.tenantId;
  } catch {
    return null;
  }
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  const status = url.searchParams.get("status") || "";
  const authTenantId = await resolveOptionalAuthTenantId(request);

  const tenant = authTenantId
    ? await prisma.tenant.findUnique({
        where: { id: authTenantId },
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
    key: tenant?.publishableKey ?? "",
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
  const auth = await requireDashboardAuth(request);
  const form = await request.formData();
  const intent = String(form.get("intent") || "checkout");
  const origin = new URL(request.url).origin;

  const tenant = await prisma.tenant.findUnique({
    where: { id: auth.tenantId },
    select: {
      id: true,
      publishableKey: true,
      supportEmail: true,
      externalCustomerId: true,
      paymentProvider: true,
      shop: { select: { shopDomain: true } },
      storeConnections: { select: { platform: true } },
    },
  });
  if (!tenant) {
    return { error: "Account not found. Please sign in again." };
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
        returnUrl: `${origin}/pricing`,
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
  if (planTier !== "PRO" && planTier !== "GROWTH") {
    return { error: "Select Pro or Growth to subscribe." };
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
      publishableKey: tenant.publishableKey,
      planTier,
      successUrl: `${origin}/pricing?status=success`,
      cancelUrl: `${origin}/pricing?status=canceled`,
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
          color: "var(--p-color-text)",
          border: "1px solid var(--p-color-border)",
          borderRadius: "12px",
        }}
      >
        <h1 style={{ margin: "0 0 8px" }}>Shopify Managed Pricing</h1>
        <p style={{ color: "var(--p-color-text-secondary)", margin: "0 0 16px" }}>
          Shopify stores manage their subscription exclusively inside Shopify Admin.
        </p>
        <a
          href={shopifyManagedPricingUrl}
          style={{
            display: "inline-block",
            padding: "10px 16px",
            background: "var(--p-color-bg-fill-brand)",
            color: "var(--p-color-bg-surface)",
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
    <div style={{ minHeight: "100vh", background: "var(--p-color-bg)", padding: "40px 20px", boxSizing: "border-box" }}>
    <main
      style={{
        maxWidth: "1020px",
        margin: "0 auto",
        padding: "28px",
        background: "var(--p-color-bg-surface)",
        border: "1px solid rgba(15, 23, 42, 0.08)",
        borderRadius: "12px",
        fontFamily: "Inter, system-ui, -apple-system, sans-serif",
        color: "var(--p-color-text)",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
        <div>
          <h1 style={{ margin: "0 0 6px" }}>Gimik AI Plans &amp; Subscriptions</h1>
          <p style={{ margin: 0, color: "var(--p-color-text-secondary)" }}>
            Start with a <strong>14-day free trial</strong> on Pro ($29/mo) or Growth ($49/mo). Shopify stores use Shopify Managed Pricing in Admin; WooCommerce, BigCommerce &amp; Custom stores subscribe via Stripe or Razorpay.
          </p>
        </div>
        <a href="/connect" style={{ color: "var(--p-color-text)", fontWeight: 600 }}>
          + Connect a Store
        </a>
      </div>

      {status === "success" && (
        <p style={{ marginTop: "16px", padding: "12px", background: "var(--p-color-bg-surface-success)", border: "1px solid var(--p-color-text)", borderRadius: "8px", color: "var(--p-color-text-success)" }}>
          Payment received! Your plan will activate as soon as the payment webhook arrives.
        </p>
      )}
      {status === "canceled" && (
        <p style={{ marginTop: "16px", padding: "12px", background: "var(--p-color-bg-surface-warning)", border: "1px solid var(--p-color-text)", borderRadius: "8px", color: "var(--p-color-text)" }}>
          Checkout was canceled. No charges were made.
        </p>
      )}
      {actionData?.error && (
        <p style={{ marginTop: "16px", padding: "12px", background: "var(--p-color-bg-surface-critical)", border: "1px solid var(--p-color-text)", borderRadius: "8px", color: "var(--p-color-text)" }}>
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
          background: "var(--p-color-bg-surface-secondary)",
          border: "1px solid var(--p-color-border)",
          borderRadius: "8px",
        }}
      >
        <input
          name="key"
          defaultValue={key}
          placeholder="Paste your pk_live_... publishable key"
          style={{ flex: 1, padding: "8px 10px", border: "1px solid var(--p-color-border-strong)", borderRadius: "6px" }}
        />
        <button
          type="submit"
          style={{ padding: "8px 16px", background: "var(--p-color-text)", color: "var(--p-color-bg-surface)", border: 0, borderRadius: "6px", fontWeight: 600, cursor: "pointer" }}
        >
          Load Account
        </button>
      </Form>

      {tenant && (
        <div
          style={{
            marginTop: "16px",
            padding: "14px",
            background: "var(--p-color-bg-surface-secondary)",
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
                style={{ padding: "6px 12px", background: "var(--p-color-bg-surface)", border: "1px solid var(--p-color-border-strong)", borderRadius: "6px", fontWeight: 600, cursor: "pointer" }}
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
        {(["PRO", "GROWTH"] as const).map((tier) => {
          const plan = plans[tier];
          const isCurrent = tenant?.planTier === tier;
          return (
            <div
              key={tier}
              style={{
                border: isCurrent ? "2px solid var(--p-color-text)" : "1px solid var(--p-color-border)",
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
                <ul style={{ margin: 0, paddingLeft: "18px", fontSize: "13px", color: "var(--p-color-text)", lineHeight: 1.5 }}>
                  {plan.features.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </div>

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
                      background: "var(--p-color-bg-fill-brand)",
                      color: "var(--p-color-bg-surface)",
                      border: 0,
                      borderRadius: "8px",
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
                      background: "var(--p-color-bg-fill-info)",
                      color: "var(--p-color-bg-surface)",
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
            </div>
          );
        })}
      </div>
    </main>
    </div>
  );
}
