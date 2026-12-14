import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  queryRaw: vi.fn(),
  runWeeklyDigests: vi.fn(),
  buildObjectionReport: vi.fn(),
  storeConnectionFindUnique: vi.fn(),
  productContextUpsert: vi.fn(),
  invalidateProductCache: vi.fn(),
  tenantFindUnique: vi.fn(),
  runAgentTurn: vi.fn(),
  verifyWhatsAppSignature: vi.fn(),
  parseWhatsAppWebhook: vi.fn(),
  sendReply: vi.fn(),
}));

vi.mock("../../db.server", () => ({
  default: {
    $queryRaw: mocks.queryRaw,
    storeConnection: { findUnique: mocks.storeConnectionFindUnique },
    productContext: { upsert: mocks.productContextUpsert },
    tenant: { findUnique: mocks.tenantFindUnique },
  },
}));
vi.mock("../../services/digest.server", () => ({
  runWeeklyDigests: mocks.runWeeklyDigests,
}));
vi.mock("../../services/objection-intelligence.server", () => ({
  buildObjectionReport: mocks.buildObjectionReport,
}));
vi.mock("../../services/cache.server", () => ({
  invalidateProductCache: mocks.invalidateProductCache,
  purgeExpiredCache: vi.fn().mockResolvedValue({ count: 0 }),
}));
vi.mock("../../services/agent.server", () => ({
  runAgentTurn: mocks.runAgentTurn,
}));
vi.mock("../../services/quota.server", () => ({
  resolveExecutionMode: vi.fn().mockResolvedValue({ mode: "FULL_AI", remaining: 100 }),
  refundExecutionCredits: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../channels/whatsapp.adapter", () => ({
  verifyWhatsAppSignature: mocks.verifyWhatsAppSignature,
  parseWhatsAppWebhook: mocks.parseWhatsAppWebhook,
  handleInboundCompliance: vi.fn().mockResolvedValue({ allowAgent: true }),
  WhatsAppChannelAdapter: class {
    sendReply = mocks.sendReply;
  },
}));

import { loader as healthLoader } from "../health";
import { action as weeklyCronAction } from "../cron.weekly-digest";
import { action as objectionCronAction } from "../cron.objection-digest";
import { action as wooWebhookAction } from "../webhooks.woocommerce";
import {
  action as waWebhookAction,
  loader as waWebhookLoader,
} from "../webhooks.whatsapp";

describe("health route", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 200 ok when database responds", async () => {
    mocks.queryRaw.mockResolvedValue([1]);
    const res = await healthLoader();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("returns 503 when database fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.queryRaw.mockRejectedValue(new Error("DB down"));
    const res = await healthLoader();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false });
  });
});

describe("cron endpoints", () => {
  const origSecret = process.env.CRON_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "super-secret-cron-token";
  });

  afterEach(() => {
    if (origSecret !== undefined) process.env.CRON_SECRET = origSecret;
    else delete process.env.CRON_SECRET;
  });

  it("rejects non-POST with 405 and bad bearer token with 401", async () => {
    const getReq = new Request("https://app.example.com/cron/weekly-digest", {
      method: "GET",
    });
    const getRes = await weeklyCronAction({
      request: getReq,
      params: {},
      context: {},
      url: new URL(getReq.url),
      pattern: "/cron/weekly-digest",
    });
    expect(getRes.status).toBe(405);

    const badAuthReq = new Request(
      "https://app.example.com/cron/objection-digest",
      {
        method: "POST",
        headers: { Authorization: "Bearer wrong" },
      },
    );
    const badAuthRes = await objectionCronAction({
      request: badAuthReq,
      params: {},
      context: {},
      url: new URL(badAuthReq.url),
      pattern: "/cron/objection-digest",
    });
    expect(badAuthRes.status).toBe(401);
  });

  it("runs weekly digest and objection report with valid Bearer token", async () => {
    mocks.runWeeklyDigests.mockResolvedValue({ processed: 2, sent: 1, digests: [] });
    mocks.buildObjectionReport.mockResolvedValue({
      analyzedQuestions: 10,
      clusters: [],
    });

    const weeklyReq = new Request("https://app.example.com/cron/weekly-digest", {
      method: "POST",
      headers: { Authorization: "Bearer super-secret-cron-token" },
    });
    const weeklyRes = await weeklyCronAction({
      request: weeklyReq,
      params: {},
      context: {},
      url: new URL(weeklyReq.url),
      pattern: "/cron/weekly-digest",
    });
    expect(weeklyRes.status).toBe(200);
    expect(mocks.runWeeklyDigests).toHaveBeenCalledTimes(1);

    const objReq = new Request("https://app.example.com/cron/objection-digest", {
      method: "POST",
      headers: { Authorization: "Bearer super-secret-cron-token" },
    });
    const objRes = await objectionCronAction({
      request: objReq,
      params: {},
      context: {},
      url: new URL(objReq.url),
      pattern: "/cron/objection-digest",
    });
    expect(objRes.status).toBe(200);
    expect(mocks.buildObjectionReport).toHaveBeenCalledTimes(1);
  });
});

