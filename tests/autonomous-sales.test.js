import test from "node:test";
import assert from "node:assert/strict";
import { createTestEnv, TestClient, PASSWORD, uniqueEmail } from "./helpers/harness.js";
import {
  extractPublishedEmails, extractDecisionMakers, enrichProspectFromWebsite
} from "../src/prospect-enrichment.js";
import { runProspectDiscovery } from "../src/prospect-discovery.js";
import {
  enqueueSend, processSendQueue, reserveDailySend, getDailySendCount, DAILY_SEND_LIMIT, utcDay
} from "../src/sending-engine.js";
import { runScheduledCycle } from "../src/automation.js";
import { verifyResendSignature } from "../src/inbound-email.js";


async function approveTestSending(db, organizationId) {
  await db.prepare(
    "INSERT INTO organization_settings (organization_id, updated_at, automation_paused, training_mode, auto_send_enabled, panic_stopped, auto_send_approved_at) VALUES (?, datetime('now'), 0, 0, 1, 0, datetime('now')) ON CONFLICT(organization_id) DO UPDATE SET automation_paused = 0, training_mode = 0, auto_send_enabled = 1, panic_stopped = 0, auto_send_approved_at = datetime('now'), updated_at = datetime('now')"
  ).bind(organizationId).run();
}

const VERIFIED = {
  verified: true, syntaxValid: true, disposable: false,
  mx: { ok: true, records: ["10 mx.example.test"], reason: "ok" }, reasons: ["verified"]
};

async function setupWorkspace(env, { name = "Test WS", email = uniqueEmail("auto") } = {}) {
  const client = new TestClient(env, { ip: `203.0.113.${Math.floor(Math.random() * 200) + 10}` });
  await client.primeCsrf();
  const signup = await client.signup(email, PASSWORD, name);
  assert.equal(signup.status, 201, JSON.stringify(signup.data));
  await env.DB.prepare("UPDATE users SET email_verified = 1 WHERE id = ?").bind(signup.data.user.id).run();
  const settings = await client.api("PATCH", "/api/workspace/settings", {
    body: { businessName: name, valueProposition: "We help B2B teams book more qualified calls", country: "US" }
  });
  assert.equal(settings.status, 200, JSON.stringify(settings.data));
  // Explicitly approve isolated test workspaces; production defaults remain fail-closed.
  await approveTestSending(env.DB, signup.data.organization.id);
  return {
    client,
    orgId: signup.data.organization.id,
    userId: signup.data.user.id,
    email: signup.data.user.email
  };
}

async function createProspect(client, overrides = {}) {
  const body = {
    company: "Alpha Software Inc",
    contactName: "Jane Doe",
    email: "lead@alpha.example",
    website: "https://alpha.example",
    industry: "B2B marketing agency",
    country: "United States",
    needSummary: "Looking to improve outbound pipeline",
    source: "Public business website",
    sourceUrl: "https://alpha.example/contact",
    collectedAt: "2026-12-22T00:00:00.000Z",
    lawfulBasis: "Publicly published business contact; test recipient",
    contactPermitted: true,
    ...overrides
  };
  const response = await client.api("POST", "/api/leads", { body });
  assert.equal(response.status, 201, JSON.stringify(response.data));
  // Test fixture represents a provider-verified recipient; production verification remains provider-gated.
  await client.env.DB.prepare("UPDATE prospects SET email_verification_status = 'valid' WHERE id = ?").bind(response.data.prospect.id).run();
  return response.data.prospect;
}

function signSvix(secret, rawBody, { id = "msg_1", timestamp = null } = {}) {
  return (async () => {
    const ts = timestamp ?? String(Math.floor(Date.now() / 1000));
    const keyText = secret.startsWith("whsec_") ? secret.slice(6) : secret;
    const keyBytes = Uint8Array.from(atob(keyText), (c) => c.charCodeAt(0));
    const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const signed = `${id}.${ts}.${rawBody}`;
    const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(signed));
    const b64 = btoa(String.fromCharCode(...new Uint8Array(sig)));
    return { "svix-id": id, "svix-timestamp": ts, "svix-signature": `v1,${b64}` };
  })();
}

