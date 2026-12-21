import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { issueAccountToken, consumeAccountToken, revokeAccountTokens } from "../src/account-token-store.js";
import { createTestEnv } from "./helpers/harness.js";

async function userIn(env) {
  const now = new Date().toISOString();
  await env.DB.prepare("INSERT INTO users (id, email, password_hash, plan, created_at, email_verified, active_organization_id) VALUES ('usr_token1', 'tokens@test-mail.invalid', 'x', 'free', ?, 0, NULL)").bind(now).run();
}

test("issue persists only a SHA-256 digest in the unified auth_tokens table and returns the raw token once", async () => {
  const env = createTestEnv();
  await userIn(env);
  const issued = await issueAccountToken(env.DB, { userId: "usr_token1", purpose: "verify_email", now: 1797876000000, ttlSeconds: 900 });
  assert.match(issued.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(issued.purpose, "verify_email");
  const row = await env.DB.prepare("SELECT user_id, purpose, token_hash, consumed_at, expires_at FROM auth_tokens WHERE user_id = 'usr_token1'").first();
  assert.equal(row.purpose, "verify_email");
  assert.equal(row.consumed_at, null);
  assert.notEqual(row.token_hash, issued.token);
  assert.equal(row.token_hash.length, 64);
  assert.equal(row.expires_at, issued.expiresAt);
});

test("issue rejects invalid identity, purpose, and lifetime before writing", async () => {
  const env = createTestEnv();
  await userIn(env);
  await assert.rejects(issueAccountToken(env.DB, { userId: "../bad", purpose: "reset_password" }), /invalid_user_id/);
  await assert.rejects(issueAccountToken(env.DB, { userId: "usr_token1", purpose: "admin_login" }), /invalid_account_token_purpose/);
  await assert.rejects(issueAccountToken(env.DB, { userId: "usr_token1", purpose: "reset_password", ttlSeconds: 30 }), /invalid_account_token_lifetime/);
  const count = await env.DB.prepare("SELECT COUNT(*) AS total FROM auth_tokens").first();
  assert.equal(Number(count.total), 0);
});

test("consume atomically marks a single unexpired token and rejects reuse, wrong purpose, and expiry", async () => {
  const env = createTestEnv();
  await userIn(env);
  const issued = await issueAccountToken(env.DB, { userId: "usr_token1", purpose: "reset_password", now: 1797876000000, ttlSeconds: 900 });
  const wrongPurpose = await consumeAccountToken(env.DB, { token: issued.token, purpose: "verify_email", now: 1797876100000 });
  assert.equal(wrongPurpose, null);
  const expired = await consumeAccountToken(env.DB, { token: issued.token, purpose: "reset_password", now: 1797877000000 });
  assert.equal(expired, null);
  const consumed = await consumeAccountToken(env.DB, { token: issued.token, purpose: "reset_password", now: 1797876100000 });
  assert.equal(consumed.userId, "usr_token1");
  assert.equal(consumed.purpose, "reset_password");
  const replay = await consumeAccountToken(env.DB, { token: issued.token, purpose: "reset_password", now: 1797876200000 });
  assert.equal(replay, null);
  const row = await env.DB.prepare("SELECT consumed_at FROM auth_tokens WHERE user_id = 'usr_token1'").first();
  assert.ok(row.consumed_at);
});

test("revokeAccountTokens invalidates outstanding tokens for one purpose only", async () => {
  const env = createTestEnv();
  await userIn(env);
  const verify = await issueAccountToken(env.DB, { userId: "usr_token1", purpose: "verify_email", now: 1797876000000, ttlSeconds: 900 });
  const reset = await issueAccountToken(env.DB, { userId: "usr_token1", purpose: "reset_password", now: 1797876000000, ttlSeconds: 900 });
  await revokeAccountTokens(env.DB, { userId: "usr_token1", purpose: "verify_email", now: 1797876100000 });
  assert.equal(await consumeAccountToken(env.DB, { token: verify.token, purpose: "verify_email", now: 1797876200000 }), null);
  assert.equal((await consumeAccountToken(env.DB, { token: reset.token, purpose: "reset_password", now: 1797876200000 })).userId, "usr_token1");
});

test("consume rejects malformed token without database access", async () => {
  const calls = [];
  const db = { prepare(sql) { calls.push(sql); return { bind() { return { async first() { return null; } }; } }; } };
  await assert.rejects(consumeAccountToken(db, { token: "not-a-token", purpose: "reset_password" }), /invalid_account_token/);
  assert.equal(calls.length, 0);
});

test("single auth_tokens schema enforces allowed purposes, unique hashes, expiry and user ownership", async () => {
  const sql = await readFile(new URL("../migrations/0004_application.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS auth_tokens/);
  assert.match(sql, /purpose TEXT NOT NULL CHECK \(purpose IN \('verify_email', 'reset_password'\)\)/);
  assert.match(sql, /token_hash TEXT NOT NULL UNIQUE/);
  assert.match(sql, /expires_at TEXT NOT NULL/);
  assert.match(sql, /FOREIGN KEY \(user_id\) REFERENCES users\(id\) ON DELETE CASCADE/);
  const other = await readFile(new URL("../migrations/0005_founding_offer_payments.sql", import.meta.url), "utf8");
  assert.doesNotMatch(other, /CREATE TABLE[^;]*tokens/i);
});
