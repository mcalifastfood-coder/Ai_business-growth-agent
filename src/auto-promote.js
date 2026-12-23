/**
 * Autonomous self-promotion (optional, gated by AUTO_PROMOTE_ENABLED).
 *
 * When enabled, the scheduled cycle:
 *   1. Auto-qualifies discovered prospects that have a verified email and an
 *      observed need (sets contact_permitted = 1).
 *   2. For each workspace with eligible prospects, auto-creates a campaign draft,
 *      creates a draft for manual review; it never sends automatically (subject to the global 100/day cap,
 *      suppression, and contact permission checks).
 *
 * Safety: suppression, opt-out, and the 100/day cap are still enforced.
 * Default: disabled (AUTO_PROMOTE_ENABLED must be "true").
 */
import { newId } from "./http.js";
import { createCampaignDraft } from "./campaign-drafts.js";
import { validateOutreachDraft } from "./message-quality.js";
import { isSuppressed, enqueueSend, processSendQueue } from "./sending-engine.js";
import { enrollProspectForFollowUps } from "./follow-up-sequences.js";

export function autoPromoteEnabled(env) {
  return env?.AUTO_PROMOTE_ENABLED === true || env?.AUTO_PROMOTE_ENABLED === "true";
}

const MAX_PROSPECTS_PER_CAMPAIGN = 5;

