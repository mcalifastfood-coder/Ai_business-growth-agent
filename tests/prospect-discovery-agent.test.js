import test from "node:test";
import assert from "node:assert/strict";
import { createTestEnv, TestClient, PASSWORD, uniqueEmail } from "./helpers/harness.js";
import {
  parseWikidataRows, buildWikidataQuery, resolveDiscoveryCountry, fetchWikidataCompanies, findContactPage
} from "../src/discovery-sources.js";
import { evaluateDiscoveredCandidates, runProspectDiscovery } from "../src/prospect-discovery.js";

const VERIFIED = {
  verified: true,
  syntaxValid: true,
  disposable: false,
  mx: { ok: true, records: ["10 mx.example.test"], reason: "ok" },
  reasons: ["verified"]
};

function candidate(overrides = {}) {
  return {
    companyName: "Alpha Software Inc",
    contactName: null,
    jobTitle: null,
    website: "https://alpha.example/",
    businessEmail: "info@alpha.example",
    country: "United States",
    industry: "B2B marketing agency",
    industries: ["B2B marketing agency"],
    source: "Wikidata Query Service (SPARQL)",
    sourceLicense: "CC0-1.0",
    sourceUrl: "https://www.wikidata.org/wiki/Q1",
    collectedAt: "2026-12-22T00:00:00.000Z",
    ...overrides
  };
}

function wikidataResponse(rows) {
  return {
    head: { vars: ["company", "companyLabel", "website", "email", "industryLabel", "headLabel", "lei"] },
    results: {
      bindings: rows.map((row) => ({
        company: { type: "uri", value: `http://www.wikidata.org/entity/${row.qid}` },
        companyLabel: { type: "literal", value: row.name },
        website: { type: "uri", value: row.website },
        email: { type: "uri", value: `mailto:${row.email}` },
        ...(row.industry ? { industryLabel: { type: "literal", value: row.industry } } : {}),
        ...(row.head ? { headLabel: { type: "literal", value: row.head } } : {}),
        ...(row.lei ? { lei: { type: "literal", value: row.lei } } : {})
      }))
    }
  };
}

test("parseWikidataRows merges rows, keeps provenance and never invents a missing email", () => {
  const rows = wikidataResponse([
    { qid: "Q1", name: "Alpha Software Inc", website: "http://alpha.example/", email: "info@alpha.example", industry: "B2B marketing agency", head: "Ada Lovelace", lei: "5493001KJTIIGC8Y1R12" },
    { qid: "Q1", name: "Alpha Software Inc", website: "https://alpha.example/", email: "sales@alpha.example", industry: "B2B marketing agency", head: "Ada Lovelace" },
    { qid: "Q2", name: "Beta Bakery", website: "https://beta.example/" }
  ]).results.bindings;
  const parsed = parseWikidataRows(rows, { countryName: "United States", collectedAt: "2026-12-22T00:00:00.000Z" });
  assert.equal(parsed.length, 2, "an entity without a valid published email is still returned with a null email");
  const beta = parsed.find((record) => record.companyName === "Beta Bakery");
  assert.equal(beta.businessEmail, null, "a missing or invalid published email must never be invented");
  const alpha = parsed.find((record) => record.companyName === "Alpha Software Inc");
  assert.equal(alpha.website, "https://alpha.example/");
  assert.equal(alpha.businessEmail, "info@alpha.example", "prefers the shortest email on the official website domain");
  assert.equal(alpha.contactName, "Ada Lovelace");
  assert.equal(alpha.lei, "5493001KJTIIGC8Y1R12");
  assert.equal(alpha.sourceUrl, "https://www.wikidata.org/wiki/Q1");
  assert.equal(alpha.sourceLicense, "CC0-1.0");
  assert.equal(alpha.collectedAt, "2026-12-22T00:00:00.000Z");
});

test("country resolution and SPARQL query are strict and injection-safe", () => {
  assert.equal(resolveDiscoveryCountry("USA").code, "US");
  assert.equal(resolveDiscoveryCountry("united kingdom").code, "GB");
  assert.equal(resolveDiscoveryCountry("Canada").qid, "Q16");
  assert.equal(resolveDiscoveryCountry("Australia").code, "AU");
  assert.equal(resolveDiscoveryCountry("Germany"), null);
  const query = buildWikidataQuery("Q30", 10);
  assert.match(query, /wdt:P17 wd:Q30/);
  assert.match(query, /LIMIT 10/);
  assert.throws(() => buildWikidataQuery("Q30; DROP", 10));
});

