import { useState } from "react";
import { ConfirmDialog } from "../components/ui";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { Link, redirect, useFetcher, useLoaderData, useSearchParams } from "react-router";
import { SaveBar } from "../components/SaveBar";
import { FieldError } from "../components/FieldError";
import { boundary } from "@shopify/shopify-app-react-router/server";
import {
  BookOpen,
  Bot,
  CheckCircle2,
  Database,
  FileText,
  RefreshCw,
  Star,
  Trash2,
  Upload,
} from "lucide-react";
import prisma from "../db.server";
import { generateGroundedAnswer } from "../services/ai.server";
import { invalidateShopCache, lookupCachedAnswer } from "../services/cache.server";
import {
  ingestLooxReviews,
  ingestMerchantPdf,
  ingestSizeChart,
  syncJudgeMeProductReviews,
} from "../services/knowledge-ingest.server";
import {
  checkDailyTenantLlmCircuitBreaker,
  checkRateLimitAsync,
} from "../services/ratelimit.server";
import { startBackgroundSync } from "../services/sync.server";
import { assertRole, resolveAdminContext } from "../utils/admin-session.server";
import { recordAuditLog } from "../utils/audit.server";
import { encryptCredentials } from "../utils/crypto.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  if (url.searchParams.get("tab") === "ai") {
    throw redirect("/app/ai");
  }
  const ctx = await resolveAdminContext(request);
  const { shop, tenantId, platform } = ctx;

  const [products, chunks, cacheCount] = await Promise.all([
    prisma.productContext.findMany({
      where: { shopId: shop.id },
      orderBy: { updatedAt: "desc" },
      take: 100,
      select: {
        id: true,
        shopifyProductId: true,
        title: true,
        updatedAt: true,
      },
    }),
    prisma.knowledgeChunk.findMany({
      where: { tenantId },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        productId: true,
        source: true,
        sourceRef: true,
        content: true,
        createdAt: true,
      },
    }),
    prisma.faqCache.count({ where: { shopId: shop.id } }),
  ]);

  return {
    platform,
    shopDomain: ctx.shopDomain,
    syncStatus: shop.syncStatus,
    lastSyncedAt: shop.lastSyncedAt?.toISOString() ?? null,
    productCount: products.length,
    cacheCount,
    hasShippingPolicy: Boolean(shop.policyContext?.shippingPolicy?.trim()),
    hasRefundPolicy: Boolean(shop.policyContext?.refundPolicy?.trim()),
    hasPrivacyPolicy: Boolean(shop.policyContext?.privacyPolicy?.trim()),
    customInstructions: shop.widgetConfig?.customInstructions ?? "",
    supportEmail: shop.supportEmail || `support@${ctx.shopDomain}`,
    products: products.map((p) => ({
      ...p,
      updatedAt: p.updatedAt.toISOString(),
    })),
    chunks: chunks.map((c) => ({
      ...c,
      createdAt: c.createdAt.toISOString(),
    })),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const ctx = await resolveAdminContext(request);
  assertRole(ctx, ["OWNER", "ADMIN"]);
  const { shop, tenantId, admin } = ctx;
  const formData = await request.formData();
  const intent = String(formData.get("intent") || "");

  if (intent === "syncCatalog") {
    if (!admin) {
      return { ok: false, message: "Standalone stores sync via Store Connection or Cron." };
    }
    const res = await startBackgroundSync(admin, ctx.shopDomain);
    return {
      ok: true,
      message: res.started ? "Catalog sync started." : "Sync already in progress.",
    };
  }

  if (intent === "clearCache") {
    const deleted = await invalidateShopCache(shop.id);
    await recordAuditLog({
      shopId: shop.id,
      tenantId,
      actor: ctx.userId ?? "merchant",
      action: "CACHE_CLEARED",
      resource: shop.id,
      metadata: { deletedCount: deleted.count },
    });
    return {
      ok: true,
      message: `Cleared ${deleted.count} unpinned cache entries and flagged pinned FAQs for review.`,
    };
  }

  if (intent === "uploadPdf") {
    const file = formData.get("pdfFile");
    const productId = String(formData.get("productId") || "").trim() || null;
    if (!(file instanceof File) || file.size === 0) {
      return { ok: false, message: "Please select a PDF file to upload." };
    }
    if (file.size > 10 * 1024 * 1024) {
      return { ok: false, message: "PDF exceeds the 10 MB maximum file size." };
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    try {
      const result = await ingestMerchantPdf({
        tenantId,
        productId,
        filename: file.name,
        pdfBuffer: buffer,
      });
      await recordAuditLog({
        shopId: shop.id,
        tenantId,
        actor: ctx.userId ?? "merchant",
        action: "KNOWLEDGE_PDF_INGESTED",
        resource: file.name,
        metadata: { filename: file.name, chunksStored: result.chunksStored },
      });
      return {
        ok: true,
        message: `Ingested "${file.name}" into ${result.chunksStored} knowledge chunks.`,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : "PDF ingestion failed.",
      };
    }
  }

  if (intent === "deleteChunk") {
    const chunkId = String(formData.get("chunkId") || "");
    await prisma.knowledgeChunk.deleteMany({
      where: { id: chunkId, tenantId },
    });
    return { ok: true, message: "Knowledge chunk deleted." };
  }

  if (intent === "deleteSource") {
    const sourceRef = String(formData.get("sourceRef") || "");
    await prisma.knowledgeChunk.deleteMany({
      where: { sourceRef, tenantId },
    });
    return { ok: true, message: `Deleted all chunks for "${sourceRef}".` };
  }

  if (intent === "syncJudgeMe") {
    const apiToken = String(formData.get("judgeMeToken") || "").trim();
    const shopDomainInput = String(formData.get("judgeMeShopDomain") || ctx.shopDomain).trim();
    const productId = String(formData.get("productId") || "").trim();
    if (!apiToken || !productId) {
      return { ok: false, message: "Judge.me API token and product are required." };
    }
    const product = await prisma.productContext.findFirst({
      where: { shopId: shop.id, id: productId },
    });
    if (!product) {
      return { ok: false, message: "Product not found." };
    }
    const encryptedToken = encryptCredentials({ apiToken, shopDomain: shopDomainInput });
    const externalId = product.shopifyProductId.replace(/\D/g, "") || product.shopifyProductId;
    try {
      const res = await syncJudgeMeProductReviews({
        tenantId,
        productId: product.shopifyProductId,
        externalProductId: externalId,
        shopDomain: shopDomainInput,
        apiToken,
      });
      await recordAuditLog({
        shopId: shop.id,
        tenantId,
        actor: ctx.userId ?? "merchant",
        action: "JUDGEME_SYNCED",
        resource: product.shopifyProductId,
        metadata: { stored: res.stored, encrypted: Boolean(encryptedToken) },
      });
      return {
        ok: true,
        message: res.stored
          ? `Synced Judge.me review consensus for ${product.title}.`
          : `No published reviews found for ${product.title}.`,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : "Judge.me sync failed.",
      };
    }
  }

  if (intent === "ingestSizeChart") {
    const title = String(formData.get("sizeChartTitle") || "Size Chart").trim();
    const content = String(formData.get("sizeChartContent") || "").trim();
    const productIdRaw = String(formData.get("productId") || "").trim();
    if (!content) {
      return { ok: false, message: "Size chart measurements or text are required." };
    }
    const product = productIdRaw
      ? await prisma.productContext.findFirst({
          where: { shopId: shop.id, id: productIdRaw },
        })
      : null;
    const res = await ingestSizeChart({
      tenantId,
      productId: product?.shopifyProductId ?? null,
      title,
      content,
    });
    await recordAuditLog({
      shopId: shop.id,
      tenantId,
      actor: ctx.userId ?? "merchant",
      action: "SIZE_CHART_INGESTED",
      resource: title,
      metadata: { chunksStored: res.chunksStored },
    });
    return {
      ok: true,
      message: `Ingested "${title}" into ${res.chunksStored} size chart chunks.`,
    };
  }

  if (intent === "ingestLoox") {
    const productIdRaw = String(formData.get("productId") || "").trim();
    const reviewsText = String(formData.get("looxReviewsText") || "").trim();
    if (!productIdRaw || !reviewsText) {
      return { ok: false, message: "Product and Loox reviews text/CSV are required." };
    }
    const product = await prisma.productContext.findFirst({
      where: { shopId: shop.id, id: productIdRaw },
    });
    if (!product) {
      return { ok: false, message: "Product not found." };
    }
    const res = await ingestLooxReviews({
      tenantId,
      productId: product.shopifyProductId,
      reviewsText,
    });
    await recordAuditLog({
      shopId: shop.id,
      tenantId,
      actor: ctx.userId ?? "merchant",
      action: "LOOX_REVIEWS_INGESTED",
      resource: product.shopifyProductId,
      metadata: { stored: res.stored },
    });
    return {
      ok: true,
      message: res.stored
        ? `Ingested Loox review consensus for ${product.title}.`
        : "No review text provided.",
    };
  }

  if (intent === "publishInstructions") {
    const tone = String(formData.get("tone") || "").trim();
    const rawInstructions = String(formData.get("customInstructions") || "").trim();
    const combined = tone
      ? `[Tone: ${tone}] ${rawInstructions.replace(/^\[Tone:\s*[^\]]+\]\s*/i, "")}`.slice(0, 500)
      : rawInstructions.slice(0, 500);
    await prisma.widgetConfig.upsert({
      where: { shopId: shop.id },
      update: { customInstructions: combined },
      create: { shopId: shop.id, customInstructions: combined },
    });
    await invalidateShopCache(shop.id);
    await recordAuditLog({
      shopId: shop.id,
      tenantId,
      actor: ctx.userId ?? "merchant",
      action: "AI_INSTRUCTIONS_PUBLISHED",
      resource: shop.id,
    });
    return {
      ok: true,
      message: "Custom AI instructions published live and cache refreshed.",
    };
  }

  if (intent === "testSandbox") {
    const rate = await checkRateLimitAsync(`sandbox:${tenantId}`, 20, 60_000);
    if (!rate.allowed) {
      return { ok: false, message: "Sandbox rate limit reached. Please wait a minute." };
    }
    const productId = String(formData.get("productId") || "");
    const question = String(formData.get("question") || "").trim();
    const draftInstructions = String(formData.get("customInstructions") || "");
    const tone = String(formData.get("tone") || "").trim();
    const bypassCache = formData.get("bypassCache") === "on";
    if (!question || question.length > 500) {
      return { ok: false, message: "Enter a test question (1-500 characters)." };
    }
    const product = await prisma.productContext.findFirst({
      where: { shopId: shop.id, ...(productId ? { id: productId } : {}) },
    });
    const started = Date.now();
    if (!bypassCache && product) {
      const cached = await lookupCachedAnswer(shop.id, product.shopifyProductId, question);
      if (cached.hit) {
        await prisma.tenant.update({
          where: { id: tenantId },
          data: { hasTestedSandbox: true },
        }).catch(() => {});
        return {
          ok: true,
          sandboxReply: cached.answerText,
          sandboxModel: "CACHE_HIT",
          sandboxLatencyMs: Date.now() - started,
          sandboxFallback: false,
        };
      }
    }
    const combinedInstructions = tone
      ? `[Tone: ${tone}] ${draftInstructions.replace(/^\[Tone:\s*[^\]]+\]\s*/i, "")}`.slice(0, 500)
      : draftInstructions;
    const cb = await checkDailyTenantLlmCircuitBreaker(tenantId);
    if (!cb.allowed) {
      return {
        ok: false,
        message: "Daily tenant AI circuit breaker reached. Try again tomorrow or test cached questions.",
      };
    }
    const res = await generateGroundedAnswer({
      question,
      productTitle: product?.title || "Store Product",
      productDescription: product?.descriptionText || "",
      variantsSummary: product?.variantsSummary || "",
      tags: product?.tags,
      metafieldsSummary: product?.metafieldsSummary,
      shippingPolicy: shop.policyContext?.shippingPolicy,
      refundPolicy: shop.policyContext?.refundPolicy,
      storePagesContext: shop.policyContext?.storePagesContext,
      customInstructions: combinedInstructions,
      supportEmail: shop.supportEmail || `support@${ctx.shopDomain}`,
    });
    await prisma.tenant.update({
      where: { id: tenantId },
      data: { hasTestedSandbox: true },
    }).catch(() => {});
    return {
      ok: true,
      sandboxReply: res.answer,
      sandboxModel: `LLM_FRESH (${res.model})`,
      sandboxLatencyMs: Date.now() - started,
      sandboxFallback: res.wasFallback,
    };
  }

  return { ok: false, message: "Unknown action" };
};

type SubTab = "catalog" | "documents";

const cardStyle: React.CSSProperties = {
  background: "var(--p-color-bg-surface)",
  border: "1px solid rgba(15, 23, 42, 0.09)",
  borderRadius: "10px",
  padding: "18px",
  boxShadow: "0 1px 2px rgba(15, 23, 42, 0.04)",
};

export default function KnowledgeAndAiPage() {
  const data = useLoaderData<typeof loader>();
  const [searchParams] = useSearchParams();
  const rawTab = searchParams.get("tab");
  const initialTab: SubTab = rawTab === "documents" ? "documents" : "catalog";
  const [tab, setTab] = useState<SubTab>(initialTab);

  const fetcher = useFetcher<typeof action>();
  const [pendingDelete, setPendingDelete] = useState<{
    intent: "deleteSource" | "deleteChunk";
    key: "sourceRef" | "chunkId";
    value: string;
    label: string;
  } | null>(null);
  const isBusy = fetcher.state !== "idle";

  const [dragOver, setDragOver] = useState(false);

  const sourceGroups = Array.from(
    data.chunks.reduce((map, c) => {
      const key = `${c.source}::${c.sourceRef}`;
      const existing = map.get(key) ?? {
        source: c.source,
        sourceRef: c.sourceRef,
        count: 0,
      };
      existing.count += 1;
      map.set(key, existing);
      return map;
    }, new Map<string, { source: string; sourceRef: string; count: number }>()).values(),
  );

  const tabBtn = (id: SubTab, label: string, Icon: typeof Database) => {
    const active = tab === id;
    return (
      <button
        key={id}
        type="button"
        onClick={() => setTab(id)}
        className={`gimik-seg-tab${active ? " is-active" : ""}`}
      >
        <Icon size={15} />
        <span>{label}</span>
      </button>
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: "22px", fontWeight: 700, color: "var(--p-color-text)" }}>
            Knowledge Base
          </h1>
          <p style={{ margin: "4px 0 0", fontSize: "13px", color: "var(--p-color-text-secondary)" }}>
            Manage catalog &amp; policy sync, upload PDF size charts &amp; manuals, and ingest Judge.me or Loox reviews.
          </p>
        </div>
        <Link
          to="/app/ai"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            padding: "8px 12px",
            borderRadius: "8px",
            border: "1px solid var(--p-color-border-strong)",
            background: "var(--p-color-bg-surface)",
            color: "var(--p-color-text)",
            fontSize: "12.5px",
            fontWeight: 600,
            textDecoration: "none",
          }}
        >
          <Bot size={14} color="var(--p-color-text)" />
          Open AI Studio →
        </Link>
      </div>

      {/* Knowledge Health Bar */}
      <div
        className="gimik-card-elevated"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "12px",
          padding: "12px 16px",
        }}
      >
        <div style={{ display: "flex", gap: "16px", flexWrap: "wrap", fontSize: "12.5px", color: "var(--p-color-text-secondary)" }}>
          <span><strong style={{ color: "var(--p-color-text)", fontVariantNumeric: "tabular-nums" }}>{data.productCount}</strong> Products</span>
          <span><strong style={{ color: "var(--p-color-text)", fontVariantNumeric: "tabular-nums" }}>{data.chunks.length}</strong> Indexed Chunks</span>
          <span><strong style={{ color: "var(--p-color-text)", fontVariantNumeric: "tabular-nums" }}>{data.cacheCount}</strong> Cached FAQs</span>
        </div>
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
          <span className={`gimik-pill-badge ${data.hasShippingPolicy ? "is-success" : "is-warn"}`}>
            Shipping Policy {data.hasShippingPolicy ? "✓" : "Missing"}
          </span>
          <span className={`gimik-pill-badge ${data.hasRefundPolicy ? "is-success" : "is-warn"}`}>
            Return Policy {data.hasRefundPolicy ? "✓" : "Missing"}
          </span>
          <span className={`gimik-pill-badge ${data.hasPrivacyPolicy ? "is-success" : "is-warn"}`}>
            Privacy Policy {data.hasPrivacyPolicy ? "✓" : "Missing"}
          </span>
        </div>
      </div>

      <div className="gimik-seg-tabs">
        {tabBtn("catalog", "Catalog & Policies", Database)}
        {tabBtn("documents", "Documents & Reviews", FileText)}
      </div>

      {fetcher.data?.message && (
        <div
          style={{
            padding: "10px 14px",
            borderRadius: "8px",
            background: fetcher.data.ok ? "var(--p-color-bg-surface-success)" : "var(--p-color-bg-surface-critical)",
            border: `1px solid ${fetcher.data.ok ? "var(--p-color-border-success)" : "var(--p-color-border-critical)"}`,
            color: fetcher.data.ok ? "var(--p-color-text-success)" : "var(--p-color-text)",
            fontSize: "13px",
            display: "flex",
            alignItems: "center",
            gap: "8px",
          }}
        >
          <CheckCircle2 size={15} />
          <span>{fetcher.data.message}</span>
        </div>
      )}

      {/* Sub-tab 1: Catalog & Policies */}
      {tab === "catalog" && (
        <>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))", gap: "16px" }}>
          <section style={cardStyle}>
            <h2 style={{ margin: "0 0 10px", fontSize: "15px", fontWeight: 600 }}>
              Sync &amp; Cache Controls
            </h2>
            <div style={{ fontSize: "13px", color: "var(--p-color-text-secondary)", display: "flex", flexDirection: "column", gap: "6px", marginBottom: "14px" }}>
              <div>Synced Products: <strong>{data.productCount}</strong></div>
              <div>Active Cache Rows: <strong>{data.cacheCount}</strong></div>
              <div>Sync Status: <strong>{data.syncStatus}</strong></div>
              <div>Last Synced: <strong>{data.lastSyncedAt ? new Date(data.lastSyncedAt).toLocaleString() : "Never"}</strong></div>
            </div>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              {data.platform === "SHOPIFY" && (
                <button
                  type="button"
                  onClick={() => fetcher.submit({ intent: "syncCatalog" }, { method: "POST" })}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "8px 12px",
                    borderRadius: "8px",
                    border: "none",
                    background: "var(--p-color-text)",
                    color: "var(--p-color-bg-surface)",
                    fontSize: "13px",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  <RefreshCw size={14} />
                  Sync Catalog Now
                </button>
              )}
              <button
                type="button"
                onClick={() => fetcher.submit({ intent: "clearCache" }, { method: "POST" })}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "8px 12px",
                  borderRadius: "8px",
                  border: "1px solid var(--p-color-border-strong)",
                  background: "var(--p-color-bg-surface)",
                  color: "var(--p-color-text)",
                  fontSize: "13px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                <Trash2 size={14} />
                Clear Product Cache
              </button>
            </div>
          </section>

          <section style={cardStyle}>
            <h2 style={{ margin: "0 0 10px", fontSize: "15px", fontWeight: 600 }}>
              Store Policies Grounding
            </h2>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px", fontSize: "13px", color: "var(--p-color-text)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", padding: "8px 10px", background: "var(--p-color-bg-surface-secondary)", borderRadius: "6px" }}>
                <span>Shipping Policy</span>
                <strong style={{ color: data.hasShippingPolicy ? "var(--p-color-text)" : "var(--p-color-text-warning)" }}>
                  {data.hasShippingPolicy ? "Synced" : "Missing"}
                </strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", padding: "8px 10px", background: "var(--p-color-bg-surface-secondary)", borderRadius: "6px" }}>
                <span>Return &amp; Refund Policy</span>
                <strong style={{ color: data.hasRefundPolicy ? "var(--p-color-text)" : "var(--p-color-text-warning)" }}>
                  {data.hasRefundPolicy ? "Synced" : "Missing"}
                </strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", padding: "8px 10px", background: "var(--p-color-bg-surface-secondary)", borderRadius: "6px" }}>
                <span>Privacy Policy</span>
                <strong style={{ color: data.hasPrivacyPolicy ? "var(--p-color-text)" : "var(--p-color-text-warning)" }}>
                  {data.hasPrivacyPolicy ? "Synced" : "Missing"}
                </strong>
              </div>
            </div>
          </section>
        </div>
        <section className="gimik-card-elevated" style={{ marginTop: "16px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px", flexWrap: "wrap", gap: "8px" }}>
            <div>
              <h2 style={{ margin: 0, fontSize: "15.5px", fontWeight: 700, color: "var(--p-color-text)" }}>
                Synced Products &amp; Grounding ({data.products.length})
              </h2>
              <p style={{ margin: "2px 0 0", fontSize: "12px", color: "var(--p-color-text-secondary)" }}>
                Products indexed into your AI knowledge context
              </p>
            </div>
            <Link to="/app/ai" className="gimik-btn-secondary">
              Test Any Product in AI Studio →
            </Link>
          </div>
          {data.products.length === 0 ? (
            <p style={{ margin: 0, fontSize: "13px", color: "var(--p-color-text-secondary)" }}>
              No products synced yet. Connect your store or run a catalog sync above.
            </p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {data.products.map((p) => {
                const prodChunks = data.chunks.filter((c) => c.productId === p.shopifyProductId).length;
                return (
                  <div
                    key={p.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: "10px",
                      padding: "10px 12px",
                      borderRadius: "8px",
                      background: "var(--p-color-bg-surface-secondary)",
                      border: "1px solid var(--g-border)",
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: "13.5px", fontWeight: 600, color: "var(--p-color-text)" }}>
                        {p.title}
                      </div>
                      <div style={{ fontSize: "11.5px", color: "var(--p-color-text-secondary)", marginTop: "2px" }}>
                        ID: <code>{p.shopifyProductId}</code> · Updated {new Date(p.updatedAt).toLocaleDateString()}
                      </div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <span className="gimik-pill-badge is-success">Grounded ✓</span>
                      <span className="gimik-pill-badge is-neutral">{prodChunks} chunks</span>
                      <Link to="/app/ai" className="gimik-btn-secondary" style={{ padding: "5px 10px", fontSize: "12px" }}>
                        Test in AI Studio
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
        </>
      )}

      {/* Sub-tab 2: Documents & Reviews */}
      {tab === "documents" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))", gap: "16px" }}>
            <section style={cardStyle}>
              <h2 style={{ margin: "0 0 8px", fontSize: "15px", fontWeight: 600 }}>
                Upload PDF Manual or Size Chart
              </h2>
              <p style={{ margin: "0 0 12px", fontSize: "12.5px", color: "var(--p-color-text-secondary)" }}>
                Tables and care instructions are extracted and indexed into pgvector KnowledgeChunks.
              </p>
              <fetcher.Form
                method="post"
                encType="multipart/form-data"
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={() => setDragOver(false)}
                style={{
                  border: `2px dashed ${dragOver ? "var(--p-color-text)" : "var(--p-color-border-strong)"}`,
                  borderRadius: "10px",
                  padding: "16px",
                  background: dragOver ? "var(--p-color-bg-surface-secondary)" : "var(--p-color-bg-surface)",
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px",
                }}
              >
                <input type="hidden" name="intent" value="uploadPdf" />
                <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                  Scope to Product (optional)
                  <select
                    name="productId"
                    style={{
                      width: "100%",
                      marginTop: "4px",
                      padding: "8px",
                      borderRadius: "6px",
                      border: "1px solid var(--p-color-border-strong)",
                    }}
                  >
                    <option value="">Storewide (all products)</option>
                    {data.products.map((p) => (
                      <option key={p.id} value={p.shopifyProductId}>
                        {p.title}
                      </option>
                    ))}
                  </select>
                </label>
                <input type="file" name="pdfFile" accept="application/pdf" required />
                <button
                  type="submit"
                  disabled={isBusy}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "6px",
                    padding: "9px 14px",
                    borderRadius: "8px",
                    border: "none",
                    background: "var(--p-color-text)",
                    color: "var(--p-color-bg-surface)",
                    fontSize: "13px",
                    fontWeight: 600,
                    cursor: isBusy ? "wait" : "pointer",
                    opacity: isBusy ? 0.7 : 1,
                  }}
                >
                  <Upload size={14} />
                  {isBusy ? "Uploading & Indexing..." : "Upload & Index PDF"}
                </button>
              </fetcher.Form>
            </section>

            <section style={cardStyle}>
              <div style={{ display: "flex", alignItems: "center", gap: "6px", marginBottom: "8px" }}>
                <Star size={16} color="var(--p-color-text)" />
                <h2 style={{ margin: 0, fontSize: "15px", fontWeight: 600 }}>
                  Judge.me Verified Reviews Sync
                </h2>
              </div>
              <p style={{ margin: "0 0 12px", fontSize: "12.5px", color: "var(--p-color-text-secondary)" }}>
                Summarize verified customer reviews into fit, material, and quality consensus chunks.
              </p>
              <fetcher.Form method="post" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <input type="hidden" name="intent" value="syncJudgeMe" />
                <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                  Store Domain (for Judge.me)
                  <input
                    type="text"
                    name="judgeMeShopDomain"
                    defaultValue={data.shopDomain}
                    required
                    style={{
                      width: "100%",
                      marginTop: "4px",
                      padding: "8px",
                      borderRadius: "6px",
                      border: "1px solid var(--p-color-border-strong)",
                      boxSizing: "border-box",
                    }}
                  />
                </label>
                <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                  Judge.me Private API Token
                  <input
                    type="password"
                    name="judgeMeToken"
                    placeholder="jm_api_..."
                    required
                    style={{
                      width: "100%",
                      marginTop: "4px",
                      padding: "8px",
                      borderRadius: "6px",
                      border: "1px solid var(--p-color-border-strong)",
                      boxSizing: "border-box",
                    }}
                  />
                </label>
                <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                  Product
                  <select
                    name="productId"
                    required
                    style={{
                      width: "100%",
                      marginTop: "4px",
                      padding: "8px",
                      borderRadius: "6px",
                      border: "1px solid var(--p-color-border-strong)",
                    }}
                  >
                    {data.products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="submit"
                  disabled={isBusy}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "6px",
                    padding: "9px 14px",
                    borderRadius: "8px",
                    border: "none",
                    background: "var(--p-color-text)",
                    color: "var(--p-color-bg-surface)",
                    fontSize: "13px",
                    fontWeight: 600,
                    cursor: isBusy ? "wait" : "pointer",
                    opacity: isBusy ? 0.7 : 1,
                  }}
                >
                  <RefreshCw size={14} />
                  {isBusy ? "Syncing Reviews..." : "Sync Reviews"}
                </button>
              </fetcher.Form>
            </section>

            {/* Size Chart Ingestion */}
            <section style={cardStyle}>
              <h2 style={{ margin: "0 0 8px", fontSize: "15px", fontWeight: 600 }}>
                Size Chart &amp; Fit Table
              </h2>
              <p style={{ margin: "0 0 12px", fontSize: "12.5px", color: "var(--p-color-text-secondary)" }}>
                Paste Markdown or plain-text size measurements for grounded sizing answers.
              </p>
              <fetcher.Form method="post" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <input type="hidden" name="intent" value="ingestSizeChart" />
                <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                  Chart Title
                  <input
                    type="text"
                    name="sizeChartTitle"
                    defaultValue="Storewide Size Guide"
                    required
                    style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid var(--p-color-border-strong)", boxSizing: "border-box" }}
                  />
                </label>
                <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                  Product (optional)
                  <select name="productId" style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid var(--p-color-border-strong)" }}>
                    <option value="">Storewide (All Products)</option>
                    {data.products.map((p) => (
                      <option key={p.id} value={p.id}>{p.title}</option>
                    ))}
                  </select>
                </label>
                <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                  Measurements
                  <textarea
                    name="sizeChartContent"
                    rows={3}
                    required
                    placeholder="S: Chest 36-38in | M: Chest 39-41in | L: Chest 42-44in"
                    style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid var(--p-color-border-strong)", boxSizing: "border-box" }}
                  />
                </label>
                <button type="submit" style={{ padding: "9px 14px", borderRadius: "8px", border: "none", background: "var(--p-color-text)", color: "var(--p-color-bg-surface)", fontSize: "13px", fontWeight: 600, cursor: "pointer" }}>
                  Save Size Chart
                </button>
              </fetcher.Form>
            </section>

            {/* Loox Reviews Import */}
            <section style={cardStyle}>
              <h2 style={{ margin: "0 0 8px", fontSize: "15px", fontWeight: 600 }}>
                Loox Reviews Import
              </h2>
              <p style={{ margin: "0 0 12px", fontSize: "12.5px", color: "var(--p-color-text-secondary)" }}>
                Paste exported Loox reviews to generate a verified fit &amp; quality consensus chunk.
              </p>
              <fetcher.Form method="post" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <input type="hidden" name="intent" value="ingestLoox" />
                <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                  Product
                  <select name="productId" required style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid var(--p-color-border-strong)" }}>
                    {data.products.map((p) => (
                      <option key={p.id} value={p.id}>{p.title}</option>
                    ))}
                  </select>
                </label>
                <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                  Loox Reviews Text / CSV
                  <textarea
                    name="looxReviewsText"
                    rows={3}
                    required
                    placeholder="Paste customer review text or CSV rows..."
                    style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid var(--p-color-border-strong)", boxSizing: "border-box" }}
                  />
                </label>
                <button type="submit" style={{ padding: "9px 14px", borderRadius: "8px", border: "none", background: "var(--p-color-text)", color: "var(--p-color-bg-surface)", fontSize: "13px", fontWeight: 600, cursor: "pointer" }}>
                  Import Loox Reviews
                </button>
              </fetcher.Form>
            </section>
          </div>

          {/* Indexed Chunks Viewer */}
          <section style={cardStyle}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "12px" }}>
              <BookOpen size={16} />
              <h2 style={{ margin: 0, fontSize: "15px", fontWeight: 600 }}>
                Indexed Knowledge Chunks ({data.chunks.length})
              </h2>
            </div>
            {sourceGroups.length > 0 && (
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "12px" }}>
                {sourceGroups.map((g) => (
                  <div
                    key={`${g.source}-${g.sourceRef}`}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "8px",
                      padding: "5px 10px",
                      borderRadius: "999px",
                      background: "var(--p-color-bg-surface-secondary)",
                      fontSize: "12px",
                      fontWeight: 600,
                    }}
                  >
                    <span>{g.sourceRef} ({g.count} chunks)</span>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingDelete({
                          intent: "deleteSource",
                          key: "sourceRef",
                          value: g.sourceRef,
                          label: g.sourceRef,
                        })
                      }
                      style={{ border: "none", background: "transparent", cursor: "pointer", padding: 0, color: "var(--p-color-text-critical)", fontSize: "12px" }}
                    >
                      Delete
                    </button>
                  </div>
                ))}
              </div>
            )}
            {data.chunks.length === 0 ? (
              <p style={{ margin: 0, fontSize: "13px", color: "var(--p-color-text-secondary)" }}>
                No PDF manuals or review digests indexed yet.
              </p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {data.chunks.map((chunk) => (
                  <div
                    key={chunk.id}
                    style={{
                      padding: "10px 12px",
                      borderRadius: "8px",
                      background: "var(--p-color-bg-surface-secondary)",
                      border: "1px solid var(--p-color-bg-surface-secondary)",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "flex-start",
                      gap: "12px",
                    }}
                  >
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: "12px", fontWeight: 600, color: "var(--p-color-text)" }}>
                        {chunk.source} · {chunk.sourceRef}
                      </div>
                      <div style={{ fontSize: "12.5px", color: "var(--p-color-text-secondary)", marginTop: "4px" }}>
                        {chunk.content.slice(0, 220)}
                        {chunk.content.length > 220 ? "..." : ""}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingDelete({
                          intent: "deleteChunk",
                          key: "chunkId",
                          value: chunk.id,
                          label: "this knowledge chunk",
                        })
                      }
                      aria-label="Delete chunk"
                      style={{
                        padding: "6px",
                        borderRadius: "6px",
                        border: "1px solid var(--p-color-border)",
                        background: "var(--p-color-bg-surface)",
                        cursor: "pointer",
                      }}
                    >
                      <Trash2 size={14} color="var(--p-color-text-secondary)" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Delete knowledge?"
        description={
          pendingDelete
            ? `This will permanently remove ${pendingDelete.label} from your AI knowledge base.`
            : ""
        }
        confirmLabel="Delete"
        onConfirm={() => {
          if (!pendingDelete) return;
          const payload = { intent: pendingDelete.intent, [pendingDelete.key]: pendingDelete.value };
          setPendingDelete(null);
          fetcher.submit(payload, { method: "POST" });
        }}
        onCancel={() => setPendingDelete(null)}
      />
      <FieldError message={fetcher.data && !fetcher.data.ok ? fetcher.data.message : null} />
      <SaveBar
        shell={data.platform === "SHOPIFY" ? "SHOPIFY" : "STANDALONE"}
        dirty={false}
        saving={isBusy}
        onSave={() => {}}
        onDiscard={() => {}}
      />
    </div>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
