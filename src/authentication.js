import { verifySessionToken } from "./auth-crypto.js";
import { readSessionCookie } from "./session-cookie.js";
import { findActiveSession } from "./session-store.js";
import { buildAuthenticatedContext } from "./authenticated-context.js";

/**
 * Verify cookie signature, D1 session state, and trusted tenant membership.
 * resolveMembership must load membership from trusted storage, never request data.
 */
export async function authenticateRequest(request, {
  db,
  sessionSigningKey,
  resolveMembership,
  now = Date.now()
} = {}) {
  if (!(request instanceof Request) || !db || typeof resolveMembership !== "function" ||
      typeof sessionSigningKey !== "string" || !Number.isSafeInteger(now)) {
    return { authenticated: false, reason: "invalid_auth_configuration" };
  }

  const token = readSessionCookie(request.headers.get("cookie"));
  if (!token) return { authenticated: false, reason: "missing_session" };

  const identity = await verifySessionToken(token, sessionSigningKey, { now });
  if (!identity?.verified) return { authenticated: false, reason: "invalid_session_token" };

  let storedSession;
  try {
    storedSession = await findActiveSession(db, {
      userId: identity.userId,
      sessionId: identity.sessionId,
      now
    });
  } catch {
    return { authenticated: false, reason: "session_store_unavailable" };
  }
  if (!storedSession) return { authenticated: false, reason: "inactive_session" };

  const storedExpiry = Date.parse(storedSession.expiresAt);
  if (!Number.isFinite(storedExpiry) || Math.floor(storedExpiry / 1000) !== identity.expiresAt) {
    return { authenticated: false, reason: "session_claim_mismatch" };
  }

  let membership;
  try {
    membership = await resolveMembership(identity.userId);
  } catch {
    return { authenticated: false, reason: "membership_lookup_failed" };
  }
  const principal = buildAuthenticatedContext({ verifiedIdentity: identity, membership });
  if (!principal.authenticated) return { authenticated: false, reason: principal.reason };

  return Object.freeze({
    authenticated: true,
    reason: "authenticated",
    principal,
    session: Object.freeze({ id: storedSession.id, expiresAt: storedSession.expiresAt })
  });
}
