/**
 * ZeroBounce email validation client (API v2).
 *
 * The API key is sent in the POST form body (never in the URL) and is never
 * logged. Statuses are normalized to:
 *   valid | invalid | catch_all | unknown | risky
 * "risky" covers spamtrap, abuse and do_not_mail (disposable/toxic).
 * Unknown and provider errors never count as valid.
 */
import { fetchJson } from "./http.js";

export const ZEROBOUNCE_STATUSES = Object.freeze(["valid", "invalid", "catch_all", "unknown", "risky"]);

export function zerobounceConfigured(env) {
  return typeof env?.ZEROBOUNCE_API_KEY === "string" && env.ZEROBOUNCE_API_KEY.trim().length > 0;
}

export function zerobounceBaseUrl(env = {}) {
  const override = typeof env?.ZEROBOUNCE_API_BASE === "string" && env.ZEROBOUNCE_API_BASE.trim()
    ? env.ZEROBOUNCE_API_BASE.trim().replace(/\/+$/, "")
    : null;
  if (override) return override;
  const region = String(env?.ZEROBOUNCE_REGION || "").toLowerCase();
  if (region === "eu") return "https://api-eu.zerobounce.net";
  if (region === "us" || region === "usa") return "https://api-us.zerobounce.net";
  return "https://api.zerobounce.net";
}

export function mapZeroBounceStatus(rawStatus) {
  const raw = String(rawStatus || "").trim().toLowerCase();
  if (raw === "valid") return "valid";
  if (raw === "invalid") return "invalid";
  if (raw === "catch-all" || raw === "catch_all" || raw === "catchall") return "catch_all";
  if (raw === "unknown" || raw === "") return "unknown";
  if (raw === "spamtrap" || raw === "abuse" || raw === "do_not_mail" || raw === "do-not-mail" || raw === "toxic" || raw === "disposable") return "risky";
  return "unknown";
}

/**
 * Validate one address with ZeroBounce. Never throws. Returns
 * { ok, status, rawStatus, subStatus, ... } or { ok:false, status:"unknown", reason }.
 */
export async function validateEmailWithZeroBounce(email, {
  env = {}, fetchImpl = fetch, timeoutMs = 10000
} = {}) {
  if (!zerobounceConfigured(env)) {
    return { ok: false, provider: "zerobounce", status: "unknown", rawStatus: null, reason: "not_configured" };
  }
  if (typeof email !== "string" || !email.trim()) {
    return { ok: false, provider: "zerobounce", status: "invalid", rawStatus: null, reason: "missing_email" };
  }
  const form = new URLSearchParams();
  form.set("api_key", env.ZEROBOUNCE_API_KEY.trim());
  form.set("email", email.trim().toLowerCase());
  form.set("ip_address", "");
  const response = await fetchJson(
    fetchImpl,
    `${zerobounceBaseUrl(env)}/v2/validate`,
    {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: form.toString()
    },
    { timeoutMs, retries: 1 }
  );
  if (!response.ok) {
    const reason = response.errorCode === "http_401" || response.errorCode === "http_403"
      ? "zerobounce_credentials_rejected"
      : response.errorCode === "http_402"
        ? "zerobounce_credits_exhausted"
        : `zerobounce_${response.errorCode || "unavailable"}`;
    return { ok: false, provider: "zerobounce", status: "unknown", rawStatus: null, reason, httpStatus: response.status };
  }
  const data = response.data && typeof response.data === "object" ? response.data : {};
  if (typeof data.error === "string" && data.error && !data.status) {
    return { ok: false, provider: "zerobounce", status: "unknown", rawStatus: null, reason: "zerobounce_error" };
  }
  const rawStatus = typeof data.status === "string" ? data.status.trim().toLowerCase() : "";
  return {
    ok: true,
    provider: "zerobounce",
    status: mapZeroBounceStatus(rawStatus),
    rawStatus,
    subStatus: typeof data.sub_status === "string" && data.sub_status ? data.sub_status.slice(0, 80) : null,
    freeEmail: typeof data.free_email === "boolean" ? data.free_email : null,
    didYouMean: typeof data.did_you_mean === "string" && data.did_you_mean ? data.did_you_mean.slice(0, 254) : null,
    mxFound: typeof data.mx_found === "string" ? data.mx_found : (typeof data.mx_found === "boolean" ? String(data.mx_found) : null),
    smtpProvider: typeof data.smtp_provider === "string" ? data.smtp_provider.slice(0, 120) : null,
    processedAt: typeof data.processed_at === "string" ? data.processed_at : null
  };
}

export default {
  ZEROBOUNCE_STATUSES,
  zerobounceConfigured,
  zerobounceBaseUrl,
  mapZeroBounceStatus,
  validateEmailWithZeroBounce
};
