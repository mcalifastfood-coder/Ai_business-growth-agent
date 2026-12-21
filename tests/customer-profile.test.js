import test from "node:test";
import assert from "node:assert/strict";
import { buildCustomerProfile } from "../src/customer-profile.js";

const customer = (overrides = {}) => ({
  customerId: "lead-1",
  company: "Example Co",
  contactName: "Alex",
  email: "ALEX@EXAMPLE.COM",
  status: "qualified",
  contactPermitted: true,
  ...overrides
});

test("normalizes customer details and summarizes supplied timeline", () => {
  const profile = buildCustomerProfile(customer(), {
    leadId: "lead-1",
    suppressed: false,
    events: [
      { occurredAt: "2026-01-01T00:00:00.000Z" },
      { occurredAt: "2026-01-02T00:00:00.000Z" }
    ]
  });
  assert.equal(profile.email, "alex@example.com");
  assert.equal(profile.conversationEventCount, 2);
  assert.equal(profile.lastActivityAt, "2026-01-02T00:00:00.000Z");
  assert.equal(profile.sendAuthorized, false);
});

test("requires explicit contact permission", () => {
  assert.throws(() => buildCustomerProfile(customer({ contactPermitted: undefined })), /explicit boolean/);
});

test("suppression overrides permission and status", () => {
  const profile = buildCustomerProfile(customer(), {
    leadId: "lead-1",
    suppressed: true,
    events: [{ occurredAt: "2026-01-01T00:00:00.000Z" }]
  });
  assert.equal(profile.suppressed, true);
  assert.equal(profile.status, "suppressed");
  assert.equal(profile.nextStep, "No outreach: contact is suppressed");
  assert.equal(profile.sendAuthorized, false);
});

test("rejects mismatched conversation and invalid customer fields", () => {
  assert.throws(() => buildCustomerProfile(customer(), {
    leadId: "another-lead", events: [], suppressed: false
  }), /timeline for this customer/);
  assert.throws(() => buildCustomerProfile(customer({ email: "not-an-email" })), /valid email/);
  assert.throws(() => buildCustomerProfile(customer({ status: "unknown" })), /unsupported/);
  assert.throws(() => buildCustomerProfile(customer({ company: " " })), /non-empty/);
});

test("without a timeline the profile remains safe and review-gated", () => {
  const profile = buildCustomerProfile(customer({ contactPermitted: false }));
  assert.equal(profile.conversationEventCount, 0);
  assert.equal(profile.lastActivityAt, null);
  assert.equal(profile.humanReviewRequired, true);
  assert.equal(profile.sendAuthorized, false);
});
