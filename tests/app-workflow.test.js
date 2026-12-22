import test from "node:test";
import assert from "node:assert/strict";
import { createTestEnv, TestClient, PASSWORD, uniqueEmail } from "./helpers/harness.js";

async function account(env, { email = uniqueEmail("flow"), ip = "203.0.113.10", org = "Flow Workspace" } = {}) {
  const client = new TestClient(env, { ip });
  await client.primeCsrf();
  const result = await client.signup(email, PASSWORD, org);
  assert.equal(result.status, 201, JSON.stringify(result.data));
  // Verify email via admin so gated data endpoints are accessible.
  const admin = new TestClient(env, { ip: "203.0.113.99" });
  const users = await admin.api("GET", "/api/admin/users", { headers: { "x-admin-key": env.ADMIN_API_KEY } });
  const user = (users.data.users || []).find((u) => u.email === email);
  if (user) await admin.api("POST", `/api/admin/users/${user.id}/verify-email`, { body: {}, headers: { "x-admin-key": env.ADMIN_API_KEY } });
  return { client, email, userId: result.data.user.id, orgId: result.data.organization.id };
}

function prospectBody(overrides = {}) {
  return {
    company: "Northstar Studio",
    contactName: "Alex",
    email: `alex-${crypto.randomUUID()}@northstar.invalid`,
    website: "https://northstar.invalid",
    needSummary: "Hiring customer support staff",
    source: "Company website",
    sourceUrl: "https://northstar.invalid/contact",
    lawfulBasis: "Legitimate interest",
    contactPermitted: true,
    ...overrides
  };
}

const SIGNALS_TRUE = {
  verifiedBusinessIdentity: true,
  relevantNeedSignal: true,
  decisionMakerIdentified: true,
  permittedContactChannel: true,
  recentIntentSignal: true
};

async function adminClient(env) {
  const client = new TestClient(env, { ip: "203.0.113.99" });
  return client;
}

test("prospects require provenance, explicit permission and deduplicate", async () => {
  const env = createTestEnv();
  const { client } = await account(env);
  const email = "dedupe@prospect.invalid";
  const missingPermission = await client.api("POST", "/api/leads", { body: { ...prospectBody({ email }), contactPermitted: undefined } });
  assert.equal(missingPermission.status, 400);
  assert.equal(missingPermission.data.code, "invalid_permission");
  const badUrl = await client.api("POST", "/api/leads", { body: prospectBody({ email, sourceUrl: "javascript:alert(1)" }) });
  assert.equal(badUrl.status, 400);
  assert.equal(badUrl.data.code, "invalid_source_url");
  const missingBasis = await client.api("POST", "/api/leads", { body: prospectBody({ email, lawfulBasis: "" }) });
  assert.equal(missingBasis.status, 400);

  const created = await client.api("POST", "/api/leads", { body: prospectBody({ email }) });
  assert.equal(created.status, 201);
  assert.equal(created.data.prospect.sourceUrl, "https://northstar.invalid/contact");
  assert.equal(created.data.prospect.contactPermitted, true);
  assert.equal(created.data.prospect.status, "new");
  assert.ok(created.data.prospect.collectedAt);

  const duplicate = await client.api("POST", "/api/leads", { body: prospectBody({ email }) });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.data.code, "duplicate_prospect");

  const usage = await client.api("GET", "/api/usage");
  assert.equal(usage.data.usage.prospects.used, 1);
  assert.equal(usage.data.usage.prospects.limit, 250);
});

