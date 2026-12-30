import { ApiError, json, newId, readJson } from "../http.js";
import { normalizeEmail } from "../http.js";
import {
  parseInboundPayload, verifyHmacSignature, verifyResendSignature, classifyInboundEmail
} from "../inbound-email.js";
import { addSuppression } from "../store.js";
import { stopSequencesForProspect } from "../follow-up-sequences.js";
import { recordAudit } from "../audit.js";
import { processInboundAutoReply } from "../inbound-auto-reply.js";

function isBounceEvent(eventType) {
  return /bounc/i.test(eventType);
}
function isComplaintEvent(eventType) {
  return /complain/i.test(eventType);
}
const DELIVERY_EVENT_STATUSES = new Set(["accepted", "delivered", "deferred", "opened", "clicked"]);
const DELIVERY_STAGE_TRANSITIONS = Object.freeze({
  accepted: ["submitted"],
  delivered: ["submitted", "accepted"],
  deferred: ["submitted", "accepted"],
  opened: ["accepted", "delivered"],
  clicked: ["accepted", "delivered", "opened"]
});

/**
 * Map provider webhook event names to internal kinds. Delivery/open/click
 * events are tracked as delivery evidence only and never treated as replies.
 */
function classifyWebhookEvent(rawEventType) {
  const t = String(rawEventType || "").toLowerCase();
  if (/complain|report/.test(t)) return "complaint";
  if (/bounc/.test(t)) return /soft|transient|delayed|delay/.test(t) ? "deferred" : "bounce";
  if (/defer|delay/.test(t)) return "deferred";
  if (/deliver/.test(t)) return "delivered";
  if (/open/.test(t)) return "opened";
  if (/click/.test(t)) return "clicked";
  if (/(^|[._-])sent$/.test(t)) return "accepted";
  return "reply";
}

async function fetchReceivedEmailContent(env, emailId) {
  if (!emailId || typeof env?.EMAIL_API_KEY !== "string" || !env.EMAIL_API_KEY) return null;
  const fetchImpl = typeof env.RESEND_FETCH_IMPL === "function" ? env.RESEND_FETCH_IMPL : fetch;
  try {
    const response = await fetchImpl(`https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`, {
      method: "GET",
      headers: { authorization: `Bearer ${env.EMAIL_API_KEY}`, accept: "application/json" }
    });
    if (!response?.ok) return null;
    const data = await response.json();
    const record = data?.data && typeof data.data === "object" ? data.data : data;
    const text = typeof record?.text === "string" && record.text.trim()
      ? record.text
      : (typeof record?.html === "string" ? record.html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : "");
    if (!text) return null;
    return {
      text: text.slice(0, 10000),
      subject: typeof record?.subject === "string" ? record.subject.slice(0, 500) : null,
      from: record?.from ?? null,
      to: record?.to ?? null
    };
  } catch {
    return null;
  }
}

function detectProvider(request) {
  const path = new URL(request.url).pathname.toLowerCase();
  if (path.includes("mailgun")) return "mailgun";
  if (path.includes("postmark")) return "postmark";
  if (path.includes("ses")) return "ses";
  if (path.includes("serversmtp") || path.includes("turbo")) return "serversmtp";
  return "resend";
}

