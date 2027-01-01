import { GoogleGenAI, Type, type FunctionDeclaration } from "@google/genai";
import { getCommerceAdapter } from "../adapters/registry";
import type {
  AdapterContext,
  CartCheckoutResult,
  PlatformType,
} from "../adapters/commerce.types";
import prisma from "../db.server";
import { logError } from "../utils/logger.server";
import { redactPii } from "../utils/pii-redact.server";
import { getGeminiAgentModel } from "./ai.server";
import { searchCatalogProducts } from "./catalog-search.server";
import {
  sanitizeShopperInput,
  validateModelOutput,
} from "./guardrails.server";

export interface AgentTurnInput {
  tenantId: string;
  shopId: string;
  platform: PlatformType;
  adapterContext: AdapterContext;
  conversationId?: string;
  channel?: "WEB" | "WHATSAPP" | "VOICE" | "MCP";
  externalUserId?: string;
  productId?: string;
  message: string;
  supportEmail: string;
  customInstructions?: string | null;
}

export interface AgentTurnResult {
  conversationId: string;
  reply: string;
  toolsUsed: string[];
  checkoutUrl: string | null;
  ajaxAdd?: {
    endpoint: string;
    items: Array<{ id: number; quantity: number }>;
  } | null;
  products?: unknown[];
  inputTokens: number;
  outputTokens: number;
  model: string;
  usedAi: boolean;
}

const MAX_TOOL_ROUNDS = 4;

const AGENT_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "search_catalog",
    description:
      "Search the store catalog for products matching keywords, optional max price, and stock availability.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: "Search keywords (e.g. 'waterproof trekking boots')",
        },
        maxPrice: {
          type: Type.NUMBER,
          description: "Optional maximum price filter",
        },
        inStockOnly: {
          type: Type.BOOLEAN,
          description: "Set true to return only in-stock variants",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "check_variant_availability",
    description:
      "Check live stock and price for a specific product and variant ID.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        productId: { type: Type.STRING, description: "Product ID" },
        variantId: { type: Type.STRING, description: "Variant ID" },
      },
      required: ["productId", "variantId"],
    },
  },
  {
    name: "create_or_update_cart",
    description:
      "Generate a direct pre-filled checkout/cart URL for one or more variant IDs.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        items: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              variantId: { type: Type.STRING },
              quantity: { type: Type.NUMBER },
            },
            required: ["variantId", "quantity"],
          },
        },
      },
      required: ["items"],
    },
  },
  {
    name: "check_order_status",
    description:
      "Look up a shopper's order status and tracking. Requires orderNumber AND either customerEmail or customerPhone to verify identity before returning any order details.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        orderNumber: { type: Type.STRING, description: "Order number (e.g. '#1001' or '1001')" },
        customerEmail: { type: Type.STRING, description: "Email address used on the order" },
        customerPhone: { type: Type.STRING, description: "Phone number used on the order" },
      },
      required: ["orderNumber"],
    },
  },
  {
    name: "get_store_policy",
    description:
      "Fetch the store's shipping, cash-on-delivery (COD), and return/refund policies.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        topic: {
          type: Type.STRING,
          description: "Policy topic such as 'cod', 'shipping', or 'returns'",
        },
      },
    },
  },
];

