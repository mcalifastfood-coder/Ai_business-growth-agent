import test from "node:test";
import assert from "node:assert/strict";
import {
  verifyEmailWithProviders, isRoleBasedEmail, normalizeEmailStatus, publicVerification
} from "../src/email-verification.js";
import { recordApiUsage } from "../src/api-usage.js";
import { createTestEnv } from "./helpers/harness.js";

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function zbFetch(statusByEmail, { status = 200 } = {}) {
  const calls = [];
  const fetchImpl = async (input, init = {}) => {
    const url = typeof input === "string" ? input : input.url;
    calls.push({ url, init });
    if (url.startsWith("https://cloudflare-dns.com/dns-query")) {
      const name = new URL(url).searchParams.get("name");
      if (name === "nomx.example") return jsonResponse({ Status: 0, Answer: [] });
      return jsonResponse({ Status: 0, Answer: [{ type: 15, data: "10 mx.mail.example." }] });
    }
    if (url === "https://api.zerobounce.net/v2/validate") {
      if (status !== 200) return jsonResponse({ error: "failure" }, status);
      const form = new URLSearchParams(init.body);
      const email = form.get("email");
      return jsonResponse({ status: statusByEmail[email] ?? "unknown", sub_status: statusByEmail[email] === "valid" ? "" : "mailbox_not_found", processed_at: "2026-12-23T00:00:00Z" });
    }
    return jsonResponse({}, 404);
  };
  fetchImpl.calls = calls;
  return fetchImpl;
}

test("ZeroBounce classification: only 'valid' is valid; catch-all, invalid, unknown and risky stay separate", async () => {
  const env = createTestEnv({ ZEROBOUNCE_API_KEY: "zb_key_verify_123" });
  const map = {
    "jane@acme.example": "valid",
    "nobody@acme.example": "invalid",
    "hello@acme.example": "catch-all",
    "who@acme.example": "unknown",
    "trap@acme.example": "spamtrap",
    "abuse@acme.example": "abuse"
  };
  const fetchImpl = zbFetch(map);
  const results = {};
  for (const email of Object.keys(map)) {
    results[email] = await verifyEmailWithProviders(email, { env, db: env.DB, organizationId: "org_verify", fetchImpl });
  }
  assert.equal(results["jane@acme.example"].status, "valid");
  assert.equal(results["jane@acme.example"].verified, true);
  assert.equal(results["jane@acme.example"].providerVerified, true);
  assert.equal(results["jane@acme.example"].provider, "zerobounce");
  assert.equal(results["jane@acme.example"].mx.ok, true);
  assert.equal(results["jane@acme.example"].validationLevel, "zerobounce");

  for (const [email, expected] of [["nobody@acme.example", "invalid"], ["hello@acme.example", "catch_all"], ["who@acme.example", "unknown"], ["trap@acme.example", "risky"], ["abuse@acme.example", "risky"]]) {
    assert.equal(results[email].status, expected, email);
    assert.equal(results[email].verified, false, email);
    assert.equal(results[email].providerVerified, false, email);
  }
  const pub = publicVerification(results["hello@acme.example"]);
  assert.equal(pub.status, "catch_all");
  assert.equal(pub.providerVerified, false);

  // Free verification screens syntax + MX + disposable domains but cannot verify an individual mailbox.
  const mxOnly = await verifyEmailWithProviders("jane@acme.example", { env: createTestEnv(), db: null, fetchImpl });
  assert.equal(mxOnly.status, "unknown");
  assert.equal(mxOnly.verified, false);
  assert.equal(mxOnly.validationLevel, "free_mx");
  assert.ok(mxOnly.reasons.includes("mx_present_mailbox_unverified"));

  // No MX records: invalid and ZeroBounce is not called.
  const dnsOnly = zbFetch({});
  const noMx = await verifyEmailWithProviders("jane@nomx.example", { env, db: env.DB, fetchImpl: dnsOnly });
  assert.equal(noMx.status, "invalid");
  assert.equal(noMx.validationStatus, "no_mx");
  assert.equal(dnsOnly.calls.some((c) => c.url.includes("zerobounce")), false);

  // Syntax and disposable checks reject before provider calls.
  const badSyntax = await verifyEmailWithProviders("not-an-email", { env, db: env.DB, fetchImpl: dnsOnly });
  assert.equal(badSyntax.status, "invalid");
  assert.equal(badSyntax.syntaxValid, false);
  const disposable = await verifyEmailWithProviders("x@mailinator.com", { env, db: env.DB, fetchImpl: dnsOnly });
  assert.equal(disposable.status, "invalid");
  assert.equal(disposable.reasons.includes("disposable_domain"), true);
  assert.equal(dnsOnly.calls.some((c) => c.url.includes("zerobounce")), false);

  // Provider outage is unknown, never valid.
  const outage = await verifyEmailWithProviders("jane@acme.example", { env, db: env.DB, fetchImpl: zbFetch(map, { status: 503 }) });
  assert.equal(outage.status, "unknown");
  assert.equal(outage.verified, false);
  assert.equal(outage.validationStatus, "provider_unavailable");

  // Budget guard prevents ZeroBounce calls and stays unknown.
  const noBudgetEnv = createTestEnv({ ZEROBOUNCE_API_KEY: "zb_key_verify_123" });
  await recordApiUsage(noBudgetEnv.DB, { organizationId: "org_verify", provider: "zerobounce", operation: "test", units: 100, env: noBudgetEnv });
  const budgetFetch = zbFetch(map);
  const limited = await verifyEmailWithProviders("jane@acme.example", { env: noBudgetEnv, db: noBudgetEnv.DB, fetchImpl: budgetFetch });
  assert.equal(limited.status, "unknown");
  assert.equal(limited.validationStatus, "budget_exhausted");
  assert.equal(budgetFetch.calls.some((c) => c.url.includes("zerobounce")), false);
});

test("role-based detection, status normalization and usage metering", async () => {
  assert.equal(isRoleBasedEmail("info@acme.example"), true);
  assert.equal(isRoleBasedEmail("sales@acme.example"), true);
  assert.equal(isRoleBasedEmail("support.team@acme.example"), true);
  assert.equal(isRoleBasedEmail("jane.doe@acme.example"), false);
  assert.equal(normalizeEmailStatus("catch-all"), "catch_all");
  assert.equal(normalizeEmailStatus("CATCHALL"), "catch_all");
  assert.equal(normalizeEmailStatus("weird"), "unknown");
  assert.equal(normalizeEmailStatus(""), "unknown");

  const env = createTestEnv({ ZEROBOUNCE_API_KEY: "zb_key_meter_123" });
  const fetchImpl = zbFetch({ "jane@acme.example": "valid" });
  const res = await verifyEmailWithProviders("jane@acme.example", { env, db: env.DB, organizationId: "org_meter", fetchImpl });
  assert.equal(res.verified, true);
  const row = await env.DB.prepare("SELECT provider, operation, units, status, cost_usd FROM api_usage_events WHERE organization_id = ?").bind("org_meter").first();
  assert.equal(row.provider, "zerobounce");
  assert.equal(row.operation, "validate");
  assert.equal(Number(row.units), 1);
  assert.equal(row.status, "ok");
  assert.ok(Number(row.cost_usd) > 0);
});
