import test from "node:test";
import assert from "node:assert/strict";
import { evaluateTenantRouteAccess } from "../src/tenant-route-access.js";
const identity = { verified: true, userId: "u-1" };
const membership = { userId: "u-1", tenantId: "t-1", role: "member", status: "active" };
test("allows a verified active member to read own tenant", () => {
 const r = evaluateTenantRouteAccess({ verifiedIdentity: identity, membership, resourceTenantId: "t-1", action: "read" });
 assert.equal(r.allowed, true); assert.equal(r.reason, "authorized"); assert.equal(r.principal.userId, "u-1");
});
test("denies unverified identity before authorization", () => {
 const r = evaluateTenantRouteAccess({ verifiedIdentity: { ...identity, verified: false }, membership, resourceTenantId: "t-1", action: "read" });
 assert.equal(r.allowed, false); assert.equal(r.reason, "unverified_identity");
});
test("denies tenant mismatch", () => {
 const r = evaluateTenantRouteAccess({ verifiedIdentity: identity, membership, resourceTenantId: "t-other", action: "read" });
 assert.equal(r.allowed, false); assert.equal(r.reason, "tenant_mismatch");
});
test("denies member billing management", () => {
 const r = evaluateTenantRouteAccess({ verifiedIdentity: identity, membership, resourceTenantId: "t-1", action: "manage_billing" });
 assert.equal(r.allowed, false); assert.equal(r.reason, "role_denied");
});
test("denies inactive membership", () => {
 const r = evaluateTenantRouteAccess({ verifiedIdentity: identity, membership: { ...membership, status: "suspended" }, resourceTenantId: "t-1", action: "read" });
 assert.equal(r.allowed, false); assert.equal(r.reason, "invalid_membership");
});
test("denies malformed resource tenant and unsupported actions", () => {
 const invalidTenant = evaluateTenantRouteAccess({ verifiedIdentity: identity, membership, resourceTenantId: "", action: "read" });
 const invalidAction = evaluateTenantRouteAccess({ verifiedIdentity: identity, membership, resourceTenantId: "t-1", action: "root" });
 assert.equal(invalidTenant.reason, "invalid_resource_tenant"); assert.equal(invalidAction.reason, "unsupported_action");
});
test("does not accept a user id supplied outside the verified identity", () => {
 const r = evaluateTenantRouteAccess({ verifiedIdentity: identity, membership: { ...membership, userId: "attacker" }, resourceTenantId: "t-1", action: "read" });
 assert.equal(r.allowed, false); assert.equal(r.reason, "invalid_membership");
});
