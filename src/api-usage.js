/**
 * Per-provider API usage and cost accounting with daily budget guards.
 *
 * Used by the data-provider clients (Google Places, Serper, Apify, QuickEnrich,
 * ZeroBounce) and the sending engine (Resend). Every call is recorded in
 * api_usage_events with a unit count and an estimated cost. Secrets and request
 * payloads are never stored here.
 *
 * Budgets and unit prices can be set in Cloudflare Variables:
 *   <PROVIDER>_DAILY_LIMIT             (e.g. SERPER_DAILY_LIMIT)
 *   <PROVIDER>_COST_PER_CALL_USD       (e.g. SERPER_COST_PER_CALL_USD)
 * When a limit is reached the provider call is skipped (fail closed for spend),
 * other providers keep working.
 */
import { newId } from "./http.js";

export const PROVIDER_KEYS = Object.freeze([
  "google_places", "serper", "apify", "quickenrich", "zerobounce", "emailverify", "resend"
]);

// Conservative daily call limits used when no env override exists.
export const DEFAULT_DAILY_LIMITS = Object.freeze({
  google_places: 50,
  serper: 50,
  apify: 5,
  quickenrich: 50,
  zerobounce: 100,
  emailverify: 100,
  resend: 100,
  mailersend: 100,
  serversmtp: 200
});

// Public list-price estimates (USD per call/unit). Override with env variables
// for agreed pricing. The admin dashboard labels these as estimates when the
// default rate is used.
export const DEFAULT_COST_RATES = Object.freeze({
  google_places: 0.032,
  serper: 0.001,
  apify: 0.004,
  quickenrich: 0.02,
  zerobounce: 0.0008,
  emailverify: 0.001,
  resend: 0.0004
});

const ENV_LIMIT_NAMES = Object.freeze({
  google_places: "GOOGLE_PLACES_DAILY_LIMIT",
  serper: "SERPER_DAILY_LIMIT",
  apify: "APIFY_DAILY_LIMIT",
  quickenrich: "QUICKENRICH_DAILY_LIMIT",
  zerobounce: "ZEROBOUNCE_DAILY_LIMIT",
  resend: "EMAIL_DAILY_LIMIT",
  serversmtp: "SERVERSMTP_DAILY_LIMIT",
  mailersend: "MAILERSEND_DAILY_LIMIT"
});

const ENV_COST_NAMES = Object.freeze({
  google_places: "GOOGLE_PLACES_COST_PER_CALL_USD",
  serper: "SERPER_COST_PER_CALL_USD",
  apify: "APIFY_COST_PER_RESULT_USD",
  quickenrich: "QUICKENRICH_COST_PER_CALL_USD",
  zerobounce: "ZEROBOUNCE_COST_PER_CALL_USD",
  resend: "EMAIL_COST_PER_SEND_USD"
});

