const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const ROLES = new Set(["owner", "admin", "member", "viewer"]);
const TRANSITIONS = Object.freeze({
  suspend: { from: "active", to: "suspended" },
  reactivate: { from: "suspended", to: "active" },
  remove: { from: "active", to: "removed" }
});

/**
 * Pure membership lifecycle decision. The caller must load actor and target
 * memberships from trusted storage, then persist the returned transition
 * atomically and append its audit event.
 */
export function evaluateMembershipChange(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("input must be an object");
  }
  const { actor, target, action, newRole } = input;
  const transition = TRANSITIONS[action];
  if (action === "change_role") {
    if (!actor || !target || typeof actor !== "object" || typeof target !== "object" ||
        !ID_RE.test(actor.userId ?? "") || !ID_RE.test(target.userId ?? "") ||
        !ID_RE.test(actor.tenantId ?? "") || actor.tenantId !== target.tenantId ||
        actor.status !== "active" || actor.role !== "owner" ||
        !ROLES.has(target.role) || target.role === "owner" ||
        target.status !== "active" || !["admin", "member", "viewer"].includes(newRole) ||
        actor.userId === target.userId) {
      return Object.freeze({ allowed: false, reason: "role_change_denied" });
    }
    return Object.freeze({
      allowed: true,
      reason: "membership_role_change_allowed",
      membership: Object.freeze({ ...target, role: newRole }),
      auditEvent: Object.freeze({
        type: "membership_role_changed",
        tenantId: target.tenantId,
        actorUserId: actor.userId,
        targetUserId: target.userId,
        previousRole: target.role,
        newRole
      }),
      atomicPersistenceRequired: true,
      persistencePerformed: false,
      notificationSent: false
    });
  }
  if (!transition) return Object.freeze({ allowed: false, reason: "unsupported_action" });
  if (!actor || !target || typeof actor !== "object" || typeof target !== "object" ||
      !ID_RE.test(actor.userId ?? "") || !ID_RE.test(target.userId ?? "") ||
      !ID_RE.test(actor.tenantId ?? "") || actor.tenantId !== target.tenantId ||
      !ROLES.has(actor.role) || !ROLES.has(target.role) ||
      actor.status !== "active" || !["active", "suspended"].includes(target.status)) {
    return Object.freeze({ allowed: false, reason: "invalid_membership" });
  }
  if (!["owner", "admin"].includes(actor.role)) {
    return Object.freeze({ allowed: false, reason: "role_denied" });
  }
  if (target.role === "owner") {
    return Object.freeze({ allowed: false, reason: "owner_protected" });
  }
  if (actor.userId === target.userId) {
    return Object.freeze({ allowed: false, reason: "self_membership_change_denied" });
  }
  if (actor.role === "admin" && target.role === "admin") {
    return Object.freeze({ allowed: false, reason: "owner_required_for_admin_membership" });
  }
  if (target.status !== transition.from) {
    return Object.freeze({ allowed: false, reason: "invalid_status_transition" });
  }
  return Object.freeze({
    allowed: true,
    reason: "membership_change_allowed",
    membership: Object.freeze({ ...target, status: transition.to }),
    auditEvent: Object.freeze({
      type: "membership_" + action,
      tenantId: target.tenantId,
      actorUserId: actor.userId,
      targetUserId: target.userId
    }),
    atomicPersistenceRequired: true,
    persistencePerformed: false,
    notificationSent: false
  });
}
