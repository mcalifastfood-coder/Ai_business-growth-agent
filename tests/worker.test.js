import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../src/index.js", import.meta.url), "utf8");

test("health route is implemented with no-store and disabled integrations", () => {
  assert.match(source, /url\.pathname === "\/api\/health"/);
  assert.match(source, /cache-control": "no-store"/);
  assert.match(source, /integrations: \{ ai: "not_configured", email: "not_configured", payments: "not_configured" \}/);
});

test("unknown API routes return a generic not-found response", () => {
  assert.match(source, /url\.pathname\.startsWith\("\/api\/"\)/);
  assert.match(source, /Response\.json\(\{ error: "Not found" \}, \{ status: 404/);
});

test("customer authentication routes are not implemented", () => {
  for (const path of ["/api/auth/register", "/api/auth/login", "/api/auth/reset"]) {
    assert.ok(!source.includes(path), path);
  }
});

test("non-read methods are rejected", () => {
  assert.match(source, /request\.method !== "GET" && request\.method !== "HEAD"/);
  assert.match(source, /status: 405/);
});

test("landing page has security headers and the product headline", () => {
  assert.match(source, /Find better leads\. Grow your business\./);
  assert.match(source, /x-content-type-options": "nosniff"/);
  assert.match(source, /x-frame-options": "DENY"/);
  assert.match(source, /default-src 'none'/);
  assert.match(source, /frame-ancestors 'none'/);
});

test("HEAD responses suppress response bodies", () => {
  assert.match(source, /request\.method === "HEAD" \? new Response\(null/);
});

test("customer data and billing APIs remain closed", () => {
  assert.match(source, /url\.pathname\.startsWith\("\/api\/"\)/);
  assert.match(source, /Response\.json\(\{ error: "Not found" \}, \{ status: 404/);
});

test("agent websocket connections remain disabled until authentication is implemented", () => {
  assert.match(source, /onBeforeConnect/);
  assert.match(source, /status: 403/);
});
