import {
  ApiError, enforceRateLimit, isHttpUrl, isIsoTimestamp, json, newId, nextUtcMonthStart, readJson, utcMonth
} from "../http.js";
import { recordAudit } from "../audit.js";
import { createCampaignDraft } from "../campaign-drafts.js";
import { classifyReply } from "../reply-classifier.js";
import { buildGrowthReport } from "../growth-report.js";
import { buildGrowthRecommendations } from "../growth-recommendations.js";
import { evaluatePlanUsage } from "../plan-usage.js";
import { emailDeliveryStatus } from "../email-provider.js";
import { outreachSendingStatus } from "../sending-engine.js";
import {
  addSuppression, consumeUsage, getOrganization, getOrgSettings,
  getUsageMap, isValidId, readPlatformFlags
} from "../store.js";
import { assertSafetyGate } from "../safety-gate.js";
import { billingStatus, normalizePlan, publicPlanCatalog, quotasForPlan, PLAN_CATALOG } from "../plan-catalog.js";
import { resolveEffectivePlan } from "../entitlements.js";
import { aiStatus } from "../ai-client.js";
import { requireSession, requireAction, requireRole } from "../session-guard.js";

const REPLY_EVENT_TYPES = ["incoming_reply", "outgoing_draft", "note", "status_change", "follow_up_task"];

function safeParse(text) {
  if (typeof text !== "string" || !text) return null;
  try { return JSON.parse(text); } catch { return null; }
}

function publicCampaign(row) {
  return {
    id: row.id,
    name: row.name,
    audience: row.audience ?? null,
    status: row.status,
    valueProposition: row.value_proposition,
    callToAction: row.call_to_action,
    createdByUserId: row.created_by_user_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    approvedByUserId: row.approved_by_user_id ?? null,
    approvedAt: row.approved_at ?? null,
    messageCount: row.message_count === undefined ? undefined : Number(row.message_count),
    draftCount: row.draft_count === undefined ? undefined : Number(row.draft_count),
    approvedCount: row.approved_count === undefined ? undefined : Number(row.approved_count),
    excludedCount: row.excluded_count === undefined ? undefined : Number(row.excluded_count)
  };
}

function publicMessage(row) {
  return {
    id: row.id,
    campaignId: row.campaign_id,
    prospectId: row.prospect_id,
    company: row.company ?? null,
    recipientEmail: row.recipient_email,
    subject: row.subject,
    body: row.body,
    status: row.status,
    exclusionReason: row.exclusion_reason ?? null,
    createdAt: row.created_at,
    approvedAt: row.approved_at ?? null
  };
}

async function requireCampaign(db, organizationId, campaignId) {
  if (!isValidId(campaignId)) throw new ApiError(404, "not_found", "Not found.");
  const row = await db.prepare(
    "SELECT * FROM growth_campaigns WHERE organization_id = ? AND id = ? LIMIT 1"
  ).bind(organizationId, campaignId).first();
  if (!row) throw new ApiError(404, "not_found", "Not found.");
  return row;
}

function requiredText(value, field, max) {
  if (typeof value !== "string") throw new ApiError(400, "invalid_field", `${field} is required.`);
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) throw new ApiError(400, "invalid_field", `${field} must be 1 to ${max} characters.`);
  return trimmed;
}

export async function handleCampaignsList(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "read");
  const result = await env.DB.prepare(`
    SELECT c.*,
      (SELECT COUNT(*) FROM campaign_messages m WHERE m.organization_id = c.organization_id AND m.campaign_id = c.id) AS message_count,
      (SELECT COUNT(*) FROM campaign_messages m WHERE m.organization_id = c.organization_id AND m.campaign_id = c.id AND m.status = 'draft') AS draft_count,
      (SELECT COUNT(*) FROM campaign_messages m WHERE m.organization_id = c.organization_id AND m.campaign_id = c.id AND m.status = 'approved') AS approved_count,
      (SELECT COUNT(*) FROM campaign_messages m WHERE m.organization_id = c.organization_id AND m.campaign_id = c.id AND m.status = 'excluded') AS excluded_count
    FROM growth_campaigns c WHERE c.organization_id = ? ORDER BY c.created_at DESC LIMIT 100
  `).bind(auth.principal.tenantId).all();
  return json({ campaigns: (result?.results ?? []).map(publicCampaign) });
}

