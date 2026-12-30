import { ApiError, newId, normalizeEmail, utcMonth } from "./http.js";
import { normalizePlan, quotasForPlan } from "./plan-catalog.js";

const ROLES = new Set(["owner", "admin", "member", "viewer"]);
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

function validMembershipRow(row, userId) {
  if (!row) return null;
  if (row.userId !== userId || row.status !== "active" || !ROLES.has(row.role) ||
      typeof row.tenantId !== "string" || !ID_RE.test(row.tenantId)) {
    return null;
  }
  return Object.freeze({
    userId: row.userId,
    tenantId: row.tenantId,
    role: row.role,
    status: "active",
    organizationName: row.organizationName ?? null,
    plan: normalizePlan(row.plan),
    emailVerified: Number(row.emailVerified) === 1
  });
}

/**
 * Resolve the user's trusted active organization membership from D1.
 * The user ID must come from a verified session, never from request JSON.
 * Fails closed on database errors or malformed rows.
 */
export async function resolveActiveMembership(db, userId) {
  if (!db || typeof db.prepare !== "function" || typeof userId !== "string" || !ID_RE.test(userId)) {
    return null;
  }
  try {
    const active = await db.prepare(`
      SELECT m.user_id AS userId, m.organization_id AS tenantId, m.role AS role,
             m.status AS status, o.name AS organizationName, o.plan AS plan,
             u.email_verified AS emailVerified
      FROM organization_memberships m
      INNER JOIN organizations o ON o.id = m.organization_id
      INNER JOIN users u ON u.id = m.user_id
      WHERE m.user_id = ? AND m.status = 'active' AND u.active_organization_id = m.organization_id
      LIMIT 1
    `).bind(userId).first();
    if (active) return validMembershipRow(active, userId);

    const fallback = await db.prepare(`
      SELECT m.user_id AS userId, m.organization_id AS tenantId, m.role AS role,
             m.status AS status, o.name AS organizationName, o.plan AS plan,
             u.email_verified AS emailVerified
      FROM organization_memberships m
      INNER JOIN organizations o ON o.id = m.organization_id
      INNER JOIN users u ON u.id = m.user_id
      WHERE m.user_id = ? AND m.status = 'active'
      ORDER BY m.created_at ASC
      LIMIT 1
    `).bind(userId).first();
    return validMembershipRow(fallback, userId);
  } catch {
    return null;
  }
}

export async function findUserByEmail(db, email) {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;
  return db.prepare(
    "SELECT id, email, password_hash, plan, created_at, email_verified, active_organization_id FROM users WHERE email = ? LIMIT 1"
  ).bind(normalized).first();
}

export async function findUserById(db, userId) {
  if (typeof userId !== "string" || !ID_RE.test(userId)) return null;
  return db.prepare(
    "SELECT id, email, password_hash, plan, created_at, email_verified, active_organization_id FROM users WHERE id = ? LIMIT 1"
  ).bind(userId).first();
}

export async function getOrganization(db, organizationId) {
  if (typeof organizationId !== "string" || !ID_RE.test(organizationId)) return null;
  return db.prepare(
    "SELECT id, name, owner_user_id, plan, created_at, updated_at FROM organizations WHERE id = ? LIMIT 1"
  ).bind(organizationId).first();
}

export async function getOrgSettings(db, organizationId) {
  const row = await db.prepare(
    "SELECT organization_id, business_name, website, industry, country, target_customer, value_proposition, timezone, automation_paused, training_mode, auto_send_enabled, outreach_daily_limit, panic_stopped, training_completed_at, auto_send_approved_at, auto_send_approved_by, updated_at FROM organization_settings WHERE organization_id = ? LIMIT 1"
  ).bind(organizationId).first();
  if (row) return row;
  return {
    organization_id: organizationId,
    business_name: null,
    website: null,
    industry: null,
    country: null,
    target_customer: null,
    value_proposition: null,
    timezone: "UTC",
    automation_paused: 0,
    training_mode: 0,
    auto_send_enabled: 0,
    outreach_daily_limit: 100,
    panic_stopped: 0,
    training_completed_at: null,
    auto_send_approved_at: null,
    auto_send_approved_by: null,
    updated_at: null
  };
}

/** Atomically consume monthly usage against the trusted plan quota. */
export async function consumeUsage(db, { organizationId, metric, quantity = 1, plan, now = new Date() }) {
  const month = utcMonth(now);
  const normalizedPlan = normalizePlan(plan);
  const limit = quotasForPlan(normalizedPlan)[metric];
  if (!Number.isSafeInteger(limit)) throw new Error("invalid_usage_metric");
  const qty = Number(quantity);
  if (!Number.isSafeInteger(qty) || qty < 1) throw new Error("invalid_usage_quantity");
  const nowIso = now.toISOString();
  await db.prepare(
    "INSERT OR IGNORE INTO organization_usage (organization_id, month, metric, used, updated_at) VALUES (?, ?, ?, 0, ?)"
  ).bind(organizationId, month, metric, nowIso).run();
  const result = await db.prepare(
    "UPDATE organization_usage SET used = used + ?, updated_at = ? WHERE organization_id = ? AND month = ? AND metric = ? AND used + ? <= ?"
  ).bind(qty, nowIso, organizationId, month, metric, qty, limit).run();
  return { allowed: Number(result?.meta?.changes ?? 0) > 0, month, limit, quantity: qty };
}

