import test from "node:test";
import assert from "node:assert/strict";
import { authorizeTenantAction } from "../src/tenant-authorization.js";

const membership = {
  userId: "user-1", tenantId: "tenant-a", role: "member", status: "active"
};
const resource = { tenantId: "tenant-a", id: "lead-1" };

test("allows an active member to read a resource in their tenant", () => {
  const result = authorizeTenantAction({
    authenticatedUserId: "user-1", membership, resource, action: "read"
  });
  assert.equal(result.allowed, true);
  assert.equal(result.reason, "authorized");
});

test("denies cross-tenant access even to an owner", () => {
  const result = authorizeTenantAction({
    authenticatedUserId: "user-1",
    membership: { ...membership, role: "owner" },
    resource: { tenantId: "tenant-b" },
    action: "delete"
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "tenant_mismatch");
});

test("denies privileges not granted to a member", () => {
  const result = authorizeTenantAction({
    authenticatedUserId: "user-1", membership, resource, action: "manage_billing"
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "role_denied");
});

test("denies missing, inactive, or mismatched membership", () => {
  for (const invalid of [
    null,
    { ...membership, status: "invited" },
    { ...membership, userId: "someone-else" },
    { ...membership, role: "superadmin" }
  ]) {
    const result = authorizeTenantAction({
      authenticatedUserId: "user-1", membership: invalid, resource, action: "read"
    });
    assert.equal(result.allowed, false);
  }
});

test("fails closed for missing identity, resource, and unknown action", () => {
  assert.equal(authorizeTenantAction({
    membership, resource, action: "read"
  }).reason, "unauthenticated");
  assert.equal(authorizeTenantAction({
    authenticatedUserId: "user-1", membership, action: "read"
  }).reason, "tenant_mismatch");
  assert.equal(authorizeTenantAction({
    authenticatedUserId: "user-1", membership, resource, action: "impersonate"
  }).reason, "unsupported_action");
});

test("owner, admin, member and viewer have distinct billing permissions", () => {
  for (const [role, expected] of [["owner", true], ["admin", false], ["member", false], ["viewer", false]]) {
    const result = authorizeTenantAction({
      authenticatedUserId: "user-1",
      membership: { ...membership, role },
      resource,
      action: "manage_billing"
    });
    assert.equal(result.allowed, expected);
  }
});
