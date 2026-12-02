import { useEffect } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { useFetcher, useLoaderData } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import {
  PLAN_DETAILS,
  type PlanTier,
  ensureShopRecord,
  getManagedPricingUrl,
  syncShopSubscription,
  updateShopPlanTier,
} from "../services/billing.server";
import { authenticate } from "../shopify.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  try {
    await syncShopSubscription(admin, session.shop);
  } catch (err) {
    console.warn("Subscription sync skipped:", err);
  }
  const shop = await ensureShopRecord(session.shop);

  return {
    planTier: shop.planTier as PlanTier,
    monthlyQuestionsUsed: shop.monthlyQuestionsUsed,
    monthlyQuestionCap: shop.monthlyQuestionCap,
    managedPricingUrl: getManagedPricingUrl(session.shop),
    plans: PLAN_DETAILS,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = await ensureShopRecord(session.shop);
  const formData = await request.formData();
  const rawPlan = String(formData.get("planTier") || "FREE");
  const targetPlan: PlanTier =
    rawPlan === "GROWTH" ? "GROWTH" : rawPlan === "PRO" ? "PRO" : "FREE";

  await updateShopPlanTier(shop.id, targetPlan);
  return { updated: true, planTier: targetPlan };
};

export default function BillingPage() {
  const data = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const shopify = useAppBridge();

  useEffect(() => {
    if (fetcher.data?.updated) {
      shopify.toast.show(`Switched to ${fetcher.data.planTier} plan`);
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
                background: pct >= 90 && data.planTier === "FREE" ? "#dc2626" : "#111827",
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
                    <s-button
                      variant={tier !== "FREE" ? "primary" : "secondary"}
                      disabled={isCurrent}
                      onClick={() =>
                        fetcher.submit(
                          { planTier: tier },
                          { method: "POST" },
                        )
                      }
                    >
                      {isCurrent
                        ? "Active"
                        : tier === "GROWTH"
                          ? "Upgrade to Growth"
                          : tier === "PRO"
                            ? "Upgrade to Pro"
                            : "Downgrade to Free"}
                    </s-button>
                    <s-button
                      href={data.managedPricingUrl}
                      target="_blank"
                      variant="tertiary"
                    >
                      Shopify Managed Pricing
                    </s-button>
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

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
