import { useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { useFetcher, useLoaderData, useSearchParams } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import {
  BookOpen,
  Bot,
  CheckCircle2,
  Database,
  FileText,
  Play,
  RefreshCw,
  Save,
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
import { startBackgroundSync } from "../services/sync.server";
import { resolveAdminContext } from "../utils/admin-session.server";
import { recordAuditLog } from "../utils/audit.server";
import { encryptCredentials } from "../utils/crypto.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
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
    const productId = String(formData.get("productId") || "");
    const question = String(formData.get("question") || "").trim();
    const draftInstructions = String(formData.get("customInstructions") || "");
    const tone = String(formData.get("tone") || "").trim();
    const bypassCache = formData.get("bypassCache") === "on";
    if (!question) {
      return { ok: false, message: "Enter a test question." };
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

type SubTab = "catalog" | "documents" | "ai";

const cardStyle: React.CSSProperties = {
  background: "#ffffff",
  border: "1px solid #e2e8f0",
  borderRadius: "10px",
  padding: "18px",
};

export default function KnowledgeAndAiPage() {
  const data = useLoaderData<typeof loader>();
  const [searchParams] = useSearchParams();
  const initialTab = (searchParams.get("tab") as SubTab) || "catalog";
  const [tab, setTab] = useState<SubTab>(initialTab);

  const fetcher = useFetcher<typeof action>();
  const sandboxFetcher = useFetcher<typeof action>();

  const [instructions, setInstructions] = useState(data.customInstructions);
  const [tone, setTone] = useState("Concise");
  const [testProductId, setTestProductId] = useState(data.products[0]?.id ?? "");
  const [testQuestion, setTestQuestion] = useState("Is this machine washable and what is your return policy?");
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
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "7px",
          padding: "8px 14px",
          borderRadius: "8px",
          border: active ? "1px solid #0f172a" : "1px solid #e2e8f0",
          background: active ? "#0f172a" : "#ffffff",
          color: active ? "#ffffff" : "#334155",
          fontSize: "13px",
          fontWeight: 600,
          cursor: "pointer",
        }}
      >
        <Icon size={15} />
        <span>{label}</span>
      </button>
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      <div>
        <h1 style={{ margin: 0, fontSize: "22px", fontWeight: 700, color: "#0f172a" }}>
          Knowledge &amp; AI
        </h1>
        <p style={{ margin: "4px 0 0", fontSize: "13px", color: "#64748b" }}>
          Manage catalog &amp; policy sync, upload PDF size charts &amp; manuals, sync Judge.me reviews, and tune AI behavior.
        </p>
      </div>

      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
        {tabBtn("catalog", "Catalog & Policies", Database)}
        {tabBtn("documents", "Documents & Reviews", FileText)}
        {tabBtn("ai", "AI Brain & Sandbox", Bot)}
      </div>

      {fetcher.data?.message && (
        <div
          style={{
            padding: "10px 14px",
            borderRadius: "8px",
            background: fetcher.data.ok ? "#f0fdf4" : "#fef2f2",
            border: `1px solid ${fetcher.data.ok ? "#bbf7d0" : "#fecaca"}`,
            color: fetcher.data.ok ? "#166534" : "#991b1b",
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
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))", gap: "16px" }}>
          <section style={cardStyle}>
            <h2 style={{ margin: "0 0 10px", fontSize: "15px", fontWeight: 600 }}>
              Sync &amp; Cache Controls
            </h2>
            <div style={{ fontSize: "13px", color: "#475569", display: "flex", flexDirection: "column", gap: "6px", marginBottom: "14px" }}>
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
                    background: "#0f172a",
                    color: "#ffffff",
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
                  border: "1px solid #d1d5db",
                  background: "#ffffff",
                  color: "#0f172a",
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
            <div style={{ display: "flex", flexDirection: "column", gap: "8px", fontSize: "13px", color: "#334155" }}>
              <div style={{ display: "flex", justifyContent: "space-between", padding: "8px 10px", background: "#f8fafc", borderRadius: "6px" }}>
                <span>Shipping Policy</span>
                <strong style={{ color: data.hasShippingPolicy ? "#059669" : "#b45309" }}>
                  {data.hasShippingPolicy ? "Synced" : "Missing"}
                </strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", padding: "8px 10px", background: "#f8fafc", borderRadius: "6px" }}>
                <span>Return &amp; Refund Policy</span>
                <strong style={{ color: data.hasRefundPolicy ? "#059669" : "#b45309" }}>
                  {data.hasRefundPolicy ? "Synced" : "Missing"}
                </strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", padding: "8px 10px", background: "#f8fafc", borderRadius: "6px" }}>
                <span>Privacy Policy</span>
                <strong style={{ color: data.hasPrivacyPolicy ? "#059669" : "#b45309" }}>
                  {data.hasPrivacyPolicy ? "Synced" : "Missing"}
                </strong>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Sub-tab 2: Documents & Reviews */}
      {tab === "documents" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))", gap: "16px" }}>
            <section style={cardStyle}>
              <h2 style={{ margin: "0 0 8px", fontSize: "15px", fontWeight: 600 }}>
                Upload PDF Manual or Size Chart
              </h2>
              <p style={{ margin: "0 0 12px", fontSize: "12.5px", color: "#64748b" }}>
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
                  border: `2px dashed ${dragOver ? "#0f172a" : "#cbd5e1"}`,
                  borderRadius: "10px",
                  padding: "16px",
                  background: dragOver ? "#f8fafc" : "#ffffff",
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
                      border: "1px solid #d1d5db",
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
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "6px",
                    padding: "9px 14px",
                    borderRadius: "8px",
                    border: "none",
                    background: "#0f172a",
                    color: "#ffffff",
                    fontSize: "13px",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  <Upload size={14} />
                  Upload &amp; Index PDF
                </button>
              </fetcher.Form>
            </section>

            <section style={cardStyle}>
              <div style={{ display: "flex", alignItems: "center", gap: "6px", marginBottom: "8px" }}>
                <Star size={16} color="#eab308" />
                <h2 style={{ margin: 0, fontSize: "15px", fontWeight: 600 }}>
                  Judge.me Verified Reviews Sync
                </h2>
              </div>
              <p style={{ margin: "0 0 12px", fontSize: "12.5px", color: "#64748b" }}>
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
                      border: "1px solid #d1d5db",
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
                      border: "1px solid #d1d5db",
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
                      border: "1px solid #d1d5db",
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
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "6px",
                    padding: "9px 14px",
                    borderRadius: "8px",
                    border: "none",
                    background: "#0f172a",
                    color: "#ffffff",
                    fontSize: "13px",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  <RefreshCw size={14} />
                  Sync Reviews
                </button>
              </fetcher.Form>
            </section>

            {/* Size Chart Ingestion */}
            <section style={cardStyle}>
              <h2 style={{ margin: "0 0 8px", fontSize: "15px", fontWeight: 600 }}>
                Size Chart &amp; Fit Table
              </h2>
              <p style={{ margin: "0 0 12px", fontSize: "12.5px", color: "#64748b" }}>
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
                    style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid #d1d5db", boxSizing: "border-box" }}
                  />
                </label>
                <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                  Product (optional)
                  <select name="productId" style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid #d1d5db" }}>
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
                    style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid #d1d5db", boxSizing: "border-box" }}
                  />
                </label>
                <button type="submit" style={{ padding: "9px 14px", borderRadius: "8px", border: "none", background: "#0f172a", color: "#ffffff", fontSize: "13px", fontWeight: 600, cursor: "pointer" }}>
                  Save Size Chart
                </button>
              </fetcher.Form>
            </section>

            {/* Loox Reviews Import */}
            <section style={cardStyle}>
              <h2 style={{ margin: "0 0 8px", fontSize: "15px", fontWeight: 600 }}>
                Loox Reviews Import
              </h2>
              <p style={{ margin: "0 0 12px", fontSize: "12.5px", color: "#64748b" }}>
                Paste exported Loox reviews to generate a verified fit &amp; quality consensus chunk.
              </p>
              <fetcher.Form method="post" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <input type="hidden" name="intent" value="ingestLoox" />
                <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                  Product
                  <select name="productId" required style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid #d1d5db" }}>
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
                    style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid #d1d5db", boxSizing: "border-box" }}
                  />
                </label>
                <button type="submit" style={{ padding: "9px 14px", borderRadius: "8px", border: "none", background: "#0f172a", color: "#ffffff", fontSize: "13px", fontWeight: 600, cursor: "pointer" }}>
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
                      background: "#f1f5f9",
                      fontSize: "12px",
                      fontWeight: 600,
                    }}
                  >
                    <span>{g.sourceRef} ({g.count} chunks)</span>
                    <button
                      type="button"
                      onClick={() =>
                        fetcher.submit(
                          { intent: "deleteSource", sourceRef: g.sourceRef },
                          { method: "POST" },
                        )
                      }
                      style={{ border: "none", background: "transparent", cursor: "pointer", padding: 0, color: "#dc2626", fontSize: "12px" }}
                    >
                      Delete
                    </button>
                  </div>
                ))}
              </div>
            )}
            {data.chunks.length === 0 ? (
              <p style={{ margin: 0, fontSize: "13px", color: "#64748b" }}>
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
                      background: "#f8fafc",
                      border: "1px solid #f1f5f9",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "flex-start",
                      gap: "12px",
                    }}
                  >
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: "12px", fontWeight: 600, color: "#0f172a" }}>
                        {chunk.source} · {chunk.sourceRef}
                      </div>
                      <div style={{ fontSize: "12.5px", color: "#475569", marginTop: "4px" }}>
                        {chunk.content.slice(0, 220)}
                        {chunk.content.length > 220 ? "..." : ""}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        fetcher.submit(
                          { intent: "deleteChunk", chunkId: chunk.id },
                          { method: "POST" },
                        )
                      }
                      aria-label="Delete chunk"
                      style={{
                        padding: "6px",
                        borderRadius: "6px",
                        border: "1px solid #e2e8f0",
                        background: "#ffffff",
                        cursor: "pointer",
                      }}
                    >
                      <Trash2 size={14} color="#64748b" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Sub-tab 3: Split-Screen AI Brain & Sandbox */}
      {tab === "ai" && (
        <div className="gimik-ai-split">
          <section style={cardStyle}>
            <h2 style={{ margin: "0 0 8px", fontSize: "15px", fontWeight: 600 }}>
              Custom Store Instructions &amp; Tone
            </h2>
            <p style={{ margin: "0 0 12px", fontSize: "12.5px", color: "#64748b" }}>
              Guide how the AI speaks and add store-wide rules (e.g., holiday shipping cutoffs or sizing advice).
            </p>
            <fetcher.Form method="post" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <input type="hidden" name="intent" value="publishInstructions" />
              <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                AI Tone
                <select
                  name="tone"
                  value={tone}
                  onChange={(e) => setTone(e.target.value)}
                  style={{
                    width: "100%",
                    marginTop: "4px",
                    padding: "8px",
                    borderRadius: "6px",
                    border: "1px solid #d1d5db",
                  }}
                >
                  <option value="Concise">Concise</option>
                  <option value="Friendly">Friendly</option>
                  <option value="Technical">Technical</option>
                </select>
              </label>
              <textarea
                name="customInstructions"
                rows={6}
                maxLength={500}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="e.g. Friendly, concise tone. Mention free 30-day exchanges on all apparel."
                style={{
                  width: "100%",
                  padding: "10px",
                  borderRadius: "8px",
                  border: "1px solid #d1d5db",
                  fontSize: "13.5px",
                  boxSizing: "border-box",
                }}
              />
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: "12px", color: "#64748b" }}>
                  {instructions.length} / 500 chars
                </span>
                <button
                  type="submit"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "9px 14px",
                    borderRadius: "8px",
                    border: "none",
                    background: "#0f172a",
                    color: "#ffffff",
                    fontSize: "13px",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  <Save size={14} />
                  Publish Live
                </button>
              </div>
            </fetcher.Form>
          </section>

          <section style={cardStyle}>
            <h2 style={{ margin: "0 0 8px", fontSize: "15px", fontWeight: 600 }}>
              Live AI Sandbox
            </h2>
            <p style={{ margin: "0 0 12px", fontSize: "12.5px", color: "#64748b" }}>
              Test your draft instructions against any synced product before publishing live.
            </p>
            <sandboxFetcher.Form method="post" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <input type="hidden" name="intent" value="testSandbox" />
              <input type="hidden" name="customInstructions" value={instructions} />
              <input type="hidden" name="tone" value={tone} />
              <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                Test Product
                <select
                  name="productId"
                  value={testProductId}
                  onChange={(e) => setTestProductId(e.target.value)}
                  style={{
                    width: "100%",
                    marginTop: "4px",
                    padding: "8px",
                    borderRadius: "6px",
                    border: "1px solid #d1d5db",
                  }}
                >
                  {data.products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              </label>
              <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                Shopper Question
                <input
                  type="text"
                  name="question"
                  value={testQuestion}
                  onChange={(e) => setTestQuestion(e.target.value)}
                  style={{
                    width: "100%",
                    marginTop: "4px",
                    padding: "8px",
                    borderRadius: "6px",
                    border: "1px solid #d1d5db",
                    boxSizing: "border-box",
                  }}
                />
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12.5px", color: "#334155" }}>
                <input type="checkbox" name="bypassCache" defaultChecked />
                Bypass FAQ cache (test live draft instructions)
              </label>
              <button
                type="submit"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "6px",
                  padding: "9px 14px",
                  borderRadius: "8px",
                  border: "1px solid #0f172a",
                  background: "#ffffff",
                  color: "#0f172a",
                  fontSize: "13px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                <Play size={14} />
                {sandboxFetcher.state !== "idle" ? "Testing..." : "Run Test"}
              </button>
            </sandboxFetcher.Form>

            {sandboxFetcher.data?.sandboxReply && (
              <div
                style={{
                  marginTop: "14px",
                  padding: "12px",
                  borderRadius: "8px",
                  background: "#f8fafc",
                  border: "1px solid #e2e8f0",
                }}
              >
                <div style={{ display: "flex", gap: "8px", alignItems: "center", fontSize: "11.5px", fontWeight: 600, color: "#64748b", marginBottom: "6px", flexWrap: "wrap" }}>
                  <span>{sandboxFetcher.data.sandboxModel}</span>
                  {typeof sandboxFetcher.data.sandboxLatencyMs === "number" && (
                    <span>· {sandboxFetcher.data.sandboxLatencyMs} ms</span>
                  )}
                  {sandboxFetcher.data.sandboxFallback && (
                    <span style={{ color: "#b45309" }}>· Fallback Triggered</span>
                  )}
                </div>
                <div style={{ fontSize: "13.5px", color: "#0f172a", lineHeight: 1.5 }}>
                  {sandboxFetcher.data.sandboxReply}
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
