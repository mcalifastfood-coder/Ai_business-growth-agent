import { ApiError, json, readJson, timingSafeEqualString } from "../http.js";
import { getOrgSettings, resolveActiveMembership } from "../store.js";
import { assertSafetyGate } from "../safety-gate.js";
import { requireAdmin } from "./admin.js";
import {
  enqueueSend, processSendQueue, reviewHeld, promoteProspectsToQueue, remainingDailySends, getDailySendCount, DAILY_SEND_LIMIT,
  combinedDailySendLimit,
  isSuppressed, outreachSendingStatus, isRecipientAllowed, utcDay, parseTestAllowlist
} from "../sending-engine.js";
import { reviewUnsentMessages } from "../inbound-auto-reply.js";
import { chooseProvider } from "../email-providers/index.js";
import { isNicheMatch, isPersonalEmailDomain, isCompanyDomain, isExcludedActivity } from "../lead-qualification.js";
import { requireSession, requireAction, requireRole } from "../session-guard.js";
import {
  enrollProspectForFollowUps, listSequenceEnrollments, processFollowUpSequences, stopSequencesForProspect
} from "../follow-up-sequences.js";

async function activeMembership(request, env) {
  const db = env?.DB;
  if (!db) throw new ApiError(503, "database_not_configured", "Database is not configured.");
  const auth = await requireSession(request, env);
  requireAction(auth, "read");
  const membership = await resolveActiveMembership(db, auth.principal.userId);
  if (!membership) throw new ApiError(403, "no_active_membership", "No active workspace membership.");
  return { db, auth, membership };
}

export async function handleSendEnqueue(request, env) {
  const { db, auth, membership } = await activeMembership(request, env);
  requireAction(auth, "create");
  requireRole(auth, ["owner", "admin"]);
  await assertSafetyGate(env, db, { organizationId: membership.tenantId, checkDailyCap: false });

  const body = await readJson(request);
  const toEmail = body?.toEmail || body?.to;
  const subject = body?.subject;
  const bodyText = body?.body || body?.text;
  const prospectId = body?.prospectId || null;
  const idempotencyKey = body?.idempotencyKey || body?.idempotency_key || `auto_${Date.now()}_${Math.random().toString(36).slice(2)}`;

  // Direct sends are only allowed to a permitted prospect owned by this workspace.
  if (!prospectId) throw new ApiError(400, "prospect_required", "A permitted prospect from this workspace is required.");
  const prospect = await db.prepare(
    "SELECT id, email, contact_permitted, status, lawful_basis, email_verification_status FROM prospects WHERE organization_id = ? AND id = ? LIMIT 1"
  ).bind(membership.tenantId, prospectId).first();
  if (!prospect) throw new ApiError(404, "not_found", "Prospect not found.");
  if (Number(prospect.contact_permitted) !== 1 || prospect.status === "suppressed" || prospect.status === "bounced" || prospect.status === "complained") {
    throw new ApiError(409, "contact_not_permitted", "Explicit contact permission is required for this prospect.");
  }
  if (!prospect.lawful_basis || /research only|contact not yet permitted|not permitted/i.test(String(prospect.lawful_basis))) {
    throw new ApiError(409, "contact_not_permitted", "Explicit contact permission is required for this prospect.");
  }
  if (prospect.email_verification_status !== "valid") {
    throw new ApiError(409, "email_not_verified", "Prospect email must be verified before sending.");
  }
  const elig = await (await import("../safety-gate.js")).checkContactEligibility(db, membership.tenantId, prospect.email);
  if (!elig.allowed) throw new ApiError(409, elig.reason || "contact_not_eligible", "Contact is not eligible for sending.");
  if (toEmail && String(toEmail).trim().toLowerCase() !== String(prospect.email).trim().toLowerCase()) {
    throw new ApiError(400, "recipient_mismatch", "Recipient must match the prospect email address.");
  }
  if (await isSuppressed(db, membership.tenantId, prospect.email)) {
    throw new ApiError(409, "contact_suppressed", "This contact is suppressed.");
  }

  const status = outreachSendingStatus(env);
  if (!status.enabled) {
    throw new ApiError(409, "outreach_sending_disabled", "Outbound sending is not enabled on this deployment.");
  }

  const provider = chooseProvider(env, { messageType: "transactional" });
  const result = await enqueueSend(db, {
    organizationId: membership.tenantId,
    toEmail: prospect.email,
    subject,
    body: bodyText,
    prospectId: prospect.id,
    campaignId: body?.campaignId || null,
    idempotencyKey,
    baseUrl: new URL(request.url).origin,
    provider: provider ? provider.id : null
  });
  const dailyLimit = combinedDailySendLimit(env);
  return json({
    ok: true,
    dailyLimit,
    remainingToday: await remainingDailySends(db, utcDay(), dailyLimit),
    recipientAllowedByMode: isRecipientAllowed(env, prospect.email),
    mode: status.mode,
    ...result
  });
}

