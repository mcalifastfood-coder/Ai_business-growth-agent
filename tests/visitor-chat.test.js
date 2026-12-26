import test from "node:test";
import assert from "node:assert/strict";
import { createTestEnv, TestClient } from "./helpers/harness.js";
import { handlePage } from "../src/ui/pages.js";

test("visitor chat endpoint returns a reply and logs conversation", async () => {
  const env = createTestEnv();
  const client = new TestClient(env, { ip: "203.0.113.200" });
  const res = await client.api("POST", "/api/chat", { body: { message: "What is ScaleFlow?", sessionId: "s1" }, csrf: false });
  assert.equal(res.status, 200);
  assert.ok(typeof res.data.reply === "string" && res.data.reply.length > 0);
  assert.ok(res.data.conversationId);
  const conv = await env.DB.prepare("SELECT COUNT(*) AS c FROM chat_conversations").first();
  assert.equal(Number(conv.c), 1);
  const msgs = await env.DB.prepare("SELECT COUNT(*) AS c FROM chat_messages").first();
  assert.equal(Number(msgs.c), 2);
});

test("visitor chat endpoint rejects empty message", async () => {
  const env = createTestEnv();
  const client = new TestClient(env, { ip: "203.0.113.201" });
  const res = await client.api("POST", "/api/chat", { body: { message: "" }, csrf: false });
  assert.equal(res.status, 400);
});

test("public pages include chat widget script and logo", async () => {
  const env = createTestEnv();
  const page = handlePage(new (globalThis.Request)("https://app.test/"), env, new URL("https://app.test/"));
  const html = await page.text();
  assert.match(html, /\/assets\/chat\.js/);
  assert.match(html, /favicon\.svg/);
  assert.match(html, /announcement-bar/);
});

test("signup page includes Terms and Privacy links under button", async () => {
  const env = createTestEnv();
  const page = handlePage(new (globalThis.Request)("https://app.test/signup"), env, new URL("https://app.test/signup"));
  const html = await page.text();
  assert.match(html, /By signing up you agree to our/);
  assert.match(html, /href="\/terms"/);
  assert.match(html, /href="\/privacy"/);
});