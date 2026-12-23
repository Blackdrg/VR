# Shopper Widget Shared Source Proposal (Phase 5)

`public/sdk/gimik-sdk.js` (Shadow DOM SDK) and `extensions/faq-widget/assets/faq-widget.js` (Shopify Theme App Extension) currently duplicate rendering, streaming, accessibility, and fallback logic.

## Proposed Unification
1. Extract a single ES module `packages/widget-core/src/index.ts` containing:
   - Contrast-safe accent color computation (WCAG AA >= 4.5:1 fallback)
   - Answer-first formatting (1–2 sentence lead + expand control)
   - AI-generated vs. Merchant-approved badge rendering
   - Screen-reader announcement once on stream completion (`aria-live="polite"`)
   - Store contact fallback (never exposing billing/quota language to shoppers)
2. Bundle into `public/sdk/gimik-sdk.js` and `extensions/faq-widget/assets/faq-widget.js` via Vite/esbuild at build time.
