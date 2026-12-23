import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createTestEnv, TestClient, PASSWORD, uniqueEmail } from "./helpers/harness.js";
import { billingStatus } from "../src/plan-catalog.js";

const API_KEY = "polar_live_test_key_value_123456";
const WEBHOOK_SECRET = "whsec_" + Buffer.from("scale-flow-test-webhook-signing-key").toString("base64");
const PRODUCT_ID = "prod_founding_100";

const LIVE = {
  POLAR_API_KEY: API_KEY,
  POLAR_WEBHOOK_SECRET: WEBHOOK_SECRET,
  POLAR_PRODUCT_ID: PRODUCT_ID
};

function signPolar(secret, webhookId, timestampSec, rawBody) {
  const keyText = secret.startsWith("whsec_") ? secret.slice(6) : secret;
  const key = Buffer.from(keyText, "base64");
  const mac = createHmac("sha256", key).update(`${webhookId}.${timestampSec}.${rawBody}`).digest("base64");
  return `v1,${mac}`;
}

function webhookHeaders(secret, webhookId, rawBody, timestampSec = Math.floor(Date.now() / 1000)) {
  return {
    "content-type": "application/json",
    "webhook-id": webhookId,
    "webhook-timestamp": String(timestampSec),
    "webhook-signature": signPolar(secret, webhookId, timestampSec, rawBody)
  };
}

async function withFetchMock(handler, fn) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === "string" ? input : input.url;
    const method = (init.method || "GET").toUpperCase();
    let body = null;
    if (typeof init.body === "string") {
      try { body = JSON.parse(init.body); } catch { body = init.body; }
    }
    const headers = {};
    for (const [key, value] of Object.entries(init.headers || {})) headers[String(key).toLowerCase()] = value;
    const call = { url, method, headers, body };
    calls.push(call);
    return handler({ url, method, headers, body, call });
  };
  try {
    return await fn(calls);
  } finally {
    globalThis.fetch = original;
  }
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

async function signupOwner(env, org = "Polar Workspace") {
  const client = new TestClient(env, { ip: "203.0.113.70" });
  await client.primeCsrf();
  const email = uniqueEmail("polar");
  const res = await client.signup(email, PASSWORD, org);
  assert.equal(res.status, 201, JSON.stringify(res.data));
  const admin = new TestClient(env, { ip: "203.0.113.98" });
  const users = await admin.api("GET", "/api/admin/users", { headers: { "x-admin-key": env.ADMIN_API_KEY } });
  const user = (users.data.users || []).find((u) => u.email === email);
  if (user) await admin.api("POST", `/api/admin/users/${user.id}/verify-email`, { body: {}, headers: { "x-admin-key": env.ADMIN_API_KEY } });
  return { client, email, userId: res.data.user.id, orgId: res.data.organization.id };
}

test("billing status is derived from the Polar environment and never exposes secret values", async () => {
  const none = billingStatus(createTestEnv());
  assert.equal(none.status, "polar_not_configured");
  assert.equal(none.automaticPayments, false);
  assert.equal(none.liveChargesEnabled, false);
  assert.equal(none.verification, "polar_webhook_signature");

  const liveEnv = createTestEnv(LIVE);
  const live = billingStatus(liveEnv);
  assert.equal(live.status, "polar_live_automatic");
  assert.equal(live.automaticPayments, true);
  assert.equal(live.liveChargesEnabled, true);
  assert.equal(live.verification, "polar_webhook_signature");
  assert.equal(live.polar.mode, "live");
  assert.equal(live.polar.apiBase, "https://api.polar.sh");
  assert.equal(JSON.stringify(live).includes(API_KEY), false);
  assert.equal(JSON.stringify(live).includes(WEBHOOK_SECRET), false);

  const sandbox = billingStatus(createTestEnv({ POLAR_API_KEY: API_KEY, POLAR_API_BASE: "https://sandbox-api.polar.sh" }));
  assert.equal(sandbox.status, "polar_sandbox_automatic");
  assert.equal(sandbox.liveChargesEnabled, false);
  assert.equal(sandbox.polar.mode, "sandbox");

  const pending = billingStatus(createTestEnv({ POLAR_API_KEY: API_KEY }));
  assert.equal(pending.status, "polar_live_webhook_pending");
  assert.equal(pending.liveChargesEnabled, false);

  const custom = billingStatus(createTestEnv({ POLAR_API_KEY: API_KEY, POLAR_API_BASE: "https://polar.example.invalid" }));
  assert.equal(custom.status, "polar_custom_endpoint");
  assert.equal(custom.liveChargesEnabled, false);

  const publicClient = new TestClient(liveEnv);
  const offer = await publicClient.api("GET", "/api/billing/offer");
  assert.equal(offer.status, 200);
  assert.equal(offer.data.billing.status, "polar_live_automatic");
  assert.equal(offer.data.billing.verification, "polar_webhook_signature");
  assert.equal(offer.data.offer.verification, "polar_webhook_signature");
  assert.equal(offer.data.offer.paymentUrl, null);
  const serialized = JSON.stringify(offer.data);
  assert.equal(serialized.includes(API_KEY), false);
  assert.equal(serialized.includes(WEBHOOK_SECRET), false);
  assert.equal(serialized.includes("manual_paypal_verification"), false);
});

