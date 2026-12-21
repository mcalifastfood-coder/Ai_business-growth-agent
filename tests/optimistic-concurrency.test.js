import test from "node:test";
import assert from "node:assert/strict";
import { evaluateVersionUpdate } from "../src/optimistic-concurrency.js";

test("matching version permits exactly one version increment", () => {
  assert.deepEqual(evaluateVersionUpdate({ expectedVersion: 4, currentVersion: 4 }), {
    decision: "allow", allowed: true, expectedVersion: 4, currentVersion: 4,
    nextVersion: 5, persistenceRequired: true
  });
});

test("stale expected version is rejected", () => {
  const result = evaluateVersionUpdate({ expectedVersion: 3, currentVersion: 4 });
  assert.equal(result.decision, "stale");
  assert.equal(result.allowed, false);
  assert.equal(result.nextVersion, null);
});

test("version overflow is rejected", () => {
  const max = Number.MAX_SAFE_INTEGER;
  const result = evaluateVersionUpdate({ expectedVersion: max, currentVersion: max });
  assert.equal(result.decision, "version_overflow");
  assert.equal(result.allowed, false);
});

test("negative, fractional, unsafe and non-numeric versions are rejected", () => {
  for (const value of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1, "2", null]) {
    assert.throws(() => evaluateVersionUpdate({ expectedVersion: value, currentVersion: 2 }));
    assert.throws(() => evaluateVersionUpdate({ expectedVersion: 2, currentVersion: value }));
  }
});

test("decision explicitly requires conditional persistence by caller", () => {
  const result = evaluateVersionUpdate({ expectedVersion: 0, currentVersion: 0 });
  assert.equal(result.persistenceRequired, true);
});
