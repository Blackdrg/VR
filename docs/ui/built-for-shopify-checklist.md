# Built for Shopify & Accessibility Checklist (Phase 7)

| Requirement | Status | Evidence / Notes |
|---|---|---|
| Polaris web components (`s-page`, `s-section`, `s-banner`, `s-badge`) in embedded admin | Pass (Foundation) | `app/components/ui/index.tsx` |
| App Bridge `app.extensions()` widget status | Pass | `app/components/WidgetStatusCard.tsx` |
| App Bridge `ui-save-bar` contextual save bar | Pass | `app/components/SaveBar.tsx` |
| WCAG 2.1 AA contrast (>= 4.5:1) tokens | Pass | `app/styles/tokens.css` (`#56606B` on `#F3F4F2` = 5.75:1) |
| Confirm dialogs for destructive actions | Pass | `ConfirmDialog` in `app/components/ui/index.tsx` |
| CLS <= 0.1, INP <= 200ms, LCP <= 2.5s in dev store | Needs live testing | Requires Shopify dev store + Lighthouse |
| Embedded admin & Shopify mobile app manual QA | Needs live testing | Requires Shopify Partners dev store |
