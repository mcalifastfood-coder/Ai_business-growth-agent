const ACTIONS = new Set(["read", "create", "update", "delete", "manage_billing", "manage_members"]);
const ROLES = Object.freeze({
  owner: new Set(ACTIONS),
  admin: new Set(["read", "create", "update", "delete", "manage_members"]),
  member: new Set(["read", "create", "update"]),
  viewer: new Set(["read"])
});
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

/**
 * Fail-closed tenant authorization decision.
 * Identity and membership must be loaded by trusted server code, never accepted
 * directly from request-body fields. This helper performs no I/O.
 */
export function authorizeTenantAction(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("input must be an object");
  }
  const { authenticatedUserId, membership, resource, action } = input;
  if (typeof authenticatedUserId !== "string" || !ID_RE.test(authenticatedUserId)) {
    return Object.freeze({ allowed: false, reason: "unauthenticated", tenantId: null });
  }
  if (!membership || typeof membership !== "object" ||
      typeof membership.userId !== "string" || typeof membership.tenantId !== "string" ||
      !ID_RE.test(membership.tenantId) || membership.userId !== authenticatedUserId ||
      membership.status !== "active" || !Object.hasOwn(ROLES, membership.role)) {
    return Object.freeze({ allowed: false, reason: "invalid_membership", tenantId: null });
  }
  if (!ACTIONS.has(action)) {
    return Object.freeze({ allowed: false, reason: "unsupported_action", tenantId: membership.tenantId });
  }
  if (!resource || typeof resource !== "object" || Array.isArray(resource) ||
      typeof resource.tenantId !== "string" || resource.tenantId !== membership.tenantId) {
    return Object.freeze({ allowed: false, reason: "tenant_mismatch", tenantId: membership.tenantId });
  }
  const allowed = ROLES[membership.role].has(action);
  return Object.freeze({
    allowed,
    reason: allowed ? "authorized" : "role_denied",
    tenantId: membership.tenantId,
    userId: authenticatedUserId,
    action
  });
}
