import test from "node:test";
import assert from "node:assert/strict";
import { createTestEnv, TestClient, PASSWORD, uniqueEmail } from "./helpers/harness.js";
import { runProspectDiscovery } from "../src/prospect-discovery.js";
import { prepareDraftCampaignForWorkspace, runAutoDraftCampaigns } from "../src/campaign-autoprep.js";
import { runScheduledCycle } from "../src/automation.js";
import { recordApiUsage } from "../src/api-usage.js";

const KEYS = {
  GOOGLE_PLACES_API_KEY: "gp_key_integration_1",
  SERPER_API_KEY: "serper_key_integration_2",
  APIFY_API_TOKEN: "apify_token_integration_3",
  QUICKENRICH_API_KEY: "qe_key_integration_4",
  ZEROBOUNCE_API_KEY: "zb_key_integration_5"
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function htmlResponse(html) {
  return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
}

const ACME_HTML = "<html><body><h1>Acme Robotics</h1><p>Jane Doe — Founder</p><a href=\"mailto:jane@acme-robotics.example\">Email Jane</a></body></html>";
const PLAIN_HTML = "<html><body><h1>Company</h1><p>We help businesses grow.</p></body></html>";

function providerFetch() {
  const calls = [];
  const fetchImpl = async (input, init = {}) => {
    const url = typeof input === "string" ? input : input.url;
    const method = (init.method || "GET").toUpperCase();
    const headers = {};
    for (const [k, v] of Object.entries(init.headers || {})) headers[k.toLowerCase()] = v;
    const body = typeof init.body === "string" ? init.body : null;
    calls.push({ url, method, headers, body });

    if (url.startsWith("https://query.wikidata.org/") || url.includes("wikidata")) return jsonResponse({ error: "wikidata_down" }, 503);
    if (url.startsWith("https://cloudflare-dns.com/dns-query")) {
      return jsonResponse({ Status: 0, Answer: [{ type: 15, data: "10 mx.mail.example." }] });
    }
    if (url === "https://places.googleapis.com/v1/places:searchText" && method === "POST") {
      return jsonResponse({
        places: [
          {
            id: "place_acme", displayName: { text: "Acme Robotics" }, websiteUri: "https://acme-robotics.example/",
            primaryTypeDisplayName: { text: "Marketing agency" }, rating: 4.7, userRatingCount: 120,
            businessStatus: "OPERATIONAL", googleMapsUri: "https://maps.google.com/?cid=acme"
          }
        ]
      });
    }
    if (url === "https://google.serper.dev/search" && method === "POST") {
      const q = JSON.parse(body).q;
      if (q.includes("site:linkedin.com/in")) {
        if (q.includes("Brightline Marketing")) {
          return jsonResponse({
            organic: [{ title: "Sam Lee - Marketing Director - Brightline Marketing | LinkedIn", link: "https://www.linkedin.com/in/samlee", snippet: "Sam Lee Marketing Director at Brightline Marketing" }]
          });
        }
        return jsonResponse({ organic: [] });
      }
      return jsonResponse({
        organic: [{ title: "Brightline Marketing | Official Website", link: "https://brightline-marketing.example/", snippet: "B2B marketing agency" }]
      });
    }
    if (url === "https://google.serper.dev/news" && method === "POST") {
      const q = JSON.parse(body).q;
      if (q.includes("Brightline Marketing")) {
        return jsonResponse({
          news: [{ title: "Brightline Marketing raises $5M seed round", link: "https://news.example/brightline-funding", snippet: "Brightline Marketing raises seed funding to expand", date: "3 days ago", source: "Tech News" }]
        });
      }
      return jsonResponse({ news: [] });
    }
    if (url.startsWith("https://api.apify.com/v2/acts/") && method === "POST") {
      return jsonResponse([
        { title: "Cedar Dental", website: "https://cedar-dental.example", placeId: "ap_cedar", emails: ["info@cedar-dental.example"], totalScore: 4.8, reviewsCount: 120, categoryName: "Dental clinic" },
        { title: "Dune Consulting", website: "https://dune-consulting.example", placeId: "ap_dune", emails: ["hello@dune-consulting.example"], totalScore: 4.2, reviewsCount: 20, categoryName: "Business consulting" }
      ]);
    }
    if (url.startsWith("https://app.quickenrich.io/api/employees/dataset-search")) {
      const company = new URL(url).searchParams.get("company_url") || "";
      if (company.includes("acme-robotics.example")) {
        return jsonResponse({ data: { results: [{ emp_id: "qe_jane", first_name: "Jane", last_name: "Doe", title: "Founder", email: "jane@acme-robotics.example", employee_count: "51-200", industry: "Robotics", company_url: "https://acme-robotics.example/" }] }, meta: { credits_used: 1 } });
      }
      if (company.includes("brightline-marketing.example")) {
        return jsonResponse({ data: { results: [{ emp_id: "qe_sam", first_name: "Sam", last_name: "Lee", title: "Marketing Director", email: "sam@brightline-marketing.example", employee_count: "11-50", industry: "Marketing agency", company_url: "https://brightline-marketing.example/" }] }, meta: { credits_used: 1 } });
      }
      return jsonResponse({ data: { results: [] }, meta: { credits_used: 1 } });
    }
    if (url.startsWith("https://app.quickenrich.io/api/employees/search")) {
      return jsonResponse({
        data: { emp_id: "qe_sam", first_name: "Sam", last_name: "Lee", title: "Marketing Director", email: "sam@brightline-marketing.example", employee_count: "11-50", industry: "Marketing agency", company_url: "https://brightline-marketing.example/" },
        meta: { credits_used: 1 }
      });
    }
    if (url === "https://api.zerobounce.net/v2/validate" && method === "POST") {
      const email = new URLSearchParams(body).get("email");
      if (email === "hello@dune-consulting.example") return jsonResponse({ status: "catch-all", sub_status: "mailbox_not_found" });
      if (email === "jane@acme-robotics.example" || email === "sam@brightline-marketing.example" || email === "info@cedar-dental.example") {
        return jsonResponse({ status: "valid", sub_status: "" });
      }
      return jsonResponse({ status: "invalid", sub_status: "mailbox_not_found" });
    }
    if (url === "https://acme-robotics.example/" || url.startsWith("https://acme-robotics.example/")) return htmlResponse(ACME_HTML);
    if (url.startsWith("https://brightline-marketing.example/") || url.startsWith("https://cedar-dental.example/") || url.startsWith("https://dune-consulting.example/")) return htmlResponse(PLAIN_HTML);
    return jsonResponse({ error: "unexpected", url }, 404);
  };
  fetchImpl.calls = calls;
  return fetchImpl;
}

function providerEnv(extra = {}) {
  return createTestEnv({
    ...KEYS,
    GOOGLE_PLACES_DAILY_LIMIT: "10", SERPER_DAILY_LIMIT: "20", APIFY_DAILY_LIMIT: "5",
    QUICKENRICH_DAILY_LIMIT: "20", ZEROBOUNCE_DAILY_LIMIT: "20",
    SERPER_COST_PER_CALL_USD: "0.002", APIFY_COST_PER_RESULT_USD: "0.01",
    ...extra
  });
}

async function signupOwner(env, org = "Provider Workspace") {
  const client = new TestClient(env, { ip: "203.0.113.80" });
  await client.primeCsrf();
  const email = uniqueEmail("provider");
  const res = await client.signup(email, PASSWORD, org);
  assert.equal(res.status, 201, JSON.stringify(res.data));
  const admin = new TestClient(env, { ip: "203.0.113.97" });
  const users = await admin.api("GET", "/api/admin/users", { headers: { "x-admin-key": env.ADMIN_API_KEY } });
  const user = (users.data.users || []).find((u) => u.email === email);
  if (user) await admin.api("POST", `/api/admin/users/${user.id}/verify-email`, { body: {}, headers: { "x-admin-key": env.ADMIN_API_KEY } });
  return { client, email, userId: res.data.user.id, orgId: res.data.organization.id };
}

test("multi-source discovery collects, enriches, verifies, scores and persists real provider evidence", async () => {
  const env = providerEnv();
  const { orgId, userId } = await signupOwner(env);
  const fetchImpl = providerFetch();
  const now = new Date("2026-12-23T10:00:00.000Z");
  const result = await runProspectDiscovery({
    env, organizationId: orgId, userId, country: "US", industry: "marketing", limit: 5,
    fetchImpl, findContactPageImpl: null, now
  });

  assert.equal(result.ok, true);
  assert.equal(result.providerMode, true);
  assert.equal(result.source.id, "multi_source");
  const sources = Object.fromEntries(result.sources.map((s) => [s.id, s]));
  assert.equal(sources.wikidata.status, "error");
  assert.equal(sources.google_places.status, "ok");
  assert.equal(sources.google_places.fetched, 1);
  assert.equal(sources.serper.status, "ok");
  assert.equal(sources.serper.fetched, 1);
  assert.equal(sources.apify.status, "ok");
  assert.equal(sources.apify.fetched, 2);
  assert.equal(result.fetchedCount, 4);
  assert.equal(result.acceptedCount, 3);
  assert.equal(result.rejectedCount, 1);
  assert.equal(result.importedCount, 3);

  const byName = Object.fromEntries(result.records.map((r) => [r.companyName, r]));
  const acme = byName["Acme Robotics"];
  assert.ok(acme);
  assert.equal(acme.verificationStatus, "imported");
  assert.equal(acme.sourceProvider, "google_places");
  assert.equal(acme.sourceRecordId, "place_acme");
  assert.equal(acme.sourceUrl, "https://maps.google.com/?cid=acme");
  assert.equal(acme.emailVerificationStatus, "valid");
  assert.equal(acme.emailVerification.provider, "zerobounce");
  assert.equal(acme.emailVerification.public.providerVerified, true);
  assert.equal(acme.emailVerification.provider, "zerobounce");
  assert.equal(acme.businessEmail, "jane@acme-robotics.example");
  assert.equal(acme.contactName, "Jane Doe");
  assert.equal(acme.jobTitle, "Founder");
  assert.equal(acme.companySize, "51-200");
  assert.equal(acme.scoreBand, "high");
  assert.ok(acme.score >= 75);
  assert.equal(acme.leadQualification.emailValidity.valid, true);
  assert.equal(acme.leadQualification.buyingIntent.points, 0);
  assert.equal(acme.leadQualification.outreachAuthorized, false);
  assert.equal(acme.leadQualification.qualifiedForReview, true);
  assert.ok(Array.isArray(acme.provenance) && acme.provenance.length >= 1);
  assert.equal(acme.provenance[0].sourceId, "google_places");

  const brightline = byName["Brightline Marketing"];
  assert.ok(brightline);
  assert.equal(brightline.verificationStatus, "imported");
  assert.equal(brightline.sourceProvider, "serper");
  assert.equal(brightline.contactName, "Sam Lee");
  assert.equal(brightline.jobTitle, "Marketing Director");
  assert.equal(brightline.businessEmail, "sam@brightline-marketing.example");
  assert.equal(brightline.emailVerificationStatus, "valid");
  assert.equal(brightline.buyingSignals.length, 1);
  assert.equal(brightline.buyingSignals[0].type, "funding");
  assert.equal(brightline.buyingSignals[0].url, "https://news.example/brightline-funding");
  assert.equal(brightline.buyingIntentScore, 10);
  assert.equal(brightline.leadQualification.buyingIntent.level, "medium");
  assert.equal(brightline.leadQualification.emailValidity.valid, true);
  assert.equal(brightline.scoreBand, "high");
  assert.ok(brightline.score >= 75);

  const cedar = byName["Cedar Dental"];
  assert.ok(cedar);
  assert.equal(cedar.verificationStatus, "imported");
  assert.equal(cedar.sourceProvider, "apify");
  assert.equal(cedar.businessEmail, "info@cedar-dental.example");
  assert.equal(cedar.emailVerificationStatus, "valid");
  assert.equal(cedar.emailVerification.roleBased, true);
  assert.equal(cedar.scoreBand, "low");

  const dune = byName["Dune Consulting"];
  assert.ok(dune);
  assert.equal(dune.verificationStatus, "rejected");
  assert.match(dune.rejectionReason, /^email_catch_all/);
  assert.equal(dune.emailVerificationStatus, "catch_all");
  assert.equal(dune.importedProspectId, null);

  // Persistence: review-only prospects with evidence columns.
  const prospects = (await env.DB.prepare("SELECT company, email, contact_permitted, status, email_verification_status, buying_intent_score, buying_signals_json, score_factors_json FROM prospects WHERE organization_id = ? ORDER BY company").bind(orgId).all()).results;
  assert.equal(prospects.length, 3);
  for (const row of prospects) {
    assert.equal(Number(row.contact_permitted), 0);
    assert.equal(row.status, "new");
    assert.equal(row.email_verification_status, "valid");
    const factors = JSON.parse(row.score_factors_json);
    assert.equal(factors.method, "lead_qualification_v1");
    assert.equal(factors.outreachAuthorized, false);
    assert.equal(factors.contactPermitted, false);
    assert.equal(factors.humanReviewRequired, true);
    assert.equal(factors.emailVerificationStatus, "valid");
    assert.equal(factors.enrichment.enriched, true);
  }
  const brightRow = prospects.find((p) => p.company === "Brightline Marketing");
  assert.equal(Number(brightRow.buying_intent_score), 10);
  assert.equal(JSON.parse(brightRow.buying_signals_json)[0].url, "https://news.example/brightline-funding");

  const ledger = (await env.DB.prepare("SELECT company_name, verification_status, rejection_reason, source_provider, email_verification_status, email_verification_json, buying_signals_json, buying_intent_score, imported_prospect_id FROM discovered_prospects WHERE organization_id = ?").bind(orgId).all()).results;
  assert.equal(ledger.length, 4);
  const ledgerDune = ledger.find((r) => r.company_name === "Dune Consulting");
  assert.equal(ledgerDune.verification_status, "rejected");
  assert.equal(ledgerDune.email_verification_status, "catch_all");
  assert.equal(JSON.parse(ledgerDune.email_verification_json).provider, "zerobounce");
  assert.equal(ledgerDune.imported_prospect_id, null);
  const ledgerBright = ledger.find((r) => r.company_name === "Brightline Marketing");
  assert.equal(ledgerBright.verification_status, "imported");
  assert.equal(ledgerBright.source_provider, "serper");
  assert.ok(ledgerBright.imported_prospect_id);

  const run = await env.DB.prepare("SELECT source, status, fetched_count, accepted_count, rejected_count, imported_count FROM discovery_runs WHERE id = ?").bind(result.runId).first();
  assert.equal(run.source, "wikidata,google_places,serper,apify");
  assert.equal(run.status, "completed");
  assert.equal(Number(run.fetched_count), 4);
  assert.equal(Number(run.accepted_count), 3);
  assert.equal(Number(run.rejected_count), 1);
  assert.equal(Number(run.imported_count), 3);

  // Usage metering covers every provider and applies configured unit prices.
  const usage = (await env.DB.prepare("SELECT provider, operation, units, cost_usd, status FROM api_usage_events WHERE organization_id = ?").bind(orgId).all()).results;
  const providersUsed = new Set(usage.map((r) => r.provider));
  for (const provider of ["google_places", "serper", "apify", "quickenrich", "zerobounce"]) {
    assert.ok(providersUsed.has(provider), `missing usage for ${provider}`);
  }
  const serperCalls = usage.filter((r) => r.provider === "serper" && r.status === "ok");
  assert.ok(serperCalls.length >= 3);
  assert.equal(serperCalls.every((r) => Number(r.cost_usd) === 0.002), true);
  const apifyOk = usage.find((r) => r.provider === "apify" && r.status === "ok");
  assert.equal(Number(apifyOk.units), 2);
  assert.equal(Number(apifyOk.cost_usd), 0.02);

  // No secret value leaks into responses, audit logs or persisted evidence.
  const audit = await env.DB.prepare("SELECT metadata_json FROM audit_logs WHERE organization_id = ?").bind(orgId).all();
  const blob = JSON.stringify(result) + JSON.stringify(audit.results) + JSON.stringify(ledger) + JSON.stringify(prospects);
  for (const secret of Object.values(KEYS)) assert.equal(blob.includes(secret), false);
});

test("provider budget exhaustion and provider outage do not stop the remaining sources", async () => {
  const env = providerEnv({ APIFY_DAILY_LIMIT: "1", GOOGLE_PLACES_DAILY_LIMIT: "10", SERPER_DAILY_LIMIT: "20" });
  const { orgId, userId } = await signupOwner(env, "Budget Workspace");
  // Use the same fixed clock for the seeded usage event and the discovery run.
  // Otherwise the seed inherits the wall-clock date and stops counting after UTC midnight.
  const discoveryNow = new Date("2026-12-23T11:00:00.000Z");
  await recordApiUsage(env.DB, {
    organizationId: orgId, provider: "apify", operation: "seed", units: 1, env, now: discoveryNow
  });
  const fetchImpl = providerFetch();
  const result = await runProspectDiscovery({
    env, organizationId: orgId, userId, country: "US", industry: "marketing", limit: 3,
    fetchImpl, findContactPageImpl: null, now: discoveryNow
  });
  const sources = Object.fromEntries(result.sources.map((s) => [s.id, s]));
  assert.equal(sources.apify.status, "budget_exhausted");
  assert.equal(sources.apify.errorCode, "provider_daily_budget_exhausted");
  assert.equal(sources.google_places.status, "ok");
  assert.equal(sources.serper.status, "ok");
  assert.equal(sources.wikidata.status, "error");
  assert.equal(result.acceptedCount, 2);
  assert.equal(result.importedCount, 2);
  const companies = result.records.map((r) => r.companyName).sort();
  assert.deepEqual(companies, ["Acme Robotics", "Brightline Marketing"]);

  // Google Places rejecting credentials only disables that source.
  const env2 = providerEnv();
  const owner2 = await signupOwner(env2, "Outage Workspace");
  const baseFetch = providerFetch();
  const outageFetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.url;
    if (url.startsWith("https://places.googleapis.com/")) return jsonResponse({ error: "denied" }, 403);
    return baseFetch(input, init);
  };
  const result2 = await runProspectDiscovery({
    env: env2, organizationId: owner2.orgId, userId: owner2.userId, country: "US", industry: "marketing", limit: 3,
    fetchImpl: outageFetch, findContactPageImpl: null, now: new Date("2026-12-23T12:00:00.000Z")
  });
  const sources2 = Object.fromEntries(result2.sources.map((s) => [s.id, s]));
  assert.equal(sources2.google_places.status, "error");
  assert.equal(sources2.google_places.errorCode, "google_places_key_or_request_rejected");
  assert.equal(sources2.serper.status, "ok");
  assert.equal(sources2.apify.status, "ok");
  assert.equal(result2.records.some((r) => r.companyName === "Brightline Marketing" && r.verificationStatus === "imported"), true);
});

