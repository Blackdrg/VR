# Architecture — Gimik AI Product FAQ

## Overview

Gimik AI Product FAQ is a multi-tenant, omnichannel commerce Q&A and shopping assistant built with **React Router v7**, **Prisma + PostgreSQL (`pgvector`)**, **Shopify App Bridge**, and **Google Gemini**.

```
Storefronts (Shopify Theme Block / Shadow DOM SDK / WhatsApp / MCP Agents)
        │
        ├── /proxy/*          (Shopify App Proxy + HMAC-SHA256)
        ├── /api/v1/*         (Shadow DOM SDK + x-gimik-key + CORS)
        ├── /api/ucp/mcp      (JSON-RPC 2.0 MCP Server)
        └── /webhooks/whatsapp (Meta Cloud API)
                │
                ▼
     Services Layer (app/services/*.server.ts)
     ├── cache.server.ts        (Normalized Q&A FaqCache + hit counters)
     ├── ai.server.ts           (Grounded single-turn Gemini Flash-Lite)
     ├── agent.server.ts        (Multi-turn tool-calling agent)
     ├── catalog-search.server.ts (pgvector semantic + keyword fallback)
     ├── billing.server.ts      (FREE / PRO / GROWTH quotas & entitlements)
     ├── ratelimit.server.ts    (Upstash Redis + in-memory sliding window)
     └── objection-intelligence.server.ts (Cross-question theme clustering)
                │
                ▼
     Commerce Adapters (app/adapters/*.ts)
     ├── ShopifyAdapter         (Admin GraphQL sync + permalink cart)
     ├── WooCommerceAdapter     (WC REST v3 sync + DB variant lookup)
     ├── BigCommerceAdapter     (BC Catalog v3 sync + DB variant lookup)
     └── FeedAdapter            (Custom JSON feed sync + DB variant lookup)
                │
                ▼
     PostgreSQL + pgvector (prisma/schema.prisma)
```

## Directory Structure

- `app/routes/` — React Router SSR admin pages (`/app/*`), onboarding (`/connect`), public legal pages (`/privacy`, `/terms`, `/support`), App Proxy (`/proxy/*`), SDK API (`/api/v1/*`), MCP (`/api/ucp/mcp`), webhooks (`/webhooks/*`), cron (`/cron/*`), and `/health`.
- `app/services/` — Core business logic (AI, Agent, Cache, Catalog Search, Embeddings, Billing, Rate Limiting, Digest, Sync).
- `app/adapters/` — Platform-agnostic `CommerceAdapter` implementations and shared `catalog-store.server.ts` persistence.
- `app/channels/` — Messaging channel adapters (WhatsApp Cloud API).
- `app/utils/` — AES-256-GCM encryption (`crypto.server.ts`), HMAC verification (`proxy-hmac.server.ts`), PII redaction (`pii-redact.server.ts`), SDK auth (`sdk-auth.server.ts`), webhook deduplication (`webhook-dedup.server.ts`), audit logging (`audit.server.ts`), and structured JSON logging (`logger.server.ts`).
- `extensions/faq-widget/` — Shopify Theme App Extension (Liquid block + storefront JS/CSS).
- `public/sdk/gimik-sdk.js` — Portable Shadow DOM embed SDK for non-Shopify / headless storefronts.
- `public/demo.html` — Local test harness for the Shadow DOM SDK.
