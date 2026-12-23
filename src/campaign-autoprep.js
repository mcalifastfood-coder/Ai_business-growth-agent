/**
 * Automated draft-campaign preparation.
 *
 * Prepares personalized DRAFT campaigns and messages for prospects that an
 * owner/admin already marked as contact_permitted = 1 and that have a verified
 * email. Nothing is approved and nothing is sent: a human must still submit,
 * approve and send. Suppressed, closed, already-drafted and sequence-enrolled
 * prospects are skipped.
 */
import { newId } from "./http.js";
import { createCampaignDraft } from "./campaign-drafts.js";
import { getOrgSettings } from "./store.js";

const DEFAULT_CTA = "Reply to this message if you would like a short call.";
const MAX_PROSPECTS_PER_CAMPAIGN = 25;

function observedNeed(row) {
  const summary = typeof row.need_summary === "string" && row.need_summary.trim() ? row.need_summary.trim().slice(0, 300) : null;
  if (summary) return summary;
  const industry = typeof row.industry === "string" && row.industry.trim() ? row.industry.trim() : "its market";
  const country = typeof row.country === "string" && row.country.trim() ? ` (${row.country.trim()})` : "";
  return `${row.company} is listed in ${industry}${country}.`;
}

/**
 * Prepare one draft campaign for one workspace. Idempotent enough: prospects
 * already in an open draft/review/approved campaign or an active sequence are
 * excluded, so repeated runs do not duplicate them.
 */
export async function prepareDraftCampaignForWorkspace(db, { organizationId, now = new Date(), maxProspects = MAX_PROSPECTS_PER_CAMPAIGN } = {}) {
  if (!db || typeof db.prepare !== "function") return { created: false, reason: "database_not_configured", drafts: 0 };
  const settings = await getOrgSettings(db, organizationId);
  if (Number(settings.automation_paused) === 1) return { created: false, reason: "workspace_paused", drafts: 0 };
  const valueProposition = typeof settings.value_proposition === "string" ? settings.value_proposition.trim() : "";
  if (!valueProposition) return { created: false, reason: "value_proposition_missing", drafts: 0 };
  if (valueProposition.length > 500) return { created: false, reason: "value_proposition_too_long", drafts: 0 };

  const org = await db.prepare("SELECT owner_user_id FROM organizations WHERE id = ? LIMIT 1").bind(organizationId).first();
  if (!org?.owner_user_id) return { created: false, reason: "owner_not_found", drafts: 0 };

  const rowsResult = await db.prepare(`
    SELECT p.id, p.company, p.contact_name, p.email, p.industry, p.country, p.need_summary, p.score
    FROM prospects p
    WHERE p.organization_id = ?
      AND p.contact_permitted = 1
      AND p.email IS NOT NULL
      AND p.status IN ('new', 'qualified')
      AND (p.email_verification_status IS NULL OR p.email_verification_status = 'valid')
      AND NOT EXISTS (
        SELECT 1 FROM suppressions s WHERE s.organization_id = p.organization_id AND lower(s.email) = lower(p.email)
      )
      AND NOT EXISTS (
        SELECT 1 FROM campaign_messages m
        WHERE m.organization_id = p.organization_id AND m.prospect_id = p.id
          AND m.status IN ('draft', 'approved')
      )
      AND NOT EXISTS (
        SELECT 1 FROM sequence_enrollments e
        WHERE e.organization_id = p.organization_id AND e.prospect_id = p.id AND e.status = 'active'
      )
    ORDER BY COALESCE(p.score, 0) DESC, p.created_at ASC
    LIMIT ?
  `).bind(organizationId, Math.max(1, Math.min(MAX_PROSPECTS_PER_CAMPAIGN, Number(maxProspects) || MAX_PROSPECTS_PER_CAMPAIGN))).all();
  const rows = rowsResult?.results ?? [];
  if (rows.length === 0) return { created: false, reason: "no_eligible_prospects", drafts: 0 };

  const nowIso = now.toISOString();
  const campaignId = newId("cmp");
  const name = `Auto draft ${nowIso.slice(0, 10)} — ${rows.length} contacts`;
  const statements = [
    db.prepare(
      `INSERT INTO growth_campaigns (id, organization_id, name, audience, status, value_proposition, call_to_action, created_by_user_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?)`
    ).bind(
      campaignId, organizationId, name,
      [settings.industry, settings.country].filter((v) => typeof v === "string" && v.trim()).join(" / ") || null,
      valueProposition, DEFAULT_CTA, org.owner_user_id, nowIso, nowIso
    )
  ];
  let drafts = 0;
  for (const row of rows) {
    const draft = createCampaignDraft({
      prospect: { company: row.company, contactName: row.contact_name, contactEmail: row.email },
      observedNeed: observedNeed(row),
      valueProposition,
      callToAction: DEFAULT_CTA
    });
    statements.push(db.prepare(
      `INSERT INTO campaign_messages (id, organization_id, campaign_id, prospect_id, recipient_email, subject, body, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?)`
    ).bind(
      newId("msg"), organizationId, campaignId, row.id,
      String(row.email).toLowerCase(), draft.subject, draft.body, nowIso
    ));
    drafts += 1;
  }
  await db.batch(statements);
  return { created: true, reason: "created", campaignId, drafts, status: "draft" };
}

/**
 * Prepare draft campaigns for a bounded set of workspaces in one scheduled
 * cycle. Platform/job pause flags are honored by the caller.
 */
export async function runAutoDraftCampaigns(env, db, { now = new Date(), maxWorkspaces = 2 } = {}) {
  const rows = await db.prepare(`
    SELECT o.id AS organization_id
    FROM organizations o
    LEFT JOIN organization_settings s ON s.organization_id = o.id
    WHERE COALESCE(s.automation_paused, 0) = 0
      AND s.value_proposition IS NOT NULL AND TRIM(s.value_proposition) <> ''
      AND o.plan IN ('starter', 'pro', 'agency')
      AND lower(o.name) NOT LIKE '%e2e%'
    ORDER BY o.created_at ASC LIMIT ?
  `).bind(Math.max(1, Math.min(10, Number(maxWorkspaces) || 2))).all();
  const results = [];
  for (const row of rows?.results ?? []) {
    try {
      const result = await prepareDraftCampaignForWorkspace(db, { organizationId: row.organization_id, now });
      results.push({ organizationId: row.organization_id, ...result });
    } catch (error) {
      results.push({ organizationId: row.organization_id, created: false, reason: "draft_prep_failed", errorCode: error?.code ?? "draft_prep_failed", drafts: 0 });
    }
  }
  return { ran: results.length, results, reason: "ok" };
}

export default { prepareDraftCampaignForWorkspace, runAutoDraftCampaigns };
