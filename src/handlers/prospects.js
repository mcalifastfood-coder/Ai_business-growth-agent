import {
  ApiError, clientIp, enforceRateLimit, escapeLike, isHttpUrl, isIsoTimestamp, json, newId,
  normalizeEmail, readJson, utcMonth
} from "../http.js";
import { recordAudit } from "../audit.js";
import { validateProspectImport } from "../prospect-import.js";
import { scoreProspect } from "../lead-scoring.js";
import { planFollowUps } from "../follow-up-planner.js";
import { buildGrowthRecommendations } from "../growth-recommendations.js";
import {
  addSuppression, consumeUsage, findSuppressionEmail, getOrganization, getOrgSettings,
  getUsageMap, isValidId, listSuppressedEmails, readPlatformFlags
} from "../store.js";
import { normalizePlan, quotasForPlan } from "../plan-catalog.js";
import { resolveEffectivePlan } from "../entitlements.js";
import { requireSession, requireAction } from "../session-guard.js";

const PROSPECT_STATUSES = new Set(["new", "qualified", "in_conversation", "customer", "closed", "suppressed"]);
const TASK_STATUSES = new Set(["open", "in_progress", "paused", "completed", "cancelled"]);
const TASK_PRIORITIES = new Set(["low", "normal", "high"]);
const MAX_PAGE_SIZE = 100;

