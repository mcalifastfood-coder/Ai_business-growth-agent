import test from "node:test";
import assert from "node:assert/strict";
import { appendUsageEvent } from "../src/usage-ledger.js";

test("records a new event in its own monthly period", () => {
  const result = appendUsageEvent([
    { id: "old", metric: "prospects", quantity: 4, period: "2026-11" }
  ], { id: "new", metric: "prospects", quantity: 3, period: "2026-12" });
  assert.equal(result.accepted, true);
  assert.equal(result.totals.prospects, 3);
  assert.equal(result.eventCount, 2);
  assert.equal(result.persistencePerformed, false);
});

test("duplicate idempotency key does not count usage twice", () => {
  const event = { id: "req-1", metric: "campaignDrafts", quantity: 2, period: "2026-12" };
  const result = appendUsageEvent([event], event);
  assert.equal(result.duplicate, true);
  assert.equal(result.accepted, false);
  assert.equal(result.totals.campaignDrafts, 2);
  assert.equal(result.eventCount, 1);
});

test("rejects reuse of an idempotency key with different event data", () => {
  assert.throws(() => appendUsageEvent([
    { id: "req-1", metric: "reports", quantity: 1, period: "2026-12" }
  ], { id: "req-1", metric: "reports", quantity: 2, period: "2026-12" }), /different event data/);
});

test("rejects malformed records and duplicate IDs in the supplied ledger", () => {
  assert.throws(() => appendUsageEvent([], {
    id: "bad id", metric: "prospects", quantity: 1, period: "2026-12"
  }), /id is invalid/);
  assert.throws(() => appendUsageEvent([
    { id: "same", metric: "prospects", quantity: 1, period: "2026-12" },
    { id: "same", metric: "prospects", quantity: 1, period: "2026-12" }
  ], { id: "next", metric: "prospects", quantity: 1, period: "2026-12" }), /unique/);
});

test("validates metric, positive quantity, and calendar period", () => {
  for (const candidate of [
    { id: "a", metric: "unknown", quantity: 1, period: "2026-12" },
    { id: "b", metric: "reports", quantity: 0, period: "2026-12" },
    { id: "c", metric: "reports", quantity: 1, period: "2026-13" }
  ]) assert.throws(() => appendUsageEvent([], candidate));
});

test("rejects totals beyond JavaScript safe integer precision", () => {
  assert.throws(() => appendUsageEvent([
    { id: "max", metric: "prospects", quantity: Number.MAX_SAFE_INTEGER, period: "2026-12" }
  ], { id: "extra", metric: "prospects", quantity: 1, period: "2026-12" }), /safe integer/);
});
