import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const env = { DB: {}, KV: {} };

test("health endpoint reports configured bindings and disabled integrations", async () => {
  const response = await worker.fetch(new Request("https://example.test/api/health"), env);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control") ?? "", /no-store/);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.database, "configured");
  assert.equal(body.kv, "configured");
  assert.equal(body.integrations.ai, "not_configured");
  assert.equal(body.integrations.email, "not_configured");
  assert.equal(body.integrations.payments, "not_configured");
});

test("unknown API routes do not expose implementation details", async () => {
  const response = await worker.fetch(new Request("https://example.test/api/private"), env);
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: "Not found" });
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
});

test("customer authentication routes remain unavailable until reviewed implementation exists", async () => {
  for (const path of ["/api/auth/register", "/api/auth/login", "/api/auth/reset"]) {
    const response = await worker.fetch(new Request(`https://example.test${path}`), env);
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: "Not found" });
  }
});

test("non-read methods are rejected before route handling", async () => {
  const response = await worker.fetch(new Request("https://example.test/api/health", { method: "POST" }), env);
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("allow"), "GET, HEAD");
});

test("landing page is served as HTML with basic security headers", async () => {
  const response = await worker.fetch(new Request("https://example.test/"), env);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /text\/html/);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("x-frame-options"), "DENY");
  assert.equal(response.headers.get("permissions-policy"), "camera=(), microphone=(), geolocation=()");
  assert.match(response.headers.get("content-security-policy") ?? "", /default-src 'none'/);
  assert.match(response.headers.get("content-security-policy") ?? "", /frame-ancestors 'none'/);
  assert.match(await response.text(), /Find better leads\. Grow your business\./);
});

test("HEAD requests return headers without a response body", async () => {
  const response = await worker.fetch(new Request("https://example.test/", { method: "HEAD" }), env);
  assert.equal(response.status, 200);
  assert.ok((response.headers.get("content-type") ?? "").includes("text/html"));
  assert.equal(await response.text(), "");
});

test("customer data and billing APIs remain closed until authentication and ownership checks ship", async () => {
  for (const path of [
    "/api/leads",
    "/api/campaigns",
    "/api/activities",
    "/api/tasks",
    "/api/integrations",
    "/api/usage",
    "/api/subscriptions",
    "/api/billing/checkout",
    "/api/billing/webhook"
  ]) {
    const response = await worker.fetch(new Request(`https://example.test${path}`), env);
    assert.equal(response.status, 404, path);
    assert.deepEqual(await response.json(), { error: "Not found" }, path);
  }
});

test("unsupported write methods cannot mutate customer or billing resources", async () => {
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    const response = await worker.fetch(new Request("https://example.test/api/leads", { method }), env);
    assert.equal(response.status, 405, method);
    assert.equal(response.headers.get("allow"), "GET, HEAD");
  }
});

test("HEAD health and unknown API responses preserve status and headers without bodies", async () => {
  const health = await worker.fetch(new Request("https://example.test/api/health", { method: "HEAD" }), env);
  assert.equal(health.status, 200);
  assert.equal(health.headers.get("cache-control"), "no-store");
  assert.equal(health.headers.get("x-content-type-options"), "nosniff");
  assert.equal(await health.text(), "");

  const missing = await worker.fetch(new Request("https://example.test/api/missing", { method: "HEAD" }), env);
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get("cache-control"), "no-store");
  assert.equal(missing.headers.get("referrer-policy"), "no-referrer");
  assert.equal(await missing.text(), "");
});
