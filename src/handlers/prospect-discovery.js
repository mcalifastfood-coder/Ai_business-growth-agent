import { ApiError, enforceRateLimit, json, readJson } from "../http.js";
import { requireSession, requireAction } from "../session-guard.js";
import { readPlatformFlags } from "../store.js";
import {
  DiscoverySourceError, MAX_DISCOVERY_LIMIT, discoverySourcesStatus,
  resolveDiscoveryCountry, runProspectDiscovery
} from "../prospect-discovery.js";
import { DISCOVERY_PROVIDER_IDS } from "../data-providers/index.js";

const ALLOWED_SOURCE_IDS = new Set(["wikidata", ...DISCOVERY_PROVIDER_IDS]);

/** Public, non-sensitive agent status. No customer data, no secrets. */
export function handleProspectDiscoveryStatus(request, env) {
  return json(discoverySourcesStatus(env));
}

/** Run a source-backed discovery pass for the authenticated workspace. */
export async function handleProspectDiscoveryRun(request, env) {
  const db = env?.DB;
  if (!db) throw new ApiError(503, "database_not_configured", "Database is not configured.");

  const auth = await requireSession(request, env);
  requireAction(auth, "create");
  const orgId = auth.principal.tenantId;

  const flags = await readPlatformFlags(env);
  if (!flags.available) throw new ApiError(503, "platform_controls_unavailable", "Service controls are unavailable. Try again shortly.");
  if (flags.jobsPaused) throw new ApiError(503, "jobs_paused", "Background jobs are paused by the platform administrator.");

  await enforceRateLimit(env, { bucket: "prospect_discovery_org", key: orgId, limit: 20, windowSeconds: 3600 });
  const settings = await env.DB.prepare(
    "SELECT COALESCE(enrichment_enabled, 1) AS enrichment_enabled FROM organization_settings WHERE organization_id = ? LIMIT 1"
  ).bind(orgId).first();
  const enrichmentEnabled = settings ? Number(settings.enrichment_enabled) !== 0 : true;

  const body = await readJson(request);
  const countryInput = body.country;
  if (typeof countryInput !== "string" || !resolveDiscoveryCountry(countryInput)) {
    throw new ApiError(400, "unsupported_country", "Country must be USA, UK, Canada, or Australia.");
  }
  if (body.industry !== undefined && body.industry !== null && (typeof body.industry !== "string" || body.industry.trim().length > 120)) {
    throw new ApiError(400, "invalid_industry", "Industry must be text of at most 120 characters.");
  }
  if (body.location !== undefined && body.location !== null && (typeof body.location !== "string" || body.location.trim().length > 120)) {
    throw new ApiError(400, "invalid_location", "Location must be text of at most 120 characters.");
  }
  let sources = null;
  if (body.sources !== undefined && body.sources !== null) {
    if (!Array.isArray(body.sources) || body.sources.length < 1 || body.sources.length > 10
      || body.sources.some((s) => typeof s !== "string" || !ALLOWED_SOURCE_IDS.has(s))) {
      throw new ApiError(400, "invalid_sources", `sources must be a list of: ${[...ALLOWED_SOURCE_IDS].join(", ")}.`);
    }
    sources = [...new Set(body.sources)];
  }
  let limit = MAX_DISCOVERY_LIMIT;
  if (body.limit !== undefined) {
    if (!Number.isSafeInteger(body.limit) || body.limit < 1 || body.limit > MAX_DISCOVERY_LIMIT) {
      throw new ApiError(400, "invalid_limit", `Limit must be an integer from 1 to ${MAX_DISCOVERY_LIMIT}.`);
    }
    limit = body.limit;
  }
  if (body.import !== undefined && typeof body.import !== "boolean") {
    throw new ApiError(400, "invalid_import", "import must be true or false.");
  }

  try {
    const result = await runProspectDiscovery({
      env,
      organizationId: orgId,
      userId: auth.principal.userId,
      country: countryInput,
      industry: typeof body.industry === "string" ? body.industry : null,
      location: typeof body.location === "string" ? body.location : null,
      sources,
      limit,
      importResults: body.import !== false,
      triggerSource: "manual",
      ...(enrichmentEnabled ? {} : { enrichImpl: null })
    });
    return json({ ok: true, ...result }, 201);
  } catch (error) {
    if (error instanceof DiscoverySourceError) {
      if (error.code === "unsupported_country") throw new ApiError(400, "unsupported_country", error.message);
      throw new ApiError(502, error.code, "The public prospect data source is unavailable right now. Try again later.");
    }
    throw error;
  }
}
