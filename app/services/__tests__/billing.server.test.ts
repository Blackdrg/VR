import { describe, expect, it, vi } from "vitest";

vi.mock("../../db.server", () => ({ default: {} }));

import {
  FREE_MONTHLY_CAP,
  GROWTH_MONTHLY_CAP,
  PRO_MONTHLY_CAP,
  getCapForPlan,
  getManagedPricingUrl,
  getPlanEntitlements,
  resolvePlanFromName,
} from "../billing.server";

describe("billing helpers", () => {
  it("returns expected monthly caps per plan tier", () => {
    expect(getCapForPlan("FREE")).toBe(FREE_MONTHLY_CAP);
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
