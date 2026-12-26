import { resendProvider } from "./resend.js";
import { sesProvider } from "./ses.js";
import { mailgunProvider } from "./mailgun.js";
import { postmarkProvider } from "./postmark.js";
import { serversmtpProvider } from "./serversmtp.js";
import { mailersendProvider } from "./mailersend.js";

export const PROVIDERS = [resendProvider, sesProvider, mailgunProvider, postmarkProvider, serversmtpProvider, mailersendProvider];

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
  const envPreferred = preferred || env?.EMAIL_PROVIDER;
  if (envPreferred) {
    const p = getProvider(envPreferred);
    if (p && p.isConfigured(env)) return p;
  }
  const configured = configuredProviders(env);
  if (configured.length === 0) return null;
  // TurboSMTP is the only sending provider for ScaleFlow.
  const serversmtp = configured.find((p) => p.id === "serversmtp");
  if (serversmtp) return serversmtp;
  if (messageType === "transactional") {
    const postmark = configured.find((p) => p.id === "postmark");
    if (postmark) return postmark;
  }
  return configured[0];
}

export async function sendViaProvider(env, providerId, message) {
  const p = getProvider(providerId);
  if (!p) return { delivered: false, messageId: null, reason: "unknown_provider" };
  if (!p.isConfigured(env)) return { delivered: false, messageId: null, reason: "provider_not_configured" };
  return p.send(env, message);
}

const PROVIDER_CHECK_ENDPOINTS = {
  resend: "https://api.resend.com/domains",
  mailersend: "https://api.mailersend.com/v1/domains",
  serversmtp: "https://pro.api.serversmtp.com/api/v2/user/info",
  mailgun: "https://api.mailgun.net/v3/domains",
  postmark: "https://api.postmarkapp.com/server",
  ses: null
};

/**
 * Real, safe connectivity check for a provider. Returns { ok, provider, status,
 * error } without revealing secrets. Uses a lightweight authenticated GET.
 */
export async function checkProviderConnection(env, providerId) {
  const p = getProvider(providerId);
  if (!p) return { ok: false, provider: providerId, status: "unknown_provider", error: "unknown_provider" };
  if (!p.isConfigured(env)) return { ok: false, provider: providerId, status: "not_configured", error: "not_configured" };
  const url = PROVIDER_CHECK_ENDPOINTS[providerId];
  if (providerId === "ses") {
    // SES requires signed requests; treat configured as unverified (no secret leak).
    return { ok: true, provider: providerId, status: "configured_unverified", error: null };
  }
  if (!url) return { ok: false, provider: providerId, status: "no_check_endpoint", error: "no_check_endpoint" };
  try {
    const headers = {};
    if (providerId === "resend") headers.authorization = `Bearer ${env.EMAIL_API_KEY}`;
    else if (providerId === "mailersend") headers.authorization = `Bearer ${env.MAILERSEND_API_KEY}`;
    else if (providerId === "serversmtp") { headers.consumerKey = env.SERVERSMTP_API_KEY; headers.consumerSecret = env.SERVERSMTP_CONSUMER_SECRET; }
    else if (providerId === "mailgun") headers.authorization = `Basic ${btoa(`api:${env.MAILGUN_API_KEY}`)}`;
    else if (providerId === "postmark") headers["X-Postmark-Server-Token"] = env.POSTMARK_SERVER_TOKEN || env.POSTMARK_API_TOKEN;
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(url, { method: "GET", headers, signal: controller.signal });
    clearTimeout(t);
    if (res.ok) return { ok: true, provider: providerId, status: "connected", error: null };
    return { ok: false, provider: providerId, status: `http_${res.status}`, error: `http_${res.status}` };
  } catch (err) {
    return { ok: false, provider: providerId, status: "unreachable", error: String(err?.message || err).slice(0, 200) };
  }
}

export async function verifyProviderConnection(env, providerId) {
  return checkProviderConnection(env, providerId);
}

export async function testProviderConnection(env, providerId) {
  return checkProviderConnection(env, providerId);
}

export function providerConnectionStatus(env, providerId) {
  return { provider: providerId, configured: getProvider(providerId)?.isConfigured(env) ?? false };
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
  parseProviderWebhookEvent,
  checkProviderConnection,
  verifyProviderConnection,
  testProviderConnection,
  providerConnectionStatus
};
