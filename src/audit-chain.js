const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const HASH_RE = /^[a-f0-9]{64}$/;
const EVENT_TYPES = new Set([
  "membership_suspend", "membership_reactivate", "membership_remove",
  "membership_role_changed", "invitation_created", "invitation_revoked",
  "invitation_accepted"
]);

/**
 * Append-only audit-chain validator. Hashes must be computed by a trusted
 * server crypto layer over a canonical serialization; this helper does not
 * claim to calculate or verify cryptographic hashes.
 */
export function appendAuditRecord(existingRecords, candidate) {
  if (!Array.isArray(existingRecords) || !candidate || typeof candidate !== "object" ||
      Array.isArray(candidate)) throw new TypeError("invalid audit input");
  if (existingRecords.length > 100000) throw new RangeError("audit history exceeds limit");
  const ids = new Set();
  let previous = null;
  let expectedSequence = 1;
  for (const record of existingRecords) {
    if (!record || typeof record !== "object" || !ID_RE.test(record.id ?? "") ||
        !Number.isSafeInteger(record.sequence) || record.sequence !== expectedSequence ||
        !HASH_RE.test(record.hash ?? "") ||
        (record.previousHash !== null && !HASH_RE.test(record.previousHash ?? "")) ||
        record.previousHash !== previous || ids.has(record.id)) {
      throw new TypeError("existing audit chain is invalid");
    }
    ids.add(record.id);
    previous = record.hash;
    expectedSequence += 1;
  }
  if (!ID_RE.test(candidate.id ?? "") || !ID_RE.test(candidate.tenantId ?? "") ||
      !ID_RE.test(candidate.actorUserId ?? "") ||
      !ID_RE.test(candidate.targetUserId ?? "") ||
      !EVENT_TYPES.has(candidate.type) ||
      typeof candidate.occurredAt !== "string" ||
      !Number.isFinite(Date.parse(candidate.occurredAt)) ||
      !HASH_RE.test(candidate.hash ?? "") ||
      (candidate.previousHash !== null && !HASH_RE.test(candidate.previousHash ?? ""))) {
    throw new TypeError("candidate audit record is invalid");
  }
  const duplicate = existingRecords.find(record => record.id === candidate.id);
  if (duplicate) {
    const same = Object.keys(candidate).every(key => candidate[key] === duplicate[key]) &&
      Object.keys(duplicate).every(key => candidate[key] === duplicate[key]);
    if (!same) throw new TypeError("audit id reused with different data");
    return Object.freeze({
      records: existingRecords,
      duplicate: true,
      persistencePerformed: false,
      atomicAppendRequired: true
    });
  }
  if (candidate.sequence !== expectedSequence || candidate.previousHash !== previous) {
    throw new TypeError("audit chain sequence or previous hash mismatch");
  }
  const next = Object.freeze({ ...candidate });
  return Object.freeze({
    records: Object.freeze([...existingRecords, next]),
    duplicate: false,
    persistencePerformed: false,
    atomicAppendRequired: true
  });
}
