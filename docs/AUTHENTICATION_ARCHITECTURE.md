# Authentication architecture decision (pre-implementation)

Status: **proposed; not implemented or deployed**.

This decision records the minimum viable identity boundary for a public, multi-tenant SaaS on Cloudflare Workers. It deliberately does not turn on customer registration.

## Decision

Use first-party email/password accounts with opaque server-managed sessions, implemented with Web Crypto and a dedicated session store. Do not use the Worker-wide `ADMIN_API_KEY` for customer authentication, and do not treat Cloudflare Access as public customer sign-in.

This decision is conditional on a separate review of the final code and deployment path. No authentication secret is assumed to exist merely because `ADMIN_API_KEY` exists.

## Credential handling

- Accept passwords only over HTTPS.
- Hash passwords with a password-specific, deliberately expensive KDF supported by the Workers runtime. Benchmark parameters in the target runtime before choosing them; never store plaintext passwords or reversible encryption.
- Use a unique cryptographically random salt per password and version the hash parameters for future upgrades.
- Use constant-shape login errors and rate-limit by both account identifier and source signal. Avoid account-enumeration responses.
- Require verified email before enabling customer data access. Password reset tokens must be random, single-use, short-lived, stored only as hashes, and invalidated after use.
- Do not log credentials, reset tokens, session identifiers, or authorization headers.

## Session model

- Generate at least 256 bits of cryptographically secure randomness for each session identifier.
- Store only a hash of the session identifier in the session store, associated with the internal user ID, creation time, expiry, and revocation state.
- Set cookies as `HttpOnly; Secure; SameSite=Lax; Path=/`; use a host-only cookie and no broad Domain attribute.
- Rotate the session after login, password change, privilege change, and other authentication-boundary events.
- Enforce idle and absolute expiry on the server; logout and password reset revoke sessions.
- Apply CSRF protection to state-changing requests when cookie authentication is used. Validate Origin/Referer as defense in depth.
- Never accept a client-supplied user ID, role, plan, or quota as identity or authorization.

## Authorization boundary

Every protected route must call one server-side authentication boundary and obtain the user ID from the validated session. Every SQL operation on customer data must include that owner ID in the SQL predicate. Child resources must be checked against the same owner and their parent. Platform administration must use a separate, narrowly scoped mechanism and explicit role checks.

## Required implementation and release gates

1. Review the selected password KDF and its cost in the Workers runtime; document measured parameters and upgrade strategy.
2. Provision a dedicated session store and a separate, high-entropy secret only through an approved secret-management workflow. Never reuse `ADMIN_API_KEY`.
3. Add email verification and password-reset delivery only after an email provider is explicitly configured and approved.
4. Add rate limits and abuse monitoring before enabling public signup.
5. Add automated tests for invalid credentials, enumeration resistance, expiry, rotation, logout/revocation, CSRF, and reset-token reuse.
6. Add two-tenant negative tests for every customer resource and background job.
7. Test against a non-production environment and review the complete diff before any production deployment.

## Explicitly out of scope

- No registration or login endpoints are enabled by this document.
- No D1 schema migration or data mutation is performed.
- No email, AI provider, payment integration, or customer outreach is enabled.
- No production Worker or secret is changed.
- No claim is made that the product is ready for customer onboarding or paid subscriptions.
