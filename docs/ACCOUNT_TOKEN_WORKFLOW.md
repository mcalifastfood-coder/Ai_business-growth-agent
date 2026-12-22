# Account verification and password-reset token store

Status: **implemented and connected to the authentication routes**. This replaces the earlier branch-only `account_tokens` proposal.

## Single token mechanism

- Table: `auth_tokens` (created in `migrations/0004_application.sql`). It is the only account-token table in the schema.
- Purposes: `verify_email` and `reset_password` (enforced by a CHECK constraint).
- Module: `src/account-token-store.js` with `issueAccountToken`, `consumeAccountToken`, and `revokeAccountTokens`.
- Raw tokens are 256-bit random values encoded as base64url and returned once to the caller for email delivery. Only the SHA-256 hex digest is stored in `token_hash` (unique).
- Consumption is one conditional `UPDATE ... RETURNING` statement, so concurrent requests cannot consume the same token twice. Invalid, expired, reused, and wrong-purpose tokens all return `null`.
- Expiry: 24 hours for email verification, 30 minutes for password reset.

## Connected flows (`src/handlers/auth.js`)

1. `POST /api/auth/signup` creates the user and workspace, then issues a verification token and sends the verification link when email delivery is configured. Without a configured provider the response reports `verificationSent: false` and `verificationDelivery: "not_configured"` honestly.
2. `POST /api/auth/email/verify/request` issues a new 24-hour verification token for the signed-in user.
3. `POST /api/auth/email/verify/confirm` consumes the token and sets `users.email_verified = 1`.
4. `POST /api/auth/password/forgot` returns the same response for existing and missing accounts. For existing accounts it issues a 30-minute token and emails the link when delivery is configured.
5. `POST /api/auth/password/reset` consumes the token, updates the password hash, and revokes all sessions of that user.

## Email delivery

Delivery uses `src/email-provider.js`:

- `EMAIL_PROVIDER=capture` (tests only) stores messages in the in-memory `EMAIL_CAPTURE` array.
- `EMAIL_PROVIDER=resend` with `EMAIL_API_KEY` and `EMAIL_FROM` sends transactional account email through Resend. This is an owner decision; no paid provider is configured by this repository.
- No provider configured: tokens are not issued and delivery status is `not_configured`.

## Migration conflict fixed

The stacked branch `feat/account-verification-token-store` added `migrations/0005_account_tokens.sql` with a second table (`account_tokens`) and different purpose names (`email_verification`, `password_reset`) that duplicated `auth_tokens` from `0004_application.sql`. That migration and table were removed. The token helper was rewritten to use `auth_tokens` with the existing purposes, and the auth handlers now use the helper instead of raw SQL.

## Tests

- `tests/account-token-store.test.js` — digest-only storage, atomic single use, expiry, purpose check, revocation, unified schema assertion.
- `tests/app-auth.test.js` — signup sends verification email when configured, confirm, reuse rejection, unconfigured delivery, password reset single use, session revocation, enumeration resistance.
