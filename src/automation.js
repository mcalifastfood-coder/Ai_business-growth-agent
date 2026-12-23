/**
 * Scheduled autonomous sales cycle:
 * 1. Real prospect discovery + enrichment once per 24h per workspace (bounded).
 * 2. Due follow-up sequences enqueue messages.
 * 3. Global send queue delivers up to the hard 100 emails/day ceiling.
 *
 * Platform pause controls are honored. No marketing campaign is sent without a
 * human-approved campaign and (while OUTREACH_TEST_RECIPIENTS is set) only to
 * allowlisted controlled test inboxes.
 */
import { readPlatformFlags } from "./store.js";
import { processSendQueue } from "./sending-engine.js";
import { processFollowUpSequences } from "./follow-up-sequences.js";
import { runProspectDiscovery, resolveDiscoveryCountry } from "./prospect-discovery.js";
import { runAutoPromote, autoPromoteEnabled } from "./auto-promote.js";
import { runAutoDraftCampaigns } from "./campaign-autoprep.js";

const DISCOVERY_INTERVAL_MS = 24 * 3600 * 1000;
const MAX_DISCOVERY_WORKSPACES_PER_CYCLE = 2;
const SCHEDULED_DISCOVERY_LIMIT = 5;

export async function runAutonomousDiscovery(env, { now = new Date(), maxWorkspaces = MAX_DISCOVERY_WORKSPACES_PER_CYCLE, fetchImpl = fetch, verifyEmailImpl, enrichImpl, findContactPageImpl } = {}) {
  const db = env?.DB;
  if (!db) return { ran: 0, results: [], reason: "database_not_configured" };
  const since = new Date(now.getTime() - DISCOVERY_INTERVAL_MS).toISOString();
  const workspaces = await db.prepare(`
    SELECT o.id AS organization_id, o.owner_user_id, COALESCE(s.country, '') AS country, COALESCE(s.industry, '') AS industry,
           COALESCE(s.discovery_enabled, 1) AS discovery_enabled, COALESCE(s.automation_paused, 0) AS automation_paused
    FROM organizations o
    LEFT JOIN organization_settings s ON s.organization_id = o.id
    WHERE COALESCE(s.discovery_enabled, 1) = 1 AND COALESCE(s.automation_paused, 0) = 0
      AND lower(o.name) NOT LIKE '%e2e%'
      AND NOT EXISTS (
        SELECT 1 FROM discovery_runs r
        WHERE r.organization_id = o.id AND r.started_at >= ? AND r.status <> 'failed'
      )
    ORDER BY o.created_at ASC LIMIT ?
  `).bind(since, Math.max(1, Math.min(10, Number(maxWorkspaces) || 2))).all();
  const rows = workspaces?.results ?? [];
  const results = [];
  for (const row of rows) {
    const country = resolveDiscoveryCountry(row.country) ?? resolveDiscoveryCountry("US");
    const industry = typeof row.industry === "string" && row.industry.trim() ? row.industry.trim() : null;
    try {
      const result = await runProspectDiscovery({
        env,
        organizationId: row.organization_id,
        userId: row.owner_user_id,
        country: country.code,
        industry,
        limit: SCHEDULED_DISCOVERY_LIMIT,
        importResults: true,
        triggerSource: "scheduled",
        fetchImpl,
        ...(verifyEmailImpl ? { verifyEmailImpl } : {}),
        ...(enrichImpl !== undefined ? { enrichImpl } : {}),
        ...(findContactPageImpl ? { findContactPageImpl } : {}),
        now
      });
      results.push({
        organizationId: row.organization_id,
        runId: result.runId,
        status: result.status,
        fetchedCount: result.fetchedCount,
        acceptedCount: result.acceptedCount,
        importedCount: result.importedCount
      });
    } catch (error) {
      results.push({
        organizationId: row.organization_id,
        status: "failed",
        errorCode: error?.code ?? "discovery_failed"
      });
    }
  }
  return { ran: results.length, results, reason: "ok" };
}

export async function runScheduledCycle(env, { now = new Date(), discovery = true, sequences = true, sending = true, drafts = true, maxDiscoveryWorkspaces = MAX_DISCOVERY_WORKSPACES_PER_CYCLE, maxDraftWorkspaces = 2, fetchImpl = fetch, verifyEmailImpl, enrichImpl, findContactPageImpl } = {}) {
  const flags = await readPlatformFlags(env);
  if (!flags.available) return { ok: false, reason: "platform_controls_unavailable" };
  if (flags.jobsPaused) return { ok: false, reason: "jobs_paused" };
  const db = env?.DB;
  if (!db) return { ok: false, reason: "database_not_configured" };

  const summary = { ok: true, discovery: null, campaignDrafts: null, sequences: null, sending: null };
  if (discovery) {
    try {
      summary.discovery = await runAutonomousDiscovery(env, { now, maxWorkspaces: maxDiscoveryWorkspaces, fetchImpl, verifyEmailImpl, enrichImpl, findContactPageImpl });
    } catch (error) {
      summary.discovery = { ran: 0, reason: "discovery_cycle_failed", errorCode: error?.code ?? "discovery_failed" };
    }
  }
  if (drafts) {
    try {
      summary.campaignDrafts = await runAutoDraftCampaigns(env, db, { now, maxWorkspaces: maxDraftWorkspaces });
    } catch (error) {
      summary.campaignDrafts = { ran: 0, reason: "draft_cycle_failed", errorCode: error?.code ?? "draft_failed" };
    }
  }
  if (sequences) {
    try {
      summary.sequences = await processFollowUpSequences(env, db, { now });
    } catch (error) {
      summary.sequences = { processed: 0, queued: 0, stopped: 0, reason: "sequence_cycle_failed" };
    }
  }
  if (sending) {
    try {
      summary.sending = await processSendQueue(env, db, { now });
    } catch (error) {
      summary.sending = { processed: 0, sent: 0, failed: 0, skipped: 0, reason: "send_cycle_failed" };
    }
  }
  if (autoPromoteEnabled(env)) {
    try {
      summary.autoPromote = await runAutoPromote(env, { now });
    } catch (error) {
      summary.autoPromote = { ran: 0, reason: "auto_promote_failed", errorCode: error?.code ?? "auto_promote_failed" };
    }
  }
  return summary;
}