export async function handleCampaignCreate(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "create");
  const orgId = auth.principal.tenantId;
  await enforceRateLimit(env, { bucket: "campaign_create_org", key: orgId, limit: 60, windowSeconds: 3600 });
  await assertSafetyGate(env, env.DB, { organizationId: orgId, checkDailyCap: false });
  const body = await readJson(request);
  const name = requiredText(body.name, "Campaign name", 160);
  const callToAction = requiredText(body.callToAction, "Call to action", 240);
  const audience = body.audience === undefined || body.audience === null || body.audience === ""
    ? null
    : requiredText(body.audience, "Audience", 200);
  if (!Array.isArray(body.leadIds) || body.leadIds.length < 1 || body.leadIds.length > 100) {
    throw new ApiError(400, "invalid_leads", "Select between 1 and 100 prospects for this campaign.");
  }
  const leadIds = [...new Set(body.leadIds)];
  if (leadIds.length > 100 || leadIds.some((id) => !isValidId(id))) {
    throw new ApiError(400, "invalid_leads", "Select between 1 and 100 valid prospects for this campaign.");
  }
  const settings = await getOrgSettings(env.DB, orgId);
  const valueProposition = settings.value_proposition ? settings.value_proposition.trim() : "";
  if (!valueProposition) {
    throw new ApiError(400, "value_proposition_required", "Add a value proposition in Workspace settings before generating outreach drafts.");
  }
  if (valueProposition.length > 500) {
    throw new ApiError(400, "value_proposition_too_long", "Value proposition must be 500 characters or fewer to generate drafts.");
  }
  const placeholders = leadIds.map(() => "?").join(", ");
  const leadsResult = await env.DB.prepare(`
    SELECT p.*, CASE WHEN s.id IS NOT NULL THEN 1 ELSE 0 END AS is_suppressed
    FROM prospects p
    LEFT JOIN suppressions s ON s.organization_id = p.organization_id AND s.email = lower(p.email)
    WHERE p.organization_id = ? AND p.id IN (${placeholders})
  `).bind(orgId, ...leadIds).all();
  const leads = leadsResult?.results ?? [];
  if (leads.length !== leadIds.length) throw new ApiError(404, "not_found", "One or more selected prospects were not found.");

  const drafts = [];
  const excluded = [];
  for (const lead of leads) {
    let reason = null;
    if (lead.status === "suppressed" || Number(lead.is_suppressed) === 1) reason = "contact is suppressed";
    else if (Number(lead.contact_permitted) !== 1) reason = "explicit contact permission is missing";
    else if (!lead.email) reason = "missing contact email";
    else if (!lead.lawful_basis || /research only|contact not yet permitted|not permitted/i.test(String(lead.lawful_basis))) reason = "lawful basis missing";
    else if (!lead.need_summary || !lead.need_summary.trim()) reason = "missing observed need summary";
    if (reason) {
      excluded.push({ prospectId: lead.id, company: lead.company, reason });
      continue;
    }
    try {
      const draft = createCampaignDraft({
        prospect: { company: lead.company, contactName: lead.contact_name ?? undefined, contactEmail: lead.email },
        observedNeed: lead.need_summary,
        valueProposition,
        callToAction
      });
      drafts.push({ lead, draft });
    } catch (error) {
      excluded.push({ prospectId: lead.id, company: lead.company, reason: "observed need text could not be used in a draft" });
    }
  }
  if (drafts.length === 0) {
    const reasons = [...new Set(excluded.map((item) => item.reason))].join("; ");
    throw new ApiError(400, "no_eligible_prospects", `No eligible prospects for outreach drafts. ${reasons || "Select prospects with permission, an email, and an observed need."}`);
  }
  const effective = await resolveEffectivePlan(env.DB, orgId);
  const consumption = await consumeUsage(env.DB, {
    organizationId: orgId, metric: "campaignDrafts", quantity: drafts.length, plan: effective.plan
  });
  if (!consumption.allowed) {
    throw new ApiError(402, "plan_quota_exceeded", `This would exceed the monthly campaign draft limit (${consumption.limit}) for your plan. Billing setup is required to change plans.`);
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const campaignId = newId("cmp");
  const statements = [
    env.DB.prepare(`
      INSERT INTO growth_campaigns (id, organization_id, name, audience, status, value_proposition, call_to_action, created_by_user_id, created_at, updated_at, approved_by_user_id, approved_at)
      VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, NULL, NULL)
    `).bind(campaignId, orgId, name, audience, valueProposition, callToAction, auth.principal.userId, nowIso, nowIso)
  ];
  for (const { lead, draft } of drafts) {
    const messageId = newId("msg");
    statements.push(env.DB.prepare(`
      INSERT INTO campaign_messages (id, organization_id, campaign_id, prospect_id, recipient_email, subject, body, status, exclusion_reason, created_at, approved_at, approved_by_user_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', NULL, ?, NULL, NULL)
    `).bind(messageId, orgId, campaignId, lead.id, draft.recipient ?? lead.email, draft.subject, draft.body, nowIso));
    statements.push(env.DB.prepare(
      "INSERT INTO prospect_activities (id, organization_id, prospect_id, campaign_id, type, detail, metadata_json, actor_user_id, created_at) VALUES (?, ?, ?, ?, 'outgoing_draft', ?, ?, ?, ?)"
    ).bind(newId("act"), orgId, lead.id, campaignId, `Draft created for ${lead.company} (not sent)`, JSON.stringify({ campaignId, messageId }), auth.principal.userId, nowIso));
  }
  for (let index = 0; index < statements.length; index += 30) {
    await env.DB.batch(statements.slice(index, index + 30));
  }
  await recordAudit(env.DB, {
    organizationId: orgId,
    actorUserId: auth.principal.userId,
    action: "campaign.draft_created",
    resourceType: "campaign",
    resourceId: campaignId,
    metadata: { drafts: drafts.length, excluded: excluded.length, method: "deterministic_template" }
  });
  const campaign = await requireCampaign(env.DB, orgId, campaignId);
  const wouldSend = now;
  return json({
    campaign: publicCampaign(campaign),
    drafts: drafts.map(({ lead, draft }) => ({
      prospectId: lead.id,
      company: lead.company,
      recipientEmail: draft.recipient,
      subject: draft.subject,
      body: draft.body,
      status: "draft",
      outreachAuthorized: false
    })),
    excluded,
    sent: 0,
    note: "Drafts were generated by a deterministic template from your supplied facts. No external AI model was called and no message was sent. A human must review and approve before any future sending path.",
    generatedAt: wouldSend.toISOString()
  }, 201);
}

