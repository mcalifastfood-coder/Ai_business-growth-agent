# Operations, observability, costs, backup, and deployment runbook

This document is the operator guide for the AI Business Growth Agent SaaS. No production deployment or live migration is performed by the code change itself; the owner must approve each step.

## Cloudflare resources

| Resource | Binding | Purpose | Current status |
| --- | --- | --- | --- |
| Workers | `ai-business-growth-agent` | HTTP app, API, admin, UI | Deployed on an earlier branch commit; new changes are **not deployed yet** |
| D1 | `DB` → `ai-business-growth-agent` | All tenant, auth, payment, audit, AI workflow data | Migrations 0001–0004 applied live; **0005 and 0006 are pending owner approval** |
| KV | `KV` → `AI_BUSINESS_GROWTH_AGENT_KV` | Rate limits and platform pause flags | Configured live |
| Durable Objects | `GROWTH_AGENT` → `GrowthOpsAgent` | Agents SDK durable queue and AI workflow recovery | Configured live; SQLite-backed class migration `v1-growth-agent` |
| Workers AI | `AI` | Six specialized agents | Binding added to `wrangler.toml`; becomes live after approved deploy |
| Observability | `[observability] enabled = true` | Request logs (`workers_logs`), request ids, errors | Enabled in config; becomes live after approved deploy |

## Logging and tracing

- `src/logging.js` writes one-line JSON events (`ts`, `level`, `event`, plus fields).
- Every request logs `request` with `requestId`, `method`, path only (never query string), `status`, `durationMs`, and `outcome`.
- Every response (including errors from the Worker entry) carries an `x-request-id` header when headers are mutable. API-level errors inside `handleApi` do not carry the header; the request log still includes the request id, status, and path.
- Unhandled exceptions log `worker_exception` with the request id and error name only. No stack, env values, cookies, tokens, passwords, or prospect data are logged.
- AI agents log per-call rows in `ai_agent_runs` (model, status, latency, character counts, estimated tokens, safe error code) and the Super Admin panel aggregates them.
- For Cloudflare dashboard traces/logs, open Workers & Pages → `ai-business-growth-agent` → Logs / Observability. `wrangler tail ai-business-growth-agent` streams live logs after deployment.

## Costs and limits (verify in the Cloudflare dashboard before enabling)

The implemented code uses Cloudflare, Polar (payments), Resend (email) and the configured data providers. Potential costs:

1. **Workers AI** (the only AI engine): Cloudflare includes **10,000 Neurons per day free** on both Free and Paid Workers plans. Above that, Workers AI costs **$0.011 per 1,000 Neurons** and requires the Workers Paid plan. If the free daily allocation is exhausted on the Free plan, model calls fail until the daily reset (00:00 UTC), which surfaces to users as `ai_provider_error`/workflow failure and can be resumed later. Source: https://developers.cloudflare.com/workers-ai/platform/pricing/ — check per-model Neuron prices on the model page.
   - Rough sizing: one six-step workflow makes six model calls. The AI Agents history and `ai_agent_runs` show estimated tokens (`characters / 4`), not billed Neurons; use the Workers AI dashboard for actual Neuron usage. Plan quotas cap customer usage (Starter 100 / Pro 1,000 / Agency 5,000 AI runs per month), but they are per-workspace application limits, not a global Neuron cap.
2. **Workers Paid plan** (if chosen by owner): currently $5/month minimum plus usage; required only if Workers AI or other Cloudflare usage exceeds the free allocation. Source: https://developers.cloudflare.com/workers/platform/pricing/.
3. **Observability / Workers Logs**: `[observability] enabled = true` uses Cloudflare Workers Logs. Check the current free allowance and retention in the Cloudflare plan before heavy traffic; logs are low-volume JSON lines.
4. **D1, KV, Durable Objects**: each has free allowances; overage is usage-based on Workers Paid. Check the Cloudflare pricing pages for current numbers. AI usage logs and workflow steps grow with usage; the admin panel shows counts.
5. **Email delivery** (optional): account verification and password-reset emails require an operator-approved provider. `EMAIL_PROVIDER=resend` needs `EMAIL_API_KEY` and `EMAIL_FROM` (a paid third-party service, owner decision). Without it, account flows still work and report `not_configured`.
6. **Payments**: Polar charges according to the owner's Polar account terms. No automated charges are made by the app; checkout sessions are created only when a workspace owner clicks Buy Now. The app never stores card details.
7. **Data providers** (optional, each isolated under a daily budget): Google Places, Serper, Apify, QuickEnrich and ZeroBounce. Usage and cost per provider are recorded in `api_usage_events` and shown on the admin dashboard. Daily limits can be set with `GOOGLE_PLACES_DAILY_LIMIT`, `SERPER_DAILY_LIMIT`, `APIFY_DAILY_LIMIT`, `QUICKENRICH_DAILY_LIMIT`, `ZEROBOUNCE_DAILY_LIMIT`, `EMAIL_DAILY_LIMIT`. Unit prices can be set with `<PROVIDER>_COST_PER_CALL_USD` (Apify: `APIFY_COST_PER_RESULT_USD`, Resend: `EMAIL_COST_PER_SEND_USD`); without overrides, dashboard costs are labelled default estimates, not invoices. A missing provider key disables only that provider.

