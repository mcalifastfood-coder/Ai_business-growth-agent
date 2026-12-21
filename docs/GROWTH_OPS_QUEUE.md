# Durable operations queue

The GrowthOpsAgent uses the Agents SDK built-in SQLite-backed FIFO queue. The SDK persists queue entries and invokes the named callback sequentially with configured retries.

## Internal enqueue contract

`enqueueInternalTask({ tenantId, type })` is an internal server-to-agent method. A trusted caller must authenticate the user and load the tenant membership before calling it. There is intentionally no public HTTP or browser RPC endpoint for enqueueing tasks.

Allowed task categories are prospect import review, campaign draft preparation, follow-up planning, and growth report building. The payload contains only tenant ID and task type; no contact data or message content is put into the queue.

## Ledger

The Agent's own SQLite database stores task ID, tenant ID, category, queue ID, and lifecycle timestamps. The ledger is separate from the account-level D1 database. Queue execution currently records that the job reached the worker; it does not execute prospect discovery, AI, email, payments, or customer-data mutations.

## Important limitations

- The SDK queue is FIFO and sequential; it does not provide task priorities.
- Retry behavior is bounded to three attempts for this callback.
- Tenant authorization must be implemented by the trusted caller before this internal method is invoked.
- Business task handlers, user-facing status APIs, and external side effects remain disabled.
- The migration and binding are declared in Wrangler but have not been deployed to the live Worker.
