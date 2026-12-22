import { ApiError, json } from "../http.js";
import { recordAudit } from "../audit.js";
import { getFoundingOfferAvailability } from "../founding-payment-store.js";
import { requireSession, requireAction, requireRole } from "../session-guard.js";
import { enforceRateLimit } from "../http.js";
import { paypalBase, paypalAccessToken } from "./paypal-webhook.js";
import { activateFoundingSeatFromPayPalCapture } from "./paypal-webhook.js";
import { billingStatus } from "../plan-catalog.js";

const OFFER_AMOUNT = "149.00";
const OFFER_CURRENCY = "USD";
const ORDER_ID_RE = /^[A-Za-z0-9-]{1,64}$/;

function maskTransactionId(value) {
  if (typeof value !== "string" || !value) return null;
  if (value.length <= 6) return "••••";
  return "••••" + value.slice(-6);
}

async function paypalFetch(env, token, path, init = {}) {
  let response;
  try {
    response = await fetch(`${paypalBase(env)}${path}`, {
      ...init,
      headers: {
        "Authorization": `Bearer ${token}`,
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(init.headers || {})
      }
    });
  } catch {
    throw new ApiError(502, "paypal_unreachable", "PayPal could not be reached.");
  }
  return response;
}

async function fetchPayPalOrder(env, token, orderId) {
  const response = await paypalFetch(env, token, `/v2/checkout/orders/${encodeURIComponent(orderId)}`);
  if (!response.ok) {
    throw new ApiError(502, "paypal_order_lookup_failed", "PayPal order lookup failed.");
  }
  const data = await response.json().catch(() => null);
  if (!data || data.id !== orderId) {
    throw new ApiError(502, "paypal_order_lookup_failed", "PayPal order lookup failed.");
  }
  return data;
}

export async function handlePayPalOrderCreate(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "manage_billing");
  requireRole(auth, ["owner"]);
  const orgId = auth.principal.tenantId;
  const userId = auth.principal.userId;

  await enforceRateLimit(env, { bucket: "paypal_order_create_org", key: orgId, limit: 20, windowSeconds: 3600 });

  const billing = billingStatus(env);
  if (!billing.automaticPayments) {
    throw new ApiError(503, "paypal_not_configured", "Automatic PayPal checkout is not configured on this deployment.");
  }

  const availability = await getFoundingOfferAvailability(env.DB);
  if (availability && availability.soldOut) {
    throw new ApiError(409, "offer_sold_out", "All 100 Founding seats are taken. No new order can be created.");
  }

  const origin = new URL(request.url).origin;
  const token = await paypalAccessToken(env);
  const response = await paypalFetch(env, token, "/v2/checkout/orders", {
    method: "POST",
    body: JSON.stringify({
      intent: "CAPTURE",
      purchase_units: [{
        reference_id: "FOUNDING_100_ANNUAL",
        description: "AI Business Growth Agent - Founding 100 (365 days, no auto-renew)",
        custom_id: orgId,
        invoice_id: orgId,
        amount: { currency_code: OFFER_CURRENCY, value: OFFER_AMOUNT }
      }],
      application_context: {
        brand_name: "AI Business Growth Agent",
        landing_page: "BILLING",
        user_action: "PAY_NOW",
        return_url: `${origin}/app?paypal_return=1`,
        cancel_url: `${origin}/app?paypal_cancel=1`
      }
    })
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new ApiError(502, "paypal_order_create_failed", `PayPal order creation failed: ${detail.slice(0, 200)}`);
  }

  const data = await response.json().catch(() => null);
  if (!data || typeof data.id !== "string") {
    throw new ApiError(502, "paypal_order_create_failed", "PayPal order creation failed.");
  }

  const approvalUrl = Array.isArray(data.links)
    ? (data.links.find((link) => link && link.rel === "approve") || {}).href
    : null;

  try {
    await recordAudit(env.DB, {
      organizationId: orgId,
      actorUserId: userId,
      action: "billing.paypal_order_created",
      resourceType: "paypal_order",
      resourceId: data.id,
      metadata: { amount: OFFER_AMOUNT, currency: OFFER_CURRENCY, mode: billing.paypal.mode }
    });
  } catch {
    // Audit failures must not block order creation.
  }

  return json({
    ok: true,
    orderId: data.id,
    status: data.status,
    approvalUrl: approvalUrl || null,
    amount: OFFER_AMOUNT,
    currency: OFFER_CURRENCY,
    mode: billing.paypal.mode
  }, 201);
}

