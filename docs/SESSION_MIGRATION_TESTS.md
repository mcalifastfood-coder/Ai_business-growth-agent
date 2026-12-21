# Session Migration Contract Tests

The tests assert that the proposed `auth_sessions` migration is additive, idempotent, non-destructive, stores only a unique session digest, links sessions to users, and has an index for active-session lookups.

These are static migration contract tests; they do not apply SQL to any D1 database or prove runtime foreign-key settings.
