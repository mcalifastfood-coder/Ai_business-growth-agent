import { authenticateRequest } from "./authentication.js";
import { ApiError, getCookie, newId, randomToken } from "./http.js";
import { issueSessionToken } from "./auth-crypto.js";
import { serializeSessionCookie, serializeClearedSessionCookie } from "./session-cookie.js";
import { serializeCsrfCookie, createCsrfToken } from "./csrf-protection.js";
import { persistSession } from "./session-store.js";
import { authorizeTenantAction } from "./tenant-authorization.js";
import { resolveActiveMembership, findUserById, getOrganization, getOrgSettings } from "./store.js";
import { resolveEffectivePlan } from "./entitlements.js";

export const SESSION_TTL_SECONDS = 8 * 60 * 60;
const CSRF_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export function requireAuthConfigured(env) {
  if (!env?.DB || typeof env.DB.prepare !== "function") {
    throw new ApiError(503, "service_not_configured", "Service is temporarily unavailable.");
  }
  if (typeof env.SESSION_SIGNING_KEY !== "string" || env.SESSION_SIGNING_KEY.length < 32) {
    throw new ApiError(503, "auth_not_configured", "Authentication is not configured yet.");
  }
}

/** Authenticate the request from the signed cookie, D1 session, and active membership. */
export async function requireSession(request, env, { allowUnverified = false } = {}) {
  requireAuthConfigured(env);
  const result = await authenticateRequest(request, {
    db: env.DB,
    sessionSigningKey: env.SESSION_SIGNING_KEY,
    resolveMembership: (userId) => resolveActiveMembership(env.DB, userId)
  });
  if (!result.authenticated) {
    throw new ApiError(401, "unauthenticated", "Sign in to continue.");
  }
  if (!allowUnverified) {
    const user = await findUserById(env.DB, result.principal.userId);
    if (!user || Number(user.email_verified) !== 1) {
      throw new ApiError(403, "email_not_verified", "Verify your email address before accessing this resource.");
    }
  }
  return result;
}

export function requireAction(auth, action) {
  const p = auth.principal;
  const decision = authorizeTenantAction({
    authenticatedUserId: p.userId,
    membership: { userId: p.userId, tenantId: p.tenantId, role: p.role, status: "active" },
    resource: { tenantId: p.tenantId },
    action
  });
  if (!decision.allowed) {
    throw new ApiError(403, "forbidden", "You do not have permission to do that.");
  }
}

export function requireRole(auth, roles) {
  if (!roles.includes(auth.principal.role)) {
    throw new ApiError(403, "forbidden", "You do not have permission to do that.");
  }
}

export async function issueSession(env, userId, nowMs = Date.now()) {
  requireAuthConfigured(env);
  const sessionRecordId = newId("ses");
  const sessionId = randomToken(32);
  const createdAt = nowMs;
  const expiresAt = nowMs + SESSION_TTL_SECONDS * 1000;
  await persistSession(env.DB, { id: sessionRecordId, userId, sessionId, createdAt, expiresAt });
  const token = await issueSessionToken({
    userId,
    sessionId,
    secret: env.SESSION_SIGNING_KEY,
    now: nowMs,
    ttlSeconds: SESSION_TTL_SECONDS
  });
  return { token, ttlSeconds: SESSION_TTL_SECONDS, sessionId, sessionRecordId, expiresAt: new Date(expiresAt).toISOString() };
}

export function sessionCookies(token, csrfToken = createCsrfToken(), maxAgeSeconds = SESSION_TTL_SECONDS) {
  return [
    serializeSessionCookie(token, { maxAgeSeconds }),
    serializeCsrfCookie(csrfToken, { maxAgeSeconds })
  ];
}

/** Return a fresh CSRF cookie string when the browser does not have a valid one. */
export function csrfCookieIfMissing(request) {
  const existing = getCookie(request.headers.get("cookie"), "__Host-csrf");
  if (existing && CSRF_TOKEN_RE.test(existing)) return null;
  return serializeCsrfCookie(createCsrfToken(), { maxAgeSeconds: 3600 });
}

export function clearedAuthCookies() {
  return [
    serializeClearedSessionCookie(),
    "__Host-csrf=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Secure; SameSite=Strict"
  ];
}

export async function buildMePayload(env, { userId, tenantId, role }) {
  const [user, org, settings, effective] = await Promise.all([
    findUserById(env.DB, userId),
    getOrganization(env.DB, tenantId),
    getOrgSettings(env.DB, tenantId),
    resolveEffectivePlan(env.DB, tenantId)
  ]);
  if (!user || !org) throw new ApiError(401, "unauthenticated", "Sign in to continue.");
  return {
    authenticated: true,
    user: { id: user.id, email: user.email, emailVerified: Number(user.email_verified) === 1 },
    organization: { id: org.id, name: org.name, plan: effective.plan, planSource: effective.source, role },
    entitlement: effective.entitlement,
    role,
    automationPaused: Number(settings.automation_paused) === 1
  };
}