export async function executeOrderStatusLookup(params: {
  shopDomain: string;
  platform?: string;
  channel?: string;
  orderNumber: string;
  customerEmail?: string;
  customerPhone?: string;
}): Promise<{
  verified: boolean;
  orderNumber?: string;
  fulfillmentStatus?: string;
  financialStatus?: string;
  tracking?: Array<{ number?: string; url?: string; company?: string }>;
  error?: string;
}> {
  if (params.channel !== "WHATSAPP") {
    return {
      verified: false,
      error:
        "Web order lookup is disabled until email one-time code verification is enabled.",
    };
  }

  const orderNumber = params.orderNumber.trim();
  const email = params.customerEmail?.trim().toLowerCase() ?? "";
  const phoneDigits = params.customerPhone?.replace(/\D/g, "") ?? "";

  if (!email && phoneDigits.length < 6) {
    return {
      verified: false,
      error:
        "Identity verification required: please provide the email address or phone number used for this order.",
    };
  }

  if (params.platform && params.platform !== "SHOPIFY") {
    return {
      verified: false,
      error: "Live order lookup is currently supported for Shopify stores.",
    };
  }

  try {
    const { unauthenticated } = await import("../shopify.server");
    const { admin } = await unauthenticated.admin(params.shopDomain);
    const normalizedName = orderNumber.startsWith("#") ? orderNumber : `#${orderNumber}`;
    const res = await admin.graphql(
      `#graphql
      query OrderStatusLookup($query: String!) {
        orders(first: 1, query: $query) {
          nodes {
            name
            email
            phone
            displayFulfillmentStatus
            displayFinancialStatus
            fulfillments(first: 5) {
              trackingInfo(first: 5) {
                number
                url
                company
              }
            }
          }
        }
      }`,
      { variables: { query: `name:${normalizedName}` } },
    );
    const json = (await res.json()) as {
      data?: {
        orders?: {
          nodes?: Array<{
            name?: string;
            email?: string | null;
            phone?: string | null;
            displayFulfillmentStatus?: string;
            displayFinancialStatus?: string;
            fulfillments?: Array<{
              trackingInfo?: Array<{ number?: string; url?: string; company?: string }>;
            }>;
          }>;
        };
      };
    };
    const order = json.data?.orders?.nodes?.[0];
    if (!order) {
      return { verified: false, error: "Order not found." };
    }

    const orderEmail = (order.email ?? "").trim().toLowerCase();
    const orderPhoneDigits = (order.phone ?? "").replace(/\D/g, "");
    const emailMatches = Boolean(email && orderEmail && email === orderEmail);
    const phoneMatches = Boolean(
      phoneDigits.length >= 6 &&
        orderPhoneDigits &&
        (orderPhoneDigits.endsWith(phoneDigits) || phoneDigits.endsWith(orderPhoneDigits)),
    );

    if (!emailMatches && !phoneMatches) {
      return {
        verified: false,
        error: "Could not verify order ownership with the provided email or phone number.",
      };
    }

    const tracking = (order.fulfillments ?? []).flatMap((f) => f.trackingInfo ?? []);
    return {
      verified: true,
      orderNumber: order.name,
      fulfillmentStatus: order.displayFulfillmentStatus,
      financialStatus: order.displayFinancialStatus,
      tracking,
    };
  } catch (err) {
    logError("agent_order_lookup_failed", err, { shopDomain: params.shopDomain });
    return {
      verified: false,
      error: "Unable to check order status right now.",
    };
  }
}

async function executeAgentTool(
  name: string,
  args: Record<string, unknown>,
  input: AgentTurnInput,
): Promise<{
  result: unknown;
  checkoutUrl?: string;
  ajaxAdd?: CartCheckoutResult["ajaxAdd"];
  products?: unknown[];
}> {
  const adapter = getCommerceAdapter(input.platform);

  if (name === "search_catalog") {
    const items = await searchCatalogProducts({
      shopId: input.shopId,
      query: String(args.query || ""),
      maxPrice: typeof args.maxPrice === "number" ? args.maxPrice : undefined,
      inStockOnly: Boolean(args.inStockOnly),
      limit: 5,
    });
    return { result: { items }, products: items };
  }

  if (name === "check_variant_availability") {
    const res = await adapter.checkVariantAvailability(
      input.adapterContext,
      String(args.productId || input.productId || ""),
      String(args.variantId || ""),
    );
    return { result: res };
  }

  if (name === "create_or_update_cart") {
    const rawItems = Array.isArray(args.items)
      ? (args.items as Array<{ variantId?: string; quantity?: number }>)
      : [];
    const lines = rawItems
      .filter((i) => i.variantId)
      .map((i) => ({
        externalVariantId: String(i.variantId),
        quantity: typeof i.quantity === "number" ? i.quantity : 1,
      }));
    const cart = await adapter.createCartLink(input.adapterContext, lines);
    return { result: cart, checkoutUrl: cart.checkoutUrl, ajaxAdd: cart.ajaxAdd };
  }

  if (name === "check_order_status") {
    const shop = await prisma.shop.findUnique({
      where: { id: input.shopId },
      select: { shopDomain: true },
    });
    const res = await executeOrderStatusLookup({
      shopDomain: shop?.shopDomain ?? "",
      platform: input.platform,
      orderNumber: String(args.orderNumber || ""),
      customerEmail: args.customerEmail ? String(args.customerEmail) : undefined,
      customerPhone: args.customerPhone ? String(args.customerPhone) : undefined,
    });
    return { result: res };
  }

  if (name === "get_store_policy") {
    const policy = await prisma.policyContext.findUnique({
      where: { shopId: input.shopId },
      select: { shippingPolicy: true, refundPolicy: true },
    });
    return {
      result: {
        shippingPolicy: policy?.shippingPolicy ?? null,
        refundPolicy: policy?.refundPolicy ?? null,
      },
    };
  }

  return { result: { error: `Unknown tool: ${name}` } };
}

