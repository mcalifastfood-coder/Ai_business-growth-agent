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
