import test from "node:test";
import assert from "node:assert/strict";
import { createTestEnv, TestClient, PASSWORD, uniqueEmail } from "./helpers/harness.js";
import { billingStatus } from "../src/plan-catalog.js";

const LIVE = {
  PAYPAL_API_BASE: "https://api-m.paypal.com",
  PAYPAL_CLIENT_ID: "live-client-id-value",
  PAYPAL_CLIENT_SECRET: "live-client-secret-value",
  PAYPAL_WEBHOOK_ID: "WH_LIVE_1"
};

const SANDBOX = {
  PAYPAL_API_BASE: "https://api-m.sandbox.paypal.com",
  PAYPAL_CLIENT_ID: "sandbox-client-id",
  PAYPAL_CLIENT_SECRET: "sandbox-client-secret",
  PAYPAL_WEBHOOK_ID: "WH_SANDBOX_1"
};

const PAID_TIME = new Date(Date.now() - 60 * 1000).toISOString();

const WEBHOOK_HEADERS = {
  "paypal-transmission-id": "txn-1",
  "paypal-transmission-time": "2026-12-22T10:00:00Z",
  "paypal-transmission-sig": "signature",
  "paypal-cert-url": "https://api.paypal.com/v1/notifications/certs/CERT-1",
  "paypal-auth-algo": "SHA256withRSA"
};

function paypalMock(options = {}) {
  const state = {
    orderCustomId: options.orderCustomId,
    orderStatus: options.orderStatus ?? "APPROVED",
    orderAmount: options.orderAmount ?? "149.00",
    orderCurrency: options.orderCurrency ?? "USD",
    captureStatus: options.captureStatus ?? "COMPLETED",
    verifyStatus: options.verifyStatus ?? "SUCCESS",
    webhooks: options.webhooks ?? [],
    nextWebhookId: options.nextWebhookId ?? "WH_NEW_1"
  };
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === "string" ? input : input.url;
    const method = (init.method || "GET").toUpperCase();
    let parsedBody = null;
    if (typeof init.body === "string") {
      try { parsedBody = JSON.parse(init.body); } catch { parsedBody = init.body; }
    }
    const call = { url, method, headers: init.headers || {}, body: parsedBody };
    calls.push(call);
    const u = new URL(url);
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (u.pathname === "/v1/oauth2/token" && method === "POST") return json({ access_token: "tok_test" });
    if (u.pathname === "/v2/checkout/orders" && method === "POST") {
      return json({ id: "ORDER123", status: "CREATED", links: [{ rel: "approve", href: "https://www.paypal.com/checkoutnow?token=ORDER123" }] }, 201);
    }
    if (u.pathname === "/v2/checkout/orders/ORDER123" && method === "GET") {
      return json({
        id: "ORDER123",
        status: state.orderStatus,
        purchase_units: [{
          custom_id: state.orderCustomId,
          invoice_id: state.orderCustomId,
          amount: { currency_code: state.orderCurrency, value: state.orderAmount }
        }]
      });
    }
    if (u.pathname === "/v2/checkout/orders/ORDER123/capture" && method === "POST") {
      return json({
        id: "ORDER123",
        status: "COMPLETED",
        purchase_units: [{
          custom_id: state.orderCustomId,
          payments: {
            captures: [{
              id: "CAPTURE123",
              status: state.captureStatus,
              amount: { currency_code: "USD", value: "149.00" },
              create_time: PAID_TIME
            }]
          }
        }]
      }, 201);
    }
    if (u.pathname === "/v1/notifications/verify-webhook-signature" && method === "POST") {
      return json({ verification_status: state.verifyStatus });
    }
    if (u.pathname === "/v1/notifications/webhooks" && method === "GET") return json({ webhooks: state.webhooks });
    if (u.pathname === "/v1/notifications/webhooks" && method === "POST") {
      return json({ id: state.nextWebhookId, url: parsedBody?.url, event_types: parsedBody?.event_types || [] }, 201);
    }
    if (u.pathname.startsWith("/v1/notifications/webhooks/") && method === "PATCH") {
      return json({ id: u.pathname.split("/").pop(), event_types: parsedBody?.[0]?.value || [] });
    }
    return json({ error: "unexpected_paypal_call", path: u.pathname, method }, 404);
  };
  return { calls, state, restore: () => { globalThis.fetch = original; } };
}

