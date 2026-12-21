const PURPOSES = new Set(["verify_email", "reset_password"]);
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const encoder = new TextEncoder();

function requireDb(db) {
  if (!db || typeof db.prepare !== "function") throw new Error("invalid_account_token_database");
}

function toBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("=", "").replaceAll("+", "-").replaceAll("/", "_");
}

async function digestToken(token) {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    throw new Error("invalid_account_token");
  }
  if (!globalThis.crypto?.subtle) throw new Error("web_crypto_unavailable");
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(token));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Single one-time account token mechanism for the whole application.
 * Uses the existing `auth_tokens` table (migration 0004, purposes verify_email
 * and reset_password). Only SHA-256 digests are stored; the raw token is
 * returned once for delivery through a configured email provider.
 */
export async function issueAccountToken(db, { userId, purpose, now = Date.now(), ttlSeconds = 1800 } = {}) {
  requireDb(db);
  if (typeof userId !== "string" || !ID_RE.test(userId)) throw new Error("invalid_user_id");
  if (!PURPOSES.has(purpose)) throw new Error("invalid_account_token_purpose");
  if (!Number.isSafeInteger(now) || now < 0 || !Number.isInteger(ttlSeconds) || ttlSeconds < 60 || ttlSeconds > 86400) {
    throw new Error("invalid_account_token_lifetime");
  }
  if (!globalThis.crypto?.getRandomValues || typeof crypto.randomUUID !== "function") throw new Error("web_crypto_unavailable");
  const rawToken = toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const tokenHash = await digestToken(rawToken);
  const id = "tok_" + crypto.randomUUID().replaceAll("-", "");
  if (!ID_RE.test(id)) throw new Error("invalid_account_token_id");
  const createdAt = new Date(now).toISOString();
  const expiresAt = new Date(now + ttlSeconds * 1000).toISOString();
  await db.prepare(
    "INSERT INTO auth_tokens (id, user_id, purpose, token_hash, expires_at, consumed_at, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?)"
  ).bind(id, userId, purpose, tokenHash, expiresAt, createdAt).run();
  return Object.freeze({ token: rawToken, purpose, expiresAt });
}

/** Atomically consume one unexpired token. Caller must update the user state right after. */
export async function consumeAccountToken(db, { token, purpose, now = Date.now() } = {}) {
  requireDb(db);
  if (!PURPOSES.has(purpose)) throw new Error("invalid_account_token_purpose");
  if (!Number.isSafeInteger(now) || now < 0) throw new Error("invalid_account_token_time");
  const tokenHash = await digestToken(token);
  const current = new Date(now).toISOString();
  const sql = "UPDATE auth_tokens SET consumed_at = ? WHERE id = (SELECT id FROM auth_tokens WHERE token_hash = ? AND purpose = ? AND consumed_at IS NULL AND expires_at > ? LIMIT 1) AND consumed_at IS NULL RETURNING user_id, purpose, expires_at";
  const row = await db.prepare(sql).bind(current, tokenHash, purpose, current).first();
  if (!row || row.purpose !== purpose || typeof row.user_id !== "string") return null;
  return Object.freeze({ userId: row.user_id, purpose: row.purpose, expiresAt: row.expires_at });
}

/** Invalidate all outstanding tokens for a user and purpose (for example after use). */
export async function revokeAccountTokens(db, { userId, purpose, now = Date.now() } = {}) {
  requireDb(db);
  if (!PURPOSES.has(purpose)) throw new Error("invalid_account_token_purpose");
  await db.prepare(
    "UPDATE auth_tokens SET consumed_at = ? WHERE user_id = ? AND purpose = ? AND consumed_at IS NULL"
  ).bind(new Date(now).toISOString(), userId, purpose).run();
}
