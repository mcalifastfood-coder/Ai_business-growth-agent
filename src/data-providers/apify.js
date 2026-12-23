/**
 * Apify connector — Google Maps Scraper actor (compass/crawler-google-places).
 * Docs: https://docs.apify.com/api/v2/actor-run-sync-get-dataset-items-post
 * The API token is sent in the Authorization header, never in a URL or log.
 *
 * The actor ID and endpoint can be overridden with env variables:
 *   APIFY_GOOGLE_MAPS_ACTOR (default: compass~crawler-google-places)
 *   APIFY_API_BASE          (default: https://api.apify.com)
 */
import { cleanString, fetchJson, normalizeHttpUrl } from "./http.js";

export const APIFY_SOURCE = Object.freeze({
  id: "apify",
  name: "Apify Google Maps Scraper",
  license: "Apify Terms of Service",
  termsUrl: "https://apify.com/terms"
});

const ACTOR_RE = /^[A-Za-z0-9_.-]+(~[A-Za-z0-9_.-]+)?$/;

export function apifyConfigured(env) {
  return typeof env?.APIFY_API_TOKEN === "string" && env.APIFY_API_TOKEN.trim().length > 0;
}

export function apifyActorId(env = {}) {
  const raw = typeof env?.APIFY_GOOGLE_MAPS_ACTOR === "string" && env.APIFY_GOOGLE_MAPS_ACTOR.trim()
    ? env.APIFY_GOOGLE_MAPS_ACTOR.trim()
    : "compass~crawler-google-places";
  return ACTOR_RE.test(raw) ? raw : "compass~crawler-google-places";
}

export function apifyEndpoint(env = {}, limit = 5) {
  const base = typeof env?.APIFY_API_BASE === "string" && env.APIFY_API_BASE.trim()
    ? env.APIFY_API_BASE.trim().replace(/\/+$/, "")
    : "https://api.apify.com";
  const max = Math.max(1, Math.min(50, Number(limit) || 5));
  return `${base}/v2/acts/${apifyActorId(env)}/run-sync-get-dataset-items?format=json&maxItems=${max}`;
}

function firstEmail(item) {
  const raw = item?.emails ?? item?.email ?? item?.emailAddress ?? item?.contactEmail ?? item?.emailsFromWebsite;
  const list = Array.isArray(raw)
    ? raw
    : (typeof raw === "string" ? raw.split(/[,;\s]+/) : []);
  for (const candidate of list) {
    if (typeof candidate !== "string") continue;
    const email = candidate.trim().toLowerCase();
    if (/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email) && email.length <= 254) return email;
  }
  return null;
}

/** Map one Apify Google Maps item to a discovery candidate. */
export function mapApifyPlace(item, { countryName = null, now = new Date() } = {}) {
  if (!item || typeof item !== "object") return null;
  const companyName = cleanString(item.title ?? item.name, 200);
  const website = normalizeHttpUrl(item.website);
  if (!companyName || !website) return null;
  const placeId = cleanString(item.placeId ?? item.fid ?? item.cid, 200);
  const url = normalizeHttpUrl(item.url ?? item.googleMapsUrl ?? item.placeUrl)
    || (placeId ? `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(placeId)}` : null);
  const rating = Number.isFinite(Number(item.totalScore ?? item.rating)) ? Number(item.totalScore ?? item.rating) : null;
  const reviewCount = Number.isFinite(Number(item.reviewsCount ?? item.userRatingCount)) ? Number(item.reviewsCount ?? item.userRatingCount) : null;
  return {
    companyName,
    website,
    businessEmail: firstEmail(item),
    contactName: null,
    jobTitle: null,
    country: countryName || cleanString(item.countryCode, 8),
    industry: cleanString(item.categoryName ?? item.category, 120),
    phone: cleanString(item.phone ?? item.phoneUnformatted, 40),
    address: cleanString(item.address ?? item.street, 300),
    city: cleanString(item.city, 80),
    rating,
    reviewCount,
    businessStatus: cleanString(item.permanentlyClosed === true ? "CLOSED_PERMANENTLY" : (item.temporarilyClosed === true ? "CLOSED_TEMPORARILY" : "OPERATIONAL"), 40),
    source: APIFY_SOURCE.name,
    sourceId: APIFY_SOURCE.id,
    sourceLicense: APIFY_SOURCE.license,
    sourceUrl: url,
    sourceRecordId: placeId,
    collectedAt: now.toISOString(),
    confidence: reviewCount !== null && reviewCount >= 10 ? 0.9 : 0.75
  };
}

/**
 * Run the Google Maps actor synchronously with a small limit.
 * Never throws. Returns { ok, candidates, errorCode? }.
 */
export async function runApifyGoogleMaps({
  searchQuery, location, limit = 5, env = {}, fetchImpl = fetch, timeoutMs = 45000,
  now = new Date(), countryName = null
} = {}) {
  if (!apifyConfigured(env)) return { ok: false, candidates: [], errorCode: "not_configured" };
  const query = cleanString(searchQuery, 160);
  const place = cleanString(location, 120) || "United States";
  if (!query) return { ok: false, candidates: [], errorCode: "missing_search_query" };
  const max = Math.max(1, Math.min(10, Number(limit) || 5));
  const input = {
    searchStringsArray: [query],
    locationQuery: place,
    maxCrawledPlacesPerSearch: max,
    language: "en",
    website: "withWebsite",
    scrapeContacts: true,
    skipClosedPlaces: true
  };
  const response = await fetchJson(
    fetchImpl,
    apifyEndpoint(env, max),
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${env.APIFY_API_TOKEN.trim()}`,
        accept: "application/json"
      },
      body: JSON.stringify(input)
    },
    { timeoutMs, retries: 0 }
  );
  if (!response.ok) {
    return {
      ok: false,
      candidates: [],
      errorCode: response.errorCode === "http_401" || response.errorCode === "http_403"
        ? "apify_credentials_rejected"
        : (response.errorCode === "timeout" ? "apify_timeout" : `apify_${response.errorCode || "unavailable"}`)
    };
  }
  const items = Array.isArray(response.data)
    ? response.data
    : (Array.isArray(response.data?.items) ? response.data.items : []);
  const candidates = items
    .map((item) => mapApifyPlace(item, { countryName, now }))
    .filter(Boolean)
    .slice(0, max);
  return { ok: true, candidates, fetched: items.length, units: Math.max(1, items.length) };
}

export default {
  APIFY_SOURCE,
  apifyConfigured,
  apifyActorId,
  apifyEndpoint,
  mapApifyPlace,
  runApifyGoogleMaps
};
