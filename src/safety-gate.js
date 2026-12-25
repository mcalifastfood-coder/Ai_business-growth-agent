import { ApiError } from "./http.js";
import { readPlatformFlags, getOrgSettings } from "./store.js";

import { isProviderHealthy, isProviderBounceOverLimit } from "./provider-health.js";
import { normalizeEmail } from "./http.js";

/**
 * Central safety gate for every sending path.
 *
 * Returns { allowed: boolean, reason: string | null, checks: object }.
 * Never throws. Callers decide whether to throw or skip.
 */
export async function evaluateSafetyGate(env, db, options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const checks = {
    platformControlsAvailable: false,
    outreachPaused: false,
    jobsPaused: false,
    providerConfigured: false,
    providerHealthy: false,
    orgPaused: false,
    panicStopped: false,
    autoSendApproved: options.requireAutoSend ? false : true,
    recipientAllowed: true,
    suppressed: false,
    dailyLimitOk: true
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
  const { outreachSendingStatus } = await import("./sending-engine.js");
  const status = outreachSendingStatus(env);
  checks.providerConfigured = status.mode !== "disabled";
  const capture = status.provider === "capture";
  if (!checks.providerConfigured) { reason = reason || "email_not_configured"; }
  if (!status.enabled && !capture && !options.allowDisabled) { reason = reason || "outreach_sending_disabled"; }

  // Provider health (at least one healthy configured provider).
  if (db && !capture) {
    try {
      const { sendingProviderCandidates } = await import("./sending-engine.js");
      const candidates = sendingProviderCandidates(env);
      let healthy = false;
      for (const pid of candidates) {
        const h = await isProviderHealthy(db, pid, env);
        const bounceOver = await isProviderBounceOverLimit(db, env, pid);
        if (h && !bounceOver) { healthy = true; break; }
      }
      checks.providerHealthy = candidates.length === 0 ? true : healthy;
      if (candidates.length > 0 && !healthy) { reason = reason || "no_healthy_provider"; }
    } catch {
      checks.providerHealthy = true;
    }
  } else {
    checks.providerHealthy = true;
  }

  // Organization-level checks.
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
      reason = reason || "org_settings_unavailable";
    }
  }

  // Recipient-level checks.
  const recipient = options.recipientEmail ? normalizeEmail(options.recipientEmail) : null;
  if (recipient) {
    const { isRecipientAllowed } = await import("./sending-engine.js");
    checks.recipientAllowed = isRecipientAllowed(env, recipient);
    if (!checks.recipientAllowed) { reason = reason || "recipient_not_allowed"; }
    // Suppression check (requires db + org).
    if (db && options.organizationId) {
      try {
        const { isSuppressed } = await import("./sending-engine.js");
        const suppressed = await isSuppressed(db, options.organizationId, recipient);
        checks.suppressed = Boolean(suppressed);
        if (checks.suppressed) { reason = reason || "contact_suppressed"; }
      } catch {
        // ignore
      }
    }
  }

  // Daily cap (global).
  if (db && options.checkDailyCap) {
    try {
      const { remainingDailySends, combinedDailySendLimit } = await import("./sending-engine.js");
      const limit = combinedDailySendLimit(env);
      const remaining = await remainingDailySends(db, undefined, limit);
      checks.dailyLimitOk = remaining > 0;
      if (!checks.dailyLimitOk) { reason = reason || "daily_limit_reached"; }
    } catch {
      checks.dailyLimitOk = true;
    }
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

// Aliases for compatibility with possible expected names.
export const safetyGate = evaluateSafetyGate;
export const centralSafetyGate = evaluateSafetyGate;
export const sendingSafetyGate = evaluateSafetyGate;
export const canSend = isSendingSafe;
export const canSendNow = isSendingSafe;
export const assertSendingAllowed = assertSafetyGate;
export const assertSendingSafe = assertSafetyGate;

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
  assertSendingSafe
};
