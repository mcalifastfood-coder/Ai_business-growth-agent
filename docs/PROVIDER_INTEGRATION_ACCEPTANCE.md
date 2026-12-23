# Live data provider integration and acceptance contract

This document is a coordination artifact for the SCALEFLOW General Manager work. It does not enable providers, spend credits, change production, or authorize outreach. Implementations should be added behind the existing General Manager/provider readiness gates and reviewed with the owner before activation.

## Scope and ownership

- Market for the first comparison: United States.
- Verticals: Staffing & Recruitment and MSP / IT Services / MSSP / Cybersecurity.
- Existing sender remains Resend, with a hard maximum of 100 messages per day. Do not add another sender.
- Do not add Apollo or Hunter.
- Keep the six existing AI specialists; the General Manager coordinates them.
- The developer preparing provider credentials should retain ownership of secret setup. Never copy secret values into source, issues, logs, fixtures, or AI prompts.
- Coordinate code changes by checking the latest PR #8 head before editing shared files. Avoid simultaneous edits to `src/general-manager.js`, `src/prospect-discovery.js`, `src/discovery-sources.js`, and `wrangler.toml`.

## Provider roles and gates

| Provider | Intended role | Required gate before a live call |
|---|---|---|
| Google Places API (New) | Discover real US businesses and official business locations/sites | Confirm API enabled, billing configured, field mask minimized, per-run request cap and owner-approved spend ceiling |
| Serper | Search public web evidence, company pages and role/contact-page evidence | Owner-approved credit ceiling, query cap, source URL capture, deduplication |
| QuickEnrich | Enrich company and decision-maker business data | Confirm account/credits, per-company credit cap, allowed fields, and owner-approved spend ceiling |
| Apify | Optional extraction only for a specifically reviewed Actor | Exact Actor ID, input schema, data-use terms, run/compute cap and explicit owner approval; never run an arbitrary actor |
| ZeroBounce | Email verification only if legally and contractually authorized | Keep disabled for third-party SaaS/customer data until written external-use approval is obtained and recorded |

A configured secret is not evidence that an integration exists or is approved. Readiness must distinguish: `configured`, `integrationImplemented`, `approvalGranted`, and `active`. The default for all live providers is inactive.

## Safe execution sequence

1. **Preflight only:** inspect presence of secret names and non-secret configuration. Never read or print secret values.
2. **Dry-run plan:** calculate expected provider requests/credits from configured caps without making network calls.
3. **Owner approval:** persist provider-specific approval, maximum spend/credits, maximum requests, and expiry. A global boolean alone is insufficient for paid calls.
4. **Small canary:** use a tiny US sample for one sector, then the other, with provider calls bounded and provenance captured.
5. **Quality review:** compare source coverage, duplicate rate, company/site validity, decision-maker evidence, role relevance, email status, cost per accepted company, and uncertainty.
6. **Scale only after review:** increase caps only through a new recorded approval.

If approval, cap, actor ID, billing status, or provider response is missing/ambiguous, fail closed and record a non-sensitive blocker. Do not silently fall back to paid services.

## Data and provenance contract

Every accepted company/contact candidate must retain:
- provider/source identifier and original public source URL;
- collection timestamp and country;
- company name and official website, validated as HTTP(S);
- decision-maker name and job title only when supported by a source;
- field-level provenance where different fields came from different sources;
- verification provider, result, timestamp, and status where applicable;
- deduplication key and rejection/uncertainty reason.

Never fabricate names, job titles, emails, phone numbers, company size, buying intent, or need signals. A company email domain is not proof that a named person owns that mailbox. A syntactically valid or catch-all address is not proof of deliverability, permission, decision authority, or buying intent. Keep catch-all/unknown as uncertain.

Do not pass raw contact emails or unnecessary personal data into AI-agent prompts. Pass bounded company evidence and only the minimum role/context required for recommendations.

## Qualification and comparison

Use equal initial sample limits for both sectors. Report counts at each stage:
- discovered;
- unique companies after deduplication;
- official website confirmed;
- relevant public decision-maker evidence found;
- business contact data found;
- email verification state (valid / invalid / catch-all / unknown / not checked);
- accepted / rejected / uncertain;
- cost or credits consumed by provider and sector.

Do not treat missing email as evidence that a company is a poor prospect. Compare data coverage and confidence separately from sales fit. Every need/buying signal must link to a dated public source; otherwise label it as a hypothesis.

## Outreach boundary

Research, enrichment, scoring, and draft creation are separate from permission to contact. This workstream must not:
- import unreviewed candidates as sales-ready leads;
- create or start an external campaign;
- send a message or follow-up;
- bypass suppression, unsubscribe, or tenant isolation;
- exceed the 100/day Resend ceiling.

Each draft should contain the target company, intended business recipient only if source-supported, evidence URLs, personalization basis, uncertainty notes, and a clear review status. External sending remains disabled until a separate campaign-level owner approval is recorded and compliance checks pass.

## Acceptance tests

- Missing secret, missing actor ID, expired approval, or zero budget causes a no-call result.
- Provider timeout/429/5xx is retried only within bounded attempts and does not duplicate persisted records.
- Duplicate provider results are idempotently deduplicated.
- Every accepted record has provenance and timestamps; unsupported fields are null, not guessed.
- Catch-all/unknown is never upgraded to verified.
- Tenant isolation and suppression are enforced before any CRM import or outreach workflow.
- Logs and AI prompts contain no secret values and no unnecessary contact email addresses.
- Sector comparison uses equal caps and reports actual spend/credits per sector.
- No email, campaign, production migration, or deployment occurs as part of provider canary tests.

## ZeroBounce restriction

ZeroBounce's documentation states that using its service externally within a third-party product/platform/service requires prior approval and may require additional commercial arrangements. Keep the adapter inactive for customer/SaaS data until the owner confirms written authorization. A present API key is not that authorization.

## Completion definition

Provider integration is not complete merely because a secret exists. Mark a provider active only after implementation, explicit approval, bounded canary execution, persisted provenance/cost accounting, and passing automated tests. The General Manager must surface blockers and wait rather than guessing or spending.