test("Buy Now creates a Polar checkout for USD 149 bound to the owner workspace", async () => {
  const env = createTestEnv(LIVE);
  await withFetchMock(({ url, method }) => {
    if (url === "https://api.polar.sh/v1/checkouts/" && method === "POST") {
      return jsonResponse({ id: "chk_100", url: "https://polar.sh/checkout/chk_100" }, 201);
    }
    return jsonResponse({ error: "unexpected_polar_call", url, method }, 404);
  }, async (calls) => {
    const other = await signupOwner(env, "Other workspace");
    const { client, orgId, userId } = await signupOwner(env, "Polar Buyer");
    const created = await client.api("POST", "/api/billing/polar/checkout", { body: {} });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    assert.equal(created.data.checkoutId, "chk_100");
    assert.equal(created.data.checkoutUrl, "https://polar.sh/checkout/chk_100");
    assert.equal(created.data.amountMinor, 14900);
    assert.equal(created.data.currency, "USD");
    assert.equal(created.data.mode, "live");
    assert.equal(JSON.stringify(created.data).includes(API_KEY), false);

    const call = calls.find((c) => c.url === "https://api.polar.sh/v1/checkouts/");
    assert.ok(call);
    assert.equal(call.body.products[0], PRODUCT_ID);
    assert.equal(call.body.external_customer_id, orgId);
    assert.notEqual(call.body.external_customer_id, other.orgId);
    assert.equal(call.body.metadata.organization_id, orgId);
    assert.equal(call.body.metadata.user_id, userId);
    assert.equal(call.headers.authorization, `Bearer ${API_KEY}`);
    assert.equal(call.headers["polar-version"], "2026-10");

    const anonymous = new TestClient(env, { ip: "203.0.113.71" });
    await anonymous.primeCsrf();
    const rejected = await anonymous.api("POST", "/api/billing/polar/checkout", { body: {} });
    assert.equal(rejected.status, 401);
  });

  // Without Polar credentials no checkout can be created and no network call is made.
  const noPolarEnv = createTestEnv();
  await withFetchMock(() => {
    throw new Error("network must not be called");
  }, async (calls) => {
    const { client } = await signupOwner(noPolarEnv, "No Polar");
    const res = await client.api("POST", "/api/billing/polar/checkout", { body: {} });
    assert.equal(res.status, 503);
    assert.equal(res.data.code, "polar_not_configured");
    assert.equal(calls.length, 0);
  });

  // Product lookup is used when POLAR_PRODUCT_ID is not configured.
  const lookupEnv = createTestEnv({ POLAR_API_KEY: API_KEY, POLAR_WEBHOOK_SECRET: WEBHOOK_SECRET });
  await withFetchMock(({ url, method }) => {
    if (url === "https://api.polar.sh/v1/products/" && method === "GET") {
      return jsonResponse({ items: [{ id: "prod_auto", name: "Founding 100 annual access" }] });
    }
    if (url === "https://api.polar.sh/v1/checkouts/" && method === "POST") {
      return jsonResponse({ id: "chk_auto", url: "https://polar.sh/checkout/chk_auto" }, 201);
    }
    return jsonResponse({ error: "unexpected" }, 404);
  }, async (calls) => {
    const { client } = await signupOwner(lookupEnv, "Auto Product");
    const res = await client.api("POST", "/api/billing/polar/checkout", { body: {} });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    const create = calls.find((c) => c.method === "POST" && c.url === "https://api.polar.sh/v1/checkouts/");
    assert.deepEqual(create.body.products, ["prod_auto"]);
  });
});

