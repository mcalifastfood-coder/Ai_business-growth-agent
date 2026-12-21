import test from "node:test";
import assert from "node:assert/strict";
import { selectDueTasks, evaluateTaskTransition } from "../src/task-queue.js";

const base = (overrides = {}) => ({
  id: "task-1", tenantId: "tenant-1", type: "lead.refresh", status: "queued",
  priority: "normal", createdAt: "2026-12-21T00:00:00.000Z",
  runAt: "2026-12-21T01:00:00.000Z", attempts: 0, ...overrides
});

test("selects only due queued tasks belonging to the requested tenant", () => {
  const result = selectDueTasks([
    base({ id: "due" }),
    base({ id: "future", runAt: "2026-12-22T00:00:00.000Z" }),
    base({ id: "other-tenant", tenantId: "tenant-2" }),
    base({ id: "running", status: "running", leaseUntil: "2026-12-21T02:00:00.000Z", leaseToken: "1234567890123456" })
  ], { now: "2026-12-21T01:30:00.000Z", tenantId: "tenant-1" });
  assert.equal(result.ok, true);
  assert.deepEqual(result.tasks.map(x => x.id), ["due"]);
  assert.equal(result.persistencePerformed, false);
});

test("orders urgent tasks before lower priorities with stable tie breaks", () => {
  const result = selectDueTasks([
    base({ id: "normal" }),
    base({ id: "urgent-b", priority: "urgent" }),
    base({ id: "urgent-a", priority: "urgent" })
  ], { now: "2026-12-21T01:30:00.000Z", tenantId: "tenant-1" });
  assert.deepEqual(result.tasks.map(x => x.id), ["urgent-a", "urgent-b", "normal"]);
});

test("rejects malformed tasks and duplicate identifiers", () => {
  assert.equal(selectDueTasks([base({ status: "unknown" })], { now: "2026-12-21T02:00:00Z", tenantId: "tenant-1" }).ok, false);
  assert.equal(selectDueTasks([base(), base()], { now: "2026-12-21T02:00:00Z", tenantId: "tenant-1" }).error, "duplicate_task_id");
});

test("validates selection context and limit", () => {
  assert.equal(selectDueTasks([], { now: "bad", tenantId: "tenant-1" }).ok, false);
  assert.equal(selectDueTasks([], { now: "2026-12-21T02:00:00Z", tenantId: "tenant-1", limit: 101 }).error, "invalid_limit");
});

test("allows a queued task to be cancelled", () => {
  const result = evaluateTaskTransition(base(), { to: "cancelled", now: "2026-12-21T02:00:00Z" });
  assert.equal(result.ok, true);
  assert.equal(result.task.status, "cancelled");
  assert.equal(result.persistencePerformed, false);
});

test("requires the current lease token to finish a running task", () => {
  const running = base({ status: "running", leaseUntil: "2026-12-21T03:00:00Z", leaseToken: "1234567890123456" });
  assert.equal(evaluateTaskTransition(running, { to: "completed", now: "2026-12-21T02:00:00Z", leaseToken: "wrong-token-000000" }).error, "lease_mismatch");
  const result = evaluateTaskTransition(running, { to: "completed", now: "2026-12-21T02:00:00Z", leaseToken: "1234567890123456" });
  assert.equal(result.ok, true);
  assert.equal(result.task.status, "completed");
  assert.equal("leaseToken" in result.task, false);
});

test("requires a retry schedule when a running task returns to queue", () => {
  const running = base({ status: "running", leaseUntil: "2026-12-21T03:00:00Z", leaseToken: "1234567890123456" });
  assert.equal(evaluateTaskTransition(running, { to: "queued", now: "2026-12-21T02:00:00Z", leaseToken: running.leaseToken }).error, "retry_schedule_required");
  const result = evaluateTaskTransition(running, { to: "queued", now: "2026-12-21T02:00:00Z", leaseToken: running.leaseToken, retryAt: "2026-12-21T03:00:00Z" });
  assert.equal(result.ok, true);
  assert.equal(result.task.runAt, "2026-12-21T03:00:00Z");
});

test("terminal tasks cannot be reopened by ordinary transitions", () => {
  assert.equal(evaluateTaskTransition(base({ status: "completed" }), { to: "queued", now: "2026-12-21T02:00:00Z" }).error, "transition_not_allowed");
});

test("claims a queued task only with a valid lease token and future expiry", () => {
  const task = base();
  assert.equal(evaluateTaskTransition(task, { to: "running", now: "2026-12-21T02:00:00Z" }).error, "valid_lease_required");
  const result = evaluateTaskTransition(task, {
    to: "running",
    now: "2026-12-21T02:00:00Z",
    leaseToken: "lease-token-123456789",
    leaseUntil: "2026-12-21T02:05:00Z"
  });
  assert.equal(result.ok, true);
  assert.equal(result.task.status, "running");
  assert.equal(result.task.leaseToken, "lease-token-123456789");
});
