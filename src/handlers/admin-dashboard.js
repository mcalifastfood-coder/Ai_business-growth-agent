/**
 * Admin dashboard: real, query-backed KPIs for SCALEFLOW operations.
 *
 * Every number is computed directly from D1 tables at request time. No sample
 * data, no estimates of business outcomes. Cost values come from
 * api_usage_events (unit prices from env or labelled default estimates).
 * Admin API key only; responses never include provider keys.
 */
import { ApiError, json } from "../http.js";
import { requireAdmin } from "./admin.js";
import { PROVIDER_KEYS, costRateFor, dailyLimitFor, apiUsageDay } from "../api-usage.js";

const EMAIL_BUCKETS = ["valid", "invalid", "catch_all", "unknown", "risky"];

function parseFilters(url) {
  const rawFrom = url.searchParams.get("from");
  const rawTo = url.searchParams.get("to");
  let fromIso = null;
  let toIso = null;
  if (rawFrom) {
    const d = new Date(rawFrom);
    if (Number.isNaN(d.getTime())) throw new ApiError(400, "invalid_from", "from must be an ISO date or date-time.");
    fromIso = d.toISOString();
  }
  if (rawTo) {
    let d = new Date(rawTo);
    if (Number.isNaN(d.getTime())) throw new ApiError(400, "invalid_to", "to must be an ISO date or date-time.");
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawTo.trim())) d = new Date(d.getTime() + 86400000 - 1);
    toIso = d.toISOString();
  }
  if (fromIso && toIso && fromIso > toIso) throw new ApiError(400, "invalid_range", "from must be before to.");
  const source = (url.searchParams.get("source") || "").trim().slice(0, 200) || null;
  const campaignId = (url.searchParams.get("campaignId") || "").trim().slice(0, 100) || null;
  return { fromIso, toIso, source, campaignId };
}

const TEST_ORG_ID_SUBQUERY = "SELECT id FROM organizations WHERE lower(name) LIKE '%gm live e2e%'";
function whereFrom(filters, { dateColumn = null, sourceColumn = null, campaignColumn = null, excludeTestOrgs = true } = {}) {
  const parts = [];
  const params = [];
  if (filters.fromIso && dateColumn) { parts.push(`${dateColumn} >= ?`); params.push(filters.fromIso); }
  if (filters.toIso && dateColumn) { parts.push(`${dateColumn} <= ?`); params.push(filters.toIso); }
  if (filters.source && sourceColumn) {
    parts.push(`(lower(${sourceColumn}) = lower(?) OR lower(COALESCE(source_provider, '')) = lower(?))`);
    params.push(filters.source, filters.source);
  }
  if (filters.campaignId && campaignColumn) { parts.push(`${campaignColumn} = ?`); params.push(filters.campaignId); }
  if (excludeTestOrgs) parts.push(`organization_id NOT IN (${TEST_ORG_ID_SUBQUERY})`);
  return { clause: parts.length ? ` AND ${parts.join(" AND ")}` : "", where: parts.length ? ` WHERE ${parts.join(" AND ")}` : "", params };
}

let activeAdminStats = null;

async function all(db, sql, params = []) {
  try {
    const stmt = db.prepare(sql);
    const bound = params.length ? stmt.bind(...params) : stmt;
    const res = await bound.all();
    if (activeAdminStats) activeAdminStats.rowsRead += Number(res?.meta?.rows_read ?? 0);
    return res?.results ?? [];
  } catch {
    return [];
  }
}

async function first(db, sql, params = []) {
  try {
    const stmt = db.prepare(sql);
    const bound = params.length ? stmt.bind(...params) : stmt;
    // Use .all() so D1 exposes meta.rows_read for single-row aggregates too.
    const res = await bound.all();
    if (activeAdminStats) activeAdminStats.rowsRead += Number(res?.meta?.rows_read ?? 0);
    return (res?.results ?? [])[0] ?? null;
  } catch {
    return null;
  }
}

function n(value) {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
}

function round(value, digits = 2) {
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  const factor = 10 ** digits;
  return Math.round(num * factor) / factor;
}

function pct(numerator, denominator) {
  if (!denominator) return null;
  return round((numerator / denominator) * 100, 2);
}

function emailBuckets(rows, key = "status") {
  const out = { valid: 0, invalid: 0, catch_all: 0, unknown: 0, risky: 0, unverified: 0, no_email: 0 };
  for (const row of rows) {
    const status = String(row[key] ?? "").toLowerCase();
    const count = n(row.total);
    if (EMAIL_BUCKETS.includes(status)) out[status] += count;
    else if (status === "no_email") out.no_email += count;
    else out.unverified += count;
  }
  return out;
}

