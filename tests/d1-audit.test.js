import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const sql = await readFile(new URL("../docs/d1-audit.sql", import.meta.url), "utf8");
const executableSql = sql.replace(/--[^\n]*/g, "");

test("D1 audit covers ownerless customer records", () => {
  for (const table of ["leads", "campaigns", "activities", "tasks"]) {
    assert.match(executableSql, new RegExp("FROM\\s+" + table + "\\b", "i"));
  }
  assert.match(executableSql, /user_id\s+IS\s+NULL/i);
});

test("D1 audit detects child records with missing or cross-tenant parents", () => {
  assert.match(executableSql, /activities_missing_or_mismatched_parent/i);
  assert.match(executableSql, /tasks_missing_or_mismatched_parent/i);
  assert.match(executableSql, /lead_notes_missing_or_mismatched_parent/i);
  assert.match(executableSql, /a\.user_id\s*<>\s*l\.user_id/i);
  assert.match(executableSql, /t\.user_id\s*<>\s*l\.user_id/i);
  assert.match(executableSql, /n\.user_id\s*<>\s*l\.user_id/i);
});

test("D1 audit detects duplicate billing events and integrations", () => {
  assert.match(executableSql, /GROUP\s+BY\s+provider,\s*provider_event_id/i);
  assert.match(executableSql, /GROUP\s+BY\s+user_id,\s*provider/i);
  assert.match(executableSql, /HAVING\s+COUNT\(\*\)\s*>\s*1/i);
});

test("D1 audit is read-only SQL", () => {
  assert.doesNotMatch(executableSql, /\b(INSERT|UPDATE|DELETE|ALTER|DROP|REPLACE)\b/i);
  assert.match(executableSql, /\bSELECT\b/i);
});
