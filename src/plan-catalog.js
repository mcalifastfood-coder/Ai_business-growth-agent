/**
 * Configurable default plan catalog. These values are product configuration,
 * not billing truth: billing is not configured and no payment is collected.
 * Server-side quota checks read this module only; client values are ignored.
 */
export const PLAN_CATALOG = Object.freeze({
  starter: Object.freeze({
    key: "starter",
    name: "Starter",
    priceMonthlyUsd: 49,
    quotas: Object.freeze({ prospects: 250, campaignDrafts: 50, reports: 20 })
  }),
  pro: Object.freeze({
    key: "pro",
    name: "Pro",
    priceMonthlyUsd: 99,
    quotas: Object.freeze({ prospects: 2500, campaignDrafts: 500, reports: 100 })
  }),
  agency: Object.freeze({
    key: "agency",
    name: "Agency",
    priceMonthlyUsd: 499,
    quotas: Object.freeze({ prospects: 10000, campaignDrafts: 2500, reports: 500 })
  })
});

export const DEFAULT_PLAN = "starter";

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

export function billingStatus() {
  return {
    configured: false,
    status: "billing_setup_required",
    liveChargesEnabled: false,
    message: "Billing is not configured. No payment method is collected and paid plans are not active. Plan limits shown are trial defaults."
  };
}
