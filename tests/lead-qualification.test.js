import test from "node:test";
import assert from "node:assert/strict";
import { scoreLead, scoreBuyingSignals, parseEmployeeCount, employeeBandPoints } from "../src/lead-qualification.js";

const NOW = new Date("2026-12-23T00:00:00.000Z");

test("scoreLead combines company, domain, decision-maker, contact quality and documented signals", () => {
  const result = scoreLead({
    company: {
      name: "Acme Robotics", website: "https://acme-robotics.example", industry: "Marketing agency",
      employeeCount: "51-200", rating: 4.6, reviewCount: 150, businessStatus: "OPERATIONAL"
    },
    contact: { name: "Jane Doe", title: "Founder", email: "jane@acme-robotics.example", emailStatus: "valid", roleBased: false },
    signals: [{ type: "funding", title: "Acme Robotics raises $5M seed round", url: "https://news.example/acme-funding", publishedAt: "2026-12-01T00:00:00.000Z" }],
    identityVerified: true,
    now: NOW
  });
  const byKey = Object.fromEntries(result.factors.map((f) => [f.key, f]));
  assert.equal(byKey.companyActivityFit.points, 16);
  assert.equal(byKey.domainNeedFit.points, 20);
  assert.equal(byKey.decisionMaker.points, 20);
  assert.equal(byKey.contactDataQuality.points, 20);
  assert.equal(byKey.buyingSignals.points, 10);
  assert.equal(byKey.buyingSignals.evidence.includes("https://news.example/acme-funding"), true);
  assert.equal(result.score, 86);
  assert.equal(result.band, "high");
  assert.equal(result.emailValidity.valid, true);
  assert.equal(result.emailValidity.status, "valid");
  assert.equal(result.buyingIntent.points, 10);
  assert.equal(result.buyingIntent.level, "medium");
  assert.equal(result.buyingIntent.signalCount, 1);
  assert.equal(result.qualifiedForReview, true);
  assert.equal(result.outreachAuthorized, false);
  assert.equal(result.identityVerified, true);
  assert.equal(result.missingEvidence.includes("Decision maker name and role"), false);
});

test("a valid email is never treated as buying intent and never authorizes outreach", () => {
  const result = scoreLead({
    company: { name: "Quiet Co", website: "https://quiet.example" },
    contact: { name: null, title: null, email: "info@quiet.example", emailStatus: "valid", roleBased: true },
    signals: [],
    now: NOW
  });
  const byKey = Object.fromEntries(result.factors.map((f) => [f.key, f]));
  assert.equal(result.emailValidity.valid, true);
  assert.equal(result.emailValidity.status, "valid");
  assert.equal(result.buyingIntent.points, 0);
  assert.equal(result.buyingIntent.level, "none");
  assert.equal(byKey.buyingSignals.points, 0);
  assert.equal(byKey.contactDataQuality.points, 14);
  assert.equal(byKey.decisionMaker.points, 5);
  assert.equal(result.score < 50, true);
  assert.equal(result.qualifiedForReview, false);
  assert.equal(result.outreachAuthorized, false);
  assert.equal(result.nextStep, "Human review required before any outreach");
  assert.equal(byKey.decisionMaker.evidence, "Role-based contact only");
  assert.ok(result.missingEvidence.includes("Documented buying signal"));
  assert.ok(result.missingEvidence.includes("Industry / need fit evidence"));
});

test("unverified and catch-all emails score lower than valid and missing evidence is listed", () => {
  const base = {
    company: { name: "Beta Co", website: "https://beta.example", industry: "Software", employeeCount: "11-50" },
    contact: { name: "Sam Lee", title: "Marketing Director", email: "sam@beta.example" },
    signals: [],
    now: NOW
  };
  const valid = scoreLead({ ...base, contact: { ...base.contact, emailStatus: "valid", roleBased: false } });
  const catchAll = scoreLead({ ...base, contact: { ...base.contact, emailStatus: "catch_all", roleBased: false } });
  const unknown = scoreLead({ ...base, contact: { ...base.contact, emailStatus: "unknown", roleBased: false } });
  const invalid = scoreLead({ ...base, contact: { ...base.contact, emailStatus: "invalid", roleBased: false } });
  const points = (r) => r.factors.find((f) => f.key === "contactDataQuality").points;
  assert.equal(points(valid), 20);
  assert.equal(points(catchAll), 8);
  assert.equal(points(unknown), 4);
  assert.equal(points(invalid), 0);
  assert.equal(valid.emailValidity.valid, true);
  assert.equal(catchAll.emailValidity.valid, false);
  assert.equal(unknown.emailValidity.valid, false);
  const none = scoreLead({ company: { name: "Empty" }, contact: {}, signals: [], now: NOW });
  assert.equal(none.score, 0);
  assert.equal(none.band, "low");
  assert.ok(none.missingEvidence.includes("Verified email address"));
  assert.ok(none.missingEvidence.includes("Company size or activity data"));
});

test("buying signals require a title and URL, are classified and decay with age", () => {
  const fresh = scoreBuyingSignals([
    { type: "funding", title: "Raises seed round", url: "https://news.example/1", publishedAt: "2026-12-01T00:00:00.000Z" },
    { type: "expansion", title: "Opens new office", url: "https://news.example/2", publishedAt: "2026-12-10T00:00:00.000Z" },
    { type: "hiring", title: "No URL signal" }
  ], NOW);
  assert.equal(fresh.points, 18);
  assert.equal(fresh.level, "high");
  assert.equal(fresh.signalCount, 2);
  assert.equal(fresh.evidence.length, 2);

  const old = scoreBuyingSignals([
    { type: "funding", title: "Old funding", url: "https://news.example/3", publishedAt: "2024-01-01T00:00:00.000Z" }
  ], NOW);
  assert.equal(old.points, 4);
  assert.equal(old.level, "low");

  const unknownType = scoreBuyingSignals([
    { type: "something_else", title: "Company news", url: "https://news.example/4", collectedAt: "2026-12-20T00:00:00.000Z" }
  ], NOW);
  assert.equal(unknownType.evidence[0].type, "general_news");
  assert.equal(unknownType.points, 3);
  assert.equal(scoreBuyingSignals([], NOW).points, 0);
});

test("employee count parsing maps bands consistently", () => {
  assert.equal(parseEmployeeCount("51-200"), 200);
  assert.equal(parseEmployeeCount("1,000+"), 1000);
  assert.equal(parseEmployeeCount(45), 45);
  assert.equal(parseEmployeeCount("sole proprietor"), 1);
  assert.equal(parseEmployeeCount(""), null);
  assert.equal(employeeBandPoints("51-200"), 12);
  assert.equal(employeeBandPoints("1,000+"), 18);
  assert.equal(employeeBandPoints("11-50"), 8);
  assert.equal(employeeBandPoints("1-10"), 4);
  assert.equal(employeeBandPoints(null), null);
});
