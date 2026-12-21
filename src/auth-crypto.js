const encoder = new TextEncoder();
const USER_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const SESSION_ID_RE = /^[A-Za-z0-9_-]{16,128}$/;
const PASSWORD_ITERATIONS = 600_000;
const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_LENGTH = 1024;
const MAX_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

function toBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function fromBase64Url(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("invalid_encoding");
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function requireCrypto() {
  if (!globalThis.crypto?.subtle || typeof globalThis.crypto.getRandomValues !== "function") {
    throw new Error("web_crypto_unavailable");
  }
}

// Cloudflare Workers WebCrypto rejects a single PBKDF2 call above 100,000
// iterations, so the total work is split into sequential platform-safe rounds.
const MAX_DERIVE_ITERATIONS = 100_000;

/** Split a total PBKDF2 work factor into platform-safe rounds. */
export function planPbkdf2Rounds(totalIterations) {
  const rounds = Math.max(1, Math.ceil(totalIterations / MAX_DERIVE_ITERATIONS));
  return { rounds, perRound: Math.floor(totalIterations / rounds) };
}

async function derivePasswordBits(password, salt, iterations) {
  requireCrypto();
  const { rounds, perRound } = planPbkdf2Rounds(iterations);
  let block = encoder.encode(password);
  for (let round = 0; round < rounds; round += 1) {
    const material = await crypto.subtle.importKey("raw", block, "PBKDF2", false, ["deriveBits"]);
    block = new Uint8Array(await crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt, iterations: perRound },
      material,
      256
    ));
  }
  return block;
}

/** Hash a password with PBKDF2-SHA-256 and a fresh 128-bit salt. */
export async function hashPassword(password) {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    throw new Error("invalid_password_length");
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const derived = await derivePasswordBits(password, salt, PASSWORD_ITERATIONS);
  return `pbkdf2-sha256$${PASSWORD_ITERATIONS}$${toBase64Url(salt)}$${toBase64Url(derived)}`;
}

/** Verify a stored password hash. Malformed or unsupported hashes fail closed. */
export async function verifyPassword(password, storedHash) {
  if (typeof password !== "string" || password.length > MAX_PASSWORD_LENGTH || typeof storedHash !== "string") return false;
  const parts = storedHash.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2-sha256" || parts[1] !== String(PASSWORD_ITERATIONS)) return false;
  try {
    const salt = fromBase64Url(parts[2]);
    const expected = fromBase64Url(parts[3]);
    if (salt.length !== 16 || expected.length !== 32) return false;
    const actual = await derivePasswordBits(password, salt, PASSWORD_ITERATIONS);
    let difference = 0;
    for (let index = 0; index < actual.length; index += 1) difference |= actual[index] ^ expected[index];
    return difference === 0;
  } catch {
    return false;
  }
}

async function importSessionKey(secret, usages) {
  requireCrypto();
  if (typeof secret !== "string" || encoder.encode(secret).length < 32) {
    throw new Error("session_signing_key_too_short");
  }
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, usages);
}

/**
 * Issue a compact HMAC-SHA-256 session token. The signing key must be a
 * dedicated SESSION_SIGNING_KEY secret (never ADMIN_API_KEY).
 */
export async function issueSessionToken({ userId, sessionId, secret, now = Date.now(), ttlSeconds = 3600 } = {}) {
  if (typeof userId !== "string" || !USER_ID_RE.test(userId)) throw new Error("invalid_user_id");
  if (typeof sessionId !== "string" || !SESSION_ID_RE.test(sessionId)) throw new Error("invalid_session_id");
  if (!Number.isSafeInteger(now) || now < 0) throw new Error("invalid_clock");
  if (!Number.isInteger(ttlSeconds) || ttlSeconds < 60 || ttlSeconds > MAX_SESSION_TTL_SECONDS) throw new Error("invalid_session_ttl");
  const payload = { v: 1, sub: userId, sid: sessionId, iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + ttlSeconds };
  const encoded = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const key = await importSessionKey(secret, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(encoded)));
  return `${encoded}.${toBase64Url(signature)}`;
}

/** Verify signature and strict time/claim bounds; returns null on any failure. */
export async function verifySessionToken(token, secret, { now = Date.now(), clockSkewSeconds = 60 } = {}) {
  if (typeof token !== "string" || token.length > 2048 || !Number.isSafeInteger(now) || now < 0 ||
      !Number.isInteger(clockSkewSeconds) || clockSkewSeconds < 0 || clockSkewSeconds > 300) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  try {
    const key = await importSessionKey(secret, ["verify"]);
    const payloadBytes = fromBase64Url(parts[0]);
    const signature = fromBase64Url(parts[1]);
    if (signature.length !== 32) return null;
    const valid = await crypto.subtle.verify("HMAC", key, signature, encoder.encode(parts[0]));
    if (!valid) return null;
    const payload = JSON.parse(new TextDecoder().decode(payloadBytes));
    const nowSeconds = Math.floor(now / 1000);
    if (!payload || payload.v !== 1 || typeof payload.sub !== "string" || !USER_ID_RE.test(payload.sub) ||
        typeof payload.sid !== "string" || !SESSION_ID_RE.test(payload.sid) ||
        !Number.isSafeInteger(payload.iat) || !Number.isSafeInteger(payload.exp) ||
        payload.iat > nowSeconds + clockSkewSeconds || payload.exp <= nowSeconds ||
        payload.exp <= payload.iat || payload.exp - payload.iat > MAX_SESSION_TTL_SECONDS) return null;
    return Object.freeze({ verified: true, userId: payload.sub, sessionId: payload.sid, issuedAt: payload.iat, expiresAt: payload.exp });
  } catch {
    return null;
  }
}
