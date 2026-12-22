from __future__ import annotations

import csv
import json
import os
from dataclasses import dataclass, field
from datetime import datetime, timezone

from .config import Config
from .decision_maker import find_decision_maker
from .email_verify import ReacherClient, resolve_mx, verify_email
from .http import HttpClient
from .llm import GeminiClient
from .qualify import qualify_company
from .scrape import scrape_company_pages
from .serper import SerperClient
from .sources import discover_companies


CSV_COLUMNS = [
    "company_name",
    "website",
    "first_name",
    "last_name",
    "job_title",
    "verified_email",
    "intent_signal",
    "qualification_score",
    "icebreaker",
]


@dataclass
class Lead:
    company_name: str
    website: str
    first_name: str
    last_name: str
    job_title: str
    verified_email: str
    intent_signal: str
    qualification_score: int
    icebreaker: str

    def as_row(self):
        return {
            "company_name": self.company_name,
            "website": self.website,
            "first_name": self.first_name,
            "last_name": self.last_name,
            "job_title": self.job_title,
            "verified_email": self.verified_email,
            "intent_signal": self.intent_signal,
            "qualification_score": self.qualification_score,
            "icebreaker": self.icebreaker,
        }


@dataclass
class RunResult:
    leads: list[Lead]
    rejected: list[dict]
    csv_path: str
    summary_path: str
    summary: dict = field(default_factory=dict)


def _csv_safe(value):
    if value is None:
        return ""
    text = str(value)
    if text[:1] in ("=", "+", "-", "@"):
        return "'" + text
    return text