test("auto draft preparation creates drafts only for permitted prospects with verified emails and never sends", async () => {
  const env = providerEnv();
  const { orgId, userId } = await signupOwner(env, "Draft Workspace");
  const fetchImpl = providerFetch();
  const now = new Date("2026-12-23T13:00:00.000Z");
  await runProspectDiscovery({
    env, organizationId: orgId, userId, country: "US", industry: "marketing", limit: 5,
    fetchImpl, findContactPageImpl: null, now
  });
  await env.DB.prepare("UPDATE organization_settings SET value_proposition = ? WHERE organization_id = ?")
    .bind("SCALEFLOW finds verified B2B leads and prepares personalized outreach for approval.", orgId).run();

  // No permitted prospects yet: nothing is prepared.
  const none = await prepareDraftCampaignForWorkspace(env.DB, { organizationId: orgId, now });
  assert.equal(none.created, false);
  assert.equal(none.reason, "no_eligible_prospects");

  // Owner explicitly permits Acme; the role-based catch-all Dune is not imported.
  await env.DB.prepare("UPDATE prospects SET contact_permitted = 1 WHERE organization_id = ? AND company = 'Acme Robotics'").bind(orgId).run();
  const prepared = await prepareDraftCampaignForWorkspace(env.DB, { organizationId: orgId, now });
  assert.equal(prepared.created, true, JSON.stringify(prepared));
  assert.equal(prepared.drafts, 1);
  const campaign = await env.DB.prepare("SELECT status, name FROM growth_campaigns WHERE id = ?").bind(prepared.campaignId).first();
  assert.equal(campaign.status, "draft");
  const messages = (await env.DB.prepare("SELECT recipient_email, status, subject, body FROM campaign_messages WHERE campaign_id = ?").bind(prepared.campaignId).all()).results;
  assert.equal(messages.length, 1);
  assert.equal(messages[0].recipient_email, "jane@acme-robotics.example");
  assert.equal(messages[0].status, "draft");
  assert.ok(messages[0].body.includes("SCALEFLOW finds verified B2B leads"));
  const queued = await env.DB.prepare("SELECT COUNT(*) AS total FROM send_queue WHERE organization_id = ?").bind(orgId).first();
  assert.equal(Number(queued.total), 0);

  // Running again does not duplicate the prospect into a new campaign.
  const again = await prepareDraftCampaignForWorkspace(env.DB, { organizationId: orgId, now });
  assert.equal(again.created, false);
  assert.equal(again.reason, "no_eligible_prospects");

  // Scheduled cycle prepares a draft for a newly permitted, verified prospect.
  await env.DB.prepare("UPDATE prospects SET contact_permitted = 1 WHERE organization_id = ? AND company = 'Brightline Marketing'").bind(orgId).run();
  const summary = await runScheduledCycle(env, { now, discovery: false, sequences: false, sending: false, drafts: true, maxDraftWorkspaces: 5 });
  assert.equal(summary.ok, true);
  assert.ok(summary.campaignDrafts.results.some((r) => r.organizationId === orgId && r.created === true && r.drafts === 1));
  const campaigns = (await env.DB.prepare("SELECT COUNT(*) AS total FROM growth_campaigns WHERE organization_id = ? AND status = 'draft'").bind(orgId).first());
  assert.equal(Number(campaigns.total), 2);
});