export async function handleSendProcess(request, env) {
  await requireAdmin(request, env);
  const db = env?.DB;
  if (!db) throw new ApiError(503, "database_not_configured", "Database is not configured.");
  await assertSafetyGate(env, db, { jobsMatter: true, checkDailyCap: false });
  const status = outreachSendingStatus(env);
  const summary = await processSendQueue(env, db);
  return json({ ok: true, ...summary });
}

export async function handleReviewHeld(request, env) {
  await requireAdmin(request, env);
  const db = env?.DB;
  if (!db) throw new ApiError(503, "database_not_configured", "Database is not configured.");
  const url = new URL(request.url);
  const batch = Math.min(20, Math.max(1, Number(url.searchParams.get("batch") || 20)));
  const org = url.searchParams.get("org") || null;
  const summary = await reviewHeld(db, env, { batch, organizationId: org });
  const { recordAudit } = await import("../audit.js");
  await recordAudit(db, { actorType: "admin", action: "review_held", resourceType: "send_queue", metadata: summary });
  return json({ ok: true, ...summary });
}

export async function handleReviewUnsent(request, env) {
  await requireAdmin(request, env);
  const db = env?.DB;
  if (!db) throw new ApiError(503, "database_not_configured", "Database is not configured.");
  const summary = await reviewUnsentMessages(db, env, { limit: 50 });
  const { recordAudit } = await import("../audit.js");
  await recordAudit(db, { actorType: "admin", action: "review_unsent", resourceType: "send_queue", metadata: summary });
  return json({ ok: true, ...summary });
}

export async function handleSendQueueList(request, env) {
  const { db, membership } = await activeMembership(request, env);
  const rows = await db.prepare(
    "SELECT id, to_email, subject, status, attempts, created_at, sent_at, error FROM send_queue WHERE organization_id = ? ORDER BY created_at DESC LIMIT 100"
  ).bind(membership.tenantId).all();
  return json({ ok: true, items: rows?.results ?? [] });
}

export async function handleSendingQuota(request, env) {
  const { db } = await activeMembership(request, env);
  const status = outreachSendingStatus(env);
  const day = utcDay();
  const dailyLimit = combinedDailySendLimit(env);
  const used = await getDailySendCount(db, day);
  return json({
    ok: true,
    day,
    dailyLimit,
    usedToday: used,
    remainingToday: Math.max(0, dailyLimit - used),
    outreach: {
      enabled: status.enabled,
      mode: status.mode,
      provider: status.provider,
      allowlistConfigured: status.allowlistConfigured,
      allowlistCount: status.allowlistCount
    },
    inbound: {
      configured: Boolean(env.INBOUND_WEBHOOK_SECRET || env.RESEND_WEBHOOK_SECRET),
      provider: env.EMAIL_PROVIDER === "resend" ? "resend_svix_or_hmac" : "hmac_sha256"
    },
    sequences: { autonomous: status.enabled }
  });
}

