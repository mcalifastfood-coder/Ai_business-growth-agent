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
  const paused = Boolean(row.paused_at) && ["queued", "running"].includes(row.status);
  return {
    id: row.id,
    goal: row.goal,
    status: paused ? "paused" : row.status,
    currentStep: Number(row.current_step),
    totalSteps: Number(row.total_steps),
    errorCode: row.error_code ?? null,
    pausedAt: row.paused_at ?? null,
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
  const workflow = await getWorkflowRow(env.DB, tenantId, workflowId);
  if (workflow?.status === "cancelled") {
    await env.DB.prepare("UPDATE ai_workflow_steps SET status = 'skipped', error_code = 'workflow_cancelled', updated_at = ? WHERE id = ? AND organization_id = ?").bind(nowIso, step.id, tenantId).run();
    return;
  }
  await env.DB.batch([
    env.DB.prepare("UPDATE ai_workflow_steps SET status = 'failed', error_code = ?, updated_at = ? WHERE id = ? AND organization_id = ?").bind(code, nowIso, step.id, tenantId),
    env.DB.prepare("UPDATE ai_workflows SET status = 'failed', error_code = ?, updated_at = ? WHERE id = ? AND organization_id = ?").bind(code, nowIso, workflowId, tenantId)
  ]);
  try {
    await env.DB.prepare(
      "UPDATE manager_commands SET status = 'failed', error_code = ?, updated_at = ? WHERE organization_id = ? AND workflow_id = ? AND status <> 'cancelled'"
    ).bind(code, nowIso, tenantId, workflowId).run();
  } catch { /* manager table not present before migration 0012 */ }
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
  if (workflow.paused_at) {
    const pendingCount = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM ai_workflow_steps WHERE organization_id = ? AND workflow_id = ? AND status IN ('pending', 'running')"
    ).bind(tenantId, workflowId).first();
    return { ok: true, executed: false, paused: true, workflowStatus: "paused", remaining: Number(pendingCount?.total ?? 0) };
  }
  const pendingResult = await env.DB.prepare(
    "SELECT * FROM ai_workflow_steps WHERE organization_id = ? AND workflow_id = ? AND status IN ('pending', 'running') ORDER BY step_index ASC LIMIT 1"
  ).bind(tenantId, workflowId).first();
  const nowIso = now.toISOString();
  if (!pendingResult) {
    const currentWorkflow = await getWorkflowRow(env.DB, tenantId, workflowId);
    if (currentWorkflow?.status === "cancelled") {
      await env.DB.prepare("UPDATE ai_workflows SET status = 'cancelled', paused_at = NULL, completed_at = COALESCE(completed_at, ?), updated_at = ?, error_code = NULL WHERE id = ? AND organization_id = ?")
        .bind(nowIso, nowIso, workflowId, tenantId).run();
      return { ok: true, executed: false, workflowStatus: "cancelled", remaining: 0 };
    }
    if (currentWorkflow?.paused_at) {
      await env.DB.prepare("UPDATE ai_workflows SET status = 'queued', updated_at = ? WHERE id = ? AND organization_id = ? AND status <> 'cancelled'")
        .bind(nowIso, workflowId, tenantId).run();
      return { ok: true, executed: false, workflowStatus: "queued", paused: true, remaining: 0 };
    }
    await env.DB.prepare("UPDATE ai_workflows SET status = 'completed', completed_at = ?, updated_at = ?, error_code = NULL WHERE id = ? AND organization_id = ? AND status <> 'completed' AND status <> 'cancelled'")
      .bind(nowIso, nowIso, workflowId, tenantId).run();
    await syncManagerCompleted(env, tenantId, workflowId, nowIso);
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

  let managerRow = null;
  try {
    managerRow = await env.DB.prepare(
      "SELECT id, plan_json, status FROM manager_commands WHERE organization_id = ? AND workflow_id = ? LIMIT 1"
    ).bind(tenantId, workflowId).first();
  } catch { managerRow = null; }
  const managerPlan = managerRow?.plan_json ? safeParse(managerRow.plan_json) : null;
  const snapshot = await buildWorkspaceSnapshot(env.DB, tenantId, effective.plan, effective.source, now);
  const input = { goal: workflow.goal, snapshot, prior, ...(managerPlan ? { managerPlan } : {}) };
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

  const currentWorkflow = await getWorkflowRow(env.DB, tenantId, workflowId);
  if (currentWorkflow?.status === "cancelled") {
    const cancelIso = new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare("UPDATE ai_workflow_steps SET status = 'skipped', error_code = 'workflow_cancelled', updated_at = ? WHERE id = ? AND organization_id = ?").bind(cancelIso, step.id, tenantId),
      env.DB.prepare("UPDATE ai_workflows SET status = 'cancelled', paused_at = NULL, updated_at = ? WHERE id = ? AND organization_id = ?").bind(cancelIso, workflowId, tenantId)
    ]);
    return { ok: true, executed: false, workflowStatus: "cancelled", remaining: 0 };
  }
  const paused = Boolean(currentWorkflow?.paused_at);
  const doneIso = new Date().toISOString();
  const remainingRow = await env.DB.prepare(
    "SELECT COUNT(*) AS total FROM ai_workflow_steps WHERE organization_id = ? AND workflow_id = ? AND status IN ('pending', 'running') AND step_index <> ?"
  ).bind(tenantId, workflowId, Number(step.step_index)).first();
  const remaining = Number(remainingRow?.total ?? 0);
  const statements = [
    env.DB.prepare("UPDATE ai_workflow_steps SET status = 'completed', output_json = ?, error_code = NULL, completed_at = ?, updated_at = ? WHERE id = ? AND organization_id = ?")
      .bind(JSON.stringify(result.output), doneIso, doneIso, step.id, tenantId),
    env.DB.prepare("UPDATE ai_workflows SET current_step = ?, status = ?, error_code = NULL, updated_at = ?, completed_at = ? WHERE id = ? AND organization_id = ?")
      .bind(Number(step.step_index) + 1, remaining === 0 ? (paused ? "queued" : "completed") : "queued", doneIso, (remaining === 0 && !paused) ? doneIso : null, workflowId, tenantId)
  ];
  await env.DB.batch(statements);
  if (remaining === 0 && !paused) {
    await syncManagerCompleted(env, tenantId, workflowId, doneIso);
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
    workflowStatus: remaining === 0 ? (paused ? "queued" : "completed") : "queued",
    remaining
  };
}

