# Owner Inputs Required Before Production Release

> **RELEASE BLOCKER:** Do not deploy to production or submit to the Shopify App Store while any `[OWNER: ...]` placeholder or `[LAWYER: ...]` review marker remains unresolved.

## 1. Business & Contact Placeholders (`[OWNER: ...]`)
Set these environment variables (or update `app/utils/legal.ts`) with your verified business details:

| Placeholder | Environment Variable | Where Used |
| :--- | :--- | :--- |
| `[OWNER: Legal Entity Name]` | `PRIVACY_LEGAL_NAME` | Privacy Policy, Terms of Service, DPA |
| `[OWNER: Registered Business Address]` | `PRIVACY_ADDRESS` | Privacy Policy, Terms of Service, DPA, Support |
| `[OWNER: Support Email]` | `SUPPORT_EMAIL` | Privacy Policy, Terms of Service, Support, Widget fallback |
| `[OWNER: Privacy / DPO Email]` | `PRIVACY_EMAIL` | Privacy Policy, DPA, Data Requests |
| `[OWNER: Grievance Officer Name & Contact (India DPDP)]` | `GRIEVANCE_OFFICER` | Privacy Policy, Support / Contact |
| `[OWNER: Governing Law & Jurisdiction]` | `TERMS_JURISDICTION` | Terms of Service, DPA |
| `[OWNER: Refund Period / Policy Details]` | `REFUND_PERIOD` | Terms of Service (Refund & Cancellation section) |
| `[OWNER: Pricing & Plan Details]` | — | Terms of Service / Pricing (verify final plan prices before launch) |

## 2. Legal Counsel Review Items (`[LAWYER: ...]`)
- **India DPDP Act, 2023:** Confirm Data Fiduciary / Data Processor roles, Consent Notice wording, and Grievance Officer details.
- **EU/UK GDPR:** Confirm lawful basis, international data transfer mechanisms (SCCs), and whether an EU/UK Representative or DPO is required.
- **DPA (`/dpa`):** Review liability caps, audit rights, and subprocessor notification period.
- **Terms of Service (`/terms`):** Review AI output disclaimers, limitation of liability, indemnification, and dispute resolution.
- **WhatsApp & Voice Processing:** Confirm merchant-side shopper consent notice requirements for WhatsApp messaging and voice note transcription.
