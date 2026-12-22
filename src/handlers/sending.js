import { ApiError, json, readJson } from "../http.js";
import { resolveActiveMembership } from "../store.js";
import { requireAdmin, requireSession } from "./admin.js";
import { enqueueSend, processSendQueue, remainingDailySends, DAILY_SEND_LIMIT, isSuppressed } from "../sending-engine.js";

// requireSession lives in session-guard, not admin. Re-export usage below.
import { requireSession as requireSessionGuard } from "../session-guard.js";

export async function handleSendEnqueue(request, env) {
  const db = env?.DB;
  if (!db) throw new ApiError(503, "database_not_configured", "Database is not configured.");

  const auth = await requireSessionGuard(request, env);
  const membership = await resolveActiveMembership(db, auth.principal.userId);
  if (!membership) throw new ApiError(403, "no_active_membership", "No active workspace membership.");

  const body = await readJson(request);
  const toEmail = body?.toEmail || body?.to;
  const subject = body?.subject;
  const bodyText = body?.body || body?.text;
  const idempotencyKey = body?.idempotencyKey || body?.idempotency_key || `auto_${Date.now()}_${Math.random().toString(36).slice(2)}`;

  const result = await enqueueSend(db, {
    organizationId: membership.tenantId,
    toEmail,
    subject,
    body: bodyText,
    prospectId: body?.prospectId || null,
    campaignId: body?.campaignId || null,
    idempotencyKey,
    baseUrl: new URL(request.url).origin
  });
  return json({ ok: true, dailyLimit: DAILY_SEND_LIMIT, remainingToday: await remainingDailySends(db), ...result });
}

export async function handleSendProcess(request, env) {
  await requireAdmin(request, env);
  const db = env?.DB;
  if (!db) throw new ApiError(503, "database_not_configured", "Database is not configured.");
  const summary = await processSendQueue(env, db);
  return json({ ok: true, ...summary });
}

export async function handleSendQueueList(request, env) {
  const db = env?.DB;
  if (!db) throw new ApiError(503, "database_not_configured", "Database is not configured.");
  const auth = await requireSessionGuard(request, env);
  const membership = await resolveActiveMembership(db, auth.principal.userId);
  if (!membership) throw new ApiError(403, "no_active_membership", "No active workspace membership.");

  const rows = await db.prepare(
    "SELECT id, to_email, subject, status, attempts, created_at, sent_at, error FROM send_queue WHERE organization_id = ? ORDER BY created_at DESC LIMIT 100"
  ).bind(membership.tenantId).all();
  return json({ ok: true, items: rows?.results ?? [] });
}

export async function handleCampaignSend(request, env, campaignId) {
  const db = env?.DB;
  if (!db) throw new ApiError(503, "database_not_configured", "Database is not configured.");
  const auth = await requireSessionGuard(request, env);
  const membership = await resolveActiveMembership(db, auth.principal.userId);
  if (!membership) throw new ApiError(403, "no_active_membership", "No active workspace membership.");
  if (!campaignId || typeof campaignId !== "string") throw new ApiError(400, "invalid_campaign", "Campaign id is required.");

  const campaign = await db.prepare(
    "SELECT id, status FROM growth_campaigns WHERE organization_id = ? AND id = ? LIMIT 1"
  ).bind(membership.tenantId, campaignId).first();
  if (!campaign) throw new ApiError(404, "not_found", "Campaign not found.");
  if (campaign.status !== "approved") throw new ApiError(409, "invalid_state", "Only approved campaigns can be enqueued for sending.");

  const messages = await db.prepare(
    "SELECT id, prospect_id, recipient_email, subject, body FROM campaign_messages WHERE organization_id = ? AND campaign_id = ? AND status = 'approved'"
  ).bind(membership.tenantId, campaignId).all();
  const rows = messages?.results ?? [];

  const baseUrl = new URL(request.url).origin;
  let enqueued = 0, skippedSuppressed = 0, duplicates = 0;
  for (const row of rows) {
    if (await isSuppressed(db, membership.tenantId, row.recipient_email)) {
      skippedSuppressed += 1;
      continue;
    }
    const result = await enqueueSend(db, {
      organizationId: membership.tenantId,
      toEmail: row.recipient_email,
      subject: row.subject,
      body: row.body,
      prospectId: row.prospect_id,
      campaignId,
      idempotencyKey: `campaign:${campaignId}:${row.id}`,
      baseUrl
    });
    if (result.duplicate) duplicates += 1;
    else if (result.queued) {
      enqueued += 1;
      await db.prepare("UPDATE campaign_messages SET status = 'queued' WHERE organization_id = ? AND id = ?")
        .bind(membership.tenantId, row.id).run();
    }
  }
  return json({ ok: true, enqueued, skippedSuppressed, duplicates, total: rows.length });
}