const SIGNALS = Object.freeze([
  { key: "verifiedBusinessIdentity", label: "Business identity verified", points: 20 },
  { key: "relevantNeedSignal", label: "Relevant business need identified", points: 25 },
  { key: "decisionMakerIdentified", label: "Decision-maker identified", points: 15 },
  { key: "permittedContactChannel", label: "Contact channel and use permitted", points: 25 },
  { key: "recentIntentSignal", label: "Recent intent signal observed", points: 15 }
]);

/**
 * Produce an explainable prospect-fit assessment.
 * This is prioritization only: it never authorizes or sends outreach.
 * Every signal must be explicitly true/false; missing evidence is not assumed.
 */
export function scoreProspect(signals) {
  if (!signals || typeof signals !== "object" || Array.isArray(signals)) {
    throw new TypeError("signals must be an object of explicit boolean values");
  }

  for (const key of Object.keys(signals)) {
    if (!SIGNALS.some((signal) => signal.key === key)) {
      throw new TypeError(`Unknown prospect signal: ${key}`);
    }
  }

  for (const signal of SIGNALS) {
    if (typeof signals[signal.key] !== "boolean") {
      throw new TypeError(`Signal "${signal.key}" must be explicitly true or false`);
    }
  }

  const factors = SIGNALS.map((signal) => ({
    key: signal.key,
    label: signal.label,
    points: signals[signal.key] ? signal.points : 0,
    maximum: signal.points,
    satisfied: signals[signal.key]
  }));
  const score = factors.reduce((total, factor) => total + factor.points, 0);
  const missingEvidence = factors.filter((factor) => !factor.satisfied).map((factor) => factor.label);

  return Object.freeze({
    score,
    band: score >= 80 ? "high" : score >= 50 ? "medium" : "low",
    factors,
    missingEvidence,
    eligibleForHumanReview: signals.verifiedBusinessIdentity &&
      signals.permittedContactChannel && score >= 50,
    outreachAuthorized: false,
    nextStep: signals.permittedContactChannel && signals.verifiedBusinessIdentity
      ? "Human review required before any outreach"
      : "Verify business identity and permitted contact use before review"
  });
}
