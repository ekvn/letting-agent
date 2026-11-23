"""Signed "Send ansøgning" links for the push button (one tap, the user approves one listing).

Same format as worker/src/sendnow.ts: base64url(JSON {s, i, e}) + "." + base64url(HMAC-SHA256),
keyed with AGENT_TOKEN. The link names one listing and expires; the Worker checks it and
starts the apply workflow with SEND_NOW=true.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
from typing import Any

PURPOSE = "apply-link:v1"
VALID_SECONDS = 12 * 3600


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def sign(secret: str, source: str, listing_id: str, expires: int) -> str:
    payload = _b64(json.dumps({"s": source, "i": listing_id, "e": expires}, separators=(",", ":")).encode())
    sig = hmac.new(secret.encode(), f"{PURPOSE}.{payload}".encode(), hashlib.sha256).digest()
    return f"{payload}.{_b64(sig)}"


def maker(worker_url: str | None, secret: str | None, now: float | None = None):
    """Returns listing -> URL for the button, or None when the Worker is not configured."""
    if not worker_url or not secret:
        return None
    base = worker_url.rstrip("/")

    def link(listing: dict[str, Any]) -> str:
        expires = int((now if now is not None else time.time()) + VALID_SECONDS)
        return f"{base}/api/apply-now/{sign(secret, listing['source'], str(listing['id']), expires)}"

    return link


def action(url: str, label: str) -> dict[str, Any]:
    """An ntfy "http" action: the phone calls the Worker in the background, no browser."""
    return {"action": "http", "label": label, "url": url, "method": "POST", "clear": True}
