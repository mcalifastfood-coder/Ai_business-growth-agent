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

/**
 * Create a plain-text outreach draft from user-supplied facts only.
 * This function does not send messages or claim that a prospect has consented.
 */
export function createCampaignDraft({ prospect, observedNeed, valueProposition, callToAction }) {
  if (!prospect || typeof prospect !== "object" || Array.isArray(prospect)) {
    throw new TypeError("prospect must be an object");
  }

  const company = requiredText(prospect.company, "prospect.company", 160);
  const contactName = typeof prospect.contactName === "string" && prospect.contactName.trim()
    ? requiredText(prospect.contactName, "prospect.contactName", 100)
    : "there";
  const need = requiredText(observedNeed, "observedNeed");
  const offer = requiredText(valueProposition, "valueProposition");
  const cta = requiredText(callToAction, "callToAction", 240);

  const subject = `A possible way to support ${company}`;
  const body = [
    `Hello ${contactName},`,
    "",
    `I came across ${company} and noted: ${need}`,
    "",
    offer,
    "",
    cta,
    "",
    "If this is not relevant, please disregard this message."
  ].join("\n");

  return Object.freeze({
    subject,
    body,
    status: "draft",
    humanReviewRequired: true,
    outreachAuthorized: false,
    recipient: typeof prospect.contactEmail === "string" ? prospect.contactEmail.trim().toLowerCase() : null
  });
}
