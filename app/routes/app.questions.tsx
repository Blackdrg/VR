import { useEffect, useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { useFetcher, useLoaderData, useSearchParams } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import prisma from "../db.server";
import {
  ensureShopRecord,
  getPlanEntitlements,
} from "../services/billing.server";
import { hashQuestion, normalizeQuestion } from "../services/cache.server";
import { authenticate } from "../shopify.server";
import { recordAuditLog } from "../utils/audit.server";

const PAGE_SIZE = 20;

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = await ensureShopRecord(session.shop);
  const entitlements = getPlanEntitlements(shop.planTier);

  const url = new URL(request.url);
  const rawFilter = url.searchParams.get("filter");
  const filter =
    rawFilter === "fallbacks"
      ? "fallbacks"
      : rawFilter === "pinned"
        ? "pinned"
        : "all";
  const query = (url.searchParams.get("q") || "").trim();
  const page = Math.max(1, Number(url.searchParams.get("page") || "1") || 1);

  const products = await prisma.productContext.findMany({
    where: { shopId: shop.id },
    orderBy: { title: "asc" },
    select: { shopifyProductId: true, title: true },
  });
  const productTitleMap = new Map(
    products.map((p) => [p.shopifyProductId, p.title]),
  );

  if (filter === "pinned") {
    const pinnedWhere = {
      shopId: shop.id,
      isMerchantEdited: true,
      ...(query
        ? {
            OR: [
              {
                originalQuestion: {
                  contains: query,
                  mode: "insensitive" as const,
                },
              },
              { answerText: { contains: query, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    const [totalCount, pinnedItems] = await Promise.all([
      prisma.faqCache.count({ where: pinnedWhere }),
      prisma.faqCache.findMany({
        where: pinnedWhere,
        orderBy: { updatedAt: "desc" },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
    ]);

    const items = pinnedItems.map((c) => ({
      id: c.id,
      shopifyProductId: c.shopifyProductId,
      productTitle:
        productTitleMap.get(c.shopifyProductId) ?? c.shopifyProductId,
      questionText: c.originalQuestion,
      answerText: c.answerText,
      wasFallback: false,
      isPinned: true,
      pinnedAnswer: c.answerText,
      hitCount: c.hitCount,
    }));

    return {
      items,
      products,
      filter,
      query,
      page,
      totalPages: Math.max(1, Math.ceil(totalCount / PAGE_SIZE)),
      totalCount,
      canPinAnswers: entitlements.canPinAnswers,
      canCustomInstructions: entitlements.canCustomInstructions,
    };
  }

  const logWhere = {
    shopId: shop.id,
    ...(filter === "fallbacks" ? { wasFallback: true } : {}),
    ...(query
      ? {
          OR: [
            { questionText: { contains: query, mode: "insensitive" as const } },
            { productTitle: { contains: query, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const [totalCount, logs, pinnedCaches] = await Promise.all([
    prisma.questionLog.count({ where: logWhere }),
    prisma.questionLog.findMany({
      where: logWhere,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.faqCache.findMany({
      where: { shopId: shop.id, isMerchantEdited: true },
      select: { shopifyProductId: true, questionHash: true, answerText: true },
    }),
  ]);

  const pinnedMap = new Map(
    pinnedCaches.map((c) => [
      `${c.shopifyProductId}::${c.questionHash}`,
      c.answerText,
    ]),
  );

  const items = logs.map((log) => {
    const qHash = hashQuestion(normalizeQuestion(log.questionText));
    const pinnedAnswer =
      pinnedMap.get(`${log.shopifyProductId}::${qHash}`) ?? null;
    return {
      id: log.id,
      shopifyProductId: log.shopifyProductId,
      productTitle: log.productTitle || log.shopifyProductId,
      questionText: log.questionText,
      answerText: log.answerText,
      wasFallback: log.wasFallback,
      isPinned: pinnedAnswer !== null,
      pinnedAnswer,
      hitCount: null as number | null,
    };
  });

  return {
    items,
    products,
    filter,
    query,
    page,
    totalPages: Math.max(1, Math.ceil(totalCount / PAGE_SIZE)),
    totalCount,
    canPinAnswers: entitlements.canPinAnswers,
    canCustomInstructions: entitlements.canCustomInstructions,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = await ensureShopRecord(session.shop);
  const entitlements = getPlanEntitlements(shop.planTier);

  if (!entitlements.canPinAnswers) {
    return {
      error: "Upgrade to Pro or Growth to pin or override FAQ answers.",
    };
  }

  const formData = await request.formData();
  const intent = String(formData.get("intent") || "pin");
  const shopifyProductId = String(formData.get("shopifyProductId") || "").trim();
  const questionText = String(formData.get("questionText") || "").trim();

  if (intent === "unpin") {
    if (!shopifyProductId || !questionText) {
      return { error: "Missing question details to unpin." };
    }
    const questionHash = hashQuestion(normalizeQuestion(questionText));
    await prisma.faqCache.deleteMany({
      where: {
        shopId: shop.id,
        shopifyProductId,
        questionHash,
        isMerchantEdited: true,
      },
    });
    await recordAuditLog({
      shopId: shop.id,
      actor: session.shop,
      action: "FAQ_UNPINNED",
      resource: shopifyProductId,
      metadata: { questionText },
    });
    return { unpinned: true };
  }

  const answerText = String(formData.get("answerText") || "").trim();
  const addToStoreRules = formData.get("addToStoreRules") === "true";

  if (!shopifyProductId || !questionText || !answerText) {
    return { error: "Product, question, and answer text are all required." };
  }

  const questionHash = hashQuestion(normalizeQuestion(questionText));

  await prisma.faqCache.upsert({
    where: {
      shopId_shopifyProductId_questionHash: {
        shopId: shop.id,
        shopifyProductId,
        questionHash,
      },
    },
    update: {
      answerText,
      originalQuestion: questionText,
      isMerchantEdited: true,
    },
    create: {
      shopId: shop.id,
      shopifyProductId,
      questionHash,
      originalQuestion: questionText,
      answerText,
      isMerchantEdited: true,
    },
  });

  if (addToStoreRules && entitlements.canCustomInstructions) {
    const existing = shop.widgetConfig?.customInstructions?.trim() || "";
    const merged = (existing ? `${existing}\n${answerText}` : answerText).slice(
      0,
      500,
    );
    await prisma.widgetConfig.upsert({
      where: { shopId: shop.id },
      update: { customInstructions: merged },
      create: { shopId: shop.id, customInstructions: merged },
    });
  }

  await recordAuditLog({
    shopId: shop.id,
    actor: session.shop,
    action: "FAQ_PINNED",
    resource: shopifyProductId,
    metadata: { questionText },
  });

  return { saved: true };
};

export default function QuestionsPage() {
  const {
    items,
    products,
    filter,
    query,
    page,
    totalPages,
    totalCount,
    canPinAnswers,
  } = useLoaderData<typeof loader>();
  const [, setSearchParams] = useSearchParams();
  const fetcher = useFetcher<typeof action>();
  const shopify = useAppBridge();

  const [searchInput, setSearchInput] = useState(query);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftAnswer, setDraftAnswer] = useState("");
  const [addToStoreRules, setAddToStoreRules] = useState(false);

  const [showNewForm, setShowNewForm] = useState(false);
  const [newProductId, setNewProductId] = useState(
    products[0]?.shopifyProductId ?? "",
  );
  const [newQuestion, setNewQuestion] = useState("");
  const [newAnswer, setNewAnswer] = useState("");

  useEffect(() => {
    if (fetcher.data?.saved) {
      shopify.toast.show("Answer saved & pinned to cache");
    } else if (fetcher.data?.unpinned) {
      shopify.toast.show("Pinned answer removed");
    } else if (fetcher.data?.error) {
      shopify.toast.show(fetcher.data.error, { isError: true });
    }
  }, [fetcher.data, shopify]);

  const updateParams = (next: {
    filter?: string;
    q?: string;
    page?: number;
  }) => {
    const params: Record<string, string> = {};
    const f = next.filter ?? filter;
    const q = next.q ?? query;
    const p = next.page ?? 1;
    if (f && f !== "all") params.filter = f;
    if (q) params.q = q;
    if (p > 1) params.page = String(p);
    setSearchParams(params);
  };

  return (
    <s-page heading="Q&A Manager">
      <s-button slot="secondary-actions" href="/app" variant="tertiary">
        ← Back to Dashboard
      </s-button>
      <s-button
        slot="secondary-actions"
        href="/app/export/questions?format=csv&days=30"
        variant="tertiary"
      >
        Export CSV (30d)
      </s-button>
      {canPinAnswers && products.length > 0 && (
        <s-button
          slot="primary-action"
          variant="primary"
          onClick={() => setShowNewForm((prev) => !prev)}
        >
          {showNewForm ? "Close New FAQ" : "Add Pinned FAQ"}
        </s-button>
      )}

      {!canPinAnswers && (
        <s-banner tone="info" heading="Pro Plan Feature: Answer Pinning">
          You can view all shopper questions and unanswered fallbacks below.{" "}
          <s-link href="/app/billing">Upgrade to Pro</s-link> to override, pin,
          or pre-seed custom answers.
        </s-banner>
      )}

      {showNewForm && canPinAnswers && (
        <s-section heading="Pre-seed a Pinned FAQ">
          <s-stack direction="block" gap="small">
            <label>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>Product</div>
              <select
                value={newProductId}
                onChange={(e) => setNewProductId(e.target.value)}
                style={{
                  width: "100%",
                  padding: "8px",
                  borderRadius: "6px",
                  border: "1px solid #d1d5db",
                }}
              >
                {products.map((p) => (
                  <option key={p.shopifyProductId} value={p.shopifyProductId}>
                    {p.title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>Question</div>
              <input
                type="text"
                maxLength={200}
                value={newQuestion}
                onChange={(e) => setNewQuestion(e.target.value)}
                placeholder="e.g., Is this machine washable?"
                style={{
                  width: "100%",
                  padding: "8px",
                  borderRadius: "6px",
                  border: "1px solid #d1d5db",
                }}
              />
            </label>
            <label>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>
                Pinned Answer
              </div>
              <textarea
                rows={3}
                value={newAnswer}
                onChange={(e) => setNewAnswer(e.target.value)}
                placeholder="Yes, machine wash cold on a gentle cycle and lay flat to dry."
                style={{
                  width: "100%",
                  padding: "8px",
                  borderRadius: "6px",
                  border: "1px solid #d1d5db",
                }}
              />
            </label>
            <s-stack direction="inline" gap="small">
              <s-button
                variant="primary"
                disabled={fetcher.state !== "idle"}
                onClick={() => {
                  if (!newProductId || !newQuestion.trim() || !newAnswer.trim()) {
                    shopify.toast.show("Product, question, and answer are required.", {
                      isError: true,
                    });
                    return;
                  }
                  fetcher.submit(
                    {
                      intent: "create",
                      shopifyProductId: newProductId,
                      questionText: newQuestion,
                      answerText: newAnswer,
                    },
                    { method: "POST" },
                  );
                  setShowNewForm(false);
                  setNewQuestion("");
                  setNewAnswer("");
                }}
              >
                Save Pinned FAQ
              </s-button>
              <s-button
                variant="tertiary"
                onClick={() => setShowNewForm(false)}
              >
                Cancel
              </s-button>
            </s-stack>
          </s-stack>
        </s-section>
      )}

      <s-section heading="Filter &amp; Search Questions">
        <s-stack direction="block" gap="small">
          <s-stack direction="inline" gap="small">
            <s-button
              variant={filter === "all" ? "primary" : "secondary"}
              onClick={() => updateParams({ filter: "all", page: 1 })}
            >
              All Questions
            </s-button>
            <s-button
              variant={filter === "fallbacks" ? "primary" : "secondary"}
              onClick={() => updateParams({ filter: "fallbacks", page: 1 })}
            >
              Unanswered / Fallbacks
            </s-button>
            <s-button
              variant={filter === "pinned" ? "primary" : "secondary"}
              onClick={() => updateParams({ filter: "pinned", page: 1 })}
            >
              Pinned FAQs
            </s-button>
          </s-stack>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateParams({ q: searchInput.trim(), page: 1 });
            }}
            style={{ display: "flex", gap: "8px", maxWidth: "460px" }}
          >
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by product or question..."
              style={{
                flex: 1,
                padding: "7px 10px",
                borderRadius: "6px",
                border: "1px solid #d1d5db",
              }}
            />
            <s-button type="submit" variant="secondary">
              Search
            </s-button>
            {query && (
              <s-button
                variant="tertiary"
                onClick={() => {
                  setSearchInput("");
                  updateParams({ q: "", page: 1 });
                }}
              >
                Clear
              </s-button>
            )}
          </form>
        </s-stack>
      </s-section>

      <s-section heading={`Showing ${items.length} of ${totalCount} items`}>
        {items.length === 0 ? (
          <s-paragraph>No questions match the current filter.</s-paragraph>
        ) : (
          <s-stack direction="block" gap="base">
            {items.map((item) => {
              const isEditing = editingId === item.id;
              return (
                <s-box
                  key={item.id}
                  padding="base"
                  borderWidth="base"
                  borderRadius="base"
                >
                  <s-stack direction="block" gap="small">
                    <s-stack direction="inline" gap="small">
                      <s-text>
                        <strong>{item.productTitle}</strong>
                      </s-text>
                      {item.isPinned && (
                        <s-badge tone="info">Pinned by Merchant</s-badge>
                      )}
                      {item.hitCount !== null && (
                        <s-badge tone="success">
                          {item.hitCount} cache hits
                        </s-badge>
                      )}
                      {item.wasFallback && !item.isPinned && (
                        <s-badge tone="warning">Needs Answer</s-badge>
                      )}
                    </s-stack>
                    <s-text>
                      <strong>Q:</strong> {item.questionText}
                    </s-text>
                    <s-text tone="neutral">
                      <strong>Current Answer:</strong>{" "}
                      {item.pinnedAnswer ?? item.answerText}
                    </s-text>

                    {isEditing ? (
                      <s-stack direction="block" gap="small">
                        <textarea
                          rows={3}
                          value={draftAnswer}
                          onChange={(e) => setDraftAnswer(e.target.value)}
                          style={{
                            width: "100%",
                            padding: "8px",
                            borderRadius: "6px",
                            border: "1px solid #d1d5db",
                          }}
                        />
                        <label
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "8px",
                            fontSize: "13px",
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={addToStoreRules}
                            onChange={(e) =>
                              setAddToStoreRules(e.target.checked)
                            }
                          />
                          <span>
                            Also add to AI Custom Store Instructions for all
                            products
                          </span>
                        </label>
                        <s-stack direction="inline" gap="small">
                          <s-button
                            variant="primary"
                            disabled={fetcher.state !== "idle"}
                            onClick={() => {
                              if (!draftAnswer.trim()) {
                                shopify.toast.show("Answer text cannot be empty.", {
                                  isError: true,
                                });
                                return;
                              }
                              fetcher.submit(
                                {
                                  intent: "pin",
                                  shopifyProductId: item.shopifyProductId,
                                  questionText: item.questionText,
                                  answerText: draftAnswer,
                                  addToStoreRules: String(addToStoreRules),
                                },
                                { method: "POST" },
                              );
                              setEditingId(null);
                              setAddToStoreRules(false);
                            }}
                          >
                            Save &amp; Pin
                          </s-button>
                          <s-button
                            variant="tertiary"
                            onClick={() => {
                              setEditingId(null);
                              setAddToStoreRules(false);
                            }}
                          >
                            Cancel
                          </s-button>
                        </s-stack>
                      </s-stack>
                    ) : (
                      canPinAnswers && (
                        <s-stack direction="inline" gap="small">
                          <s-button
                            onClick={() => {
                              setEditingId(item.id);
                              setDraftAnswer(
                                item.pinnedAnswer ?? item.answerText,
                              );
                              setAddToStoreRules(Boolean(item.wasFallback));
                            }}
                          >
                            Override &amp; Pin Answer
                          </s-button>
                          {item.isPinned && (
                            <s-button
                              variant="tertiary"
                              tone="critical"
                              disabled={fetcher.state !== "idle"}
                              onClick={() =>
                                fetcher.submit(
                                  {
                                    intent: "unpin",
                                    shopifyProductId: item.shopifyProductId,
                                    questionText: item.questionText,
                                  },
                                  { method: "POST" },
                                )
                              }
                            >
                              Unpin
                            </s-button>
                          )}
                        </s-stack>
                      )
                    )}
                  </s-stack>
                </s-box>
              );
            })}

            {totalPages > 1 && (
              <s-stack direction="inline" gap="small">
                <s-button
                  variant="secondary"
                  disabled={page <= 1}
                  onClick={() => updateParams({ page: page - 1 })}
                >
                  Previous
                </s-button>
                <s-text tone="neutral">
                  Page {page} of {totalPages}
                </s-text>
                <s-button
                  variant="secondary"
                  disabled={page >= totalPages}
                  onClick={() => updateParams({ page: page + 1 })}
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
