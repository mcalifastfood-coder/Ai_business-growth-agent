import test from "node:test";
import assert from "node:assert/strict";
import { createTestEnv, TestClient, PASSWORD, uniqueEmail } from "./helpers/harness.js";

async function signup(env, ip = "203.0.113.40", org = "Founding Workspace") {
  const client = new TestClient(env, { ip });
  await client.primeCsrf();
  const email = uniqueEmail("pay");
  const res = await client.signup(email, PASSWORD, org);
  assert.equal(res.status, 201, JSON.stringify(res.data));
  // Verify email via admin so gated data endpoints are accessible.
  const admin = new TestClient(env, { ip: "203.0.113.99" });
  const users = await admin.api("GET", "/api/admin/users", { headers: { "x-admin-key": env.ADMIN_API_KEY } });
  const user = (users.data.users || []).find((u) => u.email === email);
  if (user) await admin.api("POST", `/api/admin/users/${user.id}/verify-email`, { body: {}, headers: { "x-admin-key": env.ADMIN_API_KEY } });
  return { client, email, userId: res.data.user.id, orgId: res.data.organization.id };
}

function adminClient(env, ip = "203.0.113.41") {
  return new TestClient(env, { ip });
}

test("public Founding 100 offer reports fixed price, term, cap, and PayPal.Me link", async () => {
  const env = createTestEnv();
  const client = new TestClient(env, { ip: "203.0.113.42" });
  const offer = await client.api("GET", "/api/billing/offer");
  assert.equal(offer.status, 200);
  assert.equal(offer.data.offer.code, "FOUNDING_100_ANNUAL");
  assert.equal(offer.data.offer.priceUsd, 149);
  assert.equal(offer.data.offer.amountMinor, 14900);
  assert.equal(offer.data.offer.accessDays, 365);
  assert.equal(offer.data.offer.capacity, 100);
  assert.equal(offer.data.offer.autoRenew, false);
  assert.equal(offer.data.offer.paymentUrl, "https://www.paypal.com/paypalme/Sellbird/149USD");
  assert.deepEqual(offer.data.availability, { capacity: 100, confirmedPaid: 0, remaining: 100, soldOut: false });
  assert.equal(offer.data.billing.verification, "paypal_api_capture_webhook");
  assert.equal(offer.data.billing.status, "paypal_not_configured");
  assert.equal(offer.data.billing.automaticPayments, false);
  assert.equal(offer.data.verificationNote.includes("never granted from a browser redirect"), true);
});

