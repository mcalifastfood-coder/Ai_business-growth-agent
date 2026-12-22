# AI Business Growth Agent

A multi-tenant SaaS application built on Cloudflare Workers, D1, KV, Durable Objects, the Cloudflare Agents SDK, and Cloudflare Workers AI. It helps teams run a permission-aware B2B prospecting workflow with human-approved, draft-only outreach.

## Deployed environment and resources

- Worker: `ai-business-growth-agent`
- Public URL: https://ai-business-growth-agent.mcali-fastfood1.workers.dev
- D1: `ai-business-growth-agent` (binding: `DB`)
- KV: `AI_BUSINESS_GROWTH_AGENT_KV` (binding: `KV`)
- Durable Object: `GROWTH_AGENT` (`GrowthOpsAgent`, built on the `agents` SDK; durable queue and resumable AI workflow tasks)
- Workers AI: binding `AI` (configured in `wrangler.toml`; model can be changed with the `AI_MODEL` variable, default `@cf/meta/llama-3.1-8b-instruct-fast`)
- Observability: `[observability] enabled = true` in `wrangler.toml`; the Worker writes one structured JSON log line per request with a request id, status, duration, and outcome
- Required Worker secrets: `SESSION_SIGNING_KEY` (session token signing) and `ADMIN_API_KEY` (platform admin panel only). Never commit secret values.

## What is implemented

- **Public site**: landing, pricing, FAQ, privacy, terms, and contact pages served by the Worker with a strict Content-Security-Policy. Pricing shows the Founding 100 annual offer and monthly reference plan limits.
- **Accounts and sessions**: email/password signup and login (PBKDF2-SHA-256), server-side sessions in D1, `__Host-` session cookie, CSRF double-submit + Origin validation, rate limits in KV (fail closed), logout revocation, single-use password reset and email verification tokens in one unified table (`auth_tokens`), automatic verification email on signup when an email provider is configured, and account enumeration-resistant password reset.
- **Workspaces and roles**: one workspace per signup, invitations with one-time hashed tokens, roles `owner`, `admin`, `member`, `viewer` enforced server-side on every route, member suspend/reactivate/remove, workspace switching.
- **Prospects**: tenant-scoped prospect records with mandatory provenance (source, source URL, collection time, lawful basis, contact permission), CSV export, validated batch import with duplicate and suppression skipping, notes, status updates, keyword/rule lead scoring, and monthly quota metering.
- **Suppression**: per-workspace suppression list. Suppressed contacts are excluded from imports, drafts, approvals, and follow-ups. Opt-out replies suppress the contact immediately and exclude their drafts.
- **Campaigns**: deterministic template draft generation from workspace settings and prospect context, submit for review, human approval (owner/admin only, with explicit confirmation and re-check of eligibility), pause and resume. Approval **never sends**; outbound sending is disabled.
- **Inbox**: manual reply logging with transparent keyword classification (interested, not interested, opt-out, neutral, etc.).
- **Follow-ups**: task queue with due/overdue state, blocking reasons for missing permission, provenance, or suppression, and pause handling.
- **AI agents (Workers AI + Agents SDK)**: six specialized agents (market analysis, prospect discovery, data extraction, growth strategy, campaign copywriting, follow-up analysis) run as a durable six-step workflow. State and outputs are persisted in D1; the Agents SDK Durable Object queue drives the steps and resumes interrupted workflows. Extraction preview validates records server-side before any import. See [docs/AI_AGENTS.md](docs/AI_AGENTS.md).
- **Plans and usage**: Starter, Pro, and Agency plans with server-side monthly quotas for prospects, campaign drafts, reports, and AI agent runs. A verified Founding 100 payment grants Agency-level limits for 365 days.
- **Founding 100 payments**: USD 149 one-time for 365 days, first 100 verified companies, no auto-renew, PayPal.Me link `https://www.paypal.com/paypalme/Sellbird/149USD`. A workspace owner submits a PayPal transaction claim; access is granted only after an operator verifies the transaction in the merchant PayPal account through the admin panel. Paid invoices are recorded. Refunds, reversals, and disputes release the seat and void the invoice. See [docs/FOUNDING_CUSTOMER_OFFER.md](docs/FOUNDING_CUSTOMER_OFFER.md).
- **Super Admin panel** (`/admin`): requires `ADMIN_API_KEY`; account/workspace overview, schema readiness, plan changes, payment verification/release, AI usage and errors, platform pause controls, audit log, and marking a test account email as verified.
- **Observability**: structured request/error logs, request ids, per-call AI usage rows (`estimated_tokens`, latency, status, error code), admin AI usage dashboard, platform pause controls. See [docs/OPERATIONS_AND_COSTS.md](docs/OPERATIONS_AND_COSTS.md).
- **Audit log**: records signup, login, workspace, membership, invitation, prospect, campaign, suppression, export, payment, AI workflow, admin, and opt-out events.
- **Account controls**: JSON account export, CSV prospect export, account deletion with workspace ownership safeguards. Accounts with payment records cannot self-delete because financial records must be retained.

