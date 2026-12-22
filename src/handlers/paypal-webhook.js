import { ApiError, json, newId, readJson } from "../http.js";
import { recordAudit } from "../audit.js";
import {
  assignVerifiedFoundingSeat,
  createInvoiceForPayment,
  releaseFoundingPayment,
  verifyClaimedPayment
} from "../founding-payment-store.js";
import { PAYPAL_WEBHOOK_EVENTS, PAYPAL_WEBHOOK_PATH, paypalConfig } from "../paypal-config.js";
import { requireAdmin } from "./admin.js";

const SUPPORTED_EVENTS = PAYPAL_WEBHOOK_EVENTS;

const OFFER_AMOUNT = 149;
const OFFER_CURRENCY = "USD";

export function paypalBase(env) {
  return paypalConfig(env).base;
}

export async function paypalAccessToken(env) {
  const clientId = env?.PAYPAL_CLIENT_ID;
  const clientSecret = env?.PAYPAL_CLIENT_SECRET;
  if (typeof clientId !== "string" || !clientId || typeof clientSecret !== "string" || !clientSecret) {
    throw new ApiError(503, "paypal_not_configured", "PayPal credentials are not configured.");
  }
  const credentials = btoa(`${clientId}:${clientSecret}`);
  let response;
  try {
    response = await fetch(`${paypalBase(env)}/v1/oauth2/token`, {
      method: "POST",
      headers: {
        "Authorization": `Basic ${credentials}`,
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: "grant_type=client_credentials&scope=https://uri.paypal.com/services/applications/webhooks"
    });
  } catch {
    throw new ApiError(502, "paypal_unreachable", "PayPal could not be reached.");
  }
  if (!response.ok) {
    throw new ApiError(502, "paypal_auth_failed", "PayPal authentication failed.");
  }
  const data = await response.json().catch(() => null);
  if (!data || typeof data.access_token !== "string" || !data.access_token) {
    throw new ApiError(502, "paypal_auth_failed", "PayPal authentication failed.");
  }
  return data.access_token;
}

async function getWebhookId(env) {
  if (typeof env?.PAYPAL_WEBHOOK_ID === "string" && env.PAYPAL_WEBHOOK_ID.trim()) {
    return env.PAYPAL_WEBHOOK_ID.trim();
  }
  const kv = env?.KV;
  if (kv && typeof kv.get === "function") {
    try {
      const stored = await kv.get("paypal:webhook:id");
      if (typeof stored === "string" && stored.trim()) return stored.trim();
    } catch {
      // Fall through to the not-configured error.
    }
  }
  return null;
}

async function verifyPayPalSignature(env, request, event) {
  const transmissionId = request.headers.get("paypal-transmission-id");
  const transmissionTime = request.headers.get("paypal-transmission-time");
  const transmissionSig = request.headers.get("paypal-transmission-sig");
  const certUrl = request.headers.get("paypal-cert-url");
  const authAlgo = request.headers.get("paypal-auth-algo");

  if (!transmissionId || !transmissionTime || !transmissionSig || !certUrl || !authAlgo) {
    throw new ApiError(400, "missing_paypal_headers", "Missing PayPal webhook verification headers.");
  }

  const webhookId = await getWebhookId(env);
  if (!webhookId) {
    throw new ApiError(503, "paypal_webhook_not_configured", "PayPal webhook ID is not configured.");
  }

  const token = await paypalAccessToken(env);
  let response;
  try {
    response = await fetch(`${paypalBase(env)}/v1/notifications/verify-webhook-signature`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        auth_algo: authAlgo,
        cert_url: certUrl,
        transmission_id: transmissionId,
        transmission_sig: transmissionSig,
        transmission_time: transmissionTime,
        webhook_id: webhookId,
        webhook_event: event
      })
    });
  } catch {
    throw new ApiError(502, "paypal_unreachable", "PayPal could not be reached.");
  }

  if (!response.ok) {
    throw new ApiError(401, "invalid_signature", "PayPal webhook signature verification failed.");
  }
  const result = await response.json().catch(() => null);
  if (!result || result.verification_status !== "SUCCESS") {
    throw new ApiError(401, "invalid_signature", "PayPal webhook signature verification failed.");
  }
  return transmissionId;
}

