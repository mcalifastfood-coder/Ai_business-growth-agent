import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createTestEnv, TestClient, PASSWORD, uniqueEmail } from "./helpers/harness.js";
import { issueSessionToken } from "../src/auth-crypto.js";

const worker = await readFile(new URL("../src/index.js", import.meta.url), "utf8");

const PROTECTED_ROUTES = [
  ["GET", "/api/me"], ["GET", "/api/workspace"], ["PATCH", "/api/workspace"], ["POST", "/api/workspace/switch"],
  ["PATCH", "/api/workspace/settings"], ["POST", "/api/workspace/automation"], ["GET", "/api/workspace/members"],
  ["PATCH", "/api/workspace/members/usr_123"], ["GET", "/api/workspace/invitations"], ["POST", "/api/workspace/invitations"],
  ["POST", "/api/workspace/invitations/inv_123/revoke"], ["POST", "/api/account/export"], ["POST", "/api/account/delete"],
  ["POST", "/api/invitations/accept"], ["GET", "/api/overview"], ["GET", "/api/leads"], ["POST", "/api/leads"],
  ["POST", "/api/leads/import"], ["GET", "/api/leads/export"], ["GET", "/api/leads/prs_123"], ["PATCH", "/api/leads/prs_123"],
  ["DELETE", "/api/leads/prs_123"], ["POST", "/api/leads/prs_123/notes"], ["POST", "/api/leads/prs_123/score"],
  ["POST", "/api/leads/prs_123/suppress"], ["GET", "/api/tasks"], ["POST", "/api/tasks"], ["PATCH", "/api/tasks/tsk_123"],
  ["GET", "/api/follow-ups"], ["GET", "/api/campaigns"], ["POST", "/api/campaigns"], ["GET", "/api/campaigns/cmp_123"],
  ["POST", "/api/campaigns/cmp_123/submit"], ["POST", "/api/campaigns/cmp_123/approve"], ["POST", "/api/campaigns/cmp_123/pause"],
  ["POST", "/api/campaigns/cmp_123/resume"], ["GET", "/api/inbox"], ["POST", "/api/inbox/replies"], ["GET", "/api/reports"],
  ["GET", "/api/usage"], ["GET", "/api/integrations"]
];

test("anonymous callers are rejected on every tenant route before any data access", async () => {
  const env = createTestEnv();
  const anonymous = new TestClient(env, { ip: "203.0.113.150" });
  await anonymous.primeCsrf();
  for (const [method, path] of PROTECTED_ROUTES) {
    const result = await anonymous.api(method, path, ["GET", "HEAD"].includes(method) ? {} : { body: {} });
    assert.equal(result.status, 401, `${method} ${path}`);
    assert.equal(result.data.code, "unauthenticated", `${method} ${path}`);
  }
  // Invitation preview is intentionally public but reveals nothing without a valid token.
  const preview = await anonymous.api("GET", "/api/invitations/preview?token=not-a-real-token");
  assert.equal(preview.status, 200);
  assert.deepEqual(preview.data, { valid: false });
});

test("tampered, forged and cross-key session cookies are rejected", async () => {
  const env = createTestEnv();
  const email = uniqueEmail("tamper");
  const owner = new TestClient(env, { ip: "203.0.113.151" });
  await owner.primeCsrf();
  assert.equal((await owner.signup(email, PASSWORD, "Tamper Co")).status, 201);
  const sessionCookie = owner.cookies.get("__Host-sid");
  assert.ok(sessionCookie);

  const tampered = `${sessionCookie.slice(0, -2)}${sessionCookie.endsWith("AA") ? "BB" : "AA"}`;
  assert.equal((await owner.request("GET", "/api/me", { headers: { cookie: `__Host-sid=${tampered}` } })).status, 401);

  const forged = await issueSessionToken({ userId: "usr_forged", sessionId: "session_forged_0123456789abcdef", secret: "a-different-signing-key-0123456789abcdef", now: Date.now(), ttlSeconds: 3600 });
  assert.equal((await owner.request("GET", "/api/me", { headers: { cookie: `__Host-sid=${forged}` } })).status, 401);

  // A cookie name that is not the __Host- protected name is ignored.
  assert.equal((await owner.request("GET", "/api/me", { headers: { cookie: `sid=${sessionCookie}` } })).status, 401);

  // A correctly signed token whose session record does not exist in D1 is rejected.
  const orphan = await issueSessionToken({ userId: "usr_missing", sessionId: "session_missing_0123456789abcdef", secret: env.SESSION_SIGNING_KEY, now: Date.now(), ttlSeconds: 3600 });
  assert.equal((await owner.request("GET", "/api/me", { headers: { cookie: `__Host-sid=${orphan}` } })).status, 401);

  assert.equal((await owner.api("GET", "/api/me")).status, 200);
});

test("the Worker entry file never reintroduces the pre-auth GET-only guard on API routes", () => {
  assert.match(worker, /if \(url\.pathname === "\/api\/health"\)/);
  assert.match(worker, /if \(url\.pathname === "\/api" \|\| url\.pathname\.startsWith\("\/api\/"\)\)\s*\{\s*return await handleApi\(request, env, url\);/);
  assert.match(worker, /onBeforeConnect:\s*async/);
  assert.doesNotMatch(worker, /pre-auth|read-only mode|read only mode/i);
});

test("admin routes are guarded by the platform admin key, not a customer session", async () => {
  const env = createTestEnv();
  const client = new TestClient(env, { ip: "203.0.113.152" });
  await client.primeCsrf();
  assert.equal((await client.signup(uniqueEmail("admin-guard"), PASSWORD)).status, 201);
  for (const [method, path] of [["GET", "/api/admin/overview"], ["GET", "/api/admin/organizations"], ["GET", "/api/admin/users"], ["GET", "/api/admin/audit"], ["GET", "/api/admin/controls"], ["POST", "/api/admin/controls"], ["POST", "/api/admin/users/usr_x/verify-email"]]) {
    const result = await client.api(method, path, { body: method === "GET" ? undefined : {} });
    assert.equal(result.status, 401, `${method} ${path}`);
  }
  // POST /api/admin/* is exempt from the cookie CSRF check but still requires the admin key.
  const noCsrf = await client.api("POST", "/api/admin/controls", { body: { pauseOutreach: true }, csrf: false });
  assert.equal(noCsrf.status, 401);
  const withKey = await client.api("POST", "/api/admin/controls", { body: { pauseOutreach: false, pauseJobs: false }, headers: { "x-admin-key": env.ADMIN_API_KEY } });
  assert.equal(withKey.status, 200);
});
