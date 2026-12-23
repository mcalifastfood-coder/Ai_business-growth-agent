import { ApiError, clientIp, enforceRateLimit, isHttpUrl, json, readJson } from "../http.js";
import { aiStatus } from "../ai-client.js";
import { AiAgentError, runAgent } from "../ai-agents.js";
import {
  createWorkflow, getWorkflowView, listWorkflows, resumeWorkflow, pauseWorkflow, cancelWorkflow,
  runWorkflowInline, validateGoal, createManagerCommand, getManagerCommandView, listManagerCommands,
  getManagerCommandRow, validateManagerIdempotencyKey
} from "../ai-workflow.js";
import { consumeUsage, isValidId, readPlatformFlags } from "../store.js";
import { resolveEffectivePlan } from "../entitlements.js";
import { recordAudit } from "../audit.js";
import { requireSession, requireAction } from "../session-guard.js";

function requireAiConfigured(env) {
  const status = aiStatus(env);
  if (!status.configured) {
    throw new ApiError(503, "ai_not_configured", "Workers AI is not configured on this deployment yet. Bind the AI binding in wrangler.toml and deploy with owner approval.");
  }
  return status;
}

async function requireJobsRunning(env) {
  const flags = await readPlatformFlags(env);
  if (!flags.available) throw new ApiError(503, "platform_controls_unavailable", "Service controls are unavailable. Try again shortly.");
  if (flags.jobsPaused) throw new ApiError(503, "jobs_paused", "Background jobs are paused by the platform administrator.");
}

async function enqueueOrRun(env, { tenantId, workflowId }) {
  const binding = env.GROWTH_AGENT;
  if (binding && typeof binding.idFromName === "function" && typeof binding.get === "function") {
    const stub = binding.get(binding.idFromName("org:" + tenantId));
    try {
      await stub.queueAiWorkflow({ tenantId, workflowId });
      return "durable_agent";
    } catch {
      // Fall through to inline execution so the user's workflow is not lost.
      const result = await runWorkflowInline(env, { tenantId, workflowId });
      return result.ok ? "inline_fallback" : "inline_fallback_failed";
    }
  }
  await runWorkflowInline(env, { tenantId, workflowId });
  return "inline";
}

function agentErrorToApiError(error) {
  if (error instanceof AiAgentError) {
    if (error.code === "ai_not_configured") return new ApiError(503, "ai_not_configured", error.message);
    if (error.code === "ai_provider_error" || error.code === "ai_empty_response" || error.code === "ai_invalid_output") {
      return new ApiError(502, error.code, error.message);
    }
    if (error.code === "plan_quota_exceeded") return new ApiError(402, "plan_quota_exceeded", error.message);
  }
  return error;
}

export async function handleAiWorkflowCreate(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "create");
  const orgId = auth.principal.tenantId;
  requireAiConfigured(env);
  await requireJobsRunning(env);
  await enforceRateLimit(env, { bucket: "ai_workflow_org", key: orgId, limit: 20, windowSeconds: 3600 });
  const body = await readJson(request);
  const goal = validateGoal(body.goal);
  if (!goal) throw new ApiError(400, "invalid_goal", "Describe your goal in 5 to 1000 characters.");
  const workflowId = await createWorkflow(env.DB, { organizationId: orgId, userId: auth.principal.userId, goal, now: new Date() });
  const execution = await enqueueOrRun(env, { tenantId: orgId, workflowId });
  await recordAudit(env.DB, {
    organizationId: orgId,
    actorUserId: auth.principal.userId,
    action: "ai.workflow.started",
    resourceType: "ai_workflow",
    resourceId: workflowId,
    metadata: { execution }
  });
  const view = await getWorkflowView(env.DB, orgId, workflowId);
  if (view.workflow.status === "failed" && view.workflow.errorCode === "plan_quota_exceeded") {
    throw new ApiError(402, "plan_quota_exceeded", "Monthly AI run limit reached for your plan. Resume this workflow after a plan change.");
  }
  return json({ ok: true, ...view, execution }, 201);
}

export async function handleAiWorkflowsList(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "read");
  const orgId = auth.principal.tenantId;
  const [workflows, effective, status, managerCommands] = await Promise.all([
    listWorkflows(env.DB, orgId, 25),
    resolveEffectivePlan(env.DB, orgId),
    Promise.resolve(aiStatus(env)),
    listManagerCommands(env.DB, orgId, 10).catch(() => [])
  ]);
  return json({
    workflows,
    managerCommands,
    ai: status,
    plan: { key: effective.plan, source: effective.source },
    note: "Workflows run six specialized agents on Cloudflare Workers AI in sequence. The General Manager plans a command and assigns all six agents. Results are advisory; campaign drafts still require human review and sending stays disabled."
  });
}

