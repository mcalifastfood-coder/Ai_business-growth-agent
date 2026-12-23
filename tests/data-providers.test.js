import test from "node:test";
import assert from "node:assert/strict";
import { searchGooglePlaces } from "../src/data-providers/google-places.js";
import {
  discoverCompaniesWithSerper, searchBuyingSignals, findDecisionMakersWithSerper
} from "../src/data-providers/serper.js";
import { runApifyGoogleMaps } from "../src/data-providers/apify.js";
import { searchQuickEnrichContacts } from "../src/data-providers/quickenrich.js";
import { validateEmailWithZeroBounce } from "../src/data-providers/zerobounce.js";
import {
  dedupeCandidates, searchCompaniesFromDataProviders, dataProviderStatus, runDataProviderDiagnostics
} from "../src/data-providers/index.js";
import { runMeteredProviderCall, canSpendProviderBudget, recordApiUsage, dailyLimitFor } from "../src/api-usage.js";
import { createTestEnv } from "./helpers/harness.js";

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function mockFetch(handler) {
  const calls = [];
  const fetchImpl = async (input, init = {}) => {
    const url = typeof input === "string" ? input : input.url;
    const method = (init.method || "GET").toUpperCase();
    const headers = {};
    for (const [k, v] of Object.entries(init.headers || {})) headers[k.toLowerCase()] = v;
    const call = { url, method, headers, body: typeof init.body === "string" ? init.body : null };
    calls.push(call);
    return handler(call);
  };
  fetchImpl.calls = calls;
  return fetchImpl;
}

test("Google Places maps active businesses and sends the key in a header only", async () => {
  const key = "google_places_secret_key_123";
  const fetchImpl = mockFetch(({ url, method, headers, body }) => {
    assert.equal(url, "https://places.googleapis.com/v1/places:searchText");
    assert.equal(method, "POST");
    assert.equal(headers["x-goog-api-key"], key);
    assert.ok(headers["x-goog-fieldmask"].includes("places.websiteUri"));
    const parsed = JSON.parse(body);
    assert.equal(parsed.textQuery, "marketing agency in United States");
    return jsonResponse({
      places: [
        {
          id: "place_1", displayName: { text: "Acme Robotics" }, websiteUri: "https://acme-robotics.example/",
          primaryTypeDisplayName: { text: "Marketing agency" }, rating: 4.7, userRatingCount: 120,
          businessStatus: "OPERATIONAL", googleMapsUri: "https://maps.google.com/?cid=1",
          nationalPhoneNumber: "+1 555 0100", formattedAddress: "1 Main St"
        },
        { id: "place_2", displayName: { text: "Closed Co" }, websiteUri: "https://closed.example/", businessStatus: "CLOSED_PERMANENTLY" },
        { id: "place_3", displayName: { text: "No Website" }, businessStatus: "OPERATIONAL" }
      ]
    });
  });
  const result = await searchGooglePlaces({ industry: "marketing agency", country: "United States", limit: 5, env: { GOOGLE_PLACES_API_KEY: key }, fetchImpl });
  assert.equal(result.ok, true);
  assert.equal(result.candidates.length, 1);
  const c = result.candidates[0];
  assert.equal(c.companyName, "Acme Robotics");
  assert.equal(c.website, "https://acme-robotics.example/");
  assert.equal(c.sourceId, "google_places");
  assert.equal(c.source, "Google Places API");
  assert.equal(c.sourceRecordId, "place_1");
  assert.equal(c.sourceUrl, "https://maps.google.com/?cid=1");
  assert.equal(c.rating, 4.7);
  assert.equal(c.reviewCount, 120);
  assert.equal(c.businessStatus, "OPERATIONAL");
  assert.equal(JSON.stringify(result).includes(key), false);
  assert.equal(fetchImpl.calls.some((call) => call.url.includes(key)), false);

  const rejected = await searchGooglePlaces({ query: "x", env: { GOOGLE_PLACES_API_KEY: key }, fetchImpl: mockFetch(() => jsonResponse({ error: "denied" }, 403)) });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.errorCode, "google_places_key_or_request_rejected");
  const notConfigured = await searchGooglePlaces({ query: "x", env: {}, fetchImpl });
  assert.equal(notConfigured.errorCode, "not_configured");
});

