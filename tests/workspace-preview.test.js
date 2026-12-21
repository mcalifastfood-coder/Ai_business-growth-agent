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

test("preview interactions are local-only and do not enable production mutations", () => {
  assert.match(html, /id="prospect-search"/);
  assert.match(html, /data-prospect-row/);
  assert.match(html, /aria-live="polite"/);
  assert.match(html, /Preview-only interaction/i);
  assert.doesNotMatch(html, /\\b(fetch|XMLHttpRequest|WebSocket|EventSource)\\s*\\(/i);
  assert.doesNotMatch(html, /https?:\\/\\//i);
  assert.match(html, /disabled aria-disabled="true"/);
});

test("workspace preview explains review, inbox, reporting, and account controls", () => {
  for (const phrase of [
    "Human review required",
    "No mailbox is connected in this preview",
    "Follow-up tasks",
    "Performance overview",
    "Opt-outs",
    "revoke controls",
    "data export",
    "account deletion",
    "No checkout or payment method is active"
  ]) {
    assert.ok(html.toLowerCase().includes(phrase.toLowerCase()), `Missing workspace detail: ${phrase}`);
  }
  assert.match(html, /Not connected to production/i);
});
