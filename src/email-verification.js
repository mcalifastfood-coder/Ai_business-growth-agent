/**
 * Complete email verification path:
 *   1. syntax, disposable domain and DNS/MX checks (Cloudflare DoH)
 *   2. mailbox verification through a provider:
 *        - EmailVerify.io (EMAILVERIFY_API_KEY) primary
 *        - ZeroBounce (ZEROBOUNCE_API_KEY) secondary
 *        - Truelist free verifier (no key) fallback
 *   3. normalized classification: valid | invalid | catch_all | unknown | risky
 *
 * Truthfulness rule: MX/provider acceptance alone never marks an address as
 * "valid". Only a provider "valid" result (plus valid syntax and MX) sets
 * status = "valid". Unknown/provider errors never count as valid.
 */
import {
  normalizeEmail, isValidSyntax, extractDomain, isDisposableDomain, checkMx
} from "./email-address-verification.js";
import { emailverifyConfigured, validateEmailWithEmailVerify } from "./data-providers/emailverify.js";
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
    // Skipping a paid provider does not verify the mailbox. MX only proves
    // that the domain advertises mail routing; it cannot prove this address exists.
    result.provider = "free";
    result.validationLevel = "free_mx";
    result.status = mx.ok ? "unknown" : (mx.reason === "no_mx_records" ? "invalid" : "unknown");
    result.validationStatus = mx.ok ? "mailbox_unverified" : (mx.reason || "unknown");
    result.verified = false;
    result.providerVerified = false;
    result.reasons.push(mx.ok ? "mx_present_mailbox_unverified" : (mx.reason || "mx_not_ok"));
    return result;
  }

  // Free-verification-only mode: no paid/external provider calls; syntax + MX +
  // disposable checks decide validity (per owner request, no paid credits).
  const freeOnly = String(env?.FREE_EMAIL_VERIFICATION_ONLY ?? "").trim() === "1"
    || String(env?.FREE_EMAIL_VERIFICATION_ONLY ?? "").trim().toLowerCase() === "true";
  // Determine which provider to use.
  const useEmailVerify = freeOnly ? false : emailverifyConfigured(env);
  const useZeroBounce = freeOnly ? false : (!useEmailVerify && zerobounceConfigured(env));

  // Helper: apply a provider result and return.
  function applyProvider(providerName, level, p, rawField) {
    result.provider = providerName;
    result.validationLevel = level;
    result.rawStatus = p.rawStatus ?? null;
    result.subStatus = p.subStatus ?? null;
    const status = normalizeEmailStatus(p.status);
    if (status === "valid" && mx.reason === "no_mx_records") {
      result.status = "invalid";
      result.validationStatus = "no_mx";
      result.reasons.push("no_mx_records");
      return true; // handled
    }
    result.status = status;
    result.validationStatus = status;
    result.providerVerified = status === "valid";
    result.verified = status === "valid";
    result.reasons.push(status === "valid" ? `${providerName}_valid` : (p.subStatus || status));
    return false;
  }

  // Budget check for metered providers.
  if (db && useZeroBounce) {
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
  if (db && useEmailVerify) {
    const budget = await canSpendProviderBudget(db, env, "emailverify", { now });
    if (!budget.allowed) {
      result.validationLevel = "mx_only";
      result.provider = "emailverify";
      result.status = "unknown";
      result.validationStatus = "budget_exhausted";
      result.reasons.push("emailverify_daily_budget_exhausted");
      return result;
    }
  }

  const providerAttempted = useEmailVerify || useZeroBounce;

  // Try EmailVerify primary.
  if (useEmailVerify) {
    const p = await validateEmailWithEmailVerify(normalized, { env, fetchImpl, timeoutMs });
    if (db) {
      await recordApiUsage(db, {
        organizationId, provider: "emailverify", operation: "validate", units: 1,
        status: p.ok ? "ok" : "error", errorCode: p.ok ? null : (p.reason || "emailverify_error"),
        env, now, costUsd: p.ok ? undefined : 0
      });
    }
    if (p.ok) {
      const handled = applyProvider("emailverify", "emailverify", p);
      if (handled) return result;
      return result;
    }
    // Fall through to Truelist.
  }

  // Try ZeroBounce secondary.
  if (useZeroBounce) {
    const p = await validateEmailWithZeroBounce(normalized, { env, fetchImpl, timeoutMs });
    if (db) {
      await recordApiUsage(db, {
        organizationId, provider: "zerobounce", operation: "validate", units: 1,
        status: p.ok ? "ok" : "error", errorCode: p.ok ? null : (p.reason || "zerobounce_error"),
        env, now, costUsd: p.ok ? undefined : 0
      });
    }
    if (p.ok) {
      result.providerResult = {
        status: p.status, rawStatus: p.rawStatus, subStatus: p.subStatus,
        freeEmail: p.freeEmail, didYouMean: p.didYouMean, mxFound: p.mxFound,
        smtpProvider: p.smtpProvider, processedAt: p.processedAt
      };
      const handled = applyProvider("zerobounce", "zerobounce", p);
      if (handled) return result;
      return result;
    }
    // Fall through to Truelist.
  }

  // Truelist free fallback (skipped in free-only mode).
  if (!freeOnly) {
  const tl = await validateEmailWithTruelist(normalized, { fetchImpl, timeoutMs });
  result.provider = "truelist";
  result.validationLevel = "truelist";
  if (tl.ok) {
    result.rawStatus = tl.rawStatus;
    result.subStatus = tl.subStatus;
    const status = normalizeEmailStatus(tl.status);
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
    result.reasons.push(status === "valid" ? "truelist_valid" : (tl.subStatus || status));
    return result;
  }
  }

  // All providers failed.
  if (providerAttempted) {
    result.status = "unknown";
    result.validationStatus = "provider_unavailable";
    result.reasons.push("provider_unavailable");
  } else if (mx.ok) {
    // Free local checks plus MX are useful screening signals, not mailbox
    // verification. Keep the address in the review/unknown bucket.
    result.provider = "free";
    result.validationLevel = "free_mx";
    result.status = "unknown";
    result.validationStatus = "mailbox_unverified";
    result.providerVerified = false;
    result.verified = false;
    result.reasons.push("mx_present_mailbox_unverified");
  } else {
    result.status = "unknown";
    result.validationStatus = mx.reason || "provider_unavailable";
    result.reasons.push(mx.reason || "provider_unavailable");
  }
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