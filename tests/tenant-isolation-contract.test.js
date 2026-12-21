import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const contract = await readFile(new URL("../docs/TENANT_ISOLATION_CONTRACT.md", import.meta.url), "utf8");
const hardening = await readFile(new URL("../docs/D1_SCHEMA_HARDENING_PLAN.md", import.meta.url), "utf8");
const auth = await readFile(new URL("../docs/AUTHENTICATION_ARCHITECTURE.md", import.meta.url), "utf8");

test("tenant contract requires server-derived identity and SQL-level ownership", () => {
  assert.match(contract, /Resolve the authenticated user on the server/i);
  assert.match(contract, /WHERE id = \? AND user_id = \?/);
  assert.match(contract, /Never accept `user_id`/i);
  assert.match(contract, /generic not-found response/i);
});

test("tenant contract covers child records and asynchronous work", () => {
  for (const phrase of ["Activities and notes", "Tasks", "exports", "background jobs", "webhook-triggered work"]) {
    assert.ok(contract.includes(phrase), `Missing ownership coverage: ${phrase}`);
  }
  assert.match(contract, /parent lead ownership/i);
});

test("release gates require cross-tenant denial and webhook idempotency", () => {
  assert.match(contract, /User A cannot list, read, update, delete, export, or count User B's records/);
  assert.match(contract, /Webhook retries are idempotent/);
  assert.match(contract, /two test users/i);
});

test("schema and authentication prerequisites remain explicit before customer access", () => {
  assert.match(hardening, /nullable `user_id`/i);
  assert.match(hardening, /backup/i);
  assert.match(hardening, /Do not assign orphaned rows to an arbitrary user or the admin/i);
  assert.match(auth, /HttpOnly/i);
  assert.match(auth, /CSRF/i);
  assert.match(auth, /rate limit/i);
});

test("live D1 audit records ownership index and relationship gaps", () => {
  assert.match(hardening, /\`activities\` has only its primary-key index/i);
  assert.match(hardening, /No declared foreign keys were found/i);
  assert.match(hardening, /zero-row orphan audit does not replace constraints/i);
});
