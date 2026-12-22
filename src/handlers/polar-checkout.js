import { ApiError, json } from "../http.js";
import { recordAudit } from "../audit.js";
import { getFoundingOfferAvailability } from "../founding-payment-store.js";
import { requireSession, requireAction, requireRole } from "../session-guard.js";
import { enforceRateLimit } from "../http.js";
import { billingStatus } from "../plan-catalog.js";
import { polarConfig } from "../polar-config.js";

const OFFER_AMOUNT_MINOR = 14900;
const OFFER_CURRENCY = "usd";

async function polarFetch(env, path, init = {}) {
  const cfg = polarConfig(env);
  if (!cfg.credentialsPresent) {
    throw new ApiError(503, "polar_not_configured", "Polar API credentials are not configured.");
  }
  let response;
  try {
    response = await fetch(`${cfg.base}${path}`, {
      ...init,
      headers: {
        "Authorization": `Bearer ${cfg.apiKey}`,
        "Polar-Version": "2026-10",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(init.headers || {})
      }
    });
  } catch {
    throw new ApiError(502, "polar_unreachable", "Polar could not be reached.");
  }
  return { response, cfg };
}

async function resolveProductId(env) {
  const cfg = polarConfig(env);
  if (cfg.productIdPresent) return cfg.productId;
  const { response } = await polarFetch(env, "/v1/products/", { method: "GET" });
  if (!response.ok) {
    throw new ApiError(502, "polar_product_lookup_failed", "Polar product lookup failed.");
  }
  const data = await response.json().catch(() => null);
  const items = Array.isArray(data?.items) ? data.items : (Array.isArray(data?.data) ? data.data : (Array.isArray(data) ? data : []));
  if (!items.length) {
    throw new ApiError(502, "polar_product_not_found", "No Polar product is configured.");
  }
  // Prefer a product whose name mentions Founding 100 / 149.
  const match = items.find((p) => /founding/i.test(String(p?.name || "")) || /149/.test(String(p?.name || "")));
  const chosen = match || items[0];
  if (!chosen || typeof chosen.id !== "string") {
    throw new ApiError(502, "polar_product_not_found", "No Polar product is configured.");
  }
  return chosen.id;
}

export async function handlePolarCheckoutCreate(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "manage_billing");
  requireRole(auth, ["owner"]);
  const orgId = auth.principal.tenantId;
  const userId = auth.principal.userId;

  await enforceRateLimit(env, { bucket: "polar_checkout_create_org", key: orgId, limit: 20, windowSeconds: 3600 });

  const billing = billingStatus(env);
  if (!billing.automaticPayments) {
    throw new ApiError(503, "polar_not_configured", "Automatic Polar checkout is not configured on this deployment.");
  }

  const availability = await getFoundingOfferAvailability(env.DB);
  if (availability && availability.soldOut) {
    throw new ApiError(409, "offer_sold_out", "All 100 Founding seats are taken. No new checkout can be created.");
  }

  const productId = await resolveProductId(env);
  const origin = new URL(request.url).origin;

  const { response } = await polarFetch(env, "/v1/checkouts/", {
    method: "POST",
    body: JSON.stringify({
      products: [productId],
      external_customer_id: orgId,
      success_url: `${origin}/app?checkout_id={CHECKOUT_ID}`,
      metadata: { organization_id: orgId, user_id: userId }
    })
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new ApiError(502, "polar_checkout_create_failed", `Polar checkout creation failed: ${detail.slice(0, 200)}`);
  }

  const data = await response.json().catch(() => null);
  if (!data || typeof data.id !== "string") {
    throw new ApiError(502, "polar_checkout_create_failed", "Polar checkout creation failed.");
  }

  const url = typeof data.url === "string" ? data.url : null;

  try {
    await recordAudit(env.DB, {
      organizationId: orgId,
      actorUserId: userId,
      action: "billing.polar_checkout_created",
      resourceType: "polar_checkout",
      resourceId: data.id,
      metadata: { amountMinor: OFFER_AMOUNT_MINOR, currency: OFFER_CURRENCY, productId }
    });
  } catch {
    // Audit failures must not block checkout creation.
  }

  return json({
    ok: true,
    checkoutId: data.id,
    id: data.id,
    url,
    checkoutUrl: url,
    approvalUrl: url,
    amount: "149.00",
    amountMinor: OFFER_AMOUNT_MINOR,
    currency: "USD",
    mode: billing.polar?.mode ?? billing.paypal?.mode
  }, 201);
}

// Aliases for compatibility with different naming.
export const handlePolarOrderCreate = handlePolarCheckoutCreate;
export const handleCheckoutCreate = handlePolarCheckoutCreate;