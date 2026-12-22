/**
 * PayPal configuration derived only from Worker environment bindings.
 * No secret value is ever returned from these helpers; callers only learn
 * whether each credential is present, which API base is configured, and
 * whether the deployment is ready for live automatic charges.
 */
export const PAYPAL_LIVE_BASE = "https://api-m.paypal.com";
export const PAYPAL_SANDBOX_BASE = "https://api-m.sandbox.paypal.com";
export const PAYPAL_WEBHOOK_PATH = "/api/webhooks/paypal";
export const PAYPAL_WEBHOOK_EVENTS = Object.freeze([
  "PAYMENT.CAPTURE.COMPLETED",
  "PAYMENT.CAPTURE.DENIED",
  "PAYMENT.CAPTURE.REFUNDED",
  "PAYMENT.CAPTURE.REVERSED"
]);

function envString(value) {
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

export function paypalConfig(env = {}) {
  const configuredBase = envString(env?.PAYPAL_API_BASE).replace(/\/+$/, "");
  const base = configuredBase || PAYPAL_LIVE_BASE;
  const mode = base === PAYPAL_LIVE_BASE
    ? "live"
    : (base === PAYPAL_SANDBOX_BASE || /sandbox/i.test(base) ? "sandbox" : "custom");
  const credentialsPresent = Boolean(envString(env?.PAYPAL_CLIENT_ID) && envString(env?.PAYPAL_CLIENT_SECRET));
  const webhookIdPresent = Boolean(envString(env?.PAYPAL_WEBHOOK_ID));
  return {
    base,
    baseExplicit: Boolean(configuredBase),
    mode,
    credentialsPresent,
    webhookIdPresent,
    liveReady: credentialsPresent && webhookIdPresent && mode === "live"
  };
}

/** Honest, non-secret automatic payment status for health, offer, and billing views. */
export function paypalPaymentStatus(env = {}) {
  const cfg = paypalConfig(env);
  let status;
  let automaticCheckout = true;
  let liveChargesEnabled = false;
  let message;

  if (!cfg.credentialsPresent) {
    status = "paypal_not_configured";
    automaticCheckout = false;
    message = "PayPal API credentials are not configured, so automatic checkout is not available.";
  } else if (cfg.mode === "sandbox") {
    status = "paypal_sandbox_automatic";
    message = "PayPal Sandbox automatic checkout is active. No live charge can be made with this configuration.";
  } else if (cfg.mode !== "live") {
    status = "paypal_custom_endpoint";
    message = "PayPal uses a custom API base, so live charges stay off until the live endpoint is confirmed.";
  } else if (!cfg.webhookIdPresent) {
    status = "paypal_live_webhook_pending";
    message = "PayPal Live credentials are configured, but the live webhook ID is missing, so live automatic activation stays off.";
  } else {
    status = "paypal_live_automatic";
    liveChargesEnabled = true;
    message = "PayPal Live automatic checkout is active. Orders are created and captured server-side, and a verified PayPal capture activates the seat automatically.";
  }

  return {
    status,
    configured: cfg.credentialsPresent,
    provider: "paypal",
    mode: cfg.mode,
    apiBase: cfg.base,
    automaticCheckout,
    liveChargesEnabled,
    webhookConfigured: cfg.webhookIdPresent,
    verification: "paypal_api_capture_webhook",
    message
  };
}
