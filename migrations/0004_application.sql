-- Additive multi-tenant application schema for AI Business Growth Agent.
-- Existing legacy tables (leads, campaigns, activities, tasks, lead_notes,
-- usage_monthly, user_settings, integrations, subscriptions, billing_events)
-- are left untouched. No row is deleted, rewritten, or reassigned.
-- Apply only after a verified backup and explicit owner approval.

ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN active_organization_id TEXT;
ALTER TABLE organizations ADD COLUMN plan TEXT NOT NULL DEFAULT 'starter';

CREATE TABLE IF NOT EXISTS auth_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('verify_email', 'reset_password')),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_auth_tokens_user_purpose
  ON auth_tokens(user_id, purpose, expires_at);

CREATE TABLE IF NOT EXISTS organization_settings (
  organization_id TEXT PRIMARY KEY,
  business_name TEXT,
  website TEXT,
  industry TEXT,
  country TEXT,
  target_customer TEXT,
  value_proposition TEXT,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  automation_paused INTEGER NOT NULL DEFAULT 0 CHECK (automation_paused IN (0, 1)),
  updated_at TEXT NOT NULL,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS prospects (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  company TEXT NOT NULL,
  contact_name TEXT,
  email TEXT,
  website TEXT,
  industry TEXT,
  country TEXT,
  need_summary TEXT,
  source TEXT NOT NULL,
  source_url TEXT NOT NULL,
  collected_at TEXT NOT NULL,
  lawful_basis TEXT NOT NULL,
  contact_permitted INTEGER NOT NULL DEFAULT 0 CHECK (contact_permitted IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'qualified', 'in_conversation', 'customer', 'closed', 'suppressed')),
  score INTEGER CHECK (score IS NULL OR (score >= 0 AND score <= 100)),
  score_factors_json TEXT,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_prospects_org_created
  ON prospects(organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_prospects_org_status
  ON prospects(organization_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_prospects_org_email_unique
  ON prospects(organization_id, lower(email)) WHERE email IS NOT NULL;

CREATE TABLE IF NOT EXISTS prospect_notes (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  prospect_id TEXT NOT NULL,
  author_user_id TEXT NOT NULL,
  note TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (prospect_id) REFERENCES prospects(id) ON DELETE CASCADE,
  FOREIGN KEY (author_user_id) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_prospect_notes_org_prospect
  ON prospect_notes(organization_id, prospect_id, created_at);

CREATE TABLE IF NOT EXISTS prospect_activities (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  prospect_id TEXT,
  campaign_id TEXT,
  type TEXT NOT NULL,
  detail TEXT NOT NULL,
  metadata_json TEXT,
  actor_user_id TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (prospect_id) REFERENCES prospects(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_prospect_activities_org_created
  ON prospect_activities(organization_id, created_at);
CREATE INDEX IF NOT EXISTS idx_prospect_activities_org_prospect
  ON prospect_activities(organization_id, prospect_id, created_at);

CREATE TABLE IF NOT EXISTS growth_campaigns (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  name TEXT NOT NULL,
  audience TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'review', 'approved', 'paused')),
  value_proposition TEXT NOT NULL,
  call_to_action TEXT NOT NULL,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  approved_by_user_id TEXT,
  approved_at TEXT,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_growth_campaigns_org_created
  ON growth_campaigns(organization_id, created_at DESC);

CREATE TABLE IF NOT EXISTS campaign_messages (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  campaign_id TEXT NOT NULL,
  prospect_id TEXT NOT NULL,
  recipient_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'excluded')),
  exclusion_reason TEXT,
  created_at TEXT NOT NULL,
  approved_at TEXT,
  approved_by_user_id TEXT,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (campaign_id) REFERENCES growth_campaigns(id) ON DELETE CASCADE,
  FOREIGN KEY (prospect_id) REFERENCES prospects(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_campaign_messages_org_campaign
  ON campaign_messages(organization_id, campaign_id, created_at);

CREATE TABLE IF NOT EXISTS follow_up_tasks (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  prospect_id TEXT,
  campaign_id TEXT,
  title TEXT NOT NULL,
  due_at TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'paused', 'completed', 'cancelled')),
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (prospect_id) REFERENCES prospects(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_follow_up_tasks_org_due
  ON follow_up_tasks(organization_id, status, due_at);

CREATE TABLE IF NOT EXISTS suppressions (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  email TEXT NOT NULL,
  reason TEXT NOT NULL,
  source TEXT,
  created_by_user_id TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (organization_id, email),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_suppressions_org_email
  ON suppressions(organization_id, email);

CREATE TABLE IF NOT EXISTS organization_usage (
  organization_id TEXT NOT NULL,
  month TEXT NOT NULL,
  metric TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (organization_id, month, metric),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  organization_id TEXT,
  actor_type TEXT NOT NULL,
  actor_user_id TEXT,
  action TEXT NOT NULL,
  resource_type TEXT,
  resource_id TEXT,
  metadata_json TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_org_created
  ON audit_logs(organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action
  ON audit_logs(action, created_at DESC);
