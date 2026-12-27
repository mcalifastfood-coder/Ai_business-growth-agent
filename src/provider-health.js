/**
 * Provider health tracking.
 *
 * The `provider_health` table (migration 0010) was previously unused. This module
 * wires it to send outcomes and inbound events so that:
 *   - every provider send records success (healthy, failures reset) or failure
     (degraded/unhealthy based on consecutive failures);
 *   - an unhealthy provider is skipped by the sending engine (no fallback to
     bypass blocks);
 *   - admins can inspect and reset provider health via /api/admin/provider-health.
 *
 * Thresholds are read from environment variables with safe defaults:
 *   - PROVIDER_FAILURE_THRESHOLD (default 5): consecutive technical failures
 *     before a provider is marked unhealthy.
 *   - PROVIDER_BOUNCE_STOP_THRESHOLD (default 10): bounce+complaint count in
 *     the last 24 hours before a provider is treated as unhealthy.
 */

export const DEFAULT_FAILURE_THRESHOLD = 5;
export const DEFAULT_BOUNCE_STOP_THRESHOLD = 10;

export function failureThreshold(env) {
  const n = Number(env?.PROVIDER_FAILURE_THRESHOLD);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_FAILURE_THRESHOLD;
}

export function bounceStopThreshold(env) {
  const n = Number(env?.PROVIDER_BOUNCE_STOP_THRESHOLD);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_BOUNCE_STOP_THRESHOLD;
}

const PH_CACHE_TTL_SEC = 30;
const phKey = (p) => `sf:provider_health:${p}`;
const phListKey = "sf:provider_health:list";

async function invalidateProviderHealthCache(env, provider) {
  try {
    if (!env?.KV) return;
    if (provider) await env.KV.delete(phKey(provider));
    await env.KV.delete(phListKey);
  } catch { /* best effort */ }
}

async function upsert(db, provider, fields, env) {
  const nowIso = new Date().toISOString();
  const existing = await db.prepare("SELECT provider FROM provider_health WHERE provider = ?").bind(provider).first();
  if (existing) {
    const sets = [];
    const params = [];
    for (const [k, v] of Object.entries(fields)) {
      sets.push(`${k} = ?`);
      params.push(v);
    }
    sets.push("updated_at = ?");
    params.push(nowIso);
    params.push(provider);
    await db.prepare(`UPDATE provider_health SET ${sets.join(", ")} WHERE provider = ?`).bind(...params).run();
  } else {
    await db.prepare(
      "INSERT INTO provider_health (provider, status, last_error, consecutive_failures, updated_at) VALUES (?, ?, ?, ?, ?)"
    ).bind(
      provider,
      fields.status ?? "unknown",
      fields.last_error ?? null,
      fields.consecutive_failures ?? 0,
      nowIso
    ).run();
  }
  await invalidateProviderHealthCache(env, provider);
}

export async function ensureProviderHealthRow(db, provider) {
  const existing = await db.prepare("SELECT provider FROM provider_health WHERE provider = ?").bind(provider).first();
  if (!existing) {
    await db.prepare(
      "INSERT INTO provider_health (provider, status, last_error, consecutive_failures, updated_at) VALUES (?, 'unknown', NULL, 0, ?)"
    ).bind(provider, new Date().toISOString()).run();
  }
}

export async function getProviderHealth(db, provider, env = null) {
  if (env?.KV) {
    try {
      const cached = await env.KV.get(phKey(provider));
      if (cached) return JSON.parse(cached);
    } catch { /* fall through */ }
  }
  const row = await db.prepare(
    "SELECT provider, status, last_error, consecutive_failures, updated_at FROM provider_health WHERE provider = ?"
  ).bind(provider).first();
  const result = !row ? { provider, status: "unknown", last_error: null, consecutive_failures: 0, updated_at: null } : {
    provider: row.provider,
    status: row.status,
    last_error: row.last_error ?? null,
    consecutive_failures: Number(row.consecutive_failures ?? 0),
    updated_at: row.updated_at ?? null
  };
  if (env?.KV) {
    try { await env.KV.put(phKey(provider), JSON.stringify(result), { expirationTtl: PH_CACHE_TTL_SEC }); } catch { /* best effort */ }
  }
  return result;
}

