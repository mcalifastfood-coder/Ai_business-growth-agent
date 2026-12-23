# SCALEFLOW Launch Rollback Plan — 2026-12-23

## Current state (before production launch)

| Item | Value |
|---|---|
| Production Worker | `ai-business-growth-agent` |
| Production version (rollback target) | **`8c6f14db-b0ef-49fc-afd2-d17ef3d72159`** (100% traffic, deployed 2026-12-23T00:18:26Z) |
| Current production version (after QuickEnrich hotfix) | **`da0f2e8b-24aa-414c-8e8b-8612f6406346`** (100% traffic since 2026-12-23T01:43Z) |
| Launch candidate version | `b74bf143-7d97-4151-bc94-12ec049d607f` (deployed 01:29Z, superseded by the 47da7ad hotfix) |
| Code commit | `cdc77ae` (branch `feature/scale-customer-acquisition-execution-plan`, PR #6) |
| D1 backup before migration 0011 | `backups/d1-pre-0011-2026-12-23.sql` (2.6 MB, local only, gitignored, chmod 700 dir) |
| Migration applied to remote D1 | `0011_scale_flow_launch.sql` (additive columns, `api_usage_events`, `founding_offer_payments` CHECK rebuilt to `provider='polar'`) |
| Row counts after migration | discovered 106, prospects 55, send_queue 608, inbound 3, discovery_runs 21, payments 0, invoices 0 (unchanged except new empty table) |

## Production deploy (only after owner approval)

```bash
npx wrangler versions deploy b74bf143-7d97-4151-bc94-12ec049d607f@100% --yes
```

Post-deploy verification (safe, no campaigns, no real charges):
1. `GET https://ai-business-growth-agent.mcali-fastfood1.workers.dev/api/health` → 200 and `ok:true`.
2. `GET /api/agents/prospect-discovery` → providers configured and no keys.
3. `GET /api/admin/dashboard` with `x-admin-key` → real KPIs, no error.
4. `POST /api/admin/data-providers/diagnostics` with `x-admin-key` → 5 independent results (`ok` or an honest error code; no key values).
5. Confirm cron trigger `*/5 * * * *` still listed: `npx wrangler triggers list` / Cloudflare dashboard.
6. Check D1 row counts and `api_usage_events` growth.

## Rollback — Worker (fast, < 2 minutes)

```bash
npx wrangler versions deploy 8c6f14db-b0ef-49fc-afd2-d17ef3d72159@100% --yes
```

Then verify `GET /api/health` returns 200 and the version in the Cloudflare dashboard / `npx wrangler deployments status` is `8c6f14db-b0ef-49fc-afd2-d17ef3d72159`.

## Rollback — D1 (only if migration 0011 causes a proven defect)

The new schema is backward compatible with the previous Worker (new columns are nullable/defaulted; the payments CHECK now accepts `polar`). Restore only with owner approval, because it drops data written after the backup:

```bash
# 1. Confirm the backup exists and is readable
ls -lh backups/d1-pre-0011-2026-12-23.sql

# 2. Restore (takes the DB offline briefly)
npx wrangler d1 execute ai-business-growth-agent --remote --file backups/d1-pre-0011-2026-12-23.sql
```

Notes:
- Restoring the backup also reverts `founding_offer_payments` CHECK to the legacy `paypal` constraint and removes `api_usage_events`; redeploy the previous Worker (`8c6f14db`) in that case.
- Backups are not committed to git. Copy `backups/d1-pre-0011-2026-12-23.sql` to secure storage before cleanup.

## Known launch limitations

- **Cloudflare Version URLs are not generated for Workers that bind a Durable Object** (`GROWTH_AGENT`), so the uploaded candidate cannot be opened at a public preview URL. Documented: https://developers.cloudflare.com/workers/versions-and-deployments/version-urls/ ("Version URLs are not generated for Workers that implement a Durable Object"). No production traffic was changed.
- The candidate was exercised locally via `wrangler dev --remote` health with remote D1/KV/AI (HTTP 200) and by the full test suite; **live provider-key diagnostics require production secrets and therefore run right after the approved deploy**, followed immediately by the checks above, or rollback.
- Gmail/Outlook inbox placement was not tested because no owned seed inbox accounts are configured; provider acceptance is tracked separately from delivery.
- `npm audit --omit=dev`: 0 vulnerabilities. Full tests: 371 pass / 0 fail. `wrangler deploy --dry-run`: pass.
