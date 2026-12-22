import csv
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from pipeline.config import Config, ConfigError, DEFAULT_REACHER_API_URL, normalize_reacher_url  # noqa: E402
from pipeline.decision_maker import (  # noqa: E402
    build_xray_query,
    find_decision_maker,
    parse_decision_maker,
)
from pipeline.email_verify import (  # noqa: E402
    classify_reacher,
    email_permutations,
    resolve_mx,
    verify_email,
)
from pipeline.pipeline import CSV_COLUMNS, run_pipeline  # noqa: E402
from pipeline.qualify import parse_qualification, qualify_company  # noqa: E402
from pipeline.serper import SerperClient  # noqa: E402
from pipeline.sources import (  # noqa: E402
    company_from_search_result,
    discover_companies,
    is_blocked_domain,
    normalize_domain,
)


class FakeSerper:
    def __init__(self, responses=None):
        self.responses = responses or []
        self.calls = []

    def search(self, query, num=10, tbs=None):
        self.calls.append({"query": query, "num": num, "tbs": tbs})
        for key, results in self.responses:
            if key in query:
                return list(results)
        return []


class FakeGemini:
    def __init__(self, decision_maker=None, qualification=None, fail=False):
        self.decision_maker = decision_maker
        self.qualification = qualification
        self.fail = fail
        self.calls = 0

    def generate_json(self, prompt, schema, timeout=45.0):
        self.calls += 1
        if self.fail:
            raise RuntimeError("llm unavailable")
        if "research assistant" in prompt:
            return dict(self.decision_maker or {"found": False, "first_name": "", "last_name": "", "job_title": "", "linkedin_url": "", "confidence": ""})
        return dict(self.qualification or {"qualification_score": 9, "disqualification_reason": "", "icebreaker": "Congrats on the launch."})


class FakeReacher:
    def __init__(self, results=None, default=None):
        self.results = results or {}
        self.default = default
        self.checked = []

    def check(self, email):
        self.checked.append(email)
        if email not in self.results:
            if self.default is None:
                raise KeyError(email)
            return self.default
        outcome = self.results[email]
        if isinstance(outcome, Exception):
            raise outcome
        return outcome


class FakeHttp:
    def __init__(self, doh=None):
        self.doh = doh or {"Answer": [{"data": "10 mx1.acme.com."}, {"data": "20 mx2.acme.com."}]}

    def request_json(self, method, url, payload=None, headers=None, timeout=None, pace=True):
        return self.doh


def verified_response():
    return {
        "is_reachable": "safe",
        "smtp": {"is_catch_all": False, "is_deliverable": True},
        "mx": {"accepts_mail": True},
    }


def invalid_response():
    return {
        "is_reachable": "invalid",
        "smtp": {"is_catch_all": False, "is_deliverable": False},
        "mx": {"accepts_mail": True},
    }


catch_all_response = lambda: {  # noqa: E731
    "is_reachable": "safe",
    "smtp": {"is_catch_all": True, "is_deliverable": True},
    "mx": {"accepts_mail": True},
}


