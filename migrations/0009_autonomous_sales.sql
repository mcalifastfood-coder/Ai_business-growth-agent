-- Additive migration for autonomous sales automation:
-- discovery/enrichment/follow-up settings, enrichment evidence and follow-up sequences.
ALTER TABLE organization_settings ADD COLUMN discovery_enabled INTEGER NOT NULL DEFAULT 1 CHECK (discovery_enabled IN (0, 1));
ALTER TABLE organization_settings ADD COLUMN enrichment_enabled INTEGER NOT NULL DEFAULT 1 CHECK (enrichment_enabled IN (0, 1));
ALTER TABLE organization_settings ADD COLUMN followups_enabled INTEGER NOT NULL DEFAULT 1 CHECK (followups_enabled IN (0, 1));

ALTER TABLE discovered_prospects ADD COLUMN enrichment_json TEXT;
ALTER TABLE discovery_runs ADD COLUMN trigger_source TEXT NOT NULL DEFAULT 'manual';

CREATE TABLE IF NOT EXISTS sequence_enrollments (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  prospect_id TEXT NOT NULL,
  campaign_id TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'replied', 'stopped', 'completed', 'paused')),
  step INTEGER NOT NULL DEFAULT 0,
  next_run_at TEXT NOT NULL,
  last_queued_at TEXT,
  stopped_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (organization_id, prospect_id, campaign_id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (prospect_id) REFERENCES prospects(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sequence_enrollments_due
  ON sequence_enrollments(status, next_run_at);
CREATE INDEX IF NOT EXISTS idx_sequence_enrollments_org
  ON sequence_enrollments(organization_id, created_at DESC);
