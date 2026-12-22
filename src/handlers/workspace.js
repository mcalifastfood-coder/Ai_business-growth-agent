import {
  ApiError, clientIp, enforceRateLimit, json, newId, normalizeEmail, randomToken,
  readJson, sha256Hex, utcMonth, withSetCookies, isHttpUrl
} from "../http.js";
import { verifyPassword } from "../auth-crypto.js";
import { recordAudit } from "../audit.js";
import { resolveActiveOrganizationMembership } from "../organization-store.js";
import { evaluateMembershipChange } from "../membership-lifecycle.js";
import { evaluateInvitationAcceptance } from "../org-invitations.js";
import { emailDeliveryStatus } from "../email-provider.js";
import {
  addSuppression, findUserById, getOrganization, getOrgSettings, readPlatformFlags,
  resolveActiveMembership
} from "../store.js";
import { normalizePlan } from "../plan-catalog.js";
import { resolveEffectivePlan } from "../entitlements.js";
import {
  requireSession, requireAction, requireRole, buildMePayload, clearedAuthCookies, csrfCookieIfMissing
} from "../session-guard.js";

const INVITABLE_ROLES = ["admin", "member", "viewer"];
const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_TEXT = 500;

async function requireOrgAdmin(auth) {
  requireRole(auth, ["owner", "admin"]);
}

export async function handleMe(request, env) {
  const auth = await requireSession(request, env, { allowUnverified: true });
  const payload = await buildMePayload(env, auth.principal);
  const [flags, workspacesResult] = await Promise.all([
    readPlatformFlags(env),
    env.DB.prepare(`
      SELECT m.organization_id AS id, o.name AS name, m.role AS role,
             CASE WHEN u.active_organization_id = m.organization_id THEN 1 ELSE 0 END AS active
      FROM organization_memberships m
      INNER JOIN organizations o ON o.id = m.organization_id
      INNER JOIN users u ON u.id = m.user_id
      WHERE m.user_id = ? AND m.status = 'active'
      ORDER BY m.created_at ASC LIMIT 50
    `).bind(auth.principal.userId).all()
  ]);
  const csrf = csrfCookieIfMissing(request);
  return withSetCookies(json({
    ...payload,
    workspaces: (workspacesResult?.results ?? []).map((row) => ({
      id: row.id, name: row.name, role: row.role, active: Number(row.active) === 1
    })),
    platform: { outreachPaused: flags.outreachPaused || !flags.available },
    integrations: { ai: "not_configured", email: emailDeliveryStatus(env).configured ? "configured" : "not_configured", payments: "not_configured" }
  }), csrf ? [csrf] : []);
}

export async function handleWorkspaceGet(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "read");
  const { tenantId, role } = auth.principal;
  const [org, settings, effective, membersResult, invitationsResult, flags] = await Promise.all([
    getOrganization(env.DB, tenantId),
    getOrgSettings(env.DB, tenantId),
    resolveEffectivePlan(env.DB, tenantId),
    env.DB.prepare(`
      SELECT m.user_id AS userId, m.role, m.status, m.created_at AS createdAt, u.email
      FROM organization_memberships m INNER JOIN users u ON u.id = m.user_id
      WHERE m.organization_id = ? ORDER BY m.created_at ASC LIMIT 200
    `).bind(tenantId).all(),
    env.DB.prepare(`
      SELECT id, email, role, status, created_at AS createdAt, expires_at AS expiresAt
      FROM organization_invitations WHERE organization_id = ? ORDER BY created_at DESC LIMIT 100
    `).bind(tenantId).all(),
    readPlatformFlags(env)
  ]);
  const canManage = role === "owner" || role === "admin";
  return json({
    organization: {
      id: org.id,
      name: org.name,
      plan: effective.plan,
      planSource: effective.source,
      entitlement: effective.entitlement,
      createdAt: org.created_at,
      role
    },
    settings: {
      businessName: settings.business_name ?? "",
      website: settings.website ?? "",
      industry: settings.industry ?? "",
      country: settings.country ?? "",
      targetCustomer: settings.target_customer ?? "",
      valueProposition: settings.value_proposition ?? "",
      timezone: settings.timezone ?? "UTC",
      automationPaused: Number(settings.automation_paused) === 1,
      updatedAt: settings.updated_at ?? null
    },
    members: (membersResult?.results ?? []).map((row) => ({
      userId: row.userId, email: row.email, role: row.role, status: row.status, createdAt: row.createdAt
    })),
    invitations: canManage ? (invitationsResult?.results ?? []).map((row) => ({
      id: row.id, email: row.email, role: row.role,
      status: row.status === "pending" && row.expiresAt <= new Date().toISOString() ? "expired" : row.status,
      createdAt: row.createdAt, expiresAt: row.expiresAt
    })) : [],
    canManage,
    platform: { outreachPaused: flags.outreachPaused || !flags.available }
  });
}

