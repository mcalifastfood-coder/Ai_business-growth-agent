import test from "node:test";
import assert from "node:assert/strict";
import { createTestEnv, TestClient, PASSWORD, uniqueEmail } from "./helpers/harness.js";
import { createFakeAi } from "./helpers/fake-ai.js";
import { parseJsonOutput, validateExtractedRecords, AGENT_DEFINITIONS, WORKFLOW_AGENT_KEYS } from "../src/ai-agents.js";

async function signup(env, ip = "203.0.113.20") {
  const client = new TestClient(env, { ip });
  await client.primeCsrf();
  const email = uniqueEmail("ai");
  const res = await client.signup(email, PASSWORD, "AI Workspace");
  assert.equal(res.status, 201, JSON.stringify(res.data));
  const admin = new TestClient(env, { ip: "203.0.113.99" });
  const users = await admin.api("GET", "/api/admin/users", { headers: { "x-admin-key": env.ADMIN_API_KEY } });
  const user = (users.data.users || []).find((u) => u.email === email);
  if (user) await admin.api("POST", `/api/admin/users/${user.id}/verify-email`, { body: {}, headers: { "x-admin-key": env.ADMIN_API_KEY } });
  return { client, email, userId: res.data.user.id, orgId: res.data.organization.id };
}

const GOAL = "Find dental clinics in Australia that need booking help and draft a campaign";

test("JSON parsing tolerates code fences and prose but rejects invalid output", () => {
  assert.deepEqual(parseJsonOutput("```json\n{\"ok\":true}\n```"), { ok: true });
  assert.deepEqual(parseJsonOutput("Here is the result: {\"a\":[1,2,{\"b\":\"x}\"}]} thanks"), { a: [1, 2, { b: "x}" }] });
  assert.throws(() => parseJsonOutput("no json here"), /did not contain JSON/);
  assert.throws(() => parseJsonOutput("{\"a\": "), /not valid JSON/);
});

test("server-side extraction validation never trusts model output", () => {
  const result = validateExtractedRecords([
    { company: " Good Co ", email: "HELLO@GOOD.EXAMPLE", source: "Notes", source_url: "https://example.com/a", need_summary: "x" },
    { company: "Bad Email", email: "nope", source: "Notes", source_url: "https://example.com/b" },
    { company: "No Source", email: "a@b.example", source: "", source_url: "not-a-url" },
    { company: "", email: "c@d.example", source: "Notes", source_url: "https://example.com/c" }
  ]);
  assert.equal(result.valid.length, 1);
  assert.equal(result.valid[0].company, "Good Co");
  assert.equal(result.valid[0].email, "hello@good.example");
  assert.equal(result.valid[0].sourceUrl, "https://example.com/a");
  assert.equal(result.invalid.length, 3);
  assert.match(result.invalid[0].reason, /invalid email/);
  assert.match(result.invalid[1].reason, /source URL/);
  assert.match(result.invalid[2].reason, /missing company/);
});

