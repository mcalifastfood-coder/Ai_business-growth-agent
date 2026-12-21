import test from "node:test";
import assert from "node:assert/strict";
import { buildGrowthRecommendations } from "../src/growth-recommendations.js";

const input = {
  campaigns: [
    { campaignId: "c-low", name: "Low reply campaign", sent: 100, replies: 2, qualifiedLeads: 0, customers: 0 },
    { campaignId: "c-convert", name: "Qualified pipeline", sent: 30, replies: 10, qualifiedLeads: 6, customers: 0 }
  ],
  leads: [
    { leadId: "l1", company: "Northwind", status: "interested", suppressed: false, contactPermitted: true },
    { leadId: "l2", company: "Do not contact", status: "interested", suppressed: true, contactPermitted: true },
    { leadId: "l3", status: "in_conversation", suppressed: false, contactPermitted: false }
  ],
  tasks: [
    { taskId: "t1", title: "Review reply", status: "open", overdue: true },
    { taskId: "t2", title: "Completed task", status: "completed", overdue: true }
  ]
};

test("creates explainable campaign, lead and overdue-task recommendations", () => {
  const result = buildGrowthRecommendations(input);
  assert.equal(result.count, 4);
  assert.deepEqual(result.recommendations.map((item) => item.id), [
    "campaign-reply-c-low", "lead-review-l1", "task-overdue-t1", "campaign-conversion-c-convert"
  ]);
  assert.equal(result.recommendations[0].priority, "high");
  assert.equal(result.sendAuthorized, false);
});

test("does not recommend outreach for suppressed or non-permitted leads", () => {
  const result = buildGrowthRecommendations({ leads: input.leads });
  assert.equal(result.count, 1);
  assert.equal(result.recommendations[0].id, "lead-review-l1");
});

test("returns an empty recommendation list for empty inputs", () => {
  const result = buildGrowthRecommendations({});
  assert.deepEqual(result.recommendations, []);
  assert.equal(result.count, 0);
});

test("rejects duplicate identifiers, missing consent flags and inconsistent campaign counts", () => {
  assert.throws(() => buildGrowthRecommendations({
    leads: [input.leads[0], input.leads[0]]
  }), /unique/);
  assert.throws(() => buildGrowthRecommendations({
    leads: [{ leadId: "l", status: "interested", suppressed: false }]
  }), /explicit booleans/);
  assert.throws(() => buildGrowthRecommendations({
    campaigns: [{ campaignId: "c", name: "Bad", sent: 1, replies: 2, qualifiedLeads: 0, customers: 0 }]
  }), /inconsistent/);
});

test("rejects duplicate task IDs and invalid task status", () => {
  assert.throws(() => buildGrowthRecommendations({
    tasks: [input.tasks[0], input.tasks[0]]
  }), /unique/);
  assert.throws(() => buildGrowthRecommendations({
    tasks: [{ taskId: "t", status: "sent", overdue: false }]
  }), /status/);
});

test("never authorizes automatic sending", () => {
  const result = buildGrowthRecommendations(input);
  assert.equal(result.humanReviewRequired, true);
  assert.equal(result.sendAuthorized, false);
  assert.match(result.basis, /no prediction or external verification/);
});