function safeParse(text) {
  if (typeof text !== "string" || !text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function publicProspect(row) {
  return {
    id: row.id,
    company: row.company,
    contactName: row.contact_name ?? null,
    email: row.email ?? null,
    website: row.website ?? null,
    industry: row.industry ?? null,
    country: row.country ?? null,
    needSummary: row.need_summary ?? null,
    source: row.source,
    sourceUrl: row.source_url,
    collectedAt: row.collected_at,
    lawfulBasis: row.lawful_basis,
    contactPermitted: Number(row.contact_permitted) === 1,
    status: row.status,
    suppressed: Number(row.is_suppressed ?? 0) === 1 || row.status === "suppressed",
    score: row.score === null || row.score === undefined ? null : Number(row.score),
    scoreFactors: safeParse(row.score_factors_json),
    createdByUserId: row.created_by_user_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

async function requireProspect(db, organizationId, prospectId) {
  if (!isValidId(prospectId)) throw new ApiError(404, "not_found", "Not found.");
  const row = await db.prepare(`
    SELECT p.*, CASE WHEN s.id IS NOT NULL THEN 1 ELSE 0 END AS is_suppressed
    FROM prospects p
    LEFT JOIN suppressions s ON s.organization_id = p.organization_id AND s.email = lower(p.email)
    WHERE p.organization_id = ? AND p.id = ? LIMIT 1
  `).bind(organizationId, prospectId).first();
  if (!row) throw new ApiError(404, "not_found", "Not found.");
  return row;
}

async function runBatches(db, statements, size = 30) {
  for (let index = 0; index < statements.length; index += size) {
    await db.batch(statements.slice(index, index + size));
  }
}

function textField(value, field, { required = false, max = 200 } = {}) {
  if (value === undefined || value === null || value === "") {
    if (required) throw new ApiError(400, "invalid_field", `${field} is required.`);
    return null;
  }
  if (typeof value !== "string") throw new ApiError(400, "invalid_field", `${field} must be text.`);
  const trimmed = value.trim();
  if (!trimmed && required) throw new ApiError(400, "invalid_field", `${field} is required.`);
  if (trimmed.length > max) throw new ApiError(400, "invalid_field", `${field} must be at most ${max} characters.`);
  return trimmed || null;
}

export async function handleProspectsList(request, env, url) {
  const auth = await requireSession(request, env);
  requireAction(auth, "read");
  const orgId = auth.principal.tenantId;
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 200);
  const status = url.searchParams.get("status") ?? "";
  const page = Math.max(1, Math.min(1000, Number.parseInt(url.searchParams.get("page") ?? "1", 10) || 1));
  const limit = Math.max(1, Math.min(MAX_PAGE_SIZE, Number.parseInt(url.searchParams.get("limit") ?? "25", 10) || 25));
  const clauses = ["p.organization_id = ?"];
  const params = [orgId];
  if (status) {
    if (!PROSPECT_STATUSES.has(status)) throw new ApiError(400, "invalid_status", "Unsupported prospect status filter.");
    clauses.push("p.status = ?");
    params.push(status);
  }
  if (q) {
    const like = `%${escapeLike(q)}%`;
    clauses.push("(p.company LIKE ? ESCAPE '\\' OR p.email LIKE ? ESCAPE '\\' OR p.contact_name LIKE ? ESCAPE '\\' OR p.industry LIKE ? ESCAPE '\\' OR p.website LIKE ? ESCAPE '\\')");
    params.push(like, like, like, like, like);
  }
  const where = clauses.join(" AND ");
  const [rowsResult, countResult] = await Promise.all([
    env.DB.prepare(`
      SELECT p.*, CASE WHEN s.id IS NOT NULL THEN 1 ELSE 0 END AS is_suppressed
      FROM prospects p
      LEFT JOIN suppressions s ON s.organization_id = p.organization_id AND s.email = lower(p.email)
      WHERE ${where}
      ORDER BY p.created_at DESC, p.id DESC
      LIMIT ? OFFSET ?
    `).bind(...params, limit, (page - 1) * limit).all(),
    env.DB.prepare(`SELECT COUNT(*) AS total FROM prospects p WHERE ${where}`).bind(...params).first()
  ]);
  return json({
    prospects: (rowsResult?.results ?? []).map(publicProspect),
    total: Number(countResult?.total ?? 0),
    page,
    limit
  });
}

export async function handleProspectCreate(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "create");
  const orgId = auth.principal.tenantId;
  const userId = auth.principal.userId;
  const body = await readJson(request);
  await enforceRateLimit(env, { bucket: "prospect_create_org", key: orgId, limit: 120, windowSeconds: 3600 });

  const company = textField(body.company, "Company", { required: true, max: 200 });
  const contactName = textField(body.contactName, "Contact name", { max: 120 });
  const rawEmail = textField(body.email, "Email", { max: 254 });
  const email = rawEmail ? normalizeEmail(rawEmail) : null;
  if (rawEmail && !email) throw new ApiError(400, "invalid_email", "Email must be a valid email address.");
  const website = textField(body.website, "Website", { max: 2048 });
  if (website && !isHttpUrl(website)) throw new ApiError(400, "invalid_website", "Website must be an http(s) URL.");
  const industry = textField(body.industry, "Industry", { max: 120 });
  const country = textField(body.country, "Country", { max: 120 });
  const needSummary = textField(body.needSummary, "Observed need summary", { max: 1000 });
  const source = textField(body.source, "Source", { required: true, max: 200 });
  const sourceUrl = textField(body.sourceUrl, "Source URL", { required: true, max: 2048 });
  if (!isHttpUrl(sourceUrl)) throw new ApiError(400, "invalid_source_url", "Source URL must be an http(s) URL.");
  const lawfulBasis = textField(body.lawfulBasis, "Lawful basis", { required: true, max: 300 });
  if (typeof body.contactPermitted !== "boolean") {
    throw new ApiError(400, "invalid_permission", "Contact permission must be explicitly true or false.");
  }
  const collectedAt = body.collectedAt === undefined || body.collectedAt === null || body.collectedAt === ""
    ? new Date().toISOString()
    : body.collectedAt;
  if (!isIsoTimestamp(collectedAt)) throw new ApiError(400, "invalid_collected_at", "Collection time must be an ISO date-time.");

  if (email) {
    if (await findSuppressionEmail(env.DB, orgId, email)) {
      throw new ApiError(409, "contact_suppressed", "This contact is on the workspace suppression list and cannot be re-added for outreach.");
    }
    const duplicate = await env.DB.prepare(
      "SELECT id FROM prospects WHERE organization_id = ? AND lower(email) = ? LIMIT 1"
    ).bind(orgId, email).first();
    if (duplicate) throw new ApiError(409, "duplicate_prospect", "A prospect with this email already exists in this workspace.");
  }

  const effective = await resolveEffectivePlan(env.DB, orgId);
  const consumption = await consumeUsage(env.DB, { organizationId: orgId, metric: "prospects", quantity: 1, plan: effective.plan });
  if (!consumption.allowed) {
    throw new ApiError(402, "plan_quota_exceeded", `Monthly prospect limit (${consumption.limit}) reached for your plan. Billing setup is required to change plans.`);
  }

  const nowIso = new Date().toISOString();
  const id = newId("prs");
  await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO prospects (id, organization_id, company, contact_name, email, website, industry, country, need_summary, source, source_url, collected_at, lawful_basis, contact_permitted, status, score, score_factors_json, created_by_user_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', NULL, NULL, ?, ?, ?)
    `).bind(id, orgId, company, contactName, email, website, industry, country, needSummary, source, sourceUrl, collectedAt, lawfulBasis, body.contactPermitted ? 1 : 0, userId, nowIso, nowIso),
    env.DB.prepare(
      "INSERT INTO prospect_activities (id, organization_id, prospect_id, campaign_id, type, detail, metadata_json, actor_user_id, created_at) VALUES (?, ?, ?, NULL, 'prospect_created', ?, NULL, ?, ?)"
    ).bind(newId("act"), orgId, id, `Prospect added from ${source}`, userId, nowIso)
  ]);
  await recordAudit(env.DB, {
    organizationId: orgId,
    actorUserId: userId,
    action: "prospect.created",
    resourceType: "prospect",
    resourceId: id
  });
  const row = await requireProspect(env.DB, orgId, id);
  return json({ prospect: publicProspect(row) }, 201);
}

export async function handleProspectImport(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "create");
  const orgId = auth.principal.tenantId;
  const userId = auth.principal.userId;
  await enforceRateLimit(env, { bucket: "prospect_import_org", key: orgId, limit: 20, windowSeconds: 3600 });
  const body = await readJson(request, 2_000_000);
  const lawfulBasis = textField(body.lawfulBasis, "Lawful basis", { required: true, max: 300 });
  let records;
  try {
    records = validateProspectImport(body.records);
  } catch (error) {
    throw new ApiError(400, "invalid_import", error?.message ?? "Import records are not valid.");
  }
  const existingResult = await env.DB.prepare(
    "SELECT lower(email) AS email FROM prospects WHERE organization_id = ? AND email IS NOT NULL"
  ).bind(orgId).all();
  const existing = new Set((existingResult?.results ?? []).map((row) => row.email));
  const suppressed = await listSuppressedEmails(env.DB, orgId);
  const toInsert = [];
  let skippedDuplicates = 0;
  let skippedSuppressed = 0;
  for (const record of records) {
    if (suppressed.has(record.contactEmail)) { skippedSuppressed += 1; continue; }
    if (existing.has(record.contactEmail)) { skippedDuplicates += 1; continue; }
    existing.add(record.contactEmail);
    toInsert.push(record);
  }
  if (toInsert.length === 0) {
    return json({ ok: true, imported: 0, skippedDuplicates, skippedSuppressed, total: records.length });
  }
  const effective = await resolveEffectivePlan(env.DB, orgId);
  const consumption = await consumeUsage(env.DB, {
    organizationId: orgId, metric: "prospects", quantity: toInsert.length, plan: effective.plan
  });
  if (!consumption.allowed) {
    throw new ApiError(402, "plan_quota_exceeded", `This import would exceed the monthly prospect limit (${consumption.limit}) for your plan. Billing setup is required to change plans.`);
  }
  const nowIso = new Date().toISOString();
  const statements = [];
  for (const record of toInsert) {
    const id = newId("prs");
    statements.push(env.DB.prepare(`
      INSERT INTO prospects (id, organization_id, company, email, need_summary, source, source_url, collected_at, lawful_basis, contact_permitted, status, score, score_factors_json, created_by_user_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, 'new', NULL, NULL, ?, ?, ?)
    `).bind(id, orgId, record.company, record.contactEmail, record.source, record.sourceUrl, nowIso, lawfulBasis, record.contactPermitted ? 1 : 0, userId, nowIso, nowIso));
    statements.push(env.DB.prepare(
      "INSERT INTO prospect_activities (id, organization_id, prospect_id, campaign_id, type, detail, metadata_json, actor_user_id, created_at) VALUES (?, ?, ?, NULL, 'prospect_imported', ?, NULL, ?, ?)"
    ).bind(newId("act"), orgId, id, `Imported from ${record.source}`, userId, nowIso));
  }
  await runBatches(env.DB, statements, 30);
  await recordAudit(env.DB, {
    organizationId: orgId,
    actorUserId: userId,
    action: "prospect.imported",
    resourceType: "prospect",
    resourceId: null,
    metadata: { imported: toInsert.length, skippedDuplicates, skippedSuppressed }
  });
  return json({
    ok: true,
    imported: toInsert.length,
    skippedDuplicates,
    skippedSuppressed,
    total: records.length,
    note: "Imported prospects are research records only. Contact permission is stored per record and no outreach is authorized or sent."
  }, 201);
}

function csvEscape(value) {
  if (value === null || value === undefined) return "";
  const text = String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function parseCsv(text) {
  const rows = [];
  let current = [];
  let field = "";
  let inQuotes = false;
  let atFieldStart = true;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 1; }
        else inQuotes = false;
      } else field += ch;
    } else {
      if (ch === '"' && atFieldStart) { inQuotes = true; atFieldStart = false; }
      else if (ch === ",") { current.push(field); field = ""; atFieldStart = true; }
      else if (ch === "\n") { current.push(field); rows.push(current); current = []; field = ""; atFieldStart = true; }
      else if (ch === "\r") { /* skip */ }
      else { field += ch; atFieldStart = false; }
    }
  }
  if (field !== "" || current.length > 0) { current.push(field); rows.push(current); }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ""));
}

export async function handleProspectImportCsv(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "create");
  const orgId = auth.principal.tenantId;
  const userId = auth.principal.userId;
  await enforceRateLimit(env, { bucket: "prospect_import_org", key: orgId, limit: 20, windowSeconds: 3600 });
  const body = await readJson(request, 5_000_000);
  const csvText = typeof body.csv === "string" ? body.csv : "";
  if (!csvText.trim()) throw new ApiError(400, "invalid_csv", "CSV content is required.");
  const lawfulBasis = textField(body.lawfulBasis, "Lawful basis", { required: true, max: 300 });
  const rows = parseCsv(csvText);
  if (rows.length < 2) throw new ApiError(400, "invalid_csv", "CSV must include a header row and at least one data row.");
  const header = rows[0].map((h) => String(h).trim().toLowerCase());
  const idx = (name) => header.indexOf(name);
  const requiredCols = ["company_name", "verified_email"];
  for (const col of requiredCols) {
    if (idx(col) === -1) throw new ApiError(400, "invalid_csv", `Missing required column: ${col}`);
  }
  const records = [];
  for (let r = 1; r < rows.length; r += 1) {
    const row = rows[r];
    const company = (row[idx("company_name")] ?? "").trim();
    const email = (row[idx("verified_email")] ?? "").trim();
    if (!company || !email) continue;
    const firstName = idx("first_name") >= 0 ? (row[idx("first_name")] ?? "").trim() : "";
    const lastName = idx("last_name") >= 0 ? (row[idx("last_name")] ?? "").trim() : "";
    const contactName = [firstName, lastName].filter(Boolean).join(" ") || null;
    const website = idx("website") >= 0 ? (row[idx("website")] ?? "").trim() : "";
    const jobTitle = idx("job_title") >= 0 ? (row[idx("job_title")] ?? "").trim() : "";
    const intent = idx("intent_signal") >= 0 ? (row[idx("intent_signal")] ?? "").trim() : "";
    const icebreaker = idx("icebreaker") >= 0 ? (row[idx("icebreaker")] ?? "").trim() : "";
    const needSummary = [intent, jobTitle ? `Role: ${jobTitle}` : "", icebreaker].filter(Boolean).join(" | ").slice(0, 1000) || null;
    const sourceUrl = website && /^https?:\/\//i.test(website) ? website : "https://pipeline-export";
    const normalizedEmail = normalizeEmail(email);
    if (!normalizedEmail) continue;
    records.push({
      company,
      contactEmail: normalizedEmail,
      contactName,
      website: website && /^https?:\/\//i.test(website) ? website : null,
      needSummary,
      source: "pipeline_csv",
      sourceUrl,
      contactPermitted: false
    });
  }
  if (records.length === 0) throw new ApiError(400, "invalid_csv", "No valid rows found in CSV.");

  // Reuse import validation? validateProspectImport expects records with contactEmail etc. Use direct insert like handleProspectImport.
  const existingResult = await env.DB.prepare(
    "SELECT lower(email) AS email FROM prospects WHERE organization_id = ? AND email IS NOT NULL"
  ).bind(orgId).all();
  const existing = new Set((existingResult?.results ?? []).map((row) => row.email));
  const suppressed = await listSuppressedEmails(env.DB, orgId);
  const toInsert = [];
  let skippedDuplicates = 0;
  let skippedSuppressed = 0;
  for (const record of records) {
    if (suppressed.has(record.contactEmail)) { skippedSuppressed += 1; continue; }
    if (existing.has(record.contactEmail)) { skippedDuplicates += 1; continue; }
    existing.add(record.contactEmail);
    toInsert.push(record);
  }
  if (toInsert.length === 0) {
    return json({ ok: true, imported: 0, skippedDuplicates, skippedSuppressed, total: records.length, note: "All rows were duplicates or suppressed. No outreach is authorized." });
  }
  const effective = await resolveEffectivePlan(env.DB, orgId);
  const consumption = await consumeUsage(env.DB, {
    organizationId: orgId, metric: "prospects", quantity: toInsert.length, plan: effective.plan
  });
  if (!consumption.allowed) {
    throw new ApiError(402, "plan_quota_exceeded", `This import would exceed the monthly prospect limit (${consumption.limit}) for your plan.`);
  }
  const nowIso = new Date().toISOString();
  const statements = [];
  for (const record of toInsert) {
    const id = newId("prs");
    statements.push(env.DB.prepare(`
      INSERT INTO prospects (id, organization_id, company, contact_name, email, website, industry, country, need_summary, source, source_url, collected_at, lawful_basis, contact_permitted, status, score, score_factors_json, created_by_user_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, 0, 'new', NULL, NULL, ?, ?, ?)
    `).bind(id, orgId, record.company, record.contactName, record.contactEmail, record.website, record.needSummary, record.source, record.sourceUrl, nowIso, lawfulBasis, userId, nowIso, nowIso));
    statements.push(env.DB.prepare(
      "INSERT INTO prospect_activities (id, organization_id, prospect_id, campaign_id, type, detail, metadata_json, actor_user_id, created_at) VALUES (?, ?, ?, NULL, 'prospect_imported', ?, NULL, ?, ?)"
    ).bind(newId("act"), orgId, id, `Imported from pipeline CSV`, userId, nowIso));
  }
  await runBatches(env.DB, statements, 30);
  await recordAudit(env.DB, {
    organizationId: orgId,
    actorUserId: userId,
    action: "prospect.imported_csv",
    resourceType: "prospect",
    resourceId: null,
    metadata: { imported: toInsert.length, skippedDuplicates, skippedSuppressed }
  });
  return json({
    ok: true,
    imported: toInsert.length,
    skippedDuplicates,
    skippedSuppressed,
    total: records.length,
    note: "Imported from pipeline CSV as review-only records (contact_permitted=false). Verify and approve before any outreach."
  }, 201);
}

export async function handleProspectExportCsv(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "read");
  const orgId = auth.principal.tenantId;
  await enforceRateLimit(env, { bucket: "prospect_export_org", key: orgId, limit: 10, windowSeconds: 3600 });
  const result = await env.DB.prepare(`
    SELECT p.*, CASE WHEN s.id IS NOT NULL THEN 1 ELSE 0 END AS is_suppressed
    FROM prospects p
    LEFT JOIN suppressions s ON s.organization_id = p.organization_id AND s.email = lower(p.email)
    WHERE p.organization_id = ?
    ORDER BY p.created_at DESC LIMIT 10000
  `).bind(orgId).all();
  const header = ["company", "contact_name", "email", "website", "industry", "country", "need_summary", "status", "score", "source", "source_url", "collected_at", "lawful_basis", "contact_permitted", "suppressed", "created_at"];
  const lines = [header.join(",")];
  for (const row of result?.results ?? []) {
    lines.push([
      row.company, row.contact_name, row.email, row.website, row.industry, row.country, row.need_summary,
      row.status, row.score, row.source, row.source_url, row.collected_at, row.lawful_basis,
      Number(row.contact_permitted) === 1 ? "true" : "false",
      Number(row.is_suppressed) === 1 || row.status === "suppressed" ? "true" : "false",
      row.created_at
    ].map(csvEscape).join(","));
  }
  await recordAudit(env.DB, {
    organizationId: orgId,
    actorUserId: auth.principal.userId,
    action: "prospect.exported",
    resourceType: "prospect",
    resourceId: null,
    metadata: { count: (result?.results ?? []).length }
  });
  return new Response(lines.join("\n"), {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="prospects-${utcMonth()}.csv"`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "strict-origin-when-cross-origin"
    }
  });
}

