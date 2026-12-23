import { normalizeEmail } from "./http.js";
import { classifyReply } from "./reply-classifier.js";
import { detectPromptInjection, sanitizeUntrustedText } from "./prompt-injection-guard.js";

function headerValue(headers, name) {
  if (!headers) return null;
  if (typeof headers.get === "function") return headers.get(name);
  const lower = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lower) return value;
  }
  return null;
}

function bytesToBase64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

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
    if (hex.length !== signature.length) return false;
    let diff = 0;
    for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ signature.charCodeAt(i);
    return diff === 0;
  } catch {
    return false;
  }
}

/**
 * Verify a Resend (Svix) webhook signature.
 * Signed content: `${svix-id}.${svix-timestamp}.${rawBody}`, HMAC-SHA256 with the
 * base64 key after the `whsec_` prefix; signature header has `v1,<base64>` items.
 */
export async function verifyResendSignature(secret, rawBody, headers, { cryptoImpl = crypto, toleranceSeconds = 300, now = Date.now() } = {}) {
  if (typeof secret !== "string" || !secret || typeof rawBody !== "string") return false;
  const id = headerValue(headers, "svix-id");
  const timestamp = headerValue(headers, "svix-timestamp");
  const signature = headerValue(headers, "svix-signature");
  if (!id || !timestamp || !signature) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return false;
  if (Math.abs(Math.floor(now / 1000) - ts) > toleranceSeconds) return false;
  const subtle = cryptoImpl?.subtle;
  if (!subtle) return false;
  try {
    const keyText = secret.startsWith("whsec_") ? secret.slice(6) : secret;
    const keyBytes = base64ToBytes(keyText);
    const key = await subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const signed = `${id}.${timestamp}.${rawBody}`;
    const mac = await subtle.sign("HMAC", key, new TextEncoder().encode(signed));
    const expected = bytesToBase64(new Uint8Array(mac));
    const candidates = String(signature).split(" ").map((part) => part.trim()).filter(Boolean)
      .map((part) => part.includes(",") ? part.slice(part.indexOf(",") + 1) : part);
    let ok = false;
    for (const candidate of candidates) {
      if (candidate.length !== expected.length) continue;
      let diff = 0;
      for (let i = 0; i < candidate.length; i++) diff |= candidate.charCodeAt(i) ^ expected.charCodeAt(i);
      if (diff === 0) ok = true;
    }
    return ok;
  } catch {
    return false;
  }
}

function normalizeAddress(value) {
  if (Array.isArray(value)) value = value[0];
  if (typeof value !== "string") return null;
  let raw = value.trim();
  const angle = /<([^<>\s]+@[^<>\s]+)>/.exec(raw);
  if (angle) raw = angle[1];
  return normalizeEmail(raw);
}

/**
 * Parse an inbound email payload from common provider shapes (Resend
 * email.received metadata, generic provider payloads, bounce/complaint events).
 * Returns { from, to, subject, text, providerEventId, eventType } or null.
 */
export function parseInboundPayload(payload) {
  if (!payload || typeof payload !== "object") return null;
  const data = payload.data && typeof payload.data === "object" ? payload.data : payload;
  const eventData = payload["event-data"] && typeof payload["event-data"] === "object" ? payload["event-data"] : null;
  const merged = eventData ? { ...data, ...eventData } : data;
  const eventType = typeof payload.type === "string" ? payload.type : (typeof payload.event === "string" ? payload.event : (typeof payload.RecordType === "string" ? payload.RecordType : "reply"));
  const mail = merged.mail && typeof merged.mail === "object" ? merged.mail : null;
  const from = normalizeAddress(merged.from || merged.sender || merged.from_email || merged.From || (mail ? mail.source : null));
  const toCandidate = merged.to || merged.recipient || merged.email || merged.Recipient || merged.recipients ||
    (Array.isArray(merged.received_for) ? merged.received_for[0] : null) ||
    (mail && Array.isArray(mail.destination) ? mail.destination[0] : (mail ? mail.destination : null)) ||
    (Array.isArray(merged.Recipients) ? merged.Recipients[0] : null);
  const to = normalizeAddress(toCandidate);
  const subject = typeof merged.subject === "string" ? merged.subject.slice(0, 500) : (typeof merged.Subject === "string" ? merged.Subject.slice(0, 500) : "");
  let text = typeof merged.text === "string"
    ? merged.text
    : (typeof merged.plain === "string" ? merged.plain : (typeof merged.body === "string" ? merged.body : (typeof merged.TextBody === "string" ? merged.TextBody : "")));
  if (!text && typeof merged.html === "string") {
    text = merged.html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  }
  if (!text && typeof merged.HtmlBody === "string") {
    text = merged.HtmlBody.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  }
  const providerEventId = merged.email_id || merged.id || merged.MessageID || merged.MessageId || payload.id || null;
  const isBounceOrComplaint = /bounced|complained|complaint|bounce|report|deliver|defer|delay|open|click|(^|[._-])sent$/i.test(eventType);
  if (!from && !to && !isBounceOrComplaint) return null;
  if (!from && isBounceOrComplaint && !to) return null;
  return {
    from,
    to,
    subject,
    text: sanitizeUntrustedText(text || "", { maxLength: 10000 }),
    providerEventId,
    eventType
  };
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
