# SCALEFLOW Operations Runbook

This runbook covers daily operations for the customer-acquisition and email engine.
It follows the rules in `docs/EXECUTION_PLAN_CUSTOMER_ACQUISITION_EMAIL_ENGINE.md`.

## 1. Secrets and configuration

Set these in Cloudflare (Workers → Settings → Variables and Secrets). Never put values in GitHub.

- `ADMIN_API_KEY` — platform admin key (required, 16+ chars).
- `SESSION_SIGNING_KEY` — session signing key.
- `POLAR_API_KEY`, `POLAR_WEBHOOK_SECRET`, `POLAR_PRODUCT_ID` (optional), `POLAR_CHECKOUT_URL` (optional).
- `EMAIL_PROVIDER`, `EMAIL_API_KEY`, `EMAIL_FROM`, `EMAIL_REPLY_TO`.
- `RESEND_API_KEY` (alternate name for `EMAIL_API_KEY`).
- `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION` (for SES).
- `MAILGUN_API_KEY`, `MAILGUN_DOMAIN`, `MAILGUN_WEBHOOK_SECRET`.
- `POSTMARK_SERVER_TOKEN` (or `POSTMARK_API_TOKEN`), `POSTMARK_WEBHOOK_SECRET`.
- `INBOUND_WEBHOOK_SECRET` or `RESEND_WEBHOOK_SECRET`.
- `OUTREACH_ENABLED` (true only when ready to send).
- `OUTREACH_TEST_RECIPIENTS` (comma list; restricts sends to owned test addresses).
- `HAPPYDELIVER_URL`, `HAPPYDELIVER_TOKEN` (optional).
- `PROVIDER_FAILURE_THRESHOLD` (optional, default 5).
- `PROVIDER_BOUNCE_STOP_THRESHOLD` (optional, default 10).

## 2. Discovery run

- Trigger: cron every 5 minutes calls `runScheduledCycle`. Manual: `POST /api/admin/automation/run` with admin key.
- Sources: Wikidata (company discovery), GLEIF (LEI verification only), Cloudflare DoH (MX).
- Each run is recorded in `discovery_runs` with status, counts, and errors.
- View runs: `GET /api/admin/discovery-runs`.
- A failed source does not stop other sources.

## 3. Campaign approval flow

1. Create campaign: `POST /api/campaigns`.
2. Submit for review: `POST /api/campaigns/:id/submit`.
3. Approve (owner/admin): `POST /api/campaigns/:id/approve`.
4. Send (owner/admin, approved only): `POST /api/campaigns/:id/send`.
5. Pause/resume: `POST /api/campaigns/:id/pause` or `/resume`.

Rules:
- No message sends without explicit approval.
- Suppressed or non-permitted contacts are excluded at send time.
- Daily limit is 100 messages total across all providers.

## 4. Delivery monitoring

- Admin sending dashboard: `GET /api/admin/sending`.
- Queue stats by status: `GET /api/admin/sending-queue`.
- Daily totals: last 7 days in dashboard.
- Provider health: `GET /api/admin/provider-health`.
- Reset a provider: `POST /api/admin/provider-health/reset` with `{ "provider": "resend" }`.

Delivery statuses: submitted, accepted, delivered, inbox, spam, promotions, opened, clicked, bounced, complained. "Delivered" is not "Inbox".

## 5. Bounce and complaint handling

- Inbound webhooks update `send_queue` and `prospects` automatically.
- Bounced/complained recipients are added to `suppressions`.
- Their sequences and tasks are stopped.
- Audit log records the event.
- Provider health is updated; if bounce/complaint count in 24h exceeds the threshold, the provider is marked unhealthy and sends pause.

## 6. Provider health and circuit breaker

- A provider is marked `unhealthy` after 5 consecutive technical failures or after the bounce/complaint threshold is reached.
- An unhealthy provider is skipped; messages stay queued (not lost).
- No fallback is used to bypass blocks.
- Admin resets health after investigating the root cause.

## 7. Kill switch

- Pause outreach: `POST /api/admin/controls` with `{ "pauseOutreach": true }`.
- Pause background jobs: `{ "pauseJobs": true }`.
- Read status: `GET /api/admin/controls`.

## 8. Rollback

- Code: revert the commit and redeploy via `npx wrangler deploy` (owner approval required).
- Database: migrations are additive only; no data deletion. Restore from Cloudflare D1 backup if needed.
- Secrets: remove or rotate in Cloudflare; never in GitHub.

## 9. Seed inbox testing (not yet configured)

- Requires owned test accounts on Gmail, Outlook, and Yahoo.
- Record placement as inbox/spam/promotions/unknown.
- Never guess placement; mark unknown when unverified.

## 10. Backups and safety

- Do not delete D1 data.
- Keep `OUTREACH_TEST_RECIPIENTS` set during testing.
- Do not raise the 100/day limit without owner approval.
- Do not send real campaigns without owner approval.
