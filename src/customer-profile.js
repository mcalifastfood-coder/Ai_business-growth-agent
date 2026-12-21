const CUSTOMER_STATUSES = new Set([
  "new",
  "qualified",
  "in_conversation",
  "customer",
  "closed",
  "suppressed"
]);

function cleanRequired(value, field, max = 200) {
  if (typeof value !== "string") throw new TypeError(field + " must be a string");
  const cleaned = value.trim();
  if (!cleaned || cleaned.length > max) {
    throw new TypeError(field + " must be non-empty and at most " + max + " characters");
  }
  return cleaned;
}

function optionalEmail(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" || value.length > 254) {
    throw new TypeError("email must be a valid email address");
  }
  const email = value.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new TypeError("email must be a valid email address");
  }
  return email;
}

/**
 * Create a read-only customer workspace summary from user-supplied data.
 * This function does not persist data, contact anyone, or authorize sending.
 */
export function buildCustomerProfile(customer, conversation = null) {
  if (!customer || typeof customer !== "object" || Array.isArray(customer)) {
    throw new TypeError("customer must be an object");
  }

  const customerId = cleanRequired(customer.customerId, "customerId", 128);
  const company = cleanRequired(customer.company, "company", 200);
  const status = customer.status ?? "new";
  if (!CUSTOMER_STATUSES.has(status)) throw new TypeError("unsupported customer status");
  if (typeof customer.contactPermitted !== "boolean") {
    throw new TypeError("contactPermitted must be an explicit boolean");
  }

  if (conversation !== null) {
    if (!conversation || typeof conversation !== "object" ||
        conversation.leadId !== customerId || !Array.isArray(conversation.events)) {
      throw new TypeError("conversation must be a timeline for this customer");
    }
  }

  const suppressed = status === "suppressed" || conversation?.suppressed === true;
  const permitted = customer.contactPermitted === true && !suppressed;

  return Object.freeze({
    customerId,
    company,
    contactName: customer.contactName
      ? cleanRequired(customer.contactName, "contactName", 120)
      : null,
    email: optionalEmail(customer.email),
    status: suppressed ? "suppressed" : status,
    contactPermitted: customer.contactPermitted,
    suppressed,
    conversationEventCount: conversation?.events.length ?? 0,
    lastActivityAt: conversation?.events.at(-1)?.occurredAt ?? null,
    nextStep: suppressed
      ? "No outreach: contact is suppressed"
      : permitted
        ? "Human review required before any contact"
        : "Verify permission and source before considering contact",
    humanReviewRequired: true,
    sendAuthorized: false
  });
}
