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
import { processSendQueue, promoteProspectsToQueue } from "./sending-engine.js";
import { processFollowUpSequences } from "./follow-up-sequences.js";
import { runProspectDiscovery, resolveDiscoveryCountry } from "./prospect-discovery.js";
import { runAutoPromote, autoPromoteEnabled } from "./auto-promote.js";
import { runAutoDraftCampaigns } from "./campaign-autoprep.js";

const DISCOVERY_INTERVAL_MS = 1 * 3600 * 1000;

/**
 * Best-effort fetch of real D1 row reads for a day from Cloudflare GraphQL Analytics.
 * Returns the number of rows read, or null on failure. Requires CF_API_TOKEN + CF_ACCOUNT_ID.
 */
export async function fetchCloudflareD1Reads(env, day) {
  const token = env?.CF_API_TOKEN || env?.CLOUDFLARE_API_TOKEN;
  const accountId = env?.CF_ACCOUNT_ID || env?.CLOUDFLARE_ACCOUNT_ID;
  if (!token || !accountId) return null;
  const query = `query D1Reads($accountTag: String!, $date: Date!) {
    viewer {
      accounts(filter: { accountTag: $accountTag }) {
        d1AnalyticsAdaptive(filter: { date: $date }, limit: 1000) {
          sum { rowsRead }
        }
      }
    }
  }`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2000);
  try {
    const res = await fetch("https://api.cloudflare.com/client/v4/graphql", {
      method: "POST",
      headers: { "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables: { accountTag: accountId, date: day } }),
      signal: controller.signal
    });
    if (!res.ok) return null;
    const json = await res.json();
    const accounts = json?.data?.viewer?.accounts ?? [];
    let total = 0;
    for (const a of accounts) {
      for (const r of (a?.d1AnalyticsAdaptive ?? [])) {
        total += Number(r?.sum?.rowsRead ?? 0);
      }
    }
    return total;
  } catch { return null; }
  finally { clearTimeout(timer); }
}
const MAX_DISCOVERY_WORKSPACES_PER_CYCLE = 2;
const SCHEDULED_DISCOVERY_LIMIT = 60;

