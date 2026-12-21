import {
  ApiError, clientIp, enforceRateLimit, json, jsonWithCookies, newId, normalizeEmail,
  randomToken, readJson, sha256Hex, withSetCookies, htmlResponse
} from "../http.js";
import { hashPassword, verifyPassword, issueSessionToken, verifySessionToken } from "../auth-crypto.js";
import { readSessionCookie } from "../session-cookie.js";
import { revokeSession } from "../session-store.js";
import { recordAudit } from "../audit.js";
import { deliverAccountEmail, emailDeliveryStatus } from "../email-provider.js";
import { findUserByEmail, findUserById, resolveActiveMembership } from "../store.js";
import {
  requireAuthConfigured, requireSession, issueSession, sessionCookies,
  csrfCookieIfMissing, clearedAuthCookies, buildMePayload, SESSION_TTL_SECONDS
} from "../session-guard.js";

const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_LENGTH = 1024;
// Valid PBKDF2 hash shape used only to equalize timing when an account is missing.
const DUMMY_HASH = "pbkdf2-sha256$600000$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const GENERIC_LOGIN_ERROR = "Invalid email or password.";

function validatePassword(password) {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    throw new ApiError(400, "weak_password", `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    throw new ApiError(400, "weak_password", "Password is too long.");
  }
  return password;
}

function validateOrganizationName(value) {
  if (value === undefined || value === null || value === "") return "My workspace";
  if (typeof value !== "string") throw new ApiError(400, "invalid_organization", "Workspace name must be text.");
  const name = value.trim();
  if (name.length < 1 || name.length > 160) {
    throw new ApiError(400, "invalid_organization", "Workspace name must be 1 to 160 characters.");
  }
  return name;
}

export async function handleSignup(request, env, url) {
  requireAuthConfigured(env);
  await enforceRateLimit(env, { bucket: "signup_ip", key: clientIp(request), limit: 10, windowSeconds: 3600 });
  const body = await readJson(request);
  const email = normalizeEmail(body.email);
  if (!email) throw new ApiError(400, "invalid_email", "Enter a valid email address.");
  const password = validatePassword(body.password);
  const organizationName = validateOrganizationName(body.organizationName);

  const existing = await findUserByEmail(env.DB, email);
  if (existing) {
    throw new ApiError(409, "email_in_use", "An account with this email already exists. Try signing in.");
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const userId = newId("usr");
  const orgId = newId("org");
  const membershipId = newId("mem");
  const passwordHash = await hashPassword(password);
  try {
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO users (id, email, password_hash, plan, created_at, email_verified, active_organization_id) VALUES (?, ?, ?, 'free', ?, 0, NULL)"
      ).bind(userId, email, passwordHash, nowIso),
      env.DB.prepare(
        "INSERT INTO organizations (id, name, owner_user_id, created_at, updated_at, plan) VALUES (?, ?, ?, ?, ?, 'starter')"
      ).bind(orgId, organizationName, userId, nowIso, nowIso),
      env.DB.prepare(
        "INSERT INTO organization_memberships (id, organization_id, user_id, role, status, created_at, updated_at) VALUES (?, ?, ?, 'owner', 'active', ?, ?)"
      ).bind(membershipId, orgId, userId, nowIso, nowIso),
      env.DB.prepare(
        "INSERT INTO organization_settings (organization_id, timezone, automation_paused, updated_at) VALUES (?, 'UTC', 0, ?)"
      ).bind(orgId, nowIso),
      env.DB.prepare("UPDATE users SET active_organization_id = ? WHERE id = ?").bind(orgId, userId)
    ]);
  } catch (error) {
    if (/UNIQUE/i.test(String(error?.message ?? ""))) {
      throw new ApiError(409, "email_in_use", "An account with this email already exists. Try signing in.");
    }
    throw error;
  }

  const session = await issueSession(env, userId, now.getTime());
  await recordAudit(env.DB, {
    organizationId: orgId,
    actorType: "user",
    actorUserId: userId,
    action: "auth.signup",
    resourceType: "organization",
    resourceId: orgId,
    metadata: { emailVerified: false }
  });

  const emailStatus = emailDeliveryStatus(env);
  return jsonWithCookies({
    ok: true,
    ...(await buildMePayload(env, { userId, tenantId: orgId, role: "owner" })),
    emailDelivery: emailStatus.configured ? "configured" : "not_configured"
  }, 201, sessionCookies(session.token));
}

export async function handleLogin(request, env) {
  requireAuthConfigured(env);
  const ip = clientIp(request);
  await enforceRateLimit(env, { bucket: "login_ip", key: ip, limit: 30, windowSeconds: 900 });
  const body = await readJson(request);
  const email = normalizeEmail(body.email);
  const password = typeof body.password === "string" ? body.password : "";
  if (!email || !password || password.length > MAX_PASSWORD_LENGTH) {
    throw new ApiError(401, "invalid_credentials", GENERIC_LOGIN_ERROR);
  }
  await enforceRateLimit(env, { bucket: "login_email", key: await sha256Hex(email), limit: 10, windowSeconds: 900 });

  const user = await findUserByEmail(env.DB, email);
  const valid = await verifyPassword(password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !valid) {
    throw new ApiError(401, "invalid_credentials", GENERIC_LOGIN_ERROR);
  }

  const membership = await resolveActiveMembership(env.DB, user.id);
  if (!membership) {
    throw new ApiError(403, "no_active_membership", "This account has no active workspace membership.");
  }

  const session = await issueSession(env, user.id);
  await recordAudit(env.DB, {
    organizationId: membership.tenantId,
    actorType: "user",
    actorUserId: user.id,
    action: "auth.login",
    resourceType: "user",
    resourceId: user.id
  });
  return jsonWithCookies({
    ok: true,
    ...(await buildMePayload(env, { userId: user.id, tenantId: membership.tenantId, role: membership.role }))
  }, 200, sessionCookies(session.token));
}

export async function handleLogout(request, env) {
  if (env?.DB && typeof env.SESSION_SIGNING_KEY === "string" && env.SESSION_SIGNING_KEY.length >= 32) {
    const token = readSessionCookie(request.headers.get("cookie"));
    if (token) {
      const identity = await verifySessionToken(token, env.SESSION_SIGNING_KEY);
      if (identity?.verified) {
        try {
          await revokeSession(env.DB, { userId: identity.userId, sessionId: identity.sessionId });
          const membership = await resolveActiveMembership(env.DB, identity.userId);
          await recordAudit(env.DB, {
            organizationId: membership?.tenantId ?? null,
            actorType: "user",
            actorUserId: identity.userId,
            action: "auth.logout",
            resourceType: "user",
            resourceId: identity.userId
          });
        } catch {
          // Clearing the browser cookie still proceeds; expiry/revocation remains enforced server-side.
        }
      }
    }
  }
  return jsonWithCookies({ ok: true }, 200, clearedAuthCookies());
}

export async function handleSession(request, env) {
  const cookies = [];
  const csrf = csrfCookieIfMissing(request);
  if (csrf) cookies.push(csrf);
  let payload = { authenticated: false };
  try {
    const auth = await requireSession(request, env);
    payload = await buildMePayload(env, auth.principal);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) {
      if (error instanceof ApiError && error.status === 503) payload = { authenticated: false, configured: false };
      else throw error;
    }
  }
  return withSetCookies(json(payload), cookies);
}

export async function handlePasswordForgot(request, env, url) {
  requireAuthConfigured(env);
  const ip = clientIp(request);
  await enforceRateLimit(env, { bucket: "password_forgot_ip", key: ip, limit: 10, windowSeconds: 3600 });
  const body = await readJson(request);
  const email = normalizeEmail(body.email);
  if (!email) throw new ApiError(400, "invalid_email", "Enter a valid email address.");
  await enforceRateLimit(env, { bucket: "password_forgot_email", key: await sha256Hex(email), limit: 5, windowSeconds: 3600 });

  const status = emailDeliveryStatus(env);
  const user = await findUserByEmail(env.DB, email);
  if (user && status.configured) {
    const rawToken = randomToken(32);
    const now = Date.now();
    const id = newId("tok");
    const createdAt = new Date(now).toISOString();
    const expiresAt = new Date(now + 30 * 60 * 1000).toISOString();
    await env.DB.prepare(
      "INSERT INTO auth_tokens (id, user_id, purpose, token_hash, expires_at, consumed_at, created_at) VALUES (?, ?, 'reset_password', ?, ?, NULL, ?)"
    ).bind(id, user.id, await sha256Hex(rawToken), expiresAt, createdAt).run();
    await deliverAccountEmail(env, {
      to: user.email,
      subject: "Reset your AI Business Growth Agent password",
      text: `Use this single-use link within 30 minutes to reset your password:\n\n${url.origin}/reset?token=${encodeURIComponent(rawToken)}\n\nIf you did not request this, ignore this message.`
    });
    await recordAudit(env.DB, {
      organizationId: null,
      actorType: "system",
      actorUserId: user.id,
      action: "auth.password_reset_requested",
      resourceType: "user",
      resourceId: user.id
    });
  }
  return json({
    ok: true,
    message: "If an account exists for that email, a reset link will be sent when email delivery is available.",
    delivery: status.configured ? "configured" : "not_configured"
  });
}

export async function handlePasswordReset(request, env) {
  requireAuthConfigured(env);
  await enforceRateLimit(env, { bucket: "password_reset_ip", key: clientIp(request), limit: 20, windowSeconds: 3600 });
  const body = await readJson(request);
  const password = validatePassword(body.password);
  if (typeof body.token !== "string" || body.token.length < 20 || body.token.length > 256) {
    throw new ApiError(400, "invalid_token", "This reset link is invalid or has expired.");
  }
  const now = new Date();
  const nowIso = now.toISOString();
  const tokenHash = await sha256Hex(body.token);
  const row = await env.DB.prepare(
    "SELECT id, user_id FROM auth_tokens WHERE token_hash = ? AND purpose = 'reset_password' AND consumed_at IS NULL AND expires_at > ? LIMIT 1"
  ).bind(tokenHash, nowIso).first();
  if (!row) throw new ApiError(400, "invalid_token", "This reset link is invalid or has expired.");

  const passwordHash = await hashPassword(password);
  const consumed = await env.DB.prepare(
    "UPDATE auth_tokens SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL"
  ).bind(nowIso, row.id).run();
  if (Number(consumed?.meta?.changes ?? 0) !== 1) {
    throw new ApiError(400, "invalid_token", "This reset link is invalid or has expired.");
  }
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?").bind(passwordHash, row.user_id),
    env.DB.prepare("UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").bind(nowIso, row.user_id)
  ]);
  const membership = await resolveActiveMembership(env.DB, row.user_id);
  await recordAudit(env.DB, {
    organizationId: membership?.tenantId ?? null,
    actorType: "user",
    actorUserId: row.user_id,
    action: "auth.password_reset_completed",
    resourceType: "user",
    resourceId: row.user_id
  });
  return json({ ok: true, message: "Password updated. Sign in with your new password." });
}

export async function handleVerifyEmailRequest(request, env, url) {
  const auth = await requireSession(request, env);
  const userId = auth.principal.userId;
  await enforceRateLimit(env, { bucket: "verify_email_user", key: userId, limit: 5, windowSeconds: 3600 });
  const user = await findUserById(env.DB, userId);
  if (!user) throw new ApiError(401, "unauthenticated", "Sign in to continue.");
  if (Number(user.email_verified) === 1) {
    return json({ ok: true, alreadyVerified: true, delivery: "not_needed" });
  }
  const status = emailDeliveryStatus(env);
  if (!status.configured) {
    return json({
      ok: true,
      sent: false,
      delivery: "not_configured",
      message: "Email delivery is not configured by the platform operator yet. Verification links cannot be sent."
    });
  }
  const rawToken = randomToken(32);
  const now = Date.now();
  const id = newId("tok");
  await env.DB.prepare(
    "INSERT INTO auth_tokens (id, user_id, purpose, token_hash, expires_at, consumed_at, created_at) VALUES (?, ?, 'verify_email', ?, ?, NULL, ?)"
  ).bind(id, userId, await sha256Hex(rawToken), new Date(now + 24 * 3600 * 1000).toISOString(), new Date(now).toISOString()).run();
  const delivery = await deliverAccountEmail(env, {
    to: user.email,
    subject: "Verify your email for AI Business Growth Agent",
    text: `Confirm your email address with this single-use link (valid 24 hours):\n\n${url.origin}/verify?token=${encodeURIComponent(rawToken)}\n\nIf you did not create this account, ignore this message.`
  });
  return json({ ok: true, sent: delivery.delivered, delivery: delivery.reason === "captured" ? "configured" : delivery.reason });
}

export async function handleVerifyEmailConfirm(request, env) {
  requireAuthConfigured(env);
  await enforceRateLimit(env, { bucket: "verify_email_confirm_ip", key: clientIp(request), limit: 20, windowSeconds: 3600 });
  const body = await readJson(request);
  if (typeof body.token !== "string" || body.token.length < 20 || body.token.length > 256) {
    throw new ApiError(400, "invalid_token", "This verification link is invalid or has expired.");
  }
  const nowIso = new Date().toISOString();
  const row = await env.DB.prepare(
    "SELECT id, user_id FROM auth_tokens WHERE token_hash = ? AND purpose = 'verify_email' AND consumed_at IS NULL AND expires_at > ? LIMIT 1"
  ).bind(await sha256Hex(body.token), nowIso).first();
  if (!row) throw new ApiError(400, "invalid_token", "This verification link is invalid or has expired.");
  const consumed = await env.DB.prepare(
    "UPDATE auth_tokens SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL"
  ).bind(nowIso, row.id).run();
  if (Number(consumed?.meta?.changes ?? 0) !== 1) {
    throw new ApiError(400, "invalid_token", "This verification link is invalid or has expired.");
  }
  await env.DB.prepare("UPDATE users SET email_verified = 1 WHERE id = ?").bind(row.user_id).run();
  const membership = await resolveActiveMembership(env.DB, row.user_id);
  await recordAudit(env.DB, {
    organizationId: membership?.tenantId ?? null,
    actorType: "user",
    actorUserId: row.user_id,
    action: "auth.email_verified",
    resourceType: "user",
    resourceId: row.user_id
  });
  return json({ ok: true, message: "Email verified." });
}

export { htmlResponse };
