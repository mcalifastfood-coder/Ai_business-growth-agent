const encoder = new TextEncoder();
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const SESSION_ID_RE = /^[A-Za-z0-9_-]{16,128}$/;

function requireDb(db) {
  if (!db || typeof db.prepare !== "function") throw new Error("invalid_session_database");
}

function isoTime(milliseconds) {
  if (!Number.isSafeInteger(milliseconds) || milliseconds < 0) throw new Error("invalid_session_time");
  return new Date(milliseconds).toISOString();
}

async function hashSessionId(sessionId) {
  if (typeof sessionId !== "string" || !SESSION_ID_RE.test(sessionId)) throw new Error("invalid_session_id");
  if (!globalThis.crypto?.subtle) throw new Error("web_crypto_unavailable");
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(sessionId));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Persist only a SHA-256 digest of the random session ID, never the raw ID.
 * The caller must issue the signed cookie only after this insert succeeds.
 */
export async function persistSession(db, { id, userId, sessionId, createdAt, expiresAt } = {}) {
  requireDb(db);
  if (typeof id !== "string" || !ID_RE.test(id)) throw new Error("invalid_session_record_id");
  if (typeof userId !== "string" || !ID_RE.test(userId)) throw new Error("invalid_user_id");
  if (!Number.isSafeInteger(createdAt) || !Number.isSafeInteger(expiresAt) || expiresAt <= createdAt) {
    throw new Error("invalid_session_lifetime");
  }
  const digest = await hashSessionId(sessionId);
  const created = isoTime(createdAt);
  const expires = isoTime(expiresAt);
  const result = await db.prepare(
    "INSERT INTO auth_sessions (id, user_id, session_id_hash, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).bind(id, userId, digest, created, expires, created).run();
  if (!result || result.success === false) throw new Error("session_persist_failed");
  return { persisted: true, sessionRecordId: id, userId, expiresAt: expires };
}

/** Load only a non-revoked, non-expired session for the claimed user. */
export async function findActiveSession(db, { userId, sessionId, now = Date.now() } = {}) {
  requireDb(db);
  if (typeof userId !== "string" || !ID_RE.test(userId)) return null;
  const digest = await hashSessionId(sessionId);
  const current = isoTime(now);
  const row = await db.prepare(
    "SELECT id, user_id, created_at, expires_at, revoked_at FROM auth_sessions WHERE user_id = ? AND session_id_hash = ? AND revoked_at IS NULL AND expires_at > ? LIMIT 1"
  ).bind(userId, digest, current).first();
  if (!row || row.user_id !== userId || row.revoked_at !== null) return null;
  return {
    id: row.id,
    userId: row.user_id,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    active: true
  };
}

/** Revoke one session, scoped by both authenticated user ID and session ID. */
export async function revokeSession(db, { userId, sessionId, revokedAt = Date.now() } = {}) {
  requireDb(db);
  if (typeof userId !== "string" || !ID_RE.test(userId)) throw new Error("invalid_user_id");
  const digest = await hashSessionId(sessionId);
  const revoked = isoTime(revokedAt);
  const result = await db.prepare(
    "UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND session_id_hash = ? AND revoked_at IS NULL"
  ).bind(revoked, userId, digest).run();
  if (!result || result.success === false) throw new Error("session_revoke_failed");
  return { revoked: Number(result.meta?.changes ?? 0) > 0 };
}
