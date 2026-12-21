import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../src/growth-ops-agent.js", import.meta.url), "utf8");

test("agent uses the Agents SDK durable FIFO queue with retries for AI workflow steps", () => {
  assert.match(source, /await this\.queue\(\s*"runAiWorkflowStep"/);
  assert.match(source, /await this\.queue\("recordQueuedTask"/);
  assert.match(source, /maxAttempts: 3/);
  assert.match(source, /queueAiWorkflow/);
  assert.match(source, /runAiWorkflowStep/);
});

test("agent persists task runs in its SQLite database", () => {
  assert.match(source, /CREATE TABLE IF NOT EXISTS growth_task_runs/);
  assert.match(source, /CREATE INDEX IF NOT EXISTS idx_growth_task_runs_tenant_created/);
  assert.match(source, /SET status = 'recorded'/);
  assert.match(source, /rows\[0\]\.status === "recorded"/);
  assert.match(source, /duplicate: true/);
  assert.match(source, /queued_task_invalid_state/);
  assert.match(source, /AND status = 'queued'/);
});

test("agent executes resumable AI workflow steps through the shared workflow engine", () => {
  assert.match(source, /import \{ executeNextWorkflowStep, findStalledWorkflows \} from "\.\/ai-workflow\.js"/);
  assert.match(source, /executeNextWorkflowStep\(this\.env/);
  assert.match(source, /findStalledWorkflows\(this\.env\.DB\)/);
  assert.match(source, /scheduleEvery\(300, "recoverStalledWorkflows"\)/);
  assert.match(source, /resumableWorkflows: true/);
  assert.match(source, /modelCalls: "cloudflare_workers_ai"/);
});

test("agent never sends outreach, calls external HTTP, or uses non-Workers-AI providers", () => {
  assert.match(source, /emailSending: false/);
  assert.match(source, /billing: false/);
  assert.doesNotMatch(source, /\bfetch\s*\(/);
  assert.doesNotMatch(source, /openai|anthropic|gemini/i);
  assert.doesNotMatch(source, /sendEmail|sendMail/);
});

test("only supported task types can enter the generic metadata queue", () => {
  for (const type of ["prospect.import.review", "campaign.draft.prepare", "followup.plan", "growth.report.build", "ai.workflow.run"]) {
    assert.ok(source.includes(type), type);
  }
  assert.match(source, /unsupported_task_type/);
});

test("internal methods are server-only and tenant-scoped", () => {
  assert.match(source, /enqueueInternalTask/);
  assert.match(source, /invalid_tenant_id/);
  assert.match(source, /server-to-agent only/);
  assert.match(source, /resolve tenant membership before invoking/);
  assert.match(source, /listInternalTasks/);
  assert.match(source, /WHERE tenant_id = \$\{tenantId\}/);
  assert.match(source, /limit > 100/);
  assert.match(source, /invalid_cursor/);
});
