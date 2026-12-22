from __future__ import annotations

import asyncio
import re
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse


class _PageParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.links = []
        self._skip_depth = 0
        self._current_href = None
        self._current_text = []

    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        if tag in ("script", "style", "noscript", "svg", "template"):
            self._skip_depth += 1
            return
        if tag == "a":
            attributes = dict(attrs)
            href = attributes.get("href")
            self._current_href = href if href else None
            self._current_text = []
        if tag in ("p", "div", "br", "li", "h1", "h2", "h3", "h4", "tr", "section", "article"):
            self.parts.append("\n")

    def handle_endtag(self, tag):
        tag = tag.lower()
        if tag in ("script", "style", "noscript", "svg", "template"):
            if self._skip_depth:
                self._skip_depth -= 1
            return
        if tag == "a" and self._current_href:
            text = " ".join("".join(self._current_text).split())
            self.links.append((self._current_href, text))
            self._current_href = None
            self._current_text = []
        if tag in ("p", "div", "li", "h1", "h2", "h3", "h4", "tr", "section", "article"):
            self.parts.append("\n")

    def handle_data(self, data):
        if self._skip_depth:
            return
        self.parts.append(data)
        if self._current_href:
            self._current_text.append(data)


def _parse_html(html):
    parser = _PageParser()
    try:
        parser.feed(str(html or ""))
        parser.close()
    except Exception:
        pass
    return parser


def extract_text(html):
    parser = _parse_html(html)
    text = "".join(parser.parts)
    text = re.sub(r"[ \t\r\f\v]+", " ", text)
    text = re.sub(r"\n\s*\n+", "\n", text)
    return text.strip()


def find_about_url(html, base_url):
    parser = _parse_html(html)
    base_host = (urlparse(base_url).hostname or "").lower()
    for href, anchor_text in parser.links:
        lowered = f"{href} {anchor_text}".lower()
        if not any(word in lowered for word in ("about", "company", "who-we-are", "who we are")):
            continue
        absolute = urljoin(base_url, href)
        parsed = urlparse(absolute)
        if parsed.scheme not in ("http", "https"):
            continue
        host = (parsed.hostname or "").lower()
        if base_host and host and host != base_host and not host.endswith("." + base_host):
            continue
        return absolute.split("#")[0]
    return ""


def _simple_scrape(website, http, timeout, max_chars):
    html = http.get_text(website, timeout=timeout)
    text = extract_text(html)
    about_url = find_about_url(html, website)
    if about_url and about_url.rstrip("/") != website.rstrip("/"):
        try:
            about_text = extract_text(http.get_text(about_url, timeout=timeout))
            if about_text:
                text = f"{text}\n\n{about_text}"
        except Exception:
            pass
    return text[:max_chars]


async def _crawl4ai_scrape(urls):
    from crawl4ai import AsyncWebCrawler  # type: ignore

    chunks = []
    async with AsyncWebCrawler(verbose=False) as crawler:
        for url in urls:
            result = await crawler.arun(url=url)
            if not getattr(result, "success", False):
                continue
            markdown = getattr(result, "markdown", "")
            if markdown is None:
                continue
            text = str(markdown)
            if text:
                chunks.append(text)
    return "\n\n".join(chunks)


def scrape_company_pages(
    website,
    http,
    use_crawl4ai=True,
    timeout=12.0,
    max_chars=12000,
    log=print,
):
    website = str(website or "").strip()
    if not website:
        return ""
    if use_crawl4ai:
        try:
            text = asyncio.run(_crawl4ai_scrape([website]))
            if text.strip():
                return text.strip()[:max_chars]
        except Exception as error:
            log(f"Crawl4AI fallback for {website}: {type(error).__name__}")
    try:
        return _simple_scrape(website, http, timeout, max_chars)
    except Exception as error:
        log(f"Page fetch failed for {website}: {str(error)[:120]}")
        return ""
