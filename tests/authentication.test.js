import test from "node:test";
import assert from "node:assert/strict";
import { issueSessionToken } from "../src/auth-crypto.js";
import { serializeSessionCookie } from "../src/session-cookie.js";
import { authenticateRequest } from "../src/authentication.js";

const secret = "test-only-session-signing-key-with-32-bytes-minimum";
const now = 1_800_000_000_000;
const userId = "user-1";
const sessionId = "session_identifier_123";
const expiresAt = now + 3600_000;

function sessionDb({ row = { id: "record-1", user_id: userId, created_at: new Date(now).toISOString(), expires_at: new Date(expiresAt).toISOString(), revoked_at: null }, throwOnRead = false } = {}) {
  return {
    prepare(sql) {
      return { bind() { return { async first() { if (throwOnRead) throw new Error("db unavailable"); return row; } }; } };
    }
  };
}

async function requestFor({ token, cookie = true } = {}) {
  const signed = token ?? await issueSessionToken({ userId, sessionId, secret, now, ttlSeconds: 3600 });
  return new Request("https://app.example.com/api/private", {
    headers: cookie ? { cookie: serializeSessionCookie(signed) } : {}
  });
}

const membership = { userId, tenantId: "tenant-1", role: "owner", status: "active" };

test("authenticates only after token, active D1 session, and membership all pass", async () => {
  const request = await requestFor();
  const result = await authenticateRequest(request, {
    db: sessionDb(),
    sessionSigningKey: secret,
    resolveMembership: async (id) => id === userId ? membership : null,
    now
  });
  assert.equal(result.authenticated, true);
  assert.equal(result.principal.userId, userId);
  assert.equal(result.principal.tenantId, "tenant-1");
  assert.equal(result.session.id, "record-1");
});

test("rejects missing or invalid session cookie without membership lookup", async () => {
  let calls = 0;
  const resolveMembership = async () => { calls += 1; return membership; };
  const missing = await authenticateRequest(await requestFor({ cookie: false }), { db: sessionDb(), sessionSigningKey: secret, resolveMembership, now });
  assert.equal(missing.reason, "missing_session");
  const bad = await authenticateRequest(new Request("https://app.example.com", { headers: { cookie: "__Host-sid=bad" } }), { db: sessionDb(), sessionSigningKey: secret, resolveMembership, now });
  assert.equal(bad.reason, "missing_session");
  assert.equal(calls, 0);
});

test("rejects revoked, missing, expired, and mismatched stored sessions", async () => {
  const request = await requestFor();
  const revoked = await authenticateRequest(request, { db: sessionDb({ row: { id: "x", user_id: userId, expires_at: new Date(expiresAt).toISOString(), revoked_at: "2026-01-01T00:00:00.000Z" } }), sessionSigningKey: secret, resolveMembership: async () => membership, now });
  assert.equal(revoked.reason, "inactive_session");
  const mismatched = await authenticateRequest(request, { db: sessionDb({ row: { id: "x", user_id: userId, expires_at: new Date(expiresAt + 1000).toISOString(), revoked_at: null } }), sessionSigningKey: secret, resolveMembership: async () => membership, now });
  assert.equal(mismatched.reason, "session_claim_mismatch");
});

test("fails closed when D1 or membership lookup fails", async () => {
  const request = await requestFor();
  const dbFailure = await authenticateRequest(request, { db: sessionDb({ throwOnRead: true }), sessionSigningKey: secret, resolveMembership: async () => membership, now });
  assert.equal(dbFailure.reason, "session_store_unavailable");
  const membershipFailure = await authenticateRequest(request, { db: sessionDb(), sessionSigningKey: secret, resolveMembership: async () => { throw new Error("failed"); }, now });
  assert.equal(membershipFailure.reason, "membership_lookup_failed");
});

test("rejects absent or inactive tenant membership", async () => {
  const request = await requestFor();
  const result = await authenticateRequest(request, { db: sessionDb(), sessionSigningKey: secret, resolveMembership: async () => ({ ...membership, status: "suspended" }), now });
  assert.equal(result.authenticated, false);
  assert.equal(result.reason, "invalid_membership");
});
