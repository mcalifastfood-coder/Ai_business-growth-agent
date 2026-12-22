import { isHttpUrl, isIsoTimestamp, newId, normalizeEmail, utcMonth } from "./http.js";
import { isValidSyntax, verifyEmail } from "./email-address-verification.js";
import { scoreProspect } from "./lead-scoring.js";
import { consumeUsage, getUsageMap, listSuppressedEmails } from "./store.js";
import { quotasForPlan } from "./plan-catalog.js";
import { resolveEffectivePlan } from "./entitlements.js";
import { recordAudit } from "./audit.js";
import { enrichProspectFromWebsite, publicEnrichment } from "./prospect-enrichment.js";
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

/**
 * Evaluate discovered candidates through provenance validation, email
 * verification (syntax, disposable list, MX), suppression and duplicate
 * checks, optional GLEIF LEI verification, contact-page lookup and lead
 * qualification (deterministic scoring). No email is invented: a candidate
 * without a published email is rejected with email = null.
 */
export async function evaluateDiscoveredCandidates(candidates, {
  existingEmails = new Set(),
  suppressedEmails = new Set(),
  verifyEmailImpl = verifyEmail,
  verifyLeiImpl = (lei) => verifyLeiWithGleif(lei),
  findContactPageImpl = findContactPage,
  enrichImpl = null,
  fetchImpl = null,
  maxContactPages = 5,
  maxAccepted = MAX_DISCOVERY_LIMIT,
  now = new Date()
} = {}) {
  const verifiedAt = now.toISOString();
  const seenEmails = new Set();
  const seenCompanies = new Set();
  const emailCache = new Map();
  const results = [];
  let accepted = 0;
  let contactPageLookups = 0;

  for (const candidate of Array.isArray(candidates) ? candidates : []) {
    const source = typeof candidate?.source === "string" && candidate.source.trim() ? candidate.source.trim().slice(0, 200) : null;
    const sourceUrl = isHttpUrl(candidate?.sourceUrl) ? new URL(candidate.sourceUrl).toString().slice(0, 2048) : null;
    const website = isHttpUrl(candidate?.website) ? new URL(candidate.website).toString().slice(0, 2048) : null;
    const companyName = typeof candidate?.companyName === "string" && candidate.companyName.trim()
      ? candidate.companyName.trim().slice(0, 200) : null;
    const rawEmail = candidate?.publishedEmail ?? candidate?.businessEmail ?? candidate?.email ?? null;
    const publishedEmail = normalizeEmail(rawEmail);
    const collectedAt = isIsoTimestamp(candidate?.collectedAt) ? new Date(candidate.collectedAt).toISOString() : verifiedAt;
    const companyKey = companyKeyFor(companyName, website);

    const record = {
      companyName,
      contactName: typeof candidate?.contactName === "string" && candidate.contactName.trim() ? candidate.contactName.trim().slice(0, 120) : null,
      jobTitle: typeof candidate?.jobTitle === "string" && candidate.jobTitle.trim() ? candidate.jobTitle.trim().slice(0, 120) : null,
      website,
      contactPageUrl: null,
      publishedEmail: publishedEmail && isValidSyntax(publishedEmail) ? publishedEmail : null,
      country: typeof candidate?.country === "string" && candidate.country.trim() ? candidate.country.trim().slice(0, 120) : (typeof candidate?.country === "object" ? null : null),
      industry: typeof candidate?.industry === "string" && candidate.industry.trim() ? candidate.industry.trim().slice(0, 120) : null,
      source,
      sourceUrl,
      sourceLicense: typeof candidate?.sourceLicense === "string" ? candidate.sourceLicense.trim().slice(0, 80) : null,
      collectedAt,
      verifiedAt,
      gleifLei: typeof candidate?.lei === "string" && /^[A-Z0-9]{20}$/.test(candidate.lei) ? candidate.lei : null,
      gleifVerified: false,
      emailVerified: false,
      emailVerification: null,
      businessEmail: null,
      enrichment: null,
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
    if (!rawEmail || (typeof rawEmail === "string" && !rawEmail.trim())) { reject("no_published_email"); continue; }
    if (!record.publishedEmail) { reject("invalid_email_syntax"); continue; }

    record.dedupeKey = record.publishedEmail;
    const duplicateInBatch = seenEmails.has(record.publishedEmail);
    if (duplicateInBatch) { reject("duplicate_in_batch"); continue; }
    seenEmails.add(record.publishedEmail);
    seenCompanies.add(companyKey);

    if (suppressedEmails.has(record.publishedEmail)) { reject("contact_suppressed"); continue; }
    if (existingEmails.has(record.publishedEmail)) { reject("duplicate_existing"); continue; }

    let emailResult = emailCache.get(record.publishedEmail);
    if (!emailResult) {
      try { emailResult = await verifyEmailImpl(record.publishedEmail); }
      catch { emailResult = { verified: false, syntaxValid: false, disposable: false, mx: { ok: false, reason: "verification_error" }, reasons: ["verification_error"] }; }
      emailCache.set(record.publishedEmail, emailResult);
    }
    record.emailVerification = {
      verified: Boolean(emailResult?.verified),
      mxOk: Boolean(emailResult?.mx?.ok),
      disposable: Boolean(emailResult?.disposable),
      reasons: Array.isArray(emailResult?.reasons) ? emailResult.reasons.slice(0, 10) : []
    };
    if (!emailResult?.verified) {
      const reasons = record.emailVerification.reasons.filter((reason) => reason !== "verified");
      reject(`email_not_verified:${reasons.join(",") || "unknown"}`);
      continue;
    }
    record.emailVerified = true;

    if (record.gleifLei) {
      try {
        const gleif = await verifyLeiImpl(record.gleifLei);
        record.gleifVerified = Boolean(gleif?.verified);
      } catch {
        record.gleifVerified = false;
      }
    }

    if (typeof findContactPageImpl === "function" && contactPageLookups < maxContactPages) {
      contactPageLookups += 1;
      try {
        const contactPage = await findContactPageImpl(website);
        if (isHttpUrl(contactPage)) record.contactPageUrl = new URL(contactPage).toString().slice(0, 2048);
      } catch {
        record.contactPageUrl = null;
      }
    }

    record.businessEmail = record.publishedEmail;
    if (typeof enrichImpl === "function") {
      try {
        const rawEnrichment = await enrichImpl({
          website,
          sourceUrl: record.sourceUrl,
          contactPageUrl: record.contactPageUrl,
          publishedEmail: record.publishedEmail,
          contactName: record.contactName,
          jobTitle: record.jobTitle,
          existingVerification: emailResult,
          verifyEmailImpl,
          findContactPageImpl,
          ...(typeof fetchImpl === "function" ? { fetchImpl } : {})
        });
        record.enrichment = rawEnrichment ? (publicEnrichment(rawEnrichment) ?? rawEnrichment) : null;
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
      } catch {
        record.enrichment = null;
      }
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
    sourceUrl: row.sourceUrl,
    sourceLicense: row.sourceLicense,
    collectedAt: row.collectedAt,
    verifiedAt: row.verifiedAt,
    verificationStatus: row.verificationStatus,
    rejectionReason: row.rejectionReason,
    gleifVerified: row.gleifVerified,
    emailVerified: row.emailVerified,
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

/**
 * Run one source-backed discovery pass for a tenant, persist the audit ledger,
 * and import qualified records as review-only prospects (contact_permitted = 0,
 * status = new, no outreach authorized).
 */
export async function runProspectDiscovery({
  env, organizationId, userId, country, industry = null, limit = MAX_DISCOVERY_LIMIT,
  importResults = true, fetchImpl = fetch, verifyEmailImpl = verifyEmail,
  findContactPageImpl = findContactPage, enrichImpl = enrichProspectFromWebsite, maxContactPages = 5, maxAccepted = null,
  triggerSource = "manual", now = new Date()
} = {}) {
  const db = env?.DB;
  if (!db) throw new DiscoverySourceError("database_not_configured", "Database is not configured.");
  const resolved = resolveDiscoveryCountry(country);
  if (!resolved) throw new DiscoverySourceError("unsupported_country", "Country must be USA, UK, Canada, or Australia.");
  const requestedLimit = Math.max(1, Math.min(MAX_DISCOVERY_LIMIT, Math.trunc(Number(limit)) || MAX_DISCOVERY_LIMIT));
  const industryFilter = typeof industry === "string" && industry.trim() ? industry.trim().slice(0, 120) : null;
  const runId = newId("drn");
  const startedAt = now.toISOString();

  await db.prepare(
    "INSERT INTO discovery_runs (id, organization_id, source, country, industry, requested_limit, status, created_by_user_id, started_at, trigger_source) VALUES (?, ?, ?, ?, ?, ?, 'running', ?, ?, ?)"
  ).bind(runId, organizationId, WIKIDATA_SOURCE.id, resolved.name, industryFilter, requestedLimit, userId, startedAt, triggerSource).run();

  try {
    const candidates = await fetchWikidataCompanies({ country: resolved, limit: requestedLimit, fetchImpl, now });
    let matched = candidates;
    if (industryFilter) {
      const needle = industryFilter.toLowerCase();
      matched = candidates.filter((candidate) => {
        const labels = Array.isArray(candidate.industries) ? candidate.industries : [candidate.industry].filter(Boolean);
        return labels.some((label) => String(label).toLowerCase().includes(needle));
      });
    }
    const [existingRows, suppressedEmails] = await Promise.all([
      db.prepare("SELECT lower(email) AS email FROM prospects WHERE organization_id = ? AND email IS NOT NULL").bind(organizationId).all(),
      listSuppressedEmails(db, organizationId)
    ]);
    const existingEmails = new Set((existingRows?.results ?? []).map((row) => row.email).filter(Boolean));
    const evaluated = await evaluateDiscoveredCandidates(matched.slice(0, Math.max(requestedLimit * 2, 10)), {
      existingEmails,
      suppressedEmails,
      verifyEmailImpl,
      findContactPageImpl,
      enrichImpl,
      fetchImpl,
      maxContactPages,
      maxAccepted: maxAccepted ?? requestedLimit,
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
            INSERT INTO prospects (id, organization_id, company, contact_name, email, website, industry, country, need_summary, source, source_url, collected_at, lawful_basis, contact_permitted, status, score, score_factors_json, created_by_user_id, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, 0, 'new', ?, ?, ?, ?, ?)
          `).bind(
            prospectId, organizationId, record.companyName, record.contactName, importedEmail, record.website,
            record.industry, record.country, record.source, record.sourceUrl, record.collectedAt, LAWFUL_BASIS,
            record.score, JSON.stringify({
              band: record.scoreBand,
              factors: record.scoreFactors,
              method: "deterministic_rules",
              discoveryRunId: runId,
              contactPermitted: false,
              outreachAuthorized: false,
              humanReviewRequired: true,
              enriched: Boolean(record.enrichment?.enriched),
              enrichment: record.enrichment ?? null
            }), userId, nowIso, nowIso
          ));
          statements.push(db.prepare(
            "INSERT INTO prospect_activities (id, organization_id, prospect_id, campaign_id, type, detail, metadata_json, actor_user_id, created_at) VALUES (?, ?, ?, NULL, 'prospect_discovered', ?, ?, ?, ?)"
          ).bind(
            newId("act"), organizationId, prospectId,
            `Discovered from ${record.source} (${record.sourceLicense ?? "public data"})`,
            JSON.stringify({ runId, sourceUrl: record.sourceUrl, score: record.score, band: record.scoreBand }),
            userId, nowIso
          ));
        } else {
          ledgerStatus = "qualified";
        }
      }
      statements.push(db.prepare(`
        INSERT INTO discovered_prospects (id, organization_id, run_id, company_name, contact_name, job_title, website, contact_page_url, published_email, country, industry, source, source_url, source_license, collected_at, verified_at, verification_status, rejection_reason, gleif_lei, gleif_verified, email_verified, score, score_band, score_factors_json, dedupe_key, imported_prospect_id, enrichment_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        ledgerId, organizationId, runId, record.companyName, record.contactName, record.jobTitle, record.website,
        record.contactPageUrl, record.publishedEmail, record.country, record.industry, record.source, record.sourceUrl,
        record.sourceLicense, record.collectedAt, record.verifiedAt, ledgerStatus, record.rejectionReason,
        record.gleifLei, record.gleifVerified ? 1 : 0, record.emailVerified ? 1 : 0, record.score, record.scoreBand,
        record.scoreFactors ? JSON.stringify(record.scoreFactors) : null, record.dedupeKey, importedProspectId,
        record.enrichment ? JSON.stringify(record.enrichment) : null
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
        source: WIKIDATA_SOURCE.id,
        country: resolved.name,
        industry: industryFilter,
        fetched: candidates.length,
        matched: matched.length,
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
      source: { id: WIKIDATA_SOURCE.id, name: WIKIDATA_SOURCE.name, license: WIKIDATA_SOURCE.license },
      country: resolved.name,
      industry: industryFilter,
      requestedLimit,
      fetchedCount: candidates.length,
      matchedCount: matched.length,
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