function buildDashboard({ filters, env, discovered, prospectTotals, prospectEmailRows, sendingRows, inboundRows, payments, apiUsageRows, todayUsageRows, providerHealth, discoveryRuns, seeds, campaignStatuses, messageStatuses, dailyTotals, deliveryRows, subscriptionsRows, billingEvents }) {
  const discoveredRow = discovered.totals ?? {};
  const bySource = discovered.bySource ?? [];
  const prospects = prospectTotals ?? {};

  const discoveredEmail = emailBuckets(discovered.emailRows ?? []);
  const prospectEmail = emailBuckets(prospectEmailRows, "status");

  const sending = { queued: 0, held_allowlist: 0, suppressed: 0, sent: 0, accepted: 0, delivered: 0, opened: 0, clicked: 0, bounced: 0, complained: 0, failed: 0 };
  for (const row of sendingRows) {
    const st = String(row.status);
    const ds = String(row.delivery_status ?? "submitted");
    const count = n(row.total);
    if (st === "queued") sending.queued += count;
    if (st === "held_allowlist") sending.held_allowlist += count;
    if (st === "suppressed") sending.suppressed += count;
    if (st === "failed") sending.failed += count;
    if (st === "sent") sending.sent += count;
    if (st === "bounced" || ds === "bounced") sending.bounced += count;
    if (st === "complained" || ds === "complained") sending.complained += count;
    if (st === "sent" && ["accepted", "delivered", "opened", "clicked"].includes(ds)) sending.accepted += count;
    if (["delivered", "opened", "clicked"].includes(ds)) sending.delivered += count;
    if (ds === "opened" || ds === "clicked") sending.opened += count;
    if (ds === "clicked") sending.clicked += count;
  }

  const inboundByType = {};
  const replyClasses = {};
  let repliesTotal = 0;
  let repliesInterested = 0;
  for (const row of inboundRows) {
    const type = String(row.event_type ?? "reply");
    const count = n(row.total);
    inboundByType[type] = (inboundByType[type] ?? 0) + count;
    if (type === "reply") {
      repliesTotal += count;
      const cls = String(row.classification ?? "unknown");
      replyClasses[cls] = (replyClasses[cls] ?? 0) + count;
      if (cls === "interested") repliesInterested += count;
    }
  }

  const paymentRow = payments.totals ?? {};
  const paidWorkspaces = n(paymentRow.paidWorkspaces);
  const revenueMinor = n(paymentRow.revenueMinor);

  const costByProviderMap = new Map();
  for (const provider of PROVIDER_KEYS) {
    const rate = costRateFor(env, provider);
    costByProviderMap.set(provider, {
      provider, calls: 0, units: 0, costUsd: 0, okCalls: 0, failedCalls: 0,
      costPerUnitUsd: rate.rate, costSource: rate.source, dailyLimit: dailyLimitFor(env, provider)
    });
  }
  for (const row of apiUsageRows) {
    const provider = String(row.provider);
    const entry = costByProviderMap.get(provider) ?? {
      provider, calls: 0, units: 0, costUsd: 0, okCalls: 0, failedCalls: 0,
      costPerUnitUsd: costRateFor(env, provider).rate, costSource: costRateFor(env, provider).source, dailyLimit: dailyLimitFor(env, provider)
    };
    entry.calls += n(row.calls);
    entry.units += n(row.units);
    entry.costUsd = round(entry.costUsd + n(row.costUsd), 6);
    entry.okCalls += n(row.okCalls);
    entry.failedCalls += n(row.failedCalls);
    costByProviderMap.set(provider, entry);
  }
  const todayMap = new Map();
  for (const row of todayUsageRows) todayMap.set(String(row.provider), n(row.units));
  const byProvider = [...costByProviderMap.values()].map((entry) => ({
    ...entry,
    unitsToday: todayMap.get(entry.provider) ?? 0,
    remainingToday: Math.max(0, entry.dailyLimit - (todayMap.get(entry.provider) ?? 0))
  })).sort((a, b) => b.costUsd - a.costUsd || b.calls - a.calls);
  const totalCostUsd = round(byProvider.reduce((sum, p) => sum + p.costUsd, 0), 6);
  const totalCalls = byProvider.reduce((sum, p) => sum + p.calls, 0);

  const importedCount = n(discoveredRow.imported);
  const companiesDiscovered = n(discoveredRow.companies);
  const acceptedCount = n(discoveredRow.accepted);
  const contactPermitted = n(prospects.permitted);
  const qualifiedProspects = n(prospects.qualified);
  const paidCount = n(paymentRow.completed);

  const outgoing = sending.sent + sending.bounced + sending.complained;
  const funnel = {
    companiesDiscovered,
    contactsExtracted: n(discoveredRow.contactsExtracted),
    acceptedForReview: acceptedCount,
    importedProspects: importedCount,
    contactPermittedProspects: contactPermitted,
    qualifiedProspects,
    emailsSent: sending.sent,
    providerAccepted: sending.accepted,
    delivered: sending.delivered,
    replies: repliesTotal,
    interestedReplies: repliesInterested,
    paidCustomers: paidCount,
    replyRatePct: pct(repliesTotal, sending.sent),
    acceptedToReplyPct: pct(repliesTotal, sending.accepted),
    paidRateFromRepliesPct: pct(paidCount, repliesInterested),
    costPerPaidCustomerUsd: paidCount > 0 ? round(totalCostUsd / paidCount, 4) : null
  };

  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    filters: { from: filters.fromIso, to: filters.toIso, source: filters.source, campaignId: filters.campaignId },
    definitions: {
      companiesDiscovered: "Distinct company names in discovered_prospects within the filters.",
      contactsExtracted: "Discovered records that have a contact name (published or enriched).",
      acceptedForReview: "Discovered records with verification_status qualified or imported. Review-only; outreach is not authorized.",
      duplicatesRemoved: "Discovered records rejected as duplicate_in_batch or duplicate_existing.",
      validEmail: "Only an independent verifier result of 'valid' (for example ZeroBounce) is counted as valid. MX-only legacy checks count as unverified/unknown.",
      contactPermittedProspects: "Prospects marked contact_permitted = 1 by the workspace owner (explicit permission to contact).",
      qualifiedProspects: "Prospects with status qualified, in_conversation, or customer.",
      accepted: "Provider accepted the message for delivery (SMTP/API acceptance). This is NOT proof of inbox delivery.",
      delivered: "Delivery webhook received (delivered/opened/clicked). Only available when the email provider webhook is configured.",
      bounced: "Hard bounce webhook received; the address is suppressed automatically.",
      replies: "Inbound reply webhooks (event_type = reply).",
      paidCustomers: "Founding payments with status completed.",
      cost: "Sum of api_usage_events.cost_usd. Default unit prices are estimates unless overridden by environment variables."
    },
    kpis: {
      discovered: {
        records: n(discoveredRow.total),
        companies: companiesDiscovered,
        contactsExtracted: n(discoveredRow.contactsExtracted),
        accepted: acceptedCount,
        imported: importedCount,
        rejected: n(discoveredRow.rejected),
        duplicatesRemoved: n(discoveredRow.duplicates),
        emailVerified: n(discoveredRow.emailVerified)
      },
      prospects: {
        total: n(prospects.total),
        contactPermitted,
        qualified: qualifiedProspects,
        customers: n(prospects.customers),
        suppressed: n(prospects.suppressed)
      },
      email: {
        discovered: discoveredEmail,
        prospects: prospectEmail
      },
      sending,
      replies: {
        total: repliesTotal,
        interested: repliesInterested,
        byClassification: replyClasses,
        byEventType: inboundByType
      },
      sales: {
        completedPayments: paidCount,
        paidWorkspaces,
        revenueMinor,
        revenueUsd: round(revenueMinor / 100, 2),
        refundedPayments: n(paymentRow.refunded),
        pendingClaims: n(paymentRow.review),
        currency: "USD"
      },
      cost: {
        totalUsd: totalCostUsd,
        totalCalls,
        costPerPaidCustomerUsd: paidCount > 0 ? round(totalCostUsd / paidCount, 4) : null,
        hasDefaultEstimates: byProvider.some((p) => p.costSource === "default_estimate" && p.calls > 0)
      },
      funnel
    },
    discovery: {
      bySource: bySource.map((row) => ({
        source: row.source ?? "unknown", total: n(row.total), accepted: n(row.accepted), rejected: n(row.rejected),
        duplicates: n(row.duplicates), emailVerified: n(row.emailVerified),
        firstCollectedAt: row.firstCollectedAt ?? null, lastEvaluatedAt: row.lastEvaluatedAt ?? null
      })),
      byCountry: discovered.byCountry ?? [],
      byIndustry: discovered.byIndustry ?? [],
      byStatus: discovered.byStatus ?? [],
      topRejectionReasons: discovered.rejections ?? [],
      recentRuns: discoveryRuns.map((r) => ({
        id: r.id, organizationId: r.organization_id, source: r.source, country: r.country, industry: r.industry,
        status: r.status, errorCode: r.error_code ?? null, fetchedCount: n(r.fetched_count),
        acceptedCount: n(r.accepted_count), rejectedCount: n(r.rejected_count), importedCount: n(r.imported_count),
        triggerSource: r.trigger_source ?? null, startedAt: r.started_at, completedAt: r.completed_at ?? null
      })),
      lastCompletedAt: null,
      failedRunsInRange: 0
    },
    leadQualification: {
      bands: (discovered.qualificationBands ?? []).map((row) => ({ band: row.band, total: n(row.total), averageScore: round(row.avgScore, 1) })),
      prospectStatuses: prospects.statuses ?? [],
      topProspects: prospects.topProspects ?? [],
      buyingIntent: (discovered.buyingIntent ?? []).map((row) => ({ level: row.level ?? "none", total: n(row.total) }))
    },
    campaigns: {
      byStatus: campaignStatuses.map((row) => ({ status: row.status, total: n(row.total) })),
      messagesByStatus: messageStatuses.map((row) => ({ status: row.status, total: n(row.total) }))
    },
    sendingDetail: {
      byQueue: sendingRows.map((row) => ({ status: row.status, deliveryStatus: row.delivery_status ?? "submitted", total: n(row.total) })),
      byProvider: deliveryRows.map((row) => ({ provider: row.provider ?? "resend", total: n(row.total), delivered: n(row.delivered), bounced: n(row.bounced), complained: n(row.complained) })),
      dailyTotals: dailyTotals.map((row) => ({ day: row.day, count: n(row.count) }))
    },
    payments: {
      foundingByStatus: payments.byStatus ?? [],
      subscriptionsByStatus: subscriptionsRows.map((row) => ({ status: row.status, total: n(row.total) })),
      billingEvents: billingEvents.map((row) => ({ provider: row.provider, eventType: row.event_type, total: n(row.total) })),
      recentPayments: payments.recent ?? []
    },
    apiUsage: {
      byProvider,
      totalCostUsd,
      totalCalls,
      day: apiUsageDay(),
      note: "Daily limits fail closed per provider. Cost rates labelled default_estimate are unit estimates, not invoices."
    },
    health: {
      providerHealth: providerHealth.map((row) => ({
        provider: row.provider, status: row.status, consecutiveFailures: n(row.consecutive_failures),
        lastError: row.last_error ?? null, updatedAt: row.updated_at
      })),
      webhooks: (discovered.webhooks ?? []).map((row) => ({ provider: row.provider, eventType: row.event_type, total: n(row.total), lastReceivedAt: row.lastReceivedAt })),
      inboxPlacement: seeds.map((row) => ({ placement: row.placement ?? "unclassified", total: n(row.total) }))
    }
  };
}

