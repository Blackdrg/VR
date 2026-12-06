import { useEffect } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { Form, useFetcher, useLoaderData } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import prisma from "../db.server";
import { requireDashboardAuth } from "../services/auth.server";
import {
  PLAN_DETAILS,
  type PlanTier,
  ensureShopRecord,
  getManagedPricingUrl,
  syncShopSubscription,
} from "../services/billing.server";
import { authenticate } from "../shopify.server";
import { SESSION_COOKIE_NAME } from "../utils/auth-context.server";

function isStandaloneRequest(request: Request): boolean {
  const url = new URL(request.url);
  const cookie = request.headers.get("Cookie") || "";
  const hasStandaloneCookie = cookie.includes(`${SESSION_COOKIE_NAME}=`);
  const hasShopifyHint =
    url.searchParams.has("shop") ||
    url.searchParams.has("id_token") ||
    Boolean(request.headers.get("Authorization")?.startsWith("Bearer "));
  return hasStandaloneCookie && !hasShopifyHint;
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  if (isStandaloneRequest(request)) {
    const auth = await requireDashboardAuth(request);
    const tenant = await prisma.tenant.findUnique({
      where: { id: auth.tenantId },
      select: {
        planTier: true,
        monthlyQuestionsUsed: true,
        monthlyQuestionCap: true,
        subscriptionStatus: true,
      },
    });
    return {
      platform: "STANDALONE" as const,
      planTier: (tenant?.planTier || "FREE") as PlanTier,
      monthlyQuestionsUsed: tenant?.monthlyQuestionsUsed ?? 0,
      monthlyQuestionCap: tenant?.monthlyQuestionCap ?? 50,
      subscriptionStatus: tenant?.subscriptionStatus ?? "ACTIVE",
      managedPricingUrl: null as string | null,
      plans: PLAN_DETAILS,
    };
  }

  const { admin, session } = await authenticate.admin(request);
  try {
    await syncShopSubscription(admin, session.shop);
  } catch (err) {
    console.warn("Subscription sync skipped:", err);
  }
  const shop = await ensureShopRecord(session.shop);

  return {
    platform: "SHOPIFY" as const,
    planTier: shop.planTier as PlanTier,
    monthlyQuestionsUsed: shop.monthlyQuestionsUsed,
    monthlyQuestionCap: shop.monthlyQuestionCap,
    subscriptionStatus: "ACTIVE",
    managedPricingUrl: getManagedPricingUrl(session.shop),
    plans: PLAN_DETAILS,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const syncedTier = await syncShopSubscription(admin, session.shop);
  return { synced: true, planTier: syncedTier };
};

function ShopifyBillingView({
  data,
}: {
  data: Awaited<ReturnType<typeof loader>>;
}) {
  const fetcher = useFetcher<typeof action>();
  const shopify = useAppBridge();

  useEffect(() => {
    if (fetcher.data?.synced) {
      shopify.toast.show(`Subscription synced: ${fetcher.data.planTier} plan`);
    }
  }, [fetcher.data, shopify]);

  const isPaid = data.planTier === "PRO" || data.planTier === "GROWTH";
  const pct = isPaid
    ? 100
    : Math.min(
        100,
        Math.round(
          (data.monthlyQuestionsUsed / Math.max(1, data.monthlyQuestionCap)) *
            100,
        ),
      );

  return (
    <s-page heading="Billing &amp; Plans">
      <s-button slot="secondary-actions" href="/app" variant="tertiary">
        ← Back to Dashboard
      </s-button>
      <s-button
        slot="primary-action"
        variant="secondary"
        onClick={() => fetcher.submit({}, { method: "POST" })}
        {...(fetcher.state !== "idle" ? { loading: true } : {})}
      >
        Refresh Subscription Status
      </s-button>
      <s-section heading="Monthly Usage">
        <s-stack direction="block" gap="small">
          <s-text>
            Current Plan: <strong>{data.planTier}</strong> —{" "}
            {isPaid
              ? `${data.monthlyQuestionsUsed} questions answered (Unlimited)`
              : `${data.monthlyQuestionsUsed} / ${data.monthlyQuestionCap} Free Questions Used`}
          </s-text>
          <div
            style={{
              width: "100%",
              height: "10px",
              background: "#e5e7eb",
              borderRadius: "999px",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                width: `${pct}%`,
                height: "100%",
                background:
                  pct >= 90 && data.planTier === "FREE" ? "#dc2626" : "#111827",
              }}
            />
          </div>
        </s-stack>
      </s-section>

      <s-section heading="Available Plans">
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
            gap: "16px",
          }}
        >
          {(["FREE", "PRO", "GROWTH"] as const).map((tier) => {
            const plan = data.plans[tier];
            const isCurrent = data.planTier === tier;
            return (
              <s-box
                key={tier}
                padding="base"
                borderWidth="base"
                borderRadius="base"
              >
                <s-stack direction="block" gap="small">
                  <s-stack direction="inline" gap="small">
                    <s-heading>{plan.name}</s-heading>
                    {isCurrent && <s-badge tone="success">Current Plan</s-badge>}
                  </s-stack>
                  <s-text>
                    <strong>{plan.priceLabel}</strong>
                  </s-text>
                  <ul style={{ margin: "4px 0", paddingLeft: "18px" }}>
                    {plan.features.map((f) => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                  <s-stack direction="inline" gap="small">
                    {isCurrent ? (
                      <s-button variant="secondary" disabled>
                        Active Plan
                      </s-button>
                    ) : (
                      <s-button
                        href={data.managedPricingUrl || "#"}
                        target="_blank"
                        variant={tier !== "FREE" ? "primary" : "secondary"}
                      >
                        {tier === "GROWTH"
                          ? "Upgrade to Growth"
                          : tier === "PRO"
                            ? "Upgrade to Pro"
                            : "Manage Plan"}
                      </s-button>
                    )}
                  </s-stack>
                </s-stack>
              </s-box>
            );
          })}
        </div>
      </s-section>
    </s-page>
  );
}

function StandaloneBillingView({
  data,
}: {
  data: Awaited<ReturnType<typeof loader>>;
}) {
  return (
    <div>
      <h1 style={{ fontSize: "22px", marginBottom: "8px" }}>Billing &amp; Plans</h1>
      <p style={{ color: "#4b5563", marginBottom: "20px" }}>
        Current Plan: <strong>{data.planTier}</strong> ({data.subscriptionStatus}) —{" "}
        {data.monthlyQuestionsUsed} / {data.monthlyQuestionCap} monthly credits used.
      </p>

      <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
        <Form method="post" action="/pricing">
          <input type="hidden" name="gateway" value="stripe" />
          <input type="hidden" name="tier" value="PRO" />
          <button
            type="submit"
            style={{
              padding: "10px 16px",
              background: "#111827",
              color: "#fff",
              border: 0,
              borderRadius: "6px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Subscribe with Card (Stripe Global)
          </button>
        </Form>
        <Form method="post" action="/pricing">
          <input type="hidden" name="gateway" value="razorpay" />
          <input type="hidden" name="tier" value="PRO" />
          <button
            type="submit"
            style={{
              padding: "10px 16px",
              background: "#ffffff",
              color: "#111827",
              border: "1px solid #d1d5db",
              borderRadius: "6px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Subscribe with UPI / Card (Razorpay INR)
          </button>
        </Form>
      </div>
    </div>
  );
}

export default function BillingPage() {
  const data = useLoaderData<typeof loader>();
  if (data.platform === "STANDALONE") {
    return <StandaloneBillingView data={data} />;
  }
  return <ShopifyBillingView data={data} />;
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