export async function handleWorkspaceUpdate(request, env) {
  const auth = await requireSession(request, env);
  requireOrgAdmin(auth);
  const body = await readJson(request);
  if (typeof body.name !== "string") throw new ApiError(400, "invalid_name", "Workspace name is required.");
  const name = body.name.trim();
  if (name.length < 1 || name.length > 160) throw new ApiError(400, "invalid_name", "Workspace name must be 1 to 160 characters.");
  const nowIso = new Date().toISOString();
  await env.DB.prepare("UPDATE organizations SET name = ?, updated_at = ? WHERE id = ?").bind(name, nowIso, auth.principal.tenantId).run();
  await recordAudit(env.DB, {
    organizationId: auth.principal.tenantId,
    actorUserId: auth.principal.userId,
    action: "workspace.renamed",
    resourceType: "organization",
    resourceId: auth.principal.tenantId
  });
  return json({ ok: true, name });
}

function optionalText(value, field, max) {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new ApiError(400, "invalid_field", `${field} must be text.`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw new ApiError(400, "invalid_field", `${field} must be at most ${max} characters.`);
  return trimmed || null;
}

export async function handleWorkspaceSettingsUpdate(request, env) {
  const auth = await requireSession(request, env);
  requireAction(auth, "update");
  const body = await readJson(request);
  const businessName = optionalText(body.businessName, "Business name", 160);
  const website = optionalText(body.website, "Website", 2048);
  if (website && !isHttpUrl(website)) throw new ApiError(400, "invalid_website", "Website must be an http(s) URL.");
  const industry = optionalText(body.industry, "Industry", 120);
  const country = optionalText(body.country, "Country", 120);
  const targetCustomer = optionalText(body.targetCustomer, "Target customer", 500);
  const valueProposition = optionalText(body.valueProposition, "Value proposition", 1000);
  const timezone = optionalText(body.timezone, "Timezone", 64) ?? "UTC";
  if (!/^[A-Za-z0-9_+\-/]{1,64}$/.test(timezone)) throw new ApiError(400, "invalid_timezone", "Timezone is not valid.");
  const nowIso = new Date().toISOString();
  const orgId = auth.principal.tenantId;
  await env.DB.prepare(
    "INSERT OR IGNORE INTO organization_settings (organization_id, timezone, automation_paused, updated_at) VALUES (?, 'UTC', 0, ?)"
  ).bind(orgId, nowIso).run();
  await env.DB.prepare(`
    UPDATE organization_settings
    SET business_name = ?, website = ?, industry = ?, country = ?, target_customer = ?,
        value_proposition = ?, timezone = ?, updated_at = ?
    WHERE organization_id = ?
  `).bind(businessName, website, industry, country, targetCustomer, valueProposition, timezone, nowIso, orgId).run();
  for (const [field, column] of [["discoveryEnabled", "discovery_enabled"], ["enrichmentEnabled", "enrichment_enabled"], ["followupsEnabled", "followups_enabled"]]) {
    if (body[field] !== undefined) {
      if (typeof body[field] !== "boolean") throw new ApiError(400, "invalid_field", `${field} must be true or false.`);
      await env.DB.prepare(`UPDATE organization_settings SET ${column} = ?, updated_at = ? WHERE organization_id = ?`)
        .bind(body[field] ? 1 : 0, nowIso, orgId).run();
    }
  }
  await recordAudit(env.DB, {
    organizationId: orgId,
    actorUserId: auth.principal.userId,
    action: "workspace.settings_updated",
    resourceType: "organization_settings",
    resourceId: orgId
  });
  return json({ ok: true });
}

export async function handleWorkspaceAutomation(request, env) {
  const auth = await requireSession(request, env);
  await requireOrgAdmin(auth);
  const body = await readJson(request);
  if (typeof body.paused !== "boolean") throw new ApiError(400, "invalid_request", "paused must be true or false.");
  const nowIso = new Date().toISOString();
  const orgId = auth.principal.tenantId;
  await env.DB.prepare(
    "INSERT OR IGNORE INTO organization_settings (organization_id, timezone, automation_paused, updated_at) VALUES (?, 'UTC', 0, ?)"
  ).bind(orgId, nowIso).run();
  await env.DB.prepare(
    "UPDATE organization_settings SET automation_paused = ?, updated_at = ? WHERE organization_id = ?"
  ).bind(body.paused ? 1 : 0, nowIso, orgId).run();
  await recordAudit(env.DB, {
    organizationId: orgId,
    actorUserId: auth.principal.userId,
    action: body.paused ? "workspace.automation_paused" : "workspace.automation_resumed",
    resourceType: "organization_settings",
    resourceId: orgId
  });
  return json({ ok: true, automationPaused: body.paused });
}

export async function handleWorkspaceSwitch(request, env) {
  const auth = await requireSession(request, env);
  const body = await readJson(request);
  const organizationId = typeof body.organizationId === "string" ? body.organizationId : "";
  const resolved = await resolveActiveOrganizationMembership(env.DB, {
    userId: auth.principal.userId,
    organizationId
  });
  if (!resolved.ok) throw new ApiError(404, "not_found", "Workspace not found.");
  const nowIso = new Date().toISOString();
  await env.DB.prepare("UPDATE users SET active_organization_id = ? WHERE id = ?")
    .bind(organizationId, auth.principal.userId).run();
  await recordAudit(env.DB, {
    organizationId,
    actorUserId: auth.principal.userId,
    action: "workspace.switched",
    resourceType: "organization",
    resourceId: organizationId
  });
  return json({
    ok: true,
    organization: { id: organizationId, name: resolved.membership.organizationName, role: resolved.membership.role },
    updatedAt: nowIso
  });
}

export async function handleMembersUpdate(request, env, targetUserId) {
  const auth = await requireSession(request, env);
  requireAction(auth, "manage_members");
  const orgId = auth.principal.tenantId;
  const targetId = String(targetUserId ?? "");
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(targetId)) {
    throw new ApiError(404, "not_found", "Member not found.");
  }
  const body = await readJson(request);
  const action = body.action;
  const targetRow = await env.DB.prepare(
    "SELECT user_id, organization_id, role, status FROM organization_memberships WHERE organization_id = ? AND user_id = ? LIMIT 1"
  ).bind(orgId, targetId).first();
  if (!targetRow) throw new ApiError(404, "not_found", "Member not found.");
  const actor = { userId: auth.principal.userId, tenantId: orgId, role: auth.principal.role, status: "active" };
  const target = {
    userId: targetRow.user_id,
    tenantId: targetRow.organization_id,
    role: targetRow.role,
    status: targetRow.status
  };
  const decision = evaluateMembershipChange({ actor, target, action, newRole: body.newRole });
  if (!decision.allowed) {
    const messages = {
      role_change_denied: "Only the workspace owner can change that role.",
      owner_protected: "The workspace owner cannot be suspended or removed.",
      self_membership_change_denied: "You cannot change your own membership.",
      owner_required_for_admin_membership: "Only the workspace owner can manage another admin.",
      invalid_status_transition: "That membership change is not valid.",
      unsupported_action: "Unsupported membership action.",
      invalid_membership: "Membership change is not valid."
    };
    throw new ApiError(403, "forbidden", messages[decision.reason] ?? "You do not have permission to do that.");
  }
  const nowIso = new Date().toISOString();
  if (action === "remove") {
    await env.DB.prepare("DELETE FROM organization_memberships WHERE organization_id = ? AND user_id = ?")
      .bind(orgId, targetId).run();
  } else if (action === "change_role") {
    await env.DB.prepare("UPDATE organization_memberships SET role = ?, updated_at = ? WHERE organization_id = ? AND user_id = ?")
      .bind(body.newRole, nowIso, orgId, targetId).run();
  } else if (action === "suspend" || action === "reactivate") {
    await env.DB.prepare("UPDATE organization_memberships SET status = ?, updated_at = ? WHERE organization_id = ? AND user_id = ?")
      .bind(decision.membership.status, nowIso, orgId, targetId).run();
  }
  if (action === "suspend" || action === "remove" || action === "change_role") {
    const next = await resolveActiveMembership(env.DB, targetId);
    await env.DB.prepare("UPDATE users SET active_organization_id = ? WHERE id = ?")
      .bind(next?.tenantId ?? null, targetId).run();
  }
  await recordAudit(env.DB, {
    organizationId: orgId,
    actorUserId: auth.principal.userId,
    action: `membership.${decision.auditEvent.type.replace(/^membership_/, "")}`,
    resourceType: "membership",
    resourceId: `${orgId}:${targetId}`,
    metadata: {
      previousRole: target.role,
      newRole: decision.membership.role ?? target.role,
      status: decision.membership.status ?? target.status
    }
  });
  return json({ ok: true, userId: targetId, role: decision.membership.role ?? target.role, status: action === "remove" ? "removed" : (decision.membership.status ?? target.status) });
}

