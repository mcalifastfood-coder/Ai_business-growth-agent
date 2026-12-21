import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const worker = await readFile(new URL("../src/index.js", import.meta.url), "utf8");

test("pre-auth Worker rejects every method except GET and HEAD", () => {
  assert.match(worker, /request\.method !== "GET" && request\.method !== "HEAD"/);
  assert.match(worker, /status: 405/);
});

test("pre-auth API surface is limited to the minimal health endpoint", () => {
  assert.match(worker, /url\.pathname === "\/api\/health"/);
  assert.match(worker, /url\.pathname\.startsWith\("\/api\/"\)/);
  assert.match(worker, /status: 404/);
  assert.doesNotMatch(worker, /\/api\/(?:auth|signup|register|login|logout|leads|campaigns|billing|users)(?:\/|["'?`])/i);
});

test("health response reports integration readiness without customer records", () => {
  assert.match(worker, /integrations:\s*\{\s*ai:\s*"not_configured",\s*email:\s*"not_configured",\s*payments:\s*"not_configured"/);
  assert.doesNotMatch(worker, /env\.DB\.(?:prepare|exec|batch)/);
  assert.doesNotMatch(worker, /env\.KV\.(?:get|put|delete|list)/);
});

test("pre-auth route guard does not silently introduce outbound integrations", () => {
  assert.doesNotMatch(worker, /\b(?:sendEmail|sendMail|createCheckout|paymentIntent|openai|anthropic)\b/i);
});
