const INVITABLE_ROLES = new Set(["admin", "member", "viewer"]);
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validDate(value, field) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new TypeError(field + " must be a valid date");
  return date;
}

/**
 * Validate an invitation and decide whether a verified account may accept it.
 * Token hashing, persistence, email delivery, and membership creation remain
 * responsibilities of authenticated server-side handlers.
 */
export function evaluateInvitationAcceptance(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("input must be an object");
  }
  const { invitation, account, now } = input;
  if (!invitation || typeof invitation !== "object" ||
      !ID_RE.test(invitation.id ?? "") || !ID_RE.test(invitation.tenantId ?? "") ||
      !EMAIL_RE.test(invitation.email ?? "") || !INVITABLE_ROLES.has(invitation.role) ||
      typeof invitation.tokenHash !== "string" || invitation.tokenHash.length < 32 ||
      invitation.status !== "pending") {
    return Object.freeze({ allowed: false, reason: "invalid_or_inactive_invitation" });
  }
  const current = validDate(now, "now");
  const expires = validDate(invitation.expiresAt, "invitation.expiresAt");
  if (expires.getTime() <= current.getTime()) {
    return Object.freeze({ allowed: false, reason: "invitation_expired" });
  }
  if (!account || typeof account !== "object" ||
      typeof account.userId !== "string" || !ID_RE.test(account.userId)) {
    return Object.freeze({ allowed: false, reason: "account_required" });
  }
  if (account.emailVerified !== true) {
    return Object.freeze({ allowed: false, reason: "verified_email_required" });
  }
  if (typeof account.email !== "string" ||
      account.email.trim().toLowerCase() !== invitation.email.trim().toLowerCase()) {
    return Object.freeze({ allowed: false, reason: "email_mismatch" });
  }
  if (account.membershipTenantIds !== undefined &&
      (!Array.isArray(account.membershipTenantIds) ||
       account.membershipTenantIds.includes(invitation.tenantId))) {
    return Object.freeze({ allowed: false, reason: "membership_already_exists_or_invalid" });
  }
  return Object.freeze({
    allowed: true,
    reason: "invitation_valid",
    userId: account.userId,
    tenantId: invitation.tenantId,
    role: invitation.role,
    invitationId: invitation.id,
    consumeInvitationAtomically: true,
    membershipCreationRequired: true,
    persistencePerformed: false,
    emailSent: false
  });
}
