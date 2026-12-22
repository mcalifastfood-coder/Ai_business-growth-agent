/**
 * Postmark email provider adapter.
 * Postmark is recommended for transactional messages. Webhook verification
 * uses a shared secret passed in the X-Postmark-Server-Token header (or a
 * configured webhook secret).
 */
const POSTMARK_API = "https://api.postmarkapp.com/email";

export const postmarkProvider = {
  id: "postmark",
  name: "Postmark",
  supports: ["transactional"],
  isConfigured(env) {
    return Boolean(env?.POSTMARK_SERVER_TOKEN || env?.POSTMARK_API_TOKEN);
  },
  async send(env, message) {
    const token = env.POSTMARK_SERVER_TOKEN || env.POSTMARK_API_TOKEN;
    if (!token) return { delivered: false, messageId: null, reason: "not_configured" };
    const from = message.from || env.EMAIL_FROM;
    const to = Array.isArray(message.to) ? message.to.join(",") : message.to;
    const payload = {
      From: from,
      To: to,
      Subject: message.subject,
      TextBody: message.text || ""
    };
    if (message.html) payload.HtmlBody = message.html;
    if (message.replyTo || env.EMAIL_REPLY_TO) payload.ReplyTo = message.replyTo || env.EMAIL_REPLY_TO;
    if (message.headers) payload.Headers = Object.entries(message.headers).map(([Name, Value]) => ({ Name, Value }));
    try {
      const res = await fetch(POSTMARK_API, {
        method: "POST",
        headers: {
          "X-Postmark-Server-Token": token,
          "content-type": "application/json",
          accept: "application/json"
        },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        let detail = "";
        try { detail = (await res.text()).slice(0, 200); } catch { /* ignore */ }
        return { delivered: false, messageId: null, reason: `provider_error_${res.status}`, detail };
      }
      let messageId = null;
      try { const j = await res.json(); messageId = j?.MessageID ?? null; } catch { /* ignore */ }
      return { delivered: true, messageId, reason: "sent" };
    } catch (error) {
      return { delivered: false, messageId: null, reason: "provider_unreachable", detail: String(error?.message || "").slice(0, 200) };
    }
  },
  async verifyWebhook(env, request, rawBody) {
    const secret = env?.POSTMARK_WEBHOOK_SECRET;
    const token = env?.POSTMARK_SERVER_TOKEN || env?.POSTMARK_API_TOKEN;
    const headerToken = request.headers.get("x-postmark-server-token") || request.headers.get("x-postmark-token");
    if (secret) {
      const provided = request.headers.get("x-postmark-webhook-secret") || request.headers.get("x-webhook-secret");
      return { ok: Boolean(provided && provided === secret), scheme: "shared_secret" };
    }
    if (token && headerToken) {
      return { ok: headerToken === token, scheme: "server_token" };
    }
    return { ok: false, scheme: "none" };
  },
  parseWebhookEvent(payload) {
    if (!payload || typeof payload !== "object") return null;
    const type = String(payload.RecordType || payload.Type || "unknown");
    return {
      provider: "postmark",
      eventType: type,
      messageId: payload.MessageID || payload.MessageId || null,
      recipient: payload.Recipient || (Array.isArray(payload.Recipients) ? payload.Recipients[0] : null) || null,
      from: payload.From || null,
      subject: payload.Subject || null,
      bounce: /bounce/i.test(type),
      complaint: /complain/i.test(type) || /spam/i.test(type)
    };
  }
};

export default postmarkProvider;
