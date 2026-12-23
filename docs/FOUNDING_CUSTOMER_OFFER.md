# Founding 100 annual launch offer

Status: **implemented in the Worker, admin panel, and billing API. Payments run through Polar Checkout with signature-verified webhooks. Migration `0011_scale_flow_launch.sql` replaces the legacy PayPal-only CHECK constraint on `founding_offer_payments` with `provider = 'polar'` (it must be applied before Polar payments can be stored).**

## Commercial offer

- Product: SCALEFLOW — Founding 100 annual access.
- Price: USD 149, one-time payment (`amount_minor = 14900`).
- Term: 365 days from the paid order timestamp.
- Renewal: none. No auto-renew. When access expires the workspace returns to its stored plan (Starter by default).
- Capacity: first 100 companies with confirmed completed payments. Public availability is derived only from persisted completed ledger rows.
- Entitlement: Agency-level monthly limits (10,000 prospects, 2,500 drafts, 500 reports, 5,000 AI runs) while Founding access is active.
- Payment provider: Polar (no PayPal, no PayPal.Me).

## Polar checkout and verification policy

1. A browser redirect, receipt screenshot, or submitted claim is **never** proof of payment.
2. As workspace owner, **Buy Now** calls `POST /api/billing/polar/checkout`. The server creates a Polar Checkout session for the USD 149.00 product, bound to the owner's organization (`external_customer_id`) and metadata (`organization_id`, `user_id`), and returns the Polar checkout URL.
3. After payment, Polar sends `order.paid` to `POST /api/webhooks/polar`. The webhook verifies the Standard Webhooks signature (`webhook-id`, `webhook-timestamp`, `webhook-signature`) with `POLAR_WEBHOOK_SECRET`, rejects timestamps older than 5 minutes, and deduplicates event ids in KV.
4. Only a paid order whose `total_amount` is 14900 USD cents and currency is USD activates access. The ledger row is created atomically with the lowest free seat 1–100, `verified_at`, `access_starts_at`, `access_expires_at = paid_at + 365 days`, and one paid invoice (`billing_invoices`).
5. If 100 completed seats exist, new checkouts/claims/activations fail with `offer_sold_out`.
6. `order.refunded` releases the seat: the payment row becomes `refunded`, the invoice is marked `void`, and the entitlement ends. The seat can be assigned to a later verified buyer. Historical rows keep their seat number for audit; a partial unique index reserves only active completed seats.
7. Manual path (fallback when automatic checkout is unavailable): owner submits `POST /api/billing/payments/claim` with `{ transactionId | orderId, paidAt? }`, creating a `review` row with no access. An operator with `ADMIN_API_KEY` matches the Polar order and calls `POST /api/admin/payments/:id/verify` with `{ confirmedInPolar: true, amountMatches: true, noAutoRenewAcknowledged: true }`. A claim never grants access on its own.
8. Every checkout creation, activation, claim, verification, release, and webhook is audited without exposing secret values or full transaction IDs in customer views.

## API surface

Public:

- `GET /api/billing/offer` — offer terms, availability from ledger rows, Polar billing status, verification note.

Authenticated (session + CSRF on unsafe methods):

- `GET /api/billing` — effective plan, entitlement, usage, offer, availability, workspace payments (transaction ID masked), invoices.
- `POST /api/billing/polar/checkout` (aliases: `/api/billing/checkout`, `/api/billing/polar/orders`) — owner only (`manage_billing`); rate limited 20/hour/workspace; returns Polar checkout URL.
- `POST /api/billing/payments/claim` — owner only; body `{ transactionId, paidAt? }` or `{ orderId }`; rate limited 10/hour/workspace; returns `accessGranted: false`.

Webhooks:

- `POST /api/webhooks/polar` — Standard Webhooks signature verified; handles `order.paid`, `order.refunded`, and paid `order.updated` / `checkout.updated`.

Admin (`ADMIN_API_KEY`):

- `GET /api/admin/payments`, `POST /api/admin/payments/:id/verify`, `POST /api/admin/payments/:id/release`.
- `POST /api/admin/polar/webhook` — register or update the Polar webhook endpoint (idempotent by URL); `GET /api/admin/polar/status` — readiness and token check.
- `PATCH /api/admin/organizations/:id/plan`, `GET /api/admin/dashboard`, `GET /api/admin/dashboard/export`.

## Schema

- `migrations/0005_founding_offer_payments.sql` — initial ledger and invoices (legacy provider CHECK `paypal`).
- `migrations/0011_scale_flow_launch.sql` — rebuilds `founding_offer_payments` with `provider = 'polar'`, copies existing rows unchanged, recreates indexes; adds discovery verification columns and `api_usage_events`.
- `billing_invoices` — paid/void invoices linked to organization and payment.
- `billing_events` — raw Polar webhook events per user.

## Tests

`tests/polar-checkout.test.js` covers env-derived billing status without secret leakage, checkout creation and workspace binding, product lookup, anonymous rejection, unconfigured state, webhook signature verification, amount mismatch rejection, activation, duplicate event idempotency, refund release, re-activation through `order.updated`, and admin webhook/status endpoints. `tests/founding-payments.test.js` covers the offer, manual claim/verify/release, seat reuse, sold-out closure, plan changes, and AI usage. `tests/founding-offer.test.js` and `tests/founding-payment-store.test.js` cover the pure rules and atomic store contract.
