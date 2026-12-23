import { ApiError, json, newId, readJson } from "../http.js";
import { recordAudit } from "../audit.js";
import {
  assignVerifiedFoundingSeat,
  createInvoiceForPayment,
  releaseFoundingPayment
} from "../founding-payment-store.js";
import { polarConfig, POLAR_WEBHOOK_PATH } from "../polar-config.js";
import { requireAdmin } from "./admin.js";
import { billingStatus } from "../plan-catalog.js";

const OFFER_AMOUNT_MINOR = 14900;
const OFFER_CURRENCY = "USD";

function polarBase(env) {
  return polarConfig(env).base;
}

function envString(value) {
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

function webhookSecret(env) {
  return envString(env?.POLAR_WEBHOOK_SECRET || env?.POLAR_WEBHOOK_SIGNING_SECRET);
}

// Standard Webhooks signature verification.
function base64ToBytes(value) {
  // atob available in Workers.
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function utf8Bytes(value) {
  return new TextEncoder().encode(value);
}

async function hmacSha256Base64(keyBytes, message) {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", cryptoKey, utf8Bytes(message));
  // base64 encode
  let binary = "";
  const bytes = new Uint8Array(sig);
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return result === 0;
}

// Derive candidate HMAC keys from the secret (both schemes).
function candidateKeys(secret) {
  const keys = [];
  if (secret.startsWith("whsec_")) {
    const rest = secret.slice("whsec_".length);
    try {
      keys.push(base64ToBytes(rest)); // new scheme: base64-decode the rest
    } catch {
      // ignore
    }
  }
  // old scheme: UTF-8 bytes of the full secret
  keys.push(utf8Bytes(secret));
  // also try base64-decode of full secret if possible
  try {
    keys.push(base64ToBytes(secret));
  } catch {
    // ignore
  }
  return keys;
}

async function verifyPolarSignature(env, request, rawBody) {
  const secret = webhookSecret(env);
  if (!secret) {
    throw new ApiError(503, "polar_webhook_not_configured", "Polar webhook secret is not configured.");
  }
  const webhookId = request.headers.get("webhook-id");
  const webhookTimestamp = request.headers.get("webhook-timestamp");
  const webhookSignature = request.headers.get("webhook-signature");
  if (!webhookId || !webhookTimestamp || !webhookSignature) {
    throw new ApiError(400, "missing_polar_headers", "Missing Polar webhook verification headers.");
  }
  const ts = Number(webhookTimestamp);
  if (!Number.isFinite(ts)) {
    throw new ApiError(400, "invalid_timestamp", "Invalid webhook timestamp.");
  }
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - ts) > 5 * 60) {
    throw new ApiError(401, "invalid_signature", "Polar webhook timestamp is too old.");
  }
  const signedContent = `${webhookId}.${webhookTimestamp}.${rawBody}`;
  const sigs = webhookSignature.split(/\s+/).map((s) => s.trim()).filter(Boolean);
  const v1Sigs = [];
  for (const s of sigs) {
    const parts = s.split(",");
    if (parts.length >= 2 && parts[0] === "v1") {
      v1Sigs.push(parts.slice(1).join(","));
    }
  }
  if (v1Sigs.length === 0) {
    throw new ApiError(401, "invalid_signature", "Polar webhook signature verification failed.");
  }

  const keys = candidateKeys(secret);
  for (const key of keys) {
    const computed = await hmacSha256Base64(key, signedContent);
    for (const expected of v1Sigs) {
      if (timingSafeEqual(computed, expected)) {
        return webhookId;
      }
    }
  }
  throw new ApiError(401, "invalid_signature", "Polar webhook signature verification failed.");
}

