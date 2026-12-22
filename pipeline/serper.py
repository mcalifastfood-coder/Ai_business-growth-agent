from __future__ import annotations


class SerperClient:
    ENDPOINT = "https://google.serper.dev/search"

    def __init__(self, http, api_key, endpoint=ENDPOINT):
        self.http = http
        self.api_key = api_key
        self.endpoint = endpoint

    def search(self, query, num=10, tbs=None):
        payload = {"q": query, "num": int(num)}
        if tbs:
            payload["tbs"] = tbs
        data = self.http.request_json(
            "POST",
            self.endpoint,
            payload,
            headers={"X-API-KEY": self.api_key},
        )
        organic = data.get("organic") if isinstance(data, dict) else None
        results = []
        for item in organic or []:
            if not isinstance(item, dict):
                continue
            link = str(item.get("link") or "").strip()
            if not link:
                continue
            results.append(
                {
                    "title": str(item.get("title") or "").strip(),
                    "link": link,
                    "snippet": str(item.get("snippet") or "").strip(),
                }
            )
        return results
