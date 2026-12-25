/**
 * Autonomous follow-up sequences.
 *
 * When an approved campaign message is sent, the prospect can be enrolled in
 * a short deterministic follow-up sequence. The scheduler queues follow-ups
 * only when:
 * - platform outreach/jobs are not paused and workspace automation is active,
 * - the prospect is not suppressed and still has contact_permitted = 1,
 * - the initial message was actually sent,
 * - the prospect has not replied or opted out (enrollment is stopped on reply),
 * - the recipient is allowed by the outreach mode (test allowlist or live).
 *
 * Follow-ups use the same global 100/day queue and include the unsubscribe link.
 */
import { newId } from "./http.js";
import { getOrgSettings, readPlatformFlags } from "./store.js";
import { assertSafetyGate } from "./safety-gate.js";
import { enqueueSend, isSuppressed, outreachSendingStatus, processSendQueue } from "./sending-engine.js";

export const FOLLOW_UP_STEPS = Object.freeze([
  Object.freeze({ step: 1, delayHours: 72, subjectPrefix: "Re: ", template: "following_up_1" }),
  Object.freeze({ step: 2, delayHours: 168, subjectPrefix: "Re: ", template: "last_follow_up" })
]);

export function nextStep(step) {
  return FOLLOW_UP_STEPS.find((entry) => entry.step === Number(step) + 1) ?? null;
}

export function sequenceDelayMs(step, now = new Date()) {
  const definition = FOLLOW_UP_STEPS.find((entry) => entry.step === Number(step));
  const hours = definition?.delayHours ?? 72;
  return new Date(now.getTime() + hours * 3600 * 1000).toISOString();
}

function firstName(contactName) {
  if (typeof contactName !== "string") return "there";
  const first = contactName.trim().split(/\s+/)[0];
  return first && first.length <= 40 ? first : "there";
}

export function buildFollowUpMessage({ step, company, contactName, valueProposition, originalSubject, originalBody }) {
  const definition = FOLLOW_UP_STEPS.find((entry) => entry.step === Number(step));
  if (!definition) return null;
  const name = firstName(contactName);
  const companyLabel = company || "your team";
  const value = typeof valueProposition === "string" && valueProposition.trim()
    ? valueProposition.trim().slice(0, 300)
    : "how we can help";
  const subject = `${definition.subjectPrefix}${originalSubject || "Quick follow-up"}`.slice(0, 200);
  let body;
  if (definition.template === "following_up_1") {
    body = `Hi ${name},\n\nJust following up on my earlier note to ${companyLabel} about ${value}. Would a short call next week be useful?\n\nIf this is not relevant, reply "unsubscribe" and I will not contact you again.`;
  } else {
    body = `Hi ${name},\n\nLast follow-up from me. If ${companyLabel} would like to explore ${value}, reply and I will send the details. Otherwise, no action is needed.\n\nIf this is not relevant, reply "unsubscribe" and I will not contact you again.`;
  }
  return { subject, body, step: definition.step, template: definition.template };
}

/**
 * Enroll one recipient into a follow-up sequence. Idempotent per
 * (organization, prospect, campaign).
 */
export async function enrollProspectForFollowUps(db, { organizationId, prospectId, campaignId = null, now = new Date() }) {
  const id = newId("seq");
  const nowIso = now.toISOString();
  const nextRunAt = sequenceDelayMs(1, now);
  const result = await db.prepare(`
    INSERT OR IGNORE INTO sequence_enrollments
      (id, organization_id, prospect_id, campaign_id, status, step, next_run_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'active', 0, ?, ?, ?)
  `).bind(id, organizationId, prospectId, campaignId, nextRunAt, nowIso, nowIso).run();
  const row = await db.prepare(
    "SELECT id, status, step, next_run_at FROM sequence_enrollments WHERE organization_id = ? AND prospect_id = ? AND campaign_id IS ? LIMIT 1"
  ).bind(organizationId, prospectId, campaignId).first();
  return { enrolled: Number(result?.meta?.changes ?? 0) > 0, enrollment: row };
}

/** Stop all active sequences for a prospect (reply, opt-out, bounce, suppression). */
export async function stopSequencesForProspect(db, { organizationId, prospectId, status = "replied", reason = "reply_received", now = new Date() }) {
  const nowIso = now.toISOString();
  const result = await db.prepare(
    "UPDATE sequence_enrollments SET status = ?, stopped_reason = ?, updated_at = ? WHERE organization_id = ? AND prospect_id = ? AND status = 'active'"
  ).bind(status, reason, nowIso, organizationId, prospectId).run();
  return Number(result?.meta?.changes ?? 0);
}

/**
 * Process due follow-up enrollments for one workspace or all workspaces.
 * Enqueues follow-ups into send_queue; the caller processes the queue.
 */
