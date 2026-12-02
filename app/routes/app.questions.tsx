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
import { ensureShopRecord } from "../services/billing.server";
import { hashQuestion, normalizeQuestion } from "../services/cache.server";
import { authenticate } from "../shopify.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = await ensureShopRecord(session.shop);

  const url = new URL(request.url);
  const filter = url.searchParams.get("filter") === "fallbacks" ? "fallbacks" : "all";

  const logs = await prisma.questionLog.findMany({
    where: {
      shopId: shop.id,
      ...(filter === "fallbacks" ? { wasFallback: true } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  const pinnedCaches = await prisma.faqCache.findMany({
    where: { shopId: shop.id, isMerchantEdited: true },
    select: { shopifyProductId: true, questionHash: true, answerText: true },
  });

  const pinnedMap = new Map(
    pinnedCaches.map((c) => [`${c.shopifyProductId}::${c.questionHash}`, c.answerText]),
  );

  const enriched = logs.map((log) => {
    const qHash = hashQuestion(normalizeQuestion(log.questionText));
    const pinnedAnswer = pinnedMap.get(`${log.shopifyProductId}::${qHash}`) ?? null;
    return {
      ...log,
      isPinned: pinnedAnswer !== null,
      pinnedAnswer,
    };
  });

  return { logs: enriched, filter };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = await ensureShopRecord(session.shop);

  const formData = await request.formData();
  const shopifyProductId = String(formData.get("shopifyProductId") || "");
  const questionText = String(formData.get("questionText") || "");
  const answerText = String(formData.get("answerText") || "").trim();
  const addToStoreRules = formData.get("addToStoreRules") === "true";

  if (!shopifyProductId || !questionText || !answerText) {
    return { error: "Answer text cannot be empty." };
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

  if (addToStoreRules) {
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

  return { saved: true };
};

export default function QuestionsPage() {
  const { logs, filter } = useLoaderData<typeof loader>();
  const [, setSearchParams] = useSearchParams();
  const fetcher = useFetcher<typeof action>();
  const shopify = useAppBridge();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftAnswer, setDraftAnswer] = useState("");
  const [addToStoreRules, setAddToStoreRules] = useState(false);

  useEffect(() => {
    if (fetcher.data?.saved) {
      shopify.toast.show("Answer saved & pinned to cache");
    }
  }, [fetcher.data, shopify]);

  return (
    <s-page heading="Q&A Manager">
      <s-button slot="secondary-actions" href="/app" variant="tertiary">
        ← Back to Dashboard
      </s-button>
      <s-section heading="Filter Shopper Questions">
        <s-stack direction="inline" gap="small">
          <s-button
            variant={filter === "all" ? "primary" : "secondary"}
            onClick={() => setSearchParams({})}
          >
            All Questions
          </s-button>
          <s-button
            variant={filter === "fallbacks" ? "primary" : "secondary"}
            onClick={() => setSearchParams({ filter: "fallbacks" })}
          >
            Unanswered / Fallbacks
          </s-button>
        </s-stack>
      </s-section>

      <s-section heading={`Showing ${logs.length} questions`}>
        {logs.length === 0 ? (
          <s-paragraph>No questions match the current filter.</s-paragraph>
        ) : (
          <s-stack direction="block" gap="base">
            {logs.map((log) => {
              const isEditing = editingId === log.id;
              return (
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
                      {log.isPinned && (
                        <s-badge tone="info">Pinned by Merchant</s-badge>
                      )}
                      {log.wasFallback && !log.isPinned && (
                        <s-badge tone="warning">Needs Answer</s-badge>
                      )}
                    </s-stack>
                    <s-text>
                      <strong>Q:</strong> {log.questionText}
                    </s-text>
                    <s-text tone="neutral">
                      <strong>Current Answer:</strong>{" "}
                      {log.pinnedAnswer ?? log.answerText}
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
                            onClick={() => {
                              fetcher.submit(
                                {
                                  shopifyProductId: log.shopifyProductId,
                                  questionText: log.questionText,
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
                      <s-button
                        onClick={() => {
                          setEditingId(log.id);
                          setDraftAnswer(log.pinnedAnswer ?? log.answerText);
                          setAddToStoreRules(Boolean(log.wasFallback));
                        }}
                      >
                        Override &amp; Pin Answer
                      </s-button>
                    )}
                  </s-stack>
                </s-box>
              );
            })}
          </s-stack>
        )}
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
