import { ApiError, json, readJson } from "../http.js";
import { requireSession, requireAction } from "../session-guard.js";
import { getOrgSettings } from "../store.js";
import { newId } from "../http.js";
import { verifyEmailWithProviders } from "../email-verification.js";
import { scoreLead } from "../lead-qualification.js";

const MAX_TRAINING = 5;

function isRealEmail(email) {
  if (typeof email !== "string" || !email.trim()) return false;
  const e = email.trim().toLowerCase();
  if (e.includes("example.com") || e.includes("guerrillamail") || e.includes("test")) return false;
  return /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(e);
}

export async function handleTrainingRun(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "create");
  const db = env?.DB;
  if (!db) throw new ApiError(503, "database_not_configured", "Database is not configured.");
  const orgId = auth.principal.tenantId;

  const settings = await getOrgSettings(db, orgId);
  if (Number(settings.panic_stopped) === 1) throw new ApiError(409, "panic_stopped", "Outreach is stopped. Clear panic first.");

  const body = await readJson(request).catch(() => ({}));
  const requested = Number.isSafeInteger(body?.limit) ? Math.max(1, Math.min(MAX_TRAINING, body.limit)) : MAX_TRAINING;

  // Pick up to N real prospects with emails (prefer those not already drafted).
  const rowsResult = await db.prepare(`
    SELECT p.id, p.company, p.contact_name, p.email, p.industry, p.country, p.website, p.score
    FROM prospects p
    WHERE p.organization_id = ?
      AND p.email IS NOT NULL
    ORDER BY COALESCE(p.score, 0) DESC, p.created_at ASC
    LIMIT ?
  `).bind(orgId, requested * 4).all();
  const candidates = (rowsResult?.results ?? []).filter((r) => isRealEmail(r.email)).slice(0, requested);

  const nowIso = new Date().toISOString();
  const errors = [];
  const samples = [];
  let processed = 0;
  let generated = 0;

  if (candidates.length === 0) {
    return json({ ok: true, processed: 0, generated: 0, errors: ["no_eligible_real_prospects"], campaignId: null, samples: [] }, 200);
  }

  let valueProposition = (typeof settings.value_proposition === "string" && settings.value_proposition.trim())
    ? settings.value_proposition.trim()
    : "ScaleFlow uses 6 AI agents to automate prospect discovery, email verification, qualification, and follow-up — so you spend time closing, not searching.";
  // Persist a default value proposition if the workspace had none.
  if (!(typeof settings.value_proposition === "string" && settings.value_proposition.trim())) {
    try {
      await db.prepare("INSERT OR IGNORE INTO organization_settings (organization_id, timezone, automation_paused, updated_at) VALUES (?, 'UTC', 0, ?)").bind(orgId, nowIso).run();
      await db.prepare("UPDATE organization_settings SET value_proposition = ?, updated_at = ? WHERE organization_id = ?").bind(valueProposition, nowIso, orgId).run();
    } catch (e) { /* non-fatal */ }
  }

  const campaignId = newId("cmp");
  const statements = [
    db.prepare(
      `INSERT INTO growth_campaigns (id, organization_id, name, audience, status, value_proposition, call_to_action, created_by_user_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?)`
    ).bind(
      campaignId, orgId, `Training Mode - ${candidates.length} prospects`,
      [settings.industry, settings.country].filter((v) => typeof v === "string" && v.trim()).join(" / ") || null,
      valueProposition, "Reply to this message if you would like a short call.", auth.principal.userId, nowIso, nowIso
    )
  ];

  for (const row of candidates) {
    processed += 1;
    const email = String(row.email).trim().toLowerCase();
    let verificationStatus = "unknown";
    let verified = false;
    try {
      const v = await verifyEmailWithProviders(email, { env, db, organizationId: orgId, now: new Date() });
      verificationStatus = v?.status || "unknown";
      verified = Boolean(v?.verified);
    } catch (e) {
      errors.push(`${row.company}: verification_error`);
      verificationStatus = "unknown";
    }

    // Qualification score (best-effort).
    let score = row.score ?? null;
    try {
      const q = scoreLead({
        company: { name: row.company, website: row.website, country: row.country, industry: row.industry },
        contact: { name: row.contact_name, title: null, email, emailStatus: verificationStatus, roleBased: false },
        signals: [],
        identityVerified: Boolean(row.website),
        now: new Date()
      });
      score = q?.score ?? score;
    } catch (e) {
      // scoring failure is non-fatal for training
    }

    // Generate a rich, personalized draft email (never sent).
    const polarUrl = (typeof env?.POLAR_CHECKOUT_URL === "string" && env.POLAR_CHECKOUT_URL.trim())
      ? env.POLAR_CHECKOUT_URL.trim()
      : "https://polar.sh/checkout";
    const origin = "https://ai-business-growth-agent.mcali-fastfood1.workers.dev";
    const pricingUrl = `${origin}/pricing`;
    const unsubscribeUrl = `${origin}/unsubscribe`;
    const contactName = row.contact_name && String(row.contact_name).trim() ? String(row.contact_name).trim() : "there";
    const industry = row.industry && String(row.industry).trim() ? String(row.industry).trim() : "your industry";
    const subject = `A possible way to support ${row.company}`;
    const body = [
      `Hello ${contactName},`,
      "",
      `I came across ${row.company} and noted your work in ${industry}. Many teams in this space spend too much time searching for prospects instead of talking to them.`,
      "",
      `ScaleFlow is an AI business growth agent with 6 specialized agents that automate the full outreach pipeline: prospect discovery, email verification, lead qualification, personalized email generation, and follow-up scheduling. It finds real, verified business contacts and prepares review-ready drafts — you stay in control of every send.`,
      "",
      valueProposition,
      "",
      `Founding access: USD 149 one-time for 365 days (first 100 companies). No auto-renew.`,
      `Buy now: ${polarUrl}`,
      `Pricing and plans: ${pricingUrl}`,
      "",
      `If this is not relevant to ${row.company}, please disregard this message.`,
      "",
      `Legal basis: This message is sent based on publicly published business contact data for B2B research. Contact is not permitted until you opt in.`,
      "",
      `Unsubscribe: ${unsubscribeUrl}`
    ].join("\n");
    const draft = { subject, body, status: "draft", humanReviewRequired: true, outreachAuthorized: false, recipient: email };

    statements.push(db.prepare(
      `INSERT INTO campaign_messages (id, organization_id, campaign_id, prospect_id, recipient_email, subject, body, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?)`
    ).bind(newId("msg"), orgId, campaignId, row.id, email, draft.subject, draft.body, nowIso));
    generated += 1;
    samples.push({ company: row.company, email, subject: draft.subject, body: draft.body.slice(0, 280), verificationStatus, verified, score });

    // Update prospect verification status (best-effort).
    try {
      await db.prepare("UPDATE prospects SET email_verification_status = ?, updated_at = ? WHERE id = ? AND organization_id = ?")
        .bind(verificationStatus, nowIso, row.id, orgId).run();
    } catch (e) { /* non-fatal */ }
  }

  await db.batch(statements);

  // Mark training completed.
  try {
    await db.prepare("UPDATE organization_settings SET training_mode = 1, training_completed_at = ?, updated_at = ? WHERE organization_id = ?")
      .bind(nowIso, nowIso, orgId).run();
  } catch (e) { /* non-fatal */ }

  return json({
    ok: true,
    processed,
    generated,
    errors,
    campaignId,
    samples,
    note: "Training mode generates drafts only. No email was sent."
  }, 201);
}

