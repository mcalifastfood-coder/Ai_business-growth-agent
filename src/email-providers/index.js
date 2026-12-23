import { resendProvider } from "./resend.js";
import { sesProvider } from "./ses.js";
import { mailgunProvider } from "./mailgun.js";
import { postmarkProvider } from "./postmark.js";
import { serversmtpProvider } from "./serversmtp.js";

export const PROVIDERS = [resendProvider, sesProvider, mailgunProvider, postmarkProvider, serversmtpProvider];

export function listProviderIds() {
  return PROVIDERS.map((p) => p.id);
}

export function getProvider(id) {
  return PROVIDERS.find((p) => p.id === id) || null;
}

export function configuredProviders(env) {
  return PROVIDERS.filter((p) => {
    try { return Boolean(p.isConfigured(env)); } catch { return false; }
  });
}

export function providerStatus(env) {
  return PROVIDERS.map((p) => ({
    id: p.id,
    name: p.name,
    supports: p.supports,
    configured: (function () { try { return Boolean(p.isConfigured(env)); } catch { return false; } })()
  }));
}

/**
 * Choose a provider for a given message type. Prefers Postmark for
 * transactional messages when configured. Never selects an unconfigured
 * provider. Does not fall back to a different provider to bypass blocks.
 */
export function chooseProvider(env, { messageType = "transactional", preferred } = {}) {
  if (preferred) {
    const p = getProvider(preferred);
    if (p && p.isConfigured(env)) return p;
  }
  const configured = configuredProviders(env);
  if (configured.length === 0) return null;
  if (messageType === "transactional") {
    const postmark = configured.find((p) => p.id === "postmark");
    if (postmark) return postmark;
  }
  // Resend is the default primary provider for campaigns/followups.
  const resend = configured.find((p) => p.id === "resend");
  if (resend) return resend;
  return configured[0];
}

export async function sendViaProvider(env, providerId, message) {
  const p = getProvider(providerId);
  if (!p) return { delivered: false, messageId: null, reason: "unknown_provider" };
  if (!p.isConfigured(env)) return { delivered: false, messageId: null, reason: "provider_not_configured" };
  return p.send(env, message);
}

export async function verifyProviderWebhook(providerId, env, request, rawBody) {
  const p = getProvider(providerId);
  if (!p) return { ok: false, scheme: "none" };
  return p.verifyWebhook(env, request, rawBody);
}

export function parseProviderWebhookEvent(providerId, payload) {
  const p = getProvider(providerId);
  if (!p) return null;
  return p.parseWebhookEvent(payload);
}

export default {
  PROVIDERS,
  listProviderIds,
  getProvider,
  configuredProviders,
  providerStatus,
  chooseProvider,
  sendViaProvider,
  verifyProviderWebhook,
  parseProviderWebhookEvent
};
