# Shopify Development Store Testing Guide (Local Docker)

This guide explains how to test the local Docker app against a **Shopify development store** using a temporary HTTPS tunnel and a **separate** Shopify app configuration.

> **Security**: Never expose `/auth/dev-login` (`ALLOW_DEV_LOGIN` must stay `false`) or mock services (`mocks:4010`) to the public tunnel.

## 1. Create a Separate App Config (Owner Only)
1. **[OWNER]** In the Shopify Partner Dashboard, create a **separate** test app (do not reuse production).
2. **[OWNER]** Copy `shopify.app.toml` to `shopify.app.dev-docker.toml` (gitignored) and set `client_id` and `application_url` to your temporary tunnel URL.
3. **[OWNER]** Set `SHOPIFY_API_KEY` and `SHOPIFY_API_SECRET` in a local `.env.shopify-dev` file (never commit).

## 2. Start Local Docker & Temporary HTTPS Tunnel
1. Start the Docker stack without exposing `mocks`:
   ```bash
   docker compose -f docker-compose.staging.yml --env-file .env.staging.example up -d postgres redis redis-http mailpit app caddy
   ```
2. **[OWNER]** Start a temporary HTTPS tunnel pointing to Caddy (`https://localhost:8443`), e.g.:
   ```bash
   cloudflared tunnel --url https://localhost:8443 --no-tls-verify
   ```
3. **[OWNER]** Update `APP_URL` and `SHOPIFY_APP_URL` in `.env.shopify-dev` to the tunnel URL and restart `app`.

## 3. End-to-End Test Checklist
1. **Install**: **[OWNER]** Open the Partner Dashboard install link for your dev store, approve OAuth scopes, and confirm `/app` loads embedded in Shopify Admin.
2. **Widget**: Enable the Theme App Extension on the dev store theme, ask a product question on the storefront, and verify the response and AI/Store-approved label.
3. **Billing Test Charges**: **[OWNER]** Trigger a plan upgrade in `/app/billing` (or Managed Pricing), approve the **test charge**, and confirm `Tenant.plan` updates.
4. **Data Requests**: Trigger `CUSTOMERS_DATA_REQUEST`, `CUSTOMERS_REDACT`, and `SHOP_REDACT` via Shopify CLI or Partner Dashboard and verify Mailpit/DB updates.
5. **Uninstall**: **[OWNER]** Uninstall the app from the dev store and verify `APP_UNINSTALLED` webhook marks the shop uninstalled.

## 4. Close the Tunnel
1. Stop `cloudflared` (`Ctrl+C`) immediately after testing.
2. Tear down the local stack if no longer needed:
   ```bash
   docker compose -f docker-compose.staging.yml --env-file .env.staging.example down
   ```