function positiveNumber(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export function dailyLimitFor(env, provider) {
  const envName = ENV_LIMIT_NAMES[provider];
  if (envName && env && env[envName] !== undefined && env[envName] !== "") {
    const n = Number(env[envName]);
    if (Number.isFinite(n) && n >= 0) return Math.floor(n);
  }
  return DEFAULT_DAILY_LIMITS[provider] ?? 0;
}

export function costRateFor(env, provider, { configured = false } = {}) {
  const envName = ENV_COST_NAMES[provider];
  if (envName && env && env[envName] !== undefined && env[envName] !== "") {
    return { rate: positiveNumber(env[envName], 0), source: "configured" };
  }
  return { rate: DEFAULT_COST_RATES[provider] ?? 0, source: "default_estimate" };
}

export function apiUsageDay(now = new Date()) {
  return new Date(now).toISOString().slice(0, 10);
}

/** Count of metered calls (units) for one provider in the current UTC day. */
export async function getProviderDailyUsage(db, provider, now = new Date()) {
  if (!db || typeof db.prepare !== "function") return { units: 0, calls: 0, costUsd: 0 };
  const day = apiUsageDay(now);
  const row = await db.prepare(
    `SELECT COALESCE(SUM(units), 0) AS units, COUNT(*) AS calls, COALESCE(SUM(cost_usd), 0) AS costUsd
     FROM api_usage_events WHERE provider = ? AND created_at >= ? AND created_at < ?`
  ).bind(provider, `${day}T00:00:00.000Z`, `${day}T23:59:59.999Z`).first();
  return {
    units: Number(row?.units ?? 0),
    calls: Number(row?.calls ?? 0),
    costUsd: Number(row?.costUsd ?? 0)
  };
}

export async function canSpendProviderBudget(db, env, provider, { now = new Date(), units = 1 } = {}) {
  const limit = dailyLimitFor(env, provider);
  if (!db || typeof db.prepare !== "function") {
    return { allowed: limit > 0, used: 0, limit, remaining: Math.max(0, limit - units) };
  }
  let used = 0;
  try {
    used = (await getProviderDailyUsage(db, provider, now)).units;
  } catch {
    // If the ledger cannot be read, fail closed for spend.
    return { allowed: false, used: 0, limit, remaining: 0, reason: "usage_ledger_unavailable" };
  }
  const allowed = limit > 0 && used + units <= limit;
  return {
    allowed,
    used,
    limit,
    remaining: Math.max(0, limit - used),
    ...(allowed ? {} : { reason: "provider_daily_budget_exhausted" })
  };
}

/**
 * Record one provider call. Best-effort: accounting failures never break the
 * caller. Cost is 0 for failed calls.
 */
export async function recordApiUsage(db, {
  organizationId = null, provider, operation, units = 1, status = "ok",
  errorCode = null, env = {}, now = new Date(), costUsd = null
} = {}) {
  if (!db || typeof db.prepare !== "function" || !provider) return { recorded: false };
  try {
    const qty = Number.isFinite(Number(units)) && Number(units) > 0 ? Number(units) : 1;
    const cost = costUsd !== null && Number.isFinite(Number(costUsd))
      ? Number(costUsd)
      : (status === "ok" ? costRateFor(env, provider).rate * qty : 0);
    const id = newId("use");
    await db.prepare(
      `INSERT INTO api_usage_events (id, organization_id, provider, operation, units, cost_usd, status, error_code, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      id, organizationId ?? null, String(provider).slice(0, 60), String(operation || "call").slice(0, 80),
      qty, Number(cost.toFixed(6)), status === "ok" ? "ok" : "error",
      errorCode ? String(errorCode).slice(0, 120) : null, new Date(now).toISOString()
    ).run();
    return { recorded: true, id, costUsd: Number(cost.toFixed(6)) };
  } catch {
    return { recorded: false };
  }
}

/**
 * Run one provider call under the daily budget. Returns
 * { allowed: false, reason } without calling fn when the budget is exhausted.
 */
export async function runMeteredProviderCall({
  db = null, env = {}, provider, operation, organizationId = null, units = 1,
  now = new Date(), fn
} = {}) {
  const budget = await canSpendProviderBudget(db, env, provider, { now, units });
  if (!budget.allowed) {
    await recordApiUsage(db, {
      organizationId, provider, operation, units: 0, status: "error",
      errorCode: budget.reason || "provider_daily_budget_exhausted", env, now, costUsd: 0
    });
    return { allowed: false, reason: budget.reason || "provider_daily_budget_exhausted", budget };
  }
  let result;
  try {
    result = await fn();
  } catch (error) {
    // Network/transport failures do not consume paid units (avoid burning budget on dead providers).
    await recordApiUsage(db, {
      organizationId, provider, operation, units: 0, status: "error",
      errorCode: error?.code || error?.name || "provider_error", env, now
    });
    return { allowed: true, ok: false, errorCode: error?.code || "provider_error", result: null };
  }
  const status = result && result.ok === false ? "error" : "ok";
  const errorCode = status === "error" ? (result?.errorCode || result?.reason || "provider_error") : null;
  const usedUnits = status === "ok" ? (Number(result?.units) > 0 ? Number(result.units) : units) : 1;
  await recordApiUsage(db, {
    organizationId, provider, operation, units: usedUnits, status, errorCode, env, now
  });
  return { allowed: true, ok: status === "ok", errorCode, result, budget };
}

export default {
  PROVIDER_KEYS,
  DEFAULT_DAILY_LIMITS,
  DEFAULT_COST_RATES,
  dailyLimitFor,
  costRateFor,
  apiUsageDay,
  getProviderDailyUsage,
  canSpendProviderBudget,
  recordApiUsage,
  runMeteredProviderCall
};