export async function getUsageMap(db, organizationId, month = utcMonth()) {
  const usage = { prospects: 0, campaignDrafts: 0, reports: 0, aiRuns: 0 };
  const result = await db.prepare(
    "SELECT metric, used FROM organization_usage WHERE organization_id = ? AND month = ?"
  ).bind(organizationId, month).all();
  for (const row of result?.results ?? []) {
    if (Object.hasOwn(usage, row.metric)) usage[row.metric] = Number(row.used) || 0;
  }
  return usage;
}

export async function findSuppressionEmail(db, organizationId, email) {
  const normalized = normalizeEmail(email);
  if (!normalized) return false;
  const row = await db.prepare(
    "SELECT id FROM suppressions WHERE organization_id = ? AND email = ? LIMIT 1"
  ).bind(organizationId, normalized).first();
  return Boolean(row);
}

export async function listSuppressedEmails(db, organizationId) {
  const result = await db.prepare(
    "SELECT email FROM suppressions WHERE organization_id = ? LIMIT 10000"
  ).bind(organizationId).all();
  return new Set((result?.results ?? []).map((row) => row.email));
}

/** Insert a suppression idempotently. Existing suppression rows are never removed by re-import. */
export async function addSuppression(db, { organizationId, email, reason, source = null, createdByUserId = null, now = new Date().toISOString() }) {
  const normalized = normalizeEmail(email);
  if (!normalized) throw new ApiError(400, "invalid_email", "A valid email address is required to suppress a contact.");
  const id = newId("sup");
  await db.prepare(
    "INSERT OR IGNORE INTO suppressions (id, organization_id, email, reason, source, created_by_user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
  ).bind(id, organizationId, normalized, reason, source, createdByUserId, now).run();
  const row = await db.prepare(
    "SELECT id, email, reason, source, created_by_user_id, created_at FROM suppressions WHERE organization_id = ? AND email = ? LIMIT 1"
  ).bind(organizationId, normalized).first();
  return row;
}

export function platformFlagsUnavailable() {
  return Object.freeze({ outreachPaused: true, jobsPaused: true, available: false });
}

/** Read platform-wide pause controls from KV. Fail closed if KV is unavailable. */
const PLATFORM_FLAGS_MEMO = new WeakMap();
export async function readPlatformFlags(env) {
  const now = Date.now();
  const cached = PLATFORM_FLAGS_MEMO.get(env);
  if (cached && now - cached.at < 60000) return cached.value;
  const kv = env?.KV;
  if (!kv || typeof kv.get !== "function") {
    const v = platformFlagsUnavailable();
    PLATFORM_FLAGS_MEMO.set(env, { value: v, at: now });
    return v;
  }
  try {
    const [outreach, jobs] = await Promise.all([
      kv.get("platform:pause_outreach"),
      kv.get("platform:pause_jobs")
    ]);
    const v = Object.freeze({
      outreachPaused: outreach === "1",
      jobsPaused: jobs === "1",
      available: true
    });
    PLATFORM_FLAGS_MEMO.set(env, { value: v, at: now });
    return v;
  } catch {
    const v = platformFlagsUnavailable();
    PLATFORM_FLAGS_MEMO.set(env, { value: v, at: now });
    return v;
  }
}

export async function assertOutreachAllowed(db, env, organizationId) {
  const flags = await readPlatformFlags(env);
  if (!flags.available) {
    throw new ApiError(503, "platform_controls_unavailable", "Service controls are unavailable. Try again shortly.");
  }
  if (flags.outreachPaused) {
    throw new ApiError(409, "outreach_paused", "Outreach actions are paused by the platform administrator.");
  }
  const settings = await getOrgSettings(db, organizationId);
  if (Number(settings.automation_paused) === 1) {
    throw new ApiError(409, "workspace_paused", "Workspace automation is paused. Resume it in workspace settings first.");
  }
  if (Number(settings.panic_stopped) === 1) {
    throw new ApiError(409, "panic_stopped", "Outreach is stopped. Clear the panic button first.");
  }
  const { outreachSendingStatus } = await import("./sending-engine.js");
  const status = outreachSendingStatus(env);
  const capture = status.provider === "capture";
  if (!status.enabled && !capture) {
    throw new ApiError(409, "outreach_sending_disabled", "Outbound sending is not enabled on this deployment.");
  }
}

export function isValidId(value) {
  return typeof value === "string" && ID_RE.test(value);
}
