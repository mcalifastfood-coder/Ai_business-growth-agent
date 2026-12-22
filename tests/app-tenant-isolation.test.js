import test from "node:test";
import assert from "node:assert/strict";
import { createTestEnv, TestClient, PASSWORD, uniqueEmail } from "./helpers/harness.js";

async function account(env, { email = uniqueEmail("user"), ip = "203.0.113.10", org = "Workspace" } = {}) {
  const client = new TestClient(env, { ip });
  await client.primeCsrf();
  const result = await client.signup(email, PASSWORD, org);
  assert.equal(result.status, 201, JSON.stringify(result.data));
  const admin = new TestClient(env, { ip: "203.0.113.99" });
  const users = await admin.api("GET", "/api/admin/users", { headers: { "x-admin-key": env.ADMIN_API_KEY } });
  const user = (users.data.users || []).find((u) => u.email === email);
  if (user) await admin.api("POST", `/api/admin/users/${user.id}/verify-email`, { body: {}, headers: { "x-admin-key": env.ADMIN_API_KEY } });
  return { client, email, userId: result.data.user.id, orgId: result.data.organization.id, orgName: org };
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

async function setValueProp(client) {
  const result = await client.api("PATCH", "/api/workspace/settings", {
    body: { businessName: "Northstar", valueProposition: "We help teams organize qualified customer conversations." }
  });
  assert.equal(result.status, 200);
}

test("User B cannot list, read, search, export, update, delete or act on User A records", async () => {
  const env = createTestEnv();
  const a = await account(env, { ip: "203.0.113.10", org: "Alpha Workspace" });
  const b = await account(env, { ip: "203.0.113.11", org: "Beta Workspace" });

  const leadRes = await a.client.api("POST", "/api/leads", { body: prospectBody({ company: "Alpha Secret Co" }) });
  assert.equal(leadRes.status, 201);
  const leadId = leadRes.data.prospect.id;

  const noteRes = await a.client.api("POST", `/api/leads/${leadId}/notes`, { body: { note: "Alpha private note" } });
  assert.equal(noteRes.status, 201);
  const taskRes = await a.client.api("POST", "/api/tasks", { body: { title: "Alpha follow-up", prospectId: leadId, dueAt: "2026-12-20T09:00:00.000Z", priority: "high" } });
  assert.equal(taskRes.status, 201);
  const taskId = taskRes.data.task.id;
  await setValueProp(a.client);
  const campRes = await a.client.api("POST", "/api/campaigns", { body: { name: "Alpha Campaign", callToAction: "Reply to learn more.", leadIds: [leadId] } });
  assert.equal(campRes.status, 201);
  const campaignId = campRes.data.campaign.id;
  const replyRes = await a.client.api("POST", "/api/inbox/replies", { body: { leadId, text: "Interested, send me more details." } });
  assert.equal(replyRes.status, 201);

  // Beta sees none of Alpha's data.
  const list = await b.client.api("GET", "/api/leads");
  assert.equal(list.status, 200);
  assert.equal(list.data.total, 0);
  assert.deepEqual(list.data.prospects, []);
  const search = await b.client.api("GET", "/api/leads?q=Alpha");
  assert.equal(search.data.total, 0);
  const detail = await b.client.api("GET", `/api/leads/${leadId}`);
  assert.equal(detail.status, 404);
  assert.equal((await b.client.api("PATCH", `/api/leads/${leadId}`, { body: { status: "customer" } })).status, 404);
  assert.equal((await b.client.api("DELETE", `/api/leads/${leadId}`)).status, 404);
  assert.equal((await b.client.api("POST", `/api/leads/${leadId}/notes`, { body: { note: "Injected" } })).status, 404);
  assert.equal((await b.client.api("POST", `/api/leads/${leadId}/score`, { body: { signals: { verifiedBusinessIdentity: true, relevantNeedSignal: true, decisionMakerIdentified: true, permittedContactChannel: true, recentIntentSignal: true } } })).status, 404);
  assert.equal((await b.client.api("POST", `/api/leads/${leadId}/suppress`, { body: {} })).status, 404);

  const csv = await b.client.request("GET", "/api/leads/export");
  const csvText = await csv.text();
  assert.equal(csv.status, 200);
  assert.equal(csvText.includes("Alpha Secret Co"), false);
  assert.equal(csvText.includes("Alpha private note"), false);

  const tasks = await b.client.api("GET", "/api/tasks");
  assert.deepEqual(tasks.data.tasks, []);
  assert.equal((await b.client.api("PATCH", `/api/tasks/${taskId}`, { body: { status: "completed" } })).status, 404);
  const followUps = await b.client.api("GET", "/api/follow-ups");
  assert.equal(followUps.data.count, 0);

  const campaigns = await b.client.api("GET", "/api/campaigns");
  assert.deepEqual(campaigns.data.campaigns, []);
  assert.equal((await b.client.api("GET", `/api/campaigns/${campaignId}`)).status, 404);
  assert.equal((await b.client.api("POST", `/api/campaigns/${campaignId}/submit`, { body: {} })).status, 404);
  assert.equal((await b.client.api("POST", `/api/campaigns/${campaignId}/approve`, { body: { confirm: true } })).status, 404);
  assert.equal((await b.client.api("POST", `/api/campaigns/${campaignId}/pause`, { body: {} })).status, 404);

  const inbox = await b.client.api("GET", "/api/inbox");
  assert.deepEqual(inbox.data.replies, []);
  assert.equal((await b.client.api("POST", "/api/inbox/replies", { body: { leadId, text: "Interested" } })).status, 404);

  const report = await b.client.api("GET", "/api/reports");
  assert.equal(report.status, 200);
  assert.equal(report.data.funnel.imported, 0);
  assert.equal(report.data.funnel.replied, 0);
  assert.equal(report.data.report.leads.total, 0);

  const overview = await b.client.api("GET", "/api/overview");
  assert.equal(overview.data.metrics.prospectsTotal, 0);
  assert.equal(overview.data.metrics.repliesReceived, 0);
  assert.equal(overview.data.metrics.tasksOpen, 0);

  const workspace = await b.client.api("GET", "/api/workspace");
  assert.equal(workspace.data.organization.id, b.orgId);
  assert.equal(workspace.data.members.length, 1);
  assert.equal(workspace.data.members[0].userId, b.userId);
  assert.equal((await b.client.api("PATCH", `/api/workspace/members/${a.userId}`, { body: { action: "suspend" } })).status, 404);

  // Alpha's own records are intact.
  const own = await a.client.api("GET", `/api/leads/${leadId}`);
  assert.equal(own.status, 200);
  assert.equal(own.data.notes.length, 1);
  assert.equal(own.data.tasks.length, 1);
  const alphaWorkspace = await a.client.api("GET", "/api/workspace");
  assert.equal(alphaWorkspace.data.organization.id, a.orgId);
});

test("client-supplied tenant, owner, role, plan and quota values are ignored", async () => {
  const env = createTestEnv();
  const a = await account(env, { ip: "203.0.113.12", org: "Alpha Workspace" });
  const b = await account(env, { ip: "203.0.113.13", org: "Beta Workspace" });

  const created = await b.client.api("POST", "/api/leads", {
    body: prospectBody({ company: "Beta Lead", organizationId: a.orgId, user_id: a.userId, createdByUserId: a.userId, plan: "agency", score: 100 })
  });
  assert.equal(created.status, 201);
  const row = await env.DB.prepare("SELECT organization_id, created_by_user_id, score FROM prospects WHERE id = ?").bind(created.data.prospect.id).first();
  assert.equal(row.organization_id, b.orgId);
  assert.equal(row.created_by_user_id, b.userId);
  assert.equal(row.score, null);
  assert.equal((await a.client.api("GET", `/api/leads/${created.data.prospect.id}`)).status, 404);

  await setValueProp(b.client);
  const settings = await b.client.api("PATCH", "/api/workspace/settings", {
    body: { organizationId: a.orgId, businessName: "Beta Biz", valueProposition: "Beta offer" }
  });
  assert.equal(settings.status, 200);
  const aSettings = await a.client.api("GET", "/api/workspace");
  assert.notEqual(aSettings.data.settings.businessName, "Beta Biz");

  const usage = await b.client.api("GET", "/api/usage");
  assert.equal(usage.status, 200);
  assert.equal(usage.data.plan.key, "starter");
  assert.equal(usage.data.plan.quotas.prospects, 250);
  assert.equal(usage.data.billing.configured, true);
  assert.equal(usage.data.billing.status, "founding_offer_manual_verification");
  assert.equal(usage.data.billing.liveChargesEnabled, true);
  assert.deepEqual(usage.data.catalog.map((plan) => plan.priceMonthlyUsd), [49, 99, 499]);

  const switched = await b.client.api("POST", "/api/workspace/switch", { body: { organizationId: a.orgId } });
  assert.equal(switched.status, 404);
  const stillBeta = await b.client.api("GET", "/api/me");
  assert.equal(stillBeta.data.organization.id, b.orgId);
});

test("invitations, membership changes and workspace switches cannot cross tenants", async () => {
  const env = createTestEnv();
  const a = await account(env, { ip: "203.0.113.14", org: "Alpha Workspace" });
  const b = await account(env, { ip: "203.0.113.15", org: "Beta Workspace" });

  const invite = await a.client.api("POST", "/api/workspace/invitations", { body: { email: "invitee@test-mail.invalid", role: "member" } });
  assert.equal(invite.status, 201);
  assert.match(invite.data.inviteUrl, /\/invite\?token=/);
  assert.ok(!(await env.DB.prepare("SELECT * FROM organization_invitations").first()).token_hash.includes("token="));
  const token = decodeURIComponent(new URL(invite.data.inviteUrl).searchParams.get("token"));

  const preview = await b.client.api("GET", `/api/invitations/preview?token=${encodeURIComponent(token)}`);
  assert.equal(preview.data.valid, true);
  assert.equal(preview.data.organizationName, "Alpha Workspace");

  // Beta user's email does not match the invitation email.
  const wrongEmail = await b.client.api("POST", "/api/invitations/accept", { body: { token } });
  assert.equal(wrongEmail.status, 403);
  assert.equal(wrongEmail.data.code, "email_mismatch");

  // Duplicate pending invitation and existing-member invitation are rejected.
  const dupInvite = await a.client.api("POST", "/api/workspace/invitations", { body: { email: "invitee@test-mail.invalid", role: "member" } });
  assert.equal(dupInvite.status, 409);
  const memberInvite = await a.client.api("POST", "/api/workspace/invitations", { body: { email: a.email, role: "member" } });
  assert.equal(memberInvite.status, 409);

  // Revoked invitation cannot be accepted.
  const revoke = await a.client.api("POST", `/api/workspace/invitations/${invite.data.invitation.id}/revoke`, { body: {} });
  assert.equal(revoke.status, 200);
  const invitee = await account(env, { ip: "203.0.113.16", email: "invitee@test-mail.invalid", org: "Invitee Own" });
  const revoked = await invitee.client.api("POST", "/api/invitations/accept", { body: { token } });
  assert.equal(revoked.status, 404);

  // Beta cannot act on Alpha's members or switch into Alpha.
  assert.equal((await b.client.api("PATCH", `/api/workspace/members/${a.userId}`, { body: { action: "suspend" } })).status, 404);
  assert.equal((await b.client.api("PATCH", `/api/workspace/members/${b.userId}`, { body: { action: "suspend" } })).status, 403);
  assert.equal((await b.client.api("POST", "/api/workspace/switch", { body: { organizationId: a.orgId } })).status, 404);
  assert.equal((await b.client.api("POST", "/api/invitations/accept", { body: { token: "A".repeat(32) } })).status, 404);
});

test("roles enforce least privilege across every workspace action", async () => {
  const env = createTestEnv();
  const owner = await account(env, { ip: "203.0.113.20", org: "Role Workspace" });
  await setValueProp(owner.client);
  const seedLead = await owner.client.api("POST", "/api/leads", { body: prospectBody({ company: "Role Lead One" }) });
  assert.equal(seedLead.status, 201);
  const seedCampaign = await owner.client.api("POST", "/api/campaigns", { body: { name: "Owner Draft", callToAction: "Reply to talk.", leadIds: [seedLead.data.prospect.id] } });
  assert.equal(seedCampaign.status, 201);

  async function inviteAndAccept(role, email, ip) {
    const invite = await owner.client.api("POST", "/api/workspace/invitations", { body: { email, role } });
    assert.equal(invite.status, 201, JSON.stringify(invite.data));
    const token = decodeURIComponent(new URL(invite.data.inviteUrl).searchParams.get("token"));
    const user = await account(env, { ip, email, org: `${role} own workspace` });
    const accepted = await user.client.api("POST", "/api/invitations/accept", { body: { token } });
    assert.equal(accepted.status, 200, JSON.stringify(accepted.data));
    assert.equal(accepted.data.organization.id, owner.orgId);
    assert.equal(accepted.data.role, role);
    return { ...user, token };
  }

  const viewer = await inviteAndAccept("viewer", "viewer-role@test-mail.invalid", "203.0.113.21");
  const member = await inviteAndAccept("member", "member-role@test-mail.invalid", "203.0.113.22");
  const admin = await inviteAndAccept("admin", "admin-role@test-mail.invalid", "203.0.113.23");

  // Viewer is read-only.
  assert.equal((await viewer.client.api("GET", "/api/leads")).status, 200);
  assert.equal((await viewer.client.api("GET", "/api/workspace")).data.canManage, false);
  assert.equal((await viewer.client.api("GET", "/api/workspace/invitations")).data.invitations.length, 0);
  assert.equal((await viewer.client.api("POST", "/api/leads", { body: prospectBody() })).status, 403);
  assert.equal((await viewer.client.api("PATCH", `/api/leads/${seedLead.data.prospect.id}`, { body: { status: "qualified" } })).status, 403);
  assert.equal((await viewer.client.api("DELETE", `/api/leads/${seedLead.data.prospect.id}`)).status, 403);
  assert.equal((await viewer.client.api("POST", "/api/tasks", { body: { title: "No", dueAt: "2026-12-22T09:00:00.000Z" } })).status, 403);
  assert.equal((await viewer.client.api("POST", "/api/campaigns", { body: { name: "No", callToAction: "No", leadIds: [seedLead.data.prospect.id] } })).status, 403);
  assert.equal((await viewer.client.api("POST", "/api/workspace/invitations", { body: { email: "x@test-mail.invalid", role: "viewer" } })).status, 403);
  assert.equal((await viewer.client.api("PATCH", `/api/workspace/members/${member.userId}`, { body: { action: "suspend" } })).status, 403);

  // Member can create and update, but cannot delete, approve, or manage members.
  const memberLead = await member.client.api("POST", "/api/leads", { body: prospectBody({ company: "Member Lead" }) });
  assert.equal(memberLead.status, 201);
  assert.equal((await member.client.api("PATCH", `/api/leads/${memberLead.data.prospect.id}`, { body: { status: "qualified" } })).status, 200);
  assert.equal((await member.client.api("DELETE", `/api/leads/${memberLead.data.prospect.id}`)).status, 403);
  assert.equal((await member.client.api("POST", `/api/campaigns/${seedCampaign.data.campaign.id}/submit`, { body: {} })).status, 200);
  assert.equal((await member.client.api("POST", `/api/campaigns/${seedCampaign.data.campaign.id}/approve`, { body: { confirm: true } })).status, 403);
  assert.equal((await member.client.api("POST", "/api/workspace/invitations", { body: { email: "m2@test-mail.invalid", role: "viewer" } })).status, 403);

  // Admin can manage members (not owners or other admins), approve campaigns, delete deals.
  const adminInvite = await admin.client.api("POST", "/api/workspace/invitations", { body: { email: "extra-viewer@test-mail.invalid", role: "viewer" } });
  assert.equal(adminInvite.status, 201);
  const approve = await admin.client.api("POST", `/api/campaigns/${seedCampaign.data.campaign.id}/approve`, { body: { confirm: true } });
  assert.equal(approve.status, 200);
  assert.equal(approve.data.status, "approved");
  assert.equal(approve.data.sent, 0);
  assert.equal(approve.data.sending, "disabled");
  assert.equal((await admin.client.api("PATCH", `/api/workspace/members/${member.userId}`, { body: { action: "change_role", newRole: "viewer" } })).status, 403);
  assert.equal((await admin.client.api("PATCH", `/api/workspace/members/${owner.userId}`, { body: { action: "suspend" } })).status, 403);
  assert.equal((await admin.client.api("PATCH", `/api/workspace/members/${member.userId}`, { body: { action: "suspend" } })).status, 200);
  assert.equal((await admin.client.api("PATCH", `/api/workspace/members/${member.userId}`, { body: { action: "reactivate" } })).status, 200);
  assert.equal((await admin.client.api("DELETE", `/api/leads/${seedLead.data.prospect.id}`)).status, 200);

  // Owner controls roles; suspended members lose access to the workspace.
  assert.equal((await owner.client.api("PATCH", `/api/workspace/members/${owner.userId}`, { body: { action: "suspend" } })).status, 403);
  assert.equal((await owner.client.api("PATCH", `/api/workspace/members/${member.userId}`, { body: { action: "change_role", newRole: "viewer" } })).status, 200);
  assert.equal((await member.client.api("GET", "/api/me")).data.organization.id, member.orgId);
  assert.equal((await member.client.api("POST", "/api/workspace/switch", { body: { organizationId: owner.orgId } })).status, 200);
  assert.equal((await member.client.api("POST", "/api/leads", { body: prospectBody() })).status, 403);
  assert.equal((await owner.client.api("PATCH", `/api/workspace/members/${member.userId}`, { body: { action: "suspend" } })).status, 200);
  const memberAfterSuspend = await member.client.api("GET", "/api/me");
  assert.equal(memberAfterSuspend.status, 200);
  assert.notEqual(memberAfterSuspend.data.organization.id, owner.orgId);
  assert.equal((await member.client.api("POST", "/api/workspace/switch", { body: { organizationId: owner.orgId } })).status, 404);
  assert.equal((await owner.client.api("GET", "/api/workspace")).data.members.find((m) => m.userId === member.userId).status, "suspended");
  assert.equal((await owner.client.api("PATCH", `/api/workspace/members/${member.userId}`, { body: { action: "reactivate" } })).status, 200);
  assert.equal((await member.client.api("POST", "/api/workspace/switch", { body: { organizationId: owner.orgId } })).status, 200);
  assert.equal((await member.client.api("GET", "/api/me")).data.organization.id, owner.orgId);
  assert.equal((await owner.client.api("PATCH", `/api/workspace/members/${viewer.userId}`, { body: { action: "remove" } })).status, 200);
  assert.equal((await viewer.client.api("POST", "/api/workspace/switch", { body: { organizationId: owner.orgId } })).status, 404);
  assert.equal((await viewer.client.api("GET", "/api/leads")).data.total, 0);
});
