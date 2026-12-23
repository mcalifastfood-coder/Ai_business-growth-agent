import test from "node:test";
import assert from "node:assert/strict";
import { createTestEnv, TestClient, PASSWORD, uniqueEmail } from "./helpers/harness.js";

async function signupOwner(env, org = "Dashboard Workspace") {
  const client = new TestClient(env, { ip: "203.0.113.90" });
  await client.primeCsrf();
  const res = await client.signup(uniqueEmail("dash"), PASSWORD, org);
  assert.equal(res.status, 201, JSON.stringify(res.data));
  return { client, orgId: res.data.organization.id, userId: res.data.user.id };
}

async function seedDashboard(env) {
  const { client, orgId, userId } = await signupOwner(env);
  const runAt = "2026-12-20T10:00:00.000Z";
  await env.DB.prepare(
    "INSERT INTO discovery_runs (id, organization_id, source, country, industry, requested_limit, fetched_count, accepted_count, rejected_count, imported_count, status, created_by_user_id, started_at, completed_at, trigger_source) VALUES ('drn_seed', ?, 'wikidata,google_places,serper,apify', 'United States', 'marketing', 5, 6, 3, 3, 2, 'completed', ?, ?, '2026-12-20T10:02:00.000Z', 'manual')"
  ).bind(orgId, userId, runAt).run();
  await env.DB.prepare(
    "INSERT INTO discovery_runs (id, organization_id, source, country, industry, requested_limit, status, error_code, created_by_user_id, started_at, completed_at, trigger_source) VALUES ('drn_failed', ?, 'google_places', 'United States', 'marketing', 5, 'failed', 'google_places_unavailable', ?, '2026-12-22T10:00:00.000Z', '2026-12-22T10:00:05.000Z', 'scheduled')"
  ).bind(orgId, userId).run();

  const prospectRows = [
    ["prs_acme", "Acme Robotics", "Jane Doe", "jane@acme.example", "qualified", 1, 78, "valid", 10, "Google Places API", "2026-12-20T11:00:00.000Z"],
    ["prs_bright", "Brightline Marketing", "Sam Lee", "sam@brightline.example", "new", 0, 55, "valid", 0, "Serper (Google Search)", "2026-12-20T11:05:00.000Z"],
    ["prs_cedar", "Cedar Dental", null, "info@cedar-dental.example", "customer", 1, 40, "valid", 0, "Apify Google Maps Scraper", "2026-12-21T09:00:00.000Z"],
    ["prs_dune", "Dune Consulting", null, "hello@dune-consulting.example", "suppressed", 0, null, "catch_all", 0, "Apify Google Maps Scraper", "2026-12-21T09:05:00.000Z"]
  ];
  for (const [id, company, contact, email, status, permitted, score, emailStatus, intent, source, createdAt] of prospectRows) {
    await env.DB.prepare(
      `INSERT INTO prospects (id, organization_id, company, contact_name, email, website, industry, country, source, source_url, collected_at, lawful_basis, contact_permitted, status, score, created_by_user_id, created_at, updated_at, email_verification_status, buying_intent_score)
       VALUES (?, ?, ?, ?, ?, 'https://example.test', 'Marketing', 'USA', ?, 'https://example.test/source', ?, 'legitimate_interest', ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(id, orgId, company, contact, email, source, createdAt, permitted, status, score, userId, createdAt, createdAt, emailStatus, intent).run();
  }

  const discoveredRows = [
    ["dsp_acme", "Acme Robotics", "Jane Doe", "jane@acme.example", "Google Places API", "google_places", "imported", null, 1, "valid", 76, "high", 0, "2026-12-20T10:05:00.000Z", "2026-12-20T10:06:00.000Z", "prs_acme"],
    ["dsp_bright", "Brightline Marketing", "Sam Lee", "sam@brightline.example", "Serper (Google Search)", "serper", "imported", null, 1, "valid", 78, "high", 10, "2026-12-20T10:05:00.000Z", "2026-12-20T10:07:00.000Z", "prs_bright"],
    ["dsp_cedar", "Cedar Dental", null, "info@cedar-dental.example", "Apify Google Maps Scraper", "apify", "qualified", null, 1, "valid", 32, "low", 0, "2026-12-21T08:59:00.000Z", "2026-12-21T09:00:00.000Z", null],
    ["dsp_dune", "Dune Consulting", null, "hello@dune-consulting.example", "Apify Google Maps Scraper", "apify", "rejected", "email_catch_all", 0, "catch_all", null, null, null, "2026-12-21T08:59:00.000Z", "2026-12-21T09:01:00.000Z", null],
    ["dsp_dup", "Duplicate Co", null, "dup@acme.example", "Serper (Google Search)", "serper", "rejected", "duplicate_existing", 0, null, null, null, null, "2026-12-21T08:59:00.000Z", "2026-12-21T09:02:00.000Z", null],
    ["dsp_old", "Old Co", null, null, "Wikidata", "wikidata", "rejected", "no_published_email", 0, null, null, null, null, "2026-11-01T09:00:00.000Z", "2026-11-01T09:01:00.000Z", null]
  ];
  for (const [id, company, contact, email, source, provider, status, reason, emailVerified, emailStatus, score, band, intent, collectedAt, verifiedAt, importedId] of discoveredRows) {
    await env.DB.prepare(
      `INSERT INTO discovered_prospects (id, organization_id, run_id, company_name, contact_name, website, published_email, country, industry, source, source_url, source_license, collected_at, verified_at, verification_status, rejection_reason, gleif_verified, email_verified, score, score_band, score_factors_json, dedupe_key, imported_prospect_id, source_provider, email_verification_status, email_verification_json, company_size, buying_signals_json, buying_intent_score)
       VALUES (?, ?, 'drn_seed', ?, ?, 'https://example.test', ?, 'United States', 'marketing', ?, 'https://example.test/src', 'Test license', ?, ?, ?, ?, 0, ?, ?, ?, '{}', ?, ?, ?, ?, ?, '11-50', NULL, ?)`
    ).bind(id, orgId, company, contact, email, source, collectedAt, verifiedAt, status, reason, emailVerified, score, band, `${id}_key`, importedId, provider, emailStatus, emailStatus ? JSON.stringify({ status: emailStatus, provider: "zerobounce" }) : null, intent).run();
  }

  const campaignAt = "2026-12-20T11:30:00.000Z";
  for (const [id, name] of [["cmp_1", "Campaign One"], ["cmp_2", "Campaign Two"]]) {
    await env.DB.prepare(
      "INSERT INTO growth_campaigns (id, organization_id, name, audience, status, value_proposition, call_to_action, created_by_user_id, created_at, updated_at) VALUES (?, ?, ?, 'Marketing', 'draft', 'Value', 'Reply', ?, ?, ?)"
    ).bind(id, orgId, name, userId, campaignAt, campaignAt).run();
  }
  await env.DB.prepare(
    "INSERT INTO campaign_messages (id, organization_id, campaign_id, prospect_id, recipient_email, subject, body, status, created_at) VALUES ('msg_1', ?, 'cmp_1', 'prs_acme', 'jane@acme.example', 'Hello', 'Body', 'draft', ?)"
  ).bind(orgId, campaignAt).run();

  const queueRows = [
    ["sq_1", "cmp_1", "jane@acme.example", "sent", "delivered", "resend"],
    ["sq_2", "cmp_2", "sam@brightline.example", "sent", "accepted", "resend"],
    ["sq_3", "cmp_1", "bounce@acme.example", "sent", "bounced", "resend"],
    ["sq_4", "cmp_1", "queued@acme.example", "queued", "submitted", "resend"],
    ["sq_5", "cmp_1", "held@acme.example", "held_allowlist", "submitted", "resend"],
    ["sq_6", "cmp_1", "failed@acme.example", "failed", "submitted", "resend"],
    ["sq_7", "cmp_1", "complaint@acme.example", "complained", "complained", "resend"]
  ];
  for (const [id, campaignId, to, status, deliveryStatus, provider] of queueRows) {
    await env.DB.prepare(
      `INSERT INTO send_queue (id, organization_id, prospect_id, campaign_id, to_email, subject, body, status, idempotency_key, attempts, next_attempt_at, created_at, sent_at, provider, delivery_status)
       VALUES (?, ?, NULL, ?, ?, 'Subject', 'Body', ?, ?, 1, ?, '2026-12-20T12:00:00.000Z', ?, ?, ?)`
    ).bind(id, orgId, campaignId, to, status, `idem_${id}`, campaignAt, status === "queued" ? null : "2026-12-20T12:01:00.000Z", provider, deliveryStatus).run();
  }

  const inboundRows = [
    ["inb_1", "evt_1", "prs_acme", "jane@acme.example", "reply", "interested", "2026-12-20T14:00:00.000Z"],
    ["inb_2", "evt_2", "prs_bright", "sam@brightline.example", "reply", "not_interested", "2026-12-20T15:00:00.000Z"],
    ["inb_3", "evt_3", null, "jane@acme.example", "delivered", "delivered", "2026-12-20T12:02:00.000Z"],
    ["inb_4", "evt_4", null, "bounce@acme.example", "bounce", "bounce", "2026-12-20T12:03:00.000Z"]
  ];
  for (const [id, eventId, prospectId, from, eventType, classification, receivedAt] of inboundRows) {
    await env.DB.prepare(
      "INSERT INTO inbound_emails (id, provider_event_id, organization_id, prospect_id, from_email, to_email, subject, text_body, classification, event_type, received_at) VALUES (?, ?, ?, ?, ?, 'reply@scale.test', 'Subject', 'Body', ?, ?, ?)"
    ).bind(id, eventId, orgId, prospectId, from, classification, eventType, receivedAt).run();
  }

  const payAt = "2026-12-20T16:00:00.000Z";
  const expiresAt = "2027-12-20T16:00:00.000Z";
  await env.DB.prepare(
    `INSERT INTO founding_offer_payments (id, provider, provider_transaction_id, offer_code, user_id, organization_id, amount_minor, currency, status, verified_at, verified_by, paid_at, access_starts_at, access_expires_at, seat_number, created_at, updated_at)
     VALUES ('pay_completed', 'polar', 'ord_paid_seed', 'FOUNDING_100_ANNUAL', ?, ?, 14900, 'USD', 'completed', ?, 'polar_webhook', ?, ?, ?, 1, ?, ?)`
  ).bind(userId, orgId, payAt, payAt, payAt, expiresAt, payAt, payAt).run();
  await env.DB.prepare(
    `INSERT INTO founding_offer_payments (id, provider, provider_transaction_id, offer_code, user_id, organization_id, amount_minor, currency, status, paid_at, seat_number, created_at, updated_at)
     VALUES ('pay_refunded', 'polar', 'ord_refund_seed', 'FOUNDING_100_ANNUAL', ?, ?, 14900, 'USD', 'refunded', ?, 1, ?, ?)`
  ).bind(userId, orgId, payAt, payAt, payAt).run();
  await env.DB.prepare(
    `INSERT INTO founding_offer_payments (id, provider, provider_transaction_id, offer_code, user_id, organization_id, amount_minor, currency, status, paid_at, created_at, updated_at)
     VALUES ('pay_review', 'polar', 'ord_review_seed', 'FOUNDING_100_ANNUAL', ?, ?, 14900, 'USD', 'review', ?, ?, ?)`
  ).bind(userId, orgId, payAt, payAt, payAt).run();

  const usageRows = [
    ["use_gp", "google_places", "company_search", 1, 0.032, "ok", "2026-12-20T10:00:01.000Z"],
    ["use_serper_1", "serper", "company_search", 1, 0.001, "ok", "2026-12-20T10:00:02.000Z"],
    ["use_serper_2", "serper", "buying_signals", 1, 0.001, "ok", "2026-12-20T10:00:03.000Z"],
    ["use_serper_3", "serper", "decision_maker_search", 1, 0.001, "ok", "2026-12-20T10:00:04.000Z"],
    ["use_apify", "apify", "company_search", 1, 0, "error", "2026-12-20T10:00:05.000Z"],
    ["use_zb_1", "zerobounce", "validate", 1, 0.0008, "ok", "2026-12-20T10:00:06.000Z"],
    ["use_zb_2", "zerobounce", "validate", 1, 0.0008, "ok", "2026-12-20T10:00:07.000Z"],
    ["use_resend_1", "resend", "send_email", 1, 0.0004, "ok", "2026-12-20T12:00:01.000Z"],
    ["use_resend_2", "resend", "send_email", 1, 0.0004, "ok", "2026-12-20T12:00:02.000Z"],
    ["use_resend_3", "resend", "send_email", 1, 0.0004, "ok", "2026-12-20T12:00:03.000Z"],
    ["use_old", "google_places", "company_search", 1, 5, "ok", "2026-11-15T10:00:00.000Z"]
  ];
  for (const [id, provider, operation, units, cost, status, createdAt] of usageRows) {
    await env.DB.prepare(
      "INSERT INTO api_usage_events (id, organization_id, provider, operation, units, cost_usd, status, error_code, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(id, orgId, provider, operation, units, cost, status, status === "error" ? "apify_timeout" : null, createdAt).run();
  }
  await env.DB.prepare("INSERT INTO provider_health (provider, status, consecutive_failures, last_error, updated_at) VALUES ('resend', 'ok', 0, NULL, '2026-12-20T12:00:00.000Z')").run();
  await env.DB.prepare("INSERT INTO inbox_seed_results (id, organization_id, provider, recipient_email, placement, created_at) VALUES ('seed_1', ?, 'resend', 'seed@acme.example', 'inbox', '2026-12-20T12:05:00.000Z')").bind(orgId).run();
  return { client, orgId, userId };
}

test("admin dashboard returns real KPI totals computed from D1 with role protection and filters", async () => {
  const env = createTestEnv();
  const { client, orgId } = await seedDashboard(env);
  const admin = new TestClient(env, { ip: "203.0.113.91" });
  const key = { "x-admin-key": env.ADMIN_API_KEY };

  assert.equal((await admin.api("GET", "/api/admin/dashboard")).status, 401);
  assert.equal((await client.api("GET", "/api/admin/dashboard")).status, 401);
  assert.equal((await admin.api("GET", "/api/admin/dashboard", { headers: { "x-admin-key": "wrong-key-0123456789" } })).status, 401);

  const res = await admin.api("GET", "/api/admin/dashboard", { headers: key });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  const data = res.data;
  assert.equal(data.kpis.discovered.records, 6);
  assert.equal(data.kpis.discovered.companies, 6);
  assert.equal(data.kpis.discovered.contactsExtracted, 2);
  assert.equal(data.kpis.discovered.accepted, 3);
  assert.equal(data.kpis.discovered.imported, 2);
  assert.equal(data.kpis.discovered.rejected, 3);
  assert.equal(data.kpis.discovered.duplicatesRemoved, 1);
  assert.equal(data.kpis.discovered.emailVerified, 3);

  assert.equal(data.kpis.prospects.total, 4);
  assert.equal(data.kpis.prospects.contactPermitted, 2);
  assert.equal(data.kpis.prospects.qualified, 2);
  assert.equal(data.kpis.prospects.customers, 1);
  assert.equal(data.kpis.prospects.suppressed, 1);

  assert.equal(data.kpis.email.discovered.valid, 3);
  assert.equal(data.kpis.email.discovered.catch_all, 1);
  assert.equal(data.kpis.email.discovered.unverified, 2);
  assert.equal(data.kpis.email.discovered.invalid, 0);
  assert.equal(data.kpis.email.prospects.valid, 3);
  assert.equal(data.kpis.email.prospects.catch_all, 1);

  const s = data.kpis.sending;
  assert.equal(s.queued, 1);
  assert.equal(s.held_allowlist, 1);
  assert.equal(s.sent, 3);
  assert.equal(s.accepted, 2);
  assert.equal(s.delivered, 1);
  assert.equal(s.bounced, 1);
  assert.equal(s.complained, 1);
  assert.equal(s.failed, 1);

  assert.equal(data.kpis.replies.total, 2);
  assert.equal(data.kpis.replies.interested, 1);
  assert.equal(data.kpis.replies.byClassification.interested, 1);
  assert.equal(data.kpis.replies.byClassification.not_interested, 1);
  assert.equal(data.kpis.replies.byEventType.reply, 2);
  assert.equal(data.kpis.replies.byEventType.delivered, 1);
  assert.equal(data.kpis.replies.byEventType.bounce, 1);

  assert.equal(data.kpis.sales.completedPayments, 1);
  assert.equal(data.kpis.sales.paidWorkspaces, 1);
  assert.equal(data.kpis.sales.revenueMinor, 14900);
  assert.equal(data.kpis.sales.revenueUsd, 149);
  assert.equal(data.kpis.sales.refundedPayments, 1);
  assert.equal(data.kpis.sales.pendingClaims, 1);

  // No date filter: usage includes the older $5.00 November row as well.
  assert.equal(data.kpis.cost.totalCalls, 11);
  assert.equal(data.kpis.cost.totalUsd, 5.0378);
  assert.equal(data.kpis.cost.costPerPaidCustomerUsd, 5.0378);
  assert.equal(data.kpis.cost.hasDefaultEstimates, true);

  const f = data.kpis.funnel;
  assert.equal(f.companiesDiscovered, 6);
  assert.equal(f.acceptedForReview, 3);
  assert.equal(f.importedProspects, 2);
  assert.equal(f.contactPermittedProspects, 2);
  assert.equal(f.qualifiedProspects, 2);
  assert.equal(f.emailsSent, 3);
  assert.equal(f.providerAccepted, 2);
  assert.equal(f.delivered, 1);
  assert.equal(f.replies, 2);
  assert.equal(f.interestedReplies, 1);
  assert.equal(f.paidCustomers, 1);
  assert.equal(f.replyRatePct, 66.67);
  assert.equal(f.acceptedToReplyPct, 100);
  assert.equal(f.costPerPaidCustomerUsd, 5.0378);

  const sources = Object.fromEntries(data.discovery.bySource.map((r) => [r.source, r]));
  assert.equal(sources.google_places.total, 1);
  assert.equal(sources.google_places.accepted, 1);
  assert.equal(sources.serper.total, 2);
  assert.equal(sources.serper.duplicates, 1);
  assert.equal(sources.apify.total, 2);
  assert.equal(sources.wikidata.total, 1);
  assert.equal(sources.wikidata.accepted, 0);

  assert.equal(data.discovery.recentRuns.length, 2);
  assert.equal(data.discovery.failedRunsInRange, 1);
  assert.equal(data.leadQualification.bands.find((b) => b.band === "high").total, 2);
  assert.equal(data.leadQualification.bands.find((b) => b.band === "unscored").total, 3);
  assert.equal(data.leadQualification.topProspects[0].company, "Acme Robotics");
  assert.equal(data.leadQualification.topProspects.length, 4);

  const usage = Object.fromEntries(data.apiUsage.byProvider.map((p) => [p.provider, p]));
  assert.equal(usage.google_places.calls, 2);
  assert.equal(usage.google_places.costUsd, 5.032);
  assert.equal(usage.serper.calls, 3);
  assert.equal(usage.serper.costUsd, 0.003);
  assert.equal(usage.apify.calls, 1);
  assert.equal(usage.apify.failedCalls, 1);
  assert.equal(usage.apify.costUsd, 0);
  assert.equal(usage.resend.calls, 3);
  assert.equal(usage.zerobounce.calls, 2);
  assert.equal(usage.google_places.costSource, "default_estimate");

  assert.equal(data.health.providerHealth.length, 1);
  assert.equal(data.health.providerHealth[0].provider, "resend");
  assert.equal(data.health.inboxPlacement[0].placement, "inbox");

  // Date range filter excludes old rows (November usage/discovery and prospects outside 21 Dec).
  const filtered = await admin.api("GET", "/api/admin/dashboard?from=2026-12-21&to=2026-12-21", { headers: key });
  assert.equal(filtered.status, 200, JSON.stringify(filtered.data));
  assert.equal(filtered.data.kpis.discovered.records, 3);
  assert.equal(filtered.data.kpis.discovered.accepted, 1);
  assert.equal(filtered.data.kpis.discovered.rejected, 2);
  assert.equal(filtered.data.kpis.discovered.duplicatesRemoved, 1);
  assert.equal(filtered.data.kpis.prospects.total, 2);
  assert.equal(filtered.data.kpis.prospects.customers, 1);
  assert.equal(filtered.data.kpis.cost.totalUsd, 0);
  assert.equal(filtered.data.kpis.sending.sent, 0);
  assert.equal(filtered.data.kpis.replies.total, 0);

  // Source filter narrows discovered rows.
  const bySource = await admin.api("GET", "/api/admin/dashboard?source=apify", { headers: key });
  assert.equal(bySource.status, 200);
  assert.equal(bySource.data.kpis.discovered.records, 2);
  assert.equal(bySource.data.kpis.discovered.accepted, 1);
  assert.equal(bySource.data.kpis.discovered.rejected, 1);
  assert.equal(bySource.data.kpis.discovered.emailVerified, 1);

  // Campaign filter narrows sending rows only.
  const byCampaign = await admin.api("GET", "/api/admin/dashboard?campaignId=cmp_2", { headers: key });
  assert.equal(byCampaign.status, 200);
  assert.equal(byCampaign.data.kpis.sending.sent, 1);
  assert.equal(byCampaign.data.kpis.sending.accepted, 1);
  assert.equal(byCampaign.data.kpis.sending.queued, 0);

  // Invalid filters are rejected cleanly.
  assert.equal((await admin.api("GET", "/api/admin/dashboard?from=not-a-date", { headers: key })).status, 400);
  assert.equal((await admin.api("GET", "/api/admin/dashboard?from=2026-12-22&to=2026-12-20", { headers: key })).status, 400);
  assert.equal((await admin.api("GET", "/api/admin/dashboard?source=apify", { headers: key })).data.filters.source, "apify");

  // Definitions are shipped with the numbers so operators know what each metric means.
  assert.match(data.definitions.accepted, /NOT proof of inbox delivery/i);
  assert.match(data.definitions.validEmail, /ZeroBounce|independent verifier/i);
  assert.equal(JSON.stringify(data).includes(env.ADMIN_API_KEY), false);
  assert.equal(data.payments.recentPayments.length, 3);
  assert.equal(data.payments.recentPayments.some((p) => p.status === "completed" && p.seatNumber === 1), true);
});

test("admin dashboard CSV export is authorized, filterable and neutralizes formula injection", async () => {
  const env = createTestEnv();
  const { orgId } = await seedDashboard(env);
  const admin = new TestClient(env, { ip: "203.0.113.92" });
  const key = { "x-admin-key": env.ADMIN_API_KEY };

  assert.equal((await admin.api("GET", "/api/admin/dashboard/export?dataset=discovered")).status, 401);

  const discovered = await admin.request("GET", "/api/admin/dashboard/export?dataset=discovered", { headers: key });
  assert.equal(discovered.status, 200);
  assert.match(discovered.headers.get("content-type"), /^text\/csv/);
  assert.match(discovered.headers.get("content-disposition"), /attachment; filename="scale-flow-discovered-\d{4}-\d{2}-\d{2}\.csv"/);
  const csvText = await discovered.text();
  const lines = csvText.trim().split(/\r\n/);
  assert.ok(lines[0].startsWith('"company_name","contact_name","job_title","website","email","country","industry","source","source_provider"'));
  assert.equal(lines.length, 7);
  assert.ok(csvText.includes("Acme Robotics"));
  assert.equal(csvText.includes(env.ADMIN_API_KEY), false);

  const filtered = await admin.request("GET", "/api/admin/dashboard/export?dataset=discovered&source=apify", { headers: key });
  assert.equal(filtered.status, 200);
  const filteredLines = (await filtered.text()).trim().split(/\r\n/);
  assert.equal(filteredLines.length, 3);

  for (const dataset of ["prospects", "sending", "api_usage", "campaigns", "inbound", "payments"]) {
    const res = await admin.request("GET", `/api/admin/dashboard/export?dataset=${dataset}`, { headers: key });
    assert.equal(res.status, 200, dataset);
    const text = await res.text();
    assert.ok(text.split(/\r\n/).length >= 2, dataset);
  }
  const bad = await admin.api("GET", "/api/admin/dashboard/export?dataset=secrets", { headers: key });
  assert.equal(bad.status, 400);

  // Formula injection: a cell starting with =, +, - or @ is prefixed with a single quote.
  const injectionEnv = createTestEnv();
  const owner = await signupOwner(injectionEnv, "Injection Workspace");
  const now = "2026-12-20T10:00:00.000Z";
  await injectionEnv.DB.prepare(
    "INSERT INTO discovery_runs (id, organization_id, source, country, industry, requested_limit, status, created_by_user_id, started_at, completed_at) VALUES ('drn_inj', ?, 'serper', 'United States', NULL, 5, 'completed', ?, ?, ?)"
  ).bind(owner.orgId, owner.userId, now, now).run();
  const evilRows = [
    ["dsp_formula", '=HYPERLINK("http://evil.example","click")', "+cmd|' /C calc'!A0", "@SUM(1+1)", "-2+3"],
    ["dsp_safe", "Safe Company", "Jane Doe", "jane@safe.example", "Normal"]
  ];
  for (const [id, company, contact, email, title] of evilRows) {
    await injectionEnv.DB.prepare(
      `INSERT INTO discovered_prospects (id, organization_id, run_id, company_name, contact_name, job_title, website, published_email, source, source_url, collected_at, verified_at, verification_status, dedupe_key)
       VALUES (?, ?, 'drn_inj', ?, ?, ?, 'https://example.test', ?, 'Serper', 'https://example.test/src', ?, ?, 'qualified', ?)`
    ).bind(id, owner.orgId, company, contact, title, email, now, now, `${id}_key`).run();
  }
  const injectionAdmin = new TestClient(injectionEnv, { ip: "203.0.113.93" });
  const inj = await injectionAdmin.request("GET", "/api/admin/dashboard/export?dataset=discovered", { headers: { "x-admin-key": injectionEnv.ADMIN_API_KEY } });
  assert.equal(inj.status, 200);
  const injCsv = await inj.text();
  assert.ok(injCsv.includes(`"'=HYPERLINK(""http://evil.example"",""click"")"`));
  assert.ok(injCsv.includes(`"'+cmd|' /C calc'!A0"`));
  assert.ok(injCsv.includes(`"'@SUM(1+1)"`));
  assert.ok(injCsv.includes(`"'-2+3"`));
  assert.ok(injCsv.includes('"Safe Company"'));
  assert.equal(orgId.length > 0, true);
});
