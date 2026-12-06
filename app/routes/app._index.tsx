import { useEffect, useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { useFetcher, useLoaderData } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import prisma from "../db.server";
import {
  ensureShopRecord,
  getPlanEntitlements,
  syncShopSubscription,
} from "../services/billing.server";
import {
  startBackgroundSync,
  syncPoliciesIfStale,
} from "../services/sync.server";
import { authenticate } from "../shopify.server";

function formatRelativeTime(isoDate: string | null): string {
  if (!isoDate) return "Not synced yet";
  const diffMs = Math.max(0, Date.now() - new Date(isoDate).getTime());
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  try {
    await syncShopSubscription(admin, session.shop);
  } catch (err) {
    console.warn("Subscription sync skipped:", err);
  }
  syncPoliciesIfStale(admin, session.shop).catch((err) => {
    console.warn("Policy reconciliation skipped:", err);
  });
  const shop = await ensureShopRecord(session.shop);

  const url = new URL(request.url);
  const page = Math.max(1, Number(url.searchParams.get("page") || "1") || 1);
  const pageSize = 5;

  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const [
    productCount,
    totalQuestionsCount,
    atcConversions30d,
    recentLogs,
    logs30d,
  ] = await Promise.all([
    prisma.productContext.count({ where: { shopId: shop.id } }),
    prisma.questionLog.count({ where: { shopId: shop.id } }),
    prisma.atcEvent.count({
      where: { shopId: shop.id, createdAt: { gte: thirtyDaysAgo } },
    }),
    prisma.questionLog.findMany({
      where: { shopId: shop.id },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.questionLog.findMany({
      where: { shopId: shop.id, createdAt: { gte: thirtyDaysAgo } },
      select: { wasCacheHit: true, helpfulVote: true },
    }),
  ]);

  const total30d = logs30d.length;
  const cacheHits = logs30d.filter((l) => l.wasCacheHit).length;
  const cacheHitRate =
    total30d > 0 ? Math.round((cacheHits / total30d) * 100) : 0;

  const rated = logs30d.filter((l) => l.helpfulVote !== null);
  const positive = rated.filter((l) => l.helpfulVote === 1).length;
  const helpfulRating =
    rated.length > 0 ? Math.round((positive / rated.length) * 100) : null;

  const entitlements = getPlanEntitlements(shop.planTier);
  const apiKey = process.env.SHOPIFY_API_KEY || "";
  const themeEditorUrl = `https://${session.shop}/admin/themes/current/editor?template=product&addAppBlockId=${apiKey}/faq-box&target=mainSection`;
  const appHandle = process.env.SHOPIFY_APP_HANDLE || "faq-objection-buster";
  const reviewUrl = `https://apps.shopify.com/${appHandle}#modal-show=WriteReviewModal`;
  const showReviewBanner = !shop.reviewDismissed && totalQuestionsCount >= 15;

  const hasPolicies = Boolean(
    shop.policyContext?.shippingPolicy?.trim() ||
      shop.policyContext?.refundPolicy?.trim(),
  );

  return {
    shopDomain: session.shop,
    planTier: shop.planTier,
    canAtcAttribution: entitlements.canAtcAttribution,
    supportEmail: shop.supportEmail || "",
    monthlyQuestionsUsed: shop.monthlyQuestionsUsed,
    monthlyQuestionCap: shop.monthlyQuestionCap,
    syncStatus: shop.syncStatus,
    lastSyncedAt: shop.lastSyncedAt?.toISOString() ?? null,
    hasPolicies,
    productCount,
    totalQuestionsCount,
    page,
    totalPages: Math.max(1, Math.ceil(totalQuestionsCount / pageSize)),
    atcConversions30d,
    showReviewBanner,
    reviewUrl,
    total30d,
    cacheHitRate,
    helpfulRating,
    recentLogs,
    themeEditorUrl,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const formData = await request.formData();

  if (formData.get("intent") === "dismissReview") {
    await prisma.shop.update({
      where: { shopDomain: session.shop },
      data: { reviewDismissed: true },
    });
    return { dismissedReview: true };
  }

  if (formData.get("intent") === "updateSupportEmail") {
    const email = String(formData.get("supportEmail") || "").trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { emailError: "Please enter a valid email address." };
    }
    await prisma.shop.update({
      where: { shopDomain: session.shop },
      data: { supportEmail: email || null },
    });
    return { emailSaved: true };
  }

  const result = await startBackgroundSync(admin, session.shop);
  return { synced: true, started: result.started };
};

export default function Dashboard() {
  const data = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const reviewFetcher = useFetcher<typeof action>();
  const emailFetcher = useFetcher<typeof action>();
  const shopify = useAppBridge();
  const [supportEmail, setSupportEmail] = useState(data.supportEmail);

  const isSyncing = fetcher.state !== "idle";
  const showReviewBanner =
    data.showReviewBanner && !reviewFetcher.data?.dismissedReview;

  useEffect(() => {
    if (fetcher.data?.synced) {
      shopify.toast.show(
        fetcher.data.started
          ? "Catalog & policy sync started in background"
          : "Sync is already in progress",
      );
    }
  }, [fetcher.data, shopify]);

  useEffect(() => {
    if (emailFetcher.data?.emailSaved) {
      shopify.toast.show("Fallback support email saved");
    } else if (emailFetcher.data?.emailError) {
      shopify.toast.show(emailFetcher.data.emailError, { isError: true });
    }
  }, [emailFetcher.data, shopify]);

  const quotaExceeded =
    data.planTier === "FREE" &&
    data.monthlyQuestionsUsed >= data.monthlyQuestionCap;

  return (
    <s-page heading="Gimik AI Product FAQ">
      <s-button
        slot="primary-action"
        variant="primary"
        onClick={() => fetcher.submit({}, { method: "POST" })}
        {...(isSyncing ? { loading: true } : {})}
      >
        Sync Products &amp; Policies
      </s-button>

      {quotaExceeded && (
        <s-banner tone="warning" heading="Monthly Free plan limit reached">
          You have used {data.monthlyQuestionsUsed} / {data.monthlyQuestionCap}{" "}
          free AI answers this month. Upgrade to Pro for unlimited answers.{" "}
          <s-link href="/app/billing">Upgrade Plan</s-link>
        </s-banner>
      )}

      {showReviewBanner && (
        <s-banner
          tone="success"
          heading={`You've answered ${data.totalQuestionsCount} shopper questions!`}
        >
          <s-stack direction="block" gap="small">
            <s-text>
              If Gimik AI Product FAQ is helping convert shoppers, a quick
              review on the Shopify App Store means the world to our small team.
            </s-text>
            <s-stack direction="inline" gap="small">
              <s-button
                href={data.reviewUrl}
                target="_blank"
                variant="primary"
              >
                Leave a Review
              </s-button>
              <s-button
                variant="tertiary"
                onClick={() =>
                  reviewFetcher.submit(
                    { intent: "dismissReview" },
                    { method: "POST" },
                  )
                }
              >
                Dismiss
              </s-button>
            </s-stack>
          </s-stack>
        </s-banner>
      )}

      {data.lastSyncedAt && !data.hasPolicies && (
        <s-banner tone="warning" heading="Store shipping &amp; return policies are empty">
          Your Shopify store has no Shipping or Refund policy text configured yet.
          Add your policies in{" "}
          <s-link
            href={`https://${data.shopDomain}/admin/settings/legal`}
            target="_blank"
          >
            Shopify Settings → Policies
          </s-link>{" "}
          and click <strong>Sync Products &amp; Policies</strong> to avoid fallback answers.
        </s-banner>
      )}

      {(!data.lastSyncedAt || data.productCount === 0) && (
        <s-banner tone="info" heading="Complete your 2-step setup">
          <s-stack direction="block" gap="small">
            <s-text>
              1. Click <strong>Sync Products &amp; Policies</strong> to index
              your catalog for grounded AI answers.
            </s-text>
            <s-text>
              2. Enable the <strong>AI Product FAQ</strong> block below your Add
              to Cart button in the{" "}
              <s-link href={data.themeEditorUrl} target="_blank">
                Shopify Theme Editor
              </s-link>
              .
            </s-text>
          </s-stack>
        </s-banner>
      )}

      <s-section heading="30-Day Performance">
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))",
            gap: "12px",
          }}
        >
          <s-box
            padding="base"
            borderWidth="base"
            borderRadius="base"
            background="subdued"
          >
            <s-stack direction="block" gap="small">
              <s-text tone="neutral">Questions Answered (30d)</s-text>
              <s-heading>{data.total30d}</s-heading>
            </s-stack>
          </s-box>

          <s-box
            padding="base"
            borderWidth="base"
            borderRadius="base"
            background="subdued"
          >
            <s-stack direction="block" gap="small">
              <s-text tone="neutral">Cache Hit Rate ($0 LLM)</s-text>
              <s-heading>{data.cacheHitRate}%</s-heading>
            </s-stack>
          </s-box>

          <s-box
            padding="base"
            borderWidth="base"
            borderRadius="base"
            background="subdued"
          >
            <s-stack direction="block" gap="small">
              <s-text tone="neutral">Helpful Rating</s-text>
              <s-heading>
                {data.helpfulRating === null ? "—" : `${data.helpfulRating}%`}
              </s-heading>
            </s-stack>
          </s-box>

          <s-box
            padding="base"
            borderWidth="base"
            borderRadius="base"
            background="subdued"
          >
            <s-stack direction="block" gap="small">
              <s-stack direction="inline" gap="small">
                <s-text tone="neutral">Post-Answer Add-to-Cart (30d)</s-text>
                {!data.canAtcAttribution && (
                  <s-badge tone="info">Growth Plan</s-badge>
                )}
              </s-stack>
              <s-heading>
                {data.canAtcAttribution ? data.atcConversions30d : "Locked"}
              </s-heading>
              {!data.canAtcAttribution && (
                <s-link href="/app/billing">Upgrade to Growth</s-link>
              )}
            </s-stack>
          </s-box>

          <s-box
            padding="base"
            borderWidth="base"
            borderRadius="base"
            background="subdued"
          >
            <s-stack direction="block" gap="small">
              <s-stack direction="inline" gap="small">
                <s-text tone="neutral">Sync Status</s-text>
                <s-badge
                  tone={
                    data.syncStatus === "FAILED"
                      ? "critical"
                      : data.syncStatus === "SYNCING"
                        ? "info"
                        : "success"
                  }
                >
                  {data.syncStatus === "SYNCING"
                    ? "Syncing..."
                    : data.syncStatus === "FAILED"
                      ? "Failed"
                      : "Synced"}
                </s-badge>
              </s-stack>
              <s-heading>{data.productCount} products</s-heading>
              <s-text tone="neutral">
                {data.lastSyncedAt
                  ? `Synced ${data.productCount} products • ${formatRelativeTime(data.lastSyncedAt)}`
                  : "Not synced yet"}
              </s-text>
            </s-stack>
          </s-box>
        </div>
      </s-section>

      <s-section heading="Storefront Widget &amp; Fallback Support">
        <s-stack direction="block" gap="base">
          <s-stack direction="inline" gap="base">
            <s-button href={data.themeEditorUrl} target="_blank">
              Open Theme Editor
            </s-button>
            <s-button href="/app/customize" variant="tertiary">
              Customize Widget Appearance
            </s-button>
          </s-stack>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              emailFetcher.submit(
                { intent: "updateSupportEmail", supportEmail },
                { method: "POST" },
              );
            }}
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "flex-end",
              gap: "8px",
            }}
          >
            <label style={{ minWidth: "260px", flex: "1 1 260px", maxWidth: "380px" }}>
              <div style={{ fontSize: "13px", fontWeight: 600, marginBottom: 4 }}>
                Fallback Support Email (shown when AI lacks an answer)
              </div>
              <input
                type="email"
                value={supportEmail}
                onChange={(e) => setSupportEmail(e.target.value)}
                placeholder={`support@${data.shopDomain}`}
                style={{
                  width: "100%",
                  padding: "7px 10px",
                  borderRadius: "6px",
                  border: "1px solid #d1d5db",
                }}
              />
            </label>
            <s-button
              type="submit"
              variant="secondary"
              disabled={emailFetcher.state !== "idle"}
            >
              Save Support Email
            </s-button>
          </form>
        </s-stack>
      </s-section>

      <s-section heading="Recent Shopper Questions">
        {data.recentLogs.length === 0 ? (
          <s-paragraph>
            No shopper questions yet. Once the widget is live on a product
            page, questions and cache metrics will appear here.
          </s-paragraph>
        ) : (
          <s-stack direction="block" gap="small">
            {data.recentLogs.map((log) => (
              <s-box
                key={log.id}
                padding="base"
                borderWidth="base"
                borderRadius="base"
              >
                <s-stack direction="block" gap="small">
                  <s-stack direction="inline" gap="small">
                    <s-text>
                      <strong>{log.productTitle || log.shopifyProductId}</strong>
                    </s-text>
                    {log.wasCacheHit && (
                      <s-badge tone="success">Cached ({log.latencyMs}ms)</s-badge>
                    )}
                    {log.wasFallback && (
                      <s-badge tone="warning">Fallback</s-badge>
                    )}
                  </s-stack>
                  <s-text>Q: {log.questionText}</s-text>
                  <s-text tone="neutral">A: {log.answerText}</s-text>
                  <s-link href="/app/questions">Fix / Pin Answer</s-link>
                </s-stack>
              </s-box>
            ))}
            {data.totalPages > 1 && (
              <s-stack direction="inline" gap="small">
                <s-button
                  variant="secondary"
                  disabled={data.page <= 1}
                  href={`/app?page=${data.page - 1}`}
                >
                  Previous
                </s-button>
                <s-text tone="neutral">
                  Page {data.page} of {data.totalPages}
                </s-text>
                <s-button
                  variant="secondary"
                  disabled={data.page >= data.totalPages}
                  href={`/app?page=${data.page + 1}`}
                >
                  Next
                </s-button>
              </s-stack>
            )}
          </s-stack>
        )}
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
