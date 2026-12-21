# Route security and MVP acceptance matrix

Status: **audit baseline; no customer routes are enabled**. This matrix describes the current Worker surface and the gates for adding routes later. It does not authorize production changes.

## Current Worker routes

| Route / surface | Current behavior | Identity / tenant guard | Required negative test | Release status |
|---|---|---|---|---|
| `GET /` | Public static product landing page | Not applicable; no customer data | Confirm response contains no account data or secrets | Public |
| `HEAD /` | Headers-only landing response | Not applicable | Confirm no body and no state change | Public |
| `GET /api/health` | Minimal service/binding status | Must expose no user, tenant, secret, or row data | Confirm response has no credentials, IDs, or customer data | Public, minimal |
| `HEAD /api/health` | Health metadata response | Must expose no user, tenant, secret, or row data | Confirm no body and no sensitive fields | Public, minimal |
| Other `/api/*` | JSON 404 | No identity required because no resource is exposed | Unknown path remains 404; unsupported methods remain rejected | Closed |
| Other paths | Static landing page fallback | No customer data | Confirm fallback cannot mutate state | Public |

## Required contract for every future protected route

Before a customer route is added, its implementation review must record:

1. **Method and path:** exact route and allowed HTTP methods.
2. **Identity source:** validated server-side session only; never a client-supplied user ID, email, role, plan, or quota.
3. **Tenant predicate:** every customer-owned SQL read and write is scoped to the authenticated owner.
4. **Parent ownership:** child records are verified against the same tenant and their parent resource.
5. **Abuse controls:** rate limits, input validation, bounded pagination, and safe error responses.
6. **Mutation protections:** CSRF and Origin validation for cookie-authenticated state changes; idempotency where retries can duplicate effects.
7. **Audit and privacy:** no passwords, tokens, session IDs, authorization headers, or unnecessary personal data in logs.
8. **Tests:** unauthenticated denial, invalid/expired/revoked session denial, User A versus User B denial, invalid parent denial, and method/path rejection.

## Route-specific launch gates

| Proposed capability | Must be true before enabling |
|---|---|
| Signup / login / logout | Reviewed password KDF, opaque revocable sessions, rate limits, generic errors, CSRF protections, and security tests |
| Email verification / password reset | Approved email provider, single-use expiring tokens stored as hashes, abuse limits, and delivery tests |
| Leads / campaigns / notes / activities / tasks | Non-null trusted owner, tenant-scoped SQL, parent ownership checks, D1 constraints, and two-tenant negative tests |
| AI enrichment | Explicit provider approval, server-side quotas, source/evidence capture, privacy review, and cost controls |
| Email sending / follow-up | Human approval, sender verification, suppression/unsubscribe, bounce handling, tenant limits, and send audit |
| Billing / subscriptions | Sandbox validation, signed webhook verification, idempotent event handling, server-side entitlements, cancellation/refund terms |
| Exports / deletion | Tenant-scoped export, verified deletion cascade/retention policy, and tests for cross-tenant denial |

## Current verified boundary

The current `src/index.js` is a static landing page plus a minimal health response and a 404 for other API paths. It accepts only GET and HEAD. It does not implement customer authentication, customer APIs, AI calls, email sending, or payment processing. The configured D1/KV bindings do not by themselves mean those capabilities are implemented.

**Release rule:** do not add or expose customer data routes until identity, tenant predicates, schema integrity, and negative tests are implemented and reviewed together. A passing static-route guard is a regression guard, not proof that a future authenticated application is secure.