export async function handleInvitationsCreate(request, env, url) {
  const auth = await requireSession(request, env);
  requireAction(auth, "manage_members");
  const orgId = auth.principal.tenantId;
  await enforceRateLimit(env, { bucket: "invitation_create_org", key: orgId, limit: 30, windowSeconds: 3600 });
  const body = await readJson(request);
  const email = normalizeEmail(body.email);
  if (!email) throw new ApiError(400, "invalid_email", "Enter a valid email address.");
  if (!INVITABLE_ROLES.includes(body.role)) throw new ApiError(400, "invalid_role", "Role must be admin, member, or viewer.");
  const now = new Date();
  const nowIso = now.toISOString();

  const existingMember = await env.DB.prepare(
    "SELECT m.user_id FROM organization_memberships m INNER JOIN users u ON u.id = m.user_id WHERE m.organization_id = ? AND u.email = ? LIMIT 1"
  ).bind(orgId, email).first();
  if (existingMember) throw new ApiError(409, "already_member", "That email already belongs to a workspace member.");

  const pending = await env.DB.prepare(
    "SELECT id FROM organization_invitations WHERE organization_id = ? AND email = ? AND status = 'pending' AND expires_at > ? LIMIT 1"
  ).bind(orgId, email, nowIso).first();
  if (pending) throw new ApiError(409, "invitation_exists", "A pending invitation already exists for that email.");

  const rawToken = randomToken(32);
  const id = newId("inv");
  const expiresAt = new Date(now.getTime() + INVITATION_TTL_MS).toISOString();
  await env.DB.prepare(
    "INSERT INTO organization_invitations (id, organization_id, email, role, token_hash, invited_by_user_id, status, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)"
  ).bind(id, orgId, email, body.role, await sha256Hex(rawToken), auth.principal.userId, nowIso, expiresAt).run();
  await recordAudit(env.DB, {
    organizationId: orgId,
    actorUserId: auth.principal.userId,
    action: "invitation.created",
    resourceType: "invitation",
    resourceId: id,
    metadata: { role: body.role }
  });
  return json({
    ok: true,
    invitation: { id, email, role: body.role, status: "pending", expiresAt },
    inviteUrl: `${url.origin}/invite?token=${encodeURIComponent(rawToken)}`,
    emailDelivery: emailDeliveryStatus(env).configured ? "configured" : "not_configured",
    message: "The one-time invite link is shown once. Copy it and send it to the invitee through your own channel."
  }, 201);
}