async function owner(env, ip = "203.0.113.70") {
  const client = new TestClient(env, { ip });
  await client.primeCsrf();
  const email = uniqueEmail("pp");
  const res = await client.signup(email, PASSWORD, "PayPal Workspace");
  assert.equal(res.status, 201, JSON.stringify(res.data));
  const admin = new TestClient(env, { ip: "203.0.113.99" });
  const users = await admin.api("GET", "/api/admin/users", { headers: { "x-admin-key": env.ADMIN_API_KEY } });
  const user = (users.data.users || []).find((u) => u.email === email);
  if (user) await admin.api("POST", `/api/admin/users/${user.id}/verify-email`, { body: {}, headers: { "x-admin-key": env.ADMIN_API_KEY } });
  return { client, orgId: res.data.organization.id, userId: res.data.user.id };
}

function captureEvent(eventType, { id = "WH-EVT-1", captureId = "CAP1", customId, orderId, amount = "149.00", currency = "USD", status = "COMPLETED" } = {}) {
  const resource = {
    id: captureId,
    status,
    amount: { value: amount, currency_code: currency },
    create_time: PAID_TIME
  };
  if (customId) resource.custom_id = customId;
  if (orderId) resource.supplementary_data = { related_ids: { order_id: orderId } };
  return { id, event_type: eventType, resource };
}

test("payment status is derived from the PayPal environment and never exposes secret values", async () => {
  const none = createTestEnv();
  const noneStatus = billingStatus(none);
  assert.equal(noneStatus.status, "paypal_not_configured");
  assert.equal(noneStatus.liveChargesEnabled, false);
  assert.equal(noneStatus.automaticPayments, false);
  assert.equal(noneStatus.verification, "paypal_api_capture_webhook");

  const liveEnv = createTestEnv(LIVE);
  const liveStatus = billingStatus(liveEnv);
  assert.equal(liveStatus.status, "paypal_live_automatic");
  assert.equal(liveStatus.liveChargesEnabled, true);
  assert.equal(liveStatus.automaticPayments, true);
  assert.equal(liveStatus.paypal.mode, "live");
  assert.equal(liveStatus.paypal.apiBase, "https://api-m.paypal.com");

  const offer = await new TestClient(liveEnv).api("GET", "/api/billing/offer");
  assert.equal(offer.status, 200);
  assert.equal(offer.data.billing.status, "paypal_live_automatic");
  assert.equal(offer.data.billing.liveChargesEnabled, true);
  assert.equal(offer.data.checkout.automatic, true);
  assert.equal(offer.data.checkout.liveChargesEnabled, true);
  assert.equal(offer.data.offer.verification, "paypal_api_capture_webhook");
  const serialized = JSON.stringify(offer.data);
  assert.equal(serialized.includes("manual_paypal_verification"), false);
  assert.equal(serialized.includes("manual_merchant_verification"), false);
  for (const secret of [LIVE.PAYPAL_CLIENT_ID, LIVE.PAYPAL_CLIENT_SECRET, LIVE.PAYPAL_WEBHOOK_ID]) {
    assert.equal(serialized.includes(secret), false);
  }

  const sandboxStatus = billingStatus(createTestEnv(SANDBOX));
  assert.equal(sandboxStatus.status, "paypal_sandbox_automatic");
  assert.equal(sandboxStatus.liveChargesEnabled, false);
  assert.equal(sandboxStatus.automaticPayments, true);
  assert.equal(sandboxStatus.paypal.mode, "sandbox");

  const pendingStatus = billingStatus(createTestEnv({ ...LIVE, PAYPAL_WEBHOOK_ID: "" }));
  assert.equal(pendingStatus.status, "paypal_live_webhook_pending");
  assert.equal(pendingStatus.liveChargesEnabled, false);
  assert.equal(pendingStatus.automaticPayments, true);

  const customStatus = billingStatus(createTestEnv({ ...LIVE, PAYPAL_API_BASE: "https://api-m.example.invalid" }));
  assert.equal(customStatus.status, "paypal_custom_endpoint");
  assert.equal(customStatus.liveChargesEnabled, false);
});