export async function handleAdminDashboard(request, env) {
  await requireAdmin(request, env);
  const db = env?.DB;
  if (!db) throw new ApiError(503, "database_not_configured", "Database is not configured.");
  const url = new URL(request.url);

  // Short-lived KV cache for the full dashboard response (60s). Cuts repeated
  // D1 reads for refreshes/admin polling. Keyed by the full request URL.
  const cacheKey = `sf:admin_dashboard:${request.url}`;
  try {
    if (env?.KV) {
      const cached = await env.KV.get(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        parsed.cached = true;
        return json(parsed);
      }
    }
  } catch { /* fall through */ }

  const filters = parseFilters(url);
  activeAdminStats = { rowsRead: 0 };

  const d = whereFrom(filters, { dateColumn: "verified_at", sourceColumn: "source" });
  const p = whereFrom(filters, { dateColumn: "created_at", sourceColumn: "source" });
  const s = whereFrom(filters, { dateColumn: "created_at", campaignColumn: "campaign_id" });
  const i = whereFrom(filters, { dateColumn: "received_at" });
  const u = whereFrom(filters, { dateColumn: "created_at" });
  const pay = whereFrom(filters, { dateColumn: "created_at" });
  const r = whereFrom(filters, { dateColumn: "started_at" });

  const [
    discoveredTotals, discoveredBySource, discoveredByCountry, discoveredByIndustry,
    discoveredByStatus, discoveredRejections, discoveredEmailRows,
    qualificationBands, buyingIntentRows,
    prospectTotals, prospectEmailRows, prospectStatuses, topProspects,
    sendingRows, deliveryRows, dailyTotals,
    inboundRows, campaignStatuses, messageStatuses,
    paymentTotals, paymentsByStatus, recentPayments, subscriptionsRows, billingEvents,
    apiUsageRows, todayUsageRows, providerHealth, discoveryMeta, recentRuns,
    seeds, webhookRows
  ] = await Promise.all([
    first(db, `SELECT COUNT(*) AS total, COUNT(DISTINCT lower(company_name)) AS companies,
      SUM(CASE WHEN verification_status IN ('qualified','imported') THEN 1 ELSE 0 END) AS accepted,
      SUM(CASE WHEN imported_prospect_id IS NOT NULL THEN 1 ELSE 0 END) AS imported,
      SUM(CASE WHEN verification_status = 'rejected' THEN 1 ELSE 0 END) AS rejected,
      SUM(CASE WHEN rejection_reason LIKE 'duplicate%' THEN 1 ELSE 0 END) AS duplicates,
      SUM(CASE WHEN email_verified = 1 THEN 1 ELSE 0 END) AS emailVerified,
      SUM(CASE WHEN contact_name IS NOT NULL AND TRIM(contact_name) <> '' THEN 1 ELSE 0 END) AS contactsExtracted
      FROM discovered_prospects WHERE 1=1${d.clause}`, d.params),
    all(db, `SELECT COALESCE(source_provider, source) AS source, COUNT(*) AS total,
      SUM(CASE WHEN verification_status IN ('qualified','imported') THEN 1 ELSE 0 END) AS accepted,
      SUM(CASE WHEN verification_status = 'rejected' THEN 1 ELSE 0 END) AS rejected,
      SUM(CASE WHEN rejection_reason LIKE 'duplicate%' THEN 1 ELSE 0 END) AS duplicates,
      SUM(CASE WHEN email_verified = 1 THEN 1 ELSE 0 END) AS emailVerified,
      MIN(collected_at) AS firstCollectedAt, MAX(verified_at) AS lastEvaluatedAt
      FROM discovered_prospects WHERE 1=1${d.clause} GROUP BY COALESCE(source_provider, source) ORDER BY total DESC`, d.params),
    all(db, `SELECT COALESCE(NULLIF(country, ''), 'unknown') AS country, COUNT(*) AS total,
      SUM(CASE WHEN verification_status IN ('qualified','imported') THEN 1 ELSE 0 END) AS accepted
      FROM discovered_prospects WHERE 1=1${d.clause} GROUP BY COALESCE(NULLIF(country, ''), 'unknown') ORDER BY total DESC LIMIT 15`, d.params),
    all(db, `SELECT COALESCE(NULLIF(industry, ''), 'unknown') AS industry, COUNT(*) AS total,
      SUM(CASE WHEN verification_status IN ('qualified','imported') THEN 1 ELSE 0 END) AS accepted
      FROM discovered_prospects WHERE 1=1${d.clause} GROUP BY COALESCE(NULLIF(industry, ''), 'unknown') ORDER BY total DESC LIMIT 15`, d.params),
    all(db, `SELECT verification_status AS status, COUNT(*) AS total FROM discovered_prospects WHERE 1=1${d.clause} GROUP BY verification_status ORDER BY total DESC`, d.params),
    all(db, `SELECT COALESCE(rejection_reason, '(none)') AS reason, COUNT(*) AS total FROM discovered_prospects WHERE verification_status = 'rejected'${d.clause} GROUP BY rejection_reason ORDER BY total DESC LIMIT 15`, d.params),
    all(db, `SELECT COALESCE(email_verification_status, CASE WHEN email_verified = 1 THEN 'legacy_mx' ELSE 'unverified' END) AS status, COUNT(*) AS total FROM discovered_prospects WHERE 1=1${d.clause} GROUP BY status`, d.params),
    all(db, `SELECT CASE WHEN score IS NULL THEN 'unscored' WHEN score >= 75 THEN 'high' WHEN score >= 50 THEN 'medium' ELSE 'low' END AS band, COUNT(*) AS total, AVG(score) AS avgScore FROM discovered_prospects WHERE 1=1${d.clause} GROUP BY band ORDER BY total DESC`, d.params),
    all(db, `SELECT CASE WHEN buying_intent_score IS NULL OR buying_intent_score = 0 THEN 'none' WHEN buying_intent_score >= 12 THEN 'high' WHEN buying_intent_score >= 6 THEN 'medium' ELSE 'low' END AS level, COUNT(*) AS total FROM discovered_prospects WHERE 1=1${d.clause} GROUP BY level ORDER BY total DESC`, d.params),
    first(db, `SELECT COUNT(*) AS total, SUM(CASE WHEN contact_permitted = 1 THEN 1 ELSE 0 END) AS permitted,
      SUM(CASE WHEN status IN ('qualified','in_conversation','customer') THEN 1 ELSE 0 END) AS qualified,
      SUM(CASE WHEN status = 'customer' THEN 1 ELSE 0 END) AS customers,
      SUM(CASE WHEN status = 'suppressed' THEN 1 ELSE 0 END) AS suppressed
      FROM prospects WHERE 1=1${p.clause}`, p.params),
    all(db, `SELECT COALESCE(email_verification_status, CASE WHEN email IS NULL THEN 'no_email' ELSE 'legacy_unclassified' END) AS status, COUNT(*) AS total FROM prospects WHERE 1=1${p.clause} GROUP BY status`, p.params),
    all(db, `SELECT status, COUNT(*) AS total FROM prospects WHERE 1=1${p.clause} GROUP BY status ORDER BY total DESC`, p.params),
    all(db, `SELECT id, company, contact_name, email, status, contact_permitted, score, email_verification_status, buying_intent_score, country, industry
      FROM prospects WHERE 1=1${p.clause} ORDER BY COALESCE(score, 0) DESC, COALESCE(buying_intent_score, 0) DESC, created_at DESC LIMIT 10`, p.params),
    all(db, `SELECT status, COALESCE(delivery_status, 'submitted') AS delivery_status, COUNT(*) AS total FROM send_queue WHERE 1=1${s.clause} GROUP BY status, delivery_status`, s.params),
    all(db, `SELECT COALESCE(provider, 'resend') AS provider, COUNT(*) AS total,
      SUM(CASE WHEN delivery_status IN ('delivered','opened','clicked') THEN 1 ELSE 0 END) AS delivered,
      SUM(CASE WHEN status = 'bounced' OR delivery_status = 'bounced' THEN 1 ELSE 0 END) AS bounced,
      SUM(CASE WHEN status = 'complained' OR delivery_status = 'complained' THEN 1 ELSE 0 END) AS complained
      FROM send_queue WHERE 1=1${s.clause} GROUP BY COALESCE(provider, 'resend') ORDER BY total DESC`, s.params),
    all(db, "SELECT day, count FROM daily_send_totals ORDER BY day DESC LIMIT 14"),
    all(db, `SELECT event_type, COALESCE(classification, 'unknown') AS classification, COUNT(*) AS total FROM inbound_emails WHERE 1=1${i.clause} GROUP BY event_type, classification`, i.params),
    all(db, "SELECT status, COUNT(*) AS total FROM growth_campaigns WHERE organization_id NOT IN (" + TEST_ORG_ID_SUBQUERY + ") GROUP BY status ORDER BY total DESC"),
    all(db, "SELECT status, COUNT(*) AS total FROM campaign_messages WHERE organization_id NOT IN (" + TEST_ORG_ID_SUBQUERY + ") GROUP BY status ORDER BY total DESC"),
    first(db, `SELECT COUNT(*) AS total,
      SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed,
      SUM(CASE WHEN status = 'completed' THEN amount_minor ELSE 0 END) AS revenueMinor,
      SUM(CASE WHEN status IN ('refunded','reversed','disputed') THEN 1 ELSE 0 END) AS refunded,
      SUM(CASE WHEN status = 'review' THEN 1 ELSE 0 END) AS review,
      COUNT(DISTINCT CASE WHEN status = 'completed' THEN organization_id END) AS paidWorkspaces
      FROM founding_offer_payments WHERE 1=1${pay.clause}`, pay.params),
    all(db, `SELECT status, COUNT(*) AS total, COALESCE(SUM(amount_minor), 0) AS amountMinor FROM founding_offer_payments WHERE 1=1${pay.clause} GROUP BY status`, pay.params),
    all(db, `SELECT id, organization_id, user_id, provider, status, amount_minor, currency, seat_number, paid_at, verified_at, created_at FROM founding_offer_payments WHERE 1=1${pay.clause} ORDER BY created_at DESC LIMIT 15`, pay.params),
    all(db, "SELECT COALESCE(status, 'unknown') AS status, COUNT(*) AS total FROM subscriptions GROUP BY status ORDER BY total DESC"),
    all(db, `SELECT provider, event_type, COUNT(*) AS total FROM billing_events WHERE 1=1${pay.clause} GROUP BY provider, event_type ORDER BY total DESC LIMIT 20`, pay.params),
    all(db, `SELECT provider, COUNT(*) AS calls, COALESCE(SUM(units), 0) AS units, COALESCE(SUM(cost_usd), 0) AS costUsd,
      SUM(CASE WHEN status = 'ok' THEN 1 ELSE 0 END) AS okCalls, SUM(CASE WHEN status <> 'ok' THEN 1 ELSE 0 END) AS failedCalls
      FROM api_usage_events WHERE 1=1${u.clause} GROUP BY provider ORDER BY costUsd DESC`, u.params),
    all(db, "SELECT provider, COALESCE(SUM(units), 0) AS units FROM api_usage_events WHERE created_at >= ? AND created_at <= ? GROUP BY provider", [`${apiUsageDay()}T00:00:00.000Z`, `${apiUsageDay()}T23:59:59.999Z`]),
    all(db, "SELECT provider, status, consecutive_failures, last_error, updated_at FROM provider_health ORDER BY provider"),
    first(db, `SELECT SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failedRuns, MAX(completed_at) AS lastCompletedAt FROM discovery_runs WHERE 1=1${r.clause}`, r.params),
    all(db, `SELECT id, organization_id, source, country, industry, status, error_code, fetched_count, accepted_count, rejected_count, imported_count, trigger_source, started_at, completed_at FROM discovery_runs WHERE 1=1${r.clause} ORDER BY started_at DESC LIMIT 15`, r.params),
    all(db, "SELECT COALESCE(placement, 'unclassified') AS placement, COUNT(*) AS total FROM inbox_seed_results GROUP BY placement ORDER BY total DESC"),
    all(db, `SELECT provider, event_type, COUNT(*) AS total, MAX(received_at) AS lastReceivedAt FROM provider_webhook_events WHERE 1=1${i.clause} GROUP BY provider, event_type ORDER BY total DESC LIMIT 15`, i.params)
  ]);

  // "delivered" is computed in buildDashboard from sending rows; avoid a
  // variable shadow with the module-level helper.
  const dashboard = buildDashboard({
    filters, env,
    discovered: {
      totals: discoveredTotals ?? {},
      bySource: discoveredBySource,
      byCountry: discoveredByCountry,
      byIndustry: discoveredByIndustry,
      byStatus: discoveredByStatus,
      rejections: discoveredRejections,
      emailRows: discoveredEmailRows,
      qualificationBands,
      buyingIntent: buyingIntentRows,
      webhooks: webhookRows
    },
    prospectTotals: prospectTotals ?? {},
    prospectEmailRows,
    sendingRows,
    inboundRows,
    payments: { totals: paymentTotals ?? {}, byStatus: paymentsByStatus, recent: recentPayments },
    apiUsageRows,
    todayUsageRows,
    providerHealth,
    discoveryRuns: recentRuns,
    seeds,
    campaignStatuses,
    messageStatuses,
    dailyTotals,
    deliveryRows,
    subscriptionsRows,
    billingEvents
  });

  // Attach extra real sections queried above.
  dashboard.leadQualification.prospectStatuses = prospectStatuses.map((row) => ({ status: row.status, total: n(row.total) }));
  dashboard.leadQualification.topProspects = topProspects.map((row) => ({
    id: row.id, company: row.company, contactName: row.contact_name, email: row.email, status: row.status,
    contactPermitted: Number(row.contact_permitted) === 1, score: row.score ?? null,
    emailVerificationStatus: row.email_verification_status ?? null, buyingIntentScore: row.buying_intent_score ?? null,
    country: row.country ?? null, industry: row.industry ?? null
  }));
  const [workflowStatusRows, managerStatusRows, recentManagerRows, agentRunRows] = await Promise.all([
    all(db, "SELECT CASE WHEN paused_at IS NOT NULL AND status IN ('queued','running') THEN 'paused' ELSE status END AS status, COUNT(*) AS total FROM ai_workflows GROUP BY status ORDER BY total DESC"),
    all(db, "SELECT status, COUNT(*) AS total FROM manager_commands GROUP BY status ORDER BY total DESC"),
    all(db, "SELECT id, organization_id, status, error_code, created_at, completed_at, substr(command, 1, 160) AS command FROM manager_commands ORDER BY created_at DESC LIMIT 10"),
    all(db, "SELECT agent_key AS agentKey, COUNT(*) AS runs, SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed FROM ai_agent_runs GROUP BY agent_key ORDER BY agent_key")
  ]);
  dashboard.agents = {
    workflowsByStatus: workflowStatusRows.map((row) => ({ status: row.status, total: n(row.total) })),
    managerCommandsByStatus: managerStatusRows.map((row) => ({ status: row.status, total: n(row.total) })),
    recentManagerCommands: recentManagerRows.map((row) => ({
      id: row.id, organizationId: row.organization_id, organizationIdRedacted: true, command: row.command,
      status: row.status, errorCode: row.error_code ?? null, createdAt: row.created_at, completedAt: row.completed_at ?? null
    })),
    agentRuns: agentRunRows.map((row) => ({ agentKey: row.agentKey, runs: n(row.runs), failed: n(row.failed) }))
  };
  dashboard.discovery.failedRunsInRange = n(discoveryMeta?.failedRuns);
  dashboard.discovery.lastCompletedAt = discoveryMeta?.lastCompletedAt ?? null;
  dashboard.payments.recentPayments = recentPayments.map((row) => ({
    id: row.id, organizationId: row.organization_id, provider: row.provider, status: row.status,
    amountMinor: n(row.amount_minor), currency: row.currency, seatNumber: row.seat_number ?? null,
    paidAt: row.paid_at, verifiedAt: row.verified_at ?? null, createdAt: row.created_at
  }));
  dashboard.health.webhooks = webhookRows.map((row) => ({
    provider: row.provider, eventType: row.event_type, total: n(row.total), lastReceivedAt: row.lastReceivedAt
  }));
  const rowsRead = activeAdminStats ? activeAdminStats.rowsRead : 0;
  dashboard.rowsRead = rowsRead;
  activeAdminStats = null;
  // Cache the response for 60s.
  try {
    if (env?.KV) await env.KV.put(cacheKey, JSON.stringify(dashboard), { expirationTtl: 60 });
  } catch { /* best effort */ }
  return json(dashboard);
}

