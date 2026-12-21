# D1 ownership and schema-hardening plan

Status: **proposal only — no database changes applied**.

## Read-only live schema inspection

The live D1 database `ai-business-growth-agent` was inspected with read-only `PRAGMA table_info` queries on 2026-12-21.

The live schema has nullable `user_id` columns on `leads`, `campaigns`, and `activities`.

- `leads.user_id`: nullable.
- `campaigns.user_id`: nullable.
- `activities.user_id`: nullable.
- `tasks.user_id`: NOT NULL in the live database.

Important: the repository baseline migration declares `tasks.user_id` nullable, but the live database differs. Never assume that `CREATE TABLE IF NOT EXISTS` retrofits constraints; it does not. Re-introspect the target environment immediately before any migration.

## Read-only ownership data audit

A read-only count and ownership-integrity audit was run against the live D1 database on 2026-12-21.

- Record counts were zero in `users`, `leads`, `campaigns`, `activities`, `tasks`, and `lead_notes`.
- NULL owner counts were zero in `leads`, `campaigns`, `activities`, and `tasks`.
- Activity, task, and note rows with missing parent leads or mismatched parent/child owners: zero.

These results describe an empty dataset at audit time; they do not prove that future writes are correctly tenant-scoped. Re-run the audit after data is introduced and before enabling customer traffic.

## Read-only indexes and relationship audit

A second read-only inspection on 2026-12-21 found:

- `leads` has tenant, email, and status indexes; `campaigns` has a tenant/created-at index; `tasks` has a tenant/status/due-at index; `lead_notes` has a tenant/lead/created-at index.
- `activities` has only its primary-key index; it has no tenant-scoped lookup index.
- No declared foreign keys were found on `activities`, `tasks`, or `lead_notes`.
- The live `activities` table allows both `lead_id` and `user_id` to be NULL. `leads.user_id` and `campaigns.user_id` are also nullable. `tasks.user_id` and `lead_notes.user_id/lead_id` are NOT NULL.

Recommendations (not applied): review an index such as `activities(user_id, lead_id, created_at)` against actual query patterns; introduce foreign keys and composite tenant-parent integrity only after a reviewed migration plan. A successful zero-row orphan audit does not replace constraints on future writes.

## Required pre-migration checks

1. Confirm the target D1 database ID and environment; never infer production vs staging from a binding name.
2. Export a verified backup and record its timestamp, size, and restore procedure.
3. Introspect actual table definitions, indexes, foreign keys, row counts, and SQLite integrity.
4. Count NULL or unmatched owners in `leads`, `campaigns`, and `activities`; separately verify that `tasks.user_id` remains NOT NULL.
5. Identify orphaned child records (activities/tasks/notes whose lead is missing or belongs to a different user).
6. Produce a reviewed ownership reconciliation report. Do not assign orphaned rows to an arbitrary user or the admin.
7. Confirm whether legacy rows must be retained, exported, quarantined, or deleted; deletion requires explicit approval.

## Migration strategy

Use a staged, additive migration with a maintenance/compatibility window:

1. Deploy server-side write paths that reject missing owner identity before schema tightening.
2. Stop or gate legacy writes that can create ownerless rows.
3. Resolve existing NULL and orphan rows using documented, human-approved ownership evidence.
4. Rebuild only the tables whose live schema needs tightening, transactionally preserving verified data, indexes, and constraints.
5. Add appropriate foreign keys (for example, child `user_id` and `lead_id` relationships) only after confirming referenced keys and delete/update behavior.
6. Add composite indexes for tenant-scoped access patterns based on query plans.
7. Run `PRAGMA foreign_key_check`, `PRAGMA integrity_check`, row-count reconciliation, and application-level two-tenant tests.
8. Keep rollback instructions and restore verification available before enabling customer traffic.

## Data model constraints to review

- `users.email`: normalized unique address; preserve case-insensitive uniqueness policy.
- `subscriptions`: define a stable primary key or unique provider subscription reference.
- `usage_monthly`: retain unique `(user_id, month)`.
- `integrations`: unique `(user_id, provider)`; never store plaintext OAuth credentials in `config_json`.
- `lead_notes`, `activities`, and `tasks`: enforce that child owner and parent lead owner match.
- `billing_events.provider_event_id`: unique per provider where present to make webhook processing idempotent.

## Release gates

- No nullable owner columns for customer-owned records.
- No unowned or cross-tenant child records.
- Every application query is scoped by the authenticated owner.
- Two-tenant negative tests cover list, read, update, delete, search, count, export, tasks, notes, activities, and background work.
- Backup restore has been tested, not merely created.
- Migration and rollback have been reviewed independently.

## Explicit non-actions

This document does not run SQL, change D1, modify production Worker settings, enable registration, send email, invoke AI providers, or collect payments.
