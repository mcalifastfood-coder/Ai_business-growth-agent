const METRICS = new Set(["prospects", "campaignDrafts", "reports", "aiRuns"]);
const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

function validateEvent(event, field = "event") {
  if (!event || typeof event !== "object" || Array.isArray(event)) {
    throw new TypeError(field + " must be an object");
  }
  if (typeof event.id !== "string" || !ID_RE.test(event.id)) {
    throw new TypeError(field + ".id is invalid");
  }
  if (!METRICS.has(event.metric)) throw new TypeError(field + ".metric is invalid");
  if (!Number.isSafeInteger(event.quantity) || event.quantity < 1) {
    throw new TypeError(field + ".quantity must be a positive safe integer");
  }
  if (typeof event.period !== "string" || !PERIOD_RE.test(event.period)) {
    throw new TypeError(field + ".period must use YYYY-MM");
  }
}

/**
 * Build an idempotent usage-ledger preview from caller-supplied records.
 * Persistence, authentication, and quota enforcement belong to trusted server routes.
 */
export function appendUsageEvent(existingEvents, candidate) {
  if (!Array.isArray(existingEvents) || existingEvents.length > 100000) {
    throw new TypeError("existingEvents must be an array of at most 100000 records");
  }
  validateEvent(candidate, "candidate");
  const ids = new Set();
  const totals = { prospects: 0, campaignDrafts: 0, reports: 0, aiRuns: 0 };
  for (let i = 0; i < existingEvents.length; i += 1) {
    const event = existingEvents[i];
    validateEvent(event, "existingEvents[" + i + "]");
    if (ids.has(event.id)) throw new TypeError("existing event IDs must be unique");
    ids.add(event.id);
    if (event.period === candidate.period) {
      const next = totals[event.metric] + event.quantity;
      if (!Number.isSafeInteger(next)) throw new RangeError("usage total exceeds safe integer range");
      totals[event.metric] = next;
    }
  }

  const duplicate = ids.has(candidate.id);
  if (duplicate) {
    const prior = existingEvents.find(event => event.id === candidate.id);
    if (prior.metric !== candidate.metric || prior.quantity !== candidate.quantity ||
        prior.period !== candidate.period) {
      throw new TypeError("idempotency key was already used with different event data");
    }
  } else {
    const next = totals[candidate.metric] + candidate.quantity;
    if (!Number.isSafeInteger(next)) throw new RangeError("usage total exceeds safe integer range");
    totals[candidate.metric] = next;
  }

  return Object.freeze({
    accepted: !duplicate,
    duplicate,
    event: Object.freeze({ ...candidate }),
    totals: Object.freeze({ ...totals }),
    eventCount: existingEvents.length + (duplicate ? 0 : 1),
    persistencePerformed: false
  });
}
