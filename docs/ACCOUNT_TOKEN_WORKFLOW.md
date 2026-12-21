# Account verification and password-reset token store

Status: **branch-only persistence helper and contract tests; no public auth route or email delivery is enabled**.

## What this adds

- D1 table for email-verification and password-reset tokens.
- Only SHA-256 token digests are persisted; raw 256-bit random tokens are returned once to a trusted caller.
- Tokens have explicit purpose, creation/expiry timestamps, user ownership, and one-time consumption.
- Consumption is a conditional `UPDATE ... RETURNING` statement so concurrent requests cannot successfully consume the same token twice.
- Invalid, expired, reused, and wrong-purpose tokens return the same null result.

## Required integration before launch

1. Add registration that creates an unverified user and issues an email-verification token.
2. Configure and approve a transactional email provider; deliver verification URLs without logging raw tokens.
3. Verify email and activate the account in the same D1 transaction as token consumption.
4. Add password-reset request with account-enumeration-resistant responses and per-account/IP rate limits.
5. Consume reset token and update password hash plus revoke all existing sessions atomically.
6. Add CSRF checks to cookie-authenticated state-changing routes.
7. Add integration tests against Cloudflare D1 and test email delivery in a non-production environment.
8. Review password KDF parameters under Worker CPU limits; this helper does not make the existing auth design production-ready.

## Explicit exclusions

- No emails are sent.
- No user is registered, verified, or reset by this change.
- No D1 migration is applied to production.
- No Worker route or production secret is changed.
- The helper does not perform the user-row mutation; the caller must include token consumption and account mutation in one D1 transaction.