test("enrichment extracts only published emails and listed decision-makers, with MX verification", async () => {
  const html = `<html><body>
    <h1>Contact</h1>
    <p>Jane Doe — Founder &amp; CEO</p>
    <a href="mailto:jane@alpha.example">Email Jane</a>
    <p>General: info@alpha.example</p>
    <p>TAP Portugal CEO</p>
  </body></html>`;
  assert.deepEqual(extractPublishedEmails(html).map((e) => e.email).sort(), ["info@alpha.example", "jane@alpha.example"]);
  const people = extractDecisionMakers(html);
  assert.equal(people[0].name, "Jane Doe");
  assert.match(people[0].title, /Founder/i);
  assert.equal(people.some((person) => /TAP|Portugal/i.test(person.name)), false, "organization names must not be reported as people");

  const fakeFetch = async (url) => {
    if (String(url).startsWith("https://alpha.example")) {
      return new Response(html, { status: 200, headers: { "content-type": "text/html" } });
    }
    return new Response("not found", { status: 404 });
  };
  const result = await enrichProspectFromWebsite({
    website: "https://alpha.example/",
    fetchImpl: fakeFetch,
    findContactPageImpl: null,
    verifyEmailImpl: async (email) => (email === "jane@alpha.example" ? VERIFIED : { verified: false, syntaxValid: true, disposable: false, mx: { ok: false }, reasons: ["no_mx_records"] })
  });
  assert.equal(result.enriched, true);
  assert.equal(result.businessEmail.email, "jane@alpha.example");
  assert.equal(result.businessEmail.mxVerified, true);
  assert.equal(result.decisionMaker.name, "Jane Doe");

  const emptyPage = await enrichProspectFromWebsite({
    website: "https://empty.example/",
    fetchImpl: async () => new Response("<html><body>No contact info</body></html>", { status: 200, headers: { "content-type": "text/html" } }),
    findContactPageImpl: null,
    verifyEmailImpl: async () => VERIFIED
  });
  assert.equal(emptyPage.businessEmail, null, "no email is invented when none is published");
  assert.equal(emptyPage.enriched, false);
});

test("discovery enriches a real published candidate with decision-maker and verified published email", async () => {
  const env = createTestEnv();
  const ws = await setupWorkspace(env, { name: "Discovery Enrich" });
  const wikidata = {
    results: { bindings: [{
      company: { value: "http://www.wikidata.org/entity/Q501" },
      companyLabel: { value: "Gamma Systems Inc" },
      website: { value: "https://gamma.example/" },
      email: { value: "mailto:info@gamma.example" },
      industryLabel: { value: "B2B marketing agency" }
    }] }
  };
  const siteHtml = `<html><body><h2>Leadership</h2><div>Carlos Vega</div><div>Chief Executive Officer</div>
    <a href="mailto:info@gamma.example">info@gamma.example</a><a href="mailto:carlos@gamma.example">carlos@gamma.example</a></body></html>`;
  const fakeFetch = async (url) => {
    const target = String(url);
    if (target.startsWith("https://query.wikidata.org/sparql")) return Response.json(wikidata);
    if (target.startsWith("https://gamma.example")) return new Response(siteHtml, { status: 200, headers: { "content-type": "text/html" } });
    return new Response("not found", { status: 404 });
  };
  const result = await runProspectDiscovery({
    env,
    organizationId: ws.orgId,
    userId: ws.userId,
    country: "US",
    limit: 1,
    fetchImpl: fakeFetch,
    verifyEmailImpl: async () => VERIFIED,
    findContactPageImpl: null
  });
  assert.equal(result.acceptedCount, 1);
  assert.equal(result.importedCount, 1);
  const record = result.records.find((item) => item.verificationStatus === "imported");
  assert.equal(record.enrichment.enriched, true);
  assert.equal(record.enrichment.decisionMaker.name, "Carlos Vega");
  assert.equal(record.businessEmail, "carlos@gamma.example");
  const prospect = await env.DB.prepare("SELECT company, contact_name, email, contact_permitted, score_factors_json FROM prospects WHERE organization_id = ? LIMIT 1").bind(ws.orgId).first();
  assert.equal(prospect.contact_name, "Carlos Vega");
  assert.equal(prospect.email, "carlos@gamma.example");
  assert.equal(Number(prospect.contact_permitted), 0, "discovered prospects remain review-only");
});