test("payment claim grants no access until merchant verification, then grants 365 days and an invoice", async () => {
  const env = createTestEnv();
  const { client, orgId, userId } = await signup(env, "203.0.113.43");
  const admin = adminClient(env, "203.0.113.44");
  const key = { "x-admin-key": env.ADMIN_API_KEY };

  const before = await client.api("GET", "/api/billing");
  assert.equal(before.status, 200);
  assert.equal(before.data.plan.key, "starter");
  assert.equal(before.data.plan.source, "plan");
  assert.equal(before.data.payments.length, 0);
  assert.equal(before.data.canClaim, true);

  const badTx = await client.api("POST", "/api/billing/payments/claim", { body: { paypalTransactionId: "x" } });
  assert.equal(badTx.status, 400);
  assert.equal(badTx.data.code, "invalid_transaction_id");
  const future = await client.api("POST", "/api/billing/payments/claim", { body: { paypalTransactionId: "8AB12345CD678901E", paidAt: "2999-01-01T00:00:00.000Z" } });
  assert.equal(future.status, 400);

  const paidAt = new Date(Date.now() - 60 * 1000).toISOString();
  const claim = await client.api("POST", "/api/billing/payments/claim", { body: { paypalTransactionId: "8AB12345CD678901E", paidAt } });
  assert.equal(claim.status, 201, JSON.stringify(claim.data));
  assert.equal(claim.data.accessGranted, false);
  assert.equal(claim.data.payment.status, "review");
  const claimId = claim.data.payment.id;

  const duplicate = await client.api("POST", "/api/billing/payments/claim", { body: { paypalTransactionId: "8AB12345CD678901E" } });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.data.code, "duplicate_transaction");

  // A submitted claim does not change the plan, entitlement, or quotas.
  const afterClaim = await client.api("GET", "/api/billing");
  assert.equal(afterClaim.data.plan.key, "starter");
  assert.equal(afterClaim.data.plan.entitlement, null);
  assert.equal(afterClaim.data.payments.length, 1);
  assert.equal(afterClaim.data.payments[0].status, "review");
  assert.equal(afterClaim.data.payments[0].seatNumber, null);
  assert.equal(/^••••/.test(afterClaim.data.payments[0].providerTransactionIdMasked), true);
  assert.equal(afterClaim.data.payments[0].providerTransactionIdMasked.endsWith("8901E"), true);
  const starterUsage = await client.api("GET", "/api/usage");
  assert.equal(starterUsage.data.plan.quotas.prospects, 250);

  // Admin routes reject customer sessions and the wrong key.
  assert.equal((await client.api("GET", "/api/admin/payments")).status, 401);
  assert.equal((await admin.api("GET", "/api/admin/payments", { headers: { "x-admin-key": "wrong-key-0123456789" } })).status, 401);
  const list = await admin.api("GET", "/api/admin/payments", { headers: key });
  assert.equal(list.status, 200);
  assert.equal(list.data.payments.length, 1);
  assert.equal(list.data.payments[0].status, "review");
  assert.equal(list.data.payments[0].organizationId, orgId);
  assert.equal(list.data.availability.remaining, 100);

  const noConfirm = await admin.api("POST", `/api/admin/payments/${claimId}/verify`, { body: { confirmedInPaypal: true }, headers: key });
  assert.equal(noConfirm.status, 400);
  assert.equal(noConfirm.data.code, "confirmation_required");

  const verified = await admin.api("POST", `/api/admin/payments/${claimId}/verify`, {
    body: { confirmedInPaypal: true, amountMatches: true, noAutoRenewAcknowledged: true, note: "Matched transaction in PayPal merchant account", paidAt },
    headers: key
  });
  assert.equal(verified.status, 200, JSON.stringify(verified.data));
  assert.equal(verified.data.payment.status, "completed");
  assert.equal(verified.data.payment.seatNumber, 1);
  assert.equal(verified.data.effectivePlan, "agency");
  assert.equal(Date.parse(verified.data.payment.accessExpiresAt) - Date.parse(paidAt), 365 * 24 * 3600 * 1000);
  assert.equal(verified.data.invoice.status, "paid");
  assert.equal(verified.data.invoice.amountMinor, 14900);
  assert.equal(verified.data.invoice.currency, "USD");
  assert.match(verified.data.invoice.number, /^F100-1-/);
  assert.equal(verified.data.message.includes("Seat 1"), true);

  const again = await admin.api("POST", `/api/admin/payments/${claimId}/verify`, {
    body: { confirmedInPaypal: true, amountMatches: true, noAutoRenewAcknowledged: true }, headers: key
  });
  assert.equal(again.status, 409);
  assert.equal(again.data.code, "already_verified");

  const billing = await client.api("GET", "/api/billing");
  assert.equal(billing.data.plan.key, "agency");
  assert.equal(billing.data.plan.source, "founding_100");
  assert.equal(billing.data.plan.entitlement.seatNumber, 1);
  assert.equal(billing.data.plan.entitlement.autoRenew, false);
  assert.equal(billing.data.plan.entitlement.accessExpiresAt, verified.data.payment.accessExpiresAt);
  assert.equal(billing.data.availability.confirmedPaid, 1);
  assert.equal(billing.data.availability.remaining, 99);
  assert.equal(billing.data.payments[0].status, "completed");
  assert.equal(billing.data.invoices.length, 1);
  assert.equal(billing.data.invoices[0].status, "paid");
  const usage = await client.api("GET", "/api/usage");
  assert.equal(usage.data.plan.key, "agency");
  assert.equal(usage.data.plan.quotas.prospects, 10000);
  assert.equal(usage.data.usage.aiRuns.limit, 5000);
  const me = await client.api("GET", "/api/me");
  assert.equal(me.data.organization.plan, "agency");
  assert.equal(me.data.organization.planSource, "founding_100");
  assert.equal(me.data.entitlement.seatNumber, 1);

  // Accounts with payment records cannot self-delete (payment records must be retained).
  const del = await client.api("POST", "/api/account/delete", { body: { password: PASSWORD, confirm: "DELETE" } });
  assert.equal(del.status, 409);
  assert.equal(del.data.code, "payment_records_exist");

  const overview = await admin.api("GET", "/api/admin/overview", { headers: key });
  assert.equal(overview.data.counts.foundingPaid, 1);
  assert.equal(overview.data.counts.foundingClaims, 0);

  const released = await admin.api("POST", `/api/admin/payments/${claimId}/release`, { body: { status: "refunded", note: "Refunded per request" }, headers: key });
  assert.equal(released.status, 200, JSON.stringify(released.data));
  assert.equal(released.data.payment.status, "refunded");
  const afterRelease = await client.api("GET", "/api/billing");
  assert.equal(afterRelease.data.plan.key, "starter");
  assert.equal(afterRelease.data.plan.source, "plan");
  assert.equal(afterRelease.data.plan.entitlement, null);
  assert.equal(afterRelease.data.availability.remaining, 100);
  assert.equal(afterRelease.data.invoices[0].status, "void");
  const releaseAgain = await admin.api("POST", `/api/admin/payments/${claimId}/release`, { body: { status: "refunded" }, headers: key });
  assert.equal(releaseAgain.status, 409);

  const adminAudit = await admin.api("GET", "/api/admin/audit?limit=100", { headers: key });
  const actions = adminAudit.data.events.map((event) => event.action);
  for (const action of ["billing.payment_claimed", "billing.payment_verified", "billing.payment_released"]) {
    assert.ok(actions.includes(action), action);
  }
  const rawAudit = JSON.stringify(adminAudit.data);
  assert.equal(rawAudit.includes("8AB12345CD678901E"), false);

  // The released seat can be assigned to the next verified buyer.
  const buyer = await signup(env, "203.0.113.45", "Second Buyer");
  const claim2 = await buyer.client.api("POST", "/api/billing/payments/claim", { body: { paypalTransactionId: "BUYER2TX987654" } });
  assert.equal(claim2.status, 201);
  const verified2 = await admin.api("POST", `/api/admin/payments/${claim2.data.payment.id}/verify`, {
    body: { confirmedInPaypal: true, amountMatches: true, noAutoRenewAcknowledged: true }, headers: key
  });
  assert.equal(verified2.status, 200);
  assert.equal(verified2.data.payment.seatNumber, 1);
  const buyerBilling = await buyer.client.api("GET", "/api/billing");
  assert.equal(buyerBilling.data.plan.key, "agency");
  assert.equal(buyerBilling.data.availability.remaining, 99);
  const oldOwnerBilling = await client.api("GET", "/api/billing");
  assert.equal(oldOwnerBilling.data.plan.key, "starter");
});

