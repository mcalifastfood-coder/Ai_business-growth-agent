import test from "node:test";
import assert from "node:assert/strict";
import { appendAuditRecord } from "../src/audit-chain.js";

const h1 = "1".repeat(64);
const h2 = "2".repeat(64);
const first = {
  id: "audit-1", sequence: 1, tenantId: "tenant-a", actorUserId: "owner-1",
  targetUserId: "member-1", type: "membership_suspend",
  occurredAt: "2026-12-21T12:00:00.000Z", previousHash: null, hash: h1
};
const second = {
  id: "audit-2", sequence: 2, tenantId: "tenant-a", actorUserId: "owner-1",
  targetUserId: "member-1", type: "membership_reactivate",
  occurredAt: "2026-12-21T12:05:00.000Z", previousHash: h1, hash: h2
};

test("appends a sequential record linked to the previous hash", () => {
  const result = appendAuditRecord([], first);
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].hash, h1);
  assert.equal(result.persistencePerformed, false);
  assert.equal(appendAuditRecord([first], second).records.length, 2);
});

test("makes identical retries idempotent and rejects changed duplicate IDs", () => {
  assert.equal(appendAuditRecord([first], first).duplicate, true);
  assert.throws(() => appendAuditRecord([first], { ...first, type: "invitation_revoked" }),
    /reused with different data/);
});

test("rejects gaps, broken previous hashes, and duplicate historical IDs", () => {
  assert.throws(() => appendAuditRecord([first], { ...second, sequence: 3 }), /sequence/);
  assert.throws(() => appendAuditRecord([first], { ...second, previousHash: h2 }), /previous hash/);
  assert.throws(() => appendAuditRecord([first, first], second), /invalid/);
});

test("rejects malformed actors, event types, timestamps and hashes", () => {
  for (const candidate of [
    { ...second, actorUserId: "" },
    { ...second, type: "unknown_event" },
    { ...second, occurredAt: "bad-date" },
    { ...second, hash: "not-a-hash" }
  ]) assert.throws(() => appendAuditRecord([first], candidate), /invalid/);
});

test("requires a recognized lifecycle event type", () => {
  assert.throws(() => appendAuditRecord([], { ...first, type: "payment_refunded" }), /invalid/);
});
