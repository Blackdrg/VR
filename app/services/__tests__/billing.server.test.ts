import { describe, expect, it, vi } from "vitest";

vi.mock("../../db.server", () => ({ default: {} }));

import {
  GROWTH_MONTHLY_CAP,
  PLAN_DETAILS,
  PRO_MONTHLY_CAP,
  SAAS_PLAN_DETAILS,
  getCapForPlan,
  getManagedPricingUrl,
  getPlanEntitlements,
  resolvePlanFromName,
} from "../billing.server";

describe("billing helpers", () => {
  it("does not offer a FREE tier in public or SaaS plan definitions", () => {
    expect("FREE" in SAAS_PLAN_DETAILS).toBe(false);
    expect("FREE" in PLAN_DETAILS).toBe(false);
    expect(Object.keys(SAAS_PLAN_DETAILS)).toEqual(["PRO", "GROWTH"]);
    expect(Object.keys(PLAN_DETAILS)).toEqual(["PRO", "GROWTH"]);
    expect(SAAS_PLAN_DETAILS.PRO.priceLabel).toContain("$29");
    expect(SAAS_PLAN_DETAILS.GROWTH.priceLabel).toContain("$49");
  });

  it("returns expected monthly caps per plan tier and 0 for legacy FREE/PAUSED", () => {
    expect(getCapForPlan("FREE")).toBe(0);
    expect(getCapForPlan("PAUSED")).toBe(0);
    expect(getCapForPlan("PRO")).toBe(PRO_MONTHLY_CAP);
    expect(getCapForPlan("GROWTH")).toBe(GROWTH_MONTHLY_CAP);
  });

  it("resolves plan tier from Shopify subscription names", () => {
    expect(resolvePlanFromName("Growth Plan ($49/mo)")).toBe("GROWTH");
    expect(resolvePlanFromName("Pro Plan ($29/mo)")).toBe("PRO");
    expect(resolvePlanFromName(undefined)).toBe("PRO");
  });

  it("builds the Shopify Managed Pricing URL", () => {
    const url = getManagedPricingUrl("my-cool-shop.myshopify.com");
    expect(url).toContain("https://admin.shopify.com/store/my-cool-shop/charges/");
    expect(url.endsWith("/pricing_plans")).toBe(true);
  });

  it("enforces plan entitlements per tier", () => {
    expect(getPlanEntitlements("FREE")).toEqual({
      canPinAnswers: false,
      canCustomInstructions: false,
      canMetafieldsAndPages: false,
      canMultiLanguage: false,
      canAtcAttribution: false,
      canWeeklyDigest: false,
    });

    expect(getPlanEntitlements("PRO")).toEqual({
      canPinAnswers: true,
      canCustomInstructions: true,
      canMetafieldsAndPages: false,
      canMultiLanguage: false,
      canAtcAttribution: false,
      canWeeklyDigest: false,
    });

    expect(getPlanEntitlements("GROWTH")).toEqual({
      canPinAnswers: true,
      canCustomInstructions: true,
      canMetafieldsAndPages: true,
      canMultiLanguage: true,
      canAtcAttribution: true,
      canWeeklyDigest: true,
    });
  });
});
