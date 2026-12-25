import { isHttpUrl, isIsoTimestamp, newId, normalizeEmail, utcMonth } from "./http.js";
import { isValidSyntax, verifyEmail } from "./email-address-verification.js";
import { scoreProspect } from "./lead-scoring.js";
import { scoreLead, isNicheMatch, isPersonalEmailDomain, isCompanyDomain, isExcludedActivity } from "./lead-qualification.js";
import { consumeUsage, getUsageMap, listSuppressedEmails } from "./store.js";
import { quotasForPlan } from "./plan-catalog.js";
import { resolveEffectivePlan } from "./entitlements.js";
import { recordAudit } from "./audit.js";
import { enrichProspectFromWebsite, publicEnrichment } from "./prospect-enrichment.js";
import {
  verifyEmailWithProviders, normalizeEmailStatus, isRoleBasedEmail, publicVerification
} from "./email-verification.js";
import { enrichWithProviders } from "./provider-enrichment.js";
import {
  DISCOVERY_PROVIDER_IDS, configuredDiscoveryProviderIds, searchCompaniesFromDataProviders,
  dataProviderStatus, zerobounceConfigured, quickenrichConfigured, serperConfigured,
  googlePlacesConfigured, apifyConfigured
} from "./data-providers/index.js";
import {
  DiscoverySourceError, MAX_DISCOVERY_LIMIT, WIKIDATA_SOURCE,
  discoverySourcesStatus, fetchWikidataCompanies, findContactPage,
  resolveDiscoveryCountry, verifyLeiWithGleif
} from "./discovery-sources.js";

export {
  DiscoverySourceError, MAX_DISCOVERY_LIMIT, discoverySourcesStatus,
  resolveDiscoveryCountry, verifyLeiWithGleif, findContactPage
};

const ALLOWED_COUNTRIES = new Set(["USA", "United States", "UK", "United Kingdom", "Canada", "Australia", "AU", "CA", "GB", "US"]);
const MAX_RECORDS = 200;
const MAX_TEXT = 300;
const EMAIL_RE = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;
const LAWFUL_BASIS = "Publicly published business contact data; research only, contact not yet permitted";

function clean(value, field, index) {
  if (typeof value !== "string") throw new TypeError(`Record ${index}: ${field} must be a string`);
  const v = value.trim();
  if (!v || v.length > MAX_TEXT) throw new TypeError(`Record ${index}: ${field} must be non-empty and at most ${MAX_TEXT} characters`);
  return v;
}

function cleanOptional(value, field, index) {
  if (value == null) return null;
  if (typeof value !== "string") throw new TypeError(`Record ${index}: ${field} must be a string or null`);
  const v = value.trim();
  if (!v) return null;
  if (v.length > MAX_TEXT) throw new TypeError(`Record ${index}: ${field} must be at most ${MAX_TEXT} characters`);
  return v;
}

function validUrl(value, field, index) {
  const raw = clean(value, field, index);
  let parsed;
  try { parsed = new URL(raw); } catch { throw new TypeError(`Record ${index}: ${field} must be a valid HTTP(S) URL`); }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new TypeError(`Record ${index}: ${field} must use HTTP or HTTPS`);
  return parsed.toString();
}

function validDate(value, field, index) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) throw new TypeError(`Record ${index}: ${field} must be a valid ISO timestamp`);
  return new Date(value).toISOString();
}

/**
 * Validate discovered prospect records. Does not invent data; requires source + verification date.
 */
export function validateDiscoveredProspects(records) {
  if (!Array.isArray(records)) throw new TypeError("records must be an array");
  if (records.length > MAX_RECORDS) throw new RangeError(`discovery batches are limited to ${MAX_RECORDS} records`);

  const seen = new Set();
  return records.map((record, index) => {
    if (!record || typeof record !== "object" || Array.isArray(record)) throw new TypeError(`Record ${index}: must be an object`);

    const companyName = clean(record.companyName || record.company, "companyName", index);
    const website = validUrl(record.website, "website", index);
    const country = clean(record.country, "country", index);
    if (!ALLOWED_COUNTRIES.has(country)) throw new TypeError(`Record ${index}: country must be USA, UK, Canada, or Australia`);

    const industry = cleanOptional(record.industry, "industry", index);
    const contactName = cleanOptional(record.contactName, "contactName", index);
    const jobTitle = cleanOptional(record.jobTitle, "jobTitle", index);
    const businessEmail = record.businessEmail || record.contactEmail;
    const email = typeof businessEmail === "string" ? businessEmail.trim().toLowerCase() : null;
    if (email && !EMAIL_RE.test(email)) throw new TypeError(`Record ${index}: businessEmail must be a valid email address`);

    const source = clean(record.source, "source", index);
    const sourceUrl = validUrl(record.sourceUrl, "sourceUrl", index);
    const collectedAt = validDate(record.collectedAt || record.verificationDate || new Date().toISOString(), "collectedAt", index);
    const lawfulBasis = clean(record.lawfulBasis || "legitimate_interest", "lawfulBasis", index);
    const contactPermitted = typeof record.contactPermitted === "boolean" ? record.contactPermitted : false;

    const dedupeKey = email || `${companyName}|${website}`;
    if (seen.has(dedupeKey)) throw new TypeError(`Record ${index}: duplicate prospect in this batch`);
    seen.add(dedupeKey);

    return Object.freeze({
      companyName,
      website,
      country,
      industry,
      contactName,
      jobTitle,
      businessEmail: email,
      source,
      sourceUrl,
      collectedAt,
      lawfulBasis,
      contactPermitted,
      outreachAuthorized: false,
      reviewRequired: true
    });
  });
}

export function isAllowedDiscoveryCountry(country) {
  return ALLOWED_COUNTRIES.has(String(country || "").trim());
}

function companyKeyFor(companyName, website) {
  const name = typeof companyName === "string" ? companyName.trim().toLowerCase() : "";
  let site = "";
  try { site = website ? new URL(website).hostname.replace(/^www\./i, "").toLowerCase() : ""; } catch { site = ""; }
  return `${name}|${site}`;
}

function websiteDomain(website) {
  try { return website ? new URL(website).hostname.replace(/^www\./i, "").toLowerCase() : null; } catch { return null; }
}

function safeEnrichmentForStorage(raw) {
  if (!raw || typeof raw !== "object") return null;
  const base = publicEnrichment(raw);
  if (!base) return null;
  return {
    ...base,
    contacts: Array.isArray(raw.contacts) ? raw.contacts.slice(0, 5).map((c) => ({
      name: c.name ?? null, title: c.title ?? null, email: c.email ?? null,
      linkedinUrl: c.linkedinUrl ?? null, source: c.source ?? null, sourceUrl: c.sourceUrl ?? null,
      sourceRecordId: c.sourceRecordId ?? null, collectedAt: c.collectedAt ?? null,
      domainMatchesWebsite: Boolean(c.domainMatchesWebsite), matchedBy: c.matchedBy ?? null
    })) : [],
    companySize: raw.companySize ?? null,
    industry: raw.industry ?? null,
    providerEvidence: Array.isArray(raw.providerEvidence) ? raw.providerEvidence.slice(0, 8) : [],
    buyingSignals: Array.isArray(raw.buyingSignals) ? raw.buyingSignals.slice(0, 5) : []
  };
}

/**
 * Evaluate discovered candidates through provenance validation, email
 * verification, suppression and duplicate checks, optional GLEIF LEI
 * verification, enrichment and lead qualification.
 *
 * Legacy mode (default): preserves the original strict published-email flow
 * where `verifyEmailImpl` decides acceptance.
 * Provider mode (`allowEmailDiscovery` / `providerMode`): enrichment may find
 * a contact email; acceptance requires ZeroBounce status "valid"; email
 * validity and buying intent are scored separately with scoreLead().
 */
export async function evaluateDiscoveredCandidates(candidates, {
  existingEmails = new Set(),
  existingCompanies = new Set(),
  suppressedEmails = new Set(),
  verifyEmailImpl = verifyEmail,
  verifyLeiImpl = (lei) => verifyLeiWithGleif(lei),
  findContactPageImpl = findContactPage,
  enrichImpl = null,
  buyingSignalsImpl = null,
  fetchImpl = null,
  maxContactPages = 5,
  maxEnrichments = 5,
  maxSignalLookups = 5,
  maxAccepted = MAX_DISCOVERY_LIMIT,
  allowEmailDiscovery = false,
  providerMode = false,
  industryFilter = null,
  now = new Date()
} = {}) {
  const verifiedAt = now.toISOString();
  const seenEmails = new Set();
  const seenCompanies = new Set();
  const emailCache = new Map();
  const results = [];
  let accepted = 0;
  let contactPageLookups = 0;
  let enrichmentCount = 0;
  let signalLookups = 0;

  const getVerification = async (address) => {
    if (emailCache.has(address)) return emailCache.get(address);
    let check;
    try { check = await verifyEmailImpl(address); }
    catch { check = { verified: false, syntaxValid: true, status: "unknown", disposable: false, mx: { ok: false, reason: "verification_error" }, reasons: ["verification_error"] }; }
    emailCache.set(address, check);
    return check;
  };

  for (const candidate of Array.isArray(candidates) ? candidates : []) {
    const source = typeof candidate?.source === "string" && candidate.source.trim() ? candidate.source.trim().slice(0, 200) : null;
    const sourceUrl = isHttpUrl(candidate?.sourceUrl) ? new URL(candidate.sourceUrl).toString().slice(0, 2048) : null;
    const website = isHttpUrl(candidate?.website) ? new URL(candidate.website).toString().slice(0, 2048) : null;
    const companyName = typeof candidate?.companyName === "string" && candidate.companyName.trim()
      ? candidate.companyName.trim().slice(0, 200) : null;
    const rawEmail = candidate?.publishedEmail ?? candidate?.businessEmail ?? candidate?.email ?? null;
    const initialEmail = normalizeEmail(rawEmail);
    const collectedAt = isIsoTimestamp(candidate?.collectedAt) ? new Date(candidate.collectedAt).toISOString() : verifiedAt;
    const companyKey = companyKeyFor(companyName, website);
    const domain = websiteDomain(website);

    const record = {
      companyName,
      contactName: typeof candidate?.contactName === "string" && candidate.contactName.trim() ? candidate.contactName.trim().slice(0, 120) : null,
      jobTitle: typeof candidate?.jobTitle === "string" && candidate.jobTitle.trim() ? candidate.jobTitle.trim().slice(0, 120) : null,
      website,
      contactPageUrl: null,
      publishedEmail: initialEmail && isValidSyntax(initialEmail) ? initialEmail : null,
      businessEmail: null,
      country: typeof candidate?.country === "string" && candidate.country.trim() ? candidate.country.trim().slice(0, 120) : null,
      industry: typeof candidate?.industry === "string" && candidate.industry.trim() ? candidate.industry.trim().slice(0, 120) : null,
      source,
      sourceId: typeof candidate?.sourceId === "string" ? candidate.sourceId.slice(0, 80) : null,
      sourceUrl,
      sourceLicense: typeof candidate?.sourceLicense === "string" ? candidate.sourceLicense.trim().slice(0, 80) : null,
      sourceProvider: typeof candidate?.sourceId === "string" ? candidate.sourceId.slice(0, 80) : null,
      sourceRecordId: candidate?.sourceRecordId !== undefined && candidate?.sourceRecordId !== null ? String(candidate.sourceRecordId).slice(0, 200) : null,
      provenance: Array.isArray(candidate?.provenance) ? candidate.provenance.slice(0, 6) : null,
      collectedAt,
      verifiedAt,
      gleifLei: typeof candidate?.lei === "string" && /^[A-Z0-9]{20}$/.test(candidate.lei) ? candidate.lei : null,
      gleifVerified: false,
      emailVerified: false,
      emailVerificationStatus: null,
      emailVerification: null,
      enrichment: null,
      companySize: typeof candidate?.companySize === "string" ? candidate.companySize.slice(0, 40) : null,
      buyingSignals: [],
      buyingIntentScore: null,
      leadQualification: null,
      score: null,
      scoreBand: null,
      scoreFactors: null,
      status: "rejected",
      rejectionReason: null,
      dedupeKey: companyKey || "unknown"
    };

    const reject = (reason) => {
      record.status = "rejected";
      record.rejectionReason = reason;
      results.push(record);
    };

    if (!companyName) { reject("missing_company_name"); continue; }
    if (!website) { reject("missing_or_invalid_website"); continue; }
    if (!source) { reject("missing_source"); continue; }
    if (!sourceUrl) { reject("missing_source_url"); continue; }
    if (!isIsoTimestamp(candidate?.collectedAt) && candidate?.collectedAt !== undefined) { reject("invalid_collected_at"); continue; }

    const hasPublishedEmail = typeof rawEmail === "string" && rawEmail.trim().length > 0;
    if (hasPublishedEmail && !isValidSyntax(initialEmail)) { reject("invalid_email_syntax"); continue; }
    if (!hasPublishedEmail && !allowEmailDiscovery) { reject("no_published_email"); continue; }

    const emailForDedupe = initialEmail && isValidSyntax(initialEmail) ? initialEmail : null;
    if (emailForDedupe) {
      record.dedupeKey = emailForDedupe;
      if (seenEmails.has(emailForDedupe)) { reject("duplicate_in_batch"); continue; }
      seenEmails.add(emailForDedupe);
    } else {
      // No email yet: dedupe by company and website domain.
      if (seenCompanies.has(companyKey)) { reject("duplicate_in_batch"); continue; }
      if (domain && existingCompanies.has(domain)) { reject("duplicate_existing"); continue; }
      if (existingCompanies.has(companyKey)) { reject("duplicate_existing"); continue; }
    }
    seenCompanies.add(companyKey);
    if (emailForDedupe && suppressedEmails.has(emailForDedupe)) { reject("contact_suppressed"); continue; }
    if (emailForDedupe && existingEmails.has(emailForDedupe)) { reject("duplicate_existing"); continue; }

    // ---- Legacy flow: verify published email first ----
    if (!allowEmailDiscovery && !providerMode) {
      const emailResult = await getVerification(record.publishedEmail);
      // MX-only verification (the legacy verifyEmail) is stored as "unknown",
      // never as "valid": only an independent mailbox check can mark valid.
      const legacyStatus = emailResult?.status
        ? normalizeEmailStatus(emailResult.status)
        : (emailResult?.verified ? "unknown" : (emailResult?.disposable ? "risky" : "invalid"));
      record.emailVerification = {
        verified: Boolean(emailResult?.verified),
        status: legacyStatus,
        mxOk: Boolean(emailResult?.mx?.ok),
        disposable: Boolean(emailResult?.disposable),
        reasons: Array.isArray(emailResult?.reasons) ? emailResult.reasons.slice(0, 10) : []
      };
      record.emailVerificationStatus = legacyStatus;
      if (!emailResult?.verified) {
        const reasons = record.emailVerification.reasons.filter((reason) => reason !== "verified");
        reject(`email_not_verified:${reasons.join(",") || "unknown"}`);
        continue;
      }
      record.emailVerified = true;

      // Niche qualification gate (B2B marketing/consulting agencies only).
      const legacyNicheText = [record.industry, industryFilter].filter(Boolean).join("; ");
      if (isExcludedActivity(legacyNicheText, record.website)) { reject("excluded_activity"); continue; }
      if (!isNicheMatch(legacyNicheText)) { reject("niche_mismatch"); continue; }
      if (isPersonalEmailDomain(record.publishedEmail)) { reject("personal_email_domain"); continue; }
      if (!isCompanyDomain(record.website, record.publishedEmail)) { reject("company_domain_mismatch"); continue; }

      if (record.gleifLei) {
        try {
          const gleif = await verifyLeiImpl(record.gleifLei);
          record.gleifVerified = Boolean(gleif?.verified);
        } catch { record.gleifVerified = false; }
      }

      if (typeof findContactPageImpl === "function" && contactPageLookups < maxContactPages) {
        contactPageLookups += 1;
        try {
          const contactPage = await findContactPageImpl(website);
          if (isHttpUrl(contactPage)) record.contactPageUrl = new URL(contactPage).toString().slice(0, 2048);
        } catch { record.contactPageUrl = null; }
      }

      record.businessEmail = record.publishedEmail;
      if (typeof enrichImpl === "function") {
        try {
          const rawEnrichment = await enrichImpl({
            website, sourceUrl: record.sourceUrl, contactPageUrl: record.contactPageUrl,
            publishedEmail: record.publishedEmail, contactName: record.contactName, jobTitle: record.jobTitle,
            companyName: record.companyName, env: undefined, organizationId: undefined,
            existingVerification: emailResult, verifyEmailImpl, findContactPageImpl,
            ...(typeof fetchImpl === "function" ? { fetchImpl } : {})
          });
          record.enrichment = safeEnrichmentForStorage(rawEnrichment);
          const enrichedName = rawEnrichment?.decisionMaker?.name;
          if (typeof enrichedName === "string" && enrichedName.trim() && !record.contactName) {
            record.contactName = enrichedName.trim().slice(0, 120);
            record.jobTitle = typeof rawEnrichment.decisionMaker.title === "string"
              ? rawEnrichment.decisionMaker.title.trim().slice(0, 120) : record.jobTitle;
          }
          const enrichedEmail = normalizeEmail(rawEnrichment?.businessEmail?.email);
          if (enrichedEmail && rawEnrichment.businessEmail.mxVerified === true && isValidSyntax(enrichedEmail)
            && !existingEmails.has(enrichedEmail) && !suppressedEmails.has(enrichedEmail)) {
            record.businessEmail = enrichedEmail;
          }
        } catch { record.enrichment = null; }
      }

      const scored = scoreProspect({
        verifiedBusinessIdentity: record.gleifVerified,
        relevantNeedSignal: false,
        decisionMakerIdentified: Boolean(record.contactName),
        permittedContactChannel: false,
        recentIntentSignal: false
      });
      record.score = scored.score;
      record.scoreBand = scored.band;
      record.scoreFactors = scored.factors;

      if (accepted >= maxAccepted) { reject("run_limit_reached"); continue; }
      record.status = "qualified";
      record.rejectionReason = null;
      accepted += 1;
      results.push(record);
      continue;
    }

    // ---- Provider flow: enrich first, verify with ZeroBounce, score with evidence ----
    if (record.gleifLei) {
      try {
        const gleif = await verifyLeiImpl(record.gleifLei);
        record.gleifVerified = Boolean(gleif?.verified);
      } catch { record.gleifVerified = false; }
    }

    if (typeof findContactPageImpl === "function" && contactPageLookups < maxContactPages) {
      contactPageLookups += 1;
      try {
        const contactPage = await findContactPageImpl(website);
        if (isHttpUrl(contactPage)) record.contactPageUrl = new URL(contactPage).toString().slice(0, 2048);
      } catch { record.contactPageUrl = null; }
    }

    let rawEnrichment = null;
    if (typeof enrichImpl === "function" && (allowEmailDiscovery || enrichmentCount < maxEnrichments)) {
      if (allowEmailDiscovery) enrichmentCount += 1;
      try {
        rawEnrichment = await enrichImpl({
          website, sourceUrl: record.sourceUrl, contactPageUrl: record.contactPageUrl,
          publishedEmail: record.publishedEmail, contactName: record.contactName, jobTitle: record.jobTitle,
          companyName: record.companyName,
          ...(typeof fetchImpl === "function" ? { fetchImpl } : {})
        });
        record.enrichment = safeEnrichmentForStorage(rawEnrichment);
        const enrichedName = rawEnrichment?.decisionMaker?.name;
        if (typeof enrichedName === "string" && enrichedName.trim() && !record.contactName) {
          record.contactName = enrichedName.trim().slice(0, 120);
          record.jobTitle = typeof rawEnrichment.decisionMaker.title === "string" && rawEnrichment.decisionMaker.title.trim()
            ? rawEnrichment.decisionMaker.title.trim().slice(0, 120) : record.jobTitle;
        }
        if (typeof rawEnrichment?.companySize === "string" && rawEnrichment.companySize.trim()) {
          record.companySize = rawEnrichment.companySize.trim().slice(0, 40);
        }
        if (typeof rawEnrichment?.industry === "string" && rawEnrichment.industry.trim() && !record.industry) {
          record.industry = rawEnrichment.industry.trim().slice(0, 120);
        }
      } catch {
        record.enrichment = null;
      }
    }

    // Choose the best email candidate from published record and enrichment evidence.
    const emailCandidates = [];
    if (initialEmail && isValidSyntax(initialEmail)) emailCandidates.push(initialEmail);
    const enrichedBusiness = normalizeEmail(rawEnrichment?.businessEmail?.email ?? null);
    if (enrichedBusiness && isValidSyntax(enrichedBusiness)) emailCandidates.push(enrichedBusiness);
    for (const contact of Array.isArray(rawEnrichment?.contacts) ? rawEnrichment.contacts : []) {
      const contactEmail = normalizeEmail(contact?.email);
      if (contactEmail && isValidSyntax(contactEmail)) emailCandidates.push(contactEmail);
    }
    for (const item of Array.isArray(rawEnrichment?.publishedEmails) ? rawEnrichment.publishedEmails : []) {
      const itemEmail = normalizeEmail(item?.email);
      if (itemEmail && isValidSyntax(itemEmail)) emailCandidates.push(itemEmail);
    }
    const uniqueCandidates = [...new Set(emailCandidates)];
    const decisionTokens = String(record.contactName || "").toLowerCase().split(/\s+/).map((t) => t.replace(/[^a-z]/g, "")).filter((t) => t.length >= 2);
    const bestEmail = uniqueCandidates.map((email) => {
      const local = email.split("@")[0];
      const matchesName = decisionTokens.some((token) => local.includes(token));
      const siteDomain = websiteDomain(website);
      const emailDomain = email.split("@")[1] || "";
      const matchesDomain = Boolean(siteDomain && (emailDomain === siteDomain || emailDomain.endsWith(`.${siteDomain}`)));
      const role = isRoleBasedEmail(email);
      return { email, role, matchesName, matchesDomain, score: (matchesName ? 4 : 0) + (matchesDomain ? 2 : 0) + (role ? 0 : 3) };
    }).sort((a, b) => b.score - a.score || a.email.length - b.email.length)[0]?.email ?? null;

    if (!bestEmail) {
      record.contactPageUrl = record.contactPageUrl ?? null;
      reject("no_published_email");
      continue;
    }
    if (bestEmail !== emailForDedupe) {
      if (seenEmails.has(bestEmail)) { reject("duplicate_in_batch"); continue; }
      if (suppressedEmails.has(bestEmail)) { reject("contact_suppressed"); continue; }
      if (existingEmails.has(bestEmail)) { reject("duplicate_existing"); continue; }
      seenEmails.add(bestEmail);
    }
    record.dedupeKey = bestEmail;
    record.businessEmail = bestEmail;

    const emailResult = await getVerification(bestEmail);
    const status = normalizeEmailStatus(emailResult?.status ?? (emailResult?.verified ? "valid" : (emailResult?.disposable ? "risky" : (emailResult?.syntaxValid === false ? "invalid" : "unknown"))));
    record.emailVerificationStatus = status;
    record.emailVerification = {
      verified: Boolean(emailResult?.verified),
      status,
      mxOk: Boolean(emailResult?.mx?.ok),
      disposable: Boolean(emailResult?.disposable),
      provider: emailResult?.provider ?? "local",
      providerVerified: Boolean(emailResult?.providerVerified),
      roleBased: isRoleBasedEmail(bestEmail),
      validationLevel: emailResult?.validationLevel ?? "syntax",
      rawStatus: emailResult?.rawStatus ?? null,
      subStatus: emailResult?.subStatus ?? null,
      reasons: Array.isArray(emailResult?.reasons) ? emailResult.reasons.slice(0, 10) : [],
      public: publicVerification(emailResult)
    };
    if (providerMode) {
      if (status !== "valid") {
        const reasons = record.emailVerification.reasons.filter((reason) => reason !== "verified");
        record.rejectionReasonStatus = status;
        reject(`email_${status}${reasons.length ? ":" + reasons.slice(0, 2).join(",") : ""}`);
        continue;
      }
    } else if (!emailResult?.verified) {
      const reasons = record.emailVerification.reasons.filter((reason) => reason !== "verified");
      reject(`email_not_verified:${reasons.join(",") || "unknown"}`);
      continue;
    }
    record.emailVerified = true;

    // Niche qualification gate (B2B marketing/consulting agencies only).
    const nicheText = [record.industry, industryFilter, rawEnrichment?.industry].filter(Boolean).join("; ");
    if (isExcludedActivity(nicheText, record.website)) { reject("excluded_activity"); continue; }
    if (!isNicheMatch(nicheText)) { reject("niche_mismatch"); continue; }
    if (isPersonalEmailDomain(bestEmail)) { reject("personal_email_domain"); continue; }
    if (!isCompanyDomain(record.website, bestEmail)) { reject("company_domain_mismatch"); continue; }

    // Buying signals: from enrichment (Serper news) or a supplied lookup.
    let signals = Array.isArray(rawEnrichment?.buyingSignals) ? rawEnrichment.buyingSignals : [];
    if (signals.length === 0 && typeof buyingSignalsImpl === "function" && signalLookups < maxSignalLookups) {
      signalLookups += 1;
      try {
        const found = await buyingSignalsImpl(record.companyName, record.website);
        if (Array.isArray(found)) signals = found;
      } catch { signals = []; }
    }
    record.buyingSignals = signals
      .filter((s) => s && typeof s === "object" && s.url && s.title)
      .map((s) => ({
        type: typeof s.type === "string" ? s.type.slice(0, 40) : "general_news",
        label: typeof s.label === "string" ? s.label.slice(0, 80) : null,
        title: String(s.title).slice(0, 200),
        url: isHttpUrl(s.url) ? s.url.slice(0, 2048) : null,
        source: typeof s.source === "string" ? s.source.slice(0, 120) : null,
        publishedAt: typeof s.publishedAt === "string" ? s.publishedAt : null,
        collectedAt: typeof s.collectedAt === "string" ? s.collectedAt : record.verifiedAt
      }))
      .filter((s) => s.url)
      .slice(0, 5);

    const scored = scoreLead({
      company: {
        name: record.companyName, website: record.website, country: record.country,
        industry: [record.industry, rawEnrichment?.industry].filter(Boolean).join("; ") || null,
        description: typeof candidate?.description === "string" ? candidate.description.slice(0, 300) : null,
        employeeCount: record.companySize || rawEnrichment?.companySize || candidate?.companySize || null,
        rating: candidate?.rating ?? null, reviewCount: candidate?.reviewCount ?? null,
        businessStatus: candidate?.businessStatus ?? null
      },
      contact: {
        name: record.contactName, title: record.jobTitle, email: bestEmail, emailStatus: status,
        roleBased: isRoleBasedEmail(bestEmail)
      },
      signals: record.buyingSignals,
      identityVerified: record.gleifVerified || Boolean(record.source && record.sourceUrl),
      now
    });
    record.score = scored.score;
    record.scoreBand = scored.band;
    record.scoreFactors = scored.factors;
    record.buyingIntentScore = scored.buyingIntent.points;
    record.leadQualification = {
      score: scored.score,
      band: scored.band,
      factors: scored.factors,
      missingEvidence: scored.missingEvidence,
      buyingIntent: scored.buyingIntent,
      emailValidity: scored.emailValidity,
      qualifiedForReview: scored.qualifiedForReview,
      outreachAuthorized: false,
      nextStep: scored.nextStep
    };

    // Enrichment budget bounds the number of enriched-and-accepted records per run.
    if (!allowEmailDiscovery) {
      enrichmentCount += 1;
      if (enrichmentCount > maxEnrichments) { reject("run_limit_reached"); continue; }
    }
    if (accepted >= maxAccepted) { reject("run_limit_reached"); continue; }

    record.status = "qualified";
    record.rejectionReason = null;
    accepted += 1;
    results.push(record);
  }

  return results;
}

function publicDiscoveredRecord(row) {
  return {
    id: row.id,
    companyName: row.companyName,
    contactName: row.contactName,
    jobTitle: row.jobTitle,
    website: row.website,
    contactPageUrl: row.contactPageUrl,
    publishedEmail: row.publishedEmail,
    businessEmail: row.businessEmail ?? row.publishedEmail ?? null,
    enrichment: row.enrichment ?? null,
    country: row.country,
    industry: row.industry,
    source: row.source,
    sourceId: row.sourceId ?? row.sourceProvider ?? null,
    sourceProvider: row.sourceProvider ?? null,
    sourceUrl: row.sourceUrl,
    sourceLicense: row.sourceLicense,
    sourceRecordId: row.sourceRecordId ?? null,
    provenance: row.provenance ?? null,
    collectedAt: row.collectedAt,
    verifiedAt: row.verifiedAt,
    verificationStatus: row.verificationStatus,
    rejectionReason: row.rejectionReason,
    gleifVerified: row.gleifVerified,
    emailVerified: row.emailVerified,
    emailVerificationStatus: row.emailVerificationStatus ?? null,
    emailVerification: row.emailVerification ?? null,
    companySize: row.companySize ?? null,
    buyingSignals: Array.isArray(row.buyingSignals) ? row.buyingSignals : [],
    buyingIntentScore: row.buyingIntentScore ?? null,
    leadQualification: row.leadQualification ?? null,
    score: row.score,
    scoreBand: row.scoreBand,
    importedProspectId: row.importedProspectId
  };
}

async function runBatches(db, statements, size = 30) {
  for (let index = 0; index < statements.length; index += size) {
    await db.batch(statements.slice(index, index + size));
  }
}

function providerSourceDescriptor(ids, env) {
  if (ids.length === 1) {
    const id = ids[0];
    if (id === "wikidata") return { id: WIKIDATA_SOURCE.id, name: WIKIDATA_SOURCE.name, license: WIKIDATA_SOURCE.license };
    const status = dataProviderStatus(env).find((p) => p.id === id);
    return { id, name: status?.name ?? id, license: status?.license ?? null };
  }
  return { id: "multi_source", name: "Multi-source discovery", license: "Mixed (see per-record provenance)" };
}

/**
 * Run one source-backed discovery pass for a tenant, persist the audit ledger,
 * and import qualified records as review-only prospects (contact_permitted = 0,
 * status = new, no outreach authorized).
 *
 * Sources: Wikidata (keyless) plus any configured data providers (Google
 * Places, Serper, Apify). Each provider runs in isolation; one failure never
 * stops the rest. Email acceptance requires a verified result (ZeroBounce
 * "valid" when configured).
 */
export async function runProspectDiscovery({
  env, organizationId, userId, country, industry = null, limit = MAX_DISCOVERY_LIMIT,
  importResults = true, fetchImpl = fetch, verifyEmailImpl = null,
  findContactPageImpl = findContactPage, enrichImpl = undefined, buyingSignalsImpl = null,
  maxContactPages = 5, maxAccepted = null, triggerSource = "manual", now = new Date(),
  sources = null, location = null, forceProviderMode = false
} = {}) {
  const db = env?.DB;
  if (!db) throw new DiscoverySourceError("database_not_configured", "Database is not configured.");
  const resolved = resolveDiscoveryCountry(country);
  if (!resolved) throw new DiscoverySourceError("unsupported_country", "Country must be USA, UK, Canada, or Australia.");
  const requestedLimit = Math.max(1, Math.min(MAX_DISCOVERY_LIMIT, Math.trunc(Number(limit)) || MAX_DISCOVERY_LIMIT));
  const industryFilter = typeof industry === "string" && industry.trim() ? industry.trim().slice(0, 120) : null;
  const locationFilter = typeof location === "string" && location.trim() ? location.trim().slice(0, 120) : null;

  const configuredProviders = configuredDiscoveryProviderIds(env);
  let requestedSources;
  if (Array.isArray(sources) && sources.length > 0) {
    requestedSources = [...new Set(sources.filter((s) => s === "wikidata" || DISCOVERY_PROVIDER_IDS.includes(s)))];
    if (requestedSources.length === 0) requestedSources = ["wikidata"];
  } else {
    requestedSources = ["wikidata", ...configuredProviders];
  }
  const providerIds = requestedSources.filter((s) => DISCOVERY_PROVIDER_IDS.includes(s));
  const includeWikidata = requestedSources.includes("wikidata");
  const providerMode = Boolean(
    forceProviderMode || providerIds.length > 0 || zerobounceConfigured(env) || quickenrichConfigured(env)
    || serperConfigured(env) || googlePlacesConfigured(env) || apifyConfigured(env)
  );

  const runId = newId("drn");
  const startedAt = now.toISOString();
  const runSourceLabel = requestedSources.join(",");

  await db.prepare(
    "INSERT INTO discovery_runs (id, organization_id, source, country, industry, requested_limit, status, created_by_user_id, started_at, trigger_source) VALUES (?, ?, ?, ?, ?, ?, 'running', ?, ?, ?)"
  ).bind(runId, organizationId, runSourceLabel, resolved.name, industryFilter, requestedLimit, userId, startedAt, triggerSource).run();

  try {
    const sourceResults = [];
    const allCandidates = [];
    let wikidataFetched = 0;
    let wikidataMatched = 0;

    if (includeWikidata) {
      try {
        const wikidataCandidates = await fetchWikidataCompanies({ country: resolved, limit: requestedLimit, fetchImpl, now });
        wikidataFetched = wikidataCandidates.length;
        let matched = wikidataCandidates;
        if (industryFilter) {
          const needle = industryFilter.toLowerCase();
          matched = wikidataCandidates.filter((candidate) => {
            const labels = Array.isArray(candidate.industries) ? candidate.industries : [candidate.industry].filter(Boolean);
            return labels.some((label) => String(label).toLowerCase().includes(needle));
          });
        }
        wikidataMatched = matched.length;
        allCandidates.push(...matched);
        sourceResults.push({ id: "wikidata", status: "ok", fetched: matched.length, durationMs: null });
      } catch (error) {
        const code = error instanceof DiscoverySourceError ? error.code : "wikidata_unavailable";
        sourceResults.push({ id: "wikidata", status: "error", errorCode: code, fetched: 0 });
        // Preserve the original fail-fast behavior when Wikidata is the only source.
        if (providerIds.length === 0) throw error;
      }
    }

    if (providerIds.length > 0) {
      const providerResult = await searchCompaniesFromDataProviders({
        env, db, organizationId, country: resolved.name, countryName: resolved.name,
        industry: industryFilter, location: locationFilter, limit: requestedLimit,
        sources: providerIds, fetchImpl, now
      });
      allCandidates.push(...providerResult.candidates);
      sourceResults.push(...providerResult.sources);
    }

    const successfulSources = sourceResults.filter((s) => s.status === "ok");
    if (successfulSources.length === 0) {
      const firstError = sourceResults.find((s) => s.status === "error")?.errorCode || "discovery_sources_unavailable";
      throw new DiscoverySourceError(firstError, "No discovery source is available right now. Try again later.");
    }

    const candidates = allCandidates;
    const [existingRows, suppressedEmails] = await Promise.all([
      db.prepare("SELECT lower(email) AS email, company, website FROM prospects WHERE organization_id = ? AND (email IS NOT NULL OR website IS NOT NULL)").bind(organizationId).all(),
      listSuppressedEmails(db, organizationId)
    ]);
    const existingEmails = new Set();
    const existingCompanies = new Set();
    for (const row of existingRows?.results ?? []) {
      if (row.email) existingEmails.add(String(row.email).toLowerCase());
      if (row.website) {
        const dom = websiteDomain(row.website);
        if (dom) existingCompanies.add(dom);
      }
      if (row.company) {
        existingCompanies.add(String(row.company).toLowerCase());
        const key = companyKeyFor(row.company, row.website);
        if (key && key !== "|") existingCompanies.add(key);
      }
    }

    const effectiveVerify = typeof verifyEmailImpl === "function"
      ? verifyEmailImpl
      : (providerMode
          ? (email) => verifyEmailWithProviders(email, { env, db, organizationId, fetchImpl, now })
          : verifyEmail);
    const effectiveEnrich = enrichImpl === null
      ? null
      : (typeof enrichImpl === "function"
          ? enrichImpl
          : (providerMode
              ? (args) => enrichWithProviders({ env, db, organizationId, fetchImpl, now, findContactPageImpl, verifyEmailImpl: effectiveVerify, ...args })
              : enrichProspectFromWebsite));

    const evaluated = await evaluateDiscoveredCandidates(candidates.slice(0, Math.max(requestedLimit * 2, 10)), {
      existingEmails,
      existingCompanies,
      suppressedEmails,
      verifyEmailImpl: effectiveVerify,
      findContactPageImpl,
      enrichImpl: effectiveEnrich,
      buyingSignalsImpl,
      fetchImpl,
      maxContactPages,
      maxAccepted: maxAccepted ?? requestedLimit,
      allowEmailDiscovery: providerMode,
      providerMode,
      industryFilter,
      now
    });

    const accepted = evaluated.filter((record) => record.status === "qualified");
    let importCount = 0;
    if (importResults && accepted.length > 0) {
      const effective = await resolveEffectivePlan(db, organizationId, now);
      const quota = quotasForPlan(effective.plan).prospects;
      const usage = await getUsageMap(db, organizationId, utcMonth(now));
      const remaining = Math.max(0, Number(quota) - Number(usage.prospects ?? 0));
      importCount = Math.max(0, Math.min(accepted.length, remaining));
      if (importCount > 0) {
        const consumption = await consumeUsage(db, { organizationId, metric: "prospects", quantity: importCount, plan: effective.plan, now });
        if (!consumption.allowed) importCount = 0;
      }
    }

    const nowIso = new Date().toISOString();
    const statements = [];
    const publicRecords = [];
    let acceptedIndex = 0;
    let importedCount = 0;
    for (const record of evaluated) {
      const ledgerId = newId("dsp");
      let ledgerStatus = "rejected";
      let importedProspectId = null;
      if (record.status === "qualified") {
        acceptedIndex += 1;
        if (acceptedIndex <= importCount) {
          const prospectId = newId("prs");
          const importedEmail = record.businessEmail || record.publishedEmail;
          importedProspectId = prospectId;
          importedCount += 1;
          ledgerStatus = "imported";
          statements.push(db.prepare(`
            INSERT INTO prospects (id, organization_id, company, contact_name, email, website, industry, country, need_summary, source, source_url, collected_at, lawful_basis, contact_permitted, status, score, score_factors_json, created_by_user_id, created_at, updated_at, email_verification_status, buying_signals_json, buying_intent_score)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, 0, 'new', ?, ?, ?, ?, ?, ?, ?, ?)
          `).bind(
            prospectId, organizationId, record.companyName, record.contactName, importedEmail, record.website,
            [record.industry, industryFilter].filter(Boolean).join("; "), record.country, record.source, record.sourceUrl, record.collectedAt, LAWFUL_BASIS,
            record.score, JSON.stringify({
              band: record.scoreBand,
              factors: record.scoreFactors,
              method: providerMode ? "lead_qualification_v1" : "deterministic_rules",
              discoveryRunId: runId,
              contactPermitted: false,
              outreachAuthorized: false,
              humanReviewRequired: true,
              enriched: Boolean(record.enrichment?.enriched),
              enrichment: record.enrichment ?? null,
              emailVerificationStatus: record.emailVerificationStatus ?? null,
              emailValidity: record.leadQualification?.emailValidity ?? null,
              buyingIntent: record.leadQualification?.buyingIntent ?? null,
              buyingSignals: record.buyingSignals ?? [],
              provenance: record.provenance ?? null,
              sourceProvider: record.sourceProvider ?? null,
              sourceRecordId: record.sourceRecordId ?? null
            }), userId, nowIso, nowIso,
            record.emailVerificationStatus ?? null,
            record.buyingSignals?.length ? JSON.stringify(record.buyingSignals) : null,
            record.buyingIntentScore ?? null
          ));
          statements.push(db.prepare(
            "INSERT INTO prospect_activities (id, organization_id, prospect_id, campaign_id, type, detail, metadata_json, actor_user_id, created_at) VALUES (?, ?, ?, NULL, 'prospect_discovered', ?, ?, ?, ?)"
          ).bind(
            newId("act"), organizationId, prospectId,
            `Discovered from ${record.source} (${record.sourceLicense ?? "public data"})`,
            JSON.stringify({ runId, sourceUrl: record.sourceUrl, score: record.score, band: record.scoreBand, emailVerificationStatus: record.emailVerificationStatus ?? null }),
            userId, nowIso
          ));
        } else {
          ledgerStatus = "qualified";
        }
      }
      statements.push(db.prepare(`
        INSERT INTO discovered_prospects (id, organization_id, run_id, company_name, contact_name, job_title, website, contact_page_url, published_email, country, industry, source, source_url, source_license, collected_at, verified_at, verification_status, rejection_reason, gleif_lei, gleif_verified, email_verified, score, score_band, score_factors_json, dedupe_key, imported_prospect_id, enrichment_json, source_provider, email_verification_status, email_verification_json, company_size, buying_signals_json, buying_intent_score)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        ledgerId, organizationId, runId, record.companyName, record.contactName, record.jobTitle, record.website,
        record.contactPageUrl, record.businessEmail || record.publishedEmail, record.country, record.industry, record.source, record.sourceUrl,
        record.sourceLicense, record.collectedAt, record.verifiedAt, ledgerStatus, record.rejectionReason,
        record.gleifLei, record.gleifVerified ? 1 : 0, record.emailVerified ? 1 : 0, record.score, record.scoreBand,
        record.scoreFactors ? JSON.stringify(record.scoreFactors) : null, record.dedupeKey, importedProspectId,
        record.enrichment ? JSON.stringify(record.enrichment) : null,
        record.sourceProvider ?? null, record.emailVerificationStatus ?? null,
        record.emailVerification ? JSON.stringify(record.emailVerification) : null,
        record.companySize ?? null,
        record.buyingSignals?.length ? JSON.stringify(record.buyingSignals) : null,
        record.buyingIntentScore ?? null
      ));
      publicRecords.push(publicDiscoveredRecord({
        id: ledgerId,
        ...record,
        verificationStatus: ledgerStatus,
        importedProspectId
      }));
    }
    await runBatches(db, statements, 30);

    const completedAt = new Date().toISOString();
    const rejectedCount = evaluated.length - accepted.length;
    const quotaDeferred = Math.max(0, accepted.length - importedCount);
    await db.prepare(
      "UPDATE discovery_runs SET fetched_count = ?, accepted_count = ?, rejected_count = ?, imported_count = ?, status = 'completed', error_code = NULL, completed_at = ? WHERE id = ? AND organization_id = ?"
    ).bind(candidates.length, accepted.length, rejectedCount, importedCount, completedAt, runId, organizationId).run();

    await recordAudit(db, {
      organizationId,
      actorUserId: userId,
      action: "prospect.discovery.completed",
      resourceType: "discovery_run",
      resourceId: runId,
      metadata: {
        source: runSourceLabel,
        sources: sourceResults.map((s) => ({ id: s.id, status: s.status, fetched: s.fetched, errorCode: s.errorCode ?? null })),
        country: resolved.name,
        industry: industryFilter,
        fetched: candidates.length,
        matched: wikidataMatched,
        accepted: accepted.length,
        rejected: rejectedCount,
        imported: importedCount,
        quotaDeferred
      }
    });

    return {
      ok: true,
      runId,
      agent: "prospect_discovery",
      status: "completed",
      triggerSource,
      source: providerSourceDescriptor(requestedSources, env),
      sources: sourceResults,
      providerMode,
      country: resolved.name,
      industry: industryFilter,
      requestedLimit,
      fetchedCount: candidates.length,
      matchedCount: wikidataMatched,
      evaluatedCount: evaluated.length,
      acceptedCount: accepted.length,
      rejectedCount,
      importedCount,
      quotaDeferred,
      records: publicRecords,
      note: "Records come from public data only. Accepted records are research leads for human review: contact is not permitted and no outreach is authorized or sent."
    };
  } catch (error) {
    const code = error instanceof DiscoverySourceError ? error.code : "discovery_failed";
    try {
      await db.prepare(
        "UPDATE discovery_runs SET status = 'failed', error_code = ?, completed_at = ? WHERE id = ? AND organization_id = ?"
      ).bind(code, new Date().toISOString(), runId, organizationId).run();
      await recordAudit(db, {
        organizationId,
        actorUserId: userId,
        action: "prospect.discovery.failed",
        resourceType: "discovery_run",
        resourceId: runId,
        metadata: { errorCode: code }
      });
    } catch {
      // Failure bookkeeping must not hide the original error.
    }
    throw error;
  }
}
