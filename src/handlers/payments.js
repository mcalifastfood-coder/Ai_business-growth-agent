import { ApiError, clientIp, enforceRateLimit, isIsoTimestamp, json, newId, readJson, utcMonth } from "../http.js";
import { recordAudit } from "../audit.js";
import { billingStatus, FOUNDING_OFFER, normalizePlan, PLAN_CATALOG, publicFoundingOffer, quotasForPlan } from "../plan-catalog.js";
import { getOrganization, getUsageMap } from "../store.js";
import { resolveEffectivePlan } from "../entitlements.js";
import {
  createFoundingPaymentClaim, createInvoiceForPayment, getFoundingOfferAvailability,
  releaseFoundingPayment, verifyClaimedPayment
} from "../founding-payment-store.js";
import { requireSession, requireAction, requireRole } from "../session-guard.js";
import { requireAdmin } from "./admin.js";

const TX_PATTERN = /^[A-Za-z0-9._:-]{6,128}$/;
const RELEASE_STATUSES = new Set(["refunded", "reversed", "disputed"]);

function maskTransactionId(value) {
  if (typeof value !== "string" || !value) return null;
  if (value.length <= 6) return "••••";
  return "••••" + value.slice(-6);
}

function publicPayment(row) {
  return {
    id: row.id,
    status: row.status,
    provider: row.provider,
    providerTransactionIdMasked: maskTransactionId(row.provider_transaction_id),
    offerCode: row.offer_code,
    amountMinor: Number(row.amount_minor),
    currency: row.currency,
    seatNumber: row.seat_number === null || row.seat_number === undefined ? null : Number(row.seat_number),
    paidAt: row.paid_at,
    verifiedAt: row.verified_at ?? null,
    accessStartsAt: row.access_starts_at ?? null,
    accessExpiresAt: row.access_expires_at ?? null,
    reviewNote: row.review_note ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function publicInvoice(row) {
  return {
    id: row.id,
    number: row.number,
    paymentId: row.payment_id ?? null,
    description: row.description,
    amountMinor: Number(row.amount_minor),
    currency: row.currency,
    status: row.status,
    issuedAt: row.issued_at
  };
}

/** Public offer availability derived from persisted verified payments only. */
export async function handleFoundingOffer(request, env) {
  const availability = await getFoundingOfferAvailability(env.DB);
  const billing = billingStatus(env);
  const automatic = billing.automaticPayments;
  return json({
    offer: publicFoundingOffer(),
    availability,
    billing,
    checkout: {
      automatic,
      mode: billing.polar.mode,
      liveChargesEnabled: billing.liveChargesEnabled,
      createOrderEndpoint: "POST /api/billing/polar/checkout",
      captureEndpoint: null,
      requiresRole: "owner"
    },
    steps: automatic
      ? [
          "Sign in as a workspace owner and open Billing.",
          "Click Buy Now. The server creates a Polar Checkout session for USD 149.00 and redirects you to Polar Checkout.",
          "Approve the payment at Polar. Polar returns you to the app after payment.",
          "Access and your seat activate automatically only after Polar confirms a completed USD 149.00 payment through the verified webhook."
        ]
      : [
          "Automatic Polar checkout is not enabled on this deployment right now.",
          "Sign in, open Billing, and follow the payment steps shown there for your workspace.",
          "Access is activated only after Polar confirms a completed USD 149.00 payment for your workspace."
        ],
    verificationNote: "Access is never granted from a browser redirect or a submitted claim. A Founding 100 seat and 365 days of access are granted only after Polar confirms a completed payment of USD 149.00 for this workspace through the signature-verified Polar webhook. A refund, reversal, or dispute releases the seat."
  });
}

/** Authenticated billing summary for the workspace: plan, offer, payments, invoices. */
export async function handleBillingSummary(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "read");
  const orgId = auth.principal.tenantId;
  const now = new Date();
  const [org, effective, usageMap, availability, paymentsResult, invoicesResult, aiAgg] = await Promise.all([
    getOrganization(env.DB, orgId),
    resolveEffectivePlan(env.DB, orgId, now),
    getUsageMap(env.DB, orgId, utcMonth(now)),
    getFoundingOfferAvailability(env.DB),
    env.DB.prepare("SELECT * FROM founding_offer_payments WHERE organization_id = ? ORDER BY created_at DESC LIMIT 20").bind(orgId).all(),
    env.DB.prepare("SELECT * FROM billing_invoices WHERE organization_id = ? ORDER BY issued_at DESC LIMIT 20").bind(orgId).all(),
    env.DB.prepare("SELECT COUNT(*) AS runs, COALESCE(SUM(estimated_tokens), 0) AS tokens FROM ai_agent_runs WHERE organization_id = ? AND created_at >= ?").bind(orgId, utcMonth(now) + "-01T00:00:00.000Z").first()
  ]);
  return json({
    organization: { id: org.id, name: org.name, storedPlan: normalizePlan(org.plan) },
    plan: {
      key: effective.plan,
      name: PLAN_CATALOG[effective.plan].name,
      source: effective.source,
      priceMonthlyUsd: PLAN_CATALOG[effective.plan].priceMonthlyUsd,
      quotas: quotasForPlan(effective.plan),
      entitlement: effective.entitlement
    },
    usage: usageMap,
    aiUsage: { runsThisMonth: Number(aiAgg?.runs ?? 0), estimatedTokensThisMonth: Number(aiAgg?.tokens ?? 0) },
    foundingOffer: publicFoundingOffer(),
    availability,
    billing: billingStatus(env),
    payments: (paymentsResult?.results ?? []).map(publicPayment),
    invoices: (invoicesResult?.results ?? []).map(publicInvoice),
    canClaim: auth.principal.role === "owner",
    note: "A Founding 100 seat and 365 days of access are granted only after Polar confirms a completed USD 149.00 payment for this workspace. A browser redirect or a submitted claim does not activate access. The offer is a one-time $149 payment for 365 days with no auto-renew."
  });
}

/** Workspace owner submits a payment claim. No access is granted here. */
export async function handlePaymentClaim(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "manage_billing");
  requireRole(auth, ["owner"]);
  const orgId = auth.principal.tenantId;
  await enforceRateLimit(env, { bucket: "payment_claim_org", key: orgId, limit: 10, windowSeconds: 3600 });
  const body = await readJson(request);
  const transactionId = typeof body.transactionId === "string"
    ? body.transactionId.trim()
    : (typeof body.orderId === "string" ? body.orderId.trim() : "");
  if (!TX_PATTERN.test(transactionId)) {
    throw new ApiError(400, "invalid_transaction_id", "Enter the payment transaction ID (6 to 128 letters, digits, dots, dashes, underscores, or colons).");
  }
  let paidAt = new Date();
  if (body.paidAt !== undefined && body.paidAt !== null && body.paidAt !== "") {
    if (!isIsoTimestamp(body.paidAt)) throw new ApiError(400, "invalid_paid_at", "Payment date must be an ISO date-time.");
    paidAt = new Date(body.paidAt);
    if (paidAt.getTime() > Date.now() + 10 * 60 * 1000) throw new ApiError(400, "invalid_paid_at", "Payment date cannot be in the future.");
    if (paidAt.getTime() < Date.now() - 120 * 24 * 3600 * 1000) throw new ApiError(400, "invalid_paid_at", "Payment date is too old for this offer.");
  }
  const availability = await getFoundingOfferAvailability(env.DB);
  if (availability.soldOut) {
    throw new ApiError(409, "offer_sold_out", "All 100 Founding seats are taken. No new claim can be accepted.");
  }
  const now = new Date();
  const paymentId = newId("pay");
  const claim = await createFoundingPaymentClaim(env.DB, {
    id: paymentId,
    userId: auth.principal.userId,
    organizationId: orgId,
    providerTransactionId: transactionId,
    paidAt: paidAt.toISOString(),
    now
  });
  if (!claim.created) {
    if (claim.reason === "duplicate_transaction") {
      throw new ApiError(409, "duplicate_transaction", "This transaction ID is already recorded. Contact support if you think this is a mistake.");
    }
    throw new ApiError(500, "claim_failed", "The payment claim could not be saved. Try again.");
  }
  await recordAudit(env.DB, {
    organizationId: orgId,
    actorUserId: auth.principal.userId,
    action: "billing.payment_claimed",
    resourceType: "founding_payment",
    resourceId: paymentId,
    metadata: { transactionSuffix: transactionId.slice(-6), status: "review" }
  });
  return json({
    ok: true,
    payment: { id: paymentId, status: "review", paidAt: paidAt.toISOString(), amountMinor: FOUNDING_OFFER.amountMinor, currency: FOUNDING_OFFER.currency },
    accessGranted: false,
    message: "Payment claim submitted for merchant verification. Access is activated only after the merchant confirms this transaction. You will see the seat and 365-day expiry in Billing after verification."
  }, 201);
}

