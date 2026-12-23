import test from "node:test";
import assert from "node:assert/strict";
import {
  ProviderResearchError,
  searchGooglePlaces,
  searchSerper,
  providerResearchPolicy
} from "../src/provider-research.js";

import { consumeProviderApproval } from "../src/provider-approval-ledger.js";

async function approval(provider, overrides = {}) {
  const row = {
    approval_id: "owner-approval-2026-001",
    provider,
    scope: "company_research",
    expires_at: new Date(Date.now() + 60_000).toISOString(),
    max_requests: 1,
    saas_rights_confirmed: 1,
    ...overrides
  };
  let consumed = false;
  const db = {
    prepare(sql) {
      assert.match(sql, /^UPDATE provider_approval_ledger SET consumed_at = \?/);
      assert.match(sql, /consumed_at IS NULL/);
      assert.match(sql, /RETURNING approval_id/);
      return {
        bind(...values) {
          return {
            async first() {
              if (consumed || row.expires_at <= values[4] || row.provider !== values[2] ||
                  row.scope !== values[3] || row.max_requests !== 1 || row.saas_rights_confirmed !== 1) return null;
              consumed = true;
              return row;
            }
          };
        }
      };
    }
  };
  return consumeProviderApproval({ db, approvalId: row.approval_id, provider, scope: "company_research" });
}

function jsonResponse(value, { status = 200, contentType = "application/json" } = {}) {
  const raw = JSON.stringify(value);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get(name) {
        if (name.toLowerCase() === "content-type") return contentType;
        if (name.toLowerCase() === "content-length") return String(raw.length);
        return null;
      }
    },
    async text() { return raw; }
  };
}

test("provider research adapters are disabled by default and never send email", () => {
  assert.equal(providerResearchPolicy.liveCallsEnabledByDefault, false);
  assert.equal(providerResearchPolicy.tenantDisplayEnabledByDefault, false);
  assert.equal(providerResearchPolicy.sendsEmail, false);
  assert.equal(providerResearchPolicy.maxRequestsPerOperation, 1);
});

test("Google Places refuses missing owner approval before any network call", async () => {
  let calls = 0;
  await assert.rejects(
    searchGooglePlaces({
      apiKey: "test-key",
      query: "staffing agencies in Chicago",
      fetchImpl: async () => { calls += 1; return jsonResponse({ places: [] }); }
    }),
    (error) => error instanceof ProviderResearchError && error.code === "owner_approval_required"
  );
  assert.equal(calls, 0);
});

test("caller-forged approval objects are rejected even when their fields look valid", async () => {
  let calls = 0;
  await assert.rejects(
    searchSerper({
      apiKey: "test-key",
      query: "managed IT services",
      approval: {
        approvalId: "owner-approval-2026-001",
        ownerApproved: true,
        verifiedByServer: true,
        source: "d1_owner_approval_ledger",
        provider: "serper",
        scope: "company_research",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        maxRequests: 1,
        saasRightsConfirmed: true
      },
      fetchImpl: async () => { calls += 1; return jsonResponse({ organic: [] }); }
    }),
    (error) => error.code === "owner_approval_required"
  );
  assert.equal(calls, 0);
});

test("D1 approval loader refuses unconfirmed SaaS rights before provider invocation", async () => {
  await assert.rejects(
    approval("google_places", { saas_rights_confirmed: 0 }),
    (error) => error.code === "approval_missing_expired_or_already_used"
  );
});

test("Google Places sends one bounded request with a narrow field mask and sanitizes candidates", async () => {
  const requests = [];
  const result = await searchGooglePlaces({
    apiKey: "private-test-key",
    query: "staffing agencies in Chicago",
    approval: await approval("google_places"),
    fetchImpl: async (url, init) => {
      requests.push({ url, init });
      return jsonResponse({ places: [
        {
          id: "places/abc",
          displayName: { text: "Example Staffing" },
          formattedAddress: "Chicago, IL",
          websiteUri: "https://example.com/",
          primaryType: "employment_agency",
          email: "not-forwarded@example.com"
        },
        {
          id: "places/invalid",
          displayName: { text: "Bad URL Place" },
          websiteUri: "javascript:alert(1)"
        }
      ] });
    }
  });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, "https://places.googleapis.com/v1/places:searchText");
  assert.equal(requests[0].init.headers["X-Goog-Api-Key"], "private-test-key");
  assert.equal(requests[0].init.headers["X-Goog-FieldMask"].includes("*"), false);
  assert.deepEqual(JSON.parse(requests[0].init.body), {
    textQuery: "staffing agencies in Chicago",
    pageSize: 5
  });
  assert.equal(result.results.length, 2);
  assert.equal(result.results[0].companyName, "Example Staffing");
  assert.equal(result.results[0].verificationStatus, "unverified_research_candidate");
  assert.equal(result.results[1].website, null);
  assert.equal(JSON.stringify(result).includes("not-forwarded@example.com"), false);
  assert.equal(JSON.stringify(result).includes("private-test-key"), false);
  assert.equal(result.attributionRequired, true);
  assert.equal(result.customerDisplayAllowed, false);
});

test("D1 approval loader refuses expired approvals and non-one-request grants", async () => {
  for (const override of [
    { expires_at: new Date(Date.now() - 1000).toISOString() },
    { max_requests: 2 }
  ]) {
    await assert.rejects(
      approval("serper", override),
      (error) => error.code === "approval_missing_expired_or_already_used"
    );
  }
});

test("Serper returns bounded source references, not fabricated verification", async () => {
  const requests = [];
  const result = await searchSerper({
    apiKey: "private-serper-key",
    query: "managed IT services in Austin",
    approval: await approval("serper"),
    fetchImpl: async (url, init) => {
      requests.push({ url, init });
      return jsonResponse({ organic: [
        { title: "Provider profile", link: "https://example.com/about", snippet: "Public company description", position: 1 },
        { title: "Unsafe link", link: "javascript:alert(1)", snippet: "ignored", position: 2 },
        { title: "Credential leak", link: "https://user:pass@example.com", snippet: "ignored", position: 3 }
      ] });
    }
  });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, "https://google.serper.dev/search");
  assert.equal(requests[0].init.headers["X-API-KEY"], "private-serper-key");
  assert.deepEqual(JSON.parse(requests[0].init.body), {
    q: "managed IT services in Austin",
    gl: "us",
    hl: "en",
    num: 5
  });
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].sourceUrl, "https://example.com/about");
  assert.equal(result.results[0].verificationStatus, "source_review_required");
  assert.equal(result.customerDisplayAllowed, false);
  assert.equal(JSON.stringify(result).includes("private-serper-key"), false);
});

test("invalid query and missing API key are rejected without network calls", async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return jsonResponse({ organic: [] }); };
  await assert.rejects(
    searchSerper({ apiKey: "key", query: "  ", approval: await approval("serper"), fetchImpl }),
    (error) => error.code === "invalid_query"
  );
  await assert.rejects(
    searchGooglePlaces({ query: "valid query", approval: await approval("google_places"), fetchImpl }),
    (error) => error.code === "provider_not_configured"
  );
  assert.equal(calls, 0);
});

test("provider error responses fail closed without leaking provider response text", async () => {
  await assert.rejects(
    searchSerper({
      apiKey: "test-key",
      query: "cybersecurity MSPs in Boston",
      approval: await approval("serper"),
      fetchImpl: async () => jsonResponse({ secret: "must-not-leak" }, { status: 429 })
    }),
    (error) => error.code === "provider_http_error" && !error.message.includes("must-not-leak")
  );
});