/** Reset interrupted or failed steps so the workflow can continue from its first incomplete step. */
export async function resumeWorkflow(env, { tenantId, workflowId, now = new Date() } = {}) {
  const workflow = await getWorkflowRow(env.DB, tenantId, workflowId);
  if (!workflow) return { ok: false, code: "not_found" };
  try {
    const manager = await env.DB.prepare("SELECT status FROM manager_commands WHERE organization_id = ? AND workflow_id = ? LIMIT 1").bind(tenantId, workflowId).first();
    if (manager?.status === "cancelled") return { ok: false, code: "invalid_state", message: "Cancelled workflows cannot be resumed." };
  } catch { /* manager table optional */ }
  if (workflow.status === "completed") return { ok: true, state: "completed", message: "Workflow is already complete." };
  if (workflow.status === "cancelled") return { ok: false, code: "invalid_state", message: "Cancelled workflows cannot be resumed." };
  const nowIso = now.toISOString();
  await env.DB.batch([
    env.DB.prepare("UPDATE ai_workflow_steps SET status = 'pending', error_code = NULL, updated_at = ? WHERE organization_id = ? AND workflow_id = ? AND status IN ('failed', 'running')").bind(nowIso, tenantId, workflowId),
    env.DB.prepare("UPDATE ai_workflows SET status = 'queued', error_code = NULL, paused_at = NULL, updated_at = ? WHERE id = ? AND organization_id = ?").bind(nowIso, workflowId, tenantId)
  ]);
  try {
    await env.DB.prepare(
      "UPDATE manager_commands SET status = 'queued', error_code = NULL, updated_at = ? WHERE organization_id = ? AND workflow_id = ? AND status IN ('paused', 'failed')"
    ).bind(nowIso, tenantId, workflowId).run();
  } catch { /* manager table not present before migration 0012 */ }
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

/** Pause a queued/running workflow. Paused workflows are not executed or recovered until resumed. */
export async function pauseWorkflow(env, { tenantId, workflowId, now = new Date() } = {}) {
  const workflow = await getWorkflowRow(env.DB, tenantId, workflowId);
  if (!workflow) return { ok: false, code: "not_found" };
  if (workflow.status === "completed") return { ok: false, code: "invalid_state", message: "Completed workflows cannot be paused." };
  if (workflow.status === "cancelled") return { ok: false, code: "invalid_state", message: "Cancelled workflows cannot be paused." };
  if (workflow.paused_at) return { ok: true, state: "paused", message: "Workflow is already paused." };
  if (workflow.status === "failed") return { ok: false, code: "invalid_state", message: "Failed workflows must be resumed instead of paused." };
  const nowIso = now.toISOString();
  await env.DB.prepare("UPDATE ai_workflows SET paused_at = ?, updated_at = ? WHERE organization_id = ? AND id = ?").bind(nowIso, nowIso, tenantId, workflowId).run();
  try {
    await env.DB.prepare(
      "UPDATE manager_commands SET status = 'paused', updated_at = ? WHERE organization_id = ? AND workflow_id = ? AND status IN ('queued', 'running')"
    ).bind(nowIso, tenantId, workflowId).run();
  } catch { /* manager table not present before migration 0012 */ }
  await recordAudit(env.DB, { organizationId: tenantId, actorType: "ai_workflow", actorUserId: null, action: "ai.workflow.paused", resourceType: "ai_workflow", resourceId: workflowId });
  return { ok: true, state: "paused" };
}

/** Cancel a workflow permanently. Queued/pending work is skipped and cannot be resumed. */
export async function cancelWorkflow(env, { tenantId, workflowId, now = new Date() } = {}) {
  const workflow = await getWorkflowRow(env.DB, tenantId, workflowId);
  if (!workflow) return { ok: false, code: "not_found" };
  if (workflow.status === "cancelled") return { ok: true, state: "cancelled", message: "Workflow is already cancelled." };
  if (workflow.status === "completed") return { ok: false, code: "invalid_state", message: "Completed workflows cannot be cancelled." };
  const nowIso = now.toISOString();
  await env.DB.batch([
    env.DB.prepare("UPDATE ai_workflow_steps SET status = 'skipped', error_code = 'workflow_cancelled', updated_at = ? WHERE organization_id = ? AND workflow_id = ? AND status IN ('pending', 'running', 'failed')").bind(nowIso, tenantId, workflowId),
    env.DB.prepare("UPDATE ai_workflows SET status = 'cancelled', paused_at = NULL, completed_at = ?, error_code = NULL, updated_at = ? WHERE organization_id = ? AND id = ?").bind(nowIso, nowIso, tenantId, workflowId)
  ]);
  try {
    await env.DB.prepare(
      "UPDATE manager_commands SET status = 'cancelled', error_code = 'cancelled', completed_at = ?, updated_at = ? WHERE organization_id = ? AND workflow_id = ? AND status <> 'completed'"
    ).bind(nowIso, nowIso, tenantId, workflowId).run();
  } catch { /* manager table not present before migration 0012 */ }
  await recordAudit(env.DB, { organizationId: tenantId, actorType: "ai_workflow", actorUserId: null, action: "ai.workflow.cancelled", resourceType: "ai_workflow", resourceId: workflowId });
  return { ok: true, state: "cancelled" };
}

/** Aggregate the six agent outputs into the General Manager command result. */
async function syncManagerCompleted(env, tenantId, workflowId, nowIso) {
  let manager = null;
  try {
    manager = await env.DB.prepare(
      "SELECT id, plan_json, status FROM manager_commands WHERE organization_id = ? AND workflow_id = ? LIMIT 1"
    ).bind(tenantId, workflowId).first();
  } catch { return; }
  if (!manager || manager.status === "cancelled") return;
  const steps = await env.DB.prepare(
    "SELECT step_index, agent_key, title, status, output_json FROM ai_workflow_steps WHERE organization_id = ? AND workflow_id = ? ORDER BY step_index ASC"
  ).bind(tenantId, workflowId).all();
  const plan = safeParse(manager.plan_json);
  const agents = (steps?.results ?? []).map((row) => ({
    stepIndex: Number(row.step_index),
    agentKey: row.agent_key,
    title: row.title,
    status: row.status,
    output: safeParse(row.output_json)
  }));
  const completed = agents.filter((a) => a.status === "completed").length;
  const allCompleted = agents.length === WORKFLOW_STEPS.length && completed === agents.length;
  const result = {
    commandSummary: plan?.command_summary ?? null,
    priority: plan?.priority ?? "normal",
    completedAt: allCompleted ? nowIso : null,
    agentsCompleted: completed,
    agentsTotal: agents.length,
    agents
  };
  try {
    await env.DB.prepare(
      "UPDATE manager_commands SET status = ?, error_code = NULL, result_json = ?, completed_at = ?, updated_at = ? WHERE id = ? AND organization_id = ? AND status <> 'cancelled'"
    ).bind(allCompleted ? "completed" : "failed", JSON.stringify(result), allCompleted ? nowIso : null, nowIso, manager.id, tenantId).run();
  } catch { /* best effort */ }
}

const MANAGER_IDEMPOTENCY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;

export function validateManagerIdempotencyKey(value) {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || !MANAGER_IDEMPOTENCY_PATTERN.test(value)) return false;
  return value;
}

