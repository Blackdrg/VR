# UI/UX Baseline Audit (Phase 0)

Captured at `375px` (mobile) and `1280px` (desktop) in `docs/ui/phase-0/`.

## Critical Findings
1. **Workspace Takeover (Fixed in Phase 0):** `app/routes/login.tsx` allowed claiming a memberless `Tenant` with only its public `pk_live_` key, and `app/routes/connect.tsx` created no `OWNER` membership.
2. **Design System & Contrast:**
   - Muted text `#64748b` on `#f6f7fb` is ~4.45:1 (below 4.5:1 WCAG AA minimum).
   - Embedded Shopify admin (`app/routes/app*.tsx`) uses custom inline styles, indigo `#4f46e5` primary buttons, and gradients instead of Polaris web components (`s-page`, `s-section`, `s-button`, etc.).
3. **Forms & Risky Actions:**
   - `app/routes/login.tsx` and `app/routes/connect.tsx` use unstyled HTML inputs.
   - Destructive actions (rotate key, delete knowledge, remove member) execute on single click without confirmation dialogs.
   - No contextual save bar or unsaved-changes guard.
4. **Mobile (`375px`) Layout:**
   - Public landing page (`app/routes/_index.tsx`) comparison table overflows/cuts off on mobile and the navigation wraps to multiple rows.
5. **Copy & Proof:**
   - Public landing page and demo use unverified outcome claims and fixed calculator assumptions (3.5% / 72%) without transparent user controls.
