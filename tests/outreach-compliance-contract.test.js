import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const compliance = await readFile(new URL("../docs/OUTREACH_COMPLIANCE_GATES.md", import.meta.url), "utf8");

test("prospect records require provenance and permitted-use context", () => {
  for (const phrase of ["source URL", "collection timestamp", "permitted-use classification", "Avoid collecting sensitive personal data"]) {
    assert.ok(compliance.includes(phrase), `Missing prospect provenance/privacy control: ${phrase}`);
  }
});

test("outreach requires suppression, human approval, and idempotent sending", () => {
  for (const phrase of ["suppression list", "explicitly approves the send", "Retries are idempotent", "valid opt-out method"]) {
    assert.ok(compliance.includes(phrase), `Missing send gate: ${phrase}`);
  }
});

test("outreach compliance must be reviewed for each market and channel", () => {
  for (const phrase of ["CAN-SPAM", "CASL", "UK GDPR/PECR", "provider/platform terms"]) {
    assert.ok(compliance.includes(phrase), `Missing market review requirement: ${phrase}`);
  }
});

test("compliance document states the operator gates for real sending and discovery", () => {
  assert.match(compliance, /requires explicit operator enablement/i);
  assert.match(compliance, /while `OUTREACH_TEST_RECIPIENTS` is set, only allowlisted controlled test inboxes receive mail/i);
  assert.match(compliance, /Autonomous source-backed discovery .* and website enrichment .* are implemented/i);
  assert.match(compliance, /Real marketing sending to non-allowlisted recipients and real PayPal charges remain owner-gated/i);
});
