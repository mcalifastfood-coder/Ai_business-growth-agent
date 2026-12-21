import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../migrations/0001_schema_baseline.sql", import.meta.url), "utf8");
const sql = migration.replace(/--[^\n]*/g, "");

function tableDefinition(name) {
  const match = sql.match(new RegExp("CREATE TABLE IF NOT EXISTS\\s+" + name + "\\s*\\(([\\s\\S]*?)\\n\\);", "i"));
  assert.ok(match, `missing idempotent table definition: ${name}`);
  return match[1];
}

test("baseline migration defines all core SaaS tables idempotently", () => {
  for (const name of [
    "users", "leads", "campaigns", "activities", "subscriptions",
    "user_settings", "usage_monthly", "integrations", "lead_notes",
    "tasks", "billing_events"
  ]) {
    tableDefinition(name);
  }
});

test("customer-owned tables carry an explicit tenant owner column", () => {
  for (const name of [
    "leads", "campaigns", "activities", "subscriptions",
    "user_settings", "usage_monthly", "integrations",
    "lead_notes", "tasks", "billing_events"
  ]) {
    assert.match(tableDefinition(name), /\buser_id\s+TEXT\b/i, name);
  }
});

test("baseline migration contains no destructive schema or data statements", () => {
  assert.doesNotMatch(sql, /\b(DROP|ALTER|TRUNCATE|DELETE|UPDATE|REPLACE)\b/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS/i);
  assert.match(sql, /CREATE INDEX IF NOT EXISTS/i);
});

test("baseline defines uniqueness for user identity and monthly usage", () => {
  assert.match(tableDefinition("users"), /email\s+TEXT\s+NOT NULL\s+UNIQUE/i);
  assert.match(tableDefinition("usage_monthly"), /UNIQUE\s*\(\s*user_id\s*,\s*month\s*\)/i);
});
