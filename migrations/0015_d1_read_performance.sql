-- Additive migration: indexes to reduce D1 full-table scans for cron, safety gate,
-- sending engine, automation, and admin dashboard queries. No data changes.

-- send_queue: hot table for sending engine + safety gate + dashboard counts.
CREATE INDEX IF NOT EXISTS idx_send_queue_status_next_created
  ON send_queue(status, next_attempt_at, created_at);
CREATE INDEX IF NOT EXISTS idx_send_queue_status_sent_at_provider
  ON send_queue(status, sent_at, provider);
CREATE INDEX IF NOT EXISTS idx_send_queue_org_status_created
  ON send_queue(organization_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_send_queue_org_email_status
  ON send_queue(organization_id, to_email, status);
CREATE INDEX IF NOT EXISTS idx_send_queue_campaign_status
  ON send_queue(campaign_id, status, created_at);

-- discovered_prospects: dashboard aggregates + safety gate lookups.
CREATE INDEX IF NOT EXISTS idx_discovered_org_verified_at
  ON discovered_prospects(organization_id, verified_at);
CREATE INDEX IF NOT EXISTS idx_discovered_org_status
  ON discovered_prospects(organization_id, verification_status);
CREATE INDEX IF NOT EXISTS idx_discovered_org_email_lower
  ON discovered_prospects(organization_id, published_email);
CREATE INDEX IF NOT EXISTS idx_discovered_org_source_verified
  ON discovered_prospects(organization_id, source_provider, verified_at);
CREATE INDEX IF NOT EXISTS idx_discovered_run_status
  ON discovered_prospects(run_id, verification_status);

-- prospects: safety gate eligibility + dashboard + promotion.
CREATE INDEX IF NOT EXISTS idx_prospects_org_email_lower
  ON prospects(organization_id, email);
CREATE INDEX IF NOT EXISTS idx_prospects_org_status_created
  ON prospects(organization_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_prospects_org_contact_permitted
  ON prospects(organization_id, contact_permitted, status);
CREATE INDEX IF NOT EXISTS idx_prospects_org_email_verification
  ON prospects(organization_id, email_verification_status);

-- organizations / settings: cron workspace selection.
CREATE INDEX IF NOT EXISTS idx_organizations_created
  ON organizations(created_at);
CREATE INDEX IF NOT EXISTS idx_org_settings_org
  ON organization_settings(organization_id);
CREATE INDEX IF NOT EXISTS idx_org_settings_auto_send
  ON organization_settings(auto_send_enabled, auto_send_approved_at);

-- daily_send_totals: PK on day already indexed.

-- api_usage_events: dashboard cost aggregates.
CREATE INDEX IF NOT EXISTS idx_api_usage_created
  ON api_usage_events(created_at);
CREATE INDEX IF NOT EXISTS idx_api_usage_org_created
  ON api_usage_events(organization_id, created_at);

-- inbound_emails: safety gate + dashboard.
CREATE INDEX IF NOT EXISTS idx_inbound_org_event_received
  ON inbound_emails(organization_id, event_type, received_at);
CREATE INDEX IF NOT EXISTS idx_inbound_received
  ON inbound_emails(received_at);

-- discovery_runs: cron + dashboard.
CREATE INDEX IF NOT EXISTS idx_discovery_runs_started
  ON discovery_runs(started_at);
CREATE INDEX IF NOT EXISTS idx_discovery_runs_org_status_started
  ON discovery_runs(organization_id, status, started_at);

-- founding_offer_payments: dashboard aggregates.
CREATE INDEX IF NOT EXISTS idx_founding_payments_created
  ON founding_offer_payments(created_at);
CREATE INDEX IF NOT EXISTS idx_founding_payments_org_created
  ON founding_offer_payments(organization_id, created_at);

-- billing_events (tenant column is user_id in baseline schema).
CREATE INDEX IF NOT EXISTS idx_billing_events_user_created
  ON billing_events(user_id, created_at);

-- suppressions / unsubscribe_tokens.
CREATE INDEX IF NOT EXISTS idx_suppressions_org_email
  ON suppressions(organization_id, email);

-- prospect_activities: safety gate bounce checks.
CREATE INDEX IF NOT EXISTS idx_prospect_activities_org_type
  ON prospect_activities(organization_id, type);

-- manager_commands / ai_workflows / ai_agent_runs: dashboard.
CREATE INDEX IF NOT EXISTS idx_manager_commands_created
  ON manager_commands(created_at);
CREATE INDEX IF NOT EXISTS idx_ai_workflows_status
  ON ai_workflows(status);
CREATE INDEX IF NOT EXISTS idx_ai_agent_runs_agent
  ON ai_agent_runs(agent_key);

-- growth_campaigns / campaign_messages.
CREATE INDEX IF NOT EXISTS idx_growth_campaigns_org_status
  ON growth_campaigns(organization_id, status);
CREATE INDEX IF NOT EXISTS idx_campaign_messages_org_status
  ON campaign_messages(organization_id, status);

-- inbox_seed_results.
CREATE INDEX IF NOT EXISTS idx_inbox_seed_placement
  ON inbox_seed_results(placement);

-- provider_webhook_events.
CREATE INDEX IF NOT EXISTS idx_provider_webhook_received
  ON provider_webhook_events(received_at);