describe("webhooks.woocommerce", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 400 when storeId is missing", async () => {
    const req = new Request("https://app.example.com/webhooks/woocommerce", {
      method: "POST",
    });
    const res = await wooWebhookAction({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/webhooks/woocommerce",
    });
    expect(res.status).toBe(400);
  });

  it("returns 401 on invalid WooCommerce HMAC signature", async () => {
    mocks.storeConnectionFindUnique.mockResolvedValue({
      webhookSecret: "wc_secret",
      tenant: { shop: { id: "s1" } },
    });
    const req = new Request(
      "https://app.example.com/webhooks/woocommerce?storeId=woo.example.com",
      {
        method: "POST",
        headers: { "x-wc-webhook-signature": "invalid" },
        body: JSON.stringify({ id: 101, name: "Mug" }),
      },
    );
    const res = await wooWebhookAction({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/webhooks/woocommerce",
    });
    expect(res.status).toBe(401);
  });

  it("upserts productContext and invalidates cache on valid WooCommerce webhook", async () => {
    const secret = "wc_secret_123";
    const payload = JSON.stringify({
      id: 101,
      name: "Ceramic Mug",
      description: "<p>Handmade</p>",
      price: "24.00",
      stock_status: "instock",
      tags: [{ name: "kitchen" }],
    });
    const sig = crypto
      .createHmac("sha256", secret)
      .update(payload, "utf8")
      .digest("base64");

    mocks.storeConnectionFindUnique.mockResolvedValue({
      webhookSecret: secret,
      tenant: { shop: { id: "s1" } },
    });

    const req = new Request(
      "https://app.example.com/webhooks/woocommerce?storeId=woo.example.com",
      {
        method: "POST",
        headers: { "x-wc-webhook-signature": sig },
        body: payload,
      },
    );
    const res = await wooWebhookAction({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/webhooks/woocommerce",
    });
    expect(res.status).toBe(200);
    expect(mocks.productContextUpsert).toHaveBeenCalledTimes(1);
    expect(mocks.invalidateProductCache).toHaveBeenCalledWith("s1", "101");
  });
});

describe("webhooks.whatsapp", () => {
  const origVerify = process.env.WHATSAPP_VERIFY_TOKEN;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.WHATSAPP_VERIFY_TOKEN = "wa_verify_123";
  });

  afterEach(() => {
    if (origVerify !== undefined) process.env.WHATSAPP_VERIFY_TOKEN = origVerify;
    else delete process.env.WHATSAPP_VERIFY_TOKEN;
  });

  it("verifies WhatsApp GET challenge and rejects bad token", async () => {
    const okReq = new Request(
      "https://app.example.com/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wa_verify_123&hub.challenge=999",
    );
    const okRes = await waWebhookLoader({
      request: okReq,
      params: {},
      context: {},
      url: new URL(okReq.url),
      pattern: "/webhooks/whatsapp",
    });
    expect(okRes.status).toBe(200);
    expect(await okRes.text()).toBe("999");

    const badReq = new Request(
      "https://app.example.com/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=999",
    );
    const badRes = await waWebhookLoader({
      request: badReq,
      params: {},
      context: {},
      url: new URL(badReq.url),
      pattern: "/webhooks/whatsapp",
    });
    expect(badRes.status).toBe(403);
  });

  it("processes inbound WhatsApp message and sends agent reply", async () => {
    mocks.verifyWhatsAppSignature.mockReturnValue(true);
    mocks.parseWhatsAppWebhook.mockReturnValue([
      {
        externalUserId: "15551234567",
        text: "Do you have size L?",
        metadata: { phoneNumberId: "pn_1" },
      },
    ]);
    mocks.tenantFindUnique.mockResolvedValue({
      id: "t1",
      planTier: "GROWTH",
      supportEmail: "help@shop.com",
      shop: {
        id: "s1",
        shopDomain: "shop.myshopify.com",
        widgetConfig: { customInstructions: null },
      },
    });
    mocks.runAgentTurn.mockResolvedValue({
      conversationId: "c1",
      reply: "Yes, size L is available!",
      checkoutUrl: "https://shop.myshopify.com/cart/1:1",
    });
    mocks.sendReply.mockResolvedValue(undefined);

    const req = new Request(
      "https://app.example.com/webhooks/whatsapp?key=pk_live_1",
      {
        method: "POST",
        body: JSON.stringify({ entry: [] }),
      },
    );
    const res = await waWebhookAction({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/webhooks/whatsapp",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, processed: 1 });
    expect(mocks.sendReply).toHaveBeenCalledWith(
      "15551234567",
      {
        text: "Yes, size L is available!",
        checkoutUrl: "https://shop.myshopify.com/cart/1:1",
      },
      {},
    );

    // PRO tenants are skipped cleanly with 200
    mocks.tenantFindUnique.mockResolvedValueOnce({
      id: "t_pro",
      planTier: "PRO",
      shop: { id: "s_pro", shopDomain: "pro.myshopify.com", widgetConfig: null },
    });
    const proRes = await waWebhookAction({
      request: new Request("https://app.example.com/webhooks/whatsapp?key=pk_live_pro", {
        method: "POST",
        body: JSON.stringify({ entry: [] }),
      }),
      params: {},
      context: {},
      url: new URL("https://app.example.com/webhooks/whatsapp?key=pk_live_pro"),
      pattern: "/webhooks/whatsapp",
    });
    expect(proRes.status).toBe(200);
    expect(await proRes.json()).toEqual({
      ok: true,
      skipped: "growth_plan_required",
    });
  });
});
