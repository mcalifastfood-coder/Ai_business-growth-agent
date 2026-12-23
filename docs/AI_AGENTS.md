# AI agents and durable workflows

Status: **implemented and tested with a deterministic fake Workers AI binding; live Workers AI calls require deploying the `AI` binding with owner approval.**

## Engine and coordination

- AI engine: Cloudflare Workers AI through the `AI` binding in `wrangler.toml`. No OpenAI, Gemini, or Anthropic keys or SDKs are used.
- Model: `@cf/meta/llama-3.1-8b-instruct-fast` by default; override with the Worker variable `AI_MODEL`.
- Coordination: the existing `GrowthOpsAgent` Durable Object (built on the `agents` SDK, version 0.37.1) owns a durable FIFO queue (`this.queue`, retries `maxAttempts: 3`) and a periodic recovery schedule (`scheduleEvery(300, "recoverStalledWorkflows")`).
- Persistence: workflow state is stored in D1 (`ai_workflows`, `ai_workflow_steps`) and every model call is logged in `ai_agent_runs`. Because state is in D1, a workflow interrupted by a Worker/DO restart resumes from its first incomplete (pending or running) step.
- Server-only: the Durable Object methods (`queueAiWorkflow`, `runAiWorkflowStep`, `recoverStalledWorkflows`) are called only by trusted Worker code after session authentication and tenant membership resolution. No public enqueue endpoint exists and WebSocket upgrades remain disabled.

## The six specialized agents (`src/ai-agents.js`)

| Order | Agent key | Purpose | Main validated output |
| --- | --- | --- | --- |
| 1 | `market_analyst` | Business, market, and competitor analysis | summary, trends, competitor signals with basis, opportunities, risks, focus |
| 2 | `prospect_discovery` | Ideal customer profile and lawful discovery queries | ICP, search queries, qualification criteria, exclusions, next actions (rejects output containing email addresses) |
| 3 | `data_extraction` | Extract and validate records from user-supplied text | usable records + invalid records with reasons; server re-validates every field |
| 4 | `growth_strategy` | Marketing and growth strategy | positioning, channels, content pillars, weekly plan, KPIs, risks |
| 5 | `campaign_copywriter` | Campaign name, subject, body template, CTA | draft copy + personalization and compliance notes; draft only, never sends |
| 6 | `followup_analyst` | Follow-up priorities and result analysis | summary, prioritized actions, follow-up messages, next review |

Every agent receives only:
- The user's goal.
- The workspace business profile and aggregate pipeline counts.
- Up to five eligible prospect summaries (company, contact name, need summary, industry, status). Prospect email addresses are never included in the snapshot.
- Outputs of earlier completed steps for that workflow.

Model output is never trusted directly. `parseJsonOutput` extracts one JSON object, each agent has a validator that trims and bounds every field, and invalid output gets one repair attempt before the step fails with `ai_invalid_output`.

## Workflow lifecycle

1. `POST /api/ai/workflows` validates the goal (5–1000 characters), checks the platform `jobsPaused` control, checks the AI binding, creates the workflow and six pending steps, then:
   - if the `GROWTH_AGENT` binding exists: calls `stub.queueAiWorkflow({ tenantId, workflowId })` on the per-workspace Durable Object (`idFromName("org:" + tenantId)`); or
   - otherwise (local/tests): executes steps inline.
2. Each step consumes one `aiRuns` quota unit from the effective plan before calling the model. If the quota is exhausted, the step fails with `plan_quota_exceeded`, the start endpoint returns 402, and no model call is made.
3. The Agents SDK queue callback `runAiWorkflowStep` executes one step through `executeNextWorkflowStep`, re-queues itself while steps remain, and marks the Durable Object task row recorded (with error code on failure).
4. On success the step output is saved as JSON and progress advances. On failure the step and workflow are marked failed with a safe error code (`ai_not_configured`, `ai_provider_error`, `ai_empty_response`, `ai_invalid_output`, `plan_quota_exceeded`, `ai_step_failed`).
5. `POST /api/ai/workflows/:id/resume` resets failed/running steps to pending and queues or runs the workflow again. Completed workflows are a no-op.
6. `recoverStalledWorkflows` (scheduled every 300 seconds) finds workflows still queued/running after 120 seconds and re-queues them.
7. Completing or failing a workflow writes an audit event (`ai.workflow.started`, `ai.workflow.completed`, `ai.workflow.failed`, `ai.workflow.resumed`).

## Extraction preview and Leads import

- `POST /api/ai/extract` runs the `data_extraction` agent on 20–8000 characters of user-supplied text, consumes one `aiRuns` unit, and returns validated usable and invalid records. It writes nothing to Leads.
- The UI shows usable records and offers **Import usable records to Leads**. The browser calls the existing `POST /api/leads/import` with the user's lawful basis and `contactPermitted: false`; the server re-validates and enforces provenance, duplicate, suppression, and quota rules.