export async function handleProspectDetail(request, env, prospectId) {
  const auth = await requireSession(request, env);
  requireAction(auth, "read");
  const orgId = auth.principal.tenantId;
  const row = await requireProspect(env.DB, orgId, prospectId);
  const [notes, activities, tasks, messages, suppressions] = await Promise.all([
    env.DB.prepare("SELECT id, author_user_id AS authorUserId, note, created_at AS createdAt FROM prospect_notes WHERE organization_id = ? AND prospect_id = ? ORDER BY created_at DESC LIMIT 200").bind(orgId, prospectId).all(),
    env.DB.prepare("SELECT id, type, detail, metadata_json AS metadataJson, actor_user_id AS actorUserId, created_at AS createdAt FROM prospect_activities WHERE organization_id = ? AND prospect_id = ? ORDER BY created_at DESC LIMIT 300").bind(orgId, prospectId).all(),
    env.DB.prepare("SELECT id, title, due_at AS dueAt, priority, status, created_at AS createdAt, updated_at AS updatedAt FROM follow_up_tasks WHERE organization_id = ? AND prospect_id = ? ORDER BY due_at ASC LIMIT 100").bind(orgId, prospectId).all(),
    env.DB.prepare(`
      SELECT m.id, m.campaign_id AS campaignId, c.name AS campaignName, c.status AS campaignStatus, m.subject, m.body, m.status, m.exclusion_reason AS exclusionReason, m.created_at AS createdAt
      FROM campaign_messages m INNER JOIN growth_campaigns c ON c.id = m.campaign_id
      WHERE m.organization_id = ? AND m.prospect_id = ? ORDER BY m.created_at DESC LIMIT 50
    `).bind(orgId, prospectId).all(),
    env.DB.prepare("SELECT id, reason, source, created_at AS createdAt FROM suppressions WHERE organization_id = ? AND email = lower(?) LIMIT 1").bind(orgId, row.email ?? "").all()
  ]);
  return json({
    prospect: publicProspect(row),
    notes: notes?.results ?? [],
    activities: (activities?.results ?? []).map((item) => ({ ...item, metadata: safeParse(item.metadataJson), metadataJson: undefined })),
    tasks: tasks?.results ?? [],
    campaignMessages: messages?.results ?? [],
    suppression: suppressions?.results?.[0] ?? null
  });
}