/**
 * Multi-turn transactional commerce agent with Conversation memory and
 * deterministic Gemini tool-calling.
 */
export async function runAgentTurn(
  input: AgentTurnInput,
): Promise<AgentTurnResult> {
  const agentModel = getGeminiAgentModel();
  const conversation = input.conversationId
    ? await prisma.conversation.findFirst({
        where: { id: input.conversationId, tenantId: input.tenantId },
        include: {
          messages: { orderBy: { createdAt: "desc" }, take: 6 },
        },
      })
    : null;
  if (conversation?.messages) {
    conversation.messages.reverse();
  }

  const activeConversation =
    conversation ??
    (await prisma.conversation.create({
      data: {
        tenantId: input.tenantId,
        channel: input.channel || "WEB",
        externalUserId: input.externalUserId ?? null,
        productId: input.productId ?? null,
      },
      include: { messages: true },
    }));

  if (activeConversation.status === "HANDED_OFF") {
    return {
      conversationId: activeConversation.id,
      reply: `Your conversation is with our support team. Someone will follow up shortly (or email ${input.supportEmail}).`,
      toolsUsed: [],
      checkoutUrl: null,
      inputTokens: 0,
      outputTokens: 0,
      model: agentModel,
      usedAi: false,
    };
  }

  await prisma.conversationMessage.create({
    data: {
      conversationId: activeConversation.id,
      role: "USER",
      content: redactPii(input.message),
    },
  });

  const apiKey = process.env.GEMINI_API_KEY;
  const inputCheck = sanitizeShopperInput(input.message);
  if (!inputCheck.ok) {
    const guarded = `I can only help with product questions, sizing, stock, and store policies. For other requests, please contact ${input.supportEmail}.`;
    await prisma.conversationMessage.create({
      data: {
        conversationId: activeConversation.id,
        role: "ASSISTANT",
        content: guarded,
      },
    });
    return {
      conversationId: activeConversation.id,
      reply: guarded,
      toolsUsed: [],
      checkoutUrl: null,
      inputTokens: 0,
      outputTokens: 0,
      model: agentModel,
      usedAi: false,
    };
  }

  if (!apiKey || apiKey === "your_gemini_api_key_here") {
    const fallback = `I'm unable to connect to the AI assistant right now—please reach out to ${input.supportEmail}.`;
    await prisma.conversationMessage.create({
      data: {
        conversationId: activeConversation.id,
        role: "ASSISTANT",
        content: fallback,
      },
    });
    return {
      conversationId: activeConversation.id,
      reply: fallback,
      toolsUsed: [],
      checkoutUrl: null,
      inputTokens: 0,
      outputTokens: 0,
      model: agentModel,
      usedAi: false,
    };
  }

  const ai = new GoogleGenAI({ apiKey });
  const historyText = activeConversation.messages
    .map((m) => `${m.role}: ${m.content}`)
    .join("\n")
    .slice(-3000);

  const systemInstruction = [
    "You are a helpful, concise omnichannel shopping assistant.",
    "Use the provided tools to search products, check variant stock, build cart checkout links, or check orders.",
    "Never invent prices, stock, or policies not returned by tools.",
    `If you cannot help, direct the shopper to ${input.supportEmail}.`,
    input.customInstructions
      ? `Merchant rules: ${input.customInstructions.slice(0, 500)}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  const toolsUsed: string[] = [];
  let checkoutUrl: string | null = null;
  let ajaxAdd: AgentTurnResult["ajaxAdd"] = null;
  let products: unknown[] | undefined;
  let inputTokens = 0;
  let outputTokens = 0;
  let finalReply = "";

  const contents: Array<Record<string, unknown>> = [
    {
      role: "user",
      parts: [
        {
          text: historyText
            ? `Previous conversation:\n${historyText}\n\nNew shopper message: ${input.message}`
            : input.message,
        },
      ],
    },
  ];

  let aiErrored = false;
  try {
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const response = await Promise.race([
        ai.models.generateContent({
          model: agentModel,
          contents: contents as never,
          config: {
            systemInstruction,
            temperature: 0.1,
            maxOutputTokens: 400,
            tools: [{ functionDeclarations: AGENT_TOOL_DECLARATIONS }],
          },
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("Agent Gemini request timed out after 10000ms")),
            10_000,
          );
        }),
      ]).finally(() => {
        if (timer) clearTimeout(timer);
      });

      inputTokens += response.usageMetadata?.promptTokenCount ?? 0;
      outputTokens += response.usageMetadata?.candidatesTokenCount ?? 0;

      const calls = response.functionCalls;
      if (!calls || calls.length === 0) {
        finalReply = validateModelOutput(
          (response.text || "").trim(),
          [],
          input.supportEmail,
        );
        break;
      }

      const functionResponses: Array<Record<string, unknown>> = [];
      for (const call of calls) {
        const toolName = call.name || "";
        toolsUsed.push(toolName);
        const exec = await executeAgentTool(
          toolName,
          (call.args as Record<string, unknown>) ?? {},
          input,
        );
        if (exec.checkoutUrl) {
          checkoutUrl = exec.checkoutUrl;
        }
        if (exec.ajaxAdd) {
          ajaxAdd = exec.ajaxAdd;
        }
        if (exec.products && exec.products.length > 0) {
          products = exec.products;
        }
        functionResponses.push({
          functionResponse: {
            name: toolName,
            response: exec.result,
          },
        });
      }

      contents.push({
        role: "model",
        parts: calls.map((c) => ({ functionCall: c })),
      });
      contents.push({
        role: "user",
        parts: functionResponses,
      });
    }
  } catch (err) {
    aiErrored = true;
    logError("agent_turn_failed", err, {
      tenantId: input.tenantId,
      conversationId: activeConversation.id,
    });
  }

  const usedAi = !aiErrored && Boolean(finalReply);
  if (!finalReply) {
    finalReply = input.supportEmail
      ? `Please reach out to us at ${input.supportEmail} and our team will help you right away.`
      : "Please reach out to our support team and we will help you right away.";
  }

  if (activeConversation.status === "HANDED_OFF") {
    return {
      conversationId: activeConversation.id,
      reply: input.supportEmail
        ? `Your conversation is with our support team. Someone will follow up shortly (or email ${input.supportEmail}).`
        : "Your conversation is with our support team. Someone will follow up shortly.",
      toolsUsed: [],
      checkoutUrl: null,
      inputTokens: 0,
      outputTokens: 0,
      model: agentModel,
      usedAi: false,
    };
  }

  await prisma.conversationMessage.create({
    data: {
      conversationId: activeConversation.id,
      role: "ASSISTANT",
      content: finalReply,
      toolCallsJson: toolsUsed.length ? JSON.stringify(toolsUsed) : null,
    },
  });

  return {
    conversationId: activeConversation.id,
    reply: finalReply,
    toolsUsed,
    checkoutUrl,
    ajaxAdd,
    ...(products ? { products } : {}),
    inputTokens,
    outputTokens,
    model: agentModel,
    usedAi,
  };
}