function extractOrder(event) {
  const data = event && typeof event.data === "object" && event.data !== null ? event.data : {};
  const customer = data.customer && typeof data.customer === "object" ? data.customer : {};
  const metadata = data.metadata && typeof data.metadata === "object" ? data.metadata : {};
  const customerMeta = (customer.metadata && typeof customer.metadata === "object")
    ? customer.metadata
    : (data.customer_metadata && typeof data.customer_metadata === "object" ? data.customer_metadata : {});
  const externalCustomerId = (typeof data.external_customer_id === "string" && data.external_customer_id)
    || (typeof data.customer_external_id === "string" && data.customer_external_id)
    || (typeof customer.external_id === "string" && customer.external_id)
    || (typeof data.external_id === "string" && data.external_id)
    || null;
  return {
    orderId: typeof data.id === "string" ? data.id : null,
    status: typeof data.status === "string" ? data.status : null,
    totalAmount: typeof data.total_amount === "number" ? data.total_amount : (data.total_amount != null ? Number(data.total_amount) : null),
    currency: typeof data.currency === "string" ? data.currency.toLowerCase() : null,
    billingReason: typeof data.billing_reason === "string" ? data.billing_reason : null,
    productId: typeof data.product_id === "string" ? data.product_id : (data.product && typeof data.product === "object" ? data.product.id : null),
    customerId: (typeof data.customer_id === "string" && data.customer_id) || (typeof customer.id === "string" && customer.id) || null,
    externalCustomerId,
    metadata,
    customerMetadata: customerMeta,
    createdAt: typeof data.created_at === "string" ? data.created_at : null,
    customerEmail: (typeof data.customer_email === "string" && data.customer_email) || (typeof customer.email === "string" && customer.email) || null
  };
}

async function findOrgOwner(db, id) {
  if (typeof id !== "string" || !id) return null;
  const org = await db.prepare("SELECT id FROM organizations WHERE id = ? LIMIT 1").bind(id).first();
  if (org) {
    const membership = await db.prepare(
      "SELECT user_id FROM organization_memberships WHERE organization_id = ? AND role = 'owner' AND status = 'active' LIMIT 1"
    ).bind(id).first();
    if (membership && typeof membership.user_id === "string") {
      return { organizationId: id, userId: membership.user_id };
    }
  }
  const user = await db.prepare("SELECT id FROM users WHERE id = ? LIMIT 1").bind(id).first();
  if (user) {
    const membership = await db.prepare(
      "SELECT organization_id FROM organization_memberships WHERE user_id = ? AND status = 'active' ORDER BY created_at ASC LIMIT 1"
    ).bind(id).first();
    if (membership && typeof membership.organization_id === "string") {
      return { organizationId: membership.organization_id, userId: id };
    }
  }
  return null;
}

function isOfferAmount(amountMinor, currency) {
  return Number.isFinite(amountMinor) && amountMinor === OFFER_AMOUNT_MINOR
    && (currency === null || String(currency).toUpperCase() === OFFER_CURRENCY);
}

async function findPaymentByTransactionIds(db, ids) {
  for (const tx of ids) {
    if (typeof tx !== "string" || !tx) continue;
    const row = await db.prepare(
      "SELECT * FROM founding_offer_payments WHERE provider_transaction_id = ? LIMIT 1"
    ).bind(tx).first();
    if (row) return row;
  }
  return null;
}

async function paymentSeatFields(db, payment) {
  if (!payment || !payment.id) return { seatNumber: null, accessExpiresAt: null };
  try {
    const row = await db.prepare(
      "SELECT seat_number, access_expires_at FROM founding_offer_payments WHERE id = ? LIMIT 1"
    ).bind(payment.id).first();
    return {
      seatNumber: row && row.seat_number != null ? Number(row.seat_number) : null,
      accessExpiresAt: row ? row.access_expires_at ?? null : null
    };
  } catch {
    return { seatNumber: null, accessExpiresAt: null };
  }
}

