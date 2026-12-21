-- Founding 100 annual launch offer ledger, invoices, and manual PayPal.Me verification.
-- Additive only; do not apply to production without a verified backup and approval.
-- Numbered 0005 because 0004_application.sql is already applied to the live database.
-- A seat is assigned only to a verified completed transaction by the trusted server path.
CREATE TABLE IF NOT EXISTS founding_offer_payments (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider = 'paypal'),
  provider_transaction_id TEXT NOT NULL,
  offer_code TEXT NOT NULL CHECK (offer_code = 'FOUNDING_100_ANNUAL'),
  user_id TEXT NOT NULL,
  organization_id TEXT,
  amount_minor INTEGER NOT NULL CHECK (amount_minor = 14900),
  currency TEXT NOT NULL CHECK (currency = 'USD'),
  status TEXT NOT NULL CHECK (status IN ('completed', 'refunded', 'reversed', 'disputed', 'review')),
  verified_at TEXT,
  verified_by TEXT,
  review_note TEXT,
  paid_at TEXT NOT NULL,
  access_starts_at TEXT,
  access_expires_at TEXT,
  seat_number INTEGER CHECK (seat_number BETWEEN 1 AND 100),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (provider, provider_transaction_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE SET NULL,
  CHECK (
    (status = 'completed' AND verified_at IS NOT NULL AND seat_number IS NOT NULL
      AND access_starts_at IS NOT NULL AND access_expires_at IS NOT NULL)
    OR status <> 'completed'
  )
);

-- Only currently completed payments hold a seat. Historical refunded/reversed
-- records retain their original seat_number for audit, while that seat can be
-- assigned to a later valid buyer.
CREATE UNIQUE INDEX IF NOT EXISTS uq_founding_offer_active_seat
  ON founding_offer_payments(seat_number)
  WHERE status = 'completed' AND seat_number IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_founding_offer_status_seat
  ON founding_offer_payments(status, seat_number);
CREATE INDEX IF NOT EXISTS idx_founding_offer_user
  ON founding_offer_payments(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_founding_offer_org
  ON founding_offer_payments(organization_id, created_at);

-- Paid invoice / receipt records. Invoices are issued only after a merchant
-- verifies the PayPal payment. No tax calculation is performed.
CREATE TABLE IF NOT EXISTS billing_invoices (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  payment_id TEXT,
  number TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('paid', 'void')),
  issued_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (payment_id) REFERENCES founding_offer_payments(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_billing_invoices_org_issued
  ON billing_invoices(organization_id, issued_at DESC);
