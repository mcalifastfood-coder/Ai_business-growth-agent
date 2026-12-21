import { AGENT_DEFINITIONS, AiAgentError, WORKFLOW_AGENT_KEYS, runAgent } from "./ai-agents.js";
import { consumeUsage, getOrgSettings, isValidId } from "./store.js";
import { resolveEffectivePlan } from "./entitlements.js";
import { recordAudit } from "./audit.js";
import { newId } from "./http.js";

export const MIN_GOAL_LENGTH = 5;
export const MAX_GOAL_LENGTH = 1000;

export const WORKFLOW_STEPS = Object.freeze(
  WORKFLOW_AGENT_KEYS.map((agentKey, stepIndex) => Object.freeze({
    stepIndex,
    agentKey,
    title: AGENT_DEFINITIONS[agentKey].title
  }))
);

function safeParse(text) {
  if (typeof text !== "string" || !text) return null;
  try { return JSON.parse(text); } catch { return null; }
}

function publicWorkflow(row) {
  return {
    id: row.id,
    goal: row.goal,
    status: row.status,
    currentStep: Number(row.current_step),
    totalSteps: Number(row.total_steps),
    errorCode: row.error_code ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at ?? null
  };
}

function publicStep(row) {
  return {
    id: row.id,
    stepIndex: Number(row.step_index),
    agentKey: row.agent_key,
    title: row.title,
    status: row.status,
    errorCode: row.error_code ?? null,
    attempts: Number(row.attempts ?? 0),
    startedAt: row.started_at ?? null,
    completedAt: row.completed_at ?? null,
    output: safeParse(row.output_json)
  };
}

export function validateGoal(goal) {
  if (typeof goal !== "string") return null;
  const trimmed = goal.trim();
  if (trimmed.length < MIN_GOAL_LENGTH || trimmed.length > MAX_GOAL_LENGTH) return null;
  return trimmed;
}

/**
 * Build a tenant-scoped snapshot of real workspace facts for the agents.
 * Only aggregate counts and up to five eligible company summaries are included;
 * prospect email addresses are never sent to the AI model as context.
 */
export async function buildWorkspaceSnapshot(db, organizationId, plan = "starter", planSource = "plan", now = new Date()) {
  const [org, settings, statusRows, replyRows, taskRows, eligibleRows] = await Promise.all([
    db.prepare("SELECT name FROM organizations WHERE id = ? LIMIT 1").bind(organizationId).first(),
    getOrgSettings(db, organizationId),
    db.prepare("SELECT status, COUNT(*) AS total FROM prospects WHERE organization_id = ? GROUP BY status").bind(organizationId).all(),
    db.prepare(
      "SELECT metadata_json FROM prospect_activities WHERE organization_id = ? AND type = 'incoming_reply' AND created_at >= ? ORDER BY created_at DESC LIMIT 1000"
    ).bind(organizationId, new Date(now.getTime() - 30 * 24 * 3600 * 1000).toISOString()).all(),
    db.prepare(
      "SELECT status, due_at FROM follow_up_tasks WHERE organization_id = ? AND status IN ('open', 'in_progress') LIMIT 1000"
    ).bind(organizationId).all(),
    db.prepare(`
      SELECT p.company, p.contact_name, p.need_summary, p.industry, p.status
      FROM prospects p
      WHERE p.organization_id = ? AND p.contact_permitted = 1 AND p.status NOT IN ('suppressed', 'closed')
        AND p.need_summary IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM suppressions s WHERE s.organization_id = p.organization_id AND s.email = lower(p.email)
        )
      ORDER BY p.created_at DESC LIMIT 5
    `).bind(organizationId).all()
  ]);

  const countsByStatus = { new: 0, qualified: 0, in_conversation: 0, customer: 0, closed: 0, suppressed: 0 };
  for (const row of statusRows?.results ?? []) {
    if (Object.hasOwn(countsByStatus, row.status)) countsByStatus[row.status] = Number(row.total ?? 0);
  }
  const intentCounts = {};
  for (const row of replyRows?.results ?? []) {
    const parsed = safeParse(row.metadata_json);
    const intent = typeof parsed?.intent === "string" ? parsed.intent : "unknown";
    intentCounts[intent] = (intentCounts[intent] ?? 0) + 1;
  }
  const nowIso = now.toISOString();
  let openTasks = 0;
  let overdueTasks = 0;
  for (const row of taskRows?.results ?? []) {
    openTasks += 1;
    if (row.due_at && row.due_at < nowIso) overdueTasks += 1;
  }

  return {
    generatedAt: nowIso,
    organization: {
      name: org?.name ?? "Workspace",
      plan,
      planSource,
      businessName: settings.business_name ?? "",
      website: settings.website ?? "",
      industry: settings.industry ?? "",
      country: settings.country ?? "",
      targetCustomer: settings.target_customer ?? "",
      valueProposition: settings.value_proposition ?? "",
      timezone: settings.timezone ?? "UTC"
    },
    counts: {
      prospectsTotal: Object.values(countsByStatus).reduce((sum, value) => sum + value, 0),
      ...countsByStatus,
      repliesLast30Days: replyRows?.results?.length ?? 0,
      repliesByIntent: intentCounts,
      openTasks,
      overdueTasks
    },
    eligibleProspects: (eligibleRows?.results ?? []).map((row) => ({
      company: row.company,
      contactName: row.contact_name ?? "",
      needSummary: row.need_summary ?? "",
      industry: row.industry ?? "",
      status: row.status
    }))
  };
}