export async function handleCampaignSend(request, env, campaignId) {
  const { db, auth, membership } = await activeMembership(request, env);
  requireAction(auth, "update");
  requireRole(auth, ["owner", "admin"]);
  if (!campaignId || typeof campaignId !== "string") throw new ApiError(400, "invalid_campaign", "Campaign id is required.");
  await assertSafetyGate(env, db, { organizationId: membership.tenantId, checkDailyCap: false });

  const orgSettings = await getOrgSettings(db, membership.tenantId);
  if (Number(orgSettings.auto_send_enabled) !== 1) {
    const allowlist = parseTestAllowlist(env?.OUTREACH_TEST_RECIPIENTS);
    // Allow manual sends only to controlled test inboxes before approval.
    // (auto_send stays off; this is for verification, not production sending.)
    if (allowlist.length === 0) {
      throw new ApiError(409, "auto_send_not_approved", "Press 'Approve All & Enable Auto-Send' before sending. No real email is sent until approval.");
    }
  }

  const status = outreachSendingStatus(env);
  if (!status.enabled) {
    throw new ApiError(409, "outreach_sending_disabled", "Outbound sending is not enabled on this deployment. Configure Resend and OUTREACH_ENABLED=true.");
  }

  const campaign = await db.prepare(
    "SELECT id, status, name FROM growth_campaigns WHERE organization_id = ? AND id = ? LIMIT 1"
  ).bind(membership.tenantId, campaignId).first();
  if (!campaign) throw new ApiError(404, "not_found", "Campaign not found.");
  if (campaign.status !== "approved") throw new ApiError(409, "invalid_state", "Only approved campaigns can be sent.");

  const messages = await db.prepare(`
    SELECT m.id, m.prospect_id, m.recipient_email, m.subject, m.body,
           p.contact_permitted, p.status AS prospect_status, p.email AS prospect_email,
           p.lawful_basis, p.email_verification_status,
           p.industry AS prospect_industry, p.website AS prospect_website
    FROM campaign_messages m
    INNER JOIN prospects p ON p.id = m.prospect_id AND p.organization_id = m.organization_id
    WHERE m.organization_id = ? AND m.campaign_id = ? AND m.status = 'approved'
  `).bind(membership.tenantId, campaignId).all();
  const rows = messages?.results ?? [];
  if (rows.length < 1) throw new ApiError(409, "no_approved_messages", "This campaign has no approved messages to send.");

  const baseUrl = new URL(request.url).origin;
  let enqueued = 0, skippedSuppressed = 0, skippedUnpermitted = 0, duplicates = 0, heldByMode = 0;
  const enqueuedProspects = [];
  for (const row of rows) {
    if (Number(row.contact_permitted) !== 1 || row.prospect_status === "suppressed" || row.prospect_status === "bounced" || row.prospect_status === "complained" || !row.lawful_basis || /research only|contact not yet permitted|not permitted/i.test(String(row.lawful_basis)) || row.email_verification_status !== "valid") {
      skippedUnpermitted += 1;
      await db.prepare("UPDATE campaign_messages SET status = 'excluded', exclusion_reason = 'permission missing or suppressed at send' WHERE organization_id = ? AND id = ?")
        .bind(membership.tenantId, row.id).run();
      continue;
    }
    if (await isSuppressed(db, membership.tenantId, row.recipient_email)) {
      skippedSuppressed += 1;
      await db.prepare("UPDATE campaign_messages SET status = 'excluded', exclusion_reason = 'suppressed at send' WHERE organization_id = ? AND id = ?")
        .bind(membership.tenantId, row.id).run();
      continue;
    }
    // Niche qualification gate: never send to unqualified (non-B2B-niche) prospects.
    const nicheText = String(row.prospect_industry || "");
    const qualifiedNiche = isNicheMatch(nicheText) && !isExcludedActivity(nicheText, row.prospect_website)
      && !isPersonalEmailDomain(row.recipient_email) && isCompanyDomain(row.prospect_website, row.recipient_email);
    if (!qualifiedNiche) {
      skippedUnpermitted += 1;
      await db.prepare("UPDATE campaign_messages SET status = 'excluded', exclusion_reason = 'not qualified for B2B niche' WHERE organization_id = ? AND id = ?")
        .bind(membership.tenantId, row.id).run();
      continue;
    }
    if (!isRecipientAllowed(env, row.recipient_email)) heldByMode += 1;
    const provider = chooseProvider(env, { messageType: "campaign" });
    const result = await enqueueSend(db, {
      organizationId: membership.tenantId,
      toEmail: row.recipient_email,
      subject: row.subject,
      body: row.body,
      prospectId: row.prospect_id,
      campaignId,
      idempotencyKey: `campaign:${campaignId}:${row.id}`,
      baseUrl,
      provider: provider ? provider.id : null
    });
    if (result.duplicate) duplicates += 1;
    else if (result.queued) {
      enqueued += 1;
      enqueuedProspects.push(row.prospect_id);
    }
  }

  // Process immediately (bounded). The scheduled cron continues remaining queue rows and retries.
  const sendSummary = await processSendQueue(env, db, { maxBatch: 25, organizationId: membership.tenantId });

  // Register sent/queued recipients for autonomous follow-up sequences.
  let enrolled = 0;
  for (const prospectId of [...new Set(enqueuedProspects)]) {
    const q = await db.prepare(
      "SELECT id, status FROM send_queue WHERE organization_id = ? AND prospect_id = ? AND campaign_id = ? ORDER BY created_at DESC LIMIT 1"
    ).bind(membership.tenantId, prospectId, campaignId).first();
    if (!q || (q.status !== "sent" && q.status !== "queued")) continue;
    const result = await enrollProspectForFollowUps(db, { organizationId: membership.tenantId, prospectId, campaignId });
    if (result.enrolled) enrolled += 1;
  }

  return json({
    ok: true,
    sending: status.mode,
    enqueued,
    skippedSuppressed,
    skippedUnpermitted,
    duplicates,
    heldByMode,
    total: rows.length,
    enrolledInFollowUps: enrolled,
    sendSummary
  });
}

