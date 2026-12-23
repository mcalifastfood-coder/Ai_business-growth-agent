import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { buildAgentSectorEvidence, extractBearerToken, handleGithubCommand, liveProviderReadiness, readCommandCheckpoint, sanitizeEnrichmentEvidence } from "../src/general-manager.js";

const source = await readFile(new URL("../src/general-manager.js", import.meta.url), "utf8");
const migration = await readFile(new URL("../migrations/0010_general_manager_commands.sql", import.meta.url), "utf8");
const agentSource = await readFile(new URL("../src/growth-ops-agent.js", import.meta.url), "utf8");
const workflow = await readFile(new URL("../.github/workflows/scaleflow-general-manager.yml", import.meta.url), "utf8");
const durable = await readFile(new URL("../src/growth-ops-agent.js", import.meta.url), "utf8");

test("GitHub command ingress rejects missing OIDC identity before any database write", async () => {
  const response = await handleGithubCommand(new Request("https://worker.example/api/github/commands", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "created" })
  }), { DB: {}, GROWTH_AGENT: {} });
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { ok: false, error: "invalid_github_identity_token" });
});

test("GitHub command ingress enforces a bounded request body", async () => {
  const response = await handleGithubCommand(new Request("https://worker.example/api/github/commands", {
    method: "POST",
    body: "x".repeat(16001)
  }), { DB: {}, GROWTH_AGENT: {} });
  assert.equal(response.status, 413);
});

test("OIDC verification pins issuer, audience, repository, workflow, event, and owner numeric ID", () => {
  for (const expected of [
    'https://token.actions.githubusercontent.com',
    'scaleflow-general-manager',
    'mcalifastfood-coder/Ai_business-growth-agent',
    'scaleflow-general-manager.yml@refs/heads/main',
    'issue_comment',
    '371616578'
  ]) assert.ok(source.includes(expected), expected);
  assert.match(source, /crypto\.subtle\.verify/);
  assert.match(source, /\.well-known\/jwks/);
});

test("only the exact first comparison command on issue 7 is accepted", () => {
  assert.match(source, /const ISSUE_NUMBER = 7/);
  assert.match(source, /!scaleflow compare-us/);
  assert.match(source, /MAX_AGE_MS/);
  assert.match(source, /INSERT INTO general_manager_commands/);
  assert.match(source, /SELECT id, status FROM general_manager_commands/);
});

test("first command passes only verified company evidence to the six agents", () => {
  assert.match(source, /sectorEvidence/);
  assert.match(source, /record\?\.verificationStatus === "qualified"/);
  assert.match(source, /sourceUrl: record\.sourceUrl/);
  assert.doesNotMatch(source.slice(source.indexOf("const sectorEvidence"), source.indexOf("const snapshot")), /publishedEmail|businessEmail/);
});


test("complete six-agent evidence payload uses an allowlist and excludes all email fields", () => {
  const evidence = buildAgentSectorEvidence([{
    sector: "staffing_recruitment",
    records: [{
      companyName: "Example Staffing",
      contactName: "Jane Doe",
      jobTitle: "CEO",
      website: "https://example.com",
      sourceUrl: "https://www.wikidata.org/wiki/Q123",
      publishedEmail: "top@example.com",
      businessEmail: "sales@example.com",
      enrichment: {
        businessEmail: { email: "nested@example.com" },
        publishedEmails: [{ email: "deep@example.com" }],
        decisionMaker: { name: "Jane Doe", title: "CEO", sourceUrl: "https://example.com/team" },
        pagesFetched: ["https://example.com/team"],
        enriched: true
      },
      unreviewedFutureField: { email: "future@example.com" }
    }]
  }]);
  const serialized = JSON.stringify(evidence);
  assert.equal(evidence[0].records[0].companyName, "Example Staffing");
  assert.equal(evidence[0].records[0].enrichment.decisionMaker.name, "Jane Doe");
  assert.doesNotMatch(serialized, /top@example\.com|sales@example\.com|nested@example\.com|deep@example\.com|future@example\.com|publishedEmail|businessEmail|publishedEmails|unreviewedFutureField/);
});