def write_exports(leads, rejected, out_dir, started_at, settings):
    os.makedirs(out_dir, exist_ok=True)
    stamp = started_at.strftime("%Y%m%dT%H%M%SZ")
    csv_path = os.path.join(out_dir, f"leads_{stamp}.csv")
    summary_path = os.path.join(out_dir, f"leads_{stamp}.summary.json")

    temp_csv = csv_path + ".tmp"
    with open(temp_csv, "w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=CSV_COLUMNS)
        writer.writeheader()
        for lead in leads:
            row = lead.as_row()
            writer.writerow({key: _csv_safe(row.get(key, "")) for key in CSV_COLUMNS})
    os.replace(temp_csv, csv_path)

    summary = {
        "started_at": started_at.isoformat(),
        "finished_at": datetime.now(timezone.utc).isoformat(),
        "counts": {
            "exported": len(leads),
            "rejected": len(rejected),
        },
        "settings": settings,
        "exported": [
            {
                "company_name": lead.company_name,
                "website": lead.website,
                "verified_email": lead.verified_email,
                "qualification_score": lead.qualification_score,
            }
            for lead in leads
        ],
        "rejected": rejected,
    }
    temp_summary = summary_path + ".tmp"
    with open(temp_summary, "w", encoding="utf-8") as handle:
        json.dump(summary, handle, ensure_ascii=False, indent=2)
    os.replace(temp_summary, summary_path)
    return csv_path, summary_path, summary


def build_dependencies(config, http=None, log=print):
    client = http or HttpClient(
        timeout=config.http_timeout,
        min_delay=config.request_min_delay,
        max_delay=config.request_max_delay,
    )
    serper = SerperClient(client, config.serper_api_key)
    gemini = GeminiClient(client, config.gemini_api_key, config.gemini_model)
    reacher = ReacherClient(
        client,
        config.reacher_api_url,
        api_key=config.reacher_api_key,
        from_email=config.verify_from_email,
        timeout=config.reacher_timeout,
    )
    return client, serper, gemini, reacher


def run_pipeline(
    config,
    *,
    http=None,
    serper=None,
    gemini=None,
    reacher=None,
    jobspy_fn=None,
    scrape_fn=None,
    mx_fn=None,
    log=print,
):
    config.validate(
        need_serper=serper is None,
        need_gemini=gemini is None,
        need_reacher=reacher is None,
    )
    if http is None:
        http = HttpClient(
            timeout=config.http_timeout,
            min_delay=config.request_min_delay,
            max_delay=config.request_max_delay,
        )
    if serper is None:
        serper = SerperClient(http, config.serper_api_key)
    if gemini is None:
        gemini = GeminiClient(http, config.gemini_api_key, config.gemini_model)
    if reacher is None:
        reacher = ReacherClient(
            http,
            config.reacher_api_url,
            api_key=config.reacher_api_key,
            from_email=config.verify_from_email,
            timeout=config.reacher_timeout,
        )
    if mx_fn is None:
        mx_fn = lambda domain: resolve_mx(domain, http=http)  # noqa: E731
    if scrape_fn is None:
        scrape_fn = lambda website: scrape_company_pages(  # noqa: E731
            website,
            http,
            use_crawl4ai=config.use_crawl4ai,
            timeout=config.scrape_timeout,
            max_chars=config.max_page_chars,
            log=log,
        )

    started_at = datetime.now(timezone.utc)
    log("Stage 1: discovering companies from live intent signals.")
    companies = discover_companies(config, serper, jobspy_fn=jobspy_fn, log=log)
    log(f"Discovered {len(companies)} companies with an official website.")

    leads = []
    rejected = []
    for company in companies:
        record = {
            "company_name": company.name,
            "website": company.website,
            "intent_signal": company.intent_signal,
        }

        log(f"Stage 2: finding decision maker for {company.name}.")
        person, reason = find_decision_maker(
            company.name,
            serper,
            gemini,
            serper_results=config.serper_results,
            log=log,
        )
        if not person:
            rejected.append({**record, "stage": "decision_maker", "reason": reason})
            continue

        log(f"Stage 3: verifying email patterns for {person.first_name} {person.last_name} at {company.domain}.")
        verification = verify_email(
            person.first_name,
            person.last_name,
            company.domain,
            mx_fn,
            reacher,
            log=log,
        )
        if verification.status != "valid" or not verification.email:
            rejected.append(
                {
                    **record,
                    "stage": "email_verification",
                    "reason": f"email_{verification.status}",
                }
            )
            continue

        log(f"Stage 4: scraping website and qualifying {company.name}.")
        try:
            page_text = scrape_fn(company.website) or ""
        except Exception as error:
            log(f"Scrape failed for {company.website}: {str(error)[:120]}")
            page_text = ""
        if not str(page_text).strip():
            rejected.append({**record, "stage": "qualification", "reason": "website_unavailable"})
            continue

        qualification, q_reason = qualify_company(
            company_name=company.name,
            website=company.website,
            decision_maker_name=f"{person.first_name} {person.last_name}",
            job_title=person.job_title,
            intent_signal=company.intent_signal,
            page_text=page_text,
            offer_description=config.offer_description,
            gemini=gemini,
            max_chars=config.max_page_chars,
            log=log,
        )
        if qualification is None:
            rejected.append({**record, "stage": "qualification", "reason": q_reason})
            continue
        if qualification.disqualification_reason:
            rejected.append(
                {
                    **record,
                    "stage": "qualification",
                    "reason": qualification.disqualification_reason[:160],
                }
            )
            continue
        if qualification.score <= config.qualification_threshold:
            rejected.append(
                {
                    **record,
                    "stage": "qualification",
                    "reason": f"score_{qualification.score}_below_or_equal_threshold",
                }
            )
            continue
        if not qualification.icebreaker.strip():
            rejected.append({**record, "stage": "qualification", "reason": "missing_icebreaker"})
            continue

        leads.append(
            Lead(
                company_name=company.name,
                website=company.website,
                first_name=person.first_name,
                last_name=person.last_name,
                job_title=person.job_title,
                verified_email=verification.email,
                intent_signal=company.intent_signal,
                qualification_score=qualification.score,
                icebreaker=qualification.icebreaker,
            )
        )

    settings = {
        "qualification_threshold": config.qualification_threshold,
        "max_companies": config.max_companies,
        "gemini_model": config.gemini_model,
        "target_industry": config.target_industry,
        "verified_rule": "only score > threshold and Reacher is_reachable=safe with no catch-all",
    }
    csv_path, summary_path, summary = write_exports(
        leads, rejected, config.out_dir, started_at, settings
    )
    log(f"Exported {len(leads)} leads to {csv_path}")
    return RunResult(
        leads=leads,
        rejected=rejected,
        csv_path=csv_path,
        summary_path=summary_path,
        summary=summary,
    )