test("six specialized agents run in order through Workers AI and persist validated outputs", async () => {
  const ai = createFakeAi();
  const env = createTestEnv({ AI: ai });
  const { client, orgId } = await signup(env, "203.0.113.20");
  const lead = await client.api("POST", "/api/leads", {
    body: {
      company: "Harbour Dental", contactName: "Alex", email: "alex@harbourdental.example",
      needSummary: "Needs patient booking help", source: "Manual research",
      sourceUrl: "https://example.com/research", lawfulBasis: "Public business data", contactPermitted: true
    }
  });
  assert.equal(lead.status, 201, JSON.stringify(lead.data));
  const started = await client.api("POST", "/api/ai/workflows", { body: { goal: GOAL } });
  assert.equal(started.status, 201, JSON.stringify(started.data));
  assert.equal(started.data.execution, "inline");
  assert.equal(started.data.workflow.status, "completed");
  assert.equal(started.data.steps.length, 6);
  assert.deepEqual(started.data.steps.map((s) => s.agentKey), WORKFLOW_AGENT_KEYS);
  for (const step of started.data.steps) {
    assert.equal(step.status, "completed", step.agentKey);
    assert.ok(step.output, step.agentKey);
  }
  assert.ok(started.data.steps[0].output.summary.length > 0);
  assert.equal(started.data.steps[2].output.records.length, 1);
  assert.equal(started.data.steps[2].output.records[0].usable, true);
  assert.equal(started.data.steps[2].output.invalid.length, 1);
  assert.equal(ai.calls.length, 6);
  assert.equal(ai.calls.every((call) => call.model === "@cf/meta/llama-3.1-8b-instruct-fast"), true);
  // Real workspace facts reach the prompt; prospect email addresses never do.
  assert.equal(ai.calls[0].user.includes("Harbour Dental"), true);
  assert.equal(ai.calls[0].user.includes("alex@harbourdental.example"), false);
  const runs = await env.DB.prepare("SELECT agent_key, status, estimated_tokens, workflow_id, model FROM ai_agent_runs ORDER BY created_at").all();
  assert.equal(runs.results.length, 6);
  assert.equal(runs.results.every((row) => row.status === "completed" && row.estimated_tokens > 0 && row.workflow_id === started.data.workflow.id), true);
  assert.equal(runs.results.every((row) => row.model === "@cf/meta/llama-3.1-8b-instruct-fast"), true);
  const usage = await env.DB.prepare("SELECT used FROM organization_usage WHERE organization_id = ? AND metric = 'aiRuns'").bind(orgId).first();
  assert.equal(Number(usage.used), 6);
  const audit = await env.DB.prepare("SELECT action FROM audit_logs WHERE organization_id = ? AND action LIKE 'ai.workflow.%'").bind(orgId).all();
  assert.ok(audit.results.some((row) => row.action === "ai.workflow.completed"));
  const list = await client.api("GET", "/api/ai/workflows");
  assert.equal(list.status, 200);
  assert.equal(list.data.workflows.length, 1);
  assert.equal(list.data.workflows[0].completedSteps, 6);
  assert.equal(list.data.ai.configured, true);
  const detail = await client.api("GET", `/api/ai/workflows/${started.data.workflow.id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.data.workflow.status, "completed");
});

test("workflow state persists in D1 and resumes from the failed step after a restart", async () => {
  const ai = createFakeAi({ failAgents: ["growth_strategy"] });
  const env = createTestEnv({ AI: ai });
  const { client } = await signup(env, "203.0.113.21");
  const started = await client.api("POST", "/api/ai/workflows", { body: { goal: "Plan growth for dental clinics in Australia" } });
  assert.equal(started.status, 201, JSON.stringify(started.data));
  assert.equal(started.data.workflow.status, "failed");
  assert.equal(started.data.workflow.errorCode, "ai_provider_error");
  assert.deepEqual(started.data.steps.map((s) => s.status), ["completed", "completed", "completed", "failed", "pending", "pending"]);
  const failedRun = await env.DB.prepare("SELECT COUNT(*) AS total FROM ai_agent_runs WHERE status = 'failed' AND error_code = 'ai_provider_error'").first();
  assert.equal(Number(failedRun.total), 1);

  // New client instance: state lives only in D1, so this simulates a fresh Worker.
  const fresh = new TestClient(env, { ip: "203.0.113.22" });
  fresh.cookies = new Map(client.cookies);
  const before = await fresh.api("GET", `/api/ai/workflows/${started.data.workflow.id}`);
  assert.equal(before.data.workflow.status, "failed");
  ai.failAgents.delete("growth_strategy");
  const resumed = await fresh.api("POST", `/api/ai/workflows/${started.data.workflow.id}/resume`, { body: {} });
  assert.equal(resumed.status, 200, JSON.stringify(resumed.data));
  assert.equal(resumed.data.workflow.status, "completed");
  assert.deepEqual(resumed.data.steps.map((s) => s.status), Array(6).fill("completed"));
  assert.equal(resumed.data.steps[3].attempts, 2);
  assert.equal(resumed.data.steps[3].output.positioning.length > 0, true);
  const after = await env.DB.prepare("SELECT status FROM ai_workflows WHERE id = ?").bind(started.data.workflow.id).first();
  assert.equal(after.status, "completed");

  const again = await fresh.api("POST", `/api/ai/workflows/${started.data.workflow.id}/resume`, { body: {} });
  assert.equal(again.status, 200);
  assert.equal(again.data.message, "Workflow is already complete.");
});

test("workflow and agent runs stay isolated between workspaces", async () => {
  const ai = createFakeAi();
  const env = createTestEnv({ AI: ai });
  const a = await signup(env, "203.0.113.23");
  const b = await signup(env, "203.0.113.24");
  const started = await a.client.api("POST", "/api/ai/workflows", { body: { goal: GOAL } });
  assert.equal(started.status, 201);
  const workflowId = started.data.workflow.id;
  assert.equal((await b.client.api("GET", `/api/ai/workflows/${workflowId}`)).status, 404);
  assert.equal((await b.client.api("POST", `/api/ai/workflows/${workflowId}/resume`, { body: {} })).status, 404);
  const bList = await b.client.api("GET", "/api/ai/workflows");
  assert.equal(bList.data.workflows.length, 0);
  const bRun = await env.DB.prepare("SELECT COUNT(*) AS total FROM ai_agent_runs WHERE organization_id = ?").bind(b.orgId).first();
  assert.equal(Number(bRun.total), 0);
  const anonymous = new TestClient(env, { ip: "203.0.113.25" });
  assert.equal((await anonymous.api("GET", "/api/ai/workflows")).status, 401);
  assert.equal((await anonymous.api("POST", "/api/ai/workflows", { body: { goal: GOAL } })).status, 403);
});

test("AI endpoints report ai_not_configured honestly when the AI binding is missing", async () => {
  const env = createTestEnv();
  const { client } = await signup(env, "203.0.113.26");
  const started = await client.api("POST", "/api/ai/workflows", { body: { goal: GOAL } });
  assert.equal(started.status, 503);
  assert.equal(started.data.code, "ai_not_configured");
  assert.equal((await client.api("POST", "/api/ai/extract", { body: { rawText: "x".repeat(40) } })).status, 503);
  const list = await client.api("GET", "/api/ai/workflows");
  assert.equal(list.status, 200);
  assert.equal(list.data.ai.configured, false);
});

test("data extraction preview validates server-side and imports only usable records through Leads", async () => {
  const ai = createFakeAi();
  const env = createTestEnv({ AI: ai });
  const { client, orgId } = await signup(env, "203.0.113.27");
  const preview = await client.api("POST", "/api/ai/extract", {
    body: {
      rawText: "Harbour Dental (hello@harbourdental.example) needs patient booking help. Broken Email Co has no valid email.",
      source: "Public business directory",
      sourceUrl: "https://directory.example/harbour-dental"
    }
  });
  assert.equal(preview.status, 200, JSON.stringify(preview.data));
  assert.equal(preview.data.records.length, 1);
  assert.equal(preview.data.records[0].company, "Harbour Dental");
  assert.equal(preview.data.invalid.length, 1);
  assert.equal(preview.data.usage.estimatedTokens > 0, true);
  const before = await env.DB.prepare("SELECT COUNT(*) AS total FROM prospects WHERE organization_id = ?").bind(orgId).first();
  assert.equal(Number(before.total), 0);

  const records = preview.data.records.map((r) => ({
    company: r.company, contactEmail: r.email, source: r.source, sourceUrl: r.sourceUrl, contactPermitted: false
  }));
  const noBasis = await client.api("POST", "/api/leads/import", { body: { records } });
  assert.equal(noBasis.status, 400);
  const imported = await client.api("POST", "/api/leads/import", {
    body: { lawfulBasis: "Publicly published business contact information", records }
  });
  assert.equal(imported.status, 201, JSON.stringify(imported.data));
  assert.equal(imported.data.imported, 1);
  const row = await env.DB.prepare("SELECT contact_permitted, source_url, email FROM prospects WHERE organization_id = ?").bind(orgId).first();
  assert.equal(Number(row.contact_permitted), 0);
  assert.equal(row.source_url, "https://directory.example/harbour-dental");
  assert.equal(row.email, "hello@harbourdental.example");
  const usage = await env.DB.prepare("SELECT used FROM organization_usage WHERE organization_id = ? AND metric = 'aiRuns'").bind(orgId).first();
  assert.equal(Number(usage.used), 1);
});

test("AI plan quota stops a workflow before any model call", async () => {
  const ai = createFakeAi();
  const env = createTestEnv({ AI: ai });
  const { client, orgId } = await signup(env, "203.0.113.28");
  const month = new Date().toISOString().slice(0, 7);
  await env.DB.prepare("INSERT INTO organization_usage (organization_id, month, metric, used, updated_at) VALUES (?, ?, 'aiRuns', 100, ?)")
    .bind(orgId, month, new Date().toISOString()).run();
  const started = await client.api("POST", "/api/ai/workflows", { body: { goal: GOAL } });
  assert.equal(started.status, 402);
  assert.equal(started.data.code, "plan_quota_exceeded");
  assert.equal(ai.calls.length, 0);
  const wf = await env.DB.prepare("SELECT status, error_code FROM ai_workflows WHERE organization_id = ?").bind(orgId).first();
  assert.equal(wf.status, "failed");
  assert.equal(wf.error_code, "plan_quota_exceeded");
});

test("invalid AI output is retried once and fails safely with ai_invalid_output", async () => {
  const ai = createFakeAi({
    overrides: {
      prospect_discovery: { __raw: "{\"ideal_customer_profile\":{},\"search_queries\":[\"email me at fake@example.com\"]}" }
    }
  });
  const env = createTestEnv({ AI: ai });
  const { client } = await signup(env, "203.0.113.29");
  const started = await client.api("POST", "/api/ai/workflows", { body: { goal: GOAL } });
  assert.equal(started.status, 201);
  assert.equal(started.data.workflow.status, "failed");
  assert.equal(started.data.workflow.errorCode, "ai_invalid_output");
  assert.deepEqual(started.data.steps.map((s) => s.status), ["completed", "failed", "pending", "pending", "pending", "pending"]);
  // One normal call plus one repair attempt for the invalid discovery output.
  assert.equal(ai.calls.filter((call) => call.agentKey === "prospect_discovery").length, 2);
  assert.equal(AGENT_DEFINITIONS.data_extraction.key, "data_extraction");
});

test("workflows are queued on the Agents SDK Durable Object when the binding exists", async () => {
  const ai = createFakeAi();
  const queued = [];
  const env = createTestEnv({
    AI: ai,
    GROWTH_AGENT: {
      idFromName: (name) => "id:" + name,
      get: (id) => ({
        async queueAiWorkflow(payload) {
          queued.push({ id, payload });
          return { ok: true, taskId: "task-1", queueId: "q-1", status: "queued" };
        }
      })
    }
  });
  const { client, orgId } = await signup(env, "203.0.113.30");
  const started = await client.api("POST", "/api/ai/workflows", { body: { goal: GOAL } });
  assert.equal(started.status, 201, JSON.stringify(started.data));
  assert.equal(started.data.execution, "durable_agent");
  assert.equal(started.data.workflow.status, "queued");
  assert.equal(queued.length, 1);
  assert.equal(queued[0].id, "id:org:" + orgId);
  assert.equal(queued[0].payload.tenantId, orgId);
  assert.equal(queued[0].payload.workflowId, started.data.workflow.id);
  assert.equal(ai.calls.length, 0);
});