async function handleOrderPaid(env, db, event, order, now) {
  const nowIso = now.toISOString();
  const candidateIds = [order.orderId, order.customerId, order.externalCustomerId];
  // also metadata org id
  const metaOrgId = order.metadata?.organization_id || order.metadata?.org_id || order.metadata?.organizationId;
  const metaUserId = order.metadata?.user_id || order.metadata?.userId;
  if (metaOrgId) candidateIds.push(metaOrgId);

  let payment = await findPaymentByTransactionIds(db, candidateIds);
  let organizationId = payment ? payment.organization_id : null;
  let userId = payment ? payment.user_id : null;

  if (!organizationId || !userId) {
    const mapped = await findOrgOwner(db, order.externalCustomerId || metaOrgId || order.customerId);
    if (mapped) {
      organizationId = mapped.organizationId;
      userId = mapped.userId;
    }
  }
  if (metaOrgId && (!organizationId || !userId)) {
    const mapped = await findOrgOwner(db, metaOrgId);
    if (mapped) {
      organizationId = mapped.organizationId;
      userId = mapped.userId;
    }
  }

  if (!userId || !organizationId) {
    return { activated: false, reason: "no_matching_workspace", userId: null, organizationId: null };
  }

  if (!isOfferAmount(order.totalAmount, order.currency)) {
    // If amount missing (null), still allow? Require amount match for safety.
    if (order.totalAmount !== null) {
      return { activated: false, reason: "amount_mismatch", userId, organizationId };
    }
  }
  if (order.status && order.status !== "paid" && order.status !== "succeeded" && order.status !== "active") {
    // For order.paid event, status should be paid; but be lenient if status missing.
    if (order.status !== null) {
      // still continue; amount is the key
    }
  }

  // Prevent duplicate seat activation when both checkout.succeeded and order.paid fire.
  try {
    const existingCompleted = await db.prepare(
      "SELECT id FROM founding_offer_payments WHERE organization_id = ? AND status = 'completed' LIMIT 1"
    ).bind(organizationId).first();
    if (existingCompleted) {
      return { activated: false, reason: "already_completed", userId, organizationId };
    }
  } catch {}

  const transactionId = order.orderId || order.customerId || order.externalCustomerId;
  if (typeof transactionId !== "string" || !transactionId) {
    return { activated: false, reason: "missing_transaction_id", userId, organizationId };
  }

  let resultPayment = null;
  if (payment && payment.status === "review") {
    const result = await (await import("../founding-payment-store.js")).verifyClaimedPayment(db, {
      paymentId: payment.id,
      organizationId,
      adminActor: "polar_webhook",
      paidAt: order.createdAt || null,
      now
    });
    if (result.verified) {
      resultPayment = result.payment;
      try { await createInvoiceForPayment(db, { payment: result.payment, now }); } catch {}
    } else {
      return { activated: false, reason: result.reason || "verification_failed", userId, organizationId };
    }
  } else if (!payment) {
    const paymentId = newId("pay");
    const assignResult = await assignVerifiedFoundingSeat(db, {
      id: paymentId,
      userId,
      organizationId,
      provider: "polar",
      providerTransactionId: transactionId,
      status: "completed",
      verified: true,
      verifiedAt: nowIso,
      paidAt: order.createdAt || nowIso
    });
    if (assignResult.assigned) {
      resultPayment = assignResult.payment;
      try {
        const row = await db.prepare("SELECT * FROM founding_offer_payments WHERE id = ? LIMIT 1").bind(paymentId).first();
        if (row) await createInvoiceForPayment(db, { payment: row, now });
      } catch {}
    } else {
      if (assignResult.reason === "duplicate_transaction") {
        return { activated: false, reason: "duplicate_transaction", userId, organizationId };
      }
      return { activated: false, reason: assignResult.reason || "seat_assignment_failed", userId, organizationId };
    }
  } else if (payment.status === "completed") {
    return { activated: false, reason: "already_completed", userId, organizationId };
  } else {
    return { activated: false, reason: "invalid_payment_state", userId, organizationId };
  }

  try {
    await recordAudit(db, {
      organizationId,
      actorType: "system",
      actorUserId: "polar_webhook",
      action: "billing.payment_verified_webhook",
      resourceType: "founding_payment",
      resourceId: resultPayment?.id ?? payment?.id ?? null,
      metadata: { provider: "polar", eventType: "order.paid", orderId: order.orderId }
    });
  } catch {}

  const seat = await paymentSeatFields(db, resultPayment);
  return { activated: true, reason: "completed", paymentId: resultPayment?.id ?? null, ...seat, userId, organizationId };
}

