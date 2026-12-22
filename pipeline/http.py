from __future__ import annotations

import json
import random
import time
import urllib.error
import urllib.request


class HttpError(RuntimeError):
    def __init__(self, status, body=""):
        super().__init__(f"HTTP {status}: {str(body)[:200]}")
        self.status = status
        self.body = str(body)


class HttpClient:
    """Small JSON/HTML HTTP client with pacing, retries and proxy support.

    Proxies come from the standard HTTPS_PROXY / HTTP_PROXY environment variables.
    """

    def __init__(
        self,
        timeout=25.0,
        min_delay=0.7,
        max_delay=1.8,
        user_agent="ScaleFlowLeadPipeline/1.0",
    ):
        self.timeout = float(timeout)
        self.min_delay = max(0.0, float(min_delay))
        self.max_delay = max(self.min_delay, float(max_delay))
        self.user_agent = user_agent
        self._last_request_at = 0.0

    def _pace(self):
        if self.max_delay <= 0:
            return
        wait = random.uniform(self.min_delay, self.max_delay)
        elapsed = time.monotonic() - self._last_request_at
        if self._last_request_at and elapsed < wait:
            time.sleep(wait - elapsed)

    def _open(self, request, timeout):
        opener = urllib.request.build_opener()
        return opener.open(request, timeout=timeout or self.timeout)

    def request_json(self, method, url, payload=None, headers=None, timeout=None, pace=True):
        if pace:
            self._pace()
        data = None
        if payload is not None:
            data = json.dumps(payload).encode("utf-8")
        request_headers = {
            "Accept": "application/json",
            "User-Agent": self.user_agent,
        }
        if data is not None:
            request_headers["Content-Type"] = "application/json"
        if headers:
            request_headers.update(headers)

        for attempt in range(3):
            request = urllib.request.Request(url, data=data, method=method, headers=request_headers)
            try:
                with self._open(request, timeout) as response:
                    raw = response.read().decode("utf-8", "replace")
                    self._last_request_at = time.monotonic()
                    return json.loads(raw) if raw.strip() else {}
            except urllib.error.HTTPError as error:
                body = error.read().decode("utf-8", "replace")[:400]
                self._last_request_at = time.monotonic()
                if error.code in (429, 500, 502, 503, 504) and attempt < 2:
                    time.sleep((2 ** attempt) + random.random())
                    continue
                raise HttpError(error.code, body) from error
            except (urllib.error.URLError, TimeoutError, OSError) as error:
                self._last_request_at = time.monotonic()
                if attempt < 2:
                    time.sleep(1 + attempt + random.random())
                    continue
                raise HttpError(0, str(error)[:200]) from error
        raise HttpError(0, "request failed")

    def get_text(self, url, timeout=None, max_bytes=250000):
        self._pace()
        request = urllib.request.Request(
            url,
            headers={
                "User-Agent": self.user_agent,
                "Accept": "text/html,application/xhtml+xml,text/plain;q=0.8",
            },
        )
        try:
            with self._open(request, timeout) as response:
                content_type = (response.headers.get("content-type") or "").lower()
                if content_type and not any(
                    kind in content_type for kind in ("html", "text", "xml")
                ):
                    self._last_request_at = time.monotonic()
                    return ""
                raw = response.read(max_bytes)
                charset = response.headers.get_content_charset() or "utf-8"
                self._last_request_at = time.monotonic()
                return raw.decode(charset, "replace")
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, OSError) as error:
            self._last_request_at = time.monotonic()
            raise HttpError(0, str(error)[:200]) from error
