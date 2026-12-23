/**
 * Explainable lead qualification (0-100) for SCALEFLOW.
 *
 * Niche focus (B2B marketing/consulting agencies, 5-100 employees, USA/UK/CA/AU):
 *   - Industry/description must match the niche keywords.
 *   - Company website must be a real company domain (not gmail/yahoo/hotmail/blog).
 *   - Contact/About page evidence is tracked.
 *   - Email must be valid via EmailVerify and on the company domain.
 *   - Personal blogs, personal email domains, small individual stores are excluded.
 *   - B2B match is the primary scoring factor, not just email validity.
 */

const PERSONAL_EMAIL_DOMAINS = new Set([
  "gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "live.com", "msn.com",
  "aol.com", "icloud.com", "mail.com", "protonmail.com", "ymail.com", "hotmail.co.uk",
  "googlemail.com"
]);

const NICHE_PATTERN = /\b(b2b|marketing agency|digital agency|lead generation|b2b consulting|sales consulting)\b/i;

const EXCLUDED_ACTIVITY_PATTERN = /\b(homestead|personal blog|youtube channel|bakery|cafe|restaurant|salon|spa|homesteading)\b/i;

const INDUSTRY_FIT = Object.freeze([
  { key: "b2b_niche", label: "B2B marketing / consulting agency (niche)", points: 20, pattern: NICHE_PATTERN },
  { key: "agency_services", label: "Agency / professional services", points: 16, pattern: /\b(agency|marketing|advertis\w*|seo|media|consult\w*|professional services|accounting|legal|staffing|recruit\w*|design|branding|public relations|pr)\b/i },
  { key: "b2b_tech", label: "B2B software / technology", points: 16, pattern: /\b(software|saas|technology|tech|it services|information technology|cloud|data|analytics|fintech|platform|hosting|cyber\w*|ai|artificial intelligence)\b/i },
  { key: "ecommerce_retail", label: "E-commerce / retail", points: 12, pattern: /\b(e-?commerce|retail\w*|wholesale|online shop|consumer goods|fashion|furniture|store)\b/i },
  { key: "real_estate", label: "Real estate / property", points: 12, pattern: /\b(real estate|property|realtor|construction|architecture|interior design)\b/i },
  { key: "health_wellness", label: "Health / wellness", points: 10, pattern: /\b(health\w*|clinic|dental|medical|wellness|fitness|spa|therapy|beauty|salon)\b/i },
  { key: "education", label: "Education / training", points: 10, pattern: /\b(education\w*|school|training|tutoring|university|college|academy)\b/i },
  { key: "finance_insurance", label: "Finance / insurance", points: 10, pattern: /\b(finance|financial|insurance|bank|mortgage|investment|wealth)\b/i },
  { key: "b2b_manufacturing", label: "B2B manufacturing / logistics", points: 8, pattern: /\b(manufactur\w*|industrial|logistics|supply chain|machinery|equipment|b2b)\b/i },
  { key: "hospitality", label: "Hospitality / food", points: 6, pattern: /\b(restaurant|cafe|hotel|travel|tourism|catering|food)\b/i }
]);

const SENIOR_TITLE = /(founder|co-?founder|chief|ceo|owner|president|managing director|partner|general manager|head of|cmo|coo|cto|vp\b|vice president|director)/i;
const BUYING_SIGNAL_POINTS = Object.freeze({ funding: 10, expansion: 8, hiring: 8, product_launch: 7, partnership: 6, award: 4, general_news: 3 });

function text(value) { return typeof value === "string" ? value.trim() : ""; }
function lower(value) { return text(value).toLowerCase(); }

export function parseEmployeeCount(value) {
  if (typeof value === "number" && Number.isFinite(value)) return Math.max(0, value);
  const raw = text(value).toLowerCase().replace(/,/g, "");
  if (!raw) return null;
  const nums = raw.match(/\d+(?:\.\d+)?/g);
  if (!nums) {
    if (/sole|single|self/.test(raw)) return 1;
    return null;
  }
  const parsed = nums.map(Number).filter((n) => Number.isFinite(n));
  if (parsed.length === 0) return null;
  if (parsed.length === 1) return parsed[0];
  return Math.max(parsed[0], parsed[1]);
}

