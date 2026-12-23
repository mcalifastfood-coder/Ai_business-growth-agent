import { runProspectDiscovery } from "./prospect-discovery.js";
import { buildWorkspaceSnapshot } from "./ai-workflow.js";
import { runAgent, WORKFLOW_AGENT_KEYS } from "./ai-agents.js";

const REPOSITORY = "mcalifastfood-coder/Ai_business-growth-agent";
const ISSUE_NUMBER = 7;
const OWNER_GITHUB_ID = "371616578";
const OIDC_AUDIENCE = "scaleflow-general-manager";
const WORKFLOW_REF = REPOSITORY + "/.github/workflows/scaleflow-general-manager.yml@refs/heads/main";
const COMMAND_NAME = "compare_us_staffing_msp";
const MAX_AGE_MS = 15 * 60 * 1000;

export function extractBearerToken(authorization) {
  return typeof authorization === "string" ? authorization.replace(/^Bearer\s+/i, "").trim() : "";
}

function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
}

async function verifyGithubOidc(token) {
  if (typeof token !== "string" || token.length > 12000) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  let header, claims;
  try {
    header = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[0])));
    claims = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[1])));
  } catch { return null; }
  if (header.alg !== "RS256" || typeof header.kid !== "string") return null;
  if (claims.iss !== "https://token.actions.githubusercontent.com" ||
      claims.aud !== OIDC_AUDIENCE ||
      claims.repository !== REPOSITORY ||
      String(claims.actor_id) !== OWNER_GITHUB_ID ||
      claims.workflow_ref !== WORKFLOW_REF ||
      claims.event_name !== "issue_comment" ||
      !Number.isFinite(claims.exp) || claims.exp * 1000 < Date.now() ||
      !Number.isFinite(claims.nbf) || claims.nbf * 1000 > Date.now() + 30000) return null;

  const jwksResponse = await fetch("https://token.actions.githubusercontent.com/.well-known/jwks");
  if (!jwksResponse.ok) return null;
  const jwks = await jwksResponse.json();
  const jwk = Array.isArray(jwks.keys) ? jwks.keys.find((key) => key.kid === header.kid && key.kty === "RSA") : null;
  if (!jwk) return null;
  try {
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5", key, decodeBase64Url(parts[2]),
      new TextEncoder().encode(parts[0] + "." + parts[1])
    );
    return valid ? claims : null;
  } catch { return null; }
}

export function liveProviderReadiness(env = {}) {
  const spendApproved = env.SCALEFLOW_LIVE_PROVIDER_SPEND_APPROVED === "true";
  const globallyEnabled = env.SCALEFLOW_LIVE_PROVIDERS_ENABLED === "true";
  const provider = (configured, extraApproval = true) => ({
    configured,
    approvalGranted: spendApproved && globallyEnabled && extraApproval,
    integrationImplemented: false,
    active: false
  });
  return {
    spendApproved,
    globallyEnabled,
    providers: {
      googlePlaces: provider(typeof env.GOOGLE_PLACES_API_KEY === "string" && env.GOOGLE_PLACES_API_KEY.length > 0),
      serper: provider(typeof env.SERPER_API_KEY === "string" && env.SERPER_API_KEY.length > 0),
      quickEnrich: provider(typeof env.QUICKENRICH_API_KEY === "string" && env.QUICKENRICH_API_KEY.length > 0),
      apify: provider(
        typeof env.APIFY_API_TOKEN === "string" && env.APIFY_API_TOKEN.length > 0 &&
        typeof env.APIFY_DISCOVERY_ACTOR_ID === "string" && env.APIFY_DISCOVERY_ACTOR_ID.length > 0
      ),
      zeroBounce: provider(
        typeof env.ZEROBOUNCE_API_KEY === "string" && env.ZEROBOUNCE_API_KEY.length > 0,
        env.ZEROBOUNCE_EXTERNAL_USE_APPROVED === "true"
      )
    }
  };
}