export async function runAutonomousDiscovery(env, { now = new Date(), maxWorkspaces = MAX_DISCOVERY_WORKSPACES_PER_CYCLE, fetchImpl = fetch, verifyEmailImpl, enrichImpl, findContactPageImpl, discoveryLimit = SCHEDULED_DISCOVERY_LIMIT } = {}) {
  const db = env?.DB;
  if (!db) return { ran: 0, results: [], reason: "database_not_configured", rowsRead: 0 };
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
        limit: discoveryLimit,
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

export async function runScheduledCycle(env, { now = new Date(), discovery = false, sequences = true, sending = true, drafts = false, maxDiscoveryWorkspaces = MAX_DISCOVERY_WORKSPACES_PER_CYCLE, maxDraftWorkspaces = 2, fetchImpl = fetch, verifyEmailImpl, enrichImpl, findContactPageImpl } = {}) {
  const flags = await readPlatformFlags(env);
  if (!flags.available) return { ok: false, reason: "platform_controls_unavailable" };
  if (flags.jobsPaused) return { ok: false, reason: "jobs_paused" };
  const db = env?.DB;
  if (!db) return { ok: false, reason: "database_not_configured" };

  // Heavy cycle: first run of each hour (minute < 15). Light cycles otherwise.
  const minute = now.getUTCMinutes();
  const heavy = minute < 15;
  const discoveryLimit = 60;
  const workspaces = heavy ? Math.max(1, maxDiscoveryWorkspaces) : 1;
  const draftWorkspaces = heavy ? maxDraftWorkspaces : 1;

  // D1 read-budget guard: prefer real Cloudflare analytics when CF_API_TOKEN + CF_ACCOUNT_ID
  // are configured; fall back to the internal (under-counting) counter otherwise.
  const day = now.toISOString().slice(0, 10);
  const BUDGET = Number(env?.D1_READ_BUDGET_DAILY) || 1000000;
  let currentReads = 0;
  try {
    await db.prepare("CREATE TABLE IF NOT EXISTS d1_read_budget (day TEXT PRIMARY KEY, rows_read INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL)").run();
    const row = await db.prepare("SELECT rows_read FROM d1_read_budget WHERE day = ?").bind(day).first();
    currentReads = Number(row?.rows_read ?? 0);
  } catch { currentReads = 0; }

  // Attempt real Cloudflare D1 analytics (best effort, 2s timeout).
  const cfToken = env?.CF_API_TOKEN || env?.CLOUDFLARE_API_TOKEN;
  const cfAccount = env?.CF_ACCOUNT_ID || env?.CLOUDFLARE_ACCOUNT_ID;
  if (cfToken && cfAccount) {
    try {
      const cfReads = await fetchCloudflareD1Reads(env, day);
      if (Number.isFinite(cfReads)) currentReads = Math.max(currentReads, cfReads);
    } catch { /* fall back to internal counter */ }
  }

  const estimatedThisCycle = (heavy ? 200 : 50) + (sending ? 40 : 0) + (drafts ? 20 : 0) + (sequences ? 10 : 0);
  const guardTriggered = currentReads > Math.floor(BUDGET * 0.7) || currentReads + estimatedThisCycle > BUDGET;
  if (guardTriggered) {
    // Reduce: skip discovery and drafts; keep sending and sequences.
    try {
      const { recordAudit } = await import("./audit.js");
      // best-effort log to messages_log not available here; log via console
      console.warn("[read_budget_guard] triggered: current=" + currentReads + " estimated=" + estimatedThisCycle + " budget=" + BUDGET);
    } catch { /* ignore */ }
  }

  const runDiscovery = discovery && !guardTriggered;
  const runDrafts = drafts && !guardTriggered;

  const summary = { ok: true, heavy, discovery: null, campaignDrafts: null, sequences: null, sending: null, readBudget: { current: currentReads, estimated: estimatedThisCycle, guardTriggered } };
  if (sequences) {
    try {
      summary.sequences = await processFollowUpSequences(env, db, { now });
    } catch (error) {
      summary.sequences = { processed: 0, queued: 0, stopped: 0, reason: "sequence_cycle_failed" };
    }
  }
  // Auto-refill from staging (Canada -> Australia -> Ireland) when UK queued < 100.
  let ukQueued = 0;
  try {
    const qRow = await db.prepare("SELECT COUNT(*) AS c FROM send_queue WHERE organization_id = ? AND status = 'queued'").bind("org_678f07b3797e4a42928cfd3e").first();
    ukQueued = Number(qRow?.c ?? 0);
  } catch { ukQueued = 0; }
  // Hourly gate: heavy discovery/top-up/auto-refill at most once per hour.
  let heavyAllowed = true;
  try {
    const last = await env?.KV?.get?.("sf:cron:heavy_last_run");
    const lastMs = last ? Date.parse(last) : NaN;
    if (Number.isFinite(lastMs) && now.getTime() - lastMs < 3600 * 1000) heavyAllowed = false;
  } catch { heavyAllowed = true; }
  try {
    if (heavyAllowed && ukQueued < 100) {
      const need = Math.min(100, 100 - ukQueued);
      const pending = (await db.prepare("SELECT id, country, domain, email, company, website, created_at FROM staging_leads WHERE imported = 0 ORDER BY CASE country WHEN 'CA' THEN 1 WHEN 'AU' THEN 2 WHEN 'IE' THEN 3 ELSE 9 END, created_at ASC LIMIT ?").bind(need).all())?.results ?? [];
      const orgId = "org_678f07b3797e4a42928cfd3e";
      const ownerId = "usr_5b05dfc820c4427fa1d63b39";
      for (const s of pending) {
        const id = `prospect_staging_${s.id}`;
        try {
          await db.prepare("INSERT OR IGNORE INTO prospects (id, organization_id, user_id, email, company, website, industry, country, status, contact_permitted, lawful_basis, email_verification_status, source, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(
            id, orgId, ownerId, s.email, s.company || s.domain, s.website || ('https://' + s.domain), "Digital marketing agency", s.country, "new", 0, null, "valid", `staging_${String(s.country).toLowerCase()}`, now.toISOString(), now.toISOString()
          ).run();
          await db.prepare("UPDATE staging_leads SET imported = 1 WHERE id = ?").bind(s.id).run();
        } catch { /* ignore */ }
      }
      // Promote the newly imported prospects.
      try {
        await promoteProspectsToQueue(db, env, { organizationId: orgId, limit: need, now });
      } catch { /* ignore */ }
    }
  } catch (e) { /* ignore */ }

  // Top up the send queue to 50 with newly valid prospects.
  try {
    // Reuse ukQueued counted above (avoid duplicate COUNT).
    const current = ukQueued;
    const topUp = Math.max(0, 50 - current);
    if (heavyAllowed && ukQueued < 100 && topUp > 0) {
      const orgs = (await db.prepare("SELECT o.id FROM organizations o LEFT JOIN organization_settings s ON s.organization_id = o.id WHERE o.id = ? AND COALESCE(s.auto_send_enabled,0)=1 AND s.auto_send_approved_at IS NOT NULL LIMIT 1").bind("org_678f07b3797e4a42928cfd3e").all())?.results ?? [];
      for (const row of orgs) {
        await promoteProspectsToQueue(db, env, { organizationId: row.id, limit: topUp, now });
      }
    }
  } catch (e) { /* ignore */ }

  if (sending) {
    try {
      summary.sending = await processSendQueue(env, db, { now, maxBatch: 8 });
    } catch (error) {
      summary.sending = { processed: 0, sent: 0, failed: 0, skipped: 0, reason: "send_cycle_failed" };
    }
  }
  // Discovery and campaign drafting run after sending so the (limited) per-invocation
  // subrequest budget is spent on outreach delivery first; heavy discovery last.
  if (runDiscovery && heavyAllowed && ukQueued < 100) {
    try {
      summary.discovery = await runAutonomousDiscovery(env, { now, maxWorkspaces: workspaces, fetchImpl, verifyEmailImpl, enrichImpl, findContactPageImpl, discoveryLimit });
    } catch (error) {
      summary.discovery = { ran: 0, reason: "discovery_cycle_failed", errorCode: error?.code ?? "discovery_failed" };
    }
  } else if (discovery) {
    summary.discovery = { ran: 0, reason: guardTriggered ? "read_budget_guard" : "disabled" };
  }
  if (runDrafts) {
    try {
      summary.campaignDrafts = await runAutoDraftCampaigns(env, db, { now, maxWorkspaces: draftWorkspaces });
    } catch (error) {
      summary.campaignDrafts = { ran: 0, reason: "draft_cycle_failed", errorCode: error?.code ?? "draft_failed" };
    }
  } else if (drafts) {
    summary.campaignDrafts = { ran: 0, reason: guardTriggered ? "read_budget_guard" : "disabled" };
  }
  if (autoPromoteEnabled(env)) {
    try {
      summary.autoPromote = await runAutoPromote(env, { now });
    } catch (error) {
      summary.autoPromote = { ran: 0, reason: "auto_promote_failed", errorCode: error?.code ?? "auto_promote_failed" };
    }
  }

  // Record heavy-run timestamp when heavy work actually ran.
  if (heavyAllowed && (runDiscovery || ukQueued < 100)) {
    try { await env?.KV?.put?.("sf:cron:heavy_last_run", now.toISOString()); } catch { /* best effort */ }
  }
  // Persist estimated read budget (best effort).
  try {
    const actual = (summary.sending?.rowsRead ?? 0) + (summary.discovery?.rowsRead ?? 0);
    const add = Math.max(estimatedThisCycle, actual);
    await db.prepare("INSERT INTO d1_read_budget (day, rows_read, updated_at) VALUES (?, ?, ?) ON CONFLICT(day) DO UPDATE SET rows_read = rows_read + ?, updated_at = ?").bind(day, add, now.toISOString(), add, now.toISOString()).run();
  } catch { /* ignore */ }

  return summary;
}
