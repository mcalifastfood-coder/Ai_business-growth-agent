import test from "node:test";
import assert from "node:assert/strict";
import { buildConversationTimeline } from "../src/conversation-timeline.js";

const event = (eventId, type, occurredAt, text, leadId = "lead-1") => ({
  eventId, leadId, type, occurredAt, text
});

test("sorts events chronologically with deterministic ID tie-break", () => {
  const result = buildConversationTimeline("lead-1", [
    event("z", "note", "2026-01-02T10:00:00Z", "second"),
    event("b", "incoming_reply", "2026-01-01T10:00:00Z", "hello"),
    event("a", "outgoing_draft", "2026-01-01T10:00:00Z", "draft")
  ]);
  assert.deepEqual(result.events.map((item) => item.eventId), ["a", "b", "z"]);
  assert.equal(result.sendAuthorized, false);
});

test("strips markup and control characters for plain-text display", () => {
  const result = buildConversationTimeline("lead-1", [
    event("e1", "note", "2026-01-01T00:00:00Z", "<b>Hello</b>\u0000 world")
  ]);
  assert.equal(result.events[0].text, "Hello world");
});

test("an incoming opt-out suppresses the lead from that event onward", () => {
  const result = buildConversationTimeline("lead-1", [
    event("later", "note", "2026-01-02T00:00:00Z", "internal note"),
    event("opt", "incoming_reply", "2026-01-01T00:00:00Z", "Please unsubscribe me")
  ]);
  assert.equal(result.suppressed, true);
  assert.equal(result.events[0].suppressedAfterEvent, true);
  assert.equal(result.events[1].suppressedAfterEvent, true);
  assert.equal(result.humanReviewRequired, true);
});

test("rejects duplicate IDs, foreign leads, invalid types and invalid dates", () => {
  const base = event("e1", "note", "2026-01-01T00:00:00Z", "hello");
  assert.throws(() => buildConversationTimeline("lead-1", [base, base]), /unique/);
  assert.throws(() => buildConversationTimeline("lead-1", [event("e2", "note", base.occurredAt, "x", "lead-2")]), /belong/);
  assert.throws(() => buildConversationTimeline("lead-1", [event("e3", "email_send", base.occurredAt, "x")]), /unsupported/);
  assert.throws(() => buildConversationTimeline("lead-1", [event("e4", "note", "invalid", "x")]), /date-time/);
});

test("rejects empty/oversized text and oversized event collections", () => {
  assert.throws(() => buildConversationTimeline("lead-1", [event("e1", "note", "2026-01-01T00:00:00Z", "  ")]), /non-empty/);
  assert.throws(() => buildConversationTimeline("lead-1", [event("e1", "note", "2026-01-01T00:00:00Z", "x".repeat(5001))]), /5000/);
  assert.throws(() => buildConversationTimeline("lead-1", Array(1001).fill(event("e", "note", "2026-01-01T00:00:00Z", "x"))), /1000/);
});

test("empty timeline is valid and never authorizes sending", () => {
  const result = buildConversationTimeline("lead-1", []);
  assert.deepEqual(result.events, []);
  assert.equal(result.suppressed, false);
  assert.equal(result.sendAuthorized, false);
});