test("prospect import validates records, skips duplicates and suppressed contacts, and enforces quota", async () => {
  const env = createTestEnv();
  const { client, orgId } = await account(env);
  const invalid = await client.api("POST", "/api/leads/import", { body: { lawfulBasis: "Consent", records: [{ company: "Bad", contactEmail: "bad-email", source: "x", sourceUrl: "https://x.invalid", contactPermitted: true }] } });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.data.code, "invalid_import");

  const first = await client.api("POST", "/api/leads/import", {
    body: {
      lawfulBasis: "Consent",
      records: [
        { company: "Acme One", contactEmail: "one@acme.invalid", source: "Own list", sourceUrl: "https://acme.invalid/one", contactPermitted: true },
        { company: "Acme Two", contactEmail: "two@acme.invalid", source: "Own list", sourceUrl: "https://acme.invalid/two", contactPermitted: false }
      ]
    }
  });
  assert.equal(first.status, 201);
  assert.equal(first.data.imported, 2);

  const suppressedLead = await client.api("POST", "/api/leads", { body: prospectBody({ email: "stop@acme.invalid" }) });
  assert.equal(suppressedLead.status, 201);
  assert.equal((await client.api("POST", `/api/leads/${suppressedLead.data.prospect.id}/suppress`, { body: { reason: "Asked to stop" } })).status, 200);

  const again = await client.api("POST", "/api/leads/import", {
    body: {
      lawfulBasis: "Consent",
      records: [
        { company: "Acme One", contactEmail: "one@acme.invalid", source: "Own list", sourceUrl: "https://acme.invalid/one", contactPermitted: true },
        { company: "Acme Three", contactEmail: "three@acme.invalid", source: "Own list", sourceUrl: "https://acme.invalid/three", contactPermitted: true },
        { company: "Stop Again", contactEmail: "stop@acme.invalid", source: "Own list", sourceUrl: "https://acme.invalid/stop", contactPermitted: true }
      ]
    }
  });
  assert.equal(again.status, 201);
  assert.equal(again.data.imported, 1);
  assert.equal(again.data.skippedDuplicates, 1);
  assert.equal(again.data.skippedSuppressed, 1);

  const suppressedDuplicate = await client.api("POST", "/api/leads", { body: prospectBody({ email: "stop@acme.invalid" }) });
  assert.equal(suppressedDuplicate.status, 409);
  assert.equal(suppressedDuplicate.data.code, "contact_suppressed");

  // Fill quota to one remaining prospect, then verify atomic quota enforcement.
  const month = new Date().toISOString().slice(0, 7);
  await env.DB.prepare("UPDATE organization_usage SET used = 249 WHERE organization_id = ? AND month = ? AND metric = 'prospects'").bind(orgId, month).run();
  const tooMany = await client.api("POST", "/api/leads/import", {
    body: { lawfulBasis: "Consent", records: [
      { company: "Quota A", contactEmail: "qa@quota.invalid", source: "Own", sourceUrl: "https://quota.invalid/a", contactPermitted: true },
      { company: "Quota B", contactEmail: "qb@quota.invalid", source: "Own", sourceUrl: "https://quota.invalid/b", contactPermitted: true }
    ] }
  });
  assert.equal(tooMany.status, 402);
  assert.equal(tooMany.data.code, "plan_quota_exceeded");
  const countAfterFail = await env.DB.prepare("SELECT COUNT(*) AS total FROM prospects WHERE organization_id = ?").bind(orgId).first();
  assert.equal(Number(countAfterFail.total), 4);
  const lastOne = await client.api("POST", "/api/leads", { body: prospectBody({ company: "Quota Last", email: "last@quota.invalid" }) });
  assert.equal(lastOne.status, 201);
  const over = await client.api("POST", "/api/leads", { body: prospectBody({ company: "Quota Over", email: "over@quota.invalid" }) });
  assert.equal(over.status, 402);
});

test("scoring is transparent, explainable and never authorizes outreach", async () => {
  const env = createTestEnv();
  const { client } = await account(env);
  const lead = await client.api("POST", "/api/leads", { body: prospectBody() });
  const id = lead.data.prospect.id;
  const bad = await client.api("POST", `/api/leads/${id}/score`, { body: { signals: { verifiedBusinessIdentity: true } } });
  assert.equal(bad.status, 400);
  const scored = await client.api("POST", `/api/leads/${id}/score`, { body: { signals: { ...SIGNALS_TRUE, recentIntentSignal: false } } });
  assert.equal(scored.status, 200);
  assert.equal(scored.data.score, 85);
  assert.equal(scored.data.band, "high");
  assert.equal(scored.data.outreachAuthorized, false);
  assert.equal(scored.data.factors.length, 5);
  assert.ok(scored.data.missingEvidence.includes("Recent intent signal observed"));
  const detail = await client.api("GET", `/api/leads/${id}`);
  assert.equal(detail.data.prospect.score, 85);
  assert.equal(detail.data.prospect.scoreFactors.band, "high");
});

