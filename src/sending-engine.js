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

export function parseTestAllowlist(value) {
  if (typeof value !== "string" || !value.trim()) return [];
  return [...new Set(value.split(",").map((item) => normalizeEmail(item)).filter(Boolean))];
}

/**
 * Outreach sending status derived only from environment variables.
 * - capture is a test-only in-memory provider and is always allowed.
 * - resend requires OUTREACH_ENABLED=true.
 * - OUTREACH_TEST_RECIPIENTS restricts all real sends to an explicit allowlist.
 */
export function outreachSendingStatus(env) {
  const email = emailDeliveryStatus(env);
  const enabledFlag = env?.OUTREACH_ENABLED === true || env?.OUTREACH_ENABLED === "true";
  const capture = email.provider === "capture";
  // capture is a test-only in-memory provider; it is not reported as real outreach sending.
  const enabled = email.configured && !capture && enabledFlag;
  const allowlist = parseTestAllowlist(env?.OUTREACH_TEST_RECIPIENTS);
  const mode = !email.configured ? "disabled" : capture ? "capture" : enabled ? (allowlist.length > 0 ? "test_allowlist" : "live") : "disabled";
  return {
    enabled,
    provider: email.provider,
    mode,
    allowlistCount: allowlist.length,
    allowlistConfigured: allowlist.length > 0
  };
}

export function isRecipientAllowed(env, email) {
  const normalized = normalizeEmail(email);
  if (!normalized) return false;
  const status = outreachSendingStatus(env);
  if (status.provider === "capture") return true;
  if (!status.enabled) return false;
  if (status.mode === "live") return true;
  const allowlist = parseTestAllowlist(env?.OUTREACH_TEST_RECIPIENTS);
  return allowlist.includes(normalized);
}

export async function getDailySendCount(db, day = utcDay()) {
  const row = await db.prepare("SELECT count FROM daily_send_totals WHERE day = ?").bind(day).first();
  return Number(row?.count) || 0;
}

export async function remainingDailySends(db, day = utcDay()) {
  const used = await getDailySendCount(db, day);
  return Math.max(0, DAILY_SEND_LIMIT - used);
}

/**
 * Atomically reserve one slot in the global daily send total.
 * Returns true only if the hard 100/day ceiling was not exceeded.
 * Single UPDATE ... WHERE count < limit is atomic in SQLite/D1.
 */
export async function reserveDailySend(db, now = new Date()) {
  const day = utcDay(now);
  const nowIso = now.toISOString();
  await db.prepare("INSERT OR IGNORE INTO daily_send_totals (day, count, updated_at) VALUES (?, 0, ?)").bind(day, nowIso).run();
  const result = await db.prepare(
    "UPDATE daily_send_totals SET count = count + 1, updated_at = ? WHERE day = ? AND count < ?"
  ).bind(nowIso, day, DAILY_SEND_LIMIT).run();
  return Number(result?.meta?.changes ?? 0) === 1;
}

/** Release a previously reserved slot when delivery did not happen. */
export async function releaseDailySend(db, now = new Date()) {
  const day = utcDay(now);
  await db.prepare(
    "UPDATE daily_send_totals SET count = CASE WHEN count > 0 THEN count - 1 ELSE 0 END, updated_at = ? WHERE day = ?"
  ).bind(now.toISOString(), day).run();
}