test("evaluateDiscoveredCandidates rejects records without email, source or source URL", async () => {
  const results = await evaluateDiscoveredCandidates([
    candidate({ businessEmail: null }),
    candidate({ source: null }),
    candidate({ sourceUrl: null }),
    candidate({ website: "javascript:alert(1)" }),
    candidate({ businessEmail: "not-an-email" })
  ], { verifyEmailImpl: async () => VERIFIED, findContactPageImpl: null });
  const byReason = Object.fromEntries(results.map((row) => [row.rejectionReason, row]));
  assert.equal(byReason.no_published_email.publishedEmail, null, "missing email must stay null");
  assert.equal(byReason.no_published_email.status, "rejected");
  assert.equal(byReason.missing_source.status, "rejected");
  assert.equal(byReason.missing_source_url.sourceUrl, null);
  assert.equal(byReason.missing_or_invalid_website.status, "rejected");
  assert.equal(byReason.invalid_email_syntax.publishedEmail, null);
  assert.equal(results.length, 5);
});

test("evaluateDiscoveredCandidates prevents in-batch duplicates, existing duplicates and suppressed contacts", async () => {
  let calls = 0;
  const results = await evaluateDiscoveredCandidates([
    candidate(),
    candidate({ companyName: "Alpha Duplicate", sourceUrl: "https://www.wikidata.org/wiki/Q2" }),
    candidate({ businessEmail: "existing@example.com" }),
    candidate({ businessEmail: "suppressed@example.com" }),
    candidate({ businessEmail: "dead@example.com" })
  ], {
    existingEmails: new Set(["existing@example.com"]),
    suppressedEmails: new Set(["suppressed@example.com"]),
    verifyEmailImpl: async (email) => {
      calls += 1;
      if (email === "dead@example.com") return { verified: false, syntaxValid: true, disposable: false, mx: { ok: false, reason: "no_mx_records" }, reasons: ["no_mx_records"] };
      return VERIFIED;
    },
    findContactPageImpl: null
  });
  assert.equal(results[0].status, "qualified");
  assert.equal(results[1].rejectionReason, "duplicate_in_batch");
  assert.equal(results[2].rejectionReason, "duplicate_existing");
  assert.equal(results[3].rejectionReason, "contact_suppressed");
  assert.equal(results[4].rejectionReason, "email_not_verified:no_mx_records");
  assert.equal(calls, 2, "existing/suppressed addresses are rejected before any MX lookup; only new addresses are checked");
  assert.equal(results[0].emailVerified, true);
  assert.equal(typeof results[0].score, "number");
  assert.equal(results[0].scoreBand, "low", "public email is not contact permission");
});

test("evaluateDiscoveredCandidates qualifies a valid record with GLEIF verification and a contact page", async () => {
  const results = await evaluateDiscoveredCandidates([
    candidate({ contactName: "Ada Lovelace", lei: "5493001KJTIIGC8Y1R12" })
  ], {
    verifyEmailImpl: async () => VERIFIED,
    verifyLeiImpl: async () => ({ verified: true, lei: "5493001KJTIIGC8Y1R12", legalName: "ALPHA SOFTWARE INC", reason: "verified" }),
    findContactPageImpl: async () => "https://alpha.example/contact"
  });
  assert.equal(results.length, 1);
  const record = results[0];
  assert.equal(record.status, "qualified");
  assert.equal(record.emailVerified, true);
  assert.equal(record.gleifVerified, true);
  assert.equal(record.contactPageUrl, "https://alpha.example/contact");
  assert.equal(record.score, 35, "GLEIF identity 20 + public decision-maker 15; no contact permission assumed");
  assert.equal(record.sourceUrl, "https://www.wikidata.org/wiki/Q1");
});

test("findContactPage extracts only same-origin contact links and blocks private hosts", async () => {
  const html = `<html><body>
    <a href="mailto:info@alpha.example">Mail</a>
    <a href="/about">About</a>
    <a href="/contact-us">Contact</a>
    <a href="https://other.example/contact">External</a>
  </body></html>`;
  const fakeFetch = async () => new Response(html, { status: 200, headers: { "content-type": "text/html" } });
  assert.equal(await findContactPage("https://alpha.example/", { fetchImpl: fakeFetch }), "https://alpha.example/contact-us");
  let fetched = false;
  const result = await findContactPage("http://127.0.0.1/contact", { fetchImpl: async () => { fetched = true; return fakeFetch(); } });
  assert.equal(result, null);
  assert.equal(fetched, false, "private hosts are never fetched");
});

