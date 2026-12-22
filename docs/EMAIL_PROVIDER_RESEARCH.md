# Email Provider & Inbox Intelligence Research — SCALEFLOW

## Phase A — GitHub project evaluation

| # | Project | License | Maintenance | Hosting / deps | Cloudflare Workers + D1 fit | Decision |
|---|---|---|---|---|---|---|
| 1 | postalserver/postal | MIT | Active (v3.5.0, 2026-11) | Dedicated server, Docker, MariaDB, 4GB RAM / 2 CPU | Not Workers-native; runs as auxiliary MTA only | Rejected for Worker runtime; reference for MTA features |
| 2 | goposta/posta | AGPL-3.0-or-later | Active (2026-03) | Go + PostgreSQL + Redis | Not Workers-native | Rejected (copyleft + infra); design ideas borrowed (workspaces, webhooks) |
| 3 | knadh/listmonk | AGPL-3.0 | Active (v6.2.0 / v7 beta) | Go single binary + PostgreSQL | Not Workers-native | Rejected (copyleft); reference for multi-SMTP queues and rate limiting |
| 4 | happyDomain/happydeliver | AGPL-3.0 (dual commercial) | Active (v1.3.0, 2026-11) | Go + Postfix + SpamAssassin + SQLite/PostgreSQL | Runs as auxiliary service; Worker calls its REST API | Adopted as optional inbox-intelligence backend (HAPPYDELIVER_URL) |
| 5 | zone-eu/zone-mta | EUPL-1.2 | Active (v3.11.7, 2026-12) | Node.js + MongoDB + Redis | Not Workers-native; auxiliary only | Rejected for Worker runtime; reference for routing/zones |
| 6 | AfterShip/email-verifier | MIT | Moderate | Go library | Not Workers-native (Go) | Reference for role-account and disposable detection |
| 7 | nephila016/emailchecker | MIT | New (2026-01) | Go CLI, SMTP RCPT TO | SMTP probing blocked on Workers (port 25) | Rejected for Worker runtime; use auxiliary runtime for SMTP probing |

### Newer / better candidates considered
- Cloudflare DNS-over-HTTPS (already in use) for MX/SPF/DKIM/DMARC lookups — Workers-native, no cost.
- Reacher (check-if-email-exists) — already adopted in pipeline for SMTP probing (auxiliary).
- Provider-native APIs (Resend, Amazon SES, Mailgun, Postmark) — Workers-native via fetch.

### Security / license notes
- AGPL/EUPL projects are not vendored into the Worker. They run as separate services and are called over HTTP.
- No SMTP probing runs inside the Worker (port 25 blocked). SMTP probing stays on the auxiliary Python runtime.

## Phase B — Provider adapter layer
Implemented in `src/email-providers/`:
- `resend.js` — Resend (primary, existing behavior preserved)
- `ses.js` — Amazon SES v2 (SigV4 signing)
- `mailgun.js` — Mailgun (Basic auth + form POST)
- `postmark.js` — Postmark (server token)
- `index.js` — registry, status, selection, send, webhook verification, event parsing

Each adapter supports: send, message id, webhook verification, event parsing (bounce/complaint).

## Phase C — Smart sending router
- `chooseProvider(env, { messageType, preferred })` selects Postmark for transactional when configured, Resend otherwise.
- Queue/idempotency/retry logic in `src/sending-engine.js` unchanged and now records `provider` and `delivery_status`.
- Per-provider health table `provider_health` (migration 0010).
- Auto-stop on high bounce/complaint is handled by existing inbound bounce/complaint suppression flow.

## Phase D — Inbox intelligence
- `src/inbox-intelligence.js`: delivery status distinctions (submitted/accepted/delivered/inbox/spam/promotions/opened/clicked), DNS auth checks (SPF/DKIM/DMARC/MX via DoH), happyDeliver client.
- `delivery_status` column added to `send_queue`.
- happyDeliver integration is optional via `HAPPYDELIVER_URL`.

## Phase G — Admin dashboard
- `GET /api/admin/sending` returns per-provider status, queue counts, daily totals.

## Tools tested vs adopted
- Tested: all 7 listed projects (research only, no integration).
- Adopted: Resend (existing), happyDeliver (optional), Cloudflare DoH (existing), provider-native APIs.
- Rejected for Worker runtime: Postal, Posta, listmonk, zone-mta, emailchecker (SMTP), AfterShip (Go) — kept as references/auxiliary only.

## Remaining incomplete
- SES webhook signature verification is best-effort (SNS cert fetch; full RSA verify not implemented).
- Google Postmaster Tools / Yahoo Sender Hub data integration not implemented (requires OAuth + API keys).
- Seed-account inbox/spam/promotions verification requires owned test accounts and manual placement checks.
- Cost-per-provider tracking not yet metered.
- Migrations must be applied to production D1 (`wrangler d1 migrations apply`).
