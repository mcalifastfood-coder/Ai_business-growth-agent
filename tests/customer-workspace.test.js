import test from "node:test";
import assert from "node:assert/strict";
import { buildCustomerWorkspace } from "../src/customer-workspace.js";

const customer = {
  customerId: "lead-1",
  company: "Example Co",
  status: "qualified",
  contactPermitted: true
};

test("composes customer, conversation, and task summaries", () => {
  const result = buildCustomerWorkspace(
    customer,
    { leadId: "lead-1", events: [{ eventId: "e1" }], suppressed: false },
    { customerId: "lead-1", total: 2, open: 1, overdue: 1, blocked: 0, tasks: [] }
  );
  assert.equal(result.customer.company, "Example Co");
  assert.equal(result.conversation.eventCount, 1);
  assert.equal(result.tasks.overdue, 1);
  assert.equal(result.attentionRequired, true);
  assert.equal(result.sendAuthorized, false);
});

test("defaults missing conversation and task summaries safely", () => {
  const result = buildCustomerWorkspace(customer, null, null);
  assert.equal(result.conversation.eventCount, 0);
  assert.equal(result.tasks.total, 0);
  assert.equal(result.attentionRequired, false);
  assert.equal(result.sendAuthorized, false);
});

test("rejects mismatched customer ownership and malformed task summaries", () => {
  assert.throws(() => buildCustomerWorkspace(customer,
    { leadId: "lead-2", events: [], suppressed: false }, null), /different customer/);
  assert.throws(() => buildCustomerWorkspace(customer, null,
    { customerId: "lead-2", total: 0, open: 0, overdue: 0, blocked: 0, tasks: [] }), /different customer/);
  assert.throws(() => buildCustomerWorkspace(customer, null,
    { customerId: "lead-1", total: -1, open: 0, overdue: 0, blocked: 0, tasks: [] }), /valid task summary/);
});

test("suppression always requires attention and never authorizes sending", () => {
  const result = buildCustomerWorkspace(
    { ...customer, status: "suppressed" }, null, null
  );
  assert.equal(result.attentionRequired, true);
  assert.equal(result.customer.suppressed, true);
  assert.equal(result.sendAuthorized, false);
});
