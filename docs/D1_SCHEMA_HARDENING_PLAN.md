# D1 ownership and schema-hardening plan

Status: **proposal only — not applied to any database**.

This plan addresses the current baseline's nullable ownership fields. The live database must remain unchanged until a backup is verified, the current schema is introspected, and a separately reviewed migration is approved.

## Current baseline findings

The baseline migration defines nullable `user_id` on:
- `leads`
- `campaigns`
- `activities`
- `tasks`

Other user-scoped tables already declare `user_id` as NOT NULL or as a primary key, but several lack explicit uniqueness or foreign-key constraints. The baseline's `CREATE TABLE IF NOT EXISTS` statements do not retrofit constraints onto existing tables.

## Required pre-migration checks

1. Confirm the target D1 database ID and environment; never infer production vs staging from a binding name.
2. Export a verified backup and record its timestamp, size, and restore procedure.
3. Introspect actual table definitions, indexes, foreign keys, row counts, and SQLite integrity.
4. Count rows with NULL or unmatched `user_id` in each affected table.
5. Identify orphaned child records (activities/tasks/notes whose lead is missing or belongs to a different user).
6. Produce a reviewed ownership reconciliation report. Do not assign orphaned rows to an arbitrary user or the admin.
7. Confirm whether any legacy rows must be retained, exported, quarantined, or deleted; deletion requires explicit approval.

## Migration strategy

Use a staged, additive migration with a maintenance/compatibility window:

1. Deploy server-side write paths that reject missing owner identity before any schema tightening.
2. Stop or gate legacy writes that can create ownerless rows.
3. Resolve existing NULL and orphan rows using documented, human-approved ownership evidence.
4. Rebuild affected SQLite tables transactionally with `user_id TEXT NOT NULL`, preserving verified data, indexes, and constraints.
5. Add appropriate foreign keys (for example, child `user_id` and `lead_id` relationships) only after confirming referenced keys and delete/update behavior.
6. Add composite indexes for tenant-scoped access patterns, such as `(user_id, status, created_at)` and `(user_id, lead_id)`, based on query plans.
7. Run `PRAGMA foreign_key_check`, `PRAGMA integrity_check`, row-count reconciliation, and application-level two-tenant tests.
8. Keep rollback instructions and restore verification available before enabling customer traffic.

## Data model constraints to review

- `users.email`: normalized unique address; preserve case-insensitive uniqueness policy.
- `subscriptions`: define a stable primary key or unique provider subscription reference; one user may have historical subscription events.
- `usage_monthly`: retain unique `(user_id, month)`.
- `integrations`: unique `(user_id, provider)`; never store plaintext OAuth credentials in `config_json`.
- `lead_notes`, `activities`, and `tasks`: enforce that both child owner and parent lead owner match.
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
