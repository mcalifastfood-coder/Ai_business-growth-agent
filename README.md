# AI Business Growth Agent

A Cloudflare Workers + D1 + KV SaaS application for permission-aware B2B prospecting and a human-approved sales workflow.

## Deployed environment

- Worker: `ai-business-growth-agent`
- Public URL: https://ai-business-growth-agent.mcali-fastfood1.workers.dev
- D1: `ai-business-growth-agent` (binding: `DB`)
- KV: `AI_BUSINESS_GROWTH_AGENT_KV` (binding: `KV`)
- Durable Object: `GROWTH_AGENT` (`GrowthOpsAgent`, metadata only, WebSocket disabled)
- Required Worker secrets: `SESSION_SIGNING_KEY` (session token signing) and `ADMIN_API_KEY` (platform admin panel only). Never commit secret values.

## What is implemented

- **Public site**: landing, pricing, FAQ, privacy, terms, and contact pages served by the Worker with a strict Content-Security-Policy.
- **Accounts and sessions**: email/password signup and login (PBKDF2-SHA-256), server-side sessions in D1, `__Host-` session cookie, CSRF double-submit + Origin validation, rate limits in KV (fail closed), logout revocation, password reset and email verification with single-use hashed tokens.
- **Workspaces and roles**: one workspace per signup, invitations with one-time hashed tokens, roles `owner`, `admin`, `member`, `viewer` enforced server-side on every route, member suspend/reactivate/remove, workspace switching.
- **Prospects**: tenant-scoped prospect records with mandatory provenance (source, source URL, collection time, lawful basis, contact permission), CSV export, validated batch import with duplicate and suppression skipping, notes, status updates, keyword/rule lead scoring, and monthly quota metering.
- **Suppression**: per-workspace suppression list. Suppressed contacts are excluded from imports, drafts, approvals, and follow-ups. Opt-out replies suppress the contact immediately and exclude their drafts.
- **Campaigns**: deterministic draft generation from workspace settings and prospect context, submit for review, human approval (owner/admin only, with explicit confirmation and re-check of eligibility), pause and resume. Approval **never sends**; outbound sending is disabled and there is no send path.
- **Inbox**: manual reply logging with transparent keyword classification (interested, not interested, opt-out, neutral, etc.).
- **Follow-ups**: task queue with due/overdue state, blocking reasons for missing permission, provenance, or suppression, and pause handling.
- **Reports and recommendations**: deterministic funnel metrics and rule-based recommendations from tenant data only.
- **Usage and plans**: Starter ($49), Growth ($99), Agency ($499) catalog with monthly quotas (`prospects`, `campaignDrafts`, `reports`). Billing is **setup required**: no checkout, no plan changes, no live charges.
- **Account controls**: JSON account export, CSV prospect export, account deletion with workspace ownership safeguards.
- **Admin panel** (`/admin`): requires `ADMIN_API_KEY`; account/workspace overview, schema readiness, platform pause controls for outreach and background jobs, audit log, and marking a test account email as verified.
- **Audit log**: records signup, login, workspace, membership, invitation, prospect, campaign, suppression, export, admin, and opt-out events.

## Not enabled (launch gates)

- **Outbound email**: no provider is activated and no sending code path exists. The `EMAIL_PROVIDER=capture` option is a test-only hook; account emails report `not_configured` unless a provider is deliberately configured.
- **AI providers**: no external AI calls. Scoring, drafts, classification, and recommendations use deterministic local rules.
- **Payments**: no checkout, webhooks, or live charges. Plans and quotas are enforced from the static catalog only.
- **Automated prospect discovery/scraping and enrichment**: not implemented. Prospects enter only through validated manual creation or import with provenance.
- **Provider webhooks and unsubscribe-link endpoints**: not implemented.

See [docs/PRODUCT_IMPLEMENTATION.md](docs/PRODUCT_IMPLEMENTATION.md) for routes, schema, and status details, and [docs/OUTREACH_COMPLIANCE_GATES.md](docs/OUTREACH_COMPLIANCE_GATES.md) for the rules that any future sending feature must satisfy.

## Database migrations

- `migrations/0001_schema_baseline.sql` — baseline schema.
- `migrations/0002_auth_sessions.sql` — session table.
- `migrations/0003_organizations.sql` — organizations, memberships, invitations.
- `migrations/0004_application.sql` — additive application schema: alters `users` (adds `email_verified`, `active_organization_id`) and `organizations` (adds `plan`), and creates new tenant-scoped tables (`auth_tokens`, `organization_settings`, `prospects`, `prospect_notes`, `prospect_activities`, `growth_campaigns`, `campaign_messages`, `follow_up_tasks`, `suppressions`, `organization_usage`, `audit_logs`). No legacy table is dropped or rewritten.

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

## Engineering release criteria

See [MVP acceptance criteria](docs/MVP_ACCEPTANCE_CRITERIA.md), [application UX specification](docs/APP_UX_SPECIFICATION.md), and [D1 schema hardening plan](docs/D1_SCHEMA_HARDENING_PLAN.md).
