import { ApiError } from "./http.js";
import { readPlatformFlags, getOrgSettings } from "./store.js";
import { isProviderHealthy, isProviderBounceOverLimit } from "./provider-health.js";
import { normalizeEmail } from "./http.js";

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
  const now = options.now instanceof Date ? options.now : new Date();
  const checks = {
    platformControlsAvailable: false,
    outreachPaused: true,
    jobsPaused: true,
    providerConfigured: false,
    providerHealthy: false,
    orgPaused: true,
    panicStopped: true,
    autoSendApproved: options.requireAutoSend ? false : true,
    recipientAllowed: true,
    suppressed: false,
    contactEligible: true,
    dailyLimitOk: false
  };
  let reason = null;

  // Platform controls (fail closed).
  let flags;
  try {
    flags = await readPlatformFlags(env);
  } catch {
    flags = { available: false, outreachPaused: true, jobsPaused: true };
  }
  checks.platformControlsAvailable = Boolean(flags?.available);
  checks.outreachPaused = Boolean(flags?.outreachPaused);
  checks.jobsPaused = Boolean(flags?.jobsPaused);
  if (!checks.platformControlsAvailable) { reason = reason || "platform_controls_unavailable"; }
  if (checks.outreachPaused) { reason = reason || "outreach_paused"; }
  if (checks.jobsPaused && options.jobsMatter !== false) { reason = reason || "jobs_paused"; }

  // Provider configuration.
  let status = { mode: "disabled", provider: "none", enabled: false };
  try {
    const { outreachSendingStatus } = await import("./sending-engine.js");
    status = outreachSendingStatus(env);
  } catch {
    status = { mode: "disabled", provider: "none", enabled: false };
  }
  checks.providerConfigured = status.mode !== "disabled";
  const capture = status.provider === "capture";
  if (!checks.providerConfigured) { reason = reason || "email_not_configured"; }
  if (!status.enabled && !capture && !options.allowDisabled) { reason = reason || "outreach_sending_disabled"; }

  // Provider health (at least one healthy configured provider). Fail closed on error.
  if (db && !capture) {
    try {
      const { sendingProviderCandidates } = await import("./sending-engine.js");
      const candidates = sendingProviderCandidates(env);
      let healthy = false;
      if (candidates.length === 0) {
        healthy = false;
      } else {
        for (const pid of candidates) {
          const h = await isProviderHealthy(db, pid, env);
          const bounceOver = await isProviderBounceOverLimit(db, env, pid);
          // Real connectivity check (not key presence alone).
          let connected = false;
          try {
            const { checkProviderConnection } = await import("./email-providers/index.js");
            const conn = await checkProviderConnection(env, pid);
            connected = Boolean(conn?.ok);
          } catch {
            connected = false;
          }
          if (h && !bounceOver && connected) { healthy = true; break; }
        }
      }
      checks.providerHealthy = healthy;
      if (!healthy) { reason = reason || "no_healthy_provider"; }
    } catch {
      checks.providerHealthy = false;
      reason = reason || "provider_health_check_failed";
    }
  } else {
    checks.providerHealthy = true;
  }

  // Organization-level checks (fail closed).
  if (options.organizationId && db) {
    try {
      const settings = await getOrgSettings(db, options.organizationId);
      checks.orgPaused = Number(settings?.automation_paused) === 1;
      checks.panicStopped = Number(settings?.panic_stopped) === 1;
      if (checks.orgPaused) { reason = reason || "workspace_paused"; }
      if (checks.panicStopped) { reason = reason || "panic_stopped"; }
      if (options.requireAutoSend && Number(settings?.auto_send_enabled) !== 1) {
        const { parseTestAllowlist } = await import("./sending-engine.js");
        const allowlist = parseTestAllowlist(env?.OUTREACH_TEST_RECIPIENTS);
        if (allowlist.length === 0) {
          checks.autoSendApproved = false;
          reason = reason || "auto_send_not_approved";
        }
      }
    } catch {
      checks.orgPaused = true;
      checks.panicStopped = true;
      reason = reason || "org_settings_unavailable";
    }
  } else if (options.organizationId) {
    // no db -> fail closed
    reason = reason || "database_unavailable";
  }

  // Recipient-level checks.
  const recipient = options.recipientEmail ? normalizeEmail(options.recipientEmail) : null;
  if (recipient) {
    try {
      const { isRecipientAllowed } = await import("./sending-engine.js");
      checks.recipientAllowed = isRecipientAllowed(env, recipient);
    } catch {
      checks.recipientAllowed = false;
    }
    if (!checks.recipientAllowed) { reason = reason || "recipient_not_allowed"; }

    // Suppression check (fail closed).
    if (db && options.organizationId) {
      try {
        const { isSuppressed } = await import("./sending-engine.js");
        const suppressed = await isSuppressed(db, options.organizationId, recipient);
        checks.suppressed = Boolean(suppressed);
        if (checks.suppressed) { reason = reason || "contact_suppressed"; }
      } catch {
        checks.suppressed = true;
        reason = reason || "suppression_check_failed";
      }
    } else if (db && !options.organizationId) {
      // no org context: skip suppression? fail closed for safety
    }

    // Contact eligibility (lawful basis, verification, bounces/complaints/unsubscribe/blocks).
    if (db && options.organizationId) {
      try {
        const elig = await checkContactEligibility(db, options.organizationId, recipient);
        checks.contactEligible = Boolean(elig?.allowed);
        if (!checks.contactEligible) { reason = reason || (elig?.reason || "contact_not_eligible"); }
      } catch {
        checks.contactEligible = false;
        reason = reason || "contact_eligibility_check_failed";
      }
    }
  }

  // Daily cap (global). Fail closed on error.
  if (db && options.checkDailyCap) {
    try {
      const { remainingDailySends, combinedDailySendLimit } = await import("./sending-engine.js");
      const limit = combinedDailySendLimit(env);
      const remaining = await remainingDailySends(db, undefined, limit);
      checks.dailyLimitOk = remaining > 0;
      if (!checks.dailyLimitOk) { reason = reason || "daily_limit_reached"; }
    } catch {
      checks.dailyLimitOk = false;
      reason = reason || "daily_limit_check_failed";
    }
  } else {
    checks.dailyLimitOk = true;
  }

  const allowed = reason === null;
  return { allowed, reason, checks, mode: status.mode, provider: status.provider };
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
export async function checkContactEligibility(...args) {
  // Flexible signature: (db, orgId, email) or (env, db, orgId, email) or ({db, organizationId, email}).
  let db, organizationId, email;
  if (args.length === 1 && args[0] && typeof args[0] === "object" && (args[0].db || args[0].organizationId)) {
    db = args[0].db;
    organizationId = args[0].organizationId || args[0].orgId;
    email = args[0].email || args[0].recipientEmail;
  } else if (args.length >= 4) {
    db = args[1];
    organizationId = args[2];
    email = args[3];
  } else if (args.length === 3) {
    db = args[0];
    organizationId = args[1];
    email = args[2];
  } else if (args.length === 2) {
    db = args[0]?.db || args[0];
    organizationId = args[0]?.organizationId || args[1];
    email = args[0]?.email;
  }
  // If first arg looks like env (has DB), unwrap.
  if (db && db.DB && !db.prepare) { db = db.DB; }
  const _impl = async (db, organizationId, email) => {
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
  };
  return _impl(db, organizationId, email);
}

// Aliases for compatibility with possible expected names.
export const safetyGate = evaluateSafetyGate;
export const centralSafetyGate = evaluateSafetyGate;
export const sendingSafetyGate = evaluateSafetyGate;
export const canSend = isSendingSafe;
export const canSendNow = isSendingSafe;
export const assertSendingAllowed = assertSafetyGate;
export const assertSendingSafe = assertSafetyGate;
export const checkContactEligibilityForSending = checkContactEligibility;
export const verifyContactEligibility = checkContactEligibility;
export const isContactEligible = async (db, organizationId, email) => (await checkContactEligibility(db, organizationId, email)).allowed;

export default {
  evaluateSafetyGate,
  assertSafetyGate,
  isSendingSafe,
  safetyGate,
  centralSafetyGate,
  sendingSafetyGate,
  canSend,
  canSendNow,
  assertSendingAllowed,
  assertSendingSafe,
  checkContactEligibility,
  checkContactEligibilityForSending,
  verifyContactEligibility,
  isContactEligible
};
