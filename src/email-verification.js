/**
 * Complete email verification path:
 *   1. syntax, disposable domain and DNS/MX checks (Cloudflare DoH)
 *   2. independent mailbox verification through ZeroBounce when configured
 *   3. normalized classification: valid | invalid | catch_all | unknown | risky
 *
 * Truthfulness rule: MX, SMTP or provider acceptance alone never marks an
 * address as "valid". Only a ZeroBounce "valid" result (plus valid syntax and
 * MX) sets status = "valid". Unknown/provider errors never count as valid.
 */
import {
  normalizeEmail, isValidSyntax, extractDomain, isDisposableDomain, checkMx
} from "./email-address-verification.js";
import { zerobounceConfigured, validateEmailWithZeroBounce } from "./data-providers/zerobounce.js";
import { validateEmailWithTruelist } from "./data-providers/truelist.js";
import { canSpendProviderBudget, recordApiUsage } from "./api-usage.js";

export const EMAIL_STATUSES = Object.freeze(["valid", "invalid", "catch_all", "unknown", "risky"]);

const ROLE_LOCAL_PARTS = new Set([
  "info", "sales", "contact", "hello", "support", "admin", "office", "team", "marketing",
  "hr", "careers", "jobs", "billing", "accounts", "enquiries", "inquiries", "press", "media",
  "help", "service", "customerservice", "reception", "mail", "general", "enquiry", "inquiry",
  "partnerships", "business", "pr", "legal", "finance", "operations", "noreply", "no-reply"
]);

export function isRoleBasedEmail(email) {
  const normalized = normalizeEmail(email);
  if (!normalized) return false;
  const local = normalized.split("@")[0];
  if (!local) return false;
  if (ROLE_LOCAL_PARTS.has(local)) return true;
  return /^(info|sales|contact|support|admin|office|team|marketing|hr|careers|billing|hello|enquiries|inquiries|help)[._-]/i.test(local);
}

export function normalizeEmailStatus(status) {
  const value = String(status || "").trim().toLowerCase().replace(/-/g, "_");
  if (value === "catchall" || value === "catch_all") return "catch_all";
  return EMAIL_STATUSES.includes(value) ? value : "unknown";
}

/**
 * Verify one email address with the full path.
 * Returns a plain object; never throws for provider/network failures.
 */
