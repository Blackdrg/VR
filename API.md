# API Reference — Gimik AI Product FAQ

## 1. Public Storefront SDK (`/api/v1/*`)

Authentication: `x-gimik-key: pk_live_...` header (or `?key=pk_live_...` query param) + `Origin` / `sec-fetch-site: same-origin` check against `Tenant.allowedOrigins`.

### `GET /api/v1/widget/config?productId=<id>`
Returns widget appearance, quick chips, and top 3 cached FAQs for the product.
- **Headers:** `Cache-Control: public, max-age=15, stale-while-revalidate=30`
- **Response (`200`):**
  ```json
  {
    "isEnabled": true,
    "headingText": "Have a question about this product?",
    "placeholderText": "Ask about sizing, shipping, returns...",
    "accentColor": "#111827",
    "borderRadiusPx": 8,
    "quickChips": ["Shipping time?", "Return policy?", "Size & fit?"],
    "topFaqs": [{ "originalQuestion": "...", "answerText": "..." }]
  }
  ```

### `POST /api/v1/widget/ask`
Rate limit: `10 req/min/IP` (Upstash Redis or in-memory).
- **Body:** `{ "productId": "123", "variantId": "456", "question": "Is it waterproof?" }`
- **Response (`200`):** `{ "answer": "...", "cached": false, "wasFallback": false, "logId": "..." }`

### `POST /api/v1/agent/chat`
Multi-turn omnichannel shopping assistant with tool-calling (`search_catalog`, `check_variant_availability`, `create_or_update_cart`, `get_order_status`).
- **Body:** `{ "productId": "123", "conversationId": "optional", "message": "Do you have size M?" }`
- **Response (`200`):** `{ "conversationId": "...", "reply": "...", "toolsUsed": [...], "checkoutUrl": "...", "inputTokens": 0, "outputTokens": 0, "model": "..." }`

---

## 2. Universal Commerce Protocol (`/.well-known/ucp`, `/api/ucp/mcp`)

- `GET /.well-known/ucp` — Returns UCP discovery profile (`version: "2026-10"`, MCP endpoint, capabilities).
- `POST /api/ucp/mcp` — JSON-RPC 2.0 MCP endpoint (`x-gimik-key` auth) supporting `initialize`, `tools/list`, and `tools/call` (`get_product_truth`, `search_catalog_truth`, `create_cart_link`).

---

## 3. Shopify App Proxy (`/proxy/*`)

Authentication: Shopify App Proxy HMAC-SHA256 query signature (`verifyAppProxyHmac`).
- `GET /proxy/config?shop=<domain>&productId=<id>` — Returns widget config and top 3 FAQs.
- `POST /proxy/ask` — Answers shopper question (checks `FaqCache`, `checkShopQuota`, Gemini Flash-Lite) or records `atc_attribution` beacon (`{ "action": "atc_attribution", "productId": "..." }`).
- `PATCH /proxy/ask` — Records helpfulness vote (`{ "logId": "...", "helpfulVote": 1 | -1 }`).

---

## 4. Webhooks & Scheduled Cron Endpoints

- `POST /webhooks/app/uninstalled` — Deletes Shopify sessions on uninstall.
- `POST /webhooks/app/scopes_update` — Updates stored session scopes.
- `POST /webhooks/app_subscriptions/update` — Syncs Shopify subscription tier (`FREE` / `GROWTH`).
- `POST /webhooks/products/update` & `POST /webhooks/products/delete` — Updates/deletes `ProductContext` and invalidates `FaqCache`.
- `POST /webhooks/orders/create` — Records 24h `OrderAttribution` GMV.
- `POST /webhooks/compliance` — Handles `customers/data_request`, `customers/redact`, and `shop/redact`.
- `POST /webhooks/woocommerce?storeId=<host>` — Verifies `x-wc-webhook-signature` and upserts `ProductContext`.
- `POST /webhooks/stripe` — Verifies `stripe-signature` (`t=...,v1=...`) and syncs `Tenant` subscription tier/status.
- `POST /webhooks/razorpay` — Verifies `x-razorpay-signature` and syncs `Tenant` subscription tier/status.
- `GET / POST /webhooks/whatsapp` — Verifies Meta webhook challenge / `x-hub-signature-256` and runs `runAgentTurn`.
- `POST /cron/weekly-digest` & `POST /cron/objection-digest` — Requires `Authorization: Bearer <CRON_SECRET>`.
- `GET /health` — Executes `SELECT 1` against PostgreSQL (`200 {"ok":true}` or `503 {"ok":false}`).
