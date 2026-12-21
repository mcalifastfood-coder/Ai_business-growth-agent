import test from "node:test";
import assert from "node:assert/strict";
import { buildAuthenticatedContext } from "../src/authenticated-context.js";

const identity = { verified: true, userId: "user-1" };
const membership = { userId: "user-1", tenantId: "tenant-1", role: "member", status: "active" };

test("builds principal only from pre-verified identity and active membership", () => {
  assert.deepEqual(buildAuthenticatedContext({ verifiedIdentity: identity, membership }), {
    authenticated: true, reason: "authenticated", userId: "user-1", tenantId: "tenant-1", role: "member"
  });
});

test("rejects absent or unverified identity", () => {
  assert.equal(buildAuthenticatedContext({ membership }).reason, "unverified_identity");
  assert.equal(buildAuthenticatedContext({ verifiedIdentity: { ...identity, verified: false }, membership }).authenticated, false);
});

test("rejects client-style malformed identity", () => {
  assert.equal(buildAuthenticatedContext({ verifiedIdentity: { verified: true, userId: "../admin" }, membership }).authenticated, false);
});

test("rejects membership for a different user", () => {
  assert.equal(buildAuthenticatedContext({ verifiedIdentity: identity, membership: { ...membership, userId: "other" } }).reason, "invalid_membership");
});

test("rejects inactive or unsupported memberships", () => {
  assert.equal(buildAuthenticatedContext({ verifiedIdentity: identity, membership: { ...membership, status: "suspended" } }).authenticated, false);
  assert.equal(buildAuthenticatedContext({ verifiedIdentity: identity, membership: { ...membership, role: "superadmin" } }).authenticated, false);
});

test("does not trust request-body fields as identity", () => {
  assert.equal(buildAuthenticatedContext({ verifiedIdentity: { userId: "user-1", verified: false }, membership }).authenticated, false);
});
