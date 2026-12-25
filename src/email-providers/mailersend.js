/**
 * MailerSend email provider adapter.
 * Uses the MailerSend HTTP API (v1). Authentication uses a Bearer token.
 */
const MAILERSEND_API = "https://api.mailersend.com/v1/email";

export const mailersendProvider = {
  id: "mailersend",
  name: "MailerSend",
  supports: ["transactional", "campaign", "followup"],
  isConfigured(env) {
    return Boolean(
      (env?.EMAIL_PROVIDER === "mailersend" || env?.MAILERSEND_API_KEY) &&
      env?.MAILERSEND_API_KEY &&
      (env?.MAILERSEND_FROM || env?.EMAIL_FROM)
    );
  },
  _from(env, message) {
    return message?.from || env?.MAILERSEND_FROM || env?.EMAIL_FROM;
  },
  async send(env, message) {
    const apiKey = env.MAILERSEND_API_KEY;
    const from = this._from(env, message);
    const to = Array.isArray(message?.to) ? message.to : [message?.to];
    const recipients = to.filter(Boolean).map((addr) => ({ email: addr }));
    if (!apiKey || !from || recipients.length === 0) {
      return { delivered: false, messageId: null, reason: "not_configured" };
    }
    const payload = {
      from: { email: from },
      to: recipients,
      subject: message?.subject || ""
    };
    if (message?.text) payload.text = message.text;
    if (message?.html) payload.html = message.html;
    const replyTo = message?.replyTo || env?.EMAIL_REPLY_TO;
    if (replyTo) payload.reply_to = { email: replyTo };
    if (message?.headers && typeof message.headers === "object") {
      payload.headers = Object.entries(message.headers)
        .filter(([name, value]) => typeof name === "string" && name && value !== undefined && value !== null)
        .map(([name, value]) => ({ name, value: String(value) }));
    }
    try {
      const res = await fetch(MAILERSEND_API, {
        method: "POST",
        headers: {
          authorization: `Bearer ${apiKey}`,
          "content-type": "application/json"
        },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        let detail = "";
        try { detail = (await res.text()).slice(0, 200); } catch { /* ignore */ }
        return { delivered: false, messageId: null, reason: `provider_error_${res.status}`, detail };
      }
      let messageId = res.headers.get("x-message-id") || null;
      try {
        const j = await res.json();
        messageId = j?.message_id || j?.id || messageId;
      } catch { /* ignore */ }
      return { delivered: true, messageId, reason: "sent" };
    } catch (error) {
      return { delivered: false, messageId: null, reason: "provider_unreachable", detail: String(error?.message || "").slice(0, 200) };
    }
  },
  async verifyWebhook(env, request, rawBody) {
    const secret = env?.MAILERSEND_WEBHOOK_SECRET;
    if (secret) {
      const provided = request.headers.get("x-mailersend-signature") || request.headers.get("x-webhook-signature");
      return { ok: Boolean(provided && provided === secret), scheme: "shared_secret" };
    }
    return { ok: true, scheme: "none" };
  },
  parseWebhookEvent(payload) {
    if (!payload || typeof payload !== "object") return null;
    const type = String(payload.event || payload.type || payload.status || "unknown");
    return {
      provider: "mailersend",
      eventType: type,
      messageId: payload.message_id || payload.id || null,
      recipient: payload.email || payload.recipient || payload.to || null,
      from: payload.from || null,
      subject: payload.subject || null,
      bounce: /bounc/i.test(type),
      complaint: /complain/i.test(type)
    };
  }
};

export default mailersendProvider;