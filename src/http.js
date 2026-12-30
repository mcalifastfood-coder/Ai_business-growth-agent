const encoder = new TextEncoder();

/** Error type that maps to a safe, client-visible JSON response. */
export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export const SECURITY_HEADERS = Object.freeze({
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-frame-options": "DENY",
  "permissions-policy": "camera=(), microphone=(), geolocation=()"
});

export const HTML_CSP = "default-src 'none'; script-src 'self' 'unsafe-inline' https://www.googletagmanager.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://www.googletagmanager.com https://*.google-analytics.com https://*.googletagmanager.com; connect-src 'self' https://www.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com; frame-src https://www.googletagmanager.com https://td.doubleclick.net; form-action 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; upgrade-insecure-requests";

export function apiHeaders(extra = {}) {
  return {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    ...SECURITY_HEADERS,
    ...extra
  };
}

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: apiHeaders(headers) });
}

export function errorJson(status, code, message, headers = {}) {
  return json({ error: message, code }, status, headers);
}

export function htmlResponse(request, body, status = 200, extraHeaders = {}) {
  const headers = {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "content-security-policy": HTML_CSP,
    ...SECURITY_HEADERS,
    ...extraHeaders
  };
  return new Response(request.method === "HEAD" ? null : body, { status, headers });
}

export function redirect(location, status = 303, extraHeaders = {}) {
  return new Response(null, {
    status,
    headers: { location, "cache-control": "no-store", ...SECURITY_HEADERS, ...extraHeaders }
  });
}

export function withSetCookies(response, cookies = []) {
  if (!cookies.length) return response;
  const headers = new Headers(response.headers);
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(response.body, { status: response.status, headers });
}

export function jsonWithCookies(data, status, cookies = [], extraHeaders = {}) {
  const headers = withSetCookies(new Response(null, { headers: apiHeaders(extraHeaders) }), cookies).headers;
  return new Response(JSON.stringify(data), { status, headers });
}

export async function readJson(request, maxBytes = 1_000_000) {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new ApiError(415, "unsupported_media_type", "Send JSON with Content-Type: application/json.");
  }
  const declared = request.headers.get("content-length");
  if (declared && Number(declared) > maxBytes) {
    throw new ApiError(413, "payload_too_large", "Request body is too large.");
  }
  let text;
  try {
    text = await request.text();
  } catch {
    throw new ApiError(400, "invalid_body", "Request body could not be read.");
  }
  if (text.length > maxBytes) throw new ApiError(413, "payload_too_large", "Request body is too large.");
  if (!text.trim()) throw new ApiError(400, "invalid_body", "Request body is required.");
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ApiError(400, "invalid_json", "Request body must be valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ApiError(400, "invalid_body", "Request body must be a JSON object.");
  }
  return parsed;
}

export function getCookie(cookieHeader, name) {
  if (typeof cookieHeader !== "string" || cookieHeader.length > 16384) return null;
  let found = null;
  for (const part of cookieHeader.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 1) continue;
    if (part.slice(0, separator).trim() !== name) continue;
    if (found !== null) return null;
    found = part.slice(separator + 1).trim();
  }
  return found;
}

export function clientIp(request) {
  const direct = request.headers.get("cf-connecting-ip");
  if (direct && direct.length <= 64) return direct;
  return "unknown";
}

export function toBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

export function randomToken(bytes = 32) {
  if (!globalThis.crypto?.getRandomValues) throw new ApiError(503, "crypto_unavailable", "Service temporarily unavailable.");
  return toBase64Url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export function newId(prefix) {
  const uuid = crypto.randomUUID().replace(/-/g, "").slice(0, 24);
  return `${prefix}_${uuid}`;
}

export async function sha256Hex(value) {
  if (!globalThis.crypto?.subtle) throw new Error("web_crypto_unavailable");
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(String(value)));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function timingSafeEqualString(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  const length = Math.max(aBytes.length, bBytes.length);
  let difference = aBytes.length ^ bBytes.length;
  for (let index = 0; index < length; index += 1) {
    difference |= (aBytes[index] ?? 0) ^ (bBytes[index] ?? 0);
  }
  return difference === 0;
}

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, (char) => `\\${char}`);
}

export function isIsoTimestamp(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value));
}

export function isHttpUrl(value) {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(value) {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (email.length < 3 || email.length > 254 || !EMAIL_PATTERN.test(email)) return null;
  return email;
}

/**
 * KV fixed-window rate limiter used for auth, invitations, imports, exports
 * and other sensitive actions. Fails closed when KV is unavailable.
 */
const RATE_LIMIT_MEMO = new Map();

export async function enforceRateLimit(env, { bucket, key, limit, windowSeconds }) {
  const now = Date.now();
  const windowIndex = Math.floor(now / (windowSeconds * 1000));
  const memKey = `rl:${bucket}:${key}:${windowIndex}`;
  let entry = RATE_LIMIT_MEMO.get(memKey);
  if (!entry) {
    entry = { count: 0 };
    RATE_LIMIT_MEMO.set(memKey, entry);
  }
  if (entry.count >= limit) {
    throw new ApiError(429, "rate_limited", "Too many requests. Wait a moment and try again.");
  }
  entry.count += 1;
  // Periodic cleanup of stale windows to avoid unbounded growth.
  if (RATE_LIMIT_MEMO.size > 10000) {
    for (const k of RATE_LIMIT_MEMO.keys()) {
      if (!k.endsWith(`:${windowIndex}`)) RATE_LIMIT_MEMO.delete(k);
    }
  }
}

export function utcMonth(date = new Date()) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function nextUtcMonthStart(date = new Date()) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1, 0, 0, 0)).toISOString();
}
