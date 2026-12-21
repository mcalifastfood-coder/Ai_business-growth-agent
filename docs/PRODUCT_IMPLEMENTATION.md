# Product implementation status

This document describes the implemented multi-tenant SaaS application in this repository and separates working capabilities from owner-gated items.

## Status matrix

| Capability | Status | Notes |
| --- | --- | --- |
| Public marketing and legal pages (`/`, `/pricing`, `/faq`, `/privacy`, `/terms`, `/contact`) | Implemented | Server-rendered, strict CSP, no external scripts. |
| Signup, login, logout, session, password reset, email verification | Implemented | Email delivery for verification/reset requires a configured provider; unconfigured state is reported honestly (`delivery: "not_configured"`). |
| Sessions and CSRF | Implemented | Signed `__Host-sid` cookie + D1 session record; `__Host-csrf` double-submit + Origin check on unsafe `/api/*` routes. |
| Rate limiting | Implemented | KV fixed-window buckets; fail closed with 503 when KV is unavailable. |
| Workspaces, roles, invitations, member lifecycle | Implemented | Roles: owner, admin, member, viewer. Invitations use one-time hashed tokens and matching-email acceptance. |
| Prospect storage with provenance | Implemented | Required fields: source, source URL, collection time, lawful basis, explicit contact permission. |
| Prospect import/export | Implemented | Import validates records, skips duplicates and suppressed emails; CSV export is tenant-scoped. |
| Lead scoring | Implemented | Deterministic rule-based scoring with stored factors; never authorizes outreach. |
| Tasks and follow-up queue | Implemented | Blocking reasons for missing permission, missing provenance, suppression, or pause states. |
| Campaign drafts and approval | Implemented (draft-only) | Deterministic drafts, submit for review, owner/admin approval with confirmation and eligibility re-check, pause/resume. No message is sent. |
| Inbox reply logging and opt-out suppression | Implemented | Keyword classification; opt-out replies suppress the contact immediately and exclude approved/draft messages. |
| Reports and recommendations | Implemented | Computed from tenant records in a bounded date range; definitions are included in responses. |
| Usage metering and plans | Implemented | Starter $49, Growth $99, Agency $499 from a static catalog. Billing is not configured. |
| Account export and deletion | Implemented | Owner delete requires sole active member; workspace data cascade-deleted; audit rows kept without personal identifiers. |
| Platform admin panel | Implemented | Requires `ADMIN_API_KEY`; platform pause flags in KV; schema and audit views. |
| Durable agent endpoint | Metadata only | WebSocket upgrades disabled; background access honors the platform jobs pause flag. |
| Outbound email sending | Not enabled (gated) | No provider configured, no send path exists. |
| Billing checkout and webhooks | Not enabled (gated) | Owner must choose and configure a payment provider before charging. |
| External AI providers | Not enabled | Deterministic rules only. |
| Automated prospect discovery/enrichment | Not implemented | Prospect data enters only through validated manual/import paths. |
| Provider webhooks / unsubscribe links | Not implemented | Required before any real sending is enabled. |

## Workspace dashboard

`/app` renders a dark ScaleFlow-style **Growth Overview** dashboard built only from real workspace rows:

- Header with workspace name, reporting-period selector (7, 14, 30, or 90 days), and a Filter link to the Leads filters.
- Five KPI cards with period-over-period deltas and sparklines: Qualified Leads, Conversations, Approved Drafts, Follow-ups Planned, Customers. A non-zero value with zero previous activity shows "New" instead of a made-up percentage.
- "Prospect Growth Over Time" area chart (cumulative prospects) with Daily, Weekly, and Monthly tabs.
- "Top Prospect Sources" donut with percentages from the prospect `source` field.
- "Conversion Funnel" from Leads to Qualified to Approved Drafts to Customers.
- "Performance Summary" with this week vs the prior 7 days plus 7-day sparklines.
- Recommendations for human review and recent activity panels.

`GET /api/overview?days=30` returns the existing metrics plus a `dashboard` object with these aggregates; unsupported `days` values fall back to 30. No sample or fabricated dashboard data is returned. Plan usage lives on the Billing page.

## API surface

Public:

- `GET /api/health` (minimal, no customer data or secret values)
- `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout`
- `GET /api/auth/session`
- `POST /api/auth/password/forgot`, `POST /api/auth/password/reset`
- `POST /api/auth/email/verify/request`, `POST /api/auth/email/verify/confirm`
- `GET /api/invitations/preview?token=…`

Authenticated (session cookie + CSRF on unsafe methods):

