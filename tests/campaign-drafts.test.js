import test from "node:test";
import assert from "node:assert/strict";
import { createCampaignDraft } from "../src/campaign-drafts.js";

const prospect = {
  company: "Northstar Studio",
  contactName: "Alex",
  contactEmail: "ALEX@EXAMPLE.COM"
};

test("creates a draft using only supplied prospect and offer details", () => {
  const draft = createCampaignDraft({
    prospect,
    observedNeed: "the company is hiring for customer support",
    valueProposition: "We help teams organize qualified customer conversations.",
    callToAction: "Would a short overview be useful?"
  });
  assert.equal(draft.recipient, "alex@example.com");
  assert.match(draft.subject, /Northstar Studio/);
  assert.match(draft.body, /hiring for customer support/);
  assert.match(draft.body, /organize qualified customer conversations/);
  assert.equal(draft.status, "draft");
  assert.equal(draft.humanReviewRequired, true);
  assert.equal(draft.outreachAuthorized, false);
});

test("does not invent a contact name when none is supplied", () => {
  const draft = createCampaignDraft({
    prospect: { company: "Northstar Studio" },
    observedNeed: "a stated business need",
    valueProposition: "A user-provided offer.",
    callToAction: "Can I share details?"
  });
  assert.match(draft.body, /^Hello there,/);
  assert.equal(draft.recipient, null);
});

test("rejects missing facts instead of generating unsupported claims", () => {
  assert.throws(() => createCampaignDraft({
    prospect,
    observedNeed: "",
    valueProposition: "Our offer.",
    callToAction: "Reply?"
  }), /observedNeed must be non-empty/);
  assert.throws(() => createCampaignDraft({
    prospect: {},
    observedNeed: "Need",
    valueProposition: "Offer",
    callToAction: "CTA"
  }), /prospect.company must be non-empty/);
});

test("draft generation never authorizes or sends outreach", () => {
  const draft = createCampaignDraft({
    prospect,
    observedNeed: "an explicitly supplied signal",
    valueProposition: "an explicitly supplied offer",
    callToAction: "Would you like more information?"
  });
  assert.equal(draft.outreachAuthorized, false);
  assert.equal(draft.humanReviewRequired, true);
  assert.equal(draft.status, "draft");
});
