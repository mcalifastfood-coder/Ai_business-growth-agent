function requiredText(value, field, maxLength = 500) {
  if (typeof value !== "string") {
    throw new TypeError(`${field} must be a string`);
  }
  const result = value.trim();
  if (!result || result.length > maxLength) {
    throw new TypeError(`${field} must be non-empty and at most ${maxLength} characters`);
  }
  return result;
}

const DEFAULT_BASE_URL = "https://ai-business-growth-agent.mcali-fastfood1.workers.dev";
const SPAMMY_NEED_PATTERNS = /public business contact|potential fit for|noted:/i;

function cleanNeed(observedNeed) {
  const text = String(observedNeed || "").trim();
  if (!text) return "your public business presence";
  if (SPAMMY_NEED_PATTERNS.test(text)) return "your public business presence and website";
  return text;
}

function normalizeHighlights(value) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean).join(", ");
  }
  if (typeof value === "string" && value.trim()) return value.trim();
  return "";
}

function deriveContactName(prospect) {
  if (typeof prospect.contactName === "string" && prospect.contactName.trim()) {
    return prospect.contactName.trim();
  }
  if (typeof prospect.contactEmail === "string" && prospect.contactEmail.includes("@")) {
    const local = prospect.contactEmail.split("@")[0].trim();
    if (local && /^[a-z]+$/i.test(local)) {
      return local.charAt(0).toUpperCase() + local.slice(1).toLowerCase();
    }
  }
  return "there";
}

/**
 * Create a plain-text outreach draft from user-supplied facts only.
 * This function does not send messages or claim that a prospect has consented.
 */
export function createCampaignDraft({ prospect, observedNeed, valueProposition, callToAction, siteHighlights, baseUrl }) {
  if (!prospect || typeof prospect !== "object" || Array.isArray(prospect)) {
    throw new TypeError("prospect must be an object");
  }

  const brand = requiredText(prospect.displayName || prospect.company, "prospect.company", 160);
  const contactName = deriveContactName(prospect);
  requiredText(observedNeed, "observedNeed");
  const need = cleanNeed(observedNeed);
  const offer = requiredText(valueProposition, "valueProposition");
  const cta = requiredText(callToAction, "callToAction", 240);
  const highlights = normalizeHighlights(siteHighlights);
  const base = (typeof baseUrl === "string" && baseUrl.trim()) ? baseUrl.trim().replace(/\/$/, "") : DEFAULT_BASE_URL;
  const landingUrl = `${base}/offer`;
  const pricingUrl = `${base}/pricing`;

  const personalization = highlights
    ? `I reviewed ${brand}'s public website and noticed ${highlights}.`
    : `I reviewed ${brand}'s public website and its current business focus.`;

  const subject = `A possible way to support ${brand}`;

  const greeting = contactName === "there" ? "Hello there," : `Hi ${contactName},`;
  const body = [
    greeting,
    "",
    `${personalization} ${need !== "your public business presence" && need !== "your public business presence and website" ? `I also noted ${need}.` : ""}`.trim(),
    "",
    "ScaleFlow automates prospect discovery and personalized outreach with built-in compliance controls. It can help your team reach more qualified buyers while keeping outreach permission-based and capped at 100 emails per day.",
    "",
    offer,
    "",
    "Founding 100 offer: $149 one-time for 365 days for the first 100 companies. Regular price is $999/month after that. No auto-renew.",
    `Offer page: ${landingUrl}`,
    `Pricing: ${pricingUrl}`,
    `Meta-Proof: ${base}/#meta-proof-detail`,
    "",
    cta,
    "",
    "If this is not relevant, you can disregard this message. An unsubscribe link is included below.",
    "Basic legal basis: This B2B outreach uses publicly available business information and includes an opt-out link."
  ].filter((line) => line !== null).join("\n");

  return Object.freeze({
    subject,
    body,
    status: "draft",
    humanReviewRequired: true,
    outreachAuthorized: false,
    recipient: typeof prospect.contactEmail === "string" ? prospect.contactEmail.trim().toLowerCase() : null
  });
}
