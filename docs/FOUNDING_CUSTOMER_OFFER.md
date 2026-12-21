# Founding 100 annual launch offer

Status: **decision helper and tests only; not a live checkout or entitlement system**.

## Commercial offer

- Product: AI Business Growth Agent — Founding Company annual access.
- Price: USD 149, one-time payment.
- Capacity: first 100 companies with verified, completed payments.
- Term: 365 days from the confirmed payment timestamp.
- Renewal: none; any renewal requires a separate customer purchase and clear notice.
- Payment URL supplied by the owner: https://www.paypal.com/paypalme/Sellbird/149USD

## Counting rules

A seat may count only when a trusted server-side reconciliation process has verified the provider transaction and stored a completed payment record with the exact offer code, USD currency, and 14,900 minor units. Pending, denied, reversed, refunded, malformed, unverified, and duplicate transaction records must not consume a seat.

The public remaining-seat number must be derived from authoritative persisted records. Never use a browser counter, client-submitted payment status, a return URL, or a screenshot as proof of payment.

## Required production implementation

1. Choose an approved PayPal product/API path that provides reliable transaction identifiers and event verification for this seller account.
2. Reconcile PayPal transaction details server-side; verify event authenticity and fetch the transaction from PayPal where supported.
3. Add a D1 payment ledger with unique provider transaction ID, offer code, amount, currency, status, verified timestamp, and customer/workspace association.
4. Assign the seat in one atomic D1 transaction or conditional write so concurrent buyers cannot exceed 100.
5. Process webhook retries idempotently; record refunds, reversals, disputes, and manual review states.
6. Grant the 365-day entitlement only after the atomic assignment succeeds.
7. Expose a read-only public availability endpoint that reports remaining seats from the ledger.
8. Add audit logs, privacy notice, refund/support terms, and tests for race conditions and webhook replay.
9. Keep the offer closed when 100 valid seats are assigned.

## Important PayPal.Me limitation

PayPal.Me is a fixed-amount request link, not a verified webhook integration for this application. It may be used as the manual payment destination during early access, but the application must not automatically grant access from a browser redirect. Until a supported server-side verification workflow is configured, an authorized operator must reconcile each payment against the PayPal account and record it through a protected admin workflow.

## Safety

- No production D1 migration or Worker deployment is performed by this change.
- No PayPal transaction is created, captured, or refunded.
- No email or outreach is sent.
- Never store PayPal credentials or API secrets in source control.
- A 100-seat cap requires atomic persistence; the pure helper in this branch is not sufficient by itself to prevent concurrent overselling.


## D1 ledger implementation (branch-only)

An additive migration `0004_founding_offer_payments.sql` and a D1 store helper define the persistence contract. The store helper accepts only a server-verified completed PayPal transaction, validates the exact USD 149 offer, and assigns the lowest free seat from 1–100 in one INSERT statement. Unique provider transaction IDs and a partial unique index on currently completed seat assignments defend against duplicate writes. A verified refund/reversal can release a seat for resale while the historical payment row retains its original seat number for audit. Availability is derived from completed verified ledger rows.

**Not production-connected:** this helper is not called by an HTTP route, does not verify PayPal credentials/events itself, and has not been applied to the live D1 database. A trusted PayPal reconciliation/webhook or authorized manual verification workflow, authenticated customer identity, route authorization, real D1 integration tests, and explicit deployment approval remain required.
