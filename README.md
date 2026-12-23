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
- **Campaigns**: deterministic template draft generation from workspace settings and prospect context, submit for review, human approval (owner/admin only, with explicit confirmation and re-check of eligibility), pause and resume. Approval **never sends**. After approval an owner/admin can explicitly queue the approved messages (Resend) when the operator enables outreach; while `OUTREACH_TEST_RECIPIENTS` is set, only allowlisted controlled test inboxes can receive mail.
- **Inbox**: manual reply logging with transparent keyword classification (interested, not interested, opt-out, neutral, etc.).
- **Follow-ups**: task queue with due/overdue state, blocking reasons for missing permission, provenance, or suppression, and pause handling.
- **AI agents (Workers AI + Agents SDK)**: six specialized agents (market analysis, prospect discovery, data extraction, growth strategy, campaign copywriting, follow-up analysis) run as a durable six-step workflow. State and outputs are persisted in D1; the Agents SDK Durable Object queue drives the steps and resumes interrupted workflows. Extraction preview validates records server-side before any import. See [docs/AI_AGENTS.md](docs/AI_AGENTS.md).
- **SCALEFLOW General Manager (feature branch)**: one owner-only GitHub command entry point delegates to the six existing specialists and the existing `GrowthOpsAgent` queue. The first allowlisted command compares US Staffing & Recruitment with US MSP / IT Services using the existing public Wikidata discovery and website/email verification path. It stores research ledger records without importing CRM leads, sends no email, creates no campaign and spends no paid-provider credits. GitHub OIDC authenticates the workflow without a shared webhook secret; the Worker pins the issuer, audience, repository, main-branch workflow ref, owner numeric ID, issue #7 and exact command. Results are posted back to the issue after durable execution. See [docs/AI_AGENTS.md](docs/AI_AGENTS.md).
- **Plans and usage**: Starter, Pro, and Agency plans with server-side monthly quotas for prospects, campaign drafts, reports, and AI agent runs. A verified Founding 100 payment grants Agency-level limits for 365 days.
- **Founding 100 payments (automatic PayPal Live)**: USD 149 one-time for 365 days, first 100 verified companies, no auto-renew. The server creates a PayPal Orders API v2 order bound to the owner workspace, redirects to PayPal Checkout, captures on return after ownership/amount checks, and activates the seat and 365 days only after PayPal confirms a completed USD 149.00 capture through the verified webhook or capture response. Webhook signatures are verified against PayPal, events are deduplicated, and denial/refund/reversal/dispute release the seat and void the invoice. Requires `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_WEBHOOK_ID`, and `PAYPAL_API_BASE=https://api-m.paypal.com`. Manual claim remains visible only when automatic checkout is unavailable. See [docs/FOUNDING_CUSTOMER_OFFER.md](docs/FOUNDING_CUSTOMER_OFFER.md).
- **Super Admin panel** (`/admin`): requires `ADMIN_API_KEY`; account/workspace overview, schema readiness, plan changes, payment verification/release, AI usage and errors, platform pause controls, audit log, and marking a test account email as verified.
- **Autonomous prospect discovery + enrichment**: a 5-minute scheduler runs a source-backed discovery pass once per 24 hours per workspace (`discovery_enabled` default 1) and owners/admins can run it on demand at `POST /api/agents/prospect-discovery`. Sources: Wikidata SPARQL, GLEIF LEI verification, Cloudflare DNS-over-HTTPS MX checks. A website enrichment pass reads each company's own public homepage/contact/about/team pages (bounded, same-origin) to extract publicly listed decision-maker names/titles and MX-verified published business emails. No email or name is invented; missing values stay null with a rejection reason. Discovered records keep source URL, license, collection time and verification time and are imported as review-only (`contact_permitted = 0`) until a human confirms permission.
- **Resend outbound campaigns + global 100/day cap**: when `EMAIL_PROVIDER=resend`, `EMAIL_API_KEY`, `EMAIL_FROM` and `OUTREACH_ENABLED=true` are set, an owner/admin can send an approved campaign (`POST /api/campaigns/:id/send`). Every message is checked server-side for suppression and explicit contact permission, includes a hashed unsubscribe link and `List-Unsubscribe` header, and is delivered through Resend. The global 100 emails/day ceiling is enforced atomically in D1 (`daily_send_totals`) before each delivery; failed deliveries release the slot. Optional `OUTREACH_TEST_RECIPIENTS` restricts all outbound mail to an explicit controlled-recipient allowlist (other recipients are held, not sent).
- **Automated inbound email and reply processing**: `POST /api/webhooks/inbound` verifies Resend/Svix signatures or an HMAC-SHA256 shared secret (`INBOUND_WEBHOOK_SECRET` or `RESEND_WEBHOOK_SECRET`), then deduplicates by provider event id. Resend `email.received` metadata is enriched by fetching the body from the Resend receiving API. Replies are classified, stored in the inbox timeline, create a human review task, and stop active follow-up sequences. Opt-outs, bounces and complaints suppress the contact immediately, exclude drafts/queue rows and stop sequences.
- **Autonomous follow-up sequences**: sending an approved campaign enrolls each recipient. A deterministic sequence queues follow-up 1 at 72 hours and follow-up 2 at 7 days only if the initial message was actually sent, the contact is still permitted and not suppressed, and no reply/opt-out/bounce occurred. Sequences use the same global queue and 100/day ceiling and stop automatically on any reply, opt-out, bounce, complaint or suppression. Owners/admins can inspect `GET /api/sequences`, stop one, or process due follow-ups now.
- **Public health and status**: `GET /api/health` reports `outreachSending`, `outreachMode`, `inboundEmail`, `prospectDiscovery`, `followUpSequences`, and live PayPal status. `GET /api/sending/quota` reports the 100/day usage for an authenticated workspace.
- **Observability**: structured request/error logs, request ids, per-call AI usage rows (`estimated_tokens`, latency, status, error code), admin AI usage dashboard, platform pause controls. See [docs/OPERATIONS_AND_COSTS.md](docs/OPERATIONS_AND_COSTS.md).
- **Audit log**: records signup, login, workspace, membership, invitation, prospect, campaign, suppression, export, payment, AI workflow, admin, and opt-out events.
- **Account controls**: JSON account export, CSV prospect export, account deletion with workspace ownership safeguards. Accounts with payment records cannot self-delete because financial records must be retained.

