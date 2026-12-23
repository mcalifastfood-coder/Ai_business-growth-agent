-- Additive launch migration for SCALEFLOW.
--
-- 1. Fix the legacy PayPal-only CHECK constraint on founding_offer_payments so
--    verified Polar payments can be stored. Existing rows are copied unchanged;
--    the production table has no rows today, and the copy keeps any row that
--    might exist. PayPal is removed from the platform.
-- 2. Add provider-discovery verification evidence columns (all nullable/additive).
-- 3. Add api_usage_events for per-provider API usage and cost accounting.

PRAGMA defer_foreign_keys = ON;

CREATE TABLE founding_offer_payments_v2 (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider = 'polar'),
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

INSERT INTO founding_offer_payments_v2 (
  id, provider, provider_transaction_id, offer_code, user_id, organization_id,
  amount_minor, currency, status, verified_at, verified_by, review_note,
  paid_at, access_starts_at, access_expires_at, seat_number, created_at, updated_at
)
SELECT
  id, provider, provider_transaction_id, offer_code, user_id, organization_id,
  amount_minor, currency, status, verified_at, verified_by, review_note,
  paid_at, access_starts_at, access_expires_at, seat_number, created_at, updated_at
FROM founding_offer_payments;

DROP TABLE founding_offer_payments;

ALTER TABLE founding_offer_payments_v2 RENAME TO founding_offer_payments;

CREATE UNIQUE INDEX IF NOT EXISTS uq_founding_offer_active_seat
  ON founding_offer_payments(seat_number)
  WHERE status = 'completed' AND seat_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_founding_offer_status_seat
  ON founding_offer_payments(status, seat_number);
CREATE INDEX IF NOT EXISTS idx_founding_offer_user
  ON founding_offer_payments(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_founding_offer_org
  ON founding_offer_payments(organization_id, created_at);

-- Discovery verification evidence and buying-intent signals.
ALTER TABLE discovered_prospects ADD COLUMN source_provider TEXT;
ALTER TABLE discovered_prospects ADD COLUMN email_verification_status TEXT;
ALTER TABLE discovered_prospects ADD COLUMN email_verification_json TEXT;
ALTER TABLE discovered_prospects ADD COLUMN company_size TEXT;
ALTER TABLE discovered_prospects ADD COLUMN buying_signals_json TEXT;
ALTER TABLE discovered_prospects ADD COLUMN buying_intent_score INTEGER;

ALTER TABLE prospects ADD COLUMN email_verification_status TEXT;
ALTER TABLE prospects ADD COLUMN buying_signals_json TEXT;
ALTER TABLE prospects ADD COLUMN buying_intent_score INTEGER;

-- Per-provider API usage and cost accounting (no secrets, no payloads).
CREATE TABLE IF NOT EXISTS api_usage_events (
  id TEXT PRIMARY KEY,
  organization_id TEXT,
  provider TEXT NOT NULL,
  operation TEXT NOT NULL,
  units REAL NOT NULL DEFAULT 1,
  cost_usd REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ok',
  error_code TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_api_usage_provider_created
  ON api_usage_events(provider, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_api_usage_org_created
  ON api_usage_events(organization_id, created_at DESC);
