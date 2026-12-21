# Request Authentication Boundary

`authenticateRequest` composes the signed session token, secure cookie, D1 session store, and trusted membership resolver.

Validation order:
1. Extract exactly one well-formed `__Host-sid` cookie.
2. Verify its HMAC signature and expiry with the dedicated `SESSION_SIGNING_KEY`.
3. Require a matching, non-revoked, unexpired D1 session record.
4. Require the stored expiry to match the signed token expiry.
5. Load membership from trusted server-side storage and build the authenticated tenant principal.

The resolver receives only the verified user ID. It must not use request body, query parameters, or client-supplied roles/tenant IDs. Every failure is fail-closed.

This is not yet wired into public routes. The current schema does not yet define organizations/memberships, so the resolver cannot be backed by a production membership table until that schema and its isolation rules are reviewed. Do not enable customer endpoints before that work is complete.
