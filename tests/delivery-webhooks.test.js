import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createTestEnv, TestClient, PASSWORD, uniqueEmail } from "./helpers/harness.js";

const SECRET = "whsec_delivery_webhook_test_secret";

async function signupOwner(env) {
  const client = new TestClient(env, { ip: "203.0.113.85" });
  await client.primeCsrf();
  const res = await client.signup(uniqueEmail("delivery"), PASSWORD, "Delivery Workspace");
  assert.equal(res.status, 201, JSON.stringify(res.data));
  return { client, orgId: res.data.organization.id, userId: res.data.user.id };
}

async function seedProspect(env, { orgId, userId, id, email, status = "new", permitted = 1 }) {
  const now = "2026-12-20T10:00:00.000Z";
  await env.DB.prepare(
    `INSERT INTO prospects (id, organization_id, company, contact_name, email, website, industry, country, source, source_url, collected_at, lawful_basis, contact_permitted, status, created_by_user_id, created_at, updated_at)
     VALUES (?, ?, ?, 'Jane Doe', ?, 'https://acme.example', 'Marketing', 'USA', 'Google Places API', 'https://maps.google.com/?cid=1', ?, 'legitimate_interest', ?, ?, ?, ?, ?)`
  ).bind(id, orgId, `Company ${id}`, email, now, permitted, status, userId, now, now).run();
}

async function seedSend(env, { orgId, prospectId, toEmail, messageId, status = "sent", deliveryStatus = "accepted", idempotencyKey }) {
  const now = "2026-12-20T12:00:00.000Z";
  await env.DB.prepare(
    `INSERT INTO send_queue (id, organization_id, prospect_id, campaign_id, to_email, subject, body, status, idempotency_key, attempts, next_attempt_at, created_at, sent_at, provider_message_id, provider, delivery_status)
     VALUES (?, ?, ?, NULL, ?, 'Hello', 'Body', ?, ?, 1, ?, ?, ?, ?, 'resend', ?)`
  ).bind(`sq_${messageId}`, orgId, prospectId, toEmail, status, idempotencyKey || `idem_${messageId}`, now, now, status === "sent" ? now : null, messageId, deliveryStatus).run();
}