## Token, latency, and cost logging

Each `ai_agent_runs` row records organization, user, workflow, agent key, model, status, latency, input/output character counts, `estimated_tokens` (characters / 4), and error code. Token counts are estimates because the Workers AI binding does not return a tokenizer count for every model. The Super Admin panel shows totals, workflows, per-agent/per-model, per-workspace, and recent failures.

## Testing

- `tests/ai-workflows.test.js` — JSON parsing, server-side extraction validation, all six agents in order, fact context without emails, usage logging, plan metering, resume after failure/restart, tenant isolation, honest `ai_not_configured`, extraction preview + Leads import, quota stop before model call, invalid-output repair and failure, Durable Object queue handoff.
- `tests/growth-ops-agent.test.js` — Agents SDK queue/retry, persistence, recovery schedule, server-only/tenant-scoped boundary.
- `tests/observability.test.js` — Workers AI client behavior, logging, config.
- `tests/helpers/fake-ai.js` — deterministic fake `env.AI` used by tests (no network).

## Real Workers AI verification (after owner-approved deploy)

1. Confirm `GET /api/health` reports `integrations.ai = "configured"` and `features.aiMode = "cloudflare_workers_ai"`.
2. Sign up, open **AI Agents**, start a small workflow, and confirm the workflow completes and outputs appear.
3. Try extraction preview and import one usable record.
4. Open `/admin` → **AI usage** and confirm run counts, model, latency, and estimated tokens update; check Cloudflare Workers Logs for request ids and latency.


## SCALEFLOW General Manager (feature branch implementation)

The feature branch `feature/scaleflow-general-manager` adds one platform-level General Manager entry point while reusing the six existing specialists and the existing `GrowthOpsAgent` Durable Object.

- GitHub command issue: #7 in `mcalifastfood-coder/Ai_business-growth-agent`.
- Owner-only command syntax: `!scaleflow compare-us`.
- GitHub Actions workflow: `.github/workflows/scaleflow-general-manager.yml`. It requests a short-lived GitHub OIDC token (no shared HMAC secret) and forwards the issue-comment event to `POST /api/github/commands`.
- Worker verification pins the GitHub OIDC issuer, audience, repository, workflow ref on `main`, event name, and numeric owner ID. It also checks issue #7, the same owner ID in the event, exact command text, timestamp, and comment ID idempotency.
- The Worker records the command in `general_manager_commands` (migration `0010_general_manager_commands.sql`) and enqueues it in the platform-level Durable Object queue.
- The first command runs bounded public-data discovery for US Staffing and US Information Technology, without importing records into the CRM, then delegates the resulting aggregate comparison context through all six existing AI specialists.
- Safety boundary for this first command: no leads imported, no campaigns created, no messages sent, no purchases, no production deployment or migration. Discovery records are retained as source-backed research ledger rows and require human review.
- Required runtime: existing `DB` and `GROWTH_AGENT` bindings, Workers AI binding `AI`, and the owner workspace ID variable `SCALEFLOW_OWNER_ORGANIZATION_ID`.
- The owner workspace ID in `wrangler.toml` was read from the existing D1 user/workspace relationship for the platform owner account; do not copy it into public logs or customer-facing data.

**Important limits:** the first implementation currently reuses the existing Wikidata discovery adapter and the existing website/email-verification enrichment path. It does not yet integrate the newly mentioned Google Places, Serper, Apify, QuickEnrich, or ZeroBounce credentials into this manager path. Those integrations must be validated and cost-gated separately before claiming that all configured live providers are used. The six AI agents currently provide analysis and drafting outputs; this first command does not yet authorize or execute external sales actions.


### Live data provider readiness and cost/compliance gates

The Worker currently has the following secret bindings configured (names only were checked; secret values were never read or printed): `GOOGLE_PLACES_API_KEY`, `SERPER_API_KEY`, `QUICKENRICH_API_KEY`, `APIFY_API_TOKEN`, and `ZEROBOUNCE_API_KEY`. Their presence does not mean that the current discovery path uses them. The first General Manager comparison still uses the existing free Wikidata/GLEIF/DNS/official-website path.

The General Manager now reports provider readiness as separate fields: `configured`, `approvalGranted`, `integrationImplemented`, and `active`. All five adapters remain inactive until their integration is implemented and reviewed. Paid calls must also be explicitly enabled and approved; no provider credits or Google billing calls are consumed by the current command. Apify additionally requires a reviewed actor ID and explicit actor-cost approval.

**ZeroBounce restriction:** its current official documentation says external use within a third-party product/platform/service requires prior approval and may be subject to additional commercial requirements. Do not enable ZeroBounce for customer data in this multi-tenant SaaS until the owner has obtained and recorded that approval. Internal-only testing is a separate use case and must still be reviewed against the applicable agreement.