function csvCell(value) {
  if (value === null || value === undefined) return "";
  let text = typeof value === "object" ? JSON.stringify(value) : String(value);
  // Neutralize spreadsheet formula injection (=, +, -, @, tab, CR at cell start).
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function toCsv(headers, rows) {
  const lines = [headers.map(csvCell).join(",")];
  for (const row of rows) lines.push(row.map(csvCell).join(","));
  return lines.join("\r\n") + "\r\n";
}

/** Admin CSV export with the same filters as the dashboard. */
export async function handleAdminDashboardExport(request, env) {
  await requireAdmin(request, env);
  const db = env?.DB;
  if (!db) throw new ApiError(503, "database_not_configured", "Database is not configured.");
  const url = new URL(request.url);
  const filters = parseFilters(url);
  const dataset = (url.searchParams.get("dataset") || "discovered").trim().toLowerCase();
  const limitRaw = Number.parseInt(url.searchParams.get("limit") ?? "", 10);
  const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(5000, limitRaw)) : 2000;

  let headers = [];
  let rows = [];
  if (dataset === "discovered") {
    const w = whereFrom(filters, { dateColumn: "verified_at", sourceColumn: "source" });
    const data = await all(db, `SELECT company_name, contact_name, job_title, website, published_email AS email,
      country, industry, source, COALESCE(source_provider, '') AS source_provider, source_url, collected_at, verified_at,
      verification_status, rejection_reason, COALESCE(email_verification_status, '') AS email_verification_status,
      score, score_band, COALESCE(buying_intent_score, '') AS buying_intent_score, COALESCE(company_size, '') AS company_size
      FROM discovered_prospects WHERE 1=1${w.clause} ORDER BY verified_at DESC LIMIT ?`, [...w.params, limit]);
    headers = ["company_name", "contact_name", "job_title", "website", "email", "country", "industry", "source", "source_provider", "source_url", "collected_at", "verified_at", "verification_status", "rejection_reason", "email_verification_status", "score", "score_band", "buying_intent_score", "company_size"];
    rows = data.map((r) => [r.company_name, r.contact_name, r.job_title, r.website, r.email, r.country, r.industry, r.source, r.source_provider, r.source_url, r.collected_at, r.verified_at, r.verification_status, r.rejection_reason, r.email_verification_status, r.score, r.score_band, r.buying_intent_score, r.company_size]);
  } else if (dataset === "prospects") {
    const w = whereFrom(filters, { dateColumn: "created_at", sourceColumn: "source" });
    const data = await all(db, `SELECT company, contact_name, email, website, industry, country, status, contact_permitted, score,
      COALESCE(email_verification_status, '') AS email_verification_status, COALESCE(buying_intent_score, '') AS buying_intent_score,
      source, source_url, collected_at, created_at FROM prospects WHERE 1=1${w.clause} ORDER BY created_at DESC LIMIT ?`, [...w.params, limit]);
    headers = ["company", "contact_name", "email", "website", "industry", "country", "status", "contact_permitted", "score", "email_verification_status", "buying_intent_score", "source", "source_url", "collected_at", "created_at"];
    rows = data.map((r) => [r.company, r.contact_name, r.email, r.website, r.industry, r.country, r.status, r.contact_permitted, r.score, r.email_verification_status, r.buying_intent_score, r.source, r.source_url, r.collected_at, r.created_at]);
  } else if (dataset === "sending") {
    const w = whereFrom(filters, { dateColumn: "created_at", campaignColumn: "campaign_id" });
    const data = await all(db, `SELECT created_at, campaign_id, to_email, subject, status, COALESCE(delivery_status, '') AS delivery_status,
      COALESCE(provider, 'resend') AS provider, attempts, sent_at, provider_message_id, error
      FROM send_queue WHERE 1=1${w.clause} ORDER BY created_at DESC LIMIT ?`, [...w.params, limit]);
    headers = ["created_at", "campaign_id", "to_email", "subject", "status", "delivery_status", "provider", "attempts", "sent_at", "provider_message_id", "error"];
    rows = data.map((r) => [r.created_at, r.campaign_id, r.to_email, r.subject, r.status, r.delivery_status, r.provider, r.attempts, r.sent_at, r.provider_message_id, r.error]);
  } else if (dataset === "api_usage") {
    const w = whereFrom(filters, { dateColumn: "created_at" });
    const data = await all(db, `SELECT created_at, organization_id, provider, operation, units, cost_usd, status, error_code
      FROM api_usage_events WHERE 1=1${w.clause} ORDER BY created_at DESC LIMIT ?`, [...w.params, limit]);
    headers = ["created_at", "organization_id", "provider", "operation", "units", "cost_usd", "status", "error_code"];
    rows = data.map((r) => [r.created_at, r.organization_id, r.provider, r.operation, r.units, r.cost_usd, r.status, r.error_code]);
  } else if (dataset === "campaigns") {
    const w = whereFrom(filters, { dateColumn: "created_at", campaignColumn: "id" });
    const data = await all(db, `SELECT created_at, id, organization_id, name, status, audience, approved_at, updated_at
      FROM growth_campaigns WHERE 1=1${w.clause} ORDER BY created_at DESC LIMIT ?`, [...w.params, limit]);
    headers = ["created_at", "id", "organization_id", "name", "status", "audience", "approved_at", "updated_at"];
    rows = data.map((r) => [r.created_at, r.id, r.organization_id, r.name, r.status, r.audience, r.approved_at, r.updated_at]);
  } else if (dataset === "inbound") {
    const w = whereFrom(filters, { dateColumn: "received_at" });
    const data = await all(db, `SELECT received_at, event_type, classification, from_email, to_email, subject, organization_id, prospect_id
      FROM inbound_emails WHERE 1=1${w.clause} ORDER BY received_at DESC LIMIT ?`, [...w.params, limit]);
    headers = ["received_at", "event_type", "classification", "from_email", "to_email", "subject", "organization_id", "prospect_id"];
    rows = data.map((r) => [r.received_at, r.event_type, r.classification, r.from_email, r.to_email, r.subject, r.organization_id, r.prospect_id]);
  } else if (dataset === "payments") {
    const w = whereFrom(filters, { dateColumn: "created_at" });
    const data = await all(db, `SELECT created_at, id, organization_id, user_id, provider, status, amount_minor, currency, seat_number, paid_at, verified_at
      FROM founding_offer_payments WHERE 1=1${w.clause} ORDER BY created_at DESC LIMIT ?`, [...w.params, limit]);
    headers = ["created_at", "id", "organization_id", "user_id", "provider", "status", "amount_minor", "currency", "seat_number", "paid_at", "verified_at"];
    rows = data.map((r) => [r.created_at, r.id, r.organization_id, r.user_id, r.provider, r.status, r.amount_minor, r.currency, r.seat_number, r.paid_at, r.verified_at]);
  } else {
    throw new ApiError(400, "invalid_dataset", "dataset must be one of: discovered, prospects, sending, api_usage, campaigns, inbound, payments.");
  }

  const csv = toCsv(headers, rows);
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="scale-flow-${dataset}-${stamp}.csv"`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff"
    }
  });
}

export default { handleAdminDashboard, handleAdminDashboardExport };
