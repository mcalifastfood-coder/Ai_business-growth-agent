const PLANS = new Set(["starter", "pro", "agency"]);
const METRICS = Object.freeze(["prospects", "campaignDrafts", "reports", "aiRuns"]);

function nonNegativeInteger(value, field) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(field + " must be a non-negative safe integer");
  }
  return value;
}

/**
 * Evaluate monthly plan usage against trusted server-side quota configuration.
 * This is a pure decision helper; it does not persist usage or grant privileges.
 */
export function evaluatePlanUsage(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("input must be an object");
  }
  const plan = typeof input.plan === "string" ? input.plan.toLowerCase() : "";
  if (!PLANS.has(plan)) throw new TypeError("plan must be starter, pro, or agency");
  if (!input.quotas || typeof input.quotas !== "object" || Array.isArray(input.quotas) ||
      !input.usage || typeof input.usage !== "object" || Array.isArray(input.usage)) {
    throw new TypeError("trusted quotas and usage objects are required");
  }

  const metrics = {};
  for (const metric of METRICS) {
    const limit = nonNegativeInteger(input.quotas[plan]?.[metric], "quota." + metric);
    const used = nonNegativeInteger(input.usage[metric] ?? 0, "usage." + metric);
    metrics[metric] = Object.freeze({
      limit,
      used,
      remaining: Math.max(0, limit - used),
      exceeded: used > limit,
      canConsumeOne: used < limit
    });
  }

  const requestedMetric = input.requestedMetric ?? null;
  if (requestedMetric !== null && !METRICS.includes(requestedMetric)) {
    throw new TypeError("requestedMetric is not supported");
  }
  const allowed = requestedMetric === null ? null : metrics[requestedMetric].canConsumeOne;

  return Object.freeze({
    plan,
    metrics: Object.freeze(metrics),
    requestedMetric,
    allowed,
    decision: requestedMetric === null ? "usage_summary_only" : allowed ? "within_quota" : "quota_exceeded",
    quotaSource: "Trusted server-side configuration supplied by the caller; client-provided limits must never be trusted.",
    usageMutationPerformed: false
  });
}