export function employeeBandPoints(employeeCount) {
  const n = parseEmployeeCount(employeeCount);
  if (n === null) return null;
  if (n >= 1000) return 18;
  if (n >= 201) return 16;
  if (n >= 51) return 12;
  if (n >= 11) return 8;
  if (n >= 1) return 4;
  return 0;
}

export function isNicheMatch(value) {
  const t = typeof value === "string" ? value : (value && typeof value === "object" ? `${value.industry || ""} ${value.description || ""}` : "");
  if (!t || !t.trim()) return false;
  return NICHE_PATTERN.test(t);
}

export function isPersonalEmailDomain(email) {
  if (typeof email !== "string" || !email.includes("@")) return false;
  const domain = email.split("@")[1].toLowerCase().trim();
  return PERSONAL_EMAIL_DOMAINS.has(domain);
}

export function isCompanyDomain(website, email) {
  if (typeof website !== "string" || !website.trim()) return false;
  if (typeof email !== "string" || !email.includes("@")) return false;
  let site;
  try { site = new URL(website).hostname.replace(/^www\./i, "").toLowerCase(); } catch { return false; }
  if (!site || !site.includes(".")) return false;
  const emailDomain = email.split("@")[1].toLowerCase().trim();
  if (PERSONAL_EMAIL_DOMAINS.has(site)) return false;
  if (PERSONAL_EMAIL_DOMAINS.has(emailDomain)) return false;
  if (/\b(blog|wordpress|wix|squarespace|medium|tumblr|blogspot|weebly)\b/i.test(site)) return false;
  return emailDomain === site || emailDomain.endsWith(`.${site}`) || site.endsWith(`.${emailDomain}`);
}

export function isExcludedActivity(text, website) {
  const t = `${typeof text === "string" ? text : ""} ${typeof website === "string" ? website : ""}`.toLowerCase();
  return EXCLUDED_ACTIVITY_PATTERN.test(t);
}

export function qualifyProspect({ company = {}, contact = {} } = {}) {
  const reasons = [];
  const industryText = `${company.industry || ""} ${company.description || ""}`.trim();
  if (!isNicheMatch(industryText)) reasons.push("niche_mismatch");
  if (isExcludedActivity(industryText, company.website)) reasons.push("excluded_activity");
  if (isPersonalEmailDomain(contact.email)) reasons.push("personal_email_domain");
  if (!isCompanyDomain(company.website, contact.email)) reasons.push("company_domain_mismatch");
  if (!contact.email) reasons.push("missing_email");
  const emailStatus = typeof contact.emailStatus === "string" ? contact.emailStatus.toLowerCase() : "";
  if (contact.email && emailStatus && emailStatus !== "valid") reasons.push("email_not_valid");
  return { qualified: reasons.length === 0, reasons };
}

function domainMatchesEmail(website, email) {
  const domainOf = (url) => {
    try { return new URL(url).hostname.replace(/^www\./i, "").toLowerCase(); } catch { return null; }
  };
  const site = domainOf(website);
  const emailDomain = typeof email === "string" && email.includes("@") ? email.split("@")[1].toLowerCase() : null;
  if (!site || !emailDomain) return false;
  return emailDomain === site || emailDomain.endsWith(`.${site}`) || site.endsWith(`.${emailDomain}`);
}

function recencyFactor(signal, now) {
  const published = Date.parse(signal?.publishedAt || signal?.collectedAt || "");
  if (!Number.isFinite(published)) return 0.75;
  const ageDays = (now.getTime() - published) / 86400000;
  if (ageDays <= 90) return 1;
  if (ageDays <= 180) return 0.85;
  if (ageDays <= 365) return 0.6;
  return 0.35;
}

