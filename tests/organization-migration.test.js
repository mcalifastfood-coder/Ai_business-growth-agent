import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../migrations/0003_organizations.sql", import.meta.url), "utf8");
const sql = migration.replace(/--[^\\n]*/g, "");

test("organization migration adds only new tables and indexes", () => {
  for (const table of ["organizations", "organization_memberships", "organization_invitations"]) {
    assert.match(sql, new RegExp("CREATE TABLE IF NOT EXISTS " + table, "i"));
  }
  assert.match(sql, /CREATE INDEX IF NOT EXISTS idx_organizations_owner_created/i);
  assert.match(sql, /CREATE INDEX IF NOT EXISTS idx_org_memberships_user_status/i);
  assert.match(sql, /CREATE INDEX IF NOT EXISTS idx_org_invitations_org_status_expiry/i);
  assert.doesNotMatch(sql, /(?:^|;)\\s*(?:DROP|ALTER|TRUNCATE|DELETE|UPDATE|REPLACE)\\b/im);
});

test("memberships enforce one membership per user and organization", () => {
  assert.match(sql, /UNIQUE\\s*\\(organization_id,\\s*user_id\\)/i);
  assert.match(sql, /role TEXT NOT NULL CHECK \\(role IN \\('owner', 'admin', 'member', 'viewer'\\)\\)/i);
  assert.match(sql, /status TEXT NOT NULL CHECK \\(status IN \\('active', 'suspended'\\)\\)/i);
  assert.match(sql, /FOREIGN KEY \\(organization_id\\) REFERENCES organizations\\(id\\) ON DELETE CASCADE/i);
  assert.match(sql, /FOREIGN KEY \\(user_id\\) REFERENCES users\\(id\\) ON DELETE CASCADE/i);
});

test("invitations persist only unique token digests and have bounded states", () => {
  assert.match(sql, /token_hash TEXT NOT NULL UNIQUE/i);
  assert.doesNotMatch(sql, /\\btoken\\s+TEXT\\b/i);
  assert.match(sql, /role TEXT NOT NULL CHECK \\(role IN \\('admin', 'member', 'viewer'\\)\\)/i);
  assert.match(sql, /status TEXT NOT NULL CHECK \\(status IN \\('pending', 'accepted', 'revoked', 'expired'\\)\\)/i);
  assert.match(sql, /expires_at TEXT NOT NULL/i);
  assert.match(sql, /FOREIGN KEY \\(invited_by_user_id\\) REFERENCES users\\(id\\) ON DELETE RESTRICT/i);
});

test("migration explicitly preserves existing user-owned records for a later reviewed transition", () => {
  assert.match(migration, /Existing user-owned records are intentionally untouched/i);
  assert.doesNotMatch(sql, /ALTER TABLE (leads|campaigns|activities|tasks|lead_notes)/i);
});