function extractCapture(event) {
  const resource = event && typeof event.resource === "object" && event.resource !== null ? event.resource : {};
  const amount = resource.amount && typeof resource.amount === "object" ? resource.amount : {};
  const related = resource.supplementary_data && typeof resource.supplementary_data === "object"
    ? resource.supplementary_data.related_ids || {}
    : {};
  return {
    captureId: typeof resource.id === "string" ? resource.id : null,
    orderId: typeof related.order_id === "string" ? related.order_id : null,
    invoiceId: typeof resource.invoice_id === "string" ? resource.invoice_id : null,
    customId: typeof resource.custom_id === "string" ? resource.custom_id : null,
    status: typeof resource.status === "string" ? resource.status : null,
    amount: typeof amount.value === "string" ? amount.value : (amount.value != null ? String(amount.value) : null),
    currency: typeof amount.currency_code === "string" ? amount.currency_code : null,
    createTime: typeof resource.create_time === "string" ? resource.create_time : null
  };
}

async function findPaymentByTransactionIds(db, ids) {
  for (const tx of ids) {
    if (typeof tx !== "string" || !tx) continue;
    const row = await db.prepare(
      "SELECT * FROM founding_offer_payments WHERE provider = 'paypal' AND provider_transaction_id = ? LIMIT 1"
    ).bind(tx).first();
    if (row) return row;
  }
  return null;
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

/**
 * Reads the order from PayPal to recover the workspace reference when a
 * capture event does not carry custom_id/invoice_id directly. The order was
 * created by this app with custom_id and invoice_id set to the organization ID.
 */
async function findOrgOwnerForOrder(env, db, orderId) {
  if (typeof orderId !== "string" || !/^[A-Za-z0-9-]{1,64}$/.test(orderId)) return null;
  try {
    const token = await paypalAccessToken(env);
    const response = await fetch(`${paypalBase(env)}/v2/checkout/orders/${encodeURIComponent(orderId)}`, {
      method: "GET",
      headers: { "Authorization": `Bearer ${token}` }
    });
    if (!response.ok) return null;
    const order = await response.json().catch(() => null);
    const unit = order && Array.isArray(order.purchase_units) ? order.purchase_units[0] : null;
    if (!unit) return null;
    return (await findOrgOwner(db, unit.custom_id)) || (await findOrgOwner(db, unit.invoice_id));
  } catch {
    return null;
  }
}

function isOfferAmount(amount, currency) {
  const numeric = Number(amount);
  return Number.isFinite(numeric) && numeric === OFFER_AMOUNT && currency === OFFER_CURRENCY;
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

async function handleCompleted(env, db, event, capture, now) {
  const nowIso = now.toISOString();
  const candidateIds = [capture.captureId, capture.orderId, capture.invoiceId, capture.customId];
  let payment = await findPaymentByTransactionIds(db, candidateIds);

  let organizationId = payment ? payment.organization_id : null;
  let userId = payment ? payment.user_id : null;

  if (!organizationId || !userId) {
    const mapped = capture.customId ? await findOrgOwner(db, capture.customId) : null;
    if (mapped) {
      organizationId = mapped.organizationId;
      userId = mapped.userId;
    }
  }
  if ((!organizationId || !userId) && capture.orderId) {
    const mapped = await findOrgOwnerForOrder(env, db, capture.orderId);
    if (mapped) {
      organizationId = mapped.organizationId;
      userId = mapped.userId;
    }
  }

  if (!userId || !organizationId) {
    return { activated: false, reason: "no_matching_workspace", userId: null, organizationId: null };
  }

  if (!isOfferAmount(capture.amount, capture.currency)) {
    return { activated: false, reason: "amount_mismatch", userId, organizationId };
  }
  if (capture.status && capture.status !== "COMPLETED") {
    return { activated: false, reason: "capture_not_completed", userId, organizationId };
  }

  const transactionId = capture.captureId || capture.orderId || capture.invoiceId || capture.customId;
  if (typeof transactionId !== "string" || !transactionId) {
    return { activated: false, reason: "missing_transaction_id", userId, organizationId };
  }

  let resultPayment = null;
  if (payment && payment.status === "review") {
    const result = await verifyClaimedPayment(db, {
      paymentId: payment.id,
      organizationId,
      adminActor: "paypal_webhook",
      paidAt: capture.createTime || null,
      now
    });
    if (result.verified) {
      resultPayment = result.payment;
      try {
        await createInvoiceForPayment(db, { payment: result.payment, now });
      } catch {
        // Invoice creation is idempotent; ignore failures here.
      }
    } else {
      return { activated: false, reason: result.reason || "verification_failed", userId, organizationId };
    }
  } else if (!payment) {
    const paymentId = newId("pay");
    const assignResult = await assignVerifiedFoundingSeat(db, {
      id: paymentId,
      userId,
      organizationId,
      providerTransactionId: transactionId,
      status: "completed",
      verified: true,
      verifiedAt: nowIso,
      paidAt: capture.createTime || nowIso
    });
    if (assignResult.assigned) {
      resultPayment = assignResult.payment;
      try {
        const row = await db.prepare("SELECT * FROM founding_offer_payments WHERE id = ? LIMIT 1").bind(paymentId).first();
        if (row) await createInvoiceForPayment(db, { payment: row, now });
      } catch {
        // Ignore invoice creation failures; payment remains recorded.
      }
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
      actorUserId: "paypal_webhook",
      action: "billing.payment_verified_webhook",
      resourceType: "founding_payment",
      resourceId: resultPayment?.id ?? payment?.id ?? null,
      metadata: { provider: "paypal", eventType: "PAYMENT.CAPTURE.COMPLETED", captureId: capture.captureId }
    });
  } catch {
    // Audit failures must not block webhook acknowledgement.
  }

  const seat = await paymentSeatFields(db, resultPayment);
  return { activated: true, reason: "completed", paymentId: resultPayment?.id ?? null, ...seat, userId, organizationId };
}

async function handleRefunded(env, db, event, capture, now) {
  const candidateIds = [capture.captureId, capture.orderId, capture.invoiceId, capture.customId];
  const payment = await findPaymentByTransactionIds(db, candidateIds);
  if (!payment || payment.status !== "completed" || !payment.organization_id) {
    return { released: false, reason: "no_completed_payment" };
  }
  const result = await releaseFoundingPayment(db, {
    paymentId: payment.id,
    organizationId: payment.organization_id,
    status: "refunded",
    adminActor: "paypal_webhook",
    note: "PayPal capture refunded"
  });
  if (result.released) {
    try {
      await recordAudit(db, {
        organizationId: payment.organization_id,
        actorType: "system",
        actorUserId: "paypal_webhook",
        action: "billing.payment_released",
        resourceType: "founding_payment",
        resourceId: payment.id,
        metadata: { provider: "paypal", eventType: "PAYMENT.CAPTURE.REFUNDED", captureId: capture.captureId }
      });
    } catch {
      // Ignore audit failures.
    }
  }
  return { released: result.released, reason: result.released ? "refunded" : (result.reason || "release_failed"), userId: payment ? payment.user_id : null, organizationId: payment ? payment.organization_id : null };
}

async function handleReversed(env, db, event, capture, now) {
  const candidateIds = [capture.captureId, capture.orderId, capture.invoiceId, capture.customId];
  const payment = await findPaymentByTransactionIds(db, candidateIds);
  if (!payment || payment.status !== "completed" || !payment.organization_id) {
    return { released: false, reason: "no_completed_payment" };
  }
  const result = await releaseFoundingPayment(db, {
    paymentId: payment.id,
    organizationId: payment.organization_id,
    status: "reversed",
    adminActor: "paypal_webhook",
    note: "PayPal capture reversed"
  });
  if (result.released) {
    try {
      await recordAudit(db, {
        organizationId: payment.organization_id,
        actorType: "system",
        actorUserId: "paypal_webhook",
        action: "billing.payment_released",
        resourceType: "founding_payment",
        resourceId: payment.id,
        metadata: { provider: "paypal", eventType: "PAYMENT.CAPTURE.REVERSED", captureId: capture.captureId }
      });
    } catch {
      // Ignore audit failures.
    }
  }
  return { released: result.released, reason: result.released ? "reversed" : (result.reason || "release_failed"), userId: payment ? payment.user_id : null, organizationId: payment ? payment.organization_id : null };
}

async function handleDenied(env, db, event, capture, now) {
  const candidateIds = [capture.captureId, capture.orderId, capture.invoiceId, capture.customId];
  const payment = await findPaymentByTransactionIds(db, candidateIds);
  if (payment && payment.status === "review") {
    try {
      await db.prepare(
        "UPDATE founding_offer_payments SET review_note = COALESCE(review_note, ?), updated_at = ? WHERE id = ? AND status = 'review'"
      ).bind("PayPal capture denied", now.toISOString(), payment.id).run();
    } catch {
      // Ignore.
    }
  }
  return { denied: true, reason: "acknowledged", userId: payment ? payment.user_id : null, organizationId: payment ? payment.organization_id : null };
}

export async function handlePayPalWebhook(request, env) {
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

  const transmissionId = await verifyPayPalSignature(env, request, event);

  const eventType = typeof event.event_type === "string" ? event.event_type : "";
  const eventId = typeof event.id === "string" && event.id ? event.id : transmissionId;

  const kv = env?.KV;
  const dedupKey = `paypal:webhook:processed:${eventId}`;
  if (kv && typeof kv.get === "function") {
    try {
      const existing = await kv.get(dedupKey);
      if (existing) {
        return json({ ok: true, duplicate: true, eventId, eventType, supportedEvents: SUPPORTED_EVENTS });
      }
    } catch {
      // Continue; dedup is best-effort.
    }
  }

  const capture = extractCapture(event);
  const now = new Date();
  const db = env?.DB;

  let outcome = { processed: false, reason: "unsupported_event" };
  if (SUPPORTED_EVENTS.includes(eventType) && db) {
    if (eventType === "PAYMENT.CAPTURE.COMPLETED") {
      outcome = await handleCompleted(env, db, event, capture, now);
    } else if (eventType === "PAYMENT.CAPTURE.DENIED") {
      outcome = await handleDenied(env, db, event, capture, now);
    } else if (eventType === "PAYMENT.CAPTURE.REFUNDED") {
      outcome = await handleRefunded(env, db, event, capture, now);
    } else if (eventType === "PAYMENT.CAPTURE.REVERSED") {
      outcome = await handleReversed(env, db, event, capture, now);
    }
  }

  if (kv && typeof kv.put === "function") {
    try {
      await kv.put(dedupKey, "1", { expirationTtl: 60 * 60 * 24 * 30 });
    } catch {
      // Dedup persistence failure must not fail the webhook response.
    }
  }

  // Record billing event when a user can be identified.
  if (db && (outcome.userId || capture.customId)) {
    try {
      let userId = outcome.userId || null;
      if (!userId && capture.customId) {
        const mapped = await findOrgOwner(db, capture.customId);
        userId = mapped ? mapped.userId : null;
      }
      if (userId) {
        await db.prepare(
          "INSERT OR IGNORE INTO billing_events (id, user_id, provider, event_type, provider_event_id, payload_json, created_at) VALUES (?, ?, 'paypal', ?, ?, ?, ?)"
        ).bind(newId("ble"), userId, eventType || "unknown", eventId, JSON.stringify(event).slice(0, 4000), now.toISOString()).run();
      }
    } catch {
      // Billing event logging is best-effort.
    }
  }

  return json({
    ok: true,
    duplicate: false,
    eventId,
    eventType,
    supportedEvents: SUPPORTED_EVENTS,
    ...outcome
  });
}

async function listPayPalWebhooks(env, token) {
  const response = await fetch(`${paypalBase(env)}/v1/notifications/webhooks`, {
    method: "GET",
    headers: { "Authorization": `Bearer ${token}` }
  });
  if (!response.ok) {
    throw new ApiError(502, "paypal_webhook_list_failed", "PayPal webhook list request failed.");
  }
  const data = await response.json().catch(() => null);
  return Array.isArray(data?.webhooks) ? data.webhooks : [];
}

function webhookEventNames(webhook) {
  return Array.isArray(webhook?.event_types) ? webhook.event_types.map((entry) => entry && entry.name).filter(Boolean) : [];
}

/**
 * Idempotent live/sandbox webhook registration. If PayPal already has a
 * webhook for this URL, it is reused (and its event types are corrected when
 * needed) instead of creating a duplicate.
 */
export async function handlePayPalWebhookRegister(request, env) {
  await requireAdmin(request, env);
  let body = {};
  try {
    body = await readJson(request);
  } catch {
    body = {};
  }
  const url = typeof body.url === "string" && body.url.trim()
    ? body.url.trim()
    : `${new URL(request.url).origin}${PAYPAL_WEBHOOK_PATH}`;

  const requestedEvents = Array.isArray(body.eventTypes) && body.eventTypes.length
    ? body.eventTypes.map((name) => String(name))
    : [...SUPPORTED_EVENTS];
  const eventTypes = requestedEvents.map((name) => ({ name }));
  const cfg = paypalConfig(env);

  const token = await paypalAccessToken(env);
  const existingList = await listPayPalWebhooks(env, token);
  const existing = existingList.find((entry) => entry && entry.url === url) || null;
  const kv = env?.KV;

  let webhookId;
  let created = false;
  let updated = false;

  if (existing && typeof existing.id === "string") {
    webhookId = existing.id;
    const currentNames = webhookEventNames(existing);
    const missing = requestedEvents.filter((name) => !currentNames.includes(name));
    if (missing.length) {
      const patchResponse = await fetch(`${paypalBase(env)}/v1/notifications/webhooks/${encodeURIComponent(webhookId)}`, {
        method: "PATCH",
        headers: {
          "Authorization": `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify([{ op: "replace", path: "/event_types", value: eventTypes }])
      });
      if (!patchResponse.ok) {
        const detail = await patchResponse.text().catch(() => "");
        throw new ApiError(502, "paypal_webhook_update_failed", `PayPal webhook update failed: ${detail.slice(0, 200)}`);
      }
      updated = true;
    }
  } else {
    let response;
    try {
      response = await fetch(`${paypalBase(env)}/v1/notifications/webhooks`, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ url, event_types: eventTypes })
      });
    } catch {
      throw new ApiError(502, "paypal_unreachable", "PayPal could not be reached.");
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new ApiError(502, "paypal_webhook_create_failed", `PayPal webhook creation failed: ${detail.slice(0, 200)}`);
    }
    const data = await response.json().catch(() => null);
    if (!data || typeof data.id !== "string") {
      throw new ApiError(502, "paypal_webhook_create_failed", "PayPal webhook creation failed.");
    }
    webhookId = data.id;
    created = true;
  }

  if (kv && typeof kv.put === "function") {
    try {
      await kv.put("paypal:webhook:id", webhookId);
    } catch {
      // Storing the ID is best-effort; the caller should also save it as a secret.
    }
  }
  return json({
    ok: true,
    created,
    updated,
    mode: cfg.mode,
    apiBase: cfg.base,
    webhookId,
    webhookIdMatchesSecret: typeof env?.PAYPAL_WEBHOOK_ID === "string" && env.PAYPAL_WEBHOOK_ID.trim() === webhookId,
    url,
    eventTypes: requestedEvents,
    note: "Save this webhookId as the PAYPAL_WEBHOOK_ID Cloudflare Secret (wrangler secret put PAYPAL_WEBHOOK_ID), not only KV, for signature verification."
  });
}

/**
 * Admin diagnostics for PayPal readiness. Returns only booleans, the API base,
 * and webhook identifiers/URLs; never credential values.
 */
export async function handlePayPalStatus(request, env) {
  await requireAdmin(request, env);
  const cfg = paypalConfig(env);
  const origin = new URL(request.url).origin;
  const configuredWebhookUrl = `${origin}${PAYPAL_WEBHOOK_PATH}`;
  const result = {
    ok: true,
    mode: cfg.mode,
    apiBase: cfg.base,
    liveReady: cfg.liveReady,
    credentialsConfigured: cfg.credentialsPresent,
    webhookIdConfigured: cfg.webhookIdPresent,
    tokenOk: false,
    error: null,
    webhooks: [],
    configuredWebhookUrl,
    webhookRegisteredForUrl: false,
    webhookIdInRegistry: false
  };
  if (!cfg.credentialsPresent) return json(result);
  try {
    const token = await paypalAccessToken(env);
    result.tokenOk = true;
    const webhooks = await listPayPalWebhooks(env, token);
    result.webhooks = webhooks.map((entry) => ({
      id: entry.id,
      url: entry.url,
      eventTypes: webhookEventNames(entry)
    }));
    const matching = result.webhooks.find((entry) => entry.url === configuredWebhookUrl) || null;
    result.webhookRegisteredForUrl = Boolean(matching);
    result.webhookIdInRegistry = Boolean(cfg.webhookIdPresent && result.webhooks.some((entry) => entry.id === env.PAYPAL_WEBHOOK_ID.trim()));
    if (matching) result.registeredEvents = matching.eventTypes;
  } catch (error) {
    result.error = error instanceof ApiError ? error.code : "paypal_status_failed";
  }
  return json(result);
}

export async function activateFoundingSeatFromPayPalCapture(env, capture) {
  const db = env?.DB;
  if (!db) {
    throw new ApiError(503, "database_not_configured", "Database is not configured.");
  }
  const now = new Date();
  const syntheticEvent = { event_type: "PAYMENT.CAPTURE.COMPLETED" };
  return handleCompleted(env, db, syntheticEvent, capture || {}, now);
}