export async function handleCampaignDetail(request, env, campaignId) {
  const auth = await requireSession(request, env);
  requireAction(auth, "read");
  const orgId = auth.principal.tenantId;
  const campaign = await requireCampaign(env.DB, orgId, campaignId);
  const messages = await env.DB.prepare(`
    SELECT m.*, p.company AS company
    FROM campaign_messages m LEFT JOIN prospects p ON p.id = m.prospect_id AND p.organization_id = m.organization_id
    WHERE m.organization_id = ? AND m.campaign_id = ? ORDER BY m.created_at ASC LIMIT 500
  `).bind(orgId, campaignId).all();
  return json({
    campaign: publicCampaign(campaign),
    messages: (messages?.results ?? []).map(publicMessage),
    sending: "disabled",
    note: "Sending is not configured. Approved messages remain unsent drafts."
  });
}

export async function handleCampaignSubmit(request, env, campaignId) {
  const auth = await requireSession(request, env);
  requireAction(auth, "update");
  const orgId = auth.principal.tenantId;
  const campaign = await requireCampaign(env.DB, orgId, campaignId);
  if (campaign.status !== "draft") throw new ApiError(409, "invalid_state", "Only draft campaigns can be submitted for review.");
  const draftCount = await env.DB.prepare(
    "SELECT COUNT(*) AS total FROM campaign_messages WHERE organization_id = ? AND campaign_id = ? AND status = 'draft'"
  ).bind(orgId, campaignId).first();
  if (Number(draftCount?.total ?? 0) < 1) throw new ApiError(409, "no_drafts", "This campaign has no draft messages to review.");
  const nowIso = new Date().toISOString();
  await env.DB.prepare("UPDATE growth_campaigns SET status = 'review', updated_at = ? WHERE organization_id = ? AND id = ?")
    .bind(nowIso, orgId, campaignId).run();
  await recordAudit(env.DB, {
    organizationId: orgId, actorUserId: auth.principal.userId, action: "campaign.submitted_for_review", resourceType: "campaign", resourceId: campaignId
  });
  return json({ ok: true, status: "review" });
}

