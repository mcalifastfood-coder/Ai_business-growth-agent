import { buildAuthenticatedContext } from "./authenticated-context.js";
import { authorizeTenantAction } from "./tenant-authorization.js";

/**
 * Compose already-verified identity, trusted membership, and a resource tenant
 * into one fail-closed route decision. Inputs must come from server-side
 * authentication and database lookups, never directly from request JSON.
 * This helper does not verify credentials, load membership, or execute I/O.
 */
export function evaluateTenantRouteAccess({ verifiedIdentity, membership, resourceTenantId, action } = {}) {
  const context = buildAuthenticatedContext({ verifiedIdentity, membership });
  if (!context.authenticated) {
    return Object.freeze({ allowed: false, reason: context.reason, principal: context, action: action ?? null });
  }
  if (typeof resourceTenantId !== "string" || !resourceTenantId.trim() || resourceTenantId.length > 128) {
    return Object.freeze({ allowed: false, reason: "invalid_resource_tenant", principal: context, action: action ?? null });
  }
  const decision = authorizeTenantAction({
    authenticatedUserId: context.userId,
    membership: { userId: context.userId, tenantId: context.tenantId, role: context.role, status: "active" },
    resource: { tenantId: resourceTenantId },
    action
  });
  return Object.freeze({
    allowed: decision.allowed,
    reason: decision.reason,
    principal: context,
    action: decision.action ?? action
  });
}
