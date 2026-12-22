from __future__ import annotations

import json
import re
from dataclasses import dataclass


ORG_WORDS = re.compile(
    r"\b(inc|llc|ltd|limited|corp|corporation|company|group|holdings|agency|airlines?|"
    r"airways|university|bank|foundation|labs?|technologies|solutions|services|capital|"
    r"ventures|partners|media|news|press|studio|studios|systems|energy|motors)\b",
    re.IGNORECASE,
)
LINKEDIN_PROFILE = re.compile(
    r"^https?://(?:[a-z]{2,3}\.)?linkedin\.com/in/[A-Za-z0-9_%\-]+/?$",
    re.IGNORECASE,
)


@dataclass
class DecisionMaker:
    first_name: str
    last_name: str
    job_title: str
    linkedin_url: str = ""
    confidence: str = ""


DECISION_MAKER_SCHEMA = {
    "type": "object",
    "properties": {
        "found": {"type": "boolean"},
        "first_name": {"type": "string"},
        "last_name": {"type": "string"},
        "job_title": {"type": "string"},
        "linkedin_url": {"type": "string"},
        "confidence": {"type": "string"},
    },
    "required": ["found", "first_name", "last_name", "job_title", "linkedin_url", "confidence"],
}


def build_xray_query(company_name):
    safe = " ".join(str(company_name or "").replace('"', " ").split())
    return (
        f'site:linkedin.com/in "{safe}" '
        '("Founder" OR "CEO" OR "Co-Founder" OR "Managing Director" OR "VP" OR "Head of")'
    )


def _clean_part(value):
    text = " ".join(str(value or "").split()).strip(" ,.;:-")
    if not text or len(text) > 40:
        return ""
    if any(not (character.isalpha() or character in "'- .") for character in text):
        return ""
    if not any(character.isalpha() for character in text):
        return ""
    return text


def parse_decision_maker(data):
    if not isinstance(data, dict):
        return None
    found = data.get("found")
    if not (found is True or str(found).strip().lower() == "true"):
        return None
    first = _clean_part(data.get("first_name"))
    last = _clean_part(data.get("last_name"))
    if not first or not last:
        return None
    full_name = f"{first} {last}"
    words = full_name.split()
    if not (2 <= len(words) <= 4):
        return None
    if ORG_WORDS.search(full_name):
        return None
    if any(word.isupper() and len(word) >= 2 for word in words):
        return None
    title = " ".join(str(data.get("job_title") or "").split())[:100]
    if not title:
        return None
    linkedin = str(data.get("linkedin_url") or "").strip().split("?")[0]
    if linkedin and not LINKEDIN_PROFILE.match(linkedin):
        linkedin = ""
    if linkedin.startswith("http://"):
        linkedin = "https://" + linkedin[len("http://") :]
    confidence = str(data.get("confidence") or "").strip().lower()
    if confidence not in ("high", "medium", "low"):
        confidence = ""
    return DecisionMaker(
        first_name=first,
        last_name=last,
        job_title=title,
        linkedin_url=linkedin,
        confidence=confidence,
    )


def find_decision_maker(company_name, serper, gemini, serper_results=10, log=print):
    query = build_xray_query(company_name)
    try:
        results = serper.search(query, num=serper_results)
    except Exception as error:
        log(f"Decision-maker search failed for '{company_name}': {str(error)[:140]}")
        return None, "search_failed"
    if not results:
        return None, "no_search_results"

    compact = [
        {"title": item.get("title", ""), "link": item.get("link", ""), "snippet": item.get("snippet", "")}
        for item in results[:serper_results]
    ]
    prompt = (
        "You are a careful B2B research assistant. Identify the single best decision maker "
        f"at the company \"{company_name}\" using only the LinkedIn search results below.\n"
        "Rules:\n"
        "- Use only a person name and job title that are explicitly present in the results.\n"
        "- Never invent a person, title, or URL.\n"
        "- Prefer Founder, CEO, Co-Founder, Managing Director, VP, or Head of.\n"
        "- If no named person is clearly listed, return found=false and empty strings.\n"
        "- linkedin_url must be a linkedin.com/in profile URL from the results, or empty.\n"
        "- confidence must be one of: high, medium, low.\n"
        "Search results (JSON):\n" + json.dumps(compact, ensure_ascii=False)
    )
    try:
        data = gemini.generate_json(prompt, DECISION_MAKER_SCHEMA)
    except Exception as error:
        log(f"Decision-maker LLM failed for '{company_name}': {str(error)[:140]}")
        return None, "llm_failed"
    person = parse_decision_maker(data)
    if not person:
        return None, "no_decision_maker"
    return person, "ok"