test("delivery, open, click and accepted webhooks update delivery evidence without touching replies or follow-ups", async () => {
  const env = createTestEnv({ INBOUND_WEBHOOK_SECRET: SECRET });
  const { client, orgId, userId } = await signupOwner(env);
  await seedProspect(env, { orgId, userId, id: "prs_d1", email: "jane@acme.example" });
  await seedSend(env, { orgId, prospectId: "prs_d1", toEmail: "jane@acme.example", messageId: "msg_deliv_1" });
  await seedSend(env, { orgId, prospectId: "prs_d1", toEmail: "jane@acme.example", messageId: "msg_open_2" });
  await seedSend(env, { orgId, prospectId: "prs_d1", toEmail: "jane@acme.example", messageId: "msg_sent_3", status: "sending", deliveryStatus: "submitted" });

  const post = async (body) => {
    const raw = JSON.stringify(body);
    const signature = createHmac("sha256", SECRET).update(raw).digest("hex");
    return client.api("POST", "/api/webhooks/inbound", { body: raw, headers: { "x-inbound-signature": signature, "content-type": "application/json" } });
  };

  // Provider acceptance (email.sent) marks a submitted row as accepted only.
  await env.DB.prepare("UPDATE send_queue SET status = 'sent', sent_at = '2026-12-20T12:00:00.000Z' WHERE id = 'sq_msg_sent_3'").run();
  const accepted = await post({ type: "email.sent", data: { email_id: "msg_sent_3", to: ["jane@acme.example"] } });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.data));
  assert.equal(accepted.data.eventType, "accepted");
  assert.equal(accepted.data.deliveryStatus, "accepted");
  assert.equal(accepted.data.deliveryUpdated, true);

  const delivered = await post({ type: "email.delivered", data: { email_id: "msg_deliv_1", to: ["jane@acme.example"] } });
  assert.equal(delivered.status, 200, JSON.stringify(delivered.data));
  assert.equal(delivered.data.eventType, "delivered");
  assert.equal(delivered.data.deliveryStatus, "delivered");
  assert.equal(delivered.data.deliveryUpdated, true);
  assert.equal(delivered.data.taskCreated, false);
  assert.equal(delivered.data.sequencesStopped, 0);
  const row1 = await env.DB.prepare("SELECT delivery_status, status FROM send_queue WHERE id = 'sq_msg_deliv_1'").first();
  assert.equal(row1.delivery_status, "delivered");
  assert.equal(row1.status, "sent");

  // Duplicate provider event id is acknowledged as duplicate.
  const duplicate = await post({ type: "email.delivered", data: { email_id: "msg_deliv_1", to: ["jane@acme.example"] } });
  assert.equal(duplicate.status, 200);
  assert.equal(duplicate.data.duplicate, true);

  // Opened on an accepted row marks opened; a late delivered event never downgrades it.
  const opened = await post({ type: "email.opened", data: { email_id: "msg_open_2", to: ["jane@acme.example"] } });
  assert.equal(opened.status, 200, JSON.stringify(opened.data));
  assert.equal(opened.data.deliveryStatus, "opened");
  assert.equal(opened.data.deliveryUpdated, true);
  const lateDelivered = await post({ type: "email.delivered", data: { email_id: "msg_open_2", to: ["jane@acme.example"] } });
  assert.equal(lateDelivered.status, 200);
  assert.equal(lateDelivered.data.deliveryUpdated, false);
  assert.equal(lateDelivered.data.deliveryStatus, "opened");
  const row2 = await env.DB.prepare("SELECT delivery_status FROM send_queue WHERE id = 'sq_msg_open_2'").first();
  assert.equal(row2.delivery_status, "opened");

  // Delivery events do not create reply tasks, don't suppress and don't change the prospect.
  const tasks = await env.DB.prepare("SELECT COUNT(*) AS total FROM follow_up_tasks WHERE organization_id = ?").bind(orgId).first();
  assert.equal(Number(tasks.total), 0);
  const activities = await env.DB.prepare("SELECT COUNT(*) AS total FROM prospect_activities WHERE organization_id = ? AND type = 'incoming_reply'").bind(orgId).first();
  assert.equal(Number(activities.total), 0);
  const prospect = await env.DB.prepare("SELECT status, contact_permitted FROM prospects WHERE id = 'prs_d1'").first();
  assert.equal(prospect.status, "new");
  assert.equal(Number(prospect.contact_permitted), 1);
  const suppressions = await env.DB.prepare("SELECT COUNT(*) AS total FROM suppressions WHERE organization_id = ?").bind(orgId).first();
  assert.equal(Number(suppressions.total), 0);

  // Stored as delivery events, not replies.
  const inbound = (await env.DB.prepare("SELECT event_type, classification FROM inbound_emails WHERE organization_id = ? ORDER BY received_at").bind(orgId).all()).results;
  assert.equal(inbound.every((e) => e.event_type !== "reply"), true);
  assert.equal(inbound.some((e) => e.event_type === "delivered" && e.classification === "delivered"), true);
  assert.equal(inbound.some((e) => e.event_type === "opened"), true);
  const webhooks = await env.DB.prepare("SELECT event_type FROM provider_webhook_events").all();
  assert.ok(webhooks.results.some((w) => w.event_type === "email.delivered"));
});

test("bounce webhook still suppresses the contact, stops follow-ups and records delivery_status", async () => {
  const env = createTestEnv({ INBOUND_WEBHOOK_SECRET: SECRET });
  const { client, orgId, userId } = await signupOwner(env);
  await seedProspect(env, { orgId, userId, id: "prs_b1", email: "bounce@acme.example" });
  await seedSend(env, { orgId, prospectId: "prs_b1", toEmail: "bounce@acme.example", messageId: "msg_bounce_1" });
  const raw = JSON.stringify({ type: "email.bounced", data: { email_id: "msg_bounce_1", to: ["bounce@acme.example"] } });
  const signature = createHmac("sha256", SECRET).update(raw).digest("hex");
  const res = await client.api("POST", "/api/webhooks/inbound", { body: raw, headers: { "x-inbound-signature": signature, "content-type": "application/json" } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.eventType, "bounce");
  assert.equal(res.data.classification, "bounce");
  assert.equal(res.data.suppressed, true);
  const prospect = await env.DB.prepare("SELECT status, contact_permitted FROM prospects WHERE id = 'prs_b1'").first();
  assert.equal(prospect.status, "suppressed");
  assert.equal(Number(prospect.contact_permitted), 0);
  const suppression = await env.DB.prepare("SELECT reason FROM suppressions WHERE organization_id = ? AND email = 'bounce@acme.example'").bind(orgId).first();
  assert.ok(suppression);
  const row = await env.DB.prepare("SELECT status, delivery_status FROM send_queue WHERE id = 'sq_msg_bounce_1'").first();
  assert.equal(row.status, "bounced");
  assert.equal(row.delivery_status, "bounced");
  const failed = await env.DB.prepare("SELECT status FROM provider_health WHERE provider = 'resend'").first();
  assert.ok(failed);
});
