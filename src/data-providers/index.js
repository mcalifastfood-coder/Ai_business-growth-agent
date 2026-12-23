/**
 * Data-provider registry, multi-source discovery aggregation and diagnostics.
 *
 * Providers:
 *   google_places  company discovery (Google Places Text Search New)
 *   serper         company discovery, buying signals, decision makers
 *   apify          company discovery (Google Maps Scraper actor)
 *   quickenrich    contact / decision-maker enrichment
 *   zerobounce     independent email verification
 *
 * Rules:
 *  - A failure or exhausted budget in one provider never stops the others.
 *  - Every provider call is metered in api_usage_events.
 *  - Status and diagnostics never return API key values.
 */
import {
  dailyLimitFor, costRateFor, getProviderDailyUsage, runMeteredProviderCall
} from "../api-usage.js";
import { domainFromUrl } from "./http.js";
import {
  GOOGLE_PLACES_SOURCE, googlePlacesConfigured, googlePlacesEndpoint, searchGooglePlaces
} from "./google-places.js";
import {
  SERPER_SOURCE, serperConfigured, serperBaseUrl, serperSearch, discoverCompaniesWithSerper,
  searchBuyingSignals, findDecisionMakersWithSerper
} from "./serper.js";
import {
  APIFY_SOURCE, apifyConfigured, apifyActorId, runApifyGoogleMaps
} from "./apify.js";
import {
  QUICKENRICH_SOURCE, quickenrichConfigured, quickenrichBaseUrl, searchQuickEnrichContacts,
  enrichQuickEnrichPerson
} from "./quickenrich.js";
import {
  zerobounceConfigured, zerobounceBaseUrl, validateEmailWithZeroBounce
} from "./zerobounce.js";
import { emailverifyConfigured, validateEmailWithEmailVerify } from "./emailverify.js";

export const DISCOVERY_PROVIDER_IDS = Object.freeze(["google_places", "serper", "apify"]);

export function configuredDiscoveryProviderIds(env) {
  const ids = [];
  if (googlePlacesConfigured(env)) ids.push("google_places");
  if (serperConfigured(env)) ids.push("serper");
  if (apifyConfigured(env)) ids.push("apify");
  return ids;
}

/** Non-sensitive provider status (no key values). */
export function dataProviderStatus(env = {}) {
  const providers = [
    {
      id: "google_places", name: GOOGLE_PLACES_SOURCE.name, purpose: "company_discovery",
      envKey: "GOOGLE_PLACES_API_KEY", configured: googlePlacesConfigured(env),
      endpoint: googlePlacesEndpoint(env), license: GOOGLE_PLACES_SOURCE.license
    },
    {
      id: "serper", name: SERPER_SOURCE.name, purpose: "company_discovery,buying_signals,decision_makers",
      envKey: "SERPER_API_KEY", configured: serperConfigured(env),
      endpoint: serperBaseUrl(env), license: SERPER_SOURCE.license
    },
    {
      id: "apify", name: APIFY_SOURCE.name, purpose: "company_discovery",
      envKey: "APIFY_API_TOKEN", configured: apifyConfigured(env),
      endpoint: "https://api.apify.com", actor: apifyActorId(env), license: APIFY_SOURCE.license
    },
    {
      id: "quickenrich", name: QUICKENRICH_SOURCE.name, purpose: "contact_enrichment",
      envKey: "QUICKENRICH_API_KEY", configured: quickenrichConfigured(env),
      endpoint: quickenrichBaseUrl(env), license: QUICKENRICH_SOURCE.license
    },
    {
      id: "zerobounce", name: "ZeroBounce", purpose: "email_verification",
      envKey: "ZEROBOUNCE_API_KEY", configured: zerobounceConfigured(env),
      endpoint: zerobounceBaseUrl(env), license: "ZeroBounce Terms of Service"
    },
    {
      id: "emailverify", name: "EmailVerify.io", purpose: "email_verification",
      envKey: "EMAILVERIFY_API_KEY", configured: emailverifyConfigured(env),
      endpoint: "https://app.emailverify.io", license: "EmailVerify.io Terms of Service"
    }
  ];
  return providers.map((p) => ({
    ...p,
    dailyLimit: dailyLimitFor(env, p.id),
    costPerCallUsd: costRateFor(env, p.id).rate,
    costSource: costRateFor(env, p.id).source
  }));
}

