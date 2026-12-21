const INTENTS = Object.freeze([
  {
    intent: "opt_out",
    patterns: [
      /\bunsubscribe\b/i,
      /\bremove me\b/i,
      /\bopt\s*out\b/i,
      /\bstop (?:emailing|contacting|messaging) me\b/i,
      /\bdo not (?:email|contact|message)(?: me| us)?\b/i,
      /\bdon't (?:email|contact|message)(?: me| us)?\b/i,
      /\bno more (?:emails|messages|contact)\b/i
    ]
  },
  {
    intent: "not_interested",
    patterns: [
      /\bnot interested\b/i,
      /\bno thanks\b/i,
      /\bnot relevant\b/i,
      /\bplease don't follow up\b/i
    ]
  },
  {
    intent: "objection",
    patterns: [
      /\btoo expensive\b/i,
      /\bnot in (?:our )?budget\b/i,
      /\bno budget\b/i,
      /\bnot the right time\b/i,
      /\balready have a (?:provider|solution)\b/i,
      /\bwe use another (?:provider|solution)\b/i
    ]
  },
  {
    intent: "interested",
    patterns: [
      /\binterested\b/i,
      /\btell me more\b/i,
      /\bsend (?:me )?(?:more )?(?:details|information|info)\b/i,
      /\bbook (?:a )?(?:call|meeting|demo)\b/i,
      /\blet's talk\b/i
    ]
  }
]);

function cleanReply(value) {
  if (typeof value !== "string") throw new TypeError("replyText must be a string");
  const reply = value.trim();
  if (!reply || reply.length > 10000) {
    throw new TypeError("replyText must be non-empty and at most 10000 characters");
  }
  return reply;
}

/**
 * Classify a supplied reply using transparent keyword rules only.
 * This is a triage hint, not an AI judgement or permission to contact.
 */
export function classifyReply(replyText) {
  const reply = cleanReply(replyText);
  const match = INTENTS.find((entry) => entry.patterns.some((pattern) => pattern.test(reply)));
  const intent = match?.intent ?? "neutral";
  const isOptOut = intent === "opt_out";
  const isInterested = intent === "interested";

  return Object.freeze({
    intent,
    confidence: match ? "rule_match" : "unclassified",
    matchedBy: match ? "keyword_rules" : null,
    requiresHumanReview: true,
    suppressContact: isOptOut,
    followUpAllowed: !isOptOut && intent !== "not_interested",
    recommendedAction: isOptOut
      ? "Add contact to suppression list and stop outreach"
      : isInterested
        ? "Human review: assess and respond to the inquiry"
        : intent === "objection"
          ? "Human review: assess the objection; do not automate a response"
          : intent === "not_interested"
            ? "Human review: stop follow-up and close or suppress as appropriate"
            : "Human review: determine the meaning before taking action",
    replyLength: reply.length,
    sendAuthorized: false
  });
}
