/**
 * Centralized legal and support metadata configuration.
 * Set environment variables in production to swap placeholder details
 * once lawyer-reviewed Terms of Service and Privacy Policy are ready.
 */
export const LEGAL_CONFIG = {
  companyName: process.env.LEGAL_COMPANY_NAME || "Gimik AI",
  supportEmail: process.env.LEGAL_SUPPORT_EMAIL || "",
  termsUrl: process.env.LEGAL_TERMS_URL || "/terms",
  privacyUrl: process.env.LEGAL_PRIVACY_URL || "/privacy",
} as const;
