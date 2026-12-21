const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;

/**
 * Decide whether an idempotent request is new, replayable, or conflicting.
 * The caller must persist keys atomically under (tenantId, action, resourceId).
 * Fingerprints must be computed by trusted server code from canonical request data.
 */
export function evaluateIdempotency(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("input must be an object");
  }
  const { tenantId, action, resourceId, key, fingerprint, existing } = input;
  for (const [field, value] of Object.entries({ tenantId, action, resourceId, fingerprint })) {
    if (typeof value !== "string" || !value.trim()) throw new TypeError(`${field} must be a non-empty string`);
    if (value.length > 256) throw new TypeError(`${field} is too long`);
  }
  if (typeof key !== "string" || !KEY_PATTERN.test(key)) {
    throw new TypeError("key must be 8-128 safe characters");
  }
  if (existing !== null && existing !== undefined) {
    if (!existing || typeof existing !== "object" || Array.isArray(existing)) {
      throw new TypeError("existing must be an object or null");
    }
    if (existing.tenantId !== tenantId || existing.action !== action ||
        existing.resourceId !== resourceId || existing.key !== key) {
      return Object.freeze({ decision: "new", replay: false, conflict: false, persistenceRequired: true });
    }
    if (existing.fingerprint !== fingerprint) {
      return Object.freeze({ decision: "conflict", replay: false, conflict: true, persistenceRequired: false });
    }
    return Object.freeze({
      decision: "replay",
      replay: true,
      conflict: false,
      response: existing.response ?? null,
      persistenceRequired: false
    });
  }
  return Object.freeze({ decision: "new", replay: false, conflict: false, persistenceRequired: true });
}
