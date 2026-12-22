import {
  ApiError, clientIp, enforceRateLimit, json, readJson, timingSafeEqualString, utcMonth
} from "../http.js";
import { recordAudit } from "../audit.js";
import { deliverAccountEmail, emailDeliveryStatus } from "../email-provider.js";
import { isValidId, readPlatformFlags } from "../store.js";
import { requireSession } from "../session-guard.js";
import { aiStatus } from "../ai-client.js";
import { billingStatus } from "../plan-catalog.js";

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
        (SELECT COUNT(*) FROM users) AS users,
        (SELECT COUNT(*) FROM organizations) AS organizations,
        (SELECT COUNT(*) FROM organization_memberships) AS memberships,
        (SELECT COUNT(*) FROM prospects) AS prospects,
        (SELECT COUNT(*) FROM growth_campaigns) AS campaigns,
        (SELECT COUNT(*) FROM campaign_messages) AS campaignMessages,
        (SELECT COUNT(*) FROM follow_up_tasks) AS tasks,
        (SELECT COUNT(*) FROM suppressions) AS suppressions,
        (SELECT COUNT(*) FROM prospect_activities WHERE type = 'incoming_reply') AS replies,
        (SELECT COUNT(*) FROM founding_offer_payments WHERE status = 'completed') AS foundingPaid,
        (SELECT COUNT(*) FROM founding_offer_payments WHERE status = 'review') AS foundingClaims,
        (SELECT COUNT(*) FROM ai_workflows) AS aiWorkflows,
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
      paypalMode: billingStatus(env).paypal.mode,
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
export async function handleAdminEmailTest(request, env) {
  await requireAdmin(request, env);
  await enforceRateLimit(env, { bucket: "admin_email_test", key: clientIp(request), limit: 1, windowSeconds: 3600 });
  const status = emailDeliveryStatus(env);
  if (!status.configured || status.provider !== "resend") {
    throw new ApiError(503, "email_not_configured", "Resend email is not configured.");
  }
  const result = await deliverAccountEmail(env, {
    to: "Jemst7480@gmail.com",
    subject: "AI Business Growth Agent — email delivery test",
    text: "This is a one-time test message from the AI Business Growth Agent project. No action is required."
  });
  if (!result.delivered) {
    throw new ApiError(502, "email_test_failed", "The email provider did not accept the test message. Check the Resend sender configuration.");
  }
  return json({ ok: true, status: "accepted_by_provider", recipient: "Jemst7480@gmail.com" });
}
