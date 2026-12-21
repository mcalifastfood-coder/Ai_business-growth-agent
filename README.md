# AI Business Growth Agent

A Cloudflare Workers + D1 + KV SaaS foundation for B2B lead discovery and sales workflow automation.

## Current deployed environment

- Worker: `ai-business-growth-agent`
- Public URL: https://ai-business-growth-agent.mcali-fastfood1.workers.dev
- D1: `ai-business-growth-agent` (binding: `DB`)
- KV: `AI_BUSINESS_GROWTH_AGENT_KV` (binding: `KV`)
- Admin secret: `ADMIN_API_KEY` (configured as a Worker secret; never commit its value)

## Current status

The public landing page and health endpoint are deployed. The health endpoint currently reports that AI, email, and payment integrations are not configured. User authentication, tenant-isolated data access, billing checkout/webhooks, and outbound email are not yet production-ready.

## Safety and launch gates

1. Implement and test per-user authentication before exposing customer data APIs.
2. Enforce `user_id` ownership in every D1 query and make ownership columns non-null where appropriate.
3. Add verified payment checkout and webhook signature validation before charging customers.
4. Add compliant email sending, unsubscribe handling, suppression lists, and rate limits before any outreach.
5. Keep secrets in Cloudflare Worker secrets; never commit credentials or customer data.

## Workspace interface preview

A static, isolated UI concept is available at [prototypes/workspace-preview.html](prototypes/workspace-preview.html). It uses fictional sample content only and is not served by the Worker or connected to customer data.

## Engineering release criteria

See [MVP acceptance criteria](docs/MVP_ACCEPTANCE_CRITERIA.md) for the customer journey and the identity, data integrity, product, billing, and operations gates required before launch. See [application UX specification](docs/APP_UX_SPECIFICATION.md) for the workspace navigation, screens, workflow rules, and API ownership requirements. See [D1 schema hardening plan](docs/D1_SCHEMA_HARDENING_PLAN.md) for the reviewed, non-executing plan to address nullable tenant ownership fields.

## Local development

Install dependencies with `npm install`, then run `npm run dev`. Deploy only after reviewing and testing changes.


## Cloudflare Agents SDK foundation

The development branch now includes the first durable operations-agent integration:

- `src/growth-ops-agent.js` exports `GrowthOpsAgent`, a SQLite-backed Durable Object with the Cloudflare Agents Lifecycle installed.
- `/agents/growth-agent/<instance-name>` is routed through `routeAgentRequest()`.
- Wrangler declares the `GROWTH_AGENT` binding and the additive `v1-growth-agent` SQLite migration.
- `/api/health` reports whether the Durable Object binding is configured.

This is an infrastructure foundation, not an autonomous sales agent yet. The current agent endpoint is deliberately read-only. It does not access customer records, call an AI model, send email, modify billing, or initiate outreach. Those capabilities require authenticated tenant context, server-side authorization, and explicit approval gates first.

### Local validation

Use Node.js 22 or later:

```bash
npm install
npm test
npm run typecheck
npx wrangler dev
```

To inspect the durable agent locally, request:

```
http://localhost:8787/agents/growth-agent/operations
```

The SQLite Durable Object migration is declared in Wrangler but is not applied to the live Worker until a deployment is explicitly approved.
