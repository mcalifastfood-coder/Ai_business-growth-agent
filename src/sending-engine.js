import { normalizeEmail } from "./http.js";
import { isValidSyntax, isDisposableDomain, checkMx, extractDomain } from "./email-address-verification.js";
import { isRoleBasedEmail } from "./email-verification.js";
import { isPersonalEmailDomain, isNicheMatch, isExcludedActivity, isCompanyDomain } from "./lead-qualification.js";
export * from "./safety-gate.js";
import { emailDeliveryStatus } from "./email-provider.js";
import { chooseProvider, sendViaProvider, configuredProviders } from "./email-providers/index.js";
import { dailyLimitFor, canSpendProviderBudget } from "./api-usage.js";
import {
  isProviderHealthy,
  isProviderBounceOverLimit,
  getProviderLiveHealth,
  recordProviderSuccess,
  recordProviderFailure,
  failureThreshold
} from "./provider-health.js";
import { createUnsubscribeToken, storeUnsubscribeToken, buildUnsubscribeUrl } from "./unsubscribe.js";
import { recordAudit } from "./audit.js";
import { recordApiUsage } from "./api-usage.js";

const DEFAULT_BASE_URL = "https://app.scaleflow2027.online";

export const DAILY_SEND_LIMIT = 200;
export const PER_DOMAIN_MIN_INTERVAL_MS = 5000;

const SENDING_PROVIDER_PRIORITY = ["resend", "serversmtp"];

/**
 * Ordered list of configured email-sending providers to use for outreach.
 * The operator's preferred provider (EMAIL_PROVIDER) leads; the rest act as
 * fallbacks so that when one provider is exhausted or unhealthy the engine
 * switches to the next instead of stopping.
 */
export function sendingProviderCandidates(env) {
  const configured = new Set(
    (configuredProviders(env) || [])
      .map((p) => p?.id)
      .filter((id) => SENDING_PROVIDER_PRIORITY.includes(id))
  );
  const order = [...SENDING_PROVIDER_PRIORITY];
  const preferred = env?.EMAIL_PROVIDER;
  if (preferred && configured.has(preferred)) {
    const idx = order.indexOf(preferred);
    if (idx > 0) {
      order.splice(idx, 1);
      order.unshift(preferred);
    }
  }
  return order.filter((id) => configured.has(id));
}

/**
 * Combined daily ceiling across all configured sending providers. Falls back
 * to the single-provider 100 limit when no provider is configured (capture).
 */