export async function handlePayPalOrderCapture(request, env, orderId) {
  const auth = await requireSession(request, env);
  requireAction(auth, "manage_billing");
  requireRole(auth, ["owner"]);
  const orgId = auth.principal.tenantId;
  const userId = auth.principal.userId;

  if (typeof orderId !== "string" || !ORDER_ID_RE.test(orderId)) {
    throw new ApiError(400, "invalid_order_id", "PayPal order ID is invalid.");
  }

  await enforceRateLimit(env, { bucket: "paypal_order_capture_org", key: orgId, limit: 20, windowSeconds: 3600 });

  const token = await paypalAccessToken(env);
  const order = await fetchPayPalOrder(env, token, orderId);
  const unit = Array.isArray(order.purchase_units) ? order.purchase_units[0] : null;
  if (!unit) {
    throw new ApiError(502, "paypal_order_lookup_failed", "PayPal order lookup failed.");
  }
  // The order must belong to the caller's workspace before any capture is attempted.
  if (unit.custom_id !== orgId && unit.invoice_id !== orgId) {
    throw new ApiError(403, "order_not_owned", "This PayPal order does not belong to your workspace.");
  }
  if (!unit.amount || unit.amount.currency_code !== OFFER_CURRENCY || unit.amount.value !== OFFER_AMOUNT) {
    throw new ApiError(409, "order_amount_mismatch", "The PayPal order amount does not match the Founding 100 offer.");
  }
  if (order.status === "VOIDED") {
    throw new ApiError(409, "order_not_payable", "This PayPal order is no longer payable.");
  }

  const response = await paypalFetch(env, token, `/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, {
    method: "POST"
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new ApiError(502, "paypal_capture_failed", `PayPal capture failed: ${detail.slice(0, 200)}`);
  }

  const data = await response.json().catch(() => null);
  if (!data || typeof data.id !== "string") {
    throw new ApiError(502, "paypal_capture_failed", "PayPal capture failed.");
  }

  const capture = (data.purchase_units && data.purchase_units[0] && Array.isArray(data.purchase_units[0].payments && data.purchase_units[0].payments.captures))
    ? data.purchase_units[0].payments.captures[0]
    : null;

  const captureObj = {
    captureId: capture && typeof capture.id === "string" ? capture.id : null,
    orderId: data.id,
    invoiceId: orgId,
    customId: orgId,
    status: capture && typeof capture.status === "string" ? capture.status : data.status,
    amount: capture && capture.amount && typeof capture.amount.value === "string" ? capture.amount.value : null,
    currency: capture && capture.amount && typeof capture.amount.currency_code === "string" ? capture.amount.currency_code : null,
    createTime: capture && typeof capture.create_time === "string" ? capture.create_time : null
  };

  const transactionId = captureObj.captureId || captureObj.orderId;

  let outcome;
  try {
    outcome = await activateFoundingSeatFromPayPalCapture(env, captureObj);
  } catch (error) {
    throw error;
  }

  try {
    await recordAudit(env.DB, {
      organizationId: orgId,
      actorUserId: userId,
      action: "billing.paypal_order_captured",
      resourceType: "paypal_order",
      resourceId: orderId,
      metadata: { captureId: captureObj.captureId, ...outcome }
    });
  } catch {
    // Audit failures must not block capture acknowledgement.
  }

  return json({
    ok: true,
    orderId: data.id,
    captureId: captureObj.captureId,
    transactionIdMasked: maskTransactionId(transactionId),
    captureStatus: captureObj.status,
    ...outcome
  });
}
