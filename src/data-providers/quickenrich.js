/**
 * QuickEnrich API client.
 * Docs: https://app.quickenrich.io/docs (OpenAPI: https://app.quickenrich.io/docs/openapi.json)
 *
 * Authentication: Authorization: Bearer <API key>. The key is never placed in a
 * URL and never logged. Two read endpoints are used:
 *   GET /api/employees/dataset-search?company_url=&title=&has_email=true
 *   GET /api/employees/search?company_url=&first_name=&last_name=
 */
import { cleanString, fetchJson, normalizeHttpUrl } from "./http.js";

export const QUICKENRICH_SOURCE = Object.freeze({
  id: "quickenrich",
  name: "QuickEnrich",
  license: "QuickEnrich Terms of Service",
  docsUrl: "https://app.quickenrich.io/docs"
});

export const DEFAULT_TARGET_TITLES = Object.freeze([
  "CEO", "Founder", "Co-Founder", "Owner", "President", "Managing Director",
  "Head of Marketing", "Head of Sales", "Marketing Director", "Sales Director", "VP Sales", "VP Marketing"
]);

export function quickenrichConfigured(env) {
  return typeof env?.QUICKENRICH_API_KEY === "string" && env.QUICKENRICH_API_KEY.trim().length > 0;
}

export function quickenrichBaseUrl(env = {}) {
  const raw = typeof env?.QUICKENRICH_API_BASE === "string" && env.QUICKENRICH_API_BASE.trim()
    ? env.QUICKENRICH_API_BASE.trim()
    : "https://app.quickenrich.io";
  return raw.replace(/\/+$/, "");
}

function normalizeEmailLoose(value) {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email) || email.length > 254) return null;
  return email;
}

function extractRows(data) {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== "object") return [];
  for (const key of ["data", "results", "employees", "contacts", "items"]) {
    const value = data[key];
    if (Array.isArray(value)) return value;
    if (value && typeof value === "object") {
      for (const inner of ["results", "employees", "contacts", "items"]) {
        if (Array.isArray(value[inner])) return value[inner];
      }
    }
  }
  return [];
}

/** Map one QuickEnrich employee row to a contact with provenance. */
export function mapQuickEnrichContact(item, { companyUrl = null, now = new Date() } = {}) {
  if (!item || typeof item !== "object") return null;
  const first = cleanString(item.first_name, 80);
  const last = cleanString(item.last_name, 80);
  const fullName = cleanString(item.full_name || item.name, 120) || ([first, last].filter(Boolean).join(" ") || null);
  const email = normalizeEmailLoose(item.email || item.work_email || item.business_email || item.email_address);
  const title = cleanString(item.title || item.job_title || item.position || item.headline, 120);
  const linkedin = normalizeHttpUrl(item.employee_linkedin || item.linkedin_url || item.linkedin);
  if (!email && !fullName) return null;
  return {
    name: fullName,
    firstName: first,
    lastName: last,
    title,
    email,
    linkedinUrl: linkedin,
    companyName: cleanString(item.company_name, 160),
    companyUrl: normalizeHttpUrl(item.company_url || companyUrl),
    employeeCount: cleanString(item.employee_count, 40),
    industry: cleanString(item.industry, 120),
    revenue: cleanString(item.revenue, 60),
    address: cleanString(item.address, 200),
    city: cleanString(item.city, 80),
    countryCode: cleanString(item.country_code, 8),
    source: QUICKENRICH_SOURCE.name,
    sourceId: QUICKENRICH_SOURCE.id,
    sourceLicense: QUICKENRICH_SOURCE.license,
    sourceUrl: QUICKENRICH_SOURCE.docsUrl,
    sourceRecordId: item.emp_id !== undefined && item.emp_id !== null ? String(item.emp_id) : (item.document_id ? String(item.document_id) : null),
    collectedAt: now.toISOString()
  };
}

/**
 * Find contacts (decision makers) for a company domain via dataset search.
 * Never throws. Returns { ok, contacts, creditsUsed, errorCode }.
 */
export async function searchQuickEnrichContacts({
  companyUrl, titles = DEFAULT_TARGET_TITLES, limit = 5, env = {}, fetchImpl = fetch,
  timeoutMs = 15000, now = new Date()
} = {}) {
  if (!quickenrichConfigured(env)) return { ok: false, contacts: [], errorCode: "not_configured" };
  const website = normalizeHttpUrl(companyUrl);
  if (!website) return { ok: false, contacts: [], errorCode: "missing_company_url" };
  const params = new URLSearchParams();
  params.set("company_url", website);
  const titleList = Array.isArray(titles) ? titles : String(titles || "").split(",");
  const titleText = titleList.map((t) => String(t).trim()).filter(Boolean).slice(0, 12).join(",");
  if (titleText) params.set("title", titleText);
  // Laravel boolean query param: 1/0 is accepted by the QuickEnrich API.
  params.set("has_email", "1");
  params.set("page", "1");
  const response = await fetchJson(
    fetchImpl,
    `${quickenrichBaseUrl(env)}/api/employees/dataset-search?${params.toString()}`,
    {
      method: "GET",
      headers: {
        authorization: `Bearer ${env.QUICKENRICH_API_KEY.trim()}`,
        accept: "application/json"
      }
    },
    { timeoutMs, retries: 1 }
  );
  if (!response.ok) {
    return { ok: false, contacts: [], errorCode: response.errorCode === "http_401" || response.errorCode === "http_403"
      ? "quickenrich_credentials_rejected"
      : (response.errorCode === "http_429" ? "quickenrich_rate_limited" : `quickenrich_${response.errorCode || "unavailable"}`) };
  }
  const data = response.data && typeof response.data === "object" ? response.data : {};
  const rows = extractRows(data);
  const contacts = [];
  for (const row of rows) {
    const contact = mapQuickEnrichContact(row, { companyUrl: website, now });
    if (contact && contact.email) contacts.push(contact);
    if (contacts.length >= Math.max(1, Math.min(20, Number(limit) || 5))) break;
  }
  // Prefer decision-maker titles.
  const seniority = /(founder|chief|ceo|owner|president|managing director|head of|director|vp|partner|general manager)/i;
  contacts.sort((a, b) => Number(seniority.test(b.title || "")) - Number(seniority.test(a.title || "")) || a.email.length - b.email.length);
  return {
    ok: true,
    contacts,
    creditsUsed: Number(data?.meta?.credits_used ?? 0),
    remainingCredits: data?.meta?.remaining_credits ?? null
  };
}

/** Enrich one known person at a company. Never throws. */
export async function enrichQuickEnrichPerson({
  companyUrl, firstName, lastName, linkedinUrl = null, env = {}, fetchImpl = fetch,
  timeoutMs = 15000, now = new Date()
} = {}) {
  if (!quickenrichConfigured(env)) return { ok: false, contact: null, errorCode: "not_configured" };
  const params = new URLSearchParams();
  const website = normalizeHttpUrl(companyUrl);
  const linkedin = normalizeHttpUrl(linkedinUrl);
  if (linkedin) params.set("linkedin_url", linkedin);
  if (website) params.set("company_url", website);
  if (firstName) params.set("first_name", cleanString(firstName, 80) || "");
  if (lastName) params.set("last_name", cleanString(lastName, 80) || "");
  if (![params.get("linkedin_url"), params.get("company_url"), params.get("first_name")].some(Boolean)) {
    return { ok: false, contact: null, errorCode: "missing_search_input" };
  }
  const response = await fetchJson(
    fetchImpl,
    `${quickenrichBaseUrl(env)}/api/employees/search?${params.toString()}`,
    {
      method: "GET",
      headers: {
        authorization: `Bearer ${env.QUICKENRICH_API_KEY.trim()}`,
        accept: "application/json"
      }
    },
    { timeoutMs, retries: 1 }
  );
  if (!response.ok) {
    return { ok: false, contact: null, errorCode: response.errorCode === "http_401" || response.errorCode === "http_403"
      ? "quickenrich_credentials_rejected"
      : `quickenrich_${response.errorCode || "unavailable"}` };
  }
  const data = response.data && typeof response.data === "object" ? response.data : {};
  const row = data.data && typeof data.data === "object" && !Array.isArray(data.data) ? data.data : null;
  if (!row) return { ok: true, contact: null, creditsUsed: 0 };
  const contact = mapQuickEnrichContact(row, { companyUrl: website, now });
  return {
    ok: true,
    contact: contact && contact.email ? contact : null,
    creditsUsed: Number(data?.meta?.credits_used ?? 0),
    remainingCredits: data?.meta?.remaining_credits ?? null
  };
}

export default {
  QUICKENRICH_SOURCE,
  DEFAULT_TARGET_TITLES,
  quickenrichConfigured,
  quickenrichBaseUrl,
  mapQuickEnrichContact,
  searchQuickEnrichContacts,
  enrichQuickEnrichPerson
};
