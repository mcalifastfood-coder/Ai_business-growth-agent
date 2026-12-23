-- Training Mode + Autonomous Outreach Switch controls (per workspace).
ALTER TABLE organization_settings ADD COLUMN training_mode INTEGER NOT NULL DEFAULT 0 CHECK (training_mode IN (0,1));
ALTER TABLE organization_settings ADD COLUMN auto_send_enabled INTEGER NOT NULL DEFAULT 0 CHECK (auto_send_enabled IN (0,1));
ALTER TABLE organization_settings ADD COLUMN outreach_daily_limit INTEGER NOT NULL DEFAULT 100;
ALTER TABLE organization_settings ADD COLUMN panic_stopped INTEGER NOT NULL DEFAULT 0 CHECK (panic_stopped IN (0,1));
ALTER TABLE organization_settings ADD COLUMN training_completed_at TEXT;
ALTER TABLE organization_settings ADD COLUMN auto_send_approved_at TEXT;
ALTER TABLE organization_settings ADD COLUMN auto_send_approved_by TEXT;