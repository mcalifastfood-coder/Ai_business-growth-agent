# D1 Session Store (Migration Draft)

This change adds an additive `auth_sessions` table and a D1 repository helper.

- Only a SHA-256 digest of the random session ID is stored.
- Reads are scoped by both user ID and session digest, and require a non-revoked, unexpired row.
- Revocation updates only the matching user's session.
- The caller must persist the session before issuing its signed cookie.
- The signed token must still be checked with `verifySessionToken`; database presence alone is not authentication.

Release gates:
1. Review and back up the target D1 database.
2. Apply the migration only after explicit approval.
3. Add session rotation and revoke-all-on-password-reset behavior.
4. Wire the repository into trusted middleware; do not trust user IDs from request input.
5. Test concurrent login/logout and two-user isolation against a non-production D1 database.

No migration was applied and no production database was modified.
