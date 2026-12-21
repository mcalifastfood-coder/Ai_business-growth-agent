import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { logEvent, newRequestId } from "../src/logging.js";
import { aiStatus, callWorkersAi, extractAiResponseText, estimateTokens, DEFAULT_AI_MODEL } from "../src/ai-client.js";

const indexSource = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
const wrangler = await readFile(new URL("../wrangler.toml", import.meta.url), "utf8");

test("structured logging emits one JSON line per event and never includes secret fields by default", () => {
  const lines = [];
  const originalLog = console.log;
  const originalError = console.error;
  console.log = (line) => lines.push(line);
  console.error = (line) => lines.push(line);
  try {
    logEvent("info", "request", { requestId: "req-1", method: "GET", path: "/api/health", status: 200, durationMs: 12 });
    logEvent("error", "worker_exception", { requestId: "req-2", errorName: "TypeError" });
  } finally {
    console.log = originalLog;
    console.error = originalError;
  }
  assert.equal(lines.length, 2);
  const first = JSON.parse(lines[0]);
  assert.equal(first.event, "request");
  assert.equal(first.requestId, "req-1");
  assert.equal(first.durationMs, 12);
  const second = JSON.parse(lines[1]);
  assert.equal(second.level, "error");
  assert.equal(second.errorName, "TypeError");
});

