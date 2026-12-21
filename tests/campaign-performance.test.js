import test from "node:test";
import assert from "node:assert/strict";
import { buildCampaignPerformance } from "../src/campaign-performance.js";

const sample = {
  campaigns: [
    { campaignId: "c1", name: "Spring outreach", sent: 100, replies: 20, qualifiedLeads: 8, customers: 2 },
    { campaignId: "c2", name: "Referral follow-up", sent: 50, replies: 10, qualifiedLeads: 5, customers: 1 }
  ]
};

test("calculates campaign funnel rates and aggregate totals", () => {
  const report = buildCampaignPerformance(sample);
  assert.equal(report.campaigns[0].replyRate, 0.2);
  assert.equal(report.campaigns[0].customerRateFromSent, 0.02);
  assert.deepEqual(report.totals, {
    sent: 150, replies: 30, qualifiedLeads: 13, customers: 3,
    replyRate: 0.2, customerRateFromSent: 0.02
  });
  assert.equal(report.sendAuthorized, false);
});

test("handles empty campaigns and zero denominators", () => {
  const report = buildCampaignPerformance({ campaigns: [
    { campaignId: "c0", name: "Empty", sent: 0, replies: 0, qualifiedLeads: 0, customers: 0 }
  ] });
  assert.equal(report.campaigns[0].replyRate, 0);
  assert.equal(report.totals.customerRateFromSent, 0);
});

test("rejects duplicate IDs, missing identity, and invalid counts", () => {
  assert.throws(() => buildCampaignPerformance({ campaigns: [sample.campaigns[0], sample.campaigns[0]] }), /unique/);
  assert.throws(() => buildCampaignPerformance({ campaigns: [{ ...sample.campaigns[0], name: "" }] }), /name/);
  assert.throws(() => buildCampaignPerformance({ campaigns: [{ ...sample.campaigns[0], sent: -1 }] }), /non-negative/);
  assert.throws(() => buildCampaignPerformance({ campaigns: [{ ...sample.campaigns[0], replies: 101 }] }), /funnel/);
});

test("rejects impossible funnel ordering and oversized input", () => {
  assert.throws(() => buildCampaignPerformance({ campaigns: [
    { ...sample.campaigns[0], customers: 9 }
  ] }), /funnel/);
  assert.throws(() => buildCampaignPerformance({ campaigns: new Array(1001).fill(sample.campaigns[0]) }), /at most/);
});

test("does not invent revenue or authorize sending", () => {
  const report = buildCampaignPerformance(sample);
  assert.equal("revenue" in report, false);
  assert.match(report.comparisonBasis, /not independently verified/);
  assert.equal(report.humanReviewRequired, true);
  assert.equal(report.sendAuthorized, false);
});
