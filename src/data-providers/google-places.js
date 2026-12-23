/**
 * Google Places API (New) Text Search connector.
 * Docs: https://developers.google.com/maps/documentation/places/web-service/text-search
 *
 * POST https://places.googleapis.com/v1/places:searchText
 * Headers: X-Goog-Api-Key, X-Goog-FieldMask (required).
 * Returns real, active businesses with official website when available.
 * The API key is sent in a header and never logged or placed in a URL.
 */
import { cleanString, fetchJson, normalizeHttpUrl } from "./http.js";

export const GOOGLE_PLACES_SOURCE = Object.freeze({
  id: "google_places",
  name: "Google Places API",
  license: "Google Maps Platform Terms of Service",
  termsUrl: "https://cloud.google.com/maps-platform/terms"
});

const FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.primaryTypeDisplayName",
  "places.formattedAddress",
  "places.websiteUri",
  "places.nationalPhoneNumber",
  "places.rating",
  "places.userRatingCount",
  "places.businessStatus",
  "places.googleMapsUri"
].join(",");

export function googlePlacesConfigured(env) {
  return typeof env?.GOOGLE_PLACES_API_KEY === "string" && env.GOOGLE_PLACES_API_KEY.trim().length > 0;
}

export function googlePlacesEndpoint(env = {}) {
  const raw = typeof env?.GOOGLE_PLACES_API_BASE === "string" && env.GOOGLE_PLACES_API_BASE.trim()
    ? env.GOOGLE_PLACES_API_BASE.trim().replace(/\/+$/, "")
    : "https://places.googleapis.com";
  return `${raw}/v1/places:searchText`;
}

export function buildPlacesQuery({ industry = null, country = null, location = null } = {}) {
  const what = cleanString(industry, 120) || "B2B companies";
  const where = cleanString(location, 120) || cleanString(country, 80) || "United States";
  return `${what} in ${where}`.slice(0, 300);
}

/** Map one Places result to a discovery candidate with provenance. */
export function mapGooglePlace(place, { countryName = null, now = new Date() } = {}) {
  if (!place || typeof place !== "object") return null;
  const companyName = cleanString(place.displayName?.text ?? place.displayName, 200);
  const website = normalizeHttpUrl(place.websiteUri);
  if (!companyName || !website) return null;
  const status = cleanString(place.businessStatus, 40);
  if (status === "CLOSED_PERMANENTLY" || status === "CLOSED_TEMPORARILY") return null;
  const placeId = cleanString(place.id, 200);
  const mapsUrl = normalizeHttpUrl(place.googleMapsUri)
    || (placeId ? `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(placeId)}` : null);
  const rating = Number.isFinite(Number(place.rating)) ? Number(place.rating) : null;
  const reviewCount = Number.isFinite(Number(place.userRatingCount)) ? Number(place.userRatingCount) : null;
  return {
    companyName,
    website,
    businessEmail: null,
    contactName: null,
    jobTitle: null,
    country: countryName,
    industry: cleanString(place.primaryTypeDisplayName?.text ?? place.primaryTypeDisplayName, 120),
    phone: cleanString(place.nationalPhoneNumber, 40),
    address: cleanString(place.formattedAddress, 300),
    rating,
    reviewCount,
    businessStatus: status || null,
    source: GOOGLE_PLACES_SOURCE.name,
    sourceId: GOOGLE_PLACES_SOURCE.id,
    sourceLicense: GOOGLE_PLACES_SOURCE.license,
    sourceUrl: mapsUrl,
    sourceRecordId: placeId,
    collectedAt: now.toISOString(),
    confidence: reviewCount !== null && reviewCount >= 10 ? 0.9 : 0.75
  };
}

/**
 * Search businesses with Google Places Text Search (New).
 * Never throws. Returns { ok, candidates, errorCode? }.
 */
export async function searchGooglePlaces({
  query, industry, country, location, limit = 5, env = {}, fetchImpl = fetch,
  timeoutMs = 15000, now = new Date(), countryName = null
} = {}) {
  if (!googlePlacesConfigured(env)) return { ok: false, candidates: [], errorCode: "not_configured" };
  const textQuery = cleanString(query, 300) || buildPlacesQuery({ industry, country, location });
  const pageSize = Math.max(1, Math.min(20, Number(limit) || 5));
  const response = await fetchJson(
    fetchImpl,
    googlePlacesEndpoint(env),
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": env.GOOGLE_PLACES_API_KEY.trim(),
        "x-goog-fieldmask": FIELD_MASK
      },
      body: JSON.stringify({ textQuery, pageSize, languageCode: "en" })
    },
    { timeoutMs, retries: 1 }
  );
  if (!response.ok) {
    return {
      ok: false,
      candidates: [],
      errorCode: response.errorCode === "http_400" || response.errorCode === "http_403"
        ? "google_places_key_or_request_rejected"
        : `google_places_${response.errorCode || "unavailable"}`
    };
  }
  const places = Array.isArray(response.data?.places) ? response.data.places : [];
  const candidates = places
    .map((place) => mapGooglePlace(place, { countryName: countryName || cleanString(country, 80), now }))
    .filter(Boolean)
    .slice(0, pageSize);
  return { ok: true, candidates, fetched: places.length };
}

export default {
  GOOGLE_PLACES_SOURCE,
  googlePlacesConfigured,
  googlePlacesEndpoint,
  buildPlacesQuery,
  mapGooglePlace,
  searchGooglePlaces
};