test("Serper discovers company websites, documented buying signals and public decision makers", async () => {
  const key = "serper_secret_key_456";
  const searchFetch = mockFetch(({ url, method, headers, body }) => {
    assert.equal(method, "POST");
    assert.equal(headers["x-api-key"], key);
    const q = JSON.parse(body).q;
    if (url === "https://google.serper.dev/search" && q.includes("site:linkedin.com/in")) {
      return jsonResponse({
        organic: [
          { title: "Sam Lee - Marketing Director - Brightline Marketing | LinkedIn", link: "https://www.linkedin.com/in/samlee", snippet: "Sam Lee Marketing Director at Brightline Marketing" },
          { title: "Top 10 agencies", link: "https://www.linkedin.com/in/notaperson", snippet: "list" }
        ]
      });
    }
    if (url === "https://google.serper.dev/search") {
      return jsonResponse({
        organic: [
          { title: "Brightline Marketing | Official Website", link: "https://brightline-marketing.example/", snippet: "B2B marketing agency" },
          { title: "Brightline Marketing on LinkedIn", link: "https://www.linkedin.com/company/brightline", snippet: "social" },
          { title: "Top 10 marketing agencies", link: "https://www.forbes.com/top-agencies", snippet: "list" }
        ]
      });
    }
    if (url === "https://google.serper.dev/news") {
      return jsonResponse({
        news: [
          { title: "Brightline Marketing raises $5M seed round", link: "https://news.example/brightline-funding", snippet: "Brightline Marketing raises seed funding to expand", date: "3 days ago", source: "Tech News" },
          { title: "Unrelated company launches product", link: "https://news.example/other", snippet: "Another company", date: "1 day ago", source: "Tech News" }
        ]
      });
    }
    return jsonResponse({ error: "unexpected" }, 404);
  });

  const env = { SERPER_API_KEY: key };
  const companies = await discoverCompaniesWithSerper({ industry: "marketing", country: "United States", limit: 5, env, fetchImpl: searchFetch });
  assert.equal(companies.ok, true);
  assert.equal(companies.candidates.length, 1);
  assert.equal(companies.candidates[0].companyName, "Brightline Marketing");
  assert.equal(companies.candidates[0].website, "https://brightline-marketing.example/");
  assert.equal(companies.candidates[0].sourceId, "serper");

  const signals = await searchBuyingSignals({ companyName: "Brightline Marketing", website: "https://brightline-marketing.example", env, fetchImpl: searchFetch });
  assert.equal(signals.ok, true);
  assert.equal(signals.signals.length, 1);
  assert.equal(signals.signals[0].type, "funding");
  assert.equal(signals.signals[0].url, "https://news.example/brightline-funding");
  assert.ok(signals.signals[0].publishedAt);
  assert.ok(signals.signals[0].collectedAt);

  const people = await findDecisionMakersWithSerper({ companyName: "Brightline Marketing", website: "https://brightline-marketing.example", env, fetchImpl: searchFetch });
  assert.equal(people.ok, true);
  assert.equal(people.people.length, 1);
  assert.equal(people.people[0].name, "Sam Lee");
  assert.equal(people.people[0].title, "Marketing Director");
  assert.equal(people.people[0].linkedinUrl, "https://www.linkedin.com/in/samlee");
  assert.equal(JSON.stringify({ companies, signals, people }).includes(key), false);
  assert.equal(searchFetch.calls.some((call) => call.url.includes(key)), false);
});