export async function handleCampaignApprove(request, env, campaignId) {
  const auth = await requireSession(request, env);
  requireAction(auth, "update");
  requireRole(auth, ["owner", "admin"]);
  const orgId = auth.principal.tenantId;
  const campaign = await requireCampaign(env.DB, orgId, campaignId);
  if (campaign.status === "draft") throw new ApiError(409, "invalid_state", "Submit the campaign for review before approving it.");
  if (campaign.status !== "review") throw new ApiError(409, "invalid_state", "Only campaigns in review can be approved.");
  await assertSafetyGate(env, env.DB, { organizationId: orgId, checkDailyCap: false });
  const body = await readJson(request);
  if (body.confirm !== true) {
    throw new ApiError(400, "confirmation_required", "Confirm that you reviewed the recipients and message content before approving.");
  }
  const draftMessages = await env.DB.prepare(`
    SELECT m.id, m.prospect_id, m.recipient_email, p.status AS prospect_status, p.contact_permitted,
           CASE WHEN s.id IS NOT NULL THEN 1 ELSE 0 END AS is_suppressed, p.company AS company
    FROM campaign_messages m
    LEFT JOIN prospects p ON p.id = m.prospect_id AND p.organization_id = m.organization_id
    LEFT JOIN suppressions s ON s.organization_id = m.organization_id AND s.email = lower(p.email)
    WHERE m.organization_id = ? AND m.campaign_id = ? AND m.status = 'draft'
  `).bind(orgId, campaignId).all();
  const rows = draftMessages?.results ?? [];
  if (rows.length === 0) {
    // Suppression may already have excluded every draft after review was requested.
    const excludedMessages = await env.DB.prepare(`
      SELECT m.prospect_id, m.recipient_email, p.company AS company
      FROM campaign_messages m
      LEFT JOIN prospects p ON p.id = m.prospect_id AND p.organization_id = m.organization_id
      WHERE m.organization_id = ? AND m.campaign_id = ? AND m.status = 'excluded'
    `).bind(orgId, campaignId).all();
    const excludedRows = excludedMessages?.results ?? [];
    if (excludedRows.length > 0) {
      await recordAudit(env.DB, {
        organizationId: orgId, actorUserId: auth.principal.userId, action: "campaign.approval_blocked", resourceType: "campaign", resourceId: campaignId,
        metadata: { blocked: excludedRows.length }
      });
      return json({
        error: "All recipients are suppressed or lack contact permission and were excluded. Create new drafts for eligible prospects.",
        code: "recipients_blocked",
        excluded: excludedRows.map((row) => ({ prospectId: row.prospect_id, company: row.company, recipientEmail: row.recipient_email }))
      }, 409);
    }
    throw new ApiError(409, "no_drafts", "There are no draft messages to approve.");
  }
  const blocked = rows.filter((row) => !row.prospect_status || row.prospect_status === "suppressed" ||
    Number(row.is_suppressed) === 1 || Number(row.contact_permitted) !== 1);
  const nowIso = new Date().toISOString();
  if (blocked.length > 0) {
    for (const row of blocked) {
      await env.DB.prepare(
        "UPDATE campaign_messages SET status = 'excluded', exclusion_reason = 'suppressed or permission missing at approval' WHERE organization_id = ? AND campaign_id = ? AND id = ? AND status = 'draft'"
      ).bind(orgId, campaignId, row.id).run();
    }
    await recordAudit(env.DB, {
      organizationId: orgId, actorUserId: auth.principal.userId, action: "campaign.approval_blocked", resourceType: "campaign", resourceId: campaignId,
      metadata: { blocked: blocked.length }
    });
    return json({
      error: `${blocked.length} recipient(s) are suppressed or lack contact permission and were excluded. Review the remaining drafts and approve again.`,
      code: "recipients_blocked",
      excluded: blocked.map((row) => ({ prospectId: row.prospect_id, company: row.company, recipientEmail: row.recipient_email }))
    }, 409);
  }
  await env.DB.batch([
    env.DB.prepare("UPDATE growth_campaigns SET status = 'approved', approved_by_user_id = ?, approved_at = ?, updated_at = ? WHERE organization_id = ? AND id = ?")
      .bind(auth.principal.userId, nowIso, nowIso, orgId, campaignId),
    env.DB.prepare("UPDATE campaign_messages SET status = 'approved', approved_at = ?, approved_by_user_id = ? WHERE organization_id = ? AND campaign_id = ? AND status = 'draft'")
      .bind(nowIso, auth.principal.userId, orgId, campaignId)
  ]);
  const outreach = outreachSendingStatus(env);
  const sendingLabel = outreach.enabled ? outreach.mode : "disabled";
  await recordAudit(env.DB, {
    organizationId: orgId, actorUserId: auth.principal.userId, action: "campaign.approved", resourceType: "campaign", resourceId: campaignId,
    metadata: { recipients: rows.length, sending: sendingLabel }
  });
  return json({
    ok: true,
    status: "approved",
    approvedMessages: rows.length,
    sending: sendingLabel,
    sent: 0,
    message: outreach.enabled
      ? "Campaign approved by a human reviewer. No messages were sent yet. Use the send action to enqueue the approved messages."
      : "Campaign approved by a human reviewer. Sending is not configured, so no messages were sent."
  });
}

export async function handleCampaignPause(request, env, campaignId) {
  const auth = await requireSession(request, env);
  requireAction(auth, "update");
  const orgId = auth.principal.tenantId;
  const campaign = await requireCampaign(env.DB, orgId, campaignId);
  if (campaign.status !== "approved" && campaign.status !== "review") {
    throw new ApiError(409, "invalid_state", "Only campaigns in review or approved can be paused.");
  }
  const nowIso = new Date().toISOString();
  await env.DB.prepare("UPDATE growth_campaigns SET status = 'paused', updated_at = ? WHERE organization_id = ? AND id = ?")
    .bind(nowIso, orgId, campaignId).run();
  await recordAudit(env.DB, { organizationId: orgId, actorUserId: auth.principal.userId, action: "campaign.paused", resourceType: "campaign", resourceId: campaignId });
  return json({ ok: true, status: "paused" });
}