/** Legacy helper kept for compatibility; prefer reserveDailySend for enforcement. */
export async function incrementDailySend(db, quantity = 1, day = utcDay(), now = new Date().toISOString()) {
  await db.prepare("INSERT OR IGNORE INTO daily_send_totals (day, count, updated_at) VALUES (?, 0, ?)").bind(day, now).run();
  await db.prepare("UPDATE daily_send_totals SET count = count + ?, updated_at = ? WHERE day = ?").bind(quantity, now, day).run();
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

async function deliverViaProvider(env, status, row) {
  if (status.provider === "capture") {
    if (!Array.isArray(env.EMAIL_CAPTURE)) return { delivered: false, reason: "capture_unavailable", messageId: null };
    env.EMAIL_CAPTURE.push({ to: row.to_email, subject: row.subject, text: row.body });
    return { delivered: true, reason: "captured", messageId: null };
  }
  if (status.provider === "resend") {
    try {
      const headers = {};
      const unsub = /(https?:\/\/\S+\/unsubscribe\?token=\S+)/.exec(row.body || "");
      if (unsub) headers["List-Unsubscribe"] = `<${unsub[1]}>`;
      const payload = {
        from: env.EMAIL_FROM,
        to: [row.to_email],
        subject: row.subject,
        text: row.body
      };
      if (typeof env.EMAIL_REPLY_TO === "string" && env.EMAIL_REPLY_TO) payload.reply_to = env.EMAIL_REPLY_TO;
      if (Object.keys(headers).length > 0) payload.headers = headers;
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { authorization: `Bearer ${env.EMAIL_API_KEY}`, "content-type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (response.ok) {
        let messageId = null;
        try { const j = await response.json(); messageId = j?.id ?? null; } catch { /* ignore */ }
        return { delivered: true, reason: "sent", messageId };
      }
      return { delivered: false, reason: `provider_error_${response.status}`, messageId: null };
    } catch {
      return { delivered: false, reason: "provider_unreachable", messageId: null };
    }
  }
  return { delivered: false, reason: "email_not_configured", messageId: null };
}

/**
 * Process due queued sends up to the remaining global daily limit.
 * Each row is claimed atomically (queued -> sending), checked server-side for
 * suppression and test-allowlist restrictions, then one global daily slot is
 * reserved atomically before delivery. Failed deliveries release the slot.
 */
export async function processSendQueue(env, db, { now = new Date(), maxBatch = DAILY_SEND_LIMIT, organizationId = null } = {}) {
  const status = outreachSendingStatus(env);
  if (!status.enabled && status.provider !== "capture") return { processed: 0, sent: 0, failed: 0, skipped: 0, remainingToday: await remainingDailySends(db, utcDay(now)), reason: "outreach_sending_disabled" };
  const remaining = await remainingDailySends(db, utcDay(now));
  if (remaining <= 0) return { processed: 0, sent: 0, failed: 0, skipped: 0, remainingToday: 0, reason: "daily_limit_reached" };

  const batchLimit = Math.min(Math.max(1, Number(maxBatch) || DAILY_SEND_LIMIT), remaining);
  const params = [now.toISOString()];
  let orgFilter = "";
  if (organizationId) {
    orgFilter = " AND organization_id = ?";
    params.push(organizationId);
  }
  params.push(batchLimit);
  const due = await db.prepare(
    `SELECT * FROM send_queue WHERE status = 'queued' AND next_attempt_at <= ?${orgFilter} ORDER BY created_at ASC LIMIT ?`
  ).bind(...params).all();
  const rows = due?.results ?? [];

  let sent = 0, failed = 0, skipped = 0;
  const perDomainLast = new Map();
  const allowlist = parseTestAllowlist(env.OUTREACH_TEST_RECIPIENTS);
  const nowIso = now.toISOString();

  for (const row of rows) {
    // Atomic claim prevents two overlapping schedulers/requests from sending the same row.
    const claim = await db.prepare("UPDATE send_queue SET status = 'sending' WHERE id = ? AND status = 'queued'").bind(row.id).run();
    if (Number(claim?.meta?.changes ?? 0) !== 1) { skipped += 1; continue; }

    if (await isSuppressed(db, row.organization_id, row.to_email)) {
      await db.prepare("UPDATE send_queue SET status = 'suppressed', error = 'suppressed' WHERE id = ?").bind(row.id).run();
      skipped += 1;
      continue;
    }

    if (allowlist.length > 0 && !allowlist.includes(String(row.to_email).toLowerCase())) {
      await db.prepare("UPDATE send_queue SET status = 'held_allowlist', error = 'recipient_not_in_test_allowlist' WHERE id = ?").bind(row.id).run();
      skipped += 1;
      continue;
    }

    const domain = String(row.to_email).split("@")[1] || "";
    const last = perDomainLast.get(domain);
    if (last && now.getTime() - last < PER_DOMAIN_MIN_INTERVAL_MS) {
      await db.prepare("UPDATE send_queue SET status = 'queued', next_attempt_at = ? WHERE id = ?")
        .bind(new Date(now.getTime() + PER_DOMAIN_MIN_INTERVAL_MS).toISOString(), row.id).run();
      skipped += 1;
      continue;
    }

    if (!(await reserveDailySend(db, now))) {
      await db.prepare("UPDATE send_queue SET status = 'queued' WHERE id = ?").bind(row.id).run();
      skipped += 1;
      break;
    }

    const result = await deliverViaProvider(env, status, row);
    if (result.delivered) {
      await db.prepare("UPDATE send_queue SET status = 'sent', sent_at = ?, provider_message_id = ?, attempts = attempts + 1, error = NULL WHERE id = ?")
        .bind(nowIso, result.messageId, row.id).run();
      perDomainLast.set(domain, now.getTime());
      sent += 1;
    } else {
      await releaseDailySend(db, now);
      const attempts = (Number(row.attempts) || 0) + 1;
      const terminal = attempts >= 5;
      await db.prepare("UPDATE send_queue SET status = ?, attempts = ?, next_attempt_at = ?, error = ? WHERE id = ?")
        .bind(terminal ? "failed" : "queued", attempts, nextAttemptAt(attempts, now), result.reason, row.id).run();
      failed += 1;
    }
  }

  return { processed: rows.length, sent, failed, skipped, mode: status.mode, remainingToday: await remainingDailySends(db, utcDay(now)), reason: "ok" };
}
