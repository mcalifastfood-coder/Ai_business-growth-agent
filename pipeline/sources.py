from __future__ import annotations

import re
from dataclasses import dataclass
from urllib.parse import urlparse


BLOCKED_DOMAINS = {
    "linkedin.com",
    "indeed.com",
    "glassdoor.com",
    "crunchbase.com",
    "pitchbook.com",
    "techcrunch.com",
    "forbes.com",
    "bloomberg.com",
    "reuters.com",
    "medium.com",
    "reddit.com",
    "wikipedia.org",
    "youtube.com",
    "facebook.com",
    "instagram.com",
    "x.com",
    "twitter.com",
    "github.com",
    "businesswire.com",
    "prnewswire.com",
    "globenewswire.com",
    "producthunt.com",
    "g2.com",
    "capterra.com",
    "glassdoor.co.in",
    "ziprecruiter.com",
    "monster.com",
    "wellfound.com",
    "ycombinator.com",
    "news.ycombinator.com",
    "tracxn.com",
    "owler.com",
    "apollo.io",
    "zoominfo.com",
    "google.com",
    "bing.com",
    "apple.com",
    "amazon.com",
}

LEGAL_SUFFIX = re.compile(
    r"\b(inc|incorporated|llc|ltd|limited|corp|corporation|gmbh|plc|s\.a\.|sarl|b\.v\.|pte)\b\.?",
    re.IGNORECASE,
)
SIGNAL_VERBS = re.compile(
    r"\s+(?:raises?|raised|secures?|secured|announces?|announced|launches?|launched|"
    r"introduces?|introduced|expands?|expanded|opens?|opened|unveils?|unveiled|"
    r"acquires?|acquired|partners?|teams?\s+up|hires?|appoints?|names?|releases?|"
    r"debuts?|rolls?\s+out|closes?)\b",
    re.IGNORECASE,
)
LISTICLE_TITLE = re.compile(
    r"^\s*(?:top\s+\d+|best\s+|what\s+is|how\s+to|why\s+|guide\s+to|list\s+of|\d+\s+)",
    re.IGNORECASE,
)


@dataclass
class Company:
    name: str
    website: str
    domain: str
    intent_signal: str
    source: str


def normalize_domain(value):
    if not value:
        return ""
    text = str(value).strip().lower()
    if "://" not in text:
        text = "https://" + text
    try:
        parsed = urlparse(text)
    except Exception:
        return ""
    host = (parsed.hostname or "").strip().lower().strip(".")
    if host.startswith("www."):
        host = host[4:]
    if not host or "." not in host or " " in host:
        return ""
    return host


def is_blocked_domain(domain):
    host = str(domain or "").lower().strip(".")
    if not host:
        return True
    for blocked in BLOCKED_DOMAINS:
        if host == blocked or host.endswith("." + blocked):
            return True
    return False


def website_from_domain(domain):
    return f"https://{domain}/" if domain else ""


def _domain_stem_name(domain):
    stem = domain.split(".")[0].replace("-", " ").replace("_", " ").strip()
    stem = re.sub(r"\s+", " ", stem)
    return " ".join(word.capitalize() if word.islower() else word for word in stem.split())


def company_name_from_title(title, domain=""):
    text = " ".join(str(title or "").split()).strip()
    if text:
        # Keep only the headline before a publisher suffix.
        for separator in (" | ", " - ", " — ", " – ", " :: "):
            text = text.split(separator)[0]
        text = text.split(":")[0].strip()
        if LISTICLE_TITLE.search(text):
            text = ""
        else:
            text = SIGNAL_VERBS.split(text, maxsplit=1)[0].strip(" -–—,.;:|")
            # Remove common leading words left by news headlines.
            text = re.sub(r"^(?:startup|company|firm|report|exclusive)\s+", "", text, flags=re.IGNORECASE)
            if len(text) > 80 or len(text.split()) > 7 or len(text) < 2:
                text = ""
    if not text:
        text = _domain_stem_name(domain) if domain else ""
    text = LEGAL_SUFFIX.sub("", text).strip(" -–—,.;:|")
    # Remove a dangling lowercase word that is likely sentence text.
    words = text.split()
    if words and words[-1].islower() and len(words) > 1:
        words = words[:-1]
    text = " ".join(words).strip()
    return text if len(text) >= 2 else ""


