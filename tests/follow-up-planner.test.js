import test from "node:test";
import assert from "node:assert/strict";
import { planFollowUps } from "../src/follow-up-planner.js";

const now = "2026-12-21T12:00:00.000Z";

test("orders overdue work first, then priority and due date", () => {
  const result = planFollowUps([
    { id: "later", status: "open", priority: "high", dueAt: "2026-12-22T12:00:00Z" },
    { id: "normal-overdue", status: "open", priority: "normal", dueAt: "2026-12-20T12:00:00Z" },
    { id: "high-overdue", status: "open", priority: "high", dueAt: "2026-12-19T12:00:00Z" }
  ], { now });
  assert.deepEqual(result.map((task) => task.id), ["high-overdue", "normal-overdue", "later"]);
  assert.equal(result[0].overdue, true);
});

test("suppressed contacts are excluded from actionable follow-up", () => {
  const [task] = planFollowUps([
    { id: "suppressed", status: "open", priority: "high", dueAt: "2026-12-20T12:00:00Z", contactEmail: "STOP@EXAMPLE.COM" }
  ], { now, suppressedEmails: ["stop@example.com"] });
  assert.equal(task.suppressed, true);
  assert.equal(task.actionable, false);
  assert.equal(task.nextAction, "Do not contact: suppressed");
  assert.equal(task.outreachAuthorized, false);
});

test("completed and cancelled tasks are never actionable", () => {
  const result = planFollowUps([
    { id: "done", status: "completed", priority: "normal", dueAt: "2026-12-19T12:00:00Z" },
    { id: "cancelled", status: "cancelled", priority: "normal", dueAt: "2026-12-19T12:00:00Z" }
  ], { now });
  assert.equal(result.every((task) => !task.actionable), true);
});

test("rejects invalid timestamps, statuses, priorities and duplicate IDs", () => {
  assert.throws(() => planFollowUps([], { now: "yesterday" }), /valid ISO timestamp/);
  assert.throws(() => planFollowUps([{ id: "x", status: "sent", priority: "low", dueAt: now }], { now }), /invalid status/);
  assert.throws(() => planFollowUps([{ id: "x", status: "open", priority: "urgent", dueAt: now }], { now }), /invalid priority/);
  const duplicate = [
    { id: "x", status: "open", priority: "low", dueAt: now },
    { id: "x", status: "open", priority: "low", dueAt: now }
  ];
  assert.throws(() => planFollowUps(duplicate, { now }), /Duplicate task id/);
});

test("never authorizes sending, including for overdue tasks", () => {
  const [task] = planFollowUps([
    { id: "urgent", status: "open", priority: "high", dueAt: "2026-12-19T12:00:00Z" }
  ], { now });
  assert.equal(task.outreachAuthorized, false);
});
