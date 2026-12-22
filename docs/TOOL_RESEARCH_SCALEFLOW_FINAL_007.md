# Tool research — SCALEFLOW-FINAL-007

## Scope
Deep GitHub research for data collection & verification tools: company/business website
discovery, search by industry/country/city, company data extraction from permitted
public sources, published business email extraction, Contact/About/Team page discovery,
publicly published executive/decision-maker data, email discovery when lawfully
available, email syntax validation, DNS & MX checks, disposable email detection,
generic email detection, domain & website validation, duplicate removal, data quality
and source scoring.

## Cloudflare Workers constraint
Outbound TCP port 25 is blocked in Cloudflare Workers. SMTP mailbox probing cannot run
inside a Worker. Therefore the chosen stack splits work: DNS-over-HTTPS + HTTP-only checks
run in the Worker; SMTP probing runs on the auxiliary Python runtime (Reacher) via HTTP.

## Candidate tools found (research summary)

### Discovery (company + website + published email)
| Tool | URL | License | Fit | Decision |
|---|---|---|---|---|
| Wikidata SPARQL (QLever index) | https://query.wikidata.org / https://qlever.cs.uni-freiburg.de | CC0-1.0 | Workers fetch | CHOSEN — primary discovery source |
| GLEIF LEI API | https://api.gleif.org | CC0-1.0 | Workers fetch | CHOSEN — legal entity verification |
| Cloudflare DNS-over-HTTPS | https://cloudflare-dns.com/dns-query | Cloudflare ToS | Workers fetch | CHOSEN — MX verification |
| gosom/google-maps-scraper | github.com/gosom/google-maps-scraper | MIT | Go binary / Docker | Rejected for Workers runtime; candidate for auxiliary pipeline only |
| henny-bee/Lead-Scraper | github.com/henny-bee/Lead-Scraper | MIT | Python/FastAPI | Rejected: 1 star, too new; design ideas borrowed |
| theHarvester | github.com/laramies/theHarvester | GPL-2.0 | Python | Rejected: copyleft + ToS risk for outreach use |
| omkarcloud/website-email-contact-scraper | github.com/omkarcloud/website-email-contact-scraper | MIT | Python | Rejected for Workers; enrichment design borrowed (source per value) |

### Email verification (syntax, DNS/MX, disposable, generic/role)
| Tool | URL | License | Fit | Decision |
|---|---|---|---|---|
| Reacher (check-if-email-exists) | github.com/reacherhq/check-if-email-exists | MIT | Rust HTTP backend | CHOSEN in pipeline (aux runtime) |
| AfterShip/email-verifier | github.com/AfterShip/email-verifier | MIT | Go lib | Reference; role-account detection borrowed |
| python-email-validator | github.com/JoshData/python-email-validator | Unlicense | Python | Used in pipeline via Reacher path |
| disposable-email-domains | github.com/disposable-email-domains/disposable-email-domains | CC0 | list | CHOSEN as disposable list reference |
| MailChecker (FGRibreau) | github.com/FGRibreau/mailchecker | MIT | polyglot | Candidate for future multi-lang support |

### Duplicate removal / entity resolution
| Tool | URL | License | Fit | Decision |
|---|---|---|---|---|
| Splink | github.com/moj-analytical-services/splink | MIT | Python/DuckDB | Candidate for pipeline-scale dedupe |
| dedupe (dedupeio) | github.com/dedupeio/dedupe | MIT | Python | Candidate; ML active learning |
| tldextract | github.com/john-kurkowski/tldextract | BSD-3 | Python | CHOSEN concept for domain normalization |

### Data quality / source scoring
| Tool | URL | License | Fit | Decision |
|---|---|---|---|---|
| Great Expectations | github.com/great-expectations/great_expectations | Apache-2.0 | Python | Candidate for pipeline QA |
| site-health (atillalab) | github.com/atillalab/site-health | MIT | Go | Reference for website health checks |

## Tools tested (synthetic data, no real contacts)
- Wikidata SPARQL discovery: tested via unit tests in tests/prospect-discovery*.test.js (offline fixtures + live endpoint checks where available). Result: accepted, licensed CC0, deterministic.
- GLEIF LEI verification: tested via tests/prospect-discovery-agent.test.js. Result: accepted.
- Cloudflare DoH MX: tested via tests. Result: accepted.
- Reacher pipeline (self-hosted): configured in pipeline/ + docker-compose.yml; tests in pipeline/tests (20/20 pass). Result: accepted for auxiliary runtime.
- Rejected: theHarvester (GPL + ToS), google-maps-scraper (not Workers-native, paid enrichment), EmailHarvester (GPL), any SMTP-in-Worker approach (port 25 blocked).

## Final chosen toolset
1. Discovery: Wikidata SPARQL (QLever) + GLEIF LEI + Cloudflare DoH MX (all Workers-native, CC0, no scraping ToS risk).
2. Enrichment: company's own public website (homepage/contact/about/team) with bounded, same-origin fetch; no invented data.
3. Email verification: syntax + disposable + MX in Worker; Reacher SMTP probing in auxiliary Python runtime.
4. Dedupe: email + company|website keys in Worker; Splink candidate for pipeline-scale.
5. Data quality: deterministic scoring (lead-scoring.js) + source URL/license/collectedAt provenance on every record.

## Status
Research complete. Final choice documented. No new external tool adopted into the Worker; chosen stack is license-clean and Workers-compatible. Remaining external setup: SERPER_API_KEY/GEMINI_API_KEY for the standalone pipeline (optional).