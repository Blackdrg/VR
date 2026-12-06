import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { Form, useActionData, useLoaderData, useNavigation } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import prisma from "../db.server";
import { generateGroundedAnswer } from "../services/ai.server";
import { ensureShopRecord, getPlanEntitlements } from "../services/billing.server";
import { lookupCachedAnswer } from "../services/cache.server";
import { authenticate } from "../shopify.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = await ensureShopRecord(session.shop);

  const products = await prisma.productContext.findMany({
    where: { shopId: shop.id },
    select: { shopifyProductId: true, title: true },
    take: 50,
    orderBy: { updatedAt: "desc" },
  });

  return {
    products,
    defaultTone: shop.widgetConfig?.customInstructions ?? "",
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = await ensureShopRecord(session.shop);
  const form = await request.formData();

  const productId = String(form.get("productId") ?? "");
  const question = String(form.get("question") ?? "").trim();
  const draftTone = String(form.get("draftTone") ?? "").trim();
  const bypassCache = form.get("bypassCache") === "on";

  if (!question) {
    return { error: "Enter a sample shopper question." };
  }

  const startedAt = performance.now();
  const product = productId
    ? await prisma.productContext.findUnique({
        where: {
          shopId_shopifyProductId: {
            shopId: shop.id,
            shopifyProductId: productId,
          },
        },
      })
    : null;

  if (!bypassCache && productId) {
    const cache = await lookupCachedAnswer(shop.id, productId, question);
    if (cache.hit) {
      return {
        answer: cache.answerText,
        cacheStatus: "CACHE_HIT" as const,
        usedFallback: false,
        sourcesUsed: ["FaqCache"],
        latencyMs: Math.round(performance.now() - startedAt),
      };
    }
  }

  const entitlements = getPlanEntitlements(shop.planTier);
  const result = await generateGroundedAnswer({
    question,
    productTitle: product?.title ?? "Store Catalog",
    productDescription: product?.descriptionText ?? "",
    variantsSummary: product?.variantsSummary ?? "",
    tags: product?.tags,
    metafieldsSummary: entitlements.canMetafieldsAndPages
      ? product?.metafieldsSummary
      : null,
    shippingPolicy: shop.policyContext?.shippingPolicy,
    refundPolicy: shop.policyContext?.refundPolicy,
    storePagesContext: shop.policyContext?.storePagesContext,
    customInstructions: draftTone || shop.widgetConfig?.customInstructions,
    allowMultiLanguage: entitlements.canMultiLanguage,
    supportEmail: shop.supportEmail || `support@${shop.shopDomain}`,
  });

  if (shop.tenantId) {
    await prisma.tenant
      .update({
        where: { id: shop.tenantId },
        data: { hasTestedSandbox: true },
      })
      .catch(() => {});
  }

  const sourcesUsed = [
    product ? "Product Specs" : null,
    shop.policyContext?.shippingPolicy ? "Shipping Policy" : null,
    shop.policyContext?.refundPolicy ? "Refund Policy" : null,
    draftTone ? "Draft Tone" : null,
  ].filter((s): s is string => Boolean(s));

  return {
    answer: result.answer,
    cacheStatus: "LLM_FRESH" as const,
    usedFallback: result.wasFallback,
    sourcesUsed,
    latencyMs: Math.round(performance.now() - startedAt),
  };
};

export default function SandboxRoute() {
  const { products, defaultTone } = useLoaderData<typeof loader>();
  const data = useActionData<typeof action>();
  const nav = useNavigation();
  const isRunning = nav.state === "submitting";

  return (
    <s-page heading="AI Sandbox Playground">
      <s-button slot="secondary-actions" href="/app" variant="tertiary">
        ← Back to Dashboard
      </s-button>

      <s-section heading="Test Tone &amp; Grounding Safely">
        <Form method="post" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          <label>
            Product Context
            <select
              name="productId"
              style={{ width: "100%", padding: "8px", marginTop: "4px" }}
            >
              <option value="">Store-wide (Policies &amp; General FAQs)</option>
              {products.map((p) => (
                <option key={p.shopifyProductId} value={p.shopifyProductId}>
                  {p.title}
                </option>
              ))}
            </select>
          </label>

          <label>
            Draft AI Tone (Not saved live)
            <textarea
              name="draftTone"
              defaultValue={defaultTone}
              rows={2}
              placeholder="e.g. Friendly, concise, mention our 14-day easy exchange when relevant."
              style={{ width: "100%", padding: "8px", marginTop: "4px" }}
            />
          </label>

          <label>
            Shopper Question
            <input
              name="question"
              required
              placeholder="e.g. Does this shrink after washing? What's the return window?"
              style={{ width: "100%", padding: "8px", marginTop: "4px" }}
            />
          </label>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13px" }}>
              <input type="checkbox" name="bypassCache" defaultChecked />
              Bypass FaqCache (force live Gemini call)
            </label>
            <button
              type="submit"
              disabled={isRunning}
              style={{
                padding: "8px 16px",
                background: "#111827",
                color: "#fff",
                border: 0,
                borderRadius: "6px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {isRunning ? "Testing..." : "Run Test"}
            </button>
          </div>
        </Form>

        {data && "error" in data && (
          <p style={{ color: "#b91c1c", marginTop: "12px" }}>{data.error}</p>
        )}

        {data && "answer" in data && (
          <div
            style={{
              marginTop: "16px",
              padding: "14px",
              background: "#f9fafb",
              border: "1px solid #e5e7eb",
              borderRadius: "8px",
            }}
          >
            <div style={{ display: "flex", gap: "8px", marginBottom: "8px", fontSize: "12px", fontWeight: 600 }}>
              <span style={{ background: "#e0e7ff", color: "#3730a3", padding: "2px 8px", borderRadius: "4px" }}>
                {data.cacheStatus}
              </span>
              <span style={{ background: "#e5e7eb", color: "#374151", padding: "2px 8px", borderRadius: "4px" }}>
                {data.latencyMs} ms
              </span>
              {data.usedFallback && (
                <span style={{ background: "#fef3c7", color: "#92400e", padding: "2px 8px", borderRadius: "4px" }}>
                  Support Fallback Triggered
                </span>
              )}
            </div>
            <p style={{ margin: "0 0 8px", whiteSpace: "pre-wrap" }}>{data.answer}</p>
            <div style={{ fontSize: "12px", color: "#6b7280" }}>
              Grounded in: {(data.sourcesUsed ?? []).join(", ") || "None"}
            </div>
          </div>
        )}
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
