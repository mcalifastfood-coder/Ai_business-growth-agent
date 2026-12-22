import { normalizeEmail } from "./http.js";
import { classifyReply } from "./reply-classifier.js";
import { detectPromptInjection, sanitizeUntrustedText } from "./prompt-injection-guard.js";

/**
 * Verify an HMAC-SHA256 signature (hex) over the raw body using a shared secret.
 * Returns boolean. Fails closed.
 */
export async function verifyHmacSignature(secret, body, signature, cryptoImpl = crypto) {
  if (typeof secret !== "string" || !secret || typeof body !== "string") return false;
  if (typeof signature !== "string" || !signature) return false;
  const subtle = cryptoImpl?.subtle;
  if (!subtle) return false;
  try {
    const key = await subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const sig = await subtle.sign("HMAC", key, new TextEncoder().encode(body));
    const hex = [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
    // Constant-time compare.
    if (hex.length !== signature.length) return false;
    let diff = 0;
    for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ signature.charCodeAt(i);
    return diff === 0;
  } catch {
    return false;
  }
}

/**
 * Parse an inbound email payload from common provider shapes.
 * Returns { from, to, subject, text, providerEventId } or null.
 */
export function parseInboundPayload(payload) {
  if (!payload || typeof payload !== "object") return null;
  // Resend-style: { type: "email.received", data: { from, to, subject, text, email_id } }
  const data = payload.data && typeof payload.data === "object" ? payload.data : payload;
  const from = normalizeEmail(data.from || data.sender || data.from_email);
  const to = normalizeEmail(Array.isArray(data.to) ? data.to[0] : (data.to || data.recipient));
  const subject = typeof data.subject === "string" ? data.subject.slice(0, 500) : "";
  const text = typeof data.text === "string" ? data.text : (typeof data.body === "string" ? data.body : "");
  const providerEventId = data.email_id || data.id || payload.id || null;
  if (!from) return null;
  return { from, to, subject, text: sanitizeUntrustedText(text, { maxLength: 10000 }), providerEventId };
}

/**
 * Classify an inbound email and return a safe summary.
 */
export function classifyInboundEmail(text) {
  let classification = null;
  try { classification = classifyReply(text || ""); } catch { classification = null; }
  const injection = detectPromptInjection(text || "");
  return {
    classification: classification?.intent ?? "unknown",
    suppressContact: Boolean(classification?.suppressContact),
    followUpAllowed: Boolean(classification?.followUpAllowed),
    injectionSuspicious: injection.suspicious,
    injectionMatches: injection.matches
  };
}