import test from "node:test";
import assert from "node:assert/strict";
import { issueAccountToken, consumeAccountToken } from "../src/account-token-store.js";

function fakeDb({ row = null, success = true } = {}) {
  const calls = [];
  return { calls, prepare(sql) { return { bind(...args) { calls.push({ sql, args }); return {
    async run() { return { success }; }, async first() { return row; }
  }; } }; } };
}

test("issue persists only a token digest and returns the raw token once", async () => {
  const db = fakeDb();
  const issued = await issueAccountToken(db, { userId: "user-1", purpose: "email_verification", now: 1797876000000, ttlSeconds: 900 });
  assert.match(issued.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(issued.purpose, "email_verification");
  assert.equal(db.calls.length, 1);
  assert.match(db.calls[0].sql, /INSERT INTO account_tokens/);
  assert.equal(db.calls[0].args[1], "user-1");
  assert.equal(db.calls[0].args[2], "email_verification");
  assert.notEqual(db.calls[0].args[3], issued.token);
  assert.equal(db.calls[0].args[5], issued.expiresAt);
});

test("issue rejects invalid identity, purpose, and lifetime before writing", async () => {
  const db = fakeDb();
  await assert.rejects(issueAccountToken(db, { userId: "../bad", purpose: "password_reset" }), /invalid_user_id/);
  await assert.rejects(issueAccountToken(db, { userId: "user-1", purpose: "admin_login" }), /invalid_account_token_purpose/);
  await assert.rejects(issueAccountToken(db, { userId: "user-1", purpose: "password_reset", ttlSeconds: 30 }), /invalid_account_token_lifetime/);
  assert.equal(db.calls.length, 0);
});

test("consume uses one atomic conditional update", async () => {
  const db = fakeDb({ row: { user_id: "user-1", purpose: "password_reset", expires_at: "2027-01-01T00:00:00.000Z" } });
  const result = await consumeAccountToken(db, { token: "A".repeat(43), purpose: "password_reset", now: 1797876000000 });
  assert.equal(result.userId, "user-1");
  assert.match(db.calls[0].sql, /UPDATE account_tokens/);
  assert.match(db.calls[0].sql, /consumed_at IS NULL/);
  assert.match(db.calls[0].sql, /expires_at > \?/);
  assert.match(db.calls[0].sql, /RETURNING user_id, purpose, expires_at/);
});

test("consume returns null for unknown, expired, reused, or wrong-purpose tokens", async () => {
  const db = fakeDb();
  const result = await consumeAccountToken(db, { token: "B".repeat(43), purpose: "email_verification", now: 1797876000000 });
  assert.equal(result, null);
});

test("consume rejects malformed token without database access", async () => {
  const db = fakeDb();
  await assert.rejects(consumeAccountToken(db, { token: "not-a-token", purpose: "password_reset" }), /invalid_account_token/);
  assert.equal(db.calls.length, 0);
});

test("schema enforces allowed purposes, unique hashes, expiry and user ownership", async () => {
  const { readFile } = await import("node:fs/promises");
  const sql = await readFile(new URL("../migrations/0005_account_tokens.sql", import.meta.url), "utf8");
  assert.ok(sql.includes("purpose IN (" + String.fromCharCode(39) + "email_verification" + String.fromCharCode(39) + ", " + String.fromCharCode(39) + "password_reset" + String.fromCharCode(39) + ")"));
  assert.match(sql, /token_hash TEXT NOT NULL UNIQUE/);
  assert.match(sql, /expires_at TEXT NOT NULL/);
  assert.ok(sql.includes("FOREIGN KEY (user_id) REFERENCES users(id)"));
});
