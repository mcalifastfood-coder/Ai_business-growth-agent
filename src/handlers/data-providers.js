import { ApiError, json, readJson } from "../http.js";
import { requireSession, requireAction } from "../session-guard.js";
import { requireAdmin } from "./admin.js";
import { recordAudit } from "../audit.js";
import {
  dataProviderStatus, runDataProviderDiagnostics, DISCOVERY_PROVIDER_IDS, configuredDiscoveryProviderIds
} from "../data-providers/index.js";
import { dailyLimitFor, costRateFor, getProviderDailyUsage } from "../api-usage.js";

/**
 * Authenticated workspace view of data-provider configuration and today's
 * usage (no key names or values). Helps the owner see what discovery will use.
 */
export async function handleDataProvidersStatus(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "read");
  const db = env?.DB;
  const providers = [];
  for (const provider of dataProviderStatus(env)) {
    let usedToday = null;
    try { usedToday = db ? (await getProviderDailyUsage(db, provider.id)).units : null; } catch { usedToday = null; }
    providers.push({
      id: provider.id,
      name: provider.name,
      purpose: provider.purpose,
      configured: provider.configured,
      dailyLimit: provider.dailyLimit,
      usedToday,
      costPerCallUsd: provider.costPerCallUsd,
      costSource: provider.costSource,
      license: provider.license
    });
  }
  return json({
    ok: true,
    providers,
    discoveryProviders: DISCOVERY_PROVIDER_IDS,
    configuredDiscoveryProviders: configuredDiscoveryProviderIds(env),
    emailVerification: providers.find((p) => p.id === "emailverify")?.configured ? "emailverify"
      : (providers.find((p) => p.id === "zerobounce")?.configured ? "zerobounce" : "mx_only"),
    note: "Provider failures are isolated. Daily budgets fail closed for that provider only. Costs are unit estimates unless configured by the operator."
  });
}

/** Admin-only independent provider probe (one tiny call per provider). */
export async function handleAdminDataProviderDiagnostics(request, env) {
  await requireAdmin(request, env);
  let body = {};
  try { body = await readJson(request); } catch { body = {}; }
  const provider = typeof body.provider === "string" && body.provider.trim() ? body.provider.trim() : null;
  if (provider && !["google_places", "serper", "apify", "quickenrich", "zerobounce", "emailverify"].includes(provider)) {
    throw new ApiError(400, "unsupported_provider", "Unsupported data provider.");
  }
  const result = await runDataProviderDiagnostics({ env, db: env?.DB ?? null, provider, now: new Date() });
  try {
    await recordAudit(env.DB, {
      organizationId: null,
      actorType: "platform_admin",
      actorUserId: "admin_key",
      action: "admin.data_provider_diagnostics",
      resourceType: "data_providers",
      resourceId: provider || "all",
      metadata: { results: result.results.map((r) => ({ id: r.id, status: r.status, errorCode: r.errorCode ?? null })) }
    });
  } catch { /* audit is best-effort */ }
  return json(result);
}

export { dailyLimitFor, costRateFor };
