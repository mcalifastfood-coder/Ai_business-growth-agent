const COOKIE_NAME = "__Host-sid";
const TOKEN_RE = /^[A-Za-z0-9_-]{1,1800}\.[A-Za-z0-9_-]{40,64}$/;
const MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

/** Build a production-only host-scoped session cookie. */
export function serializeSessionCookie(token, { maxAgeSeconds = 3600 } = {}) {
  if (typeof token !== "string" || !TOKEN_RE.test(token)) throw new Error("invalid_session_cookie_token");
  if (!Number.isInteger(maxAgeSeconds) || maxAgeSeconds < 60 || maxAgeSeconds > MAX_AGE_SECONDS) {
    throw new Error("invalid_session_cookie_max_age");
  }
  return `${COOKIE_NAME}=${token}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; Secure; SameSite=Lax`;
}

/** Clear the same host-only cookie using matching security attributes. */
export function serializeClearedSessionCookie() {
  return `${COOKIE_NAME}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=Lax`;
}

/**
 * Read exactly one session cookie. Duplicate cookie names and malformed headers
 * fail closed; the returned token still requires cryptographic verification.
 */
export function readSessionCookie(cookieHeader) {
  if (typeof cookieHeader !== "string" || cookieHeader.length > 8192) return null;
  let found = null;
  for (const part of cookieHeader.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 1) continue;
    const name = part.slice(0, separator).trim();
    if (name !== COOKIE_NAME) continue;
    if (found !== null) return null;
    const value = part.slice(separator + 1).trim();
    if (!TOKEN_RE.test(value)) return null;
    found = value;
  }
  return found;
}
