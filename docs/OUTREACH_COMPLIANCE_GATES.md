# Prospecting and outreach compliance gates

Status: **design requirements only**. This document does not authorize data collection, email sending, or activation of any provider.

## Product principle

The platform must support permission-aware, transparent B2B prospecting. Public availability of a business contact does not automatically mean every use, enrichment, storage, or message is lawful. Customers remain responsible for choosing a lawful basis and complying with the rules that apply to their recipients and markets; the product must provide controls that make compliant behavior possible and prevent obvious abuse.

## Lead-source requirements

Every imported or discovered prospect must retain:
- source type and source URL or provider reference;
- collection timestamp and last verification timestamp;
- business/contact category and the reason the record is relevant;
- the applicable source/provider terms and permitted-use classification;
- a deletion/retention status and provenance history.

Do not scrape behind logins, bypass access controls, evade rate limits, defeat CAPTCHAs, or collect data from sources whose terms prohibit the intended use. Avoid collecting sensitive personal data. Prefer business-level contact channels over personal addresses where practical.

## Before any outreach can be sent

A campaign must pass all of these server-side checks:
1. A verified sender identity and authenticated sending domain are configured.
2. The customer has selected the recipient market and confirmed the applicable legal basis and channel rules.
3. The recipient is not on the tenant suppression list, global abuse blocklist, or provider suppression list.
4. The message identifies the sender truthfully, has a non-deceptive subject, and includes a valid opt-out method where required.
5. The system records the source, purpose, send decision, policy version, and approver.
6. The customer sees the final recipients and message and explicitly approves the send.
7. Per-tenant, per-domain, and platform-wide rate limits and bounce/complaint circuit breakers pass.
8. Retries are idempotent and cannot duplicate a send.

No autonomous bulk sending, purchased-list blasting, deceptive personalization, or sending to scraped personal addresses should be enabled by default. AI-generated claims about a prospect must be labelled as inferred unless supported by a verifiable source.

## Suppression and recipient rights

- Maintain tenant-level unsubscribe and do-not-contact records.
- Apply suppression before every send, including retries, imports, and campaign duplication.
- Make opt-out easy, durable, and effective across future campaigns for that tenant.
- Process bounces and complaints; pause sending when thresholds indicate abuse or poor list quality.
- Provide correction and deletion workflows for prospect data, subject to documented legal retention needs.
- Never expose one tenant's suppression data or prospect records to another tenant.

## Market-specific review before launch

The initial commercial target is the United States, but the product may be accessed elsewhere. Before enabling each market/channel, obtain a current legal review of applicable requirements, including (as relevant) US CAN-SPAM and state privacy laws, Canadian CASL, UK GDPR/PECR, EU GDPR/ePrivacy national implementations, and provider/platform terms. Do not assume that a B2B label creates a blanket exemption.

## Engineering release gates

- [ ] Source provenance fields are mandatory for imported/discovered prospects.
- [ ] Tenant and platform suppression checks run server-side immediately before sending.
- [ ] Unsubscribe tokens are random, unguessable, revocable only through a controlled process, and do not reveal tenant/customer identifiers.
- [ ] A suppression event is idempotent and cannot be undone by re-importing the same contact.
- [ ] Campaign approval is recorded against the exact recipient set and message version.
- [ ] Sending quotas and circuit breakers are enforced server-side.
- [ ] Provider webhooks are authenticated, deduplicated, and tenant-mapped.
- [ ] Data export, correction, and deletion behavior is documented and tested.
- [ ] No send is possible in development/test unless a dedicated sandbox or allowlisted test recipient is configured.
- [ ] A human can pause all sending immediately at tenant and platform level.

## Current implementation status

The Worker implements tenant-scoped prospect storage with mandatory provenance fields, suppression records applied to imports, campaign draft generation, campaign approval and follow-up planning, and reply classification that records opt-out requests as suppression. Every campaign approval path is server-side blocked for suppressed, unpermitted, or non-draft recipients, and campaign approval never sends: outbound email sending is disabled, no email provider is activated, and no provider webhooks or unsubscribe-link endpoints exist yet. Automated prospect discovery/collection and third-party enrichment are not implemented. Real sending remains a launch gate that requires the owner's explicit approval and a configured provider.
