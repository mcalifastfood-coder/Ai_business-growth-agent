import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const migration = await readFile(new URL("../migrations/0004_application.sql", import.meta.url), "utf8");
const sql = migration.replace(/--[^\n]*/g, "");

test("application migration is additive to existing legacy tables only", () => {
  assert.match(sql, /ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0/i);
  assert.match(sql, /ALTER TABLE users ADD COLUMN active_organization_id TEXT/i);
  assert.match(sql, /ALTER TABLE organizations ADD COLUMN plan TEXT NOT NULL DEFAULT 'starter'/i);
  // No existing customer data table is altered, dropped, or rewritten.
  assert.doesNotMatch(sql, /(?:^|;)\s*(?:DROP|TRUNCATE|DELETE|UPDATE|REPLACE)\b/im);
  assert.doesNotMatch(sql, /ALTER TABLE (leads|campaigns|activities|tasks|lead_notes|user_settings|usage_monthly|integrations|subscriptions|billing_events)\b/i);
  for (const table of ["prospects", "prospect_notes", "prospect_activities", "growth_campaigns", "campaign_messages", "follow_up_tasks", "suppressions", "organization_usage", "auth_tokens", "audit_logs", "organization_settings"]) {
    assert.match(sql, new RegExp("CREATE TABLE IF NOT EXISTS " + table + "\\b", "i"), table);
  }
});

test("new tenant tables require organization scope and tenant-scoped indexes", () => {
  for (const table of ["prospects", "prospect_notes", "prospect_activities", "growth_campaigns", "campaign_messages", "follow_up_tasks", "suppressions", "organization_usage"]) {
    const match = sql.match(new RegExp("CREATE TABLE IF NOT EXISTS " + table + "\\s*\\(([\\s\\S]*?)\\n\\);", "i"));
    assert.ok(match, `missing table ${table}`);
    assert.match(match[1], /organization_id TEXT NOT NULL/i, table);
    assert.match(match[1], /FOREIGN KEY \(organization_id\) REFERENCES organizations\(id\) ON DELETE CASCADE/i, table);
  }
  assert.match(sql, /idx_prospects_org_created\s+ON prospects\(organization_id, created_at DESC\)/i);
  assert.match(sql, /idx_prospects_org_email_unique/i);
  assert.match(sql, /UNIQUE \(organization_id, email\)/i);
  assert.match(sql, /idx_audit_logs_org_created/i);
});

test("prospect provenance and permission columns are mandatory", () => {
  const match = sql.match(/CREATE TABLE IF NOT EXISTS prospects\s*\(([\s\S]*?)\n\);/i);
  assert.ok(match);
  for (const column of ["source TEXT NOT NULL", "source_url TEXT NOT NULL", "collected_at TEXT NOT NULL", "lawful_basis TEXT NOT NULL"]) {
    assert.ok(match[1].includes(column), column);
  }
  assert.match(match[1], /contact_permitted INTEGER NOT NULL DEFAULT 0 CHECK \(contact_permitted IN \(0, 1\)\)/i);
  assert.match(match[1], /score_factors_json TEXT/i);
});

test("content tables store no raw credentials or tokens", () => {
  assert.doesNotMatch(sql, /\b(password|secret|api_key)\s+TEXT/i);
  assert.match(sql, /token_hash TEXT NOT NULL UNIQUE/i);
  assert.doesNotMatch(sql, /\btoken\s+TEXT/i);
});

test("all migrations apply cleanly in order on a fresh SQLite database", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const files = readdirSync(join(root, "migrations")).filter((name) => name.endsWith(".sql")).sort();
  assert.deepEqual(files, [
    "0001_schema_baseline.sql", "0002_auth_sessions.sql", "0003_organizations.sql", "0004_application.sql",
    "0005_founding_offer_payments.sql", "0006_ai_workflows.sql", "0007_sales_engine.sql", "0008_prospect_discovery.sql",
    "0009_autonomous_sales.sql", "0010_email_providers.sql", "0011_scale_flow_launch.sql", "0012_general_manager.sql", "0013_outreach_controls.sql"
  ]);
  // Migration numbers are unique and ordered (no conflicting duplicate 0004/0005 files).
  assert.equal(new Set(files.map((name) => name.slice(0, 4))).size, files.length);
  for (const file of files) {
    db.exec(readFileSync(join(root, "migrations", file), "utf8"));
  }
  const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name));
  // Unified account token mechanism: only auth_tokens exists, no second token table.
  assert.ok(tables.has("auth_tokens"));
  assert.equal(tables.has("account_tokens"), false);
  for (const name of ["users", "organizations", "organization_memberships", "organization_invitations", "auth_sessions", "prospects", "growth_campaigns", "campaign_messages", "follow_up_tasks", "suppressions", "organization_usage", "auth_tokens", "audit_logs", "organization_settings", "founding_offer_payments", "billing_invoices", "ai_workflows", "ai_workflow_steps", "ai_agent_runs", "send_queue", "daily_send_totals", "inbound_emails", "unsubscribe_tokens", "discovery_runs", "discovered_prospects", "sequence_enrollments", "api_usage_events", "manager_commands"]) {
    assert.ok(tables.has(name), `missing migrated table ${name}`);
  }
  const paymentSql = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'founding_offer_payments'").get()?.sql ?? "";
  assert.match(paymentSql, /CHECK \(provider = 'polar'\)/i);
  const discoveredColumns = db.prepare("PRAGMA table_info(discovered_prospects)").all().map((row) => row.name);
  for (const column of ["source_provider", "email_verification_status", "email_verification_json", "company_size", "buying_signals_json", "buying_intent_score"]) {
    assert.ok(discoveredColumns.includes(column), column);
  }
  const userColumns = db.prepare("PRAGMA table_info(users)").all().map((row) => row.name);
  assert.ok(userColumns.includes("email_verified"));
  assert.ok(userColumns.includes("active_organization_id"));
  db.close();
});

test("migration directory has no destructive statements in any additive file (except the reviewed 0011 table rebuild)", async () => {
  const files = (await readdir(new URL("../migrations/", import.meta.url))).filter((name) => name.endsWith(".sql") && name !== "0001_schema_baseline.sql");
  for (const file of files) {
    const text = (await readFile(new URL("../migrations/" + file, import.meta.url), "utf8")).replace(/--[^\n]*/g, "");
    if (file === "0011_scale_flow_launch.sql") {
      // The only permitted destructive sequence is a lossless table rebuild
      // to replace the legacy PayPal-only CHECK constraint: copy all rows to
      // the v2 table, drop the old table, then rename v2. No row deletion or
      // in-place mutation is allowed.
      assert.doesNotMatch(text, /(?:^|;)\s*(?:TRUNCATE|DELETE|UPDATE|REPLACE)\b/im, file);
      const copyAt = text.search(/INSERT INTO founding_offer_payments_v2/i);
      const dropAt = text.search(/DROP TABLE founding_offer_payments;/i);
      assert.ok(copyAt >= 0 && dropAt > copyAt, "rows must be copied before dropping the old table");
      assert.match(text, /INSERT INTO founding_offer_payments_v2[\s\S]*?SELECT[\s\S]*?FROM founding_offer_payments;/i);
      assert.match(text, /ALTER TABLE founding_offer_payments_v2 RENAME TO founding_offer_payments;/i);
      continue;
    }
    assert.doesNotMatch(text, /(?:^|;)\s*(?:DROP|TRUNCATE|DELETE|UPDATE|REPLACE)\b/im, file);
  }
});