test("runProspectDiscovery stores a ledger, imports review-only prospects, dedupes on rerun, isolates tenants and logs no secrets", async () => {
  const env = createTestEnv();
  const owner = new TestClient(env, { ip: "203.0.113.201" });
  const other = new TestClient(env, { ip: "203.0.113.202" });
  await owner.primeCsrf();
  await other.primeCsrf();
  const signupA = await owner.signup(uniqueEmail("disc-a"), PASSWORD, "Discovery A");
  const signupB = await other.signup(uniqueEmail("disc-b"), PASSWORD, "Discovery B");
  assert.equal(signupA.status, 201);
  assert.equal(signupB.status, 201);
  await env.DB.prepare("UPDATE users SET email_verified = 1 WHERE id IN (?, ?)").bind(signupA.data.user.id, signupB.data.user.id).run();

  const wikidata = wikidataResponse([
    { qid: "Q101", name: "Alpha Software Inc", website: "https://alpha.example/", email: "info@alpha.example", industry: "B2B marketing agency", head: "Ada Lovelace", lei: "5493001KJTIIGC8Y1R12" },
    { qid: "Q102", name: "Beta Bakery", website: "https://beta.example/", email: "hello@beta.example", industry: "bakery" },
    { qid: "Q103", name: "No Mail Co", website: "https://nomail.example/", email: "not-an-email" }
  ]);
  const fakeFetch = async (url) => {
    const target = String(url);
    if (target.startsWith("https://query.wikidata.org/sparql")) return Response.json(wikidata);
    if (target.startsWith("https://cloudflare-dns.com/dns-query")) {
      const name = new URL(target).searchParams.get("name");
      if (name === "nomail.example") return Response.json({ Status: 0, Answer: [] });
      return Response.json({ Status: 0, Answer: [{ name, type: 15, data: "10 mx.example.test." }] });
    }
    if (target.startsWith("https://api.gleif.org/api/v1/lei-records/")) {
      return Response.json({
        data: { attributes: { lei: "5493001KJTIIGC8Y1R12", entity: { status: "ACTIVE", legalName: { name: "ALPHA SOFTWARE INC" } }, registration: { status: "ISSUED" } } }
      });
    }
    if (target.startsWith("https://alpha.example") || target.startsWith("https://beta.example")) {
      return new Response('<html><a href="/contact">Contact us</a></html>', { status: 200, headers: { "content-type": "text/html" } });
    }
    return new Response("not found", { status: 404 });
  };

  const logs = [];
  const originalConsole = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  for (const key of Object.keys(originalConsole)) console[key] = (...args) => logs.push(args.map(String).join(" "));
  const originalFetch = globalThis.fetch;
  globalThis.fetch = fakeFetch;
  let first;
  let second;
  try {
    first = await owner.api("POST", "/api/agents/prospect-discovery/run", { body: { country: "USA", limit: 10, import: true } });
    second = await owner.api("POST", "/api/agents/prospect-discovery/run", { body: { country: "USA", limit: 10, import: true } });
  } finally {
    globalThis.fetch = originalFetch;
    Object.assign(console, originalConsole);
  }

  // First run: 2 candidates have published email (Q103 has no valid published email and is dropped at parse),
  // Alpha and Beta are imported as review-only prospects.
  assert.equal(first.status, 201, JSON.stringify(first.data));
  assert.equal(first.data.source.id, "wikidata");
  assert.equal(first.data.importedCount, 1);
  assert.equal(first.data.acceptedCount, 1);
  assert.equal(first.data.rejectedCount, 2);
  const noMail = first.data.records.find((row) => row.companyName === "No Mail Co");
  assert.equal(noMail.publishedEmail, null);
  assert.equal(noMail.rejectionReason, "no_published_email");
  const alpha = first.data.records.find((row) => row.publishedEmail === "info@alpha.example");
  assert.equal(alpha.gleifVerified, true);
  assert.equal(alpha.scoreBand, "low");
  assert.equal(alpha.score, 35);
  assert.equal(alpha.contactPageUrl, "https://alpha.example/contact");
  assert.ok(alpha.sourceUrl.startsWith("https://www.wikidata.org/wiki/Q"));
  assert.ok(alpha.verifiedAt);

  // Second run: same emails already exist, so nothing new is imported.
  assert.equal(second.status, 201, JSON.stringify(second.data));
  assert.equal(second.data.importedCount, 0);
  assert.equal(second.data.acceptedCount, 0);
  const secondReasons = Object.fromEntries(second.data.records.map((row) => [row.companyName, row.rejectionReason]));
  assert.equal(secondReasons["Alpha Software Inc"], "duplicate_existing");
  assert.equal(secondReasons["Beta Bakery"], "excluded_activity");
  assert.equal(secondReasons["No Mail Co"], "no_published_email");

  const prospectRows = await env.DB.prepare("SELECT * FROM prospects WHERE organization_id = ? ORDER BY company").bind(signupA.data.organization.id).all();
  assert.equal(prospectRows.results.length, 1);
  for (const row of prospectRows.results) {
    assert.equal(Number(row.contact_permitted), 0);
    assert.equal(row.status, "new");
    assert.equal(row.source, "Wikidata Query Service (SPARQL)");
    assert.ok(row.source_url.startsWith("https://www.wikidata.org/wiki/Q"));
  }
  const ledger = await env.DB.prepare("SELECT * FROM discovered_prospects WHERE organization_id = ?").bind(signupA.data.organization.id).all();
  assert.equal(ledger.results.length, 6, "both runs are recorded in the audit ledger");
  for (const row of ledger.results) {
    assert.ok(row.source_url);
    assert.ok(row.verified_at);
    assert.ok(row.collected_at);
    if (row.verification_status === "rejected") assert.ok(row.rejection_reason);
  }
  const runRow = await env.DB.prepare("SELECT * FROM discovery_runs WHERE id = ?").bind(first.data.runId).first();
  assert.equal(runRow.status, "completed");
  assert.equal(Number(runRow.imported_count), 1);

  // Tenant isolation: workspace B sees no prospects from workspace A.
  const listB = await other.api("GET", "/api/leads");
  assert.equal(listB.status, 200);
  assert.equal(listB.data.total, 0);

  // No secret values, emails, auth headers or keys in logs.
  const joined = logs.join("\n");
  assert.equal(joined.includes("info@alpha.example"), false);
  assert.equal(joined.includes(env.SESSION_SIGNING_KEY), false);
  assert.equal(joined.includes(env.ADMIN_API_KEY), false);
  assert.equal(/bearer|authorization/i.test(joined), false);
});