export async function handleProspectUpdate(request, env, prospectId) {
  const auth = await requireSession(request, env);
  requireAction(auth, "update");
  const orgId = auth.principal.tenantId;
  const existing = await requireProspect(env.DB, orgId, prospectId);
  const body = await readJson(request);
  const sets = [];
  const params = [];
  let statusChange = null;

  if (body.company !== undefined) {
    sets.push("company = ?");
    params.push(textField(body.company, "Company", { required: true, max: 200 }));
  }
  if (body.contactName !== undefined) {
    sets.push("contact_name = ?");
    params.push(textField(body.contactName, "Contact name", { max: 120 }));
  }
  if (body.email !== undefined) {
    const raw = textField(body.email, "Email", { max: 254 });
    const email = raw ? normalizeEmail(raw) : null;
    if (raw && !email) throw new ApiError(400, "invalid_email", "Email must be a valid email address.");
    if (email) {
      if (await findSuppressionEmail(env.DB, orgId, email)) {
        throw new ApiError(409, "contact_suppressed", "This contact is on the workspace suppression list.");
      }
      const duplicate = await env.DB.prepare(
        "SELECT id FROM prospects WHERE organization_id = ? AND lower(email) = ? AND id <> ? LIMIT 1"
      ).bind(orgId, email, prospectId).first();
      if (duplicate) throw new ApiError(409, "duplicate_prospect", "Another prospect already uses this email.");
    }
    sets.push("email = ?");
    params.push(email);
  }
  if (body.website !== undefined) {
    const website = textField(body.website, "Website", { max: 2048 });
    if (website && !isHttpUrl(website)) throw new ApiError(400, "invalid_website", "Website must be an http(s) URL.");
    sets.push("website = ?");
    params.push(website);
  }
  if (body.industry !== undefined) { sets.push("industry = ?"); params.push(textField(body.industry, "Industry", { max: 120 })); }
  if (body.country !== undefined) { sets.push("country = ?"); params.push(textField(body.country, "Country", { max: 120 })); }
  if (body.needSummary !== undefined) { sets.push("need_summary = ?"); params.push(textField(body.needSummary, "Observed need summary", { max: 1000 })); }
  if (body.contactPermitted !== undefined) {
    if (typeof body.contactPermitted !== "boolean") throw new ApiError(400, "invalid_permission", "Contact permission must be true or false.");
    sets.push("contact_permitted = ?");
    params.push(body.contactPermitted ? 1 : 0);
  }
  if (body.status !== undefined) {
    if (!PROSPECT_STATUSES.has(body.status) || body.status === "suppressed") {
      throw new ApiError(400, "invalid_status", "Unsupported prospect status. Use the suppress action to suppress a contact.");
    }
    if (existing.status === "suppressed") throw new ApiError(409, "contact_suppressed", "Suppressed contacts cannot be reactivated.");
    if (body.status !== existing.status) {
      sets.push("status = ?");
      params.push(body.status);
      statusChange = { from: existing.status, to: body.status };
    }
  }
  if (sets.length === 0) return json({ prospect: publicProspect(existing), changed: false });

  const nowIso = new Date().toISOString();
  sets.push("updated_at = ?");
  params.push(nowIso);
  const statements = [
    env.DB.prepare(`UPDATE prospects SET ${sets.join(", ")} WHERE organization_id = ? AND id = ?`).bind(...params, orgId, prospectId)
  ];
  if (statusChange) {
    statements.push(env.DB.prepare(
      "INSERT INTO prospect_activities (id, organization_id, prospect_id, campaign_id, type, detail, metadata_json, actor_user_id, created_at) VALUES (?, ?, ?, NULL, 'status_change', ?, ?, ?, ?)"
    ).bind(newId("act"), orgId, prospectId, `Status changed from ${statusChange.from} to ${statusChange.to}`, JSON.stringify(statusChange), auth.principal.userId, nowIso));
  }
  await env.DB.batch(statements);
  await recordAudit(env.DB, {
    organizationId: orgId,
    actorUserId: auth.principal.userId,
    action: "prospect.updated",
    resourceType: "prospect",
    resourceId: prospectId,
    metadata: { fields: Object.keys(body).filter((key) => key !== "status"), statusChange }
  });
  const row = await requireProspect(env.DB, orgId, prospectId);
  return json({ prospect: publicProspect(row), changed: true });
}

export async function handleProspectDelete(request, env, prospectId) {
  const auth = await requireSession(request, env);
  requireAction(auth, "delete");
  const orgId = auth.principal.tenantId;
  await requireProspect(env.DB, orgId, prospectId);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM prospect_notes WHERE organization_id = ? AND prospect_id = ?").bind(orgId, prospectId),
    env.DB.prepare("DELETE FROM prospect_activities WHERE organization_id = ? AND prospect_id = ?").bind(orgId, prospectId),
    env.DB.prepare("DELETE FROM campaign_messages WHERE organization_id = ? AND prospect_id = ?").bind(orgId, prospectId),
    env.DB.prepare("DELETE FROM follow_up_tasks WHERE organization_id = ? AND prospect_id = ?").bind(orgId, prospectId),
    env.DB.prepare("DELETE FROM prospects WHERE organization_id = ? AND id = ?").bind(orgId, prospectId)
  ]);
  await recordAudit(env.DB, {
    organizationId: orgId,
    actorUserId: auth.principal.userId,
    action: "prospect.deleted",
    resourceType: "prospect",
    resourceId: prospectId
  });
  return json({ ok: true });
}

