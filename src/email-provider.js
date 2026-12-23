/**
 * Email provider abstraction. Delivery stays disabled unless the platform
 * operator explicitly configures an approved provider. No provider is enabled
 * by default, and no outbound email is sent in tests or production without it.
 */
export * from "./email-providers/index.js";

export function emailDeliveryStatus(env) {
  const provider = env?.EMAIL_PROVIDER;
  if (provider === "resend" && typeof env.EMAIL_API_KEY === "string" && env.EMAIL_API_KEY && typeof env.EMAIL_FROM === "string" && env.EMAIL_FROM) {
    return { configured: true, provider: "resend" };
  }
  if (provider === "serversmtp" && typeof env.SERVERSMTP_API_KEY === "string" && env.SERVERSMTP_API_KEY && typeof env.SERVERSMTP_CONSUMER_SECRET === "string" && env.SERVERSMTP_CONSUMER_SECRET && (typeof env.SERVERSMTP_FROM === "string" && env.SERVERSMTP_FROM || typeof env.EMAIL_FROM === "string" && env.EMAIL_FROM)) {
    return { configured: true, provider: "serversmtp" };
  }
  if (provider === "capture" && Array.isArray(env.EMAIL_CAPTURE)) {
    return { configured: true, provider: "capture" };
  }
  return { configured: false, provider: null };
}

/**
 * Deliver one transactional account email (verification or password reset).
 * Returns { delivered, reason }. Never throws with secret or token details.
 */
export async function deliverAccountEmail(env, { to, subject, text, html }) {
  const status = emailDeliveryStatus(env);
  if (!status.configured) {
    return { delivered: false, reason: "email_not_configured" };
  }
  if (status.provider === "capture") {
    // Test-only in-memory capture. Requires an explicit Array on env.
    env.EMAIL_CAPTURE.push({ to, subject, text, html: html ?? null });
    return { delivered: true, reason: "captured" };
  }
  if (status.provider === "resend") {
    try {
      const payload = { from: env.EMAIL_FROM, to: [to], subject, text };
      if (html) payload.html = html;
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          authorization: `Bearer ${env.EMAIL_API_KEY}`,
          "content-type": "application/json"
        },
        body: JSON.stringify(payload)
      });
      if (!response.ok) return { delivered: false, reason: "provider_error" };
      return { delivered: true, reason: "sent" };
    } catch {
      return { delivered: false, reason: "provider_unreachable" };
    }
  }
  if (status.provider === "serversmtp") {
    try {
      const payload = { from: env.SERVERSMTP_FROM || env.EMAIL_FROM, to, subject, content: text };
      if (html) payload.html_content = html;
      const response = await fetch("https://api.turbo-smtp.com/api/v2/mail/send", {
        method: "POST",
        headers: {
          consumerKey: env.SERVERSMTP_API_KEY,
          consumerSecret: env.SERVERSMTP_CONSUMER_SECRET,
          "content-type": "application/json"
        },
        body: JSON.stringify(payload)
      });
      if (!response.ok) {
        let detail = "";
        try { detail = (await response.text()).slice(0, 200); } catch { /* ignore */ }
        return { delivered: false, reason: `provider_error_${response.status}: ${detail}` };
      }
      return { delivered: true, reason: "sent" };
    } catch {
      return { delivered: false, reason: "provider_unreachable" };
    }
  }
  return { delivered: false, reason: "email_not_configured" };
}
