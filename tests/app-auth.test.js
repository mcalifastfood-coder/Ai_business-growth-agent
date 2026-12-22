import test from "node:test";
import assert from "node:assert/strict";
import { createTestEnv, TestClient, PASSWORD, uniqueEmail } from "./helpers/harness.js";
import { verifyPassword } from "../src/auth-crypto.js";

async function signUp(env, { email = uniqueEmail("auth"), ip = "203.0.113.10" } = {}) {
  const client = new TestClient(env, { ip });
  await client.primeCsrf();
  const result = await client.signup(email, PASSWORD, "Auth Co");
  return { client, email, result };
}

function tokenFromCapture(message, path) {
  const match = message.text.match(new RegExp(path + "\\?token=([A-Za-z0-9_%\\-]+)"));
  assert.ok(match, `expected ${path} link in captured email`);
  return decodeURIComponent(match[1]);
}

test("signup creates account, workspace, secure cookies and an authenticated session", async () => {
  const env = createTestEnv();
  const { client, email, result } = await signUp(env);
  assert.equal(result.status, 201);
  assert.equal(result.data.authenticated, true);
  assert.equal(result.data.user.email, email);
  assert.equal(result.data.user.emailVerified, false);
  assert.equal(result.data.organization.role, "owner");
  assert.equal(result.data.organization.plan, "starter");

  const sessionCookie = client.lastSetCookies.find((cookie) => cookie.startsWith("__Host-sid="));
  assert.ok(sessionCookie, "session cookie must be set");
  assert.match(sessionCookie, /HttpOnly/i);
  assert.match(sessionCookie, /Secure/i);
  assert.match(sessionCookie, /SameSite=Lax/i);
  assert.match(sessionCookie, /Path=\//i);
  assert.doesNotMatch(sessionCookie, /Domain=/i);
  const csrfCookie = client.lastSetCookies.find((cookie) => cookie.startsWith("__Host-csrf="));
  assert.ok(csrfCookie);
  assert.doesNotMatch(csrfCookie, /HttpOnly/i);

  const me = await client.api("GET", "/api/me");
  assert.equal(me.status, 200);
  assert.equal(me.data.organization.role, "owner");
  assert.equal(me.data.workspaces.length, 1);
  assert.equal(me.data.workspaces[0].active, true);

  const db = env.DB;
  const user = await db.prepare("SELECT password_hash FROM users WHERE email = ?").bind(email).first();
  assert.match(user.password_hash, /^pbkdf2-sha256\$600000\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$/);
  assert.ok(!user.password_hash.includes(PASSWORD));
  assert.equal(await verifyPassword(PASSWORD, user.password_hash), true);
  const orgs = await db.prepare("SELECT plan FROM organizations").all();
  assert.equal(orgs.results.length, 1);
  assert.equal(orgs.results[0].plan, "starter");
  const audit = await db.prepare("SELECT action FROM audit_logs WHERE action = 'auth.signup'").first();
  assert.ok(audit);
});

test("passwords are salted so identical passwords get different hashes", async () => {
  const env = createTestEnv();
  const a = await signUp(env, { ip: "203.0.113.11" });
  const b = await signUp(env, { ip: "203.0.113.12" });
  assert.equal(a.result.status, 201);
  assert.equal(b.result.status, 201);
  const rows = await env.DB.prepare("SELECT password_hash FROM users").all();
  assert.notEqual(rows.results[0].password_hash, rows.results[1].password_hash);
});

test("signup validates email, password and duplicate accounts", async () => {
  const env = createTestEnv();
  const { client, email } = await signUp(env);
  assert.equal(email.length > 0, true);
  const duplicate = new TestClient(env, { ip: "203.0.113.20" });
  await duplicate.primeCsrf();
  const dup = await duplicate.signup(email, PASSWORD, "Other");
  assert.equal(dup.status, 409);
  assert.equal(dup.data.code, "email_in_use");

  const invalid = new TestClient(env, { ip: "203.0.113.21" });
  await invalid.primeCsrf();
  const badEmail = await invalid.signup("not-an-email", PASSWORD);
  assert.equal(badEmail.status, 400);
  const weak = await invalid.signup(uniqueEmail("weak"), "short-pass");
  assert.equal(weak.status, 400);
  assert.equal(weak.data.code, "weak_password");
  const weak2 = await invalid.signup(uniqueEmail("weak2"), "elevenchars");
  assert.equal(weak2.status, 400);
  assert.ok(client.cookies.has("__Host-sid"));
});

test("signup and login are rate limited and fail closed when KV is unavailable", async () => {
  const env = createTestEnv();
  const attempts = [];
  for (let index = 0; index < 10; index += 1) {
    const client = new TestClient(env, { ip: "203.0.113.30" });
    await client.primeCsrf();
    attempts.push((await client.signup(uniqueEmail("rl"), PASSWORD)).status);
  }
  assert.deepEqual(attempts, Array(10).fill(201));
  const blocked = new TestClient(env, { ip: "203.0.113.30" });
  await blocked.primeCsrf();
  const result = await blocked.signup(uniqueEmail("rl"), PASSWORD);
  assert.equal(result.status, 429);
  assert.equal(result.data.code, "rate_limited");

  const noKvEnv = createTestEnv({ KV: undefined });
  const noKv = new TestClient(noKvEnv, { ip: "203.0.113.31" });
  await noKv.primeCsrf();
  const failed = await noKv.signup(uniqueEmail("nokv"), PASSWORD);
  assert.equal(failed.status, 503);
  assert.equal(failed.data.code, "rate_limiter_unavailable");
});

test("login rejects bad credentials generically and logout revokes the session", async () => {
  const env = createTestEnv();
  const { client, email } = await signUp(env, { ip: "203.0.113.40" });
  const attacker = new TestClient(env, { ip: "203.0.113.41" });
  await attacker.primeCsrf();
  const wrong = await attacker.login(email, "wrong-password-123456");
  assert.equal(wrong.status, 401);
  assert.equal(wrong.data.error, "Invalid email or password.");
  const unknown = await attacker.login(uniqueEmail("missing"), PASSWORD);
  assert.equal(unknown.status, 401);
  assert.equal(unknown.data.error, wrong.data.error);

  const savedCookie = client.cookieHeader();
  const logout = await client.api("POST", "/api/auth/logout", { body: {} });
  assert.equal(logout.status, 200);
  assert.ok(client.lastSetCookies.some((cookie) => /^__Host-sid=;.*Max-Age=0/.test(cookie)));

  // Replaying the old cookie after logout fails because the D1 session was revoked.
  const replay = await client.request("GET", "/api/me", { headers: { cookie: savedCookie } });
  assert.equal(replay.status, 401);

  const login = await attacker.login(email, PASSWORD);
  assert.equal(login.status, 200);
  assert.equal(login.data.authenticated, true);
  const me = await attacker.api("GET", "/api/me");
  assert.equal(me.status, 200);
  assert.equal(me.data.user.email, email);
});

test("state-changing requests require same-origin origin and CSRF token", async () => {
  const env = createTestEnv();
  const { client, email } = await signUp(env, { ip: "203.0.113.50" });
  const admin = new TestClient(env, { ip: "203.0.113.99" });
  const users = await admin.api("GET", "/api/admin/users", { headers: { "x-admin-key": env.ADMIN_API_KEY } } );
  const user = (users.data.users || []).find((u) => u.email === email);
  if (user) await admin.api("POST", `/api/admin/users/${user.id}/verify-email`, { body: {}, headers: { "x-admin-key": env.ADMIN_API_KEY } } );
  const body = { company: "No CSRF Co", source: "Manual", sourceUrl: "https://csrf.invalid/contact", lawfulBasis: "Consent", contactPermitted: false };
  const missing = await client.api("POST", "/api/leads", { body, csrf: false });
  assert.equal(missing.status, 403);
  assert.equal(missing.data.code, "csrf_failed");
  const badOrigin = await client.api("POST", "/api/leads", { body, origin: "https://evil.invalid" });
  assert.equal(badOrigin.status, 403);
  const wrongToken = await client.api("POST", "/api/leads", { body, headers: { "x-csrf-token": "A".repeat(43) } });
  assert.equal(wrongToken.status, 403);
  const good = await client.api("POST", "/api/leads", { body });
  assert.equal(good.status, 201);
});

test("protected endpoints reject unauthenticated requests", async () => {
  const env = createTestEnv();
  const anonymous = new TestClient(env, { ip: "203.0.113.60" });
  await anonymous.primeCsrf();
  const getPaths = ["/api/me", "/api/workspace", "/api/workspace/members", "/api/workspace/invitations", "/api/leads", "/api/tasks", "/api/follow-ups", "/api/campaigns", "/api/inbox", "/api/reports", "/api/usage", "/api/integrations", "/api/overview"];
  for (const path of getPaths) {
    const result = await anonymous.api("GET", path);
    assert.equal(result.status, 401, path);
  }
  const writes = [
    ["POST", "/api/leads", {}], ["POST", "/api/leads/import", { records: [] }], ["POST", "/api/tasks", {}],
    ["POST", "/api/campaigns", {}], ["POST", "/api/inbox/replies", {}], ["POST", "/api/account/export", {}],
    ["POST", "/api/account/delete", {}], ["PATCH", "/api/workspace", { name: "x" }], ["POST", "/api/workspace/invitations", {}]
  ];
  for (const [method, path, body] of writes) {
    const result = await anonymous.api(method, path, { body });
    assert.equal(result.status, 401, `${method} ${path}`);
  }
  const session = await anonymous.api("GET", "/api/auth/session");
  assert.equal(session.status, 200);
  assert.equal(session.data.authenticated, false);
});

test("authentication fails closed when the session signing key is not configured", async () => {
  const env = createTestEnv({ SESSION_SIGNING_KEY: undefined });
  const client = new TestClient(env, { ip: "203.0.113.70" });
  await client.primeCsrf();
  const result = await client.signup(uniqueEmail("nokey"), PASSWORD);
  assert.equal(result.status, 503);
  assert.equal(result.data.code, "auth_not_configured");
});

test("email verification uses a single-use expiring token and reports unconfigured delivery honestly", async () => {
  const env = createTestEnv();
  const { client } = await signUp(env, { ip: "203.0.113.80" });
  // Signup sends the first verification email automatically when delivery is configured.
  assert.equal(env.EMAIL_CAPTURE.length, 1);
  const request = await client.api("POST", "/api/auth/email/verify/request", { body: {} });
  assert.equal(request.status, 200);
  assert.equal(request.data.sent, true);
  assert.equal(env.EMAIL_CAPTURE.length, 2);
  const token = tokenFromCapture(env.EMAIL_CAPTURE[1], "/verify");
  assert.equal(env.EMAIL_CAPTURE[1].text.includes(token), true);

  const confirm = await client.api("POST", "/api/auth/email/verify/confirm", { body: { token } });
  assert.equal(confirm.status, 200);
  const me = await client.api("GET", "/api/me");
  assert.equal(me.data.user.emailVerified, true);
  const reuse = await client.api("POST", "/api/auth/email/verify/confirm", { body: { token } });
  assert.equal(reuse.status, 400);
  assert.equal(reuse.data.code, "invalid_token");

  const plainEnv = createTestEnv({ EMAIL_PROVIDER: undefined, EMAIL_CAPTURE: undefined });
  const plain = await signUp(plainEnv, { ip: "203.0.113.81" });
  const plainRequest = await plain.client.api("POST", "/api/auth/email/verify/request", { body: {} });
  assert.equal(plainRequest.status, 200);
  assert.equal(plainRequest.data.sent, false);
  assert.equal(plainRequest.data.delivery, "not_configured");
});

test("password reset is single-use, revokes sessions, resists enumeration and respects unconfigured email", async () => {
  const env = createTestEnv();
  const { client, email } = await signUp(env, { ip: "203.0.113.90" });
  env.EMAIL_CAPTURE.length = 0;
  const anonymous = new TestClient(env, { ip: "203.0.113.91" });
  await anonymous.primeCsrf();

  const missing = await anonymous.api("POST", "/api/auth/password/forgot", { body: { email: uniqueEmail("nobody") } });
  assert.equal(missing.status, 200);
  assert.equal(env.EMAIL_CAPTURE.length, 0);

  const forgot = await anonymous.api("POST", "/api/auth/password/forgot", { body: { email } });
  assert.equal(forgot.status, 200);
  assert.equal(env.EMAIL_CAPTURE.length, 1);
  assert.equal(env.EMAIL_CAPTURE[0].to, email);
  const token = tokenFromCapture(env.EMAIL_CAPTURE[0], "/reset");

  const weak = await anonymous.api("POST", "/api/auth/password/reset", { body: { token, password: "short" } });
  assert.equal(weak.status, 400);
  const newPassword = "a-brand-new-long-password-123";
  const reset = await anonymous.api("POST", "/api/auth/password/reset", { body: { token, password: newPassword } });
  assert.equal(reset.status, 200);
  const reuse = await anonymous.api("POST", "/api/auth/password/reset", { body: { token, password: "another-long-password-456" } });
  assert.equal(reuse.status, 400);

  const oldSession = await client.api("GET", "/api/me");
  assert.equal(oldSession.status, 401);
  const oldLogin = await anonymous.login(email, PASSWORD);
  assert.equal(oldLogin.status, 401);
  const newLogin = await anonymous.login(email, newPassword);
  assert.equal(newLogin.status, 200);

  const plainEnv = createTestEnv({ EMAIL_PROVIDER: undefined, EMAIL_CAPTURE: undefined });
  const plain = await signUp(plainEnv, { ip: "203.0.113.92" });
  const plainForgot = await plain.client.api("POST", "/api/auth/password/forgot", { body: { email: plain.email } });
  assert.equal(plainForgot.status, 200);
  assert.equal(plainForgot.data.delivery, "not_configured");
});

test("admin routes require the platform admin key and ignore customer sessions", async () => {
  const env = createTestEnv();
  const { client } = await signUp(env, { ip: "203.0.113.100" });
  const noKey = await client.api("GET", "/api/admin/overview");
  assert.equal(noKey.status, 401);
  const wrongKey = await client.api("GET", "/api/admin/overview", { headers: { "x-admin-key": "wrong-key-0123456789" } });
  assert.equal(wrongKey.status, 401);
  const anonymous = new TestClient(env, { ip: "203.0.113.101" });
  const bearer = await anonymous.api("GET", "/api/admin/overview", { headers: { authorization: `Bearer ${env.ADMIN_API_KEY}` } });
  assert.equal(bearer.status, 200);
  assert.equal(bearer.data.system.schema, "ready");
  assert.equal(bearer.data.counts.users, 1);
});
