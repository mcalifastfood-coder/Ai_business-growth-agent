import test from "node:test";
import assert from "node:assert/strict";
import { fetchCloudflareD1Reads } from "../src/automation.js";

test("fetchCloudflareD1Reads returns null without token/account", async () => {
  const r = await fetchCloudflareD1Reads({}, "2026-12-27");
  assert.equal(r, null);
});

test("fetchCloudflareD1Reads returns null without account", async () => {
  const r = await fetchCloudflareD1Reads({ CF_API_TOKEN: "tok" }, "2026-12-27");
  assert.equal(r, null);
});

test("fetchCloudflareD1Reads sums rowsRead from GraphQL response", async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({
      data: { viewer: { accounts: [{ d1AnalyticsAdaptive: [{ sum: { rowsRead: 1200 } }, { sum: { rowsRead: 300 } }] }] } }
    })
  });
  try {
    const r = await fetchCloudflareD1Reads({ CF_API_TOKEN: "tok", CF_ACCOUNT_ID: "acc" }, "2026-12-27");
    assert.equal(r, 1500);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("fetchCloudflareD1Reads returns null on non-ok response", async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, json: async () => ({}) });
  try {
    const r = await fetchCloudflareD1Reads({ CF_API_TOKEN: "tok", CF_ACCOUNT_ID: "acc" }, "2026-12-27");
    assert.equal(r, null);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("fetchCloudflareD1Reads returns null on fetch throw", async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("boom"); };
  try {
    const r = await fetchCloudflareD1Reads({ CF_API_TOKEN: "tok", CF_ACCOUNT_ID: "acc" }, "2026-12-27");
    assert.equal(r, null);
  } finally {
    globalThis.fetch = origFetch;
  }
});