export async function handleSequencesList(request, env) {
  const { db, membership } = await activeMembership(request, env);
  const items = await listSequenceEnrollments(db, membership.tenantId);
  const status = outreachSendingStatus(env);
  return json({
    ok: true,
    items,
    count: items.length,
    autonomous: status.enabled,
    steps: [
      { step: 1, delayHours: 72, description: "First follow-up 72 hours after the initial sent message if there is no reply." },
      { step: 2, delayHours: 168, description: "Final follow-up 7 days after the initial sent message if there is no reply." }
    ],
    note: "Sequences stop automatically on any reply, opt-out, bounce, complaint or suppression."
  });
}

export async function handleSequenceStop(request, env, enrollmentId) {
  const { db, auth, membership } = await activeMembership(request, env);
  requireAction(auth, "update");
  requireRole(auth, ["owner", "admin"]);
  if (!enrollmentId || typeof enrollmentId !== "string") throw new ApiError(400, "invalid_sequence", "Sequence id is required.");
  const row = await db.prepare(
    "SELECT id, prospect_id FROM sequence_enrollments WHERE organization_id = ? AND id = ? LIMIT 1"
  ).bind(membership.tenantId, enrollmentId).first();
  if (!row) throw new ApiError(404, "not_found", "Not found.");
  const changed = await stopSequencesForProspect(db, {
    organizationId: membership.tenantId, prospectId: row.prospect_id, status: "stopped", reason: "manual_stop"
  });
  return json({ ok: true, stopped: changed > 0 });
}

export async function handleSequencesProcess(request, env) {
  const { db, auth, membership } = await activeMembership(request, env);
  requireAction(auth, "update");
  requireRole(auth, ["owner", "admin"]);
  await assertSafetyGate(env, db, { organizationId: membership.tenantId, checkDailyCap: false });
  const status = outreachSendingStatus(env);
  if (!status.enabled) throw new ApiError(409, "outreach_sending_disabled", "Outbound sending is not enabled on this deployment.");
  const sequences = await processFollowUpSequences(env, db, { organizationId: membership.tenantId });
  const sending = await processSendQueue(env, db, { organizationId: membership.tenantId, maxBatch: 25 });
  return json({ ok: true, sequences, sending, mode: status.mode });
}

