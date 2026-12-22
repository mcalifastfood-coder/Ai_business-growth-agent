import test from "node:test";
import assert from "node:assert/strict";
import { createTestEnv, TestClient } from "./helpers/harness.js";
import { createUnsubscribeToken, buildUnsubscribeUrl, hashUnsubscribeToken } from "../src/unsubscribe.js";
import { handleUnsubscribe } from "../src/handlers/unsubscribe.js";

test("unsubscribe token adds suppression and blocks re-import", async () => {
  const env = createTestEnv();
  const client = new TestClient(env, { ip: "203.0.113.77" });
  await client.primeCsrf();
  const signup = await client.signup("owner@test-mail.invalid");
  assert.equal(signup.status, 201);
  const orgId = signup.data.organization.id;
  await env.DB.prepare("UPDATE users SET email_verified = 1 WHERE id = ?").bind(signup.data.user.id).run();

  const email = "blocked@test-mail.invalid";
  const { token } = await createUnsubscribeToken({ organizationId: orgId, email });
  const tokenHash = await hashUnsubscribeToken(token);
  await env.DB.prepare(
    "INSERT INTO unsubscribe_tokens (token_hash, organization_id, email, created_at) VALUES (?, ?, ?, ?)"
  ).bind(tokenHash, orgId, email, new Date().toISOString()).run();

  const url = buildUnsubscribeUrl("https://app.test", token);
  const parsedUrl = new URL(url);
  const request = new Request(url, { method: "GET", headers: { accept: "text/html" } });
  const response = await handleUnsubscribe(request, env, parsedUrl);
  assert.equal(response.status, 200);

  const suppressed = await env.DB.prepare(
    "SELECT id FROM suppressions WHERE organization_id = ? AND email = ?"
  ).bind(orgId, email).first();
  assert.ok(suppressed, "suppression row should exist after unsubscribe");

  const importResult = await client.api("POST", "/api/leads/import", {
    body: {
      lawfulBasis: "consent",
      records: [
        { company: "Acme", contactEmail: email, source: "web", sourceUrl: "https://example.com", contactPermitted: true }
      ]
    }
  });
  assert.equal(importResult.status, 200);
  assert.equal(importResult.data.imported, 0);
  assert.equal(importResult.data.skippedSuppressed, 1);
});