function publicManager(row) {
  return {
    id: row.id,
    command: row.command,
    status: row.status,
    workflowId: row.workflow_id ?? null,
    errorCode: row.error_code ?? null,
    plan: safeParse(row.plan_json),
    result: safeParse(row.result_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at ?? null
  };
}

export async function getManagerCommandRow(db, organizationId, managerId) {
  if (!isValidId(organizationId) || !isValidId(managerId)) return null;
  return db.prepare("SELECT * FROM manager_commands WHERE organization_id = ? AND id = ? LIMIT 1").bind(organizationId, managerId).first();
}

export async function getManagerCommandView(env, tenantId, managerId) {
  const row = await getManagerCommandRow(env.DB, tenantId, managerId);
  if (!row) return null;
  let workflow = null;
  let steps = [];
  if (row.workflow_id) {
    const view = await getWorkflowView(env.DB, tenantId, row.workflow_id);
    workflow = view?.workflow ?? null;
    steps = view?.steps ?? [];
  }
  return { manager: publicManager(row), workflow, steps };
}

export async function listManagerCommands(db, organizationId, limit = 25) {
  const bounded = Math.max(1, Math.min(50, Number(limit) || 25));
  const rows = await db.prepare(
    "SELECT * FROM manager_commands WHERE organization_id = ? ORDER BY created_at DESC LIMIT ?"
  ).bind(organizationId, bounded).all();
  return (rows?.results ?? []).map((row) => {
    const full = publicManager(row);
    const result = full.result;
    return {
      id: full.id,
      command: full.command,
      status: full.status,
      workflowId: full.workflowId,
      errorCode: full.errorCode,
      planSummary: full.plan?.command_summary ?? null,
      priority: full.plan?.priority ?? null,
      agentsCompleted: result?.agentsCompleted ?? 0,
      agentsTotal: result?.agentsTotal ?? WORKFLOW_STEPS.length,
      createdAt: full.createdAt,
      updatedAt: full.updatedAt,
      completedAt: full.completedAt
    };
  });
}

/**
 * Create a General Manager command: the manager plans the command with one AI
 * run, assigns the six specialist agents, and records a six-step workflow
 * linked to the command. Returns { replay: true } for a repeated idempotency key.
 */
export async function createManagerCommand(env, { organizationId, userId, command, idempotencyKey = null, now = new Date() } = {}) {
  if (!isValidId(organizationId) || !isValidId(userId)) throw new AiAgentError("invalid_tenant", "Organization and user are required.");
  const cleaned = validateGoal(command);
  if (!cleaned) throw new AiAgentError("invalid_command", "Describe the command in 5 to 1000 characters.");
  if (idempotencyKey !== null) {
    const existing = await env.DB.prepare(
      "SELECT * FROM manager_commands WHERE organization_id = ? AND idempotency_key = ? LIMIT 1"
    ).bind(organizationId, idempotencyKey).first();
    if (existing) {
      if (existing.command !== cleaned) throw new AiAgentError("idempotency_conflict", "This idempotency key was already used with a different command.");
      return { replay: true, manager: publicManager(existing), workflowId: existing.workflow_id ?? null };
    }
  }
  const managerId = newId("mgc");
  const nowIso = now.toISOString();
  try {
    await env.DB.prepare(
      "INSERT INTO manager_commands (id, organization_id, created_by_user_id, command, status, workflow_id, idempotency_key, plan_json, result_json, error_code, created_at, updated_at, completed_at) VALUES (?, ?, ?, ?, 'planning', NULL, ?, NULL, NULL, NULL, ?, ?, NULL)"
    ).bind(managerId, organizationId, userId, cleaned, idempotencyKey, nowIso, nowIso).run();
  } catch (error) {
    if (idempotencyKey !== null) {
      const existing = await env.DB.prepare(
        "SELECT * FROM manager_commands WHERE organization_id = ? AND idempotency_key = ? LIMIT 1"
      ).bind(organizationId, idempotencyKey).first();
      if (existing) {
        if (existing.command !== cleaned) throw new AiAgentError("idempotency_conflict", "This idempotency key was already used with a different command.");
        return { replay: true, manager: publicManager(existing), workflowId: existing.workflow_id ?? null };
      }
    }
    throw error;
  }

  let workflowId;
  try {
    workflowId = await createWorkflow(env.DB, { organizationId, userId, goal: cleaned, now });
  } catch (error) {
    await env.DB.prepare("UPDATE manager_commands SET status = 'failed', error_code = 'workflow_create_failed', updated_at = ? WHERE id = ? AND organization_id = ?")
      .bind(new Date().toISOString(), managerId, organizationId).run();
    throw error;
  }
  const createdIso = new Date().toISOString();
  await env.DB.prepare("UPDATE manager_commands SET workflow_id = ?, updated_at = ? WHERE id = ? AND organization_id = ?")
    .bind(workflowId, createdIso, managerId, organizationId).run();

  const effective = await resolveEffectivePlan(env.DB, organizationId, now);
  const quota = await consumeUsage(env.DB, { organizationId, metric: "aiRuns", quantity: 1, plan: effective.plan, now });
  if (!quota.allowed) {
    await env.DB.batch([
      env.DB.prepare("UPDATE manager_commands SET status = 'failed', error_code = 'plan_quota_exceeded', updated_at = ? WHERE id = ? AND organization_id = ?").bind(createdIso, managerId, organizationId),
      env.DB.prepare("UPDATE ai_workflows SET status = 'failed', error_code = 'plan_quota_exceeded', updated_at = ? WHERE id = ? AND organization_id = ?").bind(createdIso, workflowId, organizationId)
    ]);
    throw new AiAgentError("plan_quota_exceeded", `Monthly AI run limit (${quota.limit}) reached for your plan.`);
  }

  let planning;
  try {
    const snapshot = await buildWorkspaceSnapshot(env.DB, organizationId, effective.plan, effective.source, now);
    planning = await runAgent(env, {
      organizationId, userId, workflowId, agentKey: "general_manager",
      input: { goal: cleaned, snapshot }, now
    });
  } catch (error) {
    const code = error instanceof AiAgentError ? error.code : "ai_planning_failed";
    const failedIso = new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare("UPDATE manager_commands SET status = 'failed', error_code = ?, updated_at = ? WHERE id = ? AND organization_id = ?").bind(code, failedIso, managerId, organizationId),
      env.DB.prepare("UPDATE ai_workflows SET status = 'failed', error_code = ?, updated_at = ? WHERE id = ? AND organization_id = ?").bind(code, failedIso, workflowId, organizationId)
    ]);
    if (error instanceof AiAgentError) throw error;
    throw new AiAgentError("ai_provider_error", "The General Manager could not plan this command.");
  }

  const plannedIso = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare("UPDATE manager_commands SET status = 'queued', plan_json = ?, error_code = NULL, updated_at = ? WHERE id = ? AND organization_id = ?").bind(JSON.stringify(planning.output), plannedIso, managerId, organizationId),
    env.DB.prepare("UPDATE ai_workflows SET updated_at = ? WHERE id = ? AND organization_id = ?").bind(plannedIso, workflowId, organizationId)
  ]);
  const row = await getManagerCommandRow(env.DB, organizationId, managerId);
  return { replay: false, manager: publicManager(row), workflowId, plan: planning.output, runId: planning.runId };
}

/** Find workflows that were left queued/running (for example after a restart). */
export async function findStalledWorkflows(db, { now = new Date(), staleMs = 120000, limit = 20 } = {}) {
  const cutoff = new Date(now.getTime() - staleMs).toISOString();
  const rows = await db.prepare(
    "SELECT id, organization_id FROM ai_workflows WHERE status IN ('queued', 'running') AND paused_at IS NULL AND updated_at < ? ORDER BY updated_at ASC LIMIT ?"
  ).bind(cutoff, Math.max(1, Math.min(50, limit))).all();
  return (rows?.results ?? []).map((row) => ({ workflowId: row.id, tenantId: row.organization_id }));
}
