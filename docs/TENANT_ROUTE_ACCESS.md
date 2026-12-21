# Tenant route access decision

`evaluateTenantRouteAccess` composes the verified-principal and role/tenant decision helpers into one fail-closed result for route handlers.

## Trust boundary

- `verifiedIdentity` must be produced only after cryptographic session verification by trusted server middleware.
- `membership` must be loaded from the database using the verified user ID; do not accept it from request JSON.
- `resourceTenantId` must be derived from a trusted resource lookup or fixed route context, not blindly trusted from client input.
- The caller must stop the request unless `allowed === true`.
- The caller must still scope every D1 read/write by owner and tenant in SQL. A positive role decision is not a substitute for row-level ownership predicates.

This is a pure decision helper, not authentication middleware, a session verifier, a database lookup, or a deployed route. No production route is changed by adding this module.
