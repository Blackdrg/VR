# Full System Audit (`launch-docker` / PR #33)

Every route, cron job, webhook, widget, and admin screen audited in this session.

## Summary Totals
- **Routes / Endpoints Audited**: 61
- **Admin Screens (Polaris + Standalone)**: 10 (`app.tsx`, `app._index.tsx`, `app.ai.tsx`, `app.billing.tsx`, `app.channels.tsx`, `app.customize.tsx`, `app.inbox.tsx`, `app.insights.tsx`, `app.knowledge.tsx`, `app.settings.tsx`)
- **Cron Jobs**: 7
- **Webhooks**: 13
- **Widgets**: 2 (`extensions/faq-widget/assets/faq-widget.js`, `sdk.v1.gimik-sdk[.]js.tsx`)
- **Failures Found & Fixed**: 0 open (all fixed in prior commits on `launch-docker`, e.g. `1dac6cc`, `101b5a8`, `69400b9`, `bd9bc29`, `6590985`)

## Admin Screens
| Screen | How Verified | Result |
| :--- | :--- | :--- |
| `app.tsx` | `app.shell.test.tsx`, `onboarding-and-admin.spec.ts` | PASS |
| `app._index.tsx` | `app.loader.test.ts`, `onboarding-and-admin.spec.ts` | PASS |
| `app.ai.tsx` | `onboarding-and-admin.spec.ts` (edit/discard/save/reload), PR #32 Polaris primitives | PASS |
| `app.billing.tsx` | `billing.server.test.ts`, `deferred-billing.test.ts` | PASS |
| `app.channels.tsx` | `onboarding-and-admin.spec.ts` (edit/discard/save/reload), PR #32 Polaris primitives | PASS |
| `app.customize.tsx` | `onboarding-and-admin.spec.ts` | PASS |
| `app.inbox.tsx` | `onboarding-and-admin.spec.ts`, PR #32 Polaris primitives | PASS |
| `app.insights.tsx` | `onboarding-and-admin.spec.ts`, PR #32 Polaris primitives | PASS |
| `app.knowledge.tsx` | `onboarding-and-admin.spec.ts` (FAQ pin, PDF upload), PR #32 Polaris primitives | PASS |
| `app.settings.tsx` | `onboarding-and-admin.spec.ts` (failed save, discard, unsaved warning) | PASS |

## Public, Auth & Widget Routes
| Route | How Verified | Result |
| :--- | :--- | :--- |
| `_index`, `audit`, `pricing`, `privacy`, `terms`, `support` | `landing.spec.ts` (desktop + 375px mobile) | PASS |
| `connect.tsx`, `login.tsx`, `logout.tsx`, `auth.magic.tsx` | `staging-https.spec.ts` (6/6), `staging-security-gdpr.spec.ts` (forged Origin/token) | PASS |
| `auth.dev-login.tsx`, `auth.$.tsx` | `docker-health` CI (404 in prod), `admin-guards-and-redirects.test.ts` | PASS |
| `health.tsx` | `staging-https.spec.ts` (200 over HTTPS), `scripts/monitor.ts` | PASS |
| `api.v1.widget.config/init/ask/ask.stream/impression` | `widget.spec.ts`, `api.v1.widget.test.ts`, `widget-disabled.test.ts` | PASS |
| `api.v1.agent.chat.tsx`, `api.ucp.mcp.tsx`, `[.]well-known.ucp.tsx` | `api.v1.agent.chat.test.ts`, `api.ucp.mcp.test.ts`, `shopper-no-billing-leak.test.ts` | PASS |
| `proxy.ask.tsx`, `proxy.config.tsx`, `sdk.v1.gimik-sdk[.]js.tsx` | `proxy.ask.test.ts`, `frontend-sdk-contract.test.ts`, `widget.spec.ts` | PASS |
| `app.export.$type.tsx`, `app.questions.tsx`, `app.sandbox.tsx`, `api.admin.sandbox.tsx` | `app.export.test.ts`, `api.admin.sandbox.test.ts` | PASS |

## Cron Jobs & Internal Workers
| Job / Worker | How Verified | Result |
| :--- | :--- | :--- |
| `cron.billing-maintenance.tsx`, `cron.catalog-sync.tsx` | `stress-5000-stores.ts` (PASS at 1,000 & 5,000 stores) | PASS |
| `cron.retention-purge.tsx` | `cron.retention-purge.audit.test.ts`, `lifecycle-retention.test.ts` | PASS |
| `cron.margin-watchdog.tsx`, `cron.objection-digest.tsx`, `cron.onboarding-emails.tsx`, `cron.weekly-digest.tsx` | `webhooks-and-cron.test.ts`, `digest.server.test.ts`, `onboarding-emails.server.test.ts` | PASS |
| `internal.dlq.tsx`, `internal.tasks.cron-worker.tsx`, `internal.tasks.process-webhook.tsx` | `internal.dlq.test.ts`, `internal.tasks.test.ts` | PASS |

## Webhooks
| Webhook | How Verified | Result |
| :--- | :--- | :--- |
| `webhooks.compliance.tsx` | `shopify-review-compliance.test.ts`, `staging-security-gdpr.spec.ts` | PASS |
| `webhooks.app.uninstalled.tsx`, `webhooks.app.scopes_update.tsx`, `webhooks.app_subscriptions.update.tsx`, `webhooks.shop.update.tsx` | `webhooks-and-cron.test.ts`, `staging-security-gdpr.spec.ts` | PASS |
| `webhooks.orders.create.tsx`, `webhooks.products.update.tsx`, `webhooks.products.delete.tsx` | `revenue-attribution.test.ts`, `webhooks-and-cron.test.ts` | PASS |
| `webhooks.stripe.tsx`, `webhooks.razorpay.tsx` | `webhooks.stripe.test.ts`, `payment-webhooks-lock.test.ts` | PASS |
| `webhooks.woocommerce.tsx`, `webhooks.bigcommerce.tsx`, `webhooks.whatsapp.tsx`, `webhooks.helpdesk.tsx` | `adapters.test.ts`, `provider-feature-flags.test.ts` (disabled for Shopify-only launch) | PASS |
