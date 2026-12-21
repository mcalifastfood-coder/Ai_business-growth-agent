import test from "node:test";
import assert from "node:assert/strict";
import { classifyReply } from "../src/reply-classifier.js";

test("detects explicit unsubscribe language before other intents", () => {
  const result = classifyReply("I'm interested, but please unsubscribe me and do not email me.");
  assert.equal(result.intent, "opt_out");
  assert.equal(result.suppressContact, true);
  assert.equal(result.followUpAllowed, false);
  assert.match(result.recommendedAction, /stop outreach/);
});

test("recognizes positive interest as a review task, not permission to send", () => {
  const result = classifyReply("Interested — send me more details.");
  assert.equal(result.intent, "interested");
  assert.equal(result.requiresHumanReview, true);
  assert.equal(result.sendAuthorized, false);
});

test("recognizes common objections and declines", () => {
  assert.equal(classifyReply("This is too expensive for our budget.").intent, "objection");
  const decline = classifyReply("No thanks, not interested.");
  assert.equal(decline.intent, "not_interested");
  assert.equal(decline.followUpAllowed, false);
});

test("unknown wording remains neutral and requires human review", () => {
  const result = classifyReply("We will review this internally next week.");
  assert.equal(result.intent, "neutral");
  assert.equal(result.confidence, "unclassified");
  assert.equal(result.requiresHumanReview, true);
});

test("validates input and never authorizes sending", () => {
  assert.throws(() => classifyReply("  "), /non-empty/);
  assert.throws(() => classifyReply(null), /must be a string/);
  assert.throws(() => classifyReply("x".repeat(10001)), /10000 characters/);
  for (const message of ["unsubscribe", "interested", "not interested", "hello"]) {
    assert.equal(classifyReply(message).sendAuthorized, false);
  }
});
