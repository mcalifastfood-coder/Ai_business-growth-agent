import test from "node:test";
import assert from "node:assert/strict";
import { assignVerifiedFoundingSeat, getFoundingOfferAvailability } from "../src/founding-payment-store.js";

function fakeDb({ changes = 1, row = { id: "pay-1", seat_number: 1, access_starts_at: "2026-12-21T11:59:00.000Z", access_expires_at: "2027-12-21T11:59:00.000Z" }, count = 1 } = {}) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      const first = async () => {
        if (sql.includes("COUNT(*) AS total")) return { total: count };
        if (sql.includes("AS confirmed")) return { confirmed: count };
        if (sql.includes("provider_transaction_id = ?")) return null;
        return row;
      };
      return {
        first,
        bind(...args) {
          calls.push({ sql, args });
          return {
            async run() { return { success: true, meta: { changes } }; },
            first
          };
        }
      };
    }
  };
}

const valid = {
  id: "pay-1",
  userId: "user-1",
  providerTransactionId: "PAYID-123",
  status: "completed",
  verified: true,
  verifiedAt: "2026-12-21T12:00:00.000Z",
  paidAt: "2026-12-21T11:59:00.000Z"
};

test("requires an independently verified completed payment", async () => {
  const db = fakeDb();
  await assert.rejects(assignVerifiedFoundingSeat(db, { ...valid, verified: false }), /payment_not_verified/);
  await assert.rejects(assignVerifiedFoundingSeat(db, { ...valid, status: "pending" }), /payment_not_verified/);
  assert.equal(db.calls.length, 0);
});

test("rejects mismatched amount and currency before database write", async () => {
  const db = fakeDb();
  await assert.rejects(assignVerifiedFoundingSeat(db, { ...valid, amountMinor: 9900 }), /payment_offer_mismatch/);
  await assert.rejects(assignVerifiedFoundingSeat(db, { ...valid, currency: "AUD" }), /payment_offer_mismatch/);
  assert.equal(db.calls.length, 0);
});

test("writes seat assignment with bounded recursive seat selection and duplicate guard", async () => {
  const db = fakeDb();
  const result = await assignVerifiedFoundingSeat(db, valid);
  assert.equal(result.assigned, true);
  assert.match(db.calls[0].sql, /WITH RECURSIVE seats/);
  assert.match(db.calls[0].sql, /COUNT\(\*\).*< 100/s);
  assert.match(db.calls[0].sql, /provider_transaction_id = \?/);
  assert.equal(db.calls[0].args.at(-1), valid.providerTransactionId);
  assert.equal(result.payment.seat_number, 1);
  assert.equal(result.payment.access_expires_at, "2027-12-21T11:59:00.000Z");
});

test("does not assign a second seat when database reports no inserted row", async () => {
  const db = fakeDb({ changes: 0, count: 100 });
  const result = await assignVerifiedFoundingSeat(db, valid);
  assert.equal(result.assigned, false);
  assert.equal(result.reason, "offer_sold_out");
});

test("availability is derived from persisted completed verified seats", async () => {
  const db = fakeDb({ count: 37 });
  const result = await getFoundingOfferAvailability(db);
  assert.deepEqual(result, { capacity: 100, confirmedPaid: 37, remaining: 63, soldOut: false });
});


test("D1 migration keeps audit history but uniquely reserves only active completed seats", async () => {
  const { readFile } = await import("node:fs/promises");
  const migration = await readFile(new URL("../migrations/0005_founding_offer_payments.sql", import.meta.url), "utf8");
  assert.match(migration, /UNIQUE \(provider, provider_transaction_id\)/);
  assert.match(migration, /CREATE UNIQUE INDEX IF NOT EXISTS uq_founding_offer_active_seat/);
  assert.match(migration, /WHERE status = 'completed' AND seat_number IS NOT NULL/);
  assert.doesNotMatch(migration, /seat_number INTEGER UNIQUE/);
  assert.match(migration, /'refunded', 'reversed', 'disputed', 'review'/);
});