export async function handleAiWorkflowPause(request, env, workflowId) {
  const auth = await requireSession(request, env);
  requireAction(auth, "update");
  const orgId = auth.principal.tenantId;
  if (!isValidId(workflowId)) throw new ApiError(404, "not_found", "Not found.");
  const paused = await pauseWorkflow(env, { tenantId: orgId, workflowId, now: new Date() });
  if (!paused.ok) {
    if (paused.code === "not_found") throw new ApiError(404, "not_found", "Not found.");
    throw new ApiError(409, paused.code || "invalid_state", paused.message || "This workflow cannot be paused.");
  }
  await recordAudit(env.DB, { organizationId: orgId, actorUserId: auth.principal.userId, action: "ai.workflow.paused_by_user", resourceType: "ai_workflow", resourceId: workflowId });
  const view = await getWorkflowView(env.DB, orgId, workflowId);
  return json({ ok: true, ...view, message: paused.message || "Workflow paused. Resume it to continue." });
}

export async function handleAiWorkflowCancel(request, env, workflowId) {
  const auth = await requireSession(request, env);
  requireAction(auth, "update");
  const orgId = auth.principal.tenantId;
  if (!isValidId(workflowId)) throw new ApiError(404, "not_found", "Not found.");
  const cancelled = await cancelWorkflow(env, { tenantId: orgId, workflowId, now: new Date() });
  if (!cancelled.ok) {
    if (cancelled.code === "not_found") throw new ApiError(404, "not_found", "Not found.");
    throw new ApiError(409, cancelled.code || "invalid_state", cancelled.message || "This workflow cannot be cancelled.");
  }
  await recordAudit(env.DB, { organizationId: orgId, actorUserId: auth.principal.userId, action: "ai.workflow.cancelled_by_user", resourceType: "ai_workflow", resourceId: workflowId });
  const view = await getWorkflowView(env.DB, orgId, workflowId);
  return json({ ok: true, ...view, message: cancelled.message || "Workflow cancelled. It cannot be resumed." });
}

/** General Manager: receives a workspace command, plans it, leads six agents and returns their results. */
export async function handleManagerCommandCreate(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "create");
  const orgId = auth.principal.tenantId;
  requireAiConfigured(env);
  await requireJobsRunning(env);
  await enforceRateLimit(env, { bucket: "ai_manager_org", key: orgId, limit: 20, windowSeconds: 3600 });
  const body = await readJson(request);
  const command = validateGoal(typeof body.command === "string" ? body.command.trim() : "");
  if (!command) throw new ApiError(400, "invalid_command", "Describe the command in 5 to 1000 characters.");
  const rawKey = request.headers.get("Idempotency-Key") ?? body.idempotencyKey ?? null;
  const idempotencyKey = validateManagerIdempotencyKey(rawKey);
  if (idempotencyKey === false) {
    throw new ApiError(400, "invalid_idempotency_key", "Idempotency key must be 8 to 128 safe characters.");
  }
  let created;
  try {
    created = await createManagerCommand(env, {
      organizationId: orgId, userId: auth.principal.userId, command, idempotencyKey, now: new Date()
    });
  } catch (error) {
    if (error instanceof AiAgentError) {
      if (error.code === "plan_quota_exceeded") throw new ApiError(402, "plan_quota_exceeded", error.message);
      if (error.code === "idempotency_conflict") throw new ApiError(409, "idempotency_conflict", error.message);
      if (error.code === "invalid_command") throw new ApiError(400, "invalid_command", error.message);
      throw agentErrorToApiError(error);
    }
    throw error;
  }
  if (created.replay) {
    const replayView = await getManagerCommandView(env, orgId, created.manager.id);
    return json({ ok: true, replay: true, execution: "replay", ...replayView }, 200);
  }
  const execution = await enqueueOrRun(env, { tenantId: orgId, workflowId: created.workflowId });
  await recordAudit(env.DB, {
    organizationId: orgId, actorUserId: auth.principal.userId, action: "ai.manager.command_started",
    resourceType: "manager_command", resourceId: created.manager.id, metadata: { execution }
  });
  const view = await getManagerCommandView(env, orgId, created.manager.id);
  return json({ ok: true, replay: false, execution, ...view }, 201);
}

