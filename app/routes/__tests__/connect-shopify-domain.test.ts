import { expect, it, vi } from "vitest";

const create = vi.fn();
vi.mock("../../db.server", () => ({ default: { tenant: { create } } }));
vi.mock("../../services/ratelimit.server", () => ({
  checkRateLimitAsync: vi.fn().mockResolvedValue({ allowed: true }),
}));

it("refuses a .myshopify.com address on standalone signup", async () => {
  const { action } = await import("../connect");
  const form = new FormData();
  form.set("storeName", "Attacker");
  form.set("storeUrl", "https://Victim.myshopify.com");
  form.set("ownerEmail", "attacker@evil.test");
  form.set("acceptTerms", "on");
  const result = await action({
    request: new Request("http://localhost/connect", { method: "POST", body: form }),
    params: {},
    context: {},
  } as never);
  expect(result).toMatchObject({ error: expect.stringMatching(/installing the app from Shopify/) });
  expect(create).not.toHaveBeenCalled();
});
