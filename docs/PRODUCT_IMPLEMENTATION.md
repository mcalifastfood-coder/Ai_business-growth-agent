# Product implementation status

This document describes the implemented multi-tenant SaaS application and separates working capabilities from owner-gated items and honest limits.

## Status matrix

| Capability | Status | Notes |
| --- | --- | --- |
| Public marketing and legal pages (`/`, `/pricing`, `/faq`, `/privacy`, `/terms`, `/contact`) | Implemented | Server-rendered, strict CSP, no external scripts. Pricing shows Founding 100 ($149, 365 days, first 100, no auto-renew) and monthly reference limits. |
| Signup, login, logout, session | Implemented | PBKDF2-SHA-256 (six chained 100k rounds), signed `__Host-sid` cookie + D1 session, CSRF double-submit + Origin check, KV rate limits fail closed. |
| Email verification and password reset | Implemented | One unified token store (`auth_tokens` via `src/account-token-store.js`), single use, hashed, expiring. Signup sends verification when delivery is configured; without a provider, status is reported honestly as `not_configured`. |
| Workspaces, roles, invitations, member lifecycle | Implemented | Roles owner, admin, member, viewer enforced server-side; one-time invitation tokens. |
| Prospect storage with provenance | Implemented | Required source, source URL, collection time, lawful basis, explicit contact permission. |
| Prospect import/export | Implemented | Validated import skips duplicates/suppressed; tenant-scoped CSV export. |
| Lead scoring | Implemented | Deterministic rule-based scoring with stored factors; never authorizes outreach. |
| Tasks and follow-up queue | Implemented | Blocking reasons for missing permission/provenance, suppression, pause states. |
| Campaign drafts, approval and sending | Implemented (gated) | Deterministic template drafts, submit, human approval with confirmation and eligibility re-check, pause/resume. After approval an owner/admin can explicitly send via Resend when `OUTREACH_ENABLED=true`; suppression/permission checks run again at enqueue and delivery. Optional `OUTREACH_TEST_RECIPIENTS` allowlist holds all non-allowlisted recipients. |
| AI agents (Workers AI) | Implemented | Six specialized agents in a durable six-step workflow with validated JSON, server-side extraction validation, resume after restart, quota metering, and usage logs. Live calls need the AI binding deployed. |
| Agents SDK queue and recovery | Implemented | `GrowthOpsAgent` Durable Object queues workflow steps with retries and a 300-second stalled-workflow recovery schedule. Server-only methods; WebSocket disabled. |
| Inbox reply logging and opt-out suppression | Implemented | Keyword classification; opt-out suppresses immediately and excludes drafts/follow-ups. |
| Reports and recommendations | Implemented | Computed from tenant rows in a bounded range with definitions in responses. |
| Plans and usage metering | Implemented | Starter, Pro, Agency with monthly quotas for prospects, campaign drafts, reports, and AI runs. Effective plan uses active Founding 100 entitlement. |
| Founding 100 payments and invoices | Implemented (Polar automatic + manual fallback) | $149 one-time / 365 days / first 100 verified companies / no auto-renew via Polar Checkout. Verified `order.paid` webhook → atomic seat assignment + paid invoice; refund releases seat and voids invoice. Manual claim → operator verification remains available when automatic checkout is unavailable. |
| Super Admin panel (`/admin`) | Implemented | `ADMIN_API_KEY` only. Overview counts, organizations + plan change, users, payments verify/release, AI usage/errors, pause controls, audit log. |
| Observability | Implemented | Structured JSON request logs, request ids, error names, latency, per-call AI usage rows; `[observability] enabled = true`. |
| Account export and deletion | Implemented | Owner delete requires sole active member; workspace data cascade-deleted; audit rows kept without user id. Accounts with payment records cannot self-delete (financial retention) and receive a clear 409 message. |
| Outbound email sending (outreach) | Implemented (gated) | Resend delivery for approved campaigns with unsubscribe links and `List-Unsubscribe` headers. Requires `EMAIL_PROVIDER=resend`, `EMAIL_API_KEY`, `EMAIL_FROM`, `OUTREACH_ENABLED=true`. Global 100 emails/day ceiling reserved atomically in D1 before delivery. Test allowlist mode holds non-allowlisted recipients. |
| Monthly self-serve billing | Not enabled | Monthly plan prices are reference limits; only the Founding 100 offer is purchasable. |
| Automatic Polar checkout / webhooks | Implemented (live ready) | Founding 100 uses Polar Checkout: `POST /api/billing/polar/checkout` creates a USD 149.00 checkout bound to the owner workspace (`external_customer_id` + metadata), and `POST /api/webhooks/polar` verifies Standard Webhooks signatures with `POLAR_WEBHOOK_SECRET`, deduplicates event ids, and handles `order.paid`, `order.refunded`, and paid `order.updated`/`checkout.updated`. A seat and 365-day access activate only after a verified USD 149.00 paid order. Requires `POLAR_API_KEY`, `POLAR_WEBHOOK_SECRET`, and `POLAR_PRODUCT_ID` (optional; looked up if absent). `GET /api/admin/polar/status` and `POST /api/admin/polar/webhook` are admin-key endpoints for readiness checks and idempotent webhook registration. |
| Autonomous prospect discovery + enrichment | Implemented | Daily scheduler + on-demand `POST /api/agents/prospect-discovery`: Wikidata SPARQL plus configured providers (Google Places, Serper, Apify) for company discovery; QuickEnrich for decision makers and business emails; ZeroBounce for independent mailbox verification; GLEIF LEI verification; DNS-over-HTTPS MX checks. Each provider runs isolated under a daily budget and is metered in `api_usage_events`. Every accepted record keeps provenance (source, URL, license, collection time) and verification evidence. Only ZeroBounce `valid` counts as valid email; MX-only is `unknown`. Lead scoring separates email validity from buying intent. Discovered records are review-only (`contact_permitted = 0`); auto-draft campaign preparation only creates drafts for already-permitted prospects with verified emails and never sends. |
| Automated inbound email / reply processing | Implemented | `POST /api/webhooks/inbound` verifies Resend/Svix signatures or HMAC-SHA256 (`INBOUND_WEBHOOK_SECRET`/`RESEND_WEBHOOK_SECRET`), deduplicates events, fetches Resend received-email bodies, classifies replies, logs them to the timeline, creates human review tasks, and suppresses opt-outs/bounces/complaints. |
| Autonomous follow-up sequences | Implemented | Approved-campaign recipients are enrolled; deterministic follow-ups at 72 hours and 7 days are queued only if the initial message was sent and the contact is permitted/not suppressed. Any reply, opt-out, bounce, complaint or suppression stops the sequence. |
| Provider webhooks / unsubscribe links | Implemented | Resend/Svix + HMAC inbound webhook (replies, bounces, complaints, delivered, deferred, opened, clicked), Polar webhook, tokenized public `/unsubscribe` endpoint with suppression. |

