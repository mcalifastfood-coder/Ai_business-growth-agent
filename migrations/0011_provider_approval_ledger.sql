-- Server-owned, one-use provider approvals. Records are created only by an authenticated owner workflow.
-- Never accept approval fields from a tenant request or trust a caller-supplied approval object.
CREATE TABLE IF NOT EXISTS provider_approval_ledger (
  approval_id TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider IN ('google_places', 'serper', 'quickenrich', 'apify')),
  scope TEXT NOT NULL CHECK (scope IN ('company_research')),
  owner_approved INTEGER NOT NULL CHECK (owner_approved IN (0, 1)),
  approved_by_user_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  max_requests INTEGER NOT NULL CHECK (max_requests = 1),
  saas_rights_confirmed INTEGER NOT NULL CHECK (saas_rights_confirmed IN (0, 1)),
  created_at TEXT NOT NULL,
  consumed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_provider_approval_expiry
  ON provider_approval_ledger(provider, scope, expires_at, consumed_at);