## Operator gates and honest limits

- **Outbound outreach sending is off unless explicitly enabled**: `EMAIL_PROVIDER=resend` with `EMAIL_API_KEY`/`EMAIL_FROM` and `OUTREACH_ENABLED=true`. The `EMAIL_PROVIDER=capture` option is a test-only hook. While `OUTREACH_TEST_RECIPIENTS` is set, only those controlled test inboxes can receive outbound mail; all other recipients are held (`held_allowlist`) and never sent. No campaign is sent without owner/admin approval.
- **Monthly self-serve billing**: the monthly Starter/Pro/Agency prices are reference limits. The only purchase path is the Founding 100 offer.
- **Live PayPal capture testing**: automated tests use a mocked PayPal API. A real capture moves real funds and requires the owner's explicit approval; the live webhook registration must also be confirmed with the admin status endpoint.
- **Live Workers AI calls in local tests**: unit and integration tests use a deterministic fake AI binding. A real Workers AI call requires the deployed Worker with the `AI` binding (see docs for the live verification checklist).
- **Inbound email receiving domain**: the webhook is implemented and verified, but the provider (Resend) must have a receiving domain with MX records configured before real inbound replies are delivered to it.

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

## Standalone B2B lead pipeline (Python)

The `pipeline/` folder contains a separate Python service for live intent discovery, decision-maker enrichment, email verification through Reacher, AI qualification, and CSV export. See [pipeline/README.md](pipeline/README.md). It needs `SERPER_API_KEY`, `GEMINI_API_KEY`, and `REACHER_API_URL`. It does not change the Cloudflare Worker.

## Engineering release criteria and operations

See [docs/PRODUCT_IMPLEMENTATION.md](docs/PRODUCT_IMPLEMENTATION.md), [docs/OPERATIONS_AND_COSTS.md](docs/OPERATIONS_AND_COSTS.md), [docs/AI_AGENTS.md](docs/AI_AGENTS.md), [docs/FOUNDING_CUSTOMER_OFFER.md](docs/FOUNDING_CUSTOMER_OFFER.md), and [docs/OUTREACH_COMPLIANCE_GATES.md](docs/OUTREACH_COMPLIANCE_GATES.md).
