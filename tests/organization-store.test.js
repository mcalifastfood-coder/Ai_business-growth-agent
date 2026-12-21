import test from "node:test";
import assert from "node:assert/strict";
import { resolveActiveOrganizationMembership } from "../src/organization-store.js";

function fakeDb(row, error = null) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      calls.push({ sql });
      return {
        bind(...params) {
          calls[calls.length - 1].params = params;
          return {
            async first() {
              if (error) throw error;
              return row;
            }
          };
        }
      };
    }
  };
}

test("resolves only active membership from the requested user and organization", async () => {
  const db = fakeDb({
    userId: "user-1", organizationId: "org-1", role: "admin",
    status: "active", organizationName: "Example Co"
  });
  const result = await resolveActiveOrganizationMembership(db, {
    userId: "user-1", organizationId: "org-1"
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.membership, {
    userId: "user-1", tenantId: "org-1", role: "admin",
    status: "active", organizationName: "Example Co"
  });
  assert.deepEqual(db.calls[0].params, ["user-1", "org-1"]);
  assert.match(db.calls[0].sql, /m\.user_id = \?/);
  assert.match(db.calls[0].sql, /m\.organization_id = \?/);
  assert.match(db.calls[0].sql, /m\.status = 'active'/);
});

test("returns not found for suspended or absent memberships", async () => {
  const result = await resolveActiveOrganizationMembership(fakeDb(null), {
    userId: "user-1", organizationId: "org-1"
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "membership_not_found");
});

test("rejects malformed IDs before querying D1", async () => {
  const db = fakeDb(null);
  const result = await resolveActiveOrganizationMembership(db, {
    userId: "user-1' OR 1=1", organizationId: "org-1"
  });
  assert.equal(result.reason, "invalid_identity_or_organization");
  assert.equal(db.calls.length, 0);
});

test("fails closed for malformed rows and database errors", async () => {
  const invalid = await resolveActiveOrganizationMembership(fakeDb({
    userId: "attacker", organizationId: "org-1", role: "owner",
    status: "active", organizationName: "Example"
  }), { userId: "user-1", organizationId: "org-1" });
  assert.equal(invalid.reason, "invalid_membership_record");
  const failed = await resolveActiveOrganizationMembership(fakeDb(null, new Error("offline")), {
    userId: "user-1", organizationId: "org-1"
  });
  assert.equal(failed.reason, "membership_lookup_failed");
  assert.equal(failed.membership, null);
});

test("fails closed when D1 is unavailable", async () => {
  const result = await resolveActiveOrganizationMembership(null, {
    userId: "user-1", organizationId: "org-1"
  });
  assert.equal(result.reason, "database_unavailable");
});