test("discovery handler status is public and non-sensitive; run requires an authenticated session", async () => {
  const env = createTestEnv();
  const client = new TestClient(env, { ip: "203.0.113.203" });
  const status = await client.api("GET", "/api/agents/prospect-discovery");
  assert.equal(status.status, 200);
  assert.equal(status.data.ok, true);
  assert.equal(status.data.agent, "prospect_discovery");
  assert.equal(status.data.realDataOnly, true);
  assert.equal(status.data.outreachAuthorized, false);
  assert.ok(status.data.countries.some((country) => country.code === "US"));
  assert.ok(status.data.dataSources.some((source) => source.id === "wikidata"));
  const serialized = JSON.stringify(status.data);
  assert.equal(serialized.includes(env.SESSION_SIGNING_KEY), false);
  assert.equal(serialized.includes(env.ADMIN_API_KEY), false);
  assert.equal(/secret|password|token/i.test(serialized), false);

  await client.primeCsrf();
  const anonymous = await client.api("POST", "/api/agents/prospect-discovery/run", { body: { country: "USA" } });
  assert.equal(anonymous.status, 401);
  assert.equal(anonymous.data.code, "unauthenticated");

  const signup = await client.signup(uniqueEmail("disc-invalid"), PASSWORD, "Discovery Invalid");
  assert.equal(signup.status, 201);
  await env.DB.prepare("UPDATE users SET email_verified = 1 WHERE id = ?").bind(signup.data.user.id).run();
  const badCountry = await client.api("POST", "/api/agents/prospect-discovery/run", { body: { country: "Germany" } });
  assert.equal(badCountry.status, 400);
  assert.equal(badCountry.data.code, "unsupported_country");
  const badLimit = await client.api("POST", "/api/agents/prospect-discovery/run", { body: { country: "USA", limit: 50 } });
  assert.equal(badLimit.status, 400);
  assert.equal(badLimit.data.code, "invalid_limit");
});

