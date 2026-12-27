-- Staging table for future-country leads (Canada, Australia, Ireland, ...).
-- Populated by scraper (data/leads-*.csv -> staging_leads). Consumed by
-- auto-refill when UK queued count drops below 100.
CREATE TABLE IF NOT EXISTS staging_leads (
  id TEXT PRIMARY KEY,
  country TEXT NOT NULL,            -- ISO-ish: CA, AU, IE, ...
  domain TEXT NOT NULL,
  email TEXT NOT NULL,
  email_type TEXT,                  -- 'personal' | 'role'
  company TEXT,
  website TEXT,
  imported INTEGER NOT NULL DEFAULT 0,  -- 0 = pending, 1 = imported into prospects
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_staging_leads_pending ON staging_leads(country, imported, created_at);
