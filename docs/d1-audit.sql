-- Run as read-only diagnostics before planning any ownership migration.
SELECT 'users' AS table_name, COUNT(*) AS row_count FROM users
UNION ALL SELECT 'leads', COUNT(*) FROM leads
UNION ALL SELECT 'campaigns', COUNT(*) FROM campaigns
UNION ALL SELECT 'activities', COUNT(*) FROM activities
UNION ALL SELECT 'tasks', COUNT(*) FROM tasks
UNION ALL SELECT 'subscriptions', COUNT(*) FROM subscriptions;

SELECT 'leads_missing_user_id' AS check_name, COUNT(*) AS row_count
FROM leads WHERE user_id IS NULL OR TRIM(user_id) = ''
UNION ALL
SELECT 'campaigns_missing_user_id', COUNT(*)
FROM campaigns WHERE user_id IS NULL OR TRIM(user_id) = ''
UNION ALL
SELECT 'activities_missing_user_id', COUNT(*)
FROM activities WHERE user_id IS NULL OR TRIM(user_id) = ''
UNION ALL
SELECT 'tasks_missing_user_id', COUNT(*)
FROM tasks WHERE user_id IS NULL OR TRIM(user_id) = '';

-- Child records whose parent lead is missing or belongs to another tenant.
-- These are diagnostic counts only; do not auto-reassign or delete rows.
SELECT 'activities_missing_or_mismatched_parent' AS check_name, COUNT(*) AS row_count
FROM activities a
LEFT JOIN leads l ON l.id = a.lead_id
WHERE a.lead_id IS NOT NULL
  AND (l.id IS NULL OR a.user_id IS NULL OR l.user_id IS NULL OR a.user_id <> l.user_id)
UNION ALL
SELECT 'tasks_missing_or_mismatched_parent', COUNT(*)
FROM tasks t
LEFT JOIN leads l ON l.id = t.lead_id
WHERE t.lead_id IS NOT NULL
  AND (l.id IS NULL OR t.user_id IS NULL OR l.user_id IS NULL OR t.user_id <> l.user_id)
UNION ALL
SELECT 'lead_notes_missing_or_mismatched_parent', COUNT(*)
FROM lead_notes n
LEFT JOIN leads l ON l.id = n.lead_id
WHERE l.id IS NULL OR n.user_id IS NULL OR l.user_id IS NULL OR n.user_id <> l.user_id;

-- Duplicate provider event IDs can make billing webhook replay unsafe.
SELECT provider, provider_event_id, COUNT(*) AS duplicate_count
FROM billing_events
WHERE provider_event_id IS NOT NULL AND TRIM(provider_event_id) <> ''
GROUP BY provider, provider_event_id
HAVING COUNT(*) > 1;

-- Duplicate integration rows for a workspace/provider need reconciliation.
SELECT user_id, provider, COUNT(*) AS duplicate_count
FROM integrations
GROUP BY user_id, provider
HAVING COUNT(*) > 1;