export async function verifyEmailWithProviders(email, {
  env = {}, db = null, organizationId = null, fetchImpl = fetch, now = new Date(),
  timeoutMs = 10000, skipZeroBounce = false
} = {}) {
  const normalized = normalizeEmail(email);
  const result = {
    email: normalized,
    syntaxValid: false,
    domain: null,
    disposable: false,
    roleBased: isRoleBasedEmail(normalized),
    mx: { ok: false, records: [], reason: "not_checked" },
    verified: false,
    provider: "local",
    providerVerified: false,
    validationLevel: "syntax",
    validationStatus: "invalid",
    status: "invalid",
    rawStatus: null,
    subStatus: null,
    providerResult: null,
    reasons: [],
    checkedAt: new Date(now).toISOString()
  };
  if (!normalized) {
    result.reasons.push("invalid_email");
    return result;
  }
  if (!isValidSyntax(normalized)) {
    result.reasons.push("invalid_syntax");
    return result;
  }
  result.syntaxValid = true;
  result.domain = extractDomain(normalized);
  if (isDisposableDomain(result.domain)) {
    result.disposable = true;
    result.status = "invalid";
    result.validationStatus = "invalid";
    result.reasons.push("disposable_domain");
    return result;
  }
  const mx = await checkMx(result.domain, { fetchImpl });
  result.mx = mx;
  if (mx.reason === "no_mx_records") {
    result.status = "invalid";
    result.validationStatus = "no_mx";
    result.reasons.push("no_mx_records");
    return result;
  }

  if (skipZeroBounce) {
    result.validationLevel = "mx_only";
    result.status = "unknown";
    result.validationStatus = mx.ok ? "mx_only" : "unknown";
    result.reasons.push(mx.ok ? "mx_only_not_mailbox_verified" : mx.reason);
    result.verified = false;
    return result;
  }
  // If ZeroBounce is not configured, try the free Truelist verifier.
  if (!zerobounceConfigured(env)) {
    const tl = await validateEmailWithTruelist(normalized, { fetchImpl, timeoutMs });
    result.provider = "truelist";
    result.validationLevel = "truelist";
    if (tl.ok) {
      const status = normalizeEmailStatus(tl.status);
      result.status = status;
      result.validationStatus = status;
      result.rawStatus = tl.rawStatus;
      result.subStatus = tl.subStatus;
      result.providerVerified = status === "valid";
      result.verified = status === "valid";
      result.reasons.push(status === "valid" ? "truelist_valid" : (tl.subStatus || status));
      return result;
    }
    if (mx.ok) {
      result.validationLevel = "mx_only";
      result.status = "unknown";
      result.validationStatus = "mx_only";
      result.reasons.push("truelist_unavailable", "mx_only_not_mailbox_verified");
    } else {
      result.status = "unknown";
      result.validationStatus = "provider_unavailable";
      result.reasons.push(tl.reason || "truelist_unavailable");
    }
    return result;
  }

  if (db) {
    const budget = await canSpendProviderBudget(db, env, "zerobounce", { now });
    if (!budget.allowed) {
      result.validationLevel = "mx_only";
      result.provider = "zerobounce";
      result.status = "unknown";
      result.validationStatus = "budget_exhausted";
      result.reasons.push("zerobounce_daily_budget_exhausted");
      return result;
    }
  }

  const zb = await validateEmailWithZeroBounce(normalized, { env, fetchImpl, timeoutMs });
  if (db) {
    await recordApiUsage(db, {
      organizationId, provider: "zerobounce", operation: "validate", units: 1,
      status: zb.ok ? "ok" : "error", errorCode: zb.ok ? null : (zb.reason || "zerobounce_error"),
      env, now, costUsd: zb.ok ? undefined : 0
    });
  }
  if (zb.ok) {
    result.provider = "zerobounce";
    result.validationLevel = "zerobounce";
    result.rawStatus = zb.rawStatus;
    result.subStatus = zb.subStatus;
    result.providerResult = {
      status: zb.status, rawStatus: zb.rawStatus, subStatus: zb.subStatus,
      freeEmail: zb.freeEmail, didYouMean: zb.didYouMean, mxFound: zb.mxFound,
      smtpProvider: zb.smtpProvider, processedAt: zb.processedAt
    };
    const status = normalizeEmailStatus(zb.status);
    if (status === "valid" && mx.reason === "no_mx_records") {
      result.status = "invalid";
      result.validationStatus = "no_mx";
      result.reasons.push("no_mx_records");
      return result;
    }
    result.status = status;
    result.validationStatus = status;
    result.providerVerified = status === "valid";
    result.verified = status === "valid";
    if (status === "valid") result.reasons.push("zerobounce_valid");
    else result.reasons.push(zb.subStatus || status);
    return result;
  }
  // ZeroBounce failed: fall back to free Truelist verifier.
  const tl = await validateEmailWithTruelist(normalized, { fetchImpl, timeoutMs });
  result.provider = "truelist";
  result.validationLevel = "truelist";
  if (tl.ok) {
    const status = normalizeEmailStatus(tl.status);
    result.status = status;
    result.validationStatus = status;
    result.rawStatus = tl.rawStatus;
    result.subStatus = tl.subStatus;
    result.providerVerified = status === "valid";
    result.verified = status === "valid";
    if (status === "valid") result.reasons.push("truelist_valid");
    else result.reasons.push(tl.subStatus || status);
    return result;
  }
  result.status = "unknown";
  result.validationStatus = "provider_unavailable";
  result.reasons.push(zb.reason || "zerobounce_unavailable", tl.reason || "truelist_unavailable");
  return result;
  result.rawStatus = zb.rawStatus;
  result.subStatus = zb.subStatus;
  result.providerResult = {
    status: zb.status, rawStatus: zb.rawStatus, subStatus: zb.subStatus,
    freeEmail: zb.freeEmail, didYouMean: zb.didYouMean, mxFound: zb.mxFound,
    smtpProvider: zb.smtpProvider, processedAt: zb.processedAt
  };
  const status = normalizeEmailStatus(zb.status);
  // Defensive reconciliation with our own DNS check.
  if (status === "valid" && mx.reason === "no_mx_records") {
    result.status = "invalid";
    result.validationStatus = "no_mx";
    result.reasons.push("no_mx_records");
    return result;
  }
  result.status = status;
  result.validationStatus = status;
  result.providerVerified = status === "valid";
  result.verified = status === "valid";
  if (status === "valid") result.reasons.push("zerobounce_valid");
  else result.reasons.push(zb.subStatus || status);
  return result;
}

/** Public, non-sensitive summary of a verification result. */
export function publicVerification(result) {
  if (!result || typeof result !== "object") return null;
  const status = normalizeEmailStatus(result.status);
  return {
    status,
    provider: result.provider || "local",
    validationLevel: result.validationLevel || "syntax",
    providerVerified: Boolean(result.providerVerified),
    syntaxValid: Boolean(result.syntaxValid),
    domain: result.domain ?? null,
    disposable: Boolean(result.disposable),
    roleBased: Boolean(result.roleBased),
    mxOk: Boolean(result.mx?.ok),
    mxReason: result.mx?.reason ?? null,
    subStatus: result.subStatus ?? null,
    rawStatus: result.rawStatus ?? null,
    reasons: Array.isArray(result.reasons) ? result.reasons.slice(0, 8) : [],
    checkedAt: result.checkedAt ?? null
  };
}

export default {
  EMAIL_STATUSES,
  isRoleBasedEmail,
  normalizeEmailStatus,
  verifyEmailWithProviders,
  publicVerification
};
