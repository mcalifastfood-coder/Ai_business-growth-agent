import { ApiError, json, readJson } from "../http.js";
import { requireSession, requireAction, requireRole } from "../session-guard.js";
import { requireAdmin } from "./admin.js";
import { providerStatus, chooseProvider, configuredProviders, checkProviderConnection } from "../email-providers/index.js";
import {
  listProviderHealth,
  resetProviderHealth,
  getProviderHealth,
  ensureProviderHealthRow
} from "../provider-health.js";
import { checkDnsAuth, happyDeliverClient } from "../inbox-intelligence.js";
import { outreachSendingStatus } from "../sending-engine.js";

function dbOrThrow(env) {
  const db = env?.DB;
  if (!db) throw new ApiError(503, "database_not_configured", "Database is not configured.");
  return db;
}

export async function handleEmailProviders(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "read");
  const status = providerStatus(env);
  const chosen = chooseProvider(env, { messageType: "transactional" });
  return json({
    ok: true,
    providers: status,
    configuredCount: configuredProviders(env).length,
    chosenTransactional: chosen ? chosen.id : null,
    outreach: outreachSendingStatus(env)
  });
}

export async function handleDnsAuthCheck(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "read");
  const url = new URL(request.url);
  const domain = url.searchParams.get("domain");
  if (!domain) throw new ApiError(400, "domain_required", "domain query param is required.");
  const selector = url.searchParams.get("selector") || "default";
  const result = await checkDnsAuth(domain, { dkimSelector: selector });
  return json({ ok: true, ...result });
}

export async function handleHappyDeliverStatus(request, env) {
  const client = happyDeliverClient(env);
  return json({ ok: true, configured: Boolean(client), baseUrl: client ? client.baseUrl : null });
}

export async function handleAdminSendingDashboard(request, env) {
  await requireAdmin(request, env);
  const db = dbOrThrow(env);
  const providers = providerStatus(env);
  // Ensure a health row exists for each configured provider.
  for (const p of providers) {
    try { await ensureProviderHealthRow(db, p.id); } catch { /* ignore */ }
  }
  const queueStats = await db.prepare(
    "SELECT status, COUNT(*) AS total FROM send_queue GROUP BY status"
  ).all();
  const daily = await db.prepare("SELECT day, count FROM daily_send_totals ORDER BY day DESC LIMIT 7").all();
    const healthRows = await listProviderHealth(db, env);
  const configuredMap = Object.fromEntries(providers.map((p) => [p.id, p.configured]));
  const health = healthRows.map((h) => ({
    ...h,
    configured: Boolean(configuredMap[h.provider]),
    status: configuredMap[h.provider] ? h.status : "not_configured"
  }));
  return json({ ok: true, providers, queue: queueStats?.results ?? [],
    dailyTotals: daily?.results ?? [],
    providerHealth: health,
    generatedAt: new Date().toISOString()
  });
}

export async function handleProviderHealth(request, env) {
  await requireAdmin(request, env);
  const db = dbOrThrow(env);
  const providers = providerStatus(env);
  for (const p of providers) {
    try { await ensureProviderHealthRow(db, p.id); } catch { /* ignore */ }
  }
  const healthRows = await listProviderHealth(db, env);
  const configuredMap = Object.fromEntries(providers.map((p) => [p.id, p.configured]));
  const health = healthRows.map((h) => ({
    ...h,
    configured: Boolean(configuredMap[h.provider]),
    status: configuredMap[h.provider] ? h.status : "not_configured"
  }));
  return json({ ok: true, providers, health, generatedAt: new Date().toISOString() });
}

export async function handleProviderHealthReset(request, env) {
  await requireAdmin(request, env);
  const db = dbOrThrow(env);
  const body = await readJson(request);
  const provider = body?.provider;
  if (typeof provider !== "string" || !provider.trim()) throw new ApiError(400, "provider_required", "provider is required.");
  await ensureProviderHealthRow(db, provider);
  await resetProviderHealth(db, provider, env);
  return json({ ok: true, provider, health: await getProviderHealth(db, provider, env) });
}

export async function handleAdminEmailSenders(request, env) {
  await requireAdmin(request, env);
  const pick = (value) => (typeof value === "string" && value.trim() ? value.trim() : null);
  const emailFrom = pick(env.EMAIL_FROM);
  const senders = [
    {
      provider: "resend", configured: Boolean(env.EMAIL_API_KEY && emailFrom),
      from: emailFrom, fromSource: "EMAIL_FROM"
    },
    {
      provider: "serversmtp",
      configured: Boolean(env.SERVERSMTP_API_KEY && env.SERVERSMTP_CONSUMER_SECRET && (pick(env.SERVERSMTP_FROM) || emailFrom)),
      from: pick(env.SERVERSMTP_FROM) || emailFrom,
      fromSource: pick(env.SERVERSMTP_FROM) ? "SERVERSMTP_FROM" : "EMAIL_FROM"
    },
    {
      provider: "mailersend", configured: Boolean(env.MAILERSEND_API_KEY && (pick(env.MAILERSEND_FROM) || emailFrom)),
      from: pick(env.MAILERSEND_FROM) || emailFrom,
      fromSource: pick(env.MAILERSEND_FROM) ? "MAILERSEND_FROM" : "EMAIL_FROM"
    }
  ];
  return json({ ok: true, senders, replyTo: pick(env.EMAIL_REPLY_TO), preferred: pick(env.EMAIL_PROVIDER) });
}

export async function handleProviderCheck(request, env) {
  await requireAdmin(request, env);
  const providers = providerStatus(env);
  const results = [];
  for (const p of providers) {
    if (!p.configured) { results.push({ provider: p.id, configured: false, ok: false, status: "not_configured", error: "not_configured" }); continue; }
    const r = await checkProviderConnection(env, p.id);
    results.push({ ...r, configured: true });
  }
  return json({ ok: true, results, generatedAt: new Date().toISOString() });
}

export default {
  handleEmailProviders,
  handleDnsAuthCheck,
  handleHappyDeliverStatus,
  handleAdminSendingDashboard,
  handleAdminEmailSenders,
  handleProviderCheck
};