export async function handleCampaignResume(request, env, campaignId) {
  const auth = await requireSession(request, env);
  requireAction(auth, "update");
  const orgId = auth.principal.tenantId;
  const campaign = await requireCampaign(env.DB, orgId, campaignId);
  if (campaign.status !== "paused") throw new ApiError(409, "invalid_state", "Only paused campaigns can be resumed.");
  const nowIso = new Date().toISOString();
  await env.DB.prepare("UPDATE growth_campaigns SET status = 'review', approved_by_user_id = NULL, approved_at = NULL, updated_at = ? WHERE organization_id = ? AND id = ?")
    .bind(nowIso, orgId, campaignId).run();
  await env.DB.prepare("UPDATE campaign_messages SET status = 'draft', approved_at = NULL, approved_by_user_id = NULL WHERE organization_id = ? AND campaign_id = ? AND status = 'approved'")
    .bind(orgId, campaignId).run();
  await recordAudit(env.DB, { organizationId: orgId, actorUserId: auth.principal.userId, action: "campaign.resumed_for_review", resourceType: "campaign", resourceId: campaignId });
  return json({ ok: true, status: "review", message: "Campaign resumed for fresh human review. Approve again before any future sending." });
}

export async function handleInboxList(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "read");
  const result = await env.DB.prepare(`
    SELECT a.id, a.prospect_id, a.detail, a.metadata_json, a.created_at, p.company, p.email
    FROM prospect_activities a LEFT JOIN prospects p ON p.id = a.prospect_id AND p.organization_id = a.organization_id
    WHERE a.organization_id = ? AND a.type = 'incoming_reply'
    ORDER BY a.created_at DESC LIMIT 200
  `).bind(auth.principal.tenantId).all();
  return json({
    replies: (result?.results ?? []).map((row) => ({
      id: row.id,
      prospectId: row.prospect_id,
      company: row.company ?? null,
      email: row.email ?? null,
      text: row.detail,
      classification: safeParse(row.metadata_json),
      createdAt: row.created_at
    })),
    mailboxConnected: false,
    note: "No mailbox is connected. Replies are logged manually here, classified with transparent keyword rules, and opt-outs are suppressed immediately."
  });
}

export async function handleReplyCreate(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "create");
  const orgId = auth.principal.tenantId;
  await enforceRateLimit(env, { bucket: "reply_log_org", key: orgId, limit: 120, windowSeconds: 3600 });
  const body = await readJson(request);
  if (!isValidId(body.leadId)) throw new ApiError(400, "invalid_prospect", "Select a prospect for this reply.");
  const prospect = await env.DB.prepare(
    "SELECT id, company, email, status FROM prospects WHERE organization_id = ? AND id = ? LIMIT 1"
  ).bind(orgId, body.leadId).first();
  if (!prospect) throw new ApiError(404, "not_found", "Not found.");
  let classification;
  try {
    classification = classifyReply(body.text);
  } catch (error) {
    throw new ApiError(400, "invalid_reply", error?.message ?? "Reply text is not valid.");
  }
  const nowIso = new Date().toISOString();
  const activityId = newId("act");
  const suppressed = classification.suppressContact === true;
  const statements = [
    env.DB.prepare(
      "INSERT INTO prospect_activities (id, organization_id, prospect_id, campaign_id, type, detail, metadata_json, actor_user_id, created_at) VALUES (?, ?, ?, NULL, 'incoming_reply', ?, ?, ?, ?)"
    ).bind(activityId, orgId, prospect.id, body.text.trim(), JSON.stringify(classification), auth.principal.userId, nowIso)
  ];
  if (suppressed) {
    if (prospect.email) {
      await addSuppression(env.DB, {
        organizationId: orgId, email: prospect.email, reason: "Reply opt-out", source: "reply", createdByUserId: auth.principal.userId, now: nowIso
      });
    }
    statements.push(
      env.DB.prepare("UPDATE prospects SET status = 'suppressed', contact_permitted = 0, updated_at = ? WHERE organization_id = ? AND id = ?").bind(nowIso, orgId, prospect.id),
      env.DB.prepare("UPDATE campaign_messages SET status = 'excluded', exclusion_reason = 'suppressed' WHERE organization_id = ? AND prospect_id = ? AND status IN ('draft', 'approved')").bind(orgId, prospect.id),
      env.DB.prepare("INSERT INTO prospect_activities (id, organization_id, prospect_id, campaign_id, type, detail, metadata_json, actor_user_id, created_at) VALUES (?, ?, ?, NULL, 'suppressed', ?, NULL, ?, ?)")
        .bind(newId("act"), orgId, prospect.id, "Automatic suppression from opt-out reply", auth.principal.userId, nowIso)
    );
  }
  await env.DB.batch(statements);
  await recordAudit(env.DB, {
    organizationId: orgId,
    actorUserId: auth.principal.userId,
    action: suppressed ? "outreach.opt_out_suppressed" : "inbox.reply_logged",
    resourceType: "prospect",
    resourceId: prospect.id,
    metadata: { intent: classification.intent }
  });
  return json({
    ok: true,
    reply: { id: activityId, prospectId: prospect.id, text: body.text.trim(), createdAt: nowIso },
    classification,
    suppressed,
    message: suppressed
      ? "Opt-out detected. The contact is suppressed immediately and excluded from all drafts and follow-ups."
      : "Reply classified for human review. No automatic response was sent."
  }, 201);
}

