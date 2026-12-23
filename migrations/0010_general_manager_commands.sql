-- Durable, idempotent commands submitted through the authenticated GitHub command channel.
-- Additive only. Do not apply to production without explicit owner approval.
CREATE TABLE IF NOT EXISTS general_manager_commands (
  id TEXT PRIMARY KEY,
  repository TEXT NOT NULL,
  issue_number INTEGER NOT NULL,
  actor_id TEXT NOT NULL,
  command TEXT NOT NULL CHECK (command IN ('compare_us_staffing_msp')),
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'failed')),
  result_json TEXT,
  error_code TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  started_at TEXT,
  completed_at TEXT,
  recovery_attempts INTEGER NOT NULL DEFAULT 0 CHECK (recovery_attempts BETWEEN 0 AND 3)
);
CREATE INDEX IF NOT EXISTS idx_general_manager_commands_status_updated
  ON general_manager_commands(status, updated_at);
