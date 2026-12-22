const OFFER = Object.freeze({
  code: "FOUNDING_100_ANNUAL",
  currency: "USD",
  amountMinor: 14900,
  capacity: 100,
  accessDays: 365
});

function validPaidRecord(record) {
  return record
    && record.verified === true
    && ["COMPLETED", "PAID"].includes(record.status)
    && record.offerCode === OFFER.code
    && record.currency === OFFER.currency
    && record.amountMinor === OFFER.amountMinor
    && typeof record.transactionId === "string"
    && record.transactionId.length > 0
    && Number.isFinite(Date.parse(record.paidAt));
}

/**
 * Counts only unique, server-verified, completed transactions for this offer.
 * This is a pure decision helper; callers must verify provider events and persist
 * seat assignment atomically before granting access.
 */
export function getFoundingOfferStatus(payments = []) {
  if (!Array.isArray(payments)) throw new TypeError("payments must be an array");

  const unique = new Map();
  for (const payment of payments) {
    if (!validPaidRecord(payment)) continue;
    if (!unique.has(payment.transactionId)) unique.set(payment.transactionId, payment);
  }

  const confirmed = [...unique.values()].sort((a, b) => {
    const dateOrder = Date.parse(a.paidAt) - Date.parse(b.paidAt);
    return dateOrder || a.transactionId.localeCompare(b.transactionId);
  });
  const sold = Math.min(confirmed.length, OFFER.capacity);

  return Object.freeze({
    offerCode: OFFER.code,
    currency: OFFER.currency,
    amountMinor: OFFER.amountMinor,
    capacity: OFFER.capacity,
    confirmedPaid: sold,
    remaining: Math.max(0, OFFER.capacity - sold),
    soldOut: sold >= OFFER.capacity
  });
}

/**
 * Previews the access entitlement for an already verified payment record.
 * It does not verify payment, write D1, reserve a seat, or grant a session.
 */
export function evaluateFoundingPurchase({ payments = [], payment, now = new Date() } = {}) {
  const status = getFoundingOfferStatus(payments);
  if (!validPaidRecord(payment)) {
    return Object.freeze({ accepted: false, reason: "payment_not_verified", status });
  }

  const duplicate = payments.some((item) =>
    validPaidRecord(item) && item.transactionId === payment.transactionId
  );
  if (duplicate) {
    return Object.freeze({ accepted: false, reason: "duplicate_transaction", status });
  }
  if (status.soldOut) {
    return Object.freeze({ accepted: false, reason: "offer_sold_out", status });
  }

  const paidAt = Date.parse(payment.paidAt);
  const expiresAt = new Date(paidAt + OFFER.accessDays * 24 * 60 * 60 * 1000);
  if (!Number.isFinite(Date.parse(now))) throw new TypeError("now must be a valid date");

  return Object.freeze({
    accepted: true,
    reason: "eligible_for_atomic_seat_assignment",
    offerCode: OFFER.code,
    transactionId: payment.transactionId,
    accessStartsAt: new Date(paidAt).toISOString(),
    accessExpiresAt: expiresAt.toISOString(),
    status
  });
}

export const FOUNDING_OFFER = OFFER;
