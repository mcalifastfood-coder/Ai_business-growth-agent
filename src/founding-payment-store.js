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
    id, userId, organizationId = null, provider = "paypal", providerTransactionId, offerCode = OFFER_CODE,
    amountMinor = AMOUNT_MINOR, currency = "USD", status, verified,
    verifiedAt, paidAt
  } = input;

  if (typeof id !== "string" || !ID_RE.test(id)) throw new Error("invalid_payment_id");
  if (typeof userId !== "string" || !ID_RE.test(userId)) throw new Error("invalid_user_id");
  if (organizationId !== null && (typeof organizationId !== "string" || !ID_RE.test(organizationId))) {
    throw new Error("invalid_organization_id");
  }
  if (provider !== "paypal" && provider !== "polar") throw new Error("unsupported_payment_provider");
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
      id, provider, provider_transaction_id, offer_code, user_id, organization_id,
      amount_minor, currency, status, verified_at, paid_at,
      access_starts_at, access_expires_at, seat_number, created_at, updated_at
    )
    SELECT ?, ?, ?, 'FOUNDING_100_ANNUAL', ?, ?, 14900, 'USD',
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
        WHERE provider = ? AND provider_transaction_id = ?
      )
  `).bind(
    id, provider, providerTransactionId, userId, organizationId, verifiedTime, paidTime,
    paidTime, expiresTime, createdTime, createdTime, provider, providerTransactionId
  ).run();

  if (!result || result.success === false) throw new Error("founding_payment_insert_failed");
  const inserted = Number(result.meta?.changes ?? 0) === 1;
  if (!inserted) {
    const duplicate = await db.prepare(
      "SELECT id, status, seat_number FROM founding_offer_payments WHERE provider = ? AND provider_transaction_id = ? LIMIT 1"
    ).bind(provider, providerTransactionId).first();
    if (duplicate) return { assigned: false, reason: "duplicate_transaction", payment: duplicate };
    const count = await db.prepare(
      "SELECT COUNT(*) AS total FROM founding_offer_payments WHERE status = 'completed'"
    ).first();
    return { assigned: false, reason: Number(count?.total ?? 0) >= 100 ? "offer_sold_out" : "seat_assignment_failed" };
  }

  const row = await db.prepare(
    "SELECT id, provider_transaction_id, user_id, organization_id, seat_number, access_starts_at, access_expires_at FROM founding_offer_payments WHERE id = ? LIMIT 1"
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

const RELEASE_STATUSES = new Set(["refunded", "reversed", "disputed"]);

/**
 * Record a buyer-submitted PayPal.Me payment claim with status 'review'.
 * A claim never grants access: only a merchant-verified payment creates a seat.
 */
export async function createFoundingPaymentClaim(db, { id, userId, organizationId, providerTransactionId, paidAt, now = new Date() } = {}) {
  if (!db || typeof db.prepare !== "function") throw new Error("invalid_payment_database");
  if (typeof id !== "string" || !ID_RE.test(id)) throw new Error("invalid_payment_id");
  if (typeof userId !== "string" || !ID_RE.test(userId)) throw new Error("invalid_user_id");
  if (typeof organizationId !== "string" || !ID_RE.test(organizationId)) throw new Error("invalid_organization_id");
  if (typeof providerTransactionId !== "string" || !TX_RE.test(providerTransactionId)) {
    throw new Error("invalid_provider_transaction_id");
  }
  const paidIso = iso(paidAt ?? now, "paid_at");
  const nowIso = new Date(now).toISOString();
  try {
    const result = await db.prepare(`
      INSERT INTO founding_offer_payments (
        id, provider, provider_transaction_id, offer_code, user_id, organization_id,
        amount_minor, currency, status, verified_at, verified_by, review_note,
        paid_at, access_starts_at, access_expires_at, seat_number, created_at, updated_at
      ) VALUES (?, 'paypal', ?, 'FOUNDING_100_ANNUAL', ?, ?, 14900, 'USD', 'review', NULL, NULL, NULL, ?, NULL, NULL, NULL, ?, ?)
    `).bind(id, providerTransactionId, userId, organizationId, paidIso, nowIso, nowIso).run();
    if (!result || result.success === false) throw new Error("payment_claim_insert_failed");
    return { created: true, payment: { id, status: "review", providerTransactionId, paidAt: paidIso, createdAt: nowIso } };
  } catch (error) {
    if (/UNIQUE/i.test(String(error?.message ?? ""))) return { created: false, reason: "duplicate_transaction" };
    throw error;
  }
}

/**
 * Promote a pending 'review' claim to a verified completed payment and assign
 * the lowest free seat (1-100) in one conditional UPDATE. This is the manual
 * merchant-verification step for PayPal.Me: the operator confirms the
 * transaction in the PayPal account before calling it.
 */
export async function verifyClaimedPayment(db, { paymentId, organizationId, adminActor = "admin_key", note = null, paidAt = null, now = new Date() } = {}) {
  if (!db || typeof db.prepare !== "function") throw new Error("invalid_payment_database");
  if (typeof paymentId !== "string" || !ID_RE.test(paymentId)) throw new Error("invalid_payment_id");
  if (typeof organizationId !== "string" || !ID_RE.test(organizationId)) throw new Error("invalid_organization_id");
  const row = await db.prepare(
    "SELECT * FROM founding_offer_payments WHERE id = ? AND organization_id = ? LIMIT 1"
  ).bind(paymentId, organizationId).first();
  if (!row) return { verified: false, reason: "not_found" };
  if (row.status === "completed") return { verified: false, reason: "already_verified", payment: row };
  if (row.status !== "review") return { verified: false, reason: "invalid_state", payment: row };
  const paidIso = paidAt ? iso(paidAt, "paid_at") : iso(row.paid_at, "paid_at");
  const nowIso = new Date(now).toISOString();
  if (Date.parse(paidIso) > Date.parse(nowIso) + 5 * 60 * 1000) {
    return { verified: false, reason: "paid_at_in_future", payment: row };
  }
  const expiresIso = new Date(Date.parse(paidIso) + 365 * 24 * 60 * 60 * 1000).toISOString();
  const actor = typeof adminActor === "string" ? adminActor.slice(0, 80) : "admin_key";
  const noteText = typeof note === "string" && note.trim() ? note.trim().slice(0, 300) : null;
  const result = await db.prepare(`
    UPDATE founding_offer_payments
    SET status = 'completed',
        verified_at = ?,
        verified_by = ?,
        review_note = ?,
        paid_at = ?,
        access_starts_at = ?,
        access_expires_at = ?,
        seat_number = (
          WITH RECURSIVE seats(n) AS (
            SELECT 1 UNION ALL SELECT n + 1 FROM seats WHERE n < 100
          )
          SELECT MIN(n) FROM seats
          WHERE NOT EXISTS (
            SELECT 1 FROM founding_offer_payments p WHERE p.seat_number = seats.n AND p.status = 'completed'
          )
        ),
        updated_at = ?
    WHERE id = ? AND organization_id = ? AND status = 'review'
      AND (SELECT COUNT(*) FROM founding_offer_payments WHERE status = 'completed') < 100
  `).bind(nowIso, actor, noteText, paidIso, paidIso, expiresIso, nowIso, paymentId, organizationId).run();
  if (!result || result.success === false) throw new Error("payment_verification_failed");
  if (Number(result.meta?.changes ?? 0) !== 1) {
    const count = await db.prepare("SELECT COUNT(*) AS total FROM founding_offer_payments WHERE status = 'completed'").first();
    return { verified: false, reason: Number(count?.total ?? 0) >= 100 ? "offer_sold_out" : "claim_not_pending" };
  }
  const payment = await db.prepare(
    "SELECT * FROM founding_offer_payments WHERE id = ? AND organization_id = ? LIMIT 1"
  ).bind(paymentId, organizationId).first();
  return { verified: true, payment };
}

/** Record a refund, reversal, or dispute: the seat is released and the invoice is voided. */
export async function releaseFoundingPayment(db, { paymentId, organizationId, status, adminActor = "admin_key", note = null, now = new Date() } = {}) {
  if (!db || typeof db.prepare !== "function") throw new Error("invalid_payment_database");
  if (typeof paymentId !== "string" || !ID_RE.test(paymentId)) throw new Error("invalid_payment_id");
  if (typeof organizationId !== "string" || !ID_RE.test(organizationId)) throw new Error("invalid_organization_id");
  if (!RELEASE_STATUSES.has(status)) throw new Error("invalid_release_status");
  const row = await db.prepare(
    "SELECT * FROM founding_offer_payments WHERE id = ? AND organization_id = ? LIMIT 1"
  ).bind(paymentId, organizationId).first();
  if (!row) return { released: false, reason: "not_found" };
  if (row.status !== "completed") return { released: false, reason: "invalid_state", payment: row };
  const nowIso = new Date(now).toISOString();
  const noteText = typeof note === "string" && note.trim() ? note.trim().slice(0, 300) : null;
  const actor = typeof adminActor === "string" ? adminActor.slice(0, 80) : "admin_key";
  await db.batch([
    db.prepare(
      "UPDATE founding_offer_payments SET status = ?, verified_by = ?, review_note = COALESCE(?, review_note), updated_at = ? WHERE id = ? AND organization_id = ? AND status = 'completed'"
    ).bind(status, actor, noteText, nowIso, paymentId, organizationId),
    db.prepare(
      "UPDATE billing_invoices SET status = 'void' WHERE payment_id = ? AND organization_id = ? AND status = 'paid'"
    ).bind(paymentId, organizationId)
  ]);
  const payment = await db.prepare(
    "SELECT * FROM founding_offer_payments WHERE id = ? AND organization_id = ? LIMIT 1"
  ).bind(paymentId, organizationId).first();
  if (!payment || payment.status !== status) return { released: false, reason: "invalid_state", payment };
  return { released: true, payment };
}

/** Issue one paid invoice for a verified Founding 100 payment (idempotent per payment). */
export async function createInvoiceForPayment(db, { payment, now = new Date() } = {}) {
  if (!db || typeof db.prepare !== "function") throw new Error("invalid_payment_database");
  if (!payment || typeof payment.id !== "string" || typeof payment.organization_id !== "string") return null;
  const id = "inv_" + payment.id.replace(/[^A-Za-z0-9]/g, "").slice(-24);
  const suffix = String(payment.id).replace(/[^A-Za-z0-9]/g, "").slice(-6).toUpperCase();
  const number = "F100-" + payment.seat_number + "-" + suffix;
  const issuedAt = new Date(now).toISOString();
  await db.prepare(
    "INSERT OR IGNORE INTO billing_invoices (id, organization_id, payment_id, number, description, amount_minor, currency, status, issued_at, created_at) VALUES (?, ?, ?, ?, ?, 14900, 'USD', 'paid', ?, ?)"
  ).bind(id, payment.organization_id, payment.id, number, "AI Business Growth Agent - Founding 100 annual access (365 days, one-time payment, no auto-renew)", issuedAt, issuedAt).run();
  return db.prepare(
    "SELECT id, organization_id, payment_id, number, description, amount_minor, currency, status, issued_at FROM billing_invoices WHERE payment_id = ? AND organization_id = ? LIMIT 1"
  ).bind(payment.id, payment.organization_id).first();
}
