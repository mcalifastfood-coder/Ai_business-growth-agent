/**
 * Email provider abstraction. Delivery stays disabled unless the platform
 * operator explicitly configures an approved provider. No provider is enabled
 * by default, and no outbound email is sent in tests or production without it.
 */
export * from "./email-providers/index.js";

function pick(value) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function emailDeliveryStatus(env) {
  const provider = env?.EMAIL_PROVIDER;

  // Capture (test-only) is always allowed when explicitly configured.
  if (provider === "capture" && Array.isArray(env?.EMAIL_CAPTURE)) {
    return { configured: true, provider: "capture" };
  }
  if (Array.isArray(env?.EMAIL_CAPTURE) && !provider) {
    return { configured: true, provider: "capture" };
  }

  // Explicit provider selection.
  if (provider === "resend" && pick(env?.EMAIL_API_KEY) && pick(env?.EMAIL_FROM)) {
    return { configured: true, provider: "resend" };
  }
  if (provider === "serversmtp" && pick(env?.SERVERSMTP_API_KEY) && pick(env?.SERVERSMTP_CONSUMER_SECRET) && (pick(env?.SERVERSMTP_FROM) || pick(env?.EMAIL_FROM))) {
    return { configured: true, provider: "serversmtp" };
  }
  if (provider === "mailersend" && pick(env?.MAILERSEND_API_KEY) && (pick(env?.MAILERSEND_FROM) || pick(env?.EMAIL_FROM))) {
    return { configured: true, provider: "mailersend" };
  }
  if (provider === "ses" && pick(env?.AWS_ACCESS_KEY_ID) && pick(env?.AWS_SECRET_ACCESS_KEY) && pick(env?.EMAIL_FROM)) {
    return { configured: true, provider: "ses" };
  }
  if (provider === "mailgun" && pick(env?.MAILGUN_API_KEY) && pick(env?.EMAIL_FROM)) {
    return { configured: true, provider: "mailgun" };
  }
  if (provider === "postmark" && (pick(env?.POSTMARK_SERVER_TOKEN) || pick(env?.POSTMARK_API_TOKEN)) && pick(env?.EMAIL_FROM)) {
    return { configured: true, provider: "postmark" };
  }

  // Infer from available credentials when no explicit provider is set (or it is
  // not fully configured). This keeps health reporting accurate for multi-provider
  // setups such as MailerSend-only deployments.
  if (pick(env?.MAILERSEND_API_KEY) && (pick(env?.MAILERSEND_FROM) || pick(env?.EMAIL_FROM))) {
    return { configured: true, provider: "mailersend" };
  }
  if (pick(env?.SERVERSMTP_API_KEY) && pick(env?.SERVERSMTP_CONSUMER_SECRET) && (pick(env?.SERVERSMTP_FROM) || pick(env?.EMAIL_FROM))) {
    return { configured: true, provider: "serversmtp" };
  }
  if (pick(env?.EMAIL_API_KEY) && pick(env?.EMAIL_FROM)) {
    return { configured: true, provider: "resend" };
  }
  if (pick(env?.AWS_ACCESS_KEY_ID) && pick(env?.AWS_SECRET_ACCESS_KEY) && pick(env?.EMAIL_FROM)) {
    return { configured: true, provider: "ses" };
  }
  if (pick(env?.MAILGUN_API_KEY) && pick(env?.EMAIL_FROM)) {
    return { configured: true, provider: "mailgun" };
  }
  if ((pick(env?.POSTMARK_SERVER_TOKEN) || pick(env?.POSTMARK_API_TOKEN)) && pick(env?.EMAIL_FROM)) {
    return { configured: true, provider: "postmark" };
  }

  return { configured: false, provider: provider || null };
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
    if (!Array.isArray(env.EMAIL_CAPTURE)) {
      return { delivered: false, reason: "capture_unavailable" };
    }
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
      const from = env.SERVERSMTP_FROM || env.EMAIL_FROM;
      const payload = { from, to, subject, content: text };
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
  if (status.provider === "mailersend") {
    try {
      const from = env.MAILERSEND_FROM || env.EMAIL_FROM;
      const payload = { from: { email: from }, to: [{ email: to }], subject };
      if (text) payload.text = text;
      if (html) payload.html = html;
      const response = await fetch("https://api.mailersend.com/v1/email", {
        method: "POST",
        headers: {
          authorization: `Bearer ${env.MAILERSEND_API_KEY}`,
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
  // ses, mailgun, postmark: fall back to their adapters via dynamic import is not
  // wired for account email; report not configured for those.
  return { delivered: false, reason: "email_not_configured" };
}