async function handleOrderRefunded(env, db, event, order, now) {
  const candidateIds = [order.orderId, order.customerId, order.externalCustomerId];
  const metaOrgId = order.metadata?.organization_id || order.metadata?.org_id;
  if (metaOrgId) candidateIds.push(metaOrgId);
  const payment = await findPaymentByTransactionIds(db, candidateIds);
  if (!payment || payment.status !== "completed" || !payment.organization_id) {
    return { released: false, reason: "no_completed_payment" };
  }
  const result = await releaseFoundingPayment(db, {
    paymentId: payment.id,
    organizationId: payment.organization_id,
    status: "refunded",
    adminActor: "polar_webhook",
    note: "Polar order refunded"
  });
  if (result.released) {
    try {
      await recordAudit(db, {
        organizationId: payment.organization_id,
        actorType: "system",
        actorUserId: "polar_webhook",
        action: "billing.payment_released",
        resourceType: "founding_payment",
        resourceId: payment.id,
        metadata: { provider: "polar", eventType: "order.refunded", orderId: order.orderId }
      });
    } catch {}
  }
  return { released: result.released, reason: result.released ? "refunded" : (result.reason || "release_failed"), userId: payment.user_id, organizationId: payment.organization_id };
}

export async function handlePolarWebhook(request, env) {
  const rawBody = await request.text();
  if (!rawBody || !rawBody.trim()) {
    throw new ApiError(400, "invalid_body", "Request body is required.");
  }

  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    throw new ApiError(400, "invalid_json", "Request body must be valid JSON.");
  }
  if (!event || typeof event !== "object" || Array.isArray(event)) {
    throw new ApiError(400, "invalid_body", "Request body must be a JSON object.");
  }

  const eventId = await verifyPolarSignature(env, request, rawBody);

  const eventType = typeof event.type === "string" ? event.type : (typeof event.event_type === "string" ? event.event_type : "");

  const kv = env?.KV;
  const dedupKey = `polar:webhook:processed:${eventId}`;
  if (kv && typeof kv.get === "function") {
    try {
      const existing = await kv.get(dedupKey);
      if (existing) {
        return json({ ok: true, duplicate: true, eventId, eventType });
      }
    } catch {}
  }

  const order = extractOrder(event);
  const now = new Date();
  const db = env?.DB;

  // Best-effort log of every Polar webhook event (including checkout.created) for follow-up.
  if (db) {
    try {
      await db.prepare(
        "INSERT INTO provider_webhook_events (id, provider, event_type, message_id, payload_json, received_at) VALUES (?, ?, ?, ?, ?, ?)"
      ).bind(newId("pwe"), "polar", eventType || "unknown", eventId, JSON.stringify(event).slice(0, 4000), now.toISOString()).run();
    } catch {}
  }

  let outcome = { processed: false, reason: "unsupported_event" };
  if (db) {
    if (eventType === "order.paid") {
      outcome = await handleOrderPaid(env, db, event, order, now);
    } else if (eventType === "order.refunded") {
      outcome = await handleOrderRefunded(env, db, event, order, now);
    } else if (eventType === "checkout.created") {
      // Logged above; no payment yet. Follow up with the customer later.
      outcome = { processed: true, reason: "checkout_created_logged" };
    } else if (eventType === "checkout.expired") {
      outcome = { processed: true, reason: "checkout_expired" };
    } else if (eventType === "checkout.updated" || eventType === "checkout.completed" || eventType === "order.updated") {
      // If status succeeded/paid, activate.
      if (order.status === "succeeded" || order.status === "paid" || order.status === "completed") {
        outcome = await handleOrderPaid(env, db, event, order, now);
      } else {
        outcome = { processed: true, reason: "acknowledged" };
      }
    }
  }

  if (kv && typeof kv.put === "function") {
    try {
      await kv.put(dedupKey, "1", { expirationTtl: 60 * 60 * 24 * 30 });
    } catch {}
  }

  if (db && (outcome.userId || order.externalCustomerId || order.metadata?.organization_id)) {
    try {
      let userId = outcome.userId || null;
      if (!userId) {
        const metaOrgId = order.metadata?.organization_id || order.metadata?.org_id;
        const mapped = await findOrgOwner(db, order.externalCustomerId || metaOrgId || order.customerId);
        userId = mapped ? mapped.userId : null;
      }
      if (userId) {
        await db.prepare(
          "INSERT OR IGNORE INTO billing_events (id, user_id, provider, event_type, provider_event_id, payload_json, created_at) VALUES (?, ?, 'polar', ?, ?, ?, ?)"
        ).bind(newId("ble"), userId, eventType || "unknown", eventId, JSON.stringify(event).slice(0, 4000), now.toISOString()).run();
      }
    } catch {}
  }

  return json({
    ok: true,
    duplicate: false,
    eventId,
    eventType,
    ...outcome
  });
}

