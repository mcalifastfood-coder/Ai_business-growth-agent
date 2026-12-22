/**
 * Resend email provider adapter.
 * Keeps the existing Resend behavior behind the unified provider interface.
 */
const RESEND_API = "https://api.resend.com/emails";

export const resendProvider = {
  id: "resend",
  name: "Resend",
  supports: ["transactional", "campaign", "followup"],
  isConfigured(env) {
    return Boolean(env?.EMAIL_PROVIDER === "resend" && env?.EMAIL_API_KEY && env?.EMAIL_FROM);
  },
  async send(env, message) {
    const from = message.from || env.EMAIL_FROM;
    const to = Array.isArray(message.to) ? message.to : [message.to];
    try {
      const headers = {};
      if (message.headers) Object.assign(headers, message.headers);
      if (message.listUnsubscribe) headers["List-Unsubscribe"] = `<${message.listUnsubscribe}>`;
      const payload = { from, to, subject: message.subject, text: message.text };
      if (message.html) payload.html = message.html;
      if (message.replyTo || env.EMAIL_REPLY_TO) payload.reply_to = message.replyTo || env.EMAIL_REPLY_TO;
      if (Object.keys(headers).length) payload.headers = headers;
      const res = await fetch(RESEND_API, {
        method: "POST",
        headers: { authorization: `Bearer ${env.EMAIL_API_KEY}`, "content-type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        let detail = "";
        try { detail = (await res.text()).slice(0, 200); } catch { /* ignore */ }
        return { delivered: false, messageId: null, reason: `provider_error_${res.status}`, detail };
      }
      let messageId = null;
      try { const j = await res.json(); messageId = j?.id ?? null; } catch { /* ignore */ }
      return { delivered: true, messageId, reason: "sent" };
    } catch (error) {
      return { delivered: false, messageId: null, reason: "provider_unreachable", detail: String(error?.message || "").slice(0, 200) };
    }
  },
  async verifyWebhook(env, request, rawBody) {
    const secret = env?.INBOUND_WEBHOOK_SECRET || env?.RESEND_WEBHOOK_SECRET;
    if (!secret) return { ok: false, scheme: "none" };
    const svixId = request.headers.get("svix-id");
    const svixTimestamp = request.headers.get("svix-timestamp");
    const svixSignature = request.headers.get("svix-signature");
    if (svixId && svixTimestamp && svixSignature) {
      const { verifyResendSignature } = await import("../inbound-email.js");
      const ok = await verifyResendSignature(secret, rawBody, request.headers);
      return { ok, scheme: "resend_svix" };
    }
    const { verifyHmacSignature } = await import("../inbound-email.js");
    const signature = request.headers.get("x-inbound-signature") || request.headers.get("x-webhook-signature");
    const ok = await verifyHmacSignature(secret, rawBody, signature || "");
    return { ok, scheme: "hmac_sha256" };
  },
  parseWebhookEvent(payload) {
    if (!payload || typeof payload !== "object") return null;
    const data = payload.data && typeof payload.data === "object" ? payload.data : payload;
    const type = String(payload.type || payload.event || "unknown");
    return {
      provider: "resend",
      eventType: type,
      messageId: data.email_id || data.id || payload.id || null,
      recipient: (Array.isArray(data.to) ? data.to[0] : data.to) || data.recipient || null,
      from: data.from || null,
      subject: data.subject || null,
      bounce: /bounc/i.test(type),
      complaint: /complain/i.test(type)
    };
  }
};

export default resendProvider;
