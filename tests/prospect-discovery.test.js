import test from "node:test";
import assert from "node:assert/strict";
import { validateDiscoveredProspects, isAllowedDiscoveryCountry } from "../src/prospect-discovery.js";

test("validateDiscoveredProspects validates records", () => {
  const records = validateDiscoveredProspects([{
    companyName: "Acme",
    website: "https://acme.com",
    country: "USA",
    businessEmail: "ceo@acme.com",
    source: "public directory",
    sourceUrl: "https://example.com/acme",
    collectedAt: "2026-01-01T00:00:00.000Z"
  }]);
  assert.equal(records.length, 1);
  assert.equal(records[0].outreachAuthorized, false);
});

test("validateDiscoveredProspects rejects unsupported country", () => {
  assert.throws(() => validateDiscoveredProspects([{
    companyName: "Acme", website: "https://acme.com", country: "Mars",
    source: "x", sourceUrl: "https://example.com", collectedAt: "2026-01-01T00:00:00.000Z"
  }]));
});

test("isAllowedDiscoveryCountry", () => {
  assert.equal(isAllowedDiscoveryCountry("Canada"), true);
  assert.equal(isAllowedDiscoveryCountry("Mars"), false);
});