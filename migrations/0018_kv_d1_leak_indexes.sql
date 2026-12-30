-- Additive migration: indexes for inbound webhook lookups and provider bounce checks.

-- send_queue: inbound delivery event lookup by provider message id.
CREATE INDEX IF NOT EXISTS idx_send_queue_provider_message_id
  ON send_queue(provider_message_id);

-- send_queue: inbound resolveMatch lookup by lower(to_email) + status.
CREATE INDEX IF NOT EXISTS idx_send_queue_lower_to_email_status
  ON send_queue(lower(to_email), status);

-- prospects: safety gate + inbound resolveMatch lookup by organization + lower(email).
CREATE INDEX IF NOT EXISTS idx_prospects_org_lower_email
  ON prospects(organization_id, lower(email));

-- discovered_prospects: inbound/safety lookups by organization + lower(published_email).
CREATE INDEX IF NOT EXISTS idx_discovered_org_lower_published_email
  ON discovered_prospects(organization_id, lower(published_email));

-- inbound_emails: provider bounce count filter by event_type + received_at.
CREATE INDEX IF NOT EXISTS idx_inbound_event_received
  ON inbound_emails(event_type, received_at);

-- send_queue: provider bounce join support.
CREATE INDEX IF NOT EXISTS idx_send_queue_provider_lower_to_email
  ON send_queue(provider, lower(to_email));