class EmailTests(unittest.TestCase):
    def test_permutations_follow_blueprint_order_and_normalize_names(self):
        self.assertEqual(
            email_permutations("José", "García", "Acme.com"),
            [
                "jose@acme.com",
                "jose.garcia@acme.com",
                "j.garcia@acme.com",
                "josegarcia@acme.com",
                "joseg@acme.com",
            ],
        )
        self.assertEqual(email_permutations("A", "B", ""), [])
        self.assertEqual(email_permutations("123", "B", "acme.com"), [])

    def test_mx_falls_back_to_dns_over_https(self):
        hosts = resolve_mx("acme.com", http=FakeHttp(), use_dnspython=False)
        self.assertEqual(hosts, ["mx1.acme.com", "mx2.acme.com"])
        self.assertEqual(resolve_mx("acme.com", http=FakeHttp({"Answer": []}), use_dnspython=False), [])
        self.assertEqual(resolve_mx("bad domain", http=FakeHttp(), use_dnspython=False), [])

    def test_catch_all_is_excluded_and_never_reported_valid(self):
        reacher = FakeReacher({"jane@acme.com": catch_all_response()})
        result = verify_email("Jane", "Doe", "acme.com", lambda domain: ["mx.acme.com"], reacher)
        self.assertEqual(result.status, "catch_all")
        self.assertIsNone(result.email)
        self.assertEqual(len(reacher.checked), 1)

    def test_waterfall_returns_first_safe_non_catch_all_address(self):
        reacher = FakeReacher(
            {
                "jane@acme.com": invalid_response(),
                "jane.doe@acme.com": verified_response(),
            }
        )
        result = verify_email("Jane", "Doe", "acme.com", lambda domain: ["mx.acme.com"], reacher)
        self.assertEqual(result.status, "valid")
        self.assertEqual(result.email, "jane.doe@acme.com")
        self.assertEqual(reacher.checked, ["jane@acme.com", "jane.doe@acme.com"])

    def test_no_mx_skips_reacher_and_service_error_is_not_valid(self):
        reacher = FakeReacher({})
        self.assertEqual(
            verify_email("Jane", "Doe", "acme.com", lambda domain: [], reacher).status,
            "no_mx",
        )
        error_reacher = FakeReacher({"jane@acme.com": RuntimeError("down")})
        result = verify_email("Jane", "Doe", "acme.com", lambda domain: ["mx.acme.com"], error_reacher)
        self.assertEqual(result.status, "error")
        self.assertIsNone(result.email)

    def test_classify_requires_safe_and_rejects_risky_or_unknown(self):
        self.assertEqual(classify_reacher("a@b.com", verified_response())["status"], "valid")
        self.assertEqual(classify_reacher("a@b.com", {"is_reachable": "risky", "smtp": {"is_catch_all": False}})["status"], "invalid")
        self.assertEqual(classify_reacher("a@b.com", {"is_reachable": "unknown"})["status"], "invalid")
        self.assertEqual(classify_reacher("a@b.com", catch_all_response())["status"], "catch_all")


class SourceTests(unittest.TestCase):
    def test_domain_normalization_and_blocklist(self):
        self.assertEqual(normalize_domain("https://www.Acme.com/path?x=1"), "acme.com")
        self.assertEqual(normalize_domain("acme.io"), "acme.io")
        self.assertEqual(normalize_domain("not a domain"), "")
        self.assertTrue(is_blocked_domain("techcrunch.com"))
        self.assertTrue(is_blocked_domain("news.ycombinator.com"))
        self.assertFalse(is_blocked_domain("acme.com"))

    def test_company_name_comes_from_headline_and_skips_news_sites(self):
        item = {
            "title": "Acme Robotics raises $12M Series A to expand warehouse robots | TechCrunch",
            "link": "https://www.acmerobotics.com/",
            "snippet": "Acme Robotics announced new funding.",
        }
        company = company_from_search_result(item, "B2B SaaS funding")
        self.assertEqual(company.name, "Acme Robotics")
        self.assertEqual(company.domain, "acmerobotics.com")
        self.assertEqual(company.website, "https://acmerobotics.com/")
        self.assertIn("B2B SaaS funding", company.intent_signal)

        news_item = {"title": "Startup raises money", "link": "https://techcrunch.com/story"}
        self.assertIsNone(company_from_search_result(news_item, "q"))

        listicle = {"title": "Top 10 B2B SaaS companies", "link": "https://acme.io/"}
        self.assertEqual(company_from_search_result(listicle, "q").name, "Acme")

    def test_discovery_dedupes_and_adds_job_board_signals(self):
        serper = FakeSerper(
            [
                (
                    "funding",
                    [
                        {"title": "Acme Robotics raises $12M | News", "link": "https://acmerobotics.com", "snippet": ""},
                        {"title": "Acme Robotics news", "link": "https://www.acmerobotics.com/about", "snippet": ""},
                        {"title": "TechCrunch story", "link": "https://techcrunch.com/x", "snippet": ""},
                    ],
                ),
                ("official website", [{"title": "Beta Labs", "link": "https://betalabs.io/", "snippet": ""}]),
            ]
        )

        def fake_jobspy(**kwargs):
            self.assertEqual(kwargs["search_term"], "head of marketing")
            self.assertEqual(kwargs["hours_old"], 168)
            return [
                {"company": "Beta Labs", "title": "Head of Marketing", "location": "Remote", "company_url": ""},
                {"company": "Acme Robotics", "title": "Growth Manager", "location": "NYC", "company_url": "https://www.acmerobotics.com/"},
                {"company": "", "title": "Ignored"},
            ]

        config = Config(
            search_queries=["B2B SaaS funding"],
            job_roles=["head of marketing"],
            max_companies=10,
        )
        companies = discover_companies(config, serper, jobspy_fn=fake_jobspy, log=lambda message: None)
        by_name = {company.name: company for company in companies}
        self.assertEqual(set(by_name), {"Acme Robotics", "Beta Labs"})
        self.assertEqual(by_name["Acme Robotics"].domain, "acmerobotics.com")
        self.assertIn("Job posting: Growth Manager", by_name["Acme Robotics"].intent_signal)
        self.assertEqual(by_name["Beta Labs"].domain, "betalabs.io")
        self.assertIn("Job posting: Head of Marketing", by_name["Beta Labs"].intent_signal)
        self.assertEqual(serper.calls[0]["tbs"], "qdr:w")


