import test from "node:test";
import assert from "node:assert/strict";
import { evaluateMembershipChange } from "../src/membership-lifecycle.js";

const owner = { userId: "owner-1", tenantId: "tenant-a", role: "owner", status: "active" };
const admin = { userId: "admin-1", tenantId: "tenant-a", role: "admin", status: "active" };
const member = { userId: "member-1", tenantId: "tenant-a", role: "member", status: "active" };

test("owner can suspend, reactivate, and remove a member", () => {
  const suspended = evaluateMembershipChange({ actor: owner, target: member, action: "suspend" });
  assert.equal(suspended.allowed, true);
  assert.equal(suspended.membership.status, "suspended");
  assert.equal(suspended.auditEvent.type, "membership_suspend");
  assert.equal(suspended.persistencePerformed, false);
  assert.equal(evaluateMembershipChange({
    actor: owner, target: { ...member, status: "suspended" }, action: "reactivate"
  }).membership.status, "active");
  assert.equal(evaluateMembershipChange({
    actor: owner, target: member, action: "remove"
  }).membership.status, "removed");
});

test("admin can manage regular members but cannot manage admins", () => {
  assert.equal(evaluateMembershipChange({ actor: admin, target: member, action: "suspend" }).allowed, true);
  assert.equal(evaluateMembershipChange({
    actor: admin, target: { ...member, role: "admin" }, action: "suspend"
  }).reason, "owner_required_for_admin_membership");
});

test("protects owners and prevents self changes", () => {
  assert.equal(evaluateMembershipChange({
    actor: owner, target: { ...member, role: "owner" }, action: "suspend"
  }).reason, "owner_protected");
  assert.equal(evaluateMembershipChange({
    actor: owner, target: owner, action: "remove"
  }).reason, "owner_protected");
  assert.equal(evaluateMembershipChange({
    actor: admin, target: admin, action: "suspend"
  }).reason, "self_membership_change_denied");
});

test("denies cross-tenant changes, inactive actors, and non-admin roles", () => {
  assert.equal(evaluateMembershipChange({
    actor: owner, target: { ...member, tenantId: "tenant-b" }, action: "remove"
  }).reason, "invalid_membership");
  assert.equal(evaluateMembershipChange({
    actor: { ...admin, status: "suspended" }, target: member, action: "remove"
  }).reason, "invalid_membership");
  assert.equal(evaluateMembershipChange({
    actor: { ...member, role: "member" }, target: { ...member, userId: "member-2" }, action: "remove"
  }).reason, "role_denied");
});

test("rejects invalid and repeated status transitions", () => {
  assert.equal(evaluateMembershipChange({
    actor: owner, target: { ...member, status: "suspended" }, action: "suspend"
  }).reason, "invalid_status_transition");
  assert.equal(evaluateMembershipChange({
    actor: owner, target: member, action: "reactivate"
  }).reason, "invalid_status_transition");
  assert.equal(evaluateMembershipChange({
    actor: owner, target: member, action: "unknown"
  }).reason, "unsupported_action");
});

test("only the owner can change a non-owner member role", () => {
  const changed = evaluateMembershipChange({
    actor: owner, target: member, action: "change_role", newRole: "viewer"
  });
  assert.equal(changed.allowed, true);
  assert.equal(changed.membership.role, "viewer");
  assert.equal(changed.auditEvent.previousRole, "member");
  assert.equal(changed.auditEvent.newRole, "viewer");
  assert.equal(evaluateMembershipChange({
    actor: admin, target: member, action: "change_role", newRole: "viewer"
  }).reason, "role_change_denied");
});

test("role changes cannot create another owner or change oneself", () => {
  assert.equal(evaluateMembershipChange({
    actor: owner, target: member, action: "change_role", newRole: "owner"
  }).reason, "role_change_denied");
  assert.equal(evaluateMembershipChange({
    actor: owner, target: owner, action: "change_role", newRole: "admin"
  }).reason, "role_change_denied");
});
