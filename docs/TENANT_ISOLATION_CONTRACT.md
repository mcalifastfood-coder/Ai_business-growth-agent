# Tenant isolation contract

This document is a release gate for every customer-facing API route. It is design guidance only; it does not enable authentication or change the live Worker.

## Non-negotiable rules

1. Resolve the authenticated user on the server for every request. Never accept `user_id`, owner IDs, plan, or quota values as trusted client input.
2. Scope every read, update, and delete by the authenticated owner in the SQL statement itself (for example, `WHERE id = ? AND user_id = ?`). Do not fetch by ID and check ownership later.
3. Every new customer-owned row must have a non-null `user_id`. Reject writes when the server cannot establish an owner.
4. Child records must be checked against both their own owner and the parent owner. A lead ID alone is never authorization.
5. Apply the same ownership check to exports, search, counts, analytics, background jobs, scheduled tasks, and webhook-triggered work.
6. Return a generic not-found response for resources that do not belong to the caller; do not reveal another tenant's existence.
7. Admin access must be a separate, explicitly authorized role. The Worker-wide `ADMIN_API_KEY` is not a customer session credential.
8. Do not log passwords, session tokens, API keys, OAuth tokens, or full integration configuration.

## Required route behavior

| Area | Required server-side scope |
|---|---|
| Leads | List/create/update/delete by authenticated `user_id` |
| Campaigns | All CRUD and launch operations by authenticated `user_id` |
| Activities and notes | Owner check plus parent lead ownership |
| Tasks | Owner check plus parent lead ownership |
| Settings and integrations | Exact authenticated `user_id` |
| Usage and subscriptions | Read from trusted server-side records only |
| Billing webhooks | Verify provider signature, deduplicate event ID, map provider customer to one internal user |

## Safe implementation sequence

1. Choose and document the supported identity/session design before writing authentication code.
2. Add schema constraints for newly created tables and a reviewed migration plan for legacy nullable ownership columns. Do not apply a destructive migration or guess ownership for existing rows.
3. Implement authentication and a single server-side `requireUser` boundary.
4. Convert every data route to owner-scoped SQL; add cross-tenant negative tests for each resource type.
5. Add rate limits, CSRF protections where cookie sessions are used, secure cookie flags, password reset protections, and audit logging.
6. Test in a non-production environment with two test users before any production rollout.

## Release-blocking tests

- User A cannot list, read, update, delete, export, or count User B's records.
- User A cannot attach a note, activity, or task to User B's lead.
- Missing, invalid, expired, or revoked authentication is rejected.
- Client-supplied owner IDs and plan names cannot change authorization or quotas.
- Webhook retries are idempotent and cannot alter another user's subscription.
- No email is sent and no payment is captured in tests unless explicitly configured for a sandbox.

## Current known limitation

The live D1 schema was inspected read-only on 2026-12-21: `leads.user_id`, `campaigns.user_id`, and `activities.user_id` are nullable; `tasks.user_id` is NOT NULL in the live database (although the repository baseline migration differs). This document does not change the schema. Keep customer access disabled until ownership constraints, the authentication boundary, and cross-tenant tests are implemented and reviewed.


## Parameterized SQL helper

`src/user-scope-sql.js` provides a small pure helper that returns a `user_id = ?` predicate and bound values, optionally qualified by a validated SQL alias and paired with a record ID. It is not a database wrapper and does not prove that a table has an ownership column. Route authors must still use the correct schema, bind every returned parameter through D1, scope child records to their parent, and review each query. Do not use it as a substitute for authentication or for tenant-parent integrity checks.
