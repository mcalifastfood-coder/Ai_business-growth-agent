# Email Acceptance Criteria for Outreach

Only addresses that meet all conditions below may be sent an outreach email.

1. The address must be publicly published on the company website or public business data (no invented or guessed addresses).
2. The address must be independently verified as `valid` by the configured verifier (ZeroBounce/EmailVerify.io). Addresses marked `unknown`, `risky`, `invalid`, or `catch-all` are excluded.
3. The prospect must not be suppressed (no opt-out, bounce, or complaint recorded).
4. The prospect must have `contact_permitted = 1`.
5. The recipient must pass the daily global limit (100/day) and per-domain spacing rules.
6. Test/E2E workspaces are never included in production sending.

Addresses that are only published but not verified remain as review-only drafts.