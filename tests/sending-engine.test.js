import test from "node:test";
import assert from "node:assert/strict";
import { createTestEnv } from "./helpers/harness.js";
import {
  enqueueSend,
  processSendQueue,
  getDailySendCount,
  DAILY_SEND_LIMIT,
  remainingDailySends
} from "../src/sending-engine.js";
import { addSuppression } from "../src/store.js";

test("enqueueSend inserts and dedupes by idempotency key", async () => {
  const env = createTestEnv();
  const db = env.DB;
  // Need org/user for FK? send_queue FK organization_id -> organizations. Use a real org via signup? Simpler: insert org manually.
  await db.prepare("INSERT INTO users (id, email, password_hash, plan, created_at, email_verified, active_organization_id) VALUES ('u1','u1@test.com','h','starter',datetime('now'),1,'org1')").run();
  await db.prepare("INSERT INTO organizations (id, name, owner_user_id, plan, created_at, updated_at) VALUES ('org1','Org','u1','starter',datetime('now'),datetime('now'))").run();
  await db.prepare("INSERT INTO organization_settings (organization_id, updated_at, automation_paused, training_mode, auto_send_enabled, panic_stopped, auto_send_approved_at) VALUES ('org1',datetime('now'),0,0,1,0,datetime('now'))").run();
  await db.prepare("INSERT INTO organization_memberships (id, user_id, organization_id, role, status, created_at, updated_at) VALUES ('m1','u1','org1','owner','active',datetime('now'),datetime('now'))").run();

  const r1 = await enqueueSend(db, { organizationId: "org1", toEmail: "a@b.com", subject: "s", body: "b", idempotencyKey: "k1" });
  assert.equal(r1.queued, true);
  const r2 = await enqueueSend(db, { organizationId: "org1", toEmail: "a@b.com", subject: "s", body: "b", idempotencyKey: "k1" });
  assert.equal(r2.duplicate, true);
});

test("processSendQueue sends and enforces daily limit", async () => {
  const env = createTestEnv();
  const db = env.DB;
  await db.prepare("INSERT INTO users (id, email, password_hash, plan, created_at, email_verified, active_organization_id) VALUES ('u1','u1@test.com','h','starter',datetime('now'),1,'org1')").run();
  await db.prepare("INSERT INTO organizations (id, name, owner_user_id, plan, created_at, updated_at) VALUES ('org1','Org','u1','starter',datetime('now'),datetime('now'))").run();
  await db.prepare("INSERT INTO organization_settings (organization_id, updated_at, automation_paused, training_mode, auto_send_enabled, panic_stopped, auto_send_approved_at) VALUES ('org1',datetime('now'),0,0,1,0,datetime('now'))").run();
  await db.prepare("INSERT INTO organization_memberships (id, user_id, organization_id, role, status, created_at, updated_at) VALUES ('m1','u1','org1','owner','active',datetime('now'),datetime('now'))").run();
  await db.prepare("INSERT INTO prospects (id,organization_id,company,email,source,source_url,collected_at,lawful_basis,contact_permitted,status,created_by_user_id,created_at,updated_at,email_verification_status) VALUES ('p2','org1','Example Co','a@b.com','public directory','https://example.com/contact',datetime('now'),'Consent',1,'qualified','u1',datetime('now'),datetime('now'),'valid')").run();

  // Fill daily total to limit-1
  await db.prepare("INSERT INTO daily_send_totals (day, count, updated_at) VALUES (date('now'), ?, datetime('now'))").bind(DAILY_SEND_LIMIT - 1).run();

  await enqueueSend(db, { organizationId: "org1", prospectId: "p2", toEmail: "a@b.com", subject: "s", body: "b", idempotencyKey: "k2" });
  const summary = await processSendQueue(env, db);
  assert.equal(summary.sent, 1);
  const count = await getDailySendCount(db);
  assert.equal(count, DAILY_SEND_LIMIT);
});

