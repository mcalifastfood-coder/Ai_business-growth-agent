# Durable task queue contract

The task queue is a deterministic decision layer. It does not persist tasks, claim leases, run handlers, call AI models, or send messages.

## Selection

`selectDueTasks` filters by tenant, queued status, and due time. It orders by priority, due time, then task ID. Every task ID is validated and duplicates fail closed.

## State transitions

`evaluateTaskTransition` validates allowed transitions. A running task requires the current lease token for completion, failure, cancellation, or retry. Retry requires a new run time. The caller must use an atomic database update and a unique lease token.

## Required production safeguards

Before connecting this helper to Durable Objects or D1, implement:
- verified identity and tenant membership loaded server-side;
- atomic claim/lease with expiry and compare-and-swap;
- idempotent task handlers and bounded retries;
- per-tenant concurrency and quota limits;
- opt-out/suppression checks before any outreach;
- human approval before external messages;
- audit events for claims, transitions, retries and cancellations.

No production route or database mutation is enabled by this module.
