# AGENT_PROGRESS.md

Branch: `launch-docker`
Draft PR: https://github.com/Blackdrg/VR/pull/33 (into `launch-fixes`)

## Before Starting
- [x] Confirmed no `.env` with real values or `.zip` in git history.
- [x] Confirmed `deploy.yml` only deploys on `push` to `main` (not branch push or PR).
- [x] Pushed `launch-docker` and opened draft PR #33 into `launch-fixes`.
- [x] Added `staging-docker` CI job in `.github/workflows/ci.yml` using `docker-compose.staging.yml` + `.env.staging.example`.
- [x] Fixed `concurrency-h2-h6.test.ts`, `connect.test.ts`, `playwright.config.ts`, and `ci.yml`/`deploy.yml` e2e split.

## Tasks
1. **Order status** (`7ac3261`): Removed `get_order_status` tool, `getOrderStatus` adapter method, and `assertOrderLookupVerified` + claims. Added `app/services/__tests__/agent-no-order-status.test.ts`.
2. **Revenue** (`2b38e7a`): Session-scoped order attribution in `webhooks.orders.create.tsx`, order currency + estimate labels + support-savings assumption in `app._index.tsx`. Added `app/routes/__tests__/revenue-attribution.test.ts`.
3. **Masking** (`65ac763`): Added Luhn-validated card number masking in `app/utils/pii-mask.server.ts` while preserving barcodes, prices, order numbers, and product codes.
4. **Data requests** (`975b9c6`, `e0096dc`): `webhooks.compliance.tsx` emails owner on `CUSTOMERS_DATA_REQUEST` with 30-day deadline and no customer data. Added `app/routes/__tests__/webhooks.compliance.test.ts`.
5. **Audit logs** (`2fa5b86`): Added configurable `AUDIT_LOG_RETENTION_DAYS` (default 365 days, marked `[LAWYER]`) in `cron.retention-purge.tsx`, keeping open `CUSTOMERS_DATA_REQUEST` (`"status":"PENDING"`). Added `app/routes/__tests__/cron.retention-purge.audit.test.ts`.
6. **Widget off** (`e0096dc`): Added `isWidgetDisabledForShop` in `app/utils/widget-enabled.server.ts` and wired into `api.v1.widget.ask.tsx`, `api.v1.widget.ask.stream.tsx`, `api.v1.agent.chat.tsx`, and `proxy.ask.tsx`. Added `app/routes/__tests__/widget-disabled.test.ts`.
7. **Dependencies**: Blocked locally by `ENOSPC: no space left on device` on `D:\npm-cache` when running `npm audit` / `npm audit fix --dry-run`.
8. **Polaris**: Quoted `https://shopify.dev/docs/apps/launch/built-for-shopify/requirements` (Built for Shopify Polaris design system, navigation, and layout requirements). Remaining screens not modified in this pass.