export async function handleProspectNoteCreate(request, env, prospectId) {
  const auth = await requireSession(request, env);
  requireAction(auth, "update");
  const orgId = auth.principal.tenantId;
  await requireProspect(env.DB, orgId, prospectId);
  const body = await readJson(request);
  if (typeof body.note !== "string") throw new ApiError(400, "invalid_note", "Note text is required.");
  const note = body.note.trim();
  if (!note || note.length > 5000) throw new ApiError(400, "invalid_note", "Note must be 1 to 5000 characters.");
  const nowIso = new Date().toISOString();
  const noteId = newId("nte");
  await env.DB.batch([
    env.DB.prepare("INSERT INTO prospect_notes (id, organization_id, prospect_id, author_user_id, note, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(noteId, orgId, prospectId, auth.principal.userId, note, nowIso),
    env.DB.prepare("INSERT INTO prospect_activities (id, organization_id, prospect_id, campaign_id, type, detail, metadata_json, actor_user_id, created_at) VALUES (?, ?, ?, NULL, 'note', ?, NULL, ?, ?)")
      .bind(newId("act"), orgId, prospectId, note, auth.principal.userId, nowIso)
  ]);
  return json({ ok: true, note: { id: noteId, prospectId, note, authorUserId: auth.principal.userId, createdAt: nowIso } }, 201);
}

export async function handleProspectScore(request, env, prospectId) {
  const auth = await requireSession(request, env);
  requireAction(auth, "update");
  const orgId = auth.principal.tenantId;
  await requireProspect(env.DB, orgId, prospectId);
  const body = await readJson(request);
  let result;
  try {
    result = scoreProspect(body.signals);
  } catch (error) {
    throw new ApiError(400, "invalid_signals", error?.message ?? "Score signals are not valid.");
  }
  const nowIso = new Date().toISOString();
  const summary = {
    band: result.band,
    factors: result.factors,
    missingEvidence: result.missingEvidence,
    eligibleForHumanReview: result.eligibleForHumanReview,
    nextStep: result.nextStep,
    outreachAuthorized: false,
    method: "deterministic_rules"
  };
  await env.DB.batch([
    env.DB.prepare("UPDATE prospects SET score = ?, score_factors_json = ?, updated_at = ? WHERE organization_id = ? AND id = ?")
      .bind(result.score, JSON.stringify(summary), nowIso, orgId, prospectId),
    env.DB.prepare("INSERT INTO prospect_activities (id, organization_id, prospect_id, campaign_id, type, detail, metadata_json, actor_user_id, created_at) VALUES (?, ?, ?, NULL, 'score_updated', ?, ?, ?, ?)")
      .bind(newId("act"), orgId, prospectId, `Score ${result.score} (${result.band}) from explicit evidence signals`, JSON.stringify({ score: result.score, band: result.band }), auth.principal.userId, nowIso)
  ]);
  await recordAudit(env.DB, {
    organizationId: orgId,
    actorUserId: auth.principal.userId,
    action: "prospect.scored",
    resourceType: "prospect",
    resourceId: prospectId,
    metadata: { score: result.score, band: result.band }
  });
  return json({ ok: true, prospectId, ...result, explanation: summary });
}

export async function handleProspectSuppress(request, env, prospectId) {
  const auth = await requireSession(request, env);
  requireAction(auth, "update");
  const orgId = auth.principal.tenantId;
  const row = await requireProspect(env.DB, orgId, prospectId);
  const body = await readJson(request);
  const reasonText = typeof body.reason === "string" && body.reason.trim() ? body.reason.trim().slice(0, 300) : "Manual suppression";
  const nowIso = new Date().toISOString();
  if (row.email) {
    await addSuppression(env.DB, {
      organizationId: orgId, email: row.email, reason: reasonText, source: "manual", createdByUserId: auth.principal.userId, now: nowIso
    });
  }
  await env.DB.batch([
    env.DB.prepare("UPDATE prospects SET status = 'suppressed', contact_permitted = 0, updated_at = ? WHERE organization_id = ? AND id = ?").bind(nowIso, orgId, prospectId),
    env.DB.prepare("UPDATE campaign_messages SET status = 'excluded', exclusion_reason = 'suppressed' WHERE organization_id = ? AND prospect_id = ? AND status = 'draft'").bind(orgId, prospectId),
    env.DB.prepare("INSERT INTO prospect_activities (id, organization_id, prospect_id, campaign_id, type, detail, metadata_json, actor_user_id, created_at) VALUES (?, ?, ?, NULL, 'suppressed', ?, NULL, ?, ?)")
      .bind(newId("act"), orgId, prospectId, `Contact suppressed: ${reasonText}`, auth.principal.userId, nowIso)
  ]);
  await recordAudit(env.DB, {
    organizationId: orgId,
    actorUserId: auth.principal.userId,
    action: "prospect.suppressed",
    resourceType: "prospect",
    resourceId: prospectId
  });
  return json({ ok: true, suppressed: true, message: "Contact suppressed. Future drafts and follow-ups will exclude this contact." });
}

function publicTask(row) {
  return {
    id: row.id,
    prospectId: row.prospect_id ?? null,
    campaignId: row.campaign_id ?? null,
    title: row.title,
    dueAt: row.due_at,
    priority: row.priority,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    prospectCompany: row.company ?? null,
    prospectEmail: row.email ?? null
  };
}

export async function handleTasksList(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "read");
  const orgId = auth.principal.tenantId;
  const result = await env.DB.prepare(`
    SELECT t.*, p.company AS company, p.email AS email
    FROM follow_up_tasks t LEFT JOIN prospects p ON p.id = t.prospect_id AND p.organization_id = t.organization_id
    WHERE t.organization_id = ? ORDER BY t.due_at ASC, t.created_at DESC LIMIT 500
  `).bind(orgId).all();
  return json({ tasks: (result?.results ?? []).map(publicTask) });
}

