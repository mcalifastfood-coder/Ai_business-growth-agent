import test from "node:test";
import assert from "node:assert/strict";
import { buildGrowthReport } from "../src/growth-report.js";

const base = {
  periodStart: "2026-01-01T00:00:00Z",
  periodEnd: "2026-02-01T00:00:00Z",
  leads: [
    { leadId: "l1", status: "qualified", createdAt: "2026-01-03T00:00:00Z" },
    { leadId: "l2", status: "customer", createdAt: "2025-12-03T00:00:00Z" },
    { leadId: "l3", status: "suppressed", createdAt: "2026-01-05T00:00:00Z" }
  ],
  activities: [
    { eventId: "e1", leadId: "l1", type: "incoming_reply", occurredAt: "2026-01-04T00:00:00Z" },
    { eventId: "e2", leadId: "l1", type: "outgoing_draft", occurredAt: "2026-01-06T00:00:00Z" },
    { eventId: "e3", leadId: "l2", type: "note", occurredAt: "2025-12-10T00:00:00Z" }
  ],
  tasks: [
    { taskId: "t1", leadId: "l1", priority: "high", status: "open", dueAt: "2026-01-15T00:00:00Z" },
    { taskId: "t2", leadId: "l3", priority: "low", status: "completed", dueAt: "2026-01-10T00:00:00Z" }
  ]
};

test("calculates period-scoped metrics from supplied records", () => {
  const report = buildGrowthReport(base);
  assert.equal(report.leads.created, 2);
  assert.equal(report.leads.total, 3);
  assert.equal(report.leads.qualifiedOrBeyond, 2);
  assert.equal(report.leads.customers, 1);
  assert.equal(report.leads.suppressed, 1);
  assert.equal(report.leads.qualificationRate, 0.6667);
  assert.equal(report.engagement.replies, 1);
  assert.equal(report.engagement.outgoingDrafts, 1);
  assert.equal(report.tasks.open, 1);
  assert.equal(report.tasks.overdueAtPeriodEnd, 1);
  assert.equal(report.sendAuthorized, false);
});

test("empty data produces zero rates without division errors", () => {
  const report = buildGrowthReport({
    periodStart: base.periodStart, periodEnd: base.periodEnd,
    leads: [], activities: [], tasks: []
  });
  assert.equal(report.leads.qualificationRate, 0);
  assert.equal(report.engagement.replies, 0);
  assert.equal(report.tasks.overdueAtPeriodEnd, 0);
});

test("rejects invalid period, duplicate identifiers, and unknown statuses", () => {
  assert.throws(() => buildGrowthReport({ ...base, periodStart: base.periodEnd }), /earlier/);
  assert.throws(() => buildGrowthReport({ ...base, leads: [base.leads[0], base.leads[0]] }), /unique/);
  assert.throws(() => buildGrowthReport({ ...base, leads: [{ ...base.leads[0], status: "maybe" }] }), /status/);
  assert.throws(() => buildGrowthReport({ ...base, activities: [base.activities[0], base.activities[0]] }), /unique/);
});

test("rejects activities and tasks with unknown lead ownership", () => {
  assert.throws(() => buildGrowthReport({ ...base, activities: [
    { ...base.activities[0], leadId: "missing" }
  ] }), /supplied lead/);
  assert.throws(() => buildGrowthReport({ ...base, tasks: [
    { ...base.tasks[0], leadId: "missing" }
  ] }), /supplied lead/);
});

test("rejects malformed dates and invalid task states", () => {
  assert.throws(() => buildGrowthReport({ ...base, leads: [
    { ...base.leads[0], createdAt: "not-a-date" }
  ] }), /date-time/);
  assert.throws(() => buildGrowthReport({ ...base, tasks: [
    { ...base.tasks[0], status: "sent" }
  ] }), /task status/);
});

test("does not claim revenue, external analytics, or send authorization", () => {
  const report = buildGrowthReport(base);
  assert.match(report.dataScope, /not live analytics/);
  assert.equal("revenue" in report, false);
  assert.equal(report.humanReviewRequired, true);
  assert.equal(report.sendAuthorized, false);
});