export async function handleAdminPaymentsList(request, env, url) {
  await requireAdmin(request, env);
  const limitRaw = Number.parseInt(url.searchParams.get("limit") ?? "", 10);
  const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(200, limitRaw)) : 100;
  const statusFilter = url.searchParams.get("status") ?? "";
  const allowed = new Set(["review", "completed", "refunded", "reversed", "disputed"]);
  const rows = allowed.has(statusFilter)
    ? await env.DB.prepare(`
        SELECT p.*, o.name AS organizationName, u.email AS ownerEmail
        FROM founding_offer_payments p
        LEFT JOIN organizations o ON o.id = p.organization_id
        LEFT JOIN users u ON u.id = p.user_id
        WHERE p.status = ? ORDER BY p.created_at DESC LIMIT ?
      `).bind(statusFilter, limit).all()
    : await env.DB.prepare(`
        SELECT p.*, o.name AS organizationName, u.email AS ownerEmail
        FROM founding_offer_payments p
        LEFT JOIN organizations o ON o.id = p.organization_id
        LEFT JOIN users u ON u.id = p.user_id
        ORDER BY p.created_at DESC LIMIT ?
      `).bind(limit).all();
  const [availability, invoiceCount] = await Promise.all([
    getFoundingOfferAvailability(env.DB),
    env.DB.prepare("SELECT COUNT(*) AS total FROM billing_invoices WHERE status = 'paid'").first()
  ]);
  return json({
    availability,
    paidInvoices: Number(invoiceCount?.total ?? 0),
    payments: (rows?.results ?? []).map((row) => ({
      ...publicPayment(row),
      organizationId: row.organization_id ?? null,
      organizationName: row.organizationName ?? null,
      ownerEmail: row.ownerEmail ?? null,
      providerTransactionId: row.provider_transaction_id,
      verifiedBy: row.verified_by ?? null
    }))
  });
}

