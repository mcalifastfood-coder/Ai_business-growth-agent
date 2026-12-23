/**
 * Shared HTTP helpers for data providers.
 * - Hard timeouts so one slow provider cannot stall a discovery run.
 * - Small retry with backoff for 429/5xx/unreachable.
 * - Never returns or logs response bodies, auth headers or API keys.
 */

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, Math.min(5000, Number(ms) || 0))));
}

export async function fetchWithTimeout(fetchImpl, url, init, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1000, Number(timeoutMs) || 15000));
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetch JSON with timeout and optional retry. Returns
 * { ok, status, data?, errorCode? } and never throws for network problems.
 */
export async function fetchJson(fetchImpl, url, init = {}, {
  timeoutMs = 15000, retries = 0, backoffMs = 250
} = {}) {
  const call = typeof fetchImpl === "function" ? fetchImpl : fetch;
  let lastError = "unreachable";
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetchWithTimeout(call, url, init, timeoutMs);
      if (!response) {
        lastError = "no_response";
      } else if (response.status === 429 || response.status >= 500) {
        lastError = `http_${response.status}`;
      } else if (!response.ok) {
        return { ok: false, status: response.status, errorCode: `http_${response.status}` };
      } else {
        try {
          return { ok: true, status: response.status, data: await response.json() };
        } catch {
          return { ok: false, status: response.status, errorCode: "invalid_json" };
        }
      }
    } catch (error) {
      lastError = error?.name === "AbortError" ? "timeout" : "unreachable";
    }
    if (attempt < retries) await sleep(backoffMs * (attempt + 1));
  }
  return { ok: false, status: 0, errorCode: lastError };
}

export function cleanString(value, max = 300) {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) return null;
  return text.slice(0, max);
}

export function normalizeHttpUrl(value) {
  if (typeof value !== "string") return null;
  let raw = value.trim();
  if (!raw || raw.length > 2048) return null;
  if (!/^https?:\/\//i.test(raw)) raw = `https://${raw}`;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (parsed.hostname === "localhost" || parsed.hostname.endsWith(".local")) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function domainFromUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return null;
  }
}

export function isPublicHttpUrl(value) {
  if (typeof value !== "string") return false;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    const host = parsed.hostname.toLowerCase();
    if (!host || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return false;
    if (/^(?:127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0)/.test(host)) return false;
    if (/^172\.(?:1[6-9]|2\d|3[01])\./.test(host)) return false;
    if (host.startsWith("[") || host.includes(":")) return false;
    return host.includes(".");
  } catch {
    return false;
  }
}
