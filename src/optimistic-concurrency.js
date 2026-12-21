/**
 * Fail-closed optimistic concurrency decision.
 * The caller must enforce the returned nextVersion with a conditional update
 * (WHERE version = expectedVersion) inside a transaction.
 */
export function evaluateVersionUpdate({ expectedVersion, currentVersion }) {
  for (const [field, value] of Object.entries({ expectedVersion, currentVersion })) {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new TypeError(`${field} must be a non-negative safe integer`);
    }
  }
  if (expectedVersion !== currentVersion) {
    return Object.freeze({
      decision: "stale",
      allowed: false,
      expectedVersion,
      currentVersion,
      nextVersion: null,
      persistenceRequired: false
    });
  }
  if (currentVersion === Number.MAX_SAFE_INTEGER) {
    return Object.freeze({
      decision: "version_overflow",
      allowed: false,
      expectedVersion,
      currentVersion,
      nextVersion: null,
      persistenceRequired: false
    });
  }
  return Object.freeze({
    decision: "allow",
    allowed: true,
    expectedVersion,
    currentVersion,
    nextVersion: currentVersion + 1,
    persistenceRequired: true
  });
}
