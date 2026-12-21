import { Agent } from "agents";

const TASK_TYPES = new Set([
  "prospect.import.review",
  "campaign.draft.prepare",
  "followup.plan",
  "growth.report.build"
]);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

/**
 * Durable operations coordinator for AI Business Growth Agent.
 *
 * Queue access is server-side only: no public HTTP/RPC enqueue endpoint exists.
 * The first worker only records task completion; it does not access tenant
 * records, call models, send outreach, or change billing.
 */
export class GrowthOpsAgent extends Agent {
  initialState = {
    status: "foundation",
    agent: "growth-ops",
    capabilities: {
      persistentState: true,
      durableQueue: true,
      customerDataAccess: false,
      modelCalls: false,
      emailSending: false,
      billing: false
    }
  };

  async onStart() {
    this.sql`
      CREATE TABLE IF NOT EXISTS growth_task_runs (
        task_id TEXT PRIMARY KEY,
        queue_id TEXT,
        tenant_id TEXT NOT NULL,
        task_type TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('queued', 'recorded', 'enqueue_failed')),
        created_at TEXT NOT NULL,
        completed_at TEXT,
        error_code TEXT
      )
    `;
    this.sql`
      CREATE INDEX IF NOT EXISTS idx_growth_task_runs_tenant_created
      ON growth_task_runs (tenant_id, created_at DESC)
    `;
  }

  /**
   * Internal server-to-agent method. Caller must authenticate the user and
   * resolve tenant membership before invoking this method. Never expose it
   * directly to untrusted HTTP or browser RPC callers.
   */
  async enqueueInternalTask({ tenantId, type } = {}) {
    if (typeof tenantId !== "string" || !ID_PATTERN.test(tenantId)) {
      throw new Error("invalid_tenant_id");
    }
    if (typeof type !== "string" || !TASK_TYPES.has(type)) {
      throw new Error("unsupported_task_type");
    }

    const taskId = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    this.sql`
      INSERT INTO growth_task_runs
        (task_id, tenant_id, task_type, status, created_at)
      VALUES
        (${taskId}, ${tenantId}, ${type}, 'queued', ${createdAt})
    `;

    try {
      const queueId = await this.queue(
        "recordQueuedTask",
        { taskId, tenantId, type },
        { retry: { maxAttempts: 3, baseDelayMs: 500, maxDelayMs: 5000 } }
      );
      this.sql`
        UPDATE growth_task_runs
        SET queue_id = ${queueId}
        WHERE task_id = ${taskId} AND tenant_id = ${tenantId}
      `;
      return { ok: true, taskId, queueId, status: "queued" };
    } catch {
      this.sql`
        UPDATE growth_task_runs
        SET status = 'enqueue_failed', error_code = 'queue_unavailable'
        WHERE task_id = ${taskId} AND tenant_id = ${tenantId}
      `;
      throw new Error("task_enqueue_failed");
    }
  }

  /**
   * Internal tenant-scoped status reader. The caller must authorize the
   * authenticated principal for tenantId before invoking this method.
   */
  listInternalTasks({ tenantId, limit = 50, before = null } = {}) {
    if (typeof tenantId !== "string" || !ID_PATTERN.test(tenantId)) {
      throw new Error("invalid_tenant_id");
    }
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      throw new Error("invalid_limit");
    }
    if (before !== null && (typeof before !== "string" || !Number.isFinite(Date.parse(before)))) {
      throw new Error("invalid_cursor");
    }

    const rows = before
      ? this.sql`
          SELECT task_id, task_type, status, created_at, completed_at, error_code
          FROM growth_task_runs
          WHERE tenant_id = ${tenantId} AND created_at < ${before}
          ORDER BY created_at DESC, task_id DESC
          LIMIT ${limit}
        `
      : this.sql`
          SELECT task_id, task_type, status, created_at, completed_at, error_code
          FROM growth_task_runs
          WHERE tenant_id = ${tenantId}
          ORDER BY created_at DESC, task_id DESC
          LIMIT ${limit}
        `;

    return {
      tenantId,
      tasks: rows,
      count: rows.length,
      persistencePerformed: false,
      externalSideEffectsPerformed: false
    };
  }

  /**
   * Built-in Agents SDK FIFO queue callback.
   * This records that the task reached the worker; business execution is
   * intentionally not enabled until tenant-scoped handlers are authorized.
   */
  async recordQueuedTask(payload, queueItem) {
    if (!payload || typeof payload.taskId !== "string" ||
        typeof payload.tenantId !== "string" || !TASK_TYPES.has(payload.type)) {
      throw new Error("invalid_queued_payload");
    }
    const rows = this.sql`
      SELECT task_id, status FROM growth_task_runs
      WHERE task_id = ${payload.taskId}
        AND tenant_id = ${payload.tenantId}
        AND task_type = ${payload.type}
      LIMIT 1
    `;
    if (!rows.length) throw new Error("queued_task_record_missing");

    // Queue callbacks may be retried. Treat an already-recorded task as a
    // successful replay instead of turning a completed task into a failure.
    if (rows[0].status === "recorded") {
      return { recorded: true, duplicate: true, queueItemId: queueItem?.id ?? null };
    }
    if (rows[0].status !== "queued") throw new Error("queued_task_invalid_state");

    const completedAt = new Date().toISOString();
    this.sql`
      UPDATE growth_task_runs
      SET status = 'recorded', completed_at = ${completedAt}, error_code = NULL
      WHERE task_id = ${payload.taskId}
        AND tenant_id = ${payload.tenantId}
        AND task_type = ${payload.type}
        AND status = 'queued'
    `;
    return { recorded: true, duplicate: false, queueItemId: queueItem?.id ?? null };
  }

  async onRequest(request) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", {
        status: 405,
        headers: { allow: "GET, HEAD", "cache-control": "no-store" }
      });
    }

    const body = {
      ok: true,
      ...this.state,
      durable: true,
      queue: "configured",
      queueExecution: "metadata-only",
      instance: this.name
    };
    const response = Response.json(body, {
      headers: {
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer"
      }
    });
    return request.method === "HEAD"
      ? new Response(null, { status: response.status, headers: response.headers })
      : response;
  }
}
