import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SAAS_SAC_CODE,
  calculateIndianGst,
  validateGstin,
} from "../tax-invoicing.server";
import { traceAndLogLatency } from "../observability.server";

describe("tax-invoicing.server", () => {
  it("validates 15-character GSTIN format", () => {
    expect(validateGstin("03aabcu9603r1zm")).toBe("03AABCU9603R1ZM");
    expect(() => validateGstin("INVALID")).toThrow("Invalid 15-character GSTIN");
  });

  it("calculates intra-state 9% CGST + 9% SGST, inter-state 18% IGST, and 0% LUT export", () => {
    const intra = calculateIndianGst({
      baseAmountInr: 1000,
      billingCountry: "IN",
      buyerGstin: "03AABCU9603R1ZM",
    });
    expect(intra.sacCode).toBe(SAAS_SAC_CODE);
    expect(intra.taxType).toBe("INTRA_STATE_GST");
    expect(intra.cgstInr).toBe(90);
    expect(intra.sgstInr).toBe(90);
    expect(intra.totalInr).toBe(1180);

    const inter = calculateIndianGst({
      baseAmountInr: 1000,
      billingCountry: "IN",
      billingStateCode: "27",
    });
    expect(inter.taxType).toBe("INTER_STATE_IGST");
    expect(inter.igstInr).toBe(180);
    expect(inter.totalInr).toBe(1180);

    const exportLut = calculateIndianGst({
      baseAmountInr: 1000,
      billingCountry: "US",
    });
    expect(exportLut.taxType).toBe("EXPORT_UNDER_LUT");
    expect(exportLut.totalInr).toBe(1000);
  });
});

describe("observability.server", () => {
  beforeEach(() => vi.restoreAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it("emits structured Cloud Logging latency JSON", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const val = await traceAndLogLatency("gemini.ask", "t1", async () => 42);
    expect(val).toBe(42);
    const parsed = JSON.parse(logSpy.mock.calls[0][0] as string);
    expect(parsed.metricType).toBe("gimik_op_latency");
    expect(parsed.op).toBe("gemini.ask");
    expect(parsed.status).toBe("ok");
  });
});