function normalizeKey(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function candidateDomain(candidate) {
  return candidate?.website ? domainFromUrl(candidate.website) : null;
}

function mergeCandidate(base, incoming) {
  const merged = { ...base };
  for (const [key, value] of Object.entries(incoming)) {
    if (value === undefined || value === null || value === "") continue;
    if (["source", "sourceId", "sourceUrl", "sourceRecordId", "sourceLicense", "collectedAt", "provenance"].includes(key)) continue;
    if (merged[key] === undefined || merged[key] === null || merged[key] === "") merged[key] = value;
  }
  const provenance = Array.isArray(base.provenance) ? [...base.provenance] : [];
  const incomingProvenance = Array.isArray(incoming.provenance)
    ? incoming.provenance
    : [{
        source: incoming.source, sourceId: incoming.sourceId, sourceUrl: incoming.sourceUrl,
        sourceRecordId: incoming.sourceRecordId, license: incoming.sourceLicense, collectedAt: incoming.collectedAt
      }];
  for (const item of incomingProvenance) {
    if (!item) continue;
    const signature = `${item.sourceId || item.source}|${item.sourceUrl || ""}`;
    if (!provenance.some((p) => `${p.sourceId || p.source}|${p.sourceUrl || ""}` === signature)) provenance.push(item);
  }
  merged.provenance = provenance;
  const best = Number(incoming.confidence ?? 0) > Number(base.confidence ?? 0) ? incoming : base;
  merged.confidence = Number(best.confidence ?? 0.6);
  return merged;
}

/**
 * Deduplicate candidates by website domain and company name. Keeps every
 * source record in provenance[] and prefers richer non-null values.
 */
export function dedupeCandidates(candidates) {
  const byDomain = new Map();
  const byName = new Map();
  const ordered = [];
  for (const raw of Array.isArray(candidates) ? candidates : []) {
    if (!raw || typeof raw !== "object") continue;
    const candidate = Array.isArray(raw.provenance) && raw.provenance.length
      ? raw
      : {
          ...raw,
          provenance: [{
            source: raw.source, sourceId: raw.sourceId, sourceUrl: raw.sourceUrl,
            sourceRecordId: raw.sourceRecordId, license: raw.sourceLicense, collectedAt: raw.collectedAt
          }]
        };
    const domain = candidateDomain(candidate);
    const nameKey = normalizeKey(candidate.companyName);
    let index = domain ? byDomain.get(domain) : undefined;
    if (index === undefined && nameKey.length >= 3) index = byName.get(nameKey);
    if (index !== undefined) {
      const merged = mergeCandidate(ordered[index], candidate);
      ordered[index] = merged;
      if (domain) byDomain.set(domain, index);
      if (nameKey.length >= 3) byName.set(nameKey, index);
      continue;
    }
    const position = ordered.push(candidate) - 1;
    if (domain) byDomain.set(domain, position);
    if (nameKey.length >= 3) byName.set(nameKey, position);
  }
  return ordered;
}

async function callCompanySource(id, { env, fetchImpl, country, countryName, industry, location, limit, now }) {
  if (id === "google_places") {
    const result = await searchGooglePlaces({
      industry: industry || "B2B companies", country: location || countryName || country,
      location: location || null, limit, env, fetchImpl, now, countryName
    });
    return { ok: result.ok, candidates: result.candidates ?? [], errorCode: result.errorCode, units: 1 };
  }
  if (id === "serper") {
    const result = await discoverCompaniesWithSerper({
      industry, country: location || countryName || country, location: location || null,
      limit, env, fetchImpl, now, countryName
    });
    return { ok: result.ok, candidates: result.candidates ?? [], errorCode: result.errorCode, units: 1 };
  }
  if (id === "apify") {
    const searchQuery = industry || "B2B companies";
    const place = location || countryName || country || "United States";
    const result = await runApifyGoogleMaps({
      searchQuery, location: place, limit, env, fetchImpl, now, countryName
    });
    return {
      ok: result.ok, candidates: result.candidates ?? [], errorCode: result.errorCode,
      units: Math.max(1, Number(result.units) || 1)
    };
  }
  return { ok: false, candidates: [], errorCode: "unsupported_provider", units: 0 };
}

/**
 * Run each requested/configured company-discovery provider independently.
 * A failing provider is reported in `sources` and does not stop the rest.
 */
export async function searchCompaniesFromDataProviders({
  env = {}, db = null, organizationId = null, country = "United States", countryName = null,
  industry = null, location = null, limit = 5, sources = null, fetchImpl = fetch, now = new Date()
} = {}) {
  const configured = configuredDiscoveryProviderIds(env);
  const requested = Array.isArray(sources) && sources.length
    ? sources.filter((id) => DISCOVERY_PROVIDER_IDS.includes(id))
    : configured;
  const passedIds = Array.isArray(sources) ? sources.filter((id) => DISCOVERY_PROVIDER_IDS.includes(id) && !configured.includes(id)) : [];
  const sourceResults = [];
  const allCandidates = [];

  for (const id of passedIds) {
    sourceResults.push({ id, status: "skipped", errorCode: "not_configured", fetched: 0, durationMs: 0 });
  }

  for (const id of requested) {
    const started = Date.now();
    const call = await runMeteredProviderCall({
      db, env, provider: id, operation: "company_search", organizationId, now, units: 1,
      fn: () => callCompanySource(id, { env, fetchImpl, country, countryName, industry, location, limit, now })
    });
    const durationMs = Date.now() - started;
    if (!call.allowed) {
      sourceResults.push({
        id, status: "budget_exhausted", errorCode: call.reason || "provider_daily_budget_exhausted",
        fetched: 0, durationMs
      });
      continue;
    }
    if (!call.ok) {
      sourceResults.push({
        id, status: "error", errorCode: call.errorCode || call.result?.errorCode || "provider_error",
        fetched: 0, durationMs
      });
      continue;
    }
    const candidates = Array.isArray(call.result?.candidates) ? call.result.candidates : [];
    allCandidates.push(...candidates);
    sourceResults.push({ id, status: "ok", fetched: candidates.length, durationMs });
  }

  return {
    candidates: dedupeCandidates(allCandidates),
    rawCount: allCandidates.length,
    sources: sourceResults,
    configuredProviders: configured
  };
}

async function probeProvider(id, { env, fetchImpl, now }) {
  if (id === "google_places") {
    const r = await searchGooglePlaces({ query: "software company in United States", limit: 1, env, fetchImpl, now });
    return { ok: r.ok, count: r.candidates?.length ?? 0, errorCode: r.errorCode, units: 1 };
  }
  if (id === "serper") {
    const r = await serperSearch({ query: "SCALEFLOW software company", num: 1, env, fetchImpl, now });
    return { ok: r.ok, count: r.items?.length ?? 0, errorCode: r.errorCode, units: 1 };
  }
  if (id === "apify") {
    const r = await runApifyGoogleMaps({ searchQuery: "coffee shop", location: "Austin, USA", limit: 1, env, fetchImpl, now, timeoutMs: 30000 });
    return { ok: r.ok, count: r.candidates?.length ?? 0, errorCode: r.errorCode, units: Math.max(1, Number(r.units) || 1) };
  }
  if (id === "quickenrich") {
    const r = await searchQuickEnrichContacts({ companyUrl: "https://stripe.com", titles: ["CEO"], limit: 1, env, fetchImpl, now });
    return { ok: r.ok, count: r.contacts?.length ?? 0, units: Math.max(1, Number(r.creditsUsed) || 1), errorCode: r.errorCode };
  }
  if (id === "zerobounce") {
    const r = await validateEmailWithZeroBounce("valid@example.com", { env, fetchImpl, now });
    return { ok: r.ok, count: r.ok ? 1 : 0, status: r.status, rawStatus: r.rawStatus, subStatus: r.subStatus, errorCode: r.reason, units: 1 };
  }
  if (id === "emailverify") {
    const r = await validateEmailWithEmailVerify("valid@example.com", { env, fetchImpl, now });
    return { ok: r.ok, count: r.ok ? 1 : 0, status: r.status, rawStatus: r.rawStatus, subStatus: r.subStatus, errorCode: r.reason, units: 1 };
  }
  return { ok: false, count: 0, errorCode: "unsupported_provider", units: 0 };
}

/**
 * Independently probe each configured data provider with one tiny call.
 * Admin-only endpoint calls this. Never returns keys. Never throws.
 */
export async function runDataProviderDiagnostics({
  env = {}, db = null, organizationId = null, provider = null, fetchImpl = fetch, now = new Date()
} = {}) {
  const all = ["google_places", "serper", "apify", "quickenrich", "zerobounce", "emailverify"];
  const ids = provider ? all.filter((id) => id === provider) : all;
  if (provider && ids.length === 0) return { ok: false, errorCode: "unsupported_provider", results: [] };
  const results = [];
  for (const id of ids) {
    const configured = dataProviderStatus(env).find((p) => p.id === id)?.configured;
    if (!configured) {
      results.push({ id, configured: false, status: "not_configured" });
      continue;
    }
    const started = Date.now();
    const call = await runMeteredProviderCall({
      db, env, provider: id, operation: "diagnostic", organizationId, now, units: 1,
      fn: () => probeProvider(id, { env, fetchImpl, now })
    });
    const durationMs = Date.now() - started;
    let usedToday = null;
    try { usedToday = (await getProviderDailyUsage(db, id, now)).units; } catch { usedToday = null; }
    results.push({
      id,
      configured: true,
      status: !call.allowed ? "budget_exhausted" : (call.ok ? "ok" : "error"),
      errorCode: call.allowed ? (call.ok ? null : (call.errorCode || call.result?.errorCode || null)) : (call.reason || null),
      durationMs,
      sampleCount: call.allowed && call.ok ? Number(call.result?.count ?? 0) : 0,
      ...(id === "zerobounce" && call.allowed && call.ok
        ? { emailStatus: call.result?.status ?? null, rawStatus: call.result?.rawStatus ?? null, subStatus: call.result?.subStatus ?? null }
        : {}),
      dailyLimit: dailyLimitFor(env, id),
      usedToday
    });
  }
  return { ok: results.every((r) => r.status === "ok" || r.status === "not_configured"), results, checkedAt: now.toISOString() };
}

export {
  googlePlacesConfigured, searchGooglePlaces,
  serperConfigured, serperSearch, searchBuyingSignals as serperBuyingSignals,
  apifyConfigured, runApifyGoogleMaps,
  quickenrichConfigured, searchQuickEnrichContacts, enrichQuickEnrichPerson,
  zerobounceConfigured, validateEmailWithZeroBounce
};

export default {
  DISCOVERY_PROVIDER_IDS,
  configuredDiscoveryProviderIds,
  dataProviderStatus,
  dedupeCandidates,
  searchCompaniesFromDataProviders,
  runDataProviderDiagnostics
};
