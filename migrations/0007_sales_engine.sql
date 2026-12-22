-- Additive migration for autonomous sales engine support.
-- Send queue with idempotency and retry scheduling.
CREATE TABLE IF NOT EXISTS send_queue (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  prospect_id TEXT,
  campaign_id TEXT,
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  idempotency_key TEXT NOT NULL UNIQUE,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  sent_at TEXT,
  provider_message_id TEXT,
  error TEXT,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_send_queue_status_next ON send_queue(status, next_attempt_at);
CREATE INDEX IF NOT EXISTS idx_send_queue_org ON send_queue(organization_id, created_at);

-- Platform-wide daily send totals (hard ceiling 100/day across all workspaces).
CREATE TABLE IF NOT EXISTS daily_send_totals (
  day TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

-- Inbound email events (replies, bounces, complaints, unsubscribes).
CREATE TABLE IF NOT EXISTS inbound_emails (
  id TEXT PRIMARY KEY,
  provider_event_id TEXT UNIQUE,
  organization_id TEXT,
  prospect_id TEXT,
  from_email TEXT NOT NULL,
  to_email TEXT,
  subject TEXT,
  text_body TEXT,
  classification TEXT,
  event_type TEXT NOT NULL DEFAULT 'reply',
  received_at TEXT NOT NULL,
  raw_json TEXT,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_inbound_emails_org ON inbound_emails(organization_id, received_at);
CREATE INDEX IF NOT EXISTS idx_inbound_emails_from ON inbound_emails(from_email);

-- Unsubscribe tokens (hashed). Token value shown only once in email.
CREATE TABLE IF NOT EXISTS unsubscribe_tokens (
  token_hash TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  email TEXT NOT NULL,
  created_at TEXT NOT NULL,
  used_at TEXT,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_unsubscribe_tokens_org_email ON unsubscribe_tokens(organization_id, email);