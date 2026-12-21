import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../migrations/0002_auth_sessions.sql", import.meta.url), "utf8");
const sql = migration.replace(/--[^\n]*/g, "");

test("session migration is additive and idempotent", () => {
  assert.match(sql, /CREATE TABLE IF NOT EXISTS auth_sessions/i);
  assert.match(sql, /CREATE INDEX IF NOT EXISTS idx_auth_sessions_user_active/i);
  assert.doesNotMatch(sql, /(?:^|;)\s*(?:DROP|ALTER|TRUNCATE|DELETE|UPDATE|REPLACE)\b/im);
});

test("session table stores only a unique digest and has bounded lifecycle columns", () => {
  assert.match(sql, /session_id_hash\s+TEXT\s+NOT NULL\s+UNIQUE/i);
  assert.match(sql, /created_at\s+TEXT\s+NOT NULL/i);
  assert.match(sql, /expires_at\s+TEXT\s+NOT NULL/i);
  assert.match(sql, /revoked_at\s+TEXT/i);
  assert.match(sql, /last_seen_at\s+TEXT\s+NOT NULL/i);
  assert.doesNotMatch(sql, /session_id\s+TEXT/i);
});

test("session rows reference their owning user and support active-session lookup", () => {
  assert.match(sql, /FOREIGN KEY\s*\(user_id\)\s*REFERENCES\s+users\s*\(id\)\s+ON DELETE CASCADE/i);
  assert.match(sql, /ON auth_sessions\s*\(user_id,\s*revoked_at,\s*expires_at\)/i);
});
