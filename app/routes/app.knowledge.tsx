import styles from "../styles/knowledge.module.css";
import { useState } from "react";
import { AppButton, AppSelect, AppTextArea, AppTextField, ConfirmDialog, useShellMode } from "../components/ui";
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

  const activeJobs = await prisma.backgroundJob.findMany({
    where: { tenantId, status: { in: ["PENDING", "PROCESSING", "FAILED"] } },
    orderBy: { createdAt: "desc" },
    take: 3,
    select: {
      id: true,
      type: true,
      status: true,
      progressCurrent: true,
      progressTotal: true,
      lastError: true,
    },
  });

  return {
    activeJobs,
    platform,
    shopDomain: ctx.shopDomain,
    syncStatus: shop.syncStatus,
    lastSyncedAt: shop.lastSyncedAt?.toISOString() ?? null,
    productCount: products.length,
    cacheCount,
    hasShippingPolicy: Boolean(shop.policyContext?.shippingPolicy?.trim()),
    hasRefundPolicy: Boolean(shop.policyContext?.refundPolicy?.trim()),
    shippingPolicy: shop.policyContext?.shippingPolicy ?? "",
    refundPolicy: shop.policyContext?.refundPolicy ?? "",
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

  if (intent === "savePolicies") {
    const shippingPolicy = String(formData.get("shippingPolicy") || "").trim() || null;
    const refundPolicy = String(formData.get("refundPolicy") || "").trim() || null;
    await prisma.policyContext.upsert({
      where: { shopId: shop.id },
      update: { shippingPolicy, refundPolicy },
      create: { shopId: shop.id, shippingPolicy, refundPolicy },
    });
    return { ok: true, message: "Store shipping and return policies saved." };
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
  const shellMode = useShellMode();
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
    <div className={styles.s1}>
      <div className={styles.s2}>
        <div>
          <h1 className={styles.s3}>
            Knowledge Base
          </h1>
          <p className={styles.s4}>
            Manage catalog &amp; policy sync, upload PDF size charts &amp; manuals, and ingest Judge.me or Loox reviews.
          </p>
        </div>
        <Link
          to="/app/ai"
          className={styles.s5}
        >
          <Bot size={14} color="var(--p-color-text)" />
          Open AI Studio →
        </Link>
      </div>

      {/* Knowledge Health Bar */}
      <div
        className={`gimik-card-elevated ${styles.s6}`}
      >
        <div className={styles.s7}>
          <span><strong className={styles.s8}>{data.productCount}</strong> Products</span>
          <span><strong className={styles.s9}>{data.chunks.length}</strong> Indexed Chunks</span>
          <span><strong className={styles.s10}>{data.cacheCount}</strong> Cached FAQs</span>
        </div>
        <div className={styles.s11}>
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
        <div className={styles.s12}>
          <section style={cardStyle}>
            <h2 className={styles.s13}>
              Sync &amp; Cache Controls
            </h2>
            <div className={styles.s14}>
              <div>Synced Products: <strong>{data.productCount}</strong></div>
              <div>Active Cache Rows: <strong>{data.cacheCount}</strong></div>
              <div>Sync Status: <strong>{data.syncStatus}</strong></div>
              <div>Last Synced: <strong>{data.lastSyncedAt ? new Date(data.lastSyncedAt).toLocaleString() : "Never"}</strong></div>
            </div>
            <div className={styles.s15}>
              {data.platform === "SHOPIFY" && (
                <button
                  type="button"
                  onClick={() => fetcher.submit({ intent: "syncCatalog" }, { method: "POST" })}
                  className={styles.s16}
                >
                  <RefreshCw size={14} />
                  Sync Catalog Now
                </button>
              )}
              <button
                type="button"
                onClick={() => fetcher.submit({ intent: "clearCache" }, { method: "POST" })}
                className={styles.s17}
              >
                <Trash2 size={14} />
                Clear Product Cache
              </button>
            </div>
          </section>

          <section style={cardStyle}>
            <h2 className={styles.s18}>
              Store Policies Grounding
            </h2>
            <div className={styles.s19}>
              <div className={styles.s20}>
                <span>Shipping Policy</span>
                <strong style={{ color: data.hasShippingPolicy ? "var(--p-color-text)" : "var(--p-color-text-warning)" }}>
                  {data.hasShippingPolicy ? "Synced" : "Missing"}
                </strong>
              </div>
              <div className={styles.s21}>
                <span>Return &amp; Refund Policy</span>
                <strong style={{ color: data.hasRefundPolicy ? "var(--p-color-text)" : "var(--p-color-text-warning)" }}>
                  {data.hasRefundPolicy ? "Synced" : "Missing"}
                </strong>
              </div>
              <fetcher.Form method="post" className={styles.s22}>
                <input type="hidden" name="intent" value="savePolicies" />
                <label className={styles.s23}>
                  Shipping Policy
                  <textarea
                    name="shippingPolicy"
                    rows={3}
                    defaultValue={data.shippingPolicy ?? ""}
                    placeholder="Enter your shipping times, rates, and regions..."
                    className={styles.s24}
                  />
                </label>
                <label className={styles.s25}>
                  Return &amp; Refund Policy
                  <textarea
                    name="refundPolicy"
                    rows={3}
                    defaultValue={data.refundPolicy ?? ""}
                    placeholder="Enter your return window, conditions, and refund process..."
                    className={styles.s26}
                  />
                </label>
                <button
                  type="submit"
                  className={`gimik-btn-primary ${styles.s27}`}
                >
                  Save Policies
                </button>
              </fetcher.Form>
              {data.activeJobs && data.activeJobs.length > 0 && (
                <div className={styles.s28}>
                  {data.activeJobs.map((job) => {
                    const pct = job.progressTotal > 0 ? Math.round((job.progressCurrent / job.progressTotal) * 100) : 0;
                    return (
                      <div key={job.id} className={styles.s29}>
                        <div className={styles.s30}>
                          <strong>{job.type} ({job.status})</strong>
                          <span>{job.progressCurrent} / {job.progressTotal}</span>
                        </div>
                        <div className={styles.s31}>
                          <div style={{ width: `${pct}%`, height: "100%", background: "#0f172a" }} />
                        </div>
                        {job.lastError && <div className={styles.s32}>{job.lastError}</div>}
                      </div>
                    );
                  })}
                </div>
              )}
              <div className={styles.s33}>
                <span>Privacy Policy</span>
                <strong style={{ color: data.hasPrivacyPolicy ? "var(--p-color-text)" : "var(--p-color-text-warning)" }}>
                  {data.hasPrivacyPolicy ? "Synced" : "Missing"}
                </strong>
              </div>
            </div>
          </section>
        </div>
        <section className={`gimik-card-elevated ${styles.s34}`}>
          <div className={styles.s35}>
            <div>
              <h2 className={styles.s36}>
                Synced Products &amp; Grounding ({data.products.length})
              </h2>
              <p className={styles.s37}>
                Products indexed into your AI knowledge context
              </p>
            </div>
            <Link to="/app/ai" className="gimik-btn-secondary">
              Test Any Product in AI Studio →
            </Link>
          </div>
          {data.products.length === 0 ? (
            <p className={styles.s38}>
              No products synced yet. Connect your store or run a catalog sync above.
            </p>
          ) : (
            <div className={styles.s39}>
              {data.products.map((p) => {
                const prodChunks = data.chunks.filter((c) => c.productId === p.shopifyProductId).length;
                return (
                  <div
                    key={p.id}
                    className={styles.s40}
                  >
                    <div className={styles.s41}>
                      <div className={styles.s42}>
                        {p.title}
                      </div>
                      <div className={styles.s43}>
                        ID: <code>{p.shopifyProductId}</code> · Updated {new Date(p.updatedAt).toLocaleDateString()}
                      </div>
                    </div>
                    <div className={styles.s44}>
                      <span className="gimik-pill-badge is-success">Grounded ✓</span>
                      <span className="gimik-pill-badge is-neutral">{prodChunks} chunks</span>
                      <Link to="/app/ai" className={`gimik-btn-secondary ${styles.s45}`}>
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
        <div className={styles.s46}>
          <div className={styles.s47}>
            <section style={cardStyle}>
              <h2 className={styles.s48}>
                Upload PDF Manual or Size Chart
              </h2>
              <p className={styles.s49}>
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
                <label className={styles.s50}>
                  Scope to Product (optional)
                  <select
                    name="productId"
                    className={styles.s51}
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
              <div className={styles.s52}>
                <Star size={16} color="var(--p-color-text)" />
                <h2 className={styles.s53}>
                  Judge.me Verified Reviews Sync
                </h2>
              </div>
              <p className={styles.s54}>
                Summarize verified customer reviews into fit, material, and quality consensus chunks.
              </p>
              <fetcher.Form method="post" className={styles.s55}>
                <input type="hidden" name="intent" value="syncJudgeMe" />
                <label className={styles.s56}>
                  Store Domain (for Judge.me)
                  <input
                    type="text"
                    name="judgeMeShopDomain"
                    defaultValue={data.shopDomain}
                    required
                    className={styles.s57}
                  />
                </label>
                <label className={styles.s58}>
                  Judge.me Private API Token
                  <input
                    type="password"
                    name="judgeMeToken"
                    placeholder="jm_api_..."
                    required
                    className={styles.s59}
                  />
                </label>
                <label className={styles.s60}>
                  Product
                  <select
                    name="productId"
                    required
                    className={styles.s61}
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
              <h2 className={styles.s62}>
                Size Chart &amp; Fit Table
              </h2>
              <p className={styles.s63}>
                Paste Markdown or plain-text size measurements for grounded sizing answers.
              </p>
              <fetcher.Form method="post" className={styles.s64}>
                <input type="hidden" name="intent" value="ingestSizeChart" />
                <AppTextField
                  shell={shellMode}
                  label="Chart Title"
                  name="sizeChartTitle"
                  defaultValue="Storewide Size Guide"
                  required
                />
                <AppSelect
                  shell={shellMode}
                  label="Product (optional)"
                  name="productId"
                  options={[
                    { label: "Storewide (All Products)", value: "" },
                    ...data.products.map((p) => ({ label: p.title, value: p.id })),
                  ]}
                />
                <AppTextArea
                  shell={shellMode}
                  label="Measurements"
                  name="sizeChartContent"
                  rows={3}
                  placeholder="S: Chest 36-38in | M: Chest 39-41in | L: Chest 42-44in"
                />
                <AppButton shell={shellMode} type="submit" variant="primary">
                  Save Size Chart
                </AppButton>
              </fetcher.Form>
            </section>

            {/* Loox Reviews Import */}
            <section style={cardStyle}>
              <h2 className={styles.s65}>
                Loox Reviews Import
              </h2>
              <p className={styles.s66}>
                Paste exported Loox reviews to generate a verified fit &amp; quality consensus chunk.
              </p>
              <fetcher.Form method="post" className={styles.s67}>
                <input type="hidden" name="intent" value="ingestLoox" />
                <AppSelect
                  shell={shellMode}
                  label="Product"
                  name="productId"
                  options={data.products.map((p) => ({ label: p.title, value: p.id }))}
                />
                <AppTextArea
                  shell={shellMode}
                  label="Loox Reviews Text / CSV"
                  name="looxReviewsText"
                  rows={3}
                  placeholder="Paste customer review text or CSV rows..."
                />
                <AppButton shell={shellMode} type="submit" variant="primary">
                  Import Loox Reviews
                </AppButton>
              </fetcher.Form>
            </section>
          </div>

          {/* Indexed Chunks Viewer */}
          <section style={cardStyle}>
            <div className={styles.s68}>
              <BookOpen size={16} />
              <h2 className={styles.s69}>
                Indexed Knowledge Chunks ({data.chunks.length})
              </h2>
            </div>
            {sourceGroups.length > 0 && (
              <div className={styles.s70}>
                {sourceGroups.map((g) => (
                  <div
                    key={`${g.source}-${g.sourceRef}`}
                    className={styles.s71}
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
                      className={styles.s72}
                    >
                      Delete
                    </button>
                  </div>
                ))}
              </div>
            )}
            {data.chunks.length === 0 ? (
              <p className={styles.s73}>
                No PDF manuals or review digests indexed yet.
              </p>
            ) : (
              <div className={styles.s74}>
                {data.chunks.map((chunk) => (
                  <div
                    key={chunk.id}
                    className={styles.s75}
                  >
                    <div className={styles.s76}>
                      <div className={styles.s77}>
                        {chunk.source} · {chunk.sourceRef}
                      </div>
                      <div className={styles.s78}>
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
                      className={styles.s79}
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