export async function handleGithubCommand(request, env) {
  if (request.method !== "POST") return Response.json({ ok: false, error: "method_not_allowed" }, { status: 405 });
  if (!env?.DB || !env?.GROWTH_AGENT) return Response.json({ ok: false, error: "command_runtime_unavailable" }, { status: 503 });
  const raw = await request.text();
  if (raw.length > 16000) return Response.json({ ok: false, error: "payload_too_large" }, { status: 413 });
  const token = extractBearerToken(request.headers.get("authorization"));
  const claims = await verifyGithubOidc(token);
  if (!claims) return Response.json({ ok: false, error: "invalid_github_identity_token" }, { status: 401 });

  let event;
  try { event = JSON.parse(raw); } catch { return Response.json({ ok: false, error: "invalid_json" }, { status: 400 }); }
  const createdAt = Date.parse(event?.comment?.created_at || "");
  if (event?.repository?.full_name !== REPOSITORY ||
      Number(event?.issue?.number) !== ISSUE_NUMBER ||
      String(event?.sender?.id || "") !== OWNER_GITHUB_ID ||
      !Number.isFinite(createdAt) || Math.abs(Date.now() - createdAt) > MAX_AGE_MS ||
      event?.action !== "created" || event?.issue?.pull_request ||
      typeof event?.comment?.id !== "number") {
    return Response.json({ ok: false, error: "event_not_authorized" }, { status: 403 });
  }

  const body = String(event.comment.body || "").trim();
  if (body !== "!scaleflow compare-us") {
    return Response.json({ ok: false, error: "unsupported_command" }, { status: 400 });
  }

  const commandId = String(event.comment.id);
  const now = new Date().toISOString();
  try {
    await env.DB.prepare(
      "INSERT INTO general_manager_commands (id, repository, issue_number, actor_id, command, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'queued', ?, ?)"
    ).bind(commandId, REPOSITORY, ISSUE_NUMBER, OWNER_GITHUB_ID, COMMAND_NAME, now, now).run();
  } catch {
    const existing = await env.DB.prepare("SELECT id, status FROM general_manager_commands WHERE id = ? LIMIT 1").bind(commandId).first();
    if (existing) return Response.json({ ok: true, duplicate: true, commandId, status: existing.status });
    return Response.json({ ok: false, error: "command_persistence_failed" }, { status: 503 });
  }

  try {
    const stub = env.GROWTH_AGENT.get(env.GROWTH_AGENT.idFromName("general-manager"));
    const queued = await stub.enqueueGeneralManagerCommand({ commandId, command: COMMAND_NAME });
    return Response.json({ ok: true, commandId, status: "queued", queueId: queued.queueId }, { status: 202 });
  } catch {
    await env.DB.prepare(
      "UPDATE general_manager_commands SET status = 'failed', error_code = 'queue_unavailable', updated_at = ? WHERE id = ?"
    ).bind(new Date().toISOString(), commandId).run();
    return Response.json({ ok: false, error: "queue_unavailable", commandId }, { status: 503 });
  }
}

