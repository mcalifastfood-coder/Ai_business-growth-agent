import { Agent } from "agents";
import { executeNextWorkflowStep, findStalledWorkflows } from "./ai-workflow.js";
import { executeGeneralManagerCommand, markGeneralManagerCommandFailed } from "./general-manager.js";

const TASK_TYPES = new Set([
  "prospect.import.review",
  "campaign.draft.prepare",
  "followup.plan",
  "growth.report.build",
  "ai.workflow.run"
]);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const QUEUE_RETRY = { maxAttempts: 3, baseDelayMs: 1000, maxDelayMs: 15000 };

/**
 * Durable operations coordinator for AI Business Growth Agent, built on the
 * Cloudflare Agents SDK. It owns the durable queue and resumable AI workflow
 * tasks. Workflow state is stored in D1 (`ai_workflows`, `ai_workflow_steps`)
 * so a step interrupted by a restart resumes from the first incomplete step.
 *
 * All methods are server-to-agent only. Callers must authenticate the user and
 * resolve tenant membership before invoking them; no public HTTP/RPC enqueue
 * endpoint exists. The agent never sends outreach or changes billing.
 */
export class GrowthOpsAgent extends Agent {
  initialState = {
    status: "ready",
    agent: "growth-ops",
    capabilities: {
      persistentState: true,
      durableQueue: true,
      resumableWorkflows: true,
      customerDataAccess: "tenant_scoped",
      modelCalls: "cloudflare_workers_ai",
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
    // Periodic recovery for both tenant workflows and platform General Manager commands.
    // Each recovery method uses a conditional D1 update to avoid enqueueing the same
    // stale command repeatedly during overlapping scheduler invocations.
    try {
      await this.scheduleEvery(300, "recoverStalledWorkflows");
      await this.scheduleEvery(300, "recoverStalledGeneralManagerCommands");
    } catch {
      // Scheduling is best-effort; durable queue items remain persisted by the SDK.
    }
  }

  createTaskRun(tenantId, type) {
    const taskId = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    this.sql`
      INSERT INTO growth_task_runs
        (task_id, tenant_id, task_type, status, created_at)
      VALUES
        (${taskId}, ${tenantId}, ${type}, 'queued', ${createdAt})
    `;
    return taskId;
  }

  /**
   * Internal server-to-agent method for the existing metadata task queue.
   * Caller must authenticate the user and resolve tenant membership first.
   */
  async enqueueInternalTask({ tenantId, type } = {}) {
    if (typeof tenantId !== "string" || !ID_PATTERN.test(tenantId)) {
      throw new Error("invalid_tenant_id");
    }
    if (typeof type !== "string" || !TASK_TYPES.has(type) || type === "ai.workflow.run") {
      throw new Error("unsupported_task_type");
    }
    const taskId = this.createTaskRun(tenantId, type);
    try {
      const queueId = await this.queue("recordQueuedTask", { taskId, tenantId, type }, { retry: QUEUE_RETRY });
      this.sql`UPDATE growth_task_runs SET queue_id = ${queueId} WHERE task_id = ${taskId} AND tenant_id = ${tenantId}`;
      return { ok: true, taskId, queueId, status: "queued" };
    } catch {
      this.sql`UPDATE growth_task_runs SET status = 'enqueue_failed', error_code = 'queue_unavailable' WHERE task_id = ${taskId} AND tenant_id = ${tenantId}`;
      throw new Error("task_enqueue_failed");
    }
  }

  /**
   * Internal server-to-agent method: queue an already-created tenant workflow
   * for durable step-by-step execution through Workers AI.
   */
  async queueAiWorkflow({ tenantId, workflowId } = {}) {
    if (typeof tenantId !== "string" || !ID_PATTERN.test(tenantId)) throw new Error("invalid_tenant_id");
    if (typeof workflowId !== "string" || !ID_PATTERN.test(workflowId)) throw new Error("invalid_workflow_id");
    const taskId = this.createTaskRun(tenantId, "ai.workflow.run");
    try {
      const queueId = await this.queue("runAiWorkflowStep", { taskId, tenantId, workflowId }, { retry: QUEUE_RETRY });
      this.sql`UPDATE growth_task_runs SET queue_id = ${queueId} WHERE task_id = ${taskId} AND tenant_id = ${tenantId}`;
      return { ok: true, taskId, queueId, status: "queued" };
    } catch {
      this.sql`UPDATE growth_task_runs SET status = 'enqueue_failed', error_code = 'queue_unavailable' WHERE task_id = ${taskId} AND tenant_id = ${tenantId}`;
      throw new Error("task_enqueue_failed");
    }
  }

  /** Queue a verified GitHub command for the single General Manager. */
  async enqueueGeneralManagerCommand({ commandId, command } = {}) {
    if (typeof commandId !== "string" || !ID_PATTERN.test(commandId) || command !== "compare_us_staffing_msp") {
      throw new Error("invalid_general_manager_command");
    }
    const taskId = this.createTaskRun("platform", "general_manager.command");
    try {
      const queueId = await this.queue("runGeneralManagerCommand", { taskId, commandId, command }, { retry: QUEUE_RETRY });
      this.sql`UPDATE growth_task_runs SET queue_id = ${queueId} WHERE task_id = ${taskId}`;
      return { ok: true, taskId, queueId, status: "queued" };
    } catch {
      this.sql`UPDATE growth_task_runs SET status = 'enqueue_failed', error_code = 'queue_unavailable' WHERE task_id = ${taskId}`;
      throw new Error("task_enqueue_failed");
    }
  }

  /** Execute the allowlisted, no-send General Manager comparison command. */
  async runGeneralManagerCommand(payload, queueItem) {
    if (!payload || typeof payload.taskId !== "string" || !ID_PATTERN.test(payload.taskId) ||
        typeof payload.commandId !== "string" || !ID_PATTERN.test(payload.commandId) ||
        payload.command !== "compare_us_staffing_msp") throw new Error("invalid_queued_payload");
    const rows = this.sql`SELECT task_id, status FROM growth_task_runs WHERE task_id = ${payload.taskId} AND task_type = 'general_manager.command' LIMIT 1`;
    if (!rows.length) throw new Error("queued_task_record_missing");
    if (rows[0].status === "recorded") return { ok: true, duplicate: true };
    try {
      const result = await executeGeneralManagerCommand(this.env, payload.commandId);
      const completedAt = new Date().toISOString();
      this.sql`UPDATE growth_task_runs SET status = 'recorded', completed_at = ${completedAt}, error_code = NULL WHERE task_id = ${payload.taskId}`;
      return { ok: true, commandStatus: result.status, queueItemId: queueItem?.id ?? null };
    } catch (error) {
      const code = String(error?.message || "general_manager_failed").slice(0, 80);
      await markGeneralManagerCommandFailed(this.env.DB, payload.commandId, code);
      throw error;
    }
  }

  /** Durable queue callback: execute one workflow step, then re-queue while steps remain. */
  async runAiWorkflowStep(payload, queueItem) {
    if (!payload || typeof payload.tenantId !== "string" || !ID_PATTERN.test(payload.tenantId) ||
        typeof payload.workflowId !== "string" || !ID_PATTERN.test(payload.workflowId) ||
        typeof payload.taskId !== "string" || !ID_PATTERN.test(payload.taskId)) {
      throw new Error("invalid_queued_payload");
    }
    const rows = this.sql`
      SELECT task_id, status FROM growth_task_runs
      WHERE task_id = ${payload.taskId} AND tenant_id = ${payload.tenantId} AND task_type = 'ai.workflow.run'
      LIMIT 1
    `;
    if (!rows.length) throw new Error("queued_task_record_missing");
    if (rows[0].status === "recorded") {
      return { ok: true, duplicate: true, queueItemId: queueItem?.id ?? null };
    }

    const result = await executeNextWorkflowStep(this.env, { tenantId: payload.tenantId, workflowId: payload.workflowId });
    const stillRunning = result.ok && result.workflowStatus === "queued" && result.executed === true;
    if (stillRunning) {
      // Fresh queue item id so each step is a separate durable task.
      await this.queue("runAiWorkflowStep", payload, { retry: QUEUE_RETRY });
      this.sql`
        UPDATE growth_task_runs SET queue_id = ${queueItem?.id ?? null}
        WHERE task_id = ${payload.taskId} AND tenant_id = ${payload.tenantId}
      `;
      return { ok: true, workflowStatus: "queued", executedStep: result.executedStep?.stepIndex ?? null };
    }

    const completedAt = new Date().toISOString();
    const errorCode = result.ok ? null : (result.code ?? "ai_workflow_failed");
    this.sql`
      UPDATE growth_task_runs
      SET status = 'recorded', completed_at = ${completedAt}, error_code = ${errorCode}
      WHERE task_id = ${payload.taskId} AND tenant_id = ${payload.tenantId} AND status = 'queued'
    `;
    return {
      ok: result.ok,
      workflowStatus: result.workflowStatus ?? null,
      executedStep: result.executedStep?.stepIndex ?? null,
      errorCode
    };
  }

  /** Scheduled recovery callback for workflows interrupted by a restart or eviction. */
  async recoverStalledWorkflows() {
    if (!this.env?.DB || typeof this.env.DB.prepare !== "function") return { queued: 0 };
    try {
      const stalled = await findStalledWorkflows(this.env.DB);
      let queued = 0;
      for (const item of stalled) {
        const taskId = this.createTaskRun(item.tenantId, "ai.workflow.run");
        try {
          await this.queue("runAiWorkflowStep", { taskId, tenantId: item.tenantId, workflowId: item.workflowId }, { retry: QUEUE_RETRY });
          queued += 1;
        } catch {
          this.sql`UPDATE growth_task_runs SET status = 'enqueue_failed', error_code = 'queue_unavailable' WHERE task_id = ${taskId} AND tenant_id = ${item.tenantId}`;
        }
      }
      return { queued };
    } catch {
      return { queued: 0 };
    }
  }

  /**
   * Recover General Manager commands whose durable queue callback exhausted its
   * retries or was interrupted by an isolate/DO restart. Checkpoints in D1 make
   * a re-enqueued command resume completed sector/agent stages.
   *
   * The conditional status+timestamp update is the recovery claim: concurrent
   * scheduler invocations can only claim a given stale row once per interval.
   * We deliberately wait ten minutes before recovery to avoid racing a healthy
   * long-running discovery or specialist stage.
   */
  async recoverStalledGeneralManagerCommands() {
    if (!this.env?.DB || typeof this.env.DB.prepare !== "function") {
      return { scanned: 0, queued: 0, skipped: 0 };
    }
    const cutoff = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const now = new Date().toISOString();
    try {
      const result = await this.env.DB.prepare(
        "SELECT id, status, updated_at, recovery_attempts FROM general_manager_commands WHERE status IN ('queued','running','failed') AND recovery_attempts < 3 AND updated_at < ? ORDER BY updated_at ASC LIMIT 20"
      ).bind(cutoff).all();
      const rows = Array.isArray(result?.results) ? result.results : [];
      let queued = 0;
      let skipped = 0;
      for (const command of rows) {
        // Compare-and-set prevents duplicate claims by overlapping scheduler runs.
        const claim = await this.env.DB.prepare(
          "UPDATE general_manager_commands SET updated_at = ?, recovery_attempts = recovery_attempts + 1 WHERE id = ? AND status = ? AND updated_at = ? AND recovery_attempts < 3"
        ).bind(now, command.id, command.status, command.updated_at).run();
        if (Number(claim?.meta?.changes || 0) !== 1) {
          skipped += 1;
          continue;
        }
        const taskId = this.createTaskRun("platform", "general_manager.command");
        try {
          const queueId = await this.queue("runGeneralManagerCommand", {
            taskId,
            commandId: command.id,
            command: "compare_us_staffing_msp"
          }, { retry: QUEUE_RETRY });
          this.sql`UPDATE growth_task_runs SET queue_id = ${queueId} WHERE task_id = ${taskId}`;
          queued += 1;
        } catch {
          // Keep the command recoverable; its updated_at timestamp applies a
          // ten-minute backoff before another bounded recovery attempt.
          this.sql`UPDATE growth_task_runs SET status = 'enqueue_failed', error_code = 'queue_unavailable' WHERE task_id = ${taskId}`;
          await this.env.DB.prepare(
            "UPDATE general_manager_commands SET error_code = 'recovery_enqueue_failed' WHERE id = ? AND status IN ('queued','running','failed')"
          ).bind(command.id).run();
          skipped += 1;
        }
      }
      return { scanned: rows.length, queued, skipped };
    } catch {
      return { scanned: 0, queued: 0, skipped: 0 };
    }
  }

  /** Built-in Agents SDK FIFO queue callback for the metadata-only task types. */
  async recordQueuedTask(payload, queueItem) {
    if (!payload || typeof payload.taskId !== "string" ||
        typeof payload.tenantId !== "string" || !TASK_TYPES.has(payload.type) || payload.type === "ai.workflow.run") {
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
      queueExecution: "durable_agent_workflows",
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
