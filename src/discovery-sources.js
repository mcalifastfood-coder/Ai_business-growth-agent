/**
 * Source-backed prospect discovery connectors.
 *
 * Sources (all free, keyless, public business data, fetch-only):
 * - Wikidata Query Service (SPARQL): legal business entities with an official
 *   website (P856) and a published email address (P968). License CC0-1.0.
 * - GLEIF LEI API: legal entity verification by LEI. License CC0-1.0.
 * - Cloudflare DNS-over-HTTPS: MX record check for email deliverability.
 *
 * No record is fabricated. A missing email stays null and is rejected later.
 * The module never logs response bodies, headers, emails or secrets.
 */

export const DISCOVERY_USER_AGENT = "ScaleFlow-ProspectDiscovery/1.0 (+https://ai-business-growth-agent.mcali-fastfood1.workers.dev)";
export const WIKIDATA_ENDPOINT = "https://query.wikidata.org/sparql";
export const QLEVER_WIKIDATA_ENDPOINT = "https://qlever.cs.uni-freiburg.de/api/wikidata";
export const GLEIF_ENDPOINT = "https://api.gleif.org/api/v1";
export const MAX_DISCOVERY_LIMIT = 10;

export const WIKIDATA_SOURCE = Object.freeze({
  id: "wikidata",
  name: "Wikidata Query Service (SPARQL)",
  endpoint: WIKIDATA_ENDPOINT,
  license: "CC0-1.0",
  termsUrl: "https://www.wikidata.org/wiki/Wikidata:SPARQL_query_service"
});

export const GLEIF_SOURCE = Object.freeze({
  id: "gleif",
  name: "GLEIF LEI API",
  endpoint: GLEIF_ENDPOINT,
  license: "CC0-1.0",
  termsUrl: "https://www.gleif.org/en/lei-data/gleif-api"
});

export const DISCOVERY_COUNTRIES = Object.freeze({
  US: Object.freeze({ code: "US", name: "United States", qid: "Q30", aliases: ["USA", "US", "UNITED STATES", "UNITED STATES OF AMERICA"] }),
  GB: Object.freeze({ code: "GB", name: "United Kingdom", qid: "Q145", aliases: ["UK", "GB", "UNITED KINGDOM", "GREAT BRITAIN"] }),
  CA: Object.freeze({ code: "CA", name: "Canada", qid: "Q16", aliases: ["CA", "CANADA"] }),
  AU: Object.freeze({ code: "AU", name: "Australia", qid: "Q408", aliases: ["AU", "AUSTRALIA"] })
});

export class DiscoverySourceError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "DiscoverySourceError";
    this.code = code;
  }
}

export function resolveDiscoveryCountry(input) {
  if (typeof input !== "string") return null;
  const normalized = input.trim().toUpperCase();
  if (!normalized) return null;
  for (const country of Object.values(DISCOVERY_COUNTRIES)) {
    if (country.code === normalized || country.aliases.includes(normalized)) return country;
  }
  return null;
}

/** Build a SPARQL query for business entities with a website and published email. */
export function buildWikidataQuery(countryQid, candidateLimit) {
  if (typeof countryQid !== "string" || !/^Q\d+$/.test(countryQid)) throw new TypeError("invalid country qid");
  const limit = Math.max(1, Math.min(25, Math.trunc(Number(candidateLimit)) || 10));
  return [
    "PREFIX wdt: <http://www.wikidata.org/prop/direct/>",
    "PREFIX wd: <http://www.wikidata.org/entity/>",
    "PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>",
    "SELECT ?company ?companyLabel ?website ?email ?industryLabel ?headLabel ?lei WHERE {",
    `  { SELECT DISTINCT ?company WHERE {`,
    `      ?company wdt:P17 wd:${countryQid} ; wdt:P856 ?website ; wdt:P968 ?email ; wdt:P31 ?class .`,
    "      VALUES ?class { wd:Q4830453 wd:Q783794 }",
    `  } LIMIT ${limit} }`,
    "  ?company wdt:P856 ?website ; wdt:P968 ?email .",
    '  OPTIONAL { ?company wdt:P452 ?industry . ?industry rdfs:label ?industryLabel FILTER(lang(?industryLabel) = "en") }',
    '  OPTIONAL { ?company wdt:P169 ?head . ?head rdfs:label ?headLabel FILTER(lang(?headLabel) = "en") }',
    "  OPTIONAL { ?company wdt:P1278 ?lei . }",
    '  OPTIONAL { ?company rdfs:label ?companyLabel FILTER(lang(?companyLabel) = "en") }',
    "} LIMIT 800"
  ].join("\n");
}

async function fetchWithTimeout(fetchImpl, url, init, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function normalizeHttpUrl(value) {
  if (typeof value !== "string") return null;
  const raw = value.trim().replace(/^mailto:/i, "");
  if (!raw || raw.length > 2048) return null;
  let parsed;
  try { parsed = new URL(raw); } catch { return null; }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  return parsed.toString();
}

function normalizePublishedEmail(value) {
  if (typeof value !== "string") return null;
  let raw = value.trim();
  if (/^mailto:/i.test(raw)) raw = raw.slice(7);
  try { raw = decodeURIComponent(raw); } catch { /* keep raw */ }
  raw = raw.trim().toLowerCase();
  if (!raw || raw.length > 254) return null;
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(raw)) return null;
  return raw;
}

function pickWebsite(websites) {
  const sorted = [...websites].filter(Boolean).sort((a, b) => {
    const aHttps = a.startsWith("https://") ? 0 : 1;
    const bHttps = b.startsWith("https://") ? 0 : 1;
    if (aHttps !== bHttps) return aHttps - bHttps;
    const aRoot = new URL(a).pathname === "/" ? 0 : 1;
    const bRoot = new URL(b).pathname === "/" ? 0 : 1;
    if (aRoot !== bRoot) return aRoot - bRoot;
    return a.length - b.length || a.localeCompare(b);
  });
  return sorted[0] ?? null;
}

function pickEmail(emails, website) {
  let host = null;
  try { host = website ? new URL(website).hostname.replace(/^www\./i, "").toLowerCase() : null; } catch { host = null; }
  const sorted = [...emails].sort((a, b) => {
    const aDomain = a.split("@")[1] ?? "";
    const bDomain = b.split("@")[1] ?? "";
    const aMatch = host && (aDomain === host || aDomain.endsWith("." + host)) ? 0 : 1;
    const bMatch = host && (bDomain === host || bDomain.endsWith("." + host)) ? 0 : 1;
    if (aMatch !== bMatch) return aMatch - bMatch;
    return a.length - b.length || a.localeCompare(b);
  });
  return sorted[0] ?? null;
}

/**
 * Convert Wikidata SPARQL bindings into candidate records.
 * Multiple rows for one entity are merged. Pure function, no network.
 */
export function parseWikidataRows(bindings, { countryName = null, collectedAt = new Date().toISOString() } = {}) {
  if (!Array.isArray(bindings)) return [];
  const byEntity = new Map();
  for (const binding of bindings) {
    if (!binding || typeof binding !== "object") continue;
    const entityUri = binding.company?.value;
    if (typeof entityUri !== "string") continue;
    const match = /\/entity\/(Q\d+)$/.exec(entityUri);
    if (!match) continue;
    const qid = match[1];
    let entry = byEntity.get(qid);
    if (!entry) {
      entry = { qid, name: null, websites: new Set(), emails: new Set(), industries: new Set(), heads: new Set(), leis: new Set() };
      byEntity.set(qid, entry);
    }
    if (!entry.name && typeof binding.companyLabel?.value === "string") entry.name = binding.companyLabel.value.trim();
    const website = normalizeHttpUrl(binding.website?.value);
    if (website) entry.websites.add(website);
    const email = normalizePublishedEmail(binding.email?.value);
    if (email) entry.emails.add(email);
    if (typeof binding.industryLabel?.value === "string" && binding.industryLabel.value.trim()) entry.industries.add(binding.industryLabel.value.trim());
    if (typeof binding.headLabel?.value === "string" && binding.headLabel.value.trim()) entry.heads.add(binding.headLabel.value.trim());
    if (typeof binding.lei?.value === "string" && /^[A-Z0-9]{20}$/.test(binding.lei.value.trim())) entry.leis.add(binding.lei.value.trim());
  }

  const records = [];
  for (const entry of byEntity.values()) {
    if (!entry.name) continue;
    const website = pickWebsite(entry.websites);
    const email = pickEmail(entry.emails, website);
    const industries = [...entry.industries].sort();
    const heads = [...entry.heads].sort();
    const leis = [...entry.leis].sort();
    records.push({
      companyName: entry.name,
      contactName: heads[0] ?? null,
      jobTitle: heads[0] ? "Chief executive officer" : null,
      website,
      businessEmail: email,
      country: countryName,
      industry: industries[0] ?? null,
      industries,
      lei: leis[0] ?? null,
      source: WIKIDATA_SOURCE.name,
      sourceId: WIKIDATA_SOURCE.id,
      sourceLicense: WIKIDATA_SOURCE.license,
      sourceUrl: `https://www.wikidata.org/wiki/${entry.qid}`,
      registryId: entry.qid,
      collectedAt
    });
  }
  return records;
}

/**
 * Fetch real business entities from Wikidata for one country.
 * Returns candidate records; never throws on empty results.
 */
export async function fetchWikidataCompanies({ country, limit = 10, fetchImpl = fetch, timeoutMs = 30000, now = new Date() } = {}) {
  const resolved = typeof country === "string" ? resolveDiscoveryCountry(country) : country;
  if (!resolved || !resolved.qid) throw new DiscoverySourceError("unsupported_country", "Country must be USA, UK, Canada, or Australia.");
  const requested = Math.max(1, Math.min(MAX_DISCOVERY_LIMIT, Math.trunc(Number(limit)) || 10));
  const candidateLimit = Math.max(requested, Math.min(20, requested * 2));
  const query = buildWikidataQuery(resolved.qid, candidateLimit);
  const headers = {
    accept: "application/sparql-results+json",
    "user-agent": DISCOVERY_USER_AGENT
  };
  // QLever's public Wikidata index is fast and reliable from Workers; the
  // official Wikidata endpoint remains the fallback.
  const endpoints = [
    `${QLEVER_WIKIDATA_ENDPOINT}?query=${encodeURIComponent(query)}`,
    `${WIKIDATA_ENDPOINT}?query=${encodeURIComponent(query)}&format=json`
  ];
  let bindings = null;
  let lastFailure = "unreachable";
  // Retry with backoff so a transient Wikidata/QLever timeout does not fail the
  // whole discovery run on the first attempt. Try up to 3 times.
  for (let attempt = 0; attempt < 3 && bindings === null; attempt += 1) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, attempt === 1 ? 500 : 1000));
    for (const url of endpoints) {
      let response;
      try {
        response = await fetchWithTimeout(fetchImpl, url, { method: "GET", headers }, timeoutMs);
      } catch {
        lastFailure = "unreachable";
        continue;
      }
      if (!response || !response.ok) {
        lastFailure = `status_${response?.status ?? "unknown"}`;
        continue;
      }
      let data;
      try { data = await response.json(); } catch {
        lastFailure = "invalid_response";
        continue;
      }
      const rows = data?.results?.bindings;
      if (Array.isArray(rows)) {
        bindings = rows;
        break;
      }
      lastFailure = "invalid_response";
    }
  }
  if (bindings === null) {
    if (lastFailure === "invalid_response") {
      throw new DiscoverySourceError("wikidata_invalid_response", "The public prospect data source returned invalid data.");
    }
    throw new DiscoverySourceError("wikidata_unavailable", "The public prospect data source could not be reached or returned an error.");
  }
  return parseWikidataRows(bindings, { countryName: resolved.name, collectedAt: now.toISOString() });
}

/**
 * Verify a legal entity against GLEIF by LEI. Returns verified:false when the
 * LEI is missing, inactive, or GLEIF is unavailable. Never throws.
 */
export async function verifyLeiWithGleif(lei, { fetchImpl = fetch, timeoutMs = 8000 } = {}) {
  if (typeof lei !== "string" || !/^[A-Z0-9]{20}$/.test(lei)) {
    return { verified: false, lei: null, legalName: null, reason: "missing_lei" };
  }
  let response;
  try {
    response = await fetchWithTimeout(fetchImpl, `${GLEIF_ENDPOINT}/lei-records/${encodeURIComponent(lei)}`, {
      method: "GET",
      headers: {
        accept: "application/vnd.api+json",
        "user-agent": DISCOVERY_USER_AGENT
      }
    }, timeoutMs);
  } catch {
    return { verified: false, lei, legalName: null, reason: "gleif_unavailable" };
  }
  if (!response || !response.ok) {
    return { verified: false, lei, legalName: null, reason: response?.status === 404 ? "not_found" : "gleif_unavailable" };
  }
  try {
    const data = await response.json();
    const attributes = data?.data?.attributes;
    const entityActive = attributes?.entity?.status === "ACTIVE";
    const registrationIssued = attributes?.registration?.status === "ISSUED";
    const legalName = attributes?.entity?.legalName?.name ?? null;
    if (attributes?.lei === lei && entityActive && registrationIssued) {
      return { verified: true, lei, legalName, reason: "verified" };
    }
    return { verified: false, lei, legalName, reason: "inactive_or_not_issued" };
  } catch {
    return { verified: false, lei, legalName: null, reason: "gleif_invalid_response" };
  }
}

function isPublicHttpHost(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    const host = parsed.hostname.toLowerCase();
    if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return false;
    if (/^(?:127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0)/.test(host)) return false;
    if (/^172\.(?:1[6-9]|2\d|3[01])\./.test(host)) return false;
    if (host.startsWith("[") || host.includes(":")) return false;
    return host.includes(".");
  } catch {
    return false;
  }
}

/**
 * Best-effort contact page lookup from the company's own official website.
 * Fetches one HTML page, scans same-origin links for contact-related paths.
 * Returns a URL or null. Never throws.
 */
export async function findContactPage(websiteUrl, { fetchImpl = fetch, timeoutMs = 4000 } = {}) {
  if (typeof websiteUrl !== "string" || !isPublicHttpHost(websiteUrl)) return null;
  let response;
  try {
    response = await fetchWithTimeout(fetchImpl, websiteUrl, {
      method: "GET",
      redirect: "follow",
      headers: {
        accept: "text/html,application/xhtml+xml",
        "user-agent": DISCOVERY_USER_AGENT
      }
    }, timeoutMs);
  } catch {
    return null;
  }
  if (!response || !response.ok) return null;
  const contentType = response.headers?.get?.("content-type") ?? "";
  if (contentType && !contentType.toLowerCase().includes("text/html")) return null;
  const declaredLength = Number(response.headers?.get?.("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > 300000) return null;
  let html;
  try { html = await response.text(); } catch { return null; }
  if (typeof html !== "string") return null;
  html = html.slice(0, 200000);
  let baseUrl;
  try { baseUrl = new URL(response.url || websiteUrl); } catch { return null; }
  const hrefPattern = /href\s*=\s*["']([^"'#]+)["']/gi;
  const contactPattern = /(?:contact|contact-us|contactus|about\/contact|get-in-touch|reach-us|kontakt|contacto|تواصل|اتصل)/i;
  let match;
  while ((match = hrefPattern.exec(html)) !== null) {
    const raw = match[1].trim();
    if (!raw || /^(?:mailto:|tel:|javascript:|data:)/i.test(raw)) continue;
    let candidate;
    try { candidate = new URL(raw, baseUrl); } catch { continue; }
    if (candidate.origin !== baseUrl.origin) continue;
    if (candidate.protocol !== "https:" && candidate.protocol !== "http:") continue;
    if (!contactPattern.test(candidate.pathname)) continue;
    return candidate.toString().slice(0, 2048);
  }
  return null;
}

/** Public, non-sensitive status for the discovery agent endpoint (no key names or values). */
export function discoverySourcesStatus(env = {}) {
  const hasKey = (value) => typeof value === "string" && value.trim().length > 0;
  const dataSources = [
    {
      id: WIKIDATA_SOURCE.id,
      name: WIKIDATA_SOURCE.name,
      endpoint: WIKIDATA_SOURCE.endpoint,
      license: WIKIDATA_SOURCE.license,
      configured: true,
      provides: ["legal business name", "official website", "published email", "industry", "public officer"]
    },
    {
      id: "google_places",
      name: "Google Places API",
      configured: hasKey(env?.GOOGLE_PLACES_API_KEY),
      provides: ["active business name", "official website", "category", "rating", "review count", "phone", "address"]
    },
    {
      id: "serper",
      name: "Serper (Google Search)",
      configured: hasKey(env?.SERPER_API_KEY),
      provides: ["company websites from search", "documented buying signals", "public decision-maker profiles"]
    },
    {
      id: "apify",
      name: "Apify Google Maps Scraper",
      configured: hasKey(env?.APIFY_API_TOKEN),
      provides: ["active business name", "official website", "phone", "categories", "rating", "review count", "published emails"]
    },
    {
      id: "quickenrich",
      name: "QuickEnrich",
      configured: hasKey(env?.QUICKENRICH_API_KEY),
      provides: ["decision-maker names and roles", "business emails", "company size and industry"]
    },
    {
      id: "zerobounce",
      name: "ZeroBounce",
      configured: hasKey(env?.ZEROBOUNCE_API_KEY),
      provides: ["independent mailbox verification: valid, invalid, catch-all, unknown, risky"]
    },
    {
      id: GLEIF_SOURCE.id,
      name: GLEIF_SOURCE.name,
      endpoint: GLEIF_SOURCE.endpoint,
      license: GLEIF_SOURCE.license,
      configured: true,
      provides: ["legal entity verification by LEI"]
    },
    {
      id: "cloudflare_dns",
      name: "Cloudflare DNS-over-HTTPS",
      endpoint: "https://cloudflare-dns.com/dns-query",
      configured: true,
      provides: ["MX record verification for published emails"]
    }
  ];
  return {
    ok: true,
    agent: "prospect_discovery",
    title: "Prospect Discovery",
    status: "ready",
    realDataOnly: true,
    fabricatedData: false,
    outreachAuthorized: false,
    sendingEnabled: false,
    dataSources,
    configuredSources: dataSources.filter((source) => source.configured).map((source) => source.id),
    emailVerification: hasKey(env?.EMAILVERIFY_API_KEY) ? "emailverify" : (hasKey(env?.ZEROBOUNCE_API_KEY) ? "zerobounce" : "mx_only"),
    countries: Object.values(DISCOVERY_COUNTRIES).map((country) => ({ code: country.code, name: country.name })),
    maxCompaniesPerRun: MAX_DISCOVERY_LIMIT,
    notes: [
      "Only publicly published business data is collected. Missing emails stay null and records are rejected with a reason.",
      "Every accepted record keeps its source URL, source license, collection time and verification time.",
      "MX-only checks never mark an email as valid; only an independent verification result of valid is accepted in provider mode.",
      "Discovered prospects are research records only: contact is not permitted and no outreach is sent."
    ]
  };
}
