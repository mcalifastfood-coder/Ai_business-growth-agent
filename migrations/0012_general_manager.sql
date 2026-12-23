-- General Manager command layer for SCALEFLOW.
-- Additive only: one new tenant-scoped table and one nullable column so a
-- running workflow can be paused and resumed without rebuilding ai_workflows.

CREATE TABLE IF NOT EXISTS manager_commands (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  created_by_user_id TEXT NOT NULL,
  command TEXT NOT NULL CHECK (length(trim(command)) BETWEEN 5 AND 1000),
  status TEXT NOT NULL CHECK (status IN ('planning', 'queued', 'running', 'paused', 'completed', 'failed', 'cancelled')),
  workflow_id TEXT,
  idempotency_key TEXT,
  plan_json TEXT,
  result_json TEXT,
  error_code TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT,
  UNIQUE (organization_id, idempotency_key),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_manager_commands_org_created
  ON manager_commands(organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_manager_commands_workflow
  ON manager_commands(workflow_id);
CREATE INDEX IF NOT EXISTS idx_manager_commands_status_updated
  ON manager_commands(status, updated_at);

ALTER TABLE ai_workflows ADD COLUMN paused_at TEXT;
