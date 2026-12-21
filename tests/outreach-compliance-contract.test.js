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

test("compliance document does not claim sending features are implemented", () => {
  assert.match(compliance, /outbound email sending is disabled, no email provider is activated, and no provider webhooks or unsubscribe-link endpoints exist yet/i);
  assert.match(compliance, /Automated prospect discovery\/collection and third-party enrichment are not implemented/i);
});
