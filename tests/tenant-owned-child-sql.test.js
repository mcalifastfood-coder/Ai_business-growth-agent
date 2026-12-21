import test from "node:test";
import assert from "node:assert/strict";
import { buildTenantOwnedChildPredicate } from "../src/tenant-owned-child-sql.js";
const base = { userId: "user-1", childAlias: "n", parentTable: "leads", parentAlias: "l", childParentIdColumn: "lead_id", parentId: "lead-7" };
test("requires child ownership and independently owned parent", () => { const r = buildTenantOwnedChildPredicate(base); assert.equal(r.sql, "n.user_id = ? AND EXISTS (SELECT 1 FROM leads l WHERE l.id = n.lead_id AND l.user_id = ? AND l.id = ?)"); assert.deepEqual(r.params, ["user-1", "user-1", "lead-7"]); assert.equal(r.tenantAndParentScopeRequired, true); });
test("binds child record id", () => { const value = "note-3; DROP TABLE leads"; const r = buildTenantOwnedChildPredicate({ ...base, childRecordId: value }); assert.match(r.sql, /n\\.id = \\?$/); assert.deepEqual(r.params, ["user-1", "user-1", "lead-7", value]); });
test("rejects unsafe SQL identifiers", () => { for (const patch of [{childAlias:"n; DROP TABLE leads"},{parentTable:"leads --"},{parentAlias:"1l"},{childParentIdColumn:"lead_id OR 1=1"},{parentIdColumn:"id;"}]) assert.throws(() => buildTenantOwnedChildPredicate({ ...base, ...patch })); });
test("rejects missing or invalid ownership identifiers", () => { for (const patch of [{userId:""},{userId:"x".repeat(129)},{parentId:""},{parentId:42},{childRecordId:""}]) assert.throws(() => buildTenantOwnedChildPredicate({ ...base, ...patch })); });
test("keeps user and parent values out of SQL text", () => { const r = buildTenantOwnedChildPredicate({ ...base, userId:"x' OR 1=1 --", parentId:"p' OR 1=1 --" }); assert.doesNotMatch(r.sql, /OR 1=1/); assert.deepEqual(r.params, ["x' OR 1=1 --", "x' OR 1=1 --", "p' OR 1=1 --"]); });
