from __future__ import annotations

import json
import re
from urllib.parse import quote


class LLMError(RuntimeError):
    """Raised when the LLM does not return usable structured JSON."""


class GeminiClient:
    BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models"

    def __init__(self, http, api_key, model="gemini-2.5-flash"):
        self.http = http
        self.api_key = api_key
        self.model = model

    def generate_json(self, prompt, schema, timeout=45.0):
        url = f"{self.BASE_URL}/{quote(self.model, safe='.-_')}:generateContent"
        payload = {
            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "generationConfig": {
                "temperature": 0.2,
                "responseMimeType": "application/json",
                "responseSchema": schema,
            },
        }
        data = self.http.request_json(
            "POST",
            url,
            payload,
            headers={"x-goog-api-key": self.api_key},
            timeout=timeout,
        )
        candidates = data.get("candidates") if isinstance(data, dict) else None
        for candidate in candidates or []:
            if not isinstance(candidate, dict):
                continue
            content = candidate.get("content") or {}
            parts = content.get("parts") if isinstance(content, dict) else None
            text = "".join(
                str(part.get("text") or "")
                for part in (parts or [])
                if isinstance(part, dict)
            ).strip()
            if not text:
                continue
            text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text, flags=re.IGNORECASE | re.DOTALL).strip()
            try:
                parsed = json.loads(text)
            except json.JSONDecodeError:
                continue
            if isinstance(parsed, dict):
                return parsed
        raise LLMError("Gemini returned no usable JSON object.")
