import test from "node:test";
import assert from "node:assert/strict";
import { createTestEnv } from "./helpers/harness.js";
import { evaluateSafetyGate, assertSafetyGate, checkContactEligibility } from "../src/safety-gate.js";

// Default: provider connectivity checks succeed (200) so gate tests focus on
// policy controls. Individual tests may override globalThis.fetch.
const __origFetch = globalThis.fetch;
globalThis.fetch = async () => new Response("{}", { status: 200 });

async function setupOrg(db) {
  await db.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,plan,created_at,email_verified,active_organization_id) VALUES ('u1','u1@test.com','h','starter',datetime('now'),1,'org1')").run();
  await db.prepare("INSERT OR IGNORE INTO organizations (id,name,owner_user_id,plan,created_at,updated_at) VALUES ('org1','O','u1','starter',datetime('now'),datetime('now'))").run();
  await db.prepare("INSERT OR REPLACE INTO organization_settings (organization_id, automation_paused, panic_stopped, updated_at) VALUES ('org1',0,0,datetime('now'))").run();
}

test("safety gate blocks when platform controls unavailable", async () => {
  const env = createTestEnv();
  // remove KV to force unavailable
  delete env.KV;
  const r = await evaluateSafetyGate(env, env.DB, { organizationId: "org1" });
  assert.equal(r.allowed, false);
  assert.equal(r.reason, "platform_controls_unavailable");
});

test("safety gate blocks when provider not configured", async () => {
  const env = createTestEnv({ EMAIL_PROVIDER: "resend", OUTREACH_ENABLED: "true" });
  const r = await evaluateSafetyGate(env, env.DB, { organizationId: "org1" });
  assert.equal(r.allowed, false);
  assert.equal(r.reason, "email_not_configured");
});

test("safety gate blocks when org paused", async () => {
  const env = createTestEnv({ EMAIL_PROVIDER: "resend", EMAIL_API_KEY: "k", EMAIL_FROM: "a@b.com", OUTREACH_ENABLED: "true" });
  await setupOrg(env.DB);
  await env.DB.prepare("UPDATE organization_settings SET automation_paused = 1, updated_at = datetime('now') WHERE organization_id = 'org1'").run();
  const r = await evaluateSafetyGate(env, env.DB, { organizationId: "org1" });
  assert.equal(r.allowed, false);
  assert.equal(r.reason, "workspace_paused");
});

test("safety gate blocks when panic stopped", async () => {
  const env = createTestEnv({ EMAIL_PROVIDER: "resend", EMAIL_API_KEY: "k", EMAIL_FROM: "a@b.com", OUTREACH_ENABLED: "true" });
  await setupOrg(env.DB);
  await env.DB.prepare("UPDATE organization_settings SET panic_stopped = 1, updated_at = datetime('now') WHERE organization_id = 'org1'").run();
  const r = await evaluateSafetyGate(env, env.DB, { organizationId: "org1" });
  assert.equal(r.allowed, false);
  assert.equal(r.reason, "panic_stopped");
});

test("safety gate blocks when org settings read fails (fail closed)", async () => {
  const env = createTestEnv({ EMAIL_PROVIDER: "resend", EMAIL_API_KEY: "k", EMAIL_FROM: "a@b.com", OUTREACH_ENABLED: "true" });
  // Force getOrgSettings to throw by passing a db without prepare? Use a broken db wrapper.
  const brokenDb = { prepare() { throw new Error("db_down"); } };
  const r = await evaluateSafetyGate(env, brokenDb, { organizationId: "org1" });
  assert.equal(r.allowed, false);
});

test("safety gate blocks suppressed recipient", async () => {
  const env = createTestEnv({ EMAIL_PROVIDER: "resend", EMAIL_API_KEY: "k", EMAIL_FROM: "a@b.com", OUTREACH_ENABLED: "true" });
  await setupOrg(env.DB);
  const { addSuppression } = await import("../src/store.js");
  await addSuppression(env.DB, { organizationId: "org1", email: "blocked@b.com", reason: "test" });
  const r = await evaluateSafetyGate(env, env.DB, { organizationId: "org1", recipientEmail: "blocked@b.com" });
  assert.equal(r.allowed, false);
  assert.equal(r.reason, "contact_suppressed");
});

test("assertSafetyGate throws on blocked", async () => {
  const env = createTestEnv({ EMAIL_PROVIDER: "resend", OUTREACH_ENABLED: "true" });
  await assert.rejects(() => assertSafetyGate(env, env.DB, { organizationId: "org1" }), /email_not_configured/);
});

test("checkContactEligibility blocks suppressed", async () => {
  const env = createTestEnv();
  await setupOrg(env.DB);
  const { addSuppression } = await import("../src/store.js");
  await addSuppression(env.DB, { organizationId: "org1", email: "x@y.com", reason: "test" });
  const r = await checkContactEligibility(env.DB, "org1", "x@y.com");
  assert.equal(r.allowed, false);
  assert.equal(r.reason, "contact_suppressed");
});

test("checkContactEligibility fail closed on db error", async () => {
  const brokenDb = { prepare() { throw new Error("db_down"); } };
  const r = await checkContactEligibility(brokenDb, "org1", "x@y.com");
  assert.equal(r.allowed, false);
});