export async function processFollowUpSequences(env, db, { now = new Date(), organizationId = null, maxBatch = 25, fetchImpl } = {}) {
  const flags = await readPlatformFlags(env);
  if (!flags.available) return { processed: 0, queued: 0, stopped: 0, reason: "platform_controls_unavailable" };
  if (flags.jobsPaused) return { processed: 0, queued: 0, stopped: 0, reason: "jobs_paused" };
  const outreach = outreachSendingStatus(env);
  if (!outreach.enabled) return { processed: 0, queued: 0, stopped: 0, reason: "outreach_sending_disabled" };
  if (flags.outreachPaused) return { processed: 0, queued: 0, stopped: 0, reason: "outreach_paused" };

  const nowIso = now.toISOString();
  const params = [nowIso];
  let orgFilter = "";
  if (organizationId) {
    orgFilter = " AND e.organization_id = ?";
    params.push(organizationId);
  }
  params.push(Math.max(1, Math.min(100, Number(maxBatch) || 25)));
  const due = await db.prepare(`
    SELECT e.id, e.organization_id, e.prospect_id, e.campaign_id, e.step, e.next_run_at,
           p.company, p.contact_name, p.email, p.status AS prospect_status, p.contact_permitted,
           p.lawful_basis, p.email_verification_status,
           s.automation_paused, s.followups_enabled, s.value_proposition
    FROM sequence_enrollments e
    INNER JOIN prospects p ON p.id = e.prospect_id AND p.organization_id = e.organization_id
    LEFT JOIN organization_settings s ON s.organization_id = e.organization_id
    WHERE e.status = 'active' AND e.next_run_at <= ?${orgFilter}
    ORDER BY e.next_run_at ASC LIMIT ?
  `).bind(...params).all();
  const rows = due?.results ?? [];

  let processed = 0, queued = 0, stopped = 0, skipped = 0;
  for (const row of rows) {
    processed += 1;
    const stop = async (status, reason) => {
      await db.prepare("UPDATE sequence_enrollments SET status = ?, stopped_reason = ?, updated_at = ? WHERE id = ? AND status = 'active'")
        .bind(status, reason, new Date().toISOString(), row.id).run();
      stopped += 1;
    };
    if (Number(row.automation_paused) === 1 || Number(row.followups_enabled) === 0) { skipped += 1; continue; }
    if (!row.email || Number(row.contact_permitted) !== 1 || row.prospect_status === "suppressed" || row.prospect_status === "bounced" || row.prospect_status === "complained" || !row.lawful_basis || /research only|contact not yet permitted|not permitted/i.test(String(row.lawful_basis)) || row.email_verification_status !== "valid") { await stop("stopped", "permission_or_suppression"); continue; }
    if (await isSuppressed(db, row.organization_id, row.email)) { await stop("stopped", "suppressed"); continue; }

    const stepNumber = Number(row.step) + 1;
    const definition = FOLLOW_UP_STEPS.find((entry) => entry.step === stepNumber);
    if (!definition) {
      await db.prepare("UPDATE sequence_enrollments SET status = 'completed', updated_at = ? WHERE id = ? AND status = 'active'")
        .bind(new Date().toISOString(), row.id).run();
      continue;
    }

    const initial = await db.prepare(`
      SELECT subject, body, status, sent_at FROM send_queue
      WHERE organization_id = ? AND prospect_id = ? AND campaign_id IS ?
      ORDER BY created_at ASC LIMIT 1
    `).bind(row.organization_id, row.prospect_id, row.campaign_id).first();
    if (!initial || initial.status !== "sent") {
      const ageMs = now.getTime() - Date.parse(row.next_run_at);
      if (ageMs > 48 * 3600 * 1000) await stop("stopped", "initial_message_not_sent");
      else skipped += 1;
      continue;
    }

    const message = buildFollowUpMessage({
      step: stepNumber,
      company: row.company,
      contactName: row.contact_name,
      valueProposition: row.value_proposition,
      originalSubject: initial.subject,
      originalBody: initial.body
    });
    if (!message) { await stop("stopped", "invalid_step"); continue; }

    let enqueue;
    try {
      enqueue = await enqueueSend(db, {
        organizationId: row.organization_id,
        toEmail: row.email,
        subject: message.subject,
        body: message.body,
        prospectId: row.prospect_id,
        campaignId: row.campaign_id,
        idempotencyKey: `sequence:${row.id}:${stepNumber}`,
        now
      });
    } catch {
      skipped += 1;
      continue;
    }
    if (enqueue.queued || enqueue.duplicate) {
      if (enqueue.queued) queued += 1;
      const following = nextStep(stepNumber);
      if (following) {
        await db.prepare("UPDATE sequence_enrollments SET step = ?, next_run_at = ?, last_queued_at = ?, updated_at = ? WHERE id = ? AND status = 'active'")
          .bind(stepNumber, sequenceDelayMs(following.step, now), new Date().toISOString(), new Date().toISOString(), row.id).run();
      } else {
        await db.prepare("UPDATE sequence_enrollments SET step = ?, status = 'completed', last_queued_at = ?, updated_at = ? WHERE id = ? AND status = 'active'")
          .bind(stepNumber, new Date().toISOString(), new Date().toISOString(), row.id).run();
      }
    } else {
      skipped += 1;
    }
  }
  return { processed, queued, stopped, skipped, reason: "ok" };
}

/** List sequence enrollments for a workspace. */
export async function listSequenceEnrollments(db, organizationId, { limit = 100 } = {}) {
  const result = await db.prepare(`
    SELECT e.id, e.prospect_id, e.campaign_id, e.status, e.step, e.next_run_at, e.last_queued_at,
           e.stopped_reason, e.created_at, p.company, p.email, c.name AS campaign_name
    FROM sequence_enrollments e
    INNER JOIN prospects p ON p.id = e.prospect_id AND p.organization_id = e.organization_id
    LEFT JOIN growth_campaigns c ON c.id = e.campaign_id AND c.organization_id = e.organization_id
    WHERE e.organization_id = ? ORDER BY e.created_at DESC LIMIT ?
  `).bind(organizationId, Math.max(1, Math.min(200, Number(limit) || 100))).all();
  return (result?.results ?? []).map((row) => ({
    id: row.id,
    prospectId: row.prospect_id,
    campaignId: row.campaign_id,
    campaignName: row.campaign_name ?? null,
    company: row.company ?? null,
    email: row.email ?? null,
    status: row.status,
    step: Number(row.step) || 0,
    nextRunAt: row.next_run_at,
    lastQueuedAt: row.last_queued_at ?? null,
    stoppedReason: row.stopped_reason ?? null,
    createdAt: row.created_at
  }));
}