export async function handleInvitationRevoke(request, env, invitationId) {
  const auth = await requireSession(request, env);
  requireAction(auth, "manage_members");
  const orgId = auth.principal.tenantId;
  const nowIso = new Date().toISOString();
  const result = await env.DB.prepare(
    "UPDATE organization_invitations SET status = 'revoked', revoked_at = ? WHERE id = ? AND organization_id = ? AND status = 'pending'"
  ).bind(nowIso, invitationId, orgId).run();
  if (Number(result?.meta?.changes ?? 0) !== 1) throw new ApiError(404, "not_found", "Invitation not found.");
  await recordAudit(env.DB, {
    organizationId: orgId,
    actorUserId: auth.principal.userId,
    action: "invitation.revoked",
    resourceType: "invitation",
    resourceId: invitationId
  });
  return json({ ok: true });
}

export async function handleInvitationPreview(request, env) {
  await enforceRateLimit(env, { bucket: "invitation_preview_ip", key: clientIp(request), limit: 60, windowSeconds: 3600 });
  const url = new URL(request.url);
  const token = url.searchParams.get("token") ?? "";
  if (token.length < 20 || token.length > 256) return json({ valid: false });
  const nowIso = new Date().toISOString();
  const row = await env.DB.prepare(`
    SELECT i.role, i.email, i.expires_at AS expiresAt, o.name AS organizationName
    FROM organization_invitations i INNER JOIN organizations o ON o.id = i.organization_id
    WHERE i.token_hash = ? AND i.status = 'pending' AND i.expires_at > ? LIMIT 1
  `).bind(await sha256Hex(token), nowIso).first();
  if (!row) return json({ valid: false });
  return json({ valid: true, organizationName: row.organizationName, email: row.email, role: row.role, expiresAt: row.expiresAt });
}