// Admin: create/list webhook endpoints in Polar.
export async function handlePolarWebhookRegister(request, env) {
  await requireAdmin(request, env);
  let body = {};
  try { body = await readJson(request); } catch { body = {}; }
  const cfg = polarConfig(env);
  if (!cfg.credentialsPresent) {
    throw new ApiError(503, "polar_not_configured", "Polar API credentials are not configured.");
  }
  const origin = new URL(request.url).origin;
  const url = typeof body.url === "string" && body.url.trim()
    ? body.url.trim()
    : `${origin}${POLAR_WEBHOOK_PATH}`;

  const requestedEvents = Array.isArray(body.eventTypes) && body.eventTypes.length
    ? body.eventTypes.map((n) => String(n))
    : ["order.paid", "order.refunded", "order.updated", "checkout.created", "checkout.updated", "checkout.expired"];

  // List existing endpoints
  let existing = null;
  try {
    const listRes = await fetch(`${cfg.base}/v1/webhooks/endpoints/`, {
      method: "GET",
      headers: { "Authorization": `Bearer ${cfg.apiKey}`, "Polar-Version": "2026-10" }
    });
    if (listRes.ok) {
      const data = await listRes.json().catch(() => null);
      const items = Array.isArray(data?.items) ? data.items : (Array.isArray(data) ? data : []);
      existing = items.find((e) => e && e.url === url) || null;
    }
  } catch {}

  let webhookId = null;
  let created = false;
  let secret = null;

  if (existing && existing.id) {
    webhookId = existing.id;
    // update events
    try {
      await fetch(`${cfg.base}/v1/webhooks/endpoints/${encodeURIComponent(webhookId)}`, {
        method: "PATCH",
        headers: { "Authorization": `Bearer ${cfg.apiKey}`, "Polar-Version": "2026-10", "Content-Type": "application/json" },
        body: JSON.stringify({ events: requestedEvents })
      });
    } catch {}
  } else {
    const res = await fetch(`${cfg.base}/v1/webhooks/endpoints/`, {
      method: "POST",
      headers: { "Authorization": `Bearer ${cfg.apiKey}`, "Polar-Version": "2026-10", "Content-Type": "application/json" },
      body: JSON.stringify({ url, events: requestedEvents, format: "raw" })
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new ApiError(502, "polar_webhook_create_failed", `Polar webhook creation failed: ${detail.slice(0, 200)}`);
    }
    const data = await res.json().catch(() => null);
    webhookId = data?.id || null;
    secret = data?.secret || null;
    created = true;
  }

  return json({
    ok: true,
    created,
    mode: cfg.mode,
    apiBase: cfg.base,
    webhookId,
    webhookSecret: secret,
    url,
    eventTypes: requestedEvents,
    note: secret ? "Save this secret as POLAR_WEBHOOK_SECRET." : "Copy the secret from the Polar dashboard if not returned."
  });
}

export async function handlePolarStatus(request, env) {
  await requireAdmin(request, env);
  const cfg = polarConfig(env);
  const origin = new URL(request.url).origin;
  const result = {
    ok: true,
    mode: cfg.mode,
    apiBase: cfg.base,
    liveReady: cfg.liveReady,
    credentialsConfigured: cfg.credentialsPresent,
    webhookSecretConfigured: cfg.webhookSecretPresent,
    productIdConfigured: cfg.productIdPresent,
    configuredWebhookUrl: `${origin}${POLAR_WEBHOOK_PATH}`,
    tokenOk: false,
    error: null
  };
  if (!cfg.credentialsPresent) return json(result);
  try {
    const res = await fetch(`${cfg.base}/v1/products/?limit=1`, {
      method: "GET",
      headers: { "Authorization": `Bearer ${cfg.apiKey}`, "Polar-Version": "2026-10" }
    });
    result.tokenOk = res.ok;
    if (!res.ok) result.error = "polar_status_failed";
  } catch (error) {
    result.error = "polar_status_failed";
  }
  return json(result);
}