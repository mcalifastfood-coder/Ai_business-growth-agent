import test from "node:test";
import assert from "node:assert/strict";
import { persistSession, findActiveSession, revokeSession } from "../src/session-store.js";

const now = 1_800_000_000_000;
const base = { id: "record-1", userId: "user-1", sessionId: "session_identifier_123", createdAt: now, expiresAt: now + 3600_000 };

function fakeDb({ first = null, changes = 1, success = true } = {}) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async run() { calls.push({ sql, values }); return { success, meta: { changes } }; },
            async first() { calls.push({ sql, values }); return first; }
          };
        }
      };
    }
  };
}

test("persists only a session ID digest and bounded record metadata", async () => {
  const db = fakeDb();
  const result = await persistSession(db, base);
  assert.equal(result.persisted, true);
  assert.match(db.calls[0].sql, /^INSERT INTO auth_sessions/);
  assert.equal(db.calls[0].values[1], base.userId);
  assert.equal(db.calls[0].values[2].length, 64);
  assert.equal(db.calls[0].values.includes(base.sessionId), false);
});

test("rejects invalid identity and session lifetime before persistence", async () => {
  const db = fakeDb();
  await assert.rejects(persistSession(db, { ...base, userId: "../other" }), /invalid_user_id/);
  await assert.rejects(persistSession(db, { ...base, expiresAt: now }), /invalid_session_lifetime/);
  assert.equal(db.calls.length, 0);
});

test("finds only active unexpired session scoped to user and digest", async () => {
  const row = { id: "record-1", user_id: "user-1", created_at: new Date(now).toISOString(), expires_at: new Date(now + 3600_000).toISOString(), revoked_at: null };
  const db = fakeDb({ first: row });
  const found = await findActiveSession(db, { userId: "user-1", sessionId: base.sessionId, now });
  assert.equal(found.active, true);
  assert.match(db.calls[0].sql, /user_id = \? AND session_id_hash = \? AND revoked_at IS NULL AND expires_at > \?/);
  assert.equal(db.calls[0].values[0], "user-1");
});

test("fails closed for missing or revoked session and invalid user", async () => {
  assert.equal(await findActiveSession(fakeDb(), { userId: "user-1", sessionId: base.sessionId, now }), null);
  const revokedDb = fakeDb({ first: { id: "x", user_id: "user-1", revoked_at: "2026-12-21T00:00:00.000Z" } });
  assert.equal(await findActiveSession(revokedDb, { userId: "user-1", sessionId: base.sessionId, now }), null);
  assert.equal(await findActiveSession(fakeDb(), { userId: "../x", sessionId: base.sessionId, now }), null);
});

test("revokes a session only within its owning user scope", async () => {
  const db = fakeDb({ changes: 1 });
  const result = await revokeSession(db, { userId: "user-1", sessionId: base.sessionId, revokedAt: now });
  assert.equal(result.revoked, true);
  assert.match(db.calls[0].sql, /WHERE user_id = \? AND session_id_hash = \? AND revoked_at IS NULL/);
  assert.equal(db.calls[0].values[1], "user-1");
  assert.equal(db.calls[0].values.includes(base.sessionId), false);
});

test("reports an already-revoked or unknown session without claiming success", async () => {
  const result = await revokeSession(fakeDb({ changes: 0 }), { userId: "user-1", sessionId: base.sessionId, revokedAt: now });
  assert.equal(result.revoked, false);
});
