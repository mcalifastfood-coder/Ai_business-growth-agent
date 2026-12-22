import { polarPaymentStatus } from "./polar-config.js";

/**
 * Product plan configuration. Monthly plan prices are reference prices:
 * self-serve monthly billing is not enabled, so no monthly charge is collected.
 * The live purchase path is the Founding 100 annual offer (one-time $149,
 * 365 days, first 100 verified companies, no auto-renew) with automatic
 * PayPal Checkout: the server creates and captures the order, and a seat is
 * granted only after PayPal confirms a verified USD 149.00 capture.
 */
export const PLAN_CATALOG = Object.freeze({
  starter: Object.freeze({
    key: "starter",
    name: "Starter",
    priceMonthlyUsd: 49,
    quotas: Object.freeze({ prospects: 250, campaignDrafts: 50, reports: 20, aiRuns: 100 })
  }),
  pro: Object.freeze({
    key: "pro",
    name: "Pro",
    priceMonthlyUsd: 99,
    quotas: Object.freeze({ prospects: 2500, campaignDrafts: 500, reports: 100, aiRuns: 1000 })
  }),
  agency: Object.freeze({
    key: "agency",
    name: "Agency",
    priceMonthlyUsd: 499,
    quotas: Object.freeze({ prospects: 10000, campaignDrafts: 2500, reports: 500, aiRuns: 5000 })
  })
});

export const DEFAULT_PLAN = "starter";

export const FOUNDING_OFFER = Object.freeze({
  code: "FOUNDING_100_ANNUAL",
  name: "Founding 100 annual access",
  priceUsd: 149,
  amountMinor: 14900,
  currency: "USD",
  accessDays: 365,
  capacity: 100,
  autoRenew: false,
  monthlySelfServe: false,
  paymentUrl: null,
  verification: "polar_webhook_signature",
  grantsPlan: "agency"
});

export function quotasForPlan(plan) {
  return (PLAN_CATALOG[plan] ?? PLAN_CATALOG[DEFAULT_PLAN]).quotas;
}

export function normalizePlan(plan) {
  return Object.hasOwn(PLAN_CATALOG, plan) ? plan : DEFAULT_PLAN;
}

export function publicPlanCatalog() {
  return Object.values(PLAN_CATALOG).map((plan) => ({
    key: plan.key,
    name: plan.name,
    priceMonthlyUsd: plan.priceMonthlyUsd,
    quotas: { ...plan.quotas }
  }));
}

export function publicFoundingOffer() {
  return {
    ...FOUNDING_OFFER,
    quotas: { ...PLAN_CATALOG[FOUNDING_OFFER.grantsPlan].quotas }
  };
}

/** Payment state for the Founding 100 offer, derived from the environment only. */
export function billingStatus(env = {}) {
  const payment = polarPaymentStatus(env);
  return {
    configured: true,
    status: payment.status,
    automaticPayments: payment.automaticCheckout,
    liveChargesEnabled: payment.liveChargesEnabled,
    monthlySelfServe: false,
    verification: FOUNDING_OFFER.verification,
    polar: {
      mode: payment.mode,
      apiBase: payment.apiBase,
      credentialsConfigured: payment.configured,
      webhookConfigured: payment.webhookConfigured
    },
    paypal: {
      mode: payment.mode,
      apiBase: payment.apiBase,
      credentialsConfigured: payment.configured,
      webhookConfigured: payment.webhookConfigured
    },
    message: "Founding 100 annual access: $149 one-time for 365 days, limited to the first 100 verified companies, with no auto-renew. " + payment.message + " Monthly Starter, Pro, and Agency prices are reference limits; monthly self-serve billing is not enabled."
  };
}
