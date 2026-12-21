import test from "node:test";
import assert from "node:assert/strict";
import { evaluatePlanUsage } from "../src/plan-usage.js";

const quotas = {
  starter: { prospects: 100, campaignDrafts: 20, reports: 10, aiRuns: 10 },
  pro: { prospects: 1000, campaignDrafts: 200, reports: 100, aiRuns: 100 },
  agency: { prospects: 5000, campaignDrafts: 1000, reports: 500, aiRuns: 500 }
};

test("calculates remaining monthly quota for each metric", () => {
  const result = evaluatePlanUsage({
    plan: "starter", quotas,
    usage: { prospects: 25, campaignDrafts: 20, reports: 3 }
  });
  assert.equal(result.metrics.prospects.remaining, 75);
  assert.equal(result.metrics.campaignDrafts.remaining, 0);
  assert.equal(result.metrics.reports.remaining, 7);
  assert.equal(result.usageMutationPerformed, false);
});

test("allows consumption below quota and blocks at quota", () => {
  const allowed = evaluatePlanUsage({
    plan: "pro", quotas, usage: { prospects: 999 }, requestedMetric: "prospects"
  });
  const blocked = evaluatePlanUsage({
    plan: "pro", quotas, usage: { prospects: 1000 }, requestedMetric: "prospects"
  });
  assert.equal(allowed.allowed, true);
  assert.equal(allowed.decision, "within_quota");
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.decision, "quota_exceeded");
});

test("reports overuse without negative remaining balance", () => {
  const result = evaluatePlanUsage({
    plan: "agency", quotas, usage: { prospects: 5004 }
  });
  assert.equal(result.metrics.prospects.exceeded, true);
  assert.equal(result.metrics.prospects.remaining, 0);
  assert.equal(result.metrics.prospects.canConsumeOne, false);
});

test("rejects unknown plans, missing trusted quotas and invalid usage", () => {
  assert.throws(() => evaluatePlanUsage({ plan: "free", quotas, usage: {} }), /plan/);
  assert.throws(() => evaluatePlanUsage({ plan: "pro", usage: {} }), /required/);
  assert.throws(() => evaluatePlanUsage({
    plan: "pro", quotas, usage: { reports: -1 }
  }), /non-negative/);
  assert.throws(() => evaluatePlanUsage({
    plan: "pro", quotas: { pro: { prospects: 1, campaignDrafts: 1, aiRuns: 1 } }, usage: {}
  }), /quota.reports/);
});

test("rejects unsupported usage metric and ignores no client supplied privilege", () => {
  assert.throws(() => evaluatePlanUsage({
    plan: "pro", quotas, usage: {}, requestedMetric: "unlimited"
  }), /not supported/);
  const result = evaluatePlanUsage({
    plan: "pro", quotas, usage: {}, isAdmin: true
  });
  assert.equal(result.metrics.prospects.limit, 1000);
  assert.equal("isAdmin" in result, false);
});
