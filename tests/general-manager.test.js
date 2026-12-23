import test from "node:test";
import assert from "node:assert/strict";
import { createTestEnv, TestClient, PASSWORD, uniqueEmail } from "./helpers/harness.js";
import { createFakeAi } from "./helpers/fake-ai.js";
import { WORKFLOW_AGENT_KEYS } from "../src/ai-agents.js";
import { executeNextWorkflowStep, findStalledWorkflows, runWorkflowInline } from "../src/ai-workflow.js";

async function signup(env, ip = "203.0.113.40", org = "GM Workspace") {
  const client = new TestClient(env, { ip });
  await client.primeCsrf();
  const email = uniqueEmail("gm");
  const res = await client.signup(email, PASSWORD, org);
  assert.equal(res.status, 201, JSON.stringify(res.data));
  const admin = new TestClient(env, { ip: "203.0.113.99" });
  const users = await admin.api("GET", "/api/admin/users", { headers: { "x-admin-key": env.ADMIN_API_KEY } });
  const user = (users.data.users || []).find((u) => u.email === email);
  if (user) await admin.api("POST", `/api/admin/users/${user.id}/verify-email`, { body: {}, headers: { "x-admin-key": env.ADMIN_API_KEY } });
  return { client, email, userId: res.data.user.id, orgId: res.data.organization.id };
}

const COMMAND = "Find dental clinics in Australia that need booking help and prepare a review-only campaign";

test("E2E: a command reaches the General Manager, runs the six agents, and the results reach the dashboard", async () => {
  const ai = createFakeAi();
  const env = createTestEnv({ AI: ai });
  const { client, orgId, userId } = await signup(env);
  const admin = new TestClient(env, { ip: "203.0.113.99" });
  const adminKey = { "x-admin-key": env.ADMIN_API_KEY };

  const started = await client.api("POST", "/api/ai/manager/commands", {
    body: { command: COMMAND }, headers: { "Idempotency-Key": "gm-e2e-command-0001" }
  });
  assert.equal(started.status, 201, JSON.stringify(started.data));
  assert.equal(started.data.replay, false);
  assert.equal(started.data.execution, "inline");
  assert.equal(started.data.manager.status, "completed");
  assert.equal(started.data.manager.command, COMMAND);
  assert.equal(started.data.manager.errorCode, null);
  assert.equal(started.data.manager.plan.assignments.length, 6);
  assert.equal(started.data.workflow.status, "completed");
  assert.equal(started.data.steps.length, 6);
  assert.deepEqual(started.data.steps.map((s) => s.agentKey), WORKFLOW_AGENT_KEYS);
  for (const step of started.data.steps) assert.equal(step.status, "completed", step.agentKey);
  assert.equal(started.data.manager.result.agentsCompleted, 6);
  assert.equal(started.data.manager.result.agentsTotal, 6);
  assert.equal(started.data.manager.result.agents.length, 6);
  assert.ok(started.data.manager.result.commandSummary.length > 0);

  // The manager plans first, then all six agents run with the manager plan in context.
  assert.deepEqual(ai.calls.map((c) => c.agentKey), ["general_manager", ...WORKFLOW_AGENT_KEYS]);
  assert.ok(ai.calls[1].user.includes("General Manager plan"));
  assert.ok(ai.calls[1].user.includes("Summarize the market and risks."));
  assert.equal(ai.calls.length, 7);

  const runs = await env.DB.prepare("SELECT agent_key, status, workflow_id FROM ai_agent_runs WHERE organization_id = ? ORDER BY created_at").bind(orgId).all();
  assert.equal(runs.results.length, 7);
  assert.equal(runs.results[0].agent_key, "general_manager");
  assert.equal(runs.results.every((r) => r.status === "completed" && r.workflow_id === started.data.workflow.id), true);
  const usage = await env.DB.prepare("SELECT used FROM organization_usage WHERE organization_id = ? AND metric = 'aiRuns'").bind(orgId).first();
  assert.equal(Number(usage.used), 7);

  // Results are visible on the workspace dashboard (/api/overview) and the manager list/detail APIs.
  const overview = await client.api("GET", "/api/overview");
  assert.equal(overview.status, 200, JSON.stringify(overview.data));
  assert.ok(overview.data.manager);
  assert.equal(overview.data.manager.latest.status, "completed");
  assert.equal(overview.data.manager.latest.agentsCompleted, 6);
  assert.equal(overview.data.manager.latest.agentsTotal, 6);
  assert.ok(overview.data.manager.counts.some((c) => c.status === "completed" && c.total === 1));
  const list = await client.api("GET", "/api/ai/manager/commands");
  assert.equal(list.status, 200);
  assert.equal(list.data.commands.length, 1);
  assert.equal(list.data.commands[0].agentsCompleted, 6);
  const workflows = await client.api("GET", "/api/ai/workflows");
  assert.equal(workflows.data.workflows.length, 1);
  assert.equal(workflows.data.managerCommands.length, 1);

  // Results also reach the platform admin dashboard.
  const adminAgents = await admin.api("GET", "/api/admin/ai-agents", { headers: adminKey });
  assert.equal(adminAgents.status, 200, JSON.stringify(adminAgents.data));
  assert.equal(adminAgents.data.agents.find((a) => a.name === "General Manager").runs, 1);
  assert.ok(adminAgents.data.managerCommands.some((c) => c.status === "completed" && c.count === 1));
  assert.equal(adminAgents.data.recentManagerCommands.length, 1);
  assert.equal(adminAgents.data.recentManagerCommands[0].status, "completed");
  const adminDash = await admin.api("GET", "/api/admin/dashboard", { headers: adminKey });
  assert.equal(adminDash.status, 200, JSON.stringify(adminDash.data));
  assert.ok(adminDash.data.agents);
  assert.ok(adminDash.data.agents.managerCommandsByStatus.some((c) => c.status === "completed" && c.total === 1));
  assert.ok(adminDash.data.agents.agentRuns.some((r) => r.agentKey === "general_manager" && r.runs === 1));

  // Safety: no campaign, no email, no queue row was created by the agent run.
  const queue = await env.DB.prepare("SELECT COUNT(*) AS total FROM send_queue WHERE organization_id = ?").bind(orgId).first();
  assert.equal(Number(queue.total), 0);
  const campaigns = await env.DB.prepare("SELECT COUNT(*) AS total FROM growth_campaigns WHERE organization_id = ?").bind(orgId).first();
  assert.equal(Number(campaigns.total), 0);
  const audit = await env.DB.prepare("SELECT action FROM audit_logs WHERE organization_id = ? AND action = 'ai.manager.command_started'").bind(orgId).first();
  assert.ok(audit);
});