export async function handleOutreachControlsGet(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "read");
  const db = env?.DB;
  if (!db) throw new ApiError(503, "database_not_configured", "Database is not configured.");
  const settings = await getOrgSettings(db, auth.principal.tenantId);
  return json({
    ok: true,
    trainingMode: Number(settings.training_mode) === 1,
    autoSend: Number(settings.auto_send_enabled) === 1,
    dailyLimit: Number(settings.outreach_daily_limit) || 100,
    panicStopped: Number(settings.panic_stopped) === 1,
    trainingCompletedAt: settings.training_completed_at || null,
    autoSendApprovedAt: settings.auto_send_approved_at || null
  });
}

export async function handleOutreachControlsUpdate(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "update");
  const db = env?.DB;
  if (!db) throw new ApiError(503, "database_not_configured", "Database is not configured.");
  const orgId = auth.principal.tenantId;
  const body = await readJson(request);
  const nowIso = new Date().toISOString();
  await db.prepare("INSERT OR IGNORE INTO organization_settings (organization_id, timezone, automation_paused, updated_at) VALUES (?, 'UTC', 0, ?)").bind(orgId, nowIso).run();

  if (typeof body.trainingMode === "boolean") {
    await db.prepare("UPDATE organization_settings SET training_mode = ?, updated_at = ? WHERE organization_id = ?").bind(body.trainingMode ? 1 : 0, nowIso, orgId).run();
  }
  if (typeof body.autoSend === "boolean") {
    // Auto-send can only be enabled after training completed and not panicked.
    if (body.autoSend === true) {
      const s = await getOrgSettings(db, orgId);
      if (Number(s.training_completed_at ? 1 : 0) === 0) throw new ApiError(409, "training_not_completed", "Complete training mode first.");
      if (Number(s.panic_stopped) === 1) throw new ApiError(409, "panic_stopped", "Clear panic stop first.");
    }
    await db.prepare("UPDATE organization_settings SET auto_send_enabled = ?, updated_at = ? WHERE organization_id = ?").bind(body.autoSend ? 1 : 0, nowIso, orgId).run();
    if (body.autoSend === true) {
      await db.prepare("UPDATE organization_settings SET auto_send_approved_at = ?, auto_send_approved_by = ?, updated_at = ? WHERE organization_id = ?").bind(nowIso, auth.principal.userId, nowIso, orgId).run();
    }
  }
  if (typeof body.dailyLimit === "number" && Number.isSafeInteger(body.dailyLimit) && body.dailyLimit >= 1 && body.dailyLimit <= 1000) {
    await db.prepare("UPDATE organization_settings SET outreach_daily_limit = ?, updated_at = ? WHERE organization_id = ?").bind(body.dailyLimit, nowIso, orgId).run();
  }
  if (typeof body.panic === "boolean") {
    await db.prepare("UPDATE organization_settings SET panic_stopped = ?, updated_at = ? WHERE organization_id = ?").bind(body.panic ? 1 : 0, nowIso, orgId).run();
    if (body.panic === true) {
      await db.prepare("UPDATE organization_settings SET auto_send_enabled = 0, updated_at = ? WHERE organization_id = ?").bind(nowIso, orgId).run();
    }
  }
  return json({ ok: true });
}

export async function handleApproveAllAutoSend(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "update");
  const db = env?.DB;
  if (!db) throw new ApiError(503, "database_not_configured", "Database is not configured.");
  const orgId = auth.principal.tenantId;
  const settings = await getOrgSettings(db, orgId);
  if (!settings.training_completed_at) throw new ApiError(409, "training_not_completed", "Training mode must be completed first.");
  if (Number(settings.panic_stopped) === 1) throw new ApiError(409, "panic_stopped", "Clear panic stop first.");
  const nowIso = new Date().toISOString();
  await db.prepare("INSERT OR IGNORE INTO organization_settings (organization_id, timezone, automation_paused, updated_at) VALUES (?, 'UTC', 0, ?)").bind(orgId, nowIso).run();
  await db.prepare("UPDATE organization_settings SET auto_send_enabled = 1, auto_send_approved_at = ?, auto_send_approved_by = ?, updated_at = ? WHERE organization_id = ?")
    .bind(nowIso, auth.principal.userId, nowIso, orgId).run();
  return json({ ok: true, autoSend: true, approvedAt: nowIso });
}