/** Create a workflow and its six pending agent steps in D1. Returns the workflow id. */
export async function createWorkflow(db, { organizationId, userId, goal, now = new Date() } = {}) {
  if (!isValidId(organizationId)) throw new AiAgentError("invalid_tenant", "Organization is required.");
  if (!isValidId(userId)) throw new AiAgentError("invalid_user", "User is required.");
  const cleanedGoal = validateGoal(goal);
  if (!cleanedGoal) throw new AiAgentError("invalid_goal", "Describe your goal in 5 to 1000 characters.");
  const workflowId = newId("aiw");
  const nowIso = now.toISOString();
  const statements = [
    db.prepare(
      "INSERT INTO ai_workflows (id, organization_id, created_by_user_id, goal, status, current_step, total_steps, error_code, created_at, updated_at, completed_at) VALUES (?, ?, ?, ?, 'queued', 0, ?, NULL, ?, ?, NULL)"
    ).bind(workflowId, organizationId, userId, cleanedGoal, WORKFLOW_STEPS.length, nowIso, nowIso)
  ];
  for (const step of WORKFLOW_STEPS) {
    statements.push(
      db.prepare(
        "INSERT INTO ai_workflow_steps (id, workflow_id, organization_id, step_index, agent_key, title, status, input_json, output_json, error_code, attempts, started_at, completed_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, NULL, 0, NULL, NULL, ?)"
      ).bind(newId("ais"), workflowId, organizationId, step.stepIndex, step.agentKey, step.title, nowIso)
    );
  }
  await db.batch(statements);
  return workflowId;
}

export async function getWorkflowRow(db, organizationId, workflowId) {
  if (!isValidId(organizationId) || !isValidId(workflowId)) return null;
  return db.prepare("SELECT * FROM ai_workflows WHERE organization_id = ? AND id = ? LIMIT 1").bind(organizationId, workflowId).first();
}

export async function getWorkflowView(db, organizationId, workflowId) {
  const row = await getWorkflowRow(db, organizationId, workflowId);
  if (!row) return null;
  const steps = await db.prepare(
    "SELECT * FROM ai_workflow_steps WHERE organization_id = ? AND workflow_id = ? ORDER BY step_index ASC"
  ).bind(organizationId, workflowId).all();
  return {
    workflow: publicWorkflow(row),
    steps: (steps?.results ?? []).map(publicStep)
  };
}

export async function listWorkflows(db, organizationId, limit = 20) {
  const bounded = Math.max(1, Math.min(50, Number(limit) || 20));
  const rows = await db.prepare(
    "SELECT w.*, (SELECT COUNT(*) FROM ai_workflow_steps s WHERE s.workflow_id = w.id AND s.organization_id = w.organization_id AND s.status = 'completed') AS completed_steps FROM ai_workflows w WHERE w.organization_id = ? ORDER BY w.created_at DESC LIMIT ?"
  ).bind(organizationId, bounded).all();
  return (rows?.results ?? []).map((row) => ({ ...publicWorkflow(row), completedSteps: Number(row.completed_steps ?? 0) }));
}

async function failStep(env, { tenantId, workflowId, step, code, nowIso }) {
  await env.DB.batch([
    env.DB.prepare("UPDATE ai_workflow_steps SET status = 'failed', error_code = ?, updated_at = ? WHERE id = ? AND organization_id = ?").bind(code, nowIso, step.id, tenantId),
    env.DB.prepare("UPDATE ai_workflows SET status = 'failed', error_code = ?, updated_at = ? WHERE id = ? AND organization_id = ?").bind(code, nowIso, workflowId, tenantId)
  ]);
  await recordAudit(env.DB, {
    organizationId: tenantId,
    actorType: "ai_workflow",
    actorUserId: null,
    action: "ai.workflow.failed",
    resourceType: "ai_workflow",
    resourceId: workflowId,
    metadata: { stepIndex: Number(step.step_index), agentKey: step.agent_key, errorCode: code }
  });
}