test("notes, tasks, follow-up queue gating and pause/resume behave correctly", async () => {
  const env = createTestEnv();
  const { client } = await account(env);
  const permitted = await client.api("POST", "/api/leads", { body: prospectBody({ company: "Permitted Co" }) });
  const notPermitted = await client.api("POST", "/api/leads", { body: prospectBody({ company: "No Permission Co", contactPermitted: false }) });
  const suppressed = await client.api("POST", "/api/leads", { body: prospectBody({ company: "Stop Co", email: "stop@stop.invalid" }) });
  assert.equal((await client.api("POST", `/api/leads/${suppressed.data.prospect.id}/suppress`, { body: {} })).status, 200);

  const note = await client.api("POST", `/api/leads/${permitted.data.prospect.id}/notes`, { body: { note: "Spoke at an event and mentioned hiring." } });
  assert.equal(note.status, 201);
  const detail = await client.api("GET", `/api/leads/${permitted.data.prospect.id}`);
  assert.equal(detail.data.notes[0].note, "Spoke at an event and mentioned hiring.");
  assert.ok(detail.data.activities.some((activity) => activity.type === "note"));

  const past = new Date(Date.now() - 3600 * 1000).toISOString();
  const future = new Date(Date.now() + 2 * 86400 * 1000).toISOString();
  const t1 = await client.api("POST", "/api/tasks", { body: { title: "Call permitted contact", prospectId: permitted.data.prospect.id, dueAt: past, priority: "high" } });
  const t2 = await client.api("POST", "/api/tasks", { body: { title: "Call unpermitted contact", prospectId: notPermitted.data.prospect.id, dueAt: past } });
  const t3 = await client.api("POST", "/api/tasks", { body: { title: "Email suppressed contact", prospectId: suppressed.data.prospect.id, dueAt: future } });
  assert.equal(t1.status, 201);
  assert.equal(t2.status, 201);
  assert.equal(t3.status, 201);

  let queue = await client.api("GET", "/api/follow-ups");
  assert.equal(queue.status, 200);
  const byId = new Map(queue.data.followUps.map((item) => [item.id, item]));
  assert.equal(byId.get(t1.data.task.id).actionable, true);
  assert.equal(byId.get(t1.data.task.id).overdue, true);
  assert.equal(byId.get(t1.data.task.id).nextAction, "Review overdue follow-up");
  assert.equal(byId.get(t1.data.task.id).outreachAuthorized, false);
  assert.equal(byId.get(t2.data.task.id).actionable, false);
  assert.ok(byId.get(t2.data.task.id).blockReasons.some((reason) => reason.includes("permission")));
  assert.equal(byId.get(t3.data.task.id).actionable, false);
  assert.equal(byId.get(t3.data.task.id).suppressed, true);

  const paused = await client.api("PATCH", `/api/tasks/${t1.data.task.id}`, { body: { status: "paused" } });
  assert.equal(paused.status, 200);
  queue = await client.api("GET", "/api/follow-ups");
  let item = queue.data.followUps.find((entry) => entry.id === t1.data.task.id);
  assert.equal(item.actionable, false);
  assert.equal(item.nextAction, "Paused — resume to continue");
  assert.equal((await client.api("PATCH", `/api/tasks/${t1.data.task.id}`, { body: { status: "open" } })).status, 200);
  assert.equal((await client.api("PATCH", `/api/tasks/${t1.data.task.id}`, { body: { status: "completed" } })).status, 200);
  assert.equal((await client.api("PATCH", `/api/tasks/${t1.data.task.id}`, { body: { status: "open" } })).status, 409);

  const t4 = await client.api("POST", "/api/tasks", { body: { title: "After pause", prospectId: permitted.data.prospect.id, dueAt: past } });
  const pauseWorkspace = await client.api("POST", "/api/workspace/automation", { body: { paused: true } });
  assert.equal(pauseWorkspace.status, 200);
  queue = await client.api("GET", "/api/follow-ups");
  item = queue.data.followUps.find((entry) => entry.id === t4.data.task.id);
  assert.equal(queue.data.automationPaused, true);
  assert.equal(item.actionable, false);
  assert.match(item.nextAction, /Paused/);
  const pausedCreate = await client.api("POST", "/api/campaigns", { body: { name: "Blocked", callToAction: "Reply", leadIds: [permitted.data.prospect.id] } });
  assert.equal(pausedCreate.status, 409);
  assert.equal(pausedCreate.data.code, "workspace_paused");
  assert.equal((await client.api("POST", "/api/workspace/automation", { body: { paused: false } })).status, 200);
  queue = await client.api("GET", "/api/follow-ups");
  assert.equal(queue.data.automationPaused, false);
  assert.equal(queue.data.followUps.find((entry) => entry.id === t4.data.task.id).actionable, true);
});

