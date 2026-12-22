import test from "node:test";
import assert from "node:assert/strict";
import { validateExtractedRecords } from "../src/ai-agents.js";

test("data extraction rejects malformed email addresses", () => {
  const result = validateExtractedRecords([
    { company: "Co", email: "not-an-email", source: "Notes", source_url: "https://example.com/a" }
  ]);
  assert.equal(result.valid.length, 0);
  assert.equal(result.invalid.length, 1);
  assert.match(result.invalid[0].reason, /invalid email/i);
});

test("data extraction rejects records with missing source URLs", () => {
  const result = validateExtractedRecords([
    { company: "Co", email: "a@b.example", source: "Notes", source_url: "" }
  ]);
  assert.equal(result.valid.length, 0);
  assert.match(result.invalid[0].reason, /missing source URL/i);
});

test("data extraction rejects invalid or unsupported website URLs", () => {
  const result = validateExtractedRecords([
    { company: "Co", email: "a@b.example", source: "Notes", source_url: "https://example.com/a", website: "javascript:alert(1)" }
  ]);
  assert.equal(result.valid.length, 0);
  assert.match(result.invalid[0].reason, /website URL/i);
});

test("data extraction rejects records missing company identification", () => {
  const result = validateExtractedRecords([
    { company: "   ", email: "a@b.example", source: "Notes", source_url: "https://example.com/a" }
  ]);
  assert.equal(result.valid.length, 0);
  assert.match(result.invalid[0].reason, /missing company/i);
});

test("data extraction rejects duplicate records by email", () => {
  const result = validateExtractedRecords([
    { company: "First", email: "dup@example.com", source: "Notes", source_url: "https://example.com/a" },
    { company: "Second", email: "dup@example.com", source: "Notes", source_url: "https://example.com/b" }
  ]);
  assert.equal(result.valid.length, 1);
  assert.equal(result.invalid.length, 1);
  assert.match(result.invalid[0].reason, /duplicate/i);
});