/**
 * Execute the first pending (or interrupted) step of a workflow and persist the
 * result. Safe to call repeatedly: completed workflows are a no-op, and a step
 * left in "running" by an interrupted Worker is re-executed on resume.
 */
export async function executeNextWorkflowStep(env, { tenantId, workflowId, now = new Date() } = {}) {
  if (!isValidId(tenantId) || !isValidId(workflowId)) return { ok: false, code: "not_found", workflowStatus: null };
  const workflow = await getWorkflowRow(env.DB, tenantId, workflowId);
  if (!workflow) return { ok: false, code: "not_found", workflowStatus: null };
  if (workflow.status === "completed" || workflow.status === "cancelled") {
    return { ok: true, executed: false, workflowStatus: workflow.status, remaining: 0 };
  }
  const pendingResult = await env.DB.prepare(
    "SELECT * FROM ai_workflow_steps WHERE organization_id = ? AND workflow_id = ? AND status IN ('pending', 'running') ORDER BY step_index ASC LIMIT 1"
  ).bind(tenantId, workflowId).first();
  const nowIso = now.toISOString();
  if (!pendingResult) {
    await env.DB.prepare("UPDATE ai_workflows SET status = 'completed', completed_at = ?, updated_at = ?, error_code = NULL WHERE id = ? AND organization_id = ? AND status <> 'completed'")
      .bind(nowIso, nowIso, workflowId, tenantId).run();
    await recordAudit(env.DB, {
      organizationId: tenantId, actorType: "ai_workflow", actorUserId: null, action: "ai.workflow.completed",
      resourceType: "ai_workflow", resourceId: workflowId
    });
    return { ok: true, executed: false, workflowStatus: "completed", remaining: 0 };
  }
  const step = pendingResult;

  await env.DB.batch([
    env.DB.prepare("UPDATE ai_workflow_steps SET status = 'running', attempts = attempts + 1, started_at = ?, error_code = NULL, updated_at = ? WHERE id = ? AND organization_id = ?").bind(nowIso, nowIso, step.id, tenantId),
    env.DB.prepare("UPDATE ai_workflows SET status = 'running', error_code = NULL, updated_at = ? WHERE id = ? AND organization_id = ?").bind(nowIso, workflowId, tenantId)
  ]);

  const effective = await resolveEffectivePlan(env.DB, tenantId, now);
  const quota = await consumeUsage(env.DB, { organizationId: tenantId, metric: "aiRuns", quantity: 1, plan: effective.plan, now });
  if (!quota.allowed) {
    await failStep(env, { tenantId, workflowId, step, code: "plan_quota_exceeded", nowIso });
    return { ok: false, code: "plan_quota_exceeded", workflowStatus: "failed", executedStep: { stepIndex: Number(step.step_index), agentKey: step.agent_key } };
  }

  const completedRows = await env.DB.prepare(
    "SELECT agent_key, output_json FROM ai_workflow_steps WHERE organization_id = ? AND workflow_id = ? AND status = 'completed' ORDER BY step_index ASC"
  ).bind(tenantId, workflowId).all();
  const prior = {};
  for (const row of completedRows?.results ?? []) prior[row.agent_key] = safeParse(row.output_json);

  const snapshot = await buildWorkspaceSnapshot(env.DB, tenantId, effective.plan, effective.source, now);
  const input = { goal: workflow.goal, snapshot, prior };
  await env.DB.prepare("UPDATE ai_workflow_steps SET input_json = ?, updated_at = ? WHERE id = ? AND organization_id = ?")
    .bind(JSON.stringify(input), nowIso, step.id, tenantId).run();

  let result;
  try {
    result = await runAgent(env, {
      organizationId: tenantId,
      userId: workflow.created_by_user_id,
      workflowId,
      agentKey: step.agent_key,
      input,
      now: new Date()
    });
  } catch (error) {
    const code = error instanceof AiAgentError ? error.code : "ai_step_failed";
    await failStep(env, { tenantId, workflowId, step, code, nowIso: new Date().toISOString() });
    return { ok: false, code, workflowStatus: "failed", executedStep: { stepIndex: Number(step.step_index), agentKey: step.agent_key } };
  }

  const doneIso = new Date().toISOString();
  const remainingRow = await env.DB.prepare(
    "SELECT COUNT(*) AS total FROM ai_workflow_steps WHERE organization_id = ? AND workflow_id = ? AND status IN ('pending', 'running') AND step_index <> ?"
  ).bind(tenantId, workflowId, Number(step.step_index)).first();
  const remaining = Number(remainingRow?.total ?? 0);
  const statements = [
    env.DB.prepare("UPDATE ai_workflow_steps SET status = 'completed', output_json = ?, error_code = NULL, completed_at = ?, updated_at = ? WHERE id = ? AND organization_id = ?")
      .bind(JSON.stringify(result.output), doneIso, doneIso, step.id, tenantId),
    env.DB.prepare("UPDATE ai_workflows SET current_step = ?, status = ?, error_code = NULL, updated_at = ?, completed_at = ? WHERE id = ? AND organization_id = ?")
      .bind(Number(step.step_index) + 1, remaining === 0 ? "completed" : "queued", doneIso, remaining === 0 ? doneIso : null, workflowId, tenantId)
  ];
  await env.DB.batch(statements);
  if (remaining === 0) {
    await recordAudit(env.DB, {
      organizationId: tenantId,
      actorType: "ai_workflow",
      actorUserId: null,
      action: "ai.workflow.completed",
      resourceType: "ai_workflow",
      resourceId: workflowId,
      metadata: { steps: WORKFLOW_STEPS.length }
    });
  }
  return {
    ok: true,
    executed: true,
    executedStep: { stepIndex: Number(step.step_index), agentKey: step.agent_key, title: step.title, usage: result.usage },
    workflowStatus: remaining === 0 ? "completed" : "queued",
    remaining
  };
}