export async function handlePromoteToQueue(request, env) {
  const db = env?.DB;
  if (!db) throw new ApiError(503, "database_not_configured", "Database is not configured.");

  let isAdmin = false;
  try {
    await requireAdmin(request, env);
    isAdmin = true;
  } catch {
    isAdmin = false;
  }

  const body = await readJson(request).catch(() => ({}));

  if (isAdmin) {
    const organizationId = body?.organizationId || body?.organization_id || body?.org || body?.orgId || "org_678f07b3797e4a42928cfd3e";
    const summary = await promoteProspectsToQueue(db, env, {
      ...body,
      organizationId,
      userId: "admin_key",
      now: new Date()
    });
    await (await import("../audit.js")).recordAudit(db, { actorType: "admin", action: "promote_to_queue", resourceType: "send_queue", metadata: summary }).catch(() => {});
    return json({ ok: true, ...summary });
  }

  const { db: db2, auth, membership } = await activeMembership(request, env);
  requireAction(auth, "create");
  requireRole(auth, ["owner", "admin"]);
  const organizationId = membership.tenantId;
  const summary = await promoteProspectsToQueue(db2, env, {
    ...body,
    organizationId,
    userId: auth.principal.userId,
    now: new Date()
  });
  return json({ ok: true, ...summary });
}

export const handlePromote = handlePromoteToQueue;
export const handlePromoteProspects = handlePromoteToQueue;
export const handlePromoteProspectsToQueue = handlePromoteToQueue;

const SENDING_STATUS_MEMO = new WeakMap();