export function scoreBuyingSignals(signals = [], now = new Date()) {
  const list = Array.isArray(signals) ? signals.filter((s) => s && typeof s === "object" && s.url && s.title) : [];
  const bestByType = new Map();
  for (const signal of list) {
    const type = Object.prototype.hasOwnProperty.call(BUYING_SIGNAL_POINTS, signal.type) ? signal.type : "general_news";
    const points = BUYING_SIGNAL_POINTS[type] * recencyFactor(signal, now);
    const existing = bestByType.get(type);
    if (!existing || points > existing.points) {
      bestByType.set(type, {
        type, title: text(signal.title).slice(0, 200), url: signal.url,
        publishedAt: signal.publishedAt ?? null, collectedAt: signal.collectedAt ?? null,
        points: Number(points.toFixed(1))
      });
    }
  }
  const evidence = [...bestByType.values()].sort((a, b) => b.points - a.points);
  const rawPoints = evidence.reduce((sum, item) => sum + item.points, 0);
  const points = Math.min(20, Math.round(rawPoints));
  const level = points >= 12 ? "high" : points >= 6 ? "medium" : points > 0 ? "low" : "none";
  return { points, max: 20, level, signalCount: list.length, evidence };
}

export function scoreLead({
  company = {}, contact = {}, signals = [], identityVerified = false, now = new Date()
} = {}) {
  const factors = [];
  const missing = [];

  // 1. Company activity & size (20)
  const bandPoints = employeeBandPoints(company.employeeCount);
  let activityPoints = bandPoints ?? 0;
  let activityEvidence = bandPoints !== null ? `Employee band ${text(company.employeeCount)}` : null;
  const rating = Number.isFinite(Number(company.rating)) && company.rating !== null && company.rating !== undefined ? Number(company.rating) : null;
  const reviewCount = Number.isFinite(Number(company.reviewCount)) && company.reviewCount !== null && company.reviewCount !== undefined ? Number(company.reviewCount) : null;
  let reviewPoints = 0;
  if (reviewCount !== null && rating !== null && reviewCount >= 100 && rating >= 4) reviewPoints = 4;
  else if (reviewCount !== null && rating !== null && reviewCount >= 20 && rating >= 3.5) reviewPoints = 3;
  else if (reviewCount !== null && reviewCount >= 5) reviewPoints = 2;
  else if (rating !== null && rating > 0) reviewPoints = 1;
  const status = text(company.businessStatus).toUpperCase();
  const operatingPoints = status === "OPERATIONAL" || status === "" ? 0 : (status.startsWith("CLOSED") ? -10 : 0);
  if (bandPoints === null && reviewPoints === 0) missing.push("Company size or activity data");
  if (reviewPoints > 0) activityEvidence = [activityEvidence, `${reviewCount ?? 0} reviews, rating ${rating ?? "n/a"}`].filter(Boolean).join("; ");
  const activityTotal = Math.max(0, Math.min(20, activityPoints + reviewPoints + operatingPoints));
  factors.push({
    key: "companyActivityFit", label: "Company activity and size", points: activityTotal, maximum: 20,
    satisfied: activityTotal >= 8, evidence: activityEvidence
  });

  // 2. Domain fit / need (20) — B2B niche match is primary
  const industryText = `${text(company.industry)} ${text(company.description)}`.trim();
  let industryMatch = null;
  if (industryText) {
    industryMatch = INDUSTRY_FIT.find((fit) => fit.pattern.test(industryText)) ?? null;
  }
  const https = typeof company.website === "string" && /^https:\/\//i.test(company.website);
  const domainPoints = Math.min(20, (industryMatch?.points ?? 0) + (https ? 4 : (text(company.website) ? 2 : 0)));
  if (!industryMatch) missing.push("Industry / need fit evidence");
  if (!text(company.website)) missing.push("Official website");
  // Niche-specific missing evidence
  if (industryText && !isNicheMatch(industryText)) missing.push("Niche fit (B2B marketing/consulting agency)");
  if (isPersonalEmailDomain(contact.email)) missing.push("Personal email domain");
  if (contact.email && !isCompanyDomain(company.website, contact.email)) missing.push("Company domain mismatch");
  factors.push({
    key: "domainNeedFit", label: "Domain fit and need for SCALEFLOW", points: domainPoints, maximum: 20,
    satisfied: domainPoints >= 12 && isNicheMatch(industryText || ""),
    evidence: [industryMatch ? `${industryMatch.label} (${industryText.slice(0, 80)})` : (industryText || null), https ? "HTTPS website" : null].filter(Boolean).join("; ") || null
  });

  // 3. Decision maker (20)
  const contactName = text(contact.name);
  const contactTitle = text(contact.title);
  const roleBased = Boolean(contact.roleBased);
  let dmPoints = 0;
  let dmEvidence = null;
  if (contactName && contactTitle && SENIOR_TITLE.test(contactTitle)) { dmPoints = 20; dmEvidence = `${contactName} — ${contactTitle}`; }
  else if (contactName && contactTitle) { dmPoints = 14; dmEvidence = `${contactName} — ${contactTitle}`; }
  else if (contactName) { dmPoints = 10; dmEvidence = contactName; }
  else if (contactTitle) { dmPoints = 8; dmEvidence = contactTitle; }
  else if (text(contact.email) && !roleBased) { dmPoints = 6; dmEvidence = "Personal email local part (name unknown)"; }
  else if (text(contact.email) && roleBased) { dmPoints = 5; dmEvidence = "Role-based contact only"; }
  if (dmPoints === 0) missing.push("Decision maker name and role");
  factors.push({
    key: "decisionMaker", label: "Decision maker identified", points: dmPoints, maximum: 20,
    satisfied: dmPoints >= 14, evidence: dmEvidence
  });

  // 4. Contact data quality (20)
  const emailStatus = text(contact.emailStatus).toLowerCase() || "unknown";
  let qualityPoints = 0;
  if (contact.email) {
    if (emailStatus === "valid") {
      qualityPoints = roleBased ? 14 : (domainMatchesEmail(company.website, contact.email) ? 20 : 18);
      // Penalize personal email domains and non-company domains.
      if (isPersonalEmailDomain(contact.email)) qualityPoints = Math.min(qualityPoints, 4);
      if (!isCompanyDomain(company.website, contact.email)) qualityPoints = Math.min(qualityPoints, 8);
    } else if (emailStatus === "catch_all") qualityPoints = roleBased ? 6 : 8;
    else if (emailStatus === "unknown") qualityPoints = 4;
    else qualityPoints = 0;
  } else {
    missing.push("Verified email address");
  }
  factors.push({
    key: "contactDataQuality", label: "Contact data quality", points: qualityPoints, maximum: 20,
    satisfied: qualityPoints >= 14,
    evidence: contact.email ? `${emailStatus}${roleBased ? ", role-based" : ", personal"}${domainMatchesEmail(company.website, contact.email) ? ", domain matches website" : ""}` : null
  });

  // 5. Buying signals (20)
  const buyingIntent = scoreBuyingSignals(signals, now);
  if (buyingIntent.points === 0) missing.push("Documented buying signal");
  factors.push({
    key: "buyingSignals", label: "Documented buying signals", points: buyingIntent.points, maximum: 20,
    satisfied: buyingIntent.points >= 6,
    evidence: buyingIntent.evidence.length
      ? buyingIntent.evidence.map((e) => `${e.type}: ${e.title} (${e.url})`).join(" | ").slice(0, 400)
      : null
  });

  const score = Math.max(0, Math.min(100, factors.reduce((sum, factor) => sum + factor.points, 0)));
  const band = score >= 75 ? "high" : score >= 50 ? "medium" : "low";
  const emailValid = emailStatus === "valid" && Boolean(contact.email);
  const nicheMatch = isNicheMatch(industryText);
  const personalEmail = isPersonalEmailDomain(contact.email);
  const companyDomain = isCompanyDomain(company.website, contact.email);
  const excluded = isExcludedActivity(industryText, company.website);
  return {
    score,
    band,
    factors,
    missingEvidence: missing,
    emailValidity: {
      status: emailStatus,
      valid: emailValid,
      roleBased,
      note: "Email validity is independent from purchase intent."
    },
    buyingIntent,
    identityVerified: Boolean(identityVerified),
    qualifiedForReview: emailValid && score >= 50 && nicheMatch && !personalEmail && companyDomain && !excluded,
    outreachAuthorized: false,
    nextStep: emailValid
      ? "Human review required before any outreach"
      : "Verify a valid email and documented permission before review"
  };
}

export default {
  INDUSTRY_FIT,
  SENIOR_TITLE,
  NICHE_PATTERN,
  PERSONAL_EMAIL_DOMAINS,
  parseEmployeeCount,
  employeeBandPoints,
  isNicheMatch,
  isPersonalEmailDomain,
  isCompanyDomain,
  isExcludedActivity,
  qualifyProspect,
  scoreBuyingSignals,
  scoreLead
};
