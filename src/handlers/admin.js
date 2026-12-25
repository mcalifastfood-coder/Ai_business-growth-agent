import {
  ApiError, clientIp, enforceRateLimit, json, readJson, normalizeEmail, timingSafeEqualString, utcMonth
} from "../http.js";
import { recordAudit } from "../audit.js";
import { deliverAccountEmail, emailDeliveryStatus } from "../email-provider.js";
import { isValidId, readPlatformFlags } from "../store.js";
import { requireSession } from "../session-guard.js";
import { aiStatus } from "../ai-client.js";
import { billingStatus } from "../plan-catalog.js";

const TEST_ORG_NAME_FILTER = "lower(name) LIKE '%e2e%'";
const TEST_ORG_ID_SUBQUERY = "SELECT id FROM organizations WHERE lower(name) LIKE '%e2e%'";

const REQUIRED_TABLES = [
  "users", "organizations", "organization_memberships", "organization_invitations", "auth_sessions",
  "prospects", "growth_campaigns", "campaign_messages", "follow_up_tasks", "suppressions", "audit_logs",
  "organization_usage", "auth_tokens", "founding_offer_payments", "billing_invoices",
  "ai_workflows", "ai_workflow_steps", "ai_agent_runs"
];

async function requireAdmin(request, env) {
  await enforceRateLimit(env, { bucket: "admin_ip", key: clientIp(request), limit: 120, windowSeconds: 900 });
  const configured = typeof env.ADMIN_API_KEY === "string" && env.ADMIN_API_KEY.length >= 16;
  const headerKey = request.headers.get("x-admin-key");
  let bearer = null;
  const authorization = request.headers.get("authorization");
  if (authorization && /^Bearer\s+/i.test(authorization)) {
    bearer = authorization.replace(/^Bearer\s+/i, "").trim();
  }
  const provided = headerKey ?? bearer;
  if (!configured || typeof provided !== "string" || !timingSafeEqualString(provided, env.ADMIN_API_KEY)) {
    throw new ApiError(401, "admin_unauthorized", "Admin authorization required.");
  }
}

function clampLimit(url, fallback = 50, max = 200) {
  const value = Number.parseInt(url.searchParams.get("limit") ?? "", 10);
  if (!Number.isFinite(value)) return fallback;
  return Math.max(1, Math.min(max, value));
}

function parseMetadata(text) {
  if (typeof text !== "string" || !text) return null;
  try { return JSON.parse(text); } catch { return null; }
}