/**
 * Manual merchant verification of a payment claim. The operator must
 * confirm that they checked the transaction.
 * This attestation is the only way a seat and 365-day access are granted.
 */
export async function handleAdminPaymentVerify(request, env, paymentId) {
  await requireAdmin(request, env);
  await enforceRateLimit(env, { bucket: "admin_payment_verify", key: clientIp(request), limit: 60, windowSeconds: 900 });
  const body = await readJson(request);
  const confirmed = body.confirmedInPolar === true && body.amountMatches === true && body.noAutoRenewAcknowledged === true;
  if (!confirmed) {
    throw new ApiError(400, "confirmation_required", "Confirm all three checks before verifying: you matched the transaction, the amount is USD 149.00, and the offer has no auto-renew.");
  }
  if (body.paidAt !== undefined && body.paidAt !== null && body.paidAt !== "" && !isIsoTimestamp(body.paidAt)) {
    throw new ApiError(400, "invalid_paid_at", "Payment date must be an ISO date-time.");
  }
  if (body.note !== undefined && (typeof body.note !== "string" || body.note.length > 300)) {
    throw new ApiError(400, "invalid_note", "Verification note must be at most 300 characters.");
  }
  const row = await env.DB.prepare("SELECT * FROM founding_offer_payments WHERE id = ? LIMIT 1").bind(paymentId).first();
  if (!row) throw new ApiError(404, "not_found", "Payment claim not found.");
  if (!row.organization_id) throw new ApiError(409, "invalid_state", "Payment claim is not linked to a workspace.");
  const now = new Date();
  const result = await verifyClaimedPayment(env.DB, {
    paymentId,
    organizationId: row.organization_id,
    adminActor: "admin_key",
    note: typeof body.note === "string" ? body.note : null,
    paidAt: body.paidAt ? body.paidAt : null,
    now
  });
  if (!result.verified) {
    const messages = {
      not_found: [404, "Payment claim not found."],
      already_verified: [409, "This payment claim is already verified."],
      invalid_state: [409, "Only claims in review can be verified."],
      offer_sold_out: [409, "All 100 Founding seats are already taken."],
      paid_at_in_future: [400, "Verified payment date cannot be in the future."],
      claim_not_pending: [409, "This claim could not be verified in its current state."]
    };
    const [status, message] = messages[result.reason] ?? [409, "This payment claim could not be verified."];
    throw new ApiError(status, result.reason || "verification_failed", message);
  }
  const invoice = await createInvoiceForPayment(env.DB, { payment: result.payment, now });
  await recordAudit(env.DB, {
    organizationId: row.organization_id,
    actorType: "platform_admin",
    actorUserId: "admin_key",
    action: "billing.payment_verified",
    resourceType: "founding_payment",
    resourceId: paymentId,
    metadata: { seatNumber: Number(result.payment.seat_number), amountMinor: 14900, currency: "USD", accessExpiresAt: result.payment.access_expires_at }
  });
  const effective = await resolveEffectivePlan(env.DB, row.organization_id);
  return json({
    ok: true,
    payment: publicPayment(result.payment),
    invoice: invoice ? publicInvoice(invoice) : null,
    effectivePlan: effective.plan,
    entitlement: effective.entitlement,
    message: `Payment verified. Seat ${result.payment.seat_number} assigned with access until ${result.payment.access_expires_at}.`
  });
}

