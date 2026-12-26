# Deploy-Ready Roadmap

## Phase A: Finish the Screens
- [x] **A1**: Same field styling on `login.tsx` and `connect.tsx`; screenshots at `375px` and `1280px` of `/`, `/audit`, `/login`, `/connect` in `docs/ui/public/` — `done` (`docs/ui/public/*`, `app/routes/login.tsx`, `app/routes/connect.tsx`)
- [ ] **A2**: Browser tests for settings and channels (failed save, discard, Save, unsaved-changes leave warning) — `todo`
- [ ] **A3**: Save bar and field errors on knowledge and AI studio, with same tests — `todo`
- [ ] **A4**: Embedded Shopify mode uses Polaris web components for buttons, banners, and forms, with no indigo or AI gradients — `todo`
- [ ] **A5**: Both widgets offer store's configured contact when unsure or request fails (never invent one) — `todo`
- [ ] **A6**: Browser tests for AI and Store-approved labels in `en`, `fr`, `de`, `es`, `hi`, `ar` in both widgets — `todo`

## Phase B: Security and Data Checks
- [ ] **B1**: Stranger cannot claim any workspace; `dev-login` unreachable in production — `todo`
- [ ] **B2**: Every Shopify shop gets exactly one Tenant; billing changes sync; expired standalone trials pause; paid accounts do not — `todo`
- [ ] **B3**: No shopper personal data or unapproved question appears publicly; price and stock answers not cached — `todo`
- [x] **B4**: `pdp-auditor` SSRF check not bypassable by DNS rebinding — `done` (`ssrf-protection.test.ts` 21/21 passed)
- [x] **B5**: `webhooks.compliance.tsx` customer redaction does not delete other stores' data — `done` (`webhooks.compliance.test.ts` 3/3 passed)
- [ ] **B6**: `CLOUDFLARE_ORIGIN_SECRET` wired into Terraform, upload-secrets, preflight, `.env.example`; no Turnstile leftovers — `todo`
- [x] **B7**: `npm audit`: fix what can be fixed without forced/major upgrades; list the rest — `done` (7 remaining alerts documented; require breaking/unpatched upstream)

## Phase C: Ready to Deploy
- [ ] **C1**: CI valid and matches local commands; note whether it has run on GitHub — `todo`
- [ ] **C2**: Run AI evals if Gemini key available (including fit, safety, compatibility with no supporting data) — `todo`
- [ ] **C3**: Test all migrations on empty DB; dry-run both data scripts — `todo`
- [ ] **C4**: Check Dockerfile builds and container answers `/health` locally — `todo`
- [x] **C5**: Write `docs/LAUNCH_RUNBOOK.md` — `done` (`docs/LAUNCH_RUNBOOK.md` updated with owner pre-launch steps)