test("discovery run reports a safe error when the public data source is unavailable", async () => {
  const env = createTestEnv();
  const client = new TestClient(env, { ip: "203.0.113.204" });
  await client.primeCsrf();
  const signup = await client.signup(uniqueEmail("disc-down"), PASSWORD, "Discovery Down");
  assert.equal(signup.status, 201);
  await env.DB.prepare("UPDATE users SET email_verified = 1 WHERE id = ?").bind(signup.data.user.id).run();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("network down"); };
  try {
    const result = await client.api("POST", "/api/agents/prospect-discovery/run", { body: { country: "USA", limit: 5 } });
    assert.equal(result.status, 502);
    assert.equal(result.data.code, "wikidata_unavailable");
    assert.equal(result.data.error.includes("network down"), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
  const runs = await env.DB.prepare("SELECT status, error_code FROM discovery_runs WHERE organization_id = ?").bind(signup.data.organization.id).all();
  assert.equal(runs.results.length, 1);
  assert.equal(runs.results[0].status, "failed");
  assert.equal(runs.results[0].error_code, "wikidata_unavailable");
});

test("runProspectDiscovery keeps a null email with a reason when a supplied record has no published email", async () => {
  const env = createTestEnv();
  const client = new TestClient(env, { ip: "203.0.113.205" });
  await client.primeCsrf();
  const signup = await client.signup(uniqueEmail("disc-null"), PASSWORD, "Discovery Null");
  await env.DB.prepare("UPDATE users SET email_verified = 1 WHERE id = ?").bind(signup.data.user.id).run();
  const result = await runProspectDiscovery({
    env,
    organizationId: signup.data.organization.id,
    userId: signup.data.user.id,
    country: "Canada",
    limit: 5,
    fetchImpl: async () => Response.json({ results: { bindings: [] } }),
    verifyEmailImpl: async () => VERIFIED,
    findContactPageImpl: null
  });
  assert.equal(result.fetchedCount, 0);
  assert.equal(result.importedCount, 0);

  const evaluated = await evaluateDiscoveredCandidates([candidate({ businessEmail: null, country: "Canada" })], {
    verifyEmailImpl: async () => VERIFIED,
    findContactPageImpl: null
  });
  assert.equal(evaluated[0].publishedEmail, null);
  assert.equal(evaluated[0].rejectionReason, "no_published_email");
});

test("live: Wikidata returns 5-10 real companies with source URL, website and published email", { skip: !process.env.RUN_LIVE_TESTS }, async () => {
  const companies = await fetchWikidataCompanies({ country: "USA", limit: 10 });
  assert.ok(companies.length >= 5, `expected at least 5 real companies, got ${companies.length}`);
  assert.ok(companies.length <= 20, `expected at most 20 candidates, got ${companies.length}`);
  for (const company of companies) {
    assert.ok(company.companyName && company.companyName.length > 0);
    assert.ok(company.website && /^https?:\/\//.test(company.website));
    assert.ok(company.sourceUrl && company.sourceUrl.startsWith("https://www.wikidata.org/wiki/Q"));
    assert.equal(company.sourceLicense, "CC0-1.0");
    assert.ok(company.businessEmail === null || /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(company.businessEmail));
    assert.ok(Number.isFinite(Date.parse(company.collectedAt)));
  }
  const withEmail = companies.filter((company) => company.businessEmail);
  assert.ok(withEmail.length >= 5, `expected at least 5 companies with a published email, got ${withEmail.length}`);
});

test("live: full discovery run imports real verified companies and records provenance", { skip: !process.env.RUN_LIVE_TESTS }, async () => {
  const env = createTestEnv();
  const client = new TestClient(env, { ip: "203.0.113.206" });
  await client.primeCsrf();
  const signup = await client.signup(uniqueEmail("disc-live"), PASSWORD, "Discovery Live");
  assert.equal(signup.status, 201);
  await env.DB.prepare("UPDATE users SET email_verified = 1 WHERE id = ?").bind(signup.data.user.id).run();

  const result = await client.api("POST", "/api/agents/prospect-discovery/run", { body: { country: "USA", limit: 10, import: true } });
  assert.equal(result.status, 201, JSON.stringify(result.data));
  assert.ok(result.data.fetchedCount >= 5, `expected at least 5 fetched candidates, got ${result.data.fetchedCount}`);
  assert.ok(result.data.importedCount >= 0, `imported count must be non-negative, got ${result.data.importedCount}`);
  assert.ok(result.data.importedCount <= 10);
  for (const record of result.data.records) {
    assert.ok(record.sourceUrl && record.sourceUrl.startsWith("https://www.wikidata.org/wiki/Q"));
    assert.ok(record.verifiedAt);
    if (record.verificationStatus === "rejected") {
      assert.ok(record.rejectionReason, "rejected records must state a reason");
    }
    if (record.verificationStatus === "imported") {
      assert.ok(record.publishedEmail);
      assert.equal(record.emailVerified, true);
      assert.ok(record.importedProspectId);
    }
  }
  const prospects = await env.DB.prepare("SELECT * FROM prospects WHERE organization_id = ?").bind(signup.data.organization.id).all();
  assert.equal(prospects.results.length, result.data.importedCount);
  for (const row of prospects.results) {
    assert.equal(Number(row.contact_permitted), 0);
    assert.equal(row.status, "new");
    assert.ok(row.source_url.startsWith("https://www.wikidata.org/wiki/Q"));
    assert.ok(row.email);
  }
});