export async function handleInvitationAccept(request, env) {
  const auth = await requireSession(request, env);
  const userId = auth.principal.userId;
  await enforceRateLimit(env, { bucket: "invitation_accept_ip", key: clientIp(request), limit: 30, windowSeconds: 3600 });
  const body = await readJson(request);
  if (typeof body.token !== "string" || body.token.length < 20 || body.token.length > 256) {
    throw new ApiError(400, "invalid_invitation", "This invitation is no longer valid.");
  }
  const now = new Date();
  const nowIso = now.toISOString();
  const tokenHash = await sha256Hex(body.token);
  const row = await env.DB.prepare(`
    SELECT i.id, i.organization_id, i.email, i.role, i.token_hash, i.status, i.expires_at
    FROM organization_invitations i WHERE i.token_hash = ? LIMIT 1
  `).bind(tokenHash).first();
  if (!row) throw new ApiError(404, "not_found", "This invitation is no longer valid.");

  const [user, membershipsResult] = await Promise.all([
    findUserById(env.DB, userId),
    env.DB.prepare("SELECT organization_id FROM organization_memberships WHERE user_id = ?").bind(userId).all()
  ]);
  if (!user) throw new ApiError(401, "unauthenticated", "Sign in to continue.");
  const membershipTenantIds = (membershipsResult?.results ?? []).map((item) => item.organization_id);
  // Possession of the secret invitation token delivered to the invitation email,
  // combined with an account for that same email, proves control of that inbox.
  const decision = evaluateInvitationAcceptance({
    invitation: {
      id: row.id,
      tenantId: row.organization_id,
      email: row.email,
      role: row.role,
      tokenHash: row.token_hash,
      status: row.status,
      expiresAt: row.expires_at
    },
    account: { userId, email: user.email, emailVerified: true, membershipTenantIds },
    now: nowIso
  });
  if (!decision.allowed) {
    const messages = {
      invitation_expired: [400, "This invitation has expired."],
      verified_email_required: [403, "Verify your email before accepting this invitation."],
      email_mismatch: [403, "Sign in with the email address this invitation was sent to."],
      membership_already_exists_or_invalid: [409, "You already belong to this workspace."],
      account_required: [401, "Sign in to continue."],
      invalid_or_inactive_invitation: [404, "This invitation is no longer valid."]
    };
    const [status, message] = messages[decision.reason] ?? [400, "This invitation is no longer valid."];
    throw new ApiError(status, decision.reason, message);
  }

  const consumed = await env.DB.prepare(
    "UPDATE organization_invitations SET status = 'accepted', accepted_at = ? WHERE id = ? AND organization_id = ? AND status = 'pending' AND expires_at > ?"
  ).bind(nowIso, row.id, row.organization_id, nowIso).run();
  if (Number(consumed?.meta?.changes ?? 0) !== 1) {
    throw new ApiError(409, "invitation_already_used", "This invitation was already used.");
  }
  try {
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO organization_memberships (id, organization_id, user_id, role, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', ?, ?)"
      ).bind(newId("mem"), row.organization_id, userId, row.role, nowIso, nowIso),
      env.DB.prepare("UPDATE users SET email_verified = 1, active_organization_id = ? WHERE id = ?").bind(row.organization_id, userId)
    ]);
  } catch (error) {
    await env.DB.prepare("UPDATE organization_invitations SET status = 'pending', accepted_at = NULL WHERE id = ? AND organization_id = ? AND status = 'accepted'")
      .bind(row.id, row.organization_id).run();
    if (/UNIQUE/i.test(String(error?.message ?? ""))) {
      throw new ApiError(409, "membership_exists", "You already belong to this workspace.");
    }
    throw error;
  }
  await recordAudit(env.DB, {
    organizationId: row.organization_id,
    actorUserId: userId,
    action: "invitation.accepted",
    resourceType: "invitation",
    resourceId: row.id,
    metadata: { role: row.role }
  });
  return json({
    ok: true,
    ...(await buildMePayload(env, { userId, tenantId: row.organization_id, role: row.role }))
  });
}