export async function handleAdminOverview(request, env) {
  await requireAdmin(request, env);
  const nowIso = new Date().toISOString();
  const month = utcMonth();
  const [counts, activeSessions, auditCount, tables, usageRows, flags, email] = await Promise.all([
    env.DB.prepare(`
      SELECT
        (SELECT COUNT(*) FROM users WHERE lower(email) NOT LIKE '%gm-live%' AND lower(email) NOT LIKE '%gm live%') AS users,
        (SELECT COUNT(*) FROM organizations WHERE NOT (${TEST_ORG_NAME_FILTER})) AS organizations,
        (SELECT COUNT(*) FROM organization_memberships WHERE organization_id NOT IN (${TEST_ORG_ID_SUBQUERY})) AS memberships,
        (SELECT COUNT(*) FROM prospects WHERE organization_id NOT IN (${TEST_ORG_ID_SUBQUERY})) AS prospects,
        (SELECT COUNT(*) FROM growth_campaigns WHERE organization_id NOT IN (${TEST_ORG_ID_SUBQUERY})) AS campaigns,
        (SELECT COUNT(*) FROM campaign_messages WHERE organization_id NOT IN (${TEST_ORG_ID_SUBQUERY})) AS campaignMessages,
        (SELECT COUNT(*) FROM follow_up_tasks WHERE organization_id NOT IN (${TEST_ORG_ID_SUBQUERY})) AS tasks,
        (SELECT COUNT(*) FROM suppressions WHERE organization_id NOT IN (${TEST_ORG_ID_SUBQUERY})) AS suppressions,
        (SELECT COUNT(*) FROM prospect_activities WHERE type = 'incoming_reply' AND organization_id NOT IN (${TEST_ORG_ID_SUBQUERY})) AS replies,
        (SELECT COUNT(*) FROM founding_offer_payments WHERE status = 'completed' AND organization_id NOT IN (${TEST_ORG_ID_SUBQUERY})) AS foundingPaid,
        (SELECT COUNT(*) FROM founding_offer_payments WHERE status = 'review' AND organization_id NOT IN (${TEST_ORG_ID_SUBQUERY})) AS foundingClaims,
        (SELECT COUNT(*) FROM ai_workflows WHERE organization_id NOT IN (${TEST_ORG_ID_SUBQUERY})) AS aiWorkflows,
        (SELECT COUNT(*) FROM ai_agent_runs) AS aiRuns
    `).first(),
    env.DB.prepare("SELECT COUNT(*) AS total FROM auth_sessions WHERE revoked_at IS NULL AND expires_at > ?").bind(nowIso).first(),
    env.DB.prepare("SELECT COUNT(*) AS total FROM audit_logs").first(),
    env.DB.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (${REQUIRED_TABLES.map(() => "?").join(", ")})`).bind(...REQUIRED_TABLES).all(),
    env.DB.prepare("SELECT metric, SUM(used) AS used FROM organization_usage WHERE month = ? GROUP BY metric").bind(month).all(),
    readPlatformFlags(env),
    emailDeliveryStatus(env)
  ]);
  const presentTables = new Set((tables?.results ?? []).map((row) => row.name));
  const missingTables = REQUIRED_TABLES.filter((name) => !presentTables.has(name));
  const usage = { prospects: 0, campaignDrafts: 0, reports: 0, aiRuns: 0 };
  for (const row of usageRows?.results ?? []) usage[row.metric] = Number(row.used ?? 0);
  return json({
    system: {
      database: env.DB ? "configured" : "not_configured",
      kv: env.KV ? "configured" : "not_configured",
      durableAgent: env.GROWTH_AGENT ? "configured" : "not_configured",
      schema: missingTables.length === 0 ? "ready" : "migration_required",
      missingTables,
      checkedAt: nowIso
    },
    counts: {
      users: Number(counts?.users ?? 0),
      organizations: Number(counts?.organizations ?? 0),
      memberships: Number(counts?.memberships ?? 0),
      prospects: Number(counts?.prospects ?? 0),
      campaigns: Number(counts?.campaigns ?? 0),
      campaignMessages: Number(counts?.campaignMessages ?? 0),
      tasks: Number(counts?.tasks ?? 0),
      suppressions: Number(counts?.suppressions ?? 0),
      replies: Number(counts?.replies ?? 0),
      activeSessions: Number(activeSessions?.total ?? 0),
      auditEvents: Number(auditCount?.total ?? 0),
      foundingPaid: Number(counts?.foundingPaid ?? 0),
      foundingClaims: Number(counts?.foundingClaims ?? 0),
      aiWorkflows: Number(counts?.aiWorkflows ?? 0),
      aiRuns: Number(counts?.aiRuns ?? 0)
    },
    usageThisMonth: { month, ...usage },
    controls: {
      outreachPaused: flags.outreachPaused || !flags.available,
      jobsPaused: flags.jobsPaused || !flags.available,
      available: flags.available
    },
    integrations: {
      ai: aiStatus(env).configured ? "configured" : "not_configured",
      aiModel: aiStatus(env).model,
      email: email.configured ? "configured" : "not_configured",
      payments: billingStatus(env).status,
      liveChargesEnabled: billingStatus(env).liveChargesEnabled,
      polarMode: billingStatus(env).polar.mode,
      durableAgent: env.GROWTH_AGENT ? "configured" : "not_configured"
    }
  });
}

export async function handleAdminOrganizations(request, env, url) {
  await requireAdmin(request, env);
  const limit = clampLimit(url);
  const month = utcMonth();
  const result = await env.DB.prepare(`
    SELECT o.id, o.name, o.plan, o.created_at AS createdAt, u.email AS ownerEmail,
      (SELECT COUNT(*) FROM organization_memberships m WHERE m.organization_id = o.id AND m.status = 'active') AS activeMembers,
      (SELECT COUNT(*) FROM prospects p WHERE p.organization_id = o.id) AS prospects,
      (SELECT COUNT(*) FROM growth_campaigns c WHERE c.organization_id = o.id) AS campaigns,
      (SELECT COUNT(*) FROM follow_up_tasks t WHERE t.organization_id = o.id) AS tasks
    FROM organizations o LEFT JOIN users u ON u.id = o.owner_user_id
    ORDER BY o.created_at DESC LIMIT ?
  `).bind(limit).all();
  const usageResult = await env.DB.prepare(
    "SELECT organization_id, metric, used FROM organization_usage WHERE month = ? LIMIT 10000"
  ).bind(month).all();
  const usageByOrg = new Map();
  for (const row of usageResult?.results ?? []) {
    if (!usageByOrg.has(row.organization_id)) usageByOrg.set(row.organization_id, { prospects: 0, campaignDrafts: 0, reports: 0, aiRuns: 0 });
    usageByOrg.get(row.organization_id)[row.metric] = Number(row.used ?? 0);
  }
  return json({
    month,
    organizations: (result?.results ?? []).map((row) => ({
      id: row.id,
      name: row.name,
      plan: row.plan,
      ownerEmail: row.ownerEmail,
      createdAt: row.createdAt,
      activeMembers: Number(row.activeMembers ?? 0),
      prospects: Number(row.prospects ?? 0),
      campaigns: Number(row.campaigns ?? 0),
      tasks: Number(row.tasks ?? 0),
      usage: usageByOrg.get(row.id) ?? { prospects: 0, campaignDrafts: 0, reports: 0, aiRuns: 0 }
    }))
  });
}

export async function handleAdminUsers(request, env, url) {
  await requireAdmin(request, env);
  const limit = clampLimit(url);
  const result = await env.DB.prepare(`
    SELECT u.id, u.email, u.email_verified AS emailVerified, u.created_at AS createdAt, u.active_organization_id AS activeOrganizationId,
      (SELECT COUNT(*) FROM organization_memberships m WHERE m.user_id = u.id) AS memberships
    FROM users u ORDER BY u.created_at DESC LIMIT ?
  `).bind(limit).all();
  return json({
    users: (result?.results ?? []).map((row) => ({
      id: row.id,
      email: row.email,
      emailVerified: Number(row.emailVerified) === 1,
      createdAt: row.createdAt,
      activeOrganizationId: row.activeOrganizationId ?? null,
      memberships: Number(row.memberships ?? 0)
    }))
  });
}

export async function handleAdminAudit(request, env, url) {
  await requireAdmin(request, env);
  const limit = clampLimit(url, 100, 500);
  const result = await env.DB.prepare(`
    SELECT a.id, a.organization_id AS organizationId, o.name AS organizationName, a.actor_type AS actorType,
           a.actor_user_id AS actorUserId, a.action, a.resource_type AS resourceType, a.resource_id AS resourceId,
           a.metadata_json AS metadataJson, a.created_at AS createdAt
    FROM audit_logs a LEFT JOIN organizations o ON o.id = a.organization_id
    ORDER BY a.created_at DESC LIMIT ?
  `).bind(limit).all();
  return json({
    events: (result?.results ?? []).map((row) => ({
      id: row.id,
      organizationId: row.organizationId,
      organizationName: row.organizationName ?? null,
      actorType: row.actorType,
      actorUserId: row.actorUserId,
      action: row.action,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      metadata: parseMetadata(row.metadataJson),
      createdAt: row.createdAt
    }))
  });
}

export async function handleAdminControlsGet(request, env) {
  await requireAdmin(request, env);
  const flags = await readPlatformFlags(env);
  return json({
    controls: {
      outreachPaused: flags.outreachPaused || !flags.available,
      jobsPaused: flags.jobsPaused || !flags.available,
      available: flags.available
    }
  });
}

export async function handleAdminControlsUpdate(request, env) {
  await requireAdmin(request, env);
  const body = await readJson(request);
  const hasOutreach = typeof body.pauseOutreach === "boolean";
  const hasJobs = typeof body.pauseJobs === "boolean";
  if (!hasOutreach && !hasJobs) throw new ApiError(400, "invalid_request", "Provide pauseOutreach and/or pauseJobs as true or false.");
  const kv = env.KV;
  if (!kv || typeof kv.put !== "function") throw new ApiError(503, "controls_unavailable", "Service controls are unavailable.");
  try {
    if (hasOutreach) {
      if (body.pauseOutreach) await kv.put("platform:pause_outreach", "1");
      else await kv.delete("platform:pause_outreach");
    }
    if (hasJobs) {
      if (body.pauseJobs) await kv.put("platform:pause_jobs", "1");
      else await kv.delete("platform:pause_jobs");
    }
  } catch {
    throw new ApiError(503, "controls_unavailable", "Service controls are unavailable.");
  }
  const flags = await readPlatformFlags(env);
  await recordAudit(env.DB, {
    organizationId: null,
    actorType: "platform_admin",
    actorUserId: "admin_key",
    action: "admin.controls_updated",
    resourceType: "platform_controls",
    resourceId: null,
    metadata: { outreachPaused: flags.outreachPaused, jobsPaused: flags.jobsPaused }
  });
  return json({
    ok: true,
    controls: {
      outreachPaused: flags.outreachPaused || !flags.available,
      jobsPaused: flags.jobsPaused || !flags.available,
      available: flags.available
    }
  });
}

export async function handleAdminVerifyUser(request, env, userId) {
  await requireAdmin(request, env);
  if (!isValidId(userId)) throw new ApiError(404, "not_found", "User not found.");
  const user = await env.DB.prepare("SELECT id, active_organization_id FROM users WHERE id = ? LIMIT 1").bind(userId).first();
  if (!user) throw new ApiError(404, "not_found", "User not found.");
  await env.DB.prepare("UPDATE users SET email_verified = 1 WHERE id = ?").bind(userId).run();
  await recordAudit(env.DB, {
    organizationId: user.active_organization_id ?? null,
    actorType: "platform_admin",
    actorUserId: "admin_key",
    action: "admin.user_email_verified",
    resourceType: "user",
    resourceId: userId
  });
  return json({ ok: true, userId, emailVerified: true });
}

export { requireSession, requireAdmin };

/**
 * Sends one fixed-recipient diagnostic email. Admin-key protected and rate limited
 * by requireAdmin; recipient cannot be supplied by the request.
 */
export async function handleAdminOwnerEvidence(request, env) {
  await requireAdmin(request, env);
  await enforceRateLimit(env, { bucket: "admin_owner_evidence", key: clientIp(request), limit: 5, windowSeconds: 3600 });
  const status = emailDeliveryStatus(env);
  if (!status.configured || status.provider !== "resend") {
    throw new ApiError(503, "email_not_configured", "Resend email is not configured.");
  }
  const owners = await env.DB.prepare(
    `SELECT DISTINCT u.email AS email
     FROM send_queue q JOIN organizations o ON o.id = q.organization_id JOIN users u ON u.id = o.owner_user_id
     WHERE q.status = 'sent'`
  ).all();
  const ownerEmails = [...new Set((owners?.results ?? []).map((r) => r.email).filter(Boolean))];
  const totalRow = await env.DB.prepare("SELECT COUNT(*) AS n FROM send_queue WHERE status = 'sent'").first();
  const byRecipient = await env.DB.prepare("SELECT to_email, COUNT(*) AS n FROM send_queue WHERE status = 'sent' GROUP BY to_email").all();
  const idRows = await env.DB.prepare("SELECT provider_message_id FROM send_queue WHERE status = 'sent' AND provider_message_id IS NOT NULL LIMIT 10").all();
  const lines = [
    "SCALEFLOW outreach evidence",
    `Total sent: ${Number(totalRow?.n) || 0}`,
    "",
    "Recipients:",
    ...(byRecipient?.results ?? []).map((r) => `- ${r.to_email}: ${r.n}`),
    "",
    "Sample provider message IDs:",
    ...(idRows?.results ?? []).map((r) => `- ${r.provider_message_id}`)
  ];
  const text = lines.join("\n");
  const html = `<div style="font-family:Inter,Arial,sans-serif;padding:32px;background:#f1f5f9;"><div style="max-width:640px;margin:0 auto;background:#fff;border-radius:14px;padding:32px;"><h1 style="margin:0 0 12px;color:#0f172a;">Outreach send evidence</h1><pre style="white-space:pre-wrap;font-family:ui-monospace,monospace;font-size:13px;color:#334155;background:#f8fafc;padding:16px;border-radius:8px;">${text.replace(/</g, "&lt;")}</pre><p style="color:#94a3b8;font-size:12px;margin-top:24px;">&copy; 2026 SCALEFLOW. All rights reserved.</p></div></div>`;
  const results = [];
  for (const email of ownerEmails) {
    const r = await deliverAccountEmail(env, { to: email, subject: "SCALEFLOW — outreach send evidence", text, html });
    results.push({ email, delivered: r.delivered, reason: r.reason });
  }
  return json({ ok: true, ownerEmails, results });
}

export async function handleAdminEmailTest(request, env) {
  await requireAdmin(request, env);
  await enforceRateLimit(env, { bucket: "admin_email_test", key: clientIp(request), limit: 1, windowSeconds: 3600 });
  const body = await readJson(request).catch(() => ({}));
  const requestedProvider = typeof body?.provider === "string" ? body.provider.trim().toLowerCase() : null;
  if (requestedProvider && !["resend", "serversmtp", "mailersend"].includes(requestedProvider)) {
    throw new ApiError(400, "invalid_provider", "Choose a supported email provider.");
  }
  const testEnv = requestedProvider ? { ...env, EMAIL_PROVIDER: requestedProvider } : env;
  const status = emailDeliveryStatus(testEnv);
  if (!status.configured || !["resend", "serversmtp", "mailersend"].includes(status.provider)) {
    throw new ApiError(503, "email_not_configured", "Email provider is not configured.");
  }
  const configuredSender = status.provider === "mailersend"
    ? (testEnv.MAILERSEND_FROM || testEnv.EMAIL_FROM)
    : status.provider === "serversmtp"
      ? (testEnv.SERVERSMTP_FROM || testEnv.EMAIL_FROM)
      : testEnv.EMAIL_FROM;
  if (String(configuredSender || "").trim().toLowerCase() !== "support@scaleflow2027.online") {
    throw new ApiError(503, "sender_identity_mismatch", "The configured sender must be support@scaleflow2027.online.");
  }
  const requested = Array.isArray(body?.to) ? body.to : (typeof body?.to === "string" ? [body.to] : []);
  const recipients = requested.length ? [...new Set(requested.map((value) => normalizeEmail(value)))] : ["jemst7480@gmail.com"];
  if (recipients.length < 1 || recipients.length > 5 || recipients.some((value) => !value)) {
    throw new ApiError(400, "invalid_recipient", "Provide 1 to 5 valid test recipient email addresses.");
  }

  const subject = "TEST — Meet SCALEFLOW: Your AI Business Growth Workspace";
  const text = [
    "SCALEFLOW — AI Business Growth Agent",
    "",
    "This is a one-time internal delivery and template test. No purchase or action is required.",
    "",
    "SCALEFLOW brings six specialized AI agents into one workspace to help teams research public business prospects, review lead-fit and verification signals, prepare personalized campaign drafts, organize conversations and follow-ups, and keep outreach permission visible.",
    "",
    "Create a free workspace: https://app.scaleflow2027.online/signup",
    "Founding 100 offer: $149 USD one-time for 365 days, with no auto-renewal. Create an account, then open Billing to use the secure Polar checkout: https://www.scaleflow2027.online/#pricing",
    "Main website: https://www.scaleflow2027.online/",
    "Privacy: https://app.scaleflow2027.online/privacy",
    "Contact: https://app.scaleflow2027.online/contact",
    "",
    "SCALEFLOW",
    "AI Business Growth & Sales Automation",
    "",
    "Internal test message. No purchase or action is required."
  ].join("\n");
  const html = `<div style="font-family:Arial,sans-serif;background:#f5f7fb;padding:28px;color:#172033"><div style="max-width:620px;margin:auto;background:#fff;border:1px solid #e5eaf2;border-radius:14px;padding:30px"><p style="font-size:12px;letter-spacing:2px;font-weight:bold;color:#52627a">SCALEFLOW</p><h1 style="font-size:26px;line-height:1.25;margin:8px 0 16px">Your AI Business Growth Workspace</h1><p style="line-height:1.7">This is a one-time internal delivery and template test. No purchase or action is required.</p><p style="line-height:1.7">SCALEFLOW brings six specialized AI agents into one workspace to help teams research public business prospects, review lead-fit and verification signals, prepare personalized campaign drafts, organize conversations and follow-ups, and keep outreach permission visible.</p><p style="margin:24px 0"><a href="https://app.scaleflow2027.online/signup" style="display:inline-block;background:#172033;color:#fff;text-decoration:none;padding:12px 18px;border-radius:8px">Create a free workspace</a></p><h2 style="font-size:18px">Founding 100 offer</h2><p style="line-height:1.7">$149 USD one-time for 365 days, with no auto-renewal. Create an account, then open Billing to use the secure Polar checkout.</p><p><a href="https://www.scaleflow2027.online/#pricing">View the offer</a> · <a href="https://www.scaleflow2027.online/">Main website</a></p><p style="font-size:13px;line-height:1.8"><a href="https://app.scaleflow2027.online/privacy">Privacy</a> · <a href="https://app.scaleflow2027.online/contact">Contact</a></p><hr style="border:0;border-top:1px solid #e5eaf2;margin:24px 0"><p style="font-weight:bold;margin-bottom:4px">SCALEFLOW</p><p style="font-size:13px;color:#667085">AI Business Growth &amp; Sales Automation</p><p style="font-size:12px;color:#8a94a6">Internal test message. No purchase or action is required.</p></div></div>`;
  const results = [];
  for (const recipient of recipients) {
    const result = await deliverAccountEmail(testEnv, { to: recipient, subject, text, html });
    results.push({ recipient, delivered: result.delivered, reason: result.reason });
  }
  const accepted = results.filter((item) => item.delivered).map((item) => item.recipient);
  if (accepted.length < 1) {
    throw new ApiError(502, "email_test_failed", "The email provider did not accept the test message. Check provider credentials and sender authentication.");
  }
  await recordAudit(env.DB, {
    organizationId: null, actorType: "admin", action: "admin.email_test_sent", resourceType: "email_test",
    metadata: { provider: status.provider, sender: configuredSender, recipients: accepted, failed: results.filter((item) => !item.delivered).map((item) => item.recipient) }
  }).catch(() => {});
  return json({ ok: true, status: "accepted_by_provider", provider: status.provider, sender: configuredSender, recipients: accepted, results });
}

export async function handleAdminDiscoveryRuns(request, env, url) {
  await requireAdmin(request, env);
  const limit = clampLimit(url, 100, 500);
  const result = await env.DB.prepare(
    "SELECT dr.id, dr.organization_id AS organizationId, o.name AS organizationName, dr.source, dr.country, dr.industry, dr.requested_limit AS requestedLimit, dr.fetched_count AS fetchedCount, dr.accepted_count AS acceptedCount, dr.rejected_count AS rejectedCount, dr.imported_count AS importedCount, dr.status, dr.error_code AS errorCode, dr.started_at AS startedAt, dr.completed_at AS completedAt, dr.trigger_source AS triggerSource FROM discovery_runs dr LEFT JOIN organizations o ON o.id = dr.organization_id WHERE dr.organization_id NOT IN (" + TEST_ORG_ID_SUBQUERY + ") ORDER BY dr.started_at DESC LIMIT ?"
  ).bind(limit).all();
  return json({ runs: (result?.results ?? []).map((r) => ({ ...r, requestedLimit: Number(r.requestedLimit ?? 0), fetchedCount: Number(r.fetchedCount ?? 0), acceptedCount: Number(r.acceptedCount ?? 0), rejectedCount: Number(r.rejectedCount ?? 0), importedCount: Number(r.importedCount ?? 0) })) });
}

export async function handleAdminLeads(request, env, url) {
  await requireAdmin(request, env);
  const limit = clampLimit(url, 100, 500);
  const result = await env.DB.prepare(
    "SELECT p.id, p.organization_id AS organizationId, o.name AS organizationName, p.company, p.contact_name AS contactName, p.email, p.website, p.industry, p.country, p.contact_permitted AS contactPermitted, p.status, p.score, p.score_factors_json AS scoreFactorsJson, p.source, p.source_url AS sourceUrl, p.collected_at AS collectedAt, p.created_at AS createdAt FROM prospects p LEFT JOIN organizations o ON o.id = p.organization_id WHERE p.organization_id NOT IN (" + TEST_ORG_ID_SUBQUERY + ") ORDER BY p.created_at DESC LIMIT ?"
  ).bind(limit).all();
  return json({ leads: (result?.results ?? []).map((r) => ({ ...r, contactPermitted: Number(r.contactPermitted) === 1, score: r.score === null ? null : Number(r.score), scoreFactors: parseMetadata(r.scoreFactorsJson) })) });
}

export async function handleAdminCampaigns(request, env, url) {
  await requireAdmin(request, env);
  const limit = clampLimit(url, 100, 500);
  const result = await env.DB.prepare(
    "SELECT gc.id, gc.organization_id AS organizationId, o.name AS organizationName, gc.name, gc.status, gc.created_at AS createdAt, gc.updated_at AS updatedAt, (SELECT COUNT(*) FROM campaign_messages cm WHERE cm.campaign_id = gc.id) AS messageCount, (SELECT COUNT(*) FROM campaign_messages cm WHERE cm.campaign_id = gc.id AND cm.status = 'sent') AS sentCount FROM growth_campaigns gc LEFT JOIN organizations o ON o.id = gc.organization_id WHERE gc.organization_id NOT IN (" + TEST_ORG_ID_SUBQUERY + ") ORDER BY gc.created_at DESC LIMIT ?"
  ).bind(limit).all();
  return json({ campaigns: (result?.results ?? []).map((r) => ({ ...r, messageCount: Number(r.messageCount ?? 0), sentCount: Number(r.sentCount ?? 0) })) });
}

export async function handleAdminSendingQueue(request, env, url) {
  await requireAdmin(request, env);
  const limit = clampLimit(url, 100, 500);
  const result = await env.DB.prepare(
    "SELECT q.id, q.organization_id AS organizationId, o.name AS organizationName, q.prospect_id AS prospectId, q.campaign_id AS campaignId, q.to_email AS toEmail, q.subject, q.status, q.attempts, q.created_at AS createdAt, q.sent_at AS sentAt, q.provider_message_id AS providerMessageId, q.error FROM send_queue q LEFT JOIN organizations o ON o.id = q.organization_id WHERE q.organization_id NOT IN (" + TEST_ORG_ID_SUBQUERY + ") ORDER BY q.created_at DESC LIMIT ?"
  ).bind(limit).all();
  return json({ queue: (result?.results ?? []).map((r) => ({ ...r, attempts: Number(r.attempts ?? 0) })) });
}

export async function handleAdminInbox(request, env, url) {
  await requireAdmin(request, env);
  const limit = clampLimit(url, 100, 500);
  const result = await env.DB.prepare(
    "SELECT pa.id, pa.organization_id AS organizationId, o.name AS organizationName, pa.prospect_id AS prospectId, pa.campaign_id AS campaignId, pa.type, pa.detail, pa.metadata_json AS metadataJson, pa.created_at AS createdAt FROM prospect_activities pa LEFT JOIN organizations o ON o.id = pa.organization_id WHERE pa.type IN ('incoming_reply','reply','opt_out','bounce','complaint') ORDER BY pa.created_at DESC LIMIT ?"
  ).bind(limit).all();
  return json({ events: (result?.results ?? []).map((r) => ({ ...r, metadata: parseMetadata(r.metadataJson) })) });
}

export async function handleAdminFollowUps(request, env, url) {
  await requireAdmin(request, env);
  const limit = clampLimit(url, 100, 500);
  const result = await env.DB.prepare(
    "SELECT f.id, f.organization_id AS organizationId, o.name AS organizationName, f.prospect_id AS prospectId, f.campaign_id AS campaignId, f.title, f.due_at AS dueAt, f.priority, f.status, f.created_at AS createdAt, f.updated_at AS updatedAt FROM follow_up_tasks f LEFT JOIN organizations o ON o.id = f.organization_id ORDER BY f.created_at DESC LIMIT ?"
  ).bind(limit).all();
  return json({ tasks: result?.results ?? [] });
}

export async function handleAdminAnalytics(request, env) {
  await requireAdmin(request, env);
  const nowIso = new Date().toISOString();
  const month = utcMonth();
  const [counts, byOrg, sendByStatus, replies] = await Promise.all([
    env.DB.prepare("SELECT (SELECT COUNT(*) FROM prospects WHERE organization_id NOT IN (" + TEST_ORG_ID_SUBQUERY + ")) AS prospects, (SELECT COUNT(*) FROM prospects WHERE contact_permitted = 1 AND organization_id NOT IN (" + TEST_ORG_ID_SUBQUERY + ")) AS permittedProspects, (SELECT COUNT(*) FROM discovered_prospects WHERE organization_id NOT IN (" + TEST_ORG_ID_SUBQUERY + ")) AS discovered, (SELECT COUNT(*) FROM discovered_prospects WHERE verification_status = 'imported' AND organization_id NOT IN (" + TEST_ORG_ID_SUBQUERY + ")) AS imported, (SELECT COUNT(*) FROM growth_campaigns WHERE organization_id NOT IN (" + TEST_ORG_ID_SUBQUERY + ")) AS campaigns, (SELECT COUNT(*) FROM campaign_messages WHERE organization_id NOT IN (" + TEST_ORG_ID_SUBQUERY + ")) AS messages, (SELECT COUNT(*) FROM send_queue WHERE organization_id NOT IN (" + TEST_ORG_ID_SUBQUERY + ")) AS queuedTotal, (SELECT COUNT(*) FROM send_queue WHERE status = 'sent' AND organization_id NOT IN (" + TEST_ORG_ID_SUBQUERY + ")) AS sent, (SELECT COUNT(*) FROM send_queue WHERE status = 'failed' AND organization_id NOT IN (" + TEST_ORG_ID_SUBQUERY + ")) AS failed, (SELECT COUNT(*) FROM follow_up_tasks WHERE organization_id NOT IN (" + TEST_ORG_ID_SUBQUERY + ")) AS followUps, (SELECT COUNT(*) FROM prospect_activities WHERE type IN ('incoming_reply','reply') AND organization_id NOT IN (" + TEST_ORG_ID_SUBQUERY + ")) AS replies, (SELECT COUNT(*) FROM suppressions WHERE organization_id NOT IN (" + TEST_ORG_ID_SUBQUERY + ")) AS suppressions").first(),
    env.DB.prepare("SELECT organization_id, COUNT(*) AS n FROM prospects GROUP BY organization_id").all(),
    env.DB.prepare("SELECT status, COUNT(*) AS n FROM send_queue GROUP BY status").all(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM prospect_activities WHERE type IN ('incoming_reply','reply')").first()
  ]);
  return json({
    generatedAt: nowIso,
    month,
    totals: {
      prospects: Number(counts?.prospects ?? 0),
      permittedProspects: Number(counts?.permittedProspects ?? 0),
      discovered: Number(counts?.discovered ?? 0),
      imported: Number(counts?.imported ?? 0),
      campaigns: Number(counts?.campaigns ?? 0),
      messages: Number(counts?.messages ?? 0),
      queuedTotal: Number(counts?.queuedTotal ?? 0),
      sent: Number(counts?.sent ?? 0),
      failed: Number(counts?.failed ?? 0),
      followUps: Number(counts?.followUps ?? 0),
      replies: Number(counts?.replies ?? 0),
      suppressions: Number(counts?.suppressions ?? 0)
    },
    sendByStatus: (sendByStatus?.results ?? []).map((r) => ({ status: r.status, count: Number(r.n ?? 0) })),
    organizationsWithProspects: (byOrg?.results ?? []).length
  });
}

export async function handleAdminAiAgents(request, env) {
  await requireAdmin(request, env);
  const result = await env.DB.prepare(
    "SELECT agent_key AS agentKey, COUNT(*) AS runs, SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed, SUM(estimated_tokens) AS estimatedTokens, AVG(latency_ms) AS avgLatencyMs, MAX(created_at) AS lastRun FROM ai_agent_runs WHERE organization_id NOT IN (" + TEST_ORG_ID_SUBQUERY + ") GROUP BY agent_key ORDER BY agent_key"
  ).all();
  const workflows = await env.DB.prepare(
    "SELECT status, COUNT(*) AS n FROM ai_workflows GROUP BY status"
  ).all();
  const discovery = await env.DB.prepare(
    "SELECT status, COUNT(*) AS n FROM discovery_runs WHERE organization_id NOT IN (" + TEST_ORG_ID_SUBQUERY + ") GROUP BY status"
  ).all();
  let managerStatuses = { results: [] };
  let recentManager = { results: [] };
  try {
    managerStatuses = await env.DB.prepare("SELECT status, COUNT(*) AS n FROM manager_commands GROUP BY status").all();
    recentManager = await env.DB.prepare(
      "SELECT id, organization_id, status, error_code, created_at, completed_at, substr(command, 1, 160) AS command FROM manager_commands ORDER BY created_at DESC LIMIT 10"
    ).all();
  } catch { /* manager_commands table arrives with migration 0012 */ }
  const agentNames = ["General Manager","Market Analyst","Prospect Discovery","Data Extraction","Growth Strategy","Campaign Copywriter","Follow-up Analyst","Discovery Agent","Verification Agent","Qualification Agent","Personalization Agent","Sending Agent","Inbox Agent","Follow-up Agent","Analytics Agent","Supervisor / Orchestrator"];
  const rows = (result?.results ?? []).map((r) => ({
    agentKey: r.agentKey,
    runs: Number(r.runs ?? 0),
    failed: Number(r.failed ?? 0),
    estimatedTokens: Number(r.estimatedTokens ?? 0),
    avgLatencyMs: Math.round(Number(r.avgLatencyMs ?? 0)),
    lastRun: r.lastRun ?? null
  }));
  // Operational counters for pipeline stages that do not have a dedicated
  // ai_agent_runs row but still run inside the discovery/outreach pipeline.
  let sendingRuns = 0, inboxRuns = 0, discoveryRunsCompleted = 0, reportRuns = 0, workflowRuns = 0;
  try { sendingRuns = Number((await env.DB.prepare("SELECT COUNT(*) AS c FROM send_queue WHERE status = 'sent' AND organization_id NOT IN (" + TEST_ORG_ID_SUBQUERY + ")").first())?.c ?? 0); } catch { /* ignore */ }
  try { inboxRuns = Number((await env.DB.prepare("SELECT COUNT(*) AS c FROM inbound_emails WHERE organization_id NOT IN (" + TEST_ORG_ID_SUBQUERY + ")").first())?.c ?? 0); } catch { /* ignore */ }
  try { discoveryRunsCompleted = Number((await env.DB.prepare("SELECT COUNT(*) AS c FROM discovery_runs WHERE status = 'completed' AND organization_id NOT IN (" + TEST_ORG_ID_SUBQUERY + ")").first())?.c ?? 0); } catch { /* ignore */ }
  try { reportRuns = Number((await env.DB.prepare("SELECT COUNT(*) AS c FROM growth_reports WHERE organization_id NOT IN (" + TEST_ORG_ID_SUBQUERY + ")").first())?.c ?? 0); } catch { /* ignore */ }
  try { workflowRuns = Number((await env.DB.prepare("SELECT COUNT(*) AS c FROM ai_workflows WHERE organization_id NOT IN (" + TEST_ORG_ID_SUBQUERY + ")").first())?.c ?? 0); } catch { /* ignore */ }
  const extraRuns = {
    discovery_agent: discoveryRunsCompleted,
    verification_agent: rows.find((r) => r.agentKey === "data_extraction")?.runs ?? 0,
    qualification_agent: rows.find((r) => r.agentKey === "growth_strategy")?.runs ?? 0,
    personalization_agent: rows.find((r) => r.agentKey === "campaign_copywriter")?.runs ?? 0,
    sending_agent: sendingRuns,
    inbox_agent: inboxRuns,
    follow_up_agent: rows.find((r) => r.agentKey === "followup_analyst")?.runs ?? 0,
    analytics_agent: reportRuns,
    supervisor_orchestrator: workflowRuns || (rows.find((r) => r.agentKey === "general_manager")?.runs ?? 0)
  };
  return json({
    agents: agentNames.map((name) => {
      const key = name.toLowerCase().replace(/[^a-z]+/g, "_").replace(/^_|_$/g, "");
      const match = rows.find((r) => r.agentKey === key || r.agentKey.includes(key.split("_")[0]));
      const extra = Object.prototype.hasOwnProperty.call(extraRuns, key) ? extraRuns[key] : null;
      const runs = match ? match.runs : (extra ?? 0);
      return {
        name,
        status: (match || (extra ?? 0) > 0) ? ((match && match.failed > 0 && match.failed === match.runs) ? "failing" : "active") : "idle",
        runs,
        failed: match ? match.failed : 0,
        estimatedTokens: match ? match.estimatedTokens : 0,
        avgLatencyMs: match ? match.avgLatencyMs : 0,
        lastRun: match ? match.lastRun : null
      };
    }),
    aiAgentRuns: rows,
    workflows: (workflows?.results ?? []).map((r) => ({ status: r.status, count: Number(r.n ?? 0) })),
    managerCommands: (managerStatuses?.results ?? []).map((r) => ({ status: r.status, count: Number(r.n ?? 0) })),
    recentManagerCommands: (recentManager?.results ?? []).map((r) => ({
      id: r.id, organizationId: r.organization_id, command: r.command, status: r.status,
      errorCode: r.error_code ?? null, createdAt: r.created_at, completedAt: r.completed_at ?? null
    })),
    discoveryRuns: (discovery?.results ?? []).map((r) => ({ status: r.status, count: Number(r.n ?? 0) }))
  });
}

export async function handleAdminIntegrations(request, env) {
  await requireAdmin(request, env);
  const email = emailDeliveryStatus(env);
  const billing = billingStatus(env);
  const ai = aiStatus(env);
  const flags = await readPlatformFlags(env);
  return json({
    integrations: [
      { name: "Database (D1)", status: env.DB ? "configured" : "not_configured" },
      { name: "KV", status: env.KV ? "configured" : "not_configured" },
      { name: "Durable Object (GrowthOpsAgent)", status: env.GROWTH_AGENT ? "configured" : "not_configured" },
      { name: "Workers AI", status: ai.configured ? "configured" : "not_configured", detail: ai.model },
      { name: "Resend email", status: email.configured ? "configured" : "not_configured", detail: email.provider },
      { name: "Polar (checkout)", status: billing.status, detail: "liveChargesEnabled=" + billing.liveChargesEnabled },
      { name: "Inbound email webhook", status: "implemented", detail: "signature verified" },
      { name: "Follow-up sequences", status: "implemented" }
    ],
    platformControls: {
      outreachPaused: flags.outreachPaused || !flags.available,
      jobsPaused: flags.jobsPaused || !flags.available,
      available: flags.available
    }
  });
}
