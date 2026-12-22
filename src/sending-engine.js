import { normalizeEmail } from "./http.js";
import { emailDeliveryStatus } from "./email-provider.js";
import { createUnsubscribeToken, storeUnsubscribeToken, buildUnsubscribeUrl } from "./unsubscribe.js";

const DEFAULT_BASE_URL = "https://ai-business-growth-agent.mcali-fastfood1.workers.dev";

export const DAILY_SEND_LIMIT = 100;
export const PER_DOMAIN_MIN_INTERVAL_MS = 5000;

export function utcDay(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

export function backoffMinutes(attempt) {
  const a = Math.max(1, Number(attempt) || 1);
  return Math.min(60 * 24, Math.pow(2, a) * 5);
}

export function nextAttemptAt(attempt, now = new Date()) {
  const ms = backoffMinutes(attempt) * 60 * 1000;
  return new Date(now.getTime() + ms).toISOString();
}

export async function getDailySendCount(db, day = utcDay()) {
  const row = await db.prepare("SELECT count FROM daily_send_totals WHERE day = ?").bind(day).first();
  return Number(row?.count) || 0;
}

export async function remainingDailySends(db, day = utcDay()) {
  const used = await getDailySendCount(db, day);
  return Math.max(0, DAILY_SEND_LIMIT - used);
}

export async function incrementDailySend(db, quantity = 1, day = utcDay(), now = new Date().toISOString()) {
  await db.prepare(
    "INSERT OR IGNORE INTO daily_send_totals (day, count, updated_at) VALUES (?, 0, ?)"
  ).bind(day, now).run();
  await db.prepare(
    "UPDATE daily_send_totals SET count = count + ?, updated_at = ? WHERE day = ?"
  ).bind(quantity, now, day).run();
}

/**
 * Enqueue a send. Returns { queued: boolean, duplicate: boolean, id }.
 * Idempotency key prevents duplicate sends.
 */
export async function enqueueSend(db, { organizationId, toEmail, subject, body, prospectId = null, campaignId = null, idempotencyKey, baseUrl, now = new Date() }) {
  const normalized = normalizeEmail(toEmail);
  if (!organizationId || !normalized || !subject || !body) {
    throw new Error("invalid_send_payload");
  }
  if (!idempotencyKey) throw new Error("missing_idempotency_key");
  const existing = await db.prepare("SELECT id, status FROM send_queue WHERE idempotency_key = ?").bind(idempotencyKey).first();
  if (existing) return { queued: false, duplicate: true, id: existing.id, status: existing.status };

  // Integrate a hashed unsubscribe token + link into the outbound body.
  let finalBody = body;
  try {
    const { token, tokenHash } = await createUnsubscribeToken({ organizationId, email: normalized, cryptoImpl: crypto });
    await storeUnsubscribeToken(db, { organizationId, email: normalized, tokenHash, now });
    const link = buildUnsubscribeUrl(baseUrl || DEFAULT_BASE_URL, token);
    finalBody = `${body}\n\n---\nTo stop receiving these messages, unsubscribe here: ${link}`;
  } catch {
    // Unsubscribe integration must not block enqueueing.
  }

  const id = `sq_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const nowIso = now.toISOString();
  await db.prepare(
    `INSERT INTO send_queue (id, organization_id, prospect_id, campaign_id, to_email, subject, body, status, idempotency_key, attempts, next_attempt_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', ?, 0, ?, ?)`
  ).bind(id, organizationId, prospectId, campaignId, normalized, subject, finalBody, idempotencyKey, nowIso, nowIso).run();
  return { queued: true, duplicate: false, id, status: "queued" };
}

export async function isSuppressed(db, organizationId, email) {
  const normalized = normalizeEmail(email);
  if (!normalized) return true;
  const row = await db.prepare("SELECT id FROM suppressions WHERE organization_id = ? AND email = ?").bind(organizationId, normalized).first();
  return Boolean(row);
}

/**
 * Process due queued sends up to remaining daily limit.
 * Sends via Resend (or capture). Returns summary.
 */
export async function processSendQueue(env, db, { now = new Date(), maxBatch = DAILY_SEND_LIMIT } = {}) {
  const status = emailDeliveryStatus(env);
  if (!status.configured) return { processed: 0, sent: 0, failed: 0, skipped: 0, reason: "email_not_configured" };
  const remaining = await remainingDailySends(db, utcDay(now));
  if (remaining <= 0) return { processed: 0, sent: 0, failed: 0, skipped: 0, reason: "daily_limit_reached" };

  const batchLimit = Math.min(maxBatch, remaining);
  const due = await db.prepare(
    "SELECT * FROM send_queue WHERE status = 'queued' AND next_attempt_at <= ? ORDER BY created_at ASC LIMIT ?"
  ).bind(now.toISOString(), batchLimit).all();
  const rows = due?.results ?? [];

  let sent = 0, failed = 0, skipped = 0;
  const perDomainLast = new Map();

  for (const row of rows) {
    // Suppression check before send.
    if (await isSuppressed(db, row.organization_id, row.to_email)) {
      await db.prepare("UPDATE send_queue SET status = 'suppressed', error = 'suppressed' WHERE id = ?").bind(row.id).run();
      skipped++;
      continue;
    }

    // Per-domain throttling.
    const domain = row.to_email.split("@")[1];
    const last = perDomainLast.get(domain);
    if (last && now.getTime() - last < PER_DOMAIN_MIN_INTERVAL_MS) {
      // reschedule
      await db.prepare("UPDATE send_queue SET next_attempt_at = ? WHERE id = ?").bind(new Date(now.getTime() + PER_DOMAIN_MIN_INTERVAL_MS).toISOString(), row.id).run();
      skipped++;
      continue;
    }

    // Send via provider.
    let delivered = false, reason = "unknown", messageId = null;
    if (status.provider === "capture") {
      if (Array.isArray(env.EMAIL_CAPTURE)) {
        env.EMAIL_CAPTURE.push({ to: row.to_email, subject: row.subject, text: row.body });
        delivered = true; reason = "captured";
      } else {
        delivered = false; reason = "capture_unavailable";
      }
    } else if (status.provider === "resend") {
      try {
        const response = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { authorization: `Bearer ${env.EMAIL_API_KEY}`, "content-type": "application/json" },
          body: JSON.stringify({ from: env.EMAIL_FROM, to: [row.to_email], subject: row.subject, text: row.body })
        });
        if (response.ok) {
          delivered = true; reason = "sent";
          try { const j = await response.json(); messageId = j?.id ?? null; } catch {}
        } else {
          delivered = false; reason = `provider_error_${response.status}`;
        }
      } catch {
        delivered = false; reason = "provider_unreachable";
      }
    }

    if (delivered) {
      await db.prepare("UPDATE send_queue SET status = 'sent', sent_at = ?, provider_message_id = ?, attempts = attempts + 1 WHERE id = ?")
        .bind(now.toISOString(), messageId, row.id).run();
      await incrementDailySend(db, 1, utcDay(now), now.toISOString());
      perDomainLast.set(domain, now.getTime());
      sent++;
    } else {
      const attempts = (row.attempts || 0) + 1;
      const terminal = attempts >= 5;
      await db.prepare("UPDATE send_queue SET status = ?, attempts = ?, next_attempt_at = ?, error = ? WHERE id = ?")
        .bind(terminal ? "failed" : "queued", attempts, nextAttemptAt(attempts, now), reason, row.id).run();
      failed++;
    }
  }

  return { processed: rows.length, sent, failed, skipped, reason: "ok" };
}