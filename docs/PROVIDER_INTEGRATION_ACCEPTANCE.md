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


## Endpoint-level integration inventory (verified against provider documentation)

This section records the implementation state separately from credential presence. As of this review, **none of these adapters is implemented in the General Manager discovery path, none has a provider-mock test in this branch, and none has been live-tested by this workstream**. The following is an implementation contract only; it does not authorize a request.

| Provider | Documented endpoint and method | Minimum candidate fields | Credit / billing behavior | Current code state |
|---|---|---|---|---|
| Google Places API (New) | `POST https://places.googleapis.com/v1/places:searchText`; headers `X-Goog-Api-Key`, `X-Goog-FieldMask`; JSON body `textQuery`, `pageSize`, optional `pageToken` | `places.id`, `places.displayName`, `places.formattedAddress`, `places.websiteUri`, `places.primaryType`, `nextPageToken` only if needed. Do not request phone/reviews/photos for first discovery pass. | Billed by highest SKU among requested fields; field mask is mandatory. Exact cost depends on enabled billing account, SKU and monthly free tier. No wildcard field mask. | Not implemented; no mocked test; no live test. |
| Serper | `POST https://google.serper.dev/search`; header `X-API-KEY`; JSON body `q`, `gl:"us"`, `hl:"en"`, `num` | `organic[].title`, `organic[].link`, `organic[].snippet`, `organic[].position`. Treat snippets as leads to source pages, not proof of a fact. | Provider states successful responses deduct credits. Cost depends on the connected account's remaining credits / package. One query per bounded search request. | Not implemented; no mocked test; no live test. |
| QuickEnrich Contact Finder | `POST https://app.quickenrich.io/api/employees/contact-finder`; `Authorization: Bearer` API key; JSON filters | Use `country_code.include:["US"]`, sector-relevant `industry_linkedin.include` only after retrieving exact lookup values, bounded `per_page`, and `has_email:false` unless specifically needed. Return only name/title/company URL/LinkedIn URL and has_email flag to downstream code; strip all email and phone values before AI prompts. | Contact Finder is documented as free with `credits_used:0`; max 120 requests/minute. Do not confuse it with Domain Search (up to 20 contacts/page and credits charged per contact when title filters are used), Company Finder (1 credit/company returned), or Company-to-URL (1 credit when URL returned). | Not implemented; no mocked test; no live test. |
| Apify | `POST https://api.apify.com/v2/actors/{ACTOR_ID}/runs`; `Authorization: Bearer` token; actor-specific JSON input | No generic fields can be promised: input/output schema depends on the exact reviewed Actor. Preserve dataset item source URLs and actor/run IDs. | Actor run consumes account resources/compute. Do not invoke until exact Actor ID, input schema, terms, timeout, max items and maximum spend are approved. | Not implemented; no mocked test; no live test. |

### Provider implementation gates

- **Google Places:** do not make the first live request until billing status and a hard request ceiling are confirmed. Keep field mask to the Essentials/IDs fields needed for company identity and website; Google documents that field selection determines the highest billed SKU.
- **Serper:** require an explicit query-count cap and a non-secret credit/spend ceiling. A successful result consumes credits; retries must not duplicate a paid query unless a fresh approval covers it.
- **QuickEnrich:** the API documentation describes Contact Finder as free (`credits_used:0`) and says it returns no email/phone values, but the provider's pricing page distinguishes web-app-only access from a separate data-partner arrangement for reselling data inside a third-party product. Because this platform is a SaaS product, do **not** call or expose QuickEnrich data to customer tenants until written API/data-partner rights for this exact SaaS use are confirmed. A zero-credit endpoint is not proof of redistribution rights. If/when authorized, normalize and recursively redact every email/phone-shaped field before storing agent evidence. Any paid enrichment endpoint requires a separate per-company credit cap and approval.
- **Apify:** leave disabled until the owner or developer identifies the exact Actor ID and validates the actor's data-use terms and billing behavior. Never infer an Actor ID from an example in provider documentation.
- **ZeroBounce:** remain disabled. Its third-party SaaS use restriction remains unresolved.

### Mock-test acceptance requirements

Before any canary, tests must inject a fake `fetch` implementation and prove:
1. disabled/missing approval means zero network calls;
2. Google Places sends a fixed field mask and bounded `pageSize`;
3. Serper sends only the US locale and a bounded query count;
4. QuickEnrich Contact Finder strips email/phone fields recursively and does not call paid enrichment endpoints;
5. Apify refuses to run without an exact allowlisted Actor ID and explicit spend ceiling;
6. 429/5xx/timeouts are bounded and do not create duplicate paid requests;
7. raw provider payloads and API keys never reach logs or AI-agent prompts.


### SaaS redistribution / terms-of-use gate

- A provider endpoint being technically callable, free of per-request credits, or present as a Cloudflare secret does not establish permission to redistribute its results inside a multi-tenant SaaS product.
- QuickEnrich must remain disabled until written data-partner/API rights cover this product's tenant-facing use. Its public pricing page advertises a distinct data-partner route for products that resell data.
- Google Places results must be used only in ways allowed by the applicable Google Maps Platform terms, attribution and storage policies; this integration must not become an unrestricted company-data export or a substitute for Google's required display/attribution experience.
- Serper results must retain source URLs and snippets as research leads; do not republish full result content or represent a snippet as verified company fact. Review the applicable Serper terms before exposing results to tenant customers.
- No customer-facing provider connector is considered production-ready until the exact SaaS-use rights, retention/deletion rules, attribution requirements, and any data-processing terms have been documented.