test("Apify, QuickEnrich and ZeroBounce map real responses without leaking keys", async () => {
  const apifyToken = "apify_secret_token_789";
  const apifyFetch = mockFetch(({ url, method, headers, body }) => {
    assert.equal(method, "POST");
    assert.ok(url.startsWith("https://api.apify.com/v2/acts/compass~crawler-google-places/run-sync-get-dataset-items?"));
    assert.equal(url.includes(apifyToken), false);
    assert.equal(headers.authorization, `Bearer ${apifyToken}`);
    const input = JSON.parse(body);
    assert.deepEqual(input.searchStringsArray, ["dental clinic"]);
    assert.equal(input.locationQuery, "Austin, USA");
    assert.equal(input.website, "withWebsite");
    return jsonResponse([
      { title: "Cedar Dental", website: "https://cedar-dental.example", placeId: "ap1", emails: ["hello@cedar-dental.example"], totalScore: 4.8, reviewsCount: 120, categoryName: "Dental clinic" },
      { title: "No Site", placeId: "ap2" }
    ]);
  });
  const apify = await runApifyGoogleMaps({ searchQuery: "dental clinic", location: "Austin, USA", limit: 3, env: { APIFY_API_TOKEN: apifyToken }, fetchImpl: apifyFetch });
  assert.equal(apify.ok, true);
  assert.equal(apify.candidates.length, 1);
  assert.equal(apify.candidates[0].companyName, "Cedar Dental");
  assert.equal(apify.candidates[0].businessEmail, "hello@cedar-dental.example");
  assert.equal(apify.candidates[0].sourceId, "apify");
  assert.equal(apify.units, 2);
  assert.equal(JSON.stringify(apify).includes(apifyToken), false);

  const qeKey = "quickenrich_secret_key_101";
  const qeFetch = mockFetch(({ url, method, headers }) => {
    assert.equal(method, "GET");
    assert.ok(url.startsWith("https://app.quickenrich.io/api/employees/dataset-search?"));
    assert.equal(new URL(url).searchParams.get("has_email"), "1");
    assert.equal(url.includes(qeKey), false);
    assert.equal(headers.authorization, `Bearer ${qeKey}`);
    const params = new URL(url).searchParams;
    assert.equal(params.get("company_url"), "https://acme-robotics.example/");
    return jsonResponse({
      data: { results: [{ emp_id: "emp_1", first_name: "Jane", last_name: "Doe", title: "Founder", email: "jane@acme-robotics.example", employee_count: "51-200", industry: "Robotics", company_url: "https://acme-robotics.example" }] },
      meta: { credits_used: 1 }
    });
  });
  const qe = await searchQuickEnrichContacts({ companyUrl: "https://acme-robotics.example", env: { QUICKENRICH_API_KEY: qeKey }, fetchImpl: qeFetch });
  assert.equal(qe.ok, true);
  assert.equal(qe.contacts.length, 1);
  assert.equal(qe.contacts[0].name, "Jane Doe");
  assert.equal(qe.contacts[0].email, "jane@acme-robotics.example");
  assert.equal(qe.contacts[0].employeeCount, "51-200");
  assert.equal(qe.contacts[0].sourceId, "quickenrich");
  assert.equal(JSON.stringify(qe).includes(qeKey), false);

  const zbKey = "zerobounce_secret_key_202";
  const statuses = { "a@example.com": "valid", "b@example.com": "invalid", "c@example.com": "catch-all", "d@example.com": "unknown", "e@example.com": "spamtrap", "f@example.com": "abuse" };
  const zbFetch = mockFetch(({ url, method, body }) => {
    assert.equal(url, "https://api.zerobounce.net/v2/validate");
    assert.equal(method, "POST");
    const form = new URLSearchParams(body);
    assert.equal(form.get("api_key"), zbKey);
    assert.equal(url.includes(zbKey), false);
    return jsonResponse({ status: statuses[form.get("email")] || "unknown", sub_status: "", processed_at: "2026-12-23T00:00:00Z" });
  });
  const env = { ZEROBOUNCE_API_KEY: zbKey };
  for (const [email, expected] of [["a@example.com", "valid"], ["b@example.com", "invalid"], ["c@example.com", "catch_all"], ["d@example.com", "unknown"], ["e@example.com", "risky"], ["f@example.com", "risky"]]) {
    const res = await validateEmailWithZeroBounce(email, { env, fetchImpl: zbFetch });
    assert.equal(res.ok, true, email);
    assert.equal(res.status, expected, email);
  }
  const denied = await validateEmailWithZeroBounce("a@example.com", { env, fetchImpl: mockFetch(() => jsonResponse({}, 401)) });
  assert.equal(denied.ok, false);
  assert.equal(denied.status, "unknown");
  assert.equal(denied.reason, "zerobounce_credentials_rejected");
});