async function verifyInboundRequest(request, env, rawBody) {
  const provider = detectProvider(request);
  if (provider === "mailgun") {
    const { verifyProviderWebhook } = await import("../email-providers/index.js");
    const res = await verifyProviderWebhook("mailgun", env, request, rawBody);
    if (!res.ok) throw new ApiError(401, "invalid_signature", "Inbound webhook signature verification failed.");
    return { scheme: res.scheme };
  }
  if (provider === "postmark") {
    const { verifyProviderWebhook } = await import("../email-providers/index.js");
    const res = await verifyProviderWebhook("postmark", env, request, rawBody);
    if (!res.ok) throw new ApiError(401, "invalid_signature", "Inbound webhook signature verification failed.");
    return { scheme: res.scheme };
  }
  if (provider === "ses") {
    const { verifyProviderWebhook } = await import("../email-providers/index.js");
    const res = await verifyProviderWebhook("ses", env, request, rawBody);
    if (!res.ok) throw new ApiError(401, "invalid_signature", "Inbound webhook signature verification failed.");
    return { scheme: res.scheme };
  }
  if (provider === "serversmtp") {
    const { verifyProviderWebhook } = await import("../email-providers/index.js");
    const res = await verifyProviderWebhook("serversmtp", env, request, rawBody);
    if (!res.ok) throw new ApiError(401, "invalid_signature", "Inbound webhook signature verification failed.");
    return { scheme: res.scheme };
  }
  const secret = env?.INBOUND_WEBHOOK_SECRET || env?.RESEND_WEBHOOK_SECRET;
  if (typeof secret !== "string" || !secret) {
    throw new ApiError(503, "inbound_not_configured", "Inbound email webhook verification is not configured.");
  }
  const svixId = request.headers.get("svix-id");
  const svixTimestamp = request.headers.get("svix-timestamp");
  const svixSignature = request.headers.get("svix-signature");
  if (svixId && svixTimestamp && svixSignature) {
    const ok = await verifyResendSignature(secret, rawBody, request.headers);
    if (!ok) throw new ApiError(401, "invalid_signature", "Inbound webhook signature verification failed.");
    return { scheme: "resend_svix" };
  }
  const signature = request.headers.get("x-inbound-signature") || request.headers.get("x-webhook-signature");
  const ok = await verifyHmacSignature(secret, rawBody, signature || "");
  if (!ok) throw new ApiError(401, "invalid_signature", "Inbound webhook signature verification failed.");
  return { scheme: "hmac_sha256" };
}

async function resolveMatch(db, address) {
  if (!address) return { organizationId: null, prospectId: null, campaignId: null };
  const sent = await db.prepare(
    "SELECT organization_id, prospect_id, campaign_id FROM send_queue WHERE lower(to_email) = ? AND status = 'sent' ORDER BY sent_at DESC LIMIT 1"
  ).bind(address).first();
  if (sent) {
    let prospectId = sent.prospect_id;
    if (!prospectId) {
      const prospect = await db.prepare("SELECT id FROM prospects WHERE lower(email) = ? AND organization_id = ? LIMIT 1")
        .bind(address, sent.organization_id).first();
      prospectId = prospect?.id ?? null;
    }
    return { organizationId: sent.organization_id, prospectId, campaignId: sent.campaign_id ?? null };
  }
  const prospects = await db.prepare(
    "SELECT id, organization_id FROM prospects WHERE lower(email) = ? ORDER BY updated_at DESC LIMIT 2"
  ).bind(address).all();
  const rows = prospects?.results ?? [];
  let prospect = rows[0] ?? null;
  if (rows.length > 1 && rows[0].organization_id !== rows[1].organization_id) {
    const prospectRow = await db.prepare(
      "SELECT id, organization_id FROM prospects WHERE lower(email) = ? AND contact_permitted = 1 ORDER BY updated_at DESC LIMIT 1"
    ).bind(address).first();
    prospect = prospectRow ?? prospect;
  }
  return { organizationId: prospect?.organization_id ?? null, prospectId: prospect?.id ?? null, campaignId: null };
}

async function cancelOpenTasks(db, organizationId, prospectId, nowIso) {
  if (!organizationId || !prospectId) return 0;
  const result = await db.prepare(
    "UPDATE follow_up_tasks SET status = 'cancelled', updated_at = ? WHERE organization_id = ? AND prospect_id = ? AND status IN ('open', 'in_progress')"
  ).bind(nowIso, organizationId, prospectId).run();
  return Number(result?.meta?.changes ?? 0);
}