test("Buy Now creates a PayPal order for USD 149 bound to the owner workspace", async () => {
  const env = createTestEnv(LIVE);
  const mock = paypalMock();
  try {
    const { client, orgId } = await owner(env);
    const created = await client.api("POST", "/api/billing/paypal/orders", { body: {} });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    assert.equal(created.data.orderId, "ORDER123");
    assert.equal(created.data.approvalUrl, "https://www.paypal.com/checkoutnow?token=ORDER123");
    assert.equal(created.data.amount, "149.00");
    assert.equal(created.data.currency, "USD");
    assert.equal(created.data.mode, "live");

    const createCall = mock.calls.find((call) => call.url === "https://api-m.paypal.com/v2/checkout/orders" && call.method === "POST");
    assert.ok(createCall);
    assert.equal(createCall.body.intent, "CAPTURE");
    assert.equal(createCall.body.purchase_units[0].custom_id, orgId);
    assert.equal(createCall.body.purchase_units[0].invoice_id, orgId);
    assert.deepEqual(createCall.body.purchase_units[0].amount, { currency_code: "USD", value: "149.00" });
    assert.equal(createCall.body.application_context.return_url, "https://app.test/app?paypal_return=1");
    assert.equal(createCall.body.application_context.cancel_url, "https://app.test/app?paypal_cancel=1");

    const anonymous = new TestClient(env, { ip: "203.0.113.71" });
    const rejected = await anonymous.api("POST", "/api/billing/paypal/orders", { body: {} });
    assert.equal(rejected.status, 403);
  } finally {
    mock.restore();
  }

  const unconfigured = createTestEnv();
  const noPaypal = paypalMock();
  try {
    const { client } = await owner(unconfigured, "203.0.113.72");
    const res = await client.api("POST", "/api/billing/paypal/orders", { body: {} });
    assert.equal(res.status, 503);
    assert.equal(res.data.code, "paypal_not_configured");
    assert.equal(noPaypal.calls.length, 0);
  } finally {
    noPaypal.restore();
  }
});

