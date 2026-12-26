import { useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { useFetcher, useLoaderData } from "react-router";
import { SaveBar } from "../components/SaveBar";
import { FieldError } from "../components/FieldError";
import { boundary } from "@shopify/shopify-app-react-router/server";
import {
  Bot,
  Check,
  CheckCircle2,
  Loader2,
  Pin,
  Play,
  Save,
  Sparkles,
  Zap,
} from "lucide-react";
import prisma from "../db.server";
import { generateGroundedAnswer } from "../services/ai.server";
import {
  hashQuestion,
  invalidateShopCache,
  lookupCachedAnswer,
  normalizeQuestion,
  saveCachedAnswer,
} from "../services/cache.server";
import {
  checkDailyTenantLlmCircuitBreaker,
  checkRateLimitAsync,
} from "../services/ratelimit.server";
import { assertRole, resolveAdminContext } from "../utils/admin-session.server";
import { syncPinnedFaqsMetafield } from "../services/sync.server";
import { recordAuditLog } from "../utils/audit.server";

const TONE_OPTIONS = [
  {
    id: "Concise",
    title: "Concise",
    desc: "Direct, 1–2 sentence answers focused on specs and policies.",
  },
  {
    id: "Friendly",
    title: "Friendly",
    desc: "Warm, reassuring tone for shopper sizing and care doubts.",
  },
  {
    id: "Technical",
    title: "Technical",
    desc: "Detailed material, measurement, and compatibility focus.",
  },
] as const;

const INSTRUCTION_TEMPLATES = [
  {
    label: "Sizing & Fit Rule",
    text: "Mention our athletic fit and suggest sizing up if wearing a heavy mid-layer.",
  },
  {
    label: "Shipping Cutoff",
    text: "Orders placed before 2 PM MST ship the same business day from Denver.",
  },
  {
    label: "Warranty & Returns",
    text: "Highlight our 30-day trail-tested return guarantee when shoppers ask about risk.",
  },
];

const LOCALES = [
  { code: "en", label: "English (en)" },
  { code: "fr", label: "Français (fr)" },
  { code: "de", label: "Deutsch (de)" },
  { code: "es", label: "Español (es)" },
  { code: "hi", label: "हिन्दी (hi)" },
  { code: "ar", label: "العربية (ar)" },
];

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const ctx = await resolveAdminContext(request);
  const { shop } = ctx;
  const url = new URL(request.url);

  const products = await prisma.productContext.findMany({
    where: { shopId: shop.id },
    orderBy: { updatedAt: "desc" },
    take: 50,
    select: {
      id: true,
      shopifyProductId: true,
      title: true,
    },
  });

  if (url.searchParams.get("format") === "products") {
    return Response.json({ products });
  }

  const cacheCount = await prisma.faqCache.count({
    where: { shopId: shop.id, invalidatedAt: null },
  });

  const rawInstructions = shop.widgetConfig?.customInstructions ?? "";
  const toneMatch = rawInstructions.match(/^\[Tone:\s*([^\]]+)\]\s*/i);
  const initialTone = toneMatch ? toneMatch[1] : "Concise";
  const cleanInstructions = rawInstructions.replace(/^\[Tone:\s*[^\]]+\]\s*/i, "");

  return {
    shopDomain: ctx.shopDomain,
    products,
    cacheCount,
    lastSyncedAt: shop.lastSyncedAt?.toISOString() ?? null,
    initialTone,
    customInstructions: cleanInstructions,
    hasShippingPolicy: Boolean(shop.policyContext?.shippingPolicy),
    hasRefundPolicy: Boolean(shop.policyContext?.refundPolicy),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const ctx = await resolveAdminContext(request);
  assertRole(ctx, ["OWNER", "ADMIN"]);
  const { shop, tenantId } = ctx;
  const formData = await request.formData();
  const intent = String(formData.get("intent") || "");
  const wantsJson = (request.headers.get("accept") || "").includes("application/json");
  const respond = (payload: Record<string, unknown>, status = 200) =>
    wantsJson ? Response.json(payload, { status }) : payload;

  if (intent === "saveInstructions") {
    const tone = String(formData.get("tone") || "").trim();
    const rawInstructions = String(formData.get("customInstructions") || "").trim();
    const combined = tone
      ? `[Tone: ${tone}] ${rawInstructions.replace(/^\[Tone:\s*[^\]]+\]\s*/i, "")}`.slice(0, 500)
      : rawInstructions.slice(0, 500);

    await prisma.widgetConfig.upsert({
      where: { shopId: shop.id },
      update: { customInstructions: combined || null },
      create: { shopId: shop.id, customInstructions: combined || null },
    });
    await invalidateShopCache(shop.id);
    await recordAuditLog({
      shopId: shop.id,
      tenantId,
      actor: ctx.userId ?? "merchant",
      action: "AI_INSTRUCTIONS_UPDATED",
      resource: shop.id,
      metadata: { tone, length: combined.length },
    });
    return respond({
      ok: true,
      message: "AI tone & custom instructions saved and live cache refreshed.",
    });
  }

  if (intent === "testSandbox") {
    const rate = await checkRateLimitAsync(`sandbox:${tenantId}`, 20, 60_000);
    if (!rate.allowed) {
      return respond({ ok: false, message: "Sandbox rate limit reached. Please wait a minute." }, 429);
    }

    const productId = String(formData.get("productId") || "");
    const question = String(formData.get("question") || "").trim();
    const draftInstructions = String(formData.get("customInstructions") || "");
    const tone = String(formData.get("tone") || "").trim();
    const locale = String(formData.get("locale") || "en").trim();
    const bypassCache = formData.get("bypassCache") === "on";

    if (!question || question.length > 500) {
      return respond({ ok: false, message: "Enter a test question (1–500 characters)." }, 400);
    }

    const product = await prisma.productContext.findFirst({
      where: { shopId: shop.id, ...(productId ? { id: productId } : {}) },
    });
    const started = Date.now();

    if (!bypassCache && product && locale === "en") {
      const cached = await lookupCachedAnswer(shop.id, product.shopifyProductId, question);
      if (cached.hit) {
        await prisma.tenant
          .update({ where: { id: tenantId }, data: { hasTestedSandbox: true } })
          .catch(() => {});
        return respond({
          ok: true,
          sandboxReply: cached.answerText,
          sandboxModel: "CACHE_HIT",
          sandboxLatencyMs: Date.now() - started,
          sandboxFallback: false,
          sandboxProductId: product.shopifyProductId,
          sandboxQuestion: question,
        });
      }
    }

    const cb = await checkDailyTenantLlmCircuitBreaker(tenantId);
    if (!cb.allowed) {
      return respond(
        {
          ok: false,
          message: "Daily tenant AI circuit breaker reached. Try again tomorrow or test cached questions.",
        },
        429,
      );
    }

    const baseInstructions = draftInstructions || shop.widgetConfig?.customInstructions || "";
    const combinedInstructions = tone
      ? `[Tone: ${tone}] ${baseInstructions.replace(/^\[Tone:\s*[^\]]+\]\s*/i, "")}`.slice(0, 500)
      : baseInstructions.slice(0, 500);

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
      locale,
      supportEmail: shop.supportEmail || `support@${ctx.shopDomain}`,
    });

    await prisma.tenant
      .update({ where: { id: tenantId }, data: { hasTestedSandbox: true } })
      .catch(() => {});

    return respond({
      ok: true,
      sandboxReply: res.answer,
      sandboxModel: `LLM_FRESH (${res.model})`,
      sandboxLatencyMs: Date.now() - started,
      sandboxFallback: res.wasFallback,
      sandboxProductId: product?.shopifyProductId || "STOREWIDE",
      sandboxQuestion: question,
    });
  }

  if (intent === "pinAnswer") {
    const question = String(formData.get("question") || "").trim();
    const answer = String(formData.get("answer") || "").trim();
    const productId = String(formData.get("shopifyProductId") || "STOREWIDE");
    if (!question || !answer) {
      return respond({ ok: false, message: "Question and answer are required." }, 400);
    }
    const questionHash = hashQuestion(normalizeQuestion(question));
    await saveCachedAnswer({
      shopId: shop.id,
      shopifyProductId: productId,
      questionHash,
      originalQuestion: question,
      answerText: answer,
      scope: productId === "STOREWIDE" ? "POLICY" : "PRODUCT",
    });
    await prisma.faqCache.updateMany({
      where: { shopId: shop.id, shopifyProductId: productId, questionHash },
      data: { isPinned: true, isMerchantEdited: true },
    });
    await recordAuditLog({
      shopId: shop.id,
      tenantId,
      actor: ctx.userId ?? "merchant",
      action: "AI_ANSWER_PINNED",
      resource: productId,
      metadata: { question },
    });
    if (ctx.admin && productId !== "STOREWIDE") {
      syncPinnedFaqsMetafield(ctx.admin, shop.id, productId).catch(() => {});
    }
    return respond({ ok: true, pinned: true, message: "Pinned answer as a live FAQ." });
  }

  return respond({ ok: false, message: "Unknown action" }, 400);
};

