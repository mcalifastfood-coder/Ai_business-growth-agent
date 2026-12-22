export const POLAR_PRODUCTION_BASE = "https://api.polar.sh";
export const POLAR_SANDBOX_BASE = "https://sandbox-api.polar.sh";
export const POLAR_WEBHOOK_PATH = "/api/webhooks/polar";
export const POLAR_API_VERSION = "2026-10";

function envString(value) {
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

export function polarApiBase(env = {}) {
  const explicit = envString(env?.POLAR_API_BASE || env?.POLAR_SERVER_URL || env?.POLAR_BASE_URL);
  if (explicit) return explicit.replace(/\/+$/, "");
  const environment = envString(env?.POLAR_ENVIRONMENT).toLowerCase();
  if (environment === "sandbox") return POLAR_SANDBOX_BASE;
  if (environment === "production") return POLAR_PRODUCTION_BASE;
  return POLAR_PRODUCTION_BASE;
}

export function polarConfig(env = {}) {
  const base = polarApiBase(env);
  const mode = base === POLAR_PRODUCTION_BASE
    ? "live"
    : (base === POLAR_SANDBOX_BASE || /sandbox/i.test(base) ? "sandbox" : "custom");
  const apiKey = envString(env?.POLAR_API_KEY || env?.POLAR_ACCESS_TOKEN || env?.POLAR_TOKEN);
  const webhookSecret = envString(env?.POLAR_WEBHOOK_SECRET || env?.POLAR_WEBHOOK_SIGNING_SECRET);
  const productId = envString(env?.POLAR_PRODUCT_ID || env?.POLAR_PRODUCT);
  return {
    base,
    mode,
    apiKey,
    credentialsPresent: Boolean(apiKey),
    webhookSecret,
    webhookSecretPresent: Boolean(webhookSecret),
    productId,
    productIdPresent: Boolean(productId),
    liveReady: Boolean(apiKey && webhookSecret && mode === "live")
  };
}

export function polarPaymentStatus(env = {}) {
  const cfg = polarConfig(env);
  let status;
  let automaticCheckout = true;
  let liveChargesEnabled = false;
  let message;
  if (!cfg.credentialsPresent) {
    status = "polar_not_configured";
    automaticCheckout = false;
    message = "Polar API credentials are not configured, so automatic checkout is not available.";
  } else if (cfg.mode === "sandbox") {
    status = "polar_sandbox_automatic";
    message = "Polar Sandbox automatic checkout is active. No live charge can be made with this configuration.";
  } else if (cfg.mode !== "live") {
    status = "polar_custom_endpoint";
    message = "Polar uses a custom API base, so live charges stay off until the live endpoint is confirmed.";
  } else if (!cfg.webhookSecretPresent) {
    status = "polar_live_webhook_pending";
    message = "Polar Live credentials are configured, but the webhook secret is missing, so live automatic activation stays off.";
  } else {
    status = "polar_live_automatic";
    liveChargesEnabled = true;
    message = "Polar Live automatic checkout is active. Checkouts are created server-side, and a verified Polar order.paid webhook activates the seat automatically.";
  }
  return {
    status,
    configured: cfg.credentialsPresent,
    provider: "polar",
    mode: cfg.mode,
    apiBase: cfg.base,
    automaticCheckout,
    liveChargesEnabled,
    webhookConfigured: cfg.webhookSecretPresent,
    verification: "polar_webhook_signature",
    message
  };
}