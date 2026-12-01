# Exit Handover Kit — FAQ & Objection Buster

## 1. Environment Variables (`.env`)
| Variable | Description |
| --- | --- |
| `DATABASE_URL` | Supabase PostgreSQL Transaction Pooler connection string |
| `DIRECT_URL` | Supabase PostgreSQL Session/Direct connection string (used by Prisma migrations) |
| `SHOPIFY_API_KEY` | Shopify Partner App Client ID |
| `SHOPIFY_API_SECRET` | Shopify Partner App Client Secret (also used for App Proxy HMAC verification) |
| `SHOPIFY_APP_URL` | Production HTTPS URL (Fly.io / Render / Cloud Run) |
| `SCOPES` | `read_products,read_legal_policies` |
| `GEMINI_API_KEY` | Google Gemini API key (`gemini-2.5-flash-lite` / `gemini-3.5-flash-lite`) |
| `GEMINI_MODEL` | Optional override (defaults to `gemini-2.5-flash-lite`) |
| `SHOPIFY_APP_HANDLE` | App handle in Shopify Partner Dashboard (used for Managed Pricing URL) |

## 2. Switching Local SQLite to Supabase PostgreSQL
1. In `prisma/schema.prisma`, set:
   ```prisma
   datasource db {
     provider  = "postgresql"
     url       = env("DATABASE_URL")
     directUrl = env("DIRECT_URL")
   }
   ```
2. Run `npx prisma migrate deploy` against the target Supabase project.

## 3. Supabase & Hosting Transfer
- **Supabase**: Organization Owner invites the buyer's email as **Owner**, then removes the seller's account.
- **Fly.io / Cloud Run**: Transfer app ownership or deploy from the buyer's container registry using the included `Dockerfile`.

## 4. Shopify Partner App Transfer
1. Log in to the Shopify Partner Dashboard → **Apps** → **FAQ & Objection Buster**.
2. Open **Settings** → **Transfer app** and enter the buyer's Partner Organization ID.
3. Update `[app_proxy]` and `application_url` in `shopify.app.toml` if the production domain changes, then run `shopify app deploy`.

## 5. Unit Economics & Monthly LLM Cost
- **Context size**: `< 2,500` input tokens + `~80` output tokens per uncached question.
- **Cache hit rate**: Repeated questions per product hit PostgreSQL `FaqCache` at **$0 LLM cost** (`< 80 ms` latency).
- **Estimated Gemini Flash-Lite cost**: `< $0.05` per active store/month on typical traffic.
