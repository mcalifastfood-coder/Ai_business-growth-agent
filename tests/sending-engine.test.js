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
  await db.prepare("INSERT INTO organization_memberships (id, user_id, organization_id, role, status, created_at, updated_at) VALUES ('m1','u1','org1','owner','active',datetime('now'),datetime('now'))").run();

  // Fill daily total to limit-1
  await db.prepare("INSERT INTO daily_send_totals (day, count, updated_at) VALUES (date('now'), ?, datetime('now'))").bind(DAILY_SEND_LIMIT - 1).run();

  await enqueueSend(db, { organizationId: "org1", toEmail: "a@b.com", subject: "s", body: "b", idempotencyKey: "k2" });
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
  await db.prepare("INSERT INTO organization_memberships (id, user_id, organization_id, role, status, created_at, updated_at) VALUES ('m1','u1','org1','owner','active',datetime('now'),datetime('now'))").run();
  await addSuppression(db, { organizationId: "org1", email: "blocked@b.com", reason: "test" });
  await enqueueSend(db, { organizationId: "org1", toEmail: "blocked@b.com", subject: "s", body: "b", idempotencyKey: "k3" });
  const summary = await processSendQueue(env, db);
  assert.equal(summary.skipped, 1);
  assert.equal(summary.sent, 0);
});