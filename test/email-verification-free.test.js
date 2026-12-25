import test from "node:test";
import assert from "node:assert/strict";
import { verifyEmailWithProviders } from "../src/email-verification.js";

function mxFetch(answer = [{ name: "example.com", type: 15, TTL: 300, data: "10 mx.example.com." }]) {
  let calls = 0;
  const fetchImpl = async (url) => {
    calls += 1;
    assert.match(String(url), /^https:\/\/cloudflare-dns\.com\/dns-query\?/);
    return new Response(JSON.stringify({ Status: 0, Answer: answer }), {
      status: 200,
      headers: { "content-type": "application/dns-json" }
    });
  };
  return { fetchImpl, getCalls: () => calls };
}

test("free-only mode treats MX as domain routing, not mailbox verification", async () => {
  const mock = mxFetch();
  const result = await verifyEmailWithProviders("person@example.com", {
    env: { FREE_EMAIL_VERIFICATION_ONLY: "1", ZEROBOUNCE_API_KEY: "must-not-be-used" },
    fetchImpl: mock.fetchImpl
  });
  assert.equal(result.status, "unknown");
  assert.equal(result.verified, false);
  assert.equal(result.providerVerified, false);
  assert.equal(result.validationLevel, "free_mx");
  assert.equal(result.validationStatus, "mailbox_unverified");
  assert.ok(result.reasons.includes("mx_present_mailbox_unverified"));
  assert.equal(mock.getCalls(), 1, "only the DNS-over-HTTPS lookup should run");
});

test("free-only mode rejects domains without MX records", async () => {
  const mock = mxFetch([]);
  const result = await verifyEmailWithProviders("person@example.com", {
    env: { FREE_EMAIL_VERIFICATION_ONLY: "true" },
    fetchImpl: mock.fetchImpl
  });
  assert.equal(result.status, "invalid");
  assert.equal(result.validationStatus, "no_mx");
  assert.equal(result.verified, false);
});

test("free-only mode rejects disposable domains before network lookup", async () => {
  const mock = mxFetch();
  const result = await verifyEmailWithProviders("person@mailinator.com", {
    env: { FREE_EMAIL_VERIFICATION_ONLY: "1" },
    fetchImpl: mock.fetchImpl
  });
  assert.equal(result.status, "invalid");
  assert.equal(result.disposable, true);
  assert.equal(mock.getCalls(), 0);
});

test("skipZeroBounce never upgrades MX-only evidence to a verified mailbox", async () => {
  const mock = mxFetch();
  const result = await verifyEmailWithProviders("person@example.com", {
    skipZeroBounce: true,
    fetchImpl: mock.fetchImpl
  });
  assert.equal(result.status, "unknown");
  assert.equal(result.verified, false);
  assert.equal(result.providerVerified, false);
  assert.equal(result.validationStatus, "mailbox_unverified");
});

test("maintained CC0 blocklist catches domains beyond the original short list", async () => {
  const { isDisposableDomain } = await import("../src/email-address-verification.js");
  assert.equal(isDisposableDomain("0-mail.com"), true);
  assert.equal(isDisposableDomain("sub.mailinator.com"), true);
  assert.equal(isDisposableDomain("company.example"), false);
});
