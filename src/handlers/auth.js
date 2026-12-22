import {
  ApiError, clientIp, enforceRateLimit, json, jsonWithCookies, newId, normalizeEmail,
  randomToken, readJson, sha256Hex, withSetCookies, htmlResponse
} from "../http.js";
import { hashPassword, verifyPassword, issueSessionToken, verifySessionToken } from "../auth-crypto.js";
import { readSessionCookie } from "../session-cookie.js";
import { revokeSession } from "../session-store.js";
import { recordAudit } from "../audit.js";
import { deliverAccountEmail, emailDeliveryStatus } from "../email-provider.js";
import { issueAccountToken, consumeAccountToken } from "../account-token-store.js";
import { findUserByEmail, findUserById, resolveActiveMembership } from "../store.js";
import {
  requireAuthConfigured, requireSession, issueSession, sessionCookies,
  csrfCookieIfMissing, clearedAuthCookies, buildMePayload, SESSION_TTL_SECONDS
} from "../session-guard.js";

const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_LENGTH = 1024;
// Valid PBKDF2 hash shape used only to equalize timing when an account is missing.
const DUMMY_HASH = "pbkdf2-sha256$600000$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

const BRAND = "SCALEFLOW";
const BRAND_TAGLINE = "AI Business Growth Agent";

function emailShell({ title, body, ctaLabel, ctaUrl, note }) {
  const safeTitle = title;
  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safeTitle}</title></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:Inter,ui-sans-serif,system-ui,-apple-system,Segoe UI,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:32px 0;">
    <tr><td align="center">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:14px;overflow:hidden;box-shadow:0 4px 16px rgba(15,23,42,.08);">
        <tr><td style="padding:28px 40px;background:#0b1020;">
          <div style="font-size:20px;font-weight:700;color:#ffffff;letter-spacing:.04em;">${BRAND}</div>
          <div style="font-size:13px;color:#9ba8c7;margin-top:2px;">${BRAND_TAGLINE}</div>
        </td></tr>
        <tr><td style="padding:40px 40px 24px;">
          <h1 style="margin:0 0 16px;font-size:24px;line-height:1.3;color:#0f172a;">${title}</h1>
          ${body}
          <div style="margin:32px 0 8px;">
            <a href="${ctaUrl}" style="display:inline-block;background:#6554f2;color:#ffffff;text-decoration:none;padding:14px 32px;border-radius:10px;font-weight:600;font-size:15px;">${ctaLabel}</a>
          </div>
          <p style="margin:24px 0 0;color:#64748b;font-size:13px;line-height:1.6;">${note}</p>
        </td></tr>
        <tr><td style="padding:20px 40px;background:#f8fafc;color:#94a3b8;font-size:12px;line-height:1.5;">
          You received this email because an action was requested on your ${BRAND} account. If you did not request this, you can safely ignore this message.<br>&copy; 2026 ${BRAND}. All rights reserved.
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
  return html;
}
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
  let verificationSent = false;
  let verificationDelivery = emailStatus.configured ? "configured" : "not_configured";
  if (emailStatus.configured) {
    const issued = await issueAccountToken(env.DB, {
      userId, purpose: "verify_email", now: now.getTime(), ttlSeconds: 24 * 3600
    });
    const verifyUrl = `${url.origin}/verify?token=${encodeURIComponent(issued.token)}`;
    const delivery = await deliverAccountEmail(env, {
      to: email,
      subject: "Verify your email for SCALEFLOW",
      text: `Confirm your email address with this single-use link (valid 24 hours):\n\n${verifyUrl}\n\nIf you did not create this account, ignore this message.`,
      html: emailShell({
        title: "Verify your email address",
        body: `<p style="margin:0 0 12px;color:#334155;font-size:15px;line-height:1.6;">Thanks for creating your ${BRAND} workspace. Click the button below to confirm your email address and activate your account.</p><p style="margin:0 0 24px;color:#334155;font-size:15px;line-height:1.6;">This link is valid for 24 hours and can only be used once.</p>`,
        ctaLabel: "Verify email address",
        ctaUrl: verifyUrl,
        note: "If you did not create this account, you can safely ignore this email."
      })
    });
    verificationSent = delivery.delivered;
    verificationDelivery = delivery.reason === "captured" ? "configured" : delivery.reason;
  }
  return jsonWithCookies({
    ok: true,
    ...(await buildMePayload(env, { userId, tenantId: orgId, role: "owner" })),
    emailDelivery: emailStatus.configured ? "configured" : "not_configured",
    verificationSent,
    verificationDelivery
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
  let deliveryResult = status.configured ? "configured" : "not_configured";
  if (user && status.configured) {
    const issued = await issueAccountToken(env.DB, {
      userId: user.id, purpose: "reset_password", ttlSeconds: 30 * 60
    });
    const resetUrl = `${url.origin}/reset?token=${encodeURIComponent(issued.token)}`;
    const delivered = await deliverAccountEmail(env, {
      to: user.email,
      subject: "Reset your SCALEFLOW password",
      text: `Use this single-use link within 30 minutes to reset your password:\n\n${resetUrl}\n\nIf you did not request this, ignore this message.`,
      html: emailShell({
        title: "Reset your password",
        body: `<p style="margin:0 0 12px;color:#334155;font-size:15px;line-height:1.6;">We received a request to reset the password for your ${BRAND} account. Click the button below to choose a new password.</p><p style="margin:0 0 24px;color:#334155;font-size:15px;line-height:1.6;">This link is valid for 30 minutes and can only be used once.</p>`,
        ctaLabel: "Reset password",
        ctaUrl: resetUrl,
        note: "If you did not request a password reset, you can safely ignore this email. Your password will not change."
      })
    });
    deliveryResult = delivered?.reason ?? deliveryResult;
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
    delivery: deliveryResult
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
  let consumed;
  try {
    consumed = await consumeAccountToken(env.DB, { token: body.token, purpose: "reset_password", now: now.getTime() });
  } catch {
    throw new ApiError(400, "invalid_token", "This reset link is invalid or has expired.");
  }
  if (!consumed) throw new ApiError(400, "invalid_token", "This reset link is invalid or has expired.");
  const passwordHash = await hashPassword(password);
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?").bind(passwordHash, consumed.userId),
    env.DB.prepare("UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").bind(nowIso, consumed.userId)
  ]);
  const membership = await resolveActiveMembership(env.DB, consumed.userId);
  await recordAudit(env.DB, {
    organizationId: membership?.tenantId ?? null,
    actorType: "user",
    actorUserId: consumed.userId,
    action: "auth.password_reset_completed",
    resourceType: "user",
    resourceId: consumed.userId
  });
  return json({ ok: true, message: "Password updated. Sign in with your new password." });
}

export async function handleVerifyEmailRequest(request, env, url) {
  const auth = await requireSession(request, env, { allowUnverified: true });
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
  const issued = await issueAccountToken(env.DB, {
    userId, purpose: "verify_email", ttlSeconds: 24 * 3600
  });
      const verifyUrl = `${url.origin}/verify?token=${encodeURIComponent(issued.token)}`;
    const delivery = await deliverAccountEmail(env, {
      to: user.email,
      subject: "Verify your email for SCALEFLOW",
      text: `Confirm your email address with this single-use link (valid 24 hours):\n\n${verifyUrl}\n\nIf you did not create this account, ignore this message.`,
      html: emailShell({
        title: "Verify your email address",
        body: `<p style="margin:0 0 12px;color:#334155;font-size:15px;line-height:1.6;">Click the button below to confirm your email address and activate your account.</p><p style="margin:0 0 24px;color:#334155;font-size:15px;line-height:1.6;">This link is valid for 24 hours and can only be used once.</p>`,
        ctaLabel: "Verify email address",
        ctaUrl: verifyUrl,
        note: "If you did not request this, you can safely ignore this email."
      })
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
  let consumed;
  try {
    consumed = await consumeAccountToken(env.DB, { token: body.token, purpose: "verify_email" });
  } catch {
    throw new ApiError(400, "invalid_token", "This verification link is invalid or has expired.");
  }
  if (!consumed) throw new ApiError(400, "invalid_token", "This verification link is invalid or has expired.");
  await env.DB.prepare("UPDATE users SET email_verified = 1 WHERE id = ?").bind(consumed.userId).run();
  const membership = await resolveActiveMembership(env.DB, consumed.userId);
  await recordAudit(env.DB, {
    organizationId: membership?.tenantId ?? null,
    actorType: "user",
    actorUserId: consumed.userId,
    action: "auth.email_verified",
    resourceType: "user",
    resourceId: consumed.userId
  });
  return json({ ok: true, message: "Email verified." });
}

export { htmlResponse };