test("multi-source discovery isolates a failing provider, dedupes and meters usage", async () => {
  const env = createTestEnv({
    GOOGLE_PLACES_API_KEY: "gp_key_isolation",
    SERPER_API_KEY: "serper_key_isolation",
    APIFY_API_TOKEN: "apify_token_isolation",
    SERPER_COST_PER_CALL_USD: "0.002"
  });
  const db = env.DB;
  const fetchImpl = mockFetch(({ url }) => {
    if (url.startsWith("https://places.googleapis.com/")) return jsonResponse({ error: "down" }, 500);
    if (url === "https://google.serper.dev/search") {
      return jsonResponse({ organic: [{ title: "Brightline Marketing | Official Website", link: "https://brightline-marketing.example/", snippet: "agency" }] });
    }
    if (url.startsWith("https://api.apify.com/")) throw new Error("apify_network_down");
    if (url.startsWith("https://app.quickenrich.io/")) return jsonResponse({ data: { results: [] } });
    return jsonResponse({ error: "unexpected" }, 404);
  });
  const result = await searchCompaniesFromDataProviders({
    env, db, organizationId: "org_isolation", industry: "marketing", countryName: "United States",
    sources: ["google_places", "serper", "apify"], limit: 3, fetchImpl
  });
  const byId = Object.fromEntries(result.sources.map((s) => [s.id, s]));
  assert.equal(byId.google_places.status, "error");
  assert.equal(byId.apify.status, "error");
  assert.equal(byId.serper.status, "ok");
  assert.equal(byId.serper.fetched, 1);
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].companyName, "Brightline Marketing");

  const usage = await db.prepare("SELECT provider, operation, units, cost_usd, status FROM api_usage_events WHERE organization_id = ? ORDER BY provider").bind("org_isolation").all();
  const rows = usage.results;
  const serperRow = rows.find((r) => r.provider === "serper" && r.status === "ok");
  assert.ok(serperRow);
  assert.equal(Number(serperRow.cost_usd), 0.002);
  assert.ok(rows.some((r) => r.provider === "google_places" && r.status === "error"));
  assert.ok(rows.some((r) => r.provider === "apify" && r.status === "error"));
  assert.equal(rows.every((r) => r.status === "ok" || Number(r.cost_usd) === 0), true);

  // Daily budget fails closed only for the exhausted provider.
  const budgetEnv = { ...env, SERPER_DAILY_LIMIT: "1" };
  await recordApiUsage(db, { organizationId: "org_isolation", provider: "serper", operation: "test", units: 1, env: budgetEnv });
  const budget = await canSpendProviderBudget(db, budgetEnv, "serper");
  assert.equal(budget.allowed, false);
  assert.equal(budget.reason, "provider_daily_budget_exhausted");
  let called = false;
  const blocked = await runMeteredProviderCall({
    db, env: budgetEnv, provider: "serper", operation: "company_search", organizationId: "org_isolation",
    fn: async () => { called = true; return { ok: true }; }
  });
  assert.equal(blocked.allowed, false);
  assert.equal(called, false);
  assert.equal(dailyLimitFor({ SERPER_DAILY_LIMIT: "7" }, "serper"), 7);
  assert.equal(dailyLimitFor({}, "serper"), 50);
});

test("dedupeCandidates merges sources by domain, keeps provenance and provider status hides key values", async () => {
  const merged = dedupeCandidates([
    { companyName: "Acme Robotics", website: "https://www.acme-robotics.example/", source: "Google Places API", sourceId: "google_places", sourceUrl: "https://maps.google.com/?cid=1", sourceRecordId: "p1", collectedAt: "2026-12-23T00:00:00Z", rating: 4.5 },
    { companyName: "Acme Robotics Inc", website: "https://acme-robotics.example/", source: "Apify Google Maps Scraper", sourceId: "apify", sourceUrl: "https://maps.google.com/?cid=2", sourceRecordId: "ap1", collectedAt: "2026-12-23T00:01:00Z", businessEmail: "info@acme-robotics.example" }
  ]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].provenance.length, 2);
  assert.equal(merged[0].rating, 4.5);
  assert.equal(merged[0].businessEmail, "info@acme-robotics.example");
  assert.equal(merged[0].source, "Google Places API");

  const env = {
    GOOGLE_PLACES_API_KEY: "secret_gp_value", SERPER_API_KEY: "secret_serper_value", APIFY_API_TOKEN: "secret_apify_value",
    QUICKENRICH_API_KEY: "secret_qe_value", ZEROBOUNCE_API_KEY: "secret_zb_value"
  };
  const status = dataProviderStatus(env);
  assert.equal(status.length, 6);
  assert.equal(status.filter((p) => p.id !== "emailverify").every((p) => p.configured), true);
  const serialized = JSON.stringify(status);
  for (const secret of Object.values(env)) assert.equal(serialized.includes(secret), false);
  assert.equal(dataProviderStatus({}).every((p) => p.configured), false);
});

