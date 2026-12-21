# Organization and membership schema foundation

Status: **committed proposal only — not applied to live D1**.

Migration `0003_organizations.sql` adds three new tables without altering existing customer data:

- `organizations`: tenant container with an owning user.
- `organization_memberships`: unique user-to-organization membership with constrained roles and active/suspended status.
- `organization_invitations`: email invitation records that store a unique token digest, never the raw invitation token.

## Authorization invariants

- The organization ID must be resolved from a verified server-side membership, never accepted as sufficient proof from a browser request.
- Every organization-owned query must include the organization ID and the authenticated user's active membership.
- Owners and admins are not interchangeable: role policy remains enforced by the server-side authorization layer.
- Invitation acceptance must verify the token digest, expiry, normalized verified email, invitation status, and membership uniqueness atomically.
- Invitation creation and acceptance must be idempotent under concurrent requests.
- Do not grant organization access from an invitation's email field alone.

## Server-side membership lookup

`src/organization-store.js` provides a fail-closed D1 lookup that joins the requested organization membership to its organization, requires active status, and returns a trusted membership object for the existing authorization layer. The user ID must come from verified server-side identity; the helper is not wired to public routes and cannot work until migration 0003 is separately reviewed and applied.

## Deliberate limitations

This migration does not add organization IDs to `leads`, `campaigns`, `activities`, `tasks`, or `lead_notes`. Existing records remain user-owned until a separately reviewed migration defines tenant ownership, conflict handling, backfill, rollback, and cross-tenant tests.

The migration is not applied to the live D1 database. Do not run it against production without an explicit approval, a verified backup, a fresh schema inspection, and a tested rollback plan.

## Next integration gates

1. Implement D1-backed membership lookup with active status and trusted role resolution.
2. Make invitation creation/acceptance atomic and race-safe.
3. Add two-organization negative tests for every data query and background job.
4. Design a staged ownership transition for each existing data table.
5. Reconcile organization plan and billing ownership with provider-verified subscription state.
