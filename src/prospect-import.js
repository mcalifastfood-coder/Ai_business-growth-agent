const MAX_RECORDS = 500;
const MAX_TEXT_LENGTH = 500;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cleanText(value, field, index) {
  if (typeof value !== "string") {
    throw new TypeError(`Record ${index}: ${field} must be a string`);
  }
  const cleaned = value.trim();
  if (!cleaned || cleaned.length > MAX_TEXT_LENGTH) {
    throw new TypeError(`Record ${index}: ${field} must be non-empty and at most ${MAX_TEXT_LENGTH} characters`);
  }
  return cleaned;
}

function validateHttpUrl(value, field, index) {
  const raw = cleanText(value, field, index);
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new TypeError(`Record ${index}: ${field} must be a valid HTTP(S) URL`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new TypeError(`Record ${index}: ${field} must use HTTP or HTTPS`);
  }
  return parsed.toString();
}

/**
 * Validate and normalize imported prospect records while preserving provenance.
 * This function performs no network requests, database writes, or outreach.
 */
export function validateProspectImport(records) {
  if (!Array.isArray(records)) {
    throw new TypeError("records must be an array");
  }
  if (records.length > MAX_RECORDS) {
    throw new RangeError(`imports are limited to ${MAX_RECORDS} records`);
  }

  const seen = new Set();
  return records.map((record, index) => {
    if (!record || typeof record !== "object" || Array.isArray(record)) {
      throw new TypeError(`Record ${index}: must be an object`);
    }

    const company = cleanText(record.company, "company", index);
    const source = cleanText(record.source, "source", index);
    const sourceUrl = validateHttpUrl(record.sourceUrl, "sourceUrl", index);
    const contactEmail = cleanText(record.contactEmail, "contactEmail", index).toLowerCase();
    if (!EMAIL_PATTERN.test(contactEmail)) {
      throw new TypeError(`Record ${index}: contactEmail must be a valid email address`);
    }
    if (typeof record.contactPermitted !== "boolean") {
      throw new TypeError(`Record ${index}: contactPermitted must be explicitly true or false`);
    }

    const dedupeKey = contactEmail;
    if (seen.has(dedupeKey)) {
      throw new TypeError(`Record ${index}: duplicate contactEmail in this import`);
    }
    seen.add(dedupeKey);

    return Object.freeze({
      company,
      contactEmail,
      source,
      sourceUrl,
      contactPermitted: record.contactPermitted,
      outreachAuthorized: false,
      reviewRequired: true
    });
  });
}