async function handleBounceOrComplaint(db, { parsed, payload, organizationId, prospectId, campaignId, eventType, now, nowIso, env }) {
  const isComplaint = isComplaintEvent(eventType);
  const address = normalizeEmail(parsed.to || parsed.from);
  const reason = isComplaint ? "complaint" : "bounce";
  let suppressed = false;
  let sequencesStopped = 0;
  let tasksCancelled = 0;
  if (organizationId && address) {
    try {
      await addSuppression(db, { organizationId, email: address, reason: isComplaint ? "Spam complaint" : "Email bounce", source: "inbound_email", now: nowIso });
      suppressed = true;
    } catch { /* keep processing */ }
    const statements = [];
    if (prospectId) {
      statements.push(db.prepare("UPDATE prospects SET status = 'suppressed', contact_permitted = 0, updated_at = ? WHERE organization_id = ? AND id = ?").bind(nowIso, organizationId, prospectId));
      statements.push(db.prepare(
        "INSERT INTO prospect_activities (id, organization_id, prospect_id, campaign_id, type, detail, metadata_json, actor_user_id, created_at) VALUES (?, ?, ?, ?, 'suppressed', ?, ?, NULL, ?)"
      ).bind(newId("act"), organizationId, prospectId, campaignId, `Automatic suppression from ${reason}`, JSON.stringify({ eventType, reason, address }), nowIso));
    }
    statements.push(db.prepare(
      "UPDATE send_queue SET status = ?, error = ?, delivery_status = ? WHERE organization_id = ? AND lower(to_email) = ? AND status = 'sent'"
    ).bind(isComplaint ? "complained" : "bounced", reason, isComplaint ? "complained" : "bounced", organizationId, address));
    statements.push(db.prepare(
      "UPDATE campaign_messages SET status = 'excluded', exclusion_reason = ? WHERE organization_id = ? AND lower(recipient_email) = ? AND status IN ('draft', 'approved')"
    ).bind(reason, organizationId, address));
    await db.batch(statements);
    if (prospectId) {
      sequencesStopped = await stopSequencesForProspect(db, { organizationId, prospectId, status: "stopped", reason, now });
      tasksCancelled = await cancelOpenTasks(db, organizationId, prospectId, nowIso);
    }
  }
  // Update provider health based on bounce/complaint (no fallback to bypass blocks).
  try {
    const sentRow = await db.prepare(
      "SELECT provider FROM send_queue WHERE lower(to_email) = ? AND status IN ('sent','bounced','complained') ORDER BY sent_at DESC LIMIT 1"
    ).bind(address).first();
    const originalProvider = sentRow?.provider;
    if (originalProvider && originalProvider !== "capture") {
      const ph = await import("../provider-health.js");
      const overLimit = await ph.isProviderBounceOverLimit(db, env, originalProvider);
      await ph.recordProviderFailure(db, originalProvider, reason, { critical: overLimit, threshold: ph.failureThreshold(env), env });
      try { await ph.invalidateBounceCountCache(env, originalProvider, 24); } catch { /* best effort */ }
    }
  } catch { /* best-effort */ }

  await recordAudit(db, {
    organizationId,
    action: isComplaint ? "inbound.complaint" : "inbound.bounce",
    resourceType: "prospect",
    resourceId: prospectId,
    metadata: { eventType, address, suppressed, sequencesStopped }
  });
  return { classification: reason, suppressed, sequencesStopped, tasksCancelled, taskCreated: false, campaignId };
}

