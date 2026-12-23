/**
 * Provider-backed enrichment for one company:
 *   - official website published contact page and decision makers (free, bounded)
 *   - Serper LinkedIn search metadata for a public decision maker (when configured)
 *   - QuickEnrich company contacts / person enrichment (when configured)
 *   - Serper news buying signals (when configured)
 *
 * Every call is metered and budget-limited. Every value keeps its source URL
 * and collection time. No email or name is invented.
 */
import { enrichProspectFromWebsite } from "./prospect-enrichment.js";
import { domainFromUrl } from "./data-providers/http.js";
import {
  quickenrichConfigured, searchQuickEnrichContacts, enrichQuickEnrichPerson
} from "./data-providers/quickenrich.js";
import {
  serperConfigured, searchBuyingSignals, findDecisionMakersWithSerper
} from "./data-providers/serper.js";
import { runMeteredProviderCall } from "./api-usage.js";

function nameTokens(name) {
  return String(name || "").toLowerCase().split(/\s+/).map((t) => t.replace(/[^a-z]/g, "")).filter((t) => t.length >= 2);
}

function sameDomain(website, email) {
  const site = website ? domainFromUrl(website) : null;
  const emailDomain = typeof email === "string" && email.includes("@") ? email.split("@")[1].toLowerCase() : null;
  if (!site || !emailDomain) return false;
  return emailDomain === site || emailDomain.endsWith(`.${site}`) || site.endsWith(`.${emailDomain}`);
}

