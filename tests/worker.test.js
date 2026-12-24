import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createTestEnv, TestClient } from "./helpers/harness.js";

const source = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
const httpSource = await readFile(new URL("../src/http.js", import.meta.url), "utf8");
const apiSource = await readFile(new URL("../src/api.js", import.meta.url), "utf8");
const pagesSource = await readFile(new URL("../src/ui/pages.js", import.meta.url), "utf8");
const storeSource = await readFile(new URL("../src/store.js", import.meta.url), "utf8");

test("health route is implemented with no-store and honest integration status", () => {
  assert.match(source, /url\.pathname === "\/api\/health"/);
  assert.match(source, /"cache-control": "no-store"/);
  assert.match(source, /integrations: \{[\s\S]*ai: ai\.configured \? "configured" : "not_configured"/);
  assert.match(source, /outreachSending: outreach\.enabled \? "enabled" : "disabled"/);
  assert.match(source, /billing: billing\.status/);
  assert.match(source, /payments: billing\.status/);
  assert.doesNotMatch(source, /manual_paypal_verification/);
  assert.match(source, /ok: true/);
  assert.match(source, /version: "0\.4\.0"/);
  // Health check must not touch customer storage or leak configuration.
  const healthBlock = source.slice(source.indexOf('url.pathname === "/api/health"'), source.indexOf("// Authenticated JSON API."));
  assert.doesNotMatch(healthBlock, /env\.DB\.(?:prepare|exec|batch)/);
  assert.doesNotMatch(healthBlock, /env\.KV\.(?:get|put|delete|list)/);
  assert.doesNotMatch(healthBlock, /env\.(?:ADMIN_API_KEY|EMAIL_CAPTURE)/);
  assert.doesNotMatch(healthBlock, /console\./);
});

test("customer routes are implemented behind the API router, not hardcoded in the entry file", () => {
  assert.match(source, /url\.pathname\.startsWith\("\/api\/"\)/);
  assert.match(source, /handleApi\(request, env, url\)/);
  assert.doesNotMatch(source, /\/api\/(?:auth|signup|register|login|logout|leads|campaigns|billing|users)(?:\/|["'?`])/i);
  for (const route of ["/api/auth/signup", "/api/auth/login", "/api/leads", "/api/campaigns", "/api/admin/overview"]) {
    assert.ok(apiSource.includes(route), route);
  }
});

test("static assets are served from the worker with safe content types and read-only methods", () => {
  for (const asset of ["/assets/site.css", "/assets/app.js", "/assets/admin.js"]) {
    assert.ok(source.includes(asset), asset);
  }
  assert.match(source, /method !== "GET" && method !== "HEAD"/);
  assert.match(source, /status: 405/);
  assert.match(source, /text\/css; charset=utf-8/);
  assert.match(source, /text\/javascript; charset=utf-8/);
  assert.match(source, /cache-control/i);
});

test("security headers keep a strict CSP and prevent framing and sniffing", () => {
  assert.match(httpSource, /default-src 'none'/);
  assert.match(httpSource, /frame-ancestors 'none'/);
  assert.match(httpSource, /base-uri 'none'/);
  assert.match(httpSource, /form-action 'self'/);
  assert.match(httpSource, /script-src 'self'/);
  assert.match(httpSource, /x-content-type-options": "nosniff"/);
  assert.match(httpSource, /x-frame-options": "DENY"/);
  assert.match(httpSource, /referrer-policy/i);
  assert.match(httpSource, /permissions-policy/i);
});

test("landing page has the product headline and never promises guaranteed results", async () => {
  const env = createTestEnv();
  const response = await new TestClient(env).page("/");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Get 6 AI Agents That Find, Verify, and Pitch Your B2B Prospects — Automatically\./);
  assert.match(html, /does not promise or guarantee leads, sales, or revenue/i);
  assert.match(pagesSource, /Outreach sending runs only for verified, permitted addresses/i);
});

test("unknown API routes return a generic not-found JSON response without internal details", async () => {
  const env = createTestEnv();
  const client = new TestClient(env, { ip: "203.0.113.140" });
  await client.primeCsrf();
  const getUnknown = await client.api("GET", "/api/unknown/route");
  assert.equal(getUnknown.status, 404);
  assert.deepEqual(getUnknown.data, { error: "Not found", code: "not_found" });
  const postUnknown = await client.api("POST", "/api/unknown/route", { body: {} });
  assert.equal(postUnknown.status, 404);
  const head = await client.request("HEAD", "/api/unknown/route");
  assert.equal(head.status, 404);
  assert.equal(await head.text(), "");
});

test("agent websocket connections stay disabled and background agent runs honor the platform pause flag", () => {
  assert.match(source, /onBeforeConnect:\s*async/);
  assert.match(source, /status: 403/);
  assert.match(source, /WebSocket connections are not enabled yet/);
  assert.match(source, /readPlatformFlags\(env\)/);
  assert.match(source, /jobs_paused/);
  assert.match(source, /jobs are paused/i);
  assert.match(storeSource, /platform:pause_jobs/);
  assert.match(storeSource, /platform:pause_outreach/);
});

test("the worker does not import outbound email, payment or AI provider SDKs", () => {
  for (const text of [source, apiSource]) {
    assert.doesNotMatch(text, /from\s+["'](?:openai|@anthropic-ai|stripe|paypal|nodemailer|resend)["']/i);
  }
  assert.doesNotMatch(source, /\b(?:createCheckout|paymentIntent|sendMail|sendEmail)\b/i);
});
