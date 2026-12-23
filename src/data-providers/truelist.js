/**
 * Truelist free email verification (no API key, no signup).
 * Endpoint: GET https://api.truelist.io/api/v1/free/email/check?email=...
 * Returns { email_state: "ok"|"email_invalid"|"risky"|"unknown", is_valid: bool, ... }
 * Free tier: 25 checks/day per IP. Invalid formats and repeats do not count.
 */
export function truelistConfigured() {
  // Always available (no key required).
  return true;
}

export async function validateEmailWithTruelist(email, { fetchImpl = fetch, timeoutMs = 10000 } = {}) {
  if (typeof email !== "string" || !email.trim()) {
    return { ok: false, provider: "truelist", status: "invalid", reason: "missing_email" };
  }
  const addr = email.trim().toLowerCase();
  const url = `https://api.truelist.io/api/v1/free/email/check?email=${encodeURIComponent(addr)}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetchImpl(url, { method: "GET", signal: controller.signal });
    clearTimeout(timer);
    if (!res || !res.ok) {
      return { ok: false, provider: "truelist", status: "unknown", reason: `truelist_http_${res?.status ?? "error"}` };
    }
    const data = await res.json().catch(() => ({}));
    const state = String(data?.email_state || "").toLowerCase();
    const isValid = data?.is_valid === true;
    let status = "unknown";
    if (state === "ok" || isValid) status = "valid";
    else if (state === "email_invalid") status = "invalid";
    else if (state === "risky") status = "risky";
    else status = "unknown";
    return {
      ok: true,
      provider: "truelist",
      status,
      rawStatus: state || null,
      subStatus: data?.email_sub_state ?? null,
      freeChecksLeft: data?.free_checks_left ?? null,
      confidence: data?.confidence ?? null,
      is_valid: isValid
    };
  } catch (error) {
    return { ok: false, provider: "truelist", status: "unknown", reason: "truelist_unavailable" };
  }
}

export default { truelistConfigured, validateEmailWithTruelist };