function parseDateRange(url, now = new Date()) {
  const toParam = url.searchParams.get("to");
  const fromParam = url.searchParams.get("from");
  const end = toParam ? new Date(toParam) : now;
  const start = fromParam ? new Date(fromParam) : new Date(end.getTime() - 30 * 24 * 3600 * 1000);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) {
    throw new ApiError(400, "invalid_period", "Report dates must be valid ISO date-times.");
  }
  if (start.getTime() >= end.getTime()) throw new ApiError(400, "invalid_period", "Report start must be earlier than end.");
  if (end.getTime() - start.getTime() > 366 * 24 * 3600 * 1000) {
    throw new ApiError(400, "invalid_period", "Report range is limited to 366 days.");
  }
  return { start, end };
}

export async function handleReport(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "read");
  const orgId = auth.principal.tenantId;
  const url = new URL(request.url);
  const { start, end } = parseDateRange(url);
  const startIso = start.toISOString();
  const endIso = end.toISOString();
  const nowIso = new Date().toISOString();

  const [leadsResult, activitiesResult, tasksResult, repliesResult, suppressionsCount, approvedMessages, excludedMessages] = await Promise.all([
    env.DB.prepare("SELECT id, company, status, created_at, contact_permitted FROM prospects WHERE organization_id = ? ORDER BY created_at ASC LIMIT 10000").bind(orgId).all(),
    env.DB.prepare(`
      SELECT id, prospect_id, type, detail, metadata_json, created_at FROM prospect_activities
      WHERE organization_id = ? AND prospect_id IS NOT NULL AND type IN ('incoming_reply', 'outgoing_draft', 'note', 'status_change', 'follow_up_task')
      ORDER BY created_at ASC LIMIT 20000
    `).bind(orgId).all(),
    env.DB.prepare("SELECT id, prospect_id, title, status, due_at FROM follow_up_tasks WHERE organization_id = ? ORDER BY created_at ASC LIMIT 10000").bind(orgId).all(),
    env.DB.prepare("SELECT id, detail, metadata_json, created_at FROM prospect_activities WHERE organization_id = ? AND type = 'incoming_reply' AND created_at >= ? AND created_at < ? LIMIT 10000").bind(orgId, startIso, endIso).all(),
    env.DB.prepare("SELECT COUNT(*) AS total FROM suppressions WHERE organization_id = ? AND created_at >= ? AND created_at < ?").bind(orgId, startIso, endIso).first(),
    env.DB.prepare("SELECT COUNT(*) AS total FROM campaign_messages WHERE organization_id = ? AND approved_at IS NOT NULL AND approved_at >= ? AND approved_at < ?").bind(orgId, startIso, endIso).first(),
    env.DB.prepare("SELECT COUNT(*) AS total FROM campaign_messages WHERE organization_id = ? AND status = 'excluded' AND created_at >= ? AND created_at < ?").bind(orgId, startIso, endIso).first()
  ]);

  const leads = leadsResult?.results ?? [];
  const leadIds = new Set(leads.map((row) => row.id));
  const mappedLeads = leads.map((row) => ({ leadId: row.id, status: row.status, createdAt: row.created_at }));
  const mappedActivities = (activitiesResult?.results ?? [])
    .filter((row) => leadIds.has(row.prospect_id))
    .map((row) => ({ eventId: row.id, leadId: row.prospect_id, type: row.type, occurredAt: row.created_at }));
  const mappedTasks = (tasksResult?.results ?? [])
    .filter((row) => row.prospect_id && leadIds.has(row.prospect_id))
    .map((row) => ({
      taskId: row.id,
      leadId: row.prospect_id,
      priority: row.priority ?? "normal",
      dueAt: row.due_at,
      status: row.status === "paused" ? "in_progress" : row.status
    }));

  let report;
  try {
    report = buildGrowthReport({
      periodStart: startIso,
      periodEnd: endIso,
      leads: mappedLeads,
      activities: mappedActivities,
      tasks: mappedTasks
    });
  } catch (error) {
    throw new ApiError(400, "report_unavailable", error?.message ?? "Report data could not be computed.");
  }

  const periodLeads = leads.filter((row) => row.created_at >= startIso && row.created_at < endIso);
  const replies = repliesResult?.results ?? [];
  let interestedCount = 0;
  for (const reply of replies) {
    const classification = safeParse(reply.metadata_json);
    if (classification?.intent === "interested") interestedCount += 1;
  }
  const funnel = {
    imported: periodLeads.length,
    qualified: periodLeads.filter((row) => ["qualified", "in_conversation", "customer"].includes(row.status)).length,
    draftsApprovedNotSent: Number(approvedMessages?.total ?? 0),
    contacted: 0,
    replied: replies.length,
    interested: interestedCount,
    converted: leads.filter((row) => row.status === "customer").length,
    suppressed: Number(suppressionsCount?.total ?? 0),
    failed: Number(excludedMessages?.total ?? 0)
  };

  let recommendations = [];
  try {
    recommendations = buildGrowthRecommendations({
      campaigns: [],
      leads: leads.slice(0, 500).map((row) => ({
        leadId: row.id,
        company: row.company,
        status: row.status,
        suppressed: row.status === "suppressed",
        contactPermitted: Number(row.contact_permitted) === 1 && row.status !== "suppressed"
      })),
      tasks: (tasksResult?.results ?? []).filter((row) => leadIds.has(row.prospect_id)).slice(0, 500).map((row) => ({
        taskId: row.id,
        title: row.title,
        status: row.status === "paused" ? "in_progress" : row.status,
        overdue: row.status !== "completed" && row.status !== "cancelled" && row.due_at < nowIso
      }))
    }).recommendations;
  } catch {
    recommendations = [];
  }

  const effective = await resolveEffectivePlan(env.DB, orgId);
  const consumption = await consumeUsage(env.DB, { organizationId: orgId, metric: "reports", quantity: 1, plan: effective.plan });
  await recordAudit(env.DB, {
    organizationId: orgId,
    actorUserId: auth.principal.userId,
    action: "report.generated",
    resourceType: "report",
    resourceId: null,
    metadata: { from: startIso, to: endIso }
  });
  return json({
    generatedAt: nowIso,
    period: { start: startIso, end: endIso },
    report,
    funnel,
    definitions: {
      imported: "Prospects created in the selected period.",
      qualified: "Prospects created in the period that are currently marked qualified, in conversation, or customer.",
      draftsApprovedNotSent: "Campaign message drafts approved by a human in the period. Sending is disabled, so no message was sent.",
      contacted: "Always 0 while outbound sending is disabled or not configured.",
      replied: "Replies logged in the period.",
      interested: "Replies in the period classified as interested by keyword rules.",
      converted: "Prospects currently marked customer (all time, not attributed to a campaign).",
      suppressed: "Suppressions recorded in the period.",
      failed: "Campaign drafts excluded for a failed permission or suppression check in the period."
    },
    recommendations,
    quotaLimited: !consumption.allowed,
    scopeNote: "All figures come only from rows owned by this workspace. Attribution, revenue, and opens are not inferred."
  });
}