export async function handleTaskCreate(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "create");
  const orgId = auth.principal.tenantId;
  const body = await readJson(request);
  const title = textField(body.title, "Task title", { required: true, max: 200 });
  if (!isIsoTimestamp(body.dueAt)) throw new ApiError(400, "invalid_due_date", "Due date must be an ISO date-time.");
  const priority = body.priority === undefined ? "normal" : body.priority;
  if (!TASK_PRIORITIES.has(priority)) throw new ApiError(400, "invalid_priority", "Priority must be low, normal, or high.");
  let prospectId = null;
  if (body.prospectId !== undefined && body.prospectId !== null && body.prospectId !== "") {
    if (!isValidId(body.prospectId)) throw new ApiError(404, "not_found", "Not found.");
    await requireProspect(env.DB, orgId, body.prospectId);
    prospectId = body.prospectId;
  }
  const nowIso = new Date().toISOString();
  const id = newId("tsk");
  const statements = [
    env.DB.prepare(
      "INSERT INTO follow_up_tasks (id, organization_id, prospect_id, campaign_id, title, due_at, priority, status, created_by_user_id, created_at, updated_at) VALUES (?, ?, ?, NULL, ?, ?, ?, 'open', ?, ?, ?)"
    ).bind(id, orgId, prospectId, title, body.dueAt, priority, auth.principal.userId, nowIso, nowIso)
  ];
  if (prospectId) {
    statements.push(env.DB.prepare(
      "INSERT INTO prospect_activities (id, organization_id, prospect_id, campaign_id, type, detail, metadata_json, actor_user_id, created_at) VALUES (?, ?, ?, NULL, 'follow_up_task', ?, NULL, ?, ?)"
    ).bind(newId("act"), orgId, prospectId, `Follow-up task: ${title}`, auth.principal.userId, nowIso));
  }
  await env.DB.batch(statements);
  await recordAudit(env.DB, {
    organizationId: orgId, actorUserId: auth.principal.userId, action: "task.created", resourceType: "task", resourceId: id
  });
  const row = await env.DB.prepare(`
    SELECT t.*, p.company AS company, p.email AS email FROM follow_up_tasks t
    LEFT JOIN prospects p ON p.id = t.prospect_id AND p.organization_id = t.organization_id
    WHERE t.organization_id = ? AND t.id = ? LIMIT 1
  `).bind(orgId, id).first();
  return json({ task: publicTask(row) }, 201);
}

export async function handleTaskUpdate(request, env, taskId) {
  const auth = await requireSession(request, env);
  requireAction(auth, "update");
  const orgId = auth.principal.tenantId;
  if (!isValidId(taskId)) throw new ApiError(404, "not_found", "Not found.");
  const existing = await env.DB.prepare(
    "SELECT * FROM follow_up_tasks WHERE organization_id = ? AND id = ? LIMIT 1"
  ).bind(orgId, taskId).first();
  if (!existing) throw new ApiError(404, "not_found", "Not found.");
  if (existing.status === "completed" || existing.status === "cancelled") {
    throw new ApiError(409, "task_closed", "Closed tasks cannot be changed.");
  }
  const body = await readJson(request);
  const sets = [];
  const params = [];
  if (body.title !== undefined) { sets.push("title = ?"); params.push(textField(body.title, "Task title", { required: true, max: 200 })); }
  if (body.dueAt !== undefined) {
    if (!isIsoTimestamp(body.dueAt)) throw new ApiError(400, "invalid_due_date", "Due date must be an ISO date-time.");
    sets.push("due_at = ?"); params.push(body.dueAt);
  }
  if (body.priority !== undefined) {
    if (!TASK_PRIORITIES.has(body.priority)) throw new ApiError(400, "invalid_priority", "Priority must be low, normal, or high.");
    sets.push("priority = ?"); params.push(body.priority);
  }
  if (body.status !== undefined) {
    if (!TASK_STATUSES.has(body.status)) throw new ApiError(400, "invalid_status", "Unsupported task status.");
    if (body.status === "completed" || body.status === "cancelled" || body.status === "paused" || body.status === "open" || body.status === "in_progress") {
      sets.push("status = ?"); params.push(body.status);
    }
  }
  if (sets.length === 0) {
    return json({ task: publicTask(existing), changed: false });
  }
  const nowIso = new Date().toISOString();
  sets.push("updated_at = ?");
  params.push(nowIso);
  await env.DB.prepare(`UPDATE follow_up_tasks SET ${sets.join(", ")} WHERE organization_id = ? AND id = ?`)
    .bind(...params, orgId, taskId).run();
  await recordAudit(env.DB, {
    organizationId: orgId, actorUserId: auth.principal.userId, action: "task.updated", resourceType: "task", resourceId: taskId,
    metadata: { status: body.status ?? existing.status }
  });
  const row = await env.DB.prepare(`
    SELECT t.*, p.company AS company, p.email AS email FROM follow_up_tasks t
    LEFT JOIN prospects p ON p.id = t.prospect_id AND p.organization_id = t.organization_id
    WHERE t.organization_id = ? AND t.id = ? LIMIT 1
  `).bind(orgId, taskId).first();
  return json({ task: publicTask(row), changed: true });
}

export async function handleFollowUps(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "read");
  const orgId = auth.principal.tenantId;
  const url = new URL(request.url);
  const now = isIsoTimestamp(url.searchParams.get("now") ?? "") ? url.searchParams.get("now") : new Date().toISOString();
  const [tasksResult, suppressions, flags, settings] = await Promise.all([
    env.DB.prepare(`
      SELECT t.id, t.title, t.status, t.priority, t.due_at, p.email AS email, p.company AS company,
             p.source AS source, p.source_url AS source_url, p.contact_permitted AS contact_permitted,
             p.status AS prospect_status
      FROM follow_up_tasks t
      LEFT JOIN prospects p ON p.id = t.prospect_id AND p.organization_id = t.organization_id
      WHERE t.organization_id = ? ORDER BY t.due_at ASC LIMIT 500
    `).bind(orgId).all(),
    listSuppressedEmails(env.DB, orgId),
    readPlatformFlags(env),
    getOrgSettings(env.DB, orgId)
  ]);
  const plannerInput = (tasksResult?.results ?? []).map((task) => {
    const email = task.email ? task.email.toLowerCase() : null;
    const suppressedByList = email !== null && suppressions.has(email);
    return {
      id: task.id,
      title: task.title,
      status: task.status,
      priority: task.priority,
      dueAt: task.due_at,
      contactEmail: email,
      contactPermitted: Boolean(task.contact_permitted) && task.prospect_status !== "suppressed",
      source: task.source ?? "",
      sourceUrl: task.source_url ?? "",
      suppressed: suppressedByList || task.prospect_status === "suppressed",
      optOut: suppressedByList || task.prospect_status === "suppressed"
    };
  });
  let planned;
  try {
    planned = planFollowUps(plannerInput, { now, suppressedEmails: [...suppressions] });
  } catch (error) {
    throw new ApiError(400, "invalid_task_data", error?.message ?? "Follow-up queue could not be built.");
  }
  const automationPaused = flags.outreachPaused || !flags.available || Number(settings.automation_paused) === 1;
  const titles = new Map((tasksResult?.results ?? []).map((row) => [row.id, { title: row.title, company: row.company ?? null }]));
  const followUps = planned.map((item) => {
    const meta = titles.get(item.id);
    const closed = item.status === "completed" || item.status === "cancelled";
    return {
      ...item,
      title: meta?.title ?? "",
      prospectCompany: meta?.company ?? null,
      actionable: automationPaused ? false : item.actionable,
      automationPaused,
      nextAction: automationPaused && !closed && item.status !== "paused"
        ? "Paused — automation is paused; resume to continue"
        : item.nextAction
    };
  });
  return json({
    now,
    followUps,
    count: followUps.length,
    automationPaused,
    platformOutreachPaused: flags.outreachPaused || !flags.available,
    workspacePaused: Number(settings.automation_paused) === 1,
    note: "Follow-ups are a review queue only. No message is sent automatically or manually from this queue."
  });
}

