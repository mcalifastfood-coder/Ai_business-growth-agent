import test from "node:test";
import assert from "node:assert/strict";
import { readSessionCookie, serializeClearedSessionCookie, serializeSessionCookie } from "../src/session-cookie.js";

const token = "eyJ2IjoxLCJzdWIiOiJ1c2VyLTEifQ." + "a".repeat(43);

test("serializes a host-only secure HttpOnly session cookie", () => {
  const value = serializeSessionCookie(token, { maxAgeSeconds: 1800 });
  assert.equal(value, `__Host-sid=${token}; Path=/; Max-Age=1800; HttpOnly; Secure; SameSite=Lax`);
  assert.equal(value.includes("Domain="), false);
});

test("rejects malformed tokens and unsafe lifetimes", () => {
  assert.throws(() => serializeSessionCookie("not-a-token"), /invalid_session_cookie_token/);
  assert.throws(() => serializeSessionCookie(token, { maxAgeSeconds: 59 }), /invalid_session_cookie_max_age/);
  assert.throws(() => serializeSessionCookie(token, { maxAgeSeconds: 604801 }), /invalid_session_cookie_max_age/);
});

test("reads one session cookie among unrelated cookies", () => {
  assert.equal(readSessionCookie(`theme=dark; __Host-sid=${token}; locale=en`), token);
});

test("fails closed on duplicate, malformed, and oversized session cookies", () => {
  assert.equal(readSessionCookie(`__Host-sid=${token}; __Host-sid=${token}`), null);
  assert.equal(readSessionCookie("__Host-sid=bad"), null);
  assert.equal(readSessionCookie("x".repeat(8193)), null);
  assert.equal(readSessionCookie(null), null);
});

test("clears the session cookie with matching attributes", () => {
  assert.equal(
    serializeClearedSessionCookie(),
    "__Host-sid=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=Lax"
  );
});