export async function listProviderHealth(db, env = null) {
  if (env?.KV) {
    try {
      const cached = await env.KV.get(phListKey);
      if (cached) return JSON.parse(cached);
    } catch { /* fall through */ }
  }
  const res = await db.prepare(
    "SELECT provider, status, last_error, consecutive_failures, updated_at FROM provider_health ORDER BY provider ASC"
  ).all();
  const result = (res?.results ?? []).map((r) => ({
    provider: r.provider,
    status: r.status,
    last_error: r.last_error ?? null,
    consecutive_failures: Number(r.consecutive_failures ?? 0),
    updated_at: r.updated_at ?? null
  }));
  if (env?.KV) {
    try { await env.KV.put(phListKey, JSON.stringify(result), { expirationTtl: PH_CACHE_TTL_SEC }); } catch { /* best effort */ }
  }
  return result;
}

export async function recordProviderSuccess(db, provider, env = null) {
  if (!provider) return;
  await upsert(db, provider, { status: "healthy", last_error: null, consecutive_failures: 0 }, env);
}

export async function recordProviderFailure(db, provider, error, { critical = false, threshold, env = null } = {}) {
  if (!provider) return;
  const t = threshold ?? DEFAULT_FAILURE_THRESHOLD;
  const current = await getProviderHealth(db, provider, env);
  const nextFailures = (current.consecutive_failures || 0) + 1;
  // A single (even critical) failure must not immediately trip the circuit
  // breaker and stall the queue; require consecutive failures to reach the
  // threshold. Bounce-driven stops are enforced separately by the bounce gate.
  const isUnhealthy = nextFailures >= t;
  await upsert(db, provider, {
    status: isUnhealthy ? "unhealthy" : "degraded",
    last_error: String(error ?? "unknown").slice(0, 500),
    consecutive_failures: nextFailures
  }, env);
}

export async function resetProviderHealth(db, provider, env = null) {
  if (!provider) return;
  await upsert(db, provider, { status: "healthy", last_error: null, consecutive_failures: 0 }, env);
}

export const DEFAULT_UNHEALTHY_COOLDOWN_MS = 15 * 60 * 1000;

export function unhealthyCooldownMs(env) {
  const n = Number(env?.PROVIDER_UNHEALTHY_COOLDOWN_MINUTES);
  if (Number.isFinite(n) && n > 0) return Math.floor(n) * 60 * 1000;
  return DEFAULT_UNHEALTHY_COOLDOWN_MS;
}

export async function isProviderHealthy(db, provider, env = undefined) {
  if (!provider) return true;
  const h = await getProviderHealth(db, provider, env);
  if (h.status !== "unhealthy") return true;
  // Allow a single probe after a cooldown so a transient failure cannot
  // permanently deadlock the send queue until a manual reset.
  const updated = h.updated_at ? Date.parse(h.updated_at) : NaN;
  if (!Number.isFinite(updated)) return false;
  return (Date.now() - updated) >= unhealthyCooldownMs(env);
}

/**
 * Count bounce+complaint events in the last `hours` hours whose original send
 * was delivered by `provider`. Best-effort join via send_queue.provider on
 * recipient email.
 */
export async function providerBounceComplaintCount(db, provider, hours = 24) {
  if (!provider) return 0;
  const cutoff = new Date(Date.now() - hours * 3600 * 1000).toISOString();
  try {
    const row = await db.prepare(
      `SELECT COUNT(DISTINCT i.id) AS n FROM inbound_emails i
       JOIN send_queue q ON (lower(q.to_email) = lower(i.from_email) OR lower(q.to_email) = lower(i.to_email)) AND q.provider = ?
       WHERE i.event_type IN ('bounce','complaint') AND i.received_at >= ?`
    ).bind(provider, cutoff).first();
    return Number(row?.n ?? 0);
  } catch {
    return 0;
  }
}

export async function isProviderBounceOverLimit(db, env, provider) {
  if (!provider) return false;
  const count = await providerBounceComplaintCount(db, provider, 24);
  return count >= bounceStopThreshold(env);
}

// In-memory memo of the last provider live-health check (per isolate).
const LIVE_HEALTH_MEMO = new Map();
const LIVE_HEALTH_TTL_MS = 10 * 60 * 1000;
const LIVE_HEALTH_TTL_SEC = 600;
const liveHealthKey = (pid) => `sf:provider_live_health:${pid}`;

/**
 * Live connectivity health for a provider, memoized per invocation/isolate and
 * cached in KV with a 5-10 minute TTL so that a transient TurboSMTP health
 * check failure does not (a) block the queue or (b) burn subrequests by
 * re-running the check for every queued row.
 *
 * On a live-check failure, falls back to the shared DB health status: if the
 * provider is marked healthy there, the failure is treated as transient.
 * Returns a boolean. Never throws.
 */
export async function getProviderLiveHealth(env, pid, db = null) {
  if (!pid || pid === "capture") return true;
  const now = Date.now();
  const mem = LIVE_HEALTH_MEMO.get(pid);
  if (mem && now - mem.at < LIVE_HEALTH_TTL_MS) return mem.ok;

  // KV cache (shared across isolates). Only a positive result is trusted from
  // cache; a cached negative is re-checked so a transient failure cannot block
  // sends for the whole TTL.
  try {
    if (env?.KV) {
      const v = await env.KV.get(liveHealthKey(pid));
      if (v === "1") {
        LIVE_HEALTH_MEMO.set(pid, { ok: true, at: now });
        return true;
      }
      // v === "0" or miss: fall through to a fresh check.
    }
  } catch { /* fall through to live check */ }

  let liveOk = false;
  try {
    const { checkProviderConnection } = await import("./email-providers/index.js");
    const r = await checkProviderConnection(env, pid);
    liveOk = Boolean(r?.ok);
  } catch {
    liveOk = false;
  }

  let connected;
  if (liveOk) {
    connected = true;
  } else {
    // Transient failure: fall back to shared DB health status.
    try {
      const h = db ? await getProviderHealth(db, pid) : null;
      connected = Boolean(h && h.status === "healthy");
    } catch {
      connected = false;
    }
  }

  try {
    if (env?.KV && connected) {
      // Cache only positive results; negatives are never persisted so recovery
      // is immediate once the provider responds again.
      await env.KV.put(liveHealthKey(pid), "1", { expirationTtl: LIVE_HEALTH_TTL_SEC });
    } else if (env?.KV && !connected) {
      // Short TTL negative cache (30s) to avoid hammering a down provider.
      await env.KV.put(liveHealthKey(pid), "0", { expirationTtl: 30 });
    }
  } catch { /* best effort */ }
  LIVE_HEALTH_MEMO.set(pid, { ok: connected, at: now });
  return connected;
}

export default {
  DEFAULT_FAILURE_THRESHOLD,
  DEFAULT_BOUNCE_STOP_THRESHOLD,
  failureThreshold,
  bounceStopThreshold,
  ensureProviderHealthRow,
  getProviderHealth,
  listProviderHealth,
  recordProviderSuccess,
  recordProviderFailure,
  resetProviderHealth,
  isProviderHealthy,
  getProviderLiveHealth,
  unhealthyCooldownMs,
  DEFAULT_UNHEALTHY_COOLDOWN_MS,
  providerBounceComplaintCount,
  isProviderBounceOverLimit
};
