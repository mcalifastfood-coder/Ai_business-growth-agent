/**
 * EmailVerify.io email verification.
 * Endpoint: GET https://app.emailverify.io/api/v1/validate?key=KEY&email=ADDR
 * Response: { email, status, sub_status }.
 * status values observed: valid, invalid, catch-all, unknown, risky, disposable, role.
 */
export function emailverifyConfigured(env) {
  return typeof env?.EMAILVERIFY_API_KEY === "string" && env.EMAILVERIFY_API_KEY.trim().length > 0;
}

export async function validateEmailWithEmailVerify(email, { env, fetchImpl = fetch, timeoutMs = 10000 } = {}) {
  if (typeof email !== "string" || !email.trim()) {
    return { ok: false, provider: "emailverify", status: "invalid", reason: "missing_email" };
  }
  const addr = email.trim().toLowerCase();
  const key = String(env?.EMAILVERIFY_API_KEY || "").trim();
  if (!key) return { ok: false, provider: "emailverify", status: "unknown", reason: "emailverify_not_configured" };
  const url = `https://app.emailverify.io/api/v1/validate?key=${encodeURIComponent(key)}&email=${encodeURIComponent(addr)}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetchImpl(url, { method: "GET", signal: controller.signal });
    clearTimeout(timer);
    if (!res || !res.ok) {
      return { ok: false, provider: "emailverify", status: "unknown", reason: `emailverify_http_${res?.status ?? "error"}` };
    }
    const data = await res.json().catch(() => ({}));
    // Error responses come as { error: "..." } or { message: "..." } with no status.
    if (!data || typeof data.status !== "string") {
      const err = data?.error || data?.message || "emailverify_bad_response";
      return { ok: false, provider: "emailverify", status: "unknown", reason: String(err) };
    }
    const raw = String(data.status).trim().toLowerCase();
    const sub = (typeof data.sub_status === "string") ? data.sub_status.trim() : null;
    let status = "unknown";
    if (raw === "valid") status = "valid";
    else if (raw === "invalid") status = "invalid";
    else if (raw === "catch-all" || raw === "catch_all" || raw === "catchall") status = "catch_all";
    else if (raw === "risky") status = "risky";
    else if (raw === "unknown") status = "unknown";
    else status = "unknown";
    return {
      ok: true,
      provider: "emailverify",
      status,
      rawStatus: raw,
      subStatus: sub,
      providerVerified: status === "valid"
    };
  } catch (error) {
    return { ok: false, provider: "emailverify", status: "unknown", reason: "emailverify_unavailable" };
  }
}

export default { emailverifyConfigured, validateEmailWithEmailVerify };