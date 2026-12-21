import test from "node:test";
import assert from "node:assert/strict";
import { scoreProspect } from "../src/lead-scoring.js";

const completeSignals = {
  verifiedBusinessIdentity: true,
  relevantNeedSignal: true,
  decisionMakerIdentified: true,
  permittedContactChannel: true,
  recentIntentSignal: true
};

test("scores a prospect transparently using weighted evidence", () => {
  const result = scoreProspect(completeSignals);
  assert.equal(result.score, 100);
  assert.equal(result.band, "high");
  assert.equal(result.factors.reduce((sum, factor) => sum + factor.maximum, 0), 100);
  assert.deepEqual(result.missingEvidence, []);
});

test("missing positive signals lower the score and remain visible", () => {
  const result = scoreProspect({
    ...completeSignals,
    relevantNeedSignal: false,
    recentIntentSignal: false
  });
  assert.equal(result.score, 60);
  assert.equal(result.band, "medium");
  assert.deepEqual(result.missingEvidence, [
    "Relevant business need identified",
    "Recent intent signal observed"
  ]);
});

test("a high score cannot bypass identity or contact-permission gates", () => {
  const result = scoreProspect({
    ...completeSignals,
    permittedContactChannel: false
  });
  assert.equal(result.score, 75);
  assert.equal(result.eligibleForHumanReview, false);
  assert.equal(result.outreachAuthorized, false);
});

test("a low-fit prospect is not eligible for human review", () => {
  const result = scoreProspect({
    verifiedBusinessIdentity: true,
    relevantNeedSignal: false,
    decisionMakerIdentified: false,
    permittedContactChannel: true,
    recentIntentSignal: false
  });
  assert.equal(result.score, 45);
  assert.equal(result.band, "low");
  assert.equal(result.eligibleForHumanReview, false);
});

test("requires explicit boolean evidence and rejects unknown fields", () => {
  assert.throws(() => scoreProspect({ ...completeSignals, recentIntentSignal: undefined }), /explicitly true or false/);
  assert.throws(() => scoreProspect({ ...completeSignals, guessedRevenue: true }), /Unknown prospect signal/);
  assert.throws(() => scoreProspect(null), /must be an object/);
});

test("scoring never authorizes automatic outreach", () => {
  const result = scoreProspect(completeSignals);
  assert.equal(result.outreachAuthorized, false);
  assert.match(result.nextStep, /Human review required/);
});
