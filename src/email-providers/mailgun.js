/**
 * Mailgun email provider adapter.
 * Uses the Mailgun HTTP API. Webhook verification uses HMAC-SHA256 over
 * timestamp + token compared to the provided signature.
 */
export const mailgunProvider = {
  id: "mailgun",
  name: "Mailgun",
  supports: ["transactional", "campaign", "followup"],
  isConfigured(env) {
    return Boolean(env?.EMAIL_PROVIDER === "mailgun" || env?.MAILGUN_API_KEY) && Boolean(env?.MAILGUN_DOMAIN || env?.EMAIL_FROM);
  },
  _baseUrl(env) {
    const region = String(env?.MAILGUN_REGION || "").toLowerCase();
    return region === "eu" ? "https://api.eu.mailgun.net" : "https://api.mailgun.net";
  },
  async send(env, message) {
    const apiKey = env.MAILGUN_API_KEY;
    const domain = env.MAILGUN_DOMAIN || (typeof env.EMAIL_FROM === "string" ? env.EMAIL_FROM.split("@")[1] : null);
    if (!apiKey || !domain) return { delivered: false, messageId: null, reason: "not_configured" };
    const from = message.from || env.EMAIL_FROM;
    const to = Array.isArray(message.to) ? message.to : [message.to];
    const form = new FormData();
    form.append("from", from);
    to.forEach((r) => form.append("to", r));
    form.append("subject", message.subject);
    form.append("text", message.text || "");
    if (message.html) form.append("html", message.html);
    if (message.replyTo || env.EMAIL_REPLY_TO) form.append("h:Reply-To", message.replyTo || env.EMAIL_REPLY_TO);
    try {
      const res = await fetch(`${this._baseUrl(env)}/v3/${encodeURIComponent(domain)}/messages`, {
        method: "POST",
        headers: { authorization: `Basic ${btoa(`api:${apiKey}`)}` },
        body: form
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
    const secret = env?.MAILGUN_WEBHOOK_SECRET || env?.MAILGUN_SIGNING_KEY;
    if (!secret) return { ok: false, scheme: "none" };
    let payload;
    try { payload = JSON.parse(rawBody); } catch { payload = null; }
    const signature = payload?.signature || {};
    const timestamp = signature.timestamp;
    const token = signature.token;
    const sig = signature.signature;
    if (!timestamp || !token || !sig) return { ok: false, scheme: "mailgun_hmac" };
    // Replay protection: 5 minutes
    if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return { ok: false, scheme: "mailgun_hmac" };
    const { verifyHmacSignature } = await import("../inbound-email.js");
    // Mailgun signs timestamp+token
    const ok = await verifyHmacSignature(secret, `${timestamp}${token}`, sig);
    return { ok, scheme: "mailgun_hmac" };
  },
  parseWebhookEvent(payload) {
    if (!payload || typeof payload !== "object") return null;
    const eventData = payload["event-data"] || payload.eventData || payload;
    const type = String(payload.event || eventData.event || "unknown");
    return {
      provider: "mailgun",
      eventType: type,
      messageId: eventData?.id || eventData?.message?.headers?.["message-id"] || null,
      recipient: eventData?.recipient || null,
      from: eventData?.message?.headers?.from || null,
      subject: eventData?.message?.headers?.subject || null,
      bounce: /bounc/i.test(type),
      complaint: /complain/i.test(type)
    };
  }
};

export default mailgunProvider;