test("processSendQueue skips suppressed recipients", async () => {
  const env = createTestEnv();
  const db = env.DB;
  await db.prepare("INSERT INTO users (id, email, password_hash, plan, created_at, email_verified, active_organization_id) VALUES ('u1','u1@test.com','h','starter',datetime('now'),1,'org1')").run();
  await db.prepare("INSERT INTO organizations (id, name, owner_user_id, plan, created_at, updated_at) VALUES ('org1','Org','u1','starter',datetime('now'),datetime('now'))").run();
  await db.prepare("INSERT INTO organization_settings (organization_id, updated_at, automation_paused, training_mode, auto_send_enabled, panic_stopped, auto_send_approved_at) VALUES ('org1',datetime('now'),0,0,1,0,datetime('now'))").run();
  await db.prepare("INSERT INTO organization_memberships (id, user_id, organization_id, role, status, created_at, updated_at) VALUES ('m1','u1','org1','owner','active',datetime('now'),datetime('now'))").run();
  await addSuppression(db, { organizationId: "org1", email: "blocked@b.com", reason: "test" });
  await enqueueSend(db, { organizationId: "org1", toEmail: "blocked@b.com", subject: "s", body: "b", idempotencyKey: "k3" });
  const summary = await processSendQueue(env, db);
  assert.equal(summary.skipped, 1);
  assert.equal(summary.sent, 0);
});

test("processSendQueue holds sends when workspace is in training mode", async () => {
  const env = createTestEnv();
  const db = env.DB;
  await db.prepare("INSERT INTO users (id, email, password_hash, plan, created_at, email_verified, active_organization_id) VALUES ('u1','u1@test.com','h','starter',datetime('now'),1,'org1')").run();
  await db.prepare("INSERT INTO organizations (id, name, owner_user_id, plan, created_at, updated_at) VALUES ('org1','Org','u1','starter',datetime('now'),datetime('now'))").run();
  await db.prepare("INSERT INTO organization_settings (organization_id, updated_at, automation_paused, training_mode, auto_send_enabled, panic_stopped, auto_send_approved_at) VALUES ('org1',datetime('now'),0,1,1,0,datetime('now'))").run();
  await db.prepare("INSERT INTO prospects (id,organization_id,company,email,source,source_url,collected_at,lawful_basis,contact_permitted,status,created_by_user_id,created_at,updated_at,email_verification_status) VALUES ('p3','org1','Example Co','a@b.com','public directory','https://example.com/contact',datetime('now'),'Consent',1,'qualified','u1',datetime('now'),datetime('now'),'valid')").run();
  await enqueueSend(db, { organizationId: "org1", prospectId: "p3", toEmail: "a@b.com", subject: "s", body: "b", idempotencyKey: "training" });
  const summary = await processSendQueue(env, db);
  assert.equal(summary.sent, 0);
  const row = await db.prepare("SELECT status,error FROM send_queue WHERE idempotency_key='training'").first();
  assert.equal(row.status, "held_for_review");
  assert.equal(row.error, "workspace_sending_not_approved");
});

test("processSendQueue holds prospect emails without genuine contact permission", async () => {
  const env = createTestEnv();
  const db = env.DB;
  await db.prepare("INSERT INTO users (id, email, password_hash, plan, created_at, email_verified, active_organization_id) VALUES ('u1','u1@test.com','h','starter',datetime('now'),1,'org1')").run();
  await db.prepare("INSERT INTO organizations (id, name, owner_user_id, plan, created_at, updated_at) VALUES ('org1','Org','u1','starter',datetime('now'),datetime('now'))").run();
  await db.prepare("INSERT INTO organization_settings (organization_id, updated_at, automation_paused, training_mode, auto_send_enabled, panic_stopped, auto_send_approved_at) VALUES ('org1',datetime('now'),0,0,1,0,datetime('now'))").run();
  await db.prepare("INSERT INTO prospects (id,organization_id,company,email,source,source_url,collected_at,lawful_basis,contact_permitted,status,created_by_user_id,created_at,updated_at,email_verification_status) VALUES ('p1','org1','Example Co','person@example.com','public directory','https://example.com/contact',datetime('now'),'Publicly published business contact data; research only, contact not yet permitted',1,'qualified','u1',datetime('now'),datetime('now'),'valid')").run();
  await enqueueSend(db, { organizationId: "org1", prospectId: "p1", toEmail: "person@example.com", subject: "s", body: "b", idempotencyKey: "no-permission" });
  const summary = await processSendQueue(env, db);
  assert.equal(summary.sent, 0);
  const row = await db.prepare("SELECT status,error FROM send_queue WHERE idempotency_key='no-permission'").first();
  assert.equal(row.status, "queued");
  assert.equal(row.error, "lawful_basis_missing");
});