test("capture activates a seat and 365 days only for a completed USD 149 capture of this workspace", async () => {
  const env = createTestEnv(LIVE);
  const { client, orgId } = await owner(env);

  // Pending capture records no payment and grants no access.
  const pendingMock = paypalMock({ orderCustomId: orgId, captureStatus: "PENDING" });
  try {
    const pending = await client.api("POST", "/api/billing/paypal/orders/ORDER123/capture", { body: {} });
    assert.equal(pending.status, 200, JSON.stringify(pending.data));
    assert.equal(pending.data.activated, false);
    assert.equal(pending.data.reason, "capture_not_completed");
    const before = await client.api("GET", "/api/billing");
    assert.equal(before.data.plan.key, "starter");
    assert.equal(before.data.payments.length, 0);
  } finally {
    pendingMock.restore();
  }

  // Another workspace's order is rejected before any capture call.
  const foreignMock = paypalMock({ orderCustomId: "org_someone_else" });
  try {
    const foreign = await client.api("POST", "/api/billing/paypal/orders/ORDER123/capture", { body: {} });
    assert.equal(foreign.status, 403);
    assert.equal(foreign.data.code, "order_not_owned");
    assert.equal(foreignMock.calls.some((call) => call.url.endsWith("/capture")), false);
  } finally {
    foreignMock.restore();
  }

  // Wrong order amount is rejected before any capture call.
  const amountMock = paypalMock({ orderCustomId: orgId, orderAmount: "1.00" });
  try {
    const wrongAmount = await client.api("POST", "/api/billing/paypal/orders/ORDER123/capture", { body: {} });
    assert.equal(wrongAmount.status, 409);
    assert.equal(wrongAmount.data.code, "order_amount_mismatch");
    assert.equal(amountMock.calls.some((call) => call.url.endsWith("/capture")), false);
  } finally {
    amountMock.restore();
  }

  const mock = paypalMock({ orderCustomId: orgId });
  try {
    const captured = await client.api("POST", "/api/billing/paypal/orders/ORDER123/capture", { body: {} });
    assert.equal(captured.status, 200, JSON.stringify(captured.data));
    assert.equal(captured.data.activated, true);
    assert.equal(captured.data.seatNumber, 1);
    assert.equal(Date.parse(captured.data.accessExpiresAt) - Date.parse(PAID_TIME), 365 * 24 * 3600 * 1000);

    const billing = await client.api("GET", "/api/billing");
    assert.equal(billing.data.plan.key, "agency");
    assert.equal(billing.data.plan.source, "founding_100");
    assert.equal(billing.data.payments.length, 1);
    assert.equal(billing.data.payments[0].status, "completed");
    assert.equal(billing.data.payments[0].seatNumber, 1);
    assert.equal(billing.data.invoices.length, 1);
    assert.equal(billing.data.invoices[0].status, "paid");
    assert.equal(billing.data.availability.confirmedPaid, 1);
    assert.equal(billing.data.availability.remaining, 99);

    // Repeating the same capture never grants a second seat.
    const repeated = await client.api("POST", "/api/billing/paypal/orders/ORDER123/capture", { body: {} });
    assert.equal(repeated.status, 200);
    assert.equal(repeated.data.activated, false);
    assert.equal(repeated.data.reason, "already_completed");
    const count = await env.DB.prepare("SELECT COUNT(*) AS total FROM founding_offer_payments").first();
    assert.equal(Number(count.total), 1);
  } finally {
    mock.restore();
  }
});

