import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../growyourbusiness/src/index.js", import.meta.url), "utf8");

test("growyourbusiness pages use direct GA4 gtag.js with G-4Y3SHJNMMT", () => {
  assert.match(source, /googletagmanager\.com\/gtag\/js\?id=G-4Y3SHJNMMT/);
  assert.match(source, /gtag\('config','G-4Y3SHJNMMT'\)/);
});

test("growyourbusiness pages no longer include GTM-PG2P9CNC", () => {
  assert.doesNotMatch(source, /GTM-PG2P9CNC/);
});

test("growyourbusiness pages send GA4 events for CTAs, quiz, result, buy, outbound, forms", () => {
  assert.match(source, /cta_click/);
  assert.match(source, /quiz_start/);
  assert.match(source, /quiz_complete/);
  assert.match(source, /result_view/);
  assert.match(source, /buy_click/);
  assert.match(source, /checkout_click/);
  assert.match(source, /outbound_click/);
  assert.match(source, /lead_submit/);
});