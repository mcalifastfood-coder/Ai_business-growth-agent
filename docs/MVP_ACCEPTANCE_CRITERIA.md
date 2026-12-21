# MVP acceptance criteria and launch gates

Status: planning artifact only. Nothing in this document enables registration, data APIs, email, AI usage, billing, or production deployment.

## Customer journey

1. A visitor understands the product, intended audience, limitations, and privacy approach from the public site.
2. A visitor can create an account only after email verification and abuse protections are active.
3. A signed-in customer can configure a business profile and target market.
4. The customer can add/import business prospects from permitted sources and see the source and collection date.
5. The customer can review AI-assisted summaries and draft outreach; drafts are not sent automatically.
6. The customer can approve a message, see recipient/suppression checks, and initiate a compliant send only after explicit action.
7. The customer can track replies, tasks, and campaign outcomes within their own workspace.
8. The customer can see plan limits, usage, billing status, cancellation, and data export/deletion options.

## MVP release gates

### Gate A — Identity and tenant boundaries
- [ ] Password storage uses a reviewed password-specific KDF available in the Workers runtime, with measured parameters.
- [ ] `src/authenticated-context.js` is only a post-verification context adapter; it does not authenticate requests or verify sessions.
- [ ] Email verification and single-use password reset are implemented and tested.
- [ ] Sessions are opaque, high entropy, server-revocable, expiring, and stored as hashes.
- [ ] A dedicated session-signing or opaque-token verification design is implemented; `ADMIN_API_KEY` is never reused for customer sessions.
- [ ] Cookies are Secure, HttpOnly, SameSite, host-only; CSRF defenses protect state-changing requests.
- [ ] Every protected handler resolves the owner from the validated session, never from request JSON or query parameters.
- [ ] Two-user negative tests cover every read, write, update, delete, count, export, and background operation.
- [ ] No customer route is enabled until all checks pass.

### Gate B — Data integrity
- [ ] Production D1 backup and restore procedure are verified.
- [ ] Existing rows are audited for missing or invalid owners.
- [ ] A reviewed migration enforces non-null ownership for customer-owned rows without guessing owners.
- [ ] Foreign-key/parent ownership rules are tested for notes, activities, and tasks.
- [ ] Usage counters are updated atomically and cannot be set by the browser.

### Gate C — Product workflow
- [ ] Business profile and target-customer setup work end-to-end.
- [ ] Lead records include source, collection timestamp, and a way to correct or delete them.
- [ ] AI summaries distinguish observed facts from inferred needs and link to evidence where available.
- [ ] Outreach remains draft-only until a human approves each campaign/send.
- [ ] Unsubscribe, suppression, bounce handling, sender identity, and tenant-specific limits are enforced.
- [ ] Data export and account deletion are tested.

### Gate D — Billing and operations
- [ ] Plans and quotas are enforced server-side.
- [ ] Checkout uses provider sandbox first; webhook signatures are verified and event IDs deduplicated.
- [ ] Subscription status is reconciled from trusted provider events, not browser redirects.
- [ ] Logs exclude secrets, session identifiers, and unnecessary personal data.
- [ ] Rate limits, abuse alerts, error monitoring, backup and restore are verified.
- [ ] Production deployment has an explicit approval and rollback plan.

## Commercial assumptions — not yet activated

Potential starting price points to validate with customers:
- Starter: $49/month
- Pro: $99/month
- Agency: $499/month

These are hypotheses, not active offers or guaranteed revenue. Do not display a purchase button or collect payment until billing, support, refund/cancellation terms, and plan entitlements are implemented and reviewed.

## Current verified product state

- Public landing page and health endpoint exist.
- D1 and KV bindings are configured.
- Customer authentication and tenant-scoped APIs are not implemented. The new authenticated-context helper only validates the shape/consistency of identity and membership already verified by trusted middleware.
- AI, email delivery, and payments are not configured.
- This repository branch is not deployed to production.
