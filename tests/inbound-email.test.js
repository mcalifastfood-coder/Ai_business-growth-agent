import test from "node:test";
import assert from "node:assert/strict";
import { parseInboundPayload, classifyInboundEmail, verifyHmacSignature } from "../src/inbound-email.js";

test("parseInboundPayload handles resend shape", () => {
  const p = parseInboundPayload({ type: "email.received", data: { from: "x@y.com", to: "reply@z.com", subject: "hi", text: "interested", email_id: "evt1" } });
  assert.equal(p.from, "x@y.com");
  assert.equal(p.providerEventId, "evt1");
});

test("classifyInboundEmail detects opt-out", () => {
  const r = classifyInboundEmail("please unsubscribe me");
  assert.equal(r.classification, "opt_out");
  assert.equal(r.suppressContact, true);
});

test("verifyHmacSignature validates correct signature", async () => {
  const secret = "s3cret";
  const body = "hello";
  const subtle = crypto.subtle;
  const key = await subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await subtle.sign("HMAC", key, new TextEncoder().encode(body));
  const hex = [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, "0")).join("");
  assert.equal(await verifyHmacSignature(secret, body, hex), true);
  assert.equal(await verifyHmacSignature(secret, body, "bad"), false);
});