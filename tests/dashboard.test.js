import test from "node:test";
import assert from "node:assert/strict";
import { createTestEnv, TestClient, PASSWORD, uniqueEmail } from "./helpers/harness.js";
import { APP_JS } from "../src/ui/app-client.js";
import { SITE_CSS } from "../src/ui/styles.js";
import { handlePage } from "../src/ui/pages.js";

async function account(env, { email = uniqueEmail("dash"), ip = "203.0.113.210" } = {}) {
  const client = new TestClient(env, { ip });
  await client.primeCsrf();
  const result = await client.signup(email, PASSWORD, "ScaleFlow Demo");
  assert.equal(result.status, 201);
  const admin = new TestClient(env, { ip: "203.0.113.99" });
  const users = await admin.api("GET", "/api/admin/users", { headers: { "x-admin-key": env.ADMIN_API_KEY } });
  const user = (users.data.users || []).find((u) => u.email === email);
  if (user) await admin.api("POST", `/api/admin/users/${user.id}/verify-email`, { body: {}, headers: { "x-admin-key": env.ADMIN_API_KEY } });
  return { client, orgId: result.data.organization.id };
}

function prospectBody(overrides = {}) {
  return {
    company: "Northstar Studio",
    email: `lead-${crypto.randomUUID()}@dash.invalid`,
    needSummary: "Hiring support staff",
    source: "Company website",
    sourceUrl: "https://dash.invalid/contact",
    lawfulBasis: "Consent",
    contactPermitted: true,
    ...overrides
  };
}

test("workspace dashboard returns real aggregates, trends and deltas", async () => {
  const env = createTestEnv();
  const { client } = await account(env);
  assert.equal((await client.api("PATCH", "/api/workspace/settings", { body: { valueProposition: "We organize qualified customer conversations." } })).status, 200);

  const leadA = await client.api("POST", "/api/leads", { body: prospectBody({ company: "Alpha Co", source: "Company website" }) });
  const leadB = await client.api("POST", "/api/leads", { body: prospectBody({ company: "Beta Co", source: "Referral" }) });
  await client.api("POST", "/api/leads", { body: prospectBody({ company: "Gamma Co", source: "Company website" }) });
  await client.api("POST", "/api/leads", { body: prospectBody({ company: "Delta Co", source: "Event list" }) });
  await client.api("POST", "/api/leads", { body: prospectBody({ company: "Epsilon Co", source: "Partner" }) });
  await client.api("POST", "/api/leads", { body: prospectBody({ company: "Zeta Co", source: "Directory" }) });
  assert.equal((await client.api("PATCH", `/api/leads/${leadA.data.prospect.id}`, { body: { status: "qualified" } })).status, 200);
  assert.equal((await client.api("PATCH", `/api/leads/${leadB.data.prospect.id}`, { body: { status: "customer" } })).status, 200);

  const campaign = await client.api("POST", "/api/campaigns", { body: { name: "Dashboard Campaign", callToAction: "Reply to talk.", leadIds: [leadA.data.prospect.id] } });
  await client.api("POST", `/api/campaigns/${campaign.data.campaign.id}/submit`, { body: {} });
  assert.equal((await client.api("POST", `/api/campaigns/${campaign.data.campaign.id}/approve`, { body: { confirm: true } })).status, 200);
  assert.equal((await client.api("POST", "/api/inbox/replies", { body: { leadId: leadA.data.prospect.id, text: "Interested, tell me more." } })).status, 201);
  const past = new Date(Date.now() - 3600 * 1000).toISOString();
  assert.equal((await client.api("POST", "/api/tasks", { body: { title: "Follow up", prospectId: leadA.data.prospect.id, dueAt: past } })).status, 201);

  const overview = await client.api("GET", "/api/overview?days=30");
  assert.equal(overview.status, 200);
  const d = overview.data.dashboard;
  assert.equal(d.period.days, 30);
  assert.equal(d.chart.labels.length, 30);
  assert.equal(d.chart.cumulativeProspects.length, 30);
  assert.equal(d.chart.cumulativeProspects[29], 6);
  assert.equal(d.chart.newProspects.reduce((a, b) => a + b, 0), 6);
  assert.equal(d.kpis.qualifiedLeads.value, 2);
  assert.equal(d.kpis.conversations.value, 1);
  assert.equal(d.kpis.approvedDrafts.value, 1);
  assert.equal(d.kpis.followUps.value, 1);
  assert.equal(d.kpis.customers.value, 1);
  // No previous-period activity exists, so a non-zero current value reports "new" (null), never a fake percentage.
  assert.equal(d.kpis.qualifiedLeads.deltaPct, null);
  assert.equal(d.kpis.qualifiedLeads.previous, 0);
  assert.equal(d.kpis.qualifiedLeads.spark.length, 30);
  assert.equal(d.kpis.qualifiedLeads.spark[29], 2);

  assert.deepEqual(d.funnel, { leads: 6, qualified: 2, approvedDrafts: 1, customers: 1 });
  assert.equal(d.sources.total, 6);
  assert.equal(d.sources.items.length, 5);
  assert.equal(d.sources.items[0].name, "Company website");
  assert.equal(d.sources.items[0].count, 2);
  assert.equal(d.sources.items[0].pct, 33.3);
  assert.equal(d.sources.items[4].name, "Other sources");
  assert.equal(d.sources.items[4].count, 1);
  assert.equal(d.summary.length, 4);
  assert.equal(d.summary[0].value, 6);
  assert.equal(d.summary[0].spark.length, 7);
  assert.match(d.note, /No sample or fabricated data/);

  // Existing metrics stay available for other consumers.
  assert.equal(overview.data.metrics.prospectsTotal, 6);
  assert.equal(overview.data.metrics.repliesReceived, 1);

  // Period selection is bounded to supported windows; unsupported values fall back to 30 days.
  const week = await client.api("GET", "/api/overview?days=7");
  assert.equal(week.data.dashboard.period.days, 7);
  assert.equal(week.data.dashboard.chart.labels.length, 7);
  const fallback = await client.api("GET", "/api/overview?days=999");
  assert.equal(fallback.data.dashboard.period.days, 30);
  const quarter = await client.api("GET", "/api/overview?days=90");
  assert.equal(quarter.data.dashboard.period.days, 90);
});