test("the offer closes after 100 verified seats", async () => {
  const env = createTestEnv();
  const { client, orgId, userId } = await signup(env, "203.0.113.46");
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresIso = new Date(now.getTime() + 365 * 24 * 3600 * 1000).toISOString();
  const statements = [];
  for (let seat = 1; seat <= 100; seat += 1) {
    statements.push(env.DB.prepare(`
      INSERT INTO founding_offer_payments (
        id, provider, provider_transaction_id, offer_code, user_id, organization_id, amount_minor, currency,
        status, verified_at, verified_by, review_note, paid_at, access_starts_at, access_expires_at,
        seat_number, created_at, updated_at
      ) VALUES (?, 'paypal', ?, 'FOUNDING_100_ANNUAL', ?, ?, 14900, 'USD', 'completed', ?, 'admin_key', NULL, ?, ?, ?, ?, ?, ?)
    `).bind(`pay_seed_${seat}`, `SEEDTX${String(seat).padStart(4, "0")}`, userId, orgId, nowIso, nowIso, nowIso, expiresIso, seat, nowIso, nowIso));
  }
  await env.DB.batch(statements);
  const offer = await client.api("GET", "/api/billing/offer");
  assert.deepEqual(offer.data.availability, { capacity: 100, confirmedPaid: 100, remaining: 0, soldOut: true });
  const claim = await client.api("POST", "/api/billing/payments/claim", { body: { paypalTransactionId: "LATEBUYER12345" } });
  assert.equal(claim.status, 409);
  assert.equal(claim.data.code, "offer_sold_out");
  const pending = await env.DB.prepare("SELECT COUNT(*) AS total FROM founding_offer_payments WHERE id = 'pay_seed_1'").first();
  assert.equal(Number(pending.total), 1);
});

test("Super Admin can change a workspace plan and AI usage is reported", async () => {
  const env = createTestEnv();
  const { client, orgId } = await signup(env, "203.0.113.47");
  const admin = adminClient(env, "203.0.113.48");
  const key = { "x-admin-key": env.ADMIN_API_KEY };
  assert.equal((await client.api("PATCH", `/api/admin/organizations/${orgId}/plan`, { body: { plan: "pro" } })).status, 401);
  assert.equal((await admin.api("PATCH", `/api/admin/organizations/${orgId}/plan`, { body: { plan: "enterprise" }, headers: key })).status, 400);
  const changed = await admin.api("PATCH", `/api/admin/organizations/${orgId}/plan`, { body: { plan: "pro" }, headers: key });
  assert.equal(changed.status, 200, JSON.stringify(changed.data));
  assert.equal(changed.data.storedPlan, "pro");
  assert.equal(changed.data.effectivePlan, "pro");
  const usage = await client.api("GET", "/api/usage");
  assert.equal(usage.data.plan.key, "pro");
  assert.equal(usage.data.plan.quotas.prospects, 2500);
  const aiUsage = await admin.api("GET", "/api/admin/ai-usage", { headers: key });
  assert.equal(aiUsage.status, 200);
  assert.equal(aiUsage.data.totals.runs, 0);
  assert.equal(aiUsage.data.workflows.total, 0);
  assert.equal(aiUsage.data.tokenNote.includes("estimated"), true);
  assert.equal((await admin.api("GET", "/api/admin/ai-usage", { headers: { "x-admin-key": "nope-0123456789" } })).status, 401);
});