test("runDataProviderDiagnostics probes each provider independently and reports failures safely", async () => {
  const env = createTestEnv({
    GOOGLE_PLACES_API_KEY: "diag_gp_key", SERPER_API_KEY: "diag_serper_key", APIFY_API_TOKEN: "diag_apify_token",
    QUICKENRICH_API_KEY: "diag_qe_key", ZEROBOUNCE_API_KEY: "diag_zb_key", EMAILVERIFY_API_KEY: "diag_ev_key"
  });
  const fetchImpl = mockFetch(({ url }) => {
    if (url.startsWith("https://places.googleapis.com/")) return jsonResponse({ places: [{ id: "p1", displayName: { text: "Diag Co" }, websiteUri: "https://diag.example", businessStatus: "OPERATIONAL" }] });
    if (url === "https://google.serper.dev/search") return jsonResponse({ organic: [{ title: "Diag Co", link: "https://diag.example/" }] });
    if (url.startsWith("https://api.apify.com/")) return jsonResponse([{ title: "Diag Cafe", website: "https://diag-cafe.example" }]);
    if (url.startsWith("https://app.quickenrich.io/")) return jsonResponse({ data: { results: [{ first_name: "Diag", last_name: "Person", title: "CEO", email: "diag@stripe.com" }] } });
    if (url === "https://api.zerobounce.net/v2/validate") return jsonResponse({ status: "valid", sub_status: "" });
    if (url.startsWith("https://app.emailverify.io/")) return jsonResponse({ email: "valid@example.com", status: "valid", sub_status: "permitted" });
    return jsonResponse({ error: "unexpected" }, 404);
  });
  const result = await runDataProviderDiagnostics({ env, db: env.DB, fetchImpl });
  assert.equal(result.results.length, 6);
  for (const r of result.results) {
    assert.equal(r.configured, true, r.id);
    assert.equal(r.status, "ok", `${r.id}: ${r.errorCode}`);
    assert.ok(r.sampleCount >= 0);
  }
  const zb = result.results.find((r) => r.id === "zerobounce");
  assert.equal(zb.emailStatus, "valid");
  const serialized = JSON.stringify(result);
  for (const secret of ["diag_gp_key", "diag_serper_key", "diag_apify_token", "diag_qe_key", "diag_zb_key"]) {
    assert.equal(serialized.includes(secret), false);
  }

  const partial = await runDataProviderDiagnostics({
    env, db: env.DB,
    fetchImpl: mockFetch(({ url }) => {
      if (url.startsWith("https://places.googleapis.com/")) return jsonResponse({ error: "denied" }, 403);
      if (url === "https://google.serper.dev/search") return jsonResponse({ organic: [] });
      if (url.startsWith("https://api.apify.com/")) return jsonResponse([]);
      if (url.startsWith("https://app.quickenrich.io/")) return jsonResponse({ data: { results: [] } });
      if (url === "https://api.zerobounce.net/v2/validate") return jsonResponse({ status: "invalid", sub_status: "mailbox_not_found" });
      return jsonResponse({}, 404);
    })
  });
  const gp = partial.results.find((r) => r.id === "google_places");
  assert.equal(gp.status, "error");
  assert.equal(gp.errorCode, "google_places_key_or_request_rejected");
  assert.equal(partial.results.find((r) => r.id === "serper").status, "ok");
  assert.equal(partial.results.find((r) => r.id === "zerobounce").status, "ok");
  assert.equal(partial.ok, false);
});