## Owner settings and secrets required before launch

Worker secrets/variables (Cloudflare dashboard → Worker → Settings, or `wrangler secret put`; never commit values):

- `SESSION_SIGNING_KEY` — already set live (32+ bytes). Rotating it invalidates all sessions.
- `ADMIN_API_KEY` — already set live (admin panel only; separate from customer sessions).
- Optional `AI_MODEL` — Worker variable to override the default Workers AI model id.

Owner actions (cannot be completed by code):

1. Approve applying migrations `0005_founding_offer_payments.sql` and `0006_ai_workflows.sql` to live D1 after a verified backup.
2. Approve deploying the Worker (adds the `AI` binding, Observability, AI agents UI, Founding 100 payments, admin payments/AI usage).
3. Optionally configure an email provider (`EMAIL_PROVIDER=resend`, `EMAIL_API_KEY`, `EMAIL_FROM`) and `wrangler secret put` values for real verification/reset emails.
4. After deploy, verify the Polar product/checkout configuration and webhook status, then run one end-to-end checkout with a real or refunded transaction. Never run bulk real campaigns.
5. Confirm Cloudflare plan/billing before usage exceeds the free Workers AI allocation.

## Backup and restore procedure

Before any live migration:

```bash
mkdir -p backups
npx wrangler d1 export ai-business-growth-agent --remote --output=backups/$(date -u +%Y%m%dT%H%M%SZ)-pre-0005.sql
```

- Verify the export is non-empty and contains schema plus rows for `users`, `organizations`, `prospects`, `founding_offer_payments` (if present), etc.
- Optional rehearsal: create a temporary D1 database, import the export, apply 0005 and 0006, run smoke checks, then delete the temporary database.
- Restore if needed: import the dump into the database (or replace via the Cloudflare dashboard/API), then redeploy/rollback the Worker.
- Code rollback: `npx wrangler deployments list`, then `npx wrangler rollback [deployment-id]` or redeploy the previous known-good version from the Cloudflare dashboard.
- Data rollback for the additive 0005/0006 tables only: they are new tables and do not modify existing rows; dropping them is not required for a code rollback (older code ignores them). Do not drop data without owner approval.

## Final deployment steps (after explicit owner approval)

```bash
# 1. Confirm clean test/CI state on the feature branch and review the diff.
npm test
CI=1 npx wrangler deploy --dry-run

# 2. Backup live D1 (command above) and verify the file.

# 3. Apply migrations 0005 and 0006 only (0001-0004 are already applied live).
CI=1 npx wrangler d1 migrations list ai-business-growth-agent --remote
CI=1 npx wrangler d1 migrations apply ai-business-growth-agent --remote

# 4. Deploy the Worker (adds AI binding + Observability).
CI=1 npx wrangler deploy

# 5. Verify the live deployment (see checklist below).
```

If the D1 migrations table on the live database records `0004_founding_offer_payments` or `0005_account_tokens` from an earlier manual run, stop and inspect `d1_migrations` before applying; those names came from unmerged branches and should not exist on live.

## Post-deploy live verification checklist

1. `GET /api/health` → `ok: true`, `integrations.ai: "configured"`, `integrations.aiModel` set, `payments: "polar_live_automatic"` (with `polarMode: "live"` and `liveChargesEnabled: true` when Polar Live credentials and webhook secret are configured), `durableAgent: "configured"`.
2. Anonymous `GET /app` → 303 to `/login`; `/admin` loads; `/pricing` shows USD 149, 365 days, first 100, no auto-renew, and Polar Checkout.
3. Sign up a temporary account (email capture is not active in production, so verification email reports `not_configured` unless an email provider is set; an admin can mark the test email verified).
4. Open **AI Agents**, run a small workflow → six steps complete using Workers AI; open the results; check `/admin` → AI usage for runs, latency, estimated tokens, and model.
5. Extraction preview: paste short text, verify usable/invalid records, import one usable record with a lawful basis; confirm it appears under Leads with contact permission not granted and provenance saved.
6. Billing: submit a test payment claim → status `review`, plan unchanged. Admin → Payments → Verify payment with a real/refunded test transaction → seat 1, 365-day expiry, invoice paid, workspace plan becomes Agency with source `founding_100`. Release as refunded → seat released, invoice void, plan back to Starter.
7. Admin controls: pause jobs → starting a workflow returns 503 `jobs_paused`; resume. Check audit log entries.
8. Check Cloudflare logs/tail for `request` JSON lines with request ids and no secrets/PII.
9. Delete the temporary account (do this before verifying a payment, because verified payment records block in-app account deletion).