test("General Manager idempotency prevents duplicate runs and detects conflicts", async () => {
  const ai = createFakeAi();
  const env = createTestEnv({ AI: ai });
  const { client, orgId } = await signup(env, "203.0.113.41");
  const headers = { "Idempotency-Key": "gm-idempotency-key-0001" };
  const first = await client.api("POST", "/api/ai/manager/commands", { body: { command: COMMAND }, headers });
  assert.equal(first.status, 201, JSON.stringify(first.data));
  const callsAfterFirst = ai.calls.length;
  assert.equal(callsAfterFirst, 7);
  const replay = await client.api("POST", "/api/ai/manager/commands", { body: { command: COMMAND }, headers });
  assert.equal(replay.status, 200, JSON.stringify(replay.data));
  assert.equal(replay.data.replay, true);
  assert.equal(replay.data.manager.id, first.data.manager.id);
  assert.equal(ai.calls.length, callsAfterFirst);
  const wfCount = await env.DB.prepare("SELECT COUNT(*) AS total FROM ai_workflows WHERE organization_id = ?").bind(orgId).first();
  assert.equal(Number(wfCount.total), 1);
  const conflict = await client.api("POST", "/api/ai/manager/commands", {
    body: { command: "A different command with the same idempotency key" }, headers
  });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.data.code, "idempotency_conflict");
  const invalidKey = await client.api("POST", "/api/ai/manager/commands", { body: { command: COMMAND }, headers: { "Idempotency-Key": "short" } });
  assert.equal(invalidKey.status, 400);
  assert.equal(invalidKey.data.code, "invalid_idempotency_key");
  const invalidCommand = await client.api("POST", "/api/ai/manager/commands", { body: { command: "abc" } });
  assert.equal(invalidCommand.status, 400);
  assert.equal(invalidCommand.data.code, "invalid_command");
});