class DecisionMakerTests(unittest.TestCase):
    def test_xray_query_and_parse(self):
        query = build_xray_query('Acme "Robotics"')
        self.assertIn('site:linkedin.com/in "Acme Robotics"', query)
        for role in ("Founder", "CEO", "Co-Founder", "Managing Director", "VP"):
            self.assertIn(role, query)
        person = parse_decision_maker(
            {
                "found": True,
                "first_name": "Jane",
                "last_name": "Doe",
                "job_title": "Co-Founder & CEO",
                "linkedin_url": "https://www.linkedin.com/in/janedoe/?trk=x",
                "confidence": "high",
            }
        )
        self.assertEqual((person.first_name, person.last_name), ("Jane", "Doe"))
        self.assertEqual(person.linkedin_url, "https://www.linkedin.com/in/janedoe/")
        self.assertEqual(person.confidence, "high")

    def test_org_names_and_bad_urls_are_rejected(self):
        bad = parse_decision_maker(
            {
                "found": True,
                "first_name": "TAP",
                "last_name": "Portugal",
                "job_title": "CEO",
                "linkedin_url": "https://example.com/janedoe",
                "confidence": "high",
            }
        )
        self.assertIsNone(bad)
        not_found = parse_decision_maker({"found": False, "first_name": "Jane", "last_name": "Doe", "job_title": "CEO"})
        self.assertIsNone(not_found)
        no_url = parse_decision_maker(
            {"found": True, "first_name": "Jane", "last_name": "Doe", "job_title": "CEO", "linkedin_url": "javascript:alert(1)"}
        )
        self.assertEqual(no_url.linkedin_url, "")
        bad_title = parse_decision_maker({"found": True, "first_name": "Jane", "last_name": "Doe", "job_title": " "})
        self.assertIsNone(bad_title)

    def test_find_decision_maker_handles_no_results_and_llm_failure(self):
        empty = FakeSerper([])
        person, reason = find_decision_maker("Acme", empty, FakeGemini(), log=lambda message: None)
        self.assertIsNone(person)
        self.assertEqual(reason, "no_search_results")

        failing = FakeSerper([("linkedin", [{"title": "Jane Doe - CEO", "link": "https://linkedin.com/in/janedoe", "snippet": ""}])])
        person, reason = find_decision_maker("Acme", failing, FakeGemini(fail=True), log=lambda message: None)
        self.assertIsNone(person)
        self.assertEqual(reason, "llm_failed")

        workspace = FakeSerper([("linkedin", [{"title": "Jane Doe - CEO - Acme", "link": "https://linkedin.com/in/janedoe", "snippet": "CEO at Acme"}])])
        gemini = FakeGemini(
            decision_maker={
                "found": True,
                "first_name": "Jane",
                "last_name": "Doe",
                "job_title": "CEO",
                "linkedin_url": "https://www.linkedin.com/in/janedoe",
                "confidence": "high",
            }
        )
        person, reason = find_decision_maker("Acme", workspace, gemini, log=lambda message: None)
        self.assertEqual(reason, "ok")
        self.assertEqual(person.first_name, "Jane")


