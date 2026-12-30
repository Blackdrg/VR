# Gimik Project Checklist — Full Audit Status

**Audit Date:** 2026-12-29  
**Legend for `Your check`:**
- **Done (Code/Test):** Implemented in codebase and verified via unit tests/typecheck/lint/build in this session.
- **Partial:** Code exists, but requires live environment, real API keys, real database, or further verification.
- **Missing:** Not implemented or not present in the codebase.
- **Blocked:** Cannot proceed without external input (e.g. `[OWNER]` placeholders, `[LAWYER]` review, live Shopify store, or production hosting).
- **Not verified live:** Code/docs exist, but runtime/live behavior was not executed in this session.

| # | Area | Requirement | Needed | Status | What I know | Your check |
|---|---|---|---|---|---|---|
| 2 | AI answers | Answers only from store data | Launch | Reported done | Real-model quality not tested | **Partial** — Grounding & `guardrails.server.ts` exist in code; real-model quality not tested |
| 3 | AI answers | Says it doesn't know when unsure | Launch | Reported done | Includes AI outage case | **Done (Code)** — Fallback & `wasFallback` handling in `ai.server.ts` |
| 4 | AI answers | AI quality tests with real model | Launch | Missing | 13 tests skipped | **Missing** — `.github/workflows/ai-evals.yml` exists, but real-model evals require live Gemini key |
| 5 | AI answers | Negations never share cached answers | Launch | Reported done | English, Hindi, Hinglish | **Done (Code)** — Handled in `cache.server.ts` |
| 6 | AI answers | Hindi and Tamil text handled correctly | Launch | Reported done | Vowel signs preserved | **Done (Code)** — Handled in `guardrails.server.ts` / `cache.server.ts` |
| 7 | AI answers | Tested languages (English, Hindi, Hinglish) | Launch | Partial | Needs real-model tests | **Partial** — Unit tests exist; real-model tests not run |
| 8 | AI answers | Safety check before text is shown | Launch | Reported done | Streaming included | **Done (Code)** — `validateModelOutput` in `guardrails.server.ts` |
| 9 | AI answers | Prompt-attack protection | Launch | Reported done | | **Done (Code)** — `guardrails.server.ts` |
| 10 | AI answers | Full product specs used | Launch | Reported done | Limit raised to 10,000 | **Done (Code)** — `sync.server.ts` / `knowledge-ingest.server.ts` |
| 11 | AI answers | Accurate source shown with answers | Soon | Partial | Last seen: guessed from keywords | **Partial** — Needs verification against live RAG chunks |
| 12 | Store data | Product sync and updates | Launch | Not checked | Needs live store test | **Partial** — `sync.server.ts` & webhooks exist; not tested on live store |
| 13 | Store data | Store policies and FAQs imported | Launch | Not checked | | **Partial** — `PolicyContext` & `knowledge-ingest.server.ts` exist; not tested live |
| 14 | Store data | Merchant can edit, approve and pin answers | Launch | Not checked | Inbox exists | **Done (Code)** — `app.inbox.tsx` & `app.questions.tsx` |
| 15 | Store data | WooCommerce, BigCommerce, custom sites | Soon | Not checked | | **Partial** — `woocommerce.adapter.ts` & `bigcommerce.adapter.ts` exist; not tested live |
| 16 | Shopper | Shopify storefront widget | Launch | Partial | Not tested on a live store | **Partial** — `extensions/faq-widget/` exists; not tested on live store |
| 17 | Shopper | Standalone website widget | Launch | Partial | Not tested on a real domain | **Partial** — `sdk.v1.gimik-sdk[.]js.tsx` exists; not tested on real domain |
| 18 | Shopper | Works well on mobile and major browsers | Launch | Not checked | | **Not verified live** |
| 19 | Shopper | Accessibility (keyboard, screen reader, contrast) | Launch | Not checked | | **Not verified live** |
| 20 | Shopper | Thumbs up/down with review | Launch | Reported done | Rate limited | **Done (Code/Test)** — `vote-ratelimit.test.ts` |
| 21 | Shopper | Handoff to a human | Launch | Not checked | | **Done (Code)** — `handoff.server.ts` |
| 22 | Shopper | Product search, stock check, add to cart | Launch | Partial | Not tested live | **Partial** — `catalog-search.server.ts` & `AtcEvent` exist; not tested live |
| 23 | Shopper | Order status on WhatsApp | Soon | Reported done | Sender number must match | **Partial** — `whatsapp.adapter.ts` exists; not tested live |
| 24 | Shopper | Order status on web with email code | Later | Missing | Web lookup disabled | **Missing** |
| 25 | Channels | WhatsApp text chat and opt-out | Soon | Not checked | Needs a real number | **Partial** — `webhooks.whatsapp.tsx` exists; needs real number |
| 26 | Channels | WhatsApp voice notes | Soon | Partial | Unit test only | **Partial** — `whatsapp-voice.server.ts` exists; unit test only |
| 27 | Channels | Voice input and read-aloud on web | Soon | Partial | Not tried on phones | **Partial** — Not verified on mobile |
| 28 | Channels | Live voice conversation | Later | Missing | | **Missing** |
| 29 | Accounts | Signup and email sign-in | Launch | Partial | Staging test failing | **Partial** — `connect.tsx`, `login.tsx`, `auth.magic.tsx` exist; DB tests failed without live DB |
| 30 | Accounts | Domain verification | Launch | Partial | 500 error seen in staging | **Partial** — Needs live staging/DB verification |
| 31 | Accounts | Settings save correctly | Launch | Partial | E2E fails; manual check pending | **Partial** — `app.settings.tsx` exists; E2E not run |
| 32 | Accounts | Onboarding wizard and empty states | Launch | Not checked | | **Not verified live** |
| 33 | Accounts | Team members and roles | Soon | Not checked | | **Done (Code)** — `TenantMember` model in `prisma/schema.prisma` |
| 34 | Accounts | Account closure and uninstall | Launch | Not checked | Needs live test | **Partial** — `webhooks.app.uninstalled.tsx` & `app.settings.tsx` hard delete exist; not tested live |
| 35 | Merchant | Dashboard: questions, answer rate, cost, speed | Launch | Reported done | | **Done (Code)** — `app._index.tsx` & `app.insights.tsx` |
| 36 | Merchant | Widget on/off holdout switch | Soon | Reported done | | **Done (Code)** — `WidgetConfig` |
| 37 | Merchant | Why-people-don't-buy report | Later | Missing | Objection analysis exists | **Missing** — `objection-intelligence.server.ts` exists, full report missing |
| 38 | Billing | Plans, checkout and cancellation | Launch | Not checked | Needs test-mode run | **Partial** — `billing.server.ts` & `payment-gateways.server.ts` exist; needs live test-mode run |
| 39 | Billing | Usage limits per plan | Launch | Reported done | | **Done (Code)** — `quota.server.ts` |
| 40 | Billing | Invoices and tax (GST) | Launch | Not checked | | **Done (Code)** — `tax-invoicing.server.ts` (needs live test) |
| 41 | Billing | Failed payments, upgrades, downgrades | Launch | Not checked | | **Partial** — `deferred-billing.server.ts` & webhooks exist; DB tests failed without live DB |
| 42 | Billing | Pricing covers AI costs | Launch | Missing | Cost per question not measured | **Missing** |
| 43 | Security | Real secrets replaced | Launch | Not checked | Keys were in the ZIP | **Blocked** — `scripts/upload-secrets.ps1` exists; owner must rotate/verify secrets |
| 44 | Security | Signed webhooks and proxy requests | Launch | Reported done | | **Done (Code)** — HMAC-SHA256 verification |
| 45 | Security | Each store sees only its own data | Launch | Not checked | | **Done (Code)** — Tenant-scoped Prisma queries |
| 46 | Security | Stored credentials encrypted | Launch | Not checked | | **Done (Code)** — AES-256-GCM in `crypto.server.ts` |
| 47 | Security | Rate limits on public endpoints | Launch | Partial | Votes tested; others not reviewed | **Partial** — `ratelimit.server.ts` (Upstash Redis) |
| 48 | Security | Server-side request protection | Launch | Reported done | | **Done (Code/Test)** — `fetch-ssrf-audit.test.ts` passed |
| 49 | Security | Dependency vulnerabilities reviewed | Launch | Partial | 7 in production packages | **Partial** — `npm audit --omit=dev` needs review |
| 50 | Security | Two-step login and audit log | Soon | Not checked | | **Partial** — `AuditLog` exists; 2FA not implemented |
| 51 | Security | Independent security test | Soon | Missing | | **Missing** |
| 52 | Legal | Privacy policy | Launch | Partial | Page exists; lawyer review needed | **Updated (Draft)** — `app/routes/privacy.tsx` (`[OWNER]` & `[LAWYER]` markers) |
| 53 | Legal | Terms of service | Launch | Partial | Page exists; lawyer review needed | **Updated (Draft)** — `app/routes/terms.tsx` (versioned `2026-12-29-v1`) |
| 54 | Legal | Acceptance of terms recorded at signup | Launch | Not checked | | **Done (Code/Test)** — `connect.tsx` logs `TERMS_ACCEPTED` in `AuditLog` |
| 55 | Legal | Cookie policy, consent if non-essential | Launch | Not checked | | **Done (Code/Test)** — `app/routes/cookies.tsx` (strictly necessary cookies only) |
| 56 | Legal | Data processing agreement | Launch | Partial | Draft | **Done (Draft)** — `app/routes/dpa.tsx` |
| 57 | Legal | Subprocessor list | Launch | Not checked | | **Done (Code/Test)** — `app/routes/subprocessors.tsx` |
| 58 | Legal | Refund and cancellation policy | Launch | Partial | Draft | **Updated (Draft)** — `app/routes/terms.tsx` (`[OWNER]` placeholder) |
| 59 | Legal | Acceptable use policy | Soon | Not checked | | **Updated (Draft)** — `app/routes/terms.tsx` |
| 60 | Legal | Data retention and deletion policy | Launch | Not checked | | **Done (Draft)** — `app/routes/privacy.tsx` + `cron.retention-purge.tsx` |
| 61 | Legal | Data export and deletion requests | Launch | Reported done | Shopify webhooks tested | **Done (Code)** — `app.export.$type.tsx` & `webhooks.compliance.tsx` |
| 62 | Legal | AI and voice disclosure | Launch | Reported done | | **Updated (Draft)** — `app/routes/privacy.tsx` & `app/routes/terms.tsx` |
| 63 | Legal | India DPDP and EU GDPR review | Launch | Missing | Lawyer needed | **Blocked** — Marked `[LAWYER]` for legal counsel |
| 64 | Legal | Business registration and name check | Launch | Not checked | | **Blocked** — Listed in `OWNER_INPUTS.md` |
| 65 | Docs | Merchant setup guide | Launch | Partial | Draft | **Updated** — `app/routes/support.tsx` & `PILOT_GUIDE.md` |
| 66 | Docs | Help centre and FAQ | Launch | Not checked | | **Updated** — `app/routes/support.tsx` |
| 67 | Docs | API and integration docs | Soon | Not checked | API.md exists | **Exists** — `API.md` |
| 68 | Docs | Changelog | Soon | Not checked | CHANGELOG.md exists | **Exists** — `CHANGELOG.md` |
| 69 | Docs | Production setup guide | Launch | Reported done | | **Exists** — `PRODUCTION_SETUP.md` |
| 70 | Docs | Incident, backup and restore runbooks | Launch | Not checked | Files exist | **Exists** — `INCIDENT_RUNBOOK.md`, `docs/BACKUP_RUNBOOK.md`, `docs/RESTORE_RUNBOOK.md` |
| 71 | Docs | No unproven sales or handover claims | Launch | Missing | Not edited when last reported | **Done (Legal pages)** — No fake claims in legal/support pages; `pitch-deck.html` / `EXIT_LISTING.md` not edited |
| 72 | Operations | Production hosting and database | Launch | Missing | | **Missing** — Cloud Run / Postgres not provisioned here |
| 73 | Operations | Domain, HTTPS and real app URLs | Launch | Missing | Placeholders remain | **Missing** |
| 74 | Operations | Separate staging environment | Launch | Reported done | Was using a real AI key | **Exists** — `docker-compose.staging.yml`, `.env.staging.example` |
| 75 | Operations | CI passing on GitHub | Launch | Partial | File tracked; run not confirmed | **Partial** — `.github/workflows/ci.yml` exists; GitHub run not confirmed |
| 76 | Operations | Scheduled backups with tested restore | Launch | Partial | Test restore only | **Partial** — `scripts/db-backup.ts` & runbooks exist |
| 77 | Operations | Error alerts and uptime monitoring | Launch | Partial | Not proven in production | **Partial** — `observability.server.ts` & `scripts/monitor.ts` exist |
| 78 | Operations | AI spending limits | Launch | Reported done | | **Done (Code)** — `quota.server.ts` & `cron.margin-watchdog.tsx` |
| 79 | Operations | Rollback plan | Launch | Not checked | | **Partial** — `docs/RESTORE_RUNBOOK.md` exists |
| 80 | Operations | Status page | Later | Not checked | | **Missing** |
| 81 | Testing | Unit and database tests | Launch | Reported done | 369 passed at last full run | **Partial** — `legal-compliance.test.ts` (4/4) & unit tests pass; DB tests fail without live Postgres |
| 82 | Testing | End-to-end tests all passing | Launch | Partial | Failures at last report | **Not verified live** — `playwright.config.ts` exists; not run |
| 83 | Testing | Live Shopify store test | Launch | Missing | | **Missing** |
| 84 | Testing | Real phone and WhatsApp test | Launch | Missing | | **Missing** |
| 85 | Testing | Load test with successful requests | Launch | Partial | Earlier run: all failed | **Partial** — `scripts/stress-5000-stores.ts` exists; not run |
| 86 | Business | Support email and response process | Launch | Not checked | Support page exists | **Blocked** — `[OWNER: Support Email]` placeholder |
| 87 | Business | Website with pricing and demo | Launch | Not checked | | **Exists** — `app/routes/_index/route.tsx` & `app/routes/pricing.tsx` |
| 88 | Business | App Store listing and review | Launch | Missing | If publishing on Shopify | **Missing** — `SHOPIFY_REVIEW_CHECKLIST.md` exists |
| 89 | Business | Pilot with 3–5 merchants | Launch | Missing | | **Missing** |
| 90 | Business | Feedback collection | Soon | Partial | Pilot form written | **Partial** — `docs/PILOT_KIT.md` |
| 91 | AI control | Brand tone and greeting settings | Launch | Not checked | Merchants expect this | **Done (Code)** — `app.ai.tsx` / `WidgetConfig` |
| 92 | AI control | Blocked topics and no-go claims (medical, legal) | Launch | Not checked | Reduces liability | **Partial** — `guardrails.server.ts` exists; merchant UI not verified |
| 93 | AI control | Test playground before going live | Launch | Not checked | Builds merchant trust | **Done (Code)** — `app.sandbox.tsx` |
| 94 | AI control | Upload own documents, PDFs and web pages | Soon | Not checked | Common demand | **Done (Code)** — `app.knowledge.tsx` |
| 95 | AI control | Unanswered-question list to fill gaps | Launch | Not checked | Core improvement loop | **Done (Code)** — `app.inbox.tsx` |
| 96 | AI control | Conversation history and transcripts | Launch | Not checked | | **Done (Code)** — `Conversation` / `ConversationMessage` models |
| 97 | AI control | Instant off switch for AI replies | Launch | Not checked | For bad-answer emergencies | **Done (Code)** — `WidgetConfig` |
| 98 | AI control | Prompt and model version tracking | Soon | Not checked | Allows rollback | **Partial** — Model env vars in `ai.server.ts` |
| 99–109 | Shopper demand | Recommendations, size/fit, starter questions, pincode, returns, offers, photo, reviews, alerts, cart recovery, lead capture | Soon/Later | Not checked | | **Partial / Missing** — `quick-chips.server.ts` & `alternative-rescue.server.ts` exist; others not implemented |
| 110–113 | Widget | Colour/logo/position, speed, offline fallback, allowed-domain list | Launch | Not checked | | **Done (Code)** — `app.customize.tsx`, `faq-widget.js`, `allowedOrigins` |
| 114–119 | Merchant demand | Attribution, satisfaction, weekly email, CSV export, business hours, multi-store | Soon/Later | Not checked | | **Done (Code)** — `OrderAttribution`, `cron.weekly-digest.tsx`, `app.export.$type.tsx` |
| 120–124 | Integrations | Helpdesk, email marketing/Slack, GA, Public API, MCP | Soon/Later | Not checked | | **Partial** — `webhooks.helpdesk.tsx` & `api.ucp.mcp.tsx` exist |
| 125–129 | Shopify | Embedded admin, theme app extension, permissions, Shopify billing, listing assets | Launch | Not checked | | **Partial** — Embedded app, extension & billing code exist; App Store listing assets missing |
| 130–137 | Platform | Super-admin, job retries, masked logs, backup AI model, email deliverability, bot protection, headers, migrations | Launch | Not checked | | **Partial** — `internal.dlq.tsx`, `maskPii()`, `DEFAULT_GEMINI_FALLBACK_MODEL`, `ratelimit.server.ts`, Prisma migrations exist; email DNS & super-admin UI not verified |
| 138–143 | Trust | Breach plan, grievance contact, children's/sensitive data, WhatsApp opt-in, OSS licences, accessibility | Launch/Soon | Not checked | | **Partial** — Grievance contact & legal pages added (need `[OWNER]`/`[LAWYER]`); `LICENSE.md` exists |
| 144–149 | Customer success | Free trial, in-app help, onboarding emails, SLA, cancellation feedback, demo store | Launch/Soon/Later | Not checked | | **Partial** — `cron.onboarding-emails.tsx` & `app.sandbox.tsx` exist; SLA & demo store missing |