export async function handleGithubCommandStatus(request, env, commandId) {
  if (request.method !== "GET") return Response.json({ ok: false, error: "method_not_allowed" }, { status: 405 });
  const token = extractBearerToken(request.headers.get("authorization"));
  const claims = await verifyGithubOidc(token);
  if (!claims || !/^[0-9]{1,24}$/.test(String(commandId || ""))) {
    return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const row = await env.DB.prepare(
    "SELECT id, status, result_json, error_code, created_at, updated_at, completed_at FROM general_manager_commands WHERE id = ? AND repository = ? AND issue_number = ? AND actor_id = ? LIMIT 1"
  ).bind(commandId, REPOSITORY, ISSUE_NUMBER, OWNER_GITHUB_ID).first();
  if (!row) return Response.json({ ok: false, error: "not_found" }, { status: 404 });
  let result = null;
  if (row.result_json) {
    try { result = JSON.parse(row.result_json); } catch { result = null; }
  }
  return Response.json({
    ok: true,
    commandId: row.id,
    status: row.status,
    errorCode: row.error_code,
    result,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at
  }, { headers: { "cache-control": "no-store" } });
}

/**
 * First approved GitHub command: compare two US verticals using public discovery.
 * Discovery records are retained for analysis but are NOT imported into sales leads.
 * This function never sends email, starts campaigns, spends money, or deploys code.
 */
export function readCommandCheckpoint(value) {
  if (typeof value !== "string" || !value) return { version: 1, discoveries: [], agentResults: [] };
  try {
    const parsed = JSON.parse(value);
    if (parsed?.version !== 1 || !Array.isArray(parsed.discoveries) || !Array.isArray(parsed.agentResults)) {
      return { version: 1, discoveries: [], agentResults: [] };
    }
    return parsed;
  } catch {
    return { version: 1, discoveries: [], agentResults: [] };
  }
}

async function saveCommandCheckpoint(db, commandId, checkpoint) {
  await db.prepare(
    "UPDATE general_manager_commands SET status = 'running', result_json = ?, updated_at = ? WHERE id = ? AND status <> 'completed'"
  ).bind(JSON.stringify(checkpoint), new Date().toISOString(), commandId).run();
}

/** Remove published email addresses from enrichment before evidence reaches AI prompts. */
export function sanitizeEnrichmentEvidence(enrichment) {
  if (!enrichment || typeof enrichment !== "object" || Array.isArray(enrichment)) return null;
  const decisionMaker = enrichment.decisionMaker && typeof enrichment.decisionMaker === "object"
    ? {
        name: typeof enrichment.decisionMaker.name === "string" ? enrichment.decisionMaker.name.slice(0, 120) : null,
        title: typeof enrichment.decisionMaker.title === "string" ? enrichment.decisionMaker.title.slice(0, 120) : null,
        sourceUrl: typeof enrichment.decisionMaker.sourceUrl === "string" ? enrichment.decisionMaker.sourceUrl.slice(0, 2048) : null
      }
    : null;
  return {
    enriched: enrichment.enriched === true,
    pagesFetched: Array.isArray(enrichment.pagesFetched)
      ? enrichment.pagesFetched.filter((value) => typeof value === "string").slice(0, 6).map((value) => value.slice(0, 2048))
      : [],
    decisionMaker,
    generatedAt: typeof enrichment.generatedAt === "string" ? enrichment.generatedAt.slice(0, 40) : null,
    reasons: Array.isArray(enrichment.reasons)
      ? enrichment.reasons.filter((value) => typeof value === "string").slice(0, 8).map((value) => value.slice(0, 120))
      : []
  };
}

/**
 * Build the complete, bounded company-evidence payload sent to AI specialists.
 * This is an allowlist, not a blacklist: contact fields and unknown nested data
 * are never forwarded, even if a future discovery adapter adds them.
 */
export function buildAgentSectorEvidence(discoveries) {
  if (!Array.isArray(discoveries)) return [];
  return discoveries.slice(0, 2).map((discovery) => ({
    sector: typeof discovery?.sector === "string" ? discovery.sector.slice(0, 80) : "unknown",
    records: (Array.isArray(discovery?.records) ? discovery.records : []).slice(0, 10).map((record) => ({
      companyName: typeof record?.companyName === "string" ? record.companyName.slice(0, 200) : null,
      contactName: typeof record?.contactName === "string" ? record.contactName.slice(0, 120) : null,
      jobTitle: typeof record?.jobTitle === "string" ? record.jobTitle.slice(0, 120) : null,
      website: typeof record?.website === "string" ? record.website.slice(0, 2048) : null,
      contactPageUrl: typeof record?.contactPageUrl === "string" ? record.contactPageUrl.slice(0, 2048) : null,
      industry: typeof record?.industry === "string" ? record.industry.slice(0, 120) : null,
      country: typeof record?.country === "string" ? record.country.slice(0, 80) : null,
      source: typeof record?.source === "string" ? record.source.slice(0, 120) : null,
      sourceUrl: typeof record?.sourceUrl === "string" ? record.sourceUrl.slice(0, 2048) : null,
      collectedAt: typeof record?.collectedAt === "string" ? record.collectedAt.slice(0, 40) : null,
      verifiedAt: typeof record?.verifiedAt === "string" ? record.verifiedAt.slice(0, 40) : null,
      emailVerified: record?.emailVerified === true,
      gleifVerified: record?.gleifVerified === true,
      score: Number.isFinite(record?.score) ? record.score : null,
      scoreBand: typeof record?.scoreBand === "string" ? record.scoreBand.slice(0, 40) : null,
      enrichment: sanitizeEnrichmentEvidence(record?.enrichment)
    }))
  }));
}

/**
 * Execute the allowlisted, no-send General Manager comparison command.
 * Each sector and specialist result is checkpointed in D1 so queue retries
 * resume from completed work rather than repeating discovery or model calls.
 */
export async function executeGeneralManagerCommand(env, commandId) {
  const db = env?.DB;
  if (!db) throw new Error("database_not_configured");
  const command = await db.prepare(
    "SELECT id, command, status, result_json FROM general_manager_commands WHERE id = ? LIMIT 1"
  ).bind(commandId).first();
  if (!command) throw new Error("command_not_found");
  if (command.status === "completed") return { ok: true, duplicate: true, status: "completed" };
  if (command.command !== COMMAND_NAME) throw new Error("unsupported_command");
  if (typeof env.SCALEFLOW_OWNER_ORGANIZATION_ID !== "string" || !env.SCALEFLOW_OWNER_ORGANIZATION_ID) {
    throw new Error("owner_organization_not_configured");
  }

  const owner = await db.prepare(
    "SELECT o.id AS organization_id, o.owner_user_id FROM organizations o WHERE o.id = ? LIMIT 1"
  ).bind(env.SCALEFLOW_OWNER_ORGANIZATION_ID).first();
  if (!owner?.organization_id || !owner?.owner_user_id) throw new Error("owner_organization_not_found");

  const startedAt = new Date().toISOString();
  await db.prepare(
    "UPDATE general_manager_commands SET status = 'running', started_at = COALESCE(started_at, ?), updated_at = ? WHERE id = ? AND status IN ('queued','running','failed')"
  ).bind(startedAt, startedAt, commandId).run();

  const checkpoint = readCommandCheckpoint(command.result_json);
  const sectors = [
    { key: "staffing_recruitment", industry: "staffing", limit: 10 },
    { key: "msp_it_services", industry: "information technology", limit: 10 }
  ];
  for (const sector of sectors) {
    if (checkpoint.discoveries.some((item) => item.sector === sector.key)) continue;
    const result = await runProspectDiscovery({
      env,
      organizationId: owner.organization_id,
      userId: owner.owner_user_id,
      country: "US",
      industry: sector.industry,
      limit: sector.limit,
      importResults: false,
      triggerSource: "github_general_manager",
      maxContactPages: 10
    });
    const records = (Array.isArray(result.records) ? result.records : [])
      .filter((record) => record?.verificationStatus === "qualified" && record.companyName && record.website && record.sourceUrl)
      .slice(0, 10)
      .map((record) => ({
        companyName: record.companyName,
        contactName: record.contactName,
        jobTitle: record.jobTitle,
        website: record.website,
        contactPageUrl: record.contactPageUrl,
        industry: record.industry,
        country: record.country,
        source: record.source,
        sourceUrl: record.sourceUrl,
        collectedAt: record.collectedAt,
        verifiedAt: record.verifiedAt,
        emailVerified: record.emailVerified === true,
        gleifVerified: record.gleifVerified === true,
        score: record.score,
        scoreBand: record.scoreBand,
        enrichment: sanitizeEnrichmentEvidence(record.enrichment)
      }));
    checkpoint.discoveries.push({
      sector: sector.key,
      runId: result.runId,
      source: result.source,
      fetchedCount: result.fetchedCount,
      matchedCount: result.matchedCount,
      evaluatedCount: result.evaluatedCount,
      acceptedCount: result.acceptedCount,
      rejectedCount: result.rejectedCount,
      importedCount: result.importedCount,
      quotaDeferred: result.quotaDeferred,
      records
    });
    await saveCommandCheckpoint(db, commandId, checkpoint);
  }

  const sectorEvidence = buildAgentSectorEvidence(checkpoint.discoveries);
  const snapshot = await buildWorkspaceSnapshot(db, owner.organization_id);
  const prior = Object.fromEntries(checkpoint.agentResults.map((item) => [item.agentKey, item.output]));
  for (const agentKey of WORKFLOW_AGENT_KEYS) {
    if (checkpoint.agentResults.some((item) => item.agentKey === agentKey)) continue;
    const result = await runAgent(env, {
      organizationId: owner.organization_id,
      userId: owner.owner_user_id,
      workflowId: null,
      agentKey,
      input: {
        goal: "Compare US Staffing & Recruitment agencies with US MSP / IT Services businesses for data-led B2B acquisition. Use the supplied company evidence to distinguish real sector signals from assumptions. Create only human-reviewed draft recommendations; no outreach.",
        snapshot: {
          ...snapshot,
          verticalComparison: checkpoint.discoveries.map(({ sector, fetchedCount, matchedCount, evaluatedCount, acceptedCount, rejectedCount }) => ({ sector, fetchedCount, matchedCount, evaluatedCount, acceptedCount, rejectedCount })),
          sectorEvidence
        },
        prior
      }
    });
    const saved = { agentKey, output: result.output, usage: result.usage };
    checkpoint.agentResults.push(saved);
    prior[agentKey] = result.output;
    await saveCommandCheckpoint(db, commandId, checkpoint);
  }

  const output = {
    commandId,
    market: "US",
    sectors: checkpoint.discoveries.map(({ sector, runId, source, fetchedCount, matchedCount, evaluatedCount, acceptedCount, rejectedCount, importedCount, quotaDeferred }) => ({
      sector, runId, source, fetchedCount, matchedCount, evaluatedCount, acceptedCount, rejectedCount, importedCount, quotaDeferred
    })),
    agents: checkpoint.agentResults,
    sectorEvidence,
    safety: {
      leadsImported: 0,
      emailsSent: 0,
      campaignsStarted: 0,
      externalSpend: 0,
      humanReviewRequired: true
    },
    completedAt: new Date().toISOString()
  };
  const completedAt = new Date().toISOString();
  await db.prepare(
    "UPDATE general_manager_commands SET status = 'completed', result_json = ?, completed_at = ?, updated_at = ?, error_code = NULL WHERE id = ?"
  ).bind(JSON.stringify(output), completedAt, completedAt, commandId).run();
  return { ok: true, status: "completed", result: output };
}

export async function markGeneralManagerCommandFailed(db, commandId, errorCode) {
  await db.prepare(
    "UPDATE general_manager_commands SET status = 'failed', error_code = ?, updated_at = ? WHERE id = ? AND status <> 'completed'"
  ).bind(String(errorCode || "command_failed").slice(0, 80), new Date().toISOString(), commandId).run();
}
