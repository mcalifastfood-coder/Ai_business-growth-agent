import test from "node:test";
import assert from "node:assert/strict";
import { createTestEnv } from "./helpers/harness.js";
import { evaluateSafetyGate, checkContactEligibility } from "../src/safety-gate.js";
import { checkProviderConnection } from "../src/email-providers/index.js";

async function setupOrg(db) {
  await db.prepare("INSERT OR IGNORE INTO users (id,email,password_hash,plan,created_at,email_verified,active_organization_id) VALUES ('u1','u1@test.com','h','starter',datetime('now'),1,'org1')").run();
  await db.prepare("INSERT OR IGNORE INTO organizations (id,name,owner_user_id,plan,created_at,updated_at) VALUES ('org1','O','u1','starter',datetime('now'),datetime('now'))").run();
  await db.prepare("INSERT OR REPLACE INTO organization_settings (organization_id, automation_paused, panic_stopped, auto_send_enabled, auto_send_approved_at, updated_at) VALUES ('org1',0,0,1,datetime('now'),datetime('now'))").run();
}

test("checkContactEligibility blocks missing prospect", async () => {
  const env = createTestEnv({ EMAIL_PROVIDER: "resend", EMAIL_API_KEY: "k", EMAIL_FROM: "a@b.com", OUTREACH_ENABLED: "true" });
  await setupOrg(env.DB);
  const r = await checkContactEligibility(env.DB, "org1", "nobody@x.com");
  assert.equal(r.allowed, false);
  assert.equal(r.reason, "prospect_missing");
});

test("checkContactEligibility blocks lawful_basis missing", async () => {
  const env = createTestEnv({ EMAIL_PROVIDER: "resend", EMAIL_API_KEY: "k", EMAIL_FROM: "a@b.com", OUTREACH_ENABLED: "true" });
  await setupOrg(env.DB);
  await env.DB.prepare("INSERT INTO prospects (id,organization_id,company,email,source,source_url,collected_at,lawful_basis,contact_permitted,status,created_by_user_id,created_at,updated_at,email_verification_status) VALUES ('p1','org1','Co','x@y.com','src','https://x.test',datetime('now'),'research only, contact not yet permitted',1,'qualified','u1',datetime('now'),datetime('now'),'valid')").run();
  const r = await checkContactEligibility(env.DB, "org1", "x@y.com");
  assert.equal(r.allowed, false);
  assert.equal(r.reason, "lawful_basis_missing");
});

test("checkContactEligibility blocks unverified email", async () => {
  const env = createTestEnv({ EMAIL_PROVIDER: "resend", EMAIL_API_KEY: "k", EMAIL_FROM: "a@b.com", OUTREACH_ENABLED: "true" });
  await setupOrg(env.DB);
  await env.DB.prepare("INSERT INTO prospects (id,organization_id,company,email,source,source_url,collected_at,lawful_basis,contact_permitted,status,created_by_user_id,created_at,updated_at,email_verification_status) VALUES ('p2','org1','Co','x2@y.com','src','https://x.test',datetime('now'),'Consent',1,'qualified','u1',datetime('now'),datetime('now'),'pending')").run();
  const r = await checkContactEligibility(env.DB, "org1", "x2@y.com");
  assert.equal(r.allowed, false);
  assert.equal(r.reason, "email_not_verified");
});

test("checkContactEligibility blocks suppressed", async () => {
  const env = createTestEnv({ EMAIL_PROVIDER: "resend", EMAIL_API_KEY: "k", EMAIL_FROM: "a@b.com", OUTREACH_ENABLED: "true" });
  await setupOrg(env.DB);
  await env.DB.prepare("INSERT INTO prospects (id,organization_id,company,email,source,source_url,collected_at,lawful_basis,contact_permitted,status,created_by_user_id,created_at,updated_at,email_verification_status) VALUES ('p3','org1','Co','x3@y.com','src','https://x.test',datetime('now'),'Consent',1,'qualified','u1',datetime('now'),datetime('now'),'valid')").run();
  const { addSuppression } = await import("../src/store.js");
  await addSuppression(env.DB, { organizationId: "org1", email: "x3@y.com", reason: "test" });
  const r = await checkContactEligibility(env.DB, "org1", "x3@y.com");
  assert.equal(r.allowed, false);
  assert.equal(r.reason, "contact_suppressed");
});

test("evaluateSafetyGate blocks when provider connection fails", async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("{}", { status: 401 });
  const env = createTestEnv({ EMAIL_PROVIDER: "resend", EMAIL_API_KEY: "k", EMAIL_FROM: "a@b.com", OUTREACH_ENABLED: "true" });
  await setupOrg(env.DB);
  const r = await evaluateSafetyGate(env, env.DB, { organizationId: "org1" });
  assert.equal(r.allowed, false);
  assert.equal(r.reason, "no_healthy_provider");
  globalThis.fetch = origFetch;
});

test("MailerSend connection check returns connected on 200", async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("{}", { status: 200 });
  const env = createTestEnv({ MAILERSEND_API_KEY: "k", MAILERSEND_FROM: "a@b.com" });
  const r = await checkProviderConnection(env, "mailersend");
  assert.equal(r.ok, true);
  assert.equal(r.status, "connected");
  globalThis.fetch = origFetch;
});

test("MailerSend connection check fails on 401", async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("{}", { status: 401 });
  const env = createTestEnv({ MAILERSEND_API_KEY: "k", MAILERSEND_FROM: "a@b.com" });
  const r = await checkProviderConnection(env, "mailersend");
  assert.equal(r.ok, false);
  assert.equal(r.status, "http_401");
  globalThis.fetch = origFetch;
});

test("MailerSend connection check fails when key missing", async () => {
  const env = createTestEnv({});
  const r = await checkProviderConnection(env, "mailersend");
  assert.equal(r.ok, false);
  assert.equal(r.status, "not_configured");
});