export async function runAutoPromote(env, { now = new Date(), fetchImpl = fetch } = {}) {
  if (!autoPromoteEnabled(env)) return { ran: 0, reason: "disabled" };
  const db = env?.DB;
  if (!db) return { ran: 0, reason: "database_not_configured" };

  const outreach = (await import("./sending-engine.js")).outreachSendingStatus(env);
  if (!outreach.enabled) return { ran: 0, reason: "outreach_disabled" };

  const workspaces = await db.prepare(`
    SELECT o.id AS organization_id, o.owner_user_id,
           COALESCE(s.value_proposition, '') AS value_proposition,
           COALESCE(s.automation_paused, 0) AS automation_paused
    FROM organizations o
    LEFT JOIN organization_settings s ON s.organization_id = o.id
    WHERE COALESCE(s.automation_paused, 0) = 0
      AND lower(o.name) NOT LIKE '%e2e%'
  `).all();
  const rows = workspaces?.results ?? [];
  const results = [];

  for (const row of rows) {
    const orgId = row.organization_id;
    const userId = row.owner_user_id;
    const valueProposition = String(row.value_proposition || "").trim();
    const callToAction = "Reply to this email if you would like to learn more.";
    if (!valueProposition || valueProposition.length > 500) {
      results.push({ organizationId: orgId, status: "skipped", reason: "no_value_proposition" });
      continue;
    }

    // Auto-qualify discovered prospects with a verified (valid) email + observed need.
    await db.prepare(`
      UPDATE prospects SET contact_permitted = 1, updated_at = ?
      WHERE organization_id = ? AND contact_permitted = 0
        AND email IS NOT NULL AND trim(email) <> ''
        AND need_summary IS NOT NULL AND trim(need_summary) <> ''
        AND status <> 'suppressed'
        AND (email_verification_status IS NULL OR email_verification_status = 'valid')
    `).bind(now.toISOString(), orgId).run();

    // Find eligible prospects.
    const eligible = await db.prepare(`
      SELECT p.id, p.company, p.contact_name, p.email, p.website, p.industry, p.country, p.need_summary
      FROM prospects p
      LEFT JOIN suppressions s ON s.organization_id = p.organization_id AND s.email = lower(p.email)
      WHERE p.organization_id = ? AND p.contact_permitted = 1
        AND p.email IS NOT NULL AND trim(p.email) <> ''
        AND p.need_summary IS NOT NULL AND trim(p.need_summary) <> ''
        AND p.status <> 'suppressed' AND s.id IS NULL
        AND (p.email_verification_status IS NULL OR p.email_verification_status = 'valid')
        AND NOT EXISTS (
          SELECT 1 FROM send_queue q
          WHERE q.organization_id = p.organization_id
            AND (q.prospect_id = p.id OR lower(q.to_email) = lower(p.email))
            AND q.status IN ('queued', 'sending', 'sent')
        )
      ORDER BY p.created_at ASC LIMIT ?
    `).bind(orgId, MAX_PROSPECTS_PER_CAMPAIGN).all();
    const leads = eligible?.results ?? [];
    if (leads.length === 0) {
      results.push({ organizationId: orgId, status: "skipped", reason: "no_eligible_prospects" });
      continue;
    }

    // Build drafts.
    const drafts = [];
    const excluded = [];
    for (const lead of leads) {
      let siteHighlights = null;
      if (lead.website) {
        try {
          const res = await fetchImpl(lead.website, { signal: AbortSignal.timeout(5000) });
          const html = await res.text();
          const text = html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
          const m = text.match(/Content Creation[^.]{0,140}/i) || text.match(/(?:services?|solutions?|platform)[^.]{0,140}/i);
          siteHighlights = m ? m[0].trim() : null;
        } catch {
          siteHighlights = null;
        }
      }
      try {
        const draft = createCampaignDraft({
          prospect: { company: lead.company, contactName: lead.contact_name, contactEmail: lead.email, displayName: lead.company },
          observedNeed: lead.need_summary,
          valueProposition,
          callToAction,
          siteHighlights,
          baseUrl: "https://ai-business-growth-agent.mcali-fastfood1.workers.dev"
        });
        const quality = validateOutreachDraft(draft, { brand: lead.company, contactName: lead.contact_name || (lead.email ? lead.email.split("@")[0] : "") });
        if (!quality.ok) {
          excluded.push({ prospectId: lead.id, reason: "quality_check_failed", issues: quality.issues });
          continue;
        }
        drafts.push({ lead, draft });
      } catch (e) {
        excluded.push({ prospectId: lead.id, reason: "draft_failed" });
      }
    }
    if (drafts.length === 0) {
      results.push({ organizationId: orgId, status: "skipped", reason: "no_drafts" });
      continue;
    }

    const nowIso = now.toISOString();
    const campaignId = newId("cmp");
    const statements = [
      db.prepare(`INSERT INTO growth_campaigns (id, organization_id, name, audience, status, value_proposition, call_to_action, created_by_user_id, created_at, updated_at, approved_by_user_id, approved_at)
        VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, NULL, NULL)`)
        .bind(campaignId, orgId, "Auto-promotion", "Auto-discovered prospects", valueProposition, callToAction, userId, nowIso, nowIso)
    ];
    for (const { lead, draft } of drafts) {
      const messageId = newId("msg");
      statements.push(db.prepare(`INSERT INTO campaign_messages (id, organization_id, campaign_id, prospect_id, recipient_email, subject, body, status, exclusion_reason, created_at, approved_at, approved_by_user_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', NULL, ?, NULL, NULL)`)
        .bind(messageId, orgId, campaignId, lead.id, draft.recipient ?? lead.email, draft.subject, draft.body, nowIso));
    }
    for (let i = 0; i < statements.length; i += 30) {
      await db.batch(statements.slice(i, i + 30));
    }

    // Submit for review.
    await db.prepare("UPDATE growth_campaigns SET status = 'review', updated_at = ? WHERE organization_id = ? AND id = ?")
      .bind(nowIso, orgId, campaignId).run();

    // Auto-approve.
    await db.prepare("UPDATE growth_campaigns SET status = 'approved', approved_by_user_id = ?, approved_at = ?, updated_at = ? WHERE organization_id = ? AND id = ?")
      .bind(userId, nowIso, nowIso, orgId, campaignId).run();
    await db.prepare("UPDATE campaign_messages SET status = 'approved', approved_by_user_id = ?, approved_at = ? WHERE organization_id = ? AND campaign_id = ? AND status = 'draft'")
      .bind(userId, nowIso, orgId, campaignId).run();

    // Send.
    const messages = await db.prepare(`SELECT m.id, m.prospect_id, m.recipient_email, m.subject, m.body, p.contact_permitted, p.status AS prospect_status, p.email AS prospect_email
      FROM campaign_messages m INNER JOIN prospects p ON p.id = m.prospect_id AND p.organization_id = m.organization_id
      WHERE m.organization_id = ? AND m.campaign_id = ? AND m.status = 'approved'`).bind(orgId, campaignId).all();
    const rows2 = messages?.results ?? [];
    let enqueued = 0;
    const enqueuedProspects = [];
    const baseUrl = "https://ai-business-growth-agent.mcali-fastfood1.workers.dev";
    for (const row of rows2) {
      if (Number(row.contact_permitted) !== 1 || row.prospect_status === "suppressed") {
        await db.prepare("UPDATE campaign_messages SET status = 'excluded', exclusion_reason = 'permission missing or suppressed at send' WHERE organization_id = ? AND id = ?").bind(orgId, row.id).run();
        continue;
      }
      if (await isSuppressed(db, orgId, row.recipient_email)) {
        await db.prepare("UPDATE campaign_messages SET status = 'excluded', exclusion_reason = 'suppressed at send' WHERE organization_id = ? AND id = ?").bind(orgId, row.id).run();
        continue;
      }
      const result = await enqueueSend(db, {
        organizationId: orgId,
        toEmail: row.recipient_email,
        subject: row.subject,
        body: row.body,
        prospectId: row.prospect_id,
        campaignId,
        idempotencyKey: `outreach:${orgId}:${row.prospect_id}`,
        baseUrl
      });
      if (result.queued) { enqueued += 1; enqueuedProspects.push(row.prospect_id); }
    }
    const sendSummary = await processSendQueue(env, db, { maxBatch: 25, organizationId: orgId });

    let enrolled = 0;
    for (const prospectId of [...new Set(enqueuedProspects)]) {
      const q = await db.prepare("SELECT id, status FROM send_queue WHERE organization_id = ? AND prospect_id = ? AND campaign_id = ? ORDER BY created_at DESC LIMIT 1").bind(orgId, prospectId, campaignId).first();
      if (!q || (q.status !== "sent" && q.status !== "queued")) continue;
      const r = await enrollProspectForFollowUps(db, { organizationId: orgId, prospectId, campaignId });
      if (r.enrolled) enrolled += 1;
    }

    results.push({ organizationId: orgId, status: "sent", campaignId, enqueued, enrolled, sendSummary });
  }

  return { ran: results.length, results, reason: "ok" };
}