## Workspace dashboard

`/app` renders a dark ScaleFlow-style **Growth Overview** dashboard built only from real workspace rows (header, period selector, KPI cards with real deltas/sparklines, cumulative prospect chart with Daily/Weekly/Monthly tabs, source donut, funnel, weekly performance summary, recommendations, activity). `GET /api/overview?days=7|14|30|90` returns the existing metrics plus `dashboard`; unsupported values fall back to 30. No sample or fabricated dashboard data is returned. Plan usage lives on the Billing page.

## API surface

Public:

- `GET /api/health` (minimal, no customer data or secret values, no storage reads)
- `GET /api/billing/offer`
- `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout`
- `GET /api/auth/session`
- `POST /api/auth/password/forgot`, `POST /api/auth/password/reset`
- `POST /api/auth/email/verify/request`, `POST /api/auth/email/verify/confirm`
- `GET /api/invitations/preview?token=…`

Authenticated (session cookie + CSRF on unsafe methods):

- Account/workspace: `GET /api/me`, `GET/PATCH /api/workspace`, `PATCH /api/workspace/settings`, `POST /api/workspace/automation`, `POST /api/workspace/switch`, `GET /api/workspace/members`, `PATCH /api/workspace/members/:userId`, `GET/POST /api/workspace/invitations`, `POST /api/workspace/invitations/:id/revoke`, `POST /api/invitations/accept`, `POST /api/account/export`, `POST /api/account/delete`
- Dashboard: `GET /api/overview`, `GET /api/reports`, `GET /api/usage`, `GET /api/integrations`
- AI: `GET/POST /api/ai/workflows`, `GET /api/ai/workflows/:id`, `POST /api/ai/workflows/:id/resume`, `POST /api/ai/extract`
- Billing: `GET /api/billing`, `POST /api/billing/payments/claim` (owner only), `POST /api/billing/polar/checkout`
- Prospects: `GET/POST /api/leads`, `POST /api/leads/import`, `GET /api/leads/export`, `GET/PATCH/DELETE /api/leads/:id`, `POST /api/leads/:id/notes`, `POST /api/leads/:id/score`, `POST /api/leads/:id/suppress`
- Tasks: `GET/POST /api/tasks`, `PATCH /api/tasks/:id`, `GET /api/follow-ups`
- Campaigns: `GET/POST /api/campaigns`, `GET /api/campaigns/:id`, `POST /api/campaigns/:id/submit`, `POST /api/campaigns/:id/approve`, `POST /api/campaigns/:id/pause`, `POST /api/campaigns/:id/resume`
- Inbox: `GET /api/inbox`, `POST /api/inbox/replies`
- Discovery and automation: `GET/POST /api/agents/prospect-discovery`, `GET /api/data-providers`, `POST /api/campaigns/:id/send`, `GET /api/sending/quota`, `GET /api/sequences`, `POST /api/sequences/:id/stop`, `POST /api/sequences/process`
- Webhooks: `POST /api/webhooks/polar`, `POST /api/webhooks/inbound` (Resend/Svix or HMAC signed), `GET/POST /unsubscribe`

Admin (`ADMIN_API_KEY` via `x-admin-key` or `Authorization: Bearer`):

- `GET /api/admin/overview`, `GET /api/admin/organizations`, `GET /api/admin/users`, `GET /api/admin/audit`
- `GET/POST /api/admin/controls`, `POST /api/admin/users/:userId/verify-email`
- `PATCH /api/admin/organizations/:id/plan`, `GET /api/admin/payments`, `POST /api/admin/payments/:id/verify`, `POST /api/admin/payments/:id/release`, `GET /api/admin/ai-usage`
- `GET /api/admin/dashboard`, `GET /api/admin/dashboard/export`, `POST /api/admin/data-providers/diagnostics`, `GET /api/admin/polar/status`, `POST /api/admin/polar/webhook`

## Tenant isolation model

- The tenant is resolved only from the verified session cookie, D1 session record, and active organization membership on the server.
- Client-supplied `organizationId`, user ids, roles, plans, or quota values are ignored.
- Every tenant-owned query and write filters by `organization_id = ?` or verified tenant context; cross-tenant record ids return 404. AI workflow reads/resumes and AI usage rows are tenant-scoped; the AI snapshot excludes prospect email addresses.

## Plans and usage

| Plan | Monthly reference price | Prospects / month | Campaign drafts / month | Reports / month | AI runs / month |
| --- | --- | --- | --- | --- | --- |
| Starter | $49 | 250 | 50 | 20 | 100 |
| Pro | $99 | 2,500 | 500 | 100 | 1,000 |
| Agency | $499 | 10,000 | 2,500 | 500 | 5,000 |

- Plan limits are enforced server-side from `src/plan-catalog.js`. Usage is metered per workspace and UTC month in `organization_usage`.
- A verified, unexpired Founding 100 payment grants Agency-level limits for 365 days from the verified payment time (`src/entitlements.js`). There is no auto-renew; after expiry the workspace returns to its stored plan (default Starter).
- Super Admin can change the stored plan. Monthly self-serve billing is not enabled. See [FOUNDING_CUSTOMER_OFFER.md](FOUNDING_CUSTOMER_OFFER.md).

## AI, email, and payments modes

- AI: Cloudflare Workers AI through the `AI` binding (`@cf/meta/llama-3.1-8b-instruct-fast` by default). If the binding is missing, AI endpoints return 503 `ai_not_configured` and deterministic rule features (lead scoring, template drafts, reply classification, recommendations) continue to work. See [AI_AGENTS.md](AI_AGENTS.md).
- Email: `EMAIL_PROVIDER=capture` stores messages in memory for tests; `resend` sends transactional and approved campaign email only when explicitly configured with `EMAIL_API_KEY` and `EMAIL_FROM`; otherwise status is `not_configured`. Outreach requires `OUTREACH_ENABLED=true` and an owner/admin Send action; global ceiling 100 emails/day.
- Payments: automatic Polar Checkout creation plus signature-verified webhooks for paid/refunded orders. Only a verified paid USD 149.00 order activates a seat and 365 days. Manual claim remains as a fallback only when automatic checkout is unavailable. PayPal is removed.

## Security controls

- Content-Security-Policy: `default-src 'none'`, `script-src 'self'`, `frame-ancestors 'none'`, `base-uri 'none'`, `form-action 'self'`; inline styles only where needed for layout.
- Cookies: `__Host-sid` (HttpOnly, Secure, SameSite=Lax), `__Host-csrf` (Secure, SameSite=Strict).
- CSRF: Origin check + double-submit token on all unsafe customer routes (admin routes use the admin key and skip cookie CSRF).
- SQL: parameterized queries throughout; LIKE input escaped.
- Passwords: PBKDF2-SHA-256 (600,000 iterations as six chained 100,000-iteration rounds) with per-user salt; dummy hash equalizes missing-account timing.
- Tokens: one-time random values shown/emailed once; only SHA-256 hashes stored in `auth_tokens` (invitations have their own token hash column).
- Payments: only server-verified completed rows count; amount/currency/offer/term validated; atomic seat cap; manual verification requires explicit operator confirmation; refund/reversal releases seats; full transaction IDs are not written to audit logs or returned in customer billing views (masked suffix only).
- Admin key and signing key are never returned in customer responses; logs never include secrets, cookies, tokens, passwords, query strings, or prospect PII.

## Migrations and rollout

- `0001`–`0004` are applied to live D1.
- `0005_founding_offer_payments.sql` and `0006_ai_workflows.sql` are additive and pending owner approval. `0004_founding_offer_payments.sql` was renamed to 0005, and the duplicate `0005_account_tokens.sql` was removed in favour of `auth_tokens`.
- Backup, restore, deploy, rollback, costs, and the manual payment verification runbook are in [OPERATIONS_AND_COSTS.md](OPERATIONS_AND_COSTS.md).
- `SESSION_SIGNING_KEY` and `ADMIN_API_KEY` are live Worker secrets created without displaying values; rotating the signing key invalidates all sessions.