test("global daily cap is reserved atomically and stops at 100 sends", async () => {
  const env = createTestEnv();
  const db = env.DB;
  await db.prepare("INSERT INTO users (id, email, password_hash, plan, created_at, email_verified, active_organization_id) VALUES ('u1','u1@test.com','h','starter',datetime('now'),1,'org1')").run();
  await db.prepare("INSERT INTO organizations (id, name, owner_user_id, plan, created_at, updated_at) VALUES ('org1','Org','u1','starter',datetime('now'),datetime('now'))").run();
  await approveTestSending(db, "org1");
  await db.prepare("INSERT INTO organization_memberships (id, user_id, organization_id, role, status, created_at, updated_at) VALUES ('m1','u1','org1','owner','active',datetime('now'),datetime('now'))").run();

  for (let i = 0; i < 105; i++) {
    await db.prepare("INSERT INTO prospects (id,organization_id,company,email,source,source_url,collected_at,lawful_basis,contact_permitted,status,created_by_user_id,created_at,updated_at,email_verification_status) VALUES (?, 'org1', 'Co', ?, 'src', 'https://x.test', datetime('now'), 'Consent', 1, 'qualified', 'u1', datetime('now'), datetime('now'), 'valid')").bind(`plimit${i}`, `lead${i}@domain${i}.test`).run();
    await enqueueSend(db, { organizationId: "org1", prospectId: `plimit${i}`, toEmail: `lead${i}@domain${i}.test`, subject: "Hello", body: "Body", idempotencyKey: `limit-${i}` });
  }
  const summary = await processSendQueue(env, db);
  assert.equal(summary.sent, 100);
  assert.equal(summary.skipped, 0);
  assert.equal(summary.remainingToday, 0);
  assert.equal(await getDailySendCount(db, utcDay()), DAILY_SEND_LIMIT);
  assert.equal(env.EMAIL_CAPTURE.length, 100);
  assert.equal(await reserveDailySend(db), false, "no further slot can be reserved");
  const queued = await db.prepare("SELECT COUNT(*) AS total FROM send_queue WHERE status = 'queued'").first();
  assert.equal(Number(queued.total), 5);
});

test("test allowlist holds non-allowlisted recipients and sends only allowed ones", async () => {
  const env = createTestEnv({ OUTREACH_ENABLED: "true", OUTREACH_TEST_RECIPIENTS: "allowed@test.invalid" });
  const db = env.DB;
  await db.prepare("INSERT INTO users (id, email, password_hash, plan, created_at, email_verified, active_organization_id) VALUES ('u1','u1@test.com','h','starter',datetime('now'),1,'org1')").run();
  await db.prepare("INSERT INTO organizations (id, name, owner_user_id, plan, created_at, updated_at) VALUES ('org1','Org','u1','starter',datetime('now'),datetime('now'))").run();
  await approveTestSending(db, "org1");
  await db.prepare("INSERT INTO organization_memberships (id, user_id, organization_id, role, status, created_at, updated_at) VALUES ('m1','u1','org1','owner','active',datetime('now'),datetime('now'))").run();
  await db.prepare("INSERT INTO prospects (id,organization_id,company,email,source,source_url,collected_at,lawful_basis,contact_permitted,status,created_by_user_id,created_at,updated_at,email_verification_status) VALUES ('pallow1','org1','Co','allowed@test.invalid','src','https://x.test',datetime('now'),'Consent',1,'qualified','u1',datetime('now'),datetime('now'),'valid')").run();
  await db.prepare("INSERT INTO prospects (id,organization_id,company,email,source,source_url,collected_at,lawful_basis,contact_permitted,status,created_by_user_id,created_at,updated_at,email_verification_status) VALUES ('pallow2','org1','Co','real-customer@corp.test','src','https://x.test',datetime('now'),'Consent',1,'qualified','u1',datetime('now'),datetime('now'),'valid')").run();
  await enqueueSend(db, { organizationId: "org1", prospectId: "pallow1", toEmail: "allowed@test.invalid", subject: "Hello", body: "Body", idempotencyKey: "allow-1" });
  await enqueueSend(db, { organizationId: "org1", prospectId: "pallow2", toEmail: "real-customer@corp.test", subject: "Hello", body: "Body", idempotencyKey: "allow-2" });
  const summary = await processSendQueue(env, db);
  assert.equal(summary.sent, 1);
  assert.equal(summary.skipped, 1);
  const held = await db.prepare("SELECT status, error FROM send_queue WHERE idempotency_key = 'allow-2'").first();
  assert.equal(held.status, "held_allowlist");
  assert.equal(env.EMAIL_CAPTURE.length, 1);
  assert.equal(env.EMAIL_CAPTURE[0].to, "allowed@test.invalid");
});

