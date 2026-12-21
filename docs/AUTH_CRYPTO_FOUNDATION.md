# Authentication cryptography foundation

This module contains cryptographic primitives only. It does not provide a login route, account creation, session persistence, cookie handling, CSRF protection, rate limiting, email verification, password reset, or revocation.

## Password storage

- PBKDF2-HMAC-SHA-256, 600,000 iterations, 256-bit output.
- A fresh random 128-bit salt per password.
- Stored format: `pbkdf2-sha256$600000$<salt-base64url>$<derived-base64url>`.
- Password length: 12–1024 characters.
- Verification rejects malformed or unsupported formats and compares fixed-length derived bytes without early exit.

## Session tokens

- HMAC-SHA-256 over a base64url JSON payload.
- Claims: version, subject user ID, session ID, issued-at and expiry.
- Default lifetime: one hour; maximum: seven days.
- Verifier checks signature, claim shape, expiry, future-issued tolerance and maximum lifetime.
- The signing key must be a separately provisioned `SESSION_SIGNING_KEY` secret of at least 32 UTF-8 bytes. Never reuse `ADMIN_API_KEY`, a password, or a public value.

## Required integration work before production

1. Provision a unique random `SESSION_SIGNING_KEY` through Cloudflare secret management; do not commit it or expose it to clients.
2. Add login/signup handlers with server-side validation, rate limiting and verified email workflow.
3. Persist users, password hashes and session IDs in D1 using tenant-safe queries and unique constraints.
4. Set session tokens only in Secure, HttpOnly, SameSite cookies; add CSRF protections for state-changing requests.
5. Persist session revocation/rotation and check it on every authenticated request.
6. Load memberships from trusted D1 records and only then call the tenant authorization helpers.
7. Add password reset, email verification, audit logging and abuse monitoring.
8. Complete security review and integration tests before enabling public routes.

No secret was created, no D1 schema was changed, and no authentication endpoint is enabled by this PR.
