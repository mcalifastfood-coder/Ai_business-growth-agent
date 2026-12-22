import { ApiError, clientIp, enforceRateLimit, isHttpUrl, json, readJson } from "../http.js";
import { aiStatus } from "../ai-client.js";
import { AiAgentError, runAgent } from "../ai-agents.js";
import {
  createWorkflow, getWorkflowView, listWorkflows, resumeWorkflow, runWorkflowInline, validateGoal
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
  const [workflows, effective, status] = await Promise.all([
    listWorkflows(env.DB, orgId, 25),
    resolveEffectivePlan(env.DB, orgId),
    Promise.resolve(aiStatus(env))
  ]);
  return json({
    workflows,
    ai: status,
    plan: { key: effective.plan, source: effective.source },
    note: "Workflows run six specialized agents on Cloudflare Workers AI in sequence. Results are advisory; campaign drafts still require human review and sending stays disabled."
  });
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