export async function handleSendingStatus(request, env) {
  const configured = typeof env.STATUS_KEY === "string" && env.STATUS_KEY.length >= 16;
  const provided = request.headers.get("x-status-key");
  if (!configured || typeof provided !== "string" || !timingSafeEqualString(provided, env.STATUS_KEY)) {
    throw new ApiError(401, "unauthorized", "A valid status key is required.");
  }
  const db = env.DB;
  if (!db) throw new ApiError(503, "database_not_configured", "Database is not configured.");

  const now = Date.now();
  const memCached = SENDING_STATUS_MEMO.get(env);
  if (memCached && now - memCached.at < 60000) {
    return json(memCached.payload);
  }

  // KV cache (60s) to cut repeated D1 reads from polling. Invalidated on send.
  const cacheKey = "sf:sending_status:v2";
  try {
    const cached = await env?.KV?.get?.(cacheKey);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (parsed && typeof parsed === "object") return json(parsed);
    }
  } catch { /* fall through */ }

  const today = utcDay();
  const todayStart = `${today}T00:00:00.000Z`;
  const hourAgo = new Date(Date.now() - 3600 * 1000).toISOString();
  const dayAgo = new Date(Date.now() - 24 * 3600 * 1000).toISOString();

  // Single aggregate scan of send_queue: counts by status + sent_today/hour + last_sent_at.
  const agg = await db.prepare(
    `SELECT
       SUM(CASE WHEN status = 'sent' AND sent_at >= ? THEN 1 ELSE 0 END) AS sent_today,
       SUM(CASE WHEN status = 'sent' AND sent_at >= ? THEN 1 ELSE 0 END) AS sent_last_hour,
       SUM(CASE WHEN status = 'queued' THEN 1 ELSE 0 END) AS queued,
       SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS sent,
       SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed,
       SUM(CASE WHEN status = 'held_for_review' THEN 1 ELSE 0 END) AS held_for_review,
       SUM(CASE WHEN error LIKE '%contact_suppressed%' THEN 1 ELSE 0 END) AS contact_suppressed,
       SUM(CASE WHEN error LIKE '%email_not_verified%' THEN 1 ELSE 0 END) AS email_not_verified,
       MAX(CASE WHEN status = 'sent' THEN sent_at END) AS last_sent_at
     FROM send_queue`
  ).bind(todayStart, hourAgo).first();

  const sentToday = Number(agg?.sent_today ?? 0);
  const sentLastHour = Number(agg?.sent_last_hour ?? 0);
  const queued = Number(agg?.queued ?? 0);
  const sent = Number(agg?.sent ?? 0);
  const failed = Number(agg?.failed ?? 0);
  const heldForReview = Number(agg?.held_for_review ?? 0);
  const contactSuppressed = Number(agg?.contact_suppressed ?? 0);
  const emailNotVerified = Number(agg?.email_not_verified ?? 0);
  const lastSentAt = agg?.last_sent_at ?? null;
  const remainingToday = await remainingDailySends(db, today, combinedDailySendLimit(env));

  // Inbound aggregate: bounced_today, replies_today (24h), replies_total.
  const inbAgg = await db.prepare(
    `SELECT
       SUM(CASE WHEN event_type = 'bounce' AND received_at >= ? THEN 1 ELSE 0 END) AS bounced_today,
       SUM(CASE WHEN event_type = 'reply' AND classification IS NOT 'auto_responder' AND received_at >= ? THEN 1 ELSE 0 END) AS replies_today,
       SUM(CASE WHEN event_type = 'reply' AND classification IS NOT 'auto_responder' THEN 1 ELSE 0 END) AS replies_total
     FROM inbound_emails`
  ).bind(todayStart, dayAgo).first();

  const bouncedToday = Number(inbAgg?.bounced_today ?? 0);
  const repliesToday = Number(inbAgg?.replies_today ?? 0);
  const repliesTotal = Number(inbAgg?.replies_total ?? 0);

  // Last 5 replies (no body).
  const lastRepliesRows = await db.prepare(
    "SELECT from_email, subject, classification, received_at FROM inbound_emails WHERE event_type = 'reply' AND classification IS NOT 'auto_responder' ORDER BY received_at DESC LIMIT 5"
  ).all();
  const lastReplies = (lastRepliesRows?.results ?? []).map((r) => ({
    from: r.from_email ?? null,
    subject: r.subject ?? null,
    classification: r.classification ?? null,
    received_at: r.received_at ?? null
  }));

  // Open follow_up_tasks: count + last 3.
  const openTasksCountRow = await db.prepare(
    "SELECT COUNT(*) AS c FROM follow_up_tasks WHERE status = 'open'"
  ).first();
  const openTasksCount = Number(openTasksCountRow?.c ?? 0);
  const openTasksRows = await db.prepare(
    "SELECT id, title, priority, due_at, created_at FROM follow_up_tasks WHERE status = 'open' ORDER BY created_at DESC LIMIT 3"
  ).all();
  const openTasksLast3 = (openTasksRows?.results ?? []).map((r) => ({
    id: r.id ?? null,
    title: r.title ?? null,
    priority: r.priority ?? null,
    due_at: r.due_at ?? null,
    created_at: r.created_at ?? null
  }));

  // Last 5 errors: kind + count.
  const errorRows = await db.prepare(
    "SELECT error AS kind, COUNT(*) AS count FROM send_queue WHERE error IS NOT NULL GROUP BY error ORDER BY count DESC, MAX(created_at) DESC LIMIT 5"
  ).all();
  const lastErrors = (errorRows?.results ?? []).map((r) => ({
    kind: r.kind ?? null,
    count: Number(r.count ?? 0)
  }));

  const lastErrorRow = await db.prepare("SELECT error FROM send_queue WHERE error IS NOT NULL ORDER BY created_at DESC LIMIT 1").first();

  const payload = {
    sent_today: sentToday,
    sent_last_hour: sentLastHour,
    queued,
    remaining_today: remainingToday,
    provider: outreachSendingStatus(env).provider,
    last_sent_at: lastSentAt,
    last_error: lastErrorRow?.error ?? null,
    counts: {
      queued,
      sent,
      failed,
      held_for_review: heldForReview,
      contact_suppressed: contactSuppressed,
      email_not_verified: emailNotVerified
    },
    bounced_today: bouncedToday,
    replies_today: repliesToday,
    replies_total: repliesTotal,
    last_replies: lastReplies,
    follow_up_tasks: {
      open_count: openTasksCount,
      last_3: openTasksLast3
    },
    last_errors: lastErrors
  };
  // Remove duplicate sent_today? keep one (already set). Ensure no duplicate key issue (object literal last wins, same value).
  try { await env?.KV?.put?.(cacheKey, JSON.stringify(payload), { expirationTtl: 60 }); } catch { /* best effort */ }
  SENDING_STATUS_MEMO.set(env, { payload, at: Date.now() });
  return json(payload);
}
