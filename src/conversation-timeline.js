const EVENT_TYPES = new Set([
  "incoming_reply",
  "outgoing_draft",
  "note",
  "status_change",
  "follow_up_task"
]);

const MAX_TEXT_LENGTH = 5000;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

function requiredId(value, field) {
  if (typeof value !== "string" || !ID_PATTERN.test(value)) {
    throw new TypeError(field + " must be a valid non-empty identifier");
  }
  return value;
}

function plainText(value) {
  if (typeof value !== "string") {
    throw new TypeError("text must be a string");
  }
  const cleaned = value
    .replace(/<[^>]*>/g, " ")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || cleaned.length > MAX_TEXT_LENGTH) {
    throw new TypeError("text must be non-empty and at most 5000 characters");
  }
  return cleaned;
}

function timestamp(value) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) {
    throw new TypeError("occurredAt must be a valid date-time string");
  }
  return Date.parse(value);
}

/**
 * Build a deterministic, display-safe conversation timeline from supplied
 * events. Pure function: no database, network, or message sending.
 */
export function buildConversationTimeline(leadId, events) {
  const safeLeadId = requiredId(leadId, "leadId");
  if (!Array.isArray(events) || events.length > 1000) {
    throw new TypeError("events must be an array with at most 1000 entries");
  }

  const seen = new Set();
  let suppressed = false;

  const timeline = events.map((event) => {
    if (!event || typeof event !== "object" || Array.isArray(event)) {
      throw new TypeError("each event must be an object");
    }
    const eventId = requiredId(event.eventId, "eventId");
    if (seen.has(eventId)) throw new TypeError("eventId values must be unique");
    seen.add(eventId);

    if (requiredId(event.leadId, "event.leadId") !== safeLeadId) {
      throw new TypeError("all events must belong to the requested lead");
    }
    if (!EVENT_TYPES.has(event.type)) throw new TypeError("unsupported event type");

    const occurredAt = timestamp(event.occurredAt);
    const text = plainText(event.text);
    if (event.type === "incoming_reply" && /\b(unsubscribe|remove me|opt[ -]?out|stop emailing|do not contact)\b/i.test(text)) {
      suppressed = true;
    }

    return Object.freeze({
      eventId,
      leadId: safeLeadId,
      type: event.type,
      occurredAt: new Date(occurredAt).toISOString(),
      text,
      suppressedAfterEvent: false,
      sendAuthorized: false
    });
  });

  timeline.sort((a, b) =>
    Date.parse(a.occurredAt) - Date.parse(b.occurredAt) ||
    a.eventId.localeCompare(b.eventId)
  );

  let isSuppressed = false;
  const ordered = timeline.map((event) => {
    if (event.type === "incoming_reply" && /\b(unsubscribe|remove me|opt[ -]?out|stop emailing|do not contact)\b/i.test(event.text)) {
      isSuppressed = true;
    }
    return Object.freeze({ ...event, suppressedAfterEvent: isSuppressed });
  });

  return Object.freeze({
    leadId: safeLeadId,
    events: Object.freeze(ordered),
    suppressed: isSuppressed,
    humanReviewRequired: true,
    sendAuthorized: false
  });
}