test("campaign send delivers via Resend stub, enrolls follow-ups and sequence runs to completion", async () => {
  const sentPayloads = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith("https://api.resend.com/emails")) {
      sentPayloads.push(JSON.parse(init.body));
      return Response.json({ id: `re_msg_${sentPayloads.length}` });
    }
    return originalFetch(url, init);
  };
  try {
    const env = createTestEnv({
      EMAIL_PROVIDER: "resend",
      EMAIL_API_KEY: "re_test_key",
      EMAIL_FROM: "growth@smartmortgagecalc.space",
      OUTREACH_ENABLED: "true",
      OUTREACH_TEST_RECIPIENTS: "lead@alpha.example"
    });
    const ws = await setupWorkspace(env, { name: "Campaign Send" });
    const prospect = await createProspect(ws.client);
    const created = await ws.client.api("POST", "/api/campaigns", {
      body: { name: "Q4 outreach", callToAction: "Reply to book a call", leadIds: [prospect.id] }
    });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const campaignId = created.data.campaign.id;
    assert.equal((await ws.client.api("POST", `/api/campaigns/${campaignId}/submit`, { body: {} })).status, 200);
    const approved = await ws.client.api("POST", `/api/campaigns/${campaignId}/approve`, { body: { confirm: true } });
    assert.equal(approved.status, 200, JSON.stringify(approved.data));
    assert.equal(approved.data.sending, "test_allowlist");
    sentPayloads.length = 0; // ignore the signup verification email

    const send = await ws.client.api("POST", `/api/campaigns/${campaignId}/send`, { body: {} });
    assert.equal(send.status, 200, JSON.stringify(send.data));
    assert.equal(send.data.enqueued, 1);
    assert.equal(send.data.sendSummary.sent, 1);
    assert.equal(send.data.enrolledInFollowUps, 1);
    assert.equal(sentPayloads.length, 1);
    assert.match(sentPayloads[0].text, /unsubscribe/i);
    const enrollment = await env.DB.prepare("SELECT id, status, step FROM sequence_enrollments WHERE organization_id = ?").bind(ws.orgId).first();
    assert.equal(enrollment.status, "active");
    assert.equal(Number(enrollment.step), 0);

    // Make step 1 due and run the workspace-owned sequence processor.
    await env.DB.prepare("UPDATE sequence_enrollments SET next_run_at = ? WHERE id = ?")
      .bind(new Date(Date.now() - 60000).toISOString(), enrollment.id).run();
    const step1 = await ws.client.api("POST", "/api/sequences/process", { body: {} });
    assert.equal(step1.status, 200, JSON.stringify(step1.data));
    assert.equal(step1.data.sequences.queued, 1);
    assert.equal(step1.data.sending.sent, 1);
    assert.equal(sentPayloads.length, 2);
    assert.match(sentPayloads[1].subject, /^Re:/);
    const afterStep1 = await env.DB.prepare("SELECT step, status, next_run_at FROM sequence_enrollments WHERE id = ?").bind(enrollment.id).first();
    assert.equal(Number(afterStep1.step), 1);
    assert.equal(afterStep1.status, "active");

    await env.DB.prepare("UPDATE sequence_enrollments SET next_run_at = ? WHERE id = ?")
      .bind(new Date(Date.now() - 60000).toISOString(), enrollment.id).run();
    const step2 = await ws.client.api("POST", "/api/sequences/process", { body: {} });
    assert.equal(step2.data.sequences.queued, 1);
    assert.equal(step2.data.sending.sent, 1);
    assert.equal(sentPayloads.length, 3);
    const completed = await env.DB.prepare("SELECT step, status FROM sequence_enrollments WHERE id = ?").bind(enrollment.id).first();
    assert.equal(Number(completed.step), 2);
    assert.equal(completed.status, "completed");

    const quota = await ws.client.api("GET", "/api/sending/quota");
    assert.equal(quota.status, 200);
    assert.equal(quota.data.dailyLimit, 100);
    assert.equal(quota.data.usedToday, 3);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("inbound reply processing is verified, idempotent, stops sequences, creates a review task and suppresses opt-outs", async () => {
  const secret = `whsec_${btoa("0123456789abcdef0123456789abcdef")}`;
  const env = createTestEnv({ INBOUND_WEBHOOK_SECRET: secret });
  const ws = await setupWorkspace(env, { name: "Inbound WS" });
  const prospect = await createProspect(ws.client);
  await enqueueSend(env.DB, {
    organizationId: ws.orgId, toEmail: prospect.email, subject: "Hello", body: "Body",
    prospectId: prospect.id, campaignId: null, idempotencyKey: "campaign:test:1"
  });
  await env.DB.prepare("UPDATE send_queue SET status = 'sent', sent_at = ? WHERE organization_id = ?").bind(new Date().toISOString(), ws.orgId).run();
  await env.DB.prepare("INSERT INTO sequence_enrollments (id, organization_id, prospect_id, campaign_id, status, step, next_run_at, created_at, updated_at) VALUES ('seq_test_1', ?, ?, NULL, 'active', 0, ?, ?, ?)")
    .bind(ws.orgId, prospect.id, new Date(Date.now() + 3600000).toISOString(), new Date().toISOString(), new Date().toISOString()).run();

  const postInbound = async (payload, { badSignature = false } = {}) => {
    const raw = JSON.stringify(payload);
    const headers = await signSvix(secret, raw, { id: payload.id ?? payload.data.email_id ?? "evt" });
    if (badSignature) headers["svix-signature"] = "v1,AAAA";
    headers.origin = "https://app.test";
    const request = new Request("https://app.test/api/webhooks/inbound", { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: raw });
    const { handleApi } = await import("../src/api.js");
    const response = await handleApi(request, env, new URL(request.url));
    let data = null;
    try { data = await response.json(); } catch { data = null; }
    return { status: response.status, data };
  };

  const reply = {
    id: "evt_reply_1",
    type: "email.received",
    data: { email_id: "evt_reply_1", from: "Jane Doe <lead@alpha.example>", to: ["reply@smartmortgagecalc.space"], subject: "Re: Hello", text: "Interested, please tell me more about a demo" }
  };
  const first = await postInbound(reply);
  assert.equal(first.status, 200, JSON.stringify(first.data));
  assert.equal(first.data.classification, "interested");
  assert.equal(first.data.sequencesStopped, 1);
  assert.equal(first.data.taskCreated, true);
  assert.equal(first.data.organizationId, ws.orgId);
  const seq = await env.DB.prepare("SELECT status, stopped_reason FROM sequence_enrollments WHERE id = 'seq_test_1'").first();
  assert.equal(seq.status, "replied");
  assert.match(seq.stopped_reason, /reply:interested/);
  const prospectRow = await env.DB.prepare("SELECT status FROM prospects WHERE id = ?").bind(prospect.id).first();
  assert.equal(prospectRow.status, "in_conversation");
  const activityCount = await env.DB.prepare("SELECT COUNT(*) AS total FROM prospect_activities WHERE organization_id = ? AND type = 'incoming_reply'").bind(ws.orgId).first();
  assert.equal(Number(activityCount.total), 1);
  const task = await env.DB.prepare("SELECT title, priority FROM follow_up_tasks WHERE organization_id = ? AND prospect_id = ?").bind(ws.orgId, prospect.id).first();
  assert.equal(task.priority, "high");
  assert.match(task.title, /interested/i);

  const duplicate = await postInbound(reply);
  assert.equal(duplicate.status, 200);
  assert.equal(duplicate.data.duplicate, true);
  const activityCountAfter = await env.DB.prepare("SELECT COUNT(*) AS total FROM prospect_activities WHERE organization_id = ? AND type = 'incoming_reply'").bind(ws.orgId).first();
  assert.equal(Number(activityCountAfter.total), 1, "duplicate webhook must not duplicate side effects");

  const bad = await postInbound({ ...reply, id: "evt_bad" }, { badSignature: true });
  assert.equal(bad.status, 401);
  assert.equal(bad.data.code, "invalid_signature");

  const optOut = await postInbound({
    id: "evt_opt_out_1", type: "email.received",
    data: { email_id: "evt_opt_out_1", from: "lead@alpha.example", to: ["reply@smartmortgagecalc.space"], subject: "Re: Hello", text: "Please unsubscribe me" }
  });
  assert.equal(optOut.status, 200, JSON.stringify(optOut.data));
  assert.equal(optOut.data.classification, "opt_out");
  assert.equal(optOut.data.suppressed, true);
  const suppression = await env.DB.prepare("SELECT reason FROM suppressions WHERE organization_id = ? AND email = ?").bind(ws.orgId, "lead@alpha.example").first();
  assert.equal(suppression.reason, "Reply opt-out");
  const suppressedProspect = await env.DB.prepare("SELECT status, contact_permitted FROM prospects WHERE id = ?").bind(prospect.id).first();
  assert.equal(suppressedProspect.status, "suppressed");
  assert.equal(Number(suppressedProspect.contact_permitted), 0);

  const env2 = createTestEnv();
  const signedRaw = JSON.stringify(reply);
  const headers2 = await signSvix(secret, signedRaw, { id: "evt_nosecret" });
  const req2 = new Request("https://app.test/api/webhooks/inbound", { method: "POST", headers: { ...headers2, "content-type": "application/json" }, body: signedRaw });
  const { handleApi } = await import("../src/api.js");
  const res2 = await handleApi(req2, env2, new URL(req2.url));
  assert.equal(res2.status, 503);
  assert.equal((await res2.json()).code, "inbound_not_configured");
});

test("bounce webhook suppresses the recipient and stops its sequence", async () => {
  const secret = "inbound-test-secret-key";
  const env = createTestEnv({ INBOUND_WEBHOOK_SECRET: secret });
  const ws = await setupWorkspace(env, { name: "Bounce WS" });
  const prospect = await createProspect(ws.client, { email: "bounce@alpha.example" });
  await enqueueSend(env.DB, { organizationId: ws.orgId, toEmail: prospect.email, subject: "Hi", body: "Body", prospectId: prospect.id, idempotencyKey: "campaign:b:1" });
  await env.DB.prepare("UPDATE send_queue SET status = 'sent', sent_at = ? WHERE organization_id = ?").bind(new Date().toISOString(), ws.orgId).run();
  await env.DB.prepare("INSERT INTO sequence_enrollments (id, organization_id, prospect_id, campaign_id, status, step, next_run_at, created_at, updated_at) VALUES ('seq_bounce', ?, ?, NULL, 'active', 0, ?, ?, ?)")
    .bind(ws.orgId, prospect.id, new Date().toISOString(), new Date().toISOString(), new Date().toISOString()).run();

  const raw = JSON.stringify({ id: "evt_bounce_1", type: "email.bounced", data: { email_id: "evt_bounce_1", to: ["bounce@alpha.example"] } });
  const subtle = crypto.subtle;
  const key = await subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await subtle.sign("HMAC", key, new TextEncoder().encode(raw));
  const hex = [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const request = new Request("https://app.test/api/webhooks/inbound", {
    method: "POST",
    headers: { "content-type": "application/json", "x-inbound-signature": hex },
    body: raw
  });
  const { handleApi } = await import("../src/api.js");
  const response = await handleApi(request, env, new URL(request.url));
  const data = await response.json();
  assert.equal(response.status, 200, JSON.stringify(data));
  assert.equal(data.eventType, "bounce");
  assert.equal(data.suppressed, true);
  assert.equal(data.sequencesStopped, 1);
  const suppression = await env.DB.prepare("SELECT reason FROM suppressions WHERE organization_id = ? AND email = ?").bind(ws.orgId, "bounce@alpha.example").first();
  assert.equal(suppression.reason, "Email bounce");
  const seq = await env.DB.prepare("SELECT status FROM sequence_enrollments WHERE id = 'seq_bounce'").first();
  assert.equal(seq.status, "stopped");
  const queue = await env.DB.prepare("SELECT status FROM send_queue WHERE organization_id = ? AND to_email = ?").bind(ws.orgId, "bounce@alpha.example").first();
  assert.equal(queue.status, "bounced");
});

test("scheduled automation runs real discovery once per 24h, enqueues sequences and processes the queue", async () => {
  const env = createTestEnv({ OUTREACH_ENABLED: "false" });
  const ws = await setupWorkspace(env, { name: "Scheduled WS" });
  const wikidata = {
    results: { bindings: [{
      company: { value: "http://www.wikidata.org/entity/Q777" },
      companyLabel: { value: "Delta Robotics Inc" },
      website: { value: "https://delta.example/" },
      email: { value: "mailto:hello@delta.example" },
      industryLabel: { value: "B2B marketing agency" }
    }] }
  };
  const fakeFetch = async (url) => {
    const target = String(url);
    if (target.startsWith("https://query.wikidata.org/sparql")) return Response.json(wikidata);
    if (target.startsWith("https://delta.example")) {
      return new Response("<html><body><p>Sofia Marino — Founder</p><a href='mailto:sofia@delta.example'>sofia@delta.example</a></body></html>", { status: 200, headers: { "content-type": "text/html" } });
    }
    return new Response("not found", { status: 404 });
  };
  const now = new Date();
  const first = await runScheduledCycle(env, {
    now, maxDiscoveryWorkspaces: 5, fetchImpl: fakeFetch,
    verifyEmailImpl: async () => VERIFIED, findContactPageImpl: null
  });
  assert.equal(first.ok, true);
  assert.equal(first.discovery.ran, 1);
  assert.equal(first.discovery.results[0].organizationId, ws.orgId);
  assert.equal(first.discovery.results[0].importedCount, 1);
  const run = await env.DB.prepare("SELECT trigger_source, status, imported_count FROM discovery_runs WHERE organization_id = ?").bind(ws.orgId).first();
  assert.equal(run.trigger_source, "scheduled");
  assert.equal(run.status, "completed");
  assert.equal(Number(run.imported_count), 1);
  const prospect = await env.DB.prepare("SELECT contact_name, email, contact_permitted FROM prospects WHERE organization_id = ?").bind(ws.orgId).first();
  assert.equal(prospect.contact_name, "Sofia Marino");
  assert.equal(prospect.email, "sofia@delta.example");
  assert.equal(Number(prospect.contact_permitted), 0);

  const second = await runScheduledCycle(env, { now: new Date(now.getTime() + 60 * 60 * 1000), maxDiscoveryWorkspaces: 5, fetchImpl: fakeFetch, verifyEmailImpl: async () => VERIFIED, findContactPageImpl: null });
  assert.equal(second.discovery.ran, 0, "discovery does not rerun within 24 hours");
});

test("verifyResendSignature accepts a valid Svix signature and rejects tampering or old timestamps", async () => {
  const secret = `whsec_${btoa("0123456789abcdef0123456789abcdef")}`;
  const raw = "{\"hello\":\"world\"}";
  const headers = await signSvix(secret, raw, { id: "msg_abc" });
  assert.equal(await verifyResendSignature(secret, raw, headers), true);
  assert.equal(await verifyResendSignature(secret, raw + " ", headers), false);
  assert.equal(await verifyResendSignature(secret, raw, { ...headers, "svix-id": "other" }), false);
  assert.equal(await verifyResendSignature(secret, raw, await signSvix(secret, raw, { id: "old", timestamp: String(Math.floor(Date.now() / 1000) - 3600) })), false);
});
