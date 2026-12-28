import { describe, expect, it, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
}));

vi.mock("../../db.server", () => ({
  default: {
    widgetConfig: { findUnique: mocks.findUnique },
  },
}));

import { isWidgetDisabledForShop } from "../../utils/widget-enabled.server";

describe("isWidgetDisabledForShop", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns true when inline widgetConfig.isEnabled is false", async () => {
    expect(
      await isWidgetDisabledForShop({ id: "s1", widgetConfig: { isEnabled: false } }),
    ).toBe(true);
    expect(mocks.findUnique).not.toHaveBeenCalled();
  });

  it("queries widgetConfig when not preloaded and returns true when disabled", async () => {
    mocks.findUnique.mockResolvedValue({ isEnabled: false });
    expect(await isWidgetDisabledForShop({ id: "s1" })).toBe(true);
  });

  it("returns false when widgetConfig is enabled or missing", async () => {
    mocks.findUnique.mockResolvedValue({ isEnabled: true });
    expect(await isWidgetDisabledForShop({ id: "s1" })).toBe(false);
    mocks.findUnique.mockResolvedValue(null);
    expect(await isWidgetDisabledForShop({ id: "s1" })).toBe(false);
  });
});