def company_from_search_result(item, query):
    link = item.get("link") if isinstance(item, dict) else ""
    domain = normalize_domain(link)
    if not domain or is_blocked_domain(domain):
        return None
    name = company_name_from_title(item.get("title") or "", domain)
    if not name:
        return None
    return Company(
        name=name,
        website=website_from_domain(domain),
        domain=domain,
        intent_signal=f"Recent search signal: {query}",
        source="serper",
    )


def resolve_company_website(name, serper, results=5):
    try:
        organic = serper.search(f'"{name}" official website', num=results)
    except Exception:
        return "", ""
    for item in organic or []:
        domain = normalize_domain(item.get("link") or "")
        if domain and not is_blocked_domain(domain):
            return website_from_domain(domain), domain
    return "", ""


def scrape_jobs_for_role(jobspy_fn, config, role, log):
    kwargs = {
        "site_name": list(config.job_sites),
        "search_term": role,
        "location": config.job_location,
        "results_wanted": config.job_results_per_role,
        "hours_old": config.job_hours_old,
        "linkedin_fetch_description": False,
    }
    try:
        rows = jobspy_fn(**kwargs)
    except TypeError:
        kwargs.pop("linkedin_fetch_description", None)
        rows = jobspy_fn(**kwargs)
    except Exception as error:
        log(f"Job board search failed for '{role}': {str(error)[:120]}")
        return []
    if rows is None:
        return []
    if hasattr(rows, "to_dict"):
        try:
            return rows.to_dict("records")
        except Exception:
            return []
    if isinstance(rows, dict):
        return [rows]
    try:
        return list(rows)
    except TypeError:
        return []


def _add_company(companies, company):
    if not company or not company.name:
        return
    key = company.domain if company.domain else company.name.lower()
    existing = companies.get(key)
    if existing is None:
        companies[key] = company
        return
    if not existing.website and company.website:
        existing.website = company.website
        existing.domain = company.domain
    if company.intent_signal and company.intent_signal not in existing.intent_signal:
        if len(existing.intent_signal) < 300:
            existing.intent_signal = f"{existing.intent_signal} | {company.intent_signal}"[:400]


def discover_companies(config, serper, jobspy_fn=None, log=print):
    companies = {}

    # Path A: live intent search through Serper (last 7 days).
    for query in config.search_queries:
        try:
            results = serper.search(query, num=config.serper_results, tbs="qdr:w")
        except Exception as error:
            log(f"Serper search failed: {str(error)[:140]}")
            continue
        for item in results:
            _add_company(companies, company_from_search_result(item, query))

    # Path B: recent job postings through python-jobspy.
    if config.use_jobspy:
        if jobspy_fn is None:
            try:
                from jobspy import scrape_jobs as jobspy_fn  # type: ignore
            except Exception as error:
                log(f"python-jobspy is not available ({type(error).__name__}); skipping job-board signals.")
                jobspy_fn = None
        if jobspy_fn is not None:
            for role in config.job_roles:
                for row in scrape_jobs_for_role(jobspy_fn, config, role, log):
                    if not isinstance(row, dict):
                        continue
                    name = " ".join(str(row.get("company") or "").split()).strip()
                    title = " ".join(str(row.get("title") or "").split()).strip()
                    if not name or not title:
                        continue
                    name = LEGAL_SUFFIX.sub("", name).strip(" -–—,.;:|")
                    if len(name) < 2:
                        continue
                    domain = normalize_domain(row.get("company_url") or row.get("company_url_direct") or "")
                    if is_blocked_domain(domain):
                        domain = ""
                    location = " ".join(str(row.get("location") or "").split()).strip()
                    signal = f"Job posting: {title}"
                    if location:
                        signal += f" ({location})"
                    company = Company(
                        name=name,
                        website=website_from_domain(domain),
                        domain=domain,
                        intent_signal=signal[:240],
                        source="job_board",
                    )
                    _add_company(companies, company)

    # Fill missing official websites for job-posting companies.
    for company in companies.values():
        if not company.domain:
            website, domain = resolve_company_website(company.name, serper)
            if domain:
                company.website = website
                company.domain = domain

    ready = [company for company in companies.values() if company.domain and company.website]
    ready.sort(key=lambda company: (company.source != "job_board", company.name.lower()))
    return ready[: max(0, int(config.max_companies))]