export async function handleAdminPaymentRelease(request, env, paymentId) {
  await requireAdmin(request, env);
  const body = await readJson(request);
  if (!RELEASE_STATUSES.has(body.status)) {
    throw new ApiError(400, "invalid_status", "Status must be refunded, reversed, or disputed.");
  }
  if (body.note !== undefined && (typeof body.note !== "string" || body.note.length > 300)) {
    throw new ApiError(400, "invalid_note", "Note must be at most 300 characters.");
  }
  const row = await env.DB.prepare("SELECT * FROM founding_offer_payments WHERE id = ? LIMIT 1").bind(paymentId).first();
  if (!row) throw new ApiError(404, "not_found", "Payment not found.");
  if (!row.organization_id) throw new ApiError(409, "invalid_state", "Payment is not linked to a workspace.");
  const result = await releaseFoundingPayment(env.DB, {
    paymentId,
    organizationId: row.organization_id,
    status: body.status,
    adminActor: "admin_key",
    note: typeof body.note === "string" ? body.note : null
  });
  if (!result.released) {
    throw new ApiError(409, result.reason === "not_found" ? "not_found" : "invalid_state", "Only a completed payment can be released.");
  }
  await recordAudit(env.DB, {
    organizationId: row.organization_id,
    actorType: "platform_admin",
    actorUserId: "admin_key",
    action: "billing.payment_released",
    resourceType: "founding_payment",
    resourceId: paymentId,
    metadata: { status: body.status, seatReleased: Number(result.payment.seat_number) }
  });
  return json({
    ok: true,
    payment: publicPayment(result.payment),
    message: `Payment marked ${body.status}. The seat is released and the paid invoice is voided.`
  });
}