## Not enabled (launch gates and honest limits)

- **Outbound outreach sending**: no sending path exists. Approved campaigns remain unsent drafts. The `EMAIL_PROVIDER=capture` option is a test-only hook; account emails report `not_configured` unless a provider (`EMAIL_PROVIDER=resend` with `EMAIL_API_KEY` and `EMAIL_FROM`) is configured by the owner.
- **Monthly self-serve billing**: the monthly Starter/Pro/Agency prices are reference limits. The only purchase path is the Founding 100 offer with manual merchant verification.
- **Automatic PayPal checkout**: Founding 100 uses PayPal Orders API v2 (server-side create + capture) with a verified webhook at `/api/webhooks/paypal` (signature verification via PayPal API, idempotent event handling, capture completed/denied/refunded/reversed). It requires `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_WEBHOOK_ID`, and `PAYPAL_API_BASE=https://api-m.paypal.com` secrets. Access and the seat activate only after PayPal confirms a completed USD 149.00 capture; `/api/health` and `/api/billing/offer` report the live payment status.
- **Live Workers AI calls in local tests**: unit and integration tests use a deterministic fake AI binding. A real Workers AI call requires the deployed Worker with the `AI` binding (see docs for the live verification checklist).
- **Automated prospect discovery**: a source-backed discovery agent at `/api/agents/prospect-discovery` reads public business data (Wikidata SPARQL, GLEIF LEI API, DNS-over-HTTPS MX checks). Only published business emails are kept; a missing email stays null with a rejection reason. Accepted records are review-only research leads (contact not permitted, no outreach sent) with source URL, license, collection time and verification time.
- **Provider webhooks and unsubscribe-link endpoints**: not implemented; required before any future sending path.

## Database migrations

- `migrations/0001_schema_baseline.sql` — baseline schema.
- `migrations/0002_auth_sessions.sql` — session table.
- `migrations/0003_organizations.sql` — organizations, memberships, invitations.
- `migrations/0004_application.sql` — additive application schema: alters `users` (adds `email_verified`, `active_organization_id`) and `organizations` (adds `plan`), and creates tenant-scoped tables including `auth_tokens` (the single account-token table).
- `migrations/0005_founding_offer_payments.sql` — Founding 100 payment ledger, active-seat uniqueness, verification/release columns, and `billing_invoices`. Renamed from the earlier branch file `0004_founding_offer_payments.sql` to remove the duplicate 0004 number.
- `migrations/0006_ai_workflows.sql` — `ai_workflows`, `ai_workflow_steps`, and `ai_agent_runs` for durable agent workflows and AI usage logging.

All migrations are additive. The conflicting `0005_account_tokens.sql` branch migration was removed; account verification and password reset use the existing `auth_tokens` table through one token module (`src/account-token-store.js`).

## Local development

Requires Node.js 24 or later (tests use `node:sqlite`).

```bash
npm install
npm test
npx wrangler deploy --dry-run
```

To run locally:

```bash
# Local-only secrets file (never commit it)
{ echo "SESSION_SIGNING_KEY=$(openssl rand -hex 32)"; echo "ADMIN_API_KEY=$(openssl rand -hex 24)"; } > .dev.vars

npx wrangler d1 migrations apply ai-business-growth-agent --local
npx wrangler dev --ip 0.0.0.0 --port 3000
```

Then open http://localhost:3000/ for the public site, `/signup` to create an account, `/app` for the workspace, and `/admin` for platform administration (enter the local `ADMIN_API_KEY`).

## Workspace interface preview

A static, isolated UI concept is available at [prototypes/workspace-preview.html](prototypes/workspace-preview.html). It uses fictional sample content only and is not served by the Worker or connected to customer data.

## Engineering release criteria and operations

See [docs/PRODUCT_IMPLEMENTATION.md](docs/PRODUCT_IMPLEMENTATION.md), [docs/OPERATIONS_AND_COSTS.md](docs/OPERATIONS_AND_COSTS.md), [docs/AI_AGENTS.md](docs/AI_AGENTS.md), [docs/FOUNDING_CUSTOMER_OFFER.md](docs/FOUNDING_CUSTOMER_OFFER.md), and [docs/OUTREACH_COMPLIANCE_GATES.md](docs/OUTREACH_COMPLIANCE_GATES.md).
