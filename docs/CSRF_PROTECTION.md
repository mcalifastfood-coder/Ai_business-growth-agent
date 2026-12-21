# CSRF Protection Helper

`src/csrf-protection.js` provides a strict-origin plus double-submit-cookie decision helper.

- Generates a random 256-bit token using Web Crypto.
- Stores it in a host-only `__Host-csrf` cookie with `Secure` and `SameSite=Strict`; it is intentionally not HttpOnly so same-origin frontend code can copy it into a request header.
- For unsafe methods, requires exact origin equality and matching cookie/header tokens.
- Safe methods GET, HEAD, and OPTIONS do not require a token.
- Duplicate or malformed CSRF cookies fail closed.

Integration requirements:
- Call only after determining the canonical request origin from trusted deployment configuration.
- Do not derive `expectedOrigin` from an untrusted Host or forwarded header.
- Keep all state changes off safe methods.
- Continue to authenticate the session and authorize tenant membership independently.
- Consider Fetch Metadata checks and strict CORS policy as additional defense in depth.

This helper does not create routes, authenticate users, persist sessions, or change production settings.
