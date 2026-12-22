from __future__ import annotations

import json
import os
import urllib.parse
from dataclasses import dataclass, field


DEFAULT_REACHER_API_URL = "http://localhost:8080/v0/check_email"
_REACHER_REPO_HINT = (
    "REACHER_API_URL must be the Reacher HTTP endpoint, not the GitHub repository URL. "
    "Self-host Reacher from https://github.com/reacherhq/check-if-email-exists and use "
    "http://localhost:8080/v0/check_email (or http://reacher:8080/v0/check_email in Docker Compose). "
    "For the hosted API use https://api.reacher.email/v0/check_email with REACHER_API_KEY."
)


DEFAULT_QUERY_TEMPLATES = (
    '"{industry}" ("raised" OR "raises") (funding OR seed OR "Series A" OR "Series B")',
    '"{industry}" ("launches" OR "announces" OR "introduces") ("new product" OR "new platform")',
    '"{industry}" ("expands" OR "expansion" OR "opens") ("new market" OR "new office")',
)
DEFAULT_JOB_ROLES = (
    "head of marketing",
    "vp of sales",
    "digital marketing manager",
    "growth manager",
    "business development manager",
)
DEFAULT_JOB_SITES = ("indeed", "glassdoor", "linkedin")


class ConfigError(RuntimeError):
    """Raised when required settings are missing or invalid."""


def normalize_reacher_url(value):
    """Turn a Reacher base URL or endpoint into the /v0/check_email URL."""
    url = str(value or "").strip()
    if not url:
        return ""
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ConfigError("REACHER_API_URL must be an http(s) URL. " + _REACHER_REPO_HINT)
    host = (parsed.hostname or "").lower()
    if host in ("github.com", "www.github.com", "raw.githubusercontent.com"):
        raise ConfigError(_REACHER_REPO_HINT)
    path = parsed.path.rstrip("/")
    if not path:
        path = "/v0/check_email"
    elif path in ("/v0", "/v1"):
        path = path + "/check_email"
    return urllib.parse.urlunparse((parsed.scheme, parsed.netloc, path, "", parsed.query, ""))

def _as_bool(value, default):
    if value is None:
        return default
    return str(value).strip().lower() in ("1", "true", "yes", "on")


def _as_list(value, default):
    if value is None or not str(value).strip():
        return list(default)
    text = str(value).strip()
    if text.startswith("["):
        try:
            data = json.loads(text)
        except Exception:
            data = None
        if isinstance(data, list):
            items = [str(item).strip() for item in data if str(item).strip()]
            if items:
                return items
    parts = [part.strip() for part in text.replace("\n", ";").split(";")]
    return [part for part in parts if part] or list(default)


@dataclass
class Config:
    serper_api_key: str = ""
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    reacher_api_url: str = ""
    reacher_api_key: str = ""
    reacher_timeout: float = 25.0
    verify_from_email: str = ""
    target_industry: str = "B2B SaaS"
    offer_description: str = (
        "ScaleFlow helps B2B teams find qualified prospects and send compliant, personalized outreach."
    )
    search_queries: list[str] = field(default_factory=list)
    job_roles: list[str] = field(default_factory=lambda: list(DEFAULT_JOB_ROLES))
    job_location: str = "United States"
    job_sites: list[str] = field(default_factory=lambda: list(DEFAULT_JOB_SITES))
    job_results_per_role: int = 10
    job_hours_old: int = 168
    max_companies: int = 15
    serper_results: int = 10
    qualification_threshold: int = 7
    request_min_delay: float = 0.7
    request_max_delay: float = 1.8
    http_timeout: float = 25.0
    scrape_timeout: float = 12.0
    max_page_chars: int = 12000
    out_dir: str = "pipeline/out"
    use_jobspy: bool = True
    use_crawl4ai: bool = True

    def __post_init__(self):
        if self.reacher_api_url:
            self.reacher_api_url = normalize_reacher_url(self.reacher_api_url)
        if not self.search_queries:
            self.search_queries = [
                template.format(industry=self.target_industry)
                for template in DEFAULT_QUERY_TEMPLATES
            ]
        if self.request_max_delay < self.request_min_delay:
            self.request_max_delay = self.request_min_delay

    @classmethod
    def from_env(cls, env=None):
        values = os.environ if env is None else env
        industry = (values.get("TARGET_INDUSTRY") or "B2B SaaS").strip()
        default_queries = [
            template.format(industry=industry) for template in DEFAULT_QUERY_TEMPLATES
        ]
        return cls(
            serper_api_key=(values.get("SERPER_API_KEY") or "").strip(),
            gemini_api_key=(values.get("GEMINI_API_KEY") or values.get("GOOGLE_API_KEY") or "").strip(),
            gemini_model=(values.get("GEMINI_MODEL") or "gemini-2.5-flash").strip(),
            reacher_api_url=(values.get("REACHER_API_URL") or DEFAULT_REACHER_API_URL).strip(),
            reacher_api_key=(values.get("REACHER_API_KEY") or "").strip(),
            reacher_timeout=float(values.get("REACHER_TIMEOUT") or 25),
            verify_from_email=(values.get("VERIFY_FROM_EMAIL") or "").strip(),
            target_industry=industry,
            offer_description=(
                values.get("OFFER_DESCRIPTION")
                or "ScaleFlow helps B2B teams find qualified prospects and send compliant, personalized outreach."
            ).strip(),
            search_queries=_as_list(values.get("SERPER_QUERIES"), default_queries),
            job_roles=_as_list(values.get("JOB_ROLES"), DEFAULT_JOB_ROLES),
            job_location=(values.get("JOB_LOCATION") or "United States").strip(),
            job_sites=_as_list(values.get("JOB_SITES"), DEFAULT_JOB_SITES),
            job_results_per_role=int(values.get("JOB_RESULTS_PER_ROLE") or 10),
            job_hours_old=int(values.get("JOB_HOURS_OLD") or 168),
            max_companies=int(values.get("MAX_COMPANIES") or 15),
            serper_results=int(values.get("SERPER_RESULTS") or 10),
            qualification_threshold=int(values.get("QUALIFICATION_THRESHOLD") or 7),
            request_min_delay=float(values.get("REQUEST_MIN_DELAY") or 0.7),
            request_max_delay=float(values.get("REQUEST_MAX_DELAY") or 1.8),
            http_timeout=float(values.get("HTTP_TIMEOUT") or 25),
            scrape_timeout=float(values.get("SCRAPE_TIMEOUT") or 12),
            max_page_chars=int(values.get("MAX_PAGE_CHARS") or 12000),
            out_dir=(values.get("PIPELINE_OUT_DIR") or "pipeline/out").strip(),
            use_jobspy=_as_bool(values.get("USE_JOBSPY"), True),
            use_crawl4ai=_as_bool(values.get("USE_CRAWL4AI"), True),
        )

    def validate(self, *, need_serper=True, need_gemini=True, need_reacher=True):
        missing = []
        if need_serper and not self.serper_api_key:
            missing.append("SERPER_API_KEY")
        if need_gemini and not self.gemini_api_key:
            missing.append("GEMINI_API_KEY")
        if need_reacher and not self.reacher_api_url:
            missing.append("REACHER_API_URL")
        if missing:
            raise ConfigError("Missing required settings: " + ", ".join(missing))
