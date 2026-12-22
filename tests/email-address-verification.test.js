import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeEmail,
  isValidSyntax,
  isDisposableDomain,
  extractDomain,
  detectDuplicates,
  duplicateEmails,
  verifyEmail,
  verificationStatus
} from "../src/email-address-verification.js";

test("normalizeEmail trims and lowercases", () => {
  assert.equal(normalizeEmail("  Foo@Bar.COM "), "foo@bar.com");
  assert.equal(normalizeEmail(""), null);
  assert.equal(normalizeEmail(123), null);
});

test("isValidSyntax rejects invalid", () => {
  assert.equal(isValidSyntax("user@example.com"), true);
  assert.equal(isValidSyntax("not-an-email"), false);
  assert.equal(isValidSyntax("a@b"), false);
});

test("isDisposableDomain detects disposable", () => {
  assert.equal(isDisposableDomain("mailinator.com"), true);
  assert.equal(isDisposableDomain("example.com"), false);
});

test("extractDomain returns domain", () => {
  assert.equal(extractDomain("user@example.com"), "example.com");
});

test("detectDuplicates counts duplicates", () => {
  const counts = detectDuplicates(["a@b.com", "A@B.COM", "c@d.com"]);
  assert.equal(counts.get("a@b.com"), 2);
  assert.deepEqual(duplicateEmails(["a@b.com", "A@B.COM", "c@d.com"]), ["a@b.com"]);
});

test("verifyEmail invalid syntax unverified", async () => {
  const r = await verifyEmail("not-email");
  assert.equal(r.verified, false);
  assert.equal(r.syntaxValid, false);
});

test("verifyEmail disposable domain", async () => {
  const r = await verifyEmail("x@mailinator.com");
  assert.equal(r.disposable, true);
  assert.equal(r.verified, false);
});

test("verifyEmail with mocked MX returns verified", async () => {
  const fetchImpl = async () => ({ ok: true, json: async () => ({ Answer: [{ data: "10 mail.example.com." }] }) });
  const r = await verifyEmail("user@example.com", { fetchImpl });
  assert.equal(r.verified, true);
  assert.equal(r.mx.ok, true);
});

test("verificationStatus", () => {
  assert.equal(verificationStatus({ verified: true }), "verified");
  assert.equal(verificationStatus({ verified: false, disposable: true }), "disposable");
});