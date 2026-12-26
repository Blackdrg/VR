import { useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { Link, useFetcher, useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import {
  Check,
  Download,
  Inbox,
  MessageCircle,
  Pin,
  PinOff,
  Search,
  Sparkles,
  Ticket,
  Trash2,
  UserCheck,
} from "lucide-react";
import { GrowthUpsellPreview } from "../components/GrowthUpsellPreview";
import prisma from "../db.server";
import { getManagedPricingUrl } from "../services/billing.server";
import {
  hashQuestion,
  normalizeQuestion,
  saveCachedAnswer,
} from "../services/cache.server";
import { assertRole, resolveAdminContext } from "../utils/admin-session.server";
import { syncPinnedFaqsMetafield } from "../services/sync.server";
import { recordAuditLog } from "../utils/audit.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const ctx = await resolveAdminContext(request);
  const { shop, tenantId } = ctx;

  const [unansweredLogs, allLogs, pinnedFaqs, conversations, products] =
    await Promise.all([
      prisma.questionLog.findMany({
        where: { shopId: shop.id, wasFallback: true },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.questionLog.findMany({
        where: { shopId: shop.id },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.faqCache.findMany({
        where: { shopId: shop.id, isPinned: true },
        orderBy: [{ hitCount: "desc" }, { updatedAt: "desc" }],
        take: 100,
      }),
      prisma.conversation.findMany({
        where: { tenantId },
        orderBy: { updatedAt: "desc" },
        take: 50,
        include: {
          messages: { orderBy: { createdAt: "asc" }, take: 50 },
        },
      }),
      prisma.productContext.findMany({
        where: { shopId: shop.id },
        select: { shopifyProductId: true, title: true, variantsSummary: true },
        take: 250,
      }),
    ]);

  const productMap = new Map(products.map((p) => [p.shopifyProductId, p]));
  const effectivePlan = (shop.planTier || "PRO").toUpperCase();
  const isGrowthPlan =
    effectivePlan === "GROWTH" || effectivePlan === "ENTERPRISE";
  const upgradeUrl =
    ctx.platform === "SHOPIFY" ? getManagedPricingUrl(ctx.shopDomain) : "/pricing";

  return {
    platform: ctx.platform,
    isGrowthPlan,
    upgradeUrl,
    unansweredLogs: unansweredLogs.map((l) => ({
      ...l,
      createdAt: l.createdAt.toISOString(),
      variantsSummary: productMap.get(l.shopifyProductId)?.variantsSummary ?? null,
    })),
    allLogs: allLogs.map((l) => ({
      ...l,
      createdAt: l.createdAt.toISOString(),
      variantsSummary: productMap.get(l.shopifyProductId)?.variantsSummary ?? null,
    })),
    pinnedFaqs: pinnedFaqs.map((f) => ({
      ...f,
      createdAt: f.createdAt.toISOString(),
      updatedAt: f.updatedAt.toISOString(),
      productTitle: productMap.get(f.shopifyProductId)?.title ?? f.shopifyProductId,
    })),
    conversations: conversations.map((c) => ({
      id: c.id,
      channel: c.channel,
      externalUserId: c.externalUserId,
      productId: c.productId,
      productTitle: c.productId ? productMap.get(c.productId)?.title ?? c.productId : null,
      status: c.status,
      externalTicketId: c.externalTicketId,
      updatedAt: c.updatedAt.toISOString(),
      messages: c.messages.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        toolCallsJson: m.toolCallsJson,
        createdAt: m.createdAt.toISOString(),
      })),
    })),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const ctx = await resolveAdminContext(request);
  assertRole(ctx, ["OWNER", "ADMIN"]);
  const { shop, tenantId } = ctx;
  const formData = await request.formData();
  const intent = String(formData.get("intent") || "");

  if (intent === "pinFaq") {
    const logId = String(formData.get("logId") || "");
    const productId = String(formData.get("shopifyProductId") || "STOREWIDE");
    const question = String(formData.get("question") || "").trim();
    const answer = String(formData.get("answer") || "").trim();
    const appendRule = formData.get("appendRule") === "on";
    if (!question || !answer) {
      return { ok: false, message: "Question and answer are required." };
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
    if (logId) {
      await prisma.questionLog.updateMany({
        where: { id: logId, shopId: shop.id },
        data: { wasFallback: false, answerText: answer },
      });
    }
    if (appendRule) {
      const existing = shop.widgetConfig?.customInstructions ?? "";
      const next = [existing, `Q: ${question} A: ${answer}`]
        .filter(Boolean)
        .join("\n")
        .slice(0, 500);
      await prisma.widgetConfig.upsert({
        where: { shopId: shop.id },
        update: { customInstructions: next },
        create: { shopId: shop.id, customInstructions: next },
      });
    }
    await recordAuditLog({
      shopId: shop.id,
      tenantId,
      actor: ctx.userId ?? "merchant",
      action: "FAQ_PINNED",
      resource: productId,
      metadata: { question, appendRule },
    });
    if (ctx.admin && productId !== "STOREWIDE") {
      syncPinnedFaqsMetafield(ctx.admin, shop.id, productId).catch(() => {});
    }
    return { ok: true, message: "Answer pinned to live storefront cache." };
  }

  if (intent === "bulkDismiss") {
    const ids = String(formData.get("ids") || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (ids.length > 0) {
      await prisma.questionLog.updateMany({
        where: { id: { in: ids }, shopId: shop.id },
        data: { wasFallback: false },
      });
    }
    return { ok: true, message: `Dismissed ${ids.length} item(s) from queue.` };
  }

  if (intent === "unpinFaq") {
    const id = String(formData.get("id") || "");
    const existing = await prisma.faqCache.findFirst({
      where: { id, shopId: shop.id },
      select: { shopifyProductId: true },
    });
    await prisma.faqCache.updateMany({
      where: { id, shopId: shop.id },
      data: { isPinned: false },
    });
    if (ctx.admin && existing?.shopifyProductId && existing.shopifyProductId !== "STOREWIDE") {
      syncPinnedFaqsMetafield(ctx.admin, shop.id, existing.shopifyProductId).catch(() => {});
    }
    return { ok: true, message: "FAQ unpinned." };
  }

  if (intent === "toggleConversationStatus") {
    const id = String(formData.get("id") || "");
    const status = String(formData.get("status") || "ACTIVE");
    await prisma.conversation.updateMany({
      where: { id, tenantId },
      data: { status },
    });
    return { ok: true, message: `Conversation marked ${status}.` };
  }

  return { ok: false, message: "Unknown action" };
};

type SubTab = "unanswered" | "all" | "pinned" | "chats" | "handed_off";

export default function InboxPage() {
  const data = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();

  const [tab, setTab] = useState<SubTab>(
    data.unansweredLogs.length > 0 ? "unanswered" : "all",
  );
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(
    data.unansweredLogs[0]?.id ?? data.allLogs[0]?.id ?? null,
  );
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [replyDraft, setReplyDraft] = useState("");
  const [selectedChatId, setSelectedChatId] = useState<string | null>(
    data.conversations[0]?.id ?? null,
  );

  const qLower = search.trim().toLowerCase();
  const activeLogs = (tab === "unanswered" ? data.unansweredLogs : data.allLogs).filter(
    (l) =>
      !qLower ||
      l.questionText.toLowerCase().includes(qLower) ||
      (l.productTitle || "").toLowerCase().includes(qLower),
  );
  const selectedLog =
    activeLogs.find((l) => l.id === selectedId) ?? activeLogs[0] ?? null;

  const filteredChats = data.conversations.filter((c) => {
    if (tab === "handed_off" && c.status !== "HANDED_OFF") return false;
    if (!qLower) return true;
    return (
      (c.productTitle || "").toLowerCase().includes(qLower) ||
      (c.externalUserId || "").toLowerCase().includes(qLower) ||
      c.messages.some((m) => m.content.toLowerCase().includes(qLower))
    );
  });
  const selectedChat =
    filteredChats.find((c) => c.id === selectedChatId) ?? filteredChats[0] ?? null;

  const toggleChecked = (id: string) => {
    setCheckedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const tabButton = (id: SubTab, label: string, count?: number) => {
    const active = tab === id;
    return (
      <button
        key={id}
        type="button"
        onClick={() => setTab(id)}
        className={`gimik-seg-tab${active ? " is-active" : ""}`}
      >
        <span>{label}</span>
        {typeof count === "number" && (
          <span
            style={{
              fontSize: "11px",
              padding: "1px 6px",
              borderRadius: "999px",
              background: active ? "var(--p-color-bg-surface-info)" : "var(--p-color-border)",
              color: active ? "var(--p-color-text)" : "var(--p-color-text-secondary)",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {count}
          </span>
        )}
      </button>
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "12px",
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: "22px", fontWeight: 700, color: "var(--p-color-text)" }}>
            Inbox &amp; Chats
          </h1>
          <p style={{ margin: "4px 0 0", fontSize: "13px", color: "var(--p-color-text-secondary)" }}>
            Resolve unanswered shopper questions, review helpdesk FAQ drafts, and manage Web &amp; WhatsApp agent conversations.
          </p>
        </div>
        <a
          href="/app/export/questions"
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
            textDecoration: "none",
          }}
        >
          <Download size={14} />
          Export CSV
        </a>
      </div>

      {/* Filter Pills + Search */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
        <div className="gimik-seg-tabs">
          {tabButton("unanswered", "Unanswered", data.unansweredLogs.length)}
          {tabButton("all", "All Q&As", data.allLogs.length)}
          {tabButton("pinned", "Pinned", data.pinnedFaqs.length)}
          {tabButton("chats", "Agent Chats", data.conversations.length)}
          {tabButton(
            "handed_off",
            "Handed Off",
            data.conversations.filter((c) => c.status === "HANDED_OFF").length,
          )}
        </div>
        <div style={{ position: "relative", minWidth: "230px" }}>
          <Search size={14} color="var(--p-color-text-secondary)" style={{ position: "absolute", left: "10px", top: "10px", pointerEvents: "none" }} />
          <input
            type="search"
            className="gimik-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search questions or chats..."
            style={{ paddingLeft: "30px" }}
          />
        </div>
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
          <Check size={15} />
          <span>{fetcher.data.message}</span>
        </div>
      )}

      {(tab === "unanswered" || tab === "all") && (
        <div className="gimik-master-detail-grid">
          <div style={{ background: "var(--p-color-bg-surface)", border: "1px solid var(--p-color-border)", borderRadius: "10px", overflow: "hidden" }}>
            {checkedIds.length > 0 && (
              <div
                style={{
                  padding: "10px 12px",
                  background: "var(--p-color-bg-surface-secondary)",
                  borderBottom: "1px solid var(--p-color-border)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <span style={{ fontSize: "12.5px", fontWeight: 600 }}>{checkedIds.length} selected</span>
                <button
                  type="button"
                  onClick={() => {
                    fetcher.submit({ intent: "bulkDismiss", ids: checkedIds.join(",") }, { method: "POST" });
                    setCheckedIds([]);
                  }}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "5px",
                    padding: "4px 10px",
                    fontSize: "12px",
                    borderRadius: "6px",
                    border: "1px solid var(--p-color-border-strong)",
                    background: "var(--p-color-bg-surface)",
                    cursor: "pointer",
                  }}
                >
                  <Trash2 size={13} />
                  Dismiss selected
                </button>
              </div>
            )}

            {activeLogs.length === 0 ? (
              <div style={{ padding: "36px 24px", textAlign: "center", color: "var(--p-color-text-secondary)", fontSize: "13px", display: "flex", flexDirection: "column", alignItems: "center", gap: "10px" }}>
                <span style={{ width: "44px", height: "44px", borderRadius: "12px", background: "var(--p-color-bg-surface-info)", color: "var(--p-color-bg-fill-brand)", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                  <Inbox size={20} />
                </span>
                <div style={{ fontSize: "14px", fontWeight: 700, color: "var(--p-color-text)" }}>All caught up!</div>
                <div>No shopper questions in this queue yet.</div>
                <Link to="/app/ai" className="gimik-btn-primary">
                  <Sparkles size={13} />
                  Open AI Studio
                </Link>
              </div>
            ) : (
              <ul style={{ listStyle: "none", margin: 0, padding: 0, maxHeight: "560px", overflowY: "auto" }}>
                {activeLogs.map((item) => {
                  const isSelected = selectedLog?.id === item.id;
                  return (
                    <li
                      key={item.id}
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        gap: "10px",
                        padding: "12px",
                        borderBottom: "1px solid var(--p-color-bg-surface-secondary)",
                        background: isSelected ? "var(--p-color-bg-surface-secondary)" : "var(--p-color-bg-surface)",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checkedIds.includes(item.id)}
                        onChange={() => toggleChecked(item.id)}
                        aria-label="Select question"
                        style={{ marginTop: "3px" }}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedId(item.id);
                          setReplyDraft(item.wasFallback ? "" : item.answerText);
                        }}
                        style={{
                          flex: 1,
                          minWidth: 0,
                          textAlign: "left",
                          background: "transparent",
                          border: "none",
                          padding: 0,
                          cursor: "pointer",
                        }}
                      >
                        <div style={{ fontSize: "13.5px", fontWeight: 600, color: "var(--p-color-text)" }}>
                          {item.questionText}
                        </div>
                        <div style={{ display: "flex", gap: "8px", alignItems: "center", marginTop: "4px", fontSize: "12px", color: "var(--p-color-text-secondary)" }}>
                          <span style={{ padding: "1px 6px", borderRadius: "4px", background: "var(--p-color-bg-surface-secondary)", fontSize: "11px" }}>PDP</span>
                          <span>{item.productTitle || "Storewide"}</span>
                          <span
                            style={{
                              width: "7px",
                              height: "7px",
                              borderRadius: "999px",
                              background: item.wasFallback ? "var(--p-color-text-warning)" : "var(--p-color-text)",
                            }}
                          />
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div style={{ background: "var(--p-color-bg-surface)", border: "1px solid var(--p-color-border)", borderRadius: "10px", padding: "18px" }}>
            {!selectedLog ? (
              <p style={{ margin: 0, fontSize: "13px", color: "var(--p-color-text-secondary)" }}>
                Select a question on the left to inspect context or pin a canonical answer.
              </p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div style={{ fontSize: "11.5px", fontWeight: 600, color: "var(--p-color-text-secondary)", textTransform: "uppercase" }}>
                      Shopper Question
                    </div>
                    <span style={{ fontSize: "12px", color: "var(--p-color-text-secondary)" }}>{selectedLog.latencyMs} ms</span>
                  </div>
                  <div style={{ fontSize: "16px", fontWeight: 600, color: "var(--p-color-text)", marginTop: "4px" }}>
                    {selectedLog.questionText}
                  </div>
                  <div style={{ fontSize: "12.5px", color: "var(--p-color-text-secondary)", marginTop: "4px" }}>
                    Product: <strong>{selectedLog.productTitle || selectedLog.shopifyProductId}</strong>
                  </div>
                </div>

                <div style={{ padding: "12px", borderRadius: "8px", background: "var(--p-color-bg-surface-secondary)", border: "1px solid var(--p-color-bg-surface-secondary)" }}>
                  <div style={{ fontSize: "11.5px", fontWeight: 600, color: "var(--p-color-text-secondary)", marginBottom: "4px" }}>
                    AI Answer
                  </div>
                  <div style={{ fontSize: "13.5px", color: "var(--p-color-text)", lineHeight: 1.5 }}>
                    {selectedLog.answerText}
                  </div>
                </div>

                <fetcher.Form method="post" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  <input type="hidden" name="intent" value="pinFaq" />
                  <input type="hidden" name="logId" value={selectedLog.id} />
                  <input type="hidden" name="shopifyProductId" value={selectedLog.shopifyProductId} />
                  <input type="hidden" name="question" value={selectedLog.questionText} />
                  <label style={{ fontSize: "12.5px", fontWeight: 600, color: "var(--p-color-text)" }}>
                    Pin / Override Answer
                    <textarea
                      name="answer"
                      rows={4}
                      value={replyDraft}
                      onChange={(e) => setReplyDraft(e.target.value)}
                      placeholder="Write the exact verified answer shoppers should receive..."
                      required
                      style={{
                        width: "100%",
                        marginTop: "6px",
                        padding: "10px",
                        borderRadius: "8px",
                        border: "1px solid var(--p-color-border-strong)",
                        fontSize: "13.5px",
                        boxSizing: "border-box",
                      }}
                    />
                  </label>
                  <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12.5px", color: "var(--p-color-text)" }}>
                    <input type="checkbox" name="appendRule" />
                    Append this rule to Custom Store Instructions
                  </label>
                  <button
                    type="submit"
                    disabled={fetcher.state !== "idle"}
                    style={{
                      alignSelf: "flex-start",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      padding: "9px 14px",
                      borderRadius: "8px",
                      border: "none",
                      background: "var(--p-color-text)",
                      color: "var(--p-color-bg-surface)",
                      fontSize: "13px",
                      fontWeight: 600,
                      cursor: fetcher.state !== "idle" ? "wait" : "pointer",
                      opacity: fetcher.state !== "idle" ? 0.7 : 1,
                    }}
                  >
                    <Pin size={14} />
                    {fetcher.state !== "idle" ? "Pinning..." : "Pin Answer Live"}
                  </button>
                </fetcher.Form>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "pinned" && (
        <div style={{ background: "var(--p-color-bg-surface)", border: "1px solid var(--p-color-border)", borderRadius: "10px", padding: "16px" }}>
          {data.pinnedFaqs.length === 0 ? (
            <p style={{ margin: 0, fontSize: "13px", color: "var(--p-color-text-secondary)" }}>No pinned FAQs yet.</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {data.pinnedFaqs.map((faq) => (
                <div
                  key={faq.id}
                  style={{
                    padding: "12px",
                    borderRadius: "8px",
                    border: "1px solid var(--p-color-bg-surface-secondary)",
                    background: "var(--p-color-bg-surface-secondary)",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    gap: "12px",
                  }}
                >
                  <div>
                    <div style={{ fontSize: "14px", fontWeight: 600, color: "var(--p-color-text)" }}>{faq.originalQuestion}</div>
                    <div style={{ fontSize: "13px", color: "var(--p-color-text)", marginTop: "4px" }}>{faq.answerText}</div>
                    <div style={{ fontSize: "12px", color: "var(--p-color-text-secondary)", marginTop: "6px" }}>
                      Product: {faq.productTitle} | Hits: {faq.hitCount} | Scope: {faq.scope}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => fetcher.submit({ intent: "unpinFaq", id: faq.id }, { method: "POST" })}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "5px",
                      padding: "6px 10px",
                      borderRadius: "6px",
                      border: "1px solid var(--p-color-border-strong)",
                      background: "var(--p-color-bg-surface)",
                      fontSize: "12px",
                      cursor: "pointer",
                      flexShrink: 0,
                    }}
                  >
                    <PinOff size={13} />
                    Unpin
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {(tab === "chats" || tab === "handed_off") && (() => {
        const chatsContent = (
        <div className="gimik-master-detail-grid">
          <div style={{ background: "var(--p-color-bg-surface)", border: "1px solid var(--p-color-border)", borderRadius: "10px", overflow: "hidden" }}>
            {filteredChats.length === 0 ? (
              <div style={{ padding: "24px", textAlign: "center", fontSize: "13px", color: "var(--p-color-text-secondary)" }}>
                <MessageCircle size={20} style={{ marginBottom: "6px" }} />
                <div>No agent conversations found.</div>
              </div>
            ) : (
              <ul style={{ listStyle: "none", margin: 0, padding: 0, maxHeight: "520px", overflowY: "auto" }}>
                {filteredChats.map((c) => (
                  <li
                    key={c.id}
                    style={{
                      borderBottom: "1px solid var(--p-color-bg-surface-secondary)",
                      background: selectedChat?.id === c.id ? "var(--p-color-bg-surface-secondary)" : "var(--p-color-bg-surface)",
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedChatId(c.id)}
                      style={{
                        width: "100%",
                        padding: "12px",
                        textAlign: "left",
                        background: "transparent",
                        border: "none",
                        cursor: "pointer",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--p-color-text)" }}>
                          {c.channel === "WHATSAPP" ? "WhatsApp" : "Web Chat"} {c.externalUserId ? `(${c.externalUserId})` : ""}
                        </span>
                        <span
                          style={{
                            fontSize: "11px",
                            fontWeight: 600,
                            padding: "2px 7px",
                            borderRadius: "999px",
                            background: c.status === "HANDED_OFF" ? "var(--p-color-bg-surface-warning)" : "var(--p-color-bg-surface-success)",
                            color: c.status === "HANDED_OFF" ? "var(--p-color-text-warning)" : "var(--p-color-text-success)",
                          }}
                        >
                          {c.status}
                        </span>
                      </div>
                      <div style={{ fontSize: "12.5px", color: "var(--p-color-text-secondary)", marginTop: "4px" }}>
                        {c.productTitle || "Catalog Chat"} — {c.messages.length} msgs
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div style={{ background: "var(--p-color-bg-surface)", border: "1px solid var(--p-color-border)", borderRadius: "10px", padding: "16px" }}>
            {!selectedChat ? (
              <p style={{ margin: 0, fontSize: "13px", color: "var(--p-color-text-secondary)" }}>
                Select a conversation to inspect the full transcript.
              </p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <strong style={{ fontSize: "14px" }}>{selectedChat.channel} Conversation</strong>
                    {selectedChat.status === "HANDED_OFF" && (
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "4px",
                          fontSize: "11.5px",
                          fontWeight: 600,
                          padding: "2px 8px",
                          borderRadius: "999px",
                          background: "var(--p-color-bg-surface-warning)",
                          color: "var(--p-color-text-warning)",
                        }}
                      >
                        <Ticket size={12} />
                        Ticket #{selectedChat.externalTicketId || "Escalated"}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      fetcher.submit(
                        {
                          intent: "toggleConversationStatus",
                          id: selectedChat.id,
                          status: selectedChat.status === "HANDED_OFF" ? "ACTIVE" : "HANDED_OFF",
                        },
                        { method: "POST" },
                      )
                    }
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "5px",
                      padding: "6px 10px",
                      borderRadius: "6px",
                      border: "1px solid var(--p-color-border-strong)",
                      background: "var(--p-color-bg-surface)",
                      fontSize: "12px",
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    <UserCheck size={13} />
                    {selectedChat.status === "HANDED_OFF" ? "Return to AI" : "Mark Handed Off"}
                  </button>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: "8px", maxHeight: "420px", overflowY: "auto" }}>
                  {selectedChat.messages.map((m) => (
                    <div
                      key={m.id}
                      style={{
                        padding: "10px 12px",
                        borderRadius: "8px",
                        background: m.role === "USER" ? "var(--p-color-text)" : "var(--p-color-bg-surface-secondary)",
                        color: m.role === "USER" ? "var(--p-color-bg-surface)" : "var(--p-color-text)",
                        alignSelf: m.role === "USER" ? "flex-end" : "flex-start",
                        maxWidth: "85%",
                        fontSize: "13px",
                        lineHeight: 1.45,
                      }}
                    >
                      <div style={{ fontSize: "11px", opacity: 0.75, marginBottom: "3px" }}>
                        {m.role}
                        {m.toolCallsJson ? ` · Tools: ${m.toolCallsJson}` : ""}
                      </div>
                      <div>{m.content}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
        );
        return data.isGrowthPlan ? chatsContent : (
          <GrowthUpsellPreview
            featureName="Multi-Turn Shopping Agent & Helpdesk Escalations"
            roiSummary="Inspect full Web & WhatsApp agent conversations, tool calls, and escalated support tickets in real time."
            platform={data.platform}
            upgradeUrl={data.upgradeUrl}
          >
            {chatsContent}
          </GrowthUpsellPreview>
        );
      })()}
    </div>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
