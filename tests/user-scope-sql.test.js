import test from "node:test";
import assert from "node:assert/strict";
import { buildUserScopePredicate } from "../src/user-scope-sql.js";

test("builds a parameterized user ownership predicate", () => {
  assert.deepEqual(buildUserScopePredicate({ userId: "user-1" }), {
    sql: "user_id = ?", params: ["user-1"], tenantScopeRequired: true
  });
});

test("supports a validated alias and record identifier", () => {
  const result = buildUserScopePredicate({ userId: "user-1", tableAlias: "l", recordId: "lead-1" });
  assert.equal(result.sql, "l.user_id = ? AND l.id = ?");
  assert.deepEqual(result.params, ["user-1", "lead-1"]);
});

test("keeps user values out of SQL text", () => {
  const userId = "x' OR 1=1 --";
  const result = buildUserScopePredicate({ userId, recordId: "id' OR 1=1" });
  assert.equal(result.sql, "user_id = ? AND id = ?");
  assert.deepEqual(result.params, [userId, "id' OR 1=1"]);
});

test("rejects missing or invalid user identifiers", () => {
  for (const userId of [undefined, null, "", "x".repeat(129), 12]) {
    assert.throws(() => buildUserScopePredicate({ userId }));
  }
});

test("rejects unsafe SQL aliases", () => {
  for (const tableAlias of ["l; DROP TABLE users", "x--", "1x", ""]) {
    assert.throws(() => buildUserScopePredicate({ userId: "user-1", tableAlias }));
  }
});

test("rejects invalid record identifiers", () => {
  assert.throws(() => buildUserScopePredicate({ userId: "user-1", recordId: "" }));
});
