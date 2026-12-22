import { ApiError, json, newId, readJson } from "../http.js";
import { normalizeEmail } from "../http.js";
import {
  parseInboundPayload, verifyHmacSignature, verifyResendSignature, classifyInboundEmail
} from "../inbound-email.js";
import { addSuppression } from "../store.js";
import { stopSequencesForProspect } from "../follow-up-sequences.js";
import { recordAudit } from "../audit.js";

function isBounceEvent(eventType) {
  return /bounc/i.test(eventType);
}
function isComplaintEvent(eventType) {
  return /complain/i.test(eventType);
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

async function handleBounceOrComplaint(db, { parsed, payload, organizationId, prospectId, campaignId, eventType, now, nowIso }) {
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
      "UPDATE send_queue SET status = ? , error = ? WHERE organization_id = ? AND lower(to_email) = ? AND status = 'sent'"
    ).bind(isComplaint ? "complained" : "bounced", reason, organizationId, address));
    statements.push(db.prepare(
      "UPDATE campaign_messages SET status = 'excluded', exclusion_reason = ? WHERE organization_id = ? AND lower(recipient_email) = ? AND status IN ('draft', 'approved')"
    ).bind(reason, organizationId, address));
    await db.batch(statements);
    if (prospectId) {
      sequencesStopped = await stopSequencesForProspect(db, { organizationId, prospectId, status: "stopped", reason, now });
      tasksCancelled = await cancelOpenTasks(db, organizationId, prospectId, nowIso);
    }
  }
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
    : (typeof payload.event === "string" ? payload.event : (typeof payload.notificationType === "string" ? payload.notificationType : (typeof payload.eventType === "string" ? payload.eventType : "reply")));
  const bounce = isBounceEvent(rawEventType);
  const complaint = isComplaintEvent(rawEventType);
  const eventType = bounce ? "bounce" : complaint ? "complaint" : "reply";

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

  // Dedup by provider event id (email_id or event id).
  const dedupeId = parsed.providerEventId || payload?.id || null;
  if (dedupeId) {
    const existing = await db.prepare("SELECT id FROM inbound_emails WHERE provider_event_id = ?").bind(dedupeId).first();
    if (existing) return json({ ok: true, duplicate: true, id: existing.id });
  }

  const matchAddress = bounce || complaint ? normalizeEmail(parsed.to || parsed.from) : normalizeEmail(parsed.from);
  const match = await resolveMatch(db, matchAddress);
  const now = new Date();
  const nowIso = now.toISOString();
  const id = newId("inb");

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

  if (eventType !== "reply") {
    const result = await handleBounceOrComplaint(db, {
      parsed, payload, organizationId: match.organizationId, prospectId: match.prospectId,
      campaignId: match.campaignId, eventType, now, nowIso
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
