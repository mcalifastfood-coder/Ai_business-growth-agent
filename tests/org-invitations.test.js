import test from "node:test";
import assert from "node:assert/strict";
import { evaluateInvitationAcceptance } from "../src/org-invitations.js";

const invitation = {
  id: "invite-1", tenantId: "tenant-a", email: "person@example.com",
  role: "member", tokenHash: "a".repeat(64), status: "pending",
  expiresAt: "2026-12-22T00:00:00.000Z"
};
const account = {
  userId: "user-1", email: "person@example.com", emailVerified: true,
  membershipTenantIds: []
};
const now = "2026-12-21T12:00:00.000Z";

test("accepts a pending, unexpired invitation for the verified matching email", () => {
  const result = evaluateInvitationAcceptance({ invitation, account, now });
  assert.equal(result.allowed, true);
  assert.equal(result.tenantId, "tenant-a");
  assert.equal(result.role, "member");
  assert.equal(result.consumeInvitationAtomically, true);
  assert.equal(result.persistencePerformed, false);
});

test("rejects expired and already consumed invitations", () => {
  assert.equal(evaluateInvitationAcceptance({
    invitation: { ...invitation, expiresAt: "2026-12-20T00:00:00Z" }, account, now
  }).reason, "invitation_expired");
  assert.equal(evaluateInvitationAcceptance({
    invitation: { ...invitation, status: "accepted" }, account, now
  }).reason, "invalid_or_inactive_invitation");
});

test("requires verified email matching the invitation", () => {
  assert.equal(evaluateInvitationAcceptance({
    invitation, account: { ...account, emailVerified: false }, now
  }).reason, "verified_email_required");
  assert.equal(evaluateInvitationAcceptance({
    invitation, account: { ...account, email: "other@example.com" }, now
  }).reason, "email_mismatch");
});

test("prevents inviting an owner role and rejects malformed invitation records", () => {
  assert.equal(evaluateInvitationAcceptance({
    invitation: { ...invitation, role: "owner" }, account, now
  }).reason, "invalid_or_inactive_invitation");
  assert.equal(evaluateInvitationAcceptance({
    invitation: { ...invitation, tokenHash: "short" }, account, now
  }).reason, "invalid_or_inactive_invitation");
});

test("rejects missing account and duplicate tenant membership", () => {
  assert.equal(evaluateInvitationAcceptance({
    invitation, account: null, now
  }).reason, "account_required");
  assert.equal(evaluateInvitationAcceptance({
    invitation, account: { ...account, membershipTenantIds: ["tenant-a"] }, now
  }).reason, "membership_already_exists_or_invalid");
});

test("requires a valid current timestamp", () => {
  assert.throws(() => evaluateInvitationAcceptance({
    invitation, account, now: "not-a-date"
  }), /valid date/);
});