/** Reset interrupted or failed steps so the workflow can continue from its first incomplete step. */
export async function resumeWorkflow(env, { tenantId, workflowId, now = new Date() } = {}) {
  const workflow = await getWorkflowRow(env.DB, tenantId, workflowId);
  if (!workflow) return { ok: false, code: "not_found" };
  if (workflow.status === "completed") return { ok: true, state: "completed", message: "Workflow is already complete." };
  if (workflow.status === "cancelled") return { ok: false, code: "invalid_state", message: "Cancelled workflows cannot be resumed." };
  const nowIso = now.toISOString();
  await env.DB.batch([
    env.DB.prepare("UPDATE ai_workflow_steps SET status = 'pending', error_code = NULL, updated_at = ? WHERE organization_id = ? AND workflow_id = ? AND status IN ('failed', 'running')").bind(nowIso, tenantId, workflowId),
    env.DB.prepare("UPDATE ai_workflows SET status = 'queued', error_code = NULL, updated_at = ? WHERE id = ? AND organization_id = ?").bind(nowIso, workflowId, tenantId)
  ]);
  await recordAudit(env.DB, {
    organizationId: tenantId,
    actorType: "ai_workflow",
    actorUserId: null,
    action: "ai.workflow.resumed",
    resourceType: "ai_workflow",
    resourceId: workflowId
  });
  return { ok: true, state: "queued" };
}

/**
 * Execute steps synchronously until the workflow completes, fails, or the step
 * budget is reached. Used when the Durable Object queue is not bound (local
 * development/tests) and by the Agents SDK queue callback when driving steps.
 */
export async function runWorkflowInline(env, { tenantId, workflowId, maxSteps = 8 } = {}) {
  let last = { ok: true, executed: false, workflowStatus: "queued", remaining: WORKFLOW_STEPS.length };
  for (let i = 0; i < maxSteps; i += 1) {
    last = await executeNextWorkflowStep(env, { tenantId, workflowId });
    if (!last.ok || !last.executed || !["queued", "running"].includes(last.workflowStatus)) break;
  }
  return last;
}

/** Find workflows that were left queued/running (for example after a restart). */
export async function findStalledWorkflows(db, { now = new Date(), staleMs = 120000, limit = 20 } = {}) {
  const cutoff = new Date(now.getTime() - staleMs).toISOString();
  const rows = await db.prepare(
    "SELECT id, organization_id FROM ai_workflows WHERE status IN ('queued', 'running') AND updated_at < ? ORDER BY updated_at ASC LIMIT ?"
  ).bind(cutoff, Math.max(1, Math.min(50, limit))).all();
  return (rows?.results ?? []).map((row) => ({ workflowId: row.id, tenantId: row.organization_id }));
}
