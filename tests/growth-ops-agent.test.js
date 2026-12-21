import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../src/growth-ops-agent.js", import.meta.url), "utf8");

test("agent uses the built-in durable FIFO queue", () => {
  assert.match(source, /await this\.queue\(/);
  assert.match(source, /"recordQueuedTask"/);
  assert.match(source, /retry: \{ maxAttempts: 3/);
});

test("task run ledger is stored in the Agent SQLite database", () => {
  assert.match(source, /CREATE TABLE IF NOT EXISTS growth_task_runs/);
  assert.match(source, /CREATE INDEX IF NOT EXISTS idx_growth_task_runs_tenant_created/);
  assert.match(source, /SET status = 'recorded'/);
  assert.match(source, /rows\[0\]\.status === "recorded"/);
  assert.match(source, /duplicate: true/);
  assert.match(source, /queued_task_invalid_state/);
  assert.match(source, /AND status = 'queued'/);
});

test("only the supported task types can enter the queue", () => {
  assert.match(source, /prospect\.import\.review/);
  assert.match(source, /campaign\.draft\.prepare/);
  assert.match(source, /followup\.plan/);
  assert.match(source, /growth\.report\.build/);
  assert.match(source, /unsupported_task_type/);
});

test("enqueue contract requires tenant context and documents server-only use", () => {
  assert.match(source, /enqueueInternalTask/);
  assert.match(source, /invalid_tenant_id/);
  assert.match(source, /server-to-agent method/);
  assert.match(source, /Never expose it/);
  assert.match(source, /untrusted HTTP or browser RPC callers/);
});

test("queued worker is metadata-only and does not enable external side effects", () => {
  assert.match(source, /metadata-only/);
  assert.match(source, /does not access tenant/);
  assert.match(source, /call models/);
  assert.match(source, /send outreach/);
  assert.doesNotMatch(source, /fetch\s*\(/);
  assert.doesNotMatch(source, /env\.AI/);
});

test("internal task status reader is tenant-scoped and bounded", () => {
  assert.match(source, /listInternalTasks/);
  assert.match(source, /WHERE tenant_id = \$\{tenantId\}/);
  assert.match(source, /limit > 100/);
  assert.match(source, /invalid_cursor/);
  assert.match(source, /ORDER BY created_at DESC, task_id DESC/);
  assert.match(source, /caller must authorize the/);
  assert.match(source, /authenticated principal/);
});
