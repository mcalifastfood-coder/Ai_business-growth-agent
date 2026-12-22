-- Additive migration for multi-provider email engine. Does not delete data.
ALTER TABLE send_queue ADD COLUMN provider TEXT NOT NULL DEFAULT 'resend';
ALTER TABLE send_queue ADD COLUMN delivery_status TEXT NOT NULL DEFAULT 'submitted';

CREATE TABLE IF NOT EXISTS provider_health (
  provider TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'unknown',
  last_error TEXT,
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS inbox_seed_results (
  id TEXT PRIMARY KEY,
  organization_id TEXT,
  provider TEXT,
  recipient_email TEXT NOT NULL,
  message_id TEXT,
  submitted_at TEXT,
  accepted_at TEXT,
  delivered_at TEXT,
  placement TEXT,
  placement_verified_at TEXT,
  opened_at TEXT,
  clicked_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS provider_webhook_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  event_type TEXT,
  message_id TEXT,
  payload_json TEXT,
  received_at TEXT NOT NULL
);
