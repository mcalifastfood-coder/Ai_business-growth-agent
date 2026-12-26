import { ApiError } from "./http.js";
import { readPlatformFlags, getOrgSettings } from "./store.js";
import { isProviderHealthy, isProviderBounceOverLimit, getProviderHealth } from "./provider-health.js";
import { normalizeEmail } from "./http.js";

// In-memory cache of the last successful TurboSMTP health check. A transient
// failure of the health endpoint does not immediately block the queue; the
// last known good result is reused for up to 10 minutes.
const HEALTH_CHECK_CACHE = new Map();
const HEALTH_CHECK_CACHE_TTL_MS = 10 * 60 * 1000;

/**
 * Central safety gate for every sending path.
 *
 * Returns { allowed: boolean, reason: string | null, checks: object }.
 * Never throws. Callers decide whether to throw or skip.
 *
 * Fail-closed: any error reading platform controls, org settings, provider
 * health, limits, suppression, or contact eligibility blocks sending.
 */
export async function evaluateSafetyGate(env, db, options = {}) {
  const blocked = (reason, status = { mode: "disabled", provider: "none", enabled: false }) =>
    ({ allowed: false, reason, mode: status.mode, provider: status.provider });

  // Platform controls (fail closed).
  let flags;
  try { flags = await readPlatformFlags(env); } catch { flags = null; }
  if (!flags?.available) return blocked("platform_controls_unavailable");
  if (flags.outreachPaused) return blocked("outreach_paused");
  if (flags.jobsPaused && options.jobsMatter !== false) return blocked("jobs_paused");

  // Provider configuration.
  let status = { mode: "disabled", provider: "none", enabled: false };
  try {
    const { outreachSendingStatus } = await import("./sending-engine.js");
    status = outreachSendingStatus(env);
  } catch { status = { mode: "disabled", provider: "none", enabled: false }; }
  const capture = status.provider === "capture";
  if (status.mode === "disabled") return blocked("email_not_configured", status);
  if (!status.enabled && !capture && !options.allowDisabled) return blocked("outreach_sending_disabled", status);

  // Provider health (fail closed on error or empty list).
  if (db && !capture) {
    let healthy = false;
    try {
      const { sendingProviderCandidates } = await import("./sending-engine.js");
      const candidates = sendingProviderCandidates(env);
      if (candidates.length > 0) {
        for (const pid of candidates) {
          const h = await isProviderHealthy(db, pid, env);
          const bounceOver = await isProviderBounceOverLimit(db, env, pid);
          let connected = false;
          const nowMs = Date.now();
          const cached = HEALTH_CHECK_CACHE.get(pid);
          if (cached && nowMs - cached.at < HEALTH_CHECK_CACHE_TTL_MS) {
            connected = cached.ok;
          } else {
            // Live check (best effort). A transient failure must not block
            // the queue when the provider is known healthy in shared state.
            let liveOk = false;
            let liveThrew = false;
            try {
              const { checkProviderConnection } = await import("./email-providers/index.js");
              const result = await checkProviderConnection(env, pid);
              liveOk = Boolean(result?.ok);
            } catch {
              liveThrew = true;
            }
            if (liveOk) {
              connected = true;
              HEALTH_CHECK_CACHE.set(pid, { ok: true, at: nowMs });
            } else if (cached && cached.ok && nowMs - cached.at < HEALTH_CHECK_CACHE_TTL_MS) {
              // Reuse the last known good result if it is still fresh.
              connected = true;
            } else {
              // Fall back to shared DB health status: if the provider is
              // marked healthy there, a transient live-check failure (or a
              // stale cache) must not block sending.
              try {
                const h = await getProviderHealth(db, pid);
                if (h && h.status === "healthy") {
                  connected = true;
                  HEALTH_CHECK_CACHE.set(pid, { ok: true, at: nowMs });
                } else {
                  connected = false;
                }
              } catch {
                connected = false;
              }
            }
          }
          if (h && !bounceOver && connected) { healthy = true; break; }
        }
      }
    } catch { healthy = false; }
    if (!healthy) return blocked("no_healthy_provider", status);
  }

  // Organization-level checks (fail closed).
  if (options.organizationId) {
    if (!db) return blocked("database_unavailable", status);
    let settings;
    try { settings = await getOrgSettings(db, options.organizationId); }
    catch { return blocked("org_settings_unavailable", status); }
    if (Number(settings?.automation_paused) === 1) return blocked("workspace_paused", status);
    if (Number(settings?.panic_stopped) === 1) return blocked("panic_stopped", status);
    if (options.requireAutoSend && Number(settings?.auto_send_enabled) !== 1) {
      let allowlist = [];
      try { const { parseTestAllowlist } = await import("./sending-engine.js"); allowlist = parseTestAllowlist(env?.OUTREACH_TEST_RECIPIENTS); } catch { allowlist = []; }
      if (allowlist.length === 0) return blocked("auto_send_not_approved", status);
    }
  }

  // Recipient-level checks.
  const recipient = options.recipientEmail ? normalizeEmail(options.recipientEmail) : null;
  if (recipient) {
    let recipientAllowed = true;
    try { const { isRecipientAllowed } = await import("./sending-engine.js"); recipientAllowed = isRecipientAllowed(env, recipient); } catch { recipientAllowed = false; }
    if (!recipientAllowed) return blocked("recipient_not_allowed", status);

    if (db && options.organizationId) {
      let suppressed = false;
      try { const { isSuppressed } = await import("./sending-engine.js"); suppressed = await isSuppressed(db, options.organizationId, recipient); }
      catch { return blocked("suppression_check_failed", status); }
      if (suppressed) return blocked("contact_suppressed", status);

      let elig;
      try { elig = await checkContactEligibility(db, options.organizationId, recipient); }
      catch { return blocked("contact_eligibility_check_failed", status); }
      if (!elig?.allowed) return blocked(elig?.reason || "contact_not_eligible", status);
    }
  }

  // Daily cap (global). Fail closed on error.
  if (db && options.checkDailyCap) {
    let remaining = 0;
    try {
      const { remainingDailySends, combinedDailySendLimit } = await import("./sending-engine.js");
      const limit = combinedDailySendLimit(env);
      remaining = await remainingDailySends(db, undefined, limit);
    } catch { return blocked("daily_limit_check_failed", status); }
    if (!(remaining > 0)) return blocked("daily_limit_reached", status);
  }

  return { allowed: true, reason: null, mode: status.mode, provider: status.provider };
}

export async function assertSafetyGate(env, db, options = {}) {
  const result = await evaluateSafetyGate(env, db, options);
  if (result.allowed) return result;
  const code = result.reason || "sending_blocked";
  throw new ApiError(409, code, `Sending blocked by safety gate: ${code}.`);
}

export async function isSendingSafe(env, db, options = {}) {
  const r = await evaluateSafetyGate(env, db, options);
  return r.allowed;
}

/**
 * Contact eligibility check: lawful basis (contact_permitted), actual email
 * verification status, bounces/complaints/unsubscribe/blocks.
 * Returns { allowed, reason }.
 */
export async function checkContactEligibility(db, organizationId, email) {
  // Unwrap env objects for compatibility.
  if (db && db.DB && !db.prepare) { db = db.DB; }
  const normalized = normalizeEmail(email);
  if (!normalized) return { allowed: false, reason: "invalid_email" };
  if (!db || !organizationId) return { allowed: false, reason: "missing_context" };
  // Suppression (unsubscribe/blocks/bounces/complaints) - fail closed on error.
  try {
    const { isSuppressed } = await import("./sending-engine.js");
    if (await isSuppressed(db, organizationId, normalized)) {
      return { allowed: false, reason: "contact_suppressed" };
    }
  } catch {
    return { allowed: false, reason: "suppression_check_failed" };
  }
  // Lawful basis: a real prospect record is required, with contact_permitted,
  // a lawful_basis, a non-blocked status, and a verified email. Missing
  // verification data is NOT treated as valid.
  try {
    const row = await db.prepare(
      "SELECT contact_permitted, status, lawful_basis, email_verification_status FROM prospects WHERE organization_id = ? AND lower(email) = ? LIMIT 1"
    ).bind(organizationId, normalized).first();
    if (!row) return { allowed: false, reason: "prospect_missing" };
    if (Number(row.contact_permitted) !== 1) return { allowed: false, reason: "contact_not_permitted" };
    if (row.status === "suppressed" || row.status === "bounced" || row.status === "complained") {
      return { allowed: false, reason: "contact_blocked" };
    }
    if (!row.lawful_basis || /research only|contact not yet permitted|not permitted/i.test(String(row.lawful_basis))) {
      return { allowed: false, reason: "lawful_basis_missing" };
    }
    if (row.email_verification_status !== "valid") {
      return { allowed: false, reason: "email_not_verified" };
    }
    // discovered_prospects verification, if tracked, must also be valid.
    // Any read error here blocks sending (fail closed).
    try {
      const vrow = await db.prepare(
        "SELECT email_verified, email_verification_status FROM discovered_prospects WHERE organization_id = ? AND lower(published_email) = ? LIMIT 1"
      ).bind(organizationId, normalized).first();
      if (vrow) {
        if (Number(vrow.email_verified) === 0) return { allowed: false, reason: "email_not_verified" };
        if (vrow.email_verification_status && vrow.email_verification_status !== "valid") {
          return { allowed: false, reason: "email_not_verified" };
        }
      }
    } catch {
      return { allowed: false, reason: "eligibility_table_unavailable" };
    }
  } catch {
    return { allowed: false, reason: "contact_lookup_failed" };
  }
  // Bounces/complaints/unsubscribe/blocks via prospect_activities. Fail closed on error.
  try {
    const r = await db.prepare(
      "SELECT type FROM prospect_activities WHERE organization_id = ? AND (lower(detail) = ? OR lower(metadata_json) LIKE ?) AND type IN ('bounce','complaint','opt_out','unsubscribe','block') LIMIT 1"
    ).bind(organizationId, normalized, `%${normalized}%`).first();
    if (r) return { allowed: false, reason: "contact_blocked" };
  } catch {
    return { allowed: false, reason: "eligibility_table_unavailable" };
  }
  // Inbound bounces/complaints. Fail closed on error.
  try {
    const r = await db.prepare(
      "SELECT event_type FROM inbound_emails WHERE organization_id = ? AND (lower(from_email) = ? OR lower(to_email) = ?) AND event_type IN ('bounce','complaint') LIMIT 1"
    ).bind(organizationId, normalized, normalized).first();
    if (r) return { allowed: false, reason: "contact_blocked" };
  } catch {
    return { allowed: false, reason: "eligibility_table_unavailable" };
  }
  return { allowed: true, reason: null };
}

export const isContactEligible = async (db, organizationId, email) => (await checkContactEligibility(db, organizationId, email)).allowed;

export default {
  evaluateSafetyGate,
  assertSafetyGate,
  isSendingSafe,
  checkContactEligibility,
  isContactEligible
};
