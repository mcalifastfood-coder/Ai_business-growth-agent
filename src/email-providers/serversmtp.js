/**
 * ServerSMTP (turboSMTP) email provider adapter.
 * Uses the turboSMTP REST API (v2). Authentication uses consumerKey +
 * consumerSecret headers. SMTP relay is also available but Workers use HTTP.
 */
const SERVERSMTP_API = "https://api.turbo-smtp.com/api/v2/mail/send";

export const serversmtpProvider = {
  id: "serversmtp",
  name: "ServerSMTP (turboSMTP)",
  supports: ["transactional", "campaign", "followup"],
  isConfigured(env) {
    return Boolean(
      (env?.EMAIL_PROVIDER === "serversmtp" || env?.SERVERSMTP_API_KEY) &&
      env?.SERVERSMTP_API_KEY &&
      env?.SERVERSMTP_CONSUMER_SECRET &&
      (env?.SERVERSMTP_FROM || env?.EMAIL_FROM)
    );
  },
  _from(env, message) {
    return message?.from || env?.SERVERSMTP_FROM || env?.EMAIL_FROM;
  },
  async send(env, message) {
    const from = this._from(env, message);
    const to = Array.isArray(message?.to) ? message.to : [message?.to];
    const recipientString = to.filter(Boolean).join(",");
    const consumerKey = env.SERVERSMTP_API_KEY;
    const consumerSecret = env.SERVERSMTP_CONSUMER_SECRET;
    if (!from || !recipientString || !consumerKey || !consumerSecret) {
      return { delivered: false, messageId: null, reason: "not_configured" };
    }
    const payload = {
      from,
      to: recipientString,
      subject: message?.subject || ""
    };
    if (message?.text) payload.content = message.text;
    if (message?.html) payload.html_content = message.html;
    if (message?.replyTo || env.EMAIL_REPLY_TO) payload.reply_to = message.replyTo || env.EMAIL_REPLY_TO;
    if (message?.headers) {
      // turboSMTP accepts custom_headers as an object.
      payload.custom_headers = message.headers;
    }
    try {
      const res = await fetch(SERVERSMTP_API, {
        method: "POST",
        headers: {
          consumerKey,
          consumerSecret,
          "content-type": "application/json"
        },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        let detail = "";
        try { detail = (await res.text()).slice(0, 200); } catch { /* ignore */ }
        return { delivered: false, messageId: null, reason: `provider_error_${res.status}`, detail };
      }
      let messageId = null;
      try {
        const j = await res.json();
        messageId = j?.mid ?? j?.id ?? j?.messageId ?? null;
      } catch { /* ignore */ }
      return { delivered: true, messageId, reason: "sent" };
    } catch (error) {
      return { delivered: false, messageId: null, reason: "provider_unreachable", detail: String(error?.message || "").slice(0, 200) };
    }
  },
  async verifyWebhook(env, request, rawBody) {
    const secret = env?.SERVERSMTP_WEBHOOK_SECRET;
    if (secret) {
      const provided = request.headers.get("x-webhook-secret") || request.headers.get("x-serversmtp-webhook-secret");
      return { ok: Boolean(provided && provided === secret), scheme: "shared_secret" };
    }
    return { ok: true, scheme: "none" };
  },
  parseWebhookEvent(payload) {
    if (!payload || typeof payload !== "object") return null;
    const status = String(payload.status || payload.event || payload.type || "unknown").toUpperCase();
    return {
      provider: "serversmtp",
      eventType: status,
      messageId: payload.mid || payload.id || payload.MessageID || payload.messageId || null,
      recipient: payload.email || payload.to || payload.recipient || null,
      from: payload.from || null,
      subject: payload.subject || null,
      bounce: /BOUNC/i.test(status),
      complaint: /REPORT/i.test(status)
    };
  }
};

export default serversmtpProvider;