export async function handleInboundEmailWebhook(request, env) {
  const db = env?.DB;
  if (!db) throw new ApiError(503, "database_not_configured", "Database is not configured.");

  const rawBody = await request.text();
  if (!rawBody || !rawBody.trim()) throw new ApiError(400, "invalid_body", "Request body is required.");

  const verification = await verifyInboundRequest(request, env, rawBody);

  let payload;
  try { payload = JSON.parse(rawBody); } catch { throw new ApiError(400, "invalid_json", "Request body must be valid JSON."); }

  // Unwrap SNS notifications (Amazon SES) where the real event is in Message.
  if (payload && typeof payload.Message === "string" && payload.Type === "Notification") {
    try { payload = { ...payload, ...JSON.parse(payload.Message) }; } catch { /* keep */ }
  }

  let parsed = parseInboundPayload(payload);
  if (!parsed) throw new ApiError(400, "invalid_payload", "Could not parse inbound email payload.");

  const rawEventType = typeof payload.type === "string"
    ? payload.type
    : (typeof payload.event === "string" ? payload.event : (typeof payload.status === "string" ? payload.status : (typeof payload.notificationType === "string" ? payload.notificationType : (typeof payload.eventType === "string" ? payload.eventType : "reply"))));
  const eventType = classifyWebhookEvent(rawEventType);
  const bounce = eventType === "bounce";
  const complaint = eventType === "complaint";

  // Resend received-email webhooks carry metadata only. Fetch the body from the API.
  if (eventType === "reply" && !parsed.text) {
    const emailId = payload?.data?.email_id || payload?.email_id || parsed.providerEventId;
    const content = await fetchReceivedEmailContent(env, emailId);
    if (content) {
      parsed = {
        ...parsed,
        text: content.text,
        subject: parsed.subject || content.subject || ""
      };
    }
  }

  // Dedup by provider event id. Delivery/open/click events for the same
  // message have different types, so include the event type in their key.
  const baseDedupeId = parsed.providerEventId || payload?.id || null;
  const dedupeId = baseDedupeId && DELIVERY_EVENT_STATUSES.has(eventType)
    ? `${String(rawEventType || eventType).slice(0, 60)}:${baseDedupeId}`
    : baseDedupeId;
  if (dedupeId) {
    const existing = await db.prepare("SELECT id FROM inbound_emails WHERE provider_event_id = ?").bind(dedupeId).first();
    if (existing) return json({ ok: true, duplicate: true, id: existing.id });
  }

  // Delivery/open/click events carry the provider message id, not the sender.
  // Resolve the matching queue row now so the stored event is tenant-mapped.
  let deliveryTarget = null;
  let deliveryMessageId = null;
  let deliveryAddress = null;
  if (DELIVERY_EVENT_STATUSES.has(eventType)) {
    deliveryMessageId = payload?.mid || payload?.data?.email_id || payload?.email_id || parsed.providerEventId || null;
    deliveryAddress = normalizeEmail(parsed.to || (Array.isArray(payload?.data?.to) ? payload.data.to[0] : payload?.data?.to) || null);
    if (deliveryMessageId) {
      deliveryTarget = await db.prepare(
        "SELECT id, organization_id, prospect_id, campaign_id, delivery_status FROM send_queue WHERE provider_message_id = ? LIMIT 1"
      ).bind(String(deliveryMessageId)).first();
    }
    if (!deliveryTarget && deliveryAddress) {
      deliveryTarget = await db.prepare(
        "SELECT id, organization_id, prospect_id, campaign_id, delivery_status FROM send_queue WHERE lower(to_email) = ? AND status = 'sent' ORDER BY sent_at DESC LIMIT 1"
      ).bind(deliveryAddress).first();
    }
  }
  const matchAddress = bounce || complaint ? normalizeEmail(parsed.to || parsed.from) : normalizeEmail(parsed.from);
  let match = await resolveMatch(db, matchAddress);
  if (deliveryTarget) {
    match = {
      organizationId: deliveryTarget.organization_id ?? null,
      prospectId: deliveryTarget.prospect_id ?? null,
      campaignId: deliveryTarget.campaign_id ?? null
    };
  }
  const now = new Date();
  const nowIso = now.toISOString();
  const id = newId("inb");

  // Best-effort provider webhook event log (provider_health tracking support).
  try {
    const provider = detectProvider(request);
    await db.prepare(
      "INSERT INTO provider_webhook_events (id, provider, event_type, message_id, payload_json, received_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).bind(newId("pwe"), provider, rawEventType, dedupeId, JSON.stringify(payload).slice(0, 4000), nowIso).run();
  } catch { /* best-effort */ }

  const summary = eventType === "reply"
    ? classifyInboundEmail(parsed.text || parsed.subject)
    : { classification: eventType, suppressContact: true, followUpAllowed: false, injectionSuspicious: false, injectionMatches: [] };

  await db.prepare(
    `INSERT INTO inbound_emails (id, provider_event_id, organization_id, prospect_id, from_email, to_email, subject, text_body, classification, event_type, received_at, raw_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    id,
    dedupeId,
    match.organizationId,
    match.prospectId,
    parsed.from || matchAddress || "unknown",
    parsed.to,
    parsed.subject,
    parsed.text,
    summary.classification,
    eventType,
    nowIso,
    JSON.stringify(payload).slice(0, 4000)
  ).run();

  if (DELIVERY_EVENT_STATUSES.has(eventType)) {
    const messageId = deliveryMessageId;
    const target = deliveryTarget;
    const desired = eventType === "accepted" ? "accepted" : eventType;
    let updated = 0;
    if (target) {
      const current = String(target.delivery_status ?? "submitted");
      const allowed = DELIVERY_STAGE_TRANSITIONS[desired] || [];
      if (allowed.includes(current)) {
        const res = await db.prepare("UPDATE send_queue SET delivery_status = ? WHERE id = ? AND delivery_status = ?")
          .bind(desired, target.id, current).run();
        updated = Number(res?.meta?.changes ?? 0);
      }
    }
    const deliveryStatus = updated ? desired : (target?.delivery_status ?? null);
    await recordAudit(db, {
      organizationId: target?.organization_id ?? null,
      action: "inbound.delivery_event",
      resourceType: "send_queue",
      resourceId: target?.id ?? null,
      metadata: { eventType, providerEvent: rawEventType, updated, deliveryStatus, messageId: messageId ? String(messageId).slice(0, 120) : null }
    });
    return json({
      ok: true, duplicate: false, id, eventType, verification: verification.scheme,
      organizationId: target?.organization_id ?? null, prospectId: target?.prospect_id ?? null,
      campaignId: target?.campaign_id ?? null, deliveryStatus, deliveryUpdated: updated > 0,
      classification: eventType, suppressed: false, sequencesStopped: 0, tasksCancelled: 0, taskCreated: false
    });
  }

  if (eventType !== "reply") {
    const result = await handleBounceOrComplaint(db, {
      parsed, payload, organizationId: match.organizationId, prospectId: match.prospectId,
      campaignId: match.campaignId, eventType, now, nowIso, env
    });
    return json({
      ok: true, duplicate: false, id, eventType, verification: verification.scheme,
      organizationId: match.organizationId, prospectId: match.prospectId, ...result
    });
  }

  let suppressed = false;
  let sequencesStopped = 0;
  let tasksCancelled = 0;
  let taskCreated = false;
  const intent = summary.classification;
  if (match.organizationId && match.prospectId) {
    const statements = [
      db.prepare(
        "INSERT INTO prospect_activities (id, organization_id, prospect_id, campaign_id, type, detail, metadata_json, actor_user_id, created_at) VALUES (?, ?, ?, ?, 'incoming_reply', ?, ?, NULL, ?)"
      ).bind(
        newId("act"), match.organizationId, match.prospectId, match.campaignId,
        (parsed.text || parsed.subject || "(empty reply)").slice(0, 5000),
        JSON.stringify({ ...summary, intent, eventType, providerEventId: dedupeId, subject: parsed.subject }),
        nowIso
      )
    ];
    if (summary.suppressContact || intent === "not_interested") {
      if (summary.suppressContact && (parsed.from || matchAddress)) {
        try {
          await addSuppression(db, {
            organizationId: match.organizationId, email: parsed.from || matchAddress,
            reason: "Reply opt-out", source: "inbound_email", now: nowIso
          });
          suppressed = true;
        } catch { /* keep processing */ }
      }
      statements.push(db.prepare(
        "UPDATE prospects SET status = ?, contact_permitted = ?, updated_at = ? WHERE organization_id = ? AND id = ?"
      ).bind(summary.suppressContact ? "suppressed" : "closed", summary.suppressContact ? 0 : 1, nowIso, match.organizationId, match.prospectId));
      if (summary.suppressContact) {
        statements.push(db.prepare(
          "UPDATE campaign_messages SET status = 'excluded', exclusion_reason = 'suppressed' WHERE organization_id = ? AND prospect_id = ? AND status IN ('draft', 'approved')"
        ).bind(match.organizationId, match.prospectId));
        statements.push(db.prepare(
          "UPDATE send_queue SET status = 'suppressed', error = 'reply_opt_out' WHERE organization_id = ? AND prospect_id = ? AND status = 'queued'"
        ).bind(match.organizationId, match.prospectId));
        statements.push(db.prepare(
          "INSERT INTO prospect_activities (id, organization_id, prospect_id, campaign_id, type, detail, metadata_json, actor_user_id, created_at) VALUES (?, ?, ?, NULL, 'suppressed', ?, NULL, NULL, ?)"
        ).bind(newId("act"), match.organizationId, match.prospectId, "Automatic suppression from opt-out reply", nowIso));
      }
    } else if (intent === "interested") {
      statements.push(db.prepare(
        "UPDATE prospects SET status = CASE WHEN status IN ('customer', 'suppressed') THEN status ELSE 'in_conversation' END, updated_at = ? WHERE organization_id = ? AND id = ?"
      ).bind(nowIso, match.organizationId, match.prospectId));
    }
    await db.batch(statements);

    sequencesStopped = await stopSequencesForProspect(db, {
      organizationId: match.organizationId, prospectId: match.prospectId, status: "replied",
      reason: `reply:${intent}`, now
    });
    tasksCancelled = await cancelOpenTasks(db, match.organizationId, match.prospectId, nowIso);

    if (!summary.suppressContact) {
      const company = await db.prepare("SELECT company, contact_name, created_by_user_id FROM prospects WHERE organization_id = ? AND id = ? LIMIT 1")
        .bind(match.organizationId, match.prospectId).first();
      const creator = await db.prepare("SELECT owner_user_id FROM organizations WHERE id = ? LIMIT 1")
        .bind(match.organizationId).first();
      const taskId = newId("tsk");
      const dueIso = new Date(now.getTime() + (intent === "interested" ? 24 : 48) * 3600 * 1000).toISOString();
      const priority = intent === "interested" ? "high" : intent === "objection" ? "normal" : "low";
      const action = intent === "interested"
        ? "Reply received (interested): review and respond"
        : intent === "objection"
          ? "Reply received (objection): review objection"
          : "Reply received: review and decide next step";
      await db.prepare(
        "INSERT INTO follow_up_tasks (id, organization_id, prospect_id, campaign_id, title, due_at, priority, status, created_by_user_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)"
      ).bind(taskId, match.organizationId, match.prospectId, match.campaignId, `${action} — ${company?.company ?? "prospect"}`, dueIso, priority, creator?.owner_user_id ?? company?.created_by_user_id, nowIso, nowIso).run();
      taskCreated = true;
    }
  }

  // Forward a copy to owner (best effort, never blocks webhook response).
  // Skip if the sender IS the owner (avoid forwarding own emails).
  if (eventType === "reply" && normalizeEmail(parsed.from || matchAddress) !== "mcali.fastfood1@gmail.com") {
    try {
      const { chooseProvider, sendViaProvider } = await import("../email-providers/index.js");
      const provider = chooseProvider(env, { messageType: "transactional" });
      if (provider) {
        const fromAddr = env.SERVERSMTP_FROM || env.EMAIL_FROM || "support@scaleflow2027.online";
        await sendViaProvider(env, provider.id, {
          from: fromAddr,
          to: "mcali.fastfood1@gmail.com",
          subject: `[FWD] ${parsed.subject || "(no subject)"}`,
          text: `Forwarded from ${parsed.from || matchAddress}\n\n${parsed.text || ""}`
        });
      }
    } catch { /* best effort */ }
  }

  // Auto-reply to inbound replies (best effort, never blocks the webhook response).
  if (eventType === "reply" && match.organizationId) {
    try {
      await processInboundAutoReply(env, db, {
        fromEmail: parsed.from || matchAddress,
        toEmail: parsed.to,
        subject: parsed.subject,
        text: parsed.text,
        intent: summary.classification,
        organizationId: match.organizationId,
        prospectId: match.prospectId,
        headers: parsed.headers
      });
    } catch { /* best effort */ }
  }

  await recordAudit(db, {
    organizationId: match.organizationId,
    action: suppressed ? "outreach.opt_out_suppressed" : "inbox.inbound_reply",
    resourceType: "prospect",
    resourceId: match.prospectId,
    metadata: { intent, eventType, suppressed, sequencesStopped, tasksCancelled, taskCreated, verification: verification.scheme }
  });

  return json({
    ok: true,
    duplicate: false,
    id,
    eventType,
    verification: verification.scheme,
    organizationId: match.organizationId,
    prospectId: match.prospectId,
    campaignId: match.campaignId,
    classification: summary.classification,
    intent,
    suppressed,
    sequencesStopped,
    tasksCancelled,
    taskCreated
  });
}

// Cloudflare Email Routing handler: process an inbound email delivered
// directly to the Worker (no webhook needed).
export async function handleCloudflareEmail(message, env) {
  const db = env?.DB;
  if (!db) return;
  const from = (message?.from || "").trim();
  const to = (message?.to || "").trim();
  // Skip if sender is the owner (avoid processing own emails).
  if (from.toLowerCase() === "mcali.fastfood1@gmail.com") return;
  // Read raw email body.
  let raw = "";
  try {
    const reader = message.raw.getReader();
    const chunks = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
    }
    const bytes = new Uint8Array(chunks.reduce((a, c) => a + c.length, 0));
    let off = 0;
    for (const c of chunks) { bytes.set(c, off); off += c.length; }
    raw = new TextDecoder().decode(bytes);
  } catch { raw = ""; }
  // Extract subject from headers.
  const headers = message?.headers || new Headers();
  const subject = headers.get?.("subject") || headers.get?.("Subject") || "";
  // Extract text body: find text/plain part in multipart, or use everything after blank line.
  let text = "";
  const boundary = (raw.match(/boundary="?([^"\r\n;]+)"?/i) || [])[1];
  if (boundary) {
    const parts = raw.split("--" + boundary);
    for (const part of parts) {
      if (/content-type:\s*text\/plain/i.test(part)) {
        const idx = part.indexOf("\r\n\r\n");
        text = idx >= 0 ? part.slice(idx + 4) : part;
        break;
      }
    }
  }
  if (!text) {
    const idx = raw.indexOf("\r\n\r\n");
    text = idx >= 0 ? raw.slice(idx + 4) : raw;
  }
  // Clean up.
  text = text.replace(/=\r?\n/g, "").trim().slice(0, 10000);

  // Build a synthetic inbound payload and process it.
  const syntheticPayload = {
    type: "email.received",
    data: { from, to, subject, text, email_id: `cf_${Date.now()}` }
  };
  // Reuse the webhook handler logic by calling handleInboundEmailWebhook with a fake request.
  const body = JSON.stringify(syntheticPayload);
  const fakeRequest = new Request("https://app.scaleflow2027.online/api/webhooks/inbound", {
    method: "POST",
    headers: { "content-type": "application/json", "x-inbound-signature": "" },
    body
  });
  // Since we bypass signature (internal), call the core logic directly.
  // Instead, just call processInboundAutoReply after a minimal inbound_emails insert.
  try {
    // Insert into inbound_emails
    const { normalizeEmail } = await import("../http.js");
    const { classifyInboundEmail } = await import("../inbound-email.js");
    const { newId } = await import("../http.js");
    const { addSuppression } = await import("../store.js");
    const { stopSequencesForProspect } = await import("../follow-up-sequences.js");
    const { recordAudit } = await import("../audit.js");
    const parsed = { from: normalizeEmail(from), to: normalizeEmail(to), subject, text, providerEventId: `cf_${Date.now()}`, eventType: "reply" };
    const summary = classifyInboundEmail(text);
    const now = new Date();
    const nowIso = now.toISOString();
    const id = newId("inb");
    const matchAddress = normalizeEmail(from);
    // Simple match: find prospect by email
    let orgId = null, prospectId = null;
    try {
      const prospect = await db.prepare("SELECT id, organization_id FROM prospects WHERE lower(email) = ? LIMIT 1").bind(matchAddress).first();
      if (prospect) { orgId = prospect.organization_id; prospectId = prospect.id; }
    } catch { /* ignore */ }
    await db.prepare(`INSERT INTO inbound_emails (id, provider_event_id, organization_id, prospect_id, from_email, to_email, subject, text_body, classification, event_type, received_at, raw_json) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(id, parsed.providerEventId, orgId, prospectId, from, to, subject, text, summary.classification, "reply", nowIso, JSON.stringify({ source: "cloudflare_email_routing" }).slice(0, 4000)).run();
    // Forward a copy to owner (best effort, never blocks auto-reply).
    try {
      if (typeof message?.forward === "function") {
        await message.forward("mcali.fastfood1@gmail.com");
      } else {
        // Fallback: send via TurboSMTP from support@ to owner.
        try {
          const { chooseProvider, sendViaProvider } = await import("../email-providers/index.js");
          const provider = chooseProvider(env, { messageType: "transactional" });
          if (provider) {
            await sendViaProvider(env, provider.id, {
              from: env.SERVERSMTP_FROM || env.EMAIL_FROM || "support@scaleflow2027.online",
              to: "mcali.fastfood1@gmail.com",
              subject: `[FWD] ${subject || "(no subject)"}`,
              text: `Forwarded from ${from}\n\n${text || ""}`
            });
          }
        } catch { /* best effort */ }
      }
    } catch (fwdErr) {
      console.error("email_forward_error", fwdErr?.message);
    }

    // Build headers object from message.headers for auto-responder detection.
    const headerObj = {};
    try {
      if (message?.headers && typeof message.headers.forEach === "function") {
        message.headers.forEach((v, k) => { headerObj[k] = v; });
      } else if (message?.headers && typeof message.headers.entries === "function") {
        for (const [k, v] of message.headers.entries()) headerObj[k] = v;
      }
    } catch { /* ignore */ }
    // Auto-reply
    const { processInboundAutoReply } = await import("../inbound-auto-reply.js");
    await processInboundAutoReply(env, db, {
      fromEmail: from, toEmail: to, subject, text, intent: summary.classification,
      organizationId: orgId, prospectId, headers: headerObj
    });
  } catch (e) {
    console.error("cloudflare_email_handler_error", e?.message);
  }
}