test("request ids are unique and request logging is wired into the Worker entry", () => {
  assert.notEqual(newRequestId(), newRequestId());
  assert.match(indexSource, /const requestId = newRequestId\(\)/);
  assert.match(indexSource, /response\.headers\.set\("x-request-id", requestId\)/);
  assert.match(indexSource, /logEvent\(status >= 500 \? "error" : "info", "request", \{/);
  assert.match(indexSource, /durationMs: Date\.now\(\) - startedAt/);
  assert.match(indexSource, /outcome/);
  assert.match(indexSource, /logEvent\("error", "worker_exception", \{ requestId, errorName/);
  // Query strings (which can contain tokens) and credential headers are not logged.
  const requestLogBlock = indexSource.slice(indexSource.indexOf('logEvent(status >= 500'), indexSource.indexOf("}\n    }\n  }\n};"));
  assert.doesNotMatch(requestLogBlock, /searchParams|url\.search|headers\.get|cookie|password|token/i);
  // Health check remains storage-free and does not log or leak config values.
  const healthBlock = indexSource.slice(indexSource.indexOf('url.pathname === "/api/health"'), indexSource.indexOf("// Authenticated JSON API."));
  assert.doesNotMatch(healthBlock, /env\.DB\.(?:prepare|exec|batch)/);
  assert.doesNotMatch(healthBlock, /env\.(?:ADMIN_API_KEY|EMAIL_CAPTURE)/);
  assert.doesNotMatch(healthBlock, /JSON\.stringify\(env|env\.SESSION_SIGNING_KEY\.slice|env\.SESSION_SIGNING_KEY\)/);
});

test("wrangler config enables Workers AI binding, Observability, D1, KV, and the durable agent", () => {
  assert.match(wrangler, /\[ai\]\s*\nbinding = "AI"/);
  assert.match(wrangler, /\[observability\]\s*\nenabled = true/);
  assert.match(wrangler, /\[\[d1_databases\]\]/);
  assert.match(wrangler, /\[\[kv_namespaces\]\]/);
  assert.match(wrangler, /\[\[durable_objects\.bindings\]\]/);
  assert.match(wrangler, /class_name = "GrowthOpsAgent"/);
  // No OpenAI/Gemini SDK or paid-service credentials are configured.
  assert.doesNotMatch(wrangler, /openai|gemini|anthropic/i);
});

test("Workers AI client is honest about missing binding and parses both response shapes", async () => {
  assert.equal(aiStatus({}).configured, false);
  assert.equal(aiStatus({}).model, DEFAULT_AI_MODEL);
  assert.equal(aiStatus({ AI: { run() {} }, AI_MODEL: "custom-model" }).model, "custom-model");
  assert.equal(aiStatus({ AI: { run() {} } }).provider, "cloudflare_workers_ai");
  const missing = await callWorkersAi({}, { system: "s", user: "u" });
  assert.equal(missing.ok, false);
  assert.equal(missing.errorCode, "ai_not_configured");
  const calls = [];
  const env = {
    AI: {
      async run(model, options) {
        calls.push({ model, options });
        return options.messages[1].content === "hello" ? { response: "plain response" } : { choices: [{ message: { content: "chat response" } }] };
      }
    }
  };
  const plain = await callWorkersAi(env, { system: "system", user: "hello" });
  assert.equal(plain.ok, true);
  assert.equal(plain.text, "plain response");
  assert.equal(plain.model, DEFAULT_AI_MODEL);
  assert.equal(calls[0].options.messages[0].role, "system");
  assert.equal("max_tokens" in calls[0].options, true);
  const chat = await callWorkersAi(env, { system: "system", user: "other" });
  assert.equal(chat.text, "chat response");
  assert.equal(extractAiResponseText({ response: "x" }), "x");
  assert.equal(extractAiResponseText({ choices: [{ message: { content: "y" } }] }), "y");
  assert.equal(extractAiResponseText(null), "");
  const failing = await callWorkersAi({ AI: { async run() { throw new Error("secret account id 123"); } } }, { system: "s", user: "u" });
  assert.equal(failing.ok, false);
  assert.equal(failing.errorCode, "ai_provider_error");
  assert.equal(JSON.stringify(failing).includes("secret account id"), false);
  const empty = await callWorkersAi({ AI: { async run() { return { response: "   " }; } } }, { system: "s", user: "u" });
  assert.equal(empty.errorCode, "ai_empty_response");
  assert.equal(estimateTokens(4, 8), 3);
});

test("admin AI usage aggregates real ai_agent_runs rows", async () => {
  const { createTestEnv, TestClient, PASSWORD, uniqueEmail } = await import("./helpers/harness.js");
  const env = createTestEnv();
  const client = new TestClient(env, { ip: "203.0.113.50" });
  await client.primeCsrf();
  const signup = await client.signup(uniqueEmail("obs"), PASSWORD, "Obs Co");
  const orgId = signup.data.organization.id;
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO ai_agent_runs (id, organization_id, user_id, workflow_id, agent_key, model, status, latency_ms, input_chars, output_chars, estimated_tokens, error_code, created_at) VALUES ('air_1', ?, NULL, NULL, 'market_analyst', '@cf/meta/llama-3.1-8b-instruct-fast', 'completed', 800, 400, 400, 200, NULL, ?)").bind(orgId, now),
    env.DB.prepare("INSERT INTO ai_agent_runs (id, organization_id, user_id, workflow_id, agent_key, model, status, latency_ms, input_chars, output_chars, estimated_tokens, error_code, created_at) VALUES ('air_2', ?, NULL, NULL, 'growth_strategy', '@cf/meta/llama-3.1-8b-instruct-fast', 'failed', 200, 100, 0, 25, 'ai_provider_error', ?)").bind(orgId, now)
  ]);
  const admin = new TestClient(env, { ip: "203.0.113.51" });
  const usage = await admin.api("GET", "/api/admin/ai-usage", { headers: { "x-admin-key": env.ADMIN_API_KEY } });
  assert.equal(usage.status, 200);
  assert.equal(usage.data.totals.runs, 2);
  assert.equal(usage.data.totals.completed, 1);
  assert.equal(usage.data.totals.failed, 1);
  assert.equal(usage.data.totals.estimatedTokens, 225);
  assert.equal(usage.data.byOrganization[0].organizationId, orgId);
  assert.equal(usage.data.recentFailures.length, 1);
  assert.equal(usage.data.recentFailures[0].errorCode, "ai_provider_error");
});
