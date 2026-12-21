# Security and launch plan

## Verified starting point

- Cloudflare Worker: `ai-business-growth-agent`
- D1 binding: `DB`
- KV binding: `KV`
- Existing Worker secret name: `ADMIN_API_KEY` (value must never be committed)
- Public landing page and `/api/health` are live.
- Health currently reports AI, email, and payments as not configured.
- The existing D1 database has zero users, leads, campaigns, and subscriptions at the last verified inspection.

## Required before customer onboarding

1. **Authentication:** implement a reviewed authentication/session design with password hashing, CSRF protections where relevant, secure HttpOnly cookies, session rotation, expiry, and rate limiting. Never use `ADMIN_API_KEY` as a customer session secret.
2. **Tenant isolation:** every customer-owned query must include the authenticated `user_id`. Reject records without an owner. Do not trust a client-supplied owner ID.
3. **Schema hardening:** the current `leads`, `campaigns`, `activities`, and `tasks` tables permit nullable `user_id`. Audit existing rows, then plan a tested table-rebuild migration to enforce ownership. Do not run a destructive migration without a backup and explicit approval.
4. **Authorization:** separate customer, agency, and platform-admin permissions. Check ownership on reads, writes, exports, notes, tasks, and campaign operations.
5. **Billing:** verify provider webhook signatures, deduplicate event IDs, reconcile subscription state server-side, and never grant paid limits based only on a browser redirect.
6. **Email compliance:** require human approval before sending; implement unsubscribe, suppression lists, bounce handling, sender identity, and per-tenant rate limits. Do not scrape or email people in ways that violate applicable law or provider terms.
7. **AI controls:** use an approved provider only after configuration and cost approval. Treat fetched web content as untrusted input; validate outputs and prevent prompt-injection from triggering actions.
8. **Operations:** add structured logs without secrets or unnecessary personal data, backups, migrations, health checks, and abuse monitoring.

## Release policy

- Work on feature branches and open pull requests.
- Do not merge to `main` or deploy production changes without explicit approval.
- Do not send outreach or charge customers without explicit authorization.
- Never commit API keys, passwords, OAuth tokens, customer data, or production exports.

## Immediate next engineering milestone

Build and test tenant-aware API handlers only after the authentication mechanism and secret-management path are approved. Then add billing in test mode, followed by compliant email integration. The current landing page is an early-access page, not a complete paid SaaS product.
