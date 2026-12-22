from __future__ import annotations

from dataclasses import dataclass


@dataclass
class Qualification:
    score: int
    disqualification_reason: str
    icebreaker: str


QUALIFICATION_SCHEMA = {
    "type": "object",
    "properties": {
        "qualification_score": {"type": "integer"},
        "disqualification_reason": {"type": "string"},
        "icebreaker": {"type": "string"},
    },
    "required": ["qualification_score", "disqualification_reason", "icebreaker"],
}


def parse_qualification(data):
    if not isinstance(data, dict):
        return None
    raw_score = data.get("qualification_score")
    if isinstance(raw_score, bool):
        return None
    try:
        score = int(raw_score)
    except (TypeError, ValueError):
        return None
    if not 1 <= score <= 10:
        return None
    reason = " ".join(str(data.get("disqualification_reason") or "").split())[:300]
    icebreaker = " ".join(str(data.get("icebreaker") or "").split())[:300]
    return Qualification(
        score=score,
        disqualification_reason=reason,
        icebreaker=icebreaker,
    )


def qualify_company(
    company_name,
    website,
    decision_maker_name,
    job_title,
    intent_signal,
    page_text,
    offer_description,
    gemini,
    max_chars=12000,
    log=print,
):
    text = (page_text or "").strip()[: max(1000, int(max_chars))]
    prompt = (
        "You qualify B2B companies for a cold outreach offer. Return strict JSON only.\n"
        f"Offer: {offer_description}\n"
        f"Company: {company_name}\n"
        f"Website: {website}\n"
        f"Contact: {decision_maker_name} ({job_title})\n"
        f"Intent signal: {intent_signal}\n"
        "Scoring rules:\n"
        "- qualification_score is an integer from 1 to 10. Higher means a better fit for the offer.\n"
        "- If the company is not a fit, or the public information is too thin, give a low score "
        "and put a short reason in disqualification_reason. Otherwise leave it empty.\n"
        "- icebreaker must be one short, natural sentence (maximum 25 words) that mentions a fact "
        "from the website text or intent signal below.\n"
        "- Do not invent facts, customers, numbers, or names. If there is no reliable fact, "
        "give a low score and leave icebreaker empty.\n"
        "Website text:\n" + text
    )
    try:
        data = gemini.generate_json(prompt, QUALIFICATION_SCHEMA)
    except Exception as error:
        log(f"Qualification LLM failed for '{company_name}': {str(error)[:140]}")
        return None, "llm_failed"
    result = parse_qualification(data)
    if result is None:
        return None, "invalid_llm_response"
    return result, "ok"