- Account/workspace: `GET /api/me`, `GET/PATCH /api/workspace`, `PATCH /api/workspace/settings`, `POST /api/workspace/automation`, `POST /api/workspace/switch`, `GET /api/workspace/members`, `PATCH /api/workspace/members/:userId`, `GET/POST /api/workspace/invitations`, `POST /api/workspace/invitations/:id/revoke`, `POST /api/invitations/accept`, `POST /api/account/export`, `POST /api/account/delete`
- Dashboard: `GET /api/overview`, `GET /api/reports`, `GET /api/usage`, `GET /api/integrations`
- Prospects: `GET/POST /api/leads`, `POST /api/leads/import`, `GET /api/leads/export`, `GET/PATCH/DELETE /api/leads/:id`, `POST /api/leads/:id/notes`, `POST /api/leads/:id/score`, `POST /api/leads/:id/suppress`
- Tasks: `GET/POST /api/tasks`, `PATCH /api/tasks/:id`, `GET /api/follow-ups`
- Campaigns: `GET/POST /api/campaigns`, `GET /api/campaigns/:id`, `POST /api/campaigns/:id/submit`, `POST /api/campaigns/:id/approve`, `POST /api/campaigns/:id/pause`, `POST /api/campaigns/:id/resume`
- Inbox: `GET /api/inbox`, `POST /api/inbox/replies`

Admin (`ADMIN_API_KEY` via `x-admin-key` or `Authorization: Bearer`):

- `GET /api/admin/overview`, `GET /api/admin/organizations`, `GET /api/admin/users`, `GET /api/admin/audit`
- `GET/POST /api/admin/controls`
- `POST /api/admin/users/:userId/verify-email`

## Tenant isolation model

- The tenant is resolved only from the verified session cookie, D1 session record, and active organization membership on the server.
- Client-supplied `organizationId`, user ids, roles, plans, or quota values are ignored.
- Every tenant-owned query and write filters by `organization_id = ?` from the verified principal; cross-tenant record ids return 404.
- Missing rows, invalid ids, or mismatched resource ids fail closed.
- The platform admin key is separate from customer sessions and is never accepted as a customer credential.

## Plan catalog and billing

| Plan | Price/month | Prospects | Campaign drafts | Reports |
| --- | --- | --- | --- | --- |
| Starter | $49 | 250 | 100 | 30 |
| Growth | $99 | 2,000 | 1,000 | 200 |
| Agency | $499 | 10,000 | 5,000 | 1,000 |

Billing is not configured: the API reports `billing.configured = false`, `liveChargesEnabled = false`, and plan upgrades/checkout are disabled. Plan changes require owner decisions and a configured payment provider with verified webhooks.

## Email and AI modes

- AI: deterministic rules only (`lead-scoring`, `campaign-drafts`, `reply-classifier`, `growth-recommendations`). No external AI calls.
- Email: `EMAIL_PROVIDER=capture` stores messages in `EMAIL_CAPTURE` for tests only; `resend` is only reported when explicitly configured with sender/domain settings; otherwise email delivery status is `not_configured`. No outbound outreach is sent under any configuration.

## Security controls

- Content-Security-Policy: `default-src 'none'`, `script-src 'self'`, `frame-ancestors 'none'`, `base-uri 'none'`, `form-action 'self'`; inline styles only where needed for layout.
- Cookies: `__Host-sid` (HttpOnly, Secure, SameSite=Lax), `__Host-csrf` (Secure, SameSite=Strict).
- CSRF: Origin check + double-submit token on all unsafe customer routes.
- SQL: parameterized queries throughout; LIKE input escaped.
- Passwords: PBKDF2-SHA-256 (600,000 iterations, executed as six chained 100,000-iteration rounds because Workers WebCrypto caps a single call at 100,000) with per-user salt; login uses a dummy hash to equalize timing.
- Tokens (invitations, password reset, email verification): random values shown or emailed once; only SHA-256 hashes stored.
- Audit: security-relevant actions recorded; admin key and signing key never returned in responses.

## Live migration and rollback notes

- Application migration `0004_application.sql` is additive: it adds two columns to `users`, one to `organizations`, and new tables with indexes.
- Before applying to live D1, export a backup with `npx wrangler d1 export ai-business-growth-agent --remote --output=backups/<timestamp>.sql` and verify restore on a staging copy.
- Rollback for data: restore the D1 export taken immediately before migration (import into the live database or replace via the Cloudflare dashboard/API), then redeploy the previous Worker version.
- Code rollback: redeploy the previously known-good Worker deployment from the Cloudflare dashboard or `wrangler rollback`.
- `SESSION_SIGNING_KEY` is a Worker secret created without displaying its value; rotating it invalidates all existing sessions.