export async function handleUsage(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "read");
  const orgId = auth.principal.tenantId;
  const now = new Date();
  const [effective, usage, flags, settings] = await Promise.all([
    resolveEffectivePlan(env.DB, orgId, now),
    getUsageMap(env.DB, orgId, utcMonth(now)),
    readPlatformFlags(env),
    getOrgSettings(env.DB, orgId)
  ]);
  const plan = normalizePlan(effective.plan);
  const quotas = {
    starter: PLAN_CATALOG.starter.quotas,
    pro: PLAN_CATALOG.pro.quotas,
    agency: PLAN_CATALOG.agency.quotas
  };
  const evaluation = evaluatePlanUsage({ plan, quotas, usage });
  return json({
    plan: {
      key: plan,
      name: PLAN_CATALOG[plan].name,
      priceMonthlyUsd: PLAN_CATALOG[plan].priceMonthlyUsd,
      quotas: quotasForPlan(plan),
      source: effective.source,
      entitlement: effective.entitlement
    },
    period: { month: utcMonth(now), resetAt: nextUtcMonthStart(now) },
    usage: evaluation.metrics,
    billing: billingStatus(env),
    catalog: publicPlanCatalog(),
    automationPaused: flags.outreachPaused || !flags.available || Number(settings.automation_paused) === 1,
    note: "Usage is metered server-side per workspace and month. Values supplied by the browser are never trusted."
  });
}

