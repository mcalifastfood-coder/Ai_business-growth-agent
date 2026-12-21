import test from "node:test";
import assert from "node:assert/strict";
import { planFollowUps } from "../src/follow-up-planner.js";

const now = "2026-12-21T12:00:00.000Z";
const evidence = { contactPermitted: true, source: "User-provided CRM record", sourceUrl: "https://example.com/prospect" };
const task = (id, dueAt, extra = {}) => ({
  id, status: "open", priority: "normal", dueAt, ...evidence, ...extra
});

test("orders overdue work first, then priority and due date", () => {
  const result = planFollowUps([
    task("later", "2026-12-22T12:00:00Z", { priority: "high" }),
    task("normal-overdue", "2026-12-20T12:00:00Z"),
    task("high-overdue", "2026-12-19T12:00:00Z", { priority: "high" })
  ], { now });
  assert.deepEqual(result.map((item) => item.id), ["high-overdue", "normal-overdue", "later"]);
  assert.equal(result[0].overdue, true);
});

test("suppressed and opted-out contacts are blocked", () => {
  const result = planFollowUps([
    task("suppressed", "2026-12-20T12:00:00Z", { contactEmail: "STOP@EXAMPLE.COM" }),
    task("opted-out", "2026-12-20T12:00:00Z", { optOut: true })
  ], { now, suppressedEmails: ["stop@example.com"] });
  assert.equal(result.every((item) => !item.actionable), true);
  assert.equal(result.every((item) => item.suppressed), true);
  assert.equal(result.every((item) => item.outreachAuthorized === false), true);
});

test("missing contact permission or provenance blocks follow-up", () => {
  const result = planFollowUps([
    task("no-permission", "2026-12-22T12:00:00Z", { contactPermitted: false }),
    task("no-source", "2026-12-22T12:00:00Z", { source: "", sourceUrl: "" }),
    task("bad-url", "2026-12-22T12:00:00Z", { sourceUrl: "javascript:alert(1)" }),
    task("permission-unknown", "2026-12-22T12:00:00Z", { contactPermitted: undefined })
  ], { now });
  assert.equal(result.every((item) => !item.actionable), true);
  assert.ok(result.every((item) => item.blockReasons.length > 0));
});

test("completed and cancelled tasks are never actionable", () => {
  const result = planFollowUps([
    task("done", "2026-12-19T12:00:00Z", { status: "completed" }),
    task("cancelled", "2026-12-19T12:00:00Z", { status: "cancelled" })
  ], { now });
  assert.equal(result.every((item) => !item.actionable), true);
});

test("rejects invalid timestamps, statuses, priorities and duplicate IDs", () => {
  assert.throws(() => planFollowUps([], { now: "yesterday" }), /valid ISO timestamp/);
  assert.throws(() => planFollowUps([task("x", now, { status: "sent" })], { now }), /invalid status/);
  assert.throws(() => planFollowUps([task("x", now, { priority: "urgent" })], { now }), /invalid priority/);
  assert.throws(() => planFollowUps([task("x", now), task("x", now)], { now }), /Duplicate task id/);
});

test("never authorizes sending, including for overdue tasks", () => {
  const [result] = planFollowUps([task("urgent", "2026-12-19T12:00:00Z", { priority: "high" })], { now });
  assert.equal(result.outreachAuthorized, false);
  assert.equal(result.actionable, true);
});