export default function AiStudioPage() {
  const data = useLoaderData<typeof loader>();
  const saveFetcher = useFetcher<typeof action>();
  const simFetcher = useFetcher<typeof action>();
  const pinFetcher = useFetcher<typeof action>();

  const [tone, setTone] = useState(data.initialTone);
  const [instructions, setInstructions] = useState(data.customInstructions);
  const [selectedProductId, setSelectedProductId] = useState(data.products[0]?.id ?? "");
  const [locale, setLocale] = useState("en");
  const [question, setQuestion] = useState("");
  const [bypassCache, setBypassCache] = useState(false);

  const isSaving = saveFetcher.state !== "idle";
  const isSimulating = simFetcher.state !== "idle";
  const isPinning = pinFetcher.state !== "idle";

  const simData = simFetcher.data as
    | {
        ok?: boolean;
        message?: string;
        sandboxReply?: string;
        sandboxModel?: string;
        sandboxLatencyMs?: number;
        sandboxFallback?: boolean;
        sandboxProductId?: string;
        sandboxQuestion?: string;
      }
    | undefined;
  const saveData = saveFetcher.data as { ok?: boolean; message?: string } | undefined;
  const pinData = pinFetcher.data as { ok?: boolean; pinned?: boolean; message?: string } | undefined;
  const aiDirty = tone !== data.initialTone || instructions !== data.customInstructions;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: "22px", fontWeight: 700, color: "var(--p-color-text)" }}>
            AI Studio
          </h1>
          <p style={{ margin: "4px 0 0", fontSize: "13px", color: "var(--p-color-text-secondary)" }}>
            Shape your assistant&apos;s tone, store rules, and test grounded answers across products and locales.
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <span className="gimik-pill-badge is-neutral">
            {data.products.length} Products Grounded
          </span>
          <span className="gimik-pill-badge is-success">
            {data.cacheCount} Cached FAQs Active
          </span>
        </div>
      </div>

      {saveData?.message && (
        <div
          style={{
            padding: "10px 14px",
            borderRadius: "8px",
            background: saveData.ok ? "var(--p-color-bg-surface-success)" : "var(--p-color-bg-surface-critical)",
            border: `1px solid ${saveData.ok ? "var(--p-color-border-success)" : "var(--p-color-border-critical)"}`,
            color: saveData.ok ? "var(--p-color-text-success)" : "var(--p-color-text)",
            fontSize: "13px",
            display: "flex",
            alignItems: "center",
            gap: "8px",
          }}
        >
          <CheckCircle2 size={15} />
          <span>{saveData.message}</span>
        </div>
      )}

      {/* 40% Controls / 60% Interactive Simulator */}
      <div className="gimik-ai-split">
        {/* Left: AI Brain Controls (42%) */}
        <section className="gimik-card-elevated" style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <span style={{ width: "28px", height: "28px", borderRadius: "8px", background: "var(--p-color-bg-surface-info)", color: "var(--p-color-bg-fill-brand)", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
              <Bot size={16} />
            </span>
            <h2 style={{ margin: 0, fontSize: "15.5px", fontWeight: 700 }}>
              AI Brain &amp; Guardrails
            </h2>
          </div>

          <saveFetcher.Form method="post" style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <input type="hidden" name="intent" value="saveInstructions" />
            <input type="hidden" name="tone" value={tone} />

            <div>
              <div style={{ fontSize: "12.5px", fontWeight: 600, marginBottom: "8px", color: "var(--p-color-text)" }}>
                Assistant Tone
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {TONE_OPTIONS.map((opt) => {
                  const active = tone === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setTone(opt.id)}
                      style={{
                        textAlign: "left",
                        padding: "10px 12px",
                        borderRadius: "10px",
                        border: active ? "1.5px solid var(--p-color-bg-fill-brand)" : "1px solid var(--g-border)",
                        background: active ? "var(--p-color-bg-surface-info)" : "var(--p-color-bg-surface)",
                        cursor: "pointer",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: "10px",
                      }}
                    >
                      <div>
                        <div style={{ fontSize: "13px", fontWeight: 700, color: active ? "var(--p-color-text)" : "var(--p-color-text)" }}>
                          {opt.title}
                        </div>
                        <div style={{ fontSize: "12px", color: "var(--p-color-text-secondary)", marginTop: "2px" }}>
                          {opt.desc}
                        </div>
                      </div>
                      {active && (
                        <span style={{ width: "20px", height: "20px", borderRadius: "999px", background: "var(--p-color-bg-fill-brand)", color: "var(--p-color-bg-surface)", display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                          <Check size={12} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                <label htmlFor="ai-instructions" style={{ fontSize: "12.5px", fontWeight: 600, color: "var(--p-color-text)" }}>
                  Custom Store Instructions
                </label>
                <span style={{ fontSize: "11.5px", color: "var(--p-color-text-secondary)", fontVariantNumeric: "tabular-nums" }}>
                  {instructions.length} / 480
                </span>
              </div>
              <textarea
                id="ai-instructions"
                className="gimik-textarea"
                name="customInstructions"
                rows={4}
                maxLength={480}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="e.g. Always mention our 30-day trail-tested return guarantee..."
                style={{ resize: "vertical" }}
              />
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "8px" }}>
                {INSTRUCTION_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.label}
                    type="button"
                    onClick={() =>
                      setInstructions((prev) =>
                        prev ? `${prev} ${tpl.text}`.slice(0, 480) : tpl.text,
                      )
                    }
                    className="gimik-btn-secondary"
                    style={{ padding: "4px 9px", borderRadius: "999px", fontSize: "11.5px" }}
                  >
                    + {tpl.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={isSaving}
              className="gimik-btn-primary"
            >
              {isSaving ? <Loader2 size={14} className="gimik-spin" /> : <Save size={14} />}
              {isSaving ? "Saving & Refreshing Cache..." : "Save AI Rules"}
            </button>
          </saveFetcher.Form>
        </section>

        {/* Right: Full-Height Storefront AI Simulator (58%) */}
        <section className="gimik-ai-spotlight" style={{ display: "flex", flexDirection: "column", gap: "14px", justifyContent: "space-between" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <span style={{ width: "28px", height: "28px", borderRadius: "8px", background: "var(--p-color-bg-fill-brand)", color: "var(--p-color-bg-surface)", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                <Sparkles size={15} />
              </span>
              <h2 style={{ margin: 0, fontSize: "15.5px", fontWeight: 700 }}>
                Interactive Simulator
              </h2>
            </div>
            <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
              <span className="gimik-pill-badge is-indigo">
                Tone: {tone} · {locale.toUpperCase()}
              </span>
            </div>
          </div>

          <simFetcher.Form method="post" style={{ display: "flex", flexDirection: "column", gap: "12px", flex: 1 }}>
            <input type="hidden" name="intent" value="testSandbox" />
            <input type="hidden" name="tone" value={tone} />
            <input type="hidden" name="customInstructions" value={instructions} />

            <div className="gimik-2col-fields">
              <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                Product
                <select
                  className="gimik-select"
                  name="productId"
                  value={selectedProductId}
                  onChange={(e) => setSelectedProductId(e.target.value)}
                  style={{ marginTop: "4px" }}
                >
                  {data.products.length === 0 ? (
                    <option value="">Storewide Policies</option>
                  ) : (
                    data.products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title}
                      </option>
                    ))
                  )}
                </select>
              </label>

              <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                Shopper Locale
                <select
                  className="gimik-select"
                  name="locale"
                  value={locale}
                  onChange={(e) => setLocale(e.target.value)}
                  style={{ marginTop: "4px" }}
                >
                  {LOCALES.map((loc) => (
                    <option key={loc.code} value={loc.code}>
                      {loc.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* Conversation Stage */}
            <div
              style={{
                flex: 1,
                minHeight: "230px",
                background: "var(--p-color-bg-surface)",
                border: "1px solid rgba(99, 102, 241, 0.16)",
                borderRadius: "10px",
                padding: "16px",
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                gap: "12px",
              }}
            >
              {isSimulating ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  <div className="gimik-skeleton" style={{ height: "18px", width: "40%" }} />
                  <div className="gimik-skeleton" style={{ height: "14px", width: "90%" }} />
                  <div className="gimik-skeleton" style={{ height: "14px", width: "75%" }} />
                </div>
              ) : simData ? (
                simData.ok && simData.sandboxReply ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                    <div style={{ alignSelf: "flex-end", maxWidth: "85%", padding: "9px 13px", borderRadius: "12px 12px 2px 12px", background: "var(--p-color-bg-fill-brand)", color: "var(--p-color-bg-surface)", fontSize: "13px", fontWeight: 500 }}>
                      {simData.sandboxQuestion || question}
                    </div>
                    <div style={{ background: "var(--p-color-bg-surface-secondary)", border: "1px solid var(--g-border)", borderRadius: "10px", padding: "12px 14px", display: "flex", flexDirection: "column", gap: "10px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                        <div style={{ display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
                          <span className={`gimik-pill-badge ${simData.sandboxModel === "CACHE_HIT" ? "is-success" : "is-indigo"}`}>
                            <Zap size={11} />
                            {simData.sandboxModel}
                          </span>
                          {simData.sandboxFallback && (
                            <span className="gimik-pill-badge is-warn">Fallback Triggered</span>
                          )}
                        </div>
                        <span style={{ fontSize: "12px", color: "var(--p-color-text-secondary)", fontVariantNumeric: "tabular-nums" }}>
                          {simData.sandboxLatencyMs} ms
                        </span>
                      </div>

                      <p style={{ margin: 0, fontSize: "13.5px", lineHeight: 1.55, color: "var(--p-color-text)" }}>
                        {simData.sandboxReply}
                      </p>

                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", paddingTop: "6px", borderTop: "1px solid var(--g-border)" }}>
                        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                          <span className="gimik-pill-badge is-neutral">Product Specs</span>
                          {data.hasShippingPolicy && <span className="gimik-pill-badge is-neutral">Shipping Policy</span>}
                          {data.hasRefundPolicy && <span className="gimik-pill-badge is-neutral">Return Policy</span>}
                        </div>
                        <button
                          type="button"
                          disabled={isPinning || Boolean(pinData?.pinned)}
                          onClick={() =>
                            pinFetcher.submit(
                              {
                                intent: "pinAnswer",
                                shopifyProductId: simData.sandboxProductId || "STOREWIDE",
                                question: simData.sandboxQuestion || question,
                                answer: simData.sandboxReply || "",
                              },
                              { method: "POST" },
                            )
                          }
                          className="gimik-btn-secondary"
                          style={{
                            padding: "5px 10px",
                            fontSize: "12px",
                            borderColor: pinData?.pinned ? "var(--p-color-text)" : undefined,
                            background: pinData?.pinned ? "var(--p-color-text)" : undefined,
                            color: pinData?.pinned ? "var(--p-color-text)" : undefined,
                          }}
                        >
                          {pinData?.pinned ? <CheckCircle2 size={13} /> : <Pin size={13} />}
                          {pinData?.pinned ? "Pinned ✓" : "Pin Answer Live"}
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div style={{ color: "var(--p-color-text)", fontSize: "13px" }}>
                    {simData.message || "Unable to simulate answer."}
                  </div>
                )
              ) : (
                <div style={{ textAlign: "center", display: "flex", flexDirection: "column", gap: "10px", padding: "8px" }}>
                  <div style={{ fontSize: "14px", fontWeight: 700, color: "var(--p-color-text)" }}>
                    Test your AI before shoppers see it
                  </div>
                  <div style={{ fontSize: "12.5px", color: "var(--p-color-text-secondary)" }}>
                    Click a sample shopper prompt below or enter your own question.
                  </div>
                  <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", justifyContent: "center" }}>
                    {[
                      "Is this jacket waterproof?",
                      "How does sizing run?",
                      "What is the return policy?",
                      "How long does shipping take?",
                    ].map((sample) => (
                      <button
                        key={sample}
                        type="button"
                        onClick={() => setQuestion(sample)}
                        className="gimik-btn-secondary"
                        style={{ padding: "5px 11px", borderRadius: "999px", fontSize: "12px" }}
                      >
                        {sample}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div style={{ display: "flex", gap: "8px" }}>
              <input
                type="text"
                className="gimik-input"
                name="question"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask a shopper question to simulate live output..."
                maxLength={500}
                style={{ flex: 1, minWidth: 0 }}
              />
              <button
                type="submit"
                disabled={isSimulating || !question.trim()}
                className="gimik-btn-primary"
              >
                {isSimulating ? <Loader2 size={14} className="gimik-spin" /> : <Play size={14} />}
                {isSimulating ? "Running..." : "Run Test"}
              </button>
            </div>

            <label className="gimik-switch-row" style={{ fontSize: "12px", fontWeight: 500, color: "var(--p-color-text-secondary)", justifyContent: "flex-start" }}>
              <span className="gimik-switch">
                <input
                  type="checkbox"
                  name="bypassCache"
                  checked={bypassCache}
                  onChange={(e) => setBypassCache(e.target.checked)}
                />
                <span className="gimik-switch-track">
                  <span className="gimik-switch-thumb" />
                </span>
              </span>
              Bypass L1/L2 cache to force fresh Gemini generation
            </label>
          </simFetcher.Form>
        </section>
      </div>
      <FieldError message={saveData && !saveData.ok ? saveData.message : null} />
      <SaveBar
        shell={data.shopDomain.startsWith("standalone-") ? "STANDALONE" : "SHOPIFY"}
        dirty={aiDirty}
        saving={isSaving}
        onSave={() => {
          saveFetcher.submit(
            { intent: "saveBrandVoice", tone, customInstructions: instructions },
            { method: "POST" },
          );
        }}
        onDiscard={() => {
          setTone(data.initialTone);
          setInstructions(data.customInstructions);
        }}
      />
    </div>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
