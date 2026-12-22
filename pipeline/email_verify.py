from __future__ import annotations

import re
import unicodedata
import urllib.parse
from dataclasses import dataclass, field


@dataclass
class VerificationResult:
    status: str  # valid | catch_all | invalid | no_mx | error
    email: str | None = None
    mx_hosts: list[str] = field(default_factory=list)
    checked: list[dict] = field(default_factory=list)


def _ascii_lower(value):
    text = unicodedata.normalize("NFKD", str(value or ""))
    text = "".join(character for character in text if not unicodedata.combining(character))
    return text.lower()


def email_permutations(first_name, last_name, domain):
    domain = str(domain or "").strip().lower().strip(".")
    first = re.sub(r"[^a-z]", "", _ascii_lower(first_name))
    last = re.sub(r"[^a-z]", "", _ascii_lower(last_name))
    if not domain or not first or not last:
        return []
    local_parts = [
        first,
        f"{first}.{last}",
        f"{first[0]}.{last}",
        f"{first}{last}",
        f"{first}{last[0]}",
    ]
    result = []
    for part in local_parts:
        candidate = f"{part}@{domain}"
        if candidate not in result:
            result.append(candidate)
    return result


class ReacherClient:
    def __init__(self, http, url, api_key="", from_email="", timeout=25.0):
        self.http = http
        self.url = url
        self.api_key = api_key
        self.from_email = from_email
        self.timeout = timeout

    def check(self, email):
        payload = {"to_email": email}
        if self.from_email:
            payload["from_email"] = self.from_email
        headers = {}
        if self.api_key:
            host = (urllib.parse.urlparse(self.url).hostname or "").lower()
            if host.endswith("reacher.email"):
                # Hosted Reacher API expects the token in the authorization header.
                headers["Authorization"] = self.api_key
            else:
                # Self-hosted reacherhq/backend uses the x-reacher-secret header.
                headers["x-reacher-secret"] = self.api_key
        data = self.http.request_json(
            "POST",
            self.url,
            payload,
            headers=headers,
            timeout=self.timeout,
        )
        if isinstance(data, dict) and isinstance(data.get("result"), dict):
            return data["result"]
        return data


def resolve_mx(domain, http=None, doh_url="https://dns.google/resolve", use_dnspython=True):
    domain = str(domain or "").strip().lower().strip(".")
    if not domain or "." not in domain or any(character.isspace() for character in domain):
        return []
    if use_dnspython:
        try:
            import dns.resolver  # type: ignore
        except Exception:
            dns = None
        else:
            try:
                answers = dns.resolver.resolve(domain, "MX", lifetime=8)
                hosts = sorted(
                    str(record.exchange).rstrip(".").lower() for record in answers
                )
                return [host for host in hosts if host]
            except Exception:
                return []
    if http is None:
        return []
    try:
        data = http.request_json(
            "GET",
            f"{doh_url}?{urllib.parse.urlencode({'name': domain, 'type': 'MX'})}",
        )
    except Exception:
        return []
    hosts = []
    for answer in (data.get("Answer") or []) if isinstance(data, dict) else []:
        if not isinstance(answer, dict):
            continue
        raw = str(answer.get("data") or "").strip()
        parts = raw.split()
        if not parts:
            continue
        host = parts[-1].rstrip(".").lower()
        if host and host != ".":
            hosts.append(host)
    return sorted(set(hosts))


def classify_reacher(email, data):
    if not isinstance(data, dict):
        return {"email": email, "status": "error"}
    smtp = data.get("smtp") if isinstance(data.get("smtp"), dict) else {}
    mx = data.get("mx") if isinstance(data.get("mx"), dict) else {}
    reachable = str(data.get("is_reachable") or "").strip().lower()
    catch_all = smtp.get("is_catch_all") is True
    deliverable = smtp.get("is_deliverable")
    accepts_mail = mx.get("accepts_mail")
    if catch_all:
        status = "catch_all"
    elif reachable == "safe" and deliverable is not False and accepts_mail is not False:
        status = "valid"
    else:
        status = "invalid"
    return {"email": email, "status": status, "is_reachable": reachable}


def verify_email(first_name, last_name, domain, mx_fn, reacher, log=print):
    candidates = email_permutations(first_name, last_name, domain)
    if not candidates:
        return VerificationResult("invalid")
    try:
        mx_hosts = list(mx_fn(domain) or [])
    except Exception:
        mx_hosts = []
    if not mx_hosts:
        return VerificationResult("no_mx", mx_hosts=[])

    checked = []
    for email in candidates:
        try:
            data = reacher.check(email)
        except Exception as error:
            log(f"Email verification service error: {str(error)[:120]}")
            checked.append({"email": email, "status": "error"})
            return VerificationResult("error", mx_hosts=mx_hosts, checked=checked)
        item = classify_reacher(email, data)
        checked.append(item)
        if item["status"] == "valid":
            return VerificationResult("valid", email=email, mx_hosts=mx_hosts, checked=checked)
        if item["status"] == "catch_all":
            # All addresses on a catch-all domain look valid; never export them.
            return VerificationResult("catch_all", mx_hosts=mx_hosts, checked=checked)
    return VerificationResult("invalid", mx_hosts=mx_hosts, checked=checked)