test("General Manager and workflow pause, resume, cancel and stalled-workflow recovery", async () => {
  const ai = createFakeAi();
  const queued = [];
  const env = createTestEnv({
    AI: ai,
    GROWTH_AGENT: {
      idFromName: (name) => "id:" + name,
      get: (id) => ({ async queueAiWorkflow(payload) { queued.push({ id, payload }); return { ok: true, taskId: "t-" + queued.length, queueId: "q-" + queued.length, status: "queued" }; } })
    }
  });
  const { client, orgId } = await signup(env, "203.0.113.42");
  const started = await client.api("POST", "/api/ai/manager/commands", { body: { command: COMMAND } });
  assert.equal(started.status, 201, JSON.stringify(started.data));
  assert.equal(started.data.execution, "durable_agent");
  assert.equal(started.data.manager.status, "queued");
  assert.equal(started.data.workflow.status, "queued");
  assert.equal(queued.length, 1);
  assert.equal(ai.calls.length, 1);
  const managerId = started.data.manager.id;
  const workflowId = started.data.workflow.id;

  const paused = await client.api("POST", `/api/ai/manager/commands/${managerId}/pause`, { body: {} });
  assert.equal(paused.status, 200, JSON.stringify(paused.data));
  assert.equal(paused.data.manager.status, "paused");
  assert.equal(paused.data.workflow.status, "paused");
  const blocked = await executeNextWorkflowStep(env, { tenantId: orgId, workflowId });
  assert.equal(blocked.ok, true);
  assert.equal(blocked.paused, true);
  assert.equal(blocked.executed, false);
  assert.equal(ai.calls.length, 1);
  const stalled = await findStalledWorkflows(env.DB, { now: new Date(Date.now() + 3600000), staleMs: 0 });
  assert.equal(stalled.some((s) => s.workflowId === workflowId), false);

  const resumed = await client.api("POST", `/api/ai/manager/commands/${managerId}/resume`, { body: {} });
  assert.equal(resumed.status, 200, JSON.stringify(resumed.data));
  assert.equal(resumed.data.manager.status, "queued");
  assert.equal(resumed.data.workflow.status, "queued");
  assert.equal(resumed.data.workflow.pausedAt, null);
  assert.equal(queued.length, 2);

  const inline = await runWorkflowInline(env, { tenantId: orgId, workflowId });
  assert.equal(inline.workflowStatus, "completed");
  const finished = await client.api("GET", `/api/ai/manager/commands/${managerId}`);
  assert.equal(finished.data.manager.status, "completed");
  assert.equal(finished.data.manager.result.agentsCompleted, 6);
  assert.equal(ai.calls.length, 7);

  // Cancel a queued command: it never runs its six agents and cannot be resumed.
  const second = await client.api("POST", "/api/ai/manager/commands", { body: { command: COMMAND } });
  assert.equal(second.status, 201, JSON.stringify(second.data));
  const callsBeforeCancel = ai.calls.length;
  const cancelled = await client.api("POST", `/api/ai/manager/commands/${second.data.manager.id}/cancel`, { body: {} });
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.data));
  assert.equal(cancelled.data.manager.status, "cancelled");
  assert.equal(cancelled.data.workflow.status, "cancelled");
  assert.equal(cancelled.data.steps.every((s) => s.status === "skipped"), true);
  assert.equal(ai.calls.length, callsBeforeCancel);
  const resumeCancelled = await client.api("POST", `/api/ai/manager/commands/${second.data.manager.id}/resume`, { body: {} });
  assert.equal(resumeCancelled.status, 409);
  assert.equal((await client.api("POST", `/api/ai/manager/commands/${second.data.manager.id}/cancel`, { body: {} })).status, 200);

  // Direct workflow endpoints also pause and cancel.
  const wfStart = await client.api("POST", "/api/ai/workflows", { body: { goal: "Plan growth for dental clinics in Australia" } });
  assert.equal(wfStart.status, 201, JSON.stringify(wfStart.data));
  assert.equal(wfStart.data.execution, "durable_agent");
  const wfId = wfStart.data.workflow.id;
  assert.equal((await client.api("POST", `/api/ai/workflows/${wfId}/pause`, { body: {} })).data.workflow.status, "paused");
  assert.equal((await client.api("POST", `/api/ai/workflows/${wfId}/cancel`, { body: {} })).data.workflow.status, "cancelled");
  assert.equal((await client.api("POST", `/api/ai/workflows/${wfId}/resume`, { body: {} })).status, 409);
});

