import { isConsumedServerApproval } from "./provider-approval-ledger.js";

/**
 * Approval-gated, bounded research adapters.
 *
 * These functions are intentionally not wired into prospect discovery or
 * tenant-facing routes. A caller must load and atomically consume a short-lived owner approval
 * from the server-owned D1 ledger for the exact provider and scope. Tests use injected fetch functions;
 * no live provider calls are made by the test suite.
 */

const GOOGLE_PLACES_ENDPOINT = "https://places.googleapis.com/v1/places:searchText";
const SERPER_ENDPOINT = "https://google.serper.dev/search";
const GOOGLE_FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.websiteUri",
  "places.primaryType"
].join(",");

const MAX_QUERY_LENGTH = 200;
const MAX_RESULTS = 5;
const REQUEST_TIMEOUT_MS = 8000;
const MAX_RESPONSE_CHARS = 500_000;

export class ProviderResearchError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "ProviderResearchError";
    this.code = code;
  }
}

function requireApproval(approval, provider, scope) {
  if (!isConsumedServerApproval(approval) || approval.ownerApproved !== true ||
      approval.verifiedByServer !== true ||
      approval.source !== "d1_owner_approval_ledger" ||
      approval.provider !== provider ||
      approval.scope !== scope ||
      typeof approval.approvalId !== "string" ||
      approval.approvalId.trim().length < 8) {
    throw new ProviderResearchError("owner_approval_required", "A current owner approval for this provider and scope is required.");
  }
  const expiresAt = Date.parse(approval.expiresAt);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    throw new ProviderResearchError("approval_expired", "Provider approval is missing or expired.");
  }
  if (approval.maxRequests !== 1) {
    throw new ProviderResearchError("request_limit_invalid", "Each approved research operation is limited to one provider request.");
  }
  if (approval.saasRightsConfirmed !== true) {
    throw new ProviderResearchError("saas_rights_unconfirmed", "SaaS use and data-rights approval must be confirmed before provider access.");
  }
}

function validateQuery(query) {
  if (typeof query !== "string") throw new ProviderResearchError("invalid_query", "A text query is required.");
  const value = query.replace(/\s+/g, " ").trim();
  if (!value || value.length > MAX_QUERY_LENGTH) {
    throw new ProviderResearchError("invalid_query", "Query must contain 1–200 characters.");
  }
  return value;
}

async function boundedJsonFetch(fetchImpl, url, init, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, { ...init, signal: controller.signal, redirect: "error" });
    if (!response?.ok) throw new ProviderResearchError("provider_http_error", "Research provider returned a non-success response.");
    const contentType = String(response.headers?.get?.("content-type") ?? "").toLowerCase();
    if (contentType && !contentType.includes("application/json")) {
      throw new ProviderResearchError("provider_invalid_content_type", "Research provider did not return JSON.");
    }
    const declared = Number(response.headers?.get?.("content-length") ?? "0");
    if (Number.isFinite(declared) && declared > MAX_RESPONSE_CHARS) {
      throw new ProviderResearchError("provider_response_too_large", "Research provider response exceeded the size limit.");
    }
    const raw = await response.text();
    if (typeof raw !== "string" || raw.length > MAX_RESPONSE_CHARS) {
      throw new ProviderResearchError("provider_response_too_large", "Research provider response exceeded the size limit.");
    }
    try { return JSON.parse(raw); }
    catch { throw new ProviderResearchError("provider_invalid_json", "Research provider returned invalid JSON."); }
  } catch (error) {
    if (error instanceof ProviderResearchError) throw error;
    throw new ProviderResearchError("provider_request_failed", "Research provider request failed or timed out.");
  } finally {
    clearTimeout(timer);
  }
}

function safeHttpUrl(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    return url.toString().slice(0, 2048);
  } catch { return null; }
}

function boundedText(value, max = 500) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : null;
}

/**
 * Google Places Text Search. One request maximum, narrow field mask, no
 * wildcard fields. Results are research candidates, not verified leads.
 */
export async function searchGooglePlaces({
  apiKey,
  query,
  approval,
  fetchImpl = fetch
} = {}) {
  requireApproval(approval, "google_places", "company_research");
  const textQuery = validateQuery(query);
  if (typeof apiKey !== "string" || !apiKey.trim()) {
    throw new ProviderResearchError("provider_not_configured", "Google Places API key is not configured.");
  }
  const payload = await boundedJsonFetch(fetchImpl, GOOGLE_PLACES_ENDPOINT, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask": GOOGLE_FIELD_MASK
    },
    body: JSON.stringify({ textQuery, pageSize: MAX_RESULTS })
  });
  const places = Array.isArray(payload?.places) ? payload.places.slice(0, MAX_RESULTS) : [];
  return {
    provider: "google_places",
    approvalId: approval.approvalId,
    fetchedAt: new Date().toISOString(),
    results: places.map((place) => ({
      providerPlaceId: boundedText(place?.id, 200),
      companyName: boundedText(place?.displayName?.text, 200),
      address: boundedText(place?.formattedAddress, 300),
      website: safeHttpUrl(place?.websiteUri),
      primaryType: boundedText(place?.primaryType, 100),
      sourceUrl: null,
      verificationStatus: "unverified_research_candidate"
    })).filter((place) => place.companyName || place.website || place.providerPlaceId),
    attributionRequired: true,
    customerDisplayAllowed: false
  };
}

/**
 * Serper web search. One request maximum. Only title, URL and short snippet
 * are retained; snippets are leads for source review, never proof by themselves.
 */
export async function searchSerper({
  apiKey,
  query,
  approval,
  fetchImpl = fetch
} = {}) {
  requireApproval(approval, "serper", "company_research");
  const q = validateQuery(query);
  if (typeof apiKey !== "string" || !apiKey.trim()) {
    throw new ProviderResearchError("provider_not_configured", "Serper API key is not configured.");
  }
  const payload = await boundedJsonFetch(fetchImpl, SERPER_ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/json", "X-API-KEY": apiKey },
    body: JSON.stringify({ q, gl: "us", hl: "en", num: MAX_RESULTS })
  });
  const organic = Array.isArray(payload?.organic) ? payload.organic.slice(0, MAX_RESULTS) : [];
  return {
    provider: "serper",
    approvalId: approval.approvalId,
    fetchedAt: new Date().toISOString(),
    results: organic.map((item) => ({
      title: boundedText(item?.title, 200),
      sourceUrl: safeHttpUrl(item?.link),
      snippet: boundedText(item?.snippet, 500),
      position: Number.isInteger(item?.position) ? item.position : null,
      verificationStatus: "source_review_required"
    })).filter((item) => item.title && item.sourceUrl),
    customerDisplayAllowed: false
  };
}

export const providerResearchPolicy = Object.freeze({
  liveCallsEnabledByDefault: false,
  maxRequestsPerOperation: 1,
  maxResults: MAX_RESULTS,
  providers: ["google_places", "serper"],
  tenantDisplayEnabledByDefault: false,
  requiresOwnerApproval: true,
  requiresSaasRightsConfirmation: true,
  sendsEmail: false
});