function splitName(fullName) {
  const parts = String(fullName || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return { firstName: parts[0] || null, lastName: null };
  return { firstName: parts[0], lastName: parts.slice(1).join(" ") };
}

function mergeContactList(...lists) {
  const merged = [];
  const seen = new Set();
  for (const list of lists) {
    for (const contact of Array.isArray(list) ? list : []) {
      if (!contact || typeof contact !== "object") continue;
      const key = (contact.email || contact.linkedinUrl || contact.name || "").toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      merged.push(contact);
    }
  }
  return merged;
}

/**
 * Run one enrichment pass with all configured providers. Never throws.
 */
export async function enrichWithProviders({
  env = {}, db = null, organizationId = null, companyName = null, website = null,
  sourceUrl = null, contactPageUrl = null, publishedEmail = null, contactName = null,
  jobTitle = null, fetchImpl = fetch, findContactPageImpl, verifyEmailImpl,
  now = new Date(), timeoutMs = 5000, collectSignals = true
} = {}) {
  let site;
  try {
    site = await enrichProspectFromWebsite({
      website, sourceUrl, contactPageUrl, publishedEmail, contactName, jobTitle,
      fetchImpl, findContactPageImpl, ...(verifyEmailImpl ? { verifyEmailImpl } : {}), timeoutMs, now
    });
  } catch {
    site = {
      enriched: false, website, generatedAt: now.toISOString(), pagesFetched: [],
      publishedEmails: [], businessEmail: null, decisionMaker: null, reasons: ["website_enrichment_failed"]
    };
  }

  const useQuickEnrich = quickenrichConfigured(env);
  const useSerper = serperConfigured(env);
  const providerEvidence = [];
  let quickenrichContacts = [];
  let personContact = null;
  let decisionMaker = site.decisionMaker ?? (contactName ? { name: contactName, title: jobTitle ?? null, sourceUrl: sourceUrl ?? null } : null);
  let companySize = null;
  let industry = null;
  let buyingSignals = [];

  if (useSerper && website && (!decisionMaker || !decisionMaker.name)) {
    const lookup = await runMeteredProviderCall({
      db, env, provider: "serper", operation: "decision_maker_search", organizationId, now,
      fn: async () => {
        const r = await findDecisionMakersWithSerper({ companyName: companyName || site?.businessEmail?.email || "", website, env, fetchImpl, now });
        return { ok: r.ok, people: r.people ?? [], errorCode: r.errorCode };
      }
    });
    providerEvidence.push({ provider: "serper", operation: "decision_maker_search", allowed: lookup.allowed, ok: lookup.ok, errorCode: lookup.errorCode ?? null });
    const person = lookup.allowed && lookup.ok ? lookup.result?.people?.[0] : null;
    if (person) {
      decisionMaker = {
        name: person.name, title: person.title, linkedinUrl: person.linkedinUrl,
        sourceUrl: person.sourceUrl, source: person.source, collectedAt: person.collectedAt
      };
      if (useQuickEnrich) {
        const { firstName, lastName } = splitName(person.name);
        if (firstName && lastName) {
          const enrichPerson = await runMeteredProviderCall({
            db, env, provider: "quickenrich", operation: "person_enrich", organizationId, now,
            fn: async () => {
              const r = await enrichQuickEnrichPerson({ companyUrl: website, firstName, lastName, linkedinUrl: person.linkedinUrl, env, fetchImpl, now });
              return { ok: r.ok, contact: r.contact, errorCode: r.errorCode, units: Math.max(1, Number(r.creditsUsed) || 1) };
            }
          });
          providerEvidence.push({ provider: "quickenrich", operation: "person_enrich", allowed: enrichPerson.allowed, ok: enrichPerson.ok, errorCode: enrichPerson.errorCode ?? null });
          if (enrichPerson.allowed && enrichPerson.ok && enrichPerson.result?.contact) {
            personContact = { ...enrichPerson.result.contact, matchedBy: "serper_decision_maker" };
          }
        }
      }
    }
  }

  if (useQuickEnrich && website) {
    const search = await runMeteredProviderCall({
      db, env, provider: "quickenrich", operation: "company_contacts", organizationId, now,
      fn: async () => {
        const r = await searchQuickEnrichContacts({ companyUrl: website, limit: 5, env, fetchImpl, now });
        return { ok: r.ok, contacts: r.contacts ?? [], errorCode: r.errorCode, units: Math.max(1, Number(r.creditsUsed) || 1) };
      }
    });
    providerEvidence.push({ provider: "quickenrich", operation: "company_contacts", allowed: search.allowed, ok: search.ok, errorCode: search.errorCode ?? null });
    if (search.allowed && search.ok) quickenrichContacts = search.result?.contacts ?? [];
    if (!decisionMaker?.name && quickenrichContacts.length > 0) {
      const top = quickenrichContacts[0];
      decisionMaker = {
        name: top.name, title: top.title, linkedinUrl: top.linkedinUrl,
        sourceUrl: top.sourceUrl, source: top.source, collectedAt: top.collectedAt
      };
    }
    if (!personContact && quickenrichContacts.length === 0 && decisionMaker?.name) {
      const { firstName, lastName } = splitName(decisionMaker.name);
      if (firstName && lastName) {
        const enrichPerson = await runMeteredProviderCall({
          db, env, provider: "quickenrich", operation: "person_enrich", organizationId, now,
          fn: async () => {
            const r = await enrichQuickEnrichPerson({ companyUrl: website, firstName, lastName, linkedinUrl: decisionMaker.linkedinUrl || null, env, fetchImpl, now });
            return { ok: r.ok, contact: r.contact, errorCode: r.errorCode, units: Math.max(1, Number(r.creditsUsed) || 1) };
          }
        });
        providerEvidence.push({ provider: "quickenrich", operation: "person_enrich", allowed: enrichPerson.allowed, ok: enrichPerson.ok, errorCode: enrichPerson.errorCode ?? null });
        if (enrichPerson.allowed && enrichPerson.ok && enrichPerson.result?.contact) {
          personContact = { ...enrichPerson.result.contact, matchedBy: "website_decision_maker" };
        }
      }
    }
  }

  const contacts = mergeContactList([personContact], quickenrichContacts).map((contact) => ({
    ...contact,
    domainMatchesWebsite: sameDomain(website, contact.email)
  }));
  const tokens = nameTokens(decisionMaker?.name);
  contacts.sort((a, b) => {
    const aMatch = tokens.some((t) => String(a.email || "").split("@")[0].includes(t)) ? 1 : 0;
    const bMatch = tokens.some((t) => String(b.email || "").split("@")[0].includes(t)) ? 1 : 0;
    return bMatch - aMatch || Number(b.domainMatchesWebsite) - Number(a.domainMatchesWebsite) || String(a.email || "").length - String(b.email || "").length;
  });

  const sizeSource = contacts.find((c) => c.employeeCount) || null;
  companySize = sizeSource?.employeeCount ?? null;
  industry = sizeSource?.industry ?? null;

  if (useSerper && collectSignals && companyName) {
    const signals = await runMeteredProviderCall({
      db, env, provider: "serper", operation: "buying_signals", organizationId, now,
      fn: async () => {
        const r = await searchBuyingSignals({ companyName, website, env, fetchImpl, now });
        return { ok: r.ok, signals: r.signals ?? [], errorCode: r.errorCode };
      }
    });
    providerEvidence.push({ provider: "serper", operation: "buying_signals", allowed: signals.allowed, ok: signals.ok, errorCode: signals.errorCode ?? null });
    if (signals.allowed && signals.ok) buyingSignals = signals.result?.signals ?? [];
  }

  const websiteEmails = Array.isArray(site.publishedEmails) ? site.publishedEmails : [];
  const contactEmails = contacts
    .filter((c) => c.email)
    .map((c) => ({
      email: c.email,
      sourceUrl: c.sourceUrl,
      source: c.source,
      sourceId: c.sourceId,
      collectedAt: c.collectedAt,
      domainMatchesWebsite: c.domainMatchesWebsite,
      matchesDecisionMaker: tokens.some((t) => c.email.split("@")[0].includes(t)),
      emailVerified: false,
      verificationLevel: "unverified"
    }));
  const mergedEmails = [];
  const seenEmails = new Set();
  for (const item of [...contactEmails, ...websiteEmails.map((e) => ({ ...e, source: e.source || "Official website", collectedAt: e.collectedAt || now.toISOString() }))]) {
    if (!item?.email || seenEmails.has(item.email)) continue;
    seenEmails.add(item.email);
    mergedEmails.push(item);
  }
  mergedEmails.sort((a, b) => Number(Boolean(b.matchesDecisionMaker)) - Number(Boolean(a.matchesDecisionMaker))
    || Number(Boolean(b.domainMatchesWebsite)) - Number(Boolean(a.domainMatchesWebsite))
    || a.email.length - b.email.length);

  const topEmail = mergedEmails[0] ?? (publishedEmail ? { email: publishedEmail, sourceUrl, source: "Discovered record", collectedAt: now.toISOString() } : null);
  const businessEmail = topEmail
    ? {
        email: topEmail.email,
        sourceUrl: topEmail.sourceUrl ?? null,
        source: topEmail.source ?? null,
        domainMatchesWebsite: Boolean(topEmail.domainMatchesWebsite ?? sameDomain(website, topEmail.email)),
        mxVerified: false
      }
    : null;

  return {
    enriched: Boolean(decisionMaker || mergedEmails.length > 0 || companySize),
    website,
    generatedAt: now.toISOString(),
    pagesFetched: Array.isArray(site.pagesFetched) ? site.pagesFetched : [],
    publishedEmails: mergedEmails.slice(0, 10),
    businessEmail,
    decisionMaker,
    contacts: contacts.slice(0, 5).map((c) => ({
      name: c.name, title: c.title, email: c.email, linkedinUrl: c.linkedinUrl ?? null,
      source: c.source, sourceUrl: c.sourceUrl, sourceRecordId: c.sourceRecordId ?? null,
      collectedAt: c.collectedAt, domainMatchesWebsite: Boolean(c.domainMatchesWebsite),
      employeeCount: c.employeeCount ?? null, industry: c.industry ?? null, matchedBy: c.matchedBy ?? null
    })),
    companySize,
    industry,
    buyingSignals: buyingSignals.slice(0, 5),
    providerEvidence,
    reasons: site.reasons ?? []
  };
}

export default { enrichWithProviders };