export async function handleOverview(request, env, url) {
  const auth = await requireSession(request, env);
  requireAction(auth, "read");
  const orgId = auth.principal.tenantId;
  const now = new Date();
  const nowIso = now.toISOString();
  const since30 = new Date(now.getTime() - 30 * 24 * 3600 * 1000).toISOString();
  const effective = await resolveEffectivePlan(env.DB, orgId, now);
  const plan = effective.plan;
  const [totals, recentResult, replies, campaignsAwaiting, campaignsApproved, tasksDue, openTasks, usage, flags, settings, pendingInvites] = await Promise.all([
    env.DB.prepare(`
      SELECT COUNT(*) AS total,
             SUM(CASE WHEN status = 'new' THEN 1 ELSE 0 END) AS needsReview,
             SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS added30d,
             SUM(CASE WHEN status = 'suppressed' THEN 1 ELSE 0 END) AS suppressed
      FROM prospects WHERE organization_id = ?
    `).bind(since30, orgId).first(),
    env.DB.prepare("SELECT id, type, detail, created_at AS createdAt FROM prospect_activities WHERE organization_id = ? ORDER BY created_at DESC LIMIT 10").bind(orgId).all(),
    env.DB.prepare("SELECT COUNT(*) AS total FROM prospect_activities WHERE organization_id = ? AND type = 'incoming_reply'").bind(orgId).first(),
    env.DB.prepare("SELECT COUNT(*) AS total FROM growth_campaigns WHERE organization_id = ? AND status IN ('draft', 'review')").bind(orgId).first(),
    env.DB.prepare("SELECT COUNT(*) AS total FROM growth_campaigns WHERE organization_id = ? AND status = 'approved'").bind(orgId).first(),
    env.DB.prepare("SELECT COUNT(*) AS total FROM follow_up_tasks WHERE organization_id = ? AND status IN ('open', 'in_progress') AND due_at <= ?").bind(orgId, nowIso).first(),
    env.DB.prepare("SELECT COUNT(*) AS total FROM follow_up_tasks WHERE organization_id = ? AND status IN ('open', 'in_progress')").bind(orgId).first(),
    getUsageMap(env.DB, orgId, utcMonth(now)),
    readPlatformFlags(env),
    getOrgSettings(env.DB, orgId),
    env.DB.prepare("SELECT COUNT(*) AS total FROM organization_invitations WHERE organization_id = ? AND status = 'pending' AND expires_at > ?").bind(orgId, nowIso).first()
  ]);
  const limits = quotasForPlan(plan);
  const leadSnapshot = await env.DB.prepare(
    "SELECT id, company, status, contact_permitted FROM prospects WHERE organization_id = ? LIMIT 500"
  ).bind(orgId).all();
  const taskSnapshot = await env.DB.prepare(
    "SELECT id, title, status, due_at FROM follow_up_tasks WHERE organization_id = ? AND status IN ('open', 'in_progress') LIMIT 500"
  ).bind(orgId).all();
  // ---- Dashboard analytics: all values are real aggregates of this workspace ----
  const QUALIFIED_STATUSES = "status IN ('qualified', 'in_conversation', 'customer')";
  const DAY_MS = 24 * 60 * 60 * 1000;
  const requestedDays = Number.parseInt(url?.searchParams?.get("days") ?? "30", 10);
  const days = [7, 14, 30, 90].includes(requestedDays) ? requestedDays : 30;
  const todayStartMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const periodEndMs = todayStartMs + DAY_MS;
  const periodStartMs = periodEndMs - days * DAY_MS;
  const previousStartMs = periodStartMs - days * DAY_MS;
  const periodStartIso = new Date(periodStartMs).toISOString();
  const periodEndIso = new Date(periodEndMs).toISOString();
  const previousStartIso = new Date(previousStartMs).toISOString();
  const [periodProspects, previousProspects, periodReplies, previousReplies, periodApproved, previousApproved, periodTasks, previousTasks, sourceRows, baselineProspects] = await Promise.all([
    env.DB.prepare(`
      SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS total,
             SUM(CASE WHEN ${QUALIFIED_STATUSES} THEN 1 ELSE 0 END) AS qualified,
             SUM(CASE WHEN status = 'customer' THEN 1 ELSE 0 END) AS customers
      FROM prospects WHERE organization_id = ? AND created_at >= ? AND created_at < ?
      GROUP BY day
    `).bind(orgId, periodStartIso, periodEndIso).all(),
    env.DB.prepare(`
      SELECT COUNT(*) AS total,
             SUM(CASE WHEN ${QUALIFIED_STATUSES} THEN 1 ELSE 0 END) AS qualified,
             SUM(CASE WHEN status = 'customer' THEN 1 ELSE 0 END) AS customers
      FROM prospects WHERE organization_id = ? AND created_at >= ? AND created_at < ?
    `).bind(orgId, previousStartIso, periodStartIso).first(),
    env.DB.prepare(`
      SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS total
      FROM prospect_activities WHERE organization_id = ? AND type = 'incoming_reply' AND created_at >= ? AND created_at < ?
      GROUP BY day
    `).bind(orgId, periodStartIso, periodEndIso).all(),
    env.DB.prepare("SELECT COUNT(*) AS total FROM prospect_activities WHERE organization_id = ? AND type = 'incoming_reply' AND created_at >= ? AND created_at < ?")
      .bind(orgId, previousStartIso, periodStartIso).first(),
    env.DB.prepare(`
      SELECT substr(approved_at, 1, 10) AS day, COUNT(*) AS total
      FROM campaign_messages WHERE organization_id = ? AND approved_at IS NOT NULL AND approved_at >= ? AND approved_at < ?
      GROUP BY day
    `).bind(orgId, periodStartIso, periodEndIso).all(),
    env.DB.prepare("SELECT COUNT(*) AS total FROM campaign_messages WHERE organization_id = ? AND approved_at IS NOT NULL AND approved_at >= ? AND approved_at < ?")
      .bind(orgId, previousStartIso, periodStartIso).first(),
    env.DB.prepare(`
      SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS total
      FROM follow_up_tasks WHERE organization_id = ? AND created_at >= ? AND created_at < ?
      GROUP BY day
    `).bind(orgId, periodStartIso, periodEndIso).all(),
    env.DB.prepare("SELECT COUNT(*) AS total FROM follow_up_tasks WHERE organization_id = ? AND created_at >= ? AND created_at < ?")
      .bind(orgId, previousStartIso, periodStartIso).first(),
    env.DB.prepare("SELECT source, COUNT(*) AS total FROM prospects WHERE organization_id = ? GROUP BY source ORDER BY total DESC, source ASC")
      .bind(orgId).all(),
    env.DB.prepare("SELECT COUNT(*) AS total FROM prospects WHERE organization_id = ? AND created_at < ?")
      .bind(orgId, periodStartIso).first()
  ]);
  const dayKeys = [];
  for (let index = 0; index < days; index += 1) dayKeys.push(new Date(periodStartMs + index * DAY_MS).toISOString().slice(0, 10));
  const dayIndex = new Map(dayKeys.map((key, index) => [key, index]));
  const dailySeries = (result, field = "total") => {
    const values = Array(days).fill(0);
    for (const row of result?.results ?? []) {
      const index = dayIndex.get(row.day);
      if (index !== undefined) values[index] += Number(row[field] ?? 0);
    }
    return values;
  };
  const sumOf = (values) => values.reduce((acc, value) => acc + value, 0);
  const changePct = (current, previous) => (previous > 0 ? Math.round(((current - previous) / previous) * 100) : (current > 0 ? null : 0));
  const kpi = (value, previous, spark) => ({ value, previous, deltaPct: changePct(value, previous), spark });
  const prospectsNew = dailySeries(periodProspects);
  const qualifiedNew = dailySeries(periodProspects, "qualified");
  const customersNew = dailySeries(periodProspects, "customers");
  const conversations = dailySeries(periodReplies);
  const draftsApproved = dailySeries(periodApproved);
  const followUps = dailySeries(periodTasks);
  let runningTotal = Number(baselineProspects?.total ?? 0);
  const cumulativeProspects = prospectsNew.map((value) => { runningTotal += value; return runningTotal; });
  const totalProspects = Number(totals?.total ?? 0);
  const sourceItems = (sourceRows?.results ?? []).map((row) => ({ name: row.source || "Unspecified", count: Number(row.total ?? 0) }));
  const topSources = sourceItems.slice(0, 4).map((item) => ({ ...item, pct: totalProspects > 0 ? Math.round((item.count / totalProspects) * 1000) / 10 : 0 }));
  const otherSourceCount = sourceItems.slice(4).reduce((acc, item) => acc + item.count, 0);
  if (otherSourceCount > 0) topSources.push({ name: "Other sources", count: otherSourceCount, pct: Math.round((otherSourceCount / totalProspects) * 1000) / 10 });
  const weekly = (values) => {
    const spark = values.slice(-7);
    const value = sumOf(spark);
    const previous = values.length >= 14 ? sumOf(values.slice(-14, -7)) : 0;
    return { value, previous, deltaPct: changePct(value, previous), spark };
  };
  const dashboard = {
    period: { days, start: periodStartIso, end: periodEndIso, firstDay: dayKeys[0], lastDay: dayKeys[dayKeys.length - 1] },
    kpis: {
      qualifiedLeads: kpi(sumOf(qualifiedNew), Number(previousProspects?.qualified ?? 0), qualifiedNew),
      conversations: kpi(sumOf(conversations), Number(previousReplies?.total ?? 0), conversations),
      approvedDrafts: kpi(sumOf(draftsApproved), Number(previousApproved?.total ?? 0), draftsApproved),
      followUps: kpi(sumOf(followUps), Number(previousTasks?.total ?? 0), followUps),
      customers: kpi(sumOf(customersNew), Number(previousProspects?.customers ?? 0), customersNew)
    },
    chart: {
      labels: dayKeys,
      newProspects: prospectsNew,
      cumulativeProspects,
      baselineProspects: Number(baselineProspects?.total ?? 0)
    },
    funnel: {
      leads: sumOf(prospectsNew),
      qualified: sumOf(qualifiedNew),
      approvedDrafts: sumOf(draftsApproved),
      customers: sumOf(customersNew)
    },
    sources: { total: totalProspects, items: topSources },
    summary: [
      { key: "prospects", label: "New prospects this week", ...weekly(prospectsNew) },
      { key: "qualified", label: "Qualified leads this week", ...weekly(qualifiedNew) },
      { key: "conversations", label: "Conversations this week", ...weekly(conversations) },
      { key: "draftsApproved", label: "Drafts approved this week", ...weekly(draftsApproved) }
    ],
    note: "All dashboard figures are computed from this workspace's records. No sample or fabricated data is shown."
  };
  let recommendations = [];
  try {
    const rec = buildGrowthRecommendations({
      campaigns: [],
      leads: (leadSnapshot?.results ?? []).map((row) => ({
        leadId: row.id,
        company: row.company,
        status: row.status === "in_conversation" ? "in_conversation" : row.status,
        suppressed: row.status === "suppressed",
        contactPermitted: Number(row.contact_permitted) === 1 && row.status !== "suppressed"
      })),
      tasks: (taskSnapshot?.results ?? []).map((row) => ({
        taskId: row.id,
        title: row.title,
        status: row.status === "open" || row.status === "in_progress" || row.status === "completed" || row.status === "cancelled" ? row.status : "in_progress",
        overdue: row.due_at < nowIso
      }))
    });
    recommendations = rec.recommendations;
  } catch {
    recommendations = [];
  }
  let manager = { latest: null, counts: [] };
  try {
    const [latestManager, managerCounts] = await Promise.all([
      env.DB.prepare("SELECT id, command, status, workflow_id, plan_json, result_json, error_code, created_at, completed_at FROM manager_commands WHERE organization_id = ? ORDER BY created_at DESC LIMIT 1").bind(orgId).first(),
      env.DB.prepare("SELECT status, COUNT(*) AS total FROM manager_commands WHERE organization_id = ? GROUP BY status").bind(orgId).all()
    ]);
    const parseJson = (value) => { try { return value ? JSON.parse(value) : null; } catch { return null; } };
    manager = {
      latest: latestManager ? {
        id: latestManager.id,
        command: latestManager.command,
        status: latestManager.status,
        workflowId: latestManager.workflow_id ?? null,
        errorCode: latestManager.error_code ?? null,
        planSummary: parseJson(latestManager.plan_json)?.command_summary ?? null,
        agentsCompleted: parseJson(latestManager.result_json)?.agentsCompleted ?? 0,
        agentsTotal: parseJson(latestManager.result_json)?.agentsTotal ?? 6,
        createdAt: latestManager.created_at,
        completedAt: latestManager.completed_at ?? null
      } : null,
      counts: (managerCounts?.results ?? []).map((row) => ({ status: row.status, total: Number(row.total ?? 0) }))
    };
  } catch { /* manager_commands table arrives with migration 0012 */ }
  return json({
    metrics: {
      prospectsTotal: Number(totals?.total ?? 0),
      prospectsNeedsReview: Number(totals?.needsReview ?? 0),
      prospectsAdded30d: Number(totals?.added30d ?? 0),
      prospectsSuppressed: Number(totals?.suppressed ?? 0),
      draftsAwaitingApproval: Number(campaignsAwaiting?.total ?? 0),
      campaignsApproved: Number(campaignsApproved?.total ?? 0),
      repliesReceived: Number(replies?.total ?? 0),
      tasksDue: Number(tasksDue?.total ?? 0),
      tasksOpen: Number(openTasks?.total ?? 0),
      pendingInvitations: Number(pendingInvites?.total ?? 0)
    },
    usage: {
      month: utcMonth(now),
      plan,
      used: usage,
      limits
    },
    recentActivity: (recentResult?.results ?? []).map((row) => ({ id: row.id, type: row.type, detail: row.detail, createdAt: row.createdAt })),
    dashboard,
    manager,
    recommendations,
    automationPaused: flags.outreachPaused || !flags.available || Number(settings.automation_paused) === 1,
    platformOutreachPaused: flags.outreachPaused || !flags.available,
    note: "Every figure is computed from rows owned by this workspace. No sample or fabricated data is shown."
  });
}
