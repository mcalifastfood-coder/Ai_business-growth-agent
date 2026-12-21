import test from "node:test";
import assert from "node:assert/strict";
import { createCsrfToken, serializeCsrfCookie, validateCsrfRequest } from "../src/csrf-protection.js";

test("creates a random 256-bit base64url CSRF token", () => {
  const a = createCsrfToken();
  const b = createCsrfToken();
  assert.match(a, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(a, b);
});

test("serializes a host-only strict CSRF cookie readable by same-origin code", () => {
  const token = "a".repeat(43);
  assert.equal(
    serializeCsrfCookie(token, { maxAgeSeconds: 900 }),
    `__Host-csrf=${token}; Path=/; Max-Age=900; Secure; SameSite=Strict`
  );
  assert.throws(() => serializeCsrfCookie("bad"), /invalid_csrf_token/);
  assert.throws(() => serializeCsrfCookie(token, { maxAgeSeconds: 30 }), /invalid_csrf_cookie_max_age/);
});

test("allows safe methods without a CSRF token", () => {
  for (const method of ["GET", "HEAD", "OPTIONS"]) {
    assert.deepEqual(validateCsrfRequest({ method }), { allowed: true, reason: "safe_method" });
  }
});

test("requires exact origin and matching double-submit tokens for unsafe methods", () => {
  const token = "b".repeat(43);
  const base = {
    method: "POST",
    origin: "https://app.example.com",
    expectedOrigin: "https://app.example.com",
    cookieHeader: `__Host-csrf=${token}`,
    csrfHeader: token
  };
  assert.deepEqual(validateCsrfRequest(base), { allowed: true, reason: "validated" });
  assert.equal(validateCsrfRequest({ ...base, origin: "https://evil.example" }).reason, "origin_mismatch");
  assert.equal(validateCsrfRequest({ ...base, csrfHeader: "c".repeat(43) }).reason, "csrf_token_mismatch");
  assert.equal(validateCsrfRequest({ ...base, cookieHeader: `__Host-csrf=${token}; __Host-csrf=${token}` }).allowed, false);
});

test("rejects missing, opaque, and non-origin expected URLs", () => {
  const token = "d".repeat(43);
  const base = { method: "DELETE", cookieHeader: `__Host-csrf=${token}`, csrfHeader: token };
  assert.equal(validateCsrfRequest({ ...base, origin: "null", expectedOrigin: "https://app.example.com" }).allowed, false);
  assert.equal(validateCsrfRequest({ ...base, origin: "https://app.example.com", expectedOrigin: "https://app.example.com/path" }).allowed, false);
  assert.equal(validateCsrfRequest({ ...base, origin: "https://app.example.com" }).allowed, false);
});
