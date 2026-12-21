# Founding 100 annual launch offer

Status: **implemented in the Worker, admin panel, and billing API; migration `0005_founding_offer_payments.sql` has not been applied to the live D1 database yet.**

## Commercial offer

- Product: AI Business Growth Agent — Founding Company annual access.
- Price: USD 149, one-time payment (`amount_minor = 14900`).
- Term: 365 days from the verified payment timestamp.
- Renewal: none. No auto-renew. When access expires the workspace returns to its stored plan (Starter by default).
- Capacity: first 100 companies with merchant-verified, completed payments. Public availability is derived only from persisted completed ledger rows.
- Entitlement: Agency-level monthly limits (10,000 prospects, 2,500 drafts, 500 reports, 5,000 AI runs) while the Founding access is active.
- Payment URL: https://www.paypal.com/paypalme/Sellbird/149USD

## PayPal.Me limitation and verification policy

PayPal.Me is a fixed-amount request link. It does not provide signed webhooks or an automatic transaction lookup for this application. Therefore:

1. A browser redirect, receipt screenshot, or submitted claim is **never** proof of payment.
2. After paying, the workspace owner copies the PayPal transaction ID and submits it in Billing. This creates a ledger row with status `review`. It grants no plan, seat, or entitlement.
3. An authorized operator (`ADMIN_API_KEY`) opens the merchant PayPal account, matches the transaction ID, confirms the amount is USD 149.00, confirms the payment date, and then uses **Super Admin → Payments → Verify payment**. The API requires all three confirmations (`confirmedInPaypal`, `amountMatches`, `noAutoRenewAcknowledged`).
4. Verification promotes the row atomically in one conditional `UPDATE`: it assigns the lowest free seat 1–100, sets `verified_at`, `verified_by`, `access_starts_at = paid_at`, `access_expires_at = paid_at + 365 days`, and issues one paid invoice (`billing_invoices`).
5. If 100 completed seats exist, verification and new claims fail with `offer_sold_out`.
6. A verified refund, reversal, or dispute is recorded with **Release seat** (`status` = `refunded`, `reversed`, or `disputed`). The seat is released for another buyer, the invoice is marked `void`, and the entitlement ends. Historical rows keep their original seat number for audit; a partial unique index reserves only active completed seats.
7. Every claim, verification, and release writes an audit event without the full transaction ID.

This manual procedure is the documented safe verification path until a PayPal product with server-side event verification is approved and configured by the owner.

## API surface

Public:

- `GET /api/billing/offer` — offer terms, PayPal.Me URL, availability from ledger rows, verification note.

Authenticated (session + CSRF on unsafe methods):

- `GET /api/billing` — effective plan, entitlement, usage, offer, availability, workspace payments (transaction ID masked), invoices.
- `POST /api/billing/payments/claim` — owner only (`manage_billing`); body `{ paypalTransactionId, paidAt? }`; rate limited 10/hour/workspace; returns `accessGranted: false`.

Admin (`ADMIN_API_KEY`):

- `GET /api/admin/payments` — payments with workspace/owner, availability, paid invoice count.
- `POST /api/admin/payments/:id/verify` — manual verification; requires the three confirmations; optional `paidAt`, `note`.
- `POST /api/admin/payments/:id/release` — body `{ status, note? }`.
- `PATCH /api/admin/organizations/:id/plan` — change stored plan (reference/manual plan management).

## Schema

`migrations/0005_founding_offer_payments.sql` (additive):

- `founding_offer_payments` — provider, unique provider transaction ID, offer code, user, organization, amount/currency checks, status (`completed`, `refunded`, `reversed`, `disputed`, `review`), verification fields, paid/access timestamps, seat 1–100, and a CHECK that `completed` rows have verification, seat, and access timestamps.
- `uq_founding_offer_active_seat` — unique partial index on `seat_number` where `status = 'completed'`.
- `billing_invoices` — paid/void invoices linked to organization and payment.

The file was renamed from `0004_founding_offer_payments.sql` because `0004_application.sql` already exists and is applied live. See [OPERATIONS_AND_COSTS.md](OPERATIONS_AND_COSTS.md) for the manual verification runbook and deployment steps.

## Tests

`tests/founding-payments.test.js` covers the public offer, claim validation, duplicate protection, admin authorization, manual confirmation requirement, seat assignment, 365-day expiry, invoice creation, entitlement and quota changes, account-deletion protection, release and seat reuse, sold-out closure, plan changes, and admin AI usage. `tests/founding-offer.test.js` and `tests/founding-payment-store.test.js` cover the pure eligibility rules and atomic store contract.
