-- Additive migration for source-backed prospect discovery.
-- Every discovered record keeps its source URL, license, collection time and
-- verification outcome. Rejected records keep a rejection reason and may have
-- a NULL email: no email is ever invented.

CREATE TABLE IF NOT EXISTS discovery_runs (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  source TEXT NOT NULL,
  country TEXT NOT NULL,
  industry TEXT,
  requested_limit INTEGER NOT NULL,
  fetched_count INTEGER NOT NULL DEFAULT 0,
  accepted_count INTEGER NOT NULL DEFAULT 0,
  rejected_count INTEGER NOT NULL DEFAULT 0,
  imported_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'completed', 'failed')),
  error_code TEXT,
  created_by_user_id TEXT NOT NULL,
  started_at TEXT NOT NULL,
  completed_at TEXT,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_discovery_runs_org_started
  ON discovery_runs(organization_id, started_at DESC);

CREATE TABLE IF NOT EXISTS discovered_prospects (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  company_name TEXT,
  contact_name TEXT,
  job_title TEXT,
  website TEXT,
  contact_page_url TEXT,
  published_email TEXT,
  country TEXT,
  industry TEXT,
  source TEXT NOT NULL,
  source_url TEXT,
  source_license TEXT,
  collected_at TEXT NOT NULL,
  verified_at TEXT NOT NULL,
  verification_status TEXT NOT NULL CHECK (verification_status IN ('qualified', 'rejected', 'imported')),
  rejection_reason TEXT,
  gleif_lei TEXT,
  gleif_verified INTEGER NOT NULL DEFAULT 0 CHECK (gleif_verified IN (0, 1)),
  email_verified INTEGER NOT NULL DEFAULT 0 CHECK (email_verified IN (0, 1)),
  score INTEGER,
  score_band TEXT,
  score_factors_json TEXT,
  dedupe_key TEXT NOT NULL,
  imported_prospect_id TEXT,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (run_id) REFERENCES discovery_runs(id) ON DELETE CASCADE,
  FOREIGN KEY (imported_prospect_id) REFERENCES prospects(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_discovered_prospects_org_verified
  ON discovered_prospects(organization_id, verified_at DESC);
CREATE INDEX IF NOT EXISTS idx_discovered_prospects_run
  ON discovered_prospects(run_id);
CREATE INDEX IF NOT EXISTS idx_discovered_prospects_org_email
  ON discovered_prospects(organization_id, published_email);
