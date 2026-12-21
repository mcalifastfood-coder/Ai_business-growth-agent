import test from "node:test";
import assert from "node:assert/strict";
import { evaluateIdempotency } from "../src/idempotency.js";

const base = {
  tenantId: "tenant-a",
  action: "create_lead",
  resourceId: "leads",
  key: "request-123",
  fingerprint: "sha256:abc",
  existing: null
};

test("new request requires atomic persistence", () => {
  assert.deepEqual(evaluateIdempotency(base), {
    decision: "new", replay: false, conflict: false, persistenceRequired: true
  });
});

test("same scoped key and fingerprint replays stored response", () => {
  const existing = { ...base, response: { id: "lead-1" } };
  const result = evaluateIdempotency({ ...base, existing });
  assert.equal(result.decision, "replay");
  assert.deepEqual(result.response, { id: "lead-1" });
});

test("same scoped key with changed fingerprint conflicts", () => {
  const existing = { ...base, response: { id: "lead-1" } };
  const result = evaluateIdempotency({ ...base, fingerprint: "sha256:changed", existing });
  assert.equal(result.decision, "conflict");
  assert.equal(result.conflict, true);
});

test("same key in another tenant is a separate namespace", () => {
  const existing = { ...base };
  const result = evaluateIdempotency({ ...base, tenantId: "tenant-b", existing });
  assert.equal(result.decision, "new");
});

test("same key for another action or resource is isolated", () => {
  const existing = { ...base };
  assert.equal(evaluateIdempotency({ ...base, action: "update_lead", existing }).decision, "new");
  assert.equal(evaluateIdempotency({ ...base, resourceId: "campaigns", existing }).decision, "new");
});

test("invalid and oversized keys are rejected", () => {
  assert.throws(() => evaluateIdempotency({ ...base, key: "short" }), /8-128/);
  assert.throws(() => evaluateIdempotency({ ...base, key: "bad key!!" }), /8-128/);
  assert.throws(() => evaluateIdempotency({ ...base, key: "x".repeat(129) }), /8-128/);
});

test("malformed stored record is rejected", () => {
  assert.throws(() => evaluateIdempotency({ ...base, existing: [] }), /existing/);
});