test("Polar webhook activates a seat only on a verified paid order and releases it on refund", async () => {
  const env = createTestEnv(LIVE);
  const { client, orgId, userId } = await signupOwner(env, "Polar Activation");
  const paidAt = new Date(Date.now() - 60 * 1000).toISOString();
  const order = {
    id: "ord_paid_100",
    status: "paid",
    total_amount: 14900,
    currency: "usd",
    created_at: paidAt,
    product_id: PRODUCT_ID,
    customer: { external_id: orgId },
    metadata: { organization_id: orgId, user_id: userId }
  };
  const postWebhook = async (event, id, headersOverride = null) => {
    const raw = JSON.stringify(event);
    const headers = headersOverride || webhookHeaders(WEBHOOK_SECRET, id, raw);
    return client.api("POST", "/api/webhooks/polar", { body: raw, headers });
  };

  // Bad signature is rejected and creates no seat.
  const badRaw = JSON.stringify({ type: "order.paid", data: order });
  const bad = await client.api("POST", "/api/webhooks/polar", {
    body: badRaw,
    headers: { ...webhookHeaders(WEBHOOK_SECRET, "msg_bad", badRaw), "webhook-signature": "v1,AAAA" }
  });
  assert.equal(bad.status, 401);
  assert.equal(bad.data.code, "invalid_signature");

  // Wrong amount is acknowledged but never activates access.
  const wrong = await postWebhook({ type: "order.paid", data: { ...order, id: "ord_wrong_1", total_amount: 100 } }, "msg_wrong");
  assert.equal(wrong.status, 200);
  assert.equal(wrong.data.activated, false);
  assert.equal(wrong.data.reason, "amount_mismatch");
  const afterWrong = await client.api("GET", "/api/billing");
  assert.equal(afterWrong.data.plan.key, "starter");
  assert.equal(afterWrong.data.payments.length, 0);

  // Verified paid order grants seat 1, 365 days and a paid invoice.
  const paid = await postWebhook({ type: "order.paid", data: order }, "msg_paid");
  assert.equal(paid.status, 200, JSON.stringify(paid.data));
  assert.equal(paid.data.activated, true);
  assert.equal(paid.data.seatNumber, 1);
  assert.equal(paid.data.organizationId, orgId);
  assert.equal(paid.data.userId, userId);

  const billing = await client.api("GET", "/api/billing");
  assert.equal(billing.data.plan.key, "agency");
  assert.equal(billing.data.plan.source, "founding_100");
  assert.equal(billing.data.plan.entitlement.seatNumber, 1);
  assert.equal(billing.data.availability.confirmedPaid, 1);
  assert.equal(billing.data.availability.remaining, 99);
  assert.equal(billing.data.payments.length, 1);
  assert.equal(billing.data.payments[0].status, "completed");
  assert.equal(billing.data.payments[0].provider, "polar");
  assert.equal(billing.data.invoices.length, 1);
  assert.equal(billing.data.invoices[0].status, "paid");
  assert.equal(Date.parse(billing.data.plan.entitlement.accessExpiresAt) - Date.parse(paidAt), 365 * 24 * 3600 * 1000);

  // Duplicate webhook event id is acknowledged without creating a second seat.
  const duplicate = await postWebhook({ type: "order.paid", data: order }, "msg_paid");
  assert.equal(duplicate.status, 200);
  assert.equal(duplicate.data.duplicate, true);
  const stillOne = await env.DB.prepare("SELECT COUNT(*) AS total FROM founding_offer_payments WHERE status = 'completed'").first();
  assert.equal(Number(stillOne.total), 1);

  // Refund releases the seat, voids the invoice and returns the workspace to starter.
  const refund = await postWebhook({ type: "order.refunded", data: { ...order } }, "msg_refund");
  assert.equal(refund.status, 200, JSON.stringify(refund.data));
  assert.equal(refund.data.released, true);
  const afterRefund = await client.api("GET", "/api/billing");
  assert.equal(afterRefund.data.plan.key, "starter");
  assert.equal(afterRefund.data.plan.entitlement, null);
  assert.equal(afterRefund.data.availability.remaining, 100);
  assert.equal(afterRefund.data.payments[0].status, "refunded");
  assert.equal(afterRefund.data.invoices[0].status, "void");

  // order.updated with paid status activates the released seat for a new order.
  const updatedPaid = await postWebhook({ type: "order.updated", data: { ...order, id: "ord_second_200" } }, "msg_updated");
  assert.equal(updatedPaid.status, 200, JSON.stringify(updatedPaid.data));
  assert.equal(updatedPaid.data.activated, true);
  assert.equal(updatedPaid.data.seatNumber, 1);
  const secondBilling = await client.api("GET", "/api/billing");
  assert.equal(secondBilling.data.plan.key, "agency");
  assert.equal(secondBilling.data.availability.remaining, 99);
});

