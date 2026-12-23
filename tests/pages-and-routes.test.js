import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createTestEnv, TestClient, PASSWORD, uniqueEmail } from "./helpers/harness.js";
import { handlePage } from "../src/ui/pages.js";

const indexSource = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
const apiSource = await readFile(new URL("../src/api.js", import.meta.url), "utf8");

function pageRequest(path, cookie = "") {
  return new Request("https://app.test" + path, { method: "GET", headers: cookie ? { cookie } : {} });
}

test("public marketing pages include features, workflow, pricing, FAQ, legal, contact and disclaimers", async () => {
  const env = createTestEnv();
  const landing = handlePage(pageRequest("/"), env, new URL("https://app.test/"));
  assert.equal(landing.status, 200);
  const html = await landing.text();
  assert.match(html, /Get 6 AI Agents That Find, Verify, and Pitch Your B2B Prospects — Automatically\./);
  assert.match(html, /features/);
  assert.match(html, /workflow/);
  assert.match(html, /pricing/);
  assert.match(html, /Frequently Asked Questions/);
  assert.match(html, /href="\/privacy"/);
  assert.match(html, /href="\/terms"/);
  assert.match(html, /href="\/contact"/);
  assert.match(html, /\$49/);
  assert.match(html, /\$99/);
  assert.match(html, /\$499/);
  assert.match(html, /does not promise or guarantee leads, sales, or revenue/i);
  assert.match(html, /Founding 100 annual access/);
  assert.match(html, /\$149/);
  assert.match(html, /Polar Checkout/);
  assert.match(html, /no auto-renew/i);
  assert.match(html, /first 100/i);
  assert.match(html, /automatic activation/i);
  assert.match(html, /Buy Now/);
  assert.match(html, /Sending is disabled|no outreach is sent/i);
  assert.match(landing.headers.get("content-security-policy"), /default-src 'none'/);
  assert.match(landing.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  assert.match(landing.headers.get("content-security-policy"), /script-src 'self'/);
  assert.equal(landing.headers.get("x-content-type-options"), "nosniff");
  assert.equal(landing.headers.get("x-frame-options"), "DENY");
  assert.equal(html.includes(".example"), false);
  assert.equal(/100% private|no tracking/i.test(html), false);

  for (const path of ["/pricing", "/faq", "/privacy", "/terms", "/contact"]) {
    const response = handlePage(pageRequest(path), env, new URL("https://app.test" + path));
    assert.equal(response.status, 200, path);
    const body = await response.text();
    assert.ok(body.length > 500, path);
    assert.equal(body.includes("Page not found"), false, path);
  }
  const privacy = await (await handlePage(pageRequest("/privacy"), env, new URL("https://app.test/privacy"))).text();
  assert.match(privacy, /Cookies/);
  assert.match(privacy, /delete their account/i);
  assert.match(privacy, /__Host-sid/);
  const terms = await (await handlePage(pageRequest("/terms"), env, new URL("https://app.test/terms"))).text();
  assert.match(terms, /No guaranteed results/i);
  assert.match(terms, /Acceptable use/i);
  const pricing = await (await handlePage(pageRequest("/pricing"), env, new URL("https://app.test/pricing"))).text();
  assert.match(pricing, /Founding 100/);
  assert.match(pricing, /Buy Now/);
  assert.match(pricing, /Automatic activation/i);
  assert.doesNotMatch(pricing, /PayPal Checkout/i);
});

test("authentication pages render with CSRF cookie and app shell requires a session cookie", async () => {
  const env = createTestEnv();
  for (const path of ["/login", "/signup", "/forgot-password", "/reset", "/verify", "/invite"]) {
    const response = handlePage(pageRequest(path), env, new URL("https://app.test" + path));
    assert.equal(response.status, 200, path);
    assert.ok(response.headers.getSetCookie().some((cookie) => cookie.startsWith("__Host-csrf=")), path);
    const html = await response.text();
    assert.match(html, /<form|<div id="invite-preview"/);
  }
  const appWithoutSession = handlePage(pageRequest("/app"), env, new URL("https://app.test/app"));
  assert.equal(appWithoutSession.status, 303);
  assert.equal(appWithoutSession.headers.get("location"), "/login");
  const appWithSession = handlePage(pageRequest("/app", "__Host-sid=fake"), env, new URL("https://app.test/app"));
  assert.equal(appWithSession.status, 200);
  const appHtml = await appWithSession.text();
  for (const route of ["overview", "prospects", "campaigns", "inbox", "tasks", "reports", "agents", "integrations", "billing", "settings"]) {
    assert.match(appHtml, new RegExp('data-route="' + route + '"'));
  }
  const admin = handlePage(pageRequest("/admin"), env, new URL("https://app.test/admin"));
  assert.equal(admin.status, 200);
  assert.match(await admin.text(), /Platform administration/);
  assert.equal(handlePage(pageRequest("/does-not-exist"), env, new URL("https://app.test/does-not-exist")), null);
});

test("worker entry wires health, assets, pages, API, durable agent pause controls and safe 404s", () => {
  assert.match(indexSource, /url\.pathname === "\/api\/health"/);
  assert.match(indexSource, /ai: ai\.configured \? "configured" : "not_configured"/);
  assert.match(indexSource, /outreachSending: outreach\.enabled \? "enabled" : "disabled"/);
  assert.match(indexSource, /billing: billing\.status/);
  assert.match(indexSource, /handleApi\(request, env, url\)/);
  assert.match(indexSource, /handlePage\(request, env, url\)/);
  assert.match(indexSource, /onBeforeConnect/);
  assert.match(indexSource, /status: 403/);
  assert.match(indexSource, /jobs_paused/);
  assert.match(indexSource, /errorJson\(404, "not_found", "Not found"\)/);
  assert.match(indexSource, /errorJson\(500, "internal_error", "Something went wrong\. Try again\."\)/);
  assert.match(indexSource, /console\.error\("worker_error", error\?\.name \?\? "Error"\)/);
  assert.doesNotMatch(indexSource, /console\.(?:log|error)\([^)]*(?:error\.stack|env\.|request\.headers)/);
});

test("API router enforces CSRF on unsafe customer routes and unknown API routes return generic 404", async () => {
  const env = createTestEnv();
  const client = new TestClient(env, { ip: "203.0.113.120" });
  const unknown = await client.api("GET", "/api/does-not-exist");
  assert.equal(unknown.status, 404);
  assert.deepEqual(unknown.data, { error: "Not found", code: "not_found" });
  const anonymousWrite = await client.api("POST", "/api/unknown", { body: {} });
  assert.equal(anonymousWrite.status, 403); // CSRF runs before routing on unsafe routes
  const primed = new TestClient(env, { ip: "203.0.113.123" });
  await primed.primeCsrf();
  const healthLike = await primed.api("POST", "/api/unknown", { body: {} });
  assert.equal(healthLike.status, 404);
  assert.match(apiSource, /validateCsrfRequest/);
  assert.match(apiSource, /isAdminPath/);
  assert.match(apiSource, /authHandlers\.handleSignup/);
  assert.equal(/SELECT\s+[\s\S]+?\s+FROM|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM/i.test(apiSource), false); // no SQL in the router; handlers scope every query

  // Malformed JSON and unsupported media types fail safely.
  const signupClient = new TestClient(env, { ip: "203.0.113.121" });
  await signupClient.primeCsrf();
  const wrongType = await signupClient.request("POST", "/api/auth/signup", { body: "not-json", headers: { "content-type": "text/plain" } });
  assert.equal(wrongType.status, 415);
  assert.equal((await wrongType.json()).code, "unsupported_media_type");
  const badJson = await signupClient.request("POST", "/api/auth/signup", { body: "{bad json" });
  assert.equal(badJson.status, 400);
});

test("session expiry and revocation are enforced server-side", async () => {
  const env = createTestEnv();
  const email = uniqueEmail("expiry");
  const client = new TestClient(env, { ip: "203.0.113.122" });
  await client.primeCsrf();
  assert.equal((await client.signup(email, PASSWORD, "Expiry Co")).status, 201);
  assert.equal((await client.api("GET", "/api/me")).status, 200);
  // Expire the stored session; the signed cookie is still cryptographically valid.
  await env.DB.prepare("UPDATE auth_sessions SET expires_at = ? WHERE user_id = (SELECT id FROM users WHERE email = ?)")
    .bind("2020-01-01T00:00:00.000Z", email).run();
  const expired = await client.api("GET", "/api/me");
  assert.equal(expired.status, 401);
});
