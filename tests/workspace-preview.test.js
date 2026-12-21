import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../prototypes/workspace-preview.html", import.meta.url), "utf8");

test("workspace preview is clearly marked as a non-production demo", () => {
  assert.match(html, /Prototype preview only/);
  assert.match(html, /fictional sample data/i);
  assert.match(html, /Not connected to production/i);
});

test("workspace preview includes the core navigation destinations", () => {
  for (const section of ["overview", "prospects", "campaigns", "inbox", "tasks", "reports", "integrations", "billing", "settings"]) {
    assert.match(html, new RegExp('id="' + section + '"'));
    assert.match(html, new RegExp('href="#' + section + '"'));
  }
});

test("workspace preview remains responsive and accessible at a basic level", () => {
  assert.match(html, /name="viewport"/);
  assert.match(html, /aria-label="Workspace navigation"/);
  assert.match(html, /@media\s*\(max-width:/);
  assert.match(html, /<main\b/);
  assert.match(html, /<nav\b/);
  assert.match(html, /<table\b/);
});

test("preview contains no live forms, network scripts, or enabled mutation controls", () => {
  assert.doesNotMatch(html, /<script\b/i);
  assert.doesNotMatch(html, /<form\b/i);
  assert.doesNotMatch(html, /https?:\/\//i);
  assert.match(html, /disabled aria-disabled="true"/);
});

test("workspace preview describes the current non-production workflow accurately", () => {
  for (const phrase of [
    "Review audience, evidence, message, and compliance checks",
    "No mailbox is connected in this preview",
    "Keep next steps visible",
    "Measure replies and outcomes",
    "No integrations are connected in this preview",
    "Plan limits, usage, invoices, and cancellation controls",
    "Account security, team access"
  ]) {
    assert.ok(html.toLowerCase().includes(phrase.toLowerCase()), `Missing workspace detail: ${phrase}`);
  }
  assert.match(html, /Not connected to production/i);
});