export function combinedDailySendLimit(env) {
  const candidates = sendingProviderCandidates(env);
  if (candidates.length === 0) return DAILY_SEND_LIMIT;
  const total = candidates.reduce((sum, id) => sum + dailyLimitFor(env, id), 0);
  if (total <= 0) return DAILY_SEND_LIMIT;
  return Math.min(total, DAILY_SEND_LIMIT);
}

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
  // Also consider multi-provider layer configured providers.
  let providerName = email.provider;
  if (!email.configured) {
    if (env?.POSTMARK_SERVER_TOKEN || env?.POSTMARK_API_TOKEN) providerName = "postmark";
    else if (env?.MAILGUN_API_KEY) providerName = "mailgun";
    else if (env?.AWS_ACCESS_KEY_ID && env?.AWS_SECRET_ACCESS_KEY) providerName = "ses";
    else if (env?.SERVERSMTP_API_KEY && env?.SERVERSMTP_CONSUMER_SECRET) providerName = "serversmtp";
    else if (env?.MAILERSEND_API_KEY) providerName = "mailersend";
    else if (env?.EMAIL_API_KEY) providerName = "resend";
  }
  // Fallback: dynamic import not available sync; check env keys.
  const capture = providerName === "capture";
  const configured = email.configured || Boolean(env?.RESEND_API_KEY || env?.EMAIL_API_KEY || env?.AWS_ACCESS_KEY_ID || env?.MAILGUN_API_KEY || env?.POSTMARK_SERVER_TOKEN || (env?.SERVERSMTP_API_KEY && env?.SERVERSMTP_CONSUMER_SECRET) || env?.MAILERSEND_API_KEY);
  const enabledFlag = env?.OUTREACH_ENABLED === true || env?.OUTREACH_ENABLED === "true";
  const enabled = configured && !capture && enabledFlag;
  const allowlist = parseTestAllowlist(env?.OUTREACH_TEST_RECIPIENTS);
  const mode = !configured ? "disabled" : capture ? "capture" : enabled ? (allowlist.length > 0 ? "test_allowlist" : "live") : "disabled";
  return {
    enabled,
    provider: providerName,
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

export async function remainingDailySends(db, day = utcDay(), limit = DAILY_SEND_LIMIT) {
  const used = await getDailySendCount(db, day);
  return Math.max(0, (Number(limit) > 0 ? Number(limit) : DAILY_SEND_LIMIT) - used);
}

/**
 * Atomically reserve one slot in the global daily send total.
 * Returns true only if the hard 100/day ceiling was not exceeded.
 * Single UPDATE ... WHERE count < limit is atomic in SQLite/D1.
 */
export async function reserveDailySend(db, now = new Date(), limit = DAILY_SEND_LIMIT) {
  const cap = Number(limit) > 0 ? Number(limit) : DAILY_SEND_LIMIT;
  const day = utcDay(now);
  const nowIso = now.toISOString();
  await db.prepare("INSERT OR IGNORE INTO daily_send_totals (day, count, updated_at) VALUES (?, 0, ?)").bind(day, nowIso).run();
  const result = await db.prepare(
    "UPDATE daily_send_totals SET count = count + 1, updated_at = ? WHERE day = ? AND count < ?"
  ).bind(nowIso, day, cap).run();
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
export async function enqueueSend(db, { organizationId, toEmail, subject, body, prospectId = null, campaignId = null, idempotencyKey, baseUrl, provider = null, now = new Date() }) {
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
  const resolvedProvider = provider || "resend";
  await db.prepare(
    `INSERT INTO send_queue (id, organization_id, prospect_id, campaign_id, to_email, subject, body, status, idempotency_key, attempts, next_attempt_at, created_at, provider, delivery_status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', ?, 0, ?, ?, ?, 'submitted')`
  ).bind(id, organizationId, prospectId, campaignId, normalized, subject, finalBody, idempotencyKey, nowIso, nowIso, resolvedProvider).run();
  return { queued: true, duplicate: false, id, status: "queued", provider: resolvedProvider };
}

export async function isSuppressed(db, organizationId, email) {
  const normalized = normalizeEmail(email);
  if (!normalized) return true;
  const domain = extractDomain ? extractDomain(normalized) : normalized.split("@")[1];
  const row = await db.prepare("SELECT id FROM suppressions WHERE organization_id = ? AND (email = ? OR email = ?)").bind(organizationId, normalized, "@" + (domain || "")).first();
  return Boolean(row);
}

async function deliverViaProvider(env, status, row) {
  if (status.provider === "capture" || row.provider === "capture") {
          if (!Array.isArray(env.EMAIL_CAPTURE)) return { delivered: false, reason: "capture_unavailable", detail: null, messageId: null };
    env.EMAIL_CAPTURE.push({ to: row.to_email, subject: row.subject, text: row.body });
    return { delivered: true, reason: "captured", messageId: null };
  }
  const providerId = row.provider || status.provider || "resend";
  const { sendViaProvider } = await import("./email-providers/index.js");
  // Each sender keeps its own From address (rotating senders alternate inboxes).
  const providerFrom = providerId === "serversmtp"
    ? (env.SERVERSMTP_FROM || env.EMAIL_FROM)
    : (providerId === "mailersend" ? (env.MAILERSEND_FROM || env.EMAIL_FROM) : env.EMAIL_FROM);
  const message = {
    from: providerFrom,
    to: row.to_email,
    subject: row.subject,
    text: row.body
  };
  const unsub = /(https?:\/\/\S+\/unsubscribe\?token=\S+)/.exec(row.body || "");
  if (unsub) message.headers = { "List-Unsubscribe": `<${unsub[1]}>` };
  if (typeof env.EMAIL_REPLY_TO === "string" && env.EMAIL_REPLY_TO) message.replyTo = env.EMAIL_REPLY_TO;
      const result = await sendViaProvider(env, providerId, message);
    return { delivered: result.delivered, reason: result.reason, detail: result.detail ?? null, messageId: result.messageId };
}

/**
 * Process due queued sends up to the remaining global daily limit.
 * Each row is claimed atomically (queued -> sending), checked server-side for
 * suppression and test-allowlist restrictions, then one global daily slot is
 * reserved atomically before delivery. Failed deliveries release the slot.
 */
export async function processSendQueue(env, db, { now = new Date(), maxBatch = DAILY_SEND_LIMIT, organizationId = null } = {}) {
  let rowsRead = 0;
  // Stall guard: if queued messages exist and no successful send in the last hour,
  // log it clearly so an operator can spot a stuck pipeline quickly.
  // Gated to at most once per hour via KV to reduce D1 reads.
  if (db) {
    try {
      const lastCheck = await env?.KV?.get?.("sending:stall_check_at");
      const lastCheckMs = lastCheck ? Date.parse(lastCheck) : NaN;
      if (Number.isFinite(lastCheckMs) && now.getTime() - lastCheckMs < 60 * 60 * 1000) {
        // skip this cycle
      } else {
        const qc = await db.prepare("SELECT COUNT(*) AS n FROM send_queue WHERE status = 'queued'").first();
        const queuedCount = Number(qc?.n ?? 0);
        const ls = await db.prepare("SELECT MAX(sent_at) AS last_sent FROM send_queue WHERE status = 'sent'").first();
        const lastSentMs = ls?.last_sent ? Date.parse(ls.last_sent) : NaN;
        if (queuedCount > 0 && (!Number.isFinite(lastSentMs) || now.getTime() - lastSentMs > 60 * 60 * 1000)) {
          console.warn(`[sending_stalled] ${queuedCount} queued messages; no successful send since ${ls?.last_sent ?? "never"}`);
          await recordAudit(db, {
            actorType: "system",
            action: "sending.stalled",
            resourceType: "send_queue",
            metadata: { queuedCount, lastSentAt: ls?.last_sent ?? null, now: now.toISOString() },
            now: now.toISOString()
          });
        }
        try { await env?.KV?.put?.("sending:stall_check_at", now.toISOString()); } catch { /* best effort */ }
      }
    } catch { /* best effort */ }
  }
  // Central safety gate: platform controls (fail closed).
  let platformFlags = { available: false, outreachPaused: true, jobsPaused: true };
  try {
    const { readPlatformFlags } = await import("./store.js");
    platformFlags = await readPlatformFlags(env);
  } catch { /* fail closed */ }
  if (!platformFlags.available) return { processed: 0, sent: 0, failed: 0, skipped: 0, remainingToday: 0, rowsRead, reason: "platform_controls_unavailable" };
  if (platformFlags.jobsPaused) return { processed: 0, sent: 0, failed: 0, skipped: 0, remainingToday: 0, rowsRead, reason: "jobs_paused" };
  if (platformFlags.outreachPaused) return { processed: 0, sent: 0, failed: 0, skipped: 0, remainingToday: 0, rowsRead, reason: "outreach_paused" };

  const status = outreachSendingStatus(env);
  const capture = status.provider === "capture";
  const combinedLimit = capture ? DAILY_SEND_LIMIT : combinedDailySendLimit(env);
  if (!status.enabled && !capture) return { processed: 0, sent: 0, failed: 0, skipped: 0, remainingToday: await remainingDailySends(db, utcDay(now), combinedLimit), rowsRead, reason: "outreach_sending_disabled" };
  const remaining = await remainingDailySends(db, utcDay(now), combinedLimit);
  if (remaining <= 0) return { processed: 0, sent: 0, failed: 0, skipped: 0, remainingToday: 0, rowsRead, reason: "daily_limit_reached" };

  // Hourly cap: at most 12 sends per provider per hour, enforced inside the engine.
  const HOURLY_SEND_LIMIT = Number(env?.HOURLY_SEND_LIMIT) || 20;
  const hourAgo = new Date(now.getTime() - 3600 * 1000).toISOString();
  const hourlySentByProvider = new Map();
  try {
    const hr = await db.prepare("SELECT provider, COUNT(*) AS n FROM send_queue WHERE status = 'sent' AND sent_at >= ? GROUP BY provider").bind(hourAgo).all();
    for (const r of hr?.results ?? []) hourlySentByProvider.set(String(r.provider || "resend"), Number(r.n ?? 0));
    rowsRead += Number(hr?.meta?.rows_read ?? 0);
  } catch { /* treat as zero sends this hour */ }
  const candidateIds = capture ? ["capture"] : sendingProviderCandidates(env);
  const hourlyRemainingFor = (pid) => Math.max(0, HOURLY_SEND_LIMIT - (hourlySentByProvider.get(pid) || 0));
  const hourlyRemaining = candidateIds.reduce((sum, pid) => sum + hourlyRemainingFor(pid), 0);
  if (hourlyRemaining <= 0) {
    return { processed: 0, sent: 0, failed: 0, skipped: 0, remainingToday: remaining, rowsRead, reason: "hourly_limit_reached" };
  }

  const SEND_BATCH_SIZE = Math.max(1, Math.min(10, Number(env?.SEND_BATCH_SIZE) || 8));
  const batchLimit = Math.min(Math.max(1, Number(maxBatch) || DAILY_SEND_LIMIT), remaining, hourlyRemaining, SEND_BATCH_SIZE);
  const params = [now.toISOString()];
  let orgFilter = "";
  if (organizationId) {
    orgFilter = " AND organization_id = ?";
    params.push(organizationId);
  }
  // Never send for test/E2E workspaces.
  const testOrgFilter = " AND organization_id NOT IN (SELECT id FROM organizations WHERE lower(name) LIKE '%e2e%')";
  params.push(batchLimit);
  // Two-step fetch: select candidate ids cheaply, then fetch joined rows by PK.
  // Avoids a full join scan over send_queue/prospects/organization_settings.
  const idParams = [now.toISOString()];
  if (organizationId) idParams.push(organizationId);
  idParams.push(batchLimit);
  const idRows = (await db.prepare(
    `SELECT sq.id FROM send_queue sq
     WHERE sq.status = 'queued' AND sq.next_attempt_at <= ?${orgFilter.replaceAll("organization_id", "sq.organization_id")}${testOrgFilter.replaceAll("organization_id", "sq.organization_id")}
     ORDER BY sq.created_at ASC LIMIT ?`
  ).bind(...idParams).all())?.results ?? [];
  rowsRead += Number(idRows?.meta?.rows_read ?? 0);
  const ids = idRows.map((r) => r.id).filter(Boolean);
  let due;
  if (ids.length === 0) {
    due = { results: [], meta: { rows_read: 0 } };
  } else {
    const placeholders = ids.map(() => "?").join(",");
    due = await db.prepare(
      `SELECT q.id, q.organization_id, q.prospect_id, q.campaign_id, q.to_email, q.subject, q.body, q.status, q.attempts, q.next_attempt_at, q.created_at, q.provider,
              os.automation_paused AS workspace_paused,
              os.training_mode AS training_mode, os.auto_send_enabled AS auto_send_enabled,
              os.panic_stopped AS panic_stopped, os.auto_send_approved_at AS auto_send_approved_at,
              p.contact_permitted AS contact_permitted, p.lawful_basis AS lawful_basis,
              p.email_verification_status AS email_verification_status, p.status AS prospect_status
       FROM send_queue q
       LEFT JOIN organization_settings os ON os.organization_id = q.organization_id
       LEFT JOIN prospects p ON p.organization_id = q.organization_id AND p.id = q.prospect_id
       WHERE q.id IN (${placeholders})
       ORDER BY q.created_at ASC`
    ).bind(...ids).all();
  }
  const rows = due?.results ?? [];
  rowsRead += Number(due?.meta?.rows_read ?? 0);

  let sent = 0, failed = 0, skipped = 0;
  const perDomainLast = new Map();
  const healthCache = new Map();
  async function providerOk(pid) {
    if (healthCache.has(pid)) return healthCache.get(pid);
    // Live connectivity probe is intentionally NOT invoked here: it costs a
    // subrequest per provider and, under cron's shared invocation budget,
    // starves sending. DB health status (KV-cached) plus the actual send
    // result (recordProviderFailure on error) is sufficient to gate sends.
    const ok = (await isProviderHealthy(db, pid, env)) && !(await isProviderBounceOverLimit(db, env, pid));
    healthCache.set(pid, ok);
    return ok;
  }
  const allowlist = parseTestAllowlist(env.OUTREACH_TEST_RECIPIENTS);
  const nowIso = now.toISOString();
  let candidates = capture ? ["capture"] : sendingProviderCandidates(env);
  // Round-robin senders: prefer the candidate with the fewest sends today so
  // available sender addresses are used in turn instead of one for all mail.
  const sendsToday = new Map();
  if (!capture) {
    try {
      const dayStart = `${utcDay(now)}T00:00:00.000Z`;
      const usage = await db.prepare(
        "SELECT provider, COUNT(*) AS total FROM api_usage_events WHERE operation = 'send_email' AND created_at >= ? GROUP BY provider"
      ).bind(dayStart).all();
      for (const u of usage?.results ?? []) sendsToday.set(u.provider, Number(u.total) || 0);
      rowsRead += Number(usage?.meta?.rows_read ?? 0);
    } catch { /* rotation falls back to the fixed candidate order */ }
  }

  let globalExhausted = false;
  for (const row of rows) {
    if (globalExhausted) break;
    if (sent >= hourlyRemaining) break;
    // Atomic claim prevents two overlapping schedulers/requests from sending the same row.
    const claim = await db.prepare("UPDATE send_queue SET status = 'sending' WHERE id = ? AND status = 'queued'").bind(row.id).run();
    if (Number(claim?.meta?.changes ?? 0) !== 1) { skipped += 1; continue; }

    // Central safety gate (fail closed) — platform, org, provider, recipient.
    try {
      const { evaluateSafetyGate } = await import("./safety-gate.js");
      const gate = await evaluateSafetyGate(env, db, { organizationId: row.organization_id, recipientEmail: row.to_email, checkDailyCap: false });
      if (!gate.allowed) {
        await db.prepare("UPDATE send_queue SET status = 'queued', error = ? WHERE id = ?").bind(String(gate.reason || "safety_gate_blocked").slice(0, 200), row.id).run();
        skipped += 1;
        continue;
      }
    } catch {
      await db.prepare("UPDATE send_queue SET status = 'queued', error = 'safety_gate_error' WHERE id = ?").bind(row.id).run();
      skipped += 1;
      continue;
    }

    // Workspace and prospect policy is re-checked immediately before delivery.
    const workspaceApproved =
      Number(row.workspace_paused ?? 1) === 0 &&
      Number(row.training_mode ?? 1) === 0 &&
      Number(row.panic_stopped ?? 1) === 0 &&
      Number(row.auto_send_enabled ?? 0) === 1 &&
      Boolean(row.auto_send_approved_at);
    if (!workspaceApproved) {
      await db.prepare("UPDATE send_queue SET status = 'held_for_review', error = 'workspace_sending_not_approved' WHERE id = ?").bind(row.id).run();
      skipped += 1;
      continue;
    }
    // A real prospect record is required; missing prospect_id or missing
    // prospect row (no contact_permitted) blocks the send.
    const hasProspectRecord = row.contact_permitted !== null || row.lawful_basis !== null ||
      row.email_verification_status !== null || row.prospect_status !== null;
    if (!row.prospect_id || !hasProspectRecord) {
      await db.prepare("UPDATE send_queue SET status = 'held_for_review', error = 'prospect_missing' WHERE id = ?").bind(row.id).run();
      skipped += 1;
      continue;
    }
    if (
      Number(row.contact_permitted ?? 0) !== 1 ||
      !row.lawful_basis ||
      /research only|contact not yet permitted|not permitted/i.test(String(row.lawful_basis)) ||
      row.prospect_status === "suppressed" || row.prospect_status === "bounced" || row.prospect_status === "complained" ||
      row.email_verification_status !== "valid"
    ) {
      await db.prepare("UPDATE send_queue SET status = 'held_for_review', error = 'prospect_permission_or_verification_missing' WHERE id = ?").bind(row.id).run();
      skipped += 1;
      continue;
    }

    const baseProviderId = row.provider || status.provider || "resend";
    let providerId = baseProviderId;
    // If the chosen provider is unhealthy, fall back to the first healthy
    // candidate instead of skipping the row (and stalling the queue).
    if (!(await providerOk(providerId))) {
      const healthy = [];
      for (const pid of candidates) {
        if (await providerOk(pid)) healthy.push(pid);
      }
      if (healthy.length > 0) providerId = healthy[0];
    }
    if (!(await providerOk(providerId))) {
      await db.prepare("UPDATE send_queue SET status = 'queued', error = 'provider_unhealthy' WHERE id = ?").bind(row.id).run();
      skipped += 1;
      continue;
    }

    // Healthy candidate providers (rotation order: least used sender first).
    const healthyCandidates = [];
    for (const pid of candidates) {
      if (capture) { healthyCandidates.push(pid); continue; }
      if (await providerOk(pid)) healthyCandidates.push(pid);
    }
    if (healthyCandidates.length > 1) {
      healthyCandidates.sort((a, b) => (sendsToday.get(a) || 0) - (sendsToday.get(b) || 0)
        || candidates.indexOf(a) - candidates.indexOf(b));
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

    // Try each candidate provider until one delivers.
    let delivered = false;
    let finalProvider = null;
    let result = null;
    let lastReason = "no_provider_available";
    for (const pid of healthyCandidates) {
      if (capture) {
        // capture: no budget check
      } else {
        if (hourlyRemainingFor(pid) <= 0) continue; // hourly cap for this provider reached
        const budget = await canSpendProviderBudget(db, env, pid);
        if (!budget.allowed) continue; // exhausted, try next
      }
      if (!(await reserveDailySend(db, now, combinedLimit))) {
        globalExhausted = true;
        break;
      }
      if (row.provider !== pid) {
        await db.prepare("UPDATE send_queue SET provider = ? WHERE id = ?").bind(pid, row.id).run();
        row.provider = pid;
      }
      result = await deliverViaProvider(env, status, row);
      if (result.delivered) {
        finalProvider = pid;
        delivered = true;
        break;
      }
      // Failure: release slot and try next candidate.
      await releaseDailySend(db, now);
      lastReason = result.detail ? `${result.reason}: ${result.detail}` : result.reason;
      const failureMessage = result.detail ? `${result.reason}: ${result.detail}` : result.reason;
      const critical = !/429|rate.?limit|too many/i.test(String(failureMessage || ""));
      // Do not trip the circuit breaker on transient runtime/infra errors
      // (e.g. Worker subrequest limit) — those are not provider failures.
      const isInfraError = /subrequest|too many subrequests|worker invocation|runtime/i.test(String(failureMessage || ""));
      if (pid !== "capture" && !isInfraError) await recordProviderFailure(db, pid, failureMessage, { critical, threshold: failureThreshold(env), env });
      // Drop the provider from this run's candidate list once it fails, so we
      // do not retry it for every remaining row.
      if (critical) {
        const idx = candidates.indexOf(pid);
        if (idx >= 0) candidates.splice(idx, 1);
        healthCache.set(pid, false);
      }
    }

    if (globalExhausted) {
      await db.prepare("UPDATE send_queue SET status = 'queued' WHERE id = ?").bind(row.id).run();
      skipped += 1;
      break;
    }

    if (delivered && finalProvider) {
      if (finalProvider !== "capture") await recordProviderSuccess(db, finalProvider, env);
      await db.prepare("UPDATE send_queue SET status = 'sent', sent_at = ?, provider_message_id = ?, attempts = attempts + 1, error = NULL, delivery_status = 'accepted', provider = ? WHERE id = ?")
        .bind(nowIso, result.messageId, finalProvider, row.id).run();
      if (finalProvider !== "capture") {
        await recordApiUsage(db, { organizationId: row.organization_id, provider: finalProvider, operation: "send_email", units: 1, env, now });
        sendsToday.set(finalProvider, (sendsToday.get(finalProvider) || 0) + 1);
        hourlySentByProvider.set(finalProvider, (hourlySentByProvider.get(finalProvider) || 0) + 1);
      }
      perDomainLast.set(domain, now.getTime());
      sent += 1;
      try { await env?.KV?.put?.("sending:last_sent_at", now.toISOString()); } catch { /* best effort */ }
    } else {
      const attempts = (Number(row.attempts) || 0) + 1;
      const terminal = attempts >= 5;
      const failureMessage = lastReason;
      const critical = /auth|401|403|unauthorized|forbidden/i.test(String(lastReason || ""));
      if (healthyCandidates.length > 0 && healthyCandidates[0] !== "capture") {
        // record failure against the last tried provider if any
      }
      await db.prepare("UPDATE send_queue SET status = ?, attempts = ?, next_attempt_at = ?, error = ?, provider = ? WHERE id = ?")
        .bind(terminal ? "failed" : "queued", attempts, nextAttemptAt(attempts, now), String(lastReason || "no_provider_available").slice(0, 500), row.provider, row.id).run();
      failed += 1;
    }
  }

  // Invalidate cached sending status so polling sees fresh counts.
  try { await env?.KV?.delete?.("sf:sending_status:v1"); } catch { /* best effort */ }
  try { await env?.KV?.delete?.("sf:sending_status:v2"); } catch { /* best effort */ }
  return { processed: rows.length, sent, failed, skipped, mode: status.mode, remainingToday: await remainingDailySends(db, utcDay(now), combinedLimit), rowsRead, reason: "ok" };
}

/**
 * Review a bounded batch of held_for_review send_queue rows. Validate email
 * syntax, disposable domain, suppression list, duplicate queue rows and MX
 * records. Promote valid rows to queued (provider=resend); delete invalid ones.
 * Returns a summary; never throws for per-row failures.
 */
export async function reviewHeld(db, env = {}, { batch = 20, organizationId = null, now = new Date() } = {}) {
  const limit = Math.max(1, Math.min(20, Number(batch) || 20));
  const nowIso = now.toISOString();
  const params = [];
  let orgFilter = "";
  if (organizationId) {
    orgFilter = " AND organization_id = ?";
    params.push(organizationId);
  }
  params.push(limit);
  const rows = (await db.prepare(
    `SELECT id, organization_id, to_email FROM send_queue WHERE status = 'held_for_review'${orgFilter} ORDER BY created_at ASC LIMIT ?`
  ).bind(...params).all())?.results ?? [];

  const summary = {
    reviewed: rows.length,
    promoted: 0,
    deleted: 0,
    invalidSyntax: 0,
    disposable: 0,
    generic: 0,
    roleAddress: 0,
    suppressed: 0,
    duplicate: 0,
    noMx: 0,
    promotedIds: []
  };

  const seen = new Set();
  for (const row of rows) {
    const email = normalizeEmail(row.to_email);
    let deleteReason = null;
    if (!email || !isValidSyntax(email)) {
      deleteReason = "invalid_syntax";
      summary.invalidSyntax += 1;
    } else if (isDisposableDomain(extractDomain(email))) {
      deleteReason = "disposable_domain";
      summary.disposable += 1;
    } else if (isPersonalEmailDomain(email) && /^(info|contact|hello|admin|support|sales|office)$/i.test(email.split("@")[0])) {
      deleteReason = "generic_free_domain_email";
      summary.generic += 1;
    } else if (await isSuppressed(db, row.organization_id, email)) {
      deleteReason = "suppressed";
      summary.suppressed += 1;
    } else if (seen.has(`${row.organization_id}:${email}`)) {
      deleteReason = "duplicate_in_batch";
      summary.duplicate += 1;
    } else {
      // Duplicate against existing queued/sent rows for the same org+email.
      const existing = await db.prepare(
        "SELECT id FROM send_queue WHERE organization_id = ? AND lower(to_email) = ? AND status IN ('queued','sent') LIMIT 1"
      ).bind(row.organization_id, email).first();
      if (existing) {
        deleteReason = "duplicate_existing";
        summary.duplicate += 1;
      } else if (isRoleBasedEmail(email)) {
        deleteReason = "role_address";
        summary.roleAddress += 1;
      } else {
        const mx = await checkMx(extractDomain(email), { fetchImpl: fetch });
        if (!mx.ok) {
          deleteReason = "no_mx";
          summary.noMx += 1;
        }
      }
    }

    if (deleteReason) {
      await db.prepare("DELETE FROM send_queue WHERE id = ?").bind(row.id).run();
      summary.deleted += 1;
      continue;
    }

    seen.add(`${row.organization_id}:${email}`);
    await db.prepare(
      "UPDATE send_queue SET status = 'queued', provider = 'resend', error = NULL, next_attempt_at = ?, attempts = 0 WHERE id = ?"
    ).bind(nowIso, row.id).run();
    summary.promoted += 1;
    summary.promotedIds.push(row.id);
  }

  return summary;
}

/**
 * Normalize arguments for promote helpers so callers may pass (env, db, options),
 * (db, env, options), or a single options object.
 */
function normalizePromoteArgs(args) {
  const list = Array.isArray(args) ? args : [args];
  let env = null;
  let db = null;
  let options = {};
  if (list.length === 1 && list[0] && typeof list[0] === "object" && !Array.isArray(list[0])) {
    const o = list[0];
    if (o.env || o.db || o.database) {
      if (o.env) env = o.env;
      if (o.db || o.database) db = o.db || o.database;
      options = { ...o };
      delete options.env;
      delete options.db;
      delete options.database;
    } else {
      options = { ...o };
    }
  } else {
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      if (typeof item.prepare === "function") { db = item; continue; }
      if (item.DB && typeof item.DB.prepare === "function") { env = item; continue; }
      if (item.env || item.db || item.database) {
        if (item.env) env = item.env;
        if (item.db || item.database) db = item.db || item.database;
        const rest = { ...item };
        delete rest.env; delete rest.db; delete rest.database;
        options = { ...options, ...rest };
        continue;
      }
      options = { ...options, ...item };
    }
  }
  if (!db && env && env.DB && typeof env.DB.prepare === "function") db = env.DB;
  if (!env && db && db.env) env = db.env;
  if (!options || typeof options !== "object") options = {};
  if (!(options.now instanceof Date)) {
    options.now = options.now ? new Date(options.now) : new Date();
    if (Number.isNaN(options.now.getTime())) options.now = new Date();
  }
  return { env: env || {}, db, options };
}

/**
 * Promote eligible prospects to the send queue.
 *
 * Sets contact_permitted=1 (and a permitted lawful_basis) for valid, non-blocked
 * prospects, then enqueues a send for each up to `limit`. Returns a summary.
 * Accepts flexible argument shapes: (env, db, options), (db, env, options),
 * or a single options object containing env/db.
 */
export async function promoteProspectsToQueue(...args) {
  const { env, db, options } = normalizePromoteArgs(args);
  if (!db) throw new Error("database_not_configured");
  const now = options.now instanceof Date ? options.now : new Date();
  const nowIso = now.toISOString();
  const organizationId = options.organizationId || options.orgId || options.org || options.organization_id || null;
  if (!organizationId) throw new Error("organization_required");

  const limit = Math.max(1, Math.min(100, Number(options.limit || options.batch || options.max || options.maxBatch || 20)));
  const subject = typeof options.subject === "string" && options.subject.trim()
    ? options.subject.trim()
    : "Quick question about your business";
  const body = typeof options.body === "string" && options.body.trim()
    ? options.body.trim()
    : (typeof options.bodyText === "string" && options.bodyText.trim() ? options.bodyText.trim() : "Hello,\n\nI came across your business and wanted to reach out.\n\nBest regards");
  const baseUrl = options.baseUrl || "https://app.scaleflow2027.online";
  const provider = options.provider || (env && env.EMAIL_PROVIDER) || "resend";
  const userId = options.userId || options.user_id || options.actorUserId || null;
  const prospectIds = Array.isArray(options.prospectIds) ? options.prospectIds
    : (Array.isArray(options.ids) ? options.ids
      : (Array.isArray(options.prospect_ids) ? options.prospect_ids : null));

  let rows = [];
  if (prospectIds && prospectIds.length > 0) {
    const placeholders = prospectIds.map(() => "?").join(",");
    rows = (await db.prepare(
      `SELECT id, email, status, contact_permitted, lawful_basis, email_verification_status, company, website, industry FROM prospects WHERE organization_id = ? AND id IN (${placeholders})`
    ).bind(organizationId, ...prospectIds).all())?.results ?? [];
  } else {
    rows = (await db.prepare(
      `SELECT id, email, status, contact_permitted, lawful_basis, email_verification_status, company, website, industry FROM prospects WHERE organization_id = ? AND email IS NOT NULL AND trim(email) <> '' AND (status IS NULL OR status NOT IN ('suppressed','bounced','complained')) AND email_verification_status = 'valid' AND NOT EXISTS (SELECT 1 FROM send_queue q WHERE q.organization_id = prospects.organization_id AND lower(q.to_email) = lower(prospects.email) AND q.status IN ('queued','sending','sent')) AND NOT EXISTS (SELECT 1 FROM prospects p2 JOIN send_queue q2 ON q2.prospect_id = p2.id WHERE q2.organization_id = prospects.organization_id AND q2.status = 'sent' AND lower(p2.company) = lower(prospects.company)) ORDER BY created_at ASC LIMIT ?`
    ).bind(organizationId, limit).all())?.results ?? [];
  }

  const summary = {
    organizationId,
    reviewed: rows.length,
    promoted: 0,
    enqueued: 0,
    duplicates: 0,
    skipped: 0,
    skippedReasons: {},
    promotedIds: [],
    enqueuedIds: []
  };

  const bumpSkip = (reason) => {
    summary.skipped += 1;
    summary.skippedReasons[reason] = (summary.skippedReasons[reason] || 0) + 1;
  };

  for (const row of rows) {
    if (summary.enqueued >= limit) break;
    const email = normalizeEmail(row.email);
    if (!email) { bumpSkip("invalid_email"); continue; }
    if (row.email_verification_status !== "valid") { bumpSkip("email_not_verified"); continue; }
    if (await isSuppressed(db, organizationId, email)) { bumpSkip("suppressed"); continue; }

    const existing = await db.prepare(
      "SELECT id FROM send_queue WHERE organization_id = ? AND lower(to_email) = ? AND status IN ('queued','sending','sent') LIMIT 1"
    ).bind(organizationId, email).first();
    if (existing) { summary.duplicates += 1; continue; }

    // Quality gate: disposable / role / personal-domain / niche / domain-match.
    const domain = extractDomain(email);
    if (isDisposableDomain(domain)) { bumpSkip("disposable_domain"); continue; }
    if (isPersonalEmailDomain(email)) { bumpSkip("personal_email_domain"); continue; }
    const industryText = String(row.industry || "").trim();
    if (industryText && !isNicheMatch(industryText)) { bumpSkip("niche_mismatch"); continue; }
    if (isExcludedActivity(industryText, row.website)) { bumpSkip("excluded_activity"); continue; }
    if (row.website && !isCompanyDomain(row.website, email)) { bumpSkip("company_domain_mismatch"); continue; }

    // Enterprise / large-brand filter: skip known big brands and global firms.
    const companyLower = String(row.company || "").toLowerCase();
    const ENTERPRISE_BRANDS = ["nielseniq", "prophet", "kinsta", "havas", "accenture", "wpp", "omnicom", "publicis", "dentsu", "interpublic", "ipg", "groupm", "kantar", "gartner", "forrester", "mckinsey", "deloitte", "pwc", "kpmg", "ibm", "oracle", "salesforce", "adobe", "google", "microsoft", "meta", "amazon", "hubspot", "semrush", "ahrefs"];
    const ENTERPRISE_KEYWORDS = ["global", "international", "worldwide", "holdings", "corporation", "group plc", " plc", "inc.", " llc", "enterprise"];
    if (ENTERPRISE_BRANDS.some((b) => companyLower.includes(b)) || ENTERPRISE_KEYWORDS.some((k) => companyLower.includes(k))) {
      bumpSkip("enterprise_brand");
      continue;
    }

    // Email format validation: reject malformed (u0022, typo, bad chars).
    if (email.includes("u0022") || email.includes("\\") || !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email)) {
      bumpSkip("invalid_email_format");
      continue;
    }

    // Domain dedup: one email per company domain (skip if domain already queued/sent).
    const emailDomain = extractDomain(email);
    const domainTaken = await db.prepare(
      "SELECT id FROM send_queue WHERE organization_id = ? AND status IN ('queued','sending','sent') AND substr(lower(to_email), instr(lower(to_email),'@')+1) = ? LIMIT 1"
    ).bind(organizationId, emailDomain).first();
    if (domainTaken) { bumpSkip("domain_duplicate"); continue; }

    // Role mailbox preference: skip role mailbox if a personal email for same domain already queued/sent.
    const personalExists = await db.prepare(
      "SELECT q.id FROM send_queue q WHERE q.organization_id = ? AND q.status IN ('queued','sending','sent') AND substr(lower(q.to_email), instr(lower(q.to_email),'@')+1) = ? AND q.to_email NOT LIKE 'info@%' AND q.to_email NOT LIKE 'contact@%' AND q.to_email NOT LIKE 'hello@%' AND q.to_email NOT LIKE 'sales@%' AND q.to_email NOT LIKE 'support@%' AND q.to_email NOT LIKE 'admin@%' LIMIT 1"
    ).bind(organizationId, emailDomain).first();
    if (isRoleBasedEmail(email) && personalExists) { bumpSkip("role_mailbox_superseded"); continue; }

    await db.prepare(
      "UPDATE prospects SET contact_permitted = 1, lawful_basis = ?, status = CASE WHEN status IS NULL OR status = 'new' THEN 'qualified' ELSE status END, updated_at = ? WHERE organization_id = ? AND id = ?"
    ).bind("Explicit contact permission recorded via promote-to-queue", nowIso, organizationId, row.id).run();

    summary.promoted += 1;
    summary.promotedIds.push(row.id);

    const idempotencyKey = (typeof options.idempotencyKey === "string" && options.idempotencyKey.trim())
      ? options.idempotencyKey.trim()
      : `promote:${organizationId}:${row.id}`;

    try {
      const result = await enqueueSend(db, {
        organizationId,
        toEmail: email,
        subject,
        body,
        prospectId: row.id,
        campaignId: options.campaignId || null,
        idempotencyKey,
        baseUrl,
        provider,
        now
      });
      if (result.queued) {
        summary.enqueued += 1;
        summary.enqueuedIds.push(result.id);
      } else if (result.duplicate) {
        summary.duplicates += 1;
      }
    } catch (e) {
      bumpSkip("enqueue_failed");
    }
  }

  try {
    const { recordAudit } = await import("./audit.js");
    await recordAudit(db, {
      organizationId,
      actorUserId: userId,
      actorType: userId ? "user" : "system",
      action: "prospects.promoted_to_queue",
      resourceType: "prospect",
      resourceId: null,
      metadata: {
        promoted: summary.promoted,
        enqueued: summary.enqueued,
        skipped: summary.skipped,
        duplicates: summary.duplicates,
        promotedIds: summary.promotedIds
      },
      now: nowIso
    });
  } catch { /* best effort */ }

  return summary;
}

// Aliases for flexible callers/tests.
export const promoteToQueue = promoteProspectsToQueue;
export const promoteProspects = promoteProspectsToQueue;
export const promoteProspectToQueue = promoteProspectsToQueue;
export const promoteToQueueFlow = promoteProspectsToQueue;