test("admin Polar endpoints require the admin key, reuse existing webhooks and report readiness", async () => {
  const env = createTestEnv(LIVE);
  const key = { "x-admin-key": env.ADMIN_API_KEY };
  await withFetchMock(({ url, method }) => {
    if (url === "https://api.polar.sh/v1/webhooks/endpoints/" && method === "GET") {
      return jsonResponse({ items: [{ id: "wh_existing", url: "https://app.test/api/webhooks/polar" }] });
    }
    if (url === "https://api.polar.sh/v1/webhooks/endpoints/wh_existing" && method === "PATCH") {
      return jsonResponse({ id: "wh_existing" });
    }
    if (url === "https://api.polar.sh/v1/products/?limit=1" && method === "GET") {
      return jsonResponse({ items: [{ id: PRODUCT_ID }] });
    }
    return jsonResponse({ error: "unexpected_polar_call", url, method }, 404);
  }, async (calls) => {
    const admin = new TestClient(env, { ip: "203.0.113.72" });
    assert.equal((await admin.api("POST", "/api/admin/polar/webhook", { body: {} })).status, 401);
    const registered = await admin.api("POST", "/api/admin/polar/webhook", { body: {}, headers: key });
    assert.equal(registered.status, 200, JSON.stringify(registered.data));
    assert.equal(registered.data.created, false);
    assert.equal(registered.data.webhookId, "wh_existing");
    assert.equal(registered.data.url, "https://app.test/api/webhooks/polar");
    assert.deepEqual(registered.data.eventTypes, ["order.paid", "order.refunded", "order.updated", "checkout.created", "checkout.updated", "checkout.expired"]);
    assert.equal(calls.some((c) => c.method === "POST" && c.url === "https://api.polar.sh/v1/webhooks/endpoints/"), false);
    const patch = calls.find((c) => c.method === "PATCH" && c.url.endsWith("/wh_existing"));
    assert.ok(patch);
    assert.deepEqual(patch.body.events, ["order.paid", "order.refunded", "order.updated", "checkout.created", "checkout.updated", "checkout.expired"]);

    assert.equal((await admin.api("GET", "/api/admin/polar/status")).status, 401);
    const status = await admin.api("GET", "/api/admin/polar/status", { headers: key });
    assert.equal(status.status, 200, JSON.stringify(status.data));
    assert.equal(status.data.mode, "live");
    assert.equal(status.data.credentialsConfigured, true);
    assert.equal(status.data.webhookSecretConfigured, true);
    assert.equal(status.data.productIdConfigured, true);
    assert.equal(status.data.liveReady, true);
    assert.equal(status.data.tokenOk, true);
    assert.equal(status.data.configuredWebhookUrl, "https://app.test/api/webhooks/polar");
    const serialized = JSON.stringify(status.data);
    assert.equal(serialized.includes(API_KEY), false);
    assert.equal(serialized.includes(WEBHOOK_SECRET), false);
  });

  const env2 = createTestEnv({ POLAR_API_KEY: API_KEY, POLAR_PRODUCT_ID: PRODUCT_ID });
  await withFetchMock(({ url, method }) => {
    if (url === "https://api.polar.sh/v1/webhooks/endpoints/" && method === "GET") return jsonResponse({ items: [] });
    if (url === "https://api.polar.sh/v1/webhooks/endpoints/" && method === "POST") {
      return jsonResponse({ id: "wh_new", secret: "whsec_new_secret_value" }, 201);
    }
    return jsonResponse({ error: "unexpected" }, 404);
  }, async (calls) => {
    const admin = new TestClient(env2, { ip: "203.0.113.73" });
    const registered = await admin.api("POST", "/api/admin/polar/webhook", { body: {}, headers: { "x-admin-key": env2.ADMIN_API_KEY } });
    assert.equal(registered.status, 200, JSON.stringify(registered.data));
    assert.equal(registered.data.created, true);
    assert.equal(registered.data.webhookId, "wh_new");
    assert.equal(registered.data.webhookSecret, "whsec_new_secret_value");
    const post = calls.find((c) => c.method === "POST" && c.url === "https://api.polar.sh/v1/webhooks/endpoints/");
    assert.equal(post.body.format, "raw");
    assert.deepEqual(post.body.events, ["order.paid", "order.refunded", "order.updated", "checkout.created", "checkout.updated", "checkout.expired"]);
  });
});
