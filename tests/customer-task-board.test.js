import test from "node:test";
import assert from "node:assert/strict";
import { buildCustomerTaskBoard } from "../src/customer-task-board.js";

const task = (taskId, overrides = {}) => ({
  taskId,
  customerId: "lead-1",
  title: "Review account",
  status: "open",
  priority: "normal",
  dueAt: "2026-01-02T00:00:00Z",
  contactPermitted: true,
  ...overrides
});

test("sorts overdue tasks, priority, due date, and ID deterministically", () => {
  const result = buildCustomerTaskBoard("lead-1", [
    task("later", { dueAt: "2026-01-05T00:00:00Z", priority: "urgent" }),
    task("low", { dueAt: "2026-01-01T00:00:00Z", priority: "low" }),
    task("high", { dueAt: "2026-01-01T00:00:00Z", priority: "high" })
  ], { now: "2026-01-03T00:00:00Z" });
  assert.deepEqual(result.tasks.map((item) => item.taskId), ["high", "low", "later"]);
  assert.equal(result.overdue, 2);
  assert.equal(result.sendAuthorized, false);
});

test("blocks suppressed and non-permitted outreach tasks", () => {
  const result = buildCustomerTaskBoard("lead-1", [
    task("suppressed", { suppressed: true, outreachTask: true }),
    task("no-consent", { contactPermitted: false, outreachTask: true }),
    task("admin", { contactPermitted: false, outreachTask: false })
  ]);
  assert.equal(result.blocked, 2);
  assert.equal(result.tasks.find((item) => item.taskId === "suppressed").blocked, true);
  assert.equal(result.tasks.find((item) => item.taskId === "admin").blocked, false);
});

test("does not mark completed or cancelled tasks overdue", () => {
  const result = buildCustomerTaskBoard("lead-1", [
    task("done", { status: "completed" }),
    task("cancel", { status: "cancelled" })
  ], { now: "2026-02-01T00:00:00Z" });
  assert.equal(result.overdue, 0);
});

test("rejects duplicate IDs, foreign customer tasks, bad dates and missing permission", () => {
  const base = task("same");
  assert.throws(() => buildCustomerTaskBoard("lead-1", [base, base]), /unique/);
  assert.throws(() => buildCustomerTaskBoard("lead-1", [task("foreign", { customerId: "lead-2" })]), /belong/);
  assert.throws(() => buildCustomerTaskBoard("lead-1", [task("bad-date", { dueAt: "invalid" })]), /date-time/);
  assert.throws(() => buildCustomerTaskBoard("lead-1", [task("no-flag", { contactPermitted: undefined })]), /explicit boolean/);
});

test("validates title, status, priority, and task count", () => {
  assert.throws(() => buildCustomerTaskBoard("lead-1", [task("empty", { title: " " })]), /title/);
  assert.throws(() => buildCustomerTaskBoard("lead-1", [task("status", { status: "sent" })]), /status/);
  assert.throws(() => buildCustomerTaskBoard("lead-1", [task("priority", { priority: "critical" })]), /priority/);
  assert.throws(() => buildCustomerTaskBoard("lead-1", Array(1001).fill(task("x"))), /1000/);
});

test("empty board is valid", () => {
  const result = buildCustomerTaskBoard("lead-1", []);
  assert.equal(result.total, 0);
  assert.equal(result.open, 0);
  assert.equal(result.sendAuthorized, false);
});
