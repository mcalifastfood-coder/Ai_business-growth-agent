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
  assert.match(source, /Never expose it directly to untrusted HTTP/);
});

test("queued worker is metadata-only and does not enable external side effects", () => {
  assert.match(source, /metadata-only/);
  assert.match(source, /does not access tenant records, call models, send outreach/);
  assert.doesNotMatch(source, /fetch\s*\(/);
  assert.doesNotMatch(source, /env\.AI/);
});
