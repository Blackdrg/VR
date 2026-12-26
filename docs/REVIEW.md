# PR #28 Critical Review (`launch-fixes`)

## 1. Findings & Fixes
- **[HIGH] `/connect` `verifyDomainControl` SSRF**: `app/routes/connect.tsx` previously called raw `fetch("https://${host}/.well-known/gimik-verify.txt")`, which could reach private/loopback/metadata IPs if a crafted host was supplied. Fixed by validating the URL with `validatePublicProductUrl` and fetching via `safeFetchPublicUrl(..., { httpsOnly: true })` (pinned-DNS + redirect recheck).

## 2. What Held Up
- **`/connect` (`T06`)**: Unverified signups create no `Tenant`, `Shop`, `StoreConnection`, `publishableKey`, or trial; expired or reused `MagicLinkToken`s are rejected; unverified signups cannot block the real domain owner.
- **Billing (`T10`, `T11`)**: Duplicate webhooks are deduplicated (`isDuplicateWebhook`); out-of-order `CANCELLED`/`DECLINED` events confirm active subscriptions with Shopify GraphQL before pausing; Shopify API errors return `200` without pausing; `resolvePlanFromName` maps `Pro`, `Growth`, `Enterprise` and logs an alert + returns `null` on unknown names.
- **Compliance (`T08`, `T09`)**: `CUSTOMERS_DATA_REQUEST` and `CUSTOMERS_REDACT` are scoped to `shopRecord.tenantId` and normalize `+91`, `91`, spaced phone formats, and email casing.
- **`deploy.yml`**: `deploy` requires `needs: verify` (pgvector migrations, unit + `db-integration.test.ts`, 15/15 Playwright e2e, Docker build) and `if: github.ref == 'refs/heads/main' && github.event_name == 'push'`, so it cannot run on PRs.

## 3. Untested / Owner-Blocked
- **T14**: Live domain in `shopify.app.toml` (lines 5 and 14).
- **T24**: AI evals (requires `GEMINI_API_KEY` / `GEMINI_EVAL_API_KEY`).
- **T25**: Live Shopify app install test (`shopify app deploy` + OAuth/proxy on a dev store).
- **T19**: Deferred Polaris web component conversion across the 7 embedded screens + 375px/1280px screenshots.

## 4. Rollback Steps
1. Revert the merge commit on `main` (`git revert -m 1 <merge-sha>`) and push to `main` to trigger a clean `deploy.yml` build, **or** route Cloud Run traffic back to the previous healthy revision in GCP Cloud Run.
2. Restore the pre-deploy database snapshot if any schema migration was applied.
