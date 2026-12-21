import test from "node:test";
import assert from "node:assert/strict";
import { hashPassword, verifyPassword, issueSessionToken, verifySessionToken } from "../src/auth-crypto.js";

const secret = "test-only-session-signing-key-with-32-bytes-minimum";
const now = 1_800_000_000_000;

test("password hashing uses unique salted PBKDF2 hashes", async () => {
  const a = await hashPassword("correct horse battery staple");
  const b = await hashPassword("correct horse battery staple");
  assert.notEqual(a, b);
  assert.equal(await verifyPassword("correct horse battery staple", a), true);
  assert.equal(await verifyPassword("wrong password", a), false);
});

test("password hashing keeps every PBKDF2 call within the Workers 100k iteration cap", async () => {
  const original = crypto.subtle.deriveBits;
  const seen = [];
  crypto.subtle.deriveBits = function patched(params, ...args) {
    seen.push(params.iterations);
    if (params.iterations > 100_000) throw new Error("iteration_cap_exceeded");
    return original.call(this, params, ...args);
  };
  try {
    const hash = await hashPassword("correct horse battery staple");
    assert.match(hash, /^pbkdf2-sha256\$600000\$/);
    assert.equal(await verifyPassword("correct horse battery staple", hash), true);
    assert.ok(seen.length >= 12, "six rounds for hash plus six for verify");
    assert.equal(seen.every((iterations) => iterations === 100_000), true);
  } finally {
    crypto.subtle.deriveBits = original;
  }
});

test("password hashing rejects weak or oversized input", async () => {
  await assert.rejects(hashPassword("short"), /invalid_password_length/);
  assert.equal(await verifyPassword("anything", "plaintext"), false);
  assert.equal(await verifyPassword("anything", "pbkdf2-sha256$1$abc$def"), false);
});

test("issues and verifies a signed session with bounded claims", async () => {
  const token = await issueSessionToken({ userId: "user-1", sessionId: "session_identifier_123", secret, now });
  const claims = await verifySessionToken(token, secret, { now });
  assert.equal(claims.verified, true);
  assert.equal(claims.userId, "user-1");
  assert.equal(claims.sessionId, "session_identifier_123");
});

test("rejects tampered, expired, and wrong-key sessions", async () => {
  const token = await issueSessionToken({ userId: "user-1", sessionId: "session_identifier_123", secret, now, ttlSeconds: 600 });
  assert.equal(await verifySessionToken(token + "x", secret, { now }), null);
  assert.equal(await verifySessionToken(token, "another-dedicated-signing-key-32bytes", { now }), null);
  assert.equal(await verifySessionToken(token, secret, { now: now + 601_000 }), null);
});

test("rejects invalid identity, session identifiers, key, and lifetime", async () => {
  await assert.rejects(issueSessionToken({ userId: "../root", sessionId: "session_identifier_123", secret, now }), /invalid_user_id/);
  await assert.rejects(issueSessionToken({ userId: "user-1", sessionId: "short", secret, now }), /invalid_session_id/);
  await assert.rejects(issueSessionToken({ userId: "user-1", sessionId: "session_identifier_123", secret: "short", now }), /session_signing_key_too_short/);
  await assert.rejects(issueSessionToken({ userId: "user-1", sessionId: "session_identifier_123", secret, now, ttlSeconds: 99999999 }), /invalid_session_ttl/);
});