test("dashboard metrics compare against the previous period and stay tenant-isolated", async () => {
  const env = createTestEnv();
  const a = await account(env, { ip: "203.0.113.211" });
  const b = await account(env, { ip: "203.0.113.212" });
  const nowMs = Date.now();
  const dayMs = 86400000;
  const todayStart = Date.UTC(new Date(nowMs).getUTCFullYear(), new Date(nowMs).getUTCMonth(), new Date(nowMs).getUTCDate());
  const periodStart = todayStart + dayMs - 30 * dayMs;
  const previousStart = periodStart - 30 * dayMs;
  const insert = async (id, createdAt, status) => {
    await env.DB.prepare("INSERT INTO prospects (id, organization_id, company, email, source, source_url, collected_at, lawful_basis, contact_permitted, status, created_by_user_id, created_at, updated_at) VALUES (?, ?, ?, NULL, 'Referral', 'https://prev.invalid', ?, 'Consent', 1, ?, ?, ?, ?)")
      .bind(id, a.orgId, "Previous Co", createdAt, status, (await env.DB.prepare("SELECT owner_user_id AS uid FROM organizations WHERE id = ?").bind(a.orgId).first()).uid, createdAt, createdAt).run();
  };
  await insert("prs_prev1", new Date(previousStart + 3600 * 1000).toISOString(), "qualified");
  await insert("prs_prev2", new Date(previousStart + 2 * 3600 * 1000).toISOString(), "new");
  await insert("prs_curr1", new Date(periodStart + 3600 * 1000).toISOString(), "qualified");

  const overviewA = await a.client.api("GET", "/api/overview?days=30");
  const d = overviewA.data.dashboard;
  assert.equal(d.kpis.qualifiedLeads.value, 1);
  assert.equal(d.kpis.qualifiedLeads.previous, 1);
  assert.equal(d.kpis.qualifiedLeads.deltaPct, 0);
  assert.equal(d.chart.baselineProspects, 2);
  assert.equal(d.chart.cumulativeProspects[29], 3);

  const overviewB = await b.client.api("GET", "/api/overview?days=30");
  const db = overviewB.data.dashboard;
  assert.equal(db.kpis.qualifiedLeads.value, 0);
  assert.equal(db.kpis.qualifiedLeads.deltaPct, 0);
  assert.equal(db.chart.cumulativeProspects[29], 0);
  assert.deepEqual(db.sources, { total: 0, items: [] });
  assert.deepEqual(db.funnel, { leads: 0, qualified: 0, approvedDrafts: 0, customers: 0 });
});

test("app shell renders the ScaleFlow dashboard structure with real nav routes and no fake data", async () => {
  const env = createTestEnv();
  const request = new Request("https://app.test/app", { method: "GET", headers: { cookie: "__Host-sid=fake" } });
  const response = handlePage(request, env, new URL("https://app.test/app"));
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /class="sf-brand"[^>]*>SCALE<span>FLOW<\/span><\/a>/);
  const routes = ["overview", "prospects", "inbox", "campaigns", "tasks", "reports", "integrations", "billing", "settings"];
  for (const route of routes) assert.match(html, new RegExp('data-route="' + route + '"'));
  for (const label of ["Overview", "Leads", "Conversations", "Campaigns", "Follow-ups", "Reports", "Integrations", "Billing", "Settings"]) {
    assert.ok(html.includes("<span>" + label + "</span>"), label);
  }
  assert.match(html, /<aside class="sidebar"/);
  assert.match(html, /id="org-badge"/);
  assert.match(html, /id="who"/);
  assert.match(html, /id="logout-btn"/);
  assert.match(html, /id="view"/);

  // Dashboard markup and chart helpers exist in the client bundle and use real API data only.
  for (const marker of ["Growth Overview", "Prospect Growth Over Time", "Top Prospect Sources", "Conversion Funnel", "Performance Summary", "sf-kpis", 'data-gran="daily"', "/api/overview?days="]) {
    assert.ok(APP_JS.includes(marker), marker);
  }
  assert.equal(/87,420|Pipeline Value|Won Deals|Booked Calls|Linkedin Outreach|Paid Ads/.test(APP_JS), false);
  assert.equal(/87,420|Pipeline Value|Won Deals|Booked Calls/.test(html), false);

  // Theme tokens and responsive rules for the new design exist in the shared stylesheet.
  for (const token of [".sf-kpis", ".sf-kpi-value", ".sf-card", ".sf-donut", ".sf-funnel-bar", ".sf-sum-row", ".sf-brand", "@media (max-width:1180px)"]) {
    assert.ok(SITE_CSS.includes(token), token);
  }
  assert.match(SITE_CSS, /#050912/);

  // Auth pages carry data-page on an inner element, so the client must resolve it there to bind forms.
  const login = handlePage(new Request("https://app.test/login", { method: "GET" }), env, new URL("https://app.test/login"));
  assert.equal(login.status, 200);
  assert.match(await login.text(), /data-page="login"/);
  assert.ok(APP_JS.includes('document.querySelector("[data-page]")'));
});