test("campaign drafts are deterministic, draft-only, human-approved and block suppressed recipients", async () => {
  const env = createTestEnv();
  const { client, userId } = await account(env);
  const permitted = await client.api("POST", "/api/leads", { body: prospectBody({ company: "Northstar Studio", email: "alex@northstar.invalid" }) });
  const permitted2 = await client.api("POST", "/api/leads", { body: prospectBody({ company: "Harbor & Pine", email: "sales@harbor.invalid", needSummary: "Opening a second store" }) });
  const noPermission = await client.api("POST", "/api/leads", { body: prospectBody({ company: "Closed Door Co", email: "door@closed.invalid", contactPermitted: false }) });
  const suppressed = await client.api("POST", "/api/leads", { body: prospectBody({ company: "Stop Co", email: "stop@stop.invalid" }) });
  await client.api("POST", `/api/leads/${suppressed.data.prospect.id}/suppress`, { body: { reason: "Opted out" } });

  const noValueProp = await client.api("POST", "/api/campaigns", { body: { name: "Launch", callToAction: "Reply to talk.", leadIds: [permitted.data.prospect.id] } });
  assert.equal(noValueProp.status, 400);
  assert.equal(noValueProp.data.code, "value_proposition_required");
  assert.equal((await client.api("PATCH", "/api/workspace/settings", { body: { valueProposition: "We help teams organize qualified customer conversations." } })).status, 200);

  const created = await client.api("POST", "/api/campaigns", {
    body: {
      name: "Q1 Outreach",
      audience: "Professional services",
      callToAction: "Would a short 15-minute conversation be useful?",
      leadIds: [permitted.data.prospect.id, permitted2.data.prospect.id, noPermission.data.prospect.id, suppressed.data.prospect.id]
    }
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  assert.equal(created.data.campaign.status, "draft");
  assert.equal(created.data.sent, 0);
  assert.equal(created.data.drafts.length, 2);
  assert.equal(created.data.excluded.length, 2);
  assert.match(created.data.drafts[0].body, /Hiring customer support staff/);
  assert.match(created.data.drafts[0].body, /organize qualified customer conversations/);
  assert.equal(created.data.drafts[0].recipientEmail, "alex@northstar.invalid");
  assert.equal(created.data.drafts.every((draft) => draft.status === "draft" && draft.outreachAuthorized === false), true);
  const campaignId = created.data.campaign.id;

  const usage = await client.api("GET", "/api/usage");
  assert.equal(usage.data.usage.campaignDrafts.used, 2);

  assert.equal((await client.api("POST", `/api/campaigns/${campaignId}/approve`, { body: { confirm: true } })).status, 409);
  assert.equal((await client.api("POST", `/api/campaigns/${campaignId}/submit`, { body: {} })).status, 200);
  assert.equal((await client.api("POST", `/api/campaigns/${campaignId}/approve`, { body: { confirm: false } })).status, 400);
  const approved = await client.api("POST", `/api/campaigns/${campaignId}/approve`, { body: { confirm: true } });
  assert.equal(approved.status, 200);
  assert.equal(approved.data.status, "approved");
  assert.equal(approved.data.sent, 0);
  assert.equal(approved.data.sending, "disabled");
  const stored = await env.DB.prepare("SELECT approved_by_user_id, approved_at FROM growth_campaigns WHERE id = ?").bind(campaignId).first();
  assert.equal(stored.approved_by_user_id, userId);
  assert.ok(stored.approved_at);

  assert.equal((await client.api("POST", `/api/campaigns/${campaignId}/pause`, { body: {} })).status, 200);
  assert.equal((await client.api("POST", `/api/campaigns/${campaignId}/resume`, { body: {} })).status, 200);
  const detail = await client.api("GET", `/api/campaigns/${campaignId}`);
  assert.equal(detail.data.campaign.status, "review");
  assert.equal(detail.data.messages.every((message) => message.status === "draft"), true);

  // Suppression between draft generation and approval blocks the approval.
  const fresh = await client.api("POST", "/api/campaigns", { body: { name: "Blocked Approval", callToAction: "Reply to talk.", leadIds: [permitted2.data.prospect.id] } });
  assert.equal(fresh.status, 201);
  await client.api("POST", `/api/campaigns/${fresh.data.campaign.id}/submit`, { body: {} });
  await client.api("POST", `/api/leads/${permitted2.data.prospect.id}/suppress`, { body: { reason: "Asked to stop" } });
  const blocked = await client.api("POST", `/api/campaigns/${fresh.data.campaign.id}/approve`, { body: { confirm: true } });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.data.code, "recipients_blocked");
  assert.equal(blocked.data.excluded.length, 1);
  const blockedDetail = await client.api("GET", `/api/campaigns/${fresh.data.campaign.id}`);
  assert.equal(blockedDetail.data.messages[0].status, "excluded");
  assert.equal(blockedDetail.data.campaign.status, "review");
});

test("reply opt-out suppresses immediately and overrides drafts and follow-ups", async () => {
  const env = createTestEnv();
  const { client } = await account(env);
  await client.api("PATCH", "/api/workspace/settings", { body: { valueProposition: "We help teams organize qualified customer conversations." } });
  const lead = await client.api("POST", "/api/leads", { body: prospectBody({ company: "Harbor & Pine", email: "owner@harbor.invalid" }) });
  const id = lead.data.prospect.id;
  const campaign = await client.api("POST", "/api/campaigns", { body: { name: "Draft", callToAction: "Reply to talk.", leadIds: [id] } });
  assert.equal(campaign.status, 201);
  await client.api("POST", `/api/campaigns/${campaign.data.campaign.id}/submit`, { body: {} });
  const task = await client.api("POST", "/api/tasks", { body: { title: "Follow up", prospectId: id, dueAt: new Date(Date.now() - 60000).toISOString() } });

  const neutral = await client.api("POST", "/api/inbox/replies", { body: { leadId: id, text: "We will review this internally next week." } });
  assert.equal(neutral.status, 201);
  assert.equal(neutral.data.suppressed, false);
  assert.equal(neutral.data.classification.intent, "neutral");
  assert.equal((await client.api("GET", "/api/follow-ups")).data.followUps.find((f) => f.id === task.data.task.id).actionable, true);

  const optOut = await client.api("POST", "/api/inbox/replies", { body: { leadId: id, text: "Please unsubscribe me and do not email me again." } });
  assert.equal(optOut.status, 201);
  assert.equal(optOut.data.suppressed, true);
  assert.equal(optOut.data.classification.intent, "opt_out");

  const detail = await client.api("GET", `/api/leads/${id}`);
  assert.equal(detail.data.prospect.status, "suppressed");
  assert.equal(detail.data.prospect.contactPermitted, false);
  assert.ok(detail.data.suppression);
  assert.equal(detail.data.campaignMessages[0].status, "excluded");

  const queue = await client.api("GET", "/api/follow-ups");
  const item = queue.data.followUps.find((f) => f.id === task.data.task.id);
  assert.equal(item.actionable, false);
  assert.equal(item.suppressed, true);

  const blocked = await client.api("POST", `/api/campaigns/${campaign.data.campaign.id}/approve`, { body: { confirm: true } });
  assert.equal(blocked.status, 409);

  const inbox = await client.api("GET", "/api/inbox");
  assert.equal(inbox.data.replies.length, 2);
  const audit = await env.DB.prepare("SELECT COUNT(*) AS total FROM audit_logs WHERE action = 'outreach.opt_out_suppressed'").first();
  assert.equal(Number(audit.total), 1);

  const reimport = await client.api("POST", "/api/leads/import", { body: { lawfulBasis: "Consent", records: [{ company: "Harbor Again", contactEmail: "owner@harbor.invalid", source: "Own", sourceUrl: "https://harbor.invalid", contactPermitted: true }] } });
  assert.equal(reimport.status, 200);
  assert.equal(reimport.data.imported, 0);
  assert.ok(reimport.data.skippedSuppressed >= 1);
  assert.equal(reimport.data.skippedSuppressed, 1);
});

test("reports compute truthful funnel metrics, validate ranges and meter usage", async () => {
  const env = createTestEnv();
  const { client } = await account(env);
  await client.api("PATCH", "/api/workspace/settings", { body: { valueProposition: "We help teams organize qualified customer conversations." } });
  const lead1 = await client.api("POST", "/api/leads", { body: prospectBody({ company: "Interested Co", email: "a@interested.invalid" }) });
  const lead2 = await client.api("POST", "/api/leads", { body: prospectBody({ company: "Customer Co", email: "b@customer.invalid" }) });
  await client.api("POST", "/api/leads/import", { body: { lawfulBasis: "Consent", records: [{ company: "Imported Co", contactEmail: "c@imported.invalid", source: "Own", sourceUrl: "https://imported.invalid", contactPermitted: true }] } });
  await client.api("PATCH", `/api/leads/${lead1.data.prospect.id}`, { body: { status: "qualified" } });
  await client.api("PATCH", `/api/leads/${lead2.data.prospect.id}`, { body: { status: "customer" } });
  const campaign = await client.api("POST", "/api/campaigns", { body: { name: "Report Campaign", callToAction: "Reply", leadIds: [lead1.data.prospect.id, lead2.data.prospect.id] } });
  await client.api("POST", `/api/campaigns/${campaign.data.campaign.id}/submit`, { body: {} });
  await client.api("POST", `/api/campaigns/${campaign.data.campaign.id}/approve`, { body: { confirm: true } });
  await client.api("POST", "/api/inbox/replies", { body: { leadId: lead1.data.prospect.id, text: "Interested, tell me more." } });
  await client.api("POST", "/api/inbox/replies", { body: { leadId: lead2.data.prospect.id, text: "Please remove me from your list." } });

  const report = await client.api("GET", "/api/reports");
  assert.equal(report.status, 200);
  assert.equal(report.data.funnel.imported, 3);
  // The second lead opted out, so it is truthfully suppressed rather than qualified or converted.
  assert.equal(report.data.funnel.qualified, 1);
  assert.equal(report.data.funnel.draftsApprovedNotSent, 2); // two human approvals happened in the period; none were sent
  assert.equal(report.data.funnel.contacted, 0);
  assert.equal(report.data.funnel.replied, 2);
  assert.equal(report.data.funnel.interested, 1);
  assert.equal(report.data.funnel.converted, 0);
  assert.equal(report.data.funnel.suppressed, 1);
  assert.equal(report.data.funnel.failed, 1); // exclusion count, not send failures
  assert.match(report.data.definitions.failed, /excluded/i);
  assert.equal(report.data.report.leads.total, 3);
  assert.equal(report.data.report.leads.qualifiedOrBeyond, 1);
  assert.equal(report.data.report.sendAuthorized, false);
  assert.equal(typeof report.data.definitions.contacted, "string");
  assert.ok(Array.isArray(report.data.recommendations));

  const usage = await client.api("GET", "/api/usage");
  assert.equal(usage.data.usage.reports.used, 1);

  const badRange = await client.api("GET", "/api/reports?from=2027-01-02T00:00:00Z&to=2027-01-01T00:00:00Z");
  assert.equal(badRange.status, 400);
  const tooWide = await client.api("GET", "/api/reports?from=2025-01-01T00:00:00Z&to=2027-01-01T00:00:00Z");
  assert.equal(tooWide.status, 400);

  // Empty range gives zeroes rather than fabricated numbers.
  const past = await client.api("GET", "/api/reports?from=2020-01-01T00:00:00Z&to=2020-02-01T00:00:00Z");
  assert.equal(past.status, 200);
  assert.equal(past.data.funnel.imported, 0);
  assert.equal(past.data.report.leads.total, 3);
});

test("platform admin controls pause outreach and background jobs, and are audited", async () => {
  const env = createTestEnv();
  const { client } = await account(env);
  await client.api("PATCH", "/api/workspace/settings", { body: { valueProposition: "We help teams organize qualified customer conversations." } });
  const lead = await client.api("POST", "/api/leads", { body: prospectBody() });
  const admin = await adminClient(env);
  const headers = { "x-admin-key": env.ADMIN_API_KEY };

  assert.equal((await admin.api("GET", "/api/admin/overview", { headers: { "x-admin-key": "nope-0123456789" } })).status, 401);
  const pause = await admin.api("POST", "/api/admin/controls", { body: { pauseOutreach: true, pauseJobs: true }, headers });
  assert.equal(pause.status, 200);
  assert.equal(pause.data.controls.outreachPaused, true);
  assert.equal(pause.data.controls.jobsPaused, true);

  const blocked = await client.api("POST", "/api/campaigns", { body: { name: "Paused", callToAction: "Reply", leadIds: [lead.data.prospect.id] } });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.data.code, "outreach_paused");
  const followUps = await client.api("GET", "/api/follow-ups");
  assert.equal(followUps.data.automationPaused, true);
  assert.equal((await client.api("GET", "/api/me")).data.platform.outreachPaused, true);

  const overview = await admin.api("GET", "/api/admin/overview", { headers });
  assert.equal(overview.data.controls.outreachPaused, true);
  assert.equal(overview.data.integrations.ai, "not_configured");
  assert.equal(overview.data.integrations.payments, "paypal_not_configured");
  assert.equal(overview.data.integrations.liveChargesEnabled, false);
  assert.equal(JSON.stringify(overview.data).includes(env.ADMIN_API_KEY), false);

  const resume = await admin.api("POST", "/api/admin/controls", { body: { pauseOutreach: false, pauseJobs: false }, headers });
  assert.equal(resume.data.controls.outreachPaused, false);
  assert.equal(resume.data.controls.jobsPaused, false);
  const allowed = await client.api("POST", "/api/campaigns", { body: { name: "Allowed", callToAction: "Reply", leadIds: [lead.data.prospect.id] } });
  assert.equal(allowed.status, 201);

  const orgs = await admin.api("GET", "/api/admin/organizations", { headers });
  assert.equal(orgs.data.organizations.length, 1);
  assert.equal(orgs.data.organizations[0].activeMembers, 1);
  const users = await admin.api("GET", "/api/admin/users", { headers });
  assert.equal(users.data.users.length, 1);
  assert.equal(users.data.users[0].emailVerified, true);
  const verify = await admin.api("POST", `/api/admin/users/${users.data.users[0].id}/verify-email`, { body: {}, headers });
  assert.equal(verify.status, 200);
  assert.equal((await client.api("GET", "/api/me")).data.user.emailVerified, true);
  const audit = await admin.api("GET", "/api/admin/audit?limit=50", { headers });
  const actions = audit.data.events.map((event) => event.action);
  assert.ok(actions.includes("admin.controls_updated"));
  assert.ok(actions.includes("admin.user_email_verified"));
  assert.equal(JSON.stringify(audit.data).includes(env.ADMIN_API_KEY), false);
});