test("PayPal webhook is signature-verified, idempotent, and handles completed, refunded, reversed, and denied captures", async () => {
  const env = createTestEnv(LIVE);
  const { client, orgId } = await owner(env);
  const mock = paypalMock({ orderCustomId: orgId });
  try {
    // Invalid signature never activates anything.
    mock.state.verifyStatus = "FAILURE";
    const bad = await client.api("POST", "/api/webhooks/paypal", { body: captureEvent("PAYMENT.CAPTURE.COMPLETED", { customId: orgId }), headers: WEBHOOK_HEADERS });
    assert.equal(bad.status, 401);
    assert.equal(bad.data.code, "invalid_signature");
    mock.state.verifyStatus = "SUCCESS";

    // Wrong amount never activates anything.
    const wrongAmount = await client.api("POST", "/api/webhooks/paypal", {
      body: captureEvent("PAYMENT.CAPTURE.COMPLETED", { id: "WH-EVT-AMOUNT", captureId: "CAP_AMOUNT", customId: orgId, amount: "1.00" }),
      headers: WEBHOOK_HEADERS
    });
    assert.equal(wrongAmount.status, 200);
    assert.equal(wrongAmount.data.activated, false);
    let count = await env.DB.prepare("SELECT COUNT(*) AS total FROM founding_offer_payments").first();
    assert.equal(Number(count.total), 0);

    // A verified completed capture grants seat 1 with 365 days.
    const completed = await client.api("POST", "/api/webhooks/paypal", { body: captureEvent("PAYMENT.CAPTURE.COMPLETED", { customId: orgId }), headers: WEBHOOK_HEADERS });
    assert.equal(completed.status, 200, JSON.stringify(completed.data));
    assert.equal(completed.data.activated, true);
    assert.equal(completed.data.seatNumber, 1);
    assert.equal(Date.parse(completed.data.accessExpiresAt) - Date.parse(PAID_TIME), 365 * 24 * 3600 * 1000);

    const billing = await client.api("GET", "/api/billing");
    assert.equal(billing.data.plan.key, "agency");
    assert.equal(billing.data.plan.source, "founding_100");
    assert.equal(billing.data.payments.length, 1);
    assert.equal(billing.data.invoices.length, 1);

    // Duplicate delivery (same event ID) is acknowledged without reprocessing.
    const duplicate = await client.api("POST", "/api/webhooks/paypal", { body: captureEvent("PAYMENT.CAPTURE.COMPLETED", { customId: orgId }), headers: WEBHOOK_HEADERS });
    assert.equal(duplicate.status, 200);
    assert.equal(duplicate.data.duplicate, true);
    // A different event ID for the same capture is also idempotent at the ledger.
    const replay = await client.api("POST", "/api/webhooks/paypal", {
      body: captureEvent("PAYMENT.CAPTURE.COMPLETED", { id: "WH-EVT-2", customId: orgId }),
      headers: WEBHOOK_HEADERS
    });
    assert.equal(replay.status, 200);
    assert.equal(replay.data.activated, false);
    assert.equal(replay.data.reason, "already_completed");
    count = await env.DB.prepare("SELECT COUNT(*) AS total FROM founding_offer_payments").first();
    assert.equal(Number(count.total), 1);

    // Refund releases the seat, voids the invoice, and returns the plan to Starter.
    const refunded = await client.api("POST", "/api/webhooks/paypal", {
      body: captureEvent("PAYMENT.CAPTURE.REFUNDED", { id: "WH-EVT-3", customId: orgId }),
      headers: WEBHOOK_HEADERS
    });
    assert.equal(refunded.status, 200, JSON.stringify(refunded.data));
    assert.equal(refunded.data.released, true);
    const afterRefund = await client.api("GET", "/api/billing");
    assert.equal(afterRefund.data.plan.key, "starter");
    assert.equal(afterRefund.data.payments[0].status, "refunded");
    assert.equal(afterRefund.data.invoices[0].status, "void");
    assert.equal(afterRefund.data.availability.remaining, 100);

    // A new verified capture (resolved through the PayPal order when custom_id is absent) activates again; reversal releases it.
    const second = await client.api("POST", "/api/webhooks/paypal", {
      body: captureEvent("PAYMENT.CAPTURE.COMPLETED", { id: "WH-EVT-4", captureId: "CAP2", orderId: "ORDER123" }),
      headers: WEBHOOK_HEADERS
    });
    assert.equal(second.status, 200, JSON.stringify(second.data));
    assert.equal(second.data.activated, true);
    assert.equal(second.data.seatNumber, 1);
    const reversed = await client.api("POST", "/api/webhooks/paypal", {
      body: captureEvent("PAYMENT.CAPTURE.REVERSED", { id: "WH-EVT-5", captureId: "CAP2", orderId: "ORDER123" }),
      headers: WEBHOOK_HEADERS
    });
    assert.equal(reversed.status, 200);
    assert.equal(reversed.data.released, true);

    // Denied captures are acknowledged and never create a payment.
    const denied = await client.api("POST", "/api/webhooks/paypal", {
      body: captureEvent("PAYMENT.CAPTURE.DENIED", { id: "WH-EVT-6", captureId: "CAP3", status: "DECLINED" }),
      headers: WEBHOOK_HEADERS
    });
    assert.equal(denied.status, 200);
    assert.equal(denied.data.denied, true);
    const finalCount = await env.DB.prepare("SELECT COUNT(*) AS total FROM founding_offer_payments").first();
    assert.equal(Number(finalCount.total), 2);
  } finally {
    mock.restore();
  }
});

