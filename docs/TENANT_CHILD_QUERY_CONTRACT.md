# Tenant-owned child query contract

The tenant-owned child predicate helper builds a parameterized SQL condition requiring both the child row and its parent row to belong to the authenticated user.

## Route requirements

- Verify the session in trusted server-side middleware before calling the helper.
- Load active membership from trusted storage; never accept user or tenant IDs from request JSON as authority.
- Supply only static, reviewed table and column identifiers.
- Confirm the child table actually has user_id and the configured parent-reference column.
- Bind every returned parameter using D1 prepare(sql).bind(...params).
- Keep the parent ownership condition in the same SQL statement as the child lookup to avoid a check-then-use race.
- Check D1 change counts for updates/deletes and avoid disclosing whether an unauthorized record exists.

This helper is not authentication, middleware, a database call, or a migration. It cannot repair nullable ownership columns or missing foreign keys. The live schema audit found nullable ownership columns in several tables; those remain a release blocker until a reviewed migration and backup plan are approved.