export async function handleManagerCommandList(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "read");
  const orgId = auth.principal.tenantId;
  const commands = await listManagerCommands(env.DB, orgId, 25);
  return json({ ok: true, commands, ai: aiStatus(env), note: "The General Manager plans each command and assigns the six specialist agents. Results are advisory; no message is sent." });
}

export async function handleManagerCommandDetail(request, env, managerId) {
  const auth = await requireSession(request, env);
  requireAction(auth, "read");
  const orgId = auth.principal.tenantId;
  if (!isValidId(managerId)) throw new ApiError(404, "not_found", "Not found.");
  const view = await getManagerCommandView(env, orgId, managerId);
  if (!view) throw new ApiError(404, "not_found", "Not found.");
  return json({ ok: true, ...view, ai: aiStatus(env) });
}

async function managerWorkflowForAction(env, orgId, managerId) {
  if (!isValidId(managerId)) throw new ApiError(404, "not_found", "Not found.");
  const row = await getManagerCommandRow(env.DB, orgId, managerId);
  if (!row || !row.workflow_id) throw new ApiError(404, "not_found", "Not found.");
  return row;
}

export async function handleManagerCommandPause(request, env, managerId) {
  const auth = await requireSession(request, env);
  requireAction(auth, "update");
  const orgId = auth.principal.tenantId;
  const row = await managerWorkflowForAction(env, orgId, managerId);
  const paused = await pauseWorkflow(env, { tenantId: orgId, workflowId: row.workflow_id, now: new Date() });
  if (!paused.ok) {
    if (paused.code === "not_found") throw new ApiError(404, "not_found", "Not found.");
    throw new ApiError(409, paused.code || "invalid_state", paused.message || "This command cannot be paused.");
  }
  await recordAudit(env.DB, { organizationId: orgId, actorUserId: auth.principal.userId, action: "ai.manager.command_paused", resourceType: "manager_command", resourceId: managerId });
  const view = await getManagerCommandView(env, orgId, managerId);
  return json({ ok: true, ...view, message: paused.message || "Command paused." });
}

export async function handleManagerCommandResume(request, env, managerId) {
  const auth = await requireSession(request, env);
  requireAction(auth, "update");
  const orgId = auth.principal.tenantId;
  requireAiConfigured(env);
  await requireJobsRunning(env);
  const row = await managerWorkflowForAction(env, orgId, managerId);
  const resumed = await resumeWorkflow(env, { tenantId: orgId, workflowId: row.workflow_id, now: new Date() });
  if (!resumed.ok) {
    if (resumed.code === "not_found") throw new ApiError(404, "not_found", "Not found.");
    throw new ApiError(409, resumed.code || "invalid_state", resumed.message || "This command cannot be resumed.");
  }
  let execution = "none";
  if (resumed.state !== "completed") {
    execution = await enqueueOrRun(env, { tenantId: orgId, workflowId: row.workflow_id });
  }
  await recordAudit(env.DB, { organizationId: orgId, actorUserId: auth.principal.userId, action: "ai.manager.command_resumed", resourceType: "manager_command", resourceId: managerId, metadata: { execution } });
  const view = await getManagerCommandView(env, orgId, managerId);
  return json({ ok: true, execution, ...view, message: resumed.message || "Command resumed." });
}

export async function handleManagerCommandCancel(request, env, managerId) {
  const auth = await requireSession(request, env);
  requireAction(auth, "update");
  const orgId = auth.principal.tenantId;
  const row = await managerWorkflowForAction(env, orgId, managerId);
  const cancelled = await cancelWorkflow(env, { tenantId: orgId, workflowId: row.workflow_id, now: new Date() });
  if (!cancelled.ok) {
    if (cancelled.code === "not_found") throw new ApiError(404, "not_found", "Not found.");
    throw new ApiError(409, cancelled.code || "invalid_state", cancelled.message || "This command cannot be cancelled.");
  }
  await recordAudit(env.DB, { organizationId: orgId, actorUserId: auth.principal.userId, action: "ai.manager.command_cancelled", resourceType: "manager_command", resourceId: managerId });
  const view = await getManagerCommandView(env, orgId, managerId);
  return json({ ok: true, ...view, message: cancelled.message || "Command cancelled." });
}

export async function handleAiWorkflowDetail(request, env, workflowId) {
  const auth = await requireSession(request, env);
  requireAction(auth, "read");
  if (!isValidId(workflowId)) throw new ApiError(404, "not_found", "Not found.");
  const view = await getWorkflowView(env.DB, auth.principal.tenantId, workflowId);
  if (!view) throw new ApiError(404, "not_found", "Not found.");
  return json({ ...view, ai: aiStatus(env) });
}