/** Super Admin: change the stored plan of a workspace. */
export async function handleAdminOrganizationPlan(request, env, organizationId) {
  await requireAdmin(request, env);
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(organizationId)) throw new ApiError(404, "not_found", "Workspace not found.");
  const org = await env.DB.prepare("SELECT id, name, plan FROM organizations WHERE id = ? LIMIT 1").bind(organizationId).first();
  if (!org) throw new ApiError(404, "not_found", "Workspace not found.");
  const body = await readJson(request);
  if (!Object.hasOwn(PLAN_CATALOG, body.plan)) {
    throw new ApiError(400, "invalid_plan", "Plan must be starter, pro, or agency.");
  }
  const nowIso = new Date().toISOString();
  await env.DB.prepare("UPDATE organizations SET plan = ?, updated_at = ? WHERE id = ?").bind(body.plan, nowIso, organizationId).run();
  await recordAudit(env.DB, {
    organizationId,
    actorType: "platform_admin",
    actorUserId: "admin_key",
    action: "admin.plan_changed",
    resourceType: "organization",
    resourceId: organizationId,
    metadata: { previousPlan: org.plan, newPlan: body.plan }
  });
  const effective = await resolveEffectivePlan(env.DB, organizationId);
  return json({
    ok: true,
    organizationId,
    storedPlan: body.plan,
    effectivePlan: effective.plan,
    planSource: effective.source,
    message: effective.source === "founding_100"
      ? "Stored plan updated. This workspace still has active Founding 100 access, which grants Agency limits until it expires."
      : "Stored plan updated."
  });
}

/** Public platform stats derived from persisted rows only. */
const PUBLIC_STATS_MEMO = new WeakMap();

export async function handlePublicStats(request, env) {
  const now = Date.now();
  const memCached = PUBLIC_STATS_MEMO.get(env);
  if (memCached && now - memCached.at < 60000) return json(memCached.payload);
  const db = env?.DB;
  if (!db) return json({ prospectsDiscovered: 0, emailsVerified: 0, agentRuns: 0 });
  const kvKey = "sf:public_stats:v1";
  try {
    const cached = await env?.KV?.get?.(kvKey);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (parsed && typeof parsed === "object") {
        PUBLIC_STATS_MEMO.set(env, { payload: parsed, at: now });
        return json(parsed);
      }
    }
  } catch { /* fall through */ }
  const [prospects, verified, runs] = await Promise.all([
    db.prepare("SELECT COUNT(*) AS total FROM prospects").first(),
    db.prepare("SELECT COUNT(*) AS total FROM prospects WHERE email_verification_status = 'valid'").first(),
    db.prepare("SELECT COUNT(*) AS total FROM ai_agent_runs WHERE status = 'completed'").first()
  ]);
  const payload = {
    prospectsDiscovered: Number(prospects?.total) || 0,
    emailsVerified: Number(verified?.total) || 0,
    agentRuns: Number(runs?.total) || 0
  };
  try { await env?.KV?.put?.(kvKey, JSON.stringify(payload), { expirationTtl: 60 }); } catch { /* best effort */ }
  PUBLIC_STATS_MEMO.set(env, { payload, at: Date.now() });
  return json(payload);
}

