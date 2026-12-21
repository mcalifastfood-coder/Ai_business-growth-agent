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
