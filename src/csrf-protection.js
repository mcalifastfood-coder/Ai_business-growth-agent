const COOKIE_NAME = "__Host-csrf";
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function equalToken(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== 43 || b.length !== 43) return false;
  let difference = 0;
  for (let index = 0; index < 43; index += 1) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return difference === 0;
}

function readCsrfCookie(cookieHeader) {
  if (typeof cookieHeader !== "string" || cookieHeader.length > 8192) return null;
  let found = null;
  for (const part of cookieHeader.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 1 || part.slice(0, separator).trim() !== COOKIE_NAME) continue;
    if (found !== null) return null;
    const value = part.slice(separator + 1).trim();
    if (!TOKEN_RE.test(value)) return null;
    found = value;
  }
  return found;
}

/** Create a 256-bit random double-submit CSRF token. */
export function createCsrfToken() {
  if (!globalThis.crypto?.getRandomValues) throw new Error("web_crypto_unavailable");
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

/** CSRF cookie is intentionally readable by same-origin frontend code. */
export function serializeCsrfCookie(token, { maxAgeSeconds = 3600 } = {}) {
  if (typeof token !== "string" || !TOKEN_RE.test(token)) throw new Error("invalid_csrf_token");
  if (!Number.isInteger(maxAgeSeconds) || maxAgeSeconds < 60 || maxAgeSeconds > 7 * 24 * 60 * 60) {
    throw new Error("invalid_csrf_cookie_max_age");
  }
  return `${COOKIE_NAME}=${token}; Path=/; Max-Age=${maxAgeSeconds}; Secure; SameSite=Strict`;
}

/**
 * Validate exact same-origin plus double-submit token for unsafe methods.
 * This is a route-handler helper, not a replacement for authentication.
 */
export function validateCsrfRequest({ method, origin, expectedOrigin, cookieHeader, csrfHeader } = {}) {
  if (typeof method !== "string") return { allowed: false, reason: "invalid_method" };
  const normalizedMethod = method.toUpperCase();
  if (SAFE_METHODS.has(normalizedMethod)) return { allowed: true, reason: "safe_method" };
  if (typeof expectedOrigin !== "string") return { allowed: false, reason: "invalid_expected_origin" };
  let expected;
  let actual;
  try {
    expected = new URL(expectedOrigin);
    actual = new URL(origin);
  } catch {
    return { allowed: false, reason: "origin_mismatch" };
  }
  if (expected.origin !== expectedOrigin || actual.origin !== expected.origin) {
    return { allowed: false, reason: "origin_mismatch" };
  }
  const cookieToken = readCsrfCookie(cookieHeader);
  if (!cookieToken || !TOKEN_RE.test(csrfHeader ?? "") || !equalToken(cookieToken, csrfHeader)) {
    return { allowed: false, reason: "csrf_token_mismatch" };
  }
  return { allowed: true, reason: "validated" };
}
