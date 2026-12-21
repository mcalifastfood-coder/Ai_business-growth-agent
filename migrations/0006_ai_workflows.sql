-- Durable AI agent workflows (Cloudflare Workers AI + Agents SDK queue).
-- Additive only; do not apply to production without a verified backup and approval.
-- State lives in D1 so a workflow step can be resumed after a Worker or Durable
-- Object restart. Raw model output is stored as JSON, never secrets.

CREATE TABLE IF NOT EXISTS ai_workflows (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  created_by_user_id TEXT NOT NULL,
  goal TEXT NOT NULL CHECK (length(trim(goal)) BETWEEN 5 AND 1000),
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'failed', 'cancelled')),
  current_step INTEGER NOT NULL DEFAULT 0,
  total_steps INTEGER NOT NULL,
  error_code TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_ai_workflows_org_created
  ON ai_workflows(organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_workflows_status_updated
  ON ai_workflows(status, updated_at);

CREATE TABLE IF NOT EXISTS ai_workflow_steps (
  id TEXT PRIMARY KEY,
  workflow_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  step_index INTEGER NOT NULL CHECK (step_index >= 0),
  agent_key TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'running', 'completed', 'failed', 'skipped')),
  input_json TEXT,
  output_json TEXT,
  error_code TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  started_at TEXT,
  completed_at TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE (workflow_id, step_index),
  FOREIGN KEY (workflow_id) REFERENCES ai_workflows(id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_ai_workflow_steps_workflow
  ON ai_workflow_steps(workflow_id, step_index);
CREATE INDEX IF NOT EXISTS idx_ai_workflow_steps_org_status
  ON ai_workflow_steps(organization_id, status);

-- Per-call AI usage log: model, latency, character counts and estimated tokens.
-- Token counts are estimated from characters because the Workers AI binding does
-- not return a tokenizer count for every model.
CREATE TABLE IF NOT EXISTS ai_agent_runs (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  user_id TEXT,
  workflow_id TEXT,
  agent_key TEXT NOT NULL,
  model TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('completed', 'failed')),
  latency_ms INTEGER NOT NULL DEFAULT 0,
  input_chars INTEGER NOT NULL DEFAULT 0,
  output_chars INTEGER NOT NULL DEFAULT 0,
  estimated_tokens INTEGER NOT NULL DEFAULT 0,
  error_code TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_ai_agent_runs_org_created
  ON ai_agent_runs(organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_agent_runs_workflow
  ON ai_agent_runs(workflow_id);
