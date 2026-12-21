# Session Cookie Boundary

This module only serializes, clears, and extracts the browser session cookie. It does not authenticate a request.

- Uses the `__Host-` prefix, `Path=/`, no `Domain`, `Secure`, `HttpOnly`, and `SameSite=Lax`.
- Cookie lifetime is bounded to seven days; the default is one hour.
- Duplicate or malformed session-cookie values fail closed.
- Extracted tokens must still pass `verifySessionToken` using the dedicated `SESSION_SIGNING_KEY`.
- Production route handlers must additionally load the session record, check revocation and expiry, enforce CSRF protection on state-changing requests, and authorize tenant membership.
- HTTPS is mandatory because the cookie is always marked `Secure`.

No routes, D1 tables, secrets, or production resources are changed by this helper.
