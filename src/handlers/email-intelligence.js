import { ApiError, json, readJson } from "../http.js";
import { requireSession, requireAction, requireRole } from "../session-guard.js";
import { requireAdmin } from "./admin.js";
import { providerStatus, chooseProvider, configuredProviders } from "../email-providers/index.js";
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
  // Aggregate send queue stats per status
  const queueStats = await db.prepare(
    "SELECT status, COUNT(*) AS total FROM send_queue GROUP BY status"
  ).all();
  const daily = await db.prepare("SELECT day, count FROM daily_send_totals ORDER BY day DESC LIMIT 7").all();
  return json({
    ok: true,
    providers,
    queue: queueStats?.results ?? [],
    dailyTotals: daily?.results ?? [],
    generatedAt: new Date().toISOString()
  });
}

export default {
  handleEmailProviders,
  handleDnsAuthCheck,
  handleHappyDeliverStatus,
  handleAdminSendingDashboard
};