test("admin PayPal endpoints require the admin key, reuse existing webhooks, and report live readiness", async () => {
  const existing = [{
    id: "WH_LIVE_1",
    url: "https://app.test/api/webhooks/paypal",
    event_types: [
      { name: "PAYMENT.CAPTURE.COMPLETED" },
      { name: "PAYMENT.CAPTURE.DENIED" },
      { name: "PAYMENT.CAPTURE.REFUNDED" },
      { name: "PAYMENT.CAPTURE.REVERSED" }
    ]
  }];
  const env = createTestEnv(LIVE);
  const mock = paypalMock({ webhooks: existing });
  try {
    const admin = new TestClient(env, { ip: "203.0.113.90" });
    const key = { "x-admin-key": env.ADMIN_API_KEY };

    assert.equal((await admin.api("POST", "/api/admin/paypal/webhook", { body: {} })).status, 401);
    const registered = await admin.api("POST", "/api/admin/paypal/webhook", { body: {}, headers: key });
    assert.equal(registered.status, 200, JSON.stringify(registered.data));
    assert.equal(registered.data.created, false);
    assert.equal(registered.data.mode, "live");
    assert.equal(registered.data.webhookId, "WH_LIVE_1");
    assert.equal(registered.data.webhookIdMatchesSecret, true);
    assert.equal(registered.data.url, "https://app.test/api/webhooks/paypal");
    assert.deepEqual(registered.data.eventTypes, [
      "PAYMENT.CAPTURE.COMPLETED", "PAYMENT.CAPTURE.DENIED", "PAYMENT.CAPTURE.REFUNDED", "PAYMENT.CAPTURE.REVERSED"
    ]);
    assert.equal(mock.calls.some((call) => call.url === "https://api-m.paypal.com/v1/notifications/webhooks" && call.method === "POST"), false);

    assert.equal((await admin.api("GET", "/api/admin/paypal/status")).status, 401);
    const status = await admin.api("GET", "/api/admin/paypal/status", { headers: key });
    assert.equal(status.status, 200, JSON.stringify(status.data));
    assert.equal(status.data.mode, "live");
    assert.equal(status.data.apiBase, "https://api-m.paypal.com");
    assert.equal(status.data.tokenOk, true);
    assert.equal(status.data.liveReady, true);
    assert.equal(status.data.credentialsConfigured, true);
    assert.equal(status.data.webhookIdConfigured, true);
    assert.equal(status.data.webhookRegisteredForUrl, true);
    assert.equal(status.data.webhookIdInRegistry, true);
    assert.equal(status.data.webhooks.length, 1);
    const serialized = JSON.stringify(status.data);
    for (const secret of [LIVE.PAYPAL_CLIENT_ID, LIVE.PAYPAL_CLIENT_SECRET]) {
      assert.equal(serialized.includes(secret), false);
    }
  } finally {
    mock.restore();
  }

  // With no webhook registered yet, registration creates one.
  const env2 = createTestEnv({ ...LIVE, PAYPAL_WEBHOOK_ID: "WH_PENDING" });
  const mock2 = paypalMock({ webhooks: [], nextWebhookId: "WH_NEW_1" });
  try {
    const admin = new TestClient(env2, { ip: "203.0.113.91" });
    const created = await admin.api("POST", "/api/admin/paypal/webhook", { body: {}, headers: { "x-admin-key": env2.ADMIN_API_KEY } });
    assert.equal(created.status, 200, JSON.stringify(created.data));
    assert.equal(created.data.created, true);
    assert.equal(created.data.webhookId, "WH_NEW_1");
    assert.equal(created.data.webhookIdMatchesSecret, false);
    const createCall = mock2.calls.find((call) => call.method === "POST" && call.url === "https://api-m.paypal.com/v1/notifications/webhooks");
    assert.ok(createCall);
    assert.equal(createCall.body.url, "https://app.test/api/webhooks/paypal");
    assert.equal(createCall.body.event_types.length, 4);
  } finally {
    mock2.restore();
  }
});
