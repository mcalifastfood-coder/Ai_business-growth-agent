/**
 * Email address verification pipeline.
 *
 * Pure helpers plus async domain/MX checks. Never treats a publicly displayed
 * address as consent. Disposable detection and duplicate detection are explicit.
 */

const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

const DISPOSABLE_DOMAINS = new Set([
  "mailinator.com", "guerrillamail.com", "10minutemail.com", "tempmail.com",
  "throwaway.email", "yopmail.com", "trashmail.com", "fakeinbox.com",
  "sharklasers.com", "getnada.com", "maildrop.cc", "dispostable.com"
]);

export function normalizeEmail(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().toLowerCase();
  if (!trimmed || trimmed.length > 254) return null;
  return trimmed;
}

export function isValidSyntax(email) {
  const normalized = normalizeEmail(email);
  if (!normalized) return false;
  if (!EMAIL_RE.test(normalized)) return false;
  const [local, domain] = normalized.split("@");
  if (!local || local.length > 64) return false;
  if (!domain || domain.length > 253) return false;
  if (domain.startsWith(".") || domain.endsWith(".") || domain.includes("..")) return false;
  return true;
}

export function isDisposableDomain(domain) {
  const normalized = typeof domain === "string" ? domain.trim().toLowerCase() : "";
  if (!normalized) return false;
  if (DISPOSABLE_DOMAINS.has(normalized)) return true;
  // Subdomain of a known disposable provider.
  for (const disposable of DISPOSABLE_DOMAINS) {
    if (normalized.endsWith(`.${disposable}`)) return true;
  }
  return false;
}

export function extractDomain(email) {
  const normalized = normalizeEmail(email);
  if (!normalized || !normalized.includes("@")) return null;
  return normalized.split("@")[1];
}

/**
 * Detect duplicates within a list of emails (case-insensitive).
 * Returns a Map email -> count.
 */
export function detectDuplicates(emails) {
  const counts = new Map();
  if (!Array.isArray(emails)) return counts;
  for (const raw of emails) {
    const normalized = normalizeEmail(raw);
    if (!normalized) continue;
    counts.set(normalized, (counts.get(normalized) || 0) + 1);
  }
  return counts;
}

export function duplicateEmails(emails) {
  const counts = detectDuplicates(emails);
  return [...counts.entries()].filter(([, count]) => count > 1).map(([email]) => email);
}

/**
 * Check MX records via DNS-over-HTTPS. Returns { ok, records, reason }.
 * Uses Cloudflare's DoH endpoint which is reachable from Workers.
 */
export async function checkMx(domain, { fetchImpl = fetch, dohUrl = "https://cloudflare-dns.com/dns-query" } = {}) {
  const normalized = typeof domain === "string" ? domain.trim().toLowerCase() : "";
  if (!normalized) return { ok: false, records: [], reason: "missing_domain" };
  try {
    const url = `${dohUrl}?name=${encodeURIComponent(normalized)}&type=MX`;
    const response = await fetchImpl(url, { headers: { accept: "application/dns-json" } });
    if (!response || !response.ok) return { ok: false, records: [], reason: "dns_unavailable" };
    const data = await response.json();
    const answers = Array.isArray(data?.Answer) ? data.Answer : [];
    const records = answers
      .filter((a) => a && typeof a.data === "string")
      .map((a) => a.data);
    if (records.length === 0) return { ok: false, records: [], reason: "no_mx_records" };
    return { ok: true, records, reason: "ok" };
  } catch {
    return { ok: false, records: [], reason: "dns_error" };
  }
}

/**
 * Full verification of a single email address.
 * Returns { email, syntaxValid, domain, disposable, mx, verified, reasons }.
 */
export async function verifyEmail(email, options = {}) {
  const normalized = normalizeEmail(email);
  const result = {
    email: normalized,
    syntaxValid: false,
    domain: null,
    disposable: false,
    mx: { ok: false, records: [], reason: "not_checked" },
    verified: false,
    reasons: []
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
  const domain = extractDomain(normalized);
  result.domain = domain;
  if (isDisposableDomain(domain)) {
    result.disposable = true;
    result.reasons.push("disposable_domain");
  }
  const mx = await checkMx(domain, options);
  result.mx = mx;
  if (!mx.ok) result.reasons.push(mx.reason);
  result.verified = result.syntaxValid && !result.disposable && mx.ok;
  if (result.verified) result.reasons.push("verified");
  return result;
}

export function verificationStatus(result) {
  if (!result) return "unverified";
  if (result.verified) return "verified";
  if (result.disposable) return "disposable";
  if (!result.syntaxValid) return "invalid_syntax";
  if (!result.mx?.ok) return "no_mx";
  return "unverified";
}