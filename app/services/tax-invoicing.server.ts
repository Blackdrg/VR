const SELLER_STATE_CODE = process.env.SELLER_GST_STATE_CODE ?? "03";
const GSTIN_REGEX =
  /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
export const SAAS_SAC_CODE = "998314";

export interface GstBreakdown {
  sacCode: string;
  taxableValueInr: number;
  cgstInr: number;
  sgstInr: number;
  igstInr: number;
  totalInr: number;
  taxType: "INTRA_STATE_GST" | "INTER_STATE_IGST" | "EXPORT_UNDER_LUT";
  buyerGstin?: string;
  lutNote?: string;
}

export function validateGstin(gstin?: string | null): string | undefined {
  if (!gstin) return undefined;
  const cleaned = gstin.trim().toUpperCase();
  if (!GSTIN_REGEX.test(cleaned)) {
    throw new Error("Invalid 15-character GSTIN format.");
  }
  return cleaned;
}

/**
 * Computes GST line items (SAC 998314 @ 18% GST) for Razorpay subscription
 * invoices: 9% CGST + 9% SGST intra-state, 18% IGST inter-state, or 0%
 * Export of Services under LUT for non-IN merchants.
 */
export function calculateIndianGst(params: {
  baseAmountInr: number;
  billingCountry: string;
  billingStateCode?: string;
  buyerGstin?: string | null;
}): GstBreakdown {
  const validGstin = validateGstin(params.buyerGstin);

  if (params.billingCountry.toUpperCase() !== "IN") {
    return {
      sacCode: SAAS_SAC_CODE,
      taxableValueInr: params.baseAmountInr,
      cgstInr: 0,
      sgstInr: 0,
      igstInr: 0,
      totalInr: params.baseAmountInr,
      taxType: "EXPORT_UNDER_LUT",
      lutNote: `Supply meant for export under LUT (${process.env.SELLER_LUT_ARN ?? "ARN pending"}) without payment of IGST.`,
    };
  }

  const buyerState = validGstin
    ? validGstin.slice(0, 2)
    : params.billingStateCode;
  const gstTotal = Math.round(params.baseAmountInr * 0.18 * 100) / 100;

  if (buyerState && buyerState === SELLER_STATE_CODE) {
    const half = Math.round((gstTotal / 2) * 100) / 100;
    return {
      sacCode: SAAS_SAC_CODE,
      taxableValueInr: params.baseAmountInr,
      cgstInr: half,
      sgstInr: half,
      igstInr: 0,
      totalInr: params.baseAmountInr + gstTotal,
      taxType: "INTRA_STATE_GST",
      buyerGstin: validGstin,
    };
  }

  return {
    sacCode: SAAS_SAC_CODE,
    taxableValueInr: params.baseAmountInr,
    cgstInr: 0,
    sgstInr: 0,
    igstInr: gstTotal,
    totalInr: params.baseAmountInr + gstTotal,
    taxType: "INTER_STATE_IGST",
    buyerGstin: validGstin,
  };
}

/**
 * Creates a Stripe Checkout Session with automated global VAT/Sales Tax
 * and B2B Tax ID collection enabled.
 */
export async function createGlobalStripeCheckout(params: {
  tenantId: string;
  stripePriceId: string;
  customerEmail: string;
  successUrl: string;
  cancelUrl: string;
}) {
  const secretKey = process.env.STRIPE_SECRET_KEY || "";
  if (!secretKey) {
    throw new Error("STRIPE_SECRET_KEY is not configured.");
  }

  const form = new URLSearchParams();
  form.set("mode", "subscription");
  form.set("customer_email", params.customerEmail);
  form.set("line_items[0][price]", params.stripePriceId);
  form.set("line_items[0][quantity]", "1");
  form.set("automatic_tax[enabled]", "true");
  form.set("tax_id_collection[enabled]", "true");
  form.set("billing_address_collection", "required");
  form.set("subscription_data[trial_period_days]", "14");
  form.set("subscription_data[metadata][tenantId]", params.tenantId);
  form.set("success_url", params.successUrl);
  form.set("cancel_url", params.cancelUrl);

  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: form.toString(),
  });
  const data = (await res.json()) as {
    id?: string;
    url?: string;
    error?: { message?: string };
  };
  if (!res.ok || !data.url || !data.id) {
    throw new Error(
      data.error?.message || `Stripe Tax Checkout failed (${res.status})`,
    );
  }
  return { id: data.id, url: data.url };
}