test("AI evidence sanitizer strips published email addresses from nested enrichment", () => {
  const sanitized = sanitizeEnrichmentEvidence({
    enriched: true,
    pagesFetched: ["https://example.com/team"],
    businessEmail: { email: "ceo@example.com", mxVerified: true },
    publishedEmails: [{ email: "owner@example.com", sourceUrl: "https://example.com/contact" }],
    decisionMaker: { name: "Jane Doe", title: "CEO", sourceUrl: "https://example.com/team" },
    generatedAt: "2026-12-23T00:00:00.000Z",
    reasons: []
  });
  const serialized = JSON.stringify(sanitized);
  assert.equal(sanitized.decisionMaker.name, "Jane Doe");
  assert.doesNotMatch(serialized, /ceo@example\.com|owner@example\.com|businessEmail|publishedEmails/);
  assert.equal(sanitized.businessEmail, undefined);
  assert.equal(sanitized.publishedEmails, undefined);
});

test("first command is no-send and does not import prospects into the CRM", () => {
  assert.match(source, /importResults: false/);
  assert.match(source, /emailsSent: 0/);
  assert.match(source, /campaignsStarted: 0/);
  assert.match(source, /externalSpend: 0/);
  assert.doesNotMatch(source, /processSendQueue|sendEmail|sendMail/);
});

test("manager delegates to all six existing agents and uses the existing Durable Object queue", () => {
  assert.match(source, /WORKFLOW_AGENT_KEYS/);
  assert.match(source, /runAgent\(env/);
  assert.match(durable, /enqueueGeneralManagerCommand/);
  assert.match(durable, /runGeneralManagerCommand/);
  assert.match(durable, /maxAttempts: 3/);
});

test("GitHub workflow uses short-lived OIDC and posts a completion update", () => {
  assert.match(workflow, /id-token: write/);
  assert.match(workflow, /ACTIONS_ID_TOKEN_REQUEST_URL/);
  assert.match(workflow, /api\/github\/commands/);
  assert.match(workflow, /issues: write/);
  assert.match(workflow, /api.github.com\/repos/);
});

test("provider readiness reveals configured names only and never activates unimplemented paid adapters", () => {
  const status = liveProviderReadiness({
    GOOGLE_PLACES_API_KEY: "present",
    SERPER_API_KEY: "present",
    QUICKENRICH_API_KEY: "present",
    APIFY_API_TOKEN: "present",
    ZEROBOUNCE_API_KEY: "present",
    SCALEFLOW_LIVE_PROVIDER_SPEND_APPROVED: "true",
    SCALEFLOW_LIVE_PROVIDERS_ENABLED: "true",
    ZEROBOUNCE_EXTERNAL_USE_APPROVED: "false"
  });
  assert.equal(status.providers.googlePlaces.configured, true);
  assert.equal(status.providers.serper.configured, true);
  assert.equal(status.providers.quickEnrich.configured, true);
  assert.equal(status.providers.apify.configured, false);
  assert.equal(status.providers.zeroBounce.configured, true);
  for (const item of Object.values(status.providers)) {
    assert.equal(item.active, false);
    assert.equal(item.integrationImplemented, false);
  }
  assert.equal(status.providers.zeroBounce.approvalGranted, false);
  assert.doesNotMatch(JSON.stringify(status), /present/);
});


test("General Manager command schema bounds automatic recovery retries", () => {
  assert.match(migration, /recovery_attempts INTEGER NOT NULL DEFAULT 0 CHECK \(recovery_attempts BETWEEN 0 AND 3\)/);
  assert.match(agentSource, /recovery_attempts < 3/);
});

test("Bearer token extraction accepts standard authorization headers", () => {
  assert.equal(extractBearerToken("Bearer eyJhbGciOiJSUzI1NiJ9.signature"), "eyJhbGciOiJSUzI1NiJ9.signature");
  assert.equal(extractBearerToken("bearer token-value"), "token-value");
  assert.equal(extractBearerToken(null), "");
});

test("manager checkpoint parser restores completed sectors and agents", () => {
  const checkpoint = readCommandCheckpoint(JSON.stringify({
    version: 1,
    discoveries: [{ sector: "staffing_recruitment", records: [] }],
    agentResults: [{ agentKey: "market_analyst", output: { summary: "done" } }]
  }));
  assert.equal(checkpoint.discoveries[0].sector, "staffing_recruitment");
  assert.equal(checkpoint.agentResults[0].agentKey, "market_analyst");
  assert.deepEqual(readCommandCheckpoint("not-json"), { version: 1, discoveries: [], agentResults: [] });
});

test("manager persists progress and resumes failed commands without repeating completed stages", () => {
  assert.match(source, /result_json FROM general_manager_commands/);
  assert.match(source, /status IN \('queued','running','failed'\)/);
  assert.match(source, /checkpoint\.discoveries\.some/);
  assert.match(source, /checkpoint\.agentResults\.some/);
  assert.match(source, /saveCommandCheckpoint\(db, commandId, checkpoint\)/);
});
