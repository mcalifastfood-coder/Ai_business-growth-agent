import { ApiError, json, newId, readJson } from "../http.js";
import { normalizeEmail } from "../http.js";
import { parseInboundPayload, verifyHmacSignature, classifyInboundEmail } from "../inbound-email.js";
import { addSuppression } from "../store.js";

export async function handleInboundEmailWebhook(request, env) {
  const db = env?.DB;
  if (!db) throw new ApiError(503, "database_not_configured", "Database is not configured.");

  const rawBody = await request.text();
  if (!rawBody || !rawBody.trim()) throw new ApiError(400, "invalid_body", "Request body is required.");

  const secret = env?.INBOUND_WEBHOOK_SECRET;
  if (typeof secret === "string" && secret) {
    const signature = request.headers.get("x-inbound-signature") || request.headers.get("x-webhook-signature");
    const ok = await verifyHmacSignature(secret, rawBody, signature || "");
    if (!ok) throw new ApiError(401, "invalid_signature", "Inbound webhook signature verification failed.");
  }

  let payload;
  try { payload = JSON.parse(rawBody); } catch { throw new ApiError(400, "invalid_json", "Request body must be valid JSON."); }

  const parsed = parseInboundPayload(payload);
  if (!parsed) throw new ApiError(400, "invalid_payload", "Could not parse inbound email payload.");

  // Dedup by provider event id.
  if (parsed.providerEventId) {
    const existing = await db.prepare("SELECT id FROM inbound_emails WHERE provider_event_id = ?").bind(parsed.providerEventId).first();
    if (existing) return json({ ok: true, duplicate: true, id: existing.id });
  }

  // Match prospect by sender email.
  let organizationId = null;
  let prospectId = null;
  try {
    const prospect = await db.prepare("SELECT id, organization_id FROM prospects WHERE lower(email) = ? LIMIT 1").bind(parsed.from).first();
    if (prospect) { organizationId = prospect.organization_id; prospectId = prospect.id; }
  } catch {
    // Matching is best-effort.
  }

  const summary = classifyInboundEmail(parsed.text);
  const now = new Date().toISOString();
  const id = newId("inb");

  await db.prepare(
    `INSERT INTO inbound_emails (id, provider_event_id, organization_id, prospect_id, from_email, to_email, subject, text_body, classification, event_type, received_at, raw_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    id,
    parsed.providerEventId,
    organizationId,
    prospectId,
    parsed.from,
    parsed.to,
    parsed.subject,
    parsed.text,
    summary.classification,
    "reply",
    now,
    JSON.stringify(payload).slice(0, 4000)
  ).run();

  // Opt-out -> suppress contact immediately.
  if (summary.suppressContact && organizationId) {
    try {
      await addSuppression(db, { organizationId, email: parsed.from, reason: "opt_out_reply", source: "inbound_email", now });
    } catch {
      // Suppression failure must not fail the webhook.
    }
  }

  return json({ ok: true, duplicate: false, id, classification: summary.classification, suppressed: summary.suppressContact, prospectId, organizationId });
}