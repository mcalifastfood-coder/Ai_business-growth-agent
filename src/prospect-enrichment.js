/**
 * Decision-maker and verified business email enrichment from the company's
 * own public website. No email or name is ever invented: every value must be
 * published on an official page and every email must pass syntax, disposable
 * domain and MX verification. Every result keeps its source page URL.
 */
import { verifyEmail, isValidSyntax, normalizeEmail } from "./email-address-verification.js";
import { isRoleBasedEmail } from "./email-verification.js";
import { DISCOVERY_USER_AGENT, findContactPage } from "./discovery-sources.js";

const MAX_HTML_BYTES = 200000;
const MAX_PAGES = 4;
const PAGE_TIMEOUT_MS = 5000;

const TITLE_PATTERN = "co[-\\s]?founder|founder|chief executive officer|ceo|managing director|owner|president|head of [A-Za-z& ]{2,30}|director of [A-Za-z& ]{2,30}|sales director|marketing director|growth director|business development director|partner|general manager";
const NAME_PATTERN = "[A-Z][a-zA-Z'.-]+(?:\\s+[A-Z][a-zA-Z'.-]+){1,3}";
const TITLE_PRIORITY = [
  /co[-\s]?founder|founder/i,
  /chief executive officer|\bceo\b/i,
  /managing director|\bowner\b|\bpresident\b/i,
  /head of|director|partner|general manager/i
];
const NAME_BLOCKLIST = /\b(inc|llc|ltd|limited|corp|corporation|company|group|holdings|university|school|contact us|about us|our team|privacy policy|terms of service|all rights reserved)\b/i;
const NAME_STOPWORDS = /\b(chief|technology|officer|currently|founder|co-?founder|ceo|owner|director|manager|head|president|partner|sales|marketing|executive|leadership|team|about|contact|privacy|policy|terms|our|the|services|solutions)\b/i;
const ORG_NAME_STOPWORDS = /\b(air|airline|airlines|airways|aviation|group|inc|llc|ltd|corp|corporation|company|holdings|ventures|capital|partners|bank|university|school|institute|foundation|agency|council|association|society|ministry|department|media|news|press|studio|studios|lab|labs|technologies|systems|energy|motors|portugal|spain|france|germany|italy|japan|china|india|brazil|canada|mexico|australia|netherlands|belgium|sweden|norway|denmark|finland|ireland|poland|austria|switzerland|singapore|korea|taiwan|israel|turkey|russia|ukraine|africa|europe|asia|america)\b/i;
const EMAIL_NOISE = /(?:example\.(?:com|org|net)|sentry\.|wixpress\.|domain\.com|email\.com|yourdomain|@.*\.[a-z]{2,}\.(?:png|jpe?g|gif|webp|svg)$)/i;

function stripHtml(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/<[^>]+>/g, "\n")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

function decodeEntities(value) {
  return String(value || "")
    .replace(/&amp;/gi, "&")
    .replace(/&#64;|&#x40;/gi, "@")
    .replace(/&#46;|&#x2e;/gi, ".")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"');
}

export function extractPublishedEmails(html) {
  const found = new Map();
  if (typeof html !== "string" || !html) return [];
  const source = decodeEntities(html);
  const add = (raw, kind) => {
    if (typeof raw !== "string") return;
    let value = raw.trim();
    if (/^mailto:/i.test(value)) value = value.slice(7);
    try { value = decodeURIComponent(value); } catch { /* keep raw */ }
    value = value.split(/[?#]/)[0].trim().toLowerCase();
    if (!isValidSyntax(value)) return;
    if (EMAIL_NOISE.test(value)) return;
    const existing = found.get(value);
    if (!existing || (existing.kind !== "mailto" && kind === "mailto")) found.set(value, { email: value, kind });
  };
  const mailto = /mailto:([^"'<>?\s]+)/gi;
  let match;
  while ((match = mailto.exec(source)) !== null) add(match[1], "mailto");
  const plain = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
  while ((match = plain.exec(source)) !== null) add(match[0], "text");
  return [...found.values()].sort((a, b) => {
    const aRole = isRoleBasedEmail(a.email) ? 1 : 0;
    const bRole = isRoleBasedEmail(b.email) ? 1 : 0;
    if (aRole !== bRole) return aRole - bRole; // person emails first
    const aMailto = a.kind === "mailto" ? 0 : 1;
    const bMailto = b.kind === "mailto" ? 0 : 1;
    if (aMailto !== bMailto) return aMailto - bMailto;
    return a.email.localeCompare(b.email);
  });
}

function cleanName(raw) {
  if (typeof raw !== "string") return null;
  const name = raw.replace(/\s+/g, " ").trim();
  if (name.length < 4 || name.length > 80) return null;
  if (NAME_BLOCKLIST.test(name) || NAME_STOPWORDS.test(name) || ORG_NAME_STOPWORDS.test(name)) return null;
  const words = name.split(" ");
  if (words.length < 2 || words.length > 4) return null;
  if (!words.every((word) => /^[A-Z][a-zA-Z'.-]+$/.test(word))) return null;
  // Acronyms such as "TAP" or "IBM" are organization names, not people.
  if (words.some((word) => /^[A-Z]{2,}$/.test(word))) return null;
  return name;
}

function cleanTitle(raw) {
  if (typeof raw !== "string") return null;
  const title = raw.replace(/\s+/g, " ").trim();
  if (title.length < 2 || title.length > 80) return null;
  return title.replace(/\b([a-z])/g, (letter) => letter.toUpperCase());
}

/** Extract publicly listed decision-makers (name + role) from HTML text. */
export function extractDecisionMakers(html) {
  const text = stripHtml(html);
  if (!text) return [];
  const lines = text.split("\n").map((line) => line.replace(/\s+/g, " ").trim()).filter((line) => line.length > 1);
  const found = new Map();
  const consider = (name, title) => {
    const cleanN = cleanName(name);
    const cleanT = cleanTitle(title);
    if (!cleanN || !cleanT) return;
    if (!new RegExp(`^(?:${TITLE_PATTERN})$`, "i").test(cleanT.split(/[,|–—-]/)[0].trim())) return;
    const key = cleanN.toLowerCase();
    const priority = TITLE_PRIORITY.findIndex((pattern) => pattern.test(cleanT));
    const entry = { name: cleanN, title: cleanT, priority: priority === -1 ? TITLE_PRIORITY.length : priority };
    const existing = found.get(key);
    if (!existing || entry.priority < existing.priority) found.set(key, entry);
  };
  const forward = new RegExp(`(${NAME_PATTERN})\\s*(?:[,|•·–—-]|\\s){1,4}(${TITLE_PATTERN})\\b`, "i");
  const reverse = new RegExp(`(${TITLE_PATTERN})\\s*(?:[,|•·–—-]|\\s){1,4}(${NAME_PATTERN})\\b`, "i");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let match = forward.exec(line);
    if (match) consider(match[1], match[2]);
    match = reverse.exec(line);
    if (match) consider(match[2], match[1]);
    if (!match && !forward.test(line)) {
      const titleOnly = new RegExp(`^(?:${TITLE_PATTERN})$`, "i").exec(line.replace(/[,|–—-].*$/, "").trim());
      if (titleOnly) {
        const prev = lines[i - 1];
        const next = lines[i + 1];
        if (prev) consider(prev, line);
        if (next) consider(next, line);
      }
    }
  }
  return [...found.values()].sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name)).map(({ priority, ...rest }) => rest);
}

function sameSite(website, url) {
  try {
    const siteHost = new URL(website).hostname.replace(/^www\./i, "").toLowerCase();
    const host = new URL(url).hostname.replace(/^www\./i, "").toLowerCase();
    return host === siteHost || host.endsWith(`.${siteHost}`);
  } catch {
    return false;
  }
}

async function fetchPage(fetchImpl, url, timeoutMs = PAGE_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      method: "GET",
      redirect: "follow",
      headers: { accept: "text/html,application/xhtml+xml", "user-agent": DISCOVERY_USER_AGENT },
      signal: controller.signal
    });
    if (!response?.ok) return null;
    const contentType = String(response.headers?.get?.("content-type") ?? "").toLowerCase();
    if (contentType && !contentType.includes("text/html")) return null;
    const declared = Number(response.headers?.get?.("content-length") ?? "0");
    if (Number.isFinite(declared) && declared > MAX_HTML_BYTES) return null;
    const html = await response.text();
    if (typeof html !== "string") return null;
    return { html: html.slice(0, MAX_HTML_BYTES), finalUrl: response.url || url };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function candidatePages(website, contactPageUrl, html) {
  const urls = new Set();
  const add = (value) => {
    if (typeof value !== "string" || !sameSite(website, value)) return;
    try {
      const parsed = new URL(value);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return;
      urls.add(parsed.toString().slice(0, 2048));
    } catch { /* ignore */ }
  };
  add(website);
  add(contactPageUrl);
  if (typeof html === "string") {
    const href = /href\s*=\s*["']([^"'#]+)["']/gi;
    const relevant = /(?:about|team|leadership|people|management|who-we-are|our-story|company)/i;
    let match;
    while ((match = href.exec(html)) !== null) {
      let resolved;
      try { resolved = new URL(match[1], website).toString(); } catch { continue; }
      if (relevant.test(new URL(resolved).pathname)) add(resolved);
      if (urls.size >= MAX_PAGES) break;
    }
  }
  return [...urls].slice(0, MAX_PAGES);
}

/**
 * Enrich one company from its own public website: published emails (MX verified)
 * and publicly listed decision-makers (name + title). Never throws.
 */
export async function enrichProspectFromWebsite({
  website,
  sourceUrl = null,
  contactPageUrl = null,
  publishedEmail = null,
  contactName = null,
  jobTitle = null,
  fetchImpl = fetch,
  verifyEmailImpl = verifyEmail,
  findContactPageImpl = findContactPage,
  maxPages = MAX_PAGES,
  timeoutMs = PAGE_TIMEOUT_MS,
  now = new Date()
} = {}) {
  const empty = {
    enriched: false,
    website,
    generatedAt: now.toISOString(),
    pagesFetched: [],
    publishedEmails: [],
    businessEmail: null,
    decisionMaker: contactName ? { name: contactName, title: jobTitle ?? null, sourceUrl } : null,
    existingEmailVerified: false,
    reasons: []
  };
  if (typeof website !== "string") {
    empty.reasons.push("missing_website");
    return empty;
  }

  const first = await fetchPage(fetchImpl, website, timeoutMs);
  if (!first) {
    empty.reasons.push("website_unreachable");
    if (publishedEmail) {
      try {
        const check = await verifyEmailImpl(publishedEmail);
        empty.existingEmailVerified = Boolean(check?.verified);
        if (check?.verified) empty.businessEmail = { email: publishedEmail, mxVerified: true, sourceUrl };
      } catch { /* ignore */ }
    }
    return empty;
  }

  let yieldedContactPage = contactPageUrl;
  if (!yieldedContactPage && typeof findContactPageImpl === "function") {
    try { yieldedContactPage = await findContactPageImpl(website, { fetchImpl, timeoutMs }); } catch { yieldedContactPage = null; }
  }
  const pages = candidatePages(website, yieldedContactPage, first.html).slice(0, Math.max(1, maxPages));
  if (!pages.includes(website)) pages.unshift(website);

  const pageHtml = new Map();
  pageHtml.set(website, first);
  for (const pageUrl of pages) {
    if (pageHtml.has(pageUrl)) continue;
    const fetched = await fetchPage(fetchImpl, pageUrl, timeoutMs);
    if (fetched) pageHtml.set(pageUrl, fetched);
  }

  const emailCandidates = new Map();
  const decisionCandidates = [];
  for (const [pageUrl, page] of pageHtml.entries()) {
    for (const item of extractPublishedEmails(page.html)) {
      const existing = emailCandidates.get(item.email);
      if (!existing || (existing.kind !== "mailto" && item.kind === "mailto")) {
        emailCandidates.set(item.email, { ...item, sourceUrl: page.finalUrl || pageUrl });
      }
    }
    for (const person of extractDecisionMakers(page.html)) {
      decisionCandidates.push({ ...person, sourceUrl: page.finalUrl || pageUrl });
    }
  }

  if (publishedEmail && isValidSyntax(publishedEmail) && !emailCandidates.has(publishedEmail)) {
    emailCandidates.set(publishedEmail, { email: publishedEmail, kind: "published", sourceUrl });
  }

  const seenPeople = new Set();
  const decisionMaker = decisionCandidates.find((person) => {
    const key = person.name.toLowerCase();
    if (seenPeople.has(key)) return false;
    seenPeople.add(key);
    return true;
  }) ?? (contactName ? { name: contactName, title: jobTitle ?? null, sourceUrl } : null);
  const nameTokens = decisionMaker?.name
    ? decisionMaker.name.toLowerCase().split(/\s+/).filter((token) => token.length >= 2)
    : [];

  const verifiedEmails = [];
  const cache = new Map();
  for (const candidate of emailCandidates.values()) {
    let check = cache.get(candidate.email);
    if (!check) {
      try { check = await verifyEmailImpl(candidate.email); }
      catch { check = { verified: false, syntaxValid: false, mx: { ok: false }, reasons: ["verification_error"] }; }
      cache.set(candidate.email, check);
    }
    if (check?.verified) {
      const local = candidate.email.split("@")[0] || "";
      const matchesDecisionMaker = nameTokens.some((token) => local.includes(token));
      verifiedEmails.push({
        email: candidate.email,
        sourceUrl: candidate.sourceUrl,
        domainMatchesWebsite: sameSite(website, `https://${candidate.email.split("@")[1]}`),
        matchesDecisionMaker,
        mxVerified: true,
        reasons: check.reasons ?? []
      });
    }
  }
  verifiedEmails.sort((a, b) =>
    Number(b.matchesDecisionMaker) - Number(a.matchesDecisionMaker) ||
    Number(b.domainMatchesWebsite) - Number(a.domainMatchesWebsite) ||
    a.email.length - b.email.length || a.email.localeCompare(b.email));

  const existingCheck = publishedEmail && cache.has(publishedEmail) ? cache.get(publishedEmail) : null;
  const result = {
    enriched: Boolean(decisionCandidates.length > 0 || verifiedEmails.length > 0),
    website,
    generatedAt: now.toISOString(),
    pagesFetched: [...pageHtml.keys()],
    publishedEmails: verifiedEmails.slice(0, 10),
    businessEmail: verifiedEmails[0] ? { email: verifiedEmails[0].email, mxVerified: true, sourceUrl: verifiedEmails[0].sourceUrl, domainMatchesWebsite: verifiedEmails[0].domainMatchesWebsite } : null,
    decisionMaker: decisionMaker ? { name: decisionMaker.name, title: decisionMaker.title, sourceUrl: decisionMaker.sourceUrl ?? null } : null,
    existingEmailVerified: Boolean(existingCheck?.verified),
    reasons: []
  };
  if (!result.enriched) result.reasons.push("no_published_contact_found");
  if (!result.businessEmail) result.reasons.push("no_mx_verified_published_email");
  return result;
}

const SERVICE_PHRASE_PATTERN = /\b(crm automation|lead[- ]?gen(?:eration)? (?:websites?|services?)|lead generation|outbound automation|sales automation|marketing automation|website design|seo services?|conversion funnels?|growth (?:consulting|marketing))\b/i;

/** Extract a short, publicly stated service phrase from a company website. */
export function extractCompanyServicePhrase(html) {
  if (typeof html !== "string" || !html) return null;
  const text = stripHtml(html);
  if (!text) return null;
  const sentences = text.split(/[.!?]\s+/);
  for (const raw of sentences) {
    const sentence = raw.replace(/\s+/g, " ").trim();
    if (sentence.length < 8 || sentence.length > 200) continue;
    if (SERVICE_PHRASE_PATTERN.test(sentence)) return sentence;
  }
  return null;
}

/** True when an email address is literally published on the given HTML page. */
export function emailPublishedOnWebsite(email, html) {
  if (typeof email !== "string" || !email.trim() || typeof html !== "string" || !html) return false;
  const normalized = email.trim().toLowerCase();
  try {
    return extractPublishedEmails(html).some((item) => item.email === normalized);
  } catch {
    return false;
  }
}

export function publicEnrichment(enrichment) {
  if (!enrichment || typeof enrichment !== "object") return null;
  return {
    enriched: Boolean(enrichment.enriched),
    pagesFetched: Array.isArray(enrichment.pagesFetched) ? enrichment.pagesFetched.slice(0, 6) : [],
    businessEmail: enrichment.businessEmail ?? null,
    decisionMaker: enrichment.decisionMaker ?? null,
    publishedEmails: Array.isArray(enrichment.publishedEmails) ? enrichment.publishedEmails.slice(0, 5) : [],
    generatedAt: enrichment.generatedAt ?? null,
    reasons: Array.isArray(enrichment.reasons) ? enrichment.reasons : []
  };
}