class QualificationTests(unittest.TestCase):
    def test_parse_qualification_validates_range_and_text(self):
        result = parse_qualification({"qualification_score": 8, "disqualification_reason": "", "icebreaker": "  Nice   launch. "})
        self.assertEqual(result.score, 8)
        self.assertEqual(result.icebreaker, "Nice launch.")
        self.assertIsNone(parse_qualification({"qualification_score": 11}))
        self.assertIsNone(parse_qualification({"qualification_score": 0}))
        self.assertIsNone(parse_qualification({"qualification_score": True}))
        self.assertIsNone(parse_qualification({"qualification_score": "high"}))

    def test_qualify_company_returns_invalid_reason(self):
        class BadGemini:
            def generate_json(self, prompt, schema, timeout=45.0):
                return {"qualification_score": 99, "disqualification_reason": "", "icebreaker": "x"}

        result, reason = qualify_company(
            "Acme",
            "https://acme.com",
            "Jane Doe",
            "CEO",
            "Job posting",
            "Some page text",
            "Offer",
            BadGemini(),
            log=lambda message: None,
        )
        self.assertIsNone(result)
        self.assertEqual(reason, "invalid_llm_response")


class PipelineTests(unittest.TestCase):
    def test_end_to_end_exports_only_verified_high_score_leads(self):
        serper = FakeSerper(
            [
                (
                    "funding",
                    [
                        {"title": "Acme Robotics raises $12M", "link": "https://acmerobotics.com", "snippet": ""},
                        {"title": "Beta Labs launches platform", "link": "https://betalabs.io", "snippet": ""},
                        {"title": "Gamma AI announces product", "link": "https://gamma.ai", "snippet": ""},
                    ],
                ),
                (
                    "site:linkedin.com/in",
                    [
                        {"title": "Jane Doe - CEO", "link": "https://linkedin.com/in/janedoe", "snippet": "CEO at Acme"},
                    ],
                ),
            ]
        )
        gemini = FakeGemini(
            decision_maker={
                "found": True,
                "first_name": "Jane",
                "last_name": "Doe",
                "job_title": "CEO",
                "linkedin_url": "https://www.linkedin.com/in/janedoe",
                "confidence": "high",
            },
            qualification={
                "qualification_score": 9,
                "disqualification_reason": "",
                "icebreaker": "Congrats on the new funding round.",
            },
        )
        reacher = FakeReacher(default=verified_response())

        def fake_jobspy(**kwargs):
            return [
                {"company": "Acme Robotics", "title": "Head of Marketing", "location": "Remote", "company_url": "https://acmerobotics.com"},
                {"company": "Beta Labs", "title": "VP Sales", "location": "NYC", "company_url": "https://betalabs.io"},
                {"company": "Gamma AI", "title": "Growth Manager", "location": "LA", "company_url": "https://gamma.ai"},
            ]

        with tempfile.TemporaryDirectory() as tmp:
            config = Config(
                search_queries=["B2B SaaS funding"],
                job_roles=["head of marketing"],
                out_dir=tmp,
                max_companies=10,
                request_min_delay=0,
                request_max_delay=0,
            )
            result = run_pipeline(
                config,
                serper=serper,
                gemini=gemini,
                reacher=reacher,
                jobspy_fn=fake_jobspy,
                scrape_fn=lambda website: "Acme Robotics builds warehouse robots. Beta Labs sells software. Gamma AI makes tools.",
                mx_fn=lambda domain: ["mx.acme.com"],
                log=lambda message: None,
            )
            self.assertEqual(len(result.leads), 3)
            self.assertEqual(result.leads[0].verified_email, "jane@acmerobotics.com")
            self.assertEqual(result.summary["counts"]["exported"], 3)
            with open(result.csv_path, newline="", encoding="utf-8") as handle:
                rows = list(csv.DictReader(handle))
            self.assertEqual(list(rows[0].keys()), CSV_COLUMNS)
            self.assertEqual(len(rows), 3)
            self.assertTrue(all(int(row["qualification_score"]) > 7 for row in rows))
            self.assertEqual(rows[0]["company_name"], "Acme Robotics")
            self.assertIn("Job posting: Head of Marketing", rows[0]["intent_signal"])
            self.assertIn("B2B SaaS funding", rows[0]["intent_signal"])

    def test_low_scores_catch_all_and_missing_icebreaker_are_rejected(self):
        serper = FakeSerper(
            [
                ("funding", [{"title": "Acme Robotics raises $12M", "link": "https://acmerobotics.com", "snippet": ""}]),
                ("site:linkedin.com/in", [{"title": "Jane Doe - CEO", "link": "https://linkedin.com/in/janedoe", "snippet": ""}]),
            ]
        )
        dm = {
            "found": True,
            "first_name": "Jane",
            "last_name": "Doe",
            "job_title": "CEO",
            "linkedin_url": "https://www.linkedin.com/in/janedoe",
            "confidence": "high",
        }
        with tempfile.TemporaryDirectory() as tmp:
            config = Config(search_queries=["B2B SaaS funding"], out_dir=tmp, max_companies=5, use_jobspy=False, request_min_delay=0, request_max_delay=0)

            low = run_pipeline(
                config,
                serper=serper,
                gemini=FakeGemini(decision_maker=dm, qualification={"qualification_score": 7, "disqualification_reason": "", "icebreaker": "Nice."}),
                reacher=FakeReacher({"jane@acmerobotics.com": verified_response()}),
                scrape_fn=lambda website: "Acme Robotics builds warehouse robots.",
                mx_fn=lambda domain: ["mx.acme.com"],
                log=lambda message: None,
            )
            self.assertEqual(len(low.leads), 0)
            self.assertEqual(low.rejected[0]["reason"], "score_7_below_or_equal_threshold")
            with open(low.csv_path, newline="", encoding="utf-8") as handle:
                self.assertEqual(list(csv.reader(handle)), [CSV_COLUMNS])

            catch_all = run_pipeline(
                config,
                serper=serper,
                gemini=FakeGemini(decision_maker=dm, qualification={"qualification_score": 9, "disqualification_reason": "", "icebreaker": "Nice."}),
                reacher=FakeReacher({"jane@acmerobotics.com": catch_all_response()}),
                scrape_fn=lambda website: "Acme Robotics builds warehouse robots.",
                mx_fn=lambda domain: ["mx.acme.com"],
                log=lambda message: None,
            )
            self.assertEqual(len(catch_all.leads), 0)
            self.assertEqual(catch_all.rejected[0]["reason"], "email_catch_all")

            no_icebreaker = run_pipeline(
                config,
                serper=serper,
                gemini=FakeGemini(decision_maker=dm, qualification={"qualification_score": 9, "disqualification_reason": "", "icebreaker": " "}),
                reacher=FakeReacher({"jane@acmerobotics.com": verified_response()}),
                scrape_fn=lambda website: "Acme Robotics builds warehouse robots.",
                mx_fn=lambda domain: ["mx.acme.com"],
                log=lambda message: None,
            )
            self.assertEqual(len(no_icebreaker.leads), 0)
            self.assertEqual(no_icebreaker.rejected[0]["reason"], "missing_icebreaker")

            no_site = run_pipeline(
                config,
                serper=serper,
                gemini=FakeGemini(decision_maker=dm, qualification={"qualification_score": 9, "disqualification_reason": "", "icebreaker": "Nice."}),
                reacher=FakeReacher({"jane@acmerobotics.com": verified_response()}),
                scrape_fn=lambda website: "",
                mx_fn=lambda domain: ["mx.acme.com"],
                log=lambda message: None,
            )
            self.assertEqual(no_site.rejected[0]["reason"], "website_unavailable")

    def test_config_validation_lists_missing_names_without_values(self):
        from pipeline.config import ConfigError

        config = Config()
        with self.assertRaises(ConfigError) as context:
            config.validate()
        message = str(context.exception)
        for name in ("SERPER_API_KEY", "GEMINI_API_KEY", "REACHER_API_URL"):
            self.assertIn(name, message)

    def test_serper_client_posts_query_and_returns_organic(self):
        class RecordingHttp:
            def __init__(self):
                self.requests = []

            def request_json(self, method, url, payload=None, headers=None, timeout=None, pace=True):
                self.requests.append((method, url, payload, headers))
                return {"organic": [{"title": "Acme", "link": "https://acme.com", "snippet": "s"}, {"title": "No link"}]}

        http = RecordingHttp()
        client = SerperClient(http, "test-key")
        results = client.search("query", num=5, tbs="qdr:w")
        self.assertEqual(len(results), 1)
        self.assertEqual(http.requests[0][2]["tbs"], "qdr:w")
        self.assertEqual(http.requests[0][3]["X-API-KEY"], "test-key")

    def test_reacher_url_normalization_and_default(self):
        from pipeline.config import ConfigError, DEFAULT_REACHER_API_URL, normalize_reacher_url

        self.assertEqual(normalize_reacher_url("http://localhost:8080"), "http://localhost:8080/v0/check_email")
        self.assertEqual(normalize_reacher_url("http://reacher:8080/v0"), "http://reacher:8080/v0/check_email")
        self.assertEqual(
            normalize_reacher_url("https://api.reacher.email/v0/check_email/"),
            "https://api.reacher.email/v0/check_email",
        )
        with self.assertRaises(ConfigError) as context:
            normalize_reacher_url("https://github.com/reacherhq/check-if-email-exists")
        self.assertIn("/v0/check_email", str(context.exception))
        config = Config.from_env({"SERPER_API_KEY": "s", "GEMINI_API_KEY": "g"})
        self.assertEqual(config.reacher_api_url, DEFAULT_REACHER_API_URL)

    def test_reacher_client_sends_expected_auth_header(self):
        from pipeline.email_verify import ReacherClient

        class RecordingHttp:
            def __init__(self):
                self.requests = []

            def request_json(self, method, url, payload=None, headers=None, timeout=None, pace=True):
                self.requests.append((method, url, payload, headers))
                return {"is_reachable": "safe"}

        self_hosted = RecordingHttp()
        ReacherClient(self_hosted, "http://localhost:8080/v0/check_email", api_key="secret").check("a@b.com")
        self.assertEqual(self_hosted.requests[0][3]["x-reacher-secret"], "secret")
        self.assertNotIn("Authorization", self_hosted.requests[0][3])

        hosted = RecordingHttp()
        ReacherClient(hosted, "https://api.reacher.email/v0/check_email", api_key="token").check("a@b.com")
        self.assertEqual(hosted.requests[0][3]["Authorization"], "token")
        self.assertNotIn("x-reacher-secret", hosted.requests[0][3])


if __name__ == "__main__":
    unittest.main()
