export const PRODUCT_NAME = "Gimik";
export const TERMS_VERSION = "2026-12-29-v1";
export const PRIVACY_VERSION = "2026-12-29-v1";
export const COOKIE_POLICY_VERSION = "2026-12-29-v1";
export const DPA_VERSION = "2026-12-29-v1";

export function getLegalConfig() {
  return {
    productName: PRODUCT_NAME,
    legalEntityName:
      process.env.PRIVACY_LEGAL_NAME || "[OWNER: Legal Entity Name]",
    registeredAddress:
      process.env.PRIVACY_ADDRESS || "[OWNER: Registered Business Address]",
    supportEmail:
      process.env.SUPPORT_EMAIL || "[OWNER: Support Email]",
    privacyEmail:
      process.env.PRIVACY_EMAIL || "[OWNER: Privacy / DPO Email]",
    grievanceOfficer:
      process.env.GRIEVANCE_OFFICER ||
      "[OWNER: Grievance Officer Name & Contact (India DPDP)]",
    jurisdiction:
      process.env.TERMS_JURISDICTION || "[OWNER: Governing Law & Jurisdiction]",
    refundPeriod:
      process.env.REFUND_PERIOD || "[OWNER: Refund Period / Policy Details]",
    termsVersion: TERMS_VERSION,
    privacyVersion: PRIVACY_VERSION,
    cookiePolicyVersion: COOKIE_POLICY_VERSION,
    dpaVersion: DPA_VERSION,
  };
}

export const LEGAL_NAV_LINKS = [
  { href: "/privacy", label: "Privacy Policy" },
  { href: "/terms", label: "Terms of Service" },
  { href: "/cookies", label: "Cookie Policy" },
  { href: "/dpa", label: "DPA" },
  { href: "/subprocessors", label: "Subprocessors" },
  { href: "/security", label: "Security" },
  { href: "/support", label: "Support & Contact" },
] as const;
