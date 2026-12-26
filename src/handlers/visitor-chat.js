import { ApiError, json, readJson, newId, enforceRateLimit } from "../http.js";
import { callWorkersAi } from "../ai-client.js";

const KNOWLEDGE = `You are ScaleFlow's visitor assistant. ScaleFlow (scaleflow2027.online) is an autonomous B2B growth agent with 6 AI agents: Discovery, Verification, Qualification, Personalization, Follow-up, and Reporting. It finds real B2B companies, verifies decision-maker emails (format + MX), scores fit, drafts personalized outreach, and manages follow-ups.

Key facts:
- 6 AI agents run on Cloudflare Workers AI. No external AI keys.
- Compliance: global 100 emails/day ceiling, format+MX verification, suppression list, one-click unsubscribe, opt-out stops follow-ups, human approval before auto-send.
- Pricing: Founding 100 = $149 one-time for 365 days (first 100 verified companies). Regular price after that = $999/month. No auto-renew on Founding 100. Activation automatic via Polar after payment confirmation.
- Signup: email + password only (no OAuth). Email verification + password reset + CSRF protection.
- Privacy: data stored on Cloudflare (D1/KV). No analytics trackers. Cookies: __Host-sid (session), __Host-csrf. Data export/deletion available.
- Outreach sending is gated: verified permitted addresses only, within daily ceiling.
- Support: support@scaleflow2027.online. Contact page /contact. Offer page /offer or /founding-100.

Rules:
- Answer only about ScaleFlow product, pricing, compliance, security, signup, privacy.
- If you do not know, say so and direct the visitor to /contact or ask them to leave their email.
- Keep answers short (2-4 sentences). Be friendly and human.
- Detect language from the visitor's message; reply in the same language (English or Arabic).`;

export async function handleVisitorChat(request, env) {
  if (request.method !== "POST") throw new ApiError(405, "method_not_allowed", "Method not allowed.");
  const body = await readJson(request);
  const message = typeof body?.message === "string" ? body.message.trim().slice(0, 1000) : "";
  if (!message) throw new ApiError(400, "invalid_message", "Message is required.");
  const sessionId = typeof body?.sessionId === "string" ? body.sessionId.slice(0, 64) : "anon";
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const ipHash = await hashIp(ip);

  await enforceRateLimit(env, { bucket: "visitor_chat_ip", key: ipHash, limit: 20, windowSeconds: 3600 });
  await enforceRateLimit(env, { bucket: "visitor_chat_session", key: sessionId, limit: 40, windowSeconds: 3600 });

  const lang = typeof body?.language === "string" ? body.language : "";
  const system = KNOWLEDGE + (lang ? `\nVisitor preferred language: ${lang}.` : "");

  const result = await callWorkersAi(env, { system, user: message, maxTokens: 300 });
  const reply = result.ok ? result.text : "I'm not sure about that. Please visit /contact or leave your email and our team will get back to you.";

  // Persist conversation + messages (best effort, no sensitive data).
  try {
    const now = new Date().toISOString();
    let convId = typeof body?.conversationId === "string" ? body.conversationId : null;
    if (!convId) {
      convId = newId("chat");
      await env.DB.prepare(
        "INSERT INTO chat_conversations (id, session_id, ip_hash, language, started_at, last_message_at) VALUES (?,?,?,?,?,?)"
      ).bind(convId, sessionId, ipHash, lang || null, now, now).run();
    } else {
      await env.DB.prepare("UPDATE chat_conversations SET last_message_at = ? WHERE id = ?").bind(now, convId).run();
    }
    await env.DB.batch([
      env.DB.prepare("INSERT INTO chat_messages (id, conversation_id, role, content, created_at) VALUES (?,?,?,?,?)").bind(newId("msg"), convId, "user", message, now),
      env.DB.prepare("INSERT INTO chat_messages (id, conversation_id, role, content, created_at) VALUES (?,?,?,?,?)").bind(newId("msg"), convId, "assistant", reply, now)
    ]);
    return json({ ok: true, reply, conversationId: convId });
  } catch {
    return json({ ok: true, reply });
  }
}

async function hashIp(ip) {
  const data = new TextEncoder().encode(ip + "::scaleflow");
  const buf = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}