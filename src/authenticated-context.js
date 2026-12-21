const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

/**
 * Build a minimal request principal from identity claims that have ALREADY
 * been cryptographically verified by trusted authentication middleware.
 *
 * This function does not verify cookies, JWTs, signatures, passwords, or
 * sessions. Never pass request-body fields here. The identity verifier must
 * be a separate server-only component using a dedicated session secret/key.
 */
export function buildAuthenticatedContext({ verifiedIdentity, membership } = {}) {
  if (!verifiedIdentity || typeof verifiedIdentity !== "object" ||
      verifiedIdentity.verified !== true ||
      typeof verifiedIdentity.userId !== "string" ||
      !ID_RE.test(verifiedIdentity.userId)) {
    return Object.freeze({ authenticated: false, reason: "unverified_identity", userId: null, tenantId: null, role: null });
  }
  if (!membership || typeof membership !== "object" ||
      membership.userId !== verifiedIdentity.userId ||
      typeof membership.tenantId !== "string" || !ID_RE.test(membership.tenantId) ||
      membership.status !== "active" ||
      !["owner", "admin", "member", "viewer"].includes(membership.role)) {
    return Object.freeze({ authenticated: false, reason: "invalid_membership", userId: verifiedIdentity.userId, tenantId: null, role: null });
  }
  return Object.freeze({
    authenticated: true,
    reason: "authenticated",
    userId: verifiedIdentity.userId,
    tenantId: membership.tenantId,
    role: membership.role
  });
}