function csvEscape(value) {
  if (value === null || value === undefined) return "";
  const text = String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export async function handleAccountExport(request, env) {
  const auth = await requireSession(request, env);
  const { userId, tenantId, role } = auth.principal;
  await enforceRateLimit(env, { bucket: "account_export_org", key: tenantId, limit: 10, windowSeconds: 3600 });
  const [user, org, settings, memberships] = await Promise.all([
    findUserById(env.DB, userId),
    getOrganization(env.DB, tenantId),
    getOrgSettings(env.DB, tenantId),
    env.DB.prepare(
      "SELECT organization_id, role, status, created_at FROM organization_memberships WHERE user_id = ?"
    ).bind(userId).all()
  ]);
  const exportData = {
    exportedAt: new Date().toISOString(),
    scope: role === "owner" || role === "admin" ? "account_and_active_workspace" : "account_and_own_records",
    user: { id: user.id, email: user.email, emailVerified: Number(user.email_verified) === 1, createdAt: user.created_at },
    memberships: memberships?.results ?? [],
    activeOrganization: { id: org.id, name: org.name, plan: normalizePlan(org.plan), role, settings }
  };
  if (role === "owner" || role === "admin") {
    const [prospects, notes, activities, campaigns, messages, tasks, suppressions, usage] = await Promise.all([
      env.DB.prepare("SELECT * FROM prospects WHERE organization_id = ? ORDER BY created_at LIMIT 10000").bind(tenantId).all(),
      env.DB.prepare("SELECT * FROM prospect_notes WHERE organization_id = ? ORDER BY created_at LIMIT 10000").bind(tenantId).all(),
      env.DB.prepare("SELECT * FROM prospect_activities WHERE organization_id = ? ORDER BY created_at LIMIT 10000").bind(tenantId).all(),
      env.DB.prepare("SELECT * FROM growth_campaigns WHERE organization_id = ? ORDER BY created_at LIMIT 1000").bind(tenantId).all(),
      env.DB.prepare("SELECT * FROM campaign_messages WHERE organization_id = ? ORDER BY created_at LIMIT 10000").bind(tenantId).all(),
      env.DB.prepare("SELECT * FROM follow_up_tasks WHERE organization_id = ? ORDER BY created_at LIMIT 10000").bind(tenantId).all(),
      env.DB.prepare("SELECT * FROM suppressions WHERE organization_id = ? ORDER BY created_at LIMIT 10000").bind(tenantId).all(),
      env.DB.prepare("SELECT month, metric, used FROM organization_usage WHERE organization_id = ? ORDER BY month, metric").bind(tenantId).all()
    ]);
    Object.assign(exportData, {
      prospects: prospects?.results ?? [],
      notes: notes?.results ?? [],
      activities: activities?.results ?? [],
      campaigns: campaigns?.results ?? [],
      campaignMessages: messages?.results ?? [],
      tasks: tasks?.results ?? [],
      suppressions: suppressions?.results ?? [],
      usage: usage?.results ?? []
    });
  } else {
    const [prospects, notes, tasks] = await Promise.all([
      env.DB.prepare("SELECT * FROM prospects WHERE organization_id = ? AND created_by_user_id = ? ORDER BY created_at LIMIT 10000").bind(tenantId, userId).all(),
      env.DB.prepare("SELECT * FROM prospect_notes WHERE organization_id = ? AND author_user_id = ? ORDER BY created_at LIMIT 10000").bind(tenantId, userId).all(),
      env.DB.prepare("SELECT * FROM follow_up_tasks WHERE organization_id = ? AND created_by_user_id = ? ORDER BY created_at LIMIT 10000").bind(tenantId, userId).all()
    ]);
    Object.assign(exportData, {
      prospectsCreatedByYou: prospects?.results ?? [],
      notesAuthoredByYou: notes?.results ?? [],
      tasksCreatedByYou: tasks?.results ?? []
    });
  }
  await recordAudit(env.DB, {
    organizationId: tenantId,
    actorUserId: userId,
    action: "account.exported",
    resourceType: "user",
    resourceId: userId,
    metadata: { scope: exportData.scope }
  });
  return withSetCookies(json(exportData, 200, {
    "content-disposition": `attachment; filename="ai-business-growth-agent-export-${utcMonth()}.json"`
  }), csrfCookieIfMissing(request) ? [csrfCookieIfMissing(request)] : []);
}

export async function handleAccountDelete(request, env) {
  const auth = await requireSession(request, env);
  const { userId, tenantId } = auth.principal;
  await enforceRateLimit(env, { bucket: "account_delete_ip", key: clientIp(request), limit: 5, windowSeconds: 3600 });
  const body = await readJson(request);
  if (body.confirm !== "DELETE") {
    throw new ApiError(400, "confirmation_required", 'Type DELETE in the confirmation field to delete your account.');
  }
  const user = await findUserById(env.DB, userId);
  if (!user) throw new ApiError(401, "unauthenticated", "Sign in to continue.");
  const valid = await verifyPassword(typeof body.password === "string" ? body.password : "", user.password_hash);
  if (!valid) throw new ApiError(401, "invalid_password", "Password is incorrect.");

  // Payment records are retained for accounting and tax obligations and are
  // linked to the user with ON DELETE RESTRICT. Such accounts cannot be deleted in-app.
  const paymentRecord = await env.DB.prepare(
    "SELECT id FROM founding_offer_payments WHERE user_id = ? LIMIT 1"
  ).bind(userId).first();
  if (paymentRecord) {
    throw new ApiError(409, "payment_records_exist", "This account has payment records. Contact support to delete it so payment records can be retained as required by law.");
  }

  const membershipsResult = await env.DB.prepare(
    "SELECT organization_id, role FROM organization_memberships WHERE user_id = ?"
  ).bind(userId).all();
  const memberships = membershipsResult?.results ?? [];
  for (const membership of memberships) {
    if (membership.role !== "owner") continue;
    const other = await env.DB.prepare(
      "SELECT user_id FROM organization_memberships WHERE organization_id = ? AND user_id <> ? AND status = 'active' LIMIT 1"
    ).bind(membership.organization_id, userId).first();
    if (other) {
      throw new ApiError(409, "workspace_has_members", "A workspace you own still has other active members. Transfer ownership or remove them before deleting your account.");
    }
  }

  const statements = [];
  const nowIso = new Date().toISOString();
  for (const membership of memberships) {
    const orgId = membership.organization_id;
    if (membership.role === "owner") {
      for (const table of [
        "organization_invitations", "prospect_notes", "prospect_activities", "campaign_messages",
        "follow_up_tasks", "suppressions", "organization_usage", "growth_campaigns", "prospects",
        "ai_workflow_steps", "ai_agent_runs", "ai_workflows", "billing_invoices",
        "organization_settings", "organization_memberships"
      ]) {
        statements.push(env.DB.prepare(`DELETE FROM ${table} WHERE organization_id = ?`).bind(orgId));
      }
      statements.push(env.DB.prepare("DELETE FROM organizations WHERE id = ? AND owner_user_id = ?").bind(orgId, userId));
      statements.push(env.DB.prepare("DELETE FROM audit_logs WHERE organization_id = ?").bind(orgId));
    } else {
      const org = await getOrganization(env.DB, orgId);
      const replacementOwner = org?.owner_user_id ?? null;
      statements.push(env.DB.prepare("UPDATE organization_invitations SET invited_by_user_id = ? WHERE organization_id = ? AND invited_by_user_id = ?").bind(replacementOwner, orgId, userId));
      statements.push(env.DB.prepare("UPDATE prospects SET created_by_user_id = ? WHERE organization_id = ? AND created_by_user_id = ?").bind(replacementOwner, orgId, userId));
      statements.push(env.DB.prepare("UPDATE growth_campaigns SET created_by_user_id = ? WHERE organization_id = ? AND created_by_user_id = ?").bind(replacementOwner, orgId, userId));
      statements.push(env.DB.prepare("UPDATE follow_up_tasks SET created_by_user_id = ? WHERE organization_id = ? AND created_by_user_id = ?").bind(replacementOwner, orgId, userId));
      statements.push(env.DB.prepare("UPDATE prospect_notes SET author_user_id = ? WHERE organization_id = ? AND author_user_id = ?").bind(replacementOwner, orgId, userId));
      statements.push(env.DB.prepare("UPDATE ai_workflows SET created_by_user_id = ? WHERE organization_id = ? AND created_by_user_id = ?").bind(replacementOwner, orgId, userId));
      statements.push(env.DB.prepare("UPDATE ai_agent_runs SET user_id = NULL WHERE organization_id = ? AND user_id = ?").bind(orgId, userId));
      statements.push(env.DB.prepare("DELETE FROM organization_memberships WHERE organization_id = ? AND user_id = ?").bind(orgId, userId));
    }
  }
  statements.push(env.DB.prepare("UPDATE audit_logs SET actor_user_id = NULL WHERE actor_user_id = ?").bind(userId));
  statements.push(env.DB.prepare("DELETE FROM auth_tokens WHERE user_id = ?").bind(userId));
  statements.push(env.DB.prepare("DELETE FROM auth_sessions WHERE user_id = ?").bind(userId));
  statements.push(env.DB.prepare("DELETE FROM organization_memberships WHERE user_id = ?").bind(userId));
  statements.push(env.DB.prepare("DELETE FROM users WHERE id = ?").bind(userId));
  await env.DB.batch(statements);
  await recordAudit(env.DB, {
    organizationId: null,
    actorType: "deleted_account",
    actorUserId: null,
    action: "account.deleted",
    resourceType: "user",
    resourceId: null,
    metadata: { deletedAt: nowIso, activeWorkspaceId: tenantId }
  });
  return withSetCookies(json({ ok: true, message: "Account deleted." }), clearedAuthCookies());
}