export async function handleIntegrations(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "read");
  const email = emailDeliveryStatus(env);
  const ai = aiStatus(env);
  const billing = billingStatus(env);
  const outreach = outreachSendingStatus(env);
  return json({
    integrations: [
      {
        id: "ai",
        name: "AI agents (Cloudflare Workers AI)",
        status: ai.configured ? "configured" : "not_configured",
        detail: ai.configured
          ? "Six specialized agents run on Cloudflare Workers AI through the AI binding. Outputs are advisory, validated server-side, and never send outreach."
          : "The Workers AI binding is not available on this deployment. Deterministic rule features (lead scoring, template drafts, reply classification, recommendations) still work. Agents become available after the AI binding is deployed.",
        model: ai.model,
        sideEffects: "none",
        configured: ai.configured
      },
      {
        id: "email",
        name: "Email delivery (Resend)",
        status: email.configured ? "configured" : "not_configured",
        detail: outreach.enabled
          ? (outreach.mode === "test_allowlist"
            ? `Resend is configured. Outbound sending is enabled in test-allowlist mode: only ${outreach.allowlistCount} allowlisted controlled recipient(s) can receive mail; other recipients are held. The global ceiling is 100 emails/day.`
            : "Resend is configured. Outbound sending is enabled for human-approved campaigns and approved follow-up sequences. The global ceiling is 100 emails/day.")
          : "Resend transactional delivery is configured, but outbound sales sending is disabled until the operator sets OUTREACH_ENABLED=true.",
        outboundSending: outreach.enabled ? outreach.mode : "disabled",
        provider: email.provider,
        allowlistCount: outreach.allowlistCount,
        configured: email.configured
      },
      {
        id: "inbound",
        name: "Inbound email and reply processing",
        status: (env.INBOUND_WEBHOOK_SECRET || env.RESEND_WEBHOOK_SECRET) ? "configured" : "not_configured",
        detail: (env.INBOUND_WEBHOOK_SECRET || env.RESEND_WEBHOOK_SECRET)
          ? "Signed inbound webhooks (Resend/Svix or HMAC-SHA256) are verified, deduplicated, classified and mapped to the workspace. Opt-outs, bounces and complaints suppress immediately and stop follow-ups."
          : "Set INBOUND_WEBHOOK_SECRET (or RESEND_WEBHOOK_SECRET) to enable signed inbound reply processing.",
        webhookPath: "/api/webhooks/inbound",
        configured: Boolean(env.INBOUND_WEBHOOK_SECRET || env.RESEND_WEBHOOK_SECRET)
      },
      {
        id: "prospect_discovery",
        name: "Autonomous prospect discovery and enrichment",
        status: "configured",
        detail: "Source-backed discovery runs daily per workspace from public business sources (Wikidata, GLEIF, DNS MX) and enriches decision-makers and MX-verified published emails from each company's own website. Discovered records stay review-only until a human confirms permission.",
        schedule: "daily",
        configured: true
      },
      {
        id: "follow_up_sequences",
        name: "Autonomous follow-up sequences",
        status: outreach.enabled ? "configured" : "not_configured",
        detail: "Two deterministic follow-ups (72 hours and 7 days after the initial sent message) run on the 5-minute scheduler, respect the global 100/day ceiling and stop automatically on any reply, opt-out, bounce or suppression.",
        configured: outreach.enabled
      },
      {
        id: "payments",
        name: "Payments and billing",
        status: billing.status,
        detail: billing.message,
        liveChargesEnabled: billing.liveChargesEnabled,
        automatic: billing.automaticPayments,
        mode: billing.polar.mode,
        verification: billing.verification,
        configured: billing.polar.credentialsConfigured
      },
      {
        id: "queue",
        name: "Durable agent queue (Cloudflare Agents SDK)",
        status: env.GROWTH_AGENT ? "configured" : "not_configured",
        detail: env.GROWTH_AGENT
          ? "The Agents SDK Durable Object queues durable AI workflow steps, persists task state in D1, and resumes interrupted workflows after a restart."
          : "The durable agent binding is not configured. AI workflows run inline in the request instead of the durable queue.",
        execution: env.GROWTH_AGENT ? "durable_agent_workflows" : "inline",
        configured: Boolean(env.GROWTH_AGENT)
      }
    ],
    ai,
    pauseControls: {
      platformOutreachPaused: (await readPlatformFlags(env)).outreachPaused
    }
  });
}