export async function handleAiWorkflowResume(request, env, workflowId) {
  const auth = await requireSession(request, env);
  requireAction(auth, "create");
  const orgId = auth.principal.tenantId;
  requireAiConfigured(env);
  await requireJobsRunning(env);
  await enforceRateLimit(env, { bucket: "ai_workflow_org", key: orgId, limit: 20, windowSeconds: 3600 });
  if (!isValidId(workflowId)) throw new ApiError(404, "not_found", "Not found.");
  const resumed = await resumeWorkflow(env, { tenantId: orgId, workflowId });
  if (!resumed.ok) {
    if (resumed.code === "not_found") throw new ApiError(404, "not_found", "Not found.");
    throw new ApiError(409, resumed.code || "invalid_state", resumed.message || "This workflow cannot be resumed.");
  }
  if (resumed.state === "completed") {
    const view = await getWorkflowView(env.DB, orgId, workflowId);
    return json({ ok: true, ...view, execution: "none", message: "Workflow is already complete." });
  }
  const execution = await enqueueOrRun(env, { tenantId: orgId, workflowId });
  await recordAudit(env.DB, {
    organizationId: orgId,
    actorUserId: auth.principal.userId,
    action: "ai.workflow.resumed_by_user",
    resourceType: "ai_workflow",
    resourceId: workflowId,
    metadata: { execution }
  });
  const view = await getWorkflowView(env.DB, orgId, workflowId);
  return json({ ok: true, ...view, execution });
}

/** Run only the data-extraction agent on user-supplied text and return a validated preview. */
export async function handleAiExtractionPreview(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "create");
  const orgId = auth.principal.tenantId;
  requireAiConfigured(env);
  await requireJobsRunning(env);
  await enforceRateLimit(env, { bucket: "ai_extract_org", key: orgId, limit: 40, windowSeconds: 3600 });
  const body = await readJson(request);
  const rawText = typeof body.rawText === "string" ? body.rawText.trim() : "";
  if (rawText.length < 20 || rawText.length > 8000) {
    throw new ApiError(400, "invalid_text", "Paste 20 to 8000 characters of source text to extract prospects.");
  }
  if (body.source !== undefined && (typeof body.source !== "string" || body.source.length > 200)) {
    throw new ApiError(400, "invalid_source", "Source must be at most 200 characters.");
  }
  if (body.sourceUrl !== undefined && typeof body.sourceUrl !== "string") {
    throw new ApiError(400, "invalid_source_url", "Source URL must be text.");
  }
  if (body.sourceUrl !== undefined && typeof body.sourceUrl === "string") {
    const trimmedSourceUrl = body.sourceUrl.trim();
    if (trimmedSourceUrl && !isHttpUrl(trimmedSourceUrl)) {
      throw new ApiError(400, "invalid_source_url", "Source URL must be an http(s) URL.");
    }
  }
  const effective = await resolveEffectivePlan(env.DB, orgId);
  const now = new Date();
  const quota = await consumeUsage(env.DB, { organizationId: orgId, metric: "aiRuns", quantity: 1, plan: effective.plan, now });
  if (!quota.allowed) {
    throw new ApiError(402, "plan_quota_exceeded", `Monthly AI run limit (${quota.limit}) reached for your plan.`);
  }
  try {
    const result = await runAgent(env, {
      organizationId: orgId,
      userId: auth.principal.userId,
      workflowId: null,
      agentKey: "data_extraction",
      input: {
        goal: "Extract prospect records from user-supplied text",
        rawText,
        source: typeof body.source === "string" ? body.source.trim() : "",
        sourceUrl: typeof body.sourceUrl === "string" ? body.sourceUrl.trim() : ""
      },
      now
    });
    await recordAudit(env.DB, {
      organizationId: orgId,
      actorUserId: auth.principal.userId,
      action: "ai.extraction_previewed",
      resourceType: "ai_agent_run",
      resourceId: result.runId,
      metadata: { records: result.output.records.length, invalid: result.output.invalid.length }
    });
    return json({
      ok: true,
      agentKey: "data_extraction",
      ...result.output,
      usage: result.usage,
      note: "Extraction is a preview and writes nothing to Leads. Save usable records through Leads import with a lawful basis and explicit contact permission."
    });
  } catch (error) {
    throw agentErrorToApiError(error);
  }
}