test("account export, CSV export and account deletion honor scope, confirmation and ownership rules", async () => {
  const env = createTestEnv();
  const owner = await account(env, { ip: "203.0.113.60", email: "export-owner@test-mail.invalid", org: "Export Workspace" });
  const lead = await owner.client.api("POST", "/api/leads", { body: prospectBody({ company: "Export Co", email: "export@co.invalid" }) });
  assert.equal(lead.status, 201);

  const exported = await owner.client.api("POST", "/api/account/export", { body: {} });
  assert.equal(exported.status, 200);
  assert.equal(exported.data.scope, "account_and_active_workspace");
  assert.equal(exported.data.prospects.length, 1);
  assert.equal(JSON.stringify(exported.data).includes("correct-horse"), false);
  const csv = await owner.client.request("GET", "/api/leads/export");
  const csvText = await csv.text();
  assert.match(csv.headers.get("content-type"), /text\/csv/);
  assert.match(csvText, /Export Co/);

  // Add a member; the owner cannot delete while another active member remains.
  const invite = await owner.client.api("POST", "/api/workspace/invitations", { body: { email: "export-member@test-mail.invalid", role: "member" } });
  const token = decodeURIComponent(new URL(invite.data.inviteUrl).searchParams.get("token"));
  const member = await account(env, { ip: "203.0.113.61", email: "export-member@test-mail.invalid", org: "Member Own" });
  assert.equal((await member.client.api("POST", "/api/invitations/accept", { body: { token } })).status, 200);
  await member.client.api("POST", `/api/leads/${lead.data.prospect.id}/notes`, { body: { note: "Member note" } });

  const blockedDelete = await owner.client.api("POST", "/api/account/delete", { body: { password: PASSWORD, confirm: "DELETE" } });
  assert.equal(blockedDelete.status, 409);
  assert.equal(blockedDelete.data.code, "workspace_has_members");

  // Member deletion removes membership but keeps workspace data and reassigns notes.
  const wrongConfirm = await member.client.api("POST", "/api/account/delete", { body: { password: PASSWORD, confirm: "nope" } });
  assert.equal(wrongConfirm.status, 400);
  const wrongPassword = await member.client.api("POST", "/api/account/delete", { body: { password: "wrong-password-123", confirm: "DELETE" } });
  assert.equal(wrongPassword.status, 401);
  const memberDelete = await member.client.api("POST", "/api/account/delete", { body: { password: PASSWORD, confirm: "DELETE" } });
  assert.equal(memberDelete.status, 200);
  assert.ok(member.client.lastSetCookies.some((cookie) => /^__Host-sid=;.*Max-Age=0/.test(cookie)));
  const memberGone = await env.DB.prepare("SELECT COUNT(*) AS total FROM users WHERE email = ?").bind("export-member@test-mail.invalid").first();
  assert.equal(Number(memberGone.total), 0);
  const noteAuthor = await env.DB.prepare("SELECT author_user_id FROM prospect_notes LIMIT 1").first();
  assert.equal(noteAuthor.author_user_id, owner.userId);
  assert.equal((await owner.client.api("GET", `/api/leads/${lead.data.prospect.id}`)).status, 200);

  // Owner deletion removes the owned workspace data and account.
  const ownerDelete = await owner.client.api("POST", "/api/account/delete", { body: { password: PASSWORD, confirm: "DELETE" } });
  assert.equal(ownerDelete.status, 200);
  assert.equal(Number((await env.DB.prepare("SELECT COUNT(*) AS total FROM users").first()).total), 0);
  assert.equal(Number((await env.DB.prepare("SELECT COUNT(*) AS total FROM organizations").first()).total), 0);
  assert.equal(Number((await env.DB.prepare("SELECT COUNT(*) AS total FROM prospects").first()).total), 0);
  assert.equal(Number((await env.DB.prepare("SELECT COUNT(*) AS total FROM prospect_notes").first()).total), 0);
  assert.equal((await owner.client.api("GET", "/api/me")).status, 401);
});

test("integrations endpoint reports honest provider status without secret values", async () => {
  const env = createTestEnv();
  const { client } = await account(env);
  const result = await client.api("GET", "/api/integrations");
  assert.equal(result.status, 200);
  const byId = Object.fromEntries(result.data.integrations.map((item) => [item.id, item]));
  assert.equal(byId.ai.status, "not_configured");
  assert.equal(byId.ai.configured, false);
  assert.equal(byId.payments.liveChargesEnabled, false);
  assert.equal(byId.email.outboundSending, "disabled");
  assert.equal(byId.queue.execution, "inline");
  assert.equal(byId.payments.status, "paypal_not_configured");
  assert.equal(byId.payments.automatic, false);
  const serialized = JSON.stringify(result.data);
  assert.equal(serialized.includes(env.ADMIN_API_KEY), false);
  assert.equal(serialized.includes(env.SESSION_SIGNING_KEY), false);
});
