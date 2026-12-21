import test from "node:test";
import assert from "node:assert/strict";
import {
  FOUNDING_OFFER,
  getFoundingOfferStatus,
  evaluateFoundingPurchase
} from "../src/founding-offer.js";

const payment = (transactionId, overrides = {}) => ({
  verified: true,
  status: "COMPLETED",
  offerCode: FOUNDING_OFFER.code,
  currency: "USD",
  amountMinor: 14900,
  transactionId,
  paidAt: "2026-12-21T12:00:00.000Z",
  ...overrides
});

test("offer is fixed at USD 149 and capped at 100 confirmed purchases", () => {
  assert.equal(FOUNDING_OFFER.amountMinor, 14900);
  assert.equal(FOUNDING_OFFER.capacity, 100);
  assert.equal(getFoundingOfferStatus([]).remaining, 100);
});

test("only unique verified completed matching payments count", () => {
  const records = [
    payment("txn-1"),
    payment("txn-1"),
    payment("txn-pending", { status: "PENDING" }),
    payment("txn-unverified", { verified: false }),
    payment("txn-wrong-price", { amountMinor: 9900 }),
    payment("txn-wrong-offer", { offerCode: "OTHER" })
  ];
  const status = getFoundingOfferStatus(records);
  assert.equal(status.confirmedPaid, 1);
  assert.equal(status.remaining, 99);
});

test("does not accept a payment until it is verified and completed", () => {
  const result = evaluateFoundingPurchase({
    payments: [],
    payment: payment("txn-pending", { status: "PENDING" })
  });
  assert.equal(result.accepted, false);
  assert.equal(result.reason, "payment_not_verified");
});

test("duplicate transaction cannot consume a second seat", () => {
  const paid = payment("txn-1");
  const result = evaluateFoundingPurchase({ payments: [paid], payment: paid });
  assert.equal(result.accepted, false);
  assert.equal(result.reason, "duplicate_transaction");
  assert.equal(result.status.confirmedPaid, 1);
});

test("only first 100 verified transactions qualify", () => {
  const payments = Array.from({ length: 100 }, (_, i) => payment("txn-" + i));
  const result = evaluateFoundingPurchase({
    payments,
    payment: payment("txn-101", { paidAt: "2026-12-22T12:00:00.000Z" })
  });
  assert.equal(result.accepted, false);
  assert.equal(result.reason, "offer_sold_out");
  assert.equal(result.status.remaining, 0);
});

test("annual access starts at payment time and expires after 365 days", () => {
  const result = evaluateFoundingPurchase({
    payments: [],
    payment: payment("txn-annual")
  });
  assert.equal(result.accepted, true);
  assert.equal(result.accessStartsAt, "2026-12-21T12:00:00.000Z");
  assert.equal(result.accessExpiresAt, "2027-12-21T12:00:00.000Z");
});

test("malformed payment collections are rejected", () => {
  assert.throws(() => getFoundingOfferStatus(null), /array/);
});
