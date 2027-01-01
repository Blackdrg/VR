import styles from "../styles/pricing.module.css";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, redirect, useActionData, useLoaderData } from "react-router";

export const meta = () => [{ title: "Pricing & Plans — Gimik AI" }];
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
          externalSubscriptionId: true,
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
      externalSubscriptionId: true,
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

  if (intent === "cancelRazorpay") {
    if (tenant.paymentProvider !== "RAZORPAY" || !tenant.externalSubscriptionId) {
      return { error: "No active Razorpay subscription found to cancel." };
    }
    const { cancelExternalSubscriptionIfAny } = await import("../services/billing.server");
    const result = await cancelExternalSubscriptionIfAny(tenant.id);
    if (!result.canceled) {
      return { error: result.error ?? "Failed to cancel Razorpay subscription." };
    }
    await prisma.tenant.update({
      where: { id: tenant.id },
      data: { planTier: "PAUSED", externalSubscriptionId: null },
    });
    return { ok: true, message: "Your Razorpay subscription has been cancelled." };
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
        className={styles.s1}
      >
        <h1 className={styles.s2}>Shopify Managed Pricing</h1>
        <p className={styles.s3}>
          Shopify stores manage their subscription exclusively inside Shopify Admin.
        </p>
        <a
          href={shopifyManagedPricingUrl}
          className={styles.s4}
        >
          Manage Plan in Shopify Admin →
        </a>
      </main>
    );
  }

  return (
    <div className={styles.s5}>
    <main
      className={styles.s6}
    >
      <div className={styles.s7}>
        <div>
          <h1 className={styles.s8}>Gimik AI Plans &amp; Subscriptions</h1>
          <p className={styles.s9}>
            Start with a <strong>14-day free trial</strong> on Pro ($29/mo) or Growth ($49/mo). Shopify stores use Shopify Managed Pricing in Admin; WooCommerce, BigCommerce &amp; Custom stores subscribe via Stripe or Razorpay.
          </p>
        </div>
        <a href="/connect" className={styles.s10}>
          + Connect a Store
        </a>
      </div>

      {status === "success" && (
        <p className={styles.s11}>
          Payment received! Your plan will activate as soon as the payment webhook arrives.
        </p>
      )}
      {status === "canceled" && (
        <p className={styles.s12}>
          Checkout was canceled. No charges were made.
        </p>
      )}
      {actionData?.error && (
        <p className={styles.s13}>
          {actionData.error}
        </p>
      )}

      <Form
        method="get"
        className={styles.s14}
      >
        <input
          name="key"
          defaultValue={key}
          placeholder="Paste your pk_live_... publishable key"
          className={styles.s15}
        />
        <button
          type="submit"
          className={styles.s16}
        >
          Load Account
        </button>
      </Form>

      {tenant && (
        <div
          className={styles.s17}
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
                className={styles.s18}
              >
                Manage Stripe Billing
              </button>
            </Form>
          )}
          {tenant.paymentProvider === "RAZORPAY" && tenant.externalSubscriptionId && (
            <Form method="post">
              <input type="hidden" name="intent" value="cancelRazorpay" />
              <input type="hidden" name="publishableKey" value={tenant.publishableKey} />
              <button
                type="submit"
                className={styles.s19}
              >
                Cancel Razorpay Subscription
              </button>
            </Form>
          )}
        </div>
      )}

      <div
        className={styles.s20}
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
                <h2 className={styles.s21}>{plan.name}</h2>
                <p className={styles.s22}>
                  {plan.priceLabel}
                </p>
                <ul className={styles.s23}>
                  {plan.features.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </div>

              <div className={styles.s24}>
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