test("provider status endpoints expose configuration without keys and admin diagnostics require the admin key", async () => {
  const env = providerEnv();
  const { client } = await signupOwner(env, "Status Workspace");
  const providers = await client.api("GET", "/api/data-providers");
  assert.equal(providers.status, 200);
  assert.equal(providers.data.emailVerification, "zerobounce");
  assert.equal(providers.data.providers.length, 5);
  assert.equal(providers.data.providers.every((p) => p.configured), true);
  const serialized = JSON.stringify(providers.data);
  for (const secret of Object.values(KEYS)) assert.equal(serialized.includes(secret), false);
  assert.equal((await new TestClient(env).api("GET", "/api/data-providers")).status, 401);

  const agent = await client.api("GET", "/api/agents/prospect-discovery");
  assert.equal(agent.status, 200);
  assert.equal(agent.data.emailVerification, "zerobounce");
  assert.equal(agent.data.configuredSources.includes("google_places"), true);
  assert.equal(agent.data.configuredSources.includes("serper"), true);
  assert.equal(agent.data.configuredSources.includes("apify"), true);
  for (const secret of Object.values(KEYS)) assert.equal(JSON.stringify(agent.data).includes(secret), false);

  // Diagnostics with no provider keys configured: every provider is reported not_configured, no network call.
  const bareEnv = createTestEnv();
  await signupOwner(bareEnv, "Bare Workspace");
  const admin = new TestClient(bareEnv, { ip: "203.0.113.96" });
  const key = { "x-admin-key": bareEnv.ADMIN_API_KEY };
  assert.equal((await admin.api("POST", "/api/admin/data-providers/diagnostics", { body: {} })).status, 401);
  const diag = await admin.api("POST", "/api/admin/data-providers/diagnostics", { body: {}, headers: key });
  assert.equal(diag.status, 200, JSON.stringify(diag.data));
  assert.equal(diag.data.results.length, 5);
  assert.equal(diag.data.results.every((r) => r.status === "not_configured" && r.configured === false), true);
  assert.equal((await admin.api("POST", "/api/admin/data-providers/diagnostics", { body: { provider: "nope" }, headers: key })).status, 400);
});
