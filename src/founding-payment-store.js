const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const TX_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const OFFER_CODE = "FOUNDING_100_ANNUAL";
const AMOUNT_MINOR = 14900;

function iso(value, name) {
  const parsed = typeof value === "number" ? value : Date.parse(value);
  if (!Number.isFinite(parsed)) throw new Error("invalid_" + name);
  return new Date(parsed).toISOString();
}

/**
 * Atomically assigns the lowest free founding seat to a server-verified PayPal
 * payment. This function must only be called after the PayPal transaction has
 * been independently verified by trusted server-side code.
 *
 * D1 serializes the write statement; the unique constraints provide a second
 * line of defense against duplicate transaction IDs and seat assignments.
 */
export async function assignVerifiedFoundingSeat(db, input = {}) {
  if (!db || typeof db.prepare !== "function") throw new Error("invalid_payment_database");
  const {
    id, userId, provider = "paypal", providerTransactionId, offerCode = OFFER_CODE,
    amountMinor = AMOUNT_MINOR, currency = "USD", status, verified,
    verifiedAt, paidAt
  } = input;

  if (typeof id !== "string" || !ID_RE.test(id)) throw new Error("invalid_payment_id");
  if (typeof userId !== "string" || !ID_RE.test(userId)) throw new Error("invalid_user_id");
  if (provider !== "paypal") throw new Error("unsupported_payment_provider");
  if (typeof providerTransactionId !== "string" || !TX_RE.test(providerTransactionId)) {
    throw new Error("invalid_provider_transaction_id");
  }
  if (offerCode !== OFFER_CODE || amountMinor !== AMOUNT_MINOR || currency !== "USD") {
    throw new Error("payment_offer_mismatch");
  }
  if (status !== "completed" || verified !== true) throw new Error("payment_not_verified");
  const verifiedTime = iso(verifiedAt, "verified_at");
  const paidTime = iso(paidAt, "paid_at");
  const expiresTime = new Date(Date.parse(paidTime) + 365 * 24 * 60 * 60 * 1000).toISOString();
  const createdTime = verifiedTime;

  const result = await db.prepare(`
    INSERT INTO founding_offer_payments (
      id, provider, provider_transaction_id, offer_code, user_id,
      amount_minor, currency, status, verified_at, paid_at,
      access_starts_at, access_expires_at, seat_number, created_at, updated_at
    )
    SELECT ?, 'paypal', ?, 'FOUNDING_100_ANNUAL', ?, 14900, 'USD',
      'completed', ?, ?, ?, ?,
      (
        WITH RECURSIVE seats(n) AS (
          SELECT 1
          UNION ALL SELECT n + 1 FROM seats WHERE n < 100
        )
        SELECT MIN(n) FROM seats
        WHERE NOT EXISTS (
          SELECT 1 FROM founding_offer_payments p
          WHERE p.seat_number = seats.n AND p.status = 'completed'
        )
      ),
      ?, ?
    WHERE
      (SELECT COUNT(*) FROM founding_offer_payments WHERE status = 'completed') < 100
      AND NOT EXISTS (
        SELECT 1 FROM founding_offer_payments
        WHERE provider = 'paypal' AND provider_transaction_id = ?
      )
  `).bind(
    id, providerTransactionId, userId, verifiedTime, paidTime,
    paidTime, expiresTime, createdTime, createdTime, providerTransactionId
  ).run();

  if (!result || result.success === false) throw new Error("founding_payment_insert_failed");
  const inserted = Number(result.meta?.changes ?? 0) === 1;
  if (!inserted) {
    const duplicate = await db.prepare(
      "SELECT id, status, seat_number FROM founding_offer_payments WHERE provider = 'paypal' AND provider_transaction_id = ? LIMIT 1"
    ).bind(providerTransactionId).first();
    if (duplicate) return { assigned: false, reason: "duplicate_transaction", payment: duplicate };
    const count = await db.prepare(
      "SELECT COUNT(*) AS total FROM founding_offer_payments WHERE status = 'completed'"
    ).first();
    return { assigned: false, reason: Number(count?.total ?? 0) >= 100 ? "offer_sold_out" : "seat_assignment_failed" };
  }

  const row = await db.prepare(
    "SELECT id, provider_transaction_id, user_id, seat_number, access_starts_at, access_expires_at FROM founding_offer_payments WHERE id = ? LIMIT 1"
  ).bind(id).first();
  if (!row) throw new Error("founding_payment_read_after_write_failed");
  return { assigned: true, payment: row };
}

export async function getFoundingOfferAvailability(db) {
  if (!db || typeof db.prepare !== "function") throw new Error("invalid_payment_database");
  const row = await db.prepare(
    "SELECT COUNT(*) AS confirmed FROM founding_offer_payments WHERE status = 'completed' AND verified_at IS NOT NULL AND seat_number IS NOT NULL"
  ).first();
  const confirmed = Math.min(100, Math.max(0, Number(row?.confirmed ?? 0)));
  return { capacity: 100, confirmedPaid: confirmed, remaining: 100 - confirmed, soldOut: confirmed >= 100 };
}
