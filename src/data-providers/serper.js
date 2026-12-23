/**
 * Serper (Google Search API) connector.
 * Docs: https://serper.dev — POST https://google.serper.dev/search or /news
 * Header: X-API-KEY. The key is never logged or placed in a URL.
 *
 * Used for:
 *  - Company discovery from public search results (filtered to company sites).
 *  - Documented buying signals from news results (title + URL + date kept).
 *  - Public decision-maker lookup from LinkedIn search result metadata.
 * No value is invented: names, titles and signals come from returned results.
 */
import { cleanString, domainFromUrl, fetchJson, normalizeHttpUrl } from "./http.js";

export const SERPER_SOURCE = Object.freeze({
  id: "serper",
  name: "Serper (Google Search)",
  license: "Serper Terms of Service",
  termsUrl: "https://serper.dev/terms"
});

const BLOCKED_DOMAINS = [
  "linkedin.com", "facebook.com", "twitter.com", "x.com", "instagram.com", "youtube.com",
  "wikipedia.org", "yelp.com", "glassdoor.com", "indeed.com", "crunchbase.com", "bloomberg.com",
  "reuters.com", "forbes.com", "medium.com", "github.com", "reddit.com", "quora.com",
  "amazon.com", "google.com", "bing.com", "g2.com", "capterra.com", "trustpilot.com",
  "yellowpages.com", "bbb.org", "manta.com", "ziprecruiter.com", "monster.com", "pitchbook.com",
  "owler.com", "similarweb.com", "dnb.com", "zoominfo.com", "apollo.io", "rocketreach.co",
  "hunter.io", "bbb.com", "indeed.co.uk", "glassdoor.co.uk", "tripadvisor.com", "mapquest.com",
  "youtube.co.uk", "wix.com", "wordpress.com", "squarespace.com", "godaddy.com", "stackoverflow.com",
  "pinterest.com", "tiktok.com", "apple.com", "microsoft.com", "walmart.com", "ebay.com"
];

const BLOCKED_PATH = /(?:^|\/)(?:jobs?|careers?|blog|news|press|login|signin|signup|pricing|about|contact|privacy|terms)(?:\/|$)/i;
const ARTICLE_TITLE = /^(?:top|best|\d+\s+(?:best|top|ways|companies|tools)|how to|why |what |guide|list of|compare|review of)\b/i;
const TITLE_SUFFIX = /\s*(?:\||[-–—:]|\s+-\s+)\s*(?:home|homepage|official site|official website|welcome)\s*$/i;

export const SIGNAL_TYPES = Object.freeze([
  { key: "funding", label: "Funding or investment", points: 10, pattern: /\b(raises?|raised|funding|seed round|series [a-e]|investment|investors?|valuation|capital raise)\b/i },
  { key: "expansion", label: "Market or office expansion", points: 8, pattern: /\b(expands?|expanded|expansion|opens?|opened|new (?:office|market|location|branch)|relocat|enters?)\b/i },
  { key: "hiring", label: "Hiring or team growth", points: 8, pattern: /\b(hiring|hires?|recruit(?:ing|ment)?|job openings?|careers?|expands? (?:its )?team|new (?:head|vp|director|manager))\b/i },
  { key: "product_launch", label: "New product or service launch", points: 7, pattern: /\b(launches?|launched|introduces?|introduced|unveils?|unveiled|releases?|new (?:product|platform|service|offering|feature))\b/i },
  { key: "partnership", label: "Partnership or integration", points: 6, pattern: /\b(partners?|partnership|collaborat\w*|integrates?|integration with|teams? up with|strategic alliance)\b/i },
  { key: "award", label: "Award or recognition", points: 4, pattern: /\b(award|awarded|recognized|named|wins?|winner|top \d+ (?:agency|company)|ranking)\b/i }
]);

export function serperConfigured(env) {
  return typeof env?.SERPER_API_KEY === "string" && env.SERPER_API_KEY.trim().length > 0;
}

export function serperBaseUrl(env = {}) {
  const raw = typeof env?.SERPER_API_BASE === "string" && env.SERPER_API_BASE.trim()
    ? env.SERPER_API_BASE.trim().replace(/\/+$/, "")
    : "https://google.serper.dev";
  return raw;
}

/** Low-level Serper search. Never throws. */
export async function serperSearch({
  query, num = 10, type = "search", tbs = null, env = {}, fetchImpl = fetch,
  timeoutMs = 12000, gl = null, hl = "en"
} = {}) {
  if (!serperConfigured(env)) return { ok: false, items: [], errorCode: "not_configured" };
  const q = cleanString(query, 300);
  if (!q) return { ok: false, items: [], errorCode: "missing_query" };
  const endpoint = `${serperBaseUrl(env)}/${type === "news" ? "news" : "search"}`;
  const payload = { q, num: Math.max(1, Math.min(20, Number(num) || 10)), hl };
  if (tbs) payload.tbs = tbs;
  if (gl) payload.gl = gl;
  const response = await fetchJson(
    fetchImpl,
    endpoint,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": env.SERPER_API_KEY.trim(),
        accept: "application/json"
      },
      body: JSON.stringify(payload)
    },
    { timeoutMs, retries: 1 }
  );
  if (!response.ok) {
    return {
      ok: false,
      items: [],
      errorCode: response.errorCode === "http_401" || response.errorCode === "http_403"
        ? "serper_credentials_rejected"
        : (response.errorCode === "http_429" ? "serper_rate_limited" : `serper_${response.errorCode || "unavailable"}`)
    };
  }
  const data = response.data && typeof response.data === "object" ? response.data : {};
  const rawItems = type === "news"
    ? (Array.isArray(data.news) ? data.news : [])
    : (Array.isArray(data.organic) ? data.organic : []);
  const items = rawItems.map((item) => ({
    title: cleanString(item?.title, 300),
    link: normalizeHttpUrl(item?.link ?? item?.url),
    snippet: cleanString(item?.snippet, 500),
    date: cleanString(item?.date ?? item?.publishedAt, 60),
    source: cleanString(item?.source, 120)
  })).filter((item) => item.link && item.title);
  return { ok: true, items, credits: Number(data?.credits ?? 0) };
}

function isBlockedDomain(host) {
  const h = String(host || "").toLowerCase();
  return BLOCKED_DOMAINS.some((domain) => h === domain || h.endsWith(`.${domain}`));
}

export function deriveCompanyName(title, url) {
  const cleanTitle = cleanString(title, 200);
  let host = null;
  try { host = new URL(url).hostname.replace(/^www\./i, ""); } catch { host = null; }
  if (cleanTitle && !ARTICLE_TITLE.test(cleanTitle)) {
    const withoutSuffix = cleanTitle.replace(TITLE_SUFFIX, "");
    const segments = withoutSuffix.split(/\s+[|–—]\s+|\s+-\s+|\s*:\s*/).map((s) => s.trim()).filter(Boolean);
    for (const segment of segments) {
      if (segment.length < 2 || segment.length > 120) continue;
      if (ARTICLE_TITLE.test(segment)) continue;
      if (/\b(review|pricing|login|sign in|contact us|about us)\b/i.test(segment)) continue;
      if (host && segment.toLowerCase().replace(/\s+/g, "") === host.replace(/\..*$/, "").toLowerCase()) return segment;
      if (segments.length === 1 || segment === segments[0]) return segment;
    }
  }
  if (!host) return null;
  const base = host.split(".")[0].replace(/[-_]+/g, " ").trim();
  if (!base || base.length < 2) return null;
  return base.replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Map one Serper organic result to a company candidate. */
export function mapSerperCompany(item, { countryName = null, now = new Date() } = {}) {
  if (!item || !item.link) return null;
  const url = normalizeHttpUrl(item.link);
  if (!url) return null;
  let parsed;
  try { parsed = new URL(url); } catch { return null; }
  if (isBlockedDomain(parsed.hostname)) return null;
  if (BLOCKED_PATH.test(parsed.pathname)) return null;
  const companyName = deriveCompanyName(item.title, url);
  if (!companyName || companyName.length < 2) return null;
  return {
    companyName,
    website: `${parsed.origin}/`,
    businessEmail: null,
    contactName: null,
    jobTitle: null,
    country: countryName,
    industry: null,
    description: item.snippet || null,
    source: SERPER_SOURCE.name,
    sourceId: SERPER_SOURCE.id,
    sourceLicense: SERPER_SOURCE.license,
    sourceUrl: url,
    sourceRecordId: parsed.hostname.replace(/^www\./i, "").toLowerCase(),
    collectedAt: now.toISOString(),
    confidence: 0.65
  };
}

/** Discover company websites through Serper search. Never throws. */
export async function discoverCompaniesWithSerper({
  industry = null, country = null, location = null, limit = 5, env = {}, fetchImpl = fetch,
  timeoutMs = 12000, now = new Date(), countryName = null, query = null
} = {}) {
  if (!serperConfigured(env)) return { ok: false, candidates: [], errorCode: "not_configured" };
  const what = cleanString(industry, 120) || "B2B companies";
  const where = cleanString(location, 120) || cleanString(country, 80) || "United States";
  const q = cleanString(query, 300) || `${what} in ${where} official website`;
  const max = Math.max(1, Math.min(10, Number(limit) || 5));
  const search = await serperSearch({ query: q, num: Math.min(20, max * 3), type: "search", env, fetchImpl, timeoutMs });
  if (!search.ok) return { ok: false, candidates: [], errorCode: search.errorCode };
  const seen = new Set();
  const candidates = [];
  for (const item of search.items) {
    const candidate = mapSerperCompany(item, { countryName: countryName || cleanString(country, 80), now });
    if (!candidate) continue;
    const domain = domainFromUrl(candidate.website);
    if (!domain || seen.has(domain)) continue;
    seen.add(domain);
    candidates.push(candidate);
    if (candidates.length >= max) break;
  }
  return { ok: true, candidates, fetched: search.items.length };
}

function classifySignal(text) {
  for (const type of SIGNAL_TYPES) {
    if (type.pattern.test(text)) return type;
  }
  return { key: "general_news", label: "Company news", points: 3, pattern: null };
}

function parsePublishedAt(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  const raw = value.trim();
  const relative = /^(\d+)\s+(hour|day|week|month|year)s?\s+ago$/i.exec(raw);
  if (relative) {
    const amount = Number(relative[1]);
    const unitMs = { hour: 3600e3, day: 86400e3, week: 7 * 86400e3, month: 30 * 86400e3, year: 365 * 86400e3 }[relative[2].toLowerCase()];
    return new Date(Date.now() - amount * unitMs).toISOString();
  }
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

/**
 * Search documented news signals for a company. Every signal keeps its URL,
 * title and source. Never throws.
 */
export async function searchBuyingSignals({
  companyName, website = null, env = {}, fetchImpl = fetch, timeoutMs = 12000,
  max = 5, now = new Date()
} = {}) {
  if (!serperConfigured(env)) return { ok: false, signals: [], errorCode: "not_configured" };
  const name = cleanString(companyName, 160);
  if (!name) return { ok: false, signals: [], errorCode: "missing_company_name" };
  const domain = website ? domainFromUrl(website) : null;
  const query = `"${name}" (funding OR raises OR launches OR expansion OR hiring OR partnership OR acquires OR opens)`;
  const search = await serperSearch({ query, num: Math.min(10, Math.max(3, max)), type: "news", tbs: "qdr:y", env, fetchImpl, timeoutMs });
  if (!search.ok) return { ok: false, signals: [], errorCode: search.errorCode };
  const nameTokens = name.toLowerCase().split(/\s+/).filter((t) => t.length >= 3);
  const signals = [];
  for (const item of search.items) {
    const haystack = `${item.title} ${item.snippet || ""} ${item.link}`.toLowerCase();
    const mentionsCompany = haystack.includes(name.toLowerCase())
      || (domain && haystack.includes(domain))
      || (nameTokens.length > 0 && nameTokens.every((token) => haystack.includes(token)));
    if (!mentionsCompany) continue;
    const type = classifySignal(`${item.title} ${item.snippet || ""}`);
    const publishedAt = parsePublishedAt(item.date);
    signals.push({
      type: type.key,
      label: type.label,
      points: type.points,
      title: item.title,
      url: item.link,
      source: item.source || "Serper news",
      snippet: item.snippet || null,
      publishedAt,
      collectedAt: now.toISOString()
    });
    if (signals.length >= max) break;
  }
  return { ok: true, signals };
}

const PERSON_TITLE = /(founder|co-?founder|chief executive|ceo|owner|president|managing director|partner|general manager|head of [a-z& ]{2,30}|(?:marketing|sales|growth|business development|operations|technology|product) director|vp [a-z& ]{2,30}|vice president|chief [a-z ]{2,30}|cmo|coo|cto)/i;
const PERSON_BLOCKLIST = /\b(inc|llc|ltd|limited|corp|corporation|company|group|university|school)\b/i;

/** Extract public decision-maker candidates from Serper results. */
export function parseSerperDecisionMakers(items, { companyName, website = null, now = new Date() } = {}) {
  const people = [];
  const seen = new Set();
  const companyTokens = String(companyName || "").toLowerCase().split(/\s+/).filter((t) => t.length >= 3);
  const domain = website ? domainFromUrl(website) : null;
  for (const item of Array.isArray(items) ? items : []) {
    if (!item || !item.link) continue;
    let url;
    try { url = new URL(item.link); } catch { continue; }
    if (!url.hostname.toLowerCase().endsWith("linkedin.com") || !url.pathname.startsWith("/in/")) continue;
    const title = cleanString(item.title, 240) || "";
    const parts = title.replace(/\s*\|\s*linkedin.*$/i, "").split(/\s+[-–—]\s+|\s*\|\s*/).map((s) => s.trim()).filter(Boolean);
    let name = parts[0] || null;
    let role = parts[1] || null;
    if (!name || !/^[A-Z][A-Za-z'’.-]+(?:\s+[A-Z][A-Za-z'’.-]+){1,3}$/.test(name)) continue;
    if (PERSON_BLOCKLIST.test(name)) continue;
    if (!role) {
      const atMatch = /\bat\s+([^|]+)$/i.exec(title);
      if (atMatch) role = atMatch[1];
    }
    if (!role) continue;
    const roleClean = role.replace(new RegExp(`\\s+(?:at|@)\\s+.*$`, "i"), "").replace(/\b(inc|llc|ltd)\.?$/i, "").trim();
    if (!PERSON_TITLE.test(roleClean)) continue;
    const haystack = `${title} ${item.snippet || ""}`.toLowerCase();
    const matchesCompany = companyTokens.length === 0
      || companyTokens.some((token) => haystack.includes(token))
      || (domain && haystack.includes(domain));
    if (!matchesCompany) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    people.push({
      name: name.slice(0, 120),
      title: roleClean.slice(0, 120),
      linkedinUrl: `${url.origin}${url.pathname}`,
      source: "Serper LinkedIn Search",
      sourceId: "serper",
      sourceUrl: normalizeHttpUrl(item.link),
      collectedAt: now.toISOString()
    });
  }
  return people;
}

export async function findDecisionMakersWithSerper({
  companyName, website = null, env = {}, fetchImpl = fetch, timeoutMs = 12000,
  max = 3, now = new Date()
} = {}) {
  if (!serperConfigured(env)) return { ok: false, people: [], errorCode: "not_configured" };
  const name = cleanString(companyName, 160);
  if (!name) return { ok: false, people: [], errorCode: "missing_company_name" };
  const query = `site:linkedin.com/in "${name}" (CEO OR founder OR owner OR "managing director" OR "head of marketing" OR "head of sales" OR "marketing director" OR "VP sales")`;
  const search = await serperSearch({ query, num: 10, type: "search", env, fetchImpl, timeoutMs });
  if (!search.ok) return { ok: false, people: [], errorCode: search.errorCode };
  const people = parseSerperDecisionMakers(search.items, { companyName: name, website, now });
  return { ok: true, people: people.slice(0, Math.max(1, Math.min(5, Number(max) || 3))) };
}

export default {
  SERPER_SOURCE,
  SIGNAL_TYPES,
  serperConfigured,
  serperBaseUrl,
  serperSearch,
  deriveCompanyName,
  mapSerperCompany,
  discoverCompaniesWithSerper,
  searchBuyingSignals,
  parseSerperDecisionMakers,
  findDecisionMakersWithSerper
};