test("failed General Manager command keeps completed steps and resumes without re-planning", async () => {
  const ai = createFakeAi({ failAgents: ["growth_strategy"] });
  const env = createTestEnv({ AI: ai });
  const { client } = await signup(env, "203.0.113.43");
  const started = await client.api("POST", "/api/ai/manager/commands", { body: { command: COMMAND } });
  assert.equal(started.status, 201, JSON.stringify(started.data));
  assert.equal(started.data.manager.status, "failed");
  assert.equal(started.data.manager.errorCode, "ai_provider_error");
  assert.equal(started.data.workflow.status, "failed");
  assert.deepEqual(started.data.steps.map((s) => s.status), ["completed", "completed", "completed", "failed", "pending", "pending"]);
  const managerId = started.data.manager.id;
  ai.failAgents.delete("growth_strategy");
  const resumed = await client.api("POST", `/api/ai/manager/commands/${managerId}/resume`, { body: {} });
  assert.equal(resumed.status, 200, JSON.stringify(resumed.data));
  assert.equal(resumed.data.manager.status, "completed");
  assert.equal(resumed.data.manager.result.agentsCompleted, 6);
  assert.deepEqual(resumed.data.steps.map((s) => s.status), Array(6).fill("completed"));
  assert.equal(ai.calls.filter((c) => c.agentKey === "general_manager").length, 1);
});

test("General Manager commands are isolated between workspaces and honour plan quota", async () => {
  const ai = createFakeAi();
  const env = createTestEnv({ AI: ai });
  const a = await signup(env, "203.0.113.44", "Workspace A");
  const b = await signup(env, "203.0.113.45", "Workspace B");
  const started = await a.client.api("POST", "/api/ai/manager/commands", { body: { command: COMMAND } });
  assert.equal(started.status, 201);
  const managerId = started.data.manager.id;
  assert.equal((await b.client.api("GET", `/api/ai/manager/commands/${managerId}`)).status, 404);
  assert.equal((await b.client.api("POST", `/api/ai/manager/commands/${managerId}/pause`, { body: {} })).status, 404);
  assert.equal((await b.client.api("POST", `/api/ai/manager/commands/${managerId}/cancel`, { body: {} })).status, 404);
  const bList = await b.client.api("GET", "/api/ai/manager/commands");
  assert.equal(bList.data.commands.length, 0);
  const bOverview = await b.client.api("GET", "/api/overview");
  assert.equal(bOverview.data.manager.latest, null);
  assert.equal((await env.DB.prepare("SELECT COUNT(*) AS total FROM manager_commands WHERE organization_id = ?").bind(b.orgId).first()).total, 0);

  const month = new Date().toISOString().slice(0, 7);
  await env.DB.prepare("INSERT INTO organization_usage (organization_id, month, metric, used, updated_at) VALUES (?, ?, 'aiRuns', 100, ?)")
    .bind(b.orgId, month, new Date().toISOString()).run();
  const callsBefore = ai.calls.length;
  const blocked = await b.client.api("POST", "/api/ai/manager/commands", { body: { command: COMMAND } });
  assert.equal(blocked.status, 402, JSON.stringify(blocked.data));
  assert.equal(blocked.data.code, "plan_quota_exceeded");
  assert.equal(ai.calls.length, callsBefore);
  const failed = await env.DB.prepare("SELECT status, error_code FROM manager_commands WHERE organization_id = ? ORDER BY created_at DESC LIMIT 1").bind(b.orgId).first();
  assert.equal(failed.status, "failed");
  assert.equal(failed.error_code, "plan_quota_exceeded");
});
