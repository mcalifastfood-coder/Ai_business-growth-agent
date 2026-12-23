import test from "node:test";
import assert from "node:assert/strict";
import { createTestEnv, TestClient, PASSWORD, uniqueEmail } from "./helpers/harness.js";

// End-to-end launch journey at the application boundary:
// signup -> email verification -> provider status -> multi-source discovery
// (all external HTTP mocked) -> tenant prospect list -> admin dashboard KPIs
// -> CSV export -> independent provider diagnostics.
const KEYS = {
  GOOGLE_PLACES_API_KEY: "e2e_gp_key_secret_1",
  SERPER_API_KEY: "e2e_serper_key_secret_2",
  APIFY_API_TOKEN: "e2e_apify_token_secret_3",
  QUICKENRICH_API_KEY: "e2e_qe_key_secret_4",
  ZEROBOUNCE_API_KEY: "e2e_zb_key_secret_5"
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function htmlResponse(html) {
  return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
}

function launchFetch() {
  return async (input, init = {}) => {
    const url = typeof input === "string" ? input : input.url;
    const method = (init.method || "GET").toUpperCase();
    const body = typeof init.body === "string" ? init.body : null;
    if (url.includes("wikidata")) return jsonResponse({ error: "wikidata_down" }, 503);
    if (url.startsWith("https://cloudflare-dns.com/dns-query")) {
      return jsonResponse({ Status: 0, Answer: [{ type: 15, data: "10 mx.mail.example." }] });
    }
    if (url.startsWith("https://dns.google/resolve")) {
      return jsonResponse({ Status: 0, Answer: [{ type: 15, data: "10 mx.mail.example." }] });
    }
    if (url === "https://places.googleapis.com/v1/places:searchText" && method === "POST") {
      return jsonResponse({
        places: [{
          id: "place_e2e_acme", displayName: { text: "Acme Robotics" }, websiteUri: "https://acme-robotics.example/",
          primaryTypeDisplayName: { text: "Marketing agency" }, rating: 4.7, userRatingCount: 120,
          businessStatus: "OPERATIONAL", googleMapsUri: "https://maps.google.com/?cid=e2e_acme"
        }]
      });
    }
    if (url === "https://google.serper.dev/search" && method === "POST") {
      const q = JSON.parse(body).q;
      if (q.includes("site:linkedin.com/in")) {
        return jsonResponse({ organic: [{ title: "Sam Lee - Marketing Director - Brightline Marketing | LinkedIn", link: "https://www.linkedin.com/in/samlee", snippet: "Sam Lee Marketing Director" }] });
      }
      return jsonResponse({ organic: [{ title: "Brightline Marketing | Official Website", link: "https://brightline-marketing.example/", snippet: "B2B marketing agency" }] });
    }
    if (url === "https://google.serper.dev/news" && method === "POST") {
      return jsonResponse({ news: [{ title: "Brightline Marketing raises $5M seed round", link: "https://news.example/brightline-funding", snippet: "seed funding", date: "3 days ago", source: "Tech News" }] });
    }
    if (url.startsWith("https://api.apify.com/v2/acts/") && method === "POST") {
      return jsonResponse([
        { title: "Cedar Dental", website: "https://cedar-dental.example", placeId: "e2e_cedar", emails: ["info@cedar-dental.example"], totalScore: 4.8, reviewsCount: 120, categoryName: "Dental clinic" },
        { title: "Dune Consulting", website: "https://dune-consulting.example", placeId: "e2e_dune", emails: ["hello@dune-consulting.example"], totalScore: 4.2, reviewsCount: 20, categoryName: "Business consulting" }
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
      if (["jane@acme-robotics.example", "sam@brightline-marketing.example", "info@cedar-dental.example"].includes(email)) {
        return jsonResponse({ status: "valid", sub_status: "" });
      }
      return jsonResponse({ status: "invalid", sub_status: "mailbox_not_found" });
    }
    if (url.startsWith("https://acme-robotics.example/")) {
      return htmlResponse("<html><body><h1>Acme Robotics</h1><p>Jane Doe — Founder</p><a href=\"mailto:jane@acme-robotics.example\">Email Jane</a></body></html>");
    }
    if (url.startsWith("https://brightline-marketing.example/") || url.startsWith("https://cedar-dental.example/") || url.startsWith("https://dune-consulting.example/")) {
      return htmlResponse("<html><body><h1>Company</h1><p>We help businesses grow.</p></body></html>");
    }
    return jsonResponse({ error: "unexpected", url }, 404);
  };
}

async function withMockFetch(fn) {
  const original = globalThis.fetch;
  globalThis.fetch = launchFetch();
  try {
    return await fn();
  } finally {
    globalThis.fetch = original;
  }
}

test("E2E launch: signup, verify, discover, inspect admin dashboard, export CSV and run diagnostics", async () => {
  const env = createTestEnv({
    ...KEYS,
    GOOGLE_PLACES_DAILY_LIMIT: "10", SERPER_DAILY_LIMIT: "20", APIFY_DAILY_LIMIT: "5",
    QUICKENRICH_DAILY_LIMIT: "20", ZEROBOUNCE_DAILY_LIMIT: "20"
  });
  const client = new TestClient(env, { ip: "203.0.113.60" });
  await client.primeCsrf();
  const email = uniqueEmail("e2e");
  const signup = await client.signup(email, PASSWORD, "E2E Launch Workspace");
  assert.equal(signup.status, 201, JSON.stringify(signup.data));
  const orgId = signup.data.organization.id;
  const userId = signup.data.user.id;

  // Data endpoint before verification is gated.
  assert.equal((await client.api("GET", "/api/leads")).status, 403);

  const admin = new TestClient(env, { ip: "203.0.113.99" });
  const verify = await admin.api("POST", `/api/admin/users/${userId}/verify-email`, {
    body: {}, headers: { "x-admin-key": env.ADMIN_API_KEY }
  });
  assert.equal(verify.status, 200, JSON.stringify(verify.data));

  // Provider status never exposes key material.
  const status = await client.api("GET", "/api/data-providers");
  assert.equal(status.status, 200);
  assert.equal(status.data.providers.filter((p) => p.id !== "emailverify").every((p) => p.configured === true), true);
  const statusText = JSON.stringify(status.data);
  for (const key of Object.values(KEYS)) assert.equal(statusText.includes(key), false);

  await withMockFetch(async () => {
    // Multi-source discovery over HTTP with every external call mocked.
    const run = await client.api("POST", "/api/agents/prospect-discovery", {
      body: { country: "US", industry: "marketing", limit: 3, sources: ["google_places", "serper", "apify"], import: true }
    });
    assert.equal(run.status, 201, JSON.stringify(run.data));
    assert.equal(run.data.providerMode, true);
    assert.equal(run.data.importedCount, 2);
    assert.equal(run.data.rejectedCount, 2);
    const acme = run.data.records.find((r) => r.companyName === "Acme Robotics");
    assert.ok(acme);
    assert.equal(acme.emailVerificationStatus, "valid");
    assert.equal(acme.contactName, "Jane Doe");
    assert.equal(acme.jobTitle, "Founder");
    assert.equal(acme.leadQualification.outreachAuthorized, false);
    const dune = run.data.records.find((r) => r.companyName === "Dune Consulting");
    assert.equal(dune.verificationStatus, "rejected");
    assert.equal(dune.emailVerificationStatus, "catch_all");

    // Tenant-visible prospects: review-only, no outreach permission.
    const leads = await client.api("GET", "/api/leads?limit=50");
    assert.equal(leads.status, 200, JSON.stringify(leads.data));
    assert.equal(leads.data.total, 2);
    const leadsText = JSON.stringify(leads.data);
    assert.ok(leadsText.includes("Acme Robotics"));
    assert.equal(leadsText.includes("Dune Consulting"), false);

    // Admin dashboard reports real totals from D1.
    const dash = await admin.api("GET", "/api/admin/dashboard", { headers: { "x-admin-key": env.ADMIN_API_KEY } });
    assert.equal(dash.status, 200, JSON.stringify(dash.data));
    assert.equal(dash.data.ok, true);
    assert.equal(dash.data.error ?? null, null);
    assert.equal(dash.data.kpis.discovered.records, 4);
    assert.equal(dash.data.kpis.discovered.imported, 2);
    assert.equal(dash.data.kpis.discovered.rejected, 2);
    assert.equal(dash.data.kpis.prospects.total, 2);
    assert.equal(dash.data.kpis.email.discovered.valid, 3);
    assert.equal(dash.data.kpis.email.discovered.catch_all, 1);
    assert.equal(dash.data.kpis.email.prospects.valid, 2);
    assert.ok(dash.data.kpis.cost.totalCalls > 0);
    const dashboardSources = new Set(dash.data.discovery.bySource.map((s) => s.source));
    for (const source of ["google_places", "serper", "apify"]) assert.equal(dashboardSources.has(source), true, source);
    assert.ok(dash.data.discovery.recentRuns.length >= 1);
    assert.ok(dash.data.discovery.lastCompletedAt);
    const dashText = JSON.stringify(dash.data);
    for (const key of Object.values(KEYS)) assert.equal(dashText.includes(key), false);

    // CSV export for the imported prospects.
    const csv = await admin.request("GET", "/api/admin/dashboard/export?dataset=prospects", { headers: { "x-admin-key": env.ADMIN_API_KEY } });
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get("content-type"), /^text\/csv/);
    const csvText = await csv.text();
    const lines = csvText.trim().split(/\r\n/);
    assert.equal(lines.length, 3);
    assert.ok(csvText.includes("Acme Robotics"));
    assert.equal(csvText.includes("Dune Consulting"), false);

    // Independent provider diagnostics through the admin API.
    const diag = await admin.api("POST", "/api/admin/data-providers/diagnostics", { body: {}, headers: { "x-admin-key": env.ADMIN_API_KEY } });
    assert.equal(diag.status, 200, JSON.stringify(diag.data));
    const byId = Object.fromEntries(diag.data.results.map((p) => [p.id, p]));
    for (const id of ["google_places", "serper", "apify", "quickenrich", "zerobounce"]) {
      assert.equal(byId[id].status, "ok", `${id}: ${JSON.stringify(byId[id])}`);
      assert.equal(byId[id].configured, true, id);
    }
    const diagText = JSON.stringify(diag.data);
    for (const key of Object.values(KEYS)) assert.equal(diagText.includes(key), false);
  });

  // Diagnostics require the admin key.
  const unauthorized = await client.api("POST", "/api/admin/data-providers/diagnostics", { body: {} });
  assert.equal(unauthorized.status, 401);

  // Usage was metered per provider and per call.
  const usage = await env.DB.prepare("SELECT provider, COUNT(*) AS calls FROM api_usage_events WHERE organization_id = ? GROUP BY provider ORDER BY provider").bind(orgId).all();
  const providersWithUsage = new Set(usage.results.map((r) => r.provider));
  for (const id of ["google_places", "serper", "apify", "quickenrich", "zerobounce"]) {
    assert.equal(providersWithUsage.has(id), true, id);
  }
  // Draft auto-prep never sends: no queue rows exist for the workspace.
  const queue = await env.DB.prepare("SELECT COUNT(*) AS total FROM send_queue WHERE organization_id = ?").bind(orgId).first();
  assert.equal(Number(queue.total), 0);
});
