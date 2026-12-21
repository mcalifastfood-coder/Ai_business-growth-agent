import { normalizePlan } from "./plan-catalog.js";

/**
 * Resolve the effective plan for an organization. A verified, completed,
 * unexpired Founding 100 payment grants Agency-level limits for 365 days from
 * the verified payment time. No auto-renew: after expiry the workspace falls
 * back to its stored plan (default Starter).
 */
export async function resolveEffectivePlan(db, organizationId, now = new Date()) {
  const org = await db.prepare("SELECT id, plan FROM organizations WHERE id = ? LIMIT 1").bind(organizationId).first();
  if (!org) return { plan: "starter", source: "default", entitlement: null };
  const nowIso = now.toISOString();
  let active = null;
  try {
    active = await db.prepare(
      "SELECT id, seat_number, paid_at, access_starts_at, access_expires_at FROM founding_offer_payments WHERE organization_id = ? AND status = 'completed' AND access_starts_at <= ? AND access_expires_at > ? ORDER BY access_expires_at DESC LIMIT 1"
    ).bind(organizationId, nowIso, nowIso).first();
  } catch {
    active = null;
  }
  if (active) {
    return {
      plan: "agency",
      source: "founding_100",
      entitlement: {
        offerCode: "FOUNDING_100_ANNUAL",
        paymentId: active.id,
        seatNumber: Number(active.seat_number),
        paidAt: active.paid_at,
        accessStartsAt: active.access_starts_at,
        accessExpiresAt: active.access_expires_at,
        autoRenew: false
      }
    };
  }
  return { plan: normalizePlan(org.plan), source: "plan", entitlement: null };
}