/** Super Admin: AI usage and error overview from ai_agent_runs. */
export async function handleAdminAiUsage(request, env, url) {
  await requireAdmin(request, env);
  const month = utcMonth();
  const [totals, byAgent, byOrg, recentFailures] = await Promise.all([
    env.DB.prepare(`
      SELECT COUNT(*) AS runs,
        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed,
        COALESCE(SUM(estimated_tokens), 0) AS estimatedTokens,
        COALESCE(SUM(input_chars), 0) AS inputChars,
        COALESCE(SUM(output_chars), 0) AS outputChars,
        COALESCE(AVG(latency_ms), 0) AS avgLatencyMs
      FROM ai_agent_runs
    `).first(),
    env.DB.prepare(`
      SELECT agent_key AS agentKey, model, COUNT(*) AS runs,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed,
        COALESCE(SUM(estimated_tokens), 0) AS estimatedTokens,
        COALESCE(AVG(latency_ms), 0) AS avgLatencyMs
      FROM ai_agent_runs GROUP BY agent_key, model ORDER BY runs DESC LIMIT 50
    `).all(),
    env.DB.prepare(`
      SELECT r.organization_id AS organizationId, o.name AS organizationName, COUNT(*) AS runs,
        SUM(CASE WHEN r.status = 'failed' THEN 1 ELSE 0 END) AS failed,
        COALESCE(SUM(r.estimated_tokens), 0) AS estimatedTokens
      FROM ai_agent_runs r LEFT JOIN organizations o ON o.id = r.organization_id
      GROUP BY r.organization_id ORDER BY runs DESC LIMIT 50
    `).all(),
    env.DB.prepare(`
      SELECT id, organization_id AS organizationId, agent_key AS agentKey, model, error_code AS errorCode, latency_ms AS latencyMs, created_at AS createdAt
      FROM ai_agent_runs WHERE status = 'failed' ORDER BY created_at DESC LIMIT 50
    `).all()
  ]);
  const workflows = await env.DB.prepare(`
    SELECT COUNT(*) AS total,
      SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed,
      SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed,
      SUM(CASE WHEN status IN ('queued', 'running') THEN 1 ELSE 0 END) AS inProgress
    FROM ai_workflows
  `).first();
  return json({
    month,
    monthUsage: (await env.DB.prepare("SELECT metric, SUM(used) AS used FROM organization_usage WHERE month = ? AND metric = 'aiRuns' GROUP BY metric").bind(month).first()) ?? { metric: "aiRuns", used: 0 },
    totals: {
      runs: Number(totals?.runs ?? 0),
      completed: Number(totals?.completed ?? 0),
      failed: Number(totals?.failed ?? 0),
      estimatedTokens: Number(totals?.estimatedTokens ?? 0),
      inputChars: Number(totals?.inputChars ?? 0),
      outputChars: Number(totals?.outputChars ?? 0),
      avgLatencyMs: Math.round(Number(totals?.avgLatencyMs ?? 0))
    },
    workflows: {
      total: Number(workflows?.total ?? 0),
      completed: Number(workflows?.completed ?? 0),
      failed: Number(workflows?.failed ?? 0),
      inProgress: Number(workflows?.inProgress ?? 0)
    },
    byAgent: (byAgent?.results ?? []).map((row) => ({
      agentKey: row.agentKey, model: row.model, runs: Number(row.runs ?? 0), failed: Number(row.failed ?? 0),
      estimatedTokens: Number(row.estimatedTokens ?? 0), avgLatencyMs: Math.round(Number(row.avgLatencyMs ?? 0))
    })),
    byOrganization: (byOrg?.results ?? []).map((row) => ({
      organizationId: row.organizationId, organizationName: row.organizationName ?? null, runs: Number(row.runs ?? 0),
      failed: Number(row.failed ?? 0), estimatedTokens: Number(row.estimatedTokens ?? 0)
    })),
    recentFailures: (recentFailures?.results ?? []).map((row) => ({
      id: row.id, organizationId: row.organizationId, agentKey: row.agentKey, model: row.model,
      errorCode: row.errorCode, latencyMs: Number(row.latencyMs ?? 0), createdAt: row.createdAt
    })),
    tokenNote: "Token counts are estimated from characters (characters / 4). Cloudflare's own Workers AI dashboard shows billed Neurons; 10,000 Neurons/day are free, then $0.011 per 1,000 Neurons on Workers Paid